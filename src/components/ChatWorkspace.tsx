import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  Check,
  Copy,
  Download,
  FileText,
  Pencil,
  RotateCcw,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import { apiDownloadBlob, apiFetch } from '../lib/api.ts';
import type {
  ChatMessage,
  LegalCase,
  LegalDocument,
  ResponseLanguage,
  VerifiedCitation,
} from '../types.ts';

interface ChatWorkspaceProps {
  activeCase: LegalCase;
  conversationId: string | null;
  documents: LegalDocument[];
  selectedSourceIds: string[];
  onToggleSource: (docId: string) => void;
  onSelectAllSources: () => void;
  messages: ChatMessage[];
  language: ResponseLanguage;
  onLanguageChange: (lang: ResponseLanguage) => void;
  geminiConfigured: boolean;
  onOpenCitation: (citation: VerifiedCitation) => void;
  onOpenDocument: (docId: string) => void;
  onAsk: (question: string, opts?: { useLocalSearchOnly?: boolean; isRetry?: boolean }) => Promise<void>;
  onMessagesChanged: () => void;
  onSavedAnswerCreated: () => void;
  sending: boolean;
  chatError: string | null;
  onClearError: () => void;
  pendingPrompt?: string | null;
  onConsumePendingPrompt?: () => void;
}

