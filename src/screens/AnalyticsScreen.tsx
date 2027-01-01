import React, { useState } from 'react';
import { BarChart3, Sparkles, X } from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import { useRedQueen } from '../context/RedQueenContext';

export const AnalyticsScreen: React.FC = () => {
  const { data } = useRedQueen();
  const [wrappedOpen, setWrappedOpen] = useState(false);

  const usage = data?.usage;
  const dailyBars = usage?.dailyBars ?? [];
  const maxDayTokens = Math.max(1, ...dailyBars.map((d) => d.tokensIn + d.tokensOut));
  const byModel = usage?.byModel ?? [];

  const totalTokens = (usage?.totalTokensIn ?? 0) + (usage?.totalTokensOut ?? 0);
  const topModel = byModel[0]?.model ?? 'gemini-helium';

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <ScreenTopBar
        title="Usage Analytics"
        subtitle="Token consumption, turn velocity, and model mix"
        actions={
          <button
            type="button"
            onClick={() => setWrappedOpen(true)}
            className="min-h-[40px] px-3.5 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4" /> 2026 Wrapped
          </button>
        }
      />

      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="max-w-5xl mx-auto space-y-6">
          {/* KPI Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
            <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 space-y-1">
              <div className="text-xs text-[var(--rq-on-surface-variant)]">Total Tokens</div>
              <div className="font-display text-2xl font-semibold">{totalTokens.toLocaleString()}</div>
              <div className="text-[11px] text-[var(--rq-on-surface-variant)]">
                In {(usage?.totalTokensIn ?? 0).toLocaleString()} · Out {(usage?.totalTokensOut ?? 0).toLocaleString()}
              </div>
            </div>
            <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 space-y-1">
              <div className="text-xs text-[var(--rq-on-surface-variant)]">Agent Turns</div>
              <div className="font-display text-2xl font-semibold">{usage?.totalTurns ?? 0}</div>
              <div className="text-[11px] text-[var(--rq-on-surface-variant)]">Completed reasoning turns</div>
            </div>
            <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 space-y-1">
              <div className="text-xs text-[var(--rq-on-surface-variant)]">Tool Invocations</div>
              <div className="font-display text-2xl font-semibold">{usage?.totalToolCalls ?? 0}</div>
              <div className="text-[11px] text-[var(--rq-on-surface-variant)]">Real workspace executions</div>
            </div>
            <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 space-y-1">
              <div className="text-xs text-[var(--rq-on-surface-variant)]">Estimated Spend</div>
              <div className="font-display text-2xl font-semibold">
                ${(usage?.estimatedCostUsd ?? 0).toFixed(3)}
              </div>
              <div className="text-[11px] text-[var(--rq-on-surface-variant)]">API compute estimate</div>
            </div>
          </div>

          {/* Daily Token Bar Chart */}
          <section className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[var(--rq-primary)]" />
              <h2 className="font-display text-base font-semibold">Daily Token Throughput</h2>
            </div>

            {dailyBars.length === 0 ? (
              <p className="text-sm text-[var(--rq-on-surface-variant)]">No usage activity recorded yet.</p>
            ) : (
              <div className="w-full overflow-x-auto">
                <svg viewBox={`0 0 ${Math.max(480, dailyBars.length * 64)} 200`} className="w-full h-52 min-w-[420px]">
                  {dailyBars.map((d, i) => {
                    const total = d.tokensIn + d.tokensOut;
                    const barH = Math.max(8, Math.round((total / maxDayTokens) * 140));
                    const inH = Math.round((d.tokensIn / Math.max(1, total)) * barH);
                    const x = 24 + i * 60;
                    const y = 164 - barH;
                    return (
                      <g key={d.date}>
                        <rect
                          x={x}
                          y={y}
                          width={32}
                          height={barH}
                          rx={6}
                          fill="var(--rq-primary)"
                          opacity={0.88}
                        />
                        <rect
                          x={x}
                          y={164 - inH}
                          width={32}
                          height={inH}
                          rx={4}
                          fill="var(--rq-tertiary)"
                          opacity={0.75}
                        />
                        <text
                          x={x + 16}
                          y={y - 6}
                          textAnchor="middle"
                          fontSize={10}
                          fill="var(--rq-on-surface-variant)"
                        >
                          {total > 999 ? `${(total / 1000).toFixed(1)}k` : total}
                        </text>
                        <text
                          x={x + 16}
                          y={184}
                          textAnchor="middle"
                          fontSize={10}
                          fill="var(--rq-on-surface-variant)"
                        >
                          {d.date.slice(5)}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}
          </section>

          {/* Per-Model Breakdown */}
          <section className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3">
            <h2 className="font-display text-base font-semibold">Per-Model Distribution</h2>
            <div className="space-y-3">
              {byModel.map((m) => (
                <div key={m.model} className="space-y-1">
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span className="font-mono font-medium">{m.model}</span>
                    <span className="text-[var(--rq-on-surface-variant)]">
                      {m.tokens.toLocaleString()} tok · {m.turns} turn(s) · {m.sharePercent}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--rq-surface-low)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--rq-primary)]"
                      style={{ width: `${Math.max(3, Math.min(100, m.sharePercent))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {/* 2026 Agent Wrapped Modal */}
      {wrappedOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--rq-primary)] bg-[var(--rq-surface-container)] p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[var(--rq-primary)]">
                <Sparkles className="w-5 h-5" />
                <h2 className="font-display text-lg font-semibold">Red Queen 2026 Wrapped</h2>
              </div>
              <button type="button" onClick={() => setWrappedOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 tabular-nums">
              <div className="p-4 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)]">
                <div className="text-xs text-[var(--rq-on-surface-variant)]">Total Reasoning Volume</div>
                <div className="font-display text-2xl font-bold text-[var(--rq-primary)]">
                  {totalTokens.toLocaleString()} tokens
                </div>
              </div>
              <div className="p-4 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)]">
                <div className="text-xs text-[var(--rq-on-surface-variant)]">Signature Model</div>
                <div className="font-mono text-base font-semibold">{topModel}</div>
              </div>
              <div className="p-4 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)]">
                <div className="text-xs text-[var(--rq-on-surface-variant)]">Autonomous Activity</div>
                <div className="text-sm">
                  {usage?.totalTurns ?? 0} conversations · {usage?.totalToolCalls ?? 0} tool actions ·{' '}
                  {data?.sessions.length ?? 0} total sessions
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setWrappedOpen(false)}
              className="w-full min-h-[40px] rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-sm font-medium"
            >
              Close Summary
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
