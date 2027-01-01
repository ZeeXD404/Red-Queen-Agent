import { shouldCronRunAt } from '../src/core/cronScheduler';
import { runOneShotGemini } from './geminiAgent';
import { store } from './store';

function minuteKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const h = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${h}:${min}`;
}

export function startCronDaemon(
  broadcastEvent: (method: string, params: Record<string, unknown>) => void,
): () => void {
  const lastFiredMinute = new Map<string, string>();
  let missingKeyWarned = false;

  const tick = async () => {
    const now = new Date();
    const key = minuteKey(now);
    const jobs = store.get().cronJobs;

    for (const job of jobs) {
      if (!job.enabled || job.lastStatus === 'running') continue;
      if (!shouldCronRunAt(job.schedule, now)) continue;
      if (lastFiredMinute.get(job.id) === key) continue;

      if (!process.env.GEMINI_API_KEY) {
        if (!missingKeyWarned) {
          missingKeyWarned = true;
          store.appendLog(
            'WARN',
            'cron.daemon',
            `Skipped scheduled job "${job.name}" because GEMINI_API_KEY is not configured.`,
          );
        }
        lastFiredMinute.set(job.id, key);
        continue;
      }

      lastFiredMinute.set(job.id, key);
      store.mutate((st) => {
        const j = st.cronJobs.find((x) => x.id === job.id);
        if (j) j.lastStatus = 'running';
      });
      broadcastEvent('change.event', { kind: 'cron.started', jobId: job.id });

      try {
        const output = await runOneShotGemini(
          job.prompt,
          'You are Red Queen Autonomous Cron Daemon. Execute the scheduled directive concisely and factually.',
          'gemini-3.5-flash-lite',
        );
        const ts = Date.now();
        store.mutate((st) => {
          const j = st.cronJobs.find((x) => x.id === job.id);
          if (!j) return;
          j.lastStatus = 'success';
          j.lastRunAt = ts;
          j.lastOutput = output;
          j.runCount += 1;
          if (j.notifyOnComplete) {
            st.inbox.unshift({
              id: `inbox_${ts}_${Math.random().toString(36).slice(2, 5)}`,
              jobId: j.id,
              jobName: j.name,
              profileId: j.profileId,
              status: 'success',
              summary: output.slice(0, 140),
              output,
              timestamp: ts,
              read: false,
            });
          }
        });
        store.bumpAchievement('ach_cron', 1);
        store.appendLog('INFO', 'cron.daemon', `Autonomous cron job "${job.name}" completed.`);
        broadcastEvent('notification.show', {
          title: `Cron: ${job.name}`,
          body: output.slice(0, 120),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        store.mutate((st) => {
          const j = st.cronJobs.find((x) => x.id === job.id);
          if (!j) return;
          j.lastStatus = 'error';
          j.lastRunAt = Date.now();
          j.lastOutput = msg;
        });
        store.appendLog('ERROR', 'cron.daemon', `Cron "${job.name}" failed: ${msg}`);
        broadcastEvent('change.event', { kind: 'cron.error', jobId: job.id });
      }
    }
  };

  const timer = setInterval(() => {
    tick().catch((err) => {
      store.appendLog('ERROR', 'cron.daemon', err instanceof Error ? err.message : String(err));
    });
  }, 30_000);

  return () => clearInterval(timer);
}
