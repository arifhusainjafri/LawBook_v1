import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Eye,
  FileText,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch, formatBytes } from '../lib/api.ts';
import type { IngestionJob, LegalCase, LegalDocument } from '../types.ts';

interface KnowledgeBaseViewProps {
  activeCase: LegalCase;
  documents: LegalDocument[];
  jobs: IngestionJob[];
  selectedSourceIds: string[];
  onToggleSource: (docId: string) => void;
  onOpenDocument: (docId: string) => void;
  onRefresh: () => Promise<void>;
}

export function KnowledgeBaseView({
  activeCase,
  documents,
  jobs,
  selectedSourceIds,
  onToggleSource,
  onOpenDocument,
  onRefresh,
}: KnowledgeBaseViewProps) {
  const [search, setSearch] = useState('');
  const [collectionFilter, setCollectionFilter] = useState('all');
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showPaste, setShowPaste] = useState(false);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [pasteTags, setPasteTags] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const collections = ['all', ...Array.from(new Set(documents.map((d) => d.collectionName || 'Uploads')))];

  const filtered = documents.filter((d) => {
    if (collectionFilter !== 'all' && d.collectionName !== collectionFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      d.title.toLowerCase().includes(q) ||
      d.fileName.toLowerCase().includes(q) ||
      d.tags.some((t) => t.toLowerCase().includes(q)) ||
      d.category.toLowerCase().includes(q)
    );
  });

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      let dupMsg = '';
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('title', file.name.replace(/\.[^/.]+$/, ''));
        fd.append('collectionName', 'Uploads');
        const res = await apiFetch<{ duplicateWarning?: string | null }>(
          `/api/cases/${activeCase.id}/documents/upload`,
          { method: 'POST', body: fd }
        );
        if (res.duplicateWarning) dupMsg = res.duplicateWarning;
      }
      setNotice(
        dupMsg
          ? `Uploaded and queued for indexing. Note: ${dupMsg}`
          : `Uploaded ${files.length} file${files.length === 1 ? '' : 's'} to private storage and queued indexing.`
      );
      await onRefresh();
      setTimeout(() => void onRefresh(), 1800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handlePasteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploading(true);
    setError(null);
    try {
      await apiFetch(`/api/cases/${activeCase.id}/documents/paste`, {
        method: 'POST',
        body: JSON.stringify({
          title: pasteTitle,
          text: pasteText,
          tags: pasteTags.split(',').map((t) => t.trim()).filter(Boolean),
        }),
      });
      setPasteTitle('');
      setPasteText('');
      setPasteTags('');
      setShowPaste(false);
      setNotice('Text saved and indexed into the case knowledge base.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save pasted text.');
    } finally {
      setUploading(false);
    }
  };

  const handleToggleApprove = async (doc: LegalDocument) => {
    try {
      await apiFetch(`/api/documents/${doc.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isApproved: !doc.isApproved }),
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update approval status.');
    }
  };

  const handleDelete = async (doc: LegalDocument) => {
    try {
      await apiFetch(`/api/documents/${doc.id}`, { method: 'DELETE' });
      setNotice(`Removed "${doc.title}" and purged its derived index data.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete document.');
    }
  };

  const activeJobs = jobs.filter((j) => j.status === 'queued' || j.status === 'running' || j.status === 'retrying');

  return (
    <div className="h-full overflow-y-auto lawbook-scroll p-6 lg:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-semibold tracking-tight text-[#222222]">
              Knowledge base
            </h2>
            <p className="text-sm text-[#717171] mt-1">
              {activeCase.title} · Upload agreements, scans, spreadsheets, statutes, or audio recordings.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPaste((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DDDDDD] text-sm font-medium text-[#222222] hover:bg-[#F7F7F7] cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Paste text
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FF385C] hover:bg-[#E00B41] text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              <Upload className="w-4 h-4" /> Upload files
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.xlsx,.xls,.csv,.txt,.md,.png,.jpg,.jpeg,.webp,.mp3,.wav,.m4a,.mp4,.webm"
              className="hidden"
              onChange={(e) => void handleUploadFiles(e.target.files)}
            />
          </div>
        </div>

        {/* Drag and drop zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            void handleUploadFiles(e.dataTransfer.files);
          }}
          className={`rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
            dragOver ? 'border-[#FF385C] bg-[#FF385C]/5' : 'border-[#DDDDDD] bg-[#F7F7F7]'
          }`}
        >
          <Upload className="w-5 h-5 text-[#717171] mx-auto mb-2" />
          <p className="text-sm font-medium text-[#222222]">
            {uploading ? 'Uploading and starting indexing...' : 'Drag and drop PDF, scanned PDF, DOCX, XLSX, TXT, MD, images, audio, or video'}
          </p>
          <p className="text-xs text-[#717171] mt-1">
            Files go to private storage (max 25 MB). Duplicates are flagged automatically by SHA-256 hash.
          </p>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl border border-[#C13515]/25 bg-[#FEF2F2] text-sm text-[#991B1B]">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3.5 rounded-xl border border-[#0F766E]/25 bg-[#F0FDFA] text-sm text-[#0F766E] flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" /> {notice}
          </div>
        )}

        {/* Paste text modal inline */}
        {showPaste && (
          <form onSubmit={handlePasteSubmit} className="p-5 rounded-2xl border border-[#EBEBEB] bg-white space-y-4">
            <h3 className="font-display text-base font-semibold text-[#222222]">Add pasted text source</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#222222] mb-1">Title</label>
                <input
                  required
                  value={pasteTitle}
                  onChange={(e) => setPasteTitle(e.target.value)}
                  placeholder="Clause extract or client email"
                  className="w-full px-3 py-2 rounded-xl border border-[#DDDDDD] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#222222] mb-1">Tags (comma separated)</label>
                <input
                  value={pasteTags}
                  onChange={(e) => setPasteTags(e.target.value)}
                  placeholder="Email, Draft, Urgency"
                  className="w-full px-3 py-2 rounded-xl border border-[#DDDDDD] text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#222222] mb-1">Text content</label>
              <textarea
                required
                rows={6}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder="Paste contract clauses, statutory sections, or meeting notes..."
                className="w-full p-3 rounded-xl border border-[#DDDDDD] text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPaste(false)}
                className="px-3.5 py-2 rounded-xl border border-[#DDDDDD] text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploading}
                className="px-4 py-2 rounded-xl bg-[#222222] text-white text-xs font-semibold cursor-pointer"
              >
                Save &amp; index
              </button>
            </div>
          </form>
        )}

        {/* Active background indexing jobs */}
        {activeJobs.length > 0 && (
          <div className="p-4 rounded-2xl border border-[#EBEBEB] bg-white space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#222222]">Indexing progress</h3>
              <button
                type="button"
                onClick={() => void onRefresh()}
                className="inline-flex items-center gap-1 text-xs text-[#717171] hover:text-[#222222] cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" /> Refresh
              </button>
            </div>
            {activeJobs.map((job) => (
              <div key={job.id} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#222222]">{job.documentTitle}</span>
                  <span className="text-[#717171] tabular-nums">{job.progress}% · {job.currentStep}</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-[#EBEBEB] overflow-hidden">
                  <div
                    className="h-full bg-[#FF385C] transition-all"
                    style={{ width: `${job.progress}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Search & collection filter */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-[#717171] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by title, tag, or type..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#DDDDDD] text-sm focus:border-[#222222] focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-1 overflow-x-auto bg-[#F7F7F7] p-1 rounded-xl border border-[#EBEBEB]">
            {collections.map((col) => (
              <button
                key={col}
                type="button"
                onClick={() => setCollectionFilter(col)}
                className={`px-3 py-1 text-xs font-medium rounded-lg capitalize whitespace-nowrap cursor-pointer ${
                  collectionFilter === col
                    ? 'bg-white text-[#222222] shadow-sm'
                    : 'text-[#717171] hover:text-[#222222]'
                }`}
              >
                {col === 'all' ? 'All collections' : col}
              </button>
            ))}
          </div>
        </div>

        {/* Clean single-elevation document table */}
        <div className="rounded-2xl border border-[#EBEBEB] bg-white overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#EBEBEB] text-xs font-semibold text-[#717171] bg-[#F7F7F7]/60">
                <th className="py-3 px-4 w-10">Use</th>
                <th className="py-3 px-4">Document</th>
                <th className="py-3 px-4">Type &amp; collection</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Size / Pages</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EBEBEB]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-sm text-[#717171]">
                    No documents match your filter. Upload a file or paste legal text above.
                  </td>
                </tr>
              ) : (
                filtered.map((doc) => {
                  const checked = selectedSourceIds.includes(doc.id);
                  return (
                    <tr key={doc.id} className="hover:bg-[#F7F7F7]/60 transition-colors">
                      <td className="py-3.5 px-4">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => onToggleSource(doc.id)}
                          aria-label={`Select ${doc.title} for research`}
                          className="w-4 h-4 accent-[#222222] rounded cursor-pointer"
                        />
                      </td>
                      <td className="py-3.5 px-4 min-w-[220px]">
                        <button
                          type="button"
                          onClick={() => onOpenDocument(doc.id)}
                          className="text-left group cursor-pointer"
                        >
                          <div className="flex items-center gap-2 text-sm font-semibold text-[#222222] group-hover:text-[#FF385C] transition-colors">
                            <FileText className="w-4 h-4 shrink-0 text-[#717171]" />
                            <span className="truncate max-w-[300px]">{doc.title}</span>
                          </div>
                          <div className="text-xs text-[#717171] mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span>v{doc.version}</span>
                            {doc.documentDate && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">{doc.documentDate}</span>
                              </>
                            )}
                            {doc.tags.length > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{doc.tags.join(', ')}</span>
                              </>
                            )}
                          </div>
                        </button>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#484848] whitespace-nowrap">
                        <span className="capitalize">{doc.category.replace('_', ' ')}</span>
                        <span className="text-[#717171]"> · {doc.collectionName}</span>
                      </td>
                      <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                        <div className="space-y-0.5">
                          <span
                            className={`font-medium capitalize ${
                              doc.status === 'ready'
                                ? 'text-[#0F766E]'
                                : doc.status === 'error'
                                  ? 'text-[#C13515]'
                                  : 'text-[#B45309]'
                            }`}
                          >
                            {doc.status}
                          </span>
                          {doc.needsReview && (
                            <div className="inline-flex items-center gap-1 text-[#B45309] ml-2">
                              <AlertTriangle className="w-3 h-3" /> Review flags
                            </div>
                          )}
                          {!doc.isApproved && (
                            <div className="text-[#717171]">Unapproved</div>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#717171] text-right tabular-nums whitespace-nowrap">
                        {formatBytes(doc.sizeBytes)} · {doc.pageCount || '—'} pg
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleToggleApprove(doc)}
                            className="px-2 py-1 text-xs rounded-lg border border-[#DDDDDD] text-[#222222] hover:bg-white cursor-pointer"
                          >
                            {doc.isApproved ? 'Approved' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenDocument(doc.id)}
                            aria-label={`Open ${doc.title}`}
                            className="p-1.5 rounded-lg text-[#717171] hover:text-[#222222] hover:bg-white cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(doc)}
                            aria-label={`Delete ${doc.title}`}
                            className="p-1.5 rounded-lg text-[#717171] hover:text-[#C13515] hover:bg-[#FEF2F2] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
