import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowUp,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  GitBranch,
  History,
  Menu,
  Mic,
  MicOff,
  Minimize2,
  Paperclip,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Volume2,
  Wrench,
  X,
} from 'lucide-react';
import { dispatchSlashCommand, SLASH_COMMAND_CATALOG } from '../core/slashCommands';
import { resolveThemePalette } from '../core/themes';
import type {
  Attachment,
  ChatMessage,
  LlmProviderId,
  ModelOption,
  PendingShellApproval,
  ReasoningEffort,
  SandboxExecRecord,
} from '../core/types';
import { useRedQueen } from '../context/RedQueenContext';
import { gateway } from '../services/gatewayClient';
import { ChatAgentTerminal } from '../components/ChatAgentTerminal';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { PetSpriteCanvas } from '../components/PetSpriteCanvas';

const REASONING_LEVELS: ReasoningEffort[] = ['minimal', 'low', 'medium', 'high', 'xhigh'];

const PET_PHRASES: Record<string, string[]> = {
  idle: ['All systems nominal.', 'Ready for your next directive.', 'Workspace sandbox verified.'],
  think: ['Analyzing dependency graph…', 'Tracing reasoning steps…'],
  tool: ['Executing workspace tool…', 'Inspecting state…'],
  celebrate: ['Turn completed cleanly.', 'Execution verified.'],
  walk: ['Scanning active buffers…'],
  sleep: ['Standing by in low-power watch.'],
};

