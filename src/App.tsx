import React, { useCallback, useEffect, useState } from 'react';
import {
  Bookmark,
  Briefcase,
  FileStack,
  Globe,
  LayoutTemplate,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Scale,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen.tsx';
import { ChatWorkspace } from './components/ChatWorkspace.tsx';
import { KnowledgeBaseView } from './components/KnowledgeBaseView.tsx';
import {
  CasesView,
  ReportsToolsView,
  SavedAnswersView,
  SettingsView,
  WebSourcesView,
} from './components/SecondaryViews.tsx';
import { SourceViewer } from './components/SourceViewer.tsx';
import { apiFetch, setMemoryToken } from './lib/api.ts';
import type {
  ChatMessage,
  Conversation,
  IngestionJob,
  LegalCase,
  LegalDocument,
  ResearchTemplate,
  ResponseLanguage,
  SavedAnswer,
  UserProfile,
  UserSettings,
  VerifiedCitation,
  WebSource,
} from './types.ts';

type WorkspaceTab =
  | 'chat'
  | 'knowledge'
  | 'cases'
  | 'saved'
  | 'web'
  | 'reports'
  | 'settings';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);

  const [tab, setTab] = useState<WorkspaceTab>('chat');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [cases, setCases] = useState<LegalCase[]>([]);
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);

  const [documents, setDocuments] = useState<LegalDocument[]>([]);
  const [jobs, setJobs] = useState<IngestionJob[]>([]);
  const [webSources, setWebSources] = useState<WebSource[]>([]);
  const [savedAnswers, setSavedAnswers] = useState<SavedAnswer[]>([]);
  const [templates, setTemplates] = useState<ResearchTemplate[]>([]);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [historySearch, setHistorySearch] = useState('');
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);

  const [viewerDocId, setViewerDocId] = useState<string | null>(null);
  const [activeCitation, setActiveCitation] = useState<VerifiedCitation | null>(null);

  const [language, setLanguage] = useState<ResponseLanguage>('English');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);

  const activeCase = cases.find((c) => c.id === activeCaseId) || null;

  // Restore existing cookie session on mount
  useEffect(() => {
    apiFetch<{ user: UserProfile; settings: UserSettings }>('/api/auth/me')
      .then((res) => {
        setUser(res.user);
        setSettings(res.settings);
        setLanguage(res.settings.responseLanguage || 'English');
      })
      .catch(() => {
        // Not signed in yet
      })
      .finally(() => setBooting(false));
  }, []);

  const refreshCases = useCallback(async () => {
    const res = await apiFetch<{ cases: LegalCase[] }>('/api/cases');
    setCases(res.cases);
    setActiveCaseId((prev) =>
      prev && res.cases.some((c) => c.id === prev) ? prev : res.cases[0]?.id || null
    );
  }, []);

  const refreshTemplates = useCallback(async () => {
    const res = await apiFetch<{ templates: ResearchTemplate[] }>('/api/templates');
    setTemplates(res.templates);
  }, []);

  const refreshCaseData = useCallback(
    async (caseId: string, q?: string) => {
      const [docsRes, convRes, savedRes, webRes] = await Promise.all([
        apiFetch<{ documents: LegalDocument[]; jobs: IngestionJob[] }>(
          `/api/cases/${caseId}/documents`
        ),
        apiFetch<{ conversations: Conversation[] }>(
          `/api/cases/${caseId}/conversations${q ? `?q=${encodeURIComponent(q)}` : ''}`
        ),
        apiFetch<{ savedAnswers: SavedAnswer[] }>(`/api/cases/${caseId}/saved-answers`),
        apiFetch<{ webSources: WebSource[] }>(`/api/cases/${caseId}/web-sources`),
      ]);
      setDocuments(docsRes.documents);
      setJobs(docsRes.jobs);
      setConversations(convRes.conversations);
      setSavedAnswers(savedRes.savedAnswers);
      setWebSources(webRes.webSources);

      const readyIds = docsRes.documents
        .filter((d) => d.status === 'ready' && d.isApproved)
        .map((d) => d.id);
      setSelectedSourceIds((prev) => {
        const kept = prev.filter((id) => readyIds.includes(id));
        return kept.length > 0 ? kept : readyIds;
      });
      setActiveConvId((prev) =>
        prev && convRes.conversations.some((c) => c.id === prev)
          ? prev
          : convRes.conversations[0]?.id || null
      );
    },
    []
  );

  const loadMessages = useCallback(async (convId: string | null) => {
    if (!convId) {
      setMessages([]);
      return;
    }
    const res = await apiFetch<{ conversation: Conversation; messages: ChatMessage[] }>(
      `/api/conversations/${convId}/messages`
    );
    setMessages(res.messages);
    if (res.conversation.selectedSourceIds?.length) {
      setSelectedSourceIds(res.conversation.selectedSourceIds);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    void refreshCases();
    void refreshTemplates();
  }, [user, refreshCases, refreshTemplates]);

  useEffect(() => {
    if (!user || !activeCaseId) return;
    void refreshCaseData(activeCaseId, historySearch);
  }, [user, activeCaseId, historySearch, refreshCaseData]);

  useEffect(() => {
    if (!user || !activeConvId) {
      setMessages([]);
      return;
    }
    void loadMessages(activeConvId);
  }, [user, activeConvId, loadMessages]);

  const handleAuthenticated = (u: UserProfile, s: UserSettings) => {
    setUser(u);
    setSettings(s);
    setLanguage(s.responseLanguage || 'English');
    setTab('chat');
  };

  const handleLogout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setMemoryToken(null);
    setUser(null);
    setSettings(null);
    setCases([]);
    setActiveCaseId(null);
    setDocuments([]);
    setConversations([]);
    setActiveConvId(null);
    setMessages([]);
    setViewerDocId(null);
    setActiveCitation(null);
  };

  const handleNewResearch = async () => {
    if (!activeCaseId) return;
    const readyIds = documents.filter((d) => d.status === 'ready' && d.isApproved).map((d) => d.id);
    const res = await apiFetch<{ conversation: Conversation }>(
      `/api/cases/${activeCaseId}/conversations`,
      {
        method: 'POST',
        body: JSON.stringify({ title: 'New Research', selectedSourceIds: readyIds }),
      }
    );
    setConversations((prev) => [res.conversation, ...prev]);
    setActiveConvId(res.conversation.id);
    setMessages([]);
    setSelectedSourceIds(readyIds);
    setChatError(null);
    setTab('chat');
    setMobileMenuOpen(false);
  };

  const handleDeleteConv = async (convId: string) => {
    await apiFetch(`/api/conversations/${convId}`, { method: 'DELETE' });
    setConversations((prev) => prev.filter((c) => c.id !== convId));
    if (activeConvId === convId) {
      setActiveConvId(null);
      setMessages([]);
    }
  };

  const handleAsk = async (
    question: string,
    opts?: { useLocalSearchOnly?: boolean; isRetry?: boolean }
  ) => {
    if (!activeCaseId) return;
    setSending(true);
    setChatError(null);
    try {
      let convId = activeConvId;
      if (!convId) {
        const created = await apiFetch<{ conversation: Conversation }>(
          `/api/cases/${activeCaseId}/conversations`,
          {
            method: 'POST',
            body: JSON.stringify({
              title: question.slice(0, 62),
              selectedSourceIds,
            }),
          }
        );
        convId = created.conversation.id;
        setActiveConvId(convId);
        setConversations((prev) => [created.conversation, ...prev]);
      }

      const res = await apiFetch<{
        conversation: Conversation;
        assistantMessage: ChatMessage;
      }>(`/api/conversations/${convId}/ask`, {
        method: 'POST',
        body: JSON.stringify({
          question,
          selectedSourceIds,
          language,
          useLocalSearchOnly: opts?.useLocalSearchOnly,
          isRetry: opts?.isRetry,
        }),
      });

      await loadMessages(convId);
      setConversations((prev) =>
        prev.map((c) => (c.id === res.conversation.id ? res.conversation : c))
      );
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to complete research request.');
    } finally {
      setSending(false);
    }
  };

  const handleToggleSource = (docId: string) => {
    setSelectedSourceIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  };

  const handleOpenCitation = (citation: VerifiedCitation) => {
    setActiveCitation(citation);
    setViewerDocId(citation.documentId);
  };

  const handleOpenDocument = (docId: string) => {
    setActiveCitation(null);
    setViewerDocId(docId);
  };

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white text-sm text-[#717171]">
        Loading LawBook AI...
      </div>
    );
  }

  if (!user || !settings) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  const navItems: Array<{ id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'chat', label: 'Research chat', icon: MessageSquare },
    { id: 'knowledge', label: 'Knowledge base', icon: FileStack },
    { id: 'cases', label: 'Cases', icon: Briefcase },
    { id: 'saved', label: 'Saved answers', icon: Bookmark },
    { id: 'web', label: 'Website sources', icon: Globe },
    { id: 'reports', label: 'Reports & tools', icon: LayoutTemplate },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const renderSidebarContent = () => (
    <div className="h-full flex flex-col bg-[#F7F7F7] border-r border-[#EBEBEB]">
      {/* Brand header */}
      <div className="px-4 py-4 flex items-center justify-between border-b border-[#EBEBEB] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#FF385C] text-white flex items-center justify-center shrink-0">
            <Scale className="w-3.5 h-3.5" />
          </div>
          <span className="font-display text-base font-bold tracking-tight text-[#222222] truncate">
            LawBook AI
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation"
          className="lg:hidden p-1.5 rounded-lg text-[#717171] hover:text-[#222222] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Case switcher */}
      <div className="px-3 py-3 border-b border-[#EBEBEB] shrink-0">
        <label htmlFor="case-switcher" className="block text-[11px] font-semibold text-[#717171] mb-1 px-1">
          Active matter
        </label>
        <select
          id="case-switcher"
          value={activeCaseId || ''}
          onChange={(e) => {
            setActiveCaseId(e.target.value);
            setViewerDocId(null);
            setActiveCitation(null);
            setActiveConvId(null);
          }}
          className="w-full px-2.5 py-2 rounded-xl border border-[#DDDDDD] bg-white text-xs font-semibold text-[#222222] truncate focus:border-[#222222] focus:outline-none"
        >
          {cases.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => void handleNewResearch()}
          className="mt-2.5 w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[#FF385C] hover:bg-[#E00B41] text-white text-xs font-semibold transition-colors cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" /> New research
        </button>
      </div>

      {/* Navigation items */}
      <nav aria-label="Workspace navigation" className="px-2 py-2.5 space-y-0.5 shrink-0">
        {navItems.map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-white text-[#222222] shadow-xs border border-[#EBEBEB]'
                  : 'text-[#484848] hover:bg-[#EBEBEB]/60 hover:text-[#222222] border border-transparent'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Searchable history */}
      <div className="flex-1 min-h-0 flex flex-col border-t border-[#EBEBEB] pt-3">
        <div className="px-3 mb-2 shrink-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#717171] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              placeholder="Search history..."
              aria-label="Search research history"
              className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-[#DDDDDD] bg-white text-xs text-[#222222] placeholder:text-[#9CA3AF] focus:border-[#222222] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto lawbook-scroll px-2 pb-3 space-y-0.5">
          <p className="px-2 py-1 text-[11px] font-semibold text-[#717171]">Recent research</p>
          {conversations.length === 0 ? (
            <p className="px-2 py-2 text-xs text-[#717171]">No matching threads yet.</p>
          ) : (
            conversations.map((cv) => (
              <div
                key={cv.id}
                className={`group flex items-center justify-between gap-1 px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                  activeConvId === cv.id && tab === 'chat'
                    ? 'bg-white text-[#222222] font-medium border border-[#EBEBEB]'
                    : 'text-[#484848] hover:bg-[#EBEBEB]/60 border border-transparent'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveConvId(cv.id);
                    setTab('chat');
                    setMobileMenuOpen(false);
                  }}
                  className="flex-1 text-left truncate cursor-pointer"
                >
                  {cv.title}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteConv(cv.id)}
                  aria-label="Delete thread"
                  className="opacity-0 group-hover:opacity-100 p-1 text-[#717171] hover:text-[#C13515] cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Footer account */}
      <div className="p-3 border-t border-[#EBEBEB] flex items-center justify-between gap-2 shrink-0 bg-[#F7F7F7]">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#222222] truncate">{user.fullName}</p>
          <p className="text-[11px] text-[#717171] truncate">{user.email}</p>
        </div>
        <button
          type="button"
          onClick={() => void handleLogout()}
          aria-label="Sign out"
          title="Sign out"
          className="p-2 rounded-lg text-[#717171] hover:text-[#222222] hover:bg-[#EBEBEB] shrink-0 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="h-screen w-full overflow-hidden flex bg-white text-[#222222]">
      {/* Desktop collapsible sidebar */}
      {sidebarOpen && (
        <aside className="hidden lg:block w-[264px] shrink-0 h-full">
          {renderSidebarContent()}
        </aside>
      )}

      {/* Mobile slide-over drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/35" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-[280px] max-w-[85vw] h-full shadow-xl">
            {renderSidebarContent()}
          </div>
        </div>
      )}

      {/* Center workspace column */}
      <div className="flex-1 min-w-0 flex flex-col h-full">
        {/* Clean top workspace header */}
        <header className="h-14 px-4 border-b border-[#EBEBEB] bg-white flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 rounded-lg text-[#484848] hover:bg-[#F7F7F7] cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
              className="hidden lg:inline-flex p-2 rounded-lg text-[#484848] hover:bg-[#F7F7F7] cursor-pointer"
            >
              {sidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
            </button>
            <div className="min-w-0 flex items-center gap-2 text-sm">
              <span className="font-display font-semibold text-[#222222] truncate">
                {activeCase?.title || 'LawBook AI'}
              </span>
              {activeCase && (
                <span className="hidden sm:inline text-xs text-[#717171] font-mono tabular-nums whitespace-nowrap shrink-0">
                  {activeCase.matterCode}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (viewerDocId) {
                  setViewerDocId(null);
                } else if (documents[0]) {
                  handleOpenDocument(documents[0].id);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DDDDDD] text-xs font-medium text-[#222222] hover:bg-[#F7F7F7] whitespace-nowrap cursor-pointer"
            >
              {viewerDocId ? (
                <>
                  <PanelRightClose className="w-3.5 h-3.5" /> Hide viewer
                </>
              ) : (
                <>
                  <PanelRightOpen className="w-3.5 h-3.5" /> Source viewer
                </>
              )}
            </button>
          </div>
        </header>

        {/* Active main panel + optional right-hand source viewer */}
        <div className="flex-1 min-h-0 flex overflow-hidden relative">
          <main className="flex-1 min-w-0 h-full overflow-hidden">
            {activeCase && tab === 'chat' && (
              <ChatWorkspace
                activeCase={activeCase}
                conversationId={activeConvId}
                documents={documents}
                selectedSourceIds={selectedSourceIds}
                onToggleSource={handleToggleSource}
                onSelectAllSources={() =>
                  setSelectedSourceIds(
                    documents.filter((d) => d.status === 'ready' && d.isApproved).map((d) => d.id)
                  )
                }
                messages={messages}
                language={language}
                onLanguageChange={setLanguage}
                geminiConfigured={settings.geminiConfigured}
                onOpenCitation={handleOpenCitation}
                onOpenDocument={handleOpenDocument}
                onAsk={handleAsk}
                onMessagesChanged={() => void loadMessages(activeConvId)}
                onSavedAnswerCreated={() => activeCaseId && void refreshCaseData(activeCaseId, historySearch)}
                sending={sending}
                chatError={chatError}
                onClearError={() => setChatError(null)}
                pendingPrompt={pendingPrompt}
                onConsumePendingPrompt={() => setPendingPrompt(null)}
              />
            )}

            {activeCase && tab === 'knowledge' && (
              <KnowledgeBaseView
                activeCase={activeCase}
                documents={documents}
                jobs={jobs}
                selectedSourceIds={selectedSourceIds}
                onToggleSource={handleToggleSource}
                onOpenDocument={handleOpenDocument}
                onRefresh={() => refreshCaseData(activeCase.id, historySearch)}
              />
            )}

            {tab === 'cases' && (
              <CasesView
                cases={cases}
                activeCaseId={activeCaseId}
                onSelectCase={(id) => {
                  setActiveCaseId(id);
                  setTab('chat');
                }}
                onRefreshCases={refreshCases}
              />
            )}

            {activeCase && tab === 'saved' && (
              <SavedAnswersView
                activeCase={activeCase}
                savedAnswers={savedAnswers}
                onRefresh={() => refreshCaseData(activeCase.id, historySearch)}
              />
            )}

            {activeCase && tab === 'web' && (
              <WebSourcesView
                activeCase={activeCase}
                webSources={webSources}
                onRefresh={() => refreshCaseData(activeCase.id, historySearch)}
              />
            )}

            {tab === 'reports' && (
              <ReportsToolsView
                templates={templates}
                onRunTemplate={(prompt) => {
                  setPendingPrompt(prompt);
                  setTab('chat');
                }}
                onRefreshTemplates={refreshTemplates}
              />
            )}

            {tab === 'settings' && (
              <SettingsView
                user={user}
                settings={settings}
                onSettingsUpdated={(u, s) => {
                  setUser(u);
                  setSettings(s);
                  setLanguage(s.responseLanguage);
                }}
              />
            )}
          </main>

          {/* Right-hand Source Viewer (docked on xl, overlay on smaller screens) */}
          {viewerDocId && (
            <>
              <div className="hidden xl:block w-[420px] shrink-0 h-full">
                <SourceViewer
                  documentId={viewerDocId}
                  activeCitation={activeCitation}
                  onClose={() => setViewerDocId(null)}
                  onDocumentUpdated={() => activeCaseId && void refreshCaseData(activeCaseId, historySearch)}
                />
              </div>
              <div className="xl:hidden fixed inset-y-0 right-0 z-40 w-full sm:w-[420px] shadow-2xl">
                <SourceViewer
                  documentId={viewerDocId}
                  activeCitation={activeCitation}
                  onClose={() => setViewerDocId(null)}
                  onDocumentUpdated={() => activeCaseId && void refreshCaseData(activeCaseId, historySearch)}
                />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
