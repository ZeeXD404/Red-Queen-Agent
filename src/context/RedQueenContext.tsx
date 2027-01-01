import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { isValidBootstrapPayload } from '../core/bootstrapValidation';
import { reduceChatStreamEvent } from '../core/gatewayProtocol';
import { resolveThemePalette } from '../core/themes';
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
  PetAnimationState,
  PetInfo,
  PluginItem,
  ProjectItem,
  ProviderStatusItem,
  SandboxExecRecord,
  ScreenId,
  SettingsSubPage,
  SkillItem,
  SubagentRun,
  SystemCheckpoint,
  SystemLogEntry,
  ThemeConfig,
  ToolsetItem,
  UsageSnapshot,
  VaultEntry,
  WebhookConfig,
} from '../core/types';
import { gateway } from '../services/gatewayClient';

export interface BootstrapPayload {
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
  providers?: ProviderStatusItem[];
  toolchain?: { localDir: string; pipBootstrapped: boolean; aptRootPackages: string[] };
}

interface RedQueenContextValue {
  data: BootstrapPayload | null;
  loading: boolean;
  loadingStep: string;
  error: string | null;
  wsStatus: 'connecting' | 'connected' | 'disconnected';
  activeScreen: ScreenId;
  settingsPage: SettingsSubPage;
  activeSessionId: string;
  petAnimState: PetAnimationState;
  toast: string | null;
  appUnlocked: boolean;
  mobileDrawerOpen: boolean;
  setMobileDrawerOpen: (open: boolean) => void;
  terminalDockOpen: boolean;
  setTerminalDockOpen: (open: boolean) => void;
  unlockApp: (pin: string) => boolean;
  showToast: (msg: string) => void;
  navigate: (screen: ScreenId, opts?: { settingsPage?: SettingsSubPage; sessionId?: string }) => void;
  setActiveSessionId: (id: string) => void;
  refresh: () => Promise<void>;
  updateTheme: (patch: Partial<ThemeConfig>) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  setMessagesForSession: (sessionId: string, updater: (prev: ChatMessage[]) => ChatMessage[]) => void;
  setPetAnimState: (s: PetAnimationState) => void;
  createNewSession: (opts?: { title?: string; projectId?: string }) => Promise<ChatSession>;
  switchProfile: (profileId: string) => Promise<void>;
}

const RedQueenContext = createContext<RedQueenContextValue | null>(null);

const MIN_SPLASH_MS = 850;

