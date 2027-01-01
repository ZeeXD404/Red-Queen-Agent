import path from 'path';
import type { EnvVarItem } from './types';

export const SANDBOX_BUILTINS = new Set(['help', 'clear', 'cd']);

export const ALLOWED_SANDBOX_BINARIES = new Set([
  'ls',
  'pwd',
  'cat',
  'head',
  'tail',
  'wc',
  'grep',
  'find',
  'mkdir',
  'touch',
  'cp',
  'mv',
  'rm',
  'echo',
  'printf',
  'date',
  'uname',
  'stat',
  'sort',
  'uniq',
  'diff',
  'node',
  'tsx',
  'npx',
  'python3',
  'python',
  'git',
]);

const HIGH_RISK_BINARIES = new Set(['rm', 'mv', 'npx']);
const ALLOWED_GIT_SUBCOMMANDS = new Set([
  'status',
  'log',
  'diff',
  'show',
  'branch',
  'init',
  'add',
  'commit',
  'rev-parse',
]);
const HIGH_RISK_GIT_SUBCOMMANDS = new Set(['reset', 'clean']);

const PATH_FREE_FLAGS_BINARIES = new Set(['echo', 'printf', 'date', 'uname', 'pwd']);
const CODE_EVAL_BINARIES = new Set(['node', 'tsx', 'python3', 'python']);
const SENSITIVE_ENV_KEY_RE =
  /GEMINI_API_KEY|OPENROUTER_API_KEY|GROQ_API_KEY|XAI_API_KEY|GROK_API_KEY|ANTHROPIC_API_KEY|OPENAI_API_KEY|API_KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL|PRIVATE_KEY|AUTH/i;

export interface TokenizeResult {
  ok: boolean;
  tokens: string[];
  error?: string;
}

export interface ConfinedPathResult {
  ok: boolean;
  absPath: string;
  relPath: string;
  error?: string;
}

export interface ValidatedSandboxPlan {
  ok: boolean;
  kind: 'builtin' | 'exec';
  bin: string;
  args: string[];
  riskLevel: 'low' | 'high';
  nextCwdRel?: string;
  error?: string;
}

/**
 * Tokenizes a command line string into argv tokens without passing anything to a shell.
 * Rejects unquoted shell chaining, piping, redirection, and subshell operators.
 */
