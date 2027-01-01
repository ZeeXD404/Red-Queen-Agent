import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import {
  buildScrubbedEnv,
  resolveConfinedPath,
  resolveShellApprovalDecision,
  validateBashShellCommand,
} from '../src/core/sandboxPolicy';
import type { PendingShellApproval, SandboxExecRecord } from '../src/core/types';
import { authorizePtySessionToken } from './ptyBridge';
import { getAllSecretValuesForRedaction } from './secretsStore';
import { store, WORKSPACE_DIR } from './store';
import { ensureUserToolchain } from './userToolchain';

const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_TIMEOUT_MS = 30_000;
const MAX_OUTPUT_BYTES = 131_072;
const APPROVAL_WAIT_TIMEOUT_MS = 120_000;

export interface ApprovalEnqueueRequest {
  kind: 'command' | 'code' | 'pty_session';
  command: string;
  language?: 'bash' | 'javascript' | 'typescript' | 'python' | 'cpp';
  code?: string;
  source: 'user' | 'agent' | 'code_runner' | 'pty' | 'chat';
  sessionId?: string;
  messageId?: string;
  toolCallId?: string;
  timeoutMs?: number;
  broadcastEvent?: (method: string, params: Record<string, unknown>) => void;
}

export interface ApprovalResolutionOutcome {
  ok: boolean;
  rejected?: boolean;
  alreadyResolved?: boolean;
  approval?: PendingShellApproval;
  record?: SandboxExecRecord;
  ptyToken?: string;
  error?: string;
}

interface PendingResolver {
  timeoutMs?: number;
  broadcastEvent?: (method: string, params: Record<string, unknown>) => void;
  resolve: (outcome: ApprovalResolutionOutcome) => void;
}

const approvalWaiters = new Map<string, PendingResolver>();

function ensureSandboxAuxDirs(): void {
  ensureUserToolchain();
  fs.mkdirSync(WORKSPACE_DIR, { recursive: true });
  fs.mkdirSync(path.join(WORKSPACE_DIR, '.sandbox-tmp'), { recursive: true });
  fs.mkdirSync(path.join(WORKSPACE_DIR, '.sandbox-runs'), { recursive: true });
}

function redactSensitiveOutput(text: string): string {
  let out = text;
  for (const secret of getAllSecretValuesForRedaction()) {
    out = out.split(secret).join('[REDACTED_SECRET]');
  }
  return out;
}

function recordSandboxExecution(
  record: SandboxExecRecord,
  broadcastEvent?: (method: string, params: Record<string, unknown>) => void,
): void {
  store.mutate((st) => {
    st.terminalHistory = [record, ...st.terminalHistory].slice(0, 100);
  });
  store.appendLog(
    record.rejected ? 'WARN' : record.exitCode === 0 ? 'INFO' : 'WARN',
    `sandbox.${record.source}`,
    record.rejected
      ? `REJECTED: ${record.command}`
      : `$ ${record.command} -> exit ${record.exitCode ?? 'null'} (${record.durationMs}ms)`,
  );
  broadcastEvent?.('terminal.exec', {
    record,
    cwd: store.get().sandboxCwd,
  });
}

function spawnWithScrubbedEnv(
  bin: string,
  args: string[],
  absCwd: string,
  timeoutMs: number,
): Promise<{
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  truncated: boolean;
  durationMs: number;
}> {
  ensureSandboxAuxDirs();
  const s = store.get();
  const scrubbedEnv = buildScrubbedEnv(WORKSPACE_DIR, absCwd, s.envVars, process.env.PATH);
  const clampedTimeout = Math.min(Math.max(timeoutMs || DEFAULT_TIMEOUT_MS, 1000), MAX_TIMEOUT_MS);

  return new Promise((resolve) => {
    const start = Date.now();
    let stdoutBuf = '';
    let stderrBuf = '';
    let totalBytes = 0;
    let truncated = false;
    let timedOut = false;
    let settled = false;

    const child = spawn(bin, args, {
      shell: false,
      cwd: absCwd,
      env: scrubbedEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, clampedTimeout);

    const appendChunk = (target: 'stdout' | 'stderr', chunk: Buffer) => {
      if (totalBytes >= MAX_OUTPUT_BYTES) {
        truncated = true;
        return;
      }
      const remaining = MAX_OUTPUT_BYTES - totalBytes;
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
      if (chunk.length > remaining) truncated = true;
      totalBytes += slice.length;
      const str = slice.toString('utf8');
      if (target === 'stdout') stdoutBuf += str;
      else stderrBuf += str;
    };

    child.stdout?.on('data', (d: Buffer) => appendChunk('stdout', d));
    child.stderr?.on('data', (d: Buffer) => appendChunk('stderr', d));

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        exitCode: 127,
        stdout: redactSensitiveOutput(stdoutBuf),
        stderr: redactSensitiveOutput(stderrBuf + (stderrBuf ? '\n' : '') + err.message),
        timedOut,
        truncated,
        durationMs: Date.now() - start,
      });
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        exitCode: code,
        stdout: redactSensitiveOutput(stdoutBuf),
        stderr: redactSensitiveOutput(stderrBuf),
        timedOut,
        truncated,
        durationMs: Date.now() - start,
      });
    });
  });
}