export function ChatWorkspace({
  activeCase,
  documents,
  selectedSourceIds,
  onToggleSource,
  onSelectAllSources,
  messages,
  language,
  onLanguageChange,
  geminiConfigured,
  onOpenCitation,
  onOpenDocument,
  onAsk,
  onMessagesChanged,
  onSavedAnswerCreated,
  sending,
  chatError,
  onClearError,
  pendingPrompt,
  onConsumePendingPrompt,
}: ChatWorkspaceProps) {
  const [input, setInput] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  useEffect(() => {
    if (pendingPrompt) {
      setInput(pendingPrompt);
      onConsumePendingPrompt?.();
    }
  }, [pendingPrompt, onConsumePendingPrompt]);

  const approvedDocs = useMemo(
    () => documents.filter((d) => d.status === 'ready' && d.isApproved),
    [documents]
  );

  // Suggest smart questions matched to the currently selected documents
  const suggestedQuestions = useMemo(() => {
    const active = approvedDocs.filter((d) => selectedSourceIds.includes(d.id));
    const hasAgreement = active.some((d) => d.category === 'agreement');
    const hasScanned = active.some((d) => d.isScanned || d.needsReview);
    const hasStatute = active.some((d) => d.category === 'legislation');
    const hasMedia = active.some((d) => d.category === 'media');
    const list: string[] = [];
    if (hasAgreement && hasScanned) {
      list.push('Compare obligations, notice periods, and signature status across the selected agreements.');
    }
    if (hasScanned) {
      list.push('Which amounts, dates, or names are uncertain or missing in the scanned documents?');
    }
    if (hasStatute) {
      list.push('Explain the statutory provisions and provisos in plain Hinglish for a law student.');
    }
    if (hasMedia) {
      list.push('What did the witness say with timestamps, and does it support or contradict the notices?');
    }
    if (list.length < 3) {
      list.push('Build a chronological timeline distinguishing confirmed facts from allegations.');
      list.push('List the strongest opposing arguments using only the approved sources.');
    }
    return list.slice(0, 4);
  }, [approvedDocs, selectedSourceIds]);

  const showToast = (text: string) => {
    setToast(text);
    setTimeout(() => setToast(null), 2600);
  };

  const handleSubmit = async (e?: React.FormEvent, useLocal = false) => {
    e?.preventDefault();
    const q = input.trim();
    if (!q || sending) return;
    setInput('');
    await onAsk(q, { useLocalSearchOnly: useLocal });
  };

  const handleCopy = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      showToast('Copy failed — select text manually.');
    }
  };

  const handleSaveAnswer = async (msg: ChatMessage) => {
    try {
      const title =
        msg.content.replace(/[#*`]/g, '').trim().split('\n')[0].slice(0, 80) ||
        'Saved legal briefing';
      await apiFetch(`/api/cases/${activeCase.id}/saved-answers`, {
        method: 'POST',
        body: JSON.stringify({
          messageId: msg.id,
          title,
          content: msg.content,
          citations: msg.citations,
          tags: [msg.language],
        }),
      });
      onMessagesChanged();
      onSavedAnswerCreated();
      showToast('Saved to Saved Answers.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save answer.');
    }
  };

  const handleEditSave = async (msgId: string) => {
    try {
      await apiFetch(`/api/messages/${msgId}`, {
        method: 'PATCH',
        body: JSON.stringify({ content: editDraft }),
      });
      setEditingId(null);
      onMessagesChanged();
      showToast('Message updated.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update message.');
    }
  };

  const handleDelete = async (msgId: string) => {
    try {
      await apiFetch(`/api/messages/${msgId}`, { method: 'DELETE' });
      onMessagesChanged();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete message.');
    }
  };

  const handleExport = async (msg: ChatMessage, format: 'pdf' | 'docx') => {
    setExportingId(`${msg.id}-${format}`);
    try {
      await apiDownloadBlob(
        `/api/cases/${activeCase.id}/export`,
        {
          format,
          title: `${activeCase.matterCode || 'LawBook'} Research Brief`,
          content: msg.content,
          citations: msg.citations,
          gaps: msg.gaps,
        },
        `LawBook_${format.toUpperCase()}_Report.${format}`
      );
      showToast(`${format.toUpperCase()} downloaded with references.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExportingId(null);
    }
  };

  return (
    <div className="flex flex-col h-full bg-white">
      {/* Selected sources bar */}
      <div className="px-4 sm:px-6 py-2.5 border-b border-[#EBEBEB] bg-white shrink-0 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0 overflow-x-auto lawbook-scroll py-0.5">
          <span className="text-xs font-medium text-[#717171] whitespace-nowrap shrink-0">
            Sources ({selectedSourceIds.length}/{approvedDocs.length}):
          </span>
          {approvedDocs.map((doc) => {
            const selected = selectedSourceIds.includes(doc.id);
            return (
              <button
                key={doc.id}
                type="button"
                onClick={() => onToggleSource(doc.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selected
                    ? 'bg-[#222222] text-white border-[#222222]'
                    : 'bg-white text-[#484848] border-[#DDDDDD] hover:border-[#222222]'
                }`}
              >
                <span className="truncate max-w-[160px]">{doc.title}</span>
              </button>
            );
          })}
          {approvedDocs.length > 0 && selectedSourceIds.length < approvedDocs.length && (
            <button
              type="button"
              onClick={onSelectAllSources}
              className="text-xs font-medium text-[#FF385C] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Select all
            </button>
          )}
          {approvedDocs.length === 0 && (
            <span className="text-xs text-[#717171]">No approved ready documents yet — upload in Knowledge Base.</span>
          )}
        </div>

        <div className="flex items-center gap-1 bg-[#F7F7F7] p-0.5 rounded-lg border border-[#EBEBEB] shrink-0">
          {(['English', 'Hindi', 'Hinglish'] as ResponseLanguage[]).map((lang) => (
            <button
              key={lang}
              type="button"
              onClick={() => onLanguageChange(lang)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                language === lang
                  ? 'bg-white text-[#222222] shadow-sm'
                  : 'text-[#717171] hover:text-[#222222]'
              }`}
            >
              {lang}
            </button>
          ))}
        </div>
      </div>

      {/* Main messages scroll area */}
      <div className="flex-1 overflow-y-auto lawbook-scroll px-4 sm:px-6 lg:px-10 py-6">
        <div className="max-w-3xl mx-auto space-y-6">
          {!geminiConfigured && (
            <div className="p-3.5 rounded-xl border border-[#B45309]/25 bg-[#FFFBEB] text-xs text-[#92400E] flex items-center justify-between gap-3">
              <span>
                Gemini connection is not configured on this server yet. Questions run cleanly using{' '}
                <strong>Local Search</strong> over your selected case documents until{' '}
                <code className="font-mono">GEMINI_API_KEY</code> is added in Settings &gt; Secrets.
              </span>
            </div>
          )}

          {toast && (
            <div className="fixed bottom-24 right-6 z-40 px-4 py-2.5 rounded-xl bg-[#222222] text-white text-xs font-medium shadow-lg">
              {toast}
            </div>
          )}

          {messages.length === 0 && (
            <div className="py-10 space-y-7">
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#717171]">
                  {activeCase.matterCode} · {activeCase.jurisdiction}
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#222222]">
                  What would you like to verify in this matter?
                </h2>
                <p className="text-sm text-[#717171] max-w-xl leading-relaxed">
                  Every answer checks your approved documents, flags missing prices or unsigned blocks, and links claims straight to the exact page.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {suggestedQuestions.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => onAsk(q)}
                    className="text-left p-4 rounded-xl border border-[#EBEBEB] hover:border-[#222222] hover:bg-[#F7F7F7] transition-all cursor-pointer group"
                  >
                    <p className="text-sm font-medium text-[#222222] leading-snug">{q}</p>
                    <p className="text-xs text-[#717171] mt-2 group-hover:text-[#FF385C] transition-colors">
                      Ask with verified citations
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg, mIdx) => {
            const isUser = msg.role === 'user';
            const isEditing = editingId === msg.id;

            return (
              <div key={msg.id} className={isUser ? 'flex justify-end' : 'flex justify-start'}>
                {isUser ? (
                  <div className="max-w-[85%] bg-[#F7F7F7] border border-[#EBEBEB] rounded-2xl px-4 py-3 text-[15px] text-[#222222] leading-relaxed">
                    {isEditing ? (
                      <div className="space-y-2 min-w-[260px]">
                        <textarea
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          rows={3}
                          className="w-full p-2 rounded-lg border border-[#DDDDDD] bg-white text-sm"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-2.5 py-1 text-xs rounded-lg border border-[#DDDDDD] bg-white cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEditSave(msg.id)}
                            className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-[#222222] text-white cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <p className="whitespace-pre-wrap">{msg.content}</p>
                        <div className="flex items-center justify-end gap-2 mt-2 text-xs text-[#717171]">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(msg.id);
                              setEditDraft(msg.content);
                            }}
                            aria-label="Edit message"
                            className="hover:text-[#222222] cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(msg.id)}
                            aria-label="Delete message"
                            className="hover:text-[#C13515] cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  <article className="w-full space-y-4 pb-6 border-b border-[#EBEBEB] last:border-b-0">
                    {/* Quiet metadata line (zero pills!) */}
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#717171]">
                      <span className="font-semibold text-[#222222]">LawBook AI</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {msg.retrievalEngine === 'local_search'
                          ? 'Local search'
                          : msg.modelUsed || 'Gemini'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{msg.language}</span>
                      {msg.citations.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#0F766E] font-medium tabular-nums">
                            {msg.citations.length} verified citation{msg.citations.length === 1 ? '' : 's'}
                          </span>
                        </>
                      )}
                    </div>

                    {/* Clean readable markdown answer */}
                    <div className="prose prose-sm max-w-none text-[#222222] text-[15px] leading-[1.68] [&_table]:w-full [&_table]:border-collapse [&_table]:my-4 [&_th]:text-left [&_th]:text-xs [&_th]:font-semibold [&_th]:text-[#222222] [&_th]:bg-[#F7F7F7] [&_th]:px-3 [&_th]:py-2 [&_th]:border [&_th]:border-[#EBEBEB] [&_td]:px-3 [&_td]:py-2 [&_td]:text-sm [&_td]:border [&_td]:border-[#EBEBEB] [&_h3]:font-display [&_h3]:text-base [&_h3]:font-semibold [&_h3]:mt-5 [&_h3]:mb-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1.5 [&_strong]:font-semibold">
                      {isEditing ? (
                        <div className="space-y-2">
                          <textarea
                            value={editDraft}
                            onChange={(e) => setEditDraft(e.target.value)}
                            rows={8}
                            className="w-full p-3 rounded-xl border border-[#DDDDDD] font-mono text-xs"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="px-3 py-1.5 text-xs rounded-lg border border-[#DDDDDD] cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => handleEditSave(msg.id)}
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#222222] text-white cursor-pointer"
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                      )}
                    </div>

                    {/* Clickable compact citation strip */}
                    {msg.citations.length > 0 && (
                      <div className="space-y-2 pt-1">
                        <p className="text-xs font-semibold text-[#222222]">
                          Verified sources
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {msg.citations.map((cit) => (
                            <button
                              key={cit.id}
                              type="button"
                              onClick={() => onOpenCitation(cit)}
                              className="text-left p-2.5 rounded-xl border border-[#EBEBEB] hover:border-[#222222] hover:bg-[#F7F7F7] transition-all flex items-start gap-2.5 cursor-pointer"
                            >
                              <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-[#222222] text-white text-[11px] font-semibold tabular-nums shrink-0 mt-0.5">
                                {cit.index}
                              </span>
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-[#222222] truncate">
                                  {cit.documentTitle}
                                </p>
                                <p className="text-[11px] text-[#717171] tabular-nums">
                                  Page {cit.pageNumber} · v{cit.version}
                                  {cit.uncertaintyFlags.length > 0 ? ' · Needs review' : ''}
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Contrary evidence & unresolved gaps */}
                    {(msg.contraryEvidence.length > 0 || msg.gaps.length > 0) && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                        {msg.contraryEvidence.length > 0 && (
                          <div className="p-3.5 rounded-xl border border-[#EBEBEB] bg-[#F7F7F7] text-xs space-y-1.5">
                            <p className="font-semibold text-[#222222]">Contrary evidence noted</p>
                            {msg.contraryEvidence.map((item, i) => (
                              <p key={i} className="text-[#484848] leading-relaxed">
                                • {item}
                              </p>
                            ))}
                          </div>
                        )}
                        {msg.gaps.length > 0 && (
                          <div className="p-3.5 rounded-xl border border-[#B45309]/25 bg-[#FFFBEB] text-xs space-y-1.5">
                            <p className="font-semibold text-[#92400E]">Gaps &amp; uncertainties</p>
                            {msg.gaps.map((item, i) => (
                              <p key={i} className="text-[#92400E] leading-relaxed">
                                • {item}
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Follow-up suggestions */}
                    {msg.suggestedFollowups.length > 0 && mIdx === messages.length - 1 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {msg.suggestedFollowups.map((fq) => (
                          <button
                            key={fq}
                            type="button"
                            onClick={() => onAsk(fq)}
                            disabled={sending}
                            className="text-xs px-3 py-1.5 rounded-lg border border-[#DDDDDD] text-[#222222] hover:border-[#222222] hover:bg-[#F7F7F7] transition-colors cursor-pointer"
                          >
                            {fq}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Action row: Copy, Save, Retry, Edit, Export PDF/DOCX, Delete */}
                    <div className="flex flex-wrap items-center gap-1 pt-1 text-xs text-[#717171]">
                      <button
                        type="button"
                        onClick={() => handleCopy(msg)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[#F7F7F7] hover:text-[#222222] cursor-pointer"
                      >
                        {copiedId === msg.id ? <Check className="w-3.5 h-3.5 text-[#0F766E]" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedId === msg.id ? 'Copied' : 'Copy'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveAnswer(msg)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[#F7F7F7] hover:text-[#222222] cursor-pointer"
                      >
                        {msg.isSaved ? <BookmarkCheck className="w-3.5 h-3.5 text-[#FF385C]" /> : <Bookmark className="w-3.5 h-3.5" />}
                        {msg.isSaved ? 'Saved' : 'Save'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(msg.id);
                          setEditDraft(msg.content);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[#F7F7F7] hover:text-[#222222] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Edit
                      </button>
                      {mIdx > 0 && messages[mIdx - 1]?.role === 'user' && (
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() => onAsk(messages[mIdx - 1].content, { isRetry: true })}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[#F7F7F7] hover:text-[#222222] cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Retry
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={exportingId === `${msg.id}-pdf`}
                        onClick={() => handleExport(msg, 'pdf')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[#F7F7F7] hover:text-[#222222] cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" /> PDF
                      </button>
                      <button
                        type="button"
                        disabled={exportingId === `${msg.id}-docx`}
                        onClick={() => handleExport(msg, 'docx')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[#F7F7F7] hover:text-[#222222] cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" /> DOCX
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(msg.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[#FEF2F2] hover:text-[#C13515] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </button>
                    </div>
                  </article>
                )}
              </div>
            );
          })}

          {sending && (
            <div className="space-y-2 py-3 animate-pulse">
              <p className="text-xs font-medium text-[#717171]">
                Checking selected sources and verifying quotes...
              </p>
              <div className="h-4 bg-[#F7F7F7] rounded w-3/4" />
              <div className="h-4 bg-[#F7F7F7] rounded w-2/3" />
            </div>
          )}

          {chatError && (
            <div className="p-4 rounded-xl border border-[#C13515]/25 bg-[#FEF2F2] text-sm text-[#991B1B] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{chatError}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
                    onClearError();
                    if (lastUser) onAsk(lastUser.content, { useLocalSearchOnly: true, isRetry: true });
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white border border-[#C13515]/30 text-xs font-semibold text-[#222222] hover:bg-[#F7F7F7] cursor-pointer"
                >
                  Run local search instead
                </button>
                <button
                  type="button"
                  onClick={onClearError}
                  className="text-xs underline cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Quick inspect document links if empty or helpful */}
          {messages.length === 0 && approvedDocs.length > 0 && (
            <div className="pt-2 border-t border-[#EBEBEB]">
              <p className="text-xs font-medium text-[#717171] mb-2">Open a document directly to inspect OCR &amp; flags</p>
              <div className="flex flex-wrap gap-2">
                {approvedDocs.slice(0, 4).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => onOpenDocument(d.id)}
                    className="inline-flex items-center gap-1.5 text-xs text-[#222222] underline underline-offset-4 hover:text-[#FF385C] cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" /> {d.title}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Bottom composer */}
      <div className="px-4 sm:px-6 lg:px-10 py-4 border-t border-[#EBEBEB] bg-white shrink-0">
        <form
          onSubmit={(e) => handleSubmit(e, false)}
          className="max-w-3xl mx-auto rounded-2xl border border-[#DDDDDD] focus-within:border-[#222222] focus-within:shadow-sm transition-all bg-white p-2 flex flex-col gap-2"
        >
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit(undefined, false);
              }
            }}
            rows={2}
            placeholder={`Ask about clauses, contradictions, dates, or Indian law (${language})...`}
            className="w-full px-2.5 pt-1.5 text-[15px] text-[#222222] placeholder:text-[#9CA3AF] resize-none focus:outline-none"
          />
          <div className="flex items-center justify-between gap-2 px-1.5 pb-0.5">
            <span className="text-xs text-[#717171] truncate">
              Answers use only approved selected sources · Never invents missing prices
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={!input.trim() || sending}
                onClick={() => void handleSubmit(undefined, true)}
                title="Search keywords directly without calling Gemini"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[#DDDDDD] text-xs font-medium text-[#222222] hover:bg-[#F7F7F7] disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                <Search className="w-3.5 h-3.5" /> Local search
              </button>
              <button
                type="submit"
                disabled={!input.trim() || sending}
                aria-label="Send research question"
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#FF385C] hover:bg-[#E00B41] text-white text-xs font-semibold disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" /> Ask
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
