import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  ChatMessage,
  Conversation,
  DocumentChunk,
  DocumentPage,
  IngestionJob,
  LegalCase,
  LegalDocument,
  ResearchTemplate,
  ResponseLanguage,
  RetrievalMode,
  SavedAnswer,
  UserProfile,
  WebSource,
} from '../src/types.ts';
import { BUILT_IN_TEMPLATES, buildSampleWorkspaceForUser } from './sampleData.ts';
import { hashPassword, resolveSafeSubpath } from './security.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const STORAGE_DIR = path.resolve(DATA_DIR, 'private_storage');
const DB_FILE = path.resolve(DATA_DIR, 'lawbook_store.json');

interface StoredUser extends UserProfile {
  passwordHash: string;
  resetToken?: string | null;
  resetExpiresAt?: number | null;
  settings: {
    selectedModel: string;
    retrievalMode: RetrievalMode;
    responseLanguage: ResponseLanguage;
    strictCitations: boolean;
  };
}

interface AuditEntry {
  id: string;
  userId: string;
  caseId: string | null;
  action: string;
  targetType: string;
  targetId?: string;
  timestamp: string;
}

interface DatabaseState {
  users: StoredUser[];
  cases: LegalCase[];
  documents: LegalDocument[];
  pages: DocumentPage[];
  chunks: DocumentChunk[];
  jobs: IngestionJob[];
  webSources: WebSource[];
  conversations: Conversation[];
  messages: ChatMessage[];
  savedAnswers: SavedAnswer[];
  templates: Array<ResearchTemplate & { userId?: string }>;
  auditLogs: AuditEntry[];
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() &&
      process.env.SUPABASE_SECRET_KEY?.trim()
  );
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function createSupabaseAdminClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SECRET_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(STORAGE_DIR)) fs.mkdirSync(STORAGE_DIR, { recursive: true });
}

class LawBookStore {
  private state: DatabaseState;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor() {
    ensureDirs();
    this.state = this.load();
  }

