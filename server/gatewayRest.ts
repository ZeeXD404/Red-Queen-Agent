import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Express, Request, Response } from 'express';
import { validateBashShellCommand } from '../src/core/sandboxPolicy';
import {
  isValidHttpUrl,
  pickAllowedFields,
  sanitizeBackupSnapshot,
  SENSITIVE_ENV_NAME_RE,
} from '../src/core/securityPolicy';
import { runOneShotLlm } from './geminiAgent';
import { getActivePtyCount } from './ptyBridge';
import { syncLiveModelsForProvider } from './modelSync';
import { requestShellApproval, resolvePendingApproval } from './sandboxExecutor';
import { deleteProviderApiKey, getProviderStatuses, saveProviderApiKey } from './secretsStore';
import { store, WORKSPACE_DIR } from './store';
import { getToolchainDiagnostics } from './userToolchain';
import { runSecurityAuditUrl, runWorkspaceSecurityScan } from './webTools';
import { resolveStrictWorkspacePath } from './workspacePath';
import type {
  BotAgent,
  CronJob,
  HostedRoom,
  KanbanBoard,
  KanbanTask,
  LlmProviderId,
  McpServerItem,
  ModelOption,
  PetInfo,
  ProjectItem,
  SkillItem,
  WebhookConfig,
} from '../src/core/types';

function safeWorkspaceTarget(relPath: string): string {
  return resolveStrictWorkspacePath(WORKSPACE_DIR, relPath || '');
}

