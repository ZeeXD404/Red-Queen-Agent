export type PetSlashAction =
  | { kind: 'open_settings' }
  | { kind: 'disable' }
  | { kind: 'select'; slug: string }
  | { kind: 'set_scale'; scale: number }
  | { kind: 'invalid_scale'; raw: string };

export type SlashDispatchResult =
  | { kind: 'prompt' }
  | { kind: 'interrupt' }
  | { kind: 'stop' }
  | { kind: 'new_session' }
  | { kind: 'clear' }
  | { kind: 'help' }
  | { kind: 'model_switch'; raw: string }
  | { kind: 'reasoning_switch'; level: string }
  | { kind: 'session_branch'; title?: string }
  | { kind: 'compress'; focusTopic: string }
  | { kind: 'undo'; count: number }
  | { kind: 'retry' }
  | { kind: 'steer'; text: string }
  | { kind: 'background'; text: string }
  | { kind: 'side_question'; question: string }
  | { kind: 'queue_prompt'; displayContent: string }
  | { kind: 'queue_manage'; verb: string }
  | { kind: 'title'; title: string }
  | { kind: 'status' }
  | { kind: 'usage' }
  | { kind: 'save' }
  | { kind: 'open_history' }
  | { kind: 'update' }
  | { kind: 'reload_mcp'; confirm: boolean; always: boolean }
  | { kind: 'reload_skills' }
  | { kind: 'rollback'; arg: string }
  | { kind: 'agents'; arg: string }
  | { kind: 'pet'; action: PetSlashAction }
  | { kind: 'hatch'; prompt: string }
  | { kind: 'terminal_exec'; command: string }
  | { kind: 'rpc_dispatch'; command: string; arg: string };

export interface SlashCommandCatalogEntry {
  command: string;
  aliases?: string[];
  argsHint?: string;
  description: string;
  category: 'Session' | 'Model' | 'Control' | 'Tools' | 'Petdex';
}

export const SLASH_COMMAND_CATALOG: SlashCommandCatalogEntry[] = [
  { command: '/help', description: 'List available Red Queen slash commands', category: 'Session' },
  { command: '/new', aliases: ['/reset'], description: 'Start a fresh conversation session', category: 'Session' },
  { command: '/clear', description: 'Clear current view or start fresh session', category: 'Session' },
  { command: '/history', aliases: ['/resume'], description: 'Open conversation history', category: 'Session' },
  { command: '/title', argsHint: '<name>', description: 'Rename the active session', category: 'Session' },
  { command: '/branch', aliases: ['/fork'], argsHint: '[title]', description: 'Fork the active conversation into a new branch', category: 'Session' },
  { command: '/compress', argsHint: '[focus]', description: 'Summarize and compact context window', category: 'Session' },
  { command: '/save', aliases: ['/export'], description: 'Export conversation transcript', category: 'Session' },
  { command: '/status', description: 'Inspect current gateway & session telemetry', category: 'Session' },
  { command: '/usage', description: 'Show token and cost breakdown for this session', category: 'Session' },
  { command: '/model', argsHint: '<model-id>', description: 'Hot-swap active LLM model', category: 'Model' },
  { command: '/reasoning', argsHint: '<minimal|low|medium|high|xhigh>', description: 'Adjust model reasoning effort', category: 'Model' },
  { command: '/personality', argsHint: '<style>', description: 'Adjust active agent persona instructions', category: 'Model' },
  { command: '/stop', description: 'Stop active generation and background processes', category: 'Control' },
  { command: '/interrupt', description: 'Interrupt current streaming turn', category: 'Control' },
  { command: '/steer', aliases: ['/s'], argsHint: '<instruction>', description: 'Redirect an active turn mid-flight', category: 'Control' },
  { command: '/btw', argsHint: '<question>', description: 'Ask a context-aware side question without mutating history', category: 'Control' },
  { command: '/bg', argsHint: '<prompt>', description: 'Dispatch prompt in background worker', category: 'Control' },
  { command: '/queue', aliases: ['/q'], argsHint: '<prompt>', description: 'Queue prompt to run after active turn', category: 'Control' },
  { command: '/undo', argsHint: '[count]', description: 'Rewind latest turn(s)', category: 'Control' },
  { command: '/retry', description: 'Rewind and resubmit latest user turn', category: 'Control' },
  { command: '/rollback', argsHint: '[list|restore <id>]', description: 'Inspect or restore workspace checkpoints', category: 'Tools' },
  { command: '/agents', aliases: ['/tasks'], argsHint: '[pause|resume]', description: 'Inspect active subagents or toggle delegation', category: 'Tools' },
  { command: '/reload', argsHint: '<mcp|skills>', description: 'Reload MCP servers or skills catalog', category: 'Tools' },
  { command: '/skills', description: 'List active agent skills', category: 'Tools' },
  { command: '/plugins', description: 'List installed plugins', category: 'Tools' },
  { command: '/toolsets', description: 'List configured toolsets', category: 'Tools' },
  { command: '/mcp', description: 'Inspect MCP server connections', category: 'Tools' },
  { command: '/terminal', aliases: ['/sh', '/run'], argsHint: '[command]', description: 'Execute a sandboxed workspace command or open Sandbox Terminal', category: 'Tools' },
  { command: '/update', description: 'Check or apply Red Queen runtime updates', category: 'Tools' },
  { command: '/pet', argsHint: '[slug|off|scale <n>]', description: 'Control Petdex companion or open settings', category: 'Petdex' },
  { command: '/hatch', argsHint: '[prompt]', description: 'Open Petdex creator to hatch a new companion', category: 'Petdex' },
];

