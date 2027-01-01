import React, { useMemo, useState } from 'react';
import { Award, CheckCircle2, RotateCcw, Search } from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import { useRedQueen } from '../context/RedQueenContext';
import type { AchievementItem } from '../core/types';
import { gateway } from '../services/gatewayClient';

export const AchievementsScreen: React.FC = () => {
  const { data, refresh, showToast } = useRedQueen();
  const [category, setCategory] = useState<'All' | AchievementItem['category']>('All');
  const [stateFilter, setStateFilter] = useState<'all' | 'unlocked' | 'in_progress'>('all');
  const [query, setQuery] = useState('');

  const items = data?.achievements ?? [];
  const unlockedCount = items.filter((a) => a.state === 'unlocked').length;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((a) => {
      if (category !== 'All' && a.category !== category) return false;
      if (stateFilter !== 'all' && a.state !== stateFilter) return false;
      if (!q) return true;
      return a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q);
    });
  }, [items, category, stateFilter, query]);

  const handleReset = async () => {
    try {
      await gateway.rest('/api/achievements/reset', { method: 'POST' });
      await refresh();
      showToast('Achievements reset');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Reset failed');
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <ScreenTopBar
        title="Achievements"
        subtitle={`${unlockedCount} of ${items.length} milestones unlocked`}
        actions={
          <button
            type="button"
            onClick={handleReset}
            className="min-h-[38px] px-3 rounded-xl border border-[var(--rq-outline-variant)] text-xs font-medium inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset Progress
          </button>
        }
      />

      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="max-w-5xl mx-auto space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--rq-on-surface-variant)]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search achievements…"
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[var(--rq-surface-container)] border border-[var(--rq-outline-variant)] text-sm"
              />
            </div>
            <select
              aria-label="Filter Category"
              value={category}
              onChange={(e) => setCategory(e.target.value as 'All' | AchievementItem['category'])}
              className="px-3 py-2 rounded-xl bg-[var(--rq-surface-container)] border border-[var(--rq-outline-variant)] text-sm"
            >
              <option value="All">All Categories</option>
              <option value="Converse">Converse</option>
              <option value="Automate">Automate</option>
              <option value="Configure">Configure</option>
              <option value="System">System</option>
            </select>
            <select
              aria-label="Filter State"
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value as 'all' | 'unlocked' | 'in_progress')}
              className="px-3 py-2 rounded-xl bg-[var(--rq-surface-container)] border border-[var(--rq-outline-variant)] text-sm"
            >
              <option value="all">All States</option>
              <option value="unlocked">Unlocked</option>
              <option value="in_progress">In Progress</option>
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filtered.map((ach) => {
              const pct = Math.min(100, Math.round((ach.progress / Math.max(1, ach.target)) * 100));
              const unlocked = ach.state === 'unlocked';
              return (
                <div
                  key={ach.id}
                  className={`rounded-2xl border p-4 space-y-3 ${
                    unlocked
                      ? 'border-[var(--rq-primary)] bg-[var(--rq-surface-high)]'
                      : 'border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <Award
                        className={`w-5 h-5 shrink-0 ${
                          unlocked ? 'text-[var(--rq-primary)]' : 'text-[var(--rq-on-surface-variant)]'
                        }`}
                      />
                      <div>
                        <h2 className="font-display font-semibold text-sm">{ach.name}</h2>
                        <p className="text-xs text-[var(--rq-on-surface-variant)]">{ach.description}</p>
                      </div>
                    </div>
                    <span className="text-xs font-mono text-[var(--rq-on-surface-variant)] shrink-0">
                      {ach.category}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className={unlocked ? 'text-[var(--rq-success)] inline-flex items-center gap-1' : 'text-[var(--rq-on-surface-variant)]'}>
                        {unlocked ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" /> Unlocked{' '}
                            {ach.unlockedAt ? `· ${new Date(ach.unlockedAt).toLocaleDateString()}` : ''}
                          </>
                        ) : (
                          'In Progress'
                        )}
                      </span>
                      <span className="font-mono">
                        {ach.progress}/{ach.target}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--rq-surface-low)] overflow-hidden">
                      <div className="h-full bg-[var(--rq-primary)]" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
