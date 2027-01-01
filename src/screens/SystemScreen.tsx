import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileJson,
  HardDrive,
  Key,
  Plus,
  RefreshCw,
  ScrollText,
  ShieldAlert,
  Stethoscope,
  Trash2,
} from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import { useRedQueen } from '../context/RedQueenContext';
import type { LifecycleHook, SystemStats } from '../core/types';
import { gateway } from '../services/gatewayClient';

type SysTab = 'overview' | 'logs' | 'env' | 'config';

export const SystemScreen: React.FC = () => {
  const { data, refresh, showToast } = useRedQueen();
  const [tab, setTab] = useState<SysTab>('overview');
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [doctorChecks, setDoctorChecks] = useState<Array<{ name: string; status: string; detail: string }> | null>(null);
  const [auditFindings, setAuditFindings] = useState<Array<{ severity: string; title: string; detail: string }> | null>(null);
  const [promptSizeInfo, setPromptSizeInfo] = useState<{
    estimatedSystemTokens: number;
    breakdown: { systemChars: number; skillsChars: number; memoryChars: number };
  } | null>(null);

  const [hookModal, setHookModal] = useState(false);
  const [hookName, setHookName] = useState('');
  const [hookEvent, setHookEvent] = useState<LifecycleHook['event']>('pre_turn');
  const [hookCommand, setHookCommand] = useState('');

  const [logLevelFilter, setLogLevelFilter] = useState<'ALL' | 'INFO' | 'WARN' | 'ERROR' | 'DEBUG'>('ALL');
  const [logQuery, setLogQuery] = useState('');

  const [envModal, setEnvModal] = useState(false);
  const [envKey, setEnvKey] = useState('');
  const [envVal, setEnvVal] = useState('');
  const [envScope, setEnvScope] = useState<'global' | 'profile'>('global');
  const [revealedEnv, setRevealedEnv] = useState<Record<string, string>>({});

  const [configDraft, setConfigDraft] = useState('');

  useEffect(() => {
    if (data?.gatewayConfigRaw && !configDraft) {
      setConfigDraft(JSON.stringify(data.gatewayConfigRaw, null, 2));
    }
  }, [data?.gatewayConfigRaw, configDraft]);

  const loadStats = async () => {
    try {
      const s = await gateway.rest<SystemStats>('/api/system/stats');
      setStats(s);
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    loadStats();
  }, []);

  const runDoctor = async () => {
    try {
      const res = await gateway.rest<{ checks: Array<{ name: string; status: string; detail: string }> }>(
        '/api/ops/doctor',
        { method: 'POST' },
      );
      setDoctorChecks(res.checks);
      await refresh();
      showToast('Doctor diagnostics complete');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Doctor failed');
    }
  };

  const runAudit = async () => {
    try {
      const res = await gateway.rest<{ findings: Array<{ severity: string; title: string; detail: string }> }>(
        '/api/ops/security-audit',
        { method: 'POST' },
      );
      setAuditFindings(res.findings);
      await refresh();
      showToast('Security audit complete');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Audit failed');
    }
  };

  const runPromptSize = async () => {
    try {
      const res = await gateway.rest<{
        estimatedSystemTokens: number;
        breakdown: { systemChars: number; skillsChars: number; memoryChars: number };
      }>('/api/ops/prompt-size', { method: 'POST' });
      setPromptSizeInfo(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Prompt size calculation failed');
    }
  };

  const pruneCheckpoints = async () => {
    try {
      await gateway.rest('/api/ops/checkpoints/prune', { method: 'POST' });
      await refresh();
      showToast('Pruned older workspace checkpoints');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Prune failed');
    }
  };

  const createHook = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await gateway.rest('/api/ops/hooks', {
        method: 'POST',
        body: JSON.stringify({ name: hookName, event: hookEvent, command: hookCommand }),
      });
      setHookModal(false);
      setHookName('');
      setHookCommand('');
      await refresh();
      showToast('Lifecycle hook added');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Hook failed');
    }
  };

  const deleteHook = async (id: string) => {
    try {
      await gateway.rest(`/api/ops/hooks/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const saveEnv = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await gateway.rest('/api/env', {
        method: 'PUT',
        body: JSON.stringify({ key: envKey, value: envVal, scope: envScope }),
      });
      setEnvModal(false);
      setEnvKey('');
      setEnvVal('');
      await refresh();
      showToast('Environment variable saved');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save env key');
    }
  };

  const revealEnv = async (key: string) => {
    if (revealedEnv[key] !== undefined) {
      setRevealedEnv((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
      return;
    }
    try {
      const res = await gateway.rest<{ key: string; value: string }>('/api/env/reveal', {
        method: 'POST',
        body: JSON.stringify({ key }),
      });
      setRevealedEnv((prev) => ({ ...prev, [key]: res.value }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Reveal failed');
    }
  };

  const deleteEnv = async (key: string) => {
    try {
      await gateway.rest(`/api/env/${encodeURIComponent(key)}`, { method: 'DELETE' });
      await refresh();
      showToast(`${key} deleted`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const saveRawConfig = async () => {
    try {
      const parsed = JSON.parse(configDraft) as Record<string, unknown>;
      await gateway.rpc('config.set', { config: parsed });
      await refresh();
      showToast('Gateway configuration applied');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Invalid JSON config');
    }
  };

  const filteredLogs = useMemo(() => {
    const q = logQuery.trim().toLowerCase();
    return (data?.logs ?? []).filter((l) => {
      if (logLevelFilter !== 'ALL' && l.level !== logLevelFilter) return false;
      if (!q) return true;
      return l.message.toLowerCase().includes(q) || l.source.toLowerCase().includes(q);
    });
  }, [data?.logs, logLevelFilter, logQuery]);

  const tabs: Array<{ id: SysTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview & Ops', icon: <Activity className="w-4 h-4" /> },
    { id: 'logs', label: 'Logs', icon: <ScrollText className="w-4 h-4" /> },
    { id: 'env', label: 'Env Keys', icon: <Key className="w-4 h-4" /> },
    { id: 'config', label: 'Raw Config', icon: <FileJson className="w-4 h-4" /> },
  ];

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <ScreenTopBar
        title="System Hub"
        subtitle={
          stats
            ? `Red Queen Gateway v${stats.gatewayVersion} · Uptime ${stats.uptimeSeconds}s · ${stats.activeWsClients} WS client(s)`
            : 'Diagnostics, logs, environment keys, and gateway configuration'
        }
        actions={
          <a
            href="/api/ops/backup/download"
            download="redqueen-backup.json"
            className="min-h-[40px] px-3.5 rounded-xl border border-[var(--rq-outline-variant)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap hover:bg-[var(--rq-surface-high)]"
          >
            <Download className="w-4 h-4" /> Backup JSON
          </a>
        }
      />

      <div className="shrink-0 px-4 border-b border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] flex items-center gap-1 overflow-x-auto">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`min-h-[44px] px-3.5 text-sm font-medium inline-flex items-center gap-2 border-b-2 whitespace-nowrap ${
              tab === t.id
                ? 'border-[var(--rq-primary)] text-[var(--rq-primary)]'
                : 'border-transparent text-[var(--rq-on-surface-variant)]'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="max-w-5xl mx-auto space-y-6">
          {tab === 'overview' && (
            <>
              {/* Telemetry Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
                <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 space-y-1">
                  <div className="text-xs text-[var(--rq-on-surface-variant)]">CPU Load</div>
                  <div className="font-display text-2xl font-semibold">{stats?.cpuPercent ?? 0}%</div>
                </div>
                <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 space-y-1">
                  <div className="text-xs text-[var(--rq-on-surface-variant)]">Host Memory</div>
                  <div className="font-display text-2xl font-semibold">
                    {stats ? `${stats.memoryUsedMb} / ${stats.memoryTotalMb} MB` : '—'}
                  </div>
                </div>
                <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 space-y-1">
                  <div className="text-xs text-[var(--rq-on-surface-variant)]">Workspace Storage</div>
                  <div className="font-display text-2xl font-semibold flex items-center gap-2">
                    <HardDrive className="w-5 h-5 text-[var(--rq-primary)]" />
                    {stats ? `${stats.diskUsedGb} / ${stats.diskTotalGb} GB` : '—'}
                  </div>
                </div>
              </div>

              {/* Operations Actions */}
              <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h2 className="font-display text-base font-semibold">Runtime Operations</h2>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={runDoctor}
                      className="min-h-[38px] px-3 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Stethoscope className="w-3.5 h-3.5" /> Run Doctor
                    </button>
                    <button
                      type="button"
                      onClick={runAudit}
                      className="min-h-[38px] px-3 rounded-xl border border-[var(--rq-outline-variant)] text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <ShieldAlert className="w-3.5 h-3.5" /> Security Audit
                    </button>
                    <button
                      type="button"
                      onClick={runPromptSize}
                      className="min-h-[38px] px-3 rounded-xl border border-[var(--rq-outline-variant)] text-xs font-medium"
                    >
                      Inspect Prompt Size
                    </button>
                    <button
                      type="button"
                      onClick={loadStats}
                      className="min-h-[38px] px-3 rounded-xl border border-[var(--rq-outline-variant)] text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Refresh Stats
                    </button>
                  </div>
                </div>

                {doctorChecks && (
                  <div className="space-y-1.5 pt-2">
                    <div className="text-xs font-semibold text-[var(--rq-on-surface-variant)]">Doctor Results</div>
                    {doctorChecks.map((c) => (
                      <div
                        key={c.name}
                        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-3 p-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-xs min-w-0"
                      >
                        <span className="font-medium shrink-0">{c.name}</span>
                        <span className="font-mono text-[var(--rq-on-surface-variant)] min-w-0 [overflow-wrap:anywhere] sm:text-right">
                          [{c.status.toUpperCase()}] {c.detail}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {auditFindings && (
                  <div className="space-y-1.5 pt-2">
                    <div className="text-xs font-semibold text-[var(--rq-on-surface-variant)]">Security Audit</div>
                    {auditFindings.map((f) => (
                      <div
                        key={f.title}
                        className="p-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-xs space-y-0.5 [overflow-wrap:anywhere]"
                      >
                        <div className="font-semibold">
                          [{f.severity.toUpperCase()}] {f.title}
                        </div>
                        <div className="text-[var(--rq-on-surface-variant)]">{f.detail}</div>
                      </div>
                    ))}
                  </div>
                )}

                {promptSizeInfo && (
                  <div className="p-3 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-xs tabular-nums [overflow-wrap:anywhere]">
                    Estimated Base Prompt Footprint: <strong>{promptSizeInfo.estimatedSystemTokens} tokens</strong> · System{' '}
                    {promptSizeInfo.breakdown.systemChars} chars · Skills {promptSizeInfo.breakdown.skillsChars} chars ·
                    Memory {promptSizeInfo.breakdown.memoryChars} chars
                  </div>
                )}
              </div>

              {/* Checkpoints & Lifecycle Hooks */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-semibold">Workspace Checkpoints</h3>
                    <button
                      type="button"
                      onClick={pruneCheckpoints}
                      className="text-xs text-[var(--rq-primary)] hover:underline"
                    >
                      Prune Old
                    </button>
                  </div>
                  {(data?.checkpoints ?? []).map((cp) => (
                    <div
                      key={cp.id}
                      className="p-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-xs flex items-center justify-between gap-2 min-w-0"
                    >
                      <span className="min-w-0 truncate">{cp.label}</span>
                      <span className="text-[var(--rq-on-surface-variant)] shrink-0">{cp.fileCount} files</span>
                    </div>
                  ))}
                </div>

                <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-semibold">Lifecycle Hooks</h3>
                    <button
                      type="button"
                      onClick={() => setHookModal(true)}
                      className="text-xs text-[var(--rq-primary)] hover:underline inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Hook
                    </button>
                  </div>
                  {(data?.hooks ?? []).map((hk) => (
                    <div
                      key={hk.id}
                      className="p-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-xs flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-medium truncate">
                          {hk.name} ({hk.event})
                        </div>
                        <div className="font-mono text-[var(--rq-on-surface-variant)] truncate">{hk.command}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteHook(hk.id)}
                        className="text-[var(--rq-error)] p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {tab === 'logs' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {(['ALL', 'INFO', 'WARN', 'ERROR', 'DEBUG'] as const).map((lv) => (
                  <button
                    key={lv}
                    type="button"
                    onClick={() => setLogLevelFilter(lv)}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-mono ${
                      logLevelFilter === lv
                        ? 'border-[var(--rq-primary)] bg-[var(--rq-surface-high)] text-[var(--rq-primary)]'
                        : 'border-[var(--rq-outline-variant)] text-[var(--rq-on-surface-variant)]'
                    }`}
                  >
                    {lv}
                  </button>
                ))}
                <input
                  value={logQuery}
                  onChange={(e) => setLogQuery(e.target.value)}
                  placeholder="Filter logs…"
                  className="flex-1 min-w-[140px] px-3 py-1.5 rounded-xl bg-[var(--rq-surface-container)] border border-[var(--rq-outline-variant)] text-sm"
                />
                <button
                  type="button"
                  onClick={() => refresh()}
                  className="px-3 py-1.5 rounded-xl border border-[var(--rq-outline-variant)] text-xs shrink-0"
                >
                  Refresh
                </button>
              </div>
              <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] divide-y divide-[var(--rq-outline-variant)] font-mono text-xs overflow-hidden">
                {filteredLogs.map((l) => (
                  <div
                    key={l.id}
                    className="px-3.5 py-2.5 flex flex-col gap-1 sm:flex-row sm:items-start sm:gap-3 min-w-0"
                  >
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 shrink-0 text-[11px] sm:text-xs">
                      <span className="text-[var(--rq-on-surface-variant)] shrink-0">
                        {new Date(l.timestamp).toLocaleTimeString()}
                      </span>
                      <span className="font-semibold text-[var(--rq-primary)] shrink-0">{l.level}</span>
                      <span className="text-[var(--rq-on-surface-variant)] [overflow-wrap:anywhere]">
                        [{l.source}]
                      </span>
                    </div>
                    <span className="flex-1 min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] leading-relaxed text-[var(--rq-on-surface)]">
                      {l.message}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'env' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[var(--rq-on-surface-variant)] min-w-0">
                  Runtime environment variables scoped to Red Queen gateway & tools.
                </p>
                <button
                  type="button"
                  onClick={() => setEnvModal(true)}
                  className="min-h-[38px] px-3 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" /> Set Variable
                </button>
              </div>
              <div className="space-y-2">
                {(data?.envVars ?? []).map((ev) => {
                  const revealed = revealedEnv[ev.key];
                  return (
                    <div
                      key={ev.key}
                      className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 font-mono text-xs space-y-0.5">
                        <div className="font-semibold">
                          {ev.key}{' '}
                          <span className="text-[var(--rq-on-surface-variant)] font-normal">({ev.scope})</span>
                        </div>
                        <div className="text-[var(--rq-on-surface-variant)] truncate">
                          {revealed !== undefined ? revealed : ev.maskedValue}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => revealEnv(ev.key)}
                          aria-label={`Reveal ${ev.key}`}
                          className="min-h-[36px] min-w-[36px] rounded-xl border border-[var(--rq-outline-variant)] flex items-center justify-center"
                        >
                          {revealed !== undefined ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                        {revealed !== undefined && (
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(revealed);
                              showToast('Copied value');
                            }}
                            aria-label="Copy revealed value"
                            className="min-h-[36px] min-w-[36px] rounded-xl border border-[var(--rq-outline-variant)] flex items-center justify-center"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => deleteEnv(ev.key)}
                          aria-label={`Delete ${ev.key}`}
                          className="min-h-[36px] min-w-[36px] rounded-xl border border-[var(--rq-outline-variant)] flex items-center justify-center text-[var(--rq-error)]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'config' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[var(--rq-on-surface-variant)] min-w-0">
                  Live gateway JSON document synchronized via <span className="font-mono">config.set</span> RPC.
                </p>
                <button
                  type="button"
                  onClick={saveRawConfig}
                  className="min-h-[38px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium shrink-0"
                >
                  Apply Config
                </button>
              </div>
              <textarea
                rows={18}
                value={configDraft}
                onChange={(e) => setConfigDraft(e.target.value)}
                className="w-full p-4 rounded-2xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-xs font-mono"
              />
            </div>
          )}
        </div>
      </div>

      {hookModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={createHook}
            className="w-full max-w-md rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3"
          >
            <h3 className="font-display text-lg font-semibold">Add Lifecycle Hook</h3>
            <input
              required
              value={hookName}
              onChange={(e) => setHookName(e.target.value)}
              placeholder="Hook name"
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
            />
            <select
              value={hookEvent}
              onChange={(e) => setHookEvent(e.target.value as LifecycleHook['event'])}
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
            >
              <option value="pre_turn">pre_turn</option>
              <option value="post_turn">post_turn</option>
              <option value="pre_tool">pre_tool</option>
              <option value="post_tool">post_tool</option>
              <option value="session_start">session_start</option>
            </select>
            <input
              required
              value={hookCommand}
              onChange={(e) => setHookCommand(e.target.value)}
              placeholder="Command (e.g. npm run lint)"
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm font-mono"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setHookModal(false)}
                className="min-h-[38px] px-4 rounded-xl border border-[var(--rq-outline-variant)] text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[38px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-sm font-medium"
              >
                Add Hook
              </button>
            </div>
          </form>
        </div>
      )}

      {envModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={saveEnv}
            className="w-full max-w-md rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3"
          >
            <h3 className="font-display text-lg font-semibold">Set Environment Variable</h3>
            <input
              required
              value={envKey}
              onChange={(e) => setEnvKey(e.target.value)}
              placeholder="KEY_NAME"
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm font-mono uppercase"
            />
            <input
              required
              type="password"
              value={envVal}
              onChange={(e) => setEnvVal(e.target.value)}
              placeholder="Value"
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm font-mono"
            />
            <select
              value={envScope}
              onChange={(e) => setEnvScope(e.target.value as 'global' | 'profile')}
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
            >
              <option value="global">Global</option>
              <option value="profile">Profile</option>
            </select>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEnvModal(false)}
                className="min-h-[38px] px-4 rounded-xl border border-[var(--rq-outline-variant)] text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[38px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-sm font-medium"
              >
                Save Variable
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
