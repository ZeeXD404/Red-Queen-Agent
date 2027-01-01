import React, { useMemo, useState } from 'react';
import { Archive, Download, GitBranch, MessageSquare, Plus, Search, Trash2 } from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import { useRedQueen } from '../context/RedQueenContext';
import { gateway } from '../services/gatewayClient';

export const HistoryScreen: React.FC = () => {
  const { data, activeSessionId, navigate, createNewSession, refresh, showToast } = useRedQueen();
  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  const sessions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.sessions ?? [])
      .filter((s) => s.archived === showArchived)
      .filter(
        (s) =>
          !q ||
          s.title.toLowerCase().includes(q) ||
          s.lastPreview.toLowerCase().includes(q) ||
          s.model.toLowerCase().includes(q),
      )
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [data?.sessions, query, showArchived]);

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <ScreenTopBar
        title="Session History"
        subtitle={`${sessions.length} conversation(s)`}
        actions={
          <button
            type="button"
            onClick={() => createNewSession()}
            className="h-9 px-3 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> New Chat
          </button>
        }
      />

      <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-4">
        <div className="max-w-4xl mx-auto space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[220px] flex items-center gap-2 px-3 py-2 rounded-xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)]">
              <Search className="w-4 h-4 text-[var(--rq-on-surface-variant)]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search sessions by title, preview, or model…"
                aria-label="Search session history"
                className="flex-1 bg-transparent text-sm outline-none"
              />
            </div>

            <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--rq-surface-container)] border border-[var(--rq-outline-variant)]">
              <button
                type="button"
                onClick={() => setShowArchived(false)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  !showArchived
                    ? 'bg-[var(--rq-surface-highest)] text-[var(--rq-on-surface)]'
                    : 'text-[var(--rq-on-surface-variant)]'
                }`}
              >
                Active
              </button>
              <button
                type="button"
                onClick={() => setShowArchived(true)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  showArchived
                    ? 'bg-[var(--rq-surface-highest)] text-[var(--rq-on-surface)]'
                    : 'text-[var(--rq-on-surface-variant)]'
                }`}
              >
                Archived
              </button>
            </div>
          </div>

          {sessions.length === 0 ? (
            <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-10 text-center space-y-3">
              <p className="text-sm text-[var(--rq-on-surface-variant)]">
                {showArchived ? 'No archived sessions.' : 'No matching conversations found.'}
              </p>
              {!showArchived && (
                <button
                  type="button"
                  onClick={() => createNewSession()}
                  className="px-4 py-2 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium"
                >
                  Start New Session
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {sessions.map((s) => {
                const isCurrent = s.id === activeSessionId;
                return (
                  <div
                    key={s.id}
                    className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => navigate('chat', { sessionId: s.id })}
                      className="text-left min-w-0 flex-1 space-y-1"
                    >
                      <div className="flex items-center gap-2">
                        <MessageSquare className="w-4 h-4 shrink-0 text-[var(--rq-primary)]" />
                        <span className="font-medium text-sm truncate">
                          {s.title}
                        </span>
                        {isCurrent && (
                          <span className="text-xs font-mono text-[var(--rq-primary)]">
                            · Current
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--rq-on-surface-variant)] truncate">
                        {s.lastPreview || 'Empty session'}
                      </p>
                      <div className="flex items-center gap-2 text-[11px] font-mono text-[var(--rq-on-surface-variant)]">
                        <span>{s.model}</span>
                        <span aria-hidden="true">·</span>
                        <span>{s.messageCount} msgs</span>
                        <span aria-hidden="true">·</span>
                        <span>{(s.tokensIn + s.tokensOut).toLocaleString()} tok</span>
                        <span aria-hidden="true">·</span>
                        <span>{new Date(s.updatedAt).toLocaleString()}</span>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await gateway.rpc('session.branch', { sessionId: s.id });
                          await refresh();
                          showToast(`Branched "${s.title}"`);
                        }}
                        aria-label={`Branch ${s.title}`}
                        className="p-2 rounded-lg hover:bg-[var(--rq-surface-high)] text-[var(--rq-on-surface-variant)]"
                      >
                        <GitBranch className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const msgs = data?.messages[s.id] ?? [];
                          const md = msgs.map((m) => `### ${m.role}\n\n${m.content}`).join('\n\n');
                          const blob = new Blob([md], { type: 'text/markdown' });
                          const u = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = u;
                          a.download = `${s.id}.md`;
                          a.click();
                          URL.revokeObjectURL(u);
                        }}
                        aria-label={`Export ${s.title}`}
                        className="p-2 rounded-lg hover:bg-[var(--rq-surface-high)] text-[var(--rq-on-surface-variant)]"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await gateway.rpc('session.archive', {
                            sessionId: s.id,
                            archived: !s.archived,
                          });
                          await refresh();
                          showToast(s.archived ? 'Restored session' : 'Archived session');
                        }}
                        aria-label={s.archived ? `Restore ${s.title}` : `Archive ${s.title}`}
                        className="p-2 rounded-lg hover:bg-[var(--rq-surface-high)] text-[var(--rq-on-surface-variant)]"
                      >
                        <Archive className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await gateway.rpc('session.delete', { sessionId: s.id });
                          await refresh();
                          showToast('Deleted session');
                        }}
                        aria-label={`Delete ${s.title}`}
                        className="p-2 rounded-lg hover:bg-[var(--rq-surface-high)] text-[var(--rq-error)]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
