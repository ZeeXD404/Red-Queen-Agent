import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Play,
  ShieldAlert,
  Terminal as TerminalIcon,
  Trash2,
  X,
} from 'lucide-react';
import { useRedQueen } from '../context/RedQueenContext';
import type { PendingShellApproval, SandboxExecRecord } from '../core/types';
import { gateway } from '../services/gatewayClient';
import { WorkspacePreviewPanel } from './WorkspacePreviewPanel';
import { XtermPtyPanel } from './XtermPtyPanel';

interface ChatAgentTerminalProps {
  sessionId: string;
  isStreaming: boolean;
  onSendAiTerminalPrompt: (directive: string) => Promise<void>;
  onClose?: () => void;
}

const PREVIEW_LINES = 6;

const CollapsibleOutput: React.FC<{ text: string; isError?: boolean }> = ({ text, isError }) => {
  const [expanded, setExpanded] = useState(false);
  const lines = useMemo(() => text.replace(/\n$/, '').split('\n'), [text]);
  const needsToggle = lines.length > PREVIEW_LINES;
  const shown = expanded || !needsToggle ? text : `${lines.slice(0, PREVIEW_LINES).join('\n')}\n…`;

  return (
    <div className="space-y-1">
      <pre
        className={`whitespace-pre-wrap break-words bg-[var(--rq-bg)] rounded-lg px-2.5 py-2 overflow-y-auto ${
          expanded ? 'max-h-72' : 'max-h-40'
        } ${isError ? 'text-[var(--rq-error)]' : 'text-[var(--rq-on-surface)]'}`}
      >
        {shown}
      </pre>
      {needsToggle && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1 text-[11px] font-sans text-[var(--rq-on-surface-variant)] hover:text-[var(--rq-primary)]"
        >
          {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
          {expanded ? 'Collapse output' : `Show all ${lines.length} lines`}
        </button>
      )}
    </div>
  );
};

