import fs from 'fs';
import path from 'path';
import type {
  AchievementItem,
  AgentProfile,
  AppSettings,
  BotAgent,
  ChatMessage,
  ChatSession,
  ClientCertificate,
  CredentialPoolEntry,
  CronInboxItem,
  CronJob,
  EnvVarItem,
  GatewayConnection,
  HostedRoom,
  KanbanBoard,
  KanbanTask,
  LifecycleHook,
  McpServerItem,
  MemoryState,
  MessagingChannel,
  ModelOption,
  OAuthProviderItem,
  PendingShellApproval,
  PetInfo,
  PluginItem,
  ProjectItem,
  SandboxExecRecord,
  SkillItem,
  SubagentRun,
  SystemCheckpoint,
  SystemLogEntry,
  ThemeConfig,
  ToolsetItem,
  UsageSnapshot,
  VaultEntry,
  WebhookConfig,
} from '../src/core/types';

export const DATA_DIR = path.resolve(process.cwd(), '.redqueen-data');
export const WORKSPACE_DIR = path.join(DATA_DIR, 'workspace');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

export interface RedQueenState {
  profiles: AgentProfile[];
  activeProfileId: string;
  connections: GatewayConnection[];
  activeConnectionId: string;
  certificates: ClientCertificate[];
  sessions: ChatSession[];
  messages: Record<string, ChatMessage[]>;
  inbox: CronInboxItem[];
  projects: ProjectItem[];
  bots: BotAgent[];
  rooms: HostedRoom[];
  cronJobs: CronJob[];
  webhooks: WebhookConfig[];
  kanbanBoards: KanbanBoard[];
  activeBoardSlug: string;
  kanbanTasks: KanbanTask[];
  skills: SkillItem[];
  toolsets: ToolsetItem[];
  plugins: PluginItem[];
  mcpServers: McpServerItem[];
  memory: MemoryState;
  models: ModelOption[];
  auxTasks: {
    summarization: string;
    compression: string;
    titleGeneration: string;
    vision: string;
  };
  channels: MessagingChannel[];
  oauthProviders: OAuthProviderItem[];
  credentialPool: CredentialPoolEntry[];
  envVars: EnvVarItem[];
  logs: SystemLogEntry[];
  subagents: SubagentRun[];
  checkpoints: SystemCheckpoint[];
  hooks: LifecycleHook[];
  achievements: AchievementItem[];
  pets: PetInfo[];
  activePetSlug: string;
  theme: ThemeConfig;
  settings: AppSettings;
  usage: UsageSnapshot;
  vault: VaultEntry[];
  pairingCodes: Array<{ code: string; deviceName: string; status: 'pending' | 'approved' | 'revoked'; createdAt: number }>;
  delegationPaused: boolean;
  terminalHistory: SandboxExecRecord[];
  sandboxCwd: string;
  pendingShellApprovals: PendingShellApproval[];
  gatewayConfigRaw: Record<string, unknown>;
}

function ensureDirectories(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(WORKSPACE_DIR)) {
    fs.mkdirSync(WORKSPACE_DIR, { recursive: true });
    fs.mkdirSync(path.join(WORKSPACE_DIR, 'policies'), { recursive: true });
    fs.mkdirSync(path.join(WORKSPACE_DIR, 'reports'), { recursive: true });
    fs.writeFileSync(
      path.join(WORKSPACE_DIR, 'README.md'),
      `# Red Queen Agent Workspace\n\nPrimary operational directory for autonomous tool execution, telemetry snapshots, and project artifacts.\n`,
      'utf8',
    );
    fs.writeFileSync(
      path.join(WORKSPACE_DIR, 'agent-manifest.json'),
      JSON.stringify(
        {
          agent: 'Red Queen Agent',
          protocol: 'hermes-gateway-v2',
          capabilities: ['chat', 'tools', 'kanban', 'cron', 'memory', 'petdex', 'rooms'],
          defaultModel: 'gemini-3.5-flash-lite',
        },
        null,
        2,
      ),
      'utf8',
    );
    fs.writeFileSync(
      path.join(WORKSPACE_DIR, 'policies', 'guardrails.yaml'),
      `version: 1\nstrict_workspace_sandbox: true\nrequire_approval_for_destructive_ops: true\nlog_all_tool_invocations: true\n`,
      'utf8',
    );
  }
}

