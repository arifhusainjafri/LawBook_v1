import 'dotenv/config';
import crypto from 'crypto';
import path from 'path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import type { LegalDocument, ResponseLanguage } from './src/types.ts';
import { generateDocxExport, generatePdfExport } from './server/export.ts';
import {
  CURATED_MODELS,
  formatFriendlyGeminiError,
  generateVerifiedAnswerWithGemini,
  retrieveHybridEvidence,
  runLocalSearchAnswer,
  testGeminiConnection,
} from './server/gemini.ts';
import { classifyLegalDocument, htmlToCleanText, runIngestionJob } from './server/ingest.ts';
import {
  ALLOWED_MIME_TYPES,
  MAX_UPLOAD_BYTES,
  sanitizeFileName,
  sha256Hex,
  signSessionToken,
  validatePublicHttpUrl,
  verifyPassword,
  verifySessionToken,
} from './server/security.ts';
import { db, isGeminiConfigured, isSupabaseConfigured } from './server/store.ts';

const PORT = Number(process.env.PORT || 3000);
const COOKIE_NAME = 'lawbook_session';

interface AuthedRequest extends Request {
  userId?: string;
  userEmail?: string;
  viaCookie?: boolean;
}

// Track short-lived signed download tokens (expiring private links)
const downloadTokens = new Map<string, { userId: string; docId: string; expiresAt: number }>();

function pruneDownloadTokens() {
  const now = Date.now();
  for (const [key, val] of downloadTokens.entries()) {
    if (val.expiresAt < now) downloadTokens.delete(key);
  }
}

function parseCookies(header?: string): Record<string, string> {
  const map: Record<string, string> = {};
  if (!header) return map;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      map[k] = decodeURIComponent(v);
    }
  }
  return map;
}

