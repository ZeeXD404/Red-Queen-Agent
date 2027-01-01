import fs from 'fs';
import os from 'os';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import type { ChatMessage, ReasoningEffort } from '../src/core/types';
import { extractTextFromInteractionSteps } from '../src/core/securityPolicy';
import {
  inferProviderForModel,
  runAnthropicAgentLoop,
  runOneShotExternalProvider,
  runOpenAiCompatibleAgentLoop,
} from './llmRouter';
import { requestShellApproval } from './sandboxExecutor';
import { store, WORKSPACE_DIR } from './store';
import {
  inspectWorkspaceSitePreview,
  runSafeHttpFetch,
  runSecurityAuditUrl,
  runWorkspaceSecurityScan,
} from './webTools';
import { resolveStrictWorkspacePath } from './workspacePath';

export interface AgentStreamCallbacks {
  onEvent: (method: string, params: Record<string, unknown>) => void;
  abortSignal?: AbortSignal;
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured in server environment. Add your key in Settings > Secrets.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function safeWorkspacePath(relPath: string): string {
  return resolveStrictWorkspacePath(WORKSPACE_DIR, relPath);
}

const AGENT_TOOLS = [
  {
    type: 'function' as const,
    name: 'list_workspace_files',
    description: 'List files and directories inside the Red Queen workspace sandbox.',
    parameters: {
      type: 'object',
      properties: {
        subdir: {
          type: 'string',
          description: 'Optional relative subdirectory inside workspace (e.g. "policies" or "").',
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'read_workspace_file',
    description: 'Read a text or configuration file from the Red Queen workspace sandbox.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative path inside workspace, e.g. README.md' },
      },
      required: ['path'],
    },
  },
  {
    type: 'function' as const,
    name: 'write_workspace_file',
    description: 'Create or update a file inside the Red Queen workspace sandbox.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative path inside workspace, e.g. reports/audit.md' },
        content: { type: 'string', description: 'Full file text content.' },
      },
      required: ['path', 'content'],
    },
  },
  {
    type: 'function' as const,
    name: 'memory_recall',
    description: 'Search Red Queen long-term memory entries by keyword.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search keyword or empty for all recent memories.' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'memory_store',
    description: 'Store a persistent fact, preference, or procedure into Red Queen long-term memory.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        content: { type: 'string' },
        category: {
          type: 'string',
          description: 'One of fact, preference, procedure, context',
        },
      },
      required: ['title', 'content'],
    },
  },
  {
    type: 'function' as const,
    name: 'kanban_list_tasks',
    description: 'List tasks on the active Red Queen Kanban board.',
    parameters: {
      type: 'object',
      properties: {
        column: { type: 'string', description: 'Optional filter: backlog, todo, in_progress, review, done' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'kanban_create_task',
    description: 'Create a new task on the active Kanban board.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        priority: { type: 'string', description: 'low, medium, high, urgent' },
        column: { type: 'string', description: 'backlog, todo, in_progress, review, done' },
      },
      required: ['title'],
    },
  },
  {
    type: 'function' as const,
    name: 'cron_schedule_job',
    description: 'Create a new scheduled Cron automation job.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        schedule: { type: 'string', description: '5-field cron expression like "*/30 * * * *"' },
        prompt: { type: 'string', description: 'Prompt to execute when triggered.' },
      },
      required: ['name', 'schedule', 'prompt'],
    },
  },
  {
    type: 'function' as const,
    name: 'system_inspect',
    description: 'Inspect live gateway CPU, memory, uptime, active skills, and session metrics.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    type: 'function' as const,
    name: 'terminal_exec',
    description:
      'Request execution of a Debian Bash shell command inside the confined Red Queen workspace (supports pipes, g++, python3, node, git, pip/pip3, apt/pkg, etc.). Every execution pauses for explicit operator Approve or Reject confirmation.',
    parameters: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description: 'Bash shell command to propose to the operator, e.g. "ls -la | wc -l" or "pip install requests".',
        },
      },
      required: ['command'],
    },
  },
  {
    type: 'function' as const,
    name: 'run_code',
    description:
      'Request execution of a JavaScript, TypeScript, Python 3, or C++ (g++) code snippet inside the confined workspace. Always pauses for explicit operator Approve or Reject confirmation.',
    parameters: {
      type: 'object',
      properties: {
        language: {
          type: 'string',
          description: 'One of: javascript, typescript, python, cpp',
        },
        code: { type: 'string', description: 'Source code to execute.' },
      },
      required: ['language', 'code'],
    },
  },
  {
    type: 'function' as const,
    name: 'http_fetch',
    description:
      'Perform a real outbound HTTP/HTTPS request against a public URL to inspect status codes, headers, redirects, APIs, or HTML bodies (SSRF-protected: blocks localhost and private IPs).',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Full public http:// or https:// URL to inspect.' },
        method: { type: 'string', description: 'HTTP method (GET, HEAD, POST, OPTIONS, PUT, PATCH, DELETE). Defaults to GET.' },
        headers: { type: 'object', description: 'Optional request headers object.' },
        body: { type: 'string', description: 'Optional request body for POST/PUT/PATCH.' },
      },
      required: ['url'],
    },
  },
  {
    type: 'function' as const,
    name: 'security_audit_url',
    description:
      'Run a defensive, non-destructive HTTP/TLS security audit on an authorized public URL (checks HTTPS, HSTS, CSP, X-Content-Type-Options, clickjacking headers, Referrer-Policy, Permissions-Policy, CORS, cookie flags, and header disclosure).',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Authorized public http:// or https:// URL to audit.' },
      },
      required: ['url'],
    },
  },
  {
    type: 'function' as const,
    name: 'workspace_security_scan',
    description:
      'Run a static defensive security scan across workspace files to detect hardcoded secrets, private keys, dynamic code execution, raw HTML sinks, shell interpolation, disabled TLS verification, and wildcard CORS.',
    parameters: {
      type: 'object',
      properties: {
        subdir: { type: 'string', description: 'Optional relative workspace subfolder or file path to scan.' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'preview_workspace_site',
    description:
      'Verify a built HTML website inside the workspace (checks local CSS/JS/image asset references) and return its sandboxed live preview URL so the operator can open it right inside Chat Preview or Files.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative path to the HTML file or site folder (e.g. "site/index.html" or "site"). Defaults to "index.html".' },
      },
    },
  },
];

