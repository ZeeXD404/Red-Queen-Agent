import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  ListChecks,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import { XtermPtyPanel } from '../components/XtermPtyPanel';
import { useRedQueen } from '../context/RedQueenContext';
import type { PendingShellApproval, SandboxExecRecord } from '../core/types';
import { gateway } from '../services/gatewayClient';

interface ResolveApprovalApiResponse {
  ok: boolean;
  rejected?: boolean;
  alreadyResolved?: boolean;
  approval?: PendingShellApproval;
  record?: SandboxExecRecord;
  ptyToken?: string;
  error?: string;
}

const QUICK_COMMANDS = [
  'ls -la | head -n 12',
  'pwd',
  'cat agent-manifest.json',
  'g++ --version | head -n 1',
  'python3 --version',
  'node -v',
  'printenv | grep GEMINI || echo CLEAN_ENV',
];

const CODE_EXAMPLES: Record<'javascript' | 'typescript' | 'python' | 'cpp', string> = {
  javascript: `import fs from 'fs';\nconst manifest = JSON.parse(fs.readFileSync('agent-manifest.json', 'utf8'));\nconsole.log('Agent:', manifest.agent);\nconsole.log('Node:', process.version);`,
  typescript: `interface Telemetry { agent: string; rank: number; }\nconst t: Telemetry = { agent: 'Red Queen', rank: 1 };\nconsole.log(\`\${t.agent} rank #\${t.rank}\`);`,
  python: `import json, platform\nwith open('agent-manifest.json') as f:\n    manifest = json.load(f)\nprint(f"Python {platform.python_version()} inside {manifest['agent']} workspace")\nprint("Squares:", [x * x for x in range(1, 6)])`,
  cpp: `#include <iostream>\n#include <vector>\nint main() {\n  std::vector<int> v = {1, 2, 3, 5, 8};\n  int sum = 0;\n  for (int x : v) sum += x;\n  std::cout << "C++20 g++ sandbox sum = " << sum << std::endl;\n  return 0;\n}`,
};