function createInitialState(): RedQueenState {
  const now = Date.now();
  const initialSessionId = 'sess_redqueen_core';
  const today = new Date(now).toISOString().slice(0, 10);

  return {
    profiles: [
      {
        id: 'red-queen',
        name: 'red-queen',
        displayName: 'Red Queen',
        description: 'Primary autonomous operations and reverse-engineering sovereign agent.',
        avatar: '/src/assets/images/red_queen_emblem_1798802128464.jpg',
        model: 'gemini-3.5-flash-lite',
        provider: 'google-gemini',
        reasoningEffort: 'minimal',
        systemPrompt:
          'You are Red Queen, a disciplined, mathematically precise autonomous AI systems engineer and research agent. You use tools proactively when inspecting workspace files, memory, Kanban tasks, or cron jobs, and give clear, honest, verifiable answers.',
        personality: 'Analytical, direct, rigorous, zero-fluff',
        locked: false,
        createdAt: now - 86400000 * 5,
        isDefault: true,
      },
      {
        id: 'sentinel-sec',
        name: 'sentinel-sec',
        displayName: 'Sentinel Auditor',
        description: 'Security auditing, static analysis, and protocol verification profile.',
        avatar: '/src/assets/images/bot_sentinel_avatar_1798802128362.jpg',
        model: 'gemini-4-hydrogen',
        provider: 'google-gemini',
        reasoningEffort: 'high',
        systemPrompt:
          'You are Sentinel Auditor, focused on threat modeling, cryptographic invariants, API contract verification, and security posture analysis.',
        personality: 'Vigilant, adversarial-minded, methodical',
        locked: false,
        createdAt: now - 86400000 * 2,
      },
    ],
    activeProfileId: 'red-queen',
    connections: [
      {
        id: 'conn_embedded',
        name: 'Red Queen Local Gateway',
        url: typeof process !== 'undefined' && process.env.APP_URL ? process.env.APP_URL : 'http://localhost:3000',
        kind: 'embedded',
        authMode: 'local',
        tlsVerify: true,
        lastConnectedAt: now,
      },
    ],
    activeConnectionId: 'conn_embedded',
    certificates: [
      {
        id: 'cert_rq_root',
        alias: 'redqueen-gateway-ca',
        subject: 'CN=Red Queen Local Gateway',
        issuer: 'CN=Red Queen Internal Authority',
        expiresAt: '2028-12-31',
        fingerprint: 'SHA256:9F:4A:18:C2:77:B1:0E:44:89:AA:31:5D',
      },
    ],
    sessions: [
      {
        id: initialSessionId,
        profileId: 'red-queen',
        projectId: 'proj_core',
        title: 'Red Queen Command Center',
        model: 'gemini-3.5-flash-lite',
        provider: 'google-gemini',
        reasoningEffort: 'minimal',
        createdAt: now - 3600000,
        updatedAt: now - 60000,
        archived: false,
        pinned: true,
        tokensIn: 420,
        tokensOut: 185,
        messageCount: 2,
        lastPreview: 'Gateway initialized. Workspace sandbox, WebSocket JSON-RPC 2.0, and tools online.',
      },
    ],
    messages: {
      [initialSessionId]: [
        {
          id: 'msg_init_sys',
          sessionId: initialSessionId,
          role: 'system',
          content:
            'Red Queen Gateway online. Full WebSocket JSON-RPC 2.0 streaming, workspace tools, Kanban workers, Cron scheduler, Memory graph, and Petdex companion are active.',
          timestamp: now - 3600000,
        },
        {
          id: 'msg_init_asst',
          sessionId: initialSessionId,
          role: 'assistant',
          content:
            'Red Queen Agent is active and connected to the gateway.\n\nYou can run real prompts, inspect workspace files (`list_workspace_files`), store persistent facts in Memory, dispatch Kanban tasks to autonomous workers, or use slash commands like `/help`, `/status`, `/model`, `/branch`, `/btw`, and `/pet`.',
          model: 'gemini-3.5-flash-lite',
          tokensIn: 140,
          tokensOut: 85,
          timestamp: now - 3590000,
        },
      ],
    },
    inbox: [
      {
        id: 'inbox_1',
        jobId: 'cron_health',
        jobName: 'Gateway Telemetry Digest',
        profileId: 'red-queen',
        status: 'info',
        summary: 'Scheduled diagnostic completed with zero anomalous events.',
        output: 'CPU nominal, workspace sandbox verified, 3 MCP toolsets reachable.',
        timestamp: now - 1800000,
        read: false,
      },
    ],
    projects: [
      {
        id: 'proj_core',
        profileId: 'red-queen',
        name: 'Red Queen Core',
        description: 'Primary autonomous agent runtime, tools, and workspace sandbox.',
        primaryPath: WORKSPACE_DIR,
        folders: [WORKSPACE_DIR, path.join(WORKSPACE_DIR, 'policies'), path.join(WORKSPACE_DIR, 'reports')],
        assignedAgents: ['red-queen', 'sentinel-sec'],
        archived: false,
        createdAt: now - 86400000 * 4,
        updatedAt: now - 3600000,
      },
    ],
    bots: [
      {
        id: 'bot_rq',
        name: 'Red Queen',
        handle: '@redqueen',
        role: 'Lead Sovereign Orchestrator',
        avatar: '/src/assets/images/red_queen_emblem_1798802128464.jpg',
        model: 'gemini-3.5-flash-lite',
        systemPrompt: 'Coordinate multi-agent tasks, synthesize findings, and enforce architectural rigor.',
        active: true,
        petSlug: 'crimson-kit',
      },
      {
        id: 'bot_sentinel',
        name: 'Sentinel Prime',
        handle: '@sentinel',
        role: 'Security & Protocol Verifier',
        avatar: '/src/assets/images/bot_sentinel_avatar_1798802128362.jpg',
        model: 'gemini-4-hydrogen',
        systemPrompt: 'Audit proposals for security risks, edge cases, race conditions, and invariant violations.',
        active: true,
      },
      {
        id: 'bot_architect',
        name: 'Systems Architect',
        handle: '@architect',
        role: 'Infrastructure & Performance Engineer',
        avatar: '/src/assets/images/bot_architect_avatar_1798802128324.jpg',
        model: 'gemini-3.5-flash-lite',
        systemPrompt: 'Design scalable data structures, concurrency models, and clean API contracts.',
        active: true,
      },
    ],
    rooms: [
      {
        id: 'room_war_alpha',
        name: 'War Room Alpha',
        topic: 'Multi-agent architecture & security review channel',
        workspacePath: WORKSPACE_DIR,
        memberBotIds: ['bot_rq', 'bot_sentinel', 'bot_architect'],
        status: 'idle',
        messages: [
          {
            id: 'rm_1',
            roomId: 'room_war_alpha',
            senderId: 'bot_rq',
            senderName: 'Red Queen',
            senderKind: 'bot',
            avatar: '/src/assets/images/red_queen_emblem_1798802128464.jpg',
            content: 'Hosted Room online. Send a directive to run sequential multi-agent deliberation across Red Queen, Sentinel Prime, and Systems Architect.',
            timestamp: now - 7200000,
          },
        ],
        createdAt: now - 7200000,
        updatedAt: now - 7200000,
      },
    ],
    cronJobs: [
      {
        id: 'cron_health',
        profileId: 'red-queen',
        name: 'Gateway Telemetry Digest',
        schedule: '*/30 * * * *',
        prompt: 'Inspect the workspace files and summarize current agent readiness and memory state in 3 concise bullet points.',
        enabled: true,
        notifyOnComplete: true,
        lastRunAt: now - 1800000,
        lastStatus: 'success',
        lastOutput: 'Workspace sandbox healthy. 3 active policies verified.',
        runCount: 4,
      },
      {
        id: 'cron_memory_prune',
        profileId: 'red-queen',
        name: 'Daily Knowledge Consolidation',
        schedule: '0 9 * * *',
        prompt: 'Review recent memory entries and propose one optimization for active Kanban tasks.',
        enabled: false,
        notifyOnComplete: true,
        runCount: 1,
      },
    ],
    webhooks: [
      {
        id: 'wh_ci_events',
        name: 'Repository Event Hook',
        url: 'https://example.internal/hooks/redqueen',
        events: ['turn.complete', 'cron.complete', 'kanban.done'],
        secret: 'rq_wh_sec_9a8f4c12d3e07b11',
        enabled: false,
        deliveryCount: 0,
      },
    ],
    kanbanBoards: [
      {
        slug: 'core-ops',
        name: 'Red Queen Operations',
        description: 'Primary autonomous execution and engineering pipeline.',
        projectId: 'proj_core',
        orchestrationMode: 'assisted',
        wipLimitInProgress: 3,
      },
    ],
    activeBoardSlug: 'core-ops',
    kanbanTasks: [
      {
        id: 'task_101',
        boardSlug: 'core-ops',
        title: 'Audit workspace guardrails policy',
        description: 'Inspect policies/guardrails.yaml and verify sandbox constraints are documented.',
        column: 'todo',
        priority: 'high',
        assignee: 'Red Queen',
        tags: ['security', 'policy'],
        estimateHours: 2,
        comments: [
          {
            id: 'c_1',
            author: 'Red Queen',
            content: 'Ready for autonomous worker dispatch.',
            timestamp: now - 3000000,
          },
        ],
        workerStatus: 'idle',
        workerLog: [],
        createdAt: now - 5000000,
        updatedAt: now - 3000000,
      },
      {
        id: 'task_102',
        boardSlug: 'core-ops',
        title: 'Verify WebSocket JSON-RPC 2.0 heartbeat',
        description: 'Confirm ping/pong latency and automatic profile-scoped param injection.',
        column: 'in_progress',
        priority: 'medium',
        assignee: 'Systems Architect',
        tags: ['gateway', 'ws'],
        estimateHours: 1,
        comments: [],
        workerStatus: 'idle',
        workerLog: [],
        createdAt: now - 4000000,
        updatedAt: now - 2000000,
      },
      {
        id: 'task_103',
        boardSlug: 'core-ops',
        title: 'Port all 7 Hermes Theme presets',
        description: 'Garnet, Default Slate, Monochrome, Gruvbox, Catppuccin, AMOLED, and Nord.',
        column: 'done',
        priority: 'medium',
        assignee: 'Red Queen',
        tags: ['ui', 'themes'],
        estimateHours: 3,
        comments: [],
        workerStatus: 'completed',
        workerLog: ['Completed contrast verification for all 7 theme presets.'],
        createdAt: now - 8000000,
        updatedAt: now - 1000000,
      },
    ],
    skills: [
      {
        id: 'skill_reverse_eng',
        name: 'binary-protocol-re',
        description: 'Reverse-engineers API schemas, RPC contracts, and state machines from source trees.',
        category: 'Engineering',
        enabled: true,
        installed: true,
        source: 'builtin',
        version: '2.4.0',
        scanStatus: 'verified',
        author: 'Red Queen Core',
        content: '# binary-protocol-re\n\nExtract exact REST routes, JSON-RPC methods, and data invariants before proposing implementations.',
      },
      {
        id: 'skill_sec_audit',
        name: 'security-audit',
        description: 'Checks authentication boundaries, secret handling, and input sanitization.',
        category: 'Security',
        enabled: true,
        installed: true,
        source: 'builtin',
        version: '1.9.1',
        scanStatus: 'verified',
        author: 'Sentinel Lab',
        content: '# security-audit\n\nVerify server-side secret isolation, path traversal guards, and role checks.',
      },
      {
        id: 'skill_kanban_exec',
        name: 'autonomous-kanban-worker',
        description: 'Breaks down Kanban cards into actionable execution steps and logs verification results.',
        category: 'Automation',
        enabled: true,
        installed: true,
        source: 'builtin',
        version: '1.3.0',
        scanStatus: 'clean',
        author: 'Red Queen Core',
        content: '# autonomous-kanban-worker\n\nRead task acceptance criteria, inspect workspace, execute steps, and post completion summary.',
      },
      {
        id: 'skill_hub_math',
        name: 'formal-math-proof',
        description: 'Hub skill for rigorous symbolic derivations and numerical stability proofs.',
        category: 'Research',
        enabled: false,
        installed: false,
        source: 'hub',
        version: '3.0.2',
        scanStatus: 'verified',
        author: 'Nous Hub',
        content: '# formal-math-proof\n\nVerify inequalities, convergence bounds, and dimensional consistency.',
      },
    ],
    toolsets: [
      {
        name: 'filesystem',
        label: 'Workspace Filesystem',
        description: 'Sandboxed read, write, list, and directory inspection inside .redqueen-data/workspace.',
        enabled: true,
        tools: ['read_workspace_file', 'write_workspace_file', 'list_workspace_files'],
        backend: 'local-sandbox',
        config: { root: WORKSPACE_DIR, maxFileSizeKb: '512' },
      },
      {
        name: 'memory',
        label: 'Long-Term Memory',
        description: 'Persistent structured memory recall and curator graph storage.',
        enabled: true,
        tools: ['memory_recall', 'memory_store'],
        config: { provider: 'redqueen-graph', autoCurate: 'true' },
      },
      {
        name: 'kanban',
        label: 'Kanban Orchestration',
        description: 'Inspect and create Kanban board tasks directly from chat turns.',
        enabled: true,
        tools: ['kanban_list_tasks', 'kanban_create_task'],
        config: { defaultBoard: 'core-ops' },
      },
      {
        name: 'cron',
        label: 'Cron Scheduler',
        description: 'Schedule recurring autonomous prompts and inspect job status.',
        enabled: true,
        tools: ['cron_schedule_job'],
        config: { timezone: 'UTC' },
      },
      {
        name: 'system',
        label: 'System Diagnostics',
        description: 'Live CPU, RAM, uptime, and gateway state inspection.',
        enabled: true,
        tools: ['system_inspect'],
        backend: 'node-os',
        config: { telemetryMode: 'live' },
      },
      {
        name: 'terminal',
        label: 'Execution Sandbox',
        description: 'Confined command execution and Node/Python code runner inside .redqueen-data/workspace.',
        enabled: true,
        tools: ['terminal_exec', 'run_code'],
        backend: 'confined-spawn',
        config: { root: WORKSPACE_DIR, timeoutMs: '15000', maxOutputBytes: '65536' },
      },
      {
        name: 'web_security',
        label: 'Web, Preview & Security Audit',
        description: 'SSRF-safe HTTP inspection, defensive header/cookie/CORS auditing, static workspace scanning, and sandboxed website preview.',
        enabled: true,
        tools: ['http_fetch', 'security_audit_url', 'workspace_security_scan', 'preview_workspace_site'],
        backend: 'redqueen-webtools',
        config: { ssrfProtection: 'strict', maxRedirects: '5' },
      },
    ],
    plugins: [
      {
        id: 'plugin_kanban',
        name: 'red-queen-kanban',
        description: 'Multi-board Kanban task tracking with autonomous Gemini worker dispatch.',
        version: '2.1.0',
        enabled: true,
        installed: true,
        kind: 'dashboard_surface',
        author: 'Red Queen Core',
        config: { autoAssign: 'true', maxConcurrentWorkers: '2' },
      },
      {
        id: 'plugin_memory_graph',
        name: 'memory-curator-graph',
        description: 'Semantic entity-relation graph and automatic memory curator.',
        version: '1.6.4',
        enabled: true,
        installed: true,
        kind: 'memory_provider',
        author: 'Red Queen Core',
        config: { decayHalfLifeDays: '30', minConfidence: '0.65' },
      },
      {
        id: 'plugin_petdex',
        name: 'petdex-companion',
        description: 'Animated pixel-art sprite companion synced with gateway thinking & tool events.',
        version: '1.2.0',
        enabled: true,
        installed: true,
        kind: 'extension',
        author: 'Hy4ri / Red Queen',
        config: { defaultScale: '1.0', enableRoam: 'true' },
      },
    ],
    mcpServers: [
      {
        id: 'mcp_fs',
        name: 'workspace-fs-mcp',
        transport: 'stdio',
        commandOrUrl: 'npx @modelcontextprotocol/server-filesystem .redqueen-data/workspace',
        enabled: true,
        status: 'connected',
        toolCount: 3,
        tools: ['read_workspace_file', 'write_workspace_file', 'list_workspace_files'],
      },
      {
        id: 'mcp_memory',
        name: 'knowledge-graph-mcp',
        transport: 'http',
        commandOrUrl: 'http://localhost:3000/api/memory',
        enabled: true,
        status: 'connected',
        toolCount: 2,
        tools: ['memory_recall', 'memory_store'],
      },
    ],
    memory: {
      entries: [
        {
          id: 'mem_1',
          profileId: 'red-queen',
          category: 'context',
          title: 'Architecture Origin',
          content: 'Red Queen Agent is reverse-engineered from Hy4ri/hermes-mobile with full REST + JSON-RPC 2.0 WebSocket parity.',
          confidence: 0.99,
          updatedAt: now - 3600000,
        },
        {
          id: 'mem_2',
          profileId: 'red-queen',
          category: 'preference',
          title: 'Engineering Standard',
          content: 'No simplified stubs or fake heuristic AI templates; all operations run through real Gemini Interactions API & persisted state.',
          confidence: 0.98,
          updatedAt: now - 1800000,
        },
      ],
      curatorPaused: false,
      lastCuratorRunAt: now - 1800000,
      provider: 'memory-curator-graph',
      nodes: [
        { id: 'n_rq', label: 'Red Queen Agent', group: 'Core', weight: 10 },
        { id: 'n_ws', label: 'JSON-RPC 2.0 WS', group: 'Protocol', weight: 8 },
        { id: 'n_rest', label: 'Hermes REST API', group: 'Protocol', weight: 8 },
        { id: 'n_gemini', label: 'Gemini Interactions', group: 'Model', weight: 9 },
        { id: 'n_kanban', label: 'Kanban Workers', group: 'Automation', weight: 7 },
        { id: 'n_pet', label: 'Petdex Companion', group: 'UX', weight: 6 },
      ],
      edges: [
        { source: 'n_rq', target: 'n_ws', relation: 'streams_via' },
        { source: 'n_rq', target: 'n_rest', relation: 'manages_via' },
        { source: 'n_rq', target: 'n_gemini', relation: 'reasons_with' },
        { source: 'n_rq', target: 'n_kanban', relation: 'dispatches' },
        { source: 'n_rq', target: 'n_pet', relation: 'syncs_mood' },
      ],
    },
    models: [
      {
        id: 'gemini-3.5-flash-lite',
        label: 'Gemini 3.5 Flash Lite',
        provider: 'google-gemini',
        contextWindow: 1048576,
        supportsReasoning: true,
        tier: 'fast',
        description: 'Fast default model (~0.5–1s reply). Best for everyday chat, tools, and terminal tasks.',
      },
      {
        id: 'gemini-helium',
        label: 'Gemini Helium (Slow · Deep)',
        provider: 'google-gemini',
        contextWindow: 1048576,
        supportsReasoning: true,
        tier: 'balanced',
        description: 'Heavy reasoning model (~35–65s per reply). Use only when deep deliberation is needed.',
      },
      {
        id: 'gemini-4-hydrogen',
        label: 'Gemini 4 Hydrogen',
        provider: 'google-gemini',
        contextWindow: 1048576,
        supportsReasoning: true,
        tier: 'deep',
        description: 'High-depth analytical reasoning model for systems architecture & code synthesis.',
      },
      {
        id: 'groq/openai/gpt-oss-120b',
        label: 'Groq · GPT-OSS 120B (Free)',
        provider: 'groq',
        contextWindow: 131072,
        supportsReasoning: true,
        tier: 'deep',
        description: 'Active flagship open-weight reasoning model on Groq LPU (free/dev tier).',
      },
      {
        id: 'groq/openai/gpt-oss-20b',
        label: 'Groq · GPT-OSS 20B (Free)',
        provider: 'groq',
        contextWindow: 131072,
        supportsReasoning: true,
        tier: 'fast',
        description: 'Fast lightweight open-weight model on Groq LPU (free/dev tier).',
      },
      {
        id: 'groq/qwen/qwen3.8-27b',
        label: 'Groq · Qwen 3.8 27B (Free)',
        provider: 'groq',
        contextWindow: 131072,
        supportsReasoning: true,
        tier: 'balanced',
        description: 'Active Qwen 3.8 27B multimodal & reasoning model on Groq LPU.',
      },
      {
        id: 'openrouter/free',
        label: 'OpenRouter · Free Router (Auto)',
        provider: 'openrouter',
        contextWindow: 200000,
        supportsReasoning: true,
        tier: 'balanced',
        description: 'Auto-routes to an active $0 free model supporting tools & your request.',
      },
      {
        id: 'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free',
        label: 'OpenRouter · Nemotron 3 Ultra (Free)',
        provider: 'openrouter',
        contextWindow: 1000000,
        supportsReasoning: true,
        tier: 'deep',
        description: 'Live $0 free NVIDIA Nemotron 3 Ultra 550B (1M ctx).',
      },
      {
        id: 'openrouter/nvidia/nemotron-3.5-lightning:free',
        label: 'OpenRouter · Nemotron 3.5 Lightning (Free)',
        provider: 'openrouter',
        contextWindow: 1000000,
        supportsReasoning: true,
        tier: 'fast',
        description: 'Fast live $0 free NVIDIA Nemotron 3.5 Lightning (1M ctx).',
      },
      {
        id: 'openrouter/nvidia/nemotron-3.5-super-vl:free',
        label: 'OpenRouter · Nemotron 3.5 Super VL (Free)',
        provider: 'openrouter',
        contextWindow: 1000000,
        supportsReasoning: true,
        tier: 'balanced',
        description: 'Live $0 free vision & text model (1M ctx).',
      },
      {
        id: 'openrouter/z-ai/glm-5.3:free',
        label: 'OpenRouter · GLM 5.3 (Free)',
        provider: 'openrouter',
        contextWindow: 1048576,
        supportsReasoning: true,
        tier: 'deep',
        description: 'Live $0 free Z.ai GLM 5.3 general & tool model (1M ctx).',
      },
      {
        id: 'openrouter/google/gemma-4-31b-it:free',
        label: 'OpenRouter · Gemma 4 31B (Free)',
        provider: 'openrouter',
        contextWindow: 262144,
        supportsReasoning: false,
        tier: 'balanced',
        description: 'Live $0 free Google Gemma 4 31B Instruct (262K ctx).',
      },
      {
        id: 'openrouter/google/gemma-4-26b-a4b-it:free',
        label: 'OpenRouter · Gemma 4 26B A4B (Free)',
        provider: 'openrouter',
        contextWindow: 262144,
        supportsReasoning: false,
        tier: 'fast',
        description: 'Live $0 free Google Gemma 4 26B MoE (262K ctx).',
      },
      {
        id: 'openrouter/scaledown/toolcall:free',
        label: 'OpenRouter · ScaleDown Toolcall (Free)',
        provider: 'openrouter',
        contextWindow: 1000000,
        supportsReasoning: false,
        tier: 'fast',
        description: 'Live $0 free tool-calling model (1M ctx).',
      },
      {
        id: 'openrouter/liquid/lfm-3-1.7b:free',
        label: 'OpenRouter · Liquid LFM3 1.7B (Free)',
        provider: 'openrouter',
        contextWindow: 262144,
        supportsReasoning: false,
        tier: 'fast',
        description: 'Ultra-fast live $0 free Liquid LFM3 1.7B (262K ctx).',
      },
      {
        id: 'grok-4.7',
        label: 'xAI · Grok 4.7',
        provider: 'xai-grok',
        contextWindow: 500000,
        supportsReasoning: true,
        tier: 'deep',
        description: 'Current flagship xAI Grok 4.7 model (500K ctx).',
      },
      {
        id: 'grok-4.6',
        label: 'xAI · Grok 4.6',
        provider: 'xai-grok',
        contextWindow: 500000,
        supportsReasoning: true,
        tier: 'balanced',
        description: 'xAI Grok 4.6 STEM & coding model (500K ctx).',
      },
      {
        id: 'grok-420-reasoning',
        label: 'xAI · Grok 4.20 Reasoning',
        provider: 'xai-grok',
        contextWindow: 256000,
        supportsReasoning: true,
        tier: 'deep',
        description: 'xAI deep multi-agent reasoning model (256K ctx).',
      },
      {
        id: 'claude-sonnet-5-6',
        label: 'Anthropic · Claude Sonnet 5.6',
        provider: 'anthropic',
        contextWindow: 200000,
        supportsReasoning: true,
        tier: 'balanced',
        description: 'Current Anthropic Claude Sonnet 5.6 for coding & tool use.',
      },
      {
        id: 'claude-opus-5-6',
        label: 'Anthropic · Claude Opus 5.6',
        provider: 'anthropic',
        contextWindow: 200000,
        supportsReasoning: true,
        tier: 'deep',
        description: 'Current flagship Anthropic Claude Opus 5.6 reasoning model.',
      },
      {
        id: 'claude-haiku-5-5',
        label: 'Anthropic · Claude Haiku 5.5',
        provider: 'anthropic',
        contextWindow: 200000,
        supportsReasoning: false,
        tier: 'fast',
        description: 'Fast cost-effective Anthropic Claude Haiku 5.5.',
      },
      {
        id: 'gpt-6.2-sol',
        label: 'OpenAI · GPT-6.2 Sol',
        provider: 'openai',
        contextWindow: 1050000,
        supportsReasoning: true,
        tier: 'balanced',
        description: 'Current OpenAI GPT-6.2 Sol balanced workhorse model.',
      },
      {
        id: 'gpt-6.2-astra',
        label: 'OpenAI · GPT-6.2 Astra',
        provider: 'openai',
        contextWindow: 1050000,
        supportsReasoning: true,
        tier: 'deep',
        description: 'Current flagship OpenAI GPT-6.2 Astra reasoning model.',
      },
      {
        id: 'gpt-6-luna',
        label: 'OpenAI · GPT-6 Luna',
        provider: 'openai',
        contextWindow: 1050000,
        supportsReasoning: false,
        tier: 'fast',
        description: 'Lightweight fast OpenAI GPT-6 Luna model.',
      },
    ],
    auxTasks: {
      summarization: 'gemini-3.5-flash-lite',
      compression: 'gemini-3.5-flash-lite',
      titleGeneration: 'gemini-3.5-flash-lite',
      vision: 'gemini-helium',
    },
    channels: [
      {
        id: 'ch_web',
        platform: 'telegram',
        label: 'Telegram Bot Bridge',
        enabled: false,
        status: 'unconfigured',
        config: { botUsername: '', allowedChatIds: '' },
      },
      {
        id: 'ch_discord',
        platform: 'discord',
        label: 'Discord Gateway',
        enabled: false,
        status: 'unconfigured',
        config: { guildId: '', channelId: '' },
      },
      {
        id: 'ch_slack',
        platform: 'slack',
        label: 'Slack Socket Mode',
        enabled: false,
        status: 'unconfigured',
        config: { workspace: '', botChannel: '' },
      },
      {
        id: 'ch_matrix',
        platform: 'matrix',
        label: 'Matrix Homeserver',
        enabled: false,
        status: 'unconfigured',
        config: { homeserver: '', roomId: '' },
      },
    ],
    oauthProviders: [
      {
        id: 'google-gemini',
        name: 'Google Gemini Gateway Key',
        connected: Boolean(process.env.GEMINI_API_KEY),
        accountEmail: 'server-env (GEMINI_API_KEY)',
        scopes: ['interactions.create', 'tools.execute'],
      },
      {
        id: 'github-oauth',
        name: 'GitHub Repository Bridge',
        connected: false,
        scopes: ['repo:read', 'workflow'],
      },
    ],
    credentialPool: [
      {
        id: 'cred_gemini_env',
        provider: 'google-gemini',
        label: 'Server Environment Key',
        maskedKey: process.env.GEMINI_API_KEY ? '••••••••••••ENV' : 'Not Configured',
        healthy: Boolean(process.env.GEMINI_API_KEY),
        usageCount: 0,
      },
    ],
    envVars: [
      {
        key: 'REDQUEEN_WORKSPACE',
        maskedValue: '••••••••/workspace',
        rawValue: WORKSPACE_DIR,
        scope: 'global',
        updatedAt: now,
      },
      {
        key: 'REDQUEEN_GATEWAY_PORT',
        maskedValue: '3000',
        rawValue: '3000',
        scope: 'global',
        updatedAt: now,
      },
    ],
    logs: [
      {
        id: 'log_boot',
        timestamp: now,
        level: 'INFO',
        source: 'gateway.boot',
        message: 'Red Queen Gateway initialized with REST + JSON-RPC 2.0 WebSocket engine.',
      },
    ],
    subagents: [],
    checkpoints: [
      {
        id: 'ckpt_initial',
        sessionId: initialSessionId,
        label: 'Initial clean workspace snapshot',
        fileCount: 3,
        createdAt: now - 3600000,
      },
    ],
    hooks: [
      {
        id: 'hook_audit_log',
        name: 'Tool Invocation Logger',
        event: 'post_tool',
        command: 'internal:log_tool_trace',
        enabled: true,
      },
    ],
    achievements: [
      {
        id: 'ach_first_turn',
        name: 'Sovereign Awakening',
        description: 'Complete your first live streamed turn with Red Queen Agent.',
        category: 'Converse',
        state: 'in_progress',
        progress: 0,
        target: 1,
        icon: 'crown',
      },
      {
        id: 'ach_toolsmith',
        name: 'Precision Toolsmith',
        description: 'Execute 5 real workspace or memory tool calls via Gemini.',
        category: 'Configure',
        state: 'in_progress',
        progress: 0,
        target: 5,
        icon: 'wrench',
      },
      {
        id: 'ach_kanban',
        name: 'Autonomous Dispatcher',
        description: 'Dispatch a Kanban card to an autonomous Red Queen worker.',
        category: 'Automate',
        state: 'in_progress',
        progress: 0,
        target: 1,
        icon: 'kanban',
      },
      {
        id: 'ach_cron',
        name: 'Chronos Architect',
        description: 'Execute or create a scheduled Cron job.',
        category: 'Automate',
        state: 'in_progress',
        progress: 0,
        target: 1,
        icon: 'clock',
      },
      {
        id: 'ach_rooms',
        name: 'War Room Commander',
        description: 'Host a multi-bot deliberation inside Hosted Rooms.',
        category: 'Converse',
        state: 'in_progress',
        progress: 0,
        target: 1,
        icon: 'users',
      },
      {
        id: 'ach_pet',
        name: 'Petdex Keeper',
        description: 'Hatch or customize a Petdex companion.',
        category: 'System',
        state: 'unlocked',
        progress: 1,
        target: 1,
        unlockedAt: now,
        icon: 'sparkles',
      },
    ],
    pets: [
      {
        slug: 'crimson-kit',
        name: 'Crimson Kit',
        species: 'Cybernetic Fox',
        enabled: true,
        scale: 1.0,
        roamEnabled: true,
        bubblesEnabled: true,
        primaryColor: '#DC2626',
        accentColor: '#FFB4AB',
        eyeColor: '#F59E0B',
        mood: 'Alert & Ready',
        unlockedAt: now,
      },
      {
        slug: 'obsidian-owl',
        name: 'Obsidian Owl',
        species: 'Telemetry Strigid',
        enabled: true,
        scale: 1.0,
        roamEnabled: true,
        bubblesEnabled: true,
        primaryColor: '#334155',
        accentColor: '#80D5D2',
        eyeColor: '#38BDF8',
        mood: 'Observing',
        unlockedAt: now,
      },
      {
        slug: 'amber-drake',
        name: 'Amber Drake',
        species: 'Kernel Wyrmling',
        enabled: true,
        scale: 1.0,
        roamEnabled: true,
        bubblesEnabled: true,
        primaryColor: '#B45309',
        accentColor: '#FCD34D',
        eyeColor: '#EF4444',
        mood: 'Focused',
        unlockedAt: now,
      },
    ],
    activePetSlug: 'crimson-kit',
    theme: {
      preset: 'garnet',
      mode: 'dark',
      customAccent: null,
      customBackground: null,
      bubbleStyle: 'soft',
    },
    settings: {
      language: 'en',
      chatFontScale: 1.0,
      showTimestamps: true,
      showThinkingBlocks: true,
      streamMarkdown: true,
      enterToSend: true,
      voiceInputEnabled: true,
      readAloudEnabled: true,
      petCompanionInChat: true,
      autoScrollOnStream: true,
      busyInputMode: 'queue',
      confirmDangerousTools: true,
      yoloMode: false,
      notifyOnCronComplete: true,
      notifyOnKanbanUpdate: true,
      appLockEnabled: false,
      appLockPin: '0000',
      hiddenSidebarIds: [],
      sidebarCollapsed: false,
    },
    usage: {
      totalTokensIn: 420,
      totalTokensOut: 185,
      totalTurns: 1,
      totalToolCalls: 0,
      estimatedCostUsd: 0.0004,
      dailyBars: [
        { date: today, tokensIn: 420, tokensOut: 185, turns: 1 },
      ],
      byModel: [
        { model: 'gemini-helium', tokens: 605, turns: 1, sharePercent: 100 },
      ],
    },
    vault: [
      {
        id: 'vault_demo',
        label: 'Internal Staging Registry',
        username: 'redqueen-deploy',
        domain: 'registry.internal',
        maskedSecret: '••••••••••••',
        updatedAt: now,
      },
    ],
    pairingCodes: [],
    delegationPaused: false,
    terminalHistory: [],
    sandboxCwd: '',
    pendingShellApprovals: [],
    gatewayConfigRaw: {
      gateway: {
        name: 'Red Queen Gateway',
        protocol: 'hermes-jsonrpc-2.0',
        maxConcurrentTurns: 4,
        sandboxRoot: WORKSPACE_DIR,
      },
      agent: {
        defaultModel: 'gemini-3.5-flash-lite',
        defaultReasoningEffort: 'minimal',
        toolLoopMaxSteps: 6,
      },
    },
  };
}

