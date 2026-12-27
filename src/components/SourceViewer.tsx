import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  History,
  Pencil,
  RefreshCw,
  X,
} from 'lucide-react';
import { apiFetch, formatTimestamp } from '../lib/api.ts';
import type { DocumentPage, LegalDocument, VerifiedCitation } from '../types.ts';

interface SourceViewerProps {
  documentId: string | null;
  activeCitation: VerifiedCitation | null;
  onClose: () => void;
  onDocumentUpdated: () => void;
}

export function SourceViewer({
  documentId,
  activeCitation,
  onClose,
  onDocumentUpdated,
}: SourceViewerProps) {
  const [doc, setDoc] = useState<LegalDocument | null>(null);
  const [pages, setPages] = useState<DocumentPage[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [pageNum, setPageNum] = useState(1);
  const [viewMode, setViewMode] = useState<'clean' | 'raw' | 'pdf'>('clean');
  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [showVersions, setShowVersions] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!documentId) {
      setDoc(null);
      setPages([]);
      setPreviewUrl(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setNotice(null);
    setEditing(false);
    setPdfError(null);

    apiFetch<{ document: LegalDocument; pages: DocumentPage[]; previewUrl: string | null }>(
      `/api/documents/${documentId}`
    )
      .then((res) => {
        if (cancelled) return;
        setDoc(res.document);
        setPages(res.pages);
        setPreviewUrl(res.previewUrl);
        const targetPage =
          activeCitation && activeCitation.documentId === documentId
            ? activeCitation.pageNumber
            : 1;
        setPageNum(Math.min(Math.max(1, targetPage), Math.max(1, res.pages.length)));
        if (res.document.mimeType === 'application/pdf' && res.previewUrl) {
          setViewMode('clean');
        } else {
          setViewMode('clean');
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load source.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [documentId, activeCitation]);

  // Real PDF.js canvas rendering when user toggles "Original PDF"
  useEffect(() => {
    if (viewMode !== 'pdf' || !previewUrl || !doc || doc.mimeType !== 'application/pdf') return;
    let cancelled = false;
    setPdfError(null);

    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/build/pdf.worker.min.mjs',
          import.meta.url
        ).toString();
        const loadingTask = pdfjs.getDocument({ url: previewUrl, withCredentials: true });
        const pdfDoc = await loadingTask.promise;
        if (cancelled) return;
        const safePage = Math.min(Math.max(1, pageNum), pdfDoc.numPages);
        const page = await pdfDoc.getPage(safePage);
        const viewport = page.getViewport({ scale: 1.25 });
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvasContext: ctx, viewport, canvas } as never).promise;
      } catch (err) {
        if (!cancelled) {
          setPdfError(
            err instanceof Error
              ? `PDF preview could not render: ${err.message}`
              : 'PDF preview unavailable for this file. Read the extracted page text instead.'
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [viewMode, previewUrl, doc, pageNum]);

  const currentPage = pages.find((p) => p.pageNumber === pageNum) || pages[0];

  const handleSaveCorrection = async () => {
    if (!doc || !currentPage) return;
    setSaving(true);
    setError(null);
    try {
      const res = await apiFetch<{ page: DocumentPage }>(
        `/api/documents/${doc.id}/pages/${currentPage.pageNumber}`,
        { method: 'PUT', body: JSON.stringify({ cleanedText: draftText }) }
      );
      setPages((prev) =>
        prev.map((p) => (p.pageNumber === currentPage.pageNumber ? res.page : p))
      );
      setEditing(false);
      setNotice('Correction saved and search passage updated.');
      onDocumentUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save correction.');
    } finally {
      setSaving(false);
    }
  };

  const handleReprocess = async () => {
    if (!doc) return;
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/api/documents/${doc.id}/reprocess`, { method: 'POST' });
      setNotice('Reprocessing queued. Refresh in a moment to view the updated version.');
      onDocumentUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reprocess document.');
    } finally {
      setSaving(false);
    }
  };

  // Highlight supporting quote inside text cleanly without dangerouslySetInnerHTML
  const renderHighlightedText = (text: string, quote?: string) => {
    if (!quote || quote.length < 10) {
      return <p className="whitespace-pre-wrap text-[13.5px] leading-[1.68] text-[#222222]">{text}</p>;
    }
    const lowerText = text.toLowerCase();
    const lowerQuote = quote.toLowerCase().trim();
    const idx = lowerText.indexOf(lowerQuote);
    if (idx >= 0) {
      return (
        <p className="whitespace-pre-wrap text-[13.5px] leading-[1.68] text-[#222222]">
          {text.slice(0, idx)}
          <mark className="bg-[#FF385C]/18 text-[#222222] px-1 py-0.5 rounded font-medium">
            {text.slice(idx, idx + lowerQuote.length)}
          </mark>
          {text.slice(idx + lowerQuote.length)}
        </p>
      );
    }
    // Try partial prefix highlight
    const probe = lowerQuote.split(/\s+/).slice(0, 6).join(' ');
    const pIdx = probe.length > 10 ? lowerText.indexOf(probe) : -1;
    if (pIdx >= 0) {
      const end = Math.min(text.length, pIdx + lowerQuote.length);
      return (
        <p className="whitespace-pre-wrap text-[13.5px] leading-[1.68] text-[#222222]">
          {text.slice(0, pIdx)}
          <mark className="bg-[#FEF3C7] text-[#222222] px-1 py-0.5 rounded">
            {text.slice(pIdx, end)}
          </mark>
          {text.slice(end)}
        </p>
      );
    }
    return <p className="whitespace-pre-wrap text-[13.5px] leading-[1.68] text-[#222222]">{text}</p>;
  };

  if (!documentId) return null;

  return (
    <aside
      aria-label="Source evidence viewer"
      className="h-full flex flex-col bg-white border-l border-[#EBEBEB] w-full"
    >
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-[#EBEBEB] flex items-start justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs text-[#717171] mb-0.5">
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Source viewer</span>
            {doc && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">v{doc.version}</span>
              </>
            )}
          </div>
          <h3 className="font-display text-sm font-semibold text-[#222222] truncate">
            {doc?.title || 'Loading source...'}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close source viewer"
          className="p-1.5 rounded-lg text-[#717171] hover:text-[#222222] hover:bg-[#F7F7F7] shrink-0 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Active citation banner */}
      {activeCitation && activeCitation.documentId === documentId && (
        <div className="px-4 py-3 bg-[#F7F7F7] border-b border-[#EBEBEB] shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-1.5">
            <span className="font-semibold text-[#222222]">
              Citation [{activeCitation.index}] · Page {activeCitation.pageNumber}
            </span>
            <span className="text-[#0F766E] font-medium">
              {activeCitation.precision === 'exact_text' && 'Exact text verified'}
              {activeCitation.precision === 'region_estimate' && 'Scanned region estimate'}
              {activeCitation.precision === 'timestamp' &&
                `Audio ${formatTimestamp(activeCitation.timestampStartSec)}`}
              {activeCitation.precision === 'web_snapshot' && 'Web snapshot'}
              {activeCitation.precision === 'approximate' && 'Approximate location'}
            </span>
          </div>
          <p className="text-xs text-[#484848] italic leading-relaxed line-clamp-3">
            &ldquo;{activeCitation.quote}&rdquo;
          </p>
          {activeCitation.sourceUrl && (
            <a
              href={activeCitation.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#FF385C] hover:underline"
            >
              Open original web source <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      )}

      {/* Toolbar: Clean / Raw OCR / Original PDF + Pagination */}
      {doc && (
        <div className="px-4 py-2.5 border-b border-[#EBEBEB] flex items-center justify-between gap-2 shrink-0 flex-wrap">
          <div className="flex items-center gap-1 bg-[#F7F7F7] p-0.5 rounded-lg border border-[#EBEBEB]">
            <button
              type="button"
              onClick={() => setViewMode('clean')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                viewMode === 'clean' ? 'bg-white text-[#222222] shadow-sm' : 'text-[#717171] hover:text-[#222222]'
              }`}
            >
              Clean text
            </button>
            <button
              type="button"
              onClick={() => setViewMode('raw')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                viewMode === 'raw' ? 'bg-white text-[#222222] shadow-sm' : 'text-[#717171] hover:text-[#222222]'
              }`}
            >
              Raw OCR
            </button>
            {previewUrl && doc.mimeType === 'application/pdf' && (
              <button
                type="button"
                onClick={() => setViewMode('pdf')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  viewMode === 'pdf' ? 'bg-white text-[#222222] shadow-sm' : 'text-[#717171] hover:text-[#222222]'
                }`}
              >
                PDF.js
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 text-xs tabular-nums">
            <button
              type="button"
              disabled={pageNum <= 1}
              onClick={() => setPageNum((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
              className="p-1 rounded-md border border-[#EBEBEB] text-[#222222] disabled:opacity-35 hover:bg-[#F7F7F7] cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 text-[#484848]">
              {pageNum} / {Math.max(1, pages.length)}
            </span>
            <button
              type="button"
              disabled={pageNum >= pages.length}
              onClick={() => setPageNum((p) => Math.min(pages.length, p + 1))}
              aria-label="Next page"
              className="p-1 rounded-md border border-[#EBEBEB] text-[#222222] disabled:opacity-35 hover:bg-[#F7F7F7] cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto lawbook-scroll p-4 space-y-4">
        {loading && (
          <div className="space-y-3 animate-pulse">
            <div className="h-4 bg-[#F7F7F7] rounded w-3/4" />
            <div className="h-4 bg-[#F7F7F7] rounded w-full" />
            <div className="h-4 bg-[#F7F7F7] rounded w-5/6" />
          </div>
        )}
        {error && (
          <div className="p-3 rounded-xl border border-[#C13515]/25 bg-[#FEF2F2] text-xs text-[#991B1B]">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-xl border border-[#0F766E]/25 bg-[#F0FDFA] text-xs text-[#0F766E] flex items-center gap-2">
            <Check className="w-3.5 h-3.5 shrink-0" /> {notice}
          </div>
        )}

        {/* Uncertainty & scan quality flags */}
        {currentPage && currentPage.uncertaintyFlags.length > 0 && (
          <div className="space-y-2">
            {currentPage.uncertaintyFlags.map((flag) => (
              <div
                key={flag.id}
                className={`p-3 rounded-xl border text-xs leading-relaxed ${
                  flag.resolved
                    ? 'border-[#EBEBEB] bg-[#F7F7F7] text-[#484848]'
                    : 'border-[#B45309]/30 bg-[#FFFBEB] text-[#92400E]'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold mb-0.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span className="capitalize">{flag.kind.replace('_', ' ')} review note</span>
                </div>
                <p>{flag.reason}</p>
              </div>
            ))}
          </div>
        )}

        {/* Media player when binary audio/video preview exists */}
        {doc && previewUrl && doc.mimeType.startsWith('audio/') && (
          <audio controls src={previewUrl} className="w-full" />
        )}
        {doc && previewUrl && doc.mimeType.startsWith('image/') && viewMode === 'clean' && (
          <div className="relative rounded-xl overflow-hidden border border-[#EBEBEB] bg-[#F7F7F7]">
            <img
              src={previewUrl}
              alt={doc.title}
              referrerPolicy="no-referrer"
              className="w-full max-h-64 object-contain"
            />
            {activeCitation?.bbox && activeCitation.documentId === doc.id && (
              <div
                style={{
                  left: `${activeCitation.bbox.x}%`,
                  top: `${activeCitation.bbox.y}%`,
                  width: `${activeCitation.bbox.w}%`,
                  height: `${activeCitation.bbox.h}%`,
                }}
                className="absolute border-2 border-[#FF385C] bg-[#FF385C]/15 rounded pointer-events-none"
              />
            )}
          </div>
        )}

        {/* Timestamp indicator for audio transcripts */}
        {currentPage && currentPage.mediaStartSec !== undefined && (
          <div className="flex items-center gap-1.5 text-xs text-[#717171] tabular-nums">
            <Clock className="w-3.5 h-3.5" />
            <span>
              Transcript segment: {formatTimestamp(currentPage.mediaStartSec)} –{' '}
              {formatTimestamp(currentPage.mediaEndSec)}
            </span>
          </div>
        )}

        {/* Content display */}
        {!loading && doc && currentPage && viewMode === 'pdf' && (
          <div className="space-y-2">
            {pdfError ? (
              <div className="p-3 rounded-xl border border-[#B45309]/30 bg-[#FFFBEB] text-xs text-[#92400E]">
                {pdfError}
              </div>
            ) : (
              <div className="relative rounded-xl border border-[#EBEBEB] overflow-auto bg-[#F7F7F7] p-2">
                <canvas ref={canvasRef} className="w-full h-auto rounded bg-white" />
              </div>
            )}
          </div>
        )}

        {!loading && doc && currentPage && viewMode !== 'pdf' && (
          <div className="rounded-xl border border-[#EBEBEB] bg-white p-4">
            <div className="flex items-center justify-between text-xs text-[#717171] pb-2.5 mb-3 border-b border-[#EBEBEB]">
              <span>
                {viewMode === 'raw' ? 'Original raw OCR text' : 'Cleaned indexed text'} ·{' '}
                Quality <span className="tabular-nums">{Math.round(currentPage.qualityScore * 100)}%</span>
              </span>
              {currentPage.isCorrected && (
                <span className="text-[#0F766E] font-medium">Manually corrected</span>
              )}
            </div>

            {editing ? (
              <div className="space-y-3">
                <textarea
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  rows={12}
                  className="w-full p-3 rounded-lg border border-[#DDDDDD] text-xs font-mono leading-relaxed text-[#222222] focus:border-[#222222] focus:outline-none"
                />
                <div className="flex items-center gap-2 justify-end">
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#DDDDDD] text-[#222222] hover:bg-[#F7F7F7] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveCorrection}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#222222] text-white hover:bg-black disabled:opacity-60 cursor-pointer"
                  >
                    {saving ? 'Saving...' : 'Save correction'}
                  </button>
                </div>
              </div>
            ) : viewMode === 'raw' ? (
              <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-[#484848]">
                {currentPage.rawOcrText}
              </pre>
            ) : (
              renderHighlightedText(
                currentPage.cleanedText,
                activeCitation?.documentId === doc.id && activeCitation.pageNumber === currentPage.pageNumber
                  ? activeCitation.quote
                  : undefined
              )
            )}
          </div>
        )}

        {/* Version history drawer */}
        {showVersions && doc && (
          <div className="rounded-xl border border-[#EBEBEB] bg-[#F7F7F7] p-3.5 space-y-2">
            <h4 className="text-xs font-semibold text-[#222222]">Version history</h4>
            {[...doc.versions].reverse().map((v) => (
              <div key={v.version} className="text-xs text-[#484848] border-t border-[#EBEBEB] pt-2 first:border-t-0 first:pt-0">
                <div className="flex items-center justify-between font-medium text-[#222222]">
                  <span>Version {v.version}</span>
                  <span className="text-[#717171] tabular-nums">{v.createdAt.slice(0, 10)}</span>
                </div>
                <p className="text-[#717171] mt-0.5">{v.summaryNote}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Footer actions */}
      {doc && (
        <div className="px-4 py-3 border-t border-[#EBEBEB] flex flex-wrap items-center justify-between gap-2 shrink-0 bg-white">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setViewMode('clean');
                setDraftText(currentPage?.cleanedText || '');
                setEditing(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#DDDDDD] text-[#222222] hover:bg-[#F7F7F7] cursor-pointer"
            >
              <Pencil className="w-3 h-3" /> Correct text
            </button>
            <button
              type="button"
              onClick={() => setShowVersions((s) => !s)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#DDDDDD] text-[#222222] hover:bg-[#F7F7F7] cursor-pointer"
            >
              <History className="w-3 h-3" /> Versions
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={saving}
              onClick={handleReprocess}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#DDDDDD] text-[#222222] hover:bg-[#F7F7F7] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" /> Reprocess
            </button>
            {previewUrl && (
              <a
                href={previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[#222222] text-white hover:bg-black"
              >
                <ExternalLink className="w-3 h-3" /> Open
              </a>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