export async function executeAgentTool(
  name: string,
  args: Record<string, unknown>,
  sessionId?: string,
  messageId?: string,
  toolCallId?: string,
  onEvent?: (method: string, params: Record<string, unknown>) => void,
): Promise<unknown> {
  const s = store.get();

  switch (name) {
    case 'list_workspace_files': {
      const subdir = typeof args.subdir === 'string' ? args.subdir : '';
      const dir = safeWorkspacePath(subdir);
      if (!fs.existsSync(dir)) return { error: `Directory not found: ${subdir}` };
      const entries = fs.readdirSync(dir, { withFileTypes: true }).map((d) => ({
        name: d.name,
        isDir: d.isDirectory(),
        path: path.posix.join(subdir, d.name),
      }));
      return { root: subdir || '/', entries };
    }
    case 'read_workspace_file': {
      const rel = String(args.path ?? '');
      const full = safeWorkspacePath(rel);
      if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        return { error: `File not found: ${rel}` };
      }
      return { path: rel, content: fs.readFileSync(full, 'utf8') };
    }
    case 'write_workspace_file': {
      const rel = String(args.path ?? '');
      const content = String(args.content ?? '');
      const full = safeWorkspacePath(rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, 'utf8');
      store.appendLog('INFO', 'tool.filesystem', `Wrote workspace file ${rel} (${content.length} bytes)`);
      return { ok: true, path: rel, bytes: Buffer.byteLength(content, 'utf8') };
    }
    case 'memory_recall': {
      const q = String(args.query ?? '').toLowerCase();
      const matches = s.memory.entries.filter(
        (m) =>
          !q ||
          m.title.toLowerCase().includes(q) ||
          m.content.toLowerCase().includes(q) ||
          m.category.toLowerCase().includes(q),
      );
      return { count: matches.length, entries: matches.slice(0, 10) };
    }
    case 'memory_store': {
      const title = String(args.title ?? 'Memory');
      const content = String(args.content ?? '');
      const cat = String(args.category ?? 'fact');
      const validCat = ['fact', 'preference', 'procedure', 'context'].includes(cat)
        ? (cat as 'fact' | 'preference' | 'procedure' | 'context')
        : 'fact';
      const entry = {
        id: `mem_${Date.now()}`,
        profileId: s.activeProfileId,
        category: validCat,
        title,
        content,
        confidence: 0.95,
        sourceSessionId: sessionId,
        updatedAt: Date.now(),
      };
      store.mutate((st) => {
        st.memory.entries.unshift(entry);
        st.memory.nodes.push({ id: entry.id, label: title, group: validCat, weight: 6 });
        st.memory.edges.push({ source: 'n_rq', target: entry.id, relation: 'remembers' });
      });
      return { ok: true, id: entry.id };
    }
    case 'kanban_list_tasks': {
      const col = typeof args.column === 'string' ? args.column : '';
      const tasks = s.kanbanTasks.filter(
        (t) => t.boardSlug === s.activeBoardSlug && (!col || t.column === col),
      );
      return { board: s.activeBoardSlug, tasks };
    }
    case 'kanban_create_task': {
      const title = String(args.title ?? 'Untitled task');
      const description = String(args.description ?? '');
      const priority = ['low', 'medium', 'high', 'urgent'].includes(String(args.priority))
        ? (String(args.priority) as 'low' | 'medium' | 'high' | 'urgent')
        : 'medium';
      const column = ['backlog', 'todo', 'in_progress', 'review', 'done'].includes(String(args.column))
        ? (String(args.column) as 'backlog' | 'todo' | 'in_progress' | 'review' | 'done')
        : 'todo';
      const now = Date.now();
      const task = {
        id: `task_${now}`,
        boardSlug: s.activeBoardSlug,
        title,
        description,
        column,
        priority,
        assignee: 'Red Queen',
        tags: ['agent-created'],
        comments: [],
        workerStatus: 'idle' as const,
        workerLog: [],
        createdAt: now,
        updatedAt: now,
      };
      store.mutate((st) => {
        st.kanbanTasks.unshift(task);
      });
      return { ok: true, task };
    }
    case 'cron_schedule_job': {
      const job = {
        id: `cron_${Date.now()}`,
        profileId: s.activeProfileId,
        name: String(args.name ?? 'Scheduled Job'),
        schedule: String(args.schedule ?? '0 * * * *'),
        prompt: String(args.prompt ?? ''),
        enabled: true,
        notifyOnComplete: true,
        runCount: 0,
      };
      store.mutate((st) => {
        st.cronJobs.unshift(job);
      });
      store.bumpAchievement('ach_cron', 1);
      return { ok: true, job };
    }
    case 'system_inspect': {
      const totalMemMb = Math.round(os.totalmem() / 1024 / 1024);
      const freeMemMb = Math.round(os.freemem() / 1024 / 1024);
      return {
        hostname: os.hostname(),
        platform: os.platform(),
        uptimeSeconds: Math.round(process.uptime()),
        memoryUsedMb: totalMemMb - freeMemMb,
        memoryTotalMb: totalMemMb,
        activeProfile: s.activeProfileId,
        enabledSkills: s.skills.filter((sk) => sk.enabled).map((sk) => sk.name),
        sessionsCount: s.sessions.length,
        kanbanTasksCount: s.kanbanTasks.length,
      };
    }
    case 'terminal_exec': {
      const command = String(args.command ?? '').trim();
      if (!command) return { ok: false, error: 'Empty command' };
      onEvent?.('tool.awaiting_approval', { sessionId, messageId, toolCallId });
      const { waitForDecision } = requestShellApproval({
        kind: 'command',
        command,
        language: 'bash',
        source: 'agent',
        sessionId,
        messageId,
        toolCallId,
        broadcastEvent: onEvent,
      });
      const outcome = await waitForDecision();
      if (outcome.rejected) {
        return {
          ok: false,
          rejected: true,
          error: 'Shell command execution was rejected by the operator.',
          command,
        };
      }
      return {
        ok: outcome.ok,
        exitCode: outcome.record?.exitCode ?? null,
        stdout: outcome.record?.stdout ?? '',
        stderr: outcome.record?.stderr ?? outcome.error ?? '',
        durationMs: outcome.record?.durationMs ?? 0,
        timedOut: outcome.record?.timedOut ?? false,
      };
    }
    case 'run_code': {
      const rawLang = String(args.language ?? 'javascript').toLowerCase();
      const language: 'javascript' | 'typescript' | 'python' | 'cpp' =
        rawLang === 'python' || rawLang === 'py'
          ? 'python'
          : rawLang === 'typescript' || rawLang === 'ts'
            ? 'typescript'
            : rawLang === 'cpp' || rawLang === 'c++'
              ? 'cpp'
              : 'javascript';
      const code = String(args.code ?? '');
      onEvent?.('tool.awaiting_approval', { sessionId, messageId, toolCallId });
      const { waitForDecision } = requestShellApproval({
        kind: 'code',
        command: `[${language}] ${code.split(/\r?\n/).length} line(s)`,
        language,
        code,
        source: 'agent',
        sessionId,
        messageId,
        toolCallId,
        broadcastEvent: onEvent,
      });
      const outcome = await waitForDecision();
      if (outcome.rejected) {
        return {
          ok: false,
          rejected: true,
          language,
          error: 'Code execution was rejected by the operator.',
        };
      }
      return {
        ok: outcome.ok,
        language,
        exitCode: outcome.record?.exitCode ?? null,
        stdout: outcome.record?.stdout ?? '',
        stderr: outcome.record?.stderr ?? outcome.error ?? '',
        durationMs: outcome.record?.durationMs ?? 0,
        timedOut: outcome.record?.timedOut ?? false,
      };
    }
    case 'http_fetch': {
      const url = String(args.url ?? '').trim();
      const method = typeof args.method === 'string' ? args.method : 'GET';
      const headers =
        args.headers && typeof args.headers === 'object' && !Array.isArray(args.headers)
          ? (args.headers as Record<string, string>)
          : undefined;
      const body = typeof args.body === 'string' ? args.body : undefined;
      try {
        return await runSafeHttpFetch({ url, method, headers, body });
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
    case 'security_audit_url': {
      const url = String(args.url ?? '').trim();
      try {
        return await runSecurityAuditUrl(url);
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
    case 'workspace_security_scan': {
      const subdir = typeof args.subdir === 'string' ? args.subdir : '';
      try {
        return runWorkspaceSecurityScan(WORKSPACE_DIR, subdir);
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
    case 'preview_workspace_site': {
      const rel = typeof args.path === 'string' ? args.path : 'index.html';
      try {
        const result = inspectWorkspaceSitePreview(WORKSPACE_DIR, rel);
        if (result.ok && result.previewUrl) {
          onEvent?.('change.event', {
            kind: 'preview.ready',
            entryPath: result.entryPath,
            previewUrl: result.previewUrl,
          });
        }
        return result;
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
    default:
      return { error: `Unknown tool: ${name}` };
  }
}

function buildEnabledTools() {
  const s = store.get();
  const enabledNames = new Set<string>();
  for (const ts of s.toolsets) {
    if (ts.enabled) {
      for (const toolName of ts.tools) enabledNames.add(toolName);
    }
  }
  return AGENT_TOOLS.filter((t) => enabledNames.has(t.name));
}

function mapThinkingLevel(effort: ReasoningEffort, model: string): 'minimal' | 'low' | 'medium' | 'high' | undefined {
  if (model === 'gemini-4-hydrogen' && effort === 'minimal') return 'low';
  if (effort === 'xhigh') return 'high';
  return effort;
}

export function buildSystemInstruction(sessionId: string): string {
  const s = store.get();
  const profile = s.profiles.find((p) => p.id === s.activeProfileId) ?? s.profiles[0];
  const activeSkills = s.skills.filter((sk) => sk.enabled);
  const topMemories = s.memory.entries.slice(0, 6);

  const parts: string[] = [
    profile?.systemPrompt ?? 'You are Red Queen Agent.',
    `Active Profile: ${profile?.displayName ?? 'Red Queen'} (${profile?.personality ?? 'precise'})`,
    `Active Session ID: ${sessionId}`,
    [
      'Autonomous Terminal & Linux Execution Environment:',
      '- You operate inside a live Debian 12 (bookworm) Linux workspace with an embedded Red Queen AI Terminal right inside Chat.',
      '- Available runtimes & package wrappers (non-root user-space): bash, python3, node, npm, g++, gcc, git, curl, pip / pip3 (PyPI user prefix), apt / apt-get / pkg (user-space Debian package unpacker).',
      '- When the user asks you to run checks, install packages, compile/test code, inspect files, or gives you a natural-language task inside the terminal (including prompts prefixed with [Terminal Context] or casual Indonesian/English instructions), act AUTONOMOUSLY by calling `terminal_exec`, `run_code`, and workspace file tools directly instead of merely telling the user what to type.',
      '- Note: Every `terminal_exec` or `run_code` call automatically pauses for explicit operator Approve / Reject confirmation. Propose clean, direct commands and inspect their output before continuing.',
      '- Web Building & Live Preview: When asked to build a website, write clean HTML/CSS/JS files into the workspace (e.g., `site/index.html`) and then call `preview_workspace_site` so missing assets are verified and the live sandboxed preview opens in the Preview dock.',
      '- Authorized Web Inspection & Defensive Security Auditing: Use `http_fetch` to inspect public APIs/pages (SSRF-protected), `security_audit_url` for non-destructive HTTP/TLS/header/cookie/CORS audits on authorized targets, and `workspace_security_scan` for static source & secret audits inside the workspace. Refuse unauthorized attacks or destructive exploitation.',
    ].join('\n'),
  ];
  if (activeSkills.length > 0) {
    parts.push(
      `Enabled Skills:\n${activeSkills.map((sk) => `- ${sk.name}: ${sk.description}`).join('\n')}`,
    );
  }
  if (topMemories.length > 0) {
    parts.push(
      `Long-Term Memory Context:\n${topMemories.map((m) => `- [${m.category}] ${m.title}: ${m.content}`).join('\n')}`,
    );
  }
  return parts.join('\n\n');
}

function buildTranscriptInput(sessionId: string, newUserText: string, attachments?: Array<{ mimeType: string; dataUrl?: string; name: string }>) {
  const history = (store.get().messages[sessionId] ?? [])
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-16);

  const turns: Array<Record<string, unknown>> = [];
  for (const m of history) {
    if (!m.content.trim()) continue;
    if (m.role === 'user') {
      turns.push({ type: 'user_input', content: [{ type: 'text', text: m.content }] });
    } else {
      turns.push({ type: 'model_output', content: [{ type: 'text', text: m.content }] });
    }
  }

  const userBlocks: Array<Record<string, unknown>> = [];
  if (attachments && attachments.length > 0) {
    for (const att of attachments) {
      if (att.dataUrl && att.mimeType.startsWith('image/')) {
        const base64 = att.dataUrl.split(',')[1] ?? '';
        if (base64) {
          userBlocks.push({ type: 'image', mime_type: att.mimeType, data: base64 });
        }
      } else {
        userBlocks.push({ type: 'text', text: `[Attached file: ${att.name} (${att.mimeType})]` });
      }
    }
  }
  userBlocks.push({ type: 'text', text: newUserText });
  turns.push({ type: 'user_input', content: userBlocks });
  return turns;
}

export async function runAgentTurn(
  sessionId: string,
  userPrompt: string,
  callbacks: AgentStreamCallbacks,
  attachments?: Array<{ mimeType: string; dataUrl?: string; name: string }>,
): Promise<ChatMessage> {
  const s = store.get();
  const session = s.sessions.find((x) => x.id === sessionId);
  const model = session?.model || 'gemini-3.5-flash-lite';
  const effort = session?.reasoningEffort || 'minimal';
  const messageId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const assistantMsg: ChatMessage = {
    id: messageId,
    sessionId,
    role: 'assistant',
    content: '',
    thinking: '',
    toolCalls: [],
    model,
    timestamp: Date.now(),
    isStreaming: true,
  };

  store.mutate((st) => {
    st.messages[sessionId] = [...(st.messages[sessionId] ?? []), assistantMsg];
  });

  callbacks.onEvent('message.start', {
    sessionId,
    messageId,
    role: 'assistant',
    model,
    timestamp: assistantMsg.timestamp,
  });

  try {
    const tools = buildEnabledTools();
    const systemInstruction = buildSystemInstruction(sessionId);
    const routed = inferProviderForModel(model);
    let totalToolCalls = 0;

    if (routed.provider === 'google-gemini') {
      const ai = getAiClient();
      const thinkingLevel = mapThinkingLevel(effort, routed.apiModel);

      let currentInput: unknown = buildTranscriptInput(sessionId, userPrompt, attachments);
      let previousInteractionId: string | undefined = undefined;

      for (let stepIdx = 0; stepIdx < 12; stepIdx++) {
        if (callbacks.abortSignal?.aborted) {
          throw new Error('Turn interrupted by user.');
        }

        const stepAbort = new AbortController();
        const stepTimeoutMs = routed.apiModel === 'gemini-3.5-flash-lite' ? 30_000 : 90_000;
        const onUserAbort = () => stepAbort.abort();
        callbacks.abortSignal?.addEventListener('abort', onUserAbort, { once: true });
        const stepTimer = setTimeout(() => stepAbort.abort(), stepTimeoutMs);

        let interactionId = '';
        let stepDeltaText = '';
        let completedFallbackText = '';
        const pendingCalls: Array<{ id: string; name: string; arguments: Record<string, unknown> }> = [];

        try {
          const stream = await ai.interactions.create({
            model: routed.apiModel,
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            input: currentInput as any,
            ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
            system_instruction: systemInstruction,
            ...(tools.length > 0 ? { tools } : {}),
            ...(thinkingLevel ? { generation_config: { thinking_level: thinkingLevel } } : {}),
            stream: true,
          });

          for await (const event of stream) {
            if (callbacks.abortSignal?.aborted) {
              throw new Error('Turn interrupted by user.');
            }
            if (stepAbort.signal.aborted) {
              throw new Error(
                `Model "${routed.apiModel}" timed out after ${Math.round(stepTimeoutMs / 1000)}s. Switch to Gemini 3.5 Flash Lite for fast replies.`,
              );
            }

            if (
              event.event_type === 'interaction.created' ||
              event.event_type === 'interaction.completed'
            ) {
              if (event.interaction?.id) {
                interactionId = event.interaction.id;
              }
              if (event.event_type === 'interaction.completed' && event.interaction?.steps) {
                completedFallbackText = extractTextFromInteractionSteps(event.interaction.steps);
                for (const step of event.interaction.steps) {
                  if (step.type === 'function_call' && step.id && step.name) {
                    if (!pendingCalls.some((c) => c.id === step.id)) {
                      pendingCalls.push({
                        id: step.id,
                        name: step.name,
                        arguments: (step.arguments as Record<string, unknown>) ?? {},
                      });
                    }
                  }
                }
              }
            } else if (event.event_type === 'step.delta' && event.delta) {
              if (event.delta.type === 'text' && event.delta.text) {
                stepDeltaText += event.delta.text;
                assistantMsg.content += event.delta.text;
                callbacks.onEvent('message.token', {
                  sessionId,
                  messageId,
                  token: event.delta.text,
                });
              } else if (event.delta.type === 'thought_summary' && 'content' in event.delta) {
                const c = event.delta.content as { type?: string; text?: string } | undefined;
                if (c?.type === 'text' && c.text) {
                  assistantMsg.thinking = (assistantMsg.thinking ?? '') + c.text;
                  callbacks.onEvent('thinking.delta', {
                    sessionId,
                    messageId,
                    delta: c.text,
                  });
                }
              }
            }
          }
        } finally {
          clearTimeout(stepTimer);
          callbacks.abortSignal?.removeEventListener('abort', onUserAbort);
        }

        // Fallback if upstream returned final model_output text without delta chunks
        if (!stepDeltaText && completedFallbackText) {
          assistantMsg.content += completedFallbackText;
          callbacks.onEvent('message.token', {
            sessionId,
            messageId,
            token: completedFallbackText,
          });
        }

        if (pendingCalls.length === 0) {
          break;
        }

        previousInteractionId = interactionId || previousInteractionId;
        const resultSteps = [];

        for (const call of pendingCalls) {
          totalToolCalls += 1;
          const tStart = Date.now();
          const toolRecord = {
            id: call.id,
            name: call.name,
            args: call.arguments,
            status: 'running' as const,
            startedAt: tStart,
          };
          assistantMsg.toolCalls = [...(assistantMsg.toolCalls ?? []), toolRecord];
          callbacks.onEvent('tool.start', {
            sessionId,
            messageId,
            toolCallId: call.id,
            name: call.name,
            args: call.arguments,
          });

          let output: unknown;
          let status: 'completed' | 'error' = 'completed';
          let errStr: string | undefined;
          try {
            output = await executeAgentTool(call.name, call.arguments, sessionId, messageId, call.id, callbacks.onEvent);
          } catch (err) {
            status = 'error';
            errStr = err instanceof Error ? err.message : String(err);
            output = { error: errStr };
          }

          const durationMs = Date.now() - tStart;
          const resultStr = JSON.stringify(output, null, 2);
          assistantMsg.toolCalls = (assistantMsg.toolCalls ?? []).map((t) =>
            t.id === call.id
              ? { ...t, status, result: resultStr, error: errStr, durationMs, completedAt: Date.now() }
              : t,
          );
          callbacks.onEvent('tool.complete', {
            sessionId,
            messageId,
            toolCallId: call.id,
            status,
            result: resultStr,
            error: errStr,
            durationMs,
          });

          resultSteps.push({
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            result: resultStr,
          });
        }

        currentInput = resultSteps;
      }
    } else if (routed.provider === 'anthropic') {
      const res = await runAnthropicAgentLoop({
        apiModel: routed.apiModel,
        sessionId,
        assistantMsg,
        userPrompt,
        systemInstruction,
        tools,
        attachments,
        executeTool: executeAgentTool,
        onEvent: callbacks.onEvent,
        abortSignal: callbacks.abortSignal,
      });
      totalToolCalls = res.totalToolCalls;
    } else {
      const res = await runOpenAiCompatibleAgentLoop({
        provider: routed.provider,
        apiModel: routed.apiModel,
        sessionId,
        assistantMsg,
        userPrompt,
        systemInstruction,
        tools,
        attachments,
        executeTool: executeAgentTool,
        onEvent: callbacks.onEvent,
        abortSignal: callbacks.abortSignal,
      });
      totalToolCalls = res.totalToolCalls;
    }

    if (!assistantMsg.content.trim() && totalToolCalls === 0) {
      assistantMsg.error = `No text output returned by ${model}. Try switching to gemini-3.5-flash-lite.`;
      assistantMsg.content = `No response returned by \`${model}\`. Please retry or switch to \`gemini-3.5-flash-lite\`.`;
    }

    const estIn = Math.max(20, Math.round((userPrompt.length + 300) / 4));
    const estOut = Math.max(10, Math.round((assistantMsg.content.length + (assistantMsg.thinking?.length ?? 0)) / 4));
    assistantMsg.tokensIn = estIn;
    assistantMsg.tokensOut = estOut;
    assistantMsg.isStreaming = false;

    store.mutate((st) => {
      const list = st.messages[sessionId] ?? [];
      st.messages[sessionId] = list.map((m) => (m.id === messageId ? assistantMsg : m));
      const sess = st.sessions.find((x) => x.id === sessionId);
      if (sess) {
        sess.tokensIn += estIn;
        sess.tokensOut += estOut;
        sess.messageCount = st.messages[sessionId].length;
        sess.updatedAt = Date.now();
        sess.lastPreview = assistantMsg.content.slice(0, 140) || '(tool output)';
      }
    });

    store.recordUsage(model, estIn, estOut, totalToolCalls);
    store.bumpAchievement('ach_first_turn', 1);
    if (totalToolCalls > 0) {
      store.bumpAchievement('ach_toolsmith', totalToolCalls);
    }

    callbacks.onEvent('message.complete', {
      sessionId,
      messageId,
      content: assistantMsg.content,
      tokensIn: estIn,
      tokensOut: estOut,
    });
    callbacks.onEvent('session.usage', {
      sessionId,
      tokensIn: estIn,
      tokensOut: estOut,
    });

    return assistantMsg;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    assistantMsg.isStreaming = false;
    assistantMsg.error = errMsg;
    if (!assistantMsg.content) {
      assistantMsg.content = `Execution failed: ${errMsg}`;
    }
    store.mutate((st) => {
      const list = st.messages[sessionId] ?? [];
      st.messages[sessionId] = list.map((m) => (m.id === messageId ? assistantMsg : m));
    });
    store.appendLog('ERROR', 'agent.turn', errMsg);
    callbacks.onEvent('message.complete', {
      sessionId,
      messageId,
      content: assistantMsg.content,
      error: errMsg,
    });
    return assistantMsg;
  }
}

export async function runOneShotLlm(
  prompt: string,
  systemInstruction = 'You are Red Queen Agent.',
  model = 'gemini-3.5-flash-lite',
): Promise<string> {
  const routed = inferProviderForModel(model);
  if (routed.provider === 'google-gemini') {
    const ai = getAiClient();
    const interaction = await ai.interactions.create({
      model: routed.apiModel,
      input: prompt,
      system_instruction: systemInstruction,
      store: false,
    });
    return interaction.output_text?.trim() ?? '';
  }
  return runOneShotExternalProvider(routed.provider, routed.apiModel, prompt, systemInstruction);
}

export const runOneShotGemini = runOneShotLlm;
