import React, { useMemo, useState } from 'react';
import { Brain, Pause, Play, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import { useRedQueen } from '../context/RedQueenContext';
import type { MemoryEntry } from '../core/types';
import { gateway } from '../services/gatewayClient';

export const MemoryScreen: React.FC = () => {
  const { data, refresh, showToast } = useRedQueen();
  const [modalOpen, setModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<MemoryEntry['category']>('fact');
  const [runningCurator, setRunningCurator] = useState(false);

  const memory = data?.memory;
  const entries = memory?.entries ?? [];
  const nodes = memory?.nodes ?? [];
  const edges = memory?.edges ?? [];

  // Deterministic circular/radial layout for the SVG Learning Graph
  const positionedNodes = useMemo(() => {
    const cx = 320;
    const cy = 160;
    const radius = 115;
    return nodes.map((n, idx) => {
      if (idx === 0) {
        return { ...n, x: cx, y: cy };
      }
      const angle = ((idx - 1) / Math.max(1, nodes.length - 1)) * Math.PI * 2 - Math.PI / 2;
      return {
        ...n,
        x: Math.round(cx + Math.cos(angle) * radius),
        y: Math.round(cy + Math.sin(angle) * radius),
      };
    });
  }, [nodes]);

  const nodeMap = useMemo(() => {
    const m = new Map<string, (typeof positionedNodes)[number]>();
    for (const n of positionedNodes) m.set(n.id, n);
    return m;
  }, [positionedNodes]);

  const createMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await gateway.rest('/api/memory', {
        method: 'POST',
        body: JSON.stringify({ title, content, category }),
      });
      setModalOpen(false);
      setTitle('');
      setContent('');
      await refresh();
      showToast('Memory stored in graph');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to store memory');
    }
  };

  const deleteMemory = async (id: string) => {
    try {
      await gateway.rest(`/api/memory/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await refresh();
      showToast('Memory pruned');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const toggleCurator = async () => {
    if (!memory) return;
    try {
      await gateway.rest('/api/curator/paused', {
        method: 'PUT',
        body: JSON.stringify({ paused: !memory.curatorPaused }),
      });
      await refresh();
      showToast(memory.curatorPaused ? 'Memory Curator resumed' : 'Memory Curator paused');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Curator update failed');
    }
  };

  const runCurator = async () => {
    setRunningCurator(true);
    try {
      await gateway.rest('/api/curator/run', { method: 'POST' });
      await refresh();
      showToast('Curator consolidation pass completed');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Curator run failed');
    } finally {
      setRunningCurator(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <ScreenTopBar
        title="Memory & Learning Graph"
        subtitle={`${entries.length} entries · Provider: ${memory?.provider ?? 'redqueen-hybrid'}`}
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleCurator}
              className="min-h-[40px] px-3 rounded-xl border border-[var(--rq-outline-variant)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {memory?.curatorPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              {memory?.curatorPaused ? 'Resume Curator' : 'Pause Curator'}
            </button>
            <button
              type="button"
              disabled={runningCurator}
              onClick={runCurator}
              className="min-h-[40px] px-3 rounded-xl border border-[var(--rq-outline-variant)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${runningCurator ? 'animate-spin' : ''}`} />
              Run Curator
            </button>
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="min-h-[40px] px-3.5 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" /> Store Memory
            </button>
          </div>
        }
      />

      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="max-w-5xl mx-auto space-y-6">
          {/* Interactive SVG Learning Graph */}
          <section className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--rq-on-surface-variant)]">
              <span className="font-display font-semibold text-sm text-[var(--rq-on-surface)]">
                Knowledge Topology ({nodes.length} nodes · {edges.length} edges)
              </span>
              {memory?.lastCuratorRunAt && (
                <span>Last Curator pass: {new Date(memory.lastCuratorRunAt).toLocaleString()}</span>
              )}
            </div>
            <div className="w-full overflow-x-auto rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)]">
              <svg viewBox="0 0 640 320" className="w-full h-64 min-w-[460px]">
                {edges.map((e, i) => {
                  const s = nodeMap.get(e.source);
                  const t = nodeMap.get(e.target);
                  if (!s || !t) return null;
                  return (
                    <g key={`${e.source}-${e.target}-${i}`}>
                      <line
                        x1={s.x}
                        y1={s.y}
                        x2={t.x}
                        y2={t.y}
                        stroke="var(--rq-outline-variant)"
                        strokeWidth={1.5}
                      />
                      <text
                        x={(s.x + t.x) / 2}
                        y={(s.y + t.y) / 2 - 4}
                        textAnchor="middle"
                        fontSize={9}
                        fill="var(--rq-on-surface-variant)"
                      >
                        {e.relation}
                      </text>
                    </g>
                  );
                })}
                {positionedNodes.map((n, i) => (
                  <g key={n.id}>
                    <circle
                      cx={n.x}
                      cy={n.y}
                      r={i === 0 ? 22 : Math.max(12, Math.min(20, n.weight * 2))}
                      fill={i === 0 ? 'var(--rq-primary)' : 'var(--rq-surface-high)'}
                      stroke="var(--rq-primary)"
                      strokeWidth={1.5}
                    />
                    <text
                      x={n.x}
                      y={n.y + (i === 0 ? 34 : 28)}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={i === 0 ? 600 : 500}
                      fill="var(--rq-on-surface)"
                    >
                      {n.label.length > 22 ? n.label.slice(0, 21) + '…' : n.label}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          </section>

          {/* Memory Entries */}
          <section className="space-y-3">
            <h2 className="font-display text-base font-semibold">Stored Memory Facts & Procedures</h2>
            {entries.length === 0 && (
              <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-8 text-center">
                <Brain className="w-8 h-8 mx-auto text-[var(--rq-on-surface-variant)] mb-2" />
                <p className="text-sm text-[var(--rq-on-surface-variant)]">No long-term memories stored yet.</p>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {entries.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 flex flex-col justify-between gap-2"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display font-semibold text-sm truncate">{entry.title}</h3>
                      <span className="text-[11px] font-mono uppercase text-[var(--rq-primary)]">
                        {entry.category}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--rq-on-surface-variant)] whitespace-pre-wrap">
                      {entry.content}
                    </p>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[var(--rq-outline-variant)] text-xs text-[var(--rq-on-surface-variant)]">
                    <span>Confidence: {Math.round(entry.confidence * 100)}%</span>
                    <button
                      type="button"
                      onClick={() => deleteMemory(entry.id)}
                      aria-label={`Delete memory ${entry.title}`}
                      className="text-[var(--rq-error)] hover:opacity-80 inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={createMemory}
            className="w-full max-w-md rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3"
          >
            <h3 className="font-display text-lg font-semibold">Store Long-Term Memory</h3>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Memory title"
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as MemoryEntry['category'])}
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
            >
              <option value="fact">Fact</option>
              <option value="preference">Preference</option>
              <option value="procedure">Procedure</option>
              <option value="context">Context</option>
            </select>
            <textarea
              required
              rows={4}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Durable knowledge for Red Queen to recall across turns…"
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[38px] px-4 rounded-xl border border-[var(--rq-outline-variant)] text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[38px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-sm font-medium"
              >
                Save Memory
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