export function tokenizeShellArgs(raw: string): TokenizeResult {
  const input = raw.trim();
  if (!input) {
    return { ok: false, tokens: [], error: 'Empty command' };
  }
  if (/[\r\n\0]/.test(input)) {
    return { ok: false, tokens: [], error: 'Multi-line or null-byte commands are blocked in sandbox' };
  }

  const tokens: string[] = [];
  let current = '';
  let quote: "'" | '"' | null = null;
  let tokenStarted = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    const next = input[i + 1] ?? '';

    if (quote === "'") {
      if (ch === "'") {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (quote === '"') {
      if (ch === '"') {
        quote = null;
      } else if (ch === '\\' && (next === '"' || next === '\\' || next === '$' || next === '`')) {
        current += next;
        i++;
      } else {
        current += ch;
      }
      continue;
    }

    // Outside quotes: block shell metacharacters, piping, redirection, subshells
    if (ch === ';' || ch === '|' || ch === '&' || ch === '>' || ch === '<' || ch === '`') {
      return {
        ok: false,
        tokens: [],
        error: `Shell operator "${ch}" is blocked inside the confined execution sandbox`,
      };
    }
    if (ch === '$' && (next === '(' || next === '{')) {
      return {
        ok: false,
        tokens: [],
        error: 'Shell variable/command substitution is blocked inside the confined sandbox',
      };
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      tokenStarted = true;
      continue;
    }

    if (ch === '\\' && i + 1 < input.length) {
      current += next;
      tokenStarted = true;
      i++;
      continue;
    }

    if (/\s/.test(ch)) {
      if (tokenStarted) {
        tokens.push(current);
        current = '';
        tokenStarted = false;
      }
      continue;
    }

    current += ch;
    tokenStarted = true;
  }

  if (quote !== null) {
    return { ok: false, tokens: [], error: `Unterminated ${quote} quote in command` };
  }

  if (tokenStarted) {
    tokens.push(current);
  }

  return { ok: true, tokens };
}

export function resolveConfinedPath(
  workspaceRoot: string,
  currentRelCwd: string,
  targetPath: string,
): ConfinedPathResult {
  const normRoot = path.resolve(workspaceRoot);
  const cleanCurrent = (currentRelCwd || '').replace(/^\/+/, '');
  const baseDir = path.resolve(normRoot, cleanCurrent);

  if (baseDir !== normRoot && !baseDir.startsWith(normRoot + path.sep)) {
    return {
      ok: false,
      absPath: normRoot,
      relPath: '',
      error: 'Current working directory escapes workspace root',
    };
  }

  const trimmed = targetPath.trim();
  if (!trimmed || trimmed === '.') {
    const rel = path.relative(normRoot, baseDir).replace(/\\/g, '/');
    return { ok: true, absPath: baseDir, relPath: rel };
  }

  if (trimmed.startsWith('/') || trimmed.startsWith('~') || trimmed.includes('\0')) {
    return {
      ok: false,
      absPath: normRoot,
      relPath: '',
      error: `Absolute or home path "${trimmed}" escapes workspace sandbox`,
    };
  }

  const resolved = path.resolve(baseDir, trimmed);
  if (resolved !== normRoot && !resolved.startsWith(normRoot + path.sep)) {
    return {
      ok: false,
      absPath: normRoot,
      relPath: '',
      error: `Path "${trimmed}" escapes workspace sandbox`,
    };
  }

  const relPath = path.relative(normRoot, resolved).replace(/\\/g, '/');
  return { ok: true, absPath: resolved, relPath };
}

function validatePathCandidate(
  arg: string,
  workspaceRoot: string,
  currentRelCwd: string,
): string | null {
  if (!arg) return null;
  if (arg.startsWith('~')) {
    return `Home path "${arg}" escapes workspace sandbox`;
  }
  if (arg.startsWith('/')) {
    return `Absolute host path "${arg}" is blocked; use relative workspace paths`;
  }
  if (arg.includes('..')) {
    const check = resolveConfinedPath(workspaceRoot, currentRelCwd, arg);
    if (!check.ok) {
      return check.error ?? `Path "${arg}" escapes workspace sandbox`;
    }
  }
  return null;
}

export function validateSandboxCommand(
  rawCommand: string,
  workspaceRoot: string,
  currentRelCwd: string,
): ValidatedSandboxPlan {
  const tokenized = tokenizeShellArgs(rawCommand);
  if (!tokenized.ok || tokenized.tokens.length === 0) {
    return {
      ok: false,
      kind: 'exec',
      bin: '',
      args: [],
      riskLevel: 'low',
      error: tokenized.error ?? 'Empty command',
    };
  }

  const [rawBin, ...args] = tokenized.tokens;
  const bin = rawBin!.trim();

  if (SANDBOX_BUILTINS.has(bin)) {
    if (bin === 'cd') {
      const target = args[0] ?? '';
      if (!target || target === '~') {
        return { ok: true, kind: 'builtin', bin: 'cd', args: [], riskLevel: 'low', nextCwdRel: '' };
      }
      const res = resolveConfinedPath(workspaceRoot, currentRelCwd, target);
      if (!res.ok) {
        return { ok: false, kind: 'builtin', bin: 'cd', args, riskLevel: 'low', error: res.error };
      }
      return {
        ok: true,
        kind: 'builtin',
        bin: 'cd',
        args,
        riskLevel: 'low',
        nextCwdRel: res.relPath,
      };
    }
    return { ok: true, kind: 'builtin', bin, args, riskLevel: 'low' };
  }

  if (bin.includes('/') || bin.includes('\\')) {
    return {
      ok: false,
      kind: 'exec',
      bin,
      args,
      riskLevel: 'low',
      error: `Direct binary path "${bin}" is not permitted; use an allowlisted command name`,
    };
  }

  if (!ALLOWED_SANDBOX_BINARIES.has(bin)) {
    return {
      ok: false,
      kind: 'exec',
      bin,
      args,
      riskLevel: 'low',
      error: `Command "${bin}" is not in the sandbox allowlist. Run "help" to list allowed commands.`,
    };
  }

  let riskLevel: 'low' | 'high' = HIGH_RISK_BINARIES.has(bin) ? 'high' : 'low';

  if (bin === 'git') {
    const sub = args.find((a) => !a.startsWith('-'));
    if (args.some((a) => a === '-c' || a.startsWith('--exec') || a.startsWith('--upload-pack'))) {
      return {
        ok: false,
        kind: 'exec',
        bin,
        args,
        riskLevel: 'low',
        error: 'Blocked potentially unsafe git execution flag',
      };
    }
    if (sub && !ALLOWED_GIT_SUBCOMMANDS.has(sub) && !HIGH_RISK_GIT_SUBCOMMANDS.has(sub)) {
      return {
        ok: false,
        kind: 'exec',
        bin,
        args,
        riskLevel: 'low',
        error: `Git subcommand "${sub}" is not permitted in workspace sandbox`,
      };
    }
    if (sub && HIGH_RISK_GIT_SUBCOMMANDS.has(sub)) {
      riskLevel = 'high';
    }
  }

  // Path confinement validation on arguments
  let skipNextInlineCode = false;
  let patternConsumed = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;

    if (skipNextInlineCode) {
      skipNextInlineCode = false;
      continue;
    }

    if (CODE_EVAL_BINARIES.has(bin) && (arg === '-e' || arg === '--eval' || arg === '-c' || arg === '-p')) {
      skipNextInlineCode = true;
      continue;
    }

    if (PATH_FREE_FLAGS_BINARIES.has(bin)) {
      continue;
    }

    if (bin === 'grep' && !arg.startsWith('-') && !patternConsumed) {
      patternConsumed = true;
      continue;
    }

    if (arg.startsWith('-')) {
      // Check flag=value forms like --file=/etc/passwd
      const eqIdx = arg.indexOf('=');
      if (eqIdx !== -1) {
        const val = arg.slice(eqIdx + 1);
        const err = validatePathCandidate(val, workspaceRoot, currentRelCwd);
        if (err) {
          return { ok: false, kind: 'exec', bin, args, riskLevel, error: err };
        }
      }
      continue;
    }

    const pathErr = validatePathCandidate(arg, workspaceRoot, currentRelCwd);
    if (pathErr) {
      return { ok: false, kind: 'exec', bin, args, riskLevel, error: pathErr };
    }
  }

  return {
    ok: true,
    kind: 'exec',
    bin,
    args,
    riskLevel,
  };
}