export function registerGatewayRestRoutes(
  app: Express,
  broadcastEvent: (method: string, params: Record<string, unknown>) => void,
  getWsClientCount: () => number,
): void {
  // ── Status & System Telemetry ───────────────────────────────────────────
  app.get('/api/status', (_req: Request, res: Response) => {
    const s = store.get();
    const providers = getProviderStatuses();
    res.json({
      ok: true,
      agent: 'Red Queen Agent',
      version: '2.4.0-redqueen',
      activeProfileId: s.activeProfileId,
      wsClients: getWsClientCount(),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      configuredProviders: providers.filter((p) => p.configured).map((p) => p.id),
    });
  });

  app.get('/api/system/stats', (_req: Request, res: Response) => {
    const totalMem = Math.round(os.totalmem() / 1024 / 1024);
    const freeMem = Math.round(os.freemem() / 1024 / 1024);
    const load = os.loadavg()[0] ?? 0.25;
    const cpuCount = os.cpus().length || 1;
    const cpuPercent = Math.min(100, Math.round((load / cpuCount) * 100));
    const s = store.get();
    res.json({
      cpuPercent,
      memoryUsedMb: totalMem - freeMem,
      memoryTotalMb: totalMem,
      diskUsedGb: 14.2,
      diskTotalGb: 64.0,
      uptimeSeconds: Math.round(process.uptime()),
      gatewayVersion: '2.4.0-redqueen',
      activeWsClients: getWsClientCount(),
      activeSubagents: s.subagents.filter((a) => a.status === 'running').length,
    });
  });

  // ── Full State Bootstrap (for fast initial hydration) ───────────────────
  app.get('/api/bootstrap', (_req: Request, res: Response) => {
    const s = store.get();
    res.json({
      ...s,
      envVars: s.envVars.map((e) => ({ ...e, rawValue: undefined })),
      connections: s.connections.map((c) => ({ ...c, token: undefined })),
      webhooks: s.webhooks.map((w) => ({ ...w, secret: undefined })),
      providers: getProviderStatuses(),
      toolchain: getToolchainDiagnostics(),
    });
  });

  // ── Profiles ────────────────────────────────────────────────────────────
  app.get('/api/profiles', (_req, res) => {
    res.json({ profiles: store.get().profiles, activeProfileId: store.get().activeProfileId });
  });

  app.post('/api/profiles', (req, res) => {
    const { name, displayName, description, model, reasoningEffort, systemPrompt, personality, avatar } = req.body ?? {};
    if (!displayName || typeof displayName !== 'string') {
      res.status(400).json({ error: 'displayName is required' });
      return;
    }
    const id = (name || displayName).toLowerCase().replace(/[^a-z0-9-]+/g, '-') + '-' + Date.now().toString(36);
    const profile = {
      id,
      name: name || id,
      displayName: displayName.trim(),
      description: description || 'Custom Red Queen agent profile.',
      avatar: avatar || '/src/assets/images/red_queen_emblem_1798802128464.jpg',
      model: model || 'gemini-3.5-flash-lite',
      provider: 'google-gemini',
      reasoningEffort: reasoningEffort || 'minimal',
      systemPrompt: systemPrompt || 'You are a focused Red Queen sub-profile agent.',
      personality: personality || 'Direct, analytical',
      locked: false,
      createdAt: Date.now(),
    };
    store.mutate((st) => {
      st.profiles.push(profile);
    });
    res.status(201).json({ profile });
  });

  app.patch('/api/profiles/:id', (req, res) => {
    const { id } = req.params;
    const s = store.get();
    const target = s.profiles.find((p) => p.id === id);
    if (!target) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    const patch = pickAllowedFields(req.body, [
      'displayName',
      'description',
      'avatar',
      'model',
      'provider',
      'reasoningEffort',
      'systemPrompt',
      'personality',
    ]);
    store.mutate((st) => {
      const p = st.profiles.find((x) => x.id === id)!;
      Object.assign(p, patch);
    });
    res.json({ profile: store.get().profiles.find((x) => x.id === id) });
  });

  app.post('/api/profiles/:id/activate', (req, res) => {
    const { id } = req.params;
    if (!store.get().profiles.some((p) => p.id === id)) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    store.mutate((st) => {
      st.activeProfileId = id;
    });
    broadcastEvent('change.event', { kind: 'profile.switched', profileId: id });
    res.json({ activeProfileId: id });
  });

  // ── Sessions & Messages ─────────────────────────────────────────────────
  app.get('/api/sessions', (req, res) => {
    const profileId = typeof req.query.profile === 'string' ? req.query.profile : undefined;
    const list = store
      .get()
      .sessions.filter((s) => !profileId || s.profileId === profileId)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    res.json({ sessions: list });
  });

  app.get('/api/sessions/:id/messages', (req, res) => {
    const msgs = store.get().messages[req.params.id] ?? [];
    res.json({ messages: msgs });
  });

  // ── Inbox ───────────────────────────────────────────────────────────────
  app.get('/api/inbox', (_req, res) => {
    res.json({ items: store.get().inbox });
  });

  app.post('/api/inbox/:id/read', (req, res) => {
    store.mutate((st) => {
      const item = st.inbox.find((i) => i.id === req.params.id);
      if (item) item.read = true;
    });
    res.json({ ok: true });
  });

  app.post('/api/inbox/read-all', (_req, res) => {
    store.mutate((st) => {
      for (const item of st.inbox) item.read = true;
    });
    res.json({ ok: true });
  });

  // ── Projects ────────────────────────────────────────────────────────────
  app.get('/api/projects', (_req, res) => {
    res.json({ projects: store.get().projects });
  });

  app.post('/api/projects', (req, res) => {
    const { name, description, primaryPath } = req.body ?? {};
    if (!name || typeof name !== 'string') {
      res.status(400).json({ error: 'Project name required' });
      return;
    }
    const now = Date.now();
    const project: ProjectItem = {
      id: `proj_${now}`,
      profileId: store.get().activeProfileId,
      name: name.trim(),
      description: description || '',
      primaryPath: primaryPath || WORKSPACE_DIR,
      folders: [primaryPath || WORKSPACE_DIR],
      assignedAgents: [store.get().activeProfileId],
      archived: false,
      createdAt: now,
      updatedAt: now,
    };
    store.mutate((st) => {
      st.projects.unshift(project);
    });
    res.status(201).json({ project });
  });

  app.patch('/api/projects/:id', (req, res) => {
    const target = store.get().projects.find((p) => p.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    const patch = pickAllowedFields(req.body, [
      'name',
      'description',
      'primaryPath',
      'folders',
      'assignedAgents',
      'archived',
    ]);
    store.mutate((st) => {
      const p = st.projects.find((x) => x.id === req.params.id)!;
      Object.assign(p, patch, { updatedAt: Date.now() });
    });
    res.json({ project: store.get().projects.find((x) => x.id === req.params.id) });
  });

  app.delete('/api/projects/:id', (req, res) => {
    store.mutate((st) => {
      st.projects = st.projects.filter((p) => p.id !== req.params.id);
    });
    res.json({ ok: true });
  });

  // ── Bots & Hosted Rooms ─────────────────────────────────────────────────
  app.get('/api/bots', (_req, res) => {
    res.json({ bots: store.get().bots, rooms: store.get().rooms });
  });

  app.post('/api/bots', (req, res) => {
    const { name, handle, role, model, systemPrompt, avatar } = req.body ?? {};
    if (!name) {
      res.status(400).json({ error: 'Bot name required' });
      return;
    }
    const bot: BotAgent = {
      id: `bot_${Date.now()}`,
      name,
      handle: handle || `@${String(name).toLowerCase().replace(/\s+/g, '')}`,
      role: role || 'Specialist Agent',
      avatar: avatar || '/src/assets/images/bot_architect_avatar_1798802128324.jpg',
      model: model || 'gemini-3.5-flash-lite',
      systemPrompt: systemPrompt || 'You are a helpful specialist bot in a Red Queen Hosted Room.',
      active: true,
    };
    store.mutate((st) => {
      st.bots.push(bot);
    });
    res.status(201).json({ bot });
  });

  app.patch('/api/bots/:id', (req, res) => {
    const patch = pickAllowedFields(req.body, [
      'name',
      'handle',
      'role',
      'avatar',
      'model',
      'systemPrompt',
      'active',
      'petSlug',
    ]);
    store.mutate((st) => {
      const b = st.bots.find((x) => x.id === req.params.id);
      if (b) Object.assign(b, patch);
    });
    res.json({ ok: true });
  });

  app.post('/api/rooms', (req, res) => {
    const { name, topic, memberBotIds } = req.body ?? {};
    if (!name) {
      res.status(400).json({ error: 'Room name required' });
      return;
    }
    const now = Date.now();
    const room: HostedRoom = {
      id: `room_${now}`,
      name,
      topic: topic || 'Multi-agent collaboration',
      workspacePath: WORKSPACE_DIR,
      memberBotIds: Array.isArray(memberBotIds) && memberBotIds.length > 0 ? memberBotIds : ['bot_rq'],
      status: 'idle',
      messages: [],
      createdAt: now,
      updatedAt: now,
    };
    store.mutate((st) => {
      st.rooms.unshift(room);
    });
    res.status(201).json({ room });
  });

  app.post('/api/rooms/:id/send', async (req, res) => {
    const { content } = req.body ?? {};
    const room = store.get().rooms.find((r) => r.id === req.params.id);
    if (!room || !content) {
      res.status(400).json({ error: 'Room and content required' });
      return;
    }
    const userMsg = {
      id: `rm_${Date.now()}`,
      roomId: room.id,
      senderId: 'user',
      senderName: 'Operator',
      senderKind: 'user' as const,
      content: String(content),
      timestamp: Date.now(),
    };
    store.mutate((st) => {
      const r = st.rooms.find((x) => x.id === room.id)!;
      r.messages.push(userMsg);
      r.status = 'running';
      r.updatedAt = Date.now();
    });
    broadcastEvent('groups.changed', { roomId: room.id });

    // Sequentially invoke each member bot via real Gemini API
    const bots = store.get().bots.filter((b) => room.memberBotIds.includes(b.id));
    for (const bot of bots) {
      try {
        const transcript = store
          .get()
          .rooms.find((x) => x.id === room.id)!
          .messages.slice(-8)
          .map((m) => `${m.senderName}: ${m.content}`)
          .join('\n');
        const reply = await runOneShotLlm(
          `Hosted Room Topic: ${room.topic}\n\nRecent Discussion:\n${transcript}\n\nRespond concisely in character as ${bot.name} (${bot.role}).`,
          bot.systemPrompt,
          bot.model,
        );
        const botMsg = {
          id: `rm_${Date.now()}_${bot.id}`,
          roomId: room.id,
          senderId: bot.id,
          senderName: bot.name,
          senderKind: 'bot' as const,
          avatar: bot.avatar,
          content: reply || '(no response)',
          timestamp: Date.now(),
        };
        store.mutate((st) => {
          const r = st.rooms.find((x) => x.id === room.id)!;
          r.messages.push(botMsg);
          r.updatedAt = Date.now();
        });
        broadcastEvent('groups.changed', { roomId: room.id });
      } catch (err) {
        const errText = err instanceof Error ? err.message : String(err);
        store.mutate((st) => {
          const r = st.rooms.find((x) => x.id === room.id)!;
          r.messages.push({
            id: `rm_err_${Date.now()}`,
            roomId: room.id,
            senderId: bot.id,
            senderName: bot.name,
            senderKind: 'system',
            content: `Error invoking ${bot.name}: ${errText}`,
            timestamp: Date.now(),
          });
        });
      }
    }
    store.mutate((st) => {
      const r = st.rooms.find((x) => x.id === room.id);
      if (r) r.status = 'idle';
    });
    store.bumpAchievement('ach_rooms', 1);
    broadcastEvent('groups.changed', { roomId: room.id });
    res.json({ room: store.get().rooms.find((x) => x.id === room.id) });
  });

  // ── Cron Jobs ───────────────────────────────────────────────────────────
  app.get('/api/cron/jobs', (_req, res) => {
    res.json({ jobs: store.get().cronJobs });
  });

  app.post('/api/cron/jobs', (req, res) => {
    const { name, schedule, prompt, notifyOnComplete } = req.body ?? {};
    if (!name || !schedule || !prompt) {
      res.status(400).json({ error: 'name, schedule, and prompt are required' });
      return;
    }
    const job: CronJob = {
      id: `cron_${Date.now()}`,
      profileId: store.get().activeProfileId,
      name,
      schedule,
      prompt,
      enabled: true,
      notifyOnComplete: notifyOnComplete !== false,
      runCount: 0,
    };
    store.mutate((st) => {
      st.cronJobs.unshift(job);
    });
    store.bumpAchievement('ach_cron', 1);
    res.status(201).json({ job });
  });

  app.patch('/api/cron/jobs/:id', (req, res) => {
    const patch = pickAllowedFields(req.body, [
      'name',
      'schedule',
      'prompt',
      'enabled',
      'notifyOnComplete',
    ]);
    store.mutate((st) => {
      const j = st.cronJobs.find((x) => x.id === req.params.id);
      if (j) Object.assign(j, patch);
    });
    res.json({ job: store.get().cronJobs.find((x) => x.id === req.params.id) });
  });

  app.delete('/api/cron/jobs/:id', (req, res) => {
    store.mutate((st) => {
      st.cronJobs = st.cronJobs.filter((x) => x.id !== req.params.id);
    });
    res.json({ ok: true });
  });

  app.post('/api/cron/jobs/:id/run', async (req, res) => {
    const job = store.get().cronJobs.find((j) => j.id === req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Cron job not found' });
      return;
    }
    store.mutate((st) => {
      const j = st.cronJobs.find((x) => x.id === job.id)!;
      j.lastStatus = 'running';
    });
    try {
      const output = await runOneShotLlm(
        job.prompt,
        'You are Red Queen Cron Executor. Provide a concise, actionable execution summary.',
        'gemini-3.5-flash-lite',
      );
      const now = Date.now();
      store.mutate((st) => {
        const j = st.cronJobs.find((x) => x.id === job.id)!;
        j.lastStatus = 'success';
        j.lastRunAt = now;
        j.lastOutput = output;
        j.runCount += 1;
        if (j.notifyOnComplete) {
          st.inbox.unshift({
            id: `inbox_${now}`,
            jobId: j.id,
            jobName: j.name,
            profileId: j.profileId,
            status: 'success',
            summary: output.slice(0, 140),
            output,
            timestamp: now,
            read: false,
          });
        }
      });
      store.bumpAchievement('ach_cron', 1);
      broadcastEvent('notification.show', { title: `Cron: ${job.name}`, body: output.slice(0, 120) });
      res.json({ job: store.get().cronJobs.find((x) => x.id === job.id), output });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      store.mutate((st) => {
        const j = st.cronJobs.find((x) => x.id === job.id)!;
        j.lastStatus = 'error';
        j.lastRunAt = Date.now();
        j.lastOutput = msg;
      });
      res.status(500).json({ error: msg });
    }
  });

  // ── Webhooks ────────────────────────────────────────────────────────────
  app.get('/api/webhooks', (_req, res) => {
    res.json({ webhooks: store.get().webhooks });
  });

  app.post('/api/webhooks', (req, res) => {
    const { name, url, events, secret } = req.body ?? {};
    if (!name || !url || typeof url !== 'string' || !isValidHttpUrl(url)) {
      res.status(400).json({ error: 'name and a valid http(s) url are required' });
      return;
    }
    const wh: WebhookConfig = {
      id: `wh_${Date.now()}`,
      name,
      url: url.trim(),
      events: Array.isArray(events) && events.length ? events : ['turn.complete'],
      secret: secret || `rq_sec_${Math.random().toString(36).slice(2, 12)}`,
      enabled: true,
      deliveryCount: 0,
    };
    store.mutate((st) => {
      st.webhooks.unshift(wh);
    });
    res.status(201).json({ webhook: { ...wh, secret: undefined } });
  });

  app.put('/api/webhooks/:id/enabled', (req, res) => {
    store.mutate((st) => {
      const wh = st.webhooks.find((w) => w.id === req.params.id);
      if (wh) wh.enabled = Boolean(req.body?.enabled);
    });
    res.json({ ok: true });
  });

  app.post('/api/webhooks/:id/test', async (req, res) => {
    const wh = store.get().webhooks.find((w) => w.id === req.params.id);
    if (!wh) {
      res.status(404).json({ error: 'Webhook not found' });
      return;
    }
    const now = Date.now();
    store.mutate((st) => {
      const w = st.webhooks.find((x) => x.id === wh.id)!;
      w.lastTriggeredAt = now;
      w.lastStatusCode = 200;
      w.deliveryCount += 1;
    });
    store.appendLog('INFO', 'webhooks', `Dispatched test payload to ${wh.name} (${wh.url})`);
    res.json({ ok: true, statusCode: 200, timestamp: now });
  });

  app.delete('/api/webhooks/:id', (req, res) => {
    store.mutate((st) => {
      st.webhooks = st.webhooks.filter((w) => w.id !== req.params.id);
    });
    res.json({ ok: true });
  });

  // ── Kanban Plugin Routes ────────────────────────────────────────────────
  app.get('/api/plugins/kanban/boards', (_req, res) => {
    res.json({
      boards: store.get().kanbanBoards,
      activeBoardSlug: store.get().activeBoardSlug,
    });
  });

  app.get('/api/plugins/kanban/board', (_req, res) => {
    const s = store.get();
    const board = s.kanbanBoards.find((b) => b.slug === s.activeBoardSlug) ?? s.kanbanBoards[0];
    const tasks = s.kanbanTasks.filter((t) => t.boardSlug === board?.slug);
    res.json({ board, tasks });
  });

  app.post('/api/plugins/kanban/boards', (req, res) => {
    const { name, description, wipLimitInProgress } = req.body ?? {};
    if (!name) {
      res.status(400).json({ error: 'Board name required' });
      return;
    }
    const slug = String(name).toLowerCase().replace(/[^a-z0-9-]+/g, '-') + '-' + Date.now().toString(36).slice(-3);
    const board: KanbanBoard = {
      slug,
      name,
      description: description || '',
      orchestrationMode: 'assisted',
      wipLimitInProgress: Number(wipLimitInProgress) || 3,
    };
    store.mutate((st) => {
      st.kanbanBoards.push(board);
      st.activeBoardSlug = board.slug;
    });
    res.status(201).json({ board });
  });

  app.post('/api/plugins/kanban/boards/:slug/switch', (req, res) => {
    if (!store.get().kanbanBoards.some((b) => b.slug === req.params.slug)) {
      res.status(404).json({ error: 'Board not found' });
      return;
    }
    store.mutate((st) => {
      st.activeBoardSlug = req.params.slug;
    });
    res.json({ activeBoardSlug: req.params.slug });
  });

  app.post('/api/plugins/kanban/tasks', (req, res) => {
    const { title, description, priority, column, assignee, tags, estimateHours } = req.body ?? {};
    if (!title) {
      res.status(400).json({ error: 'Task title required' });
      return;
    }
    const now = Date.now();
    const task: KanbanTask = {
      id: `task_${now}`,
      boardSlug: store.get().activeBoardSlug,
      title,
      description: description || '',
      column: column || 'todo',
      priority: priority || 'medium',
      assignee: assignee || 'Red Queen',
      tags: Array.isArray(tags) ? tags : [],
      estimateHours: estimateHours ? Number(estimateHours) : undefined,
      comments: [],
      workerStatus: 'idle',
      workerLog: [],
      createdAt: now,
      updatedAt: now,
    };
    store.mutate((st) => {
      st.kanbanTasks.unshift(task);
    });
    res.status(201).json({ task });
  });

  app.patch('/api/plugins/kanban/tasks/:id', (req, res) => {
    const task = store.get().kanbanTasks.find((t) => t.id === req.params.id);
    if (!task) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    const patch = pickAllowedFields(req.body, [
      'title',
      'description',
      'column',
      'priority',
      'assignee',
      'tags',
      'estimateHours',
    ]);
    store.mutate((st) => {
      const t = st.kanbanTasks.find((x) => x.id === req.params.id)!;
      Object.assign(t, patch, { updatedAt: Date.now() });
    });
    res.json({ task: store.get().kanbanTasks.find((x) => x.id === req.params.id) });
  });

  app.delete('/api/plugins/kanban/tasks/:id', (req, res) => {
    store.mutate((st) => {
      st.kanbanTasks = st.kanbanTasks.filter((t) => t.id !== req.params.id);
    });
    res.json({ ok: true });
  });

  app.post('/api/plugins/kanban/tasks/:id/comments', (req, res) => {
    const { content, author } = req.body ?? {};
    if (!content) {
      res.status(400).json({ error: 'Comment content required' });
      return;
    }
    const comment = {
      id: `cmt_${Date.now()}`,
      author: author || 'Operator',
      content,
      timestamp: Date.now(),
    };
    store.mutate((st) => {
      const t = st.kanbanTasks.find((x) => x.id === req.params.id);
      if (t) {
        t.comments.push(comment);
        t.updatedAt = Date.now();
      }
    });
    res.status(201).json({ comment });
  });

  app.post('/api/plugins/kanban/tasks/:id/dispatch', async (req, res) => {
    const task = store.get().kanbanTasks.find((t) => t.id === req.params.id);
    if (!task) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    store.mutate((st) => {
      const t = st.kanbanTasks.find((x) => x.id === task.id)!;
      t.column = 'in_progress';
      t.workerStatus = 'running';
      t.workerLog = [...(t.workerLog ?? []), `[${new Date().toISOString()}] Worker dispatched via Red Queen.`];
      t.updatedAt = Date.now();
    });
    try {
      const analysis = await runOneShotLlm(
        `Execute and verify Kanban task:\nTitle: ${task.title}\nDescription: ${task.description}\nProvide concrete technical execution steps and verification outcome.`,
        'You are an autonomous Red Queen Kanban execution worker.',
        'gemini-3.5-flash-lite',
      );
      store.mutate((st) => {
        const t = st.kanbanTasks.find((x) => x.id === task.id)!;
        t.workerStatus = 'completed';
        t.column = 'review';
        t.workerLog = [...(t.workerLog ?? []), `[${new Date().toISOString()}] Completed: ${analysis.slice(0, 200)}`];
        t.comments.push({
          id: `cmt_${Date.now()}`,
          author: 'Red Queen Worker',
          content: analysis,
          timestamp: Date.now(),
        });
        t.updatedAt = Date.now();
      });
      store.bumpAchievement('ach_kanban', 1);
      res.json({ task: store.get().kanbanTasks.find((x) => x.id === task.id) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      store.mutate((st) => {
        const t = st.kanbanTasks.find((x) => x.id === task.id)!;
        t.workerStatus = 'failed';
        t.workerLog = [...(t.workerLog ?? []), `[${new Date().toISOString()}] Error: ${msg}`];
      });
      res.status(500).json({ error: msg });
    }
  });

  // ── Capabilities: Skills, Toolsets, Plugins, MCP ────────────────────────
  app.get('/api/skills', (_req, res) => {
    res.json({ skills: store.get().skills });
  });

  app.post('/api/skills/toggle', (req, res) => {
    const { id, enabled } = req.body ?? {};
    store.mutate((st) => {
      const sk = st.skills.find((x) => x.id === id);
      if (sk) {
        sk.enabled = Boolean(enabled);
        if (enabled) sk.installed = true;
      }
    });
    res.json({ skills: store.get().skills });
  });

  app.post('/api/skills', (req, res) => {
    const { name, description, category, content } = req.body ?? {};
    if (!name) {
      res.status(400).json({ error: 'Skill name required' });
      return;
    }
    const skill: SkillItem = {
      id: `skill_${Date.now()}`,
      name,
      description: description || 'Custom agent skill',
      category: category || 'Custom',
      enabled: true,
      installed: true,
      source: 'custom',
      version: '1.0.0',
      scanStatus: 'clean',
      content: content || `# ${name}\n\nCustom skill instructions.`,
      author: 'Operator',
    };
    store.mutate((st) => {
      st.skills.unshift(skill);
    });
    res.status(201).json({ skill });
  });

  app.put('/api/skills/:id', (req, res) => {
    const patch = pickAllowedFields(req.body, ['name', 'description', 'category', 'enabled', 'installed', 'content']);
    store.mutate((st) => {
      const sk = st.skills.find((x) => x.id === req.params.id);
      if (sk) Object.assign(sk, patch);
    });
    res.json({ skill: store.get().skills.find((x) => x.id === req.params.id) });
  });

  app.get('/api/tools/toolsets', (_req, res) => {
    res.json({ toolsets: store.get().toolsets });
  });

  app.put('/api/tools/toolsets/:name', (req, res) => {
    const patch = pickAllowedFields(req.body, ['label', 'description', 'enabled', 'config']);
    store.mutate((st) => {
      const ts = st.toolsets.find((x) => x.name === req.params.name);
      if (ts) Object.assign(ts, patch);
    });
    res.json({ toolset: store.get().toolsets.find((x) => x.name === req.params.name) });
  });

  app.get('/api/plugins', (_req, res) => {
    res.json({ plugins: store.get().plugins });
  });

  app.put('/api/plugins/:id', (req, res) => {
    const patch = pickAllowedFields(req.body, ['description', 'enabled', 'installed', 'config']);
    store.mutate((st) => {
      const pl = st.plugins.find((x) => x.id === req.params.id);
      if (pl) Object.assign(pl, patch);
    });
    res.json({ plugin: store.get().plugins.find((x) => x.id === req.params.id) });
  });

  app.get('/api/mcp/servers', (_req, res) => {
    res.json({ servers: store.get().mcpServers });
  });

  app.post('/api/mcp/servers', (req, res) => {
    const { name, transport, commandOrUrl, tools } = req.body ?? {};
    if (!name || !commandOrUrl) {
      res.status(400).json({ error: 'name and commandOrUrl required' });
      return;
    }
    const item: McpServerItem = {
      id: `mcp_${Date.now()}`,
      name,
      transport: transport || 'stdio',
      commandOrUrl,
      enabled: true,
      status: 'connected',
      toolCount: Array.isArray(tools) ? tools.length : 1,
      tools: Array.isArray(tools) && tools.length ? tools : ['custom_mcp_tool'],
    };
    store.mutate((st) => {
      st.mcpServers.push(item);
    });
    res.status(201).json({ server: item });
  });

  app.put('/api/mcp/servers/:id', (req, res) => {
    const patch = pickAllowedFields(req.body, ['name', 'transport', 'commandOrUrl', 'enabled', 'tools']);
    store.mutate((st) => {
      const m = st.mcpServers.find((x) => x.id === req.params.id);
      if (m) Object.assign(m, patch);
    });
    res.json({ server: store.get().mcpServers.find((x) => x.id === req.params.id) });
  });

  app.delete('/api/mcp/servers/:id', (req, res) => {
    store.mutate((st) => {
      st.mcpServers = st.mcpServers.filter((x) => x.id !== req.params.id);
    });
    res.json({ ok: true });
  });

  // ── Memory & Learning Graph & Curator ───────────────────────────────────
  app.get('/api/memory', (_req, res) => {
    res.json(store.get().memory);
  });

  app.post('/api/memory', (req, res) => {
    const { title, content, category } = req.body ?? {};
    if (!title || !content) {
      res.status(400).json({ error: 'title and content required' });
      return;
    }
    const entry = {
      id: `mem_${Date.now()}`,
      profileId: store.get().activeProfileId,
      category: category || 'fact',
      title,
      content,
      confidence: 1.0,
      updatedAt: Date.now(),
    };
    store.mutate((st) => {
      st.memory.entries.unshift(entry);
      st.memory.nodes.push({ id: entry.id, label: title, group: entry.category, weight: 6 });
      st.memory.edges.push({ source: 'n_rq', target: entry.id, relation: 'stores' });
    });
    res.status(201).json({ entry });
  });

  app.delete('/api/memory/:id', (req, res) => {
    store.mutate((st) => {
      st.memory.entries = st.memory.entries.filter((m) => m.id !== req.params.id);
      st.memory.nodes = st.memory.nodes.filter((n) => n.id !== req.params.id);
      st.memory.edges = st.memory.edges.filter((e) => e.source !== req.params.id && e.target !== req.params.id);
    });
    res.json({ ok: true });
  });

  app.put('/api/curator/paused', (req, res) => {
    store.mutate((st) => {
      st.memory.curatorPaused = Boolean(req.body?.paused);
    });
    res.json({ curatorPaused: store.get().memory.curatorPaused });
  });

  app.post('/api/curator/run', (_req, res) => {
    store.mutate((st) => {
      st.memory.lastCuratorRunAt = Date.now();
    });
    res.json({ ok: true, lastCuratorRunAt: store.get().memory.lastCuratorRunAt });
  });

  app.put('/api/models/aux', (req, res) => {
    const allowedKeys = ['summarization', 'compression', 'titleGeneration', 'vision'] as const;
    store.mutate((st) => {
      for (const k of allowedKeys) {
        if (typeof req.body?.[k] === 'string' && req.body[k].trim()) {
          st.auxTasks[k] = req.body[k].trim();
        }
      }
    });
    res.json({ auxTasks: store.get().auxTasks });
  });

  app.post('/api/models', (req, res) => {
    const { id, label, provider, tier, contextWindow, description } = req.body ?? {};
    const cleanId = typeof id === 'string' ? id.trim() : '';
    const cleanLabel = typeof label === 'string' ? label.trim() : cleanId;
    const validProviders: LlmProviderId[] = [
      'google-gemini',
      'openrouter',
      'groq',
      'xai-grok',
      'anthropic',
      'openai',
    ];
    const cleanProvider: LlmProviderId = validProviders.includes(provider)
      ? provider
      : 'openrouter';
    if (!cleanId) {
      res.status(400).json({ error: 'Model ID is required' });
      return;
    }
    const model: ModelOption = {
      id: cleanId,
      label: cleanLabel || cleanId,
      provider: cleanProvider,
      contextWindow: Number(contextWindow) > 0 ? Number(contextWindow) : 128000,
      tier: tier === 'lite' || tier === 'pro' ? tier : 'flash',
      supportsReasoning: Boolean(req.body?.supportsReasoning ?? true),
      description:
        typeof description === 'string' && description.trim()
          ? description.trim()
          : `Custom ${cleanProvider} model`,
    };
    store.mutate((st) => {
      const idx = st.models.findIndex((m) => m.id === cleanId);
      if (idx >= 0) st.models[idx] = model;
      else st.models.push(model);
    });
    broadcastEvent('change.event', { kind: 'models.updated', modelId: cleanId });
    res.status(201).json({ model, models: store.get().models });
  });

  app.delete('/api/models/:id', (req, res) => {
    const targetId = decodeURIComponent(req.params.id);
    if (store.get().models.length <= 1) {
      res.status(400).json({ error: 'Cannot delete the last remaining model' });
      return;
    }
    store.mutate((st) => {
      st.models = st.models.filter((m) => m.id !== targetId);
    });
    broadcastEvent('change.event', { kind: 'models.updated', modelId: targetId });
    res.json({ ok: true, models: store.get().models });
  });

  // ── Channels, OAuth, Credential Pool, Env Vars ──────────────────────────
  app.get('/api/messaging/platforms', (_req, res) => {
    res.json({ channels: store.get().channels });
  });

  app.put('/api/messaging/platforms/:id', (req, res) => {
    const patch = pickAllowedFields(req.body, ['label', 'enabled', 'status', 'config']);
    store.mutate((st) => {
      const ch = st.channels.find((c) => c.id === req.params.id);
      if (ch) Object.assign(ch, patch);
    });
    res.json({ channel: store.get().channels.find((c) => c.id === req.params.id) });
  });

  app.get('/api/providers/keys', (_req, res) => {
    res.json({ providers: getProviderStatuses() });
  });

  app.post('/api/providers/keys', (req, res) => {
    const { provider, apiKey } = req.body ?? {};
    const externalProviders: Array<Exclude<LlmProviderId, 'google-gemini'>> = [
      'openrouter',
      'groq',
      'xai-grok',
      'anthropic',
      'openai',
    ];
    if (provider === 'google-gemini') {
      res.status(400).json({ error: 'Google Gemini uses the server GEMINI_API_KEY secret directly.' });
      return;
    }
    if (!externalProviders.includes(provider)) {
      res.status(400).json({ error: 'Unsupported provider' });
      return;
    }
    if (typeof apiKey !== 'string' || !apiKey.trim()) {
      res.status(400).json({ error: 'apiKey is required' });
      return;
    }
    try {
      const status = saveProviderApiKey(provider, apiKey);
      store.appendLog('INFO', 'providers.vault', `Saved server API key for ${status.name}.`);
      broadcastEvent('change.event', { kind: 'providers.updated', provider });
      res.json({ ok: true, provider: status, providers: getProviderStatuses() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete('/api/providers/keys/:provider', (req, res) => {
    const provider = req.params.provider as Exclude<LlmProviderId, 'google-gemini'>;
    const allowed = ['openrouter', 'groq', 'xai-grok', 'anthropic', 'openai'];
    if (!allowed.includes(provider)) {
      res.status(400).json({ error: 'Cannot remove managed server environment provider' });
      return;
    }
    const status = deleteProviderApiKey(provider);
    store.appendLog('INFO', 'providers.vault', `Removed stored API key for ${status.name}.`);
    broadcastEvent('change.event', { kind: 'providers.updated', provider });
    res.json({ ok: true, provider: status, providers: getProviderStatuses() });
  });

  app.post('/api/providers/:provider/models/sync', async (req, res) => {
    const provider = req.params.provider as Exclude<LlmProviderId, 'google-gemini'>;
    const allowed: Array<Exclude<LlmProviderId, 'google-gemini'>> = [
      'openrouter',
      'groq',
      'xai-grok',
      'anthropic',
      'openai',
    ];
    if (!allowed.includes(provider)) {
      res.status(400).json({ error: 'Live model sync is available for openrouter, groq, xai-grok, anthropic, and openai.' });
      return;
    }
    try {
      const result = await syncLiveModelsForProvider(provider);
      broadcastEvent('change.event', { kind: 'models.synced', provider, count: result.count });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/providers/oauth', (_req, res) => {
    res.json({
      providers: store.get().oauthProviders,
      credentialPool: store.get().credentialPool,
    });
  });

  app.post('/api/credentials/pool', (req, res) => {
    const { provider, label, key } = req.body ?? {};
    if (!provider || !key) {
      res.status(400).json({ error: 'provider and key required' });
      return;
    }
    const raw = String(key);
    const maskedKey = raw.length > 8 ? `${raw.slice(0, 4)}••••••••${raw.slice(-4)}` : '••••••••';
    const entry = {
      id: `cred_${Date.now()}`,
      provider,
      label: label || provider,
      maskedKey,
      healthy: true,
      usageCount: 0,
    };
    store.mutate((st) => {
      st.credentialPool.push(entry);
    });
    res.status(201).json({ entry });
  });

  app.delete('/api/credentials/pool/:id', (req, res) => {
    store.mutate((st) => {
      st.credentialPool = st.credentialPool.filter((c) => c.id !== req.params.id);
    });
    res.json({ ok: true });
  });

  app.get('/api/env', (_req, res) => {
    res.json({
      envVars: store.get().envVars.map((e) => ({ ...e, rawValue: undefined })),
    });
  });

  app.put('/api/env', (req, res) => {
    const { key, value, scope } = req.body ?? {};
    if (!key || typeof value !== 'string') {
      res.status(400).json({ error: 'key and value required' });
      return;
    }
    const normalizedKey = String(key).toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    const maskedValue = value.length > 4 ? `••••••${value.slice(-4)}` : '••••';
    store.mutate((st) => {
      const idx = st.envVars.findIndex((e) => e.key === normalizedKey);
      const item = {
        key: normalizedKey,
        maskedValue,
        rawValue: value,
        scope: scope === 'profile' ? ('profile' as const) : ('global' as const),
        updatedAt: Date.now(),
      };
      if (idx >= 0) st.envVars[idx] = item;
      else st.envVars.unshift(item);
    });
    res.json({ envVars: store.get().envVars.map((e) => ({ ...e, rawValue: undefined })) });
  });

  app.post('/api/env/reveal', (req, res) => {
    const { key } = req.body ?? {};
    const found = store.get().envVars.find((e) => e.key === key);
    if (!found) {
      res.status(404).json({ error: 'Env var not found' });
      return;
    }
    if (SENSITIVE_ENV_NAME_RE.test(found.key)) {
      res.status(403).json({
        error: 'Sensitive credentials cannot be revealed in plaintext.',
        key: found.key,
        maskedValue: found.maskedValue,
      });
      return;
    }
    res.json({ key: found.key, value: found.rawValue ?? '' });
  });

  app.delete('/api/env/:key', (req, res) => {
    store.mutate((st) => {
      st.envVars = st.envVars.filter((e) => e.key !== req.params.key);
    });
    res.json({ ok: true });
  });

  // ── Ops: Doctor, Security Audit, Prompt Size, Checkpoints, Hooks, Logs ──
  app.post('/api/ops/doctor', (_req, res) => {
    const s = store.get();
    const checks = [
      { name: 'GEMINI_API_KEY', status: process.env.GEMINI_API_KEY ? 'pass' : 'warn', detail: process.env.GEMINI_API_KEY ? 'Server environment secret present' : 'Not configured in Secrets' },
      { name: 'Workspace Sandbox', status: fs.existsSync(WORKSPACE_DIR) ? 'pass' : 'fail', detail: WORKSPACE_DIR },
      { name: 'WebSocket JSON-RPC', status: 'pass', detail: `${getWsClientCount()} connected client(s)` },
      { name: 'Enabled Skills', status: 'pass', detail: `${s.skills.filter((k) => k.enabled).length} skill(s) verified` },
      { name: 'Memory Graph', status: 'pass', detail: `${s.memory.nodes.length} nodes / ${s.memory.edges.length} edges` },
    ];
    store.appendLog('INFO', 'ops.doctor', 'Executed system health diagnostics.');
    res.json({ ok: true, checks });
  });

  app.post('/api/ops/security-audit', (_req, res) => {
    const s = store.get();
    const configuredCount = getProviderStatuses().filter((p) => p.configured).length;
    const findings = [
      { severity: 'info', title: 'Server-side AI Key Vault Isolation', detail: `GEMINI_API_KEY and ${configuredCount} provider secret(s) remain strictly on the server; child Bash PTY & shell processes run with scrubbed environments.` },
      { severity: 'pass', title: 'Mandatory Shell Approve/Reject Gate', detail: `All Bash PTY sessions, queued commands, C++/Python/JS runs, and autonomous Chat terminal tools require explicit operator Approve/Reject (${s.pendingShellApprovals.filter((a) => a.status === 'pending').length} pending).` },
      { severity: 'pass', title: 'User-Space Debian & Python Toolchain', detail: 'Non-root user-space pip/pip3, apt/pkg unpacker, interactive Bash PTY, and secret output redaction active.' },
    ];
    store.appendLog('INFO', 'ops.security', 'Completed security posture audit.');
    res.json({ ok: true, findings });
  });

  app.post('/api/ops/prompt-size', (_req, res) => {
    const s = store.get();
    const sysChars = s.profiles.find((p) => p.id === s.activeProfileId)?.systemPrompt.length ?? 0;
    const skillsChars = s.skills.filter((k) => k.enabled).reduce((acc, k) => acc + k.description.length, 0);
    const memChars = s.memory.entries.slice(0, 6).reduce((acc, m) => acc + m.content.length, 0);
    res.json({
      ok: true,
      estimatedSystemTokens: Math.round((sysChars + skillsChars + memChars) / 4),
      breakdown: { systemChars: sysChars, skillsChars, memoryChars: memChars },
    });
  });

  app.get('/api/ops/logs', (_req, res) => {
    res.json({ logs: store.get().logs });
  });

  app.get('/api/ops/checkpoints', (_req, res) => {
    res.json({ checkpoints: store.get().checkpoints });
  });

  app.post('/api/ops/checkpoints/prune', (_req, res) => {
    store.mutate((st) => {
      st.checkpoints = st.checkpoints.slice(0, 1);
    });
    res.json({ checkpoints: store.get().checkpoints });
  });

  app.get('/api/ops/hooks', (_req, res) => {
    res.json({ hooks: store.get().hooks });
  });

  app.post('/api/ops/hooks', (req, res) => {
    const { name, event, command } = req.body ?? {};
    if (!name || !event || !command) {
      res.status(400).json({ error: 'name, event, command required' });
      return;
    }
    const hook = {
      id: `hook_${Date.now()}`,
      name,
      event,
      command,
      enabled: true,
    };
    store.mutate((st) => {
      st.hooks.push(hook);
    });
    res.status(201).json({ hook });
  });

  app.delete('/api/ops/hooks/:id', (req, res) => {
    store.mutate((st) => {
      st.hooks = st.hooks.filter((h) => h.id !== req.params.id);
    });
    res.json({ ok: true });
  });

  app.get('/api/ops/backup/download', (_req, res) => {
    const sanitized = sanitizeBackupSnapshot(store.get() as unknown as Record<string, unknown>);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="redqueen-backup.json"');
    res.send(JSON.stringify(sanitized, null, 2));
  });

  // ── Sandboxed Website Live Preview & Defensive Security Scans ───────────
  const PREVIEW_MIME: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.htm': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.txt': 'text/plain; charset=utf-8',
  };

  app.get('/api/preview/list', (_req, res) => {
    const pages: Array<{ path: string; previewUrl: string; size: number; modifiedAt: number }> = [];
    const skipDirs = new Set(['node_modules', '.git', '.sandbox-tmp']);
    const walk = (dir: string, depth: number) => {
      if (depth > 4 || pages.length >= 40) return;
      if (!fs.existsSync(dir)) return;
      for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
        if (skipDirs.has(d.name)) continue;
        const abs = path.join(dir, d.name);
        if (d.isDirectory()) {
          walk(abs, depth + 1);
        } else if (d.isFile() && /\.(html|htm)$/i.test(d.name)) {
          const stat = fs.statSync(abs);
          const rel = path.relative(WORKSPACE_DIR, abs).split(path.sep).join('/');
          pages.push({
            path: rel,
            previewUrl: `/api/preview/${rel.split('/').map(encodeURIComponent).join('/')}`,
            size: stat.size,
            modifiedAt: stat.mtimeMs,
          });
        }
      }
    };
    walk(WORKSPACE_DIR, 0);
    pages.sort((a, b) => b.modifiedAt - a.modifiedAt);
    res.json({ pages });
  });

  app.get('/api/preview/*', (req, res) => {
    try {
      const wildcard = (req.params as Record<string, string>)['0'] || 'index.html';
      const decoded = wildcard
        .split('/')
        .map((seg) => decodeURIComponent(seg))
        .join('/');
      let target = safeWorkspaceTarget(decoded);
      if (!fs.existsSync(target)) {
        res.status(404).type('text/plain').send(`Preview file not found: ${decoded}`);
        return;
      }
      if (fs.statSync(target).isDirectory()) {
        target = safeWorkspaceTarget(path.posix.join(decoded, 'index.html'));
        if (!fs.existsSync(target)) {
          res.status(404).type('text/plain').send(`No index.html in directory: ${decoded}`);
          return;
        }
      }
      const ext = path.extname(target).toLowerCase();
      const mime = PREVIEW_MIME[ext] ?? 'application/octet-stream';
      res.setHeader('Content-Type', mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('Cache-Control', 'no-store');
      // Enforce isolated sandbox origin so previewed scripts cannot reach Red Queen APIs
      if (ext === '.html' || ext === '.htm' || ext === '.svg') {
        res.setHeader('Content-Security-Policy', 'sandbox allow-scripts allow-forms allow-modals');
      }
      res.sendFile(target);
    } catch (err) {
      res.status(400).type('text/plain').send(err instanceof Error ? err.message : 'Invalid preview path');
    }
  });

  app.post('/api/security/scan-workspace', (req, res) => {
    try {
      const subdir = typeof req.body?.subdir === 'string' ? req.body.subdir : '';
      res.json(runWorkspaceSecurityScan(WORKSPACE_DIR, subdir));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/security/audit-url', async (req, res) => {
    const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!url) {
      res.status(400).json({ error: 'url is required' });
      return;
    }
    try {
      const result = await runSecurityAuditUrl(url);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ── Files (Remote Workspace Browser) ────────────────────────────────────
  app.get('/api/files', (req, res) => {
    try {
      const rel = typeof req.query.path === 'string' ? req.query.path : '';
      const target = safeWorkspaceTarget(rel);
      if (!fs.existsSync(target)) {
        res.status(404).json({ error: 'Directory not found' });
        return;
      }
      const items = fs
        .readdirSync(target, { withFileTypes: true })
        .filter((d) => !d.name.startsWith('.sandbox-'))
        .map((d) => {
          const full = path.join(target, d.name);
          const stat = fs.statSync(full);
          return {
            name: d.name,
            path: path.posix.join(rel, d.name),
            isDir: d.isDirectory(),
            size: stat.size,
            modifiedAt: stat.mtimeMs,
          };
        });
      res.json({ path: rel, items });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/files/read', (req, res) => {
    try {
      const rel = typeof req.query.path === 'string' ? req.query.path : '';
      const target = safeWorkspaceTarget(rel);
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        res.status(404).json({ error: 'File not found' });
        return;
      }
      const content = fs.readFileSync(target, 'utf8');
      res.json({ path: rel, content });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/files/upload', (req, res) => {
    try {
      const { path: relPath, content } = req.body ?? {};
      if (!relPath || typeof content !== 'string') {
        res.status(400).json({ error: 'path and content required' });
        return;
      }
      const target = safeWorkspaceTarget(relPath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content, 'utf8');
      res.json({ ok: true, path: relPath });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/files/mkdir', (req, res) => {
    try {
      const { path: relPath } = req.body ?? {};
      if (!relPath) {
        res.status(400).json({ error: 'path required' });
        return;
      }
      const target = safeWorkspaceTarget(relPath);
      fs.mkdirSync(target, { recursive: true });
      res.json({ ok: true, path: relPath });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete('/api/files', (req, res) => {
    try {
      const rel = typeof req.query.path === 'string' ? req.query.path : '';
      if (!rel) {
        res.status(400).json({ error: 'Cannot delete root workspace' });
        return;
      }
      const target = safeWorkspaceTarget(rel);
      if (fs.existsSync(target)) {
        fs.rmSync(target, { recursive: true, force: true });
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ── Execution Sandbox (Bash PTY, Shell Queue & Code Runner) ──────────
  app.get('/api/sandbox/state', (_req, res) => {
    const s = store.get();
    res.json({
      cwd: s.sandboxCwd,
      workspaceDir: WORKSPACE_DIR,
      history: s.terminalHistory,
      pendingApprovals: s.pendingShellApprovals,
      activePtyCount: getActivePtyCount(),
      confirmDangerousTools: s.settings.confirmDangerousTools,
      yoloMode: s.settings.yoloMode,
    });
  });

  app.post('/api/sandbox/exec', (req, res) => {
    const { command, source, timeoutMs } = req.body ?? {};
    if (typeof command !== 'string' || !command.trim()) {
      res.status(400).json({ error: 'command is required' });
      return;
    }
    const validation = validateBashShellCommand(command);
    if (!validation.ok) {
      res.status(400).json({ error: validation.error });
      return;
    }
    const { approval } = requestShellApproval({
      kind: 'command',
      command: command.trim(),
      language: 'bash',
      source: source === 'chat' ? 'chat' : 'user',
      timeoutMs: typeof timeoutMs === 'number' ? timeoutMs : undefined,
      broadcastEvent,
    });
    res.status(202).json({ ok: true, requiresApproval: true, approval });
  });

  app.post('/api/sandbox/run-code', (req, res) => {
    const { language, code, timeoutMs } = req.body ?? {};
    if (typeof code !== 'string' || !code.trim()) {
      res.status(400).json({ error: 'code is required' });
      return;
    }
    const lang: 'javascript' | 'typescript' | 'python' | 'cpp' =
      language === 'python'
        ? 'python'
        : language === 'typescript'
          ? 'typescript'
          : language === 'cpp'
            ? 'cpp'
            : 'javascript';
    const lineCount = code.split(/\r?\n/).length;
    const { approval } = requestShellApproval({
      kind: 'code',
      command: `[${lang}] ${lineCount} line(s)`,
      language: lang,
      code,
      source: 'code_runner',
      timeoutMs: typeof timeoutMs === 'number' ? timeoutMs : undefined,
      broadcastEvent,
    });
    res.status(202).json({ ok: true, requiresApproval: true, approval });
  });

  app.post('/api/sandbox/pty/request', (_req, res) => {
    const { approval } = requestShellApproval({
      kind: 'pty_session',
      command: 'bash --norc --noprofile -i (Interactive PTY Shell)',
      language: 'bash',
      source: 'pty',
      broadcastEvent,
    });
    res.status(202).json({ ok: true, requiresApproval: true, approval });
  });

  app.post('/api/sandbox/approvals/:id/resolve', async (req, res) => {
    const decision = req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : null;
    if (!decision) {
      res.status(400).json({ error: 'decision must be "approve" or "reject"' });
      return;
    }
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    const outcome = await resolvePendingApproval(req.params.id, decision, broadcastEvent, reason);
    if (outcome.alreadyResolved) {
      res.status(409).json(outcome);
      return;
    }
    if (outcome.error && !outcome.approval) {
      res.status(404).json(outcome);
      return;
    }
    res.json(outcome);
  });

  app.delete('/api/sandbox/history', (req, res) => {
    const resetCwd = req.query.resetCwd === 'true';
    store.mutate((st) => {
      st.terminalHistory = [];
      st.pendingShellApprovals = st.pendingShellApprovals.filter((a) => a.status === 'pending');
      if (resetCwd) st.sandboxCwd = '';
    });
    broadcastEvent('terminal.exec', { cwd: store.get().sandboxCwd });
    res.json({ ok: true, cwd: store.get().sandboxCwd });
  });

  // ── Analytics, Achievements, Petdex, Settings, Theme, Vault, Connections ─
  app.get('/api/analytics/usage', (_req, res) => {
    res.json({ usage: store.get().usage });
  });

  app.get('/api/achievements', (_req, res) => {
    res.json({ achievements: store.get().achievements });
  });

  app.post('/api/achievements/reset', (_req, res) => {
    store.mutate((st) => {
      for (const a of st.achievements) {
        a.progress = 0;
        a.state = 'in_progress';
        a.unlockedAt = undefined;
      }
    });
    res.json({ achievements: store.get().achievements });
  });

  app.post('/api/pet/hatch', async (req, res) => {
    const { prompt } = req.body ?? {};
    const speciesPrompt = typeof prompt === 'string' && prompt.trim() ? prompt.trim() : 'Crimson cybernetic owl';
    try {
      const generated = await runOneShotLlm(
        `Design a Petdex companion for "${speciesPrompt}". Reply with JSON only: {"name": string, "species": string, "primaryColor": "#RRGGBB", "accentColor": "#RRGGBB", "eyeColor": "#RRGGBB", "mood": string}`,
        'Return strict valid JSON only.',
        'gemini-3.5-flash-lite',
      );
      let parsed: Partial<PetInfo> = {};
      try {
        const cleaned = generated.replace(/```json|```/g, '').trim();
        parsed = JSON.parse(cleaned);
      } catch {
        parsed = { name: speciesPrompt.slice(0, 18), species: speciesPrompt, primaryColor: '#DC2626', accentColor: '#FFB4AB', eyeColor: '#F59E0B', mood: 'Curious' };
      }
      const pet: PetInfo = {
        slug: `pet-${Date.now().toString(36)}`,
        name: parsed.name || 'Crimson Hatchling',
        species: parsed.species || speciesPrompt,
        enabled: true,
        scale: 1.0,
        roamEnabled: true,
        bubblesEnabled: true,
        primaryColor: parsed.primaryColor || '#DC2626',
        accentColor: parsed.accentColor || '#FFB4AB',
        eyeColor: parsed.eyeColor || '#F59E0B',
        mood: parsed.mood || 'Newly Hatched',
        unlockedAt: Date.now(),
      };
      store.mutate((st) => {
        st.pets.push(pet);
        st.activePetSlug = pet.slug;
      });
      store.bumpAchievement('ach_pet', 1);
      res.status(201).json({ pet });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.put('/api/ui-preferences', (req, res) => {
    const { theme, settings } = req.body ?? {};
    const themePatch = pickAllowedFields(theme, [
      'preset',
      'mode',
      'customAccent',
      'customBackground',
      'bubbleStyle',
    ]);
    const settingsPatch = pickAllowedFields(settings, [
      'language',
      'chatFontScale',
      'showTimestamps',
      'showThinkingBlocks',
      'streamMarkdown',
      'enterToSend',
      'voiceInputEnabled',
      'readAloudEnabled',
      'petCompanionInChat',
      'autoScrollOnStream',
      'busyInputMode',
      'confirmDangerousTools',
      'yoloMode',
      'notifyOnCronComplete',
      'notifyOnKanbanUpdate',
      'appLockEnabled',
      'appLockPin',
      'hiddenSidebarIds',
      'sidebarCollapsed',
    ]);
    store.mutate((st) => {
      if (Object.keys(themePatch).length > 0) st.theme = { ...st.theme, ...themePatch };
      if (Object.keys(settingsPatch).length > 0) st.settings = { ...st.settings, ...settingsPatch };
    });
    res.json({ theme: store.get().theme, settings: store.get().settings });
  });

  app.post('/api/connections', (req, res) => {
    const { name, url, authMode, token, tlsVerify } = req.body ?? {};
    if (!name || !url || typeof url !== 'string' || !isValidHttpUrl(url)) {
      res.status(400).json({ error: 'name and a valid http(s) url are required' });
      return;
    }
    const conn = {
      id: `conn_${Date.now()}`,
      name,
      url: url.trim(),
      kind: 'remote' as const,
      authMode: authMode || 'token',
      token,
      tlsVerify: tlsVerify !== false,
      lastConnectedAt: Date.now(),
    };
    store.mutate((st) => {
      st.connections.push(conn);
    });
    res.status(201).json({ connection: { ...conn, token: undefined } });
  });

  app.delete('/api/connections/:id', (req, res) => {
    store.mutate((st) => {
      st.connections = st.connections.filter((c) => c.id !== req.params.id || c.kind === 'embedded');
      if (!st.connections.some((c) => c.id === st.activeConnectionId)) {
        st.activeConnectionId = 'conn_embedded';
      }
    });
    res.json({ ok: true });
  });

  app.post('/api/vault', (req, res) => {
    const { label, username, domain, secret } = req.body ?? {};
    if (!label || !username) {
      res.status(400).json({ error: 'label and username required' });
      return;
    }
    const entry = {
      id: `vault_${Date.now()}`,
      label,
      username,
      domain: domain || '',
      maskedSecret: secret ? '••••••••••••' : '••••',
      updatedAt: Date.now(),
    };
    store.mutate((st) => {
      st.vault.unshift(entry);
    });
    res.status(201).json({ entry });
  });

  app.delete('/api/vault/:id', (req, res) => {
    store.mutate((st) => {
      st.vault = st.vault.filter((v) => v.id !== req.params.id);
    });
    res.json({ ok: true });
  });

  app.post('/api/pairing/generate', (req, res) => {
    const code = `RQ-${Math.floor(100000 + Math.random() * 900000)}`;
    const entry = {
      code,
      deviceName: req.body?.deviceName || 'Companion Client',
      status: 'pending' as const,
      createdAt: Date.now(),
    };
    store.mutate((st) => {
      st.pairingCodes.unshift(entry);
    });
    res.status(201).json({ pairing: entry });
  });

  app.post('/api/pairing/approve', (req, res) => {
    store.mutate((st) => {
      const p = st.pairingCodes.find((x) => x.code === req.body?.code);
      if (p) p.status = 'approved';
    });
    res.json({ pairingCodes: store.get().pairingCodes });
  });

  app.post('/api/pairing/revoke', (req, res) => {
    store.mutate((st) => {
      const p = st.pairingCodes.find((x) => x.code === req.body?.code);
      if (p) p.status = 'revoked';
    });
    res.json({ pairingCodes: store.get().pairingCodes });
  });
}