  private load(): DatabaseState {
    const empty: DatabaseState = {
      users: [],
      cases: [],
      documents: [],
      pages: [],
      chunks: [],
      jobs: [],
      webSources: [],
      conversations: [],
      messages: [],
      savedAnswers: [],
      templates: [],
      auditLogs: [],
    };
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf8');
        const parsed = JSON.parse(raw) as Partial<DatabaseState>;
        return { ...empty, ...parsed };
      }
    } catch {
      // Corrupt or unreadable file — start fresh safely
    }
    return empty;
  }

  persistSoon() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.persistNow();
    }, 80);
  }

  persistNow() {
    try {
      ensureDirs();
      const tmp = `${DB_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.state), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, DB_FILE);
    } catch {
      // Non-fatal persistence error in read-only environments
    }
  }

  // ---- Users & Auth ----
  findUserByEmail(email: string): StoredUser | undefined {
    const norm = email.trim().toLowerCase();
    return this.state.users.find((u) => u.email.toLowerCase() === norm);
  }

  findUserById(id: string): StoredUser | undefined {
    return this.state.users.find((u) => u.id === id);
  }

  toPublicUser(u: StoredUser): UserProfile {
    return {
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      roleLabel: u.roleLabel,
      preferredLanguage: u.preferredLanguage,
      emailVerified: u.emailVerified,
      createdAt: u.createdAt,
    };
  }

  createUser(params: {
    email: string;
    password: string;
    fullName: string;
    roleLabel: 'lawyer' | 'student' | 'researcher';
    seedSample?: boolean;
  }): StoredUser {
    const user: StoredUser = {
      id: `usr_${crypto.randomUUID().slice(0, 12)}`,
      email: params.email.trim().toLowerCase(),
      passwordHash: hashPassword(params.password),
      fullName: params.fullName.trim() || params.email.split('@')[0],
      roleLabel: params.roleLabel,
      preferredLanguage: 'English',
      emailVerified: true,
      createdAt: new Date().toISOString(),
      settings: {
        selectedModel: 'gemini-helium',
        retrievalMode: 'hybrid',
        responseLanguage: 'English',
        strictCitations: true,
      },
    };
    this.state.users.push(user);
    if (params.seedSample !== false) {
      this.seedSampleCaseForUser(user.id);
    }
    this.logAudit(user.id, null, 'user_registered', 'user', user.id);
    this.persistNow();
    return user;
  }

  ensureDemoUser(): StoredUser {
    const demoEmail = 'student.demo@lawbook.local';
    let user = this.findUserByEmail(demoEmail);
    if (!user) {
      user = this.createUser({
        email: demoEmail,
        password: crypto.randomBytes(24).toString('hex'),
        fullName: 'Adv. Priya Sharma (Demo)',
        roleLabel: 'lawyer',
        seedSample: true,
      });
    }
    return user;
  }

  updateUserPassword(userId: string, newPassword: string) {
    const user = this.findUserById(userId);
    if (!user) return;
    user.passwordHash = hashPassword(newPassword);
    user.resetToken = null;
    user.resetExpiresAt = null;
    this.logAudit(userId, null, 'password_updated', 'user', userId);
    this.persistSoon();
  }

  setResetToken(userId: string, token: string, ttlMinutes = 30) {
    const user = this.findUserById(userId);
    if (!user) return;
    user.resetToken = token;
    user.resetExpiresAt = Date.now() + ttlMinutes * 60_000;
    this.persistSoon();
  }

  findUserByResetToken(token: string): StoredUser | undefined {
    return this.state.users.find(
      (u) => u.resetToken === token && (u.resetExpiresAt ?? 0) > Date.now()
    );
  }

  updateSettings(
    userId: string,
    patch: Partial<StoredUser['settings']> & { fullName?: string; roleLabel?: UserProfile['roleLabel'] }
  ) {
    const user = this.findUserById(userId);
    if (!user) return null;
    if (patch.selectedModel) user.settings.selectedModel = patch.selectedModel;
    if (patch.retrievalMode) user.settings.retrievalMode = patch.retrievalMode;
    if (patch.responseLanguage) {
      user.settings.responseLanguage = patch.responseLanguage;
      user.preferredLanguage = patch.responseLanguage;
    }
    if (typeof patch.strictCitations === 'boolean') {
      user.settings.strictCitations = patch.strictCitations;
    }
    if (patch.fullName !== undefined) user.fullName = patch.fullName.trim();
    if (patch.roleLabel) user.roleLabel = patch.roleLabel;
    this.persistSoon();
    return user;
  }

  seedSampleCaseForUser(userId: string): LegalCase {
    const seeded = buildSampleWorkspaceForUser(userId);
    this.state.cases.unshift(seeded.sampleCase);
    this.state.documents.push(...seeded.documents);
    this.state.pages.push(...seeded.pages);
    this.state.chunks.push(...seeded.chunks);
    this.state.webSources.push(...seeded.webSources);
    this.state.conversations.unshift(...seeded.conversations);
    this.state.messages.push(...seeded.messages);
    this.state.savedAnswers.unshift(...seeded.savedAnswers);
    this.logAudit(userId, seeded.sampleCase.id, 'sample_case_seeded', 'case', seeded.sampleCase.id);
    this.persistSoon();
    return seeded.sampleCase;
  }

  // ---- Cases (Strict Membership Checks) ----
  isCaseMember(userId: string, caseId: string): boolean {
    const c = this.state.cases.find((item) => item.id === caseId);
    if (!c) return false;
    return c.ownerId === userId || c.memberIds.includes(userId);
  }

  listCasesForUser(userId: string): LegalCase[] {
    return this.state.cases.filter((c) => !c.archived && (c.ownerId === userId || c.memberIds.includes(userId)));
  }

  getCaseForUser(userId: string, caseId: string): LegalCase | null {
    const c = this.state.cases.find((item) => item.id === caseId);
    if (!c || (c.ownerId !== userId && !c.memberIds.includes(userId))) return null;
    return c;
  }

  createCase(
    userId: string,
    input: { title: string; matterCode?: string; jurisdiction?: string; courtOrForum?: string; description?: string; filingDate?: string | null }
  ): LegalCase {
    const now = new Date().toISOString();
    const newCase: LegalCase = {
      id: `case_${crypto.randomUUID().slice(0, 12)}`,
      ownerId: userId,
      title: input.title.trim(),
      matterCode: (input.matterCode || `MAT/${new Date().getFullYear()}/${Math.floor(100 + Math.random() * 899)}`).trim(),
      jurisdiction: (input.jurisdiction || 'India — Central').trim(),
      courtOrForum: (input.courtOrForum || '').trim(),
      description: (input.description || '').trim(),
      filingDate: input.filingDate || null,
      isSample: false,
      archived: false,
      memberIds: [userId],
      createdAt: now,
      updatedAt: now,
    };
    this.state.cases.unshift(newCase);
    this.logAudit(userId, newCase.id, 'case_created', 'case', newCase.id);
    this.persistSoon();
    return newCase;
  }

  deleteCase(userId: string, caseId: string): boolean {
    const c = this.getCaseForUser(userId, caseId);
    if (!c || c.ownerId !== userId) return false;
    this.state.cases = this.state.cases.filter((item) => item.id !== caseId);
    this.state.documents = this.state.documents.filter((d) => d.caseId !== caseId);
    this.state.pages = this.state.pages.filter((p) => p.caseId !== caseId);
    this.state.chunks = this.state.chunks.filter((ch) => ch.caseId !== caseId);
    this.state.jobs = this.state.jobs.filter((j) => j.caseId !== caseId);
    this.state.webSources = this.state.webSources.filter((w) => w.caseId !== caseId);
    this.state.conversations = this.state.conversations.filter((cv) => cv.caseId !== caseId);
    this.state.messages = this.state.messages.filter((m) => m.caseId !== caseId);
    this.state.savedAnswers = this.state.savedAnswers.filter((s) => s.caseId !== caseId);
    this.logAudit(userId, caseId, 'case_deleted', 'case', caseId);
    this.persistSoon();
    return true;
  }

  // ---- Documents & Private Storage ----
  listDocuments(userId: string, caseId: string): LegalDocument[] {
    if (!this.isCaseMember(userId, caseId)) return [];
    return this.state.documents
      .filter((d) => d.caseId === caseId && d.status !== 'deleted' && !d.deletedAt)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  getDocument(userId: string, docId: string): LegalDocument | null {
    const d = this.state.documents.find((item) => item.id === docId && !item.deletedAt && item.status !== 'deleted');
    if (!d || !this.isCaseMember(userId, d.caseId)) return null;
    return d;
  }

  findDuplicate(caseId: string, sha256: string): LegalDocument | undefined {
    return this.state.documents.find(
      (d) => d.caseId === caseId && d.contentSha256 === sha256 && !d.deletedAt && d.status !== 'deleted'
    );
  }

  addDocument(doc: LegalDocument) {
    this.state.documents.unshift(doc);
    this.persistSoon();
  }

  updateDocument(docId: string, patch: Partial<LegalDocument>): LegalDocument | null {
    const idx = this.state.documents.findIndex((d) => d.id === docId);
    if (idx < 0) return null;
    this.state.documents[idx] = {
      ...this.state.documents[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.persistSoon();
    return this.state.documents[idx];
  }

  // Immediate disable and purge of derived pages, chunks, jobs, and binary file
  deleteDocumentAndPurge(userId: string, docId: string): boolean {
    const doc = this.getDocument(userId, docId);
    if (!doc) return false;
    doc.status = 'deleted';
    doc.isApproved = false;
    doc.deletedAt = new Date().toISOString();

    this.state.pages = this.state.pages.filter((p) => p.documentId !== docId);
    this.state.chunks = this.state.chunks.filter((c) => c.documentId !== docId);
    this.state.jobs = this.state.jobs.filter((j) => j.documentId !== docId);
    this.state.documents = this.state.documents.filter((d) => d.id !== docId);

    // Strip deleted doc from conversation selected sources
    for (const conv of this.state.conversations) {
      if (conv.caseId === doc.caseId) {
        conv.selectedSourceIds = conv.selectedSourceIds.filter((id) => id !== docId);
      }
    }

    // Remove private stored file if present
    try {
      const target = resolveSafeSubpath(STORAGE_DIR, doc.caseId, doc.id);
      if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }

    this.logAudit(userId, doc.caseId, 'document_deleted_purged', 'document', docId);
    this.persistNow();
    return true;
  }

  savePrivateFile(caseId: string, docId: string, safeFileName: string, buffer: Buffer): string {
    const dir = resolveSafeSubpath(STORAGE_DIR, caseId, docId);
    fs.mkdirSync(dir, { recursive: true });
    const filePath = resolveSafeSubpath(dir, safeFileName);
    fs.writeFileSync(filePath, buffer, { mode: 0o600 });
    return filePath;
  }

  readPrivateFile(caseId: string, docId: string, safeFileName: string): Buffer | null {
    try {
      const filePath = resolveSafeSubpath(STORAGE_DIR, caseId, docId, safeFileName);
      if (!fs.existsSync(filePath)) return null;
      return fs.readFileSync(filePath);
    } catch {
      return null;
    }
  }

  // ---- Pages & Chunks ----
  getPages(userId: string, docId: string): DocumentPage[] {
    const doc = this.getDocument(userId, docId);
    if (!doc) return [];
    return this.state.pages
      .filter((p) => p.documentId === docId && p.version === doc.version)
      .sort((a, b) => a.pageNumber - b.pageNumber);
  }

  replaceDocumentDerivedData(docId: string, version: number, pages: DocumentPage[], chunks: DocumentChunk[]) {
    this.state.pages = this.state.pages.filter((p) => !(p.documentId === docId && p.version === version));
    this.state.chunks = this.state.chunks.filter((c) => !(c.documentId === docId && c.version === version));
    this.state.pages.push(...pages);
    this.state.chunks.push(...chunks);
    this.persistSoon();
  }

  updatePageText(userId: string, docId: string, pageNumber: number, cleanedText: string): DocumentPage | null {
    const doc = this.getDocument(userId, docId);
    if (!doc) return null;
    const page = this.state.pages.find(
      (p) => p.documentId === docId && p.version === doc.version && p.pageNumber === pageNumber
    );
    if (!page) return null;
    page.cleanedText = cleanedText;
    page.isCorrected = true;
    page.ocrEngine = 'manual_correction';
    page.updatedAt = new Date().toISOString();

    // Also update matching chunk content so future citations stay aligned
    for (const chunk of this.state.chunks) {
      if (chunk.documentId === docId && chunk.version === doc.version && chunk.pageNumber === pageNumber) {
        chunk.content = cleanedText;
      }
    }
    this.logAudit(userId, doc.caseId, 'page_text_corrected', 'document', docId);
    this.persistSoon();
    return page;
  }

  getActiveChunksForCase(
    userId: string,
    caseId: string,
    opts?: { selectedSourceIds?: string[]; jurisdiction?: string; dateFrom?: string; dateTo?: string }
  ): Array<DocumentChunk & { documentTitle: string; category: LegalDocument['category']; sourceUrl?: string }> {
    if (!this.isCaseMember(userId, caseId)) return [];
    const activeDocs = this.listDocuments(userId, caseId).filter((d) => d.status === 'ready' && d.isApproved);
    const selectedSet =
      opts?.selectedSourceIds && opts.selectedSourceIds.length > 0 ? new Set(opts.selectedSourceIds) : null;

    const docMap = new Map<string, LegalDocument>();
    for (const d of activeDocs) {
      if (selectedSet && !selectedSet.has(d.id)) continue;
      if (opts?.jurisdiction && opts.jurisdiction.trim() && !d.jurisdiction.toLowerCase().includes(opts.jurisdiction.trim().toLowerCase())) {
        continue;
      }
      if (opts?.dateFrom && d.documentDate && d.documentDate < opts.dateFrom) continue;
      if (opts?.dateTo && d.documentDate && d.documentDate > opts.dateTo) continue;
      docMap.set(d.id, d);
    }

    return this.state.chunks
      .filter((ch) => {
        const d = docMap.get(ch.documentId);
        return Boolean(d && ch.version === d.version);
      })
      .map((ch) => {
        const d = docMap.get(ch.documentId)!;
        return {
          ...ch,
          documentTitle: d.title,
          category: d.category,
          sourceUrl: d.sourceUrl,
        };
      });
  }

  getChunkById(userId: string, chunkId: string): (DocumentChunk & { doc: LegalDocument }) | null {
    const ch = this.state.chunks.find((c) => c.id === chunkId);
    if (!ch) return null;
    const doc = this.getDocument(userId, ch.documentId);
    if (!doc || !doc.isApproved || doc.status !== 'ready' || ch.version !== doc.version) return null;
    return { ...ch, doc };
  }

  // ---- Jobs ----
  addJob(job: IngestionJob) {
    this.state.jobs.unshift(job);
    this.persistSoon();
  }

  updateJob(jobId: string, patch: Partial<IngestionJob>) {
    const idx = this.state.jobs.findIndex((j) => j.id === jobId);
    if (idx < 0) return;
    this.state.jobs[idx] = {
      ...this.state.jobs[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.persistSoon();
  }

  listJobsForCase(userId: string, caseId: string): IngestionJob[] {
    if (!this.isCaseMember(userId, caseId)) return [];
    return this.state.jobs.filter((j) => j.caseId === caseId).slice(0, 30);
  }

  // ---- Web Sources ----
  listWebSources(userId: string, caseId: string): WebSource[] {
    if (!this.isCaseMember(userId, caseId)) return [];
    return this.state.webSources.filter((w) => w.caseId === caseId);
  }

  addWebSource(source: WebSource) {
    this.state.webSources.unshift(source);
    this.persistSoon();
  }

  updateWebSource(userId: string, webId: string, patch: Partial<WebSource>): WebSource | null {
    const idx = this.state.webSources.findIndex((w) => w.id === webId);
    if (idx < 0) return null;
    if (!this.isCaseMember(userId, this.state.webSources[idx].caseId)) return null;
    this.state.webSources[idx] = { ...this.state.webSources[idx], ...patch };
    this.persistSoon();
    return this.state.webSources[idx];
  }

  deleteWebSource(userId: string, webId: string): boolean {
    const item = this.state.webSources.find((w) => w.id === webId);
    if (!item || !this.isCaseMember(userId, item.caseId)) return false;
    this.state.webSources = this.state.webSources.filter((w) => w.id !== webId);
    this.persistSoon();
    return true;
  }

  // ---- Conversations & Messages ----
  listConversations(userId: string, caseId: string, query?: string): Conversation[] {
    if (!this.isCaseMember(userId, caseId)) return [];
    const q = (query || '').trim().toLowerCase();
    return this.state.conversations
      .filter((cv) => {
        if (cv.caseId !== caseId) return false;
        if (!q) return true;
        if (cv.title.toLowerCase().includes(q)) return true;
        return this.state.messages.some(
          (m) => m.conversationId === cv.id && m.content.toLowerCase().includes(q)
        );
      })
      .map((cv) => ({
        ...cv,
        messageCount: this.state.messages.filter((m) => m.conversationId === cv.id).length,
      }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  getConversation(userId: string, convId: string): Conversation | null {
    const cv = this.state.conversations.find((c) => c.id === convId);
    if (!cv || !this.isCaseMember(userId, cv.caseId)) return null;
    return cv;
  }

  createConversation(userId: string, caseId: string, title?: string, selectedSourceIds?: string[]): Conversation | null {
    if (!this.isCaseMember(userId, caseId)) return null;
    const now = new Date().toISOString();
    const conv: Conversation = {
      id: `conv_${crypto.randomUUID().slice(0, 12)}`,
      caseId,
      title: (title || 'New Research').trim().slice(0, 100),
      selectedSourceIds: selectedSourceIds ?? this.listDocuments(userId, caseId).map((d) => d.id),
      researchMode: 'chat',
      createdAt: now,
      updatedAt: now,
      messageCount: 0,
    };
    this.state.conversations.unshift(conv);
    this.persistSoon();
    return conv;
  }

  updateConversation(userId: string, convId: string, patch: Partial<Pick<Conversation, 'title' | 'selectedSourceIds'>>): Conversation | null {
    const cv = this.getConversation(userId, convId);
    if (!cv) return null;
    if (patch.title !== undefined) cv.title = patch.title.trim().slice(0, 100) || 'New Research';
    if (patch.selectedSourceIds !== undefined) {
      // Enforce that all selected source IDs actually belong to this case
      const allowed = new Set(this.listDocuments(userId, cv.caseId).map((d) => d.id));
      cv.selectedSourceIds = patch.selectedSourceIds.filter((id) => allowed.has(id));
    }
    cv.updatedAt = new Date().toISOString();
    this.persistSoon();
    return cv;
  }

  deleteConversation(userId: string, convId: string): boolean {
    const cv = this.getConversation(userId, convId);
    if (!cv) return false;
    this.state.conversations = this.state.conversations.filter((c) => c.id !== convId);
    this.state.messages = this.state.messages.filter((m) => m.conversationId !== convId);
    this.persistSoon();
    return true;
  }

  getMessages(userId: string, convId: string): ChatMessage[] {
    const cv = this.getConversation(userId, convId);
    if (!cv) return [];
    return this.state.messages
      .filter((m) => m.conversationId === convId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  addMessage(msg: ChatMessage) {
    this.state.messages.push(msg);
    const cv = this.state.conversations.find((c) => c.id === msg.conversationId);
    if (cv) {
      cv.updatedAt = msg.createdAt;
      cv.messageCount = this.state.messages.filter((m) => m.conversationId === cv.id).length;
    }
    this.persistSoon();
  }

  updateMessage(userId: string, messageId: string, patch: Partial<Pick<ChatMessage, 'content' | 'isSaved'>>): ChatMessage | null {
    const msg = this.state.messages.find((m) => m.id === messageId);
    if (!msg || !this.isCaseMember(userId, msg.caseId)) return null;
    if (patch.content !== undefined) msg.content = patch.content;
    if (typeof patch.isSaved === 'boolean') msg.isSaved = patch.isSaved;
    this.persistSoon();
    return msg;
  }

  deleteMessagePair(userId: string, messageId: string): boolean {
    const msg = this.state.messages.find((m) => m.id === messageId);
    if (!msg || !this.isCaseMember(userId, msg.caseId)) return false;
    this.state.messages = this.state.messages.filter((m) => m.id !== messageId);
    this.persistSoon();
    return true;
  }

  // ---- Saved Answers ----
  listSavedAnswers(userId: string, caseId: string): SavedAnswer[] {
    if (!this.isCaseMember(userId, caseId)) return [];
    return this.state.savedAnswers
      .filter((s) => s.caseId === caseId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  saveAnswer(userId: string, input: Omit<SavedAnswer, 'id' | 'createdAt'>): SavedAnswer | null {
    if (!this.isCaseMember(userId, input.caseId)) return null;
    const saved: SavedAnswer = {
      ...input,
      id: `sav_${crypto.randomUUID().slice(0, 12)}`,
      createdAt: new Date().toISOString(),
    };
    this.state.savedAnswers.unshift(saved);
    if (input.messageId) {
      this.updateMessage(userId, input.messageId, { isSaved: true });
    }
    this.persistSoon();
    return saved;
  }

  deleteSavedAnswer(userId: string, savedId: string): boolean {
    const item = this.state.savedAnswers.find((s) => s.id === savedId);
    if (!item || !this.isCaseMember(userId, item.caseId)) return false;
    this.state.savedAnswers = this.state.savedAnswers.filter((s) => s.id !== savedId);
    this.persistSoon();
    return true;
  }

  // ---- Templates ----
  listTemplates(userId: string): ResearchTemplate[] {
    const custom = this.state.templates.filter((t) => t.userId === userId);
    return [...BUILT_IN_TEMPLATES, ...custom.map(({ userId: _u, ...rest }) => rest)];
  }

  addTemplate(userId: string, input: { name: string; category: string; description: string; promptBody: string }): ResearchTemplate {
    const tpl = {
      id: `tpl_${crypto.randomUUID().slice(0, 12)}`,
      userId,
      name: input.name.trim(),
      category: input.category.trim() || 'Custom',
      description: input.description.trim() || 'Custom legal research prompt',
      promptBody: input.promptBody.trim(),
      isBuiltIn: false,
    };
    this.state.templates.unshift(tpl);
    this.persistSoon();
    const { userId: _u, ...pub } = tpl;
    return pub;
  }

  deleteTemplate(userId: string, tplId: string): boolean {
    const found = this.state.templates.find((t) => t.id === tplId && t.userId === userId);
    if (!found) return false;
    this.state.templates = this.state.templates.filter((t) => t.id !== tplId);
    this.persistSoon();
    return true;
  }

  // ---- Audit (metadata only, never secrets or document contents) ----
  logAudit(userId: string, caseId: string | null, action: string, targetType: string, targetId?: string) {
    this.state.auditLogs.push({
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      userId,
      caseId,
      action,
      targetType,
      targetId,
      timestamp: new Date().toISOString(),
    });
    if (this.state.auditLogs.length > 500) {
      this.state.auditLogs = this.state.auditLogs.slice(-500);
    }
  }
}

export const db = new LawBookStore();