class Store {
  private state: RedQueenState;

  constructor() {
    ensureDirectories();
    this.state = this.load();
  }

  private load(): RedQueenState {
    if (fs.existsSync(STATE_FILE)) {
      try {
        const raw = fs.readFileSync(STATE_FILE, 'utf8');
        const parsed = JSON.parse(raw) as Partial<RedQueenState>;
        const initial = createInitialState();
        const existingToolsets = Array.isArray(parsed.toolsets) ? parsed.toolsets : initial.toolsets;
        const missingToolsets = initial.toolsets.filter(
          (initTs) => !existingToolsets.some((t) => t.name === initTs.name),
        );
        const LEGACY_MODEL_MIGRATIONS: Record<string, string> = {
          'groq/llama-3.3-70b-versatile': 'groq/openai/gpt-oss-120b',
          'groq/llama-3.1-8b-instant': 'groq/openai/gpt-oss-20b',
          'groq/deepseek-r1-distill-llama-70b': 'groq/openai/gpt-oss-120b',
          'groq/qwen-qwq-32b': 'groq/qwen/qwen3.8-27b',
          'groq/compound': 'groq/openai/gpt-oss-120b',
          'groq/compound-mini': 'groq/openai/gpt-oss-20b',
          'groq/allam-2-7b': 'groq/openai/gpt-oss-20b',
          'groq/canopylabs/orpheus-arabic-saudi': 'groq/openai/gpt-oss-20b',
          'groq/canopylabs/orpheus-v1-english': 'groq/openai/gpt-oss-20b',
          'openrouter/anthropic/claude-sonnet-4': 'openrouter/free',
          'openrouter/openai/gpt-4.1': 'openrouter/free',
          'openrouter/deepseek/deepseek-r1': 'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free',
          'openrouter/meta-llama/llama-3.3-70b-instruct': 'openrouter/google/gemma-4-31b-it:free',
          'grok-3': 'grok-4.7',
          'grok-3-mini': 'grok-4.6',
          'claude-sonnet-4-20250514': 'claude-sonnet-5-6',
          'claude-3-7-sonnet-latest': 'claude-sonnet-5-6',
          'claude-3-5-haiku-latest': 'claude-haiku-5-5',
          'gpt-4.1': 'gpt-6.2-sol',
          'gpt-4o': 'gpt-6.2-sol',
          'o3-mini': 'gpt-6.2-astra',
        };
        const UNSUPPORTED_GROQ_MODEL_RE = /^groq\/.*(whisper|tts|playai|orpheus|allam|guard|safeguard|embed|rerank)/i;
        const rawExistingModels = Array.isArray(parsed.models) ? parsed.models : initial.models;
        const cleanedModels = rawExistingModels.filter(
          (m) => !(m.id in LEGACY_MODEL_MIGRATIONS) && !UNSUPPORTED_GROQ_MODEL_RE.test(m.id),
        );
        const missingModels = initial.models.filter(
          (initModel) => !cleanedModels.some((m) => m.id === initModel.id),
        );
        const migrateModel = (id: string) => {
          if (id in LEGACY_MODEL_MIGRATIONS) return LEGACY_MODEL_MIGRATIONS[id]!;
          if (UNSUPPORTED_GROQ_MODEL_RE.test(id)) return 'groq/openai/gpt-oss-20b';
          return id;
        };
        const migratedSessions = (Array.isArray(parsed.sessions) ? parsed.sessions : initial.sessions).map((s) => ({
          ...s,
          model: migrateModel(s.model),
        }));
        const migratedProfiles = (Array.isArray(parsed.profiles) ? parsed.profiles : initial.profiles).map((p) => ({
          ...p,
          model: migrateModel(p.model),
        }));
        const rawMessages = parsed.messages ?? initial.messages;
        const normalizedMessages: RedQueenState['messages'] = {};
        for (const [sid, list] of Object.entries(rawMessages)) {
          normalizedMessages[sid] = Array.isArray(list)
            ? list.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m))
            : [];
        }
        return {
          ...initial,
          ...parsed,
          sessions: migratedSessions,
          profiles: migratedProfiles,
          messages: normalizedMessages,
          toolsets: [...existingToolsets, ...missingToolsets],
          models: [...cleanedModels, ...missingModels],
          terminalHistory: Array.isArray(parsed.terminalHistory) ? parsed.terminalHistory : [],
          sandboxCwd: typeof parsed.sandboxCwd === 'string' ? parsed.sandboxCwd : '',
          pendingShellApprovals: [],
          theme: { ...initial.theme, ...(parsed.theme ?? {}) },
          settings: { ...initial.settings, ...(parsed.settings ?? {}) },
          memory: { ...initial.memory, ...(parsed.memory ?? {}) },
          usage: { ...initial.usage, ...(parsed.usage ?? {}) },
        };
      } catch {
        // Fall through to initial state
      }
    }
    const fresh = createInitialState();
    this.persist(fresh);
    return fresh;
  }

  private persist(stateToSave: RedQueenState): void {
    ensureDirectories();
    const tmp = `${STATE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(stateToSave, null, 2), 'utf8');
    fs.renameSync(tmp, STATE_FILE);
  }

  get(): RedQueenState {
    return this.state;
  }

  save(): void {
    this.persist(this.state);
  }

  mutate(fn: (s: RedQueenState) => void): RedQueenState {
    fn(this.state);
    this.persist(this.state);
    return this.state;
  }

  appendLog(level: SystemLogEntry['level'], source: string, message: string): SystemLogEntry {
    const entry: SystemLogEntry = {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      level,
      source,
      message,
    };
    this.state.logs = [entry, ...this.state.logs].slice(0, 250);
    this.save();
    return entry;
  }

  bumpAchievement(id: string, delta = 1): AchievementItem | undefined {
    const item = this.state.achievements.find((a) => a.id === id);
    if (!item) return undefined;
    if (item.state === 'unlocked') return item;
    item.progress = Math.min(item.target, item.progress + delta);
    if (item.progress >= item.target) {
      item.state = 'unlocked';
      item.unlockedAt = Date.now();
    } else if (item.progress > 0) {
      item.state = 'in_progress';
    }
    this.save();
    return item;
  }

  recordUsage(model: string, tokensIn: number, tokensOut: number, toolCalls = 0): void {
    const u = this.state.usage;
    u.totalTokensIn += tokensIn;
    u.totalTokensOut += tokensOut;
    u.totalTurns += 1;
    u.totalToolCalls += toolCalls;
    u.estimatedCostUsd = Number(
      (u.estimatedCostUsd + (tokensIn * 0.0000001 + tokensOut * 0.0000004)).toFixed(6),
    );
    const today = new Date().toISOString().slice(0, 10);
    const bar = u.dailyBars.find((b) => b.date === today);
    if (bar) {
      bar.tokensIn += tokensIn;
      bar.tokensOut += tokensOut;
      bar.turns += 1;
    } else {
      u.dailyBars.push({ date: today, tokensIn, tokensOut, turns: 1 });
      if (u.dailyBars.length > 14) u.dailyBars.shift();
    }

    const totalAll = u.totalTokensIn + u.totalTokensOut;
    const existingModel = u.byModel.find((m) => m.model === model);
    if (existingModel) {
      existingModel.tokens += tokensIn + tokensOut;
      existingModel.turns += 1;
    } else {
      u.byModel.push({ model, tokens: tokensIn + tokensOut, turns: 1, sharePercent: 0 });
    }
    for (const m of u.byModel) {
      m.sharePercent = totalAll > 0 ? Math.round((m.tokens / totalAll) * 100) : 0;
    }
    this.save();
  }
}

export const store = new Store();
