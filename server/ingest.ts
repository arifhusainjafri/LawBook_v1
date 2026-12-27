import crypto from 'crypto';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import type {
  DocCategory,
  DocumentChunk,
  DocumentPage,
  LegalDocument,
  UncertaintyFlag,
} from '../src/types.ts';
import { analyzeScannedImageWithGemini, embedTexts, transcribeMediaWithGemini } from './gemini.ts';
import { db } from './store.ts';

function uid(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
}

// Suppress watermark lines, repeated headers, broken scan fragments, and raw signature underscores
export function cleanExtractedLegalText(raw: string): { cleaned: string; noiseSuppressed: boolean } {
  const lines = raw.split(/\r?\n/);
  const freq = new Map<string, number>();
  for (const line of lines) {
    const norm = line.trim();
    if (norm.length >= 8 && norm.length <= 90) {
      freq.set(norm, (freq.get(norm) ?? 0) + 1);
    }
  }

  let noiseSuppressed = false;
  const kept: string[] = [];

  for (const line of lines) {
    const t = line.trim();
    if (!t) {
      kept.push('');
      continue;
    }

    // Watermark / repeated header suppression
    if (
      /^(CONFIDENTIAL|DRAFT\s+COPY|DO\s+NOT\s+DISTRIBUTE|SCAN\s+WATERMARK|WITHOUT\s+PREJUDICE\s+WATERMARK)/i.test(t) &&
      t.length < 70
    ) {
      noiseSuppressed = true;
      continue;
    }
    if (/^Page\s+\d+\s+of\s+\d+$/i.test(t)) {
      noiseSuppressed = true;
      continue;
    }
    if ((freq.get(t) ?? 0) >= 3 && t.length < 70) {
      noiseSuppressed = true;
      continue;
    }
    // Broken OCR symbol fragments
    if (/^[~|=_*#\\/\-\s]{5,}$/.test(t)) {
      noiseSuppressed = true;
      continue;
    }

    // Rejoin broken hyphenated scan words cautiously (avoiding real legal compounds)
    const rejoined = t.replace(/\b(par|not|termi|agree|pay|docu|execu)-\s*(ty|ice|nate|ment|able|ments|tion)\b/gi, '$1$2');
    if (rejoined !== t) noiseSuppressed = true;
    kept.push(rejoined);
  }

  const cleaned = kept
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { cleaned: cleaned || raw.trim(), noiseSuppressed };
}

export function detectUncertaintyFlags(text: string, pageNumber: number, noiseSuppressed: boolean): UncertaintyFlag[] {
  const flags: UncertaintyFlag[] = [];

  if (noiseSuppressed) {
    flags.push({
      id: uid('flg'),
      kind: 'ocr_noise',
      snippet: 'Repeated watermarks, page headers, or scan fragments removed from answer text.',
      reason: 'Original text is preserved separately under Raw OCR view.',
      pageNumber,
      resolved: true,
    });
  }

  // Blank or missing price lines
  if (/(\[blank\]|\[amount[^\]]*\]|₹\s*_{2,}|INR\s*_{2,}|left blank|not specified|TBD)/i.test(text)) {
    const match = text.match(/[^\n]{0,45}(\[blank\]|\[amount[^\]]*\]|₹\s*_{2,}|INR\s*_{2,}|left blank|not specified)[^\n]{0,45}/i);
    flags.push({
      id: uid('flg'),
      kind: 'missing_price',
      snippet: (match?.[0] || 'Blank pricing field detected').trim(),
      reason: 'Missing or blank price detected. Never guess or estimate missing amounts.',
      pageNumber,
      resolved: false,
    });
  }

  // Ambiguous amounts or illegible text
  if (/(smudge|illegible|unclear|\?\?\?|could read|either\s+₹|or\s+INR)/i.test(text)) {
    const match = text.match(/[^\n]{0,45}(smudge|illegible|unclear|\?\?\?|could read)[^\n]{0,55}/i);
    flags.push({
      id: uid('flg'),
      kind: 'amount',
      snippet: (match?.[0] || 'Uncertain or smudged text detected').trim(),
      reason: 'Review this name, date, or rupee amount against the original page.',
      pageNumber,
      resolved: false,
    });
  }

  // Unsigned execution block
  if (/(signature\s*:\s*_{3,}|no signatures|unstamped|not signed|unsigned)/i.test(text)) {
    const match = text.match(/[^\n]{0,45}(signature\s*:\s*_{3,}|no signatures|unstamped|not signed|unsigned)[^\n]{0,45}/i);
    flags.push({
      id: uid('flg'),
      kind: 'signature',
      snippet: (match?.[0] || 'Unverified or blank signature block').trim(),
      reason: 'Execution cannot be inferred from a blank or unstamped signature block.',
      pageNumber,
      resolved: false,
    });
  }

  return flags;
}