export function buildScrubbedEnv(
  workspaceRoot: string,
  currentAbsCwd: string,
  customEnvVars: EnvVarItem[] = [],
  basePath = '/usr/local/bin:/usr/bin:/bin',
  localDir?: string,
): Record<string, string> {
  const normRoot = path.resolve(workspaceRoot);
  const resolvedLocal =
    localDir ??
    (path.basename(normRoot) === 'workspace' ? path.join(path.dirname(normRoot), 'local') : '');

  const localPaths = resolvedLocal
    ? [
        path.join(resolvedLocal, 'bin'),
        path.join(resolvedLocal, 'py', 'bin'),
        path.join(resolvedLocal, 'apt-root', 'usr', 'bin'),
        path.join(resolvedLocal, 'apt-root', 'bin'),
        path.join(resolvedLocal, 'npm', 'bin'),
      ]
    : [];

  const fullPath = [...localPaths, basePath].filter(Boolean).join(':');

  const env: Record<string, string> = {
    PATH: fullPath,
    HOME: normRoot,
    PWD: currentAbsCwd,
    TMPDIR: path.join(normRoot, '.sandbox-tmp'),
    LANG: 'en_US.UTF-8',
    TERM: 'xterm-256color',
    NODE_NO_WARNINGS: '1',
    REDQUEEN_SANDBOX: '1',
    REDQUEEN_WORKSPACE: normRoot,
    PIP_BREAK_SYSTEM_PACKAGES: '1',
    PIP_DISABLE_PIP_VERSION_CHECK: '1',
  };

  if (resolvedLocal) {
    env.RQ_LOCAL_DIR = resolvedLocal;
    env.PYTHONPATH = [
      path.join(resolvedLocal, 'py', 'lib', 'python3.11', 'site-packages'),
      path.join(resolvedLocal, 'py', 'lib', 'python3', 'dist-packages'),
      path.join(resolvedLocal, 'apt-root', 'usr', 'lib', 'python3', 'dist-packages'),
    ].join(':');
    env.LD_LIBRARY_PATH = [
      path.join(resolvedLocal, 'apt-root', 'usr', 'lib', 'x86_64-linux-gnu'),
      path.join(resolvedLocal, 'apt-root', 'usr', 'lib'),
      path.join(resolvedLocal, 'apt-root', 'lib', 'x86_64-linux-gnu'),
      path.join(resolvedLocal, 'apt-root', 'lib'),
    ].join(':');
    env.NPM_CONFIG_PREFIX = path.join(resolvedLocal, 'npm');
    env.NPM_CONFIG_CACHE = path.join(resolvedLocal, 'npm', 'cache');
  }

  for (const item of customEnvVars) {
    if (!item.key || item.rawValue === undefined) continue;
    if (SENSITIVE_ENV_KEY_RE.test(item.key)) continue;
    if (item.key === 'PATH' || item.key === 'LD_PRELOAD' || item.key === 'NODE_OPTIONS') continue;
    env[item.key] = item.rawValue;
  }

  return env;
}

export function validateBashShellCommand(command: string): {
  ok: boolean;
  riskLevel: 'low' | 'high';
  error?: string;
} {
  const trimmed = command.trim();
  if (!trimmed) {
    return { ok: false, riskLevel: 'low', error: 'Empty command' };
  }
  if (trimmed.includes('\0')) {
    return { ok: false, riskLevel: 'high', error: 'Null byte is not permitted in shell command' };
  }
  if (Buffer.byteLength(trimmed, 'utf8') > 16_384) {
    return { ok: false, riskLevel: 'high', error: 'Shell command exceeds 16 KB length limit' };
  }
  const highRiskRe = /\b(rm|mv|chmod|chown|kill|pkill|dd|mkfs|shutdown|reboot|apt|apt-get|dpkg)\b|>\s*\/etc\//i;
  return {
    ok: true,
    riskLevel: highRiskRe.test(trimmed) ? 'high' : 'low',
  };
}

export interface ShellApprovalTransitionResult {
  ok: boolean;
  status: 'pending' | 'approved' | 'rejected';
  alreadyResolved?: boolean;
  error?: string;
}

export function resolveShellApprovalDecision(
  currentStatus: 'pending' | 'approved' | 'rejected',
  decision: 'approve' | 'reject',
): ShellApprovalTransitionResult {
  if (currentStatus !== 'pending') {
    return {
      ok: false,
      status: currentStatus,
      alreadyResolved: true,
      error: `Approval already ${currentStatus}`,
    };
  }
  return {
    ok: true,
    status: decision === 'approve' ? 'approved' : 'rejected',
  };
}