export const ChatScreen: React.FC = () => {
  const {
    data,
    activeSessionId,
    setActiveSessionId,
    setMessagesForSession,
    refresh,
    navigate,
    showToast,
    petAnimState,
    setPetAnimState,
    createNewSession,
    setMobileDrawerOpen,
    terminalDockOpen,
    setTerminalDockOpen,
  } = useRedQueen();

  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [queuedPrompts, setQueuedPrompts] = useState<string[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showControlSheet, setShowControlSheet] = useState(false);
  const [showContextSheet, setShowContextSheet] = useState(false);
  const [showSubagentsSheet, setShowSubagentsSheet] = useState(false);
  const [expandedThinking, setExpandedThinking] = useState<Record<string, boolean>>({});
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});
  const [petBubble, setPetBubble] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [resolvingApprovalId, setResolvingApprovalId] = useState<string | null>(null);
  const [mobileSplitView, setMobileSplitView] = useState<'chat' | 'terminal'>('terminal');

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const speechRecRef = useRef<any>(null);

  const session = useMemo(
    () => data?.sessions.find((s) => s.id === activeSessionId) ?? data?.sessions[0],
    [data?.sessions, activeSessionId],
  );
  const effectiveSessionId = session?.id ?? activeSessionId;
  const messages = useMemo(
    () => (data?.messages[effectiveSessionId] ?? []),
    [data?.messages, effectiveSessionId],
  );
  const pendingChatShellApprovals = useMemo(
    () =>
      (data?.pendingShellApprovals ?? []).filter(
        (a) =>
          a.status === 'pending' &&
          (a.source === 'agent' || a.source === 'chat' || a.sessionId === effectiveSessionId),
      ),
    [data?.pendingShellApprovals, effectiveSessionId],
  );

  const isStreaming = messages.some((m) => m.isStreaming);
  const activePet = data?.pets.find((p) => p.slug === data.activePetSlug) ?? data?.pets[0];

  const allPendingApprovals = useMemo(
    () => (data?.pendingShellApprovals ?? []).filter((a) => a.status === 'pending'),
    [data?.pendingShellApprovals],
  );

  const groupedModels = useMemo(() => {
    const groups: Array<{ id: LlmProviderId; label: string; models: ModelOption[] }> = [
      { id: 'google-gemini', label: 'Google Gemini', models: [] },
      { id: 'openrouter', label: 'OpenRouter', models: [] },
      { id: 'groq', label: 'Groq', models: [] },
      { id: 'xai-grok', label: 'xAI Grok', models: [] },
      { id: 'anthropic', label: 'Anthropic Claude', models: [] },
      { id: 'openai', label: 'OpenAI', models: [] },
    ];
    for (const m of data?.models ?? []) {
      const target = groups.find((g) => g.id === (m.provider as LlmProviderId)) ?? groups[0];
      target.models.push(m);
    }
    return groups.filter((g) => g.models.length > 0);
  }, [data?.models]);

  const activeModelObj = useMemo(
    () => (data?.models ?? []).find((m) => m.id === (session?.model ?? 'gemini-3.5-flash-lite')),
    [data?.models, session?.model],
  );

  const activeProviderStatus = useMemo(
    () => (data?.providers ?? []).find((p) => p.id === (activeModelObj?.provider ?? 'google-gemini')),
    [data?.providers, activeModelObj?.provider],
  );

  const themeResolved = useMemo(() => {
    if (!data) return null;
    const systemDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true;
    return resolveThemePalette(data.theme, systemDark);
  }, [data]);

  const slashSuggestions = useMemo(() => {
    if (!input.startsWith('/')) return [];
    const token = input.split(/\s/)[0]?.toLowerCase() ?? '/';
    return SLASH_COMMAND_CATALOG.filter(
      (c) =>
        c.command.startsWith(token) ||
        c.aliases?.some((a) => a.startsWith(token)),
    ).slice(0, 7);
  }, [input]);

  const filteredMessages = useMemo(() => {
    if (!searchQuery.trim()) return messages;
    const q = searchQuery.toLowerCase();
    return messages.filter(
      (m) =>
        m.content.toLowerCase().includes(q) ||
        (m.thinking ?? '').toLowerCase().includes(q) ||
        (m.toolCalls ?? []).some((t) => t.name.toLowerCase().includes(q)),
    );
  }, [messages, searchQuery]);

  useEffect(() => {
    if (data?.settings.autoScrollOnStream !== false) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, isStreaming, data?.settings.autoScrollOnStream]);

  // Drain queued prompts automatically when streaming ends
  useEffect(() => {
    if (!isStreaming && queuedPrompts.length > 0 && effectiveSessionId) {
      const [next, ...rest] = queuedPrompts;
      setQueuedPrompts(rest);
      if (next) {
        submitPromptText(next);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStreaming]);

  const appendLocalSystemNote = (text: string) => {
    if (!effectiveSessionId) return;
    const note: ChatMessage = {
      id: `sys_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      sessionId: effectiveSessionId,
      role: 'system',
      content: text,
      timestamp: Date.now(),
    };
    setMessagesForSession(effectiveSessionId, (prev) => [...prev, note]);
  };

  const submitPromptText = async (text: string, atts?: Attachment[]) => {
    if (!effectiveSessionId) return;
    const optimisticUser: ChatMessage = {
      id: `u_opt_${Date.now()}`,
      sessionId: effectiveSessionId,
      role: 'user',
      content: text,
      attachments: atts,
      timestamp: Date.now(),
    };
    setMessagesForSession(effectiveSessionId, (prev) => [...prev, optimisticUser]);
    setPetAnimState('think');

    try {
      const res = await gateway.rpc<{ accepted: boolean; userMessage: ChatMessage }>('prompt.submit', {
        sessionId: effectiveSessionId,
        text,
        attachments: atts,
      });
      if (res?.userMessage) {
        setMessagesForSession(effectiveSessionId, (prev) =>
          prev.map((m) => (m.id === optimisticUser.id ? res.userMessage : m)),
        );
      }
    } catch (err) {
      appendLocalSystemNote(`Gateway error: ${err instanceof Error ? err.message : String(err)}`);
      setPetAnimState('idle');
    }
  };

  const handleSend = async () => {
    const trimmed = input.trim();
    if (!trimmed && attachments.length === 0) return;

    const currentAttachments = [...attachments];
    setInput('');
    setAttachments([]);

    const dispatch = dispatchSlashCommand(trimmed);

    switch (dispatch.kind) {
      case 'help': {
        const helpText = SLASH_COMMAND_CATALOG.map(
          (c) => `\`${c.command}${c.argsHint ? ` ${c.argsHint}` : ''}\` — ${c.description}`,
        ).join('\n');
        appendLocalSystemNote(`### Red Queen Slash Commands\n\n${helpText}`);
        return;
      }
      case 'new_session':
      case 'clear':
        await createNewSession();
        return;
      case 'open_history':
        navigate('history');
        return;
      case 'stop':
      case 'interrupt':
        await gateway.rpc('session.interrupt', { sessionId: effectiveSessionId });
        showToast('Turn interrupted');
        return;
      case 'model_switch': {
        const parts = dispatch.raw.split(/\s+/).slice(1);
        const modelArg = parts[0];
        if (!modelArg) {
          navigate('models');
          return;
        }
        await gateway.rpc('session.mutate', {
          sessionId: effectiveSessionId,
          operation: 'model',
          model: modelArg,
        });
        await refresh();
        appendLocalSystemNote(`Active session model switched to \`${modelArg}\`.`);
        return;
      }
      case 'reasoning_switch': {
        const lvl = dispatch.level.toLowerCase() as ReasoningEffort;
        if (!REASONING_LEVELS.includes(lvl)) {
          appendLocalSystemNote(`Valid reasoning levels: ${REASONING_LEVELS.join(', ')}`);
          return;
        }
        await gateway.rpc('session.mutate', {
          sessionId: effectiveSessionId,
          operation: 'model',
          reasoningEffort: lvl,
        });
        await refresh();
        appendLocalSystemNote(`Reasoning effort set to \`${lvl}\`.`);
        return;
      }
      case 'session_branch': {
        const res = await gateway.rpc<{ session: { id: string; title: string } }>('session.branch', {
          sessionId: effectiveSessionId,
          title: dispatch.title,
        });
        await refresh();
        if (res?.session?.id) setActiveSessionId(res.session.id);
        showToast(`Forked branch: ${res?.session?.title ?? 'Branch'}`);
        return;
      }
      case 'compress': {
        showToast('Compressing session context…');
        await gateway.rpc('session.compress', {
          sessionId: effectiveSessionId,
          focusTopic: dispatch.focusTopic,
        });
        await refresh();
        showToast('Context compressed');
        return;
      }
      case 'undo': {
        await gateway.rpc('session.mutate', {
          sessionId: effectiveSessionId,
          operation: 'rewind',
          count: dispatch.count,
        });
        await refresh();
        showToast(`Rewound ${dispatch.count} turn(s)`);
        return;
      }
      case 'retry': {
        const lastUser = [...messages].reverse().find((m) => m.role === 'user');
        if (!lastUser) return;
        await gateway.rpc('session.mutate', {
          sessionId: effectiveSessionId,
          operation: 'rewind',
          count: 1,
        });
        await refresh();
        await submitPromptText(lastUser.content);
        return;
      }
      case 'side_question': {
        await gateway.rpc('prompt.btw', {
          sessionId: effectiveSessionId,
          question: dispatch.question,
        });
        return;
      }
      case 'background': {
        await gateway.rpc('prompt.background', {
          sessionId: effectiveSessionId,
          text: dispatch.text,
        });
        showToast('Dispatched background subagent');
        return;
      }
      case 'queue_prompt': {
        if (isStreaming) {
          setQueuedPrompts((q) => [...q, dispatch.displayContent]);
          showToast('Prompt queued for after active turn');
        } else {
          await submitPromptText(dispatch.displayContent);
        }
        return;
      }
      case 'queue_manage': {
        if (dispatch.verb === 'clear') {
          setQueuedPrompts([]);
          appendLocalSystemNote('Prompt queue cleared.');
        } else {
          appendLocalSystemNote(
            queuedPrompts.length === 0
              ? 'Prompt queue is currently empty.'
              : `Queued prompts (${queuedPrompts.length}):\n${queuedPrompts.map((q, i) => `${i + 1}. ${q}`).join('\n')}`,
          );
        }
        return;
      }
      case 'title': {
        if (!dispatch.title) return;
        await gateway.rpc('session.mutate', {
          sessionId: effectiveSessionId,
          operation: 'rename',
          title: dispatch.title,
        });
        await refresh();
        return;
      }
      case 'status': {
        appendLocalSystemNote(
          `**Session Status**\n- Session: ${session?.title ?? effectiveSessionId}\n- Model: \`${session?.model}\` (reasoning: \`${session?.reasoningEffort}\`)\n- Tokens: ${(session?.tokensIn ?? 0).toLocaleString()} in / ${(session?.tokensOut ?? 0).toLocaleString()} out\n- Active Skills: ${data?.skills.filter((s) => s.enabled).length ?? 0}`,
        );
        return;
      }
      case 'usage':
        navigate('analytics');
        return;
      case 'save': {
        const md = messages.map((m) => `### ${m.role.toUpperCase()}\n\n${m.content}`).join('\n\n---\n\n');
        const blob = new Blob([md], { type: 'text/markdown' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${(session?.title || 'redqueen-chat').replace(/[^a-z0-9-_]/gi, '_')}.md`;
        a.click();
        URL.revokeObjectURL(url);
        return;
      }
      case 'pet': {
        if (dispatch.action.kind === 'open_settings') {
          navigate('pet');
        } else if (dispatch.action.kind === 'disable') {
          await gateway.rpc('pet.disable', { enabled: false });
          await refresh();
        } else if (dispatch.action.kind === 'select') {
          await gateway.rpc('pet.select', { slug: dispatch.action.slug });
          await refresh();
        } else if (dispatch.action.kind === 'set_scale') {
          await gateway.rpc('pet.scale', { scale: dispatch.action.scale });
          await refresh();
        } else {
          appendLocalSystemNote(`Invalid pet scale: \`${dispatch.action.raw}\``);
        }
        return;
      }
      case 'hatch':
        navigate('pet');
        return;
      case 'agents':
        setShowSubagentsSheet(true);
        return;
      case 'reload_skills':
      case 'reload_mcp':
        await refresh();
        appendLocalSystemNote('Reloaded gateway runtime catalog.');
        return;
      case 'update':
        navigate('system');
        return;
      case 'rollback':
        navigate('system');
        return;
      case 'steer': {
        await gateway.rpc('session.interrupt', { sessionId: effectiveSessionId });
        await submitPromptText(dispatch.text);
        return;
      }
      case 'terminal_exec': {
        if (!dispatch.command) {
          setTerminalDockOpen(true);
          setMobileSplitView('terminal');
          return;
        }
        try {
          await gateway.rest<{ approval: PendingShellApproval }>('/api/sandbox/exec', {
            method: 'POST',
            body: JSON.stringify({ command: dispatch.command, source: 'chat' }),
          });
          setTerminalDockOpen(true);
          setMobileSplitView('terminal');
          await refresh();
          showToast('Shell execution queued — Approve or Reject in AI Terminal');
        } catch (err) {
          appendLocalSystemNote(`Shell queue error: ${err instanceof Error ? err.message : String(err)}`);
        }
        return;
      }
      case 'rpc_dispatch': {
        if (dispatch.command === '/skills') return navigate('capabilities');
        if (dispatch.command === '/plugins') return navigate('capabilities');
        if (dispatch.command === '/toolsets') return navigate('capabilities');
        if (dispatch.command === '/mcp') return navigate('capabilities');
        await submitPromptText(trimmed, currentAttachments);
        return;
      }
      case 'prompt':
      default: {
        if (isStreaming) {
          setQueuedPrompts((q) => [...q, trimmed]);
          showToast('Added to prompt queue');
          return;
        }
        await submitPromptText(trimmed, currentAttachments);
      }
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    for (const f of files) {
      const reader = new FileReader();
      reader.onload = () => {
        setAttachments((prev) => [
          ...prev,
          {
            id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            name: f.name,
            mimeType: f.type || 'application/octet-stream',
            size: f.size,
            dataUrl: typeof reader.result === 'string' ? reader.result : undefined,
          },
        ]);
      };
      reader.readAsDataURL(f);
    }
    e.target.value = '';
  };

  const toggleVoiceDictation = () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const win = window as any;
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast('Speech dictation not supported in this browser');
      return;
    }
    if (isRecording && speechRecRef.current) {
      speechRecRef.current.stop();
      setIsRecording(false);
      return;
    }
    const rec = new SpeechRec();
    rec.continuous = false;
    rec.interimResults = false;
    rec.lang = data?.settings.language === 'id' ? 'id-ID' : 'en-US';
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rec.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onend = () => setIsRecording(false);
    rec.onerror = () => setIsRecording(false);
    speechRecRef.current = rec;
    setIsRecording(true);
    rec.start();
  };

  const handleReadAloud = (text: string) => {
    if (!('speechSynthesis' in window)) {
      showToast('Text-to-speech unavailable in this browser');
      return;
    }
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    window.speechSynthesis.speak(utt);
  };

  const handlePetClick = () => {
    const pool = PET_PHRASES[petAnimState] ?? PET_PHRASES.idle;
    const line = pool[Math.floor(Math.random() * pool.length)] ?? 'Ready.';
    setPetBubble(line);
    window.setTimeout(() => setPetBubble(null), 2600);
  };

  const totalSessionTokens = (session?.tokensIn ?? 0) + (session?.tokensOut ?? 0);
  const contextLimit =
    data?.models.find((m) => m.id === session?.model)?.contextWindow ?? 1048576;
  const contextPct = Math.min(100, Math.round((totalSessionTokens / contextLimit) * 1000) / 10);

  return (
    <div className="flex flex-col h-full w-full overflow-hidden">
      {/* Chat Header */}
      <header className="shrink-0 h-14 px-3 sm:px-4 border-b border-[var(--rq-outline-variant)] bg-[var(--rq-surface)] flex items-center justify-between gap-2 sm:gap-3">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            aria-label="Open navigation menu"
            className="lg:hidden min-h-[44px] min-w-[44px] -ml-1.5 flex items-center justify-center rounded-xl hover:bg-[var(--rq-surface-high)] shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => {
                setRenameDraft(session?.title ?? '');
                setShowControlSheet(true);
              }}
              className="text-left group min-w-0 max-w-full flex items-center gap-1"
            >
              <h1 className="font-display text-sm sm:text-base font-semibold truncate">
                {session?.title || 'Red Queen Session'}
              </h1>
              <ChevronDown className="w-4 h-4 shrink-0 text-[var(--rq-on-surface-variant)] group-hover:text-[var(--rq-primary)]" />
            </button>
            <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-[var(--rq-on-surface-variant)] font-mono whitespace-nowrap overflow-hidden">
              <span className="hidden sm:inline truncate">{session?.model ?? 'gemini-3.5-flash-lite'}</span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span className="shrink-0">{session?.reasoningEffort ?? 'minimal'}</span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setShowContextSheet(true)}
                className="hover:text-[var(--rq-primary)] tabular-nums whitespace-nowrap shrink-0"
              >
                {totalSessionTokens.toLocaleString()} tok
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              const next = !terminalDockOpen;
              setTerminalDockOpen(next);
              if (next) setMobileSplitView('terminal');
            }}
            aria-label="Toggle AI Terminal"
            aria-pressed={terminalDockOpen}
            className={`relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl transition-colors ${
              terminalDockOpen
                ? 'bg-[var(--rq-primary-container)] text-[var(--rq-on-primary-container)]'
                : 'hover:bg-[var(--rq-surface-high)] text-[var(--rq-on-surface-variant)]'
            }`}
          >
            <Terminal className="w-4 h-4" />
            {allPendingApprovals.length > 0 && (
              <span
                aria-label={`${allPendingApprovals.length} pending shell approvals`}
                className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[var(--rq-warning)]"
              />
            )}
          </button>
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            aria-label="Search messages"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[var(--rq-surface-high)] text-[var(--rq-on-surface-variant)]"
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowSubagentsSheet(true)}
            aria-label="Inspect active subagents"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[var(--rq-surface-high)] text-[var(--rq-on-surface-variant)]"
          >
            <Bot className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => navigate('history')}
            aria-label="Session history"
            className="hidden sm:flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl hover:bg-[var(--rq-surface-high)] text-[var(--rq-on-surface-variant)]"
          >
            <History className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Mobile Chat / Terminal Switcher when AI Terminal is open */}
      {terminalDockOpen && (
        <div className="lg:hidden shrink-0 px-3 py-1.5 border-b border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] flex items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMobileSplitView('chat')}
              className={`px-3 py-1.5 rounded-md font-medium ${
                mobileSplitView === 'chat'
                  ? 'bg-[var(--rq-primary-container)] text-[var(--rq-on-primary-container)]'
                  : 'text-[var(--rq-on-surface-variant)]'
              }`}
            >
              Chat
            </button>
            <button
              type="button"
              onClick={() => setMobileSplitView('terminal')}
              className={`px-3 py-1.5 rounded-md font-medium inline-flex items-center gap-1.5 ${
                mobileSplitView === 'terminal'
                  ? 'bg-[var(--rq-primary-container)] text-[var(--rq-on-primary-container)]'
                  : 'text-[var(--rq-on-surface-variant)]'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              AI Terminal
              {allPendingApprovals.length > 0 && (
                <span className="font-mono text-[11px] text-[var(--rq-warning)]">
                  · {allPendingApprovals.length}
                </span>
              )}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setTerminalDockOpen(false)}
            className="text-xs text-[var(--rq-on-surface-variant)] hover:text-[var(--rq-primary)] px-2 py-1"
          >
            Hide
          </button>
        </div>
      )}

      {/* Search Bar */}
      {searchOpen && (
        <div className="shrink-0 px-4 py-2 border-b border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] flex items-center gap-2">
          <Search className="w-4 h-4 text-[var(--rq-on-surface-variant)] shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search transcript, thinking traces, or tool calls…"
            aria-label="Search transcript"
            className="flex-1 bg-transparent text-sm outline-none"
          />
          {searchQuery && (
            <span className="text-xs font-mono text-[var(--rq-on-surface-variant)]">
              {filteredMessages.length} match(es)
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setSearchOpen(false);
              setSearchQuery('');
            }}
            aria-label="Close search"
            className="p-1.5 rounded-lg hover:bg-[var(--rq-surface-high)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Split Container: Chat Transcript + Embedded AI Terminal */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        <div
          className={`flex-1 min-w-0 min-h-0 flex-col overflow-hidden ${
            terminalDockOpen && mobileSplitView === 'terminal' ? 'hidden lg:flex' : 'flex'
          }`}
        >
      {/* Transcript Scroll Area */}
      <div
        className="flex-1 overflow-y-auto px-4 py-5 space-y-5"
        style={{ fontSize: `${Math.round(15 * (data?.settings.chatFontScale ?? 1))}px` }}
      >
        <div className="max-w-4xl mx-auto space-y-5">
          {filteredMessages.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <img
                src="/src/assets/images/red_queen_emblem_1798802128464.jpg"
                alt="Red Queen"
                className="w-14 h-14 rounded-2xl mx-auto object-cover border border-[var(--rq-outline-variant)]"
              />
              <h2 className="font-display text-lg font-semibold">Red Queen Agent Ready</h2>
              <p className="text-sm text-[var(--rq-on-surface-variant)] max-w-md mx-auto">
                Start a prompt, attach workspace artifacts, or type <code className="font-mono">/help</code> to view all slash commands.
              </p>
            </div>
          ) : (
            filteredMessages.map((msg) => {
              const isUser = msg.role === 'user';
              const isSystem = msg.role === 'system';
              const isBtw = msg.role === 'btw';

              if (isSystem) {
                return (
                  <div
                    key={msg.id}
                    className="rounded-xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] px-4 py-3 text-sm text-[var(--rq-on-surface-variant)]"
                  >
                    <MarkdownRenderer content={msg.content} />
                  </div>
                );
              }

              if (isUser) {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div
                      className="max-w-[85%] md:max-w-[75%] rounded-2xl px-4 py-3 space-y-2"
                      style={{
                        backgroundColor: themeResolved?.userBubbleBg ?? 'var(--rq-primary-container)',
                        color: themeResolved?.userBubbleFg ?? 'var(--rq-on-primary-container)',
                      }}
                    >
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {msg.attachments.map((att) =>
                            att.dataUrl && att.mimeType.startsWith('image/') ? (
                              <img
                                key={att.id}
                                src={att.dataUrl}
                                alt={att.name}
                                className="max-h-40 rounded-lg object-cover border border-black/20"
                              />
                            ) : (
                              <div
                                key={att.id}
                                className="text-xs font-mono px-2 py-1 rounded bg-black/15"
                              >
                                {att.name}
                              </div>
                            ),
                          )}
                        </div>
                      )}
                      <div className="whitespace-pre-wrap text-sm leading-relaxed">{msg.content}</div>
                      {data?.settings.showTimestamps && (
                        <div className="text-[11px] opacity-75 font-mono text-right">
                          {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              }

              // Assistant or BTW side-question bubble
              const showThinking =
                Boolean(msg.thinking) && data?.settings.showThinkingBlocks !== false;
              const isThinkingOpen = expandedThinking[msg.id] ?? false;

              return (
                <div
                  key={msg.id}
                  className={`space-y-2.5 ${
                    isBtw
                      ? 'rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4'
                      : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-[var(--rq-on-surface-variant)] min-w-0">
                      <img
                        src="/src/assets/images/red_queen_emblem_1798802128464.jpg"
                        alt="Red Queen"
                        className="w-5 h-5 rounded-md object-cover shrink-0"
                      />
                      <span className="font-medium text-[var(--rq-on-surface)] shrink-0">
                        {isBtw ? 'Side Answer' : 'Red Queen'}
                      </span>
                      {msg.model && (
                        <>
                          <span aria-hidden="true" className="hidden sm:inline">·</span>
                          <span className="hidden sm:inline font-mono truncate">{msg.model}</span>
                        </>
                      )}
                      {msg.isStreaming && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[var(--rq-primary)] shrink-0">Thinking…</span>
                        </>
                      )}
                    </div>

                    {!msg.isStreaming && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(msg.content).catch(() => {});
                            showToast('Copied response');
                          }}
                          aria-label="Copy message"
                          className="p-1.5 rounded-lg hover:bg-[var(--rq-surface-high)] text-[var(--rq-on-surface-variant)]"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReadAloud(msg.content)}
                          aria-label="Read message aloud"
                          className="p-1.5 rounded-lg hover:bg-[var(--rq-surface-high)] text-[var(--rq-on-surface-variant)]"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await gateway.rpc<{ session: { id: string } }>('session.branch', {
                              sessionId: effectiveSessionId,
                              messageId: msg.id,
                            });
                            await refresh();
                            if (res?.session?.id) setActiveSessionId(res.session.id);
                            showToast('Branched session from message');
                          }}
                          aria-label="Branch conversation from here"
                          className="p-1.5 rounded-lg hover:bg-[var(--rq-surface-high)] text-[var(--rq-on-surface-variant)]"
                        >
                          <GitBranch className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Collapsible Thinking / Reasoning Trace */}
                  {showThinking && (
                    <div className="rounded-xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] overflow-hidden">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedThinking((p) => ({ ...p, [msg.id]: !isThinkingOpen }))
                        }
                        className="w-full px-3 py-2 flex items-center justify-between text-xs text-[var(--rq-on-surface-variant)] hover:bg-[var(--rq-surface-container)]"
                      >
                        <span className="flex items-center gap-2 font-medium">
                          <Sparkles className="w-3.5 h-3.5 text-[var(--rq-primary)]" />
                          Reasoning Trace
                        </span>
                        {isThinkingOpen ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </button>
                      {isThinkingOpen && (
                        <div className="px-3 pb-3 pt-1 text-xs font-mono text-[var(--rq-on-surface-variant)] whitespace-pre-wrap [overflow-wrap:anywhere] border-t border-[var(--rq-outline-variant)]">
                          {msg.thinking}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Tool Calls */}
                  {msg.toolCalls && msg.toolCalls.length > 0 && (
                    <div className="space-y-1.5">
                      {msg.toolCalls.map((tc) => {
                        const open = expandedTools[tc.id] ?? false;
                        return (
                          <div
                            key={tc.id}
                            className="rounded-xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedTools((p) => ({ ...p, [tc.id]: !open }))
                              }
                              className="w-full px-3 py-2 flex items-center justify-between text-xs hover:bg-[var(--rq-surface-high)]"
                            >
                              <span className="flex items-center gap-2 font-mono min-w-0">
                                <Wrench className="w-3.5 h-3.5 text-[var(--rq-primary)] shrink-0" />
                                <span className="font-medium text-[var(--rq-on-surface)] truncate">
                                  {tc.name}
                                </span>
                                <span className="text-[var(--rq-on-surface-variant)] shrink-0">
                                  · {tc.status}
                                  {tc.durationMs !== undefined ? ` · ${tc.durationMs}ms` : ''}
                                </span>
                              </span>
                              {open ? (
                                <ChevronDown className="w-4 h-4" />
                              ) : (
                                <ChevronRight className="w-4 h-4" />
                              )}
                            </button>
                            {open && (
                              <div className="px-3 py-2 border-t border-[var(--rq-outline-variant)] space-y-2 text-xs font-mono">
                                <div>
                                  <div className="text-[var(--rq-on-surface-variant)] mb-0.5">
                                    Arguments
                                  </div>
                                  <pre className="p-2 rounded bg-[var(--rq-surface-low)] overflow-x-auto">
                                    {JSON.stringify(tc.args, null, 2)}
                                  </pre>
                                </div>
                                {tc.result && (
                                  <div>
                                    <div className="text-[var(--rq-on-surface-variant)] mb-0.5">
                                      Output
                                    </div>
                                    <pre className="p-2 rounded bg-[var(--rq-surface-low)] overflow-x-auto max-h-52">
                                      {tc.result}
                                    </pre>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Main Markdown Body */}
                  {msg.content && (
                    <div className="text-[var(--rq-on-surface)]">
                      <MarkdownRenderer content={msg.content} />
                    </div>
                  )}

                  {msg.error && (
                    <div className="text-xs text-[var(--rq-error)] bg-[var(--rq-surface-container)] border border-[var(--rq-outline-variant)] rounded-xl px-3 py-2 break-words [overflow-wrap:anywhere]">
                      {msg.error}
                    </div>
                  )}
                </div>
              );
            })
          )}
          <div ref={listEndRef} />
        </div>
      </div>

      {/* Petdex Companion Strip + Composer */}
      <div className="shrink-0 border-t border-[var(--rq-outline-variant)] bg-[var(--rq-surface)] px-4 pt-2 pb-3">
        <div className="max-w-4xl mx-auto space-y-2 relative">
          {/* Slash Autocomplete Menu */}
          {slashSuggestions.length > 0 && (
            <div className="rounded-xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-high)] shadow-lg overflow-hidden divide-y divide-[var(--rq-outline-variant)]">
              {slashSuggestions.map((item) => (
                <button
                  key={item.command}
                  type="button"
                  onClick={() => setInput(`${item.command} `)}
                  className="w-full px-3 py-2 flex items-center justify-between text-left hover:bg-[var(--rq-surface-highest)] text-sm"
                >
                  <span className="font-mono text-[var(--rq-primary)] font-medium">
                    {item.command} {item.argsHint ?? ''}
                  </span>
                  <span className="text-xs text-[var(--rq-on-surface-variant)] truncate ml-4">
                    {item.description}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Pending Shell Execution Approvals */}
          {pendingChatShellApprovals.length > 0 && (
            <div
              data-testid="chat-shell-approvals"
              className={`space-y-2 ${terminalDockOpen ? 'lg:hidden' : ''}`}
            >
              {pendingChatShellApprovals.map((appr) => {
                const isBusy = resolvingApprovalId === appr.id;
                return (
                  <div
                    key={appr.id}
                    className="rounded-xl border border-[var(--rq-warning)] bg-[var(--rq-surface-container)] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 text-xs font-medium text-[var(--rq-on-surface)]">
                        <ShieldAlert className="w-4 h-4 shrink-0 text-[var(--rq-warning)]" />
                        <span>Approve Shell Execution ({appr.source})</span>
                      </div>
                      <pre className="px-2.5 py-1.5 rounded-lg bg-[var(--rq-surface-low)] font-mono text-xs text-[var(--rq-on-surface)] whitespace-pre-wrap break-all max-h-24 overflow-y-auto">
                        {appr.kind === 'code' && appr.code ? appr.code : `$ ${appr.command}`}
                      </pre>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setResolvingApprovalId(appr.id);
                          try {
                            await gateway.rest(`/api/sandbox/approvals/${encodeURIComponent(appr.id)}/resolve`, {
                              method: 'POST',
                              body: JSON.stringify({ decision: 'reject' }),
                            });
                            if (appr.source === 'chat') {
                              appendLocalSystemNote(`**Shell Rejected** \`$ ${appr.command}\``);
                            }
                            showToast('Shell execution rejected');
                          } finally {
                            setResolvingApprovalId(null);
                          }
                        }}
                        className="min-h-[44px] px-3.5 rounded-xl border border-[var(--rq-error)] text-[var(--rq-error)] hover:bg-[var(--rq-surface-high)] text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setResolvingApprovalId(appr.id);
                          try {
                            const res = await gateway.rest<{
                              ok: boolean;
                              record?: SandboxExecRecord;
                              error?: string;
                            }>(`/api/sandbox/approvals/${encodeURIComponent(appr.id)}/resolve`, {
                              method: 'POST',
                              body: JSON.stringify({ decision: 'approve' }),
                            });
                            if (appr.source === 'chat' && res.record) {
                              const outText =
                                [res.record.stdout, res.record.stderr].filter(Boolean).join('\n') ||
                                res.error ||
                                '(no output)';
                              appendLocalSystemNote(
                                `**Sandbox Exec** \`$ ${appr.command}\` (exit ${res.record.exitCode ?? 'null'} · ${res.record.durationMs}ms)\n\`\`\`\n${outText}\n\`\`\``,
                              );
                            }
                          } finally {
                            setResolvingApprovalId(null);
                          }
                        }}
                        className="min-h-[44px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] hover:opacity-90 text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Approve</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Queued Prompts Strip */}
          {queuedPrompts.length > 0 && (
            <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[var(--rq-surface-container)] text-xs text-[var(--rq-on-surface-variant)]">
              <span>{queuedPrompts.length} prompt(s) queued after active turn</span>
              <button
                type="button"
                onClick={() => setQueuedPrompts([])}
                className="text-[var(--rq-error)] hover:underline"
              >
                Clear queue
              </button>
            </div>
          )}

          {/* Attachments Preview */}
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="flex items-center gap-2 px-2.5 py-1 rounded-lg border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] text-xs"
                >
                  <span className="truncate max-w-[160px] font-mono">{att.name}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachments((prev) => prev.filter((x) => x.id !== att.id))
                    }
                    aria-label={`Remove ${att.name}`}
                    className="hover:text-[var(--rq-error)]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Petdex Animated Companion */}
          {data?.settings.petCompanionInChat && activePet?.enabled && (
            <div className="flex items-center justify-between px-1">
              <button
                type="button"
                onClick={handlePetClick}
                className="inline-flex items-center gap-2.5 group text-left"
                aria-label={`Interact with ${activePet.name}`}
              >
                <PetSpriteCanvas pet={activePet} state={petAnimState} sizePx={36} />
                <div className="text-xs">
                  <span className="font-medium text-[var(--rq-on-surface)]">{activePet.name}</span>
                  <span className="text-[var(--rq-on-surface-variant)] ml-2">
                    {petBubble || activePet.mood}
                  </span>
                </div>
              </button>
              <button
                type="button"
                onClick={() => navigate('pet')}
                className="text-xs text-[var(--rq-on-surface-variant)] hover:text-[var(--rq-primary)]"
              >
                Petdex
              </button>
            </div>
          )}

          {/* Main Input Box — clean balanced layout on mobile & desktop */}
          <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] p-2.5 space-y-2">
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  !e.shiftKey &&
                  data?.settings.enterToSend !== false
                ) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Message Red Queen Agent…"
              aria-label="Message Red Queen Agent"
              className="w-full bg-transparent resize-none outline-none text-sm leading-relaxed px-1"
            />

            {/* Missing Provider API Key Prompt */}
            {activeProviderStatus && !activeProviderStatus.configured && (
              <button
                type="button"
                onClick={() => navigate('providers')}
                className="w-full h-8 px-3 rounded-lg border border-[var(--rq-warning)] text-[var(--rq-warning)] hover:bg-[var(--rq-surface-high)] text-xs font-medium text-left truncate"
              >
                Configure {activeProviderStatus.name} API key in Providers
              </button>
            )}

            {/* Balanced Toolbar: Model + Effort on left (full row on xs), Actions + Send cleanly aligned */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t border-[var(--rq-outline-variant)]">
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <select
                  aria-label="Select model"
                  value={session?.model ?? 'gemini-3.5-flash-lite'}
                  onChange={async (e) => {
                    await gateway.rpc('session.mutate', {
                      sessionId: effectiveSessionId,
                      operation: 'model',
                      model: e.target.value,
                    });
                    await refresh();
                  }}
                  className="h-9 px-2.5 rounded-xl bg-[var(--rq-surface-container)] border border-[var(--rq-outline-variant)] text-xs font-mono min-w-0 flex-1 sm:max-w-[230px] truncate"
                >
                  {groupedModels.map((grp) => {
                    const pStatus = (data?.providers ?? []).find((p) => p.id === grp.id);
                    const needsKey = grp.id !== 'google-gemini' && pStatus && !pStatus.configured;
                    return (
                      <optgroup
                        key={grp.id}
                        label={`${grp.label}${needsKey ? ' (Add Key)' : ''}`}
                      >
                        {grp.models.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
                </select>

                <select
                  aria-label="Select reasoning effort"
                  value={session?.reasoningEffort ?? 'minimal'}
                  onChange={async (e) => {
                    await gateway.rpc('session.mutate', {
                      sessionId: effectiveSessionId,
                      operation: 'model',
                      reasoningEffort: e.target.value,
                    });
                    await refresh();
                  }}
                  className="h-9 px-2 rounded-xl bg-[var(--rq-surface-container)] border border-[var(--rq-outline-variant)] text-xs font-mono shrink-0"
                >
                  {REASONING_LEVELS.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-1.5 shrink-0">
                <div className="flex items-center gap-1">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={handleFileSelect}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Attach files or images"
                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl hover:bg-[var(--rq-surface-high)] text-[var(--rq-on-surface-variant)]"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={toggleVoiceDictation}
                    aria-label={isRecording ? 'Stop voice input' : 'Start voice input'}
                    className={`min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl hover:bg-[var(--rq-surface-high)] ${
                      isRecording ? 'text-[var(--rq-error)]' : 'text-[var(--rq-on-surface-variant)]'
                    }`}
                  >
                    {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  {isStreaming && (
                    <button
                      type="button"
                      onClick={() =>
                        gateway.rpc('session.interrupt', { sessionId: effectiveSessionId })
                      }
                      aria-label="Stop generation"
                      className="h-9 px-3 rounded-xl bg-[var(--rq-surface-high)] text-[var(--rq-error)] border border-[var(--rq-outline-variant)] text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>Stop</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSend}
                    disabled={!input.trim() && attachments.length === 0}
                    aria-label="Send message"
                    className="h-9 px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40 transition-opacity"
                  >
                    <ArrowUp className="w-4 h-4" />
                    <span>{isStreaming ? 'Queue' : 'Send'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
        </div>

        {/* Embedded AI Autonomous Terminal Dock */}
        {terminalDockOpen && (
          <div
            className={`w-full lg:w-[440px] xl:w-[490px] lg:shrink-0 min-h-0 flex-col lg:border-l border-[var(--rq-outline-variant)] overflow-hidden ${
              mobileSplitView === 'terminal' ? 'flex flex-1 lg:flex-initial' : 'hidden lg:flex'
            }`}
          >
            <ChatAgentTerminal
              sessionId={effectiveSessionId}
              isStreaming={isStreaming}
              onSendAiTerminalPrompt={async (directive) => {
                const promptText = `[Terminal Directive] ${directive}`;
                if (isStreaming) {
                  setQueuedPrompts((q) => [...q, promptText]);
                  showToast('Terminal directive queued');
                } else {
                  await submitPromptText(promptText);
                }
              }}
              onClose={() => setTerminalDockOpen(false)}
            />
          </div>
        )}
      </div>

      {/* Session Control Sheet */}
      {showControlSheet && session && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="max-w-md w-full rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold">Session Controls</h2>
              <button
                type="button"
                onClick={() => setShowControlSheet(false)}
                aria-label="Close session controls"
                className="p-1.5 rounded-lg hover:bg-[var(--rq-surface-high)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2">
              <label className="text-xs text-[var(--rq-on-surface-variant)]" htmlFor="sess-rename">
                Session Title
              </label>
              <div className="flex gap-2">
                <input
                  id="sess-rename"
                  type="text"
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
                />
                <button
                  type="button"
                  onClick={async () => {
                    await gateway.rpc('session.mutate', {
                      sessionId: session.id,
                      operation: 'rename',
                      title: renameDraft,
                    });
                    await refresh();
                    setShowControlSheet(false);
                  }}
                  className="px-3 py-2 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium"
                >
                  Save
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={async () => {
                  const res = await gateway.rpc<{ session: { id: string } }>('session.branch', {
                    sessionId: session.id,
                  });
                  await refresh();
                  if (res?.session?.id) setActiveSessionId(res.session.id);
                  setShowControlSheet(false);
                }}
                className="px-3 py-2.5 rounded-xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] hover:bg-[var(--rq-surface-high)] text-xs font-medium flex items-center gap-2"
              >
                <GitBranch className="w-4 h-4" /> Branch Session
              </button>
              <button
                type="button"
                onClick={async () => {
                  await gateway.rpc('session.compress', { sessionId: session.id });
                  await refresh();
                  setShowControlSheet(false);
                }}
                className="px-3 py-2.5 rounded-xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] hover:bg-[var(--rq-surface-high)] text-xs font-medium flex items-center gap-2"
              >
                <Minimize2 className="w-4 h-4" /> Compress Context
              </button>
              <button
                type="button"
                onClick={() => {
                  const md = messages.map((m) => `### ${m.role}\n\n${m.content}`).join('\n\n');
                  const blob = new Blob([md], { type: 'text/markdown' });
                  const u = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = u;
                  a.download = `${session.id}.md`;
                  a.click();
                  URL.revokeObjectURL(u);
                }}
                className="px-3 py-2.5 rounded-xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] hover:bg-[var(--rq-surface-high)] text-xs font-medium flex items-center gap-2"
              >
                <Download className="w-4 h-4" /> Export Markdown
              </button>
              <button
                type="button"
                onClick={async () => {
                  await gateway.rpc('session.archive', { sessionId: session.id, archived: true });
                  await refresh();
                  setShowControlSheet(false);
                  navigate('history');
                }}
                className="px-3 py-2.5 rounded-xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] hover:bg-[var(--rq-surface-high)] text-xs font-medium flex items-center gap-2"
              >
                <Archive className="w-4 h-4" /> Archive
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Context Breakdown Sheet */}
      {showContextSheet && session && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="max-w-md w-full rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold">Context Window Breakdown</h2>
              <button
                type="button"
                onClick={() => setShowContextSheet(false)}
                aria-label="Close context breakdown"
                className="p-1.5 rounded-lg hover:bg-[var(--rq-surface-high)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-[var(--rq-on-surface-variant)]">Input Tokens</span>
                <span className="font-mono">{session.tokensIn.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--rq-on-surface-variant)]">Output Tokens</span>
                <span className="font-mono">{session.tokensOut.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--rq-on-surface-variant)]">Context Window Capacity</span>
                <span className="font-mono">{contextLimit.toLocaleString()}</span>
              </div>
              <div className="w-full h-2 rounded-full bg-[var(--rq-surface-highest)] overflow-hidden mt-2">
                <div
                  className="h-full bg-[var(--rq-primary)]"
                  style={{ width: `${Math.max(2, contextPct)}%` }}
                />
              </div>
              <div className="text-xs text-[var(--rq-on-surface-variant)] font-mono">
                {contextPct}% utilized
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Subagents Inspection Sheet */}
      {showSubagentsSheet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="max-w-lg w-full rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold">Subagents & Background Workers</h2>
              <button
                type="button"
                onClick={() => setShowSubagentsSheet(false)}
                aria-label="Close subagents modal"
                className="p-1.5 rounded-lg hover:bg-[var(--rq-surface-high)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {(data?.subagents ?? []).length === 0 ? (
              <p className="text-sm text-[var(--rq-on-surface-variant)] py-4">
                No background subagents running. Use <code className="font-mono">/bg &lt;task&gt;</code> in chat to spawn one.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-80 overflow-y-auto">
                {(data?.subagents ?? []).map((sub) => (
                  <div
                    key={sub.id}
                    className="rounded-xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">{sub.name}</span>
                      <span className="font-mono text-[var(--rq-primary)]">{sub.status}</span>
                    </div>
                    <p className="text-xs text-[var(--rq-on-surface-variant)]">{sub.task}</p>
                    {sub.tail.length > 0 && (
                      <pre className="text-[11px] font-mono bg-[var(--rq-surface-container)] p-2 rounded max-h-28 overflow-y-auto whitespace-pre-wrap">
                        {sub.tail[sub.tail.length - 1]}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