export const RedQueenProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingStep, setLoadingStep] = useState('Initializing Red Queen Agent…');
  const [error, setError] = useState<string | null>(null);
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'disconnected'>('disconnected');
  const [activeScreen, setActiveScreen] = useState<ScreenId>('chat');
  const [settingsPage, setSettingsPage] = useState<SettingsSubPage>('hub');
  const [activeSessionId, setActiveSessionId] = useState<string>('sess_redqueen_core');
  const [petAnimState, setPetAnimState] = useState<PetAnimationState>('idle');
  const [toast, setToast] = useState<string | null>(null);
  const [appUnlocked, setAppUnlocked] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [terminalDockOpen, setTerminalDockOpen] = useState(false);
  const bootStartRef = useRef<number>(Date.now());
  const firstBootDoneRef = useRef<boolean>(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  const refresh = useCallback(async () => {
    const isInitial = !firstBootDoneRef.current;
    if (isInitial) {
      setLoading(true);
      setLoadingStep('Connecting to Red Queen Gateway…');
    }
    try {
      const payload = await gateway.rest<unknown>('/api/bootstrap');
      if (!isValidBootstrapPayload(payload)) {
        throw new Error(
          'Unexpected response from Gateway server. Verify your Red Queen Gateway Server URL.',
        );
      }
      const typed = payload as BootstrapPayload;
      if (isInitial) {
        setLoadingStep('Syncing workspace & agent profiles…');
      }
      setData(typed);
      gateway.setProfile(typed.activeProfileId);
      setActiveSessionId((curr) => {
        if (typed.sessions.some((s) => s.id === curr)) return curr;
        return typed.sessions[0]?.id ?? '';
      });
      if (typed.settings?.appLockEnabled) {
        setAppUnlocked((u) => u);
      }
      setError(null);
      if (isInitial) {
        gateway.connect();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to connect to Red Queen Gateway');
    } finally {
      if (isInitial) {
        const elapsed = Date.now() - bootStartRef.current;
        const remaining = Math.max(0, MIN_SPLASH_MS - elapsed);
        if (remaining > 0) {
          await new Promise((resolve) => window.setTimeout(resolve, remaining));
        }
        firstBootDoneRef.current = true;
      }
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const unsubStatus = gateway.onStatus(setWsStatus);
    const unsubEvents = gateway.onEvent((method, params) => {
      if (
        method === 'message.start' ||
        method === 'message.token' ||
        method === 'thinking.delta' ||
        method === 'reasoning.delta' ||
        method === 'tool.start' ||
        method === 'tool.awaiting_approval' ||
        method === 'tool.complete' ||
        method === 'message.complete' ||
        method === 'message.done' ||
        method === 'btw.complete'
      ) {
        const sid = String(params.sessionId ?? '');
        if (!sid) return;
        if (method === 'message.start' || method === 'thinking.delta') setPetAnimState('think');
        if (method === 'tool.start') setPetAnimState('tool');
        if (method === 'message.complete') {
          setPetAnimState('celebrate');
          window.setTimeout(() => setPetAnimState('idle'), 2200);
        }

        setData((prev) => {
          if (!prev) return prev;
          const existing = prev.messages[sid] ?? [];
          const nextMsgs = reduceChatStreamEvent(existing, { method, params });
          return {
            ...prev,
            messages: { ...prev.messages, [sid]: nextMsgs },
          };
        });
        if (method === 'message.complete') {
          refresh();
        }
      } else if (method === 'notification.show') {
        const title = String(params.title ?? 'Red Queen');
        showToast(title);
        refresh();
      } else if (method === 'shell.approval_requested') {
        const item = params.approval as PendingShellApproval | undefined;
        if (item) {
          setData((prev) => {
            if (!prev) return prev;
            const filtered = prev.pendingShellApprovals.filter((a) => a.id !== item.id);
            return { ...prev, pendingShellApprovals: [item, ...filtered].slice(0, 50) };
          });
          showToast(`Shell approval needed: ${item.command.slice(0, 42)}`);
        }
      } else if (method === 'shell.approval_resolved') {
        const item = params.approval as PendingShellApproval | undefined;
        if (item) {
          setData((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              pendingShellApprovals: prev.pendingShellApprovals.map((a) =>
                a.id === item.id ? item : a,
              ),
            };
          });
        }
      } else if (method === 'terminal.exec') {
        const record = params.record as SandboxExecRecord | undefined;
        const cwd = typeof params.cwd === 'string' ? params.cwd : undefined;
        setData((prev) => {
          if (!prev) return prev;
          const nextHistory = record
            ? [record, ...prev.terminalHistory.filter((r) => r.id !== record.id)].slice(0, 100)
            : prev.terminalHistory;
          return {
            ...prev,
            terminalHistory: nextHistory,
            sandboxCwd: cwd !== undefined ? cwd : prev.sandboxCwd,
          };
        });
      } else if (method === 'groups.changed' || method === 'change.event' || method === 'session.updated' || method === 'background.complete') {
        refresh();
      }
    });

    return () => {
      unsubStatus();
      unsubEvents();
    };
  }, [refresh, showToast]);

  // Apply active theme palette CSS variables to document root
  useEffect(() => {
    const themeConfig: ThemeConfig = data?.theme ?? {
      preset: 'garnet',
      mode: 'dark',
      bubbleStyle: 'soft',
    };
    const systemDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true;
    const resolved = resolveThemePalette(themeConfig, systemDark);
    const root = document.documentElement;
    if (resolved.effectiveMode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const p = resolved.palette;
    root.style.setProperty('--rq-primary', p.primary);
    root.style.setProperty('--rq-on-primary', p.onPrimary);
    root.style.setProperty('--rq-primary-container', p.primaryContainer);
    root.style.setProperty('--rq-on-primary-container', p.onPrimaryContainer);
    root.style.setProperty('--rq-secondary', p.secondary);
    root.style.setProperty('--rq-secondary-container', p.secondaryContainer);
    root.style.setProperty('--rq-on-secondary-container', p.onSecondaryContainer);
    root.style.setProperty('--rq-tertiary', p.tertiary);
    root.style.setProperty('--rq-bg', p.background);
    root.style.setProperty('--rq-surface', p.surface);
    root.style.setProperty('--rq-surface-low', p.surfaceContainerLow);
    root.style.setProperty('--rq-surface-container', p.surfaceContainer);
    root.style.setProperty('--rq-surface-high', p.surfaceContainerHigh);
    root.style.setProperty('--rq-surface-highest', p.surfaceContainerHighest);
    root.style.setProperty('--rq-on-surface', p.onSurface);
    root.style.setProperty('--rq-on-surface-variant', p.onSurfaceVariant);
    root.style.setProperty('--rq-outline', p.outline);
    root.style.setProperty('--rq-outline-variant', p.outlineVariant);
    root.style.setProperty('--rq-success', p.status.success);
    root.style.setProperty('--rq-warning', p.status.warning);
    root.style.setProperty('--rq-error', p.status.error);
    root.style.setProperty('--rq-info', p.status.info);
  }, [data?.theme]);

  const navigate = useCallback(
    (screen: ScreenId, opts?: { settingsPage?: SettingsSubPage; sessionId?: string }) => {
      if (screen === 'terminal') {
        setActiveScreen('chat');
        setTerminalDockOpen(true);
      } else {
        setActiveScreen(screen);
      }
      if (opts?.settingsPage) {
        setSettingsPage(opts.settingsPage);
      } else if (screen === 'settings') {
        setSettingsPage('hub');
      }
      if (opts?.sessionId) {
        setActiveSessionId(opts.sessionId);
      }
      setMobileDrawerOpen(false);
    },
    [],
  );

  const updateTheme = useCallback(async (patch: Partial<ThemeConfig>) => {
    setData((prev) => (prev ? { ...prev, theme: { ...prev.theme, ...patch } } : prev));
    await gateway.rest('/api/ui-preferences', {
      method: 'PUT',
      body: JSON.stringify({ theme: patch }),
    });
  }, []);

  const updateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    setData((prev) => (prev ? { ...prev, settings: { ...prev.settings, ...patch } } : prev));
    await gateway.rest('/api/ui-preferences', {
      method: 'PUT',
      body: JSON.stringify({ settings: patch }),
    });
  }, []);

  const setMessagesForSession = useCallback(
    (sessionId: string, updater: (prev: ChatMessage[]) => ChatMessage[]) => {
      setData((prev) => {
        if (!prev) return prev;
        const curr = prev.messages[sessionId] ?? [];
        return {
          ...prev,
          messages: { ...prev.messages, [sessionId]: updater(curr) },
        };
      });
    },
    [],
  );

  const createNewSession = useCallback(
    async (opts?: { title?: string; projectId?: string }) => {
      const res = await gateway.rpc<{ session: ChatSession }>('session.create', {
        title: opts?.title,
        projectId: opts?.projectId,
      });
      await refresh();
      setActiveSessionId(res.session.id);
      setActiveScreen('chat');
      return res.session;
    },
    [refresh],
  );

  const switchProfile = useCallback(
    async (profileId: string) => {
      await gateway.rest(`/api/profiles/${encodeURIComponent(profileId)}/activate`, {
        method: 'POST',
      });
      gateway.setProfile(profileId);
      await refresh();
      showToast(`Switched active agent profile to ${profileId}`);
    },
    [refresh, showToast],
  );

  const unlockApp = useCallback(
    (pin: string) => {
      if (!data) return true;
      if (pin === data.settings.appLockPin) {
        setAppUnlocked(true);
        return true;
      }
      return false;
    },
    [data],
  );

  const value = useMemo<RedQueenContextValue>(
    () => ({
      data,
      loading,
      loadingStep,
      error,
      wsStatus,
      activeScreen,
      settingsPage,
      activeSessionId,
      petAnimState,
      toast,
      appUnlocked,
      mobileDrawerOpen,
      setMobileDrawerOpen,
      terminalDockOpen,
      setTerminalDockOpen,
      unlockApp,
      showToast,
      navigate,
      setActiveSessionId,
      refresh,
      updateTheme,
      updateSettings,
      setMessagesForSession,
      setPetAnimState,
      createNewSession,
      switchProfile,
    }),
    [
      data,
      loading,
      loadingStep,
      error,
      wsStatus,
      activeScreen,
      settingsPage,
      activeSessionId,
      petAnimState,
      toast,
      appUnlocked,
      mobileDrawerOpen,
      terminalDockOpen,
      unlockApp,
      showToast,
      navigate,
      refresh,
      updateTheme,
      updateSettings,
      setMessagesForSession,
      createNewSession,
      switchProfile,
    ],
  );

  return <RedQueenContext.Provider value={value}>{children}</RedQueenContext.Provider>;
};

export function useRedQueen(): RedQueenContextValue {
  const ctx = useContext(RedQueenContext);
  if (!ctx) throw new Error('useRedQueen must be used inside RedQueenProvider');
  return ctx;
}