const QUEUE_STANDALONE_VERBS = new Set(['list', 'ls', 'show', 'clear']);
const QUEUE_INDEX_VERBS = new Set(['edit', 'set', 'rm', 'remove', 'delete', 'del', 'pop', 'move']);

function detectQueueManagementVerb(arg: string): string | null {
  const tokens = arg
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const verb = tokens[0];
  if (!verb) return null;
  if (QUEUE_STANDALONE_VERBS.has(verb) && tokens.length === 1) return verb;
  if (QUEUE_INDEX_VERBS.has(verb) && (tokens.length === 1 || /^\d+$/.test(tokens[1] ?? ''))) {
    return verb;
  }
  return null;
}

function parsePetAction(arg: string): PetSlashAction {
  const trimmed = arg.trim();
  if (!trimmed) return { kind: 'open_settings' };
  if (trimmed.toLowerCase() === 'off') return { kind: 'disable' };
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens[0]?.toLowerCase() === 'scale') {
    const raw = tokens[1] ?? '';
    const parsed = Number(raw);
    if (raw && Number.isFinite(parsed) && parsed > 0) {
      return { kind: 'set_scale', scale: parsed };
    }
    return { kind: 'invalid_scale', raw };
  }
  if (tokens.length === 1) {
    const bareScale = Number(tokens[0]);
    if (Number.isFinite(bareScale) && bareScale > 0) {
      return { kind: 'set_scale', scale: bareScale };
    }
  }
  return { kind: 'select', slug: trimmed };
}

export function dispatchSlashCommand(rawInput: string): SlashDispatchResult {
  const trimmed = rawInput.trim();
  if (!trimmed.startsWith('/')) {
    return { kind: 'prompt' };
  }

  const spaceIdx = trimmed.search(/\s/);
  const cmd = (spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)).toLowerCase();
  const arg = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx + 1).trim();

  switch (cmd) {
    case '/help':
      return { kind: 'help' };
    case '/new':
    case '/reset':
      return { kind: 'new_session' };
    case '/clear':
      return { kind: 'clear' };
    case '/stop':
      return { kind: 'stop' };
    case '/interrupt':
      return { kind: 'interrupt' };
    case '/model':
      return { kind: 'model_switch', raw: trimmed };
    case '/reasoning':
      return { kind: 'reasoning_switch', level: arg };
    case '/branch':
    case '/fork':
      return { kind: 'session_branch', title: arg || undefined };
    case '/compress':
      return { kind: 'compress', focusTopic: arg };
    case '/undo': {
      const parsed = arg ? parseInt(arg, 10) : 1;
      return { kind: 'undo', count: Number.isFinite(parsed) && parsed > 0 ? parsed : 1 };
    }
    case '/retry':
      return { kind: 'retry' };
    case '/steer':
    case '/s':
      return arg ? { kind: 'steer', text: arg } : { kind: 'prompt' };
    case '/bg':
      return arg ? { kind: 'background', text: arg } : { kind: 'prompt' };
    case '/btw':
      return arg ? { kind: 'side_question', question: arg } : { kind: 'prompt' };
    case '/queue':
    case '/q': {
      if (!arg) return { kind: 'queue_manage', verb: 'list' };
      const mgmtVerb = detectQueueManagementVerb(arg);
      if (mgmtVerb) return { kind: 'queue_manage', verb: mgmtVerb };
      return { kind: 'queue_prompt', displayContent: arg };
    }
    case '/title':
      return { kind: 'title', title: arg };
    case '/status':
      return { kind: 'status' };
    case '/usage':
      return { kind: 'usage' };
    case '/save':
    case '/export':
      return { kind: 'save' };
    case '/history':
    case '/resume':
      return { kind: 'open_history' };
    case '/update':
      return { kind: 'update' };
    case '/reload': {
      const lower = arg.toLowerCase();
      if (lower.startsWith('mcp')) {
        return {
          kind: 'reload_mcp',
          confirm: lower.includes('now'),
          always: lower.includes('always'),
        };
      }
      if (lower.startsWith('skills')) {
        return { kind: 'reload_skills' };
      }
      return { kind: 'rpc_dispatch', command: cmd, arg };
    }
    case '/rollback':
      return { kind: 'rollback', arg };
    case '/agents':
    case '/tasks':
      return { kind: 'agents', arg };
    case '/pet':
      return { kind: 'pet', action: parsePetAction(arg) };
    case '/terminal':
    case '/sh':
    case '/run':
      return { kind: 'terminal_exec', command: arg };
    case '/hatch':
      return { kind: 'hatch', prompt: arg };
    default:
      return { kind: 'rpc_dispatch', command: cmd, arg };
  }
}
