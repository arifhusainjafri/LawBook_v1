export type CaseRole = 'owner' | 'editor' | 'viewer';

export type DocCategory =
  | 'agreement'
  | 'legislation'
  | 'judgment'
  | 'case_record'
  | 'web_snapshot'
  | 'media'
  | 'spreadsheet'
  | 'note'
  | 'other';

export type DocStatus = 'queued' | 'processing' | 'ready' | 'error' | 'deleted';

export type ResponseLanguage = 'English' | 'Hindi' | 'Hinglish';

export type RetrievalMode = 'hybrid' | 'semantic' | 'local';

export type ClaimKind =
  | 'finding'
  | 'obligation'
  | 'allegation'
  | 'optional_service'
  | 'target'
  | 'proposal'
  | 'statute'
  | 'uncertainty';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  roleLabel: 'lawyer' | 'student' | 'researcher';
  preferredLanguage: ResponseLanguage;
  emailVerified: boolean;
  createdAt: string;
}

export interface UserSettings {
  selectedModel: string;
  retrievalMode: RetrievalMode;
  responseLanguage: ResponseLanguage;
  strictCitations: boolean;
  supabaseConfigured: boolean;
  geminiConfigured: boolean;
}

export interface LegalCase {
  id: string;
  ownerId: string;
  title: string;
  matterCode: string;
  jurisdiction: string;
  courtOrForum: string;
  description: string;
  filingDate: string | null;
  isSample: boolean;
  archived: boolean;
  memberIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface UncertaintyFlag {
  id: string;
  kind: 'amount' | 'name' | 'date' | 'signature' | 'missing_price' | 'ocr_noise';
  snippet: string;
  reason: string;
  pageNumber: number;
  resolved: boolean;
}

export interface HighlightBox {
  x: number; // percentage 0-100
  y: number;
  w: number;
  h: number;
  label?: string;
}

export interface DocumentPage {
  id: string;
  documentId: string;
  caseId: string;
  version: number;
  pageNumber: number;
  rawOcrText: string;
  cleanedText: string;
  ocrEngine: 'native' | 'gemini_vision' | 'manual_correction' | 'transcript';
  qualityScore: number; // 0 to 1
  uncertaintyFlags: UncertaintyFlag[];
  coordinates: HighlightBox[];
  mediaStartSec?: number;
  mediaEndSec?: number;
  isCorrected: boolean;
  updatedAt: string;
}

export interface DocumentChunk {
  id: string;
  documentId: string;
  caseId: string;
  version: number;
  chunkIndex: number;
  clauseLabel: string;
  hasProviso: boolean;
  hasNegation: boolean;
  content: string;
  rawContent: string;
  pageNumber: number;
  startOffset: number;
  endOffset: number;
  bbox?: HighlightBox;
  timestampStartSec?: number;
  timestampEndSec?: number;
  jurisdiction: string;
  documentDate: string | null;
  uncertaintyFlags: UncertaintyFlag[];
  embedding?: number[];
}

export interface DocumentVersion {
  version: number;
  summaryNote: string;
  contentSha256: string;
  pageCount: number;
  createdAt: string;
  createdBy: string;
}

export interface LegalDocument {
  id: string;
  caseId: string;
  collectionName: string;
  uploadedBy: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  contentSha256: string;
  category: DocCategory;
  status: DocStatus;
  tags: string[];
  jurisdiction: string;
  documentDate: string | null;
  sourceUrl?: string;
  version: number;
  versions: DocumentVersion[];
  pageCount: number;
  isScanned: boolean;
  needsReview: boolean;
  isApproved: boolean;
  isSample: boolean;
  duplicateOfId?: string | null;
  errorMessage?: string | null;
  hasBinaryPreview: boolean;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IngestionJob {
  id: string;
  caseId: string;
  documentId: string;
  documentTitle: string;
  jobType: 'index_document' | 'reprocess' | 'web_refresh' | 'transcribe';
  status: 'queued' | 'running' | 'retrying' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  currentStep: string;
  batchCursor: number;
  totalBatches: number;
  attempts: number;
  maxAttempts: number;
  lastError?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WebSource {
  id: string;
  caseId: string;
  documentId: string | null;
  url: string;
  sourceKind: 'page' | 'sitemap';
  title: string;
  refreshIntervalHours: number;
  lastFetchedAt: string | null;
  snapshotSha256: string | null;
  previousSha256: string | null;
  lastDiffSummary: string;
  isApproved: boolean;
  status: 'pending' | 'ready' | 'changed' | 'error';
  lastError?: string | null;
  discoveredUrls?: string[];
  createdAt: string;
}

export interface VerifiedCitation {
  id: string;
  index: number;
  documentId: string;
  documentTitle: string;
  category: DocCategory;
  chunkId: string;
  version: number;
  pageNumber: number;
  clauseLabel: string;
  quote: string;
  precision: 'exact_text' | 'region_estimate' | 'timestamp' | 'web_snapshot' | 'approximate';
  bbox?: HighlightBox;
  timestampStartSec?: number;
  timestampEndSec?: number;
  sourceUrl?: string;
  verified: boolean;
  verificationNote: string;
  uncertaintyFlags: UncertaintyFlag[];
}

export interface VerifiedClaim {
  id: string;
  text: string;
  kind: ClaimKind;
  citationIndices: number[];
  verified: boolean;
  note?: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  caseId: string;
  role: 'user' | 'assistant';
  content: string;
  language: ResponseLanguage;
  modelUsed?: string;
  retrievalEngine?: 'gemini_hybrid' | 'gemini_semantic' | 'local_search' | 'unavailable';
  claims: VerifiedClaim[];
  citations: VerifiedCitation[];
  contraryEvidence: string[];
  gaps: string[];
  suggestedFollowups: string[];
  omittedClaimCount?: number;
  isSaved: boolean;
  createdAt: string;
}

export interface Conversation {
  id: string;
  caseId: string;
  title: string;
  selectedSourceIds: string[];
  researchMode: string;
  updatedAt: string;
  createdAt: string;
  messageCount: number;
}

export interface SavedAnswer {
  id: string;
  caseId: string;
  messageId?: string;
  title: string;
  content: string;
  citations: VerifiedCitation[];
  tags: string[];
  createdAt: string;
}

export interface ResearchTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  promptBody: string;
  isBuiltIn: boolean;
}

export interface GeminiModelInfo {
  id: string;
  label: string;
  description: string;
  capabilities: string[];
  recommended?: boolean;
  available?: boolean;
}

export interface ResearchToolPreset {
  id: string;
  label: string;
  description: string;
  prompt: string;
}

export interface TimelineEvent {
  date: string;
  title: string;
  detail: string;
  documentTitle: string;
  pageNumber: number;
  certainty: 'confirmed' | 'alleged' | 'uncertain';
}
