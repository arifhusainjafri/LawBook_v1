import React, { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowRight,
  Check,
  Download,
  ExternalLink,
  Globe,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { apiDownloadBlob, apiFetch } from '../lib/api.ts';
import type {
  GeminiModelInfo,
  LegalCase,
  ResearchTemplate,
  ResponseLanguage,
  RetrievalMode,
  SavedAnswer,
  UserProfile,
  UserSettings,
  WebSource,
} from '../types.ts';

/* ---------------- Cases View ---------------- */
export function CasesView({
  cases,
  activeCaseId,
  onSelectCase,
  onRefreshCases,
}: {
  cases: LegalCase[];
  activeCaseId: string | null;
  onSelectCase: (id: string) => void;
  onRefreshCases: () => Promise<void>;
}) {
  const [title, setTitle] = useState('');
  const [matterCode, setMatterCode] = useState('');
  const [jurisdiction, setJurisdiction] = useState('India — Central');
  const [description, setDescription] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ case: LegalCase }>('/api/cases', {
        method: 'POST',
        body: JSON.stringify({ title, matterCode, jurisdiction, description }),
      });
      setTitle('');
      setMatterCode('');
      setDescription('');
      setShowNew(false);
      await onRefreshCases();
      onSelectCase(res.case.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create case.');
    } finally {
      setBusy(false);
    }
  };

  const handleSeedSample = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ case: LegalCase }>('/api/cases/seed-sample', { method: 'POST' });
      await onRefreshCases();
      onSelectCase(res.case.id);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    await apiFetch(`/api/cases/${id}`, { method: 'DELETE' });
    await onRefreshCases();
  };

  return (
    <div className="h-full overflow-y-auto lawbook-scroll p-6 lg:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#222222]">Cases &amp; matters</h2>
            <p className="text-sm text-[#717171] mt-1">
              Every matter stays isolated across search, history, previews, citations, and exports.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSeedSample()}
              disabled={busy}
              className="px-3.5 py-2 rounded-xl border border-[#DDDDDD] text-sm font-medium text-[#222222] hover:bg-[#F7F7F7] cursor-pointer"
            >
              Add sample case
            </button>
            <button
              type="button"
              onClick={() => setShowNew((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FF385C] hover:bg-[#E00B41] text-white text-sm font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" /> New case
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl border border-[#C13515]/25 bg-[#FEF2F2] text-sm text-[#991B1B]">{error}</div>
        )}

        {showNew && (
          <form onSubmit={handleCreate} className="p-5 rounded-2xl border border-[#EBEBEB] bg-white space-y-4">
            <h3 className="font-display text-base font-semibold">Create new matter</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1">Case title</label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Meenakshi Textiles v. Bharat Freight"
                  className="w-full px-3 py-2 rounded-xl border border-[#DDDDDD] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Matter code</label>
                <input
                  value={matterCode}
                  onChange={(e) => setMatterCode(e.target.value)}
                  placeholder="CS/DEL/2026/104"
                  className="w-full px-3 py-2 rounded-xl border border-[#DDDDDD] text-sm font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Jurisdiction</label>
              <input
                value={jurisdiction}
                onChange={(e) => setJurisdiction(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#DDDDDD] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Brief summary</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Key parties, forum, and issues to track..."
                className="w-full p-3 rounded-xl border border-[#DDDDDD] text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNew(false)}
                className="px-3.5 py-2 rounded-xl border border-[#DDDDDD] text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-[#222222] text-white text-xs font-semibold cursor-pointer"
              >
                Create case
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {cases.map((c) => {
            const active = c.id === activeCaseId;
            return (
              <div
                key={c.id}
                className={`p-5 rounded-2xl border bg-white flex flex-col justify-between gap-4 transition-colors ${
                  active ? 'border-[#222222]' : 'border-[#EBEBEB] hover:border-[#DDDDDD]'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-[#717171]">
                    <span className="font-mono tabular-nums">{c.matterCode}</span>
                    <span>{c.jurisdiction}</span>
                  </div>
                  <h3 className="font-display text-lg font-semibold text-[#222222]">{c.title}</h3>
                  {c.description && <p className="text-sm text-[#717171] leading-relaxed">{c.description}</p>}
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-[#EBEBEB]">
                  <button
                    type="button"
                    onClick={() => onSelectCase(c.id)}
                    className={`inline-flex items-center gap-1.5 text-sm font-semibold cursor-pointer ${
                      active ? 'text-[#0F766E]' : 'text-[#222222] hover:text-[#FF385C]'
                    }`}
                  >
                    {active ? 'Open in workspace' : 'Switch to case'} <ArrowRight className="w-4 h-4" />
                  </button>
                  {cases.length > 1 && (
                    <button
                      type="button"
                      onClick={() => void handleDelete(c.id)}
                      aria-label={`Delete ${c.title}`}
                      className="p-1.5 rounded-lg text-[#717171] hover:text-[#C13515] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ---------------- Saved Answers View ---------------- */
export function SavedAnswersView({
  activeCase,
  savedAnswers,
  onRefresh,
}: {
  activeCase: LegalCase;
  savedAnswers: SavedAnswer[];
  onRefresh: () => Promise<void>;
}) {
  const handleDelete = async (id: string) => {
    await apiFetch(`/api/saved-answers/${id}`, { method: 'DELETE' });
    await onRefresh();
  };

  const handleExport = async (item: SavedAnswer, format: 'pdf' | 'docx') => {
    await apiDownloadBlob(
      `/api/cases/${activeCase.id}/export`,
      { format, title: item.title, content: item.content, citations: item.citations },
      `${item.title.slice(0, 40)}.${format}`
    );
  };

  return (
    <div className="h-full overflow-y-auto lawbook-scroll p-6 lg:p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#222222]">Saved answers</h2>
          <p className="text-sm text-[#717171] mt-1">
            Bookmarked briefings and citation notes for {activeCase.title}.
          </p>
        </div>

        {savedAnswers.length === 0 ? (
          <div className="p-10 rounded-2xl border border-[#EBEBEB] bg-[#F7F7F7] text-center text-sm text-[#717171]">
            No saved answers yet. Click &ldquo;Save&rdquo; below any research response to keep it here for export.
          </div>
        ) : (
          <div className="space-y-4">
            {savedAnswers.map((item) => (
              <div key={item.id} className="p-5 rounded-2xl border border-[#EBEBEB] bg-white space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-semibold text-[#222222]">{item.title}</h3>
                    <p className="text-xs text-[#717171] tabular-nums mt-0.5">
                      {item.createdAt.slice(0, 10)} · {item.citations.length} verified references
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleExport(item, 'pdf')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DDDDDD] text-xs font-medium hover:bg-[#F7F7F7] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" /> PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExport(item, 'docx')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DDDDDD] text-xs font-medium hover:bg-[#F7F7F7] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" /> DOCX
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(item.id)}
                      aria-label="Delete saved answer"
                      className="p-1.5 rounded-lg text-[#717171] hover:text-[#C13515] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="prose prose-sm max-w-none text-[#484848] border-t border-[#EBEBEB] pt-3">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{item.content}</ReactMarkdown>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------- Website Sources View ---------------- */
export function WebSourcesView({
  activeCase,
  webSources,
  onRefresh,
}: {
  activeCase: LegalCase;
  webSources: WebSource[];
  onRefresh: () => Promise<void>;
}) {
  const [url, setUrl] = useState('');
  const [sourceKind, setSourceKind] = useState<'page' | 'sitemap'>('page');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<{ warning?: string }>(`/api/cases/${activeCase.id}/web-sources`, {
        method: 'POST',
        body: JSON.stringify({ url, sourceKind }),
      });
      setUrl('');
      setMessage(res.warning || 'Snapshot imported. Review and approve before answering from it.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to import web source.');
    } finally {
      setBusy(false);
    }
  };

  const toggleApprove = async (ws: WebSource) => {
    await apiFetch(`/api/web-sources/${ws.id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ approved: !ws.isApproved }),
    });
    await onRefresh();
  };

  const removeSource = async (id: string) => {
    await apiFetch(`/api/web-sources/${id}`, { method: 'DELETE' });
    await onRefresh();
  };

  return (
    <div className="h-full overflow-y-auto lawbook-scroll p-6 lg:p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#222222]">Website sources</h2>
          <p className="text-sm text-[#717171] mt-1">
            Import authorised public pages or sitemaps (for example India Code or tribunal portals). Private network addresses are automatically blocked.
          </p>
        </div>

        <form onSubmit={handleImport} className="p-5 rounded-2xl border border-[#EBEBEB] bg-white space-y-3">
          <div className="flex flex-wrap gap-3">
            <input
              type="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://www.indiacode.nic.in/..."
              className="flex-1 min-w-[240px] px-3.5 py-2.5 rounded-xl border border-[#DDDDDD] text-sm"
            />
            <select
              value={sourceKind}
              onChange={(e) => setSourceKind(e.target.value as 'page' | 'sitemap')}
              className="px-3 py-2.5 rounded-xl border border-[#DDDDDD] text-sm bg-white"
            >
              <option value="page">Single public page</option>
              <option value="sitemap">XML Sitemap</option>
            </select>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2.5 rounded-xl bg-[#FF385C] hover:bg-[#E00B41] text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              {busy ? 'Importing...' : 'Import snapshot'}
            </button>
          </div>
          {error && <p className="text-xs text-[#C13515]">{error}</p>}
          {message && <p className="text-xs text-[#0F766E]">{message}</p>}
        </form>

        <div className="space-y-3">
          {webSources.map((ws) => (
            <div key={ws.id} className="p-4 rounded-2xl border border-[#EBEBEB] bg-white flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#717171] shrink-0" />
                  <h3 className="text-sm font-semibold text-[#222222] truncate">{ws.title}</h3>
                </div>
                <a
                  href={ws.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-[#717171] hover:text-[#FF385C] break-all"
                >
                  {ws.url} <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
                <p className="text-xs text-[#484848]">
                  {ws.lastError || ws.lastDiffSummary || 'Ready for approval.'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void toggleApprove(ws)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                    ws.isApproved
                      ? 'bg-[#F0FDFA] text-[#0F766E] border-[#0F766E]/30'
                      : 'bg-white text-[#222222] border-[#DDDDDD] hover:bg-[#F7F7F7]'
                  }`}
                >
                  {ws.isApproved ? 'Approved' : 'Approve'}
                </button>
                <button
                  type="button"
                  onClick={() => void removeSource(ws.id)}
                  aria-label="Remove web source"
                  className="p-1.5 rounded-lg text-[#717171] hover:text-[#C13515] cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------------- Reports & Research Tools View ---------------- */
export function ReportsToolsView({
  templates,
  onRunTemplate,
  onRefreshTemplates,
}: {
  templates: ResearchTemplate[];
  onRunTemplate: (prompt: string) => void;
  onRefreshTemplates: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Custom');
  const [promptBody, setPromptBody] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/templates', {
      method: 'POST',
      body: JSON.stringify({ name, category, description: 'Custom workflow template', promptBody }),
    });
    setName('');
    setPromptBody('');
    setShowCreate(false);
    await onRefreshTemplates();
  };

  return (
    <div className="h-full overflow-y-auto lawbook-scroll p-6 lg:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#222222]">Reports &amp; research tools</h2>
            <p className="text-sm text-[#717171] mt-1">
              Run structured legal workflows on your selected case sources, or build custom templates.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#222222] text-white text-sm font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Custom template
          </button>
        </div>

        {showCreate && (
          <form onSubmit={handleSaveTemplate} className="p-5 rounded-2xl border border-[#EBEBEB] bg-white space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Template name (e.g., Lease Deed Audit)"
                className="px-3 py-2 rounded-xl border border-[#DDDDDD] text-sm"
              />
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Category"
                className="px-3 py-2 rounded-xl border border-[#DDDDDD] text-sm"
              />
            </div>
            <textarea
              required
              rows={4}
              value={promptBody}
              onChange={(e) => setPromptBody(e.target.value)}
              placeholder="Write instructions for what clauses, risks, dates, or tables to check..."
              className="w-full p-3 rounded-xl border border-[#DDDDDD] text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-3 py-1.5 rounded-lg border border-[#DDDDDD] text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-[#FF385C] text-white text-xs font-semibold cursor-pointer"
              >
                Save template
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {templates.map((tpl) => (
            <div key={tpl.id} className="p-5 rounded-2xl border border-[#EBEBEB] bg-white flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[#717171]">{tpl.category}</p>
                <h3 className="font-display text-base font-semibold text-[#222222]">{tpl.name}</h3>
                <p className="text-sm text-[#717171] leading-relaxed">{tpl.description}</p>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-[#EBEBEB]">
                <button
                  type="button"
                  onClick={() => onRunTemplate(tpl.promptBody)}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#FF385C] hover:underline cursor-pointer"
                >
                  Open in research chat <ArrowRight className="w-4 h-4" />
                </button>
                {!tpl.isBuiltIn && (
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/api/templates/${tpl.id}`, { method: 'DELETE' });
                      await onRefreshTemplates();
                    }}
                    className="p-1 text-[#717171] hover:text-[#C13515] cursor-pointer"
                    aria-label="Delete custom template"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------------- Settings View (No API Key Inputs!) ---------------- */
export function SettingsView({
  user,
  settings,
  onSettingsUpdated,
}: {
  user: UserProfile;
  settings: UserSettings;
  onSettingsUpdated: (u: UserProfile, s: UserSettings) => void;
}) {
  const [models, setModels] = useState<GeminiModelInfo[]>([]);
  const [selectedModel, setSelectedModel] = useState(settings.selectedModel);
  const [retrievalMode, setRetrievalMode] = useState<RetrievalMode>(settings.retrievalMode);
  const [responseLanguage, setResponseLanguage] = useState<ResponseLanguage>(settings.responseLanguage);
  const [fullName, setFullName] = useState(user.fullName);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    apiFetch<{ models: GeminiModelInfo[] }>('/api/gemini/models')
      .then((res) => setModels(res.models))
      .catch(() => {});
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      const res = await apiFetch<{ user: UserProfile; settings: UserSettings }>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({ selectedModel, retrievalMode, responseLanguage, fullName }),
      });
      onSettingsUpdated(res.user, res.settings);
      setSavedNotice(true);
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/gemini/test', {
        method: 'POST',
        body: JSON.stringify({ model: selectedModel }),
      });
      setTestResult(res);
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to test Gemini connection.',
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto lawbook-scroll p-6 lg:p-8">
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#222222]">Settings</h2>
          <p className="text-sm text-[#717171] mt-1">
            Configure your language, model selection, retrieval mode, and check server connection health.
          </p>
        </div>

        {/* Server connection status summary (read-only, no key inputs!) */}
        <div className="p-5 rounded-2xl border border-[#EBEBEB] bg-white space-y-3">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#222222]">
              <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
              Server connection check
            </div>
            <button
              type="button"
              onClick={() => void handleTestConnection()}
              disabled={testing}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-[#222222] text-xs font-semibold text-[#222222] hover:bg-[#F7F7F7] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
              {testing ? 'Testing...' : 'Test Gemini connection'}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[#F7F7F7] border border-[#EBEBEB]">
              <p className="font-semibold text-[#222222]">Gemini AI (Server)</p>
              <p className={`mt-1 ${settings.geminiConfigured ? 'text-[#0F766E]' : 'text-[#B45309]'}`}>
                {settings.geminiConfigured ? 'Configured on server' : 'Not configured yet (Local Search active)'}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-[#F7F7F7] border border-[#EBEBEB]">
              <p className="font-semibold text-[#222222]">Database backend</p>
              <p className="mt-1 text-[#484848]">
                {settings.supabaseConfigured ? 'Connected to Supabase PostgreSQL' : 'Local isolated workspace mode (SETUP.sql ready)'}
              </p>
            </div>
          </div>
          {testResult && (
            <div
              className={`p-3 rounded-xl text-xs border ${
                testResult.ok
                  ? 'border-[#0F766E]/30 bg-[#F0FDFA] text-[#0F766E]'
                  : 'border-[#C13515]/30 bg-[#FEF2F2] text-[#991B1B]'
              }`}
            >
              {testResult.message}
            </div>
          )}
        </div>

        <form onSubmit={handleSave} className="p-5 rounded-2xl border border-[#EBEBEB] bg-white space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#222222] mb-1.5">Display name</label>
              <input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDDDDD] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#222222] mb-1.5">Default answer language</label>
              <select
                value={responseLanguage}
                onChange={(e) => setResponseLanguage(e.target.value as ResponseLanguage)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDDDDD] text-sm bg-white"
              >
                <option value="English">English</option>
                <option value="Hindi">Hindi</option>
                <option value="Hinglish">Hinglish</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#222222] mb-2">Gemini model selection</label>
            <div className="space-y-2">
              {models.map((m) => (
                <label
                  key={m.id}
                  className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                    selectedModel === m.id ? 'border-[#222222] bg-[#F7F7F7]' : 'border-[#EBEBEB] hover:border-[#DDDDDD]'
                  }`}
                >
                  <input
                    type="radio"
                    name="model"
                    checked={selectedModel === m.id}
                    onChange={() => setSelectedModel(m.id)}
                    className="mt-1 accent-[#222222]"
                  />
                  <div>
                    <p className="text-sm font-semibold text-[#222222]">
                      {m.label}
                    </p>
                    <p className="text-xs text-[#717171] mt-0.5">{m.description}</p>
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#222222] mb-1.5">Retrieval mode</label>
            <select
              value={retrievalMode}
              onChange={(e) => setRetrievalMode(e.target.value as RetrievalMode)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDDDDD] text-sm bg-white"
            >
              <option value="hybrid">Gemini Hybrid (Semantic embeddings + keyword ranking)</option>
              <option value="semantic">Gemini Context (Direct reasoning over filtered passages)</option>
              <option value="local">Local Search Only (Offline keyword matching)</option>
            </select>
          </div>

          <div className="flex items-center justify-between pt-2">
            {savedNotice ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F766E]">
                <Check className="w-4 h-4" /> Settings saved
              </span>
            ) : (
              <span className="text-xs text-[#717171]">
                Server secrets stay outside the browser and are configured in hosting settings.
              </span>
            )}
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-[#FF385C] hover:bg-[#E00B41] text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
