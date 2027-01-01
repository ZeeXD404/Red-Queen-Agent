export type ScreenId =
  | 'chat'
  | 'call'
  | 'history'
  | 'inbox'
  | 'projects'
  | 'bots'
  | 'cron'
  | 'webhooks'
  | 'kanban'
  | 'capabilities'
  | 'memory'
  | 'models'
  | 'channels'
  | 'providers'
  | 'system'
  | 'analytics'
  | 'files'
  | 'terminal'
  | 'achievements'
  | 'profiles'
  | 'pet'
  | 'settings';

export type SettingsSubPage =
  | 'hub'
  | 'connection'
  | 'appearance'
  | 'language'
  | 'chat'
  | 'behavior'
  | 'sidebar'
  | 'notifications'
  | 'security'
  | 'vault'
  | 'about'
  | 'certificates'
  | 'pairing';

export type DrawerSection = 'converse' | 'automate' | 'configure' | 'inspect';

export type ThemePresetId =
  | 'garnet'
  | 'default'
  | 'monochrome'
  | 'gruvbox'
  | 'catppuccin'
  | 'amoled'
  | 'nord';

export type ThemeModePreference = 'dark' | 'light' | 'system';
export type ChatBubbleStyle = 'solid' | 'soft' | 'neutral';
export type ReasoningEffort = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';

export interface ThemeConfig {
  preset: ThemePresetId;
  mode: ThemeModePreference;
  customAccent?: string | null;
  customBackground?: string | null;
  bubbleStyle: ChatBubbleStyle;
}

export interface PaletteColors {
  primary: string;
  onPrimary: string;
  primaryContainer: string;
  onPrimaryContainer: string;
  secondary: string;
  onSecondary: string;
  secondaryContainer: string;
  onSecondaryContainer: string;
  tertiary: string;
  onTertiary: string;
  tertiaryContainer: string;
  onTertiaryContainer: string;
  background: string;
  onBackground: string;
  surface: string;
  onSurface: string;
  surfaceVariant: string;
  onSurfaceVariant: string;
  surfaceContainerLowest: string;
  surfaceContainerLow: string;
  surfaceContainer: string;
  surfaceContainerHigh: string;
  surfaceContainerHighest: string;
  outline: string;
  outlineVariant: string;
  status: {
    success: string;
    successContainer: string;
    onSuccess: string;
    warning: string;
    warningContainer: string;
    onWarning: string;
    error: string;
    errorContainer: string;
    onError: string;
    info: string;
    infoContainer: string;
    onInfo: string;
  };
}

export interface GatewayConnection {
  id: string;
  name: string;
  url: string;
  kind: 'embedded' | 'remote';
  authMode: 'local' | 'token' | 'password' | 'oidc';
  token?: string;
  customHeaders?: Record<string, string>;
  sshTunnel?: {
    enabled: boolean;
    host: string;
    port: number;
    user: string;
  };
  tlsVerify: boolean;
  clientCertId?: string;
  lastConnectedAt?: number;
}

export interface ClientCertificate {
  id: string;
  alias: string;
  subject: string;
  issuer: string;
  expiresAt: string;
  fingerprint: string;
}

export interface AgentProfile {
  id: string;
  name: string;
  displayName: string;
  description: string;
  avatar: string;
  model: string;
  provider: string;
  reasoningEffort: ReasoningEffort;
  systemPrompt: string;
  personality: string;
  locked: boolean;
  pinHash?: string;
  createdAt: number;
  isDefault?: boolean;
}

export interface Attachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  dataUrl?: string;
  path?: string;
}

export interface ToolCallRecord {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: 'running' | 'completed' | 'error' | 'awaiting_approval';
  result?: string;
  error?: string;
  startedAt: number;
  completedAt?: number;
  durationMs?: number;
  riskLevel?: 'low' | 'medium' | 'high';
}

export interface ClarifyPrompt {
  id: string;
  question: string;
  options?: string[];
  answered?: boolean;
  answer?: string;
}

export interface ApprovalPrompt {
  id: string;
  kind: 'command' | 'file_write' | 'secret' | 'sudo';
  title: string;
  detail: string;
  status: 'pending' | 'approved' | 'denied';
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'system' | 'btw';
  content: string;
  thinking?: string;
  toolCalls?: ToolCallRecord[];
  attachments?: Attachment[];
  clarify?: ClarifyPrompt;
  approval?: ApprovalPrompt;
  reactions?: string[];
  model?: string;
  tokensIn?: number;
  tokensOut?: number;
  timestamp: number;
  isStreaming?: boolean;
  isQueued?: boolean;
  error?: string;
  checkpointId?: string;
}

export interface ChatSession {
  id: string;
  profileId: string;
  projectId?: string | null;
  title: string;
  model: string;
  provider: string;
  reasoningEffort: ReasoningEffort;
  createdAt: number;
  updatedAt: number;
  archived: boolean;
  pinned?: boolean;
  tokensIn: number;
  tokensOut: number;
  messageCount: number;
  lastPreview: string;
  parentSessionId?: string;
  branchPointMessageId?: string;
  previousInteractionId?: string;
}

