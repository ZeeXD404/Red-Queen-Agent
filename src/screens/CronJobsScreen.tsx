import React, { useMemo, useState } from 'react';
import { Clock, Play, Plus, Trash2, CheckCircle2, AlertCircle, Loader2, Edit3 } from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import { useRedQueen } from '../context/RedQueenContext';
import { CRON_PRESETS, formatCronExpression } from '../core/cronFormatter';
import type { CronJob } from '../core/types';
import { gateway } from '../services/gatewayClient';

export const CronJobsScreen: React.FC = () => {
  const { data, refresh, showToast } = useRedQueen();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<CronJob | null>(null);
  const [name, setName] = useState('');
  const [schedule, setSchedule] = useState('0 9 * * *');
  const [prompt, setPrompt] = useState('');
  const [notifyOnComplete, setNotifyOnComplete] = useState(true);
  const [runningIds, setRunningIds] = useState<Record<string, boolean>>({});
  const [selectedOutputJob, setSelectedOutputJob] = useState<CronJob | null>(null);

  const jobs = data?.cronJobs ?? [];
  const scheduleCheck = useMemo(() => formatCronExpression(schedule), [schedule]);

  const openCreate = () => {
    setEditingJob(null);
    setName('');
    setSchedule('0 9 * * *');
    setPrompt('');
    setNotifyOnComplete(true);
    setModalOpen(true);
  };

  const openEdit = (job: CronJob) => {
    setEditingJob(job);
    setName(job.name);
    setSchedule(job.schedule);
    setPrompt(job.prompt);
    setNotifyOnComplete(job.notifyOnComplete);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleCheck.valid) {
      showToast(scheduleCheck.error || 'Invalid cron schedule');
      return;
    }
    try {
      if (editingJob) {
        await gateway.rest(`/api/cron/jobs/${encodeURIComponent(editingJob.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ name, schedule, prompt, notifyOnComplete }),
        });
        showToast('Cron job updated');
      } else {
        await gateway.rest('/api/cron/jobs', {
          method: 'POST',
          body: JSON.stringify({ name, schedule, prompt, notifyOnComplete }),
        });
        showToast('Cron job scheduled');
      }
      setModalOpen(false);
      await refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save cron job');
    }
  };

  const handleToggle = async (job: CronJob) => {
    try {
      await gateway.rest(`/api/cron/jobs/${encodeURIComponent(job.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !job.enabled }),
      });
      await refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to toggle cron job');
    }
  };

  const handleRunNow = async (job: CronJob) => {
    setRunningIds((p) => ({ ...p, [job.id]: true }));
    try {
      const res = await gateway.rest<{ job: CronJob; output: string }>(
        `/api/cron/jobs/${encodeURIComponent(job.id)}/run`,
        { method: 'POST' },
      );
      await refresh();
      setSelectedOutputJob(res.job);
      showToast(`Executed ${job.name}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Cron execution failed');
    } finally {
      setRunningIds((p) => ({ ...p, [job.id]: false }));
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await gateway.rest(`/api/cron/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await refresh();
      showToast('Cron job removed');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <ScreenTopBar
        title="Cron Jobs"
        subtitle={`${jobs.length} scheduled task(s) · ${jobs.filter((j) => j.enabled).length} active`}
        actions={
          <button
            type="button"
            onClick={openCreate}
            className="min-h-[40px] px-3.5 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            New Cron Job
          </button>
        }
      />

      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="max-w-5xl mx-auto space-y-3">
          {jobs.length === 0 && (
            <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-8 text-center space-y-2">
              <Clock className="w-8 h-8 mx-auto text-[var(--rq-on-surface-variant)]" />
              <p className="text-sm font-medium">No cron jobs scheduled yet</p>
              <p className="text-xs text-[var(--rq-on-surface-variant)]">
                Create recurring autonomous prompts delivered directly to your Inbox.
              </p>
            </div>
          )}

          {jobs.map((job) => {
            const parsed = formatCronExpression(job.schedule);
            const isRunning = Boolean(runningIds[job.id]) || job.lastStatus === 'running';
            return (
              <div
                key={job.id}
                className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1.5 flex-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="font-display font-semibold text-base truncate">{job.name}</h2>
                    <span className="text-xs font-mono text-[var(--rq-primary)]">{job.schedule}</span>
                    <span className="text-xs text-[var(--rq-on-surface-variant)]">
                      · {parsed.humanReadable}
                    </span>
                  </div>
                  <p className="text-sm text-[var(--rq-on-surface-variant)] line-clamp-2">{job.prompt}</p>
                  <div className="flex items-center gap-3 text-xs text-[var(--rq-on-surface-variant)] tabular-nums">
                    <span>Runs: {job.runCount}</span>
                    {job.lastRunAt && <span>· Last: {new Date(job.lastRunAt).toLocaleString()}</span>}
                    {job.lastStatus === 'success' && (
                      <span className="inline-flex items-center gap-1 text-[var(--rq-success)]">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Success
                      </span>
                    )}
                    {job.lastStatus === 'error' && (
                      <span className="inline-flex items-center gap-1 text-[var(--rq-error)]">
                        <AlertCircle className="w-3.5 h-3.5" /> Error
                      </span>
                    )}
                    {job.lastOutput && (
                      <button
                        type="button"
                        onClick={() => setSelectedOutputJob(job)}
                        className="text-[var(--rq-primary)] hover:underline font-medium"
                      >
                        View Output
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleToggle(job)}
                    className={`min-h-[40px] px-3 rounded-xl border text-xs font-medium whitespace-nowrap ${
                      job.enabled
                        ? 'border-[var(--rq-primary)] text-[var(--rq-primary)] bg-[var(--rq-surface-high)]'
                        : 'border-[var(--rq-outline-variant)] text-[var(--rq-on-surface-variant)]'
                    }`}
                  >
                    {job.enabled ? 'Enabled' : 'Paused'}
                  </button>
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => handleRunNow(job)}
                    className="min-h-[40px] px-3 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                  >
                    {isRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                    {isRunning ? 'Running' : 'Run Now'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(job)}
                    aria-label={`Edit ${job.name}`}
                    className="min-h-[40px] min-w-[40px] rounded-xl border border-[var(--rq-outline-variant)] flex items-center justify-center hover:bg-[var(--rq-surface-high)]"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(job.id)}
                    aria-label={`Delete ${job.name}`}
                    className="min-h-[40px] min-w-[40px] rounded-xl border border-[var(--rq-outline-variant)] flex items-center justify-center text-[var(--rq-error)] hover:bg-[var(--rq-surface-high)]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-lg rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-4"
          >
            <h2 className="font-display text-lg font-semibold">
              {editingJob ? 'Edit Cron Job' : 'Schedule New Cron Job'}
            </h2>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--rq-on-surface-variant)]">Job Name</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Morning Security Digest"
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--rq-on-surface-variant)]">
                Cron Expression (min hour dom mon dow)
              </label>
              <input
                required
                value={schedule}
                onChange={(e) => setSchedule(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm font-mono"
              />
              <p className={`text-xs ${scheduleCheck.valid ? 'text-[var(--rq-success)]' : 'text-[var(--rq-error)]'}`}>
                {scheduleCheck.valid ? scheduleCheck.humanReadable : scheduleCheck.error}
              </p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {CRON_PRESETS.map((p) => (
                  <button
                    key={p.expr}
                    type="button"
                    onClick={() => setSchedule(p.expr)}
                    className="px-2.5 py-1 rounded-lg border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] text-xs hover:bg-[var(--rq-surface-high)]"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--rq-on-surface-variant)]">Execution Prompt</label>
              <textarea
                required
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Inspect workspace logs and summarize anomalies…"
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={notifyOnComplete}
                onChange={(e) => setNotifyOnComplete(e.target.checked)}
              />
              Deliver output to Cron Inbox when finished
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[40px] px-4 rounded-xl border border-[var(--rq-outline-variant)] text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-sm font-medium"
              >
                Save Schedule
              </button>
            </div>
          </form>
        </div>
      )}

      {selectedOutputJob && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3 max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold">{selectedOutputJob.name} — Last Output</h3>
              <button
                type="button"
                onClick={() => setSelectedOutputJob(null)}
                className="px-3 py-1 rounded-lg border border-[var(--rq-outline-variant)] text-xs"
              >
                Close
              </button>
            </div>
            <pre className="flex-1 overflow-auto p-3 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-xs font-mono whitespace-pre-wrap">
              {selectedOutputJob.lastOutput}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