function setSessionCookie(res: Response, token: string, maxAgeSeconds = 72 * 3600) {
  const isHttps = process.env.NODE_ENV === 'production' || Boolean(process.env.APP_URL?.startsWith('https://'));
  const attrs = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`,
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) {
    attrs.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(res: Response) {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; Max-Age=0; SameSite=Lax`);
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  let token: string | undefined;
  let viaCookie = false;

  if (authHeader?.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[COOKIE_NAME]) {
      token = cookies[COOKIE_NAME];
      viaCookie = true;
    }
  }

  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Please sign in to access LawBook AI.' });
    return;
  }

  const user = db.findUserById(payload.uid);
  if (!user) {
    res.status(401).json({ error: 'Your session expired. Please sign in again.' });
    return;
  }

  // CSRF defense for cookie-authenticated mutations
  if (viaCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const requestedWith = req.headers['x-requested-with'];
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
    if (!requestedWith) {
      if (origin) {
        try {
          const originHost = new URL(origin).host;
          if (host && originHost !== host) {
            res.status(403).json({ error: 'Blocked cross-origin request.' });
            return;
          }
        } catch {
          res.status(403).json({ error: 'Invalid request origin.' });
          return;
        }
      }
    }
  }

  req.userId = user.id;
  req.userEmail = user.email;
  req.viaCookie = viaCookie;
  next();
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  // Minimal safe security headers (no X-Frame-Options so AI Studio preview iframe works)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // ---- Health & Public Status (never returns secrets) ----
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      supabaseConfigured: isSupabaseConfigured(),
      geminiConfigured: isGeminiConfigured(),
    });
  });

  // ---- Auth Routes ----
  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const user = db.findUserById(req.userId!)!;
    res.json({
      user: db.toPublicUser(user),
      settings: {
        ...user.settings,
        supabaseConfigured: isSupabaseConfigured(),
        geminiConfigured: isGeminiConfigured(),
      },
    });
  });

  app.post('/api/auth/register', (req, res) => {
    const parsed = z
      .object({
        email: z.string().email(),
        password: z.string().min(8, 'Password must be at least 8 characters.'),
        fullName: z.string().min(1).max(100),
        roleLabel: z.enum(['lawyer', 'student', 'researcher']).default('student'),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration details.' });
      return;
    }

    if (db.findUserByEmail(parsed.data.email)) {
      res.status(409).json({ error: 'An account with this email already exists. Try signing in instead.' });
      return;
    }

    const user = db.createUser({ ...parsed.data, seedSample: true });
    const token = signSessionToken(user.id, user.email);
    setSessionCookie(res, token);
    res.status(201).json({
      token,
      user: db.toPublicUser(user),
      settings: {
        ...user.settings,
        supabaseConfigured: isSupabaseConfigured(),
        geminiConfigured: isGeminiConfigured(),
      },
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const parsed = z
      .object({
        email: z.string().email(),
        password: z.string().min(1),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid email and password.' });
      return;
    }

    const user = db.findUserByEmail(parsed.data.email);
    if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({ error: 'Incorrect email or password.' });
      return;
    }

    const token = signSessionToken(user.id, user.email);
    setSessionCookie(res, token);
    res.json({
      token,
      user: db.toPublicUser(user),
      settings: {
        ...user.settings,
        supabaseConfigured: isSupabaseConfigured(),
        geminiConfigured: isGeminiConfigured(),
      },
    });
  });

  // One-click demo workspace login so beginners can immediately explore the sample case
  app.post('/api/auth/demo', (_req, res) => {
    const user = db.ensureDemoUser();
    const token = signSessionToken(user.id, user.email);
    setSessionCookie(res, token);
    res.json({
      token,
      user: db.toPublicUser(user),
      settings: {
        ...user.settings,
        supabaseConfigured: isSupabaseConfigured(),
        geminiConfigured: isGeminiConfigured(),
      },
    });
  });

  app.post('/api/auth/reset-request', (req, res) => {
    const parsed = z.object({ email: z.string().email() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    const user = db.findUserByEmail(parsed.data.email);
    let previewResetCode: string | undefined;
    if (user && !isSupabaseConfigured()) {
      const code = crypto.randomBytes(16).toString('hex');
      db.setResetToken(user.id, code);
      // Only surfaced in local preview mode where SMTP is not configured
      previewResetCode = code;
    }
    res.json({
      ok: true,
      message: isSupabaseConfigured()
        ? 'If that email exists, a password reset link has been sent using your Supabase Site URL.'
        : 'In local preview mode, email sending is offline. Use the temporary reset code below to test password reset.',
      previewResetCode,
    });
  });

  app.post('/api/auth/reset-confirm', (req, res) => {
    const parsed = z
      .object({
        token: z.string().min(8),
        newPassword: z.string().min(8, 'New password must be at least 8 characters.'),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reset input.' });
      return;
    }
    const user = db.findUserByResetToken(parsed.data.token);
    if (!user) {
      res.status(400).json({ error: 'That reset code is invalid or expired.' });
      return;
    }
    db.updateUserPassword(user.id, parsed.data.newPassword);
    res.json({ ok: true, message: 'Password updated. You can now sign in.' });
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // ---- Settings & Gemini Model Discovery / Testing ----
  app.patch('/api/settings', requireAuth, (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        selectedModel: z.string().optional(),
        retrievalMode: z.enum(['hybrid', 'semantic', 'local']).optional(),
        responseLanguage: z.enum(['English', 'Hindi', 'Hinglish']).optional(),
        strictCitations: z.boolean().optional(),
        fullName: z.string().min(1).max(100).optional(),
        roleLabel: z.enum(['lawyer', 'student', 'researcher']).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid settings update.' });
      return;
    }
    if (parsed.data.selectedModel && !CURATED_MODELS.some((m) => m.id === parsed.data.selectedModel)) {
      res.status(400).json({ error: 'Please pick a supported Gemini model from the list.' });
      return;
    }
    const updated = db.updateSettings(req.userId!, parsed.data);
    if (!updated) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    res.json({
      user: db.toPublicUser(updated),
      settings: {
        ...updated.settings,
        supabaseConfigured: isSupabaseConfigured(),
        geminiConfigured: isGeminiConfigured(),
      },
    });
  });

  app.get('/api/gemini/models', requireAuth, (_req, res) => {
    const configured = isGeminiConfigured();
    res.json({
      geminiConfigured: configured,
      models: CURATED_MODELS.map((m) => ({ ...m, available: configured })),
    });
  });

  app.post('/api/gemini/test', requireAuth, async (req: AuthedRequest, res) => {
    const parsed = z.object({ model: z.string().optional() }).safeParse(req.body || {});
    const user = db.findUserById(req.userId!)!;
    const modelId = parsed.success && parsed.data.model ? parsed.data.model : user.settings.selectedModel;
    const result = await testGeminiConnection(modelId);
    res.json(result);
  });

  // ---- Cases ----
  app.get('/api/cases', requireAuth, (req: AuthedRequest, res) => {
    res.json({ cases: db.listCasesForUser(req.userId!) });
  });

  app.post('/api/cases', requireAuth, (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        title: z.string().min(2).max(160),
        matterCode: z.string().max(60).optional(),
        jurisdiction: z.string().max(100).optional(),
        courtOrForum: z.string().max(140).optional(),
        description: z.string().max(1000).optional(),
        filingDate: z.string().nullable().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid case title.' });
      return;
    }
    const created = db.createCase(req.userId!, parsed.data);
    res.status(201).json({ case: created });
  });

  app.post('/api/cases/seed-sample', requireAuth, (req: AuthedRequest, res) => {
    const seeded = db.seedSampleCaseForUser(req.userId!);
    res.status(201).json({ case: seeded });
  });

  app.delete('/api/cases/:caseId', requireAuth, (req: AuthedRequest, res) => {
    const ok = db.deleteCase(req.userId!, req.params.caseId);
    if (!ok) {
      res.status(404).json({ error: 'Case not found or you do not have permission to delete it.' });
      return;
    }
    res.json({ ok: true });
  });

  // ---- Documents & Knowledge Base ----
  app.get('/api/cases/:caseId/documents', requireAuth, (req: AuthedRequest, res) => {
    if (!db.isCaseMember(req.userId!, req.params.caseId)) {
      res.status(403).json({ error: 'You do not have access to this case.' });
      return;
    }
    res.json({
      documents: db.listDocuments(req.userId!, req.params.caseId),
      jobs: db.listJobsForCase(req.userId!, req.params.caseId),
    });
  });

  app.post('/api/cases/:caseId/documents/upload', requireAuth, upload.single('file'), async (req: AuthedRequest, res) => {
    const caseId = req.params.caseId;
    if (!db.isCaseMember(req.userId!, caseId)) {
      res.status(403).json({ error: 'You do not have access to this case.' });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please choose a file to upload.' });
      return;
    }

    const mimeType = file.mimetype || 'application/octet-stream';
    const ext = path.extname(file.originalname).toLowerCase();
    const isAllowedExt = ['.pdf', '.docx', '.xlsx', '.xls', '.csv', '.txt', '.md', '.png', '.jpg', '.jpeg', '.webp', '.mp3', '.wav', '.m4a', '.mp4', '.webm'].includes(ext);
    if (!ALLOWED_MIME_TYPES.has(mimeType) && !isAllowedExt) {
      res.status(400).json({ error: `Unsupported file type (${ext || mimeType}). Upload PDF, DOCX, XLSX, CSV, TXT, MD, images, or audio/video.` });
      return;
    }

    const normalizedMime =
      ext === '.md'
        ? 'text/markdown'
        : ext === '.txt'
          ? 'text/plain'
          : ext === '.csv'
            ? 'text/csv'
            : ext === '.pdf'
              ? 'application/pdf'
              : ext === '.docx'
                ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                : ext === '.xlsx'
                  ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                  : mimeType;

    const hash = sha256Hex(file.buffer);
    const duplicate = db.findDuplicate(caseId, hash);
    const safeName = sanitizeFileName(file.originalname);
    const docId = `doc_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const title = String(req.body.title || path.basename(file.originalname, ext)).trim().slice(0, 160);
    const collectionName = String(req.body.collectionName || 'Uploads').trim().slice(0, 60);
    const jurisdiction = String(req.body.jurisdiction || db.getCaseForUser(req.userId!, caseId)?.jurisdiction || 'India — Central').trim();
    const tags = String(req.body.tags || '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 8);

    db.savePrivateFile(caseId, docId, safeName, file.buffer);

    const doc: LegalDocument = {
      id: docId,
      caseId,
      collectionName,
      uploadedBy: req.userId!,
      title,
      fileName: safeName,
      mimeType: normalizedMime,
      sizeBytes: file.size,
      contentSha256: hash,
      category: 'other',
      status: 'queued',
      tags: duplicate ? [...new Set([...tags, 'Duplicate'])] : tags,
      jurisdiction,
      documentDate: req.body.documentDate || null,
      version: 1,
      versions: [
        {
          version: 1,
          summaryNote: duplicate ? `Uploaded (duplicate content of ${duplicate.title})` : 'Initial upload',
          contentSha256: hash,
          pageCount: 0,
          createdAt: now,
          createdBy: req.userId!,
        },
      ],
      pageCount: 0,
      isScanned: normalizedMime.startsWith('image/'),
      needsReview: false,
      isApproved: true,
      isSample: false,
      duplicateOfId: duplicate?.id || null,
      hasBinaryPreview: true,
      createdAt: now,
      updatedAt: now,
    };

    db.addDocument(doc);
    const jobId = `job_${crypto.randomUUID().slice(0, 10)}`;
    db.addJob({
      id: jobId,
      caseId,
      documentId: docId,
      documentTitle: doc.title,
      jobType: normalizedMime.startsWith('audio/') || normalizedMime.startsWith('video/') ? 'transcribe' : 'index_document',
      status: 'queued',
      progress: 5,
      currentStep: 'Queued for indexing',
      batchCursor: 0,
      totalBatches: 1,
      attempts: 0,
      maxAttempts: 3,
      createdAt: now,
      updatedAt: now,
    });

    const user = db.findUserById(req.userId!);
    void runIngestionJob({ jobId, doc, buffer: file.buffer, model: user?.settings.selectedModel });

    res.status(202).json({
      document: doc,
      jobId,
      duplicateWarning: duplicate ? `Matches an existing file: "${duplicate.title}".` : null,
    });
  });

  app.post('/api/cases/:caseId/documents/paste', requireAuth, async (req: AuthedRequest, res) => {
    const caseId = req.params.caseId;
    if (!db.isCaseMember(req.userId!, caseId)) {
      res.status(403).json({ error: 'You do not have access to this case.' });
      return;
    }
    const parsed = z
      .object({
        title: z.string().min(2).max(160),
        text: z.string().min(10, 'Paste at least a short paragraph of text.').max(120000),
        collectionName: z.string().max(60).optional(),
        tags: z.array(z.string().max(30)).max(8).optional(),
        jurisdiction: z.string().max(100).optional(),
        documentDate: z.string().nullable().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid text submission.' });
      return;
    }

    const hash = sha256Hex(parsed.data.text);
    const duplicate = db.findDuplicate(caseId, hash);
    const docId = `doc_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const safeName = `${sanitizeFileName(parsed.data.title)}.txt`;
    db.savePrivateFile(caseId, docId, safeName, Buffer.from(parsed.data.text, 'utf8'));

    const doc: LegalDocument = {
      id: docId,
      caseId,
      collectionName: parsed.data.collectionName || 'Pasted Notes',
      uploadedBy: req.userId!,
      title: parsed.data.title.trim(),
      fileName: safeName,
      mimeType: 'text/plain',
      sizeBytes: Buffer.byteLength(parsed.data.text, 'utf8'),
      contentSha256: hash,
      category: classifyLegalDocument(parsed.data.title, parsed.data.text, 'text/plain'),
      status: 'queued',
      tags: parsed.data.tags || ['Pasted Text'],
      jurisdiction: parsed.data.jurisdiction || db.getCaseForUser(req.userId!, caseId)?.jurisdiction || 'India — Central',
      documentDate: parsed.data.documentDate || null,
      version: 1,
      versions: [
        {
          version: 1,
          summaryNote: 'Pasted text entry',
          contentSha256: hash,
          pageCount: 1,
          createdAt: now,
          createdBy: req.userId!,
        },
      ],
      pageCount: 1,
      isScanned: false,
      needsReview: false,
      isApproved: true,
      isSample: false,
      duplicateOfId: duplicate?.id || null,
      hasBinaryPreview: true,
      createdAt: now,
      updatedAt: now,
    };

    db.addDocument(doc);
    const jobId = `job_${crypto.randomUUID().slice(0, 10)}`;
    db.addJob({
      id: jobId,
      caseId,
      documentId: docId,
      documentTitle: doc.title,
      jobType: 'index_document',
      status: 'queued',
      progress: 10,
      currentStep: 'Queued for indexing',
      batchCursor: 0,
      totalBatches: 1,
      attempts: 0,
      maxAttempts: 3,
      createdAt: now,
      updatedAt: now,
    });

    await runIngestionJob({ jobId, doc, rawTextInput: parsed.data.text });
    res.status(201).json({
      document: db.getDocument(req.userId!, docId),
      duplicateWarning: duplicate ? `Matches an existing source: "${duplicate.title}".` : null,
    });
  });

  app.get('/api/documents/:docId', requireAuth, (req: AuthedRequest, res) => {
    const doc = db.getDocument(req.userId!, req.params.docId);
    if (!doc) {
      res.status(404).json({ error: 'Document not found or access denied.' });
      return;
    }
    const pages = db.getPages(req.userId!, doc.id);
    // Issue an expiring 10-minute signed preview link for binary files (PDF/image/audio)
    pruneDownloadTokens();
    let previewUrl: string | null = null;
    if (doc.hasBinaryPreview) {
      const token = crypto.randomBytes(20).toString('base64url');
      downloadTokens.set(token, { userId: req.userId!, docId: doc.id, expiresAt: Date.now() + 10 * 60_000 });
      previewUrl = `/api/documents/${doc.id}/binary?token=${encodeURIComponent(token)}`;
    }
    res.json({ document: doc, pages, previewUrl });
  });

  // Expiring private binary download/preview route (no unauthenticated direct access)
  app.get('/api/documents/:docId/binary', (req: AuthedRequest, res) => {
    pruneDownloadTokens();
    const token = String(req.query.token || '');
    const record = downloadTokens.get(token);
    if (!record || record.docId !== req.params.docId || record.expiresAt < Date.now()) {
      res.status(403).json({ error: 'This private file link has expired. Re-open the document to generate a fresh link.' });
      return;
    }
    const doc = db.getDocument(record.userId, record.docId);
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    const buffer = db.readPrivateFile(doc.caseId, doc.id, doc.fileName);
    if (!buffer) {
      res.status(404).json({ error: 'Stored file not found.' });
      return;
    }
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${sanitizeFileName(doc.fileName)}"`);
    res.setHeader('Cache-Control', 'private, max-age=120');
    res.send(buffer);
  });

  app.patch('/api/documents/:docId', requireAuth, (req: AuthedRequest, res) => {
    const doc = db.getDocument(req.userId!, req.params.docId);
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    const parsed = z
      .object({
        title: z.string().min(1).max(160).optional(),
        collectionName: z.string().max(60).optional(),
        tags: z.array(z.string().max(30)).max(12).optional(),
        isApproved: z.boolean().optional(),
        needsReview: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid document update.' });
      return;
    }
    const updated = db.updateDocument(doc.id, parsed.data);
    res.json({ document: updated });
  });

  app.put('/api/documents/:docId/pages/:pageNumber', requireAuth, (req: AuthedRequest, res) => {
    const pageNum = Number(req.params.pageNumber);
    const parsed = z.object({ cleanedText: z.string().min(1).max(80000) }).safeParse(req.body);
    if (!parsed.success || !Number.isInteger(pageNum) || pageNum < 1) {
      res.status(400).json({ error: 'Provide valid corrected text for this page.' });
      return;
    }
    const page = db.updatePageText(req.userId!, req.params.docId, pageNum, parsed.data.cleanedText);
    if (!page) {
      res.status(404).json({ error: 'Page not found or access denied.' });
      return;
    }
    res.json({ page });
  });

  app.post('/api/documents/:docId/reprocess', requireAuth, async (req: AuthedRequest, res) => {
    const doc = db.getDocument(req.userId!, req.params.docId);
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    const buffer = doc.hasBinaryPreview ? db.readPrivateFile(doc.caseId, doc.id, doc.fileName) : null;
    const pages = db.getPages(req.userId!, doc.id);
    const rawFallback = pages.map((p) => p.rawOcrText).join('\n\n');
    const nextVersion = doc.version + 1;
    const updated = db.updateDocument(doc.id, {
      version: nextVersion,
      status: 'queued',
      versions: [
        ...doc.versions,
        {
          version: nextVersion,
          summaryNote: 'Reprocessed and re-indexed',
          contentSha256: doc.contentSha256,
          pageCount: doc.pageCount,
          createdAt: new Date().toISOString(),
          createdBy: req.userId!,
        },
      ],
    })!;

    const jobId = `job_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    db.addJob({
      id: jobId,
      caseId: doc.caseId,
      documentId: doc.id,
      documentTitle: doc.title,
      jobType: 'reprocess',
      status: 'queued',
      progress: 5,
      currentStep: 'Reprocessing document',
      batchCursor: 0,
      totalBatches: 1,
      attempts: 0,
      maxAttempts: 3,
      createdAt: now,
      updatedAt: now,
    });

    const user = db.findUserById(req.userId!);
    void runIngestionJob({
      jobId,
      doc: updated,
      buffer: buffer || undefined,
      rawTextInput: !buffer ? rawFallback : undefined,
      model: user?.settings.selectedModel,
    });

    res.status(202).json({ document: updated, jobId });
  });

  app.delete('/api/documents/:docId', requireAuth, (req: AuthedRequest, res) => {
    const ok = db.deleteDocumentAndPurge(req.userId!, req.params.docId);
    if (!ok) {
      res.status(404).json({ error: 'Document not found or access denied.' });
      return;
    }
    res.json({ ok: true });
  });

  // ---- Website & Sitemap Sources (SSRF-Protected) ----
  app.get('/api/cases/:caseId/web-sources', requireAuth, (req: AuthedRequest, res) => {
    if (!db.isCaseMember(req.userId!, req.params.caseId)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    res.json({ webSources: db.listWebSources(req.userId!, req.params.caseId) });
  });

  app.post('/api/cases/:caseId/web-sources', requireAuth, async (req: AuthedRequest, res) => {
    const caseId = req.params.caseId;
    if (!db.isCaseMember(req.userId!, caseId)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const parsed = z
      .object({
        url: z.string().url(),
        sourceKind: z.enum(['page', 'sitemap']).default('page'),
        title: z.string().max(160).optional(),
        refreshIntervalHours: z.number().int().min(1).max(720).default(168),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid public https:// or http:// URL.' });
      return;
    }

    let safeUrl: URL;
    try {
      safeUrl = await validatePublicHttpUrl(parsed.data.url);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Blocked URL.' });
      return;
    }

    const webId = `web_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const response = await fetch(safeUrl.toString(), {
        signal: controller.signal,
        redirect: 'error',
        headers: { 'User-Agent': 'LawBookAI-LegalResearch/1.0' },
      });
      clearTimeout(timer);

      if (!response.ok) {
        throw new Error(`Website returned HTTP ${response.status}`);
      }
      const rawBody = (await response.text()).slice(0, 350000);
      const snapshotHash = sha256Hex(rawBody);

      if (parsed.data.sourceKind === 'sitemap') {
        const locs = Array.from(rawBody.matchAll(/<loc>\s*(https?:\/\/[^<\s]+)\s*<\/loc>/gi))
          .map((m) => m[1])
          .slice(0, 25);
        const ws = {
          id: webId,
          caseId,
          documentId: null,
          url: safeUrl.toString(),
          sourceKind: 'sitemap' as const,
          title: parsed.data.title || `Sitemap (${safeUrl.hostname})`,
          refreshIntervalHours: parsed.data.refreshIntervalHours,
          lastFetchedAt: now,
          snapshotSha256: snapshotHash,
          previousSha256: null,
          lastDiffSummary: `Discovered ${locs.length} public URLs.`,
          isApproved: false,
          status: 'ready' as const,
          discoveredUrls: locs,
          createdAt: now,
        };
        db.addWebSource(ws);
        res.status(201).json({ webSource: ws });
        return;
      }

      const { title, text } = htmlToCleanText(rawBody);
      if (!text || text.length < 30) {
        throw new Error('Could not extract readable text from that page.');
      }

      const docId = `doc_${crypto.randomUUID().slice(0, 12)}`;
      const doc: LegalDocument = {
        id: docId,
        caseId,
        collectionName: 'Website Sources',
        uploadedBy: req.userId!,
        title: (parsed.data.title || title || safeUrl.hostname).slice(0, 160),
        fileName: `${sanitizeFileName(safeUrl.hostname)}.txt`,
        mimeType: 'text/plain',
        sizeBytes: Buffer.byteLength(text, 'utf8'),
        contentSha256: snapshotHash,
        category: 'web_snapshot',
        status: 'queued',
        tags: ['Web Snapshot', 'Awaiting Approval'],
        jurisdiction: db.getCaseForUser(req.userId!, caseId)?.jurisdiction || 'India — Central',
        documentDate: now.slice(0, 10),
        sourceUrl: safeUrl.toString(),
        version: 1,
        versions: [
          {
            version: 1,
            summaryNote: `Snapshot imported from ${safeUrl.hostname}`,
            contentSha256: snapshotHash,
            pageCount: 1,
            createdAt: now,
            createdBy: req.userId!,
          },
        ],
        pageCount: 1,
        isScanned: false,
        needsReview: true,
        isApproved: false, // Requires explicit approval before answering from it
        isSample: false,
        hasBinaryPreview: false,
        createdAt: now,
        updatedAt: now,
      };
      db.addDocument(doc);
      const jobId = `job_${crypto.randomUUID().slice(0, 10)}`;
      db.addJob({
        id: jobId,
        caseId,
        documentId: docId,
        documentTitle: doc.title,
        jobType: 'web_refresh',
        status: 'queued',
        progress: 10,
        currentStep: 'Indexing web snapshot',
        batchCursor: 0,
        totalBatches: 1,
        attempts: 0,
        maxAttempts: 3,
        createdAt: now,
        updatedAt: now,
      });
      await runIngestionJob({ jobId, doc, rawTextInput: text });

      const ws = {
        id: webId,
        caseId,
        documentId: docId,
        url: safeUrl.toString(),
        sourceKind: 'page' as const,
        title: doc.title,
        refreshIntervalHours: parsed.data.refreshIntervalHours,
        lastFetchedAt: now,
        snapshotSha256: snapshotHash,
        previousSha256: null,
        lastDiffSummary: 'Initial snapshot captured. Review and approve before including in research answers.',
        isApproved: false,
        status: 'ready' as const,
        createdAt: now,
      };
      db.addWebSource(ws);
      res.status(201).json({ webSource: ws, document: db.getDocument(req.userId!, docId) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch web source.';
      const ws = {
        id: webId,
        caseId,
        documentId: null,
        url: safeUrl.toString(),
        sourceKind: parsed.data.sourceKind,
        title: parsed.data.title || safeUrl.hostname,
        refreshIntervalHours: parsed.data.refreshIntervalHours,
        lastFetchedAt: null,
        snapshotSha256: null,
        previousSha256: null,
        lastDiffSummary: '',
        isApproved: false,
        status: 'error' as const,
        lastError: msg,
        createdAt: now,
      };
      db.addWebSource(ws);
      res.status(201).json({ webSource: ws, warning: msg });
    }
  });

  app.post('/api/web-sources/:webId/approve', requireAuth, (req: AuthedRequest, res) => {
    const approved = Boolean(req.body?.approved);
    const updated = db.updateWebSource(req.userId!, req.params.webId, { isApproved: approved });
    if (!updated) {
      res.status(404).json({ error: 'Web source not found.' });
      return;
    }
    if (updated.documentId) {
      db.updateDocument(updated.documentId, {
        isApproved: approved,
        needsReview: !approved,
      });
    }
    res.json({ webSource: updated });
  });

  app.delete('/api/web-sources/:webId', requireAuth, (req: AuthedRequest, res) => {
    const ok = db.deleteWebSource(req.userId!, req.params.webId);
    if (!ok) {
      res.status(404).json({ error: 'Web source not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // ---- Conversations, Chat & Verified Citations ----
  app.get('/api/cases/:caseId/conversations', requireAuth, (req: AuthedRequest, res) => {
    if (!db.isCaseMember(req.userId!, req.params.caseId)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    res.json({ conversations: db.listConversations(req.userId!, req.params.caseId, q) });
  });

  app.post('/api/cases/:caseId/conversations', requireAuth, (req: AuthedRequest, res) => {
    const conv = db.createConversation(
      req.userId!,
      req.params.caseId,
      req.body?.title,
      Array.isArray(req.body?.selectedSourceIds) ? req.body.selectedSourceIds : undefined
    );
    if (!conv) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    res.status(201).json({ conversation: conv });
  });

  app.patch('/api/conversations/:convId', requireAuth, (req: AuthedRequest, res) => {
    const conv = db.updateConversation(req.userId!, req.params.convId, {
      title: req.body?.title,
      selectedSourceIds: Array.isArray(req.body?.selectedSourceIds) ? req.body.selectedSourceIds : undefined,
    });
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ conversation: conv });
  });

  app.delete('/api/conversations/:convId', requireAuth, (req: AuthedRequest, res) => {
    const ok = db.deleteConversation(req.userId!, req.params.convId);
    if (!ok) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/conversations/:convId/messages', requireAuth, (req: AuthedRequest, res) => {
    const conv = db.getConversation(req.userId!, req.params.convId);
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ conversation: conv, messages: db.getMessages(req.userId!, conv.id) });
  });

  app.post('/api/conversations/:convId/ask', requireAuth, async (req: AuthedRequest, res) => {
    const conv = db.getConversation(req.userId!, req.params.convId);
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    const parsed = z
      .object({
        question: z.string().min(1).max(4000),
        selectedSourceIds: z.array(z.string()).optional(),
        language: z.enum(['English', 'Hindi', 'Hinglish']).optional(),
        useLocalSearchOnly: z.boolean().optional(),
        jurisdictionFilter: z.string().optional(),
        dateFrom: z.string().optional(),
        dateTo: z.string().optional(),
        isRetry: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a question to research.' });
      return;
    }

    const user = db.findUserById(req.userId!)!;
    const language: ResponseLanguage = parsed.data.language || user.settings.responseLanguage || 'English';

    if (parsed.data.selectedSourceIds) {
      db.updateConversation(req.userId!, conv.id, { selectedSourceIds: parsed.data.selectedSourceIds });
    }

    const activeSourceIds = parsed.data.selectedSourceIds ?? conv.selectedSourceIds;
    const history = db.getMessages(req.userId!, conv.id);

    // Save user message (unless retrying last turn)
    let userMsg = null;
    if (!parsed.data.isRetry) {
      userMsg = {
        id: `msg_${crypto.randomUUID().slice(0, 12)}`,
        conversationId: conv.id,
        caseId: conv.caseId,
        role: 'user' as const,
        content: parsed.data.question.trim(),
        language,
        claims: [],
        citations: [],
        contraryEvidence: [],
        gaps: [],
        suggestedFollowups: [],
        isSaved: false,
        createdAt: new Date().toISOString(),
      };
      db.addMessage(userMsg);
      if (conv.title === 'New Research' || conv.title === 'New Chat') {
        db.updateConversation(req.userId!, conv.id, { title: parsed.data.question.trim().slice(0, 62) });
      }
    }

    // Strict pre-retrieval filtering: permissions, case, selected sources, approved, non-deleted, jurisdiction, dates
    const eligibleChunks = db.getActiveChunksForCase(req.userId!, conv.caseId, {
      selectedSourceIds: activeSourceIds,
      jurisdiction: parsed.data.jurisdictionFilter,
      dateFrom: parsed.data.dateFrom,
      dateTo: parsed.data.dateTo,
    });

    // Combine latest user question + last user turn so follow-ups resolve naturally
    const prevUserTurn = [...history].reverse().find((m) => m.role === 'user')?.content || '';
    const retrievalQuery =
      parsed.data.question.length < 48 && prevUserTurn
        ? `${prevUserTurn} ${parsed.data.question}`
        : parsed.data.question;

    const useLocal = Boolean(parsed.data.useLocalSearchOnly) || user.settings.retrievalMode === 'local';
    const { results, usedEmbeddings } = await retrieveHybridEvidence({
      query: retrievalQuery,
      chunks: eligibleChunks,
      useSemantic: !useLocal && isGeminiConfigured(),
      topK: 10,
    });

    let generated;
    if (useLocal) {
      generated = runLocalSearchAnswer({ question: parsed.data.question, evidence: results });
    } else if (!isGeminiConfigured()) {
      generated = runLocalSearchAnswer({
        question: parsed.data.question,
        evidence: results,
        reason: 'GEMINI_API_KEY is not configured on the server yet',
      });
    } else {
      try {
        generated = await generateVerifiedAnswerWithGemini({
          question: parsed.data.question,
          language,
          modelId: user.settings.selectedModel,
          history,
          evidence: results,
          usedEmbeddings,
        });
      } catch (err) {
        const friendly = formatFriendlyGeminiError(err);
        res.status(502).json({
          error: friendly,
          canFallbackToLocal: true,
        });
        return;
      }
    }

    const assistantMsg = {
      id: `msg_${crypto.randomUUID().slice(0, 12)}`,
      conversationId: conv.id,
      caseId: conv.caseId,
      role: 'assistant' as const,
      content: generated.content,
      language,
      modelUsed: generated.modelUsed,
      retrievalEngine: generated.retrievalEngine,
      claims: generated.claims,
      citations: generated.citations,
      contraryEvidence: generated.contraryEvidence,
      gaps: generated.gaps,
      suggestedFollowups: generated.suggestedFollowups,
      omittedClaimCount: generated.omittedClaimCount,
      isSaved: false,
      createdAt: new Date().toISOString(),
    };

    db.addMessage(assistantMsg);
    res.json({
      userMessage: userMsg,
      assistantMessage: assistantMsg,
      conversation: db.getConversation(req.userId!, conv.id),
    });
  });

  app.patch('/api/messages/:msgId', requireAuth, (req: AuthedRequest, res) => {
    const parsed = z.object({ content: z.string().min(1).max(16000) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Message text cannot be empty.' });
      return;
    }
    const updated = db.updateMessage(req.userId!, req.params.msgId, { content: parsed.data.content });
    if (!updated) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    res.json({ message: updated });
  });

  app.delete('/api/messages/:msgId', requireAuth, (req: AuthedRequest, res) => {
    const ok = db.deleteMessagePair(req.userId!, req.params.msgId);
    if (!ok) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // ---- Saved Answers ----
  app.get('/api/cases/:caseId/saved-answers', requireAuth, (req: AuthedRequest, res) => {
    if (!db.isCaseMember(req.userId!, req.params.caseId)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    res.json({ savedAnswers: db.listSavedAnswers(req.userId!, req.params.caseId) });
  });

  app.post('/api/cases/:caseId/saved-answers', requireAuth, (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        messageId: z.string().optional(),
        title: z.string().min(1).max(180),
        content: z.string().min(1),
        citations: z.array(z.any()).default([]),
        tags: z.array(z.string()).default([]),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a title and answer content to save.' });
      return;
    }
    const saved = db.saveAnswer(req.userId!, {
      caseId: req.params.caseId,
      messageId: parsed.data.messageId,
      title: parsed.data.title,
      content: parsed.data.content,
      citations: parsed.data.citations,
      tags: parsed.data.tags,
    });
    if (!saved) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    res.status(201).json({ savedAnswer: saved });
  });

  app.delete('/api/saved-answers/:id', requireAuth, (req: AuthedRequest, res) => {
    const ok = db.deleteSavedAnswer(req.userId!, req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Saved answer not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // ---- Templates ----
  app.get('/api/templates', requireAuth, (req: AuthedRequest, res) => {
    res.json({ templates: db.listTemplates(req.userId!) });
  });

  app.post('/api/templates', requireAuth, (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        name: z.string().min(2).max(100),
        category: z.string().max(40).default('Custom'),
        description: z.string().max(240).default(''),
        promptBody: z.string().min(10).max(2000),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a template name and prompt instructions.' });
      return;
    }
    const tpl = db.addTemplate(req.userId!, parsed.data);
    res.status(201).json({ template: tpl });
  });

  app.delete('/api/templates/:id', requireAuth, (req: AuthedRequest, res) => {
    const ok = db.deleteTemplate(req.userId!, req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Template not found or built-in.' });
      return;
    }
    res.json({ ok: true });
  });

  // ---- PDF & DOCX Exports (membership verified) ----
  app.post('/api/cases/:caseId/export', requireAuth, async (req: AuthedRequest, res) => {
    const c = db.getCaseForUser(req.userId!, req.params.caseId);
    if (!c) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const parsed = z
      .object({
        format: z.enum(['pdf', 'docx']),
        title: z.string().min(1).max(160),
        content: z.string().min(1),
        citations: z.array(z.any()).default([]),
        gaps: z.array(z.string()).default([]),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid export request.' });
      return;
    }

    const safeFile = sanitizeFileName(parsed.data.title).slice(0, 60);
    if (parsed.data.format === 'docx') {
      const buf = await generateDocxExport({
        title: parsed.data.title,
        caseTitle: c.title,
        content: parsed.data.content,
        citations: parsed.data.citations,
        gaps: parsed.data.gaps,
      });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFile}.docx"`);
      res.send(buf);
      return;
    }

    const buf = generatePdfExport({
      title: parsed.data.title,
      caseTitle: c.title,
      content: parsed.data.content,
      citations: parsed.data.citations,
      gaps: parsed.data.gaps,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFile}.pdf"`);
    res.send(buf);
  });

  // ---- Vite Middleware / Static Production Serving ----
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });

    // Vite 8 still serves a WebSocket-connecting @vite/client even with hmr/ws disabled
    // in middleware mode. Provide a clean, WebSocket-free client shim that keeps styles
    // and import.meta.hot calls working without triggering rejected WebSocket errors.
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheets = new Map();
export function updateStyle(id, content) {
  let style = sheets.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheets.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheets.get(id);
  if (style) {
    style.remove();
    sheets.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (!url) return url;
  return url.includes('?') ? url + '&' + queryToInject : url + '?' + queryToInject;
}
export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
    decline: noop,
  };
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LawBook AI server ready on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start LawBook AI server:', err);
  process.exit(1);
});