export interface CronInboxItem {
  id: string;
  jobId: string;
  jobName: string;
  profileId: string;
  status: 'success' | 'error' | 'info';
  summary: string;
  output: string;
  sessionId?: string;
  timestamp: number;
  read: boolean;
}

export interface ProjectItem {
  id: string;
  profileId: string;
  name: string;
  description: string;
  primaryPath: string;
  folders: string[];
  assignedAgents: string[];
  archived: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface BotAgent {
  id: string;
  name: string;
  handle: string;
  role: string;
  avatar: string;
  model: string;
  systemPrompt: string;
  active: boolean;
  petSlug?: string;
}

export interface HostedRoomMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderKind: 'user' | 'bot' | 'system';
  avatar?: string;
  content: string;
  timestamp: number;
}

export interface HostedRoom {
  id: string;
  name: string;
  topic: string;
  workspacePath?: string;
  memberBotIds: string[];
  status: 'idle' | 'running' | 'paused';
  messages: HostedRoomMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface CronJob {
  id: string;
  profileId: string;
  name: string;
  schedule: string;
  prompt: string;
  enabled: boolean;
  notifyOnComplete: boolean;
  lastRunAt?: number;
  lastStatus?: 'success' | 'error' | 'running';
  lastOutput?: string;
  nextRunAt?: number;
  runCount: number;
}

export interface WebhookConfig {
  id: string;
  name: string;
  url: string;
  events: string[];
  secret: string;
  enabled: boolean;
  lastTriggeredAt?: number;
  lastStatusCode?: number;
  deliveryCount: number;
}

export type KanbanColumnId = 'backlog' | 'todo' | 'in_progress' | 'review' | 'done';
export type KanbanPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface KanbanComment {
  id: string;
  author: string;
  content: string;
  timestamp: number;
}

export interface KanbanTask {
  id: string;
  boardSlug: string;
  title: string;
  description: string;
  column: KanbanColumnId;
  priority: KanbanPriority;
  assignee: string;
  tags: string[];
  estimateHours?: number;
  comments: KanbanComment[];
  workerStatus?: 'idle' | 'running' | 'completed' | 'failed';
  workerLog?: string[];
  createdAt: number;
  updatedAt: number;
}

export interface KanbanBoard {
  slug: string;
  name: string;
  description: string;
  projectId?: string;
  orchestrationMode: 'manual' | 'assisted' | 'autonomous';
  wipLimitInProgress: number;
}

export interface SkillItem {
  id: string;
  name: string;
  description: string;
  category: string;
  enabled: boolean;
  installed: boolean;
  source: 'builtin' | 'hub' | 'custom';
  version: string;
  scanStatus: 'verified' | 'clean' | 'warning';
  content: string;
  author?: string;
}

export interface ToolsetItem {
  name: string;
  label: string;
  description: string;
  enabled: boolean;
  tools: string[];
  backend?: string;
  config: Record<string, string>;
}

export interface PluginItem {
  id: string;
  name: string;
  description: string;
  version: string;
  enabled: boolean;
  installed: boolean;
  kind: 'extension' | 'memory_provider' | 'dashboard_surface';
  author: string;
  config: Record<string, string>;
}

export interface McpServerItem {
  id: string;
  name: string;
  transport: 'stdio' | 'sse' | 'http';
  commandOrUrl: string;
  args?: string[];
  env?: Record<string, string>;
  enabled: boolean;
  status: 'connected' | 'disconnected' | 'error';
  toolCount: number;
  tools: string[];
}

export interface MemoryEntry {
  id: string;
  profileId: string;
  category: 'fact' | 'preference' | 'procedure' | 'context';
  title: string;
  content: string;
  confidence: number;
  sourceSessionId?: string;
  updatedAt: number;
}

export interface MemoryState {
  entries: MemoryEntry[];
  curatorPaused: boolean;
  lastCuratorRunAt?: number;
  provider: string;
  nodes: Array<{ id: string; label: string; group: string; weight: number }>;
  edges: Array<{ source: string; target: string; relation: string }>;
}

export interface ModelOption {
  id: string;
  label: string;
  provider: string;
  contextWindow: number;
  supportsReasoning: boolean;
  tier: 'fast' | 'balanced' | 'deep';
  description: string;
}

export interface MessagingChannel {
  id: string;
  platform: 'telegram' | 'discord' | 'slack' | 'whatsapp' | 'matrix' | 'signal';
  label: string;
  enabled: boolean;
  status: 'connected' | 'unconfigured' | 'error';
  handle?: string;
  config: Record<string, string>;
}

export interface OAuthProviderItem {
  id: string;
  name: string;
  connected: boolean;
  accountEmail?: string;
  scopes: string[];
  expiresAt?: string;
}

export type LlmProviderId =
  | 'google-gemini'
  | 'openrouter'
  | 'groq'
  | 'xai-grok'
  | 'anthropic'
  | 'openai';

export interface ProviderStatusItem {
  id: LlmProviderId;
  name: string;
  baseUrl: string;
  envVar: string;
  configured: boolean;
  source: 'env' | 'vault' | 'none';
  maskedKey: string;
  envManagedOnly?: boolean;
  placeholder: string;
  updatedAt?: number;
}

export interface CredentialPoolEntry {
  id: string;
  provider: string;
  label: string;
  maskedKey: string;
  healthy: boolean;
  usageCount: number;
}

export interface EnvVarItem {
  key: string;
  maskedValue: string;
  rawValue?: string;
  scope: 'global' | 'profile';
  updatedAt: number;
}

export interface SystemLogEntry {
  id: string;
  timestamp: number;
  level: 'INFO' | 'WARN' | 'ERROR' | 'DEBUG';
  source: string;
  message: string;
}

export interface SubagentRun {
  id: string;
  sessionId: string;
  name: string;
  task: string;
  status: 'running' | 'paused' | 'completed' | 'failed';
  startedAt: number;
  tokensUsed: number;
  tail: string[];
}

export interface SystemCheckpoint {
  id: string;
  sessionId: string;
  label: string;
  fileCount: number;
  createdAt: number;
}

export interface LifecycleHook {
  id: string;
  name: string;
  event: 'pre_turn' | 'post_turn' | 'pre_tool' | 'post_tool' | 'session_start';
  command: string;
  enabled: boolean;
}

export interface SystemStats {
  cpuPercent: number;
  memoryUsedMb: number;
  memoryTotalMb: number;
  diskUsedGb: number;
  diskTotalGb: number;
  uptimeSeconds: number;
  gatewayVersion: string;
  activeWsClients: number;
  activeSubagents: number;
}

export interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  modifiedAt: number;
}