export const TerminalScreen: React.FC = () => {
  const { data, refresh, showToast } = useRedQueen();
  const [tab, setTab] = useState<'pty' | 'guarded' | 'code'>('pty');
  const [ptyToken, setPtyToken] = useState<string | null>(null);
  const [ptyGateNote, setPtyGateNote] = useState<string | null>(null);

  const [commandInput, setCommandInput] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [historyCursor, setHistoryCursor] = useState<number>(-1);

  const [codeLang, setCodeLang] = useState<'javascript' | 'typescript' | 'python' | 'cpp'>('javascript');
  const [codeText, setCodeText] = useState(CODE_EXAMPLES.javascript);
  const [lastCodeRecord, setLastCodeRecord] = useState<SandboxExecRecord | null>(null);

  const logBottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const cwd = data?.sandboxCwd ?? '';
  const pendingApprovals = useMemo(
    () => (data?.pendingShellApprovals ?? []).filter((a) => a.status === 'pending'),
    [data?.pendingShellApprovals],
  );
  const historyChronological = useMemo(
    () => [...(data?.terminalHistory ?? [])].reverse(),
    [data?.terminalHistory],
  );
  const userCommandList = useMemo(
    () =>
      (data?.terminalHistory ?? [])
        .filter((r) => (r.source === 'user' || r.source === 'chat') && r.command)
        .map((r) => r.command),
    [data?.terminalHistory],
  );

  useEffect(() => {
    if (tab === 'guarded') {
      logBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [historyChronological.length, tab]);

  const handleResolveApproval = async (approvalId: string, decision: 'approve' | 'reject') => {
    setBusyId(approvalId);
    try {
      const res = await gateway.rest<ResolveApprovalApiResponse>(
        `/api/sandbox/approvals/${encodeURIComponent(approvalId)}/resolve`,
        {
          method: 'POST',
          body: JSON.stringify({ decision }),
        },
      );
      if (decision === 'approve' && res.ptyToken) {
        setPtyToken(res.ptyToken);
        setPtyGateNote(null);
        setTab('pty');
      } else if (res.record && res.approval?.kind === 'code') {
        setLastCodeRecord(res.record);
      }
      if (decision === 'reject') {
        showToast('Shell execution rejected');
      }
      refresh().catch(() => {});
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Approval action failed');
    } finally {
      setBusyId(null);
    }
  };

  const handlePtyGateAction = async (decision: 'approve' | 'reject') => {
    setSubmitting(true);
    try {
      const reqRes = await gateway.rest<{ approval: PendingShellApproval }>('/api/sandbox/pty/request', {
        method: 'POST',
      });
      const res = await gateway.rest<ResolveApprovalApiResponse>(
        `/api/sandbox/approvals/${encodeURIComponent(reqRes.approval.id)}/resolve`,
        {
          method: 'POST',
          body: JSON.stringify({ decision }),
        },
      );
      if (decision === 'approve' && res.ptyToken) {
        setPtyToken(res.ptyToken);
        setPtyGateNote(null);
        showToast('Interactive Bash PTY approved and started');
      } else {
        setPtyToken(null);
        setPtyGateNote('Interactive Bash PTY launch was rejected. Click Approve Shell Session whenever ready.');
        showToast('PTY shell session rejected');
      }
      refresh().catch(() => {});
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'PTY authorization failed');
    } finally {
      setSubmitting(false);
    }
  };

  const queueBashCommand = async (rawCmd: string) => {
    const trimmed = rawCmd.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    if (trimmed === commandInput.trim()) {
      setCommandInput('');
      setHistoryCursor(-1);
    }
    try {
      await gateway.rest<{ approval: PendingShellApproval }>('/api/sandbox/exec', {
        method: 'POST',
        body: JSON.stringify({ command: trimmed, source: 'user' }),
      });
      refresh().catch(() => {});
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to queue shell command');
    } finally {
      setSubmitting(false);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  };

  const queueCodeExecution = async () => {
    if (!codeText.trim() || submitting) return;
    setSubmitting(true);
    try {
      await gateway.rest<{ approval: PendingShellApproval }>('/api/sandbox/run-code', {
        method: 'POST',
        body: JSON.stringify({ language: codeLang, code: codeText }),
      });
      refresh().catch(() => {});
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to queue code snippet');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClearHistory = async (resetCwd = false) => {
    try {
      await gateway.rest(`/api/sandbox/history?resetCwd=${resetCwd ? 'true' : 'false'}`, {
        method: 'DELETE',
      });
      setLastCodeRecord(null);
      refresh().catch(() => {});
      showToast(resetCwd ? 'Cleared history & reset directory' : 'Cleared execution log');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to clear history');
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      if (userCommandList.length === 0) return;
      e.preventDefault();
      const nextIdx = Math.min(userCommandList.length - 1, historyCursor + 1);
      setHistoryCursor(nextIdx);
      setCommandInput(userCommandList[nextIdx] ?? '');
    } else if (e.key === 'ArrowDown') {
      if (historyCursor <= 0) {
        setHistoryCursor(-1);
        setCommandInput('');
        return;
      }
      e.preventDefault();
      const nextIdx = historyCursor - 1;
      setHistoryCursor(nextIdx);
      setCommandInput(userCommandList[nextIdx] ?? '');
    }
  };

  return (
    <div className="flex flex-col h-full bg-[var(--rq-bg)]">
      <ScreenTopBar
        title="Red Queen Shell"
        subtitle={`/workspace${cwd ? `/${cwd}` : ''}`}
        actions={
          <div className="flex items-center gap-1.5">
            {cwd && (
              <button
                type="button"
                onClick={() => handleClearHistory(true)}
                title="Reset directory to /workspace"
                aria-label="Reset working directory"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-[var(--rq-outline-variant)] hover:bg-[var(--rq-surface-high)] text-[var(--rq-on-surface-variant)]"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => handleClearHistory(false)}
              title="Clear execution log"
              aria-label="Clear terminal output"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-[var(--rq-outline-variant)] hover:bg-[var(--rq-surface-high)] text-[var(--rq-on-surface-variant)]"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        }
      />

      {/* Mode Switcher + Security Guardrail Strip */}
      <div className="shrink-0 px-4 py-2 border-b border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--rq-on-surface-variant)]">
        <div className="inline-flex rounded-xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-0.5">
          <button
            type="button"
            onClick={() => setTab('pty')}
            className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              tab === 'pty'
                ? 'bg-[var(--rq-primary)] text-[var(--rq-on-primary)]'
                : 'text-[var(--rq-on-surface-variant)] hover:text-[var(--rq-on-surface)]'
            }`}
          >
            <Terminal className="w-3.5 h-3.5 shrink-0" />
            <span>Bash PTY</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('guarded')}
            className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              tab === 'guarded'
                ? 'bg-[var(--rq-primary)] text-[var(--rq-on-primary)]'
                : 'text-[var(--rq-on-surface-variant)] hover:text-[var(--rq-on-surface)]'
            }`}
          >
            <ListChecks className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Shell Queue</span>
            <span className="sm:hidden">Queue</span>
            {pendingApprovals.length > 0 && (
              <span className="font-mono text-[11px] font-semibold">({pendingApprovals.length})</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('code')}
            className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              tab === 'code'
                ? 'bg-[var(--rq-primary)] text-[var(--rq-on-primary)]'
                : 'text-[var(--rq-on-surface-variant)] hover:text-[var(--rq-on-surface)]'
            }`}
          >
            <Code2 className="w-3.5 h-3.5 shrink-0" />
            <span>Code</span>
          </button>
        </div>

        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck className="w-4 h-4 shrink-0 text-[var(--rq-success)]" />
          <span className="truncate">
            Debian Bash (<code className="font-mono">g++</code>, <code className="font-mono">python3</code>, <code className="font-mono">node</code>) · Approve/Reject
          </span>
        </div>
      </div>

      {/* Live Pending Shell Approvals Banner (always visible across all terminal tabs) */}
      {pendingApprovals.length > 0 && (
        <div
          data-testid="pending-approvals-banner"
          className="shrink-0 max-h-60 overflow-y-auto px-4 pt-3 pb-1 space-y-2 border-b border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)]"
        >
          {pendingApprovals.map((item) => {
            const isBusy = busyId === item.id;
            return (
              <div
                key={item.id}
                className="p-3 rounded-xl border border-[var(--rq-warning)] bg-[var(--rq-surface-container)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 text-xs font-medium text-[var(--rq-on-surface)]">
                    <ShieldAlert className="w-4 h-4 shrink-0 text-[var(--rq-warning)]" />
                    <span>
                      Shell Approval Required ({item.source.toUpperCase()} · {item.kind})
                    </span>
                  </div>
                  <pre className="px-2.5 py-1.5 rounded-lg bg-[var(--rq-surface-low)] font-mono text-xs text-[var(--rq-on-surface)] whitespace-pre-wrap break-all max-h-24 overflow-y-auto">
                    {item.kind === 'code' && item.code ? item.code : `$ ${item.command}`}
                  </pre>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleResolveApproval(item.id, 'reject')}
                    className="min-h-[44px] px-3.5 rounded-xl border border-[var(--rq-error)] text-[var(--rq-error)] hover:bg-[var(--rq-surface-high)] text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Reject</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleResolveApproval(item.id, 'approve')}
                    className="min-h-[44px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] hover:opacity-90 text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Approve</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'pty' ? (
        ptyToken ? (
          <XtermPtyPanel
            ptyToken={ptyToken}
            onExit={(code) => {
              setPtyToken(null);
              setPtyGateNote(`Interactive Bash PTY exited (code ${code}).`);
            }}
            onError={(msg) => showToast(msg)}
          />
        ) : (
          <div className="flex-1 min-h-0 flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
            <div className="max-w-lg w-full rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--rq-primary-container)] text-[var(--rq-on-primary-container)] flex items-center justify-center shrink-0">
                  <Terminal className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-base font-semibold text-[var(--rq-on-surface)]">
                    Interactive Bash PTY Session
                  </h2>
                  <p className="text-xs text-[var(--rq-on-surface-variant)] mt-1 leading-relaxed">
                    Launches a real Linux kernel PTY running <code className="font-mono">bash</code> inside <code className="font-mono">.redqueen-data/workspace</code> with full piping, ANSI colors, <code className="font-mono">g++</code>, <code className="font-mono">python3</code>, <code className="font-mono">node</code>, <code className="font-mono">npm</code>, and <code className="font-mono">git</code>. Server secrets (<code className="font-mono">GEMINI_API_KEY</code>) are stripped from the shell environment.
                  </p>
                </div>
              </div>

              {ptyGateNote && (
                <div className="px-3 py-2 rounded-xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] text-xs text-[var(--rq-on-surface-variant)]">
                  {ptyGateNote}
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handlePtyGateAction('reject')}
                  className="min-h-[44px] px-4 rounded-xl border border-[var(--rq-error)] text-[var(--rq-error)] hover:bg-[var(--rq-surface-high)] text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <X className="w-4 h-4" />
                  <span>Reject</span>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handlePtyGateAction('approve')}
                  className="min-h-[44px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] hover:opacity-90 text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  <span>Approve Shell Session</span>
                </button>
              </div>
            </div>
          </div>
        )
      ) : tab === 'guarded' ? (
        <div className="flex-1 min-h-0 flex flex-col">
          {/* Quick Bash Presets */}
          <div className="shrink-0 px-4 py-2 border-b border-[var(--rq-outline-variant)] bg-[var(--rq-surface)] flex items-center gap-1.5 overflow-x-auto">
            {QUICK_COMMANDS.map((cmd) => (
              <button
                key={cmd}
                type="button"
                disabled={submitting}
                onClick={() => queueBashCommand(cmd)}
                className="shrink-0 px-2.5 py-1 rounded-lg border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] hover:bg-[var(--rq-surface-high)] text-xs font-mono text-[var(--rq-on-surface)] transition-colors"
              >
                {cmd}
              </button>
            ))}
          </div>

          {/* Execution Log */}
          <div className="flex-1 min-h-0 overflow-y-auto p-4 font-mono text-xs space-y-3 bg-[var(--rq-bg)]">
            {historyChronological.length === 0 ? (
              <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-2 max-w-2xl">
                <div className="text-sm font-sans font-semibold text-[var(--rq-on-surface)]">
                  Guarded Shell Execution Log
                </div>
                <p className="text-xs font-sans text-[var(--rq-on-surface-variant)] leading-relaxed">
                  Every shell command queued here, triggered via <code className="font-mono">/terminal</code> in Chat, or requested by Red Queen AI pauses for explicit <strong className="text-[var(--rq-on-surface)]">Approve</strong> or <strong className="text-[var(--rq-on-surface)]">Reject</strong> before running in Debian Bash.
                </p>
              </div>
            ) : (
              historyChronological.map((rec) => {
                const isErr = rec.rejected || rec.exitCode !== 0 || rec.timedOut;
                return (
                  <div
                    key={rec.id}
                    className="rounded-xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] overflow-hidden"
                  >
                    <div className="px-3 py-2 bg-[var(--rq-surface-low)] border-b border-[var(--rq-outline-variant)] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[var(--rq-primary)] shrink-0">
                          /workspace{rec.cwd ? `/${rec.cwd}` : ''} $
                        </span>
                        <span className="text-[var(--rq-on-surface)] font-medium truncate">
                          {rec.command}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0 text-[11px] tabular-nums">
                        {rec.source !== 'user' && (
                          <span className="text-[var(--rq-tertiary)] uppercase">{rec.source}</span>
                        )}
                        <span className="text-[var(--rq-on-surface-variant)]">{rec.durationMs}ms</span>
                        <span style={{ color: isErr ? 'var(--rq-error)' : 'var(--rq-success)' }}>
                          {rec.rejected ? 'REJECTED' : `exit ${rec.exitCode ?? 'null'}`}
                        </span>
                      </div>
                    </div>
                    {(rec.stdout || rec.stderr || rec.timedOut || rec.truncated) && (
                      <div className="p-3 space-y-2">
                        {rec.stdout && (
                          <pre className="whitespace-pre-wrap break-words text-[var(--rq-on-surface)] leading-relaxed">
                            {rec.stdout}
                          </pre>
                        )}
                        {rec.stderr && (
                          <pre className="whitespace-pre-wrap break-words text-[var(--rq-error)] leading-relaxed">
                            {rec.stderr}
                          </pre>
                        )}
                        {rec.timedOut && (
                          <div className="text-[var(--rq-warning)]">
                            Process terminated after exceeding 30s execution limit.
                          </div>
                        )}
                        {rec.truncated && (
                          <div className="text-[var(--rq-warning)]">
                            Output truncated at 128 KB buffer cap.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
            <div ref={logBottomRef} />
          </div>

          {/* Queue Command Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              queueBashCommand(commandInput);
            }}
            className="shrink-0 border-t border-[var(--rq-outline-variant)] bg-[var(--rq-surface)] px-4 py-3 flex items-center gap-2"
          >
            <span className="hidden sm:inline font-mono text-xs text-[var(--rq-primary)] shrink-0">
              /workspace{cwd ? `/${cwd}` : ''} $
            </span>
            <input
              ref={inputRef}
              type="text"
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder="Queue Bash command for Approve / Reject…"
              aria-label="Sandbox terminal command input"
              className="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] font-mono text-xs text-[var(--rq-on-surface)] focus:outline-none focus:border-[var(--rq-primary)]"
            />
            <button
              type="submit"
              disabled={submitting || !commandInput.trim()}
              aria-label="Queue command for approval"
              className="min-h-[44px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium flex items-center gap-1.5 shrink-0 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Queue</span>
            </button>
          </form>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          <div className="flex-1 min-h-0 flex flex-col border-b lg:border-b-0 lg:border-r border-[var(--rq-outline-variant)]">
            <div className="shrink-0 px-4 py-2.5 border-b border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {(['javascript', 'typescript', 'python', 'cpp'] as const).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => {
                      setCodeLang(lang);
                      setCodeText(CODE_EXAMPLES[lang]);
                    }}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors ${
                      codeLang === lang
                        ? 'bg-[var(--rq-primary-container)] text-[var(--rq-on-primary-container)]'
                        : 'text-[var(--rq-on-surface-variant)] hover:bg-[var(--rq-surface-high)]'
                    }`}
                  >
                    {lang === 'cpp' ? 'C++ (g++)' : lang}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={submitting || !codeText.trim()}
                onClick={queueCodeExecution}
                className="min-h-[40px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Queue Script</span>
              </button>
            </div>
            <textarea
              value={codeText}
              onChange={(e) => setCodeText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Tab') {
                  e.preventDefault();
                  const start = e.currentTarget.selectionStart;
                  const end = e.currentTarget.selectionEnd;
                  const next = codeText.slice(0, start) + '  ' + codeText.slice(end);
                  setCodeText(next);
                  window.requestAnimationFrame(() => {
                    e.currentTarget.selectionStart = e.currentTarget.selectionEnd = start + 2;
                  });
                }
              }}
              spellCheck={false}
              aria-label="Sandbox code editor"
              className="flex-1 min-h-[200px] p-4 bg-[var(--rq-bg)] font-mono text-xs text-[var(--rq-on-surface)] resize-none focus:outline-none leading-relaxed"
            />
          </div>

          <div className="lg:w-[44%] min-h-[200px] flex flex-col bg-[var(--rq-surface-low)]">
            <div className="shrink-0 px-4 py-2.5 border-b border-[var(--rq-outline-variant)] flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--rq-on-surface)]">Execution Output</span>
              {lastCodeRecord && (
                <span
                  className="font-mono tabular-nums"
                  style={{
                    color: lastCodeRecord.rejected || lastCodeRecord.exitCode !== 0 ? 'var(--rq-error)' : 'var(--rq-success)',
                  }}
                >
                  {lastCodeRecord.rejected
                    ? 'REJECTED'
                    : `exit ${lastCodeRecord.exitCode ?? 'null'} · ${lastCodeRecord.durationMs}ms`}
                </span>
              )}
            </div>
            <div className="flex-1 overflow-y-auto p-4 font-mono text-xs space-y-3">
              {!lastCodeRecord ? (
                <div className="text-[var(--rq-on-surface-variant)] font-sans text-xs">
                  Click <strong className="text-[var(--rq-on-surface)]">Queue Script</strong>, then click <strong className="text-[var(--rq-on-surface)]">Approve</strong> in the confirmation banner above to compile &amp; run inside workspace.
                </div>
              ) : (
                <>
                  {lastCodeRecord.stdout && (
                    <div>
                      <div className="text-[11px] text-[var(--rq-on-surface-variant)] mb-1">STDOUT</div>
                      <pre className="p-3 rounded-xl bg-[var(--rq-surface-container)] border border-[var(--rq-outline-variant)] whitespace-pre-wrap break-words text-[var(--rq-on-surface)]">
                        {lastCodeRecord.stdout}
                      </pre>
                    </div>
                  )}
                  {lastCodeRecord.stderr && (
                    <div>
                      <div className="text-[11px] text-[var(--rq-error)] mb-1">STDERR</div>
                      <pre className="p-3 rounded-xl bg-[var(--rq-surface-container)] border border-[var(--rq-error)] whitespace-pre-wrap break-words text-[var(--rq-error)]">
                        {lastCodeRecord.stderr}
                      </pre>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