export const ChatAgentTerminal: React.FC<ChatAgentTerminalProps> = ({
  isStreaming,
  onSendAiTerminalPrompt,
  onClose,
}) => {
  const { data, refresh, showToast } = useRedQueen();
  const [subMode, setSubMode] = useState<'stream' | 'pty' | 'preview'>('stream');
  const [inputMode, setInputMode] = useState<'ai' | 'bash'>('ai');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [activePtyToken, setActivePtyToken] = useState<string | null>(null);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [previewReloadKey, setPreviewReloadKey] = useState(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return gateway.onEvent((method, params) => {
      if (method === 'change.event' && params.kind === 'preview.ready') {
        const entry = typeof params.entryPath === 'string' ? params.entryPath : null;
        if (entry) setPreviewPath(entry);
        setPreviewReloadKey((k) => k + 1);
        setSubMode('preview');
      }
    });
  }, []);

  const cwd = data?.sandboxCwd ?? '';
  const pendingApprovals = useMemo(
    () => (data?.pendingShellApprovals ?? []).filter((a) => a.status === 'pending'),
    [data?.pendingShellApprovals],
  );
  const records = useMemo(
    () => [...(data?.terminalHistory ?? [])].reverse(),
    [data?.terminalHistory],
  );

  useEffect(() => {
    if (subMode === 'stream') {
      scrollRef.current?.scrollTo({
        top: scrollRef.current.scrollHeight,
        behavior: 'smooth',
      });
    }
  }, [records.length, pendingApprovals.length, subMode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || busy) return;
    setDraft('');

    const isDirectShell = inputMode === 'bash' || trimmed.startsWith('!');
    const rawCmd = isDirectShell && trimmed.startsWith('!') ? trimmed.slice(1).trim() : trimmed;

    if (isDirectShell) {
      if (!rawCmd) return;
      setBusy(true);
      try {
        await gateway.rest<{ approval: PendingShellApproval }>('/api/sandbox/exec', {
          method: 'POST',
          body: JSON.stringify({ command: rawCmd, source: 'chat' }),
        });
        await refresh();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to queue command');
      } finally {
        setBusy(false);
      }
      return;
    }

    await onSendAiTerminalPrompt(trimmed);
  };

  const handleResolve = async (approval: PendingShellApproval, decision: 'approve' | 'reject') => {
    setResolvingId(approval.id);
    try {
      const res = await gateway.rest<{
        ok: boolean;
        rejected?: boolean;
        ptyToken?: string;
        record?: SandboxExecRecord;
        error?: string;
      }>(`/api/sandbox/approvals/${encodeURIComponent(approval.id)}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      await refresh();
      if (decision === 'reject') {
        showToast('Shell execution rejected');
      } else if (res.ptyToken) {
        setActivePtyToken(res.ptyToken);
        setSubMode('pty');
      } else if (res.error && !res.ok) {
        showToast(res.error);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Approval action failed');
    } finally {
      setResolvingId(null);
    }
  };

  const handleRequestPty = async () => {
    setBusy(true);
    try {
      await gateway.rest('/api/sandbox/pty/request', { method: 'POST' });
      await refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to request PTY');
    } finally {
      setBusy(false);
    }
  };

  const handleClearHistory = async () => {
    try {
      await gateway.rest('/api/sandbox/history?resetCwd=true', { method: 'DELETE' });
      await refresh();
      showToast('Terminal cleared');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Clear failed');
    }
  };

  return (
    <section
      aria-label="Red Queen AI Terminal"
      data-testid="chat-agent-terminal"
      className="flex flex-col h-full min-h-0 bg-[var(--rq-bg)] text-[var(--rq-on-surface)]"
    >
      {/* Clean Single-Row Toolbar */}
      <div className="shrink-0 px-3 py-2 border-b border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="inline-flex rounded-lg border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setSubMode('stream')}
              className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
                subMode === 'stream'
                  ? 'bg-[var(--rq-primary-container)] text-[var(--rq-on-primary-container)]'
                  : 'text-[var(--rq-on-surface-variant)]'
              }`}
            >
              AI & Shell
            </button>
            <button
              type="button"
              onClick={() => setSubMode('pty')}
              className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
                subMode === 'pty'
                  ? 'bg-[var(--rq-primary-container)] text-[var(--rq-on-primary-container)]'
                  : 'text-[var(--rq-on-surface-variant)]'
              }`}
            >
              Bash PTY
            </button>
            <button
              type="button"
              onClick={() => {
                setSubMode('preview');
                setPreviewReloadKey((k) => k + 1);
              }}
              className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
                subMode === 'preview'
                  ? 'bg-[var(--rq-primary-container)] text-[var(--rq-on-primary-container)]'
                  : 'text-[var(--rq-on-surface-variant)]'
              }`}
            >
              Preview
            </button>
          </div>
          <span className="hidden sm:inline text-[11px] font-mono text-[var(--rq-on-surface-variant)] truncate">
            ~/workspace{cwd ? `/${cwd}` : ''}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleClearHistory}
            aria-label="Clear terminal history"
            title="Clear history"
            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg hover:bg-[var(--rq-surface-high)] text-[var(--rq-on-surface-variant)]"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close AI Terminal"
              className="hidden lg:flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg hover:bg-[var(--rq-surface-high)] text-[var(--rq-on-surface-variant)]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Pending Approve / Reject Confirmations */}
      {pendingApprovals.length > 0 && (
        <div
          data-testid="terminal-pending-approvals"
          className="shrink-0 p-3 space-y-2 border-b border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] max-h-56 overflow-y-auto"
        >
          {pendingApprovals.map((appr) => {
            const isBusy = resolvingId === appr.id;
            return (
              <div
                key={appr.id}
                className="rounded-xl border border-[var(--rq-warning)] bg-[var(--rq-surface-low)] p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-1.5 font-medium text-[var(--rq-warning)]">
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                    Approve Shell
                  </span>
                  <span className="font-mono text-[11px] text-[var(--rq-on-surface-variant)]">
                    {appr.source}
                  </span>
                </div>
                <pre className="px-2.5 py-2 rounded-lg bg-[var(--rq-bg)] font-mono text-xs whitespace-pre-wrap break-all max-h-24 overflow-y-auto">
                  {appr.kind === 'code' && appr.code ? appr.code : `$ ${appr.command}`}
                </pre>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleResolve(appr, 'reject')}
                    className="min-h-[36px] px-3 rounded-lg border border-[var(--rq-error)] text-[var(--rq-error)] hover:bg-[var(--rq-surface-high)] text-xs font-medium inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <X className="w-3.5 h-3.5" />
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleResolve(appr, 'approve')}
                    className="min-h-[36px] px-3.5 rounded-lg bg-[var(--rq-primary)] text-[var(--rq-on-primary)] hover:opacity-90 text-xs font-medium inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Approve
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {subMode === 'preview' ? (
        <WorkspacePreviewPanel initialPath={previewPath} reloadKey={previewReloadKey} />
      ) : subMode === 'pty' ? (
        activePtyToken ? (
          <XtermPtyPanel
            ptyToken={activePtyToken}
            onExit={() => {
              setActivePtyToken(null);
              showToast('Bash PTY session closed');
            }}
            onError={(msg) => showToast(msg)}
          />
        ) : (
          <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-6 text-center space-y-3">
            <TerminalIcon className="w-7 h-7 text-[var(--rq-primary)]" />
            <div className="space-y-1 max-w-xs">
              <h3 className="font-display text-sm font-semibold">Interactive Bash PTY</h3>
              <p className="text-xs text-[var(--rq-on-surface-variant)]">
                Requires Approve confirmation before opening the shell.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleRequestPty}
              className="min-h-[40px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-2 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              Start Bash PTY
            </button>
          </div>
        )
      ) : (
        <>
          {/* Clean, Airy Execution Log */}
          <div
            ref={scrollRef}
            className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3 font-mono text-xs"
          >
            {records.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10 space-y-2 text-[var(--rq-on-surface-variant)]">
                <TerminalIcon className="w-6 h-6 text-[var(--rq-primary)] opacity-80" />
                <div className="text-xs font-sans font-medium text-[var(--rq-on-surface)]">
                  Terminal ready
                </div>
                <p className="text-[11px] font-sans max-w-[240px] leading-relaxed">
                  Use <strong>AI Chat</strong> to let Red Queen run commands, or <strong>Raw Bash</strong> for direct shell input.
                </p>
              </div>
            ) : (
              records.map((rec) => (
                <div
                  key={rec.id}
                  className="rounded-xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--rq-on-surface-variant)]">
                    <span className="uppercase font-medium text-[var(--rq-primary)]">
                      {rec.source}
                    </span>
                    <span
                      className="shrink-0 tabular-nums"
                      style={{
                        color: rec.rejected
                          ? 'var(--rq-error)'
                          : rec.exitCode === 0
                            ? 'var(--rq-success)'
                            : 'var(--rq-warning)',
                      }}
                    >
                      {rec.rejected ? 'Rejected' : `exit ${rec.exitCode ?? 'null'} · ${rec.durationMs}ms`}
                    </span>
                  </div>
                  <div className="text-[var(--rq-on-surface)] break-all">$ {rec.command}</div>
                  {rec.stdout && <CollapsibleOutput text={rec.stdout} />}
                  {rec.stderr && <CollapsibleOutput text={rec.stderr} isError />}
                </div>
              ))
            )}
          </div>

          {/* Sleek Dual-Mode Input */}
          <form
            onSubmit={handleSubmit}
            className="shrink-0 border-t border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-3 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setInputMode('ai')}
                  className={`px-2.5 py-1 rounded-md font-medium inline-flex items-center gap-1 ${
                    inputMode === 'ai'
                      ? 'bg-[var(--rq-primary-container)] text-[var(--rq-on-primary-container)]'
                      : 'text-[var(--rq-on-surface-variant)]'
                  }`}
                >
                  <Bot className="w-3 h-3" />
                  AI Chat
                </button>
                <button
                  type="button"
                  onClick={() => setInputMode('bash')}
                  className={`px-2.5 py-1 rounded-md font-medium inline-flex items-center gap-1 ${
                    inputMode === 'bash'
                      ? 'bg-[var(--rq-primary-container)] text-[var(--rq-on-primary-container)]'
                      : 'text-[var(--rq-on-surface-variant)]'
                  }`}
                >
                  <TerminalIcon className="w-3 h-3" />
                  Raw Bash
                </button>
              </div>
              {isStreaming && inputMode === 'ai' && (
                <span className="text-[11px] font-sans text-[var(--rq-primary)]">
                  Working…
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                aria-label={inputMode === 'ai' ? 'Terminal AI chat prompt' : 'Raw Bash shell command'}
                placeholder={
                  inputMode === 'ai'
                    ? 'Ask AI, or prefix ! for bash…'
                    : 'Enter bash command…'
                }
                className="flex-1 min-w-0 bg-[var(--rq-bg)] border border-[var(--rq-outline-variant)] rounded-xl px-3 py-2 text-xs font-mono outline-none focus:border-[var(--rq-primary)]"
              />
              <button
                type="submit"
                disabled={!draft.trim() || busy}
                aria-label="Run terminal input"
                className="min-h-[38px] min-w-[38px] rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] flex items-center justify-center disabled:opacity-40 shrink-0"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            </div>
          </form>
        </>
      )}
    </section>
  );
};