export function classifyLegalDocument(title: string, text: string, mimeType: string): DocCategory {
  if (mimeType.startsWith('audio/') || mimeType.startsWith('video/')) return 'media';
  if (mimeType.includes('spreadsheet') || mimeType.includes('excel') || mimeType === 'text/csv') return 'spreadsheet';
  const hay = `${title}\n${text.slice(0, 2000)}`.toLowerCase();
  if (/(agreement|contract|addendum|memorandum of understanding|mou|lease deed|sla|indemnity|parties shall)/.test(hay)) {
    return 'agreement';
  }
  if (/(act no\.|enacted by parliament|section \d+\.|bare act|ordinance|rules, \d{4}|gazette)/.test(hay)) {
    return 'legislation';
  }
  if (/(hon'ble|supreme court|high court|judgment|petitioner|respondent|writ petition|coram|held that)/.test(hay)) {
    return 'judgment';
  }
  if (/(legal notice|reply to notice|affidavit|plaint|written statement|arbitration claim|deposition)/.test(hay)) {
    return 'case_record';
  }
  return 'note';
}

export function estimateTextQuality(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0.1;
  const weirdChars = (trimmed.match(/[^\x20-\x7E\u0900-\u097F₹\n\r\t°–—'"“”‘’]/g) || []).length;
  const ratio = Math.min(weirdChars / Math.max(trimmed.length, 1), 1);
  return Math.max(0.2, Math.min(0.99, Number((0.98 - ratio * 1.4).toFixed(2))));
}

function splitIntoChunks(
  doc: LegalDocument,
  pages: DocumentPage[]
): DocumentChunk[] {
  const chunks: DocumentChunk[] = [];
  let idx = 0;

  for (const page of pages) {
    const text = page.cleanedText.trim();
    if (!text) continue;

    // Split along clause / section / paragraph boundaries keeping provisos attached
    const paragraphs = text.split(/\n{2,}/);
    let buffer = '';
    let bufferStart = 0;
    let cursor = 0;

    const flush = (content: string, startOffset: number) => {
      const trimmed = content.trim();
      if (!trimmed) return;
      const heading = trimmed.split('\n')[0].slice(0, 72);
      chunks.push({
        id: uid('chk'),
        documentId: doc.id,
        caseId: doc.caseId,
        version: doc.version,
        chunkIndex: idx++,
        clauseLabel: heading || `Page ${page.pageNumber} Section ${idx}`,
        hasProviso: /\b(provided that|notwithstanding|subject to|except that)\b/i.test(trimmed),
        hasNegation: /\b(not|no|shall not|never|cannot|neither|unless|without)\b/i.test(trimmed),
        content: trimmed,
        rawContent: page.rawOcrText.slice(startOffset, startOffset + trimmed.length) || trimmed,
        pageNumber: page.pageNumber,
        startOffset,
        endOffset: startOffset + trimmed.length,
        bbox: page.coordinates[0] || { x: 6, y: 18, w: 88, h: 48, label: `Page ${page.pageNumber}` },
        timestampStartSec: page.mediaStartSec,
        timestampEndSec: page.mediaEndSec,
        jurisdiction: doc.jurisdiction,
        documentDate: doc.documentDate,
        uncertaintyFlags: page.uncertaintyFlags,
      });
    };

    for (const para of paragraphs) {
      const isProvisoPara = /^(provided|however|notwithstanding|note:|exception)/i.test(para.trim());
      if (buffer && buffer.length + para.length > 1300 && !isProvisoPara) {
        flush(buffer, bufferStart);
        buffer = para;
        bufferStart = cursor;
      } else {
        if (!buffer) bufferStart = cursor;
        buffer = buffer ? `${buffer}\n\n${para}` : para;
      }
      cursor += para.length + 2;
    }
    if (buffer) flush(buffer, bufferStart);
  }

  return chunks;
}

// Lightweight native PDF text extraction fallback (handles uncompressed text streams cleanly)
function extractBasicPdfText(buffer: Buffer): string[] {
  const latin = buffer.toString('latin1');
  const pagesRaw = latin.split(/\/Type\s*\/Page\b/);
  const extracted: string[] = [];

  for (let i = 1; i < pagesRaw.length; i++) {
    const slice = pagesRaw[i];
    const matches = slice.match(/\(([^()\\]{2,200})\)\s*Tj|\[([^\]]{2,400})\]\s*TJ/g) || [];
    const text = matches
      .map((m) =>
        m
          .replace(/Tj|TJ/g, '')
          .replace(/[[\]()]/g, ' ')
          .replace(/\\\d{3}/g, ' ')
      )
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) extracted.push(text);
  }

  if (extracted.length > 0) return extracted;
  // Last-resort printable UTF-8 slice for simple text PDFs
  const readable = buffer
    .toString('utf8')
    .replace(/[^\x20-\x7E\u0900-\u097F\n\r]/g, ' ')
    .replace(/\s{3,}/g, ' ')
    .trim();
  const plausible = readable.length > 60 && !readable.startsWith('%PDF-');
  return [plausible ? readable.slice(0, 12000) : ''];
}

export async function runIngestionJob(params: {
  jobId: string;
  doc: LegalDocument;
  buffer?: Buffer;
  rawTextInput?: string;
  model?: string;
}) {
  const { jobId, doc, buffer, rawTextInput, model } = params;
  const maxAttempts = 3;

  db.updateDocument(doc.id, { status: 'processing', errorMessage: null });
  db.updateJob(jobId, { status: 'running', progress: 15, currentStep: 'Extracting content by page', attempts: 1 });

  let lastErr: Error | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const pageTexts: Array<{
        raw: string;
        cleaned?: string;
        ocrEngine: DocumentPage['ocrEngine'];
        quality: number;
        flags?: UncertaintyFlag[];
        mediaStartSec?: number;
        mediaEndSec?: number;
      }> = [];

      if (rawTextInput && rawTextInput.trim()) {
        const blocks = rawTextInput.split(/\f|\n-{5,}\s*PAGE\s+\d+\s*-{5,}\n/i).filter((b) => b.trim());
        for (const block of blocks.length ? blocks : [rawTextInput]) {
          pageTexts.push({ raw: block, ocrEngine: 'native', quality: estimateTextQuality(block) });
        }
      } else if (buffer) {
        if (doc.mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
          const result = await mammoth.extractRawText({ buffer });
          const text = result.value || '';
          const parts = text.match(/[\s\S]{1,3500}/g) || [text];
          for (const part of parts) {
            pageTexts.push({ raw: part, ocrEngine: 'native', quality: estimateTextQuality(part) });
          }
        } else if (
          doc.mimeType.includes('spreadsheet') ||
          doc.mimeType.includes('excel') ||
          doc.mimeType === 'text/csv'
        ) {
          const wb = XLSX.read(buffer, { type: 'buffer' });
          for (const sheetName of wb.SheetNames) {
            const csv = XLSX.utils.sheet_to_csv(wb.Sheets[sheetName]);
            const raw = `Sheet: ${sheetName}\n${csv}`;
            pageTexts.push({ raw, ocrEngine: 'native', quality: 0.98 });
          }
        } else if (doc.mimeType.startsWith('text/')) {
          const txt = buffer.toString('utf8');
          const parts = txt.match(/[\s\S]{1,3500}/g) || [txt];
          for (const part of parts) {
            pageTexts.push({ raw: part, ocrEngine: 'native', quality: estimateTextQuality(part) });
          }
        } else if (doc.mimeType.startsWith('image/')) {
          db.updateJob(jobId, { progress: 35, currentStep: 'Reading scanned image carefully with Gemini vision' });
          try {
            const vision = await analyzeScannedImageWithGemini({
              base64: buffer.toString('base64'),
              mimeType: doc.mimeType,
              model,
            });
            pageTexts.push({
              raw: vision.rawText,
              cleaned: vision.cleanedText,
              ocrEngine: 'gemini_vision',
              quality: vision.qualityScore,
              flags: vision.uncertaintyFlags,
            });
          } catch (visionErr) {
            const msg = visionErr instanceof Error ? visionErr.message : 'Vision OCR unavailable';
            pageTexts.push({
              raw: `[Image uploaded: ${doc.fileName}. Automatic OCR could not complete: ${msg}. You can paste or correct the text manually in the Source Viewer.]`,
              ocrEngine: 'native',
              quality: 0.25,
              flags: [
                {
                  id: uid('flg'),
                  kind: 'ocr_noise',
                  snippet: 'Image OCR needs manual review or live Gemini connection',
                  reason: msg,
                  pageNumber: 1,
                  resolved: false,
                },
              ],
            });
          }
        } else if (doc.mimeType.startsWith('audio/') || doc.mimeType.startsWith('video/')) {
          db.updateJob(jobId, { progress: 35, currentStep: 'Transcribing audio/video with timestamps' });
          try {
            const tx = await transcribeMediaWithGemini({
              base64: buffer.toString('base64'),
              mimeType: doc.mimeType,
            });
            pageTexts.push({
              raw: tx.transcript,
              cleaned: tx.transcript,
              ocrEngine: 'transcript',
              quality: 0.9,
              mediaStartSec: 0,
              mediaEndSec: tx.durationEstimateSec,
            });
          } catch (txErr) {
            const msg = txErr instanceof Error ? txErr.message : 'Transcription unavailable';
            pageTexts.push({
              raw: `[Media uploaded: ${doc.fileName}. Transcription could not run: ${msg}. You can paste a timestamped transcript in Edit/Correct Text.]`,
              ocrEngine: 'transcript',
              quality: 0.2,
            });
          }
        } else if (doc.mimeType === 'application/pdf') {
          const pdfPages = extractBasicPdfText(buffer);
          const joined = pdfPages.join('').trim();
          if (joined.length > 20) {
            for (const pText of pdfPages) {
              if (pText.trim()) {
                pageTexts.push({ raw: pText, ocrEngine: 'native', quality: estimateTextQuality(pText) });
              }
            }
          } else {
            pageTexts.push({
              raw: `[PDF uploaded: ${doc.fileName}. This PDF appears to be scanned or compressed without selectable native text. Open it in the Source Viewer to inspect pages with PDF.js or add corrected OCR text.]`,
              ocrEngine: 'native',
              quality: 0.3,
              flags: [
                {
                  id: uid('flg'),
                  kind: 'ocr_noise',
                  snippet: 'Scanned or image-only PDF detected',
                  reason: 'Native text extraction returned minimal characters. Use manual review or Gemini vision on unclear pages.',
                  pageNumber: 1,
                  resolved: false,
                },
              ],
            });
          }
        }
      }

      if (pageTexts.length === 0) {
        pageTexts.push({ raw: `Empty document: ${doc.fileName}`, ocrEngine: 'native', quality: 0.1 });
      }

      db.updateJob(jobId, {
        progress: 55,
        currentStep: 'Cleaning noise, preserving provisos & flagging uncertainties',
        totalBatches: Math.max(1, Math.ceil(pageTexts.length / 4)),
      });

      const pages: DocumentPage[] = pageTexts.map((pt, index) => {
        const pageNumber = index + 1;
        const { cleaned, noiseSuppressed } = pt.cleaned
          ? { cleaned: pt.cleaned, noiseSuppressed: false }
          : cleanExtractedLegalText(pt.raw);
        const autoFlags = detectUncertaintyFlags(cleaned, pageNumber, noiseSuppressed);
        const combinedFlags = [...(pt.flags || []), ...autoFlags];
        return {
          id: uid('pg'),
          documentId: doc.id,
          caseId: doc.caseId,
          version: doc.version,
          pageNumber,
          rawOcrText: pt.raw,
          cleanedText: cleaned,
          ocrEngine: pt.ocrEngine,
          qualityScore: pt.quality,
          uncertaintyFlags: combinedFlags,
          coordinates: [{ x: 6, y: 18, w: 88, h: 48, label: `Page ${pageNumber}` }],
          mediaStartSec: pt.mediaStartSec,
          mediaEndSec: pt.mediaEndSec,
          isCorrected: false,
          updatedAt: new Date().toISOString(),
        };
      });

      const allText = pages.map((p) => p.cleanedText).join('\n\n');
      const category = doc.category !== 'other' ? doc.category : classifyLegalDocument(doc.title, allText, doc.mimeType);
      const chunks = splitIntoChunks({ ...doc, category }, pages);

      db.updateJob(jobId, { progress: 78, currentStep: 'Generating search & vector index', batchCursor: 1 });

      // Generate embeddings in bounded batches when Gemini key is available
      const BATCH_SIZE = 8;
      for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
        const slice = chunks.slice(i, i + BATCH_SIZE);
        try {
          const embeddings = await embedTexts(slice.map((s) => `${s.clauseLabel}\n${s.content.slice(0, 1500)}`));
          if (embeddings && embeddings.length === slice.length) {
            slice.forEach((chunk, idx) => {
              chunk.embedding = embeddings[idx];
            });
          }
        } catch {
          // Embeddings optional when API key unavailable — full-text local search remains active
        }
      }

      const needsReview = pages.some((p) => p.uncertaintyFlags.some((f) => !f.resolved));
      const isScanned = doc.mimeType.startsWith('image/') || pages.some((p) => p.ocrEngine === 'gemini_vision' || p.qualityScore < 0.65);

      db.replaceDocumentDerivedData(doc.id, doc.version, pages, chunks);
      db.updateDocument(doc.id, {
        category,
        pageCount: pages.length,
        isScanned,
        needsReview,
        status: 'ready',
        errorMessage: null,
      });
      db.updateJob(jobId, {
        status: 'completed',
        progress: 100,
        currentStep: `Ready (${pages.length} page${pages.length === 1 ? '' : 's'}, ${chunks.length} passage${chunks.length === 1 ? '' : 's'} indexed)`,
        batchCursor: Math.max(1, Math.ceil(pageTexts.length / 4)),
        lastError: null,
      });
      return;
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error('Unknown ingestion error');
      db.updateJob(jobId, {
        status: attempt < maxAttempts ? 'retrying' : 'failed',
        attempts: attempt,
        lastError: lastErr.message,
        currentStep: attempt < maxAttempts ? `Retrying (attempt ${attempt + 1}/${maxAttempts})` : 'Indexing failed',
      });
      await new Promise((r) => setTimeout(r, 300 * attempt));
    }
  }

  db.updateDocument(doc.id, {
    status: 'error',
    errorMessage: lastErr?.message || 'Document indexing failed after 3 attempts.',
  });
}

// Safely strip HTML tags from fetched public web snapshots (never executing scripts)
export function htmlToCleanText(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = (titleMatch?.[1] || '').replace(/\s+/g, ' ').trim();
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#39;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { title, text: stripped.slice(0, 60000) };
}