async function runApprovedBashCommand(
  command: string,
  source: PendingShellApproval['source'],
  timeoutMs?: number,
  broadcastEvent?: (method: string, params: Record<string, unknown>) => void,
): Promise<SandboxExecRecord> {
  ensureSandboxAuxDirs();
  const st = store.get();
  const currentRelCwd = st.sandboxCwd || '';
  const cwdCheck = resolveConfinedPath(WORKSPACE_DIR, currentRelCwd, '.');
  const absCwd = cwdCheck.ok && fs.existsSync(cwdCheck.absPath) ? cwdCheck.absPath : WORKSPACE_DIR;
  const bashBin = fs.existsSync('/usr/bin/bash') ? '/usr/bin/bash' : '/bin/sh';

  const result = await spawnWithScrubbedEnv(
    bashBin,
    ['-c', command],
    absCwd,
    timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );

  const record: SandboxExecRecord = {
    id: `exec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    command,
    cwd: currentRelCwd,
    exitCode: result.exitCode,
    stdout: result.stdout,
    stderr: result.stderr,
    durationMs: result.durationMs,
    timedOut: result.timedOut,
    truncated: result.truncated,
    source,
    riskLevel: validateBashShellCommand(command).riskLevel,
    timestamp: Date.now(),
  };

  recordSandboxExecution(record, broadcastEvent);
  return record;
}

async function runApprovedCodeSnippet(
  language: 'javascript' | 'typescript' | 'python' | 'cpp',
  code: string,
  source: PendingShellApproval['source'],
  timeoutMs?: number,
  broadcastEvent?: (method: string, params: Record<string, unknown>) => void,
): Promise<SandboxExecRecord> {
  ensureSandboxAuxDirs();
  const st = store.get();
  const currentRelCwd = st.sandboxCwd || '';
  const cwdCheck = resolveConfinedPath(WORKSPACE_DIR, currentRelCwd, '.');
  const absCwd = cwdCheck.ok && fs.existsSync(cwdCheck.absPath) ? cwdCheck.absPath : WORKSPACE_DIR;

  const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const ext =
    language === 'python'
      ? 'py'
      : language === 'typescript'
        ? 'ts'
        : language === 'cpp'
          ? 'cpp'
          : 'mjs';
  const absScript = path.join(WORKSPACE_DIR, '.sandbox-runs', `${runId}.${ext}`);
  const absBin = path.join(WORKSPACE_DIR, '.sandbox-runs', `${runId}.out`);
  const scriptArg = path.relative(absCwd, absScript);
  const binArg = path.relative(absCwd, absBin);

  fs.writeFileSync(absScript, code, 'utf8');
  const lineCount = code.split(/\r?\n/).length;

  try {
    let result: {
      exitCode: number | null;
      stdout: string;
      stderr: string;
      timedOut: boolean;
      truncated: boolean;
      durationMs: number;
    };

    if (language === 'cpp') {
      const compileRes = await spawnWithScrubbedEnv(
        'g++',
        ['-std=c++20', '-O2', scriptArg, '-o', binArg],
        absCwd,
        timeoutMs ?? DEFAULT_TIMEOUT_MS,
      );
      if (compileRes.exitCode !== 0) {
        result = compileRes;
      } else {
        const execRes = await spawnWithScrubbedEnv(
          absBin,
          [],
          absCwd,
          timeoutMs ?? DEFAULT_TIMEOUT_MS,
        );
        result = {
          ...execRes,
          stdout: [compileRes.stdout, execRes.stdout].filter(Boolean).join('\n'),
          stderr: [compileRes.stderr, execRes.stderr].filter(Boolean).join('\n'),
          durationMs: compileRes.durationMs + execRes.durationMs,
        };
      }
    } else {
      const runnerBin = language === 'python' ? 'python3' : language === 'typescript' ? 'tsx' : 'node';
      result = await spawnWithScrubbedEnv(
        runnerBin,
        [scriptArg],
        absCwd,
        timeoutMs ?? DEFAULT_TIMEOUT_MS,
      );
    }

    const record: SandboxExecRecord = {
      id: `exec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      command: `[${language}] ${lineCount} line(s)`,
      cwd: currentRelCwd,
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
      durationMs: result.durationMs,
      timedOut: result.timedOut,
      truncated: result.truncated,
      source,
      riskLevel: 'low',
      timestamp: Date.now(),
    };
    recordSandboxExecution(record, broadcastEvent);
    return record;
  } finally {
    for (const f of [absScript, absBin]) {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

export function requestShellApproval(req: ApprovalEnqueueRequest): {
  approval: PendingShellApproval;
  waitForDecision: () => Promise<ApprovalResolutionOutcome>;
} {
  ensureSandboxAuxDirs();
  const s = store.get();
  const approval: PendingShellApproval = {
    id: `appr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    kind: req.kind,
    command: req.command,
    language: req.language,
    code: req.code,
    cwd: s.sandboxCwd || '',
    source: req.source,
    sessionId: req.sessionId,
    messageId: req.messageId,
    toolCallId: req.toolCallId,
    status: 'pending',
    createdAt: Date.now(),
  };

  store.mutate((st) => {
    st.pendingShellApprovals = [approval, ...st.pendingShellApprovals].slice(0, 50);
  });

  store.appendLog(
    'INFO',
    `approval.${req.source}`,
    `Queued shell approval (${approval.id}): ${approval.command}`,
  );

  req.broadcastEvent?.('shell.approval_requested', { approval });

  const waitForDecision = () =>
    new Promise<ApprovalResolutionOutcome>((resolve) => {
      const timer = setTimeout(() => {
        if (approvalWaiters.has(approval.id)) {
          approvalWaiters.delete(approval.id);
          resolvePendingApproval(approval.id, 'reject', req.broadcastEvent, 'Approval timed out after 120s')
            .then(resolve)
            .catch(() => resolve({ ok: false, rejected: true, error: 'Approval timed out' }));
        }
      }, APPROVAL_WAIT_TIMEOUT_MS);

      approvalWaiters.set(approval.id, {
        timeoutMs: req.timeoutMs,
        broadcastEvent: req.broadcastEvent,
        resolve: (outcome) => {
          clearTimeout(timer);
          resolve(outcome);
        },
      });
    });

  return { approval, waitForDecision };
}

export async function resolvePendingApproval(
  approvalId: string,
  decision: 'approve' | 'reject',
  broadcastEvent?: (method: string, params: Record<string, unknown>) => void,
  decisionReason?: string,
): Promise<ApprovalResolutionOutcome> {
  const existing = store.get().pendingShellApprovals.find((a) => a.id === approvalId);
  if (!existing) {
    return { ok: false, error: 'Approval request not found' };
  }

  const transition = resolveShellApprovalDecision(existing.status, decision);
  if (!transition.ok) {
    return {
      ok: false,
      alreadyResolved: true,
      approval: existing,
      error: transition.error,
    };
  }

  const waiter = approvalWaiters.get(approvalId);
  approvalWaiters.delete(approvalId);
  const emit = broadcastEvent ?? waiter?.broadcastEvent;

  store.mutate((st) => {
    const item = st.pendingShellApprovals.find((a) => a.id === approvalId);
    if (item) {
      item.status = transition.status;
      item.resolvedAt = Date.now();
      if (decisionReason) item.decisionReason = decisionReason;
    }
  });

  const updated = store.get().pendingShellApprovals.find((a) => a.id === approvalId)!;
  emit?.('shell.approval_resolved', { approval: updated });

  let outcome: ApprovalResolutionOutcome;

  if (decision === 'reject') {
    const rejectedRecord: SandboxExecRecord = {
      id: `exec_rej_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      command: updated.command,
      cwd: updated.cwd,
      exitCode: null,
      stdout: '',
      stderr: decisionReason || 'Shell execution rejected by operator.',
      durationMs: 0,
      timedOut: false,
      truncated: false,
      rejected: true,
      source: updated.source,
      timestamp: Date.now(),
    };
    recordSandboxExecution(rejectedRecord, emit);
    outcome = { ok: false, rejected: true, approval: updated, record: rejectedRecord };
  } else if (updated.kind === 'pty_session') {
    authorizePtySessionToken(updated.id);
    store.appendLog('INFO', 'sandbox.pty', `Approved interactive Bash PTY launch (${updated.id}).`);
    outcome = { ok: true, approval: updated, ptyToken: updated.id };
  } else if (updated.kind === 'code' && updated.code) {
    const lang =
      updated.language === 'python' ||
      updated.language === 'typescript' ||
      updated.language === 'cpp' ||
      updated.language === 'javascript'
        ? updated.language
        : 'javascript';
    const record = await runApprovedCodeSnippet(
      lang,
      updated.code,
      updated.source,
      waiter?.timeoutMs,
      emit,
    );
    outcome = { ok: record.exitCode === 0 && !record.timedOut, approval: updated, record };
  } else {
    const validation = validateBashShellCommand(updated.command);
    if (!validation.ok) {
      outcome = { ok: false, approval: updated, error: validation.error };
    } else {
      const record = await runApprovedBashCommand(
        updated.command,
        updated.source,
        waiter?.timeoutMs,
        emit,
      );
      outcome = { ok: record.exitCode === 0 && !record.timedOut, approval: updated, record };
    }
  }

  waiter?.resolve(outcome);
  return outcome;
}