export interface AchievementItem {
  id: string;
  name: string;
  description: string;
  category: 'Converse' | 'Automate' | 'Configure' | 'System';
  state: 'unlocked' | 'in_progress' | 'locked';
  progress: number;
  target: number;
  unlockedAt?: number;
  icon: string;
}

export type PetAnimationState = 'idle' | 'walk' | 'think' | 'tool' | 'celebrate' | 'sleep';

export interface PetInfo {
  slug: string;
  name: string;
  species: string;
  enabled: boolean;
  scale: number;
  roamEnabled: boolean;
  bubblesEnabled: boolean;
  primaryColor: string;
  accentColor: string;
  eyeColor: string;
  mood: string;
  unlockedAt: number;
}

export interface AppSettings {
  language: 'en' | 'id' | 'ja' | 'es' | 'de' | 'fr' | 'zh';
  chatFontScale: number;
  showTimestamps: boolean;
  showThinkingBlocks: boolean;
  streamMarkdown: boolean;
  enterToSend: boolean;
  voiceInputEnabled: boolean;
  readAloudEnabled: boolean;
  petCompanionInChat: boolean;
  autoScrollOnStream: boolean;
  busyInputMode: 'queue' | 'steer' | 'redirect';
  confirmDangerousTools: boolean;
  yoloMode: boolean;
  notifyOnCronComplete: boolean;
  notifyOnKanbanUpdate: boolean;
  appLockEnabled: boolean;
  appLockPin: string;
  hiddenSidebarIds: string[];
  sidebarCollapsed: boolean;
}

export interface UsageSnapshot {
  totalTokensIn: number;
  totalTokensOut: number;
  totalTurns: number;
  totalToolCalls: number;
  estimatedCostUsd: number;
  dailyBars: Array<{ date: string; tokensIn: number; tokensOut: number; turns: number }>;
  byModel: Array<{ model: string; tokens: number; turns: number; sharePercent: number }>;
}

export interface VaultEntry {
  id: string;
  label: string;
  username: string;
  domain: string;
  maskedSecret: string;
  updatedAt: number;
}

export interface SandboxExecRecord {
  id: string;
  command: string;
  cwd: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
  truncated: boolean;
  rejected?: boolean;
  source: 'user' | 'agent' | 'code_runner' | 'pty' | 'chat';
  riskLevel?: 'low' | 'high';
  timestamp: number;
}

export interface PendingShellApproval {
  id: string;
  kind: 'command' | 'code' | 'pty_session';
  command: string;
  language?: 'bash' | 'javascript' | 'typescript' | 'python' | 'cpp';
  code?: string;
  cwd: string;
  source: 'user' | 'agent' | 'code_runner' | 'pty' | 'chat';
  sessionId?: string;
  messageId?: string;
  toolCallId?: string;
  status: 'pending' | 'approved' | 'rejected';
  decisionReason?: string;
  createdAt: number;
  resolvedAt?: number;
}
