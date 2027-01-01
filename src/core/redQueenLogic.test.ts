import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { THEME_PRESETS, contrastRatio, resolveThemePalette } from './themes';
import { dispatchSlashCommand } from './slashCommands';
import { formatCronExpression } from './cronFormatter';
import { shouldCronRunAt } from './cronScheduler';
import { groupTasksByColumn, validateKanbanTransition } from './kanbanRules';
import { buildRpcRequest, reduceChatStreamEvent } from './gatewayProtocol';
import {
  buildScrubbedEnv,
  resolveConfinedPath,
  resolveShellApprovalDecision,
  tokenizeShellArgs,
  validateBashShellCommand,
  validateSandboxCommand,
} from './sandboxPolicy';
import fs from 'node:fs';
import os from 'node:os';
import { inferProviderForModel } from '../../server/llmRouter';
import { resolveStrictWorkspacePath } from '../../server/workspacePath';
import { isAllowedWsOrigin } from '../../server/wsOrigin';
import {
  auditHttpResponseHeaders,
  isBlockedIpAddress,
  scanCodeSnippetForIssues,
  validateExternalHttpUrl,
} from './networkPolicy';
import {
  isCapacitorOrigin,
  isValidBootstrapPayload,
  looksLikeHtmlResponse,
  normalizeGatewayBaseUrl,
} from './bootstrapValidation';
import {
  extractTextFromInteractionSteps,
  isSafeMarkdownHref,
  isValidHttpUrl,
  pickAllowedFields,
  sanitizeBackupSnapshot,
} from './securityPolicy';
import {
  base64ToBytes,
  bytesToBase64,
  computeRmsLevel,
  float32ToPcm16Bytes,
  formatCallDuration,
  isAllowedLiveVoice,
  pcm16BytesToFloat32,
  resampleFloat32,
} from './liveCallAudio';
import type { ChatMessage, KanbanBoard, KanbanTask } from './types';

test('all 7 theme presets resolve and AMOLED falls back to Default in light mode', () => {
  const presetIds = Object.keys(THEME_PRESETS) as Array<keyof typeof THEME_PRESETS>;
  assert.equal(presetIds.length, 7);

  for (const id of presetIds) {
    const dark = resolveThemePalette({ preset: id, mode: 'dark', bubbleStyle: 'soft' });
    assert.ok(contrastRatio(dark.palette.onSurface, dark.palette.surface) >= 4.5, `${id} dark text contrast`);
  }

  const amoledLight = resolveThemePalette({ preset: 'amoled', mode: 'light', bubbleStyle: 'solid' });
  assert.equal(amoledLight.usedModeFallback, true);
  assert.equal(amoledLight.palette.primary, THEME_PRESETS.default.light?.primary);
});

test('slash command dispatcher handles queue, pet, and terminal commands', () => {
  assert.deepEqual(dispatchSlashCommand('/queue list'), { kind: 'queue_manage', verb: 'list' });
  assert.deepEqual(dispatchSlashCommand('/queue list the files'), {
    kind: 'queue_prompt',
    displayContent: 'list the files',
  });
  assert.deepEqual(dispatchSlashCommand('/pet 1.5'), {
    kind: 'pet',
    action: { kind: 'set_scale', scale: 1.5 },
  });
  assert.deepEqual(dispatchSlashCommand('/pet scale 0.75'), {
    kind: 'pet',
    action: { kind: 'set_scale', scale: 0.75 },
  });
  assert.deepEqual(dispatchSlashCommand('/btw check memory'), {
    kind: 'side_question',
    question: 'check memory',
  });
  assert.deepEqual(dispatchSlashCommand('/terminal ls -la'), {
    kind: 'terminal_exec',
    command: 'ls -la',
  });
  assert.deepEqual(dispatchSlashCommand('/sh node -v'), {
    kind: 'terminal_exec',
    command: 'node -v',
  });
  assert.deepEqual(dispatchSlashCommand('hello agent'), { kind: 'prompt' });
});

test('cron expression formatter and runtime matcher work accurately', () => {
  assert.equal(formatCronExpression('*/15 * * * *').humanReadable, 'Every 15 minutes');
  assert.equal(formatCronExpression('30 8 * * 1-5').humanReadable, 'On weekdays (Mon–Fri) at 08:30');
  assert.equal(formatCronExpression('@daily').humanReadable, 'Every day at 00:00');
  assert.equal(formatCronExpression('invalid').valid, false);

  // Monday 2026-06-15 08:30 local time
  const mondayMorning = new Date(2026, 5, 15, 8, 30, 0);
  assert.equal(shouldCronRunAt('30 8 * * 1-5', mondayMorning), true);
  assert.equal(shouldCronRunAt('*/15 * * * *', mondayMorning), true);
  assert.equal(shouldCronRunAt('0 9 * * *', mondayMorning), false);

  // Sunday 2026-06-14 00:00 local time
  const sundayMidnight = new Date(2026, 5, 14, 0, 0, 0);
  assert.equal(shouldCronRunAt('@daily', sundayMidnight), true);
  assert.equal(shouldCronRunAt('@weekly', sundayMidnight), true);
  assert.equal(shouldCronRunAt('0 0 * * 7', sundayMidnight), true);
});

test('kanban rules enforce WIP limit and running worker constraints', () => {
  const board: KanbanBoard = {
    slug: 'main',
    name: 'Core Ops',
    description: '',
    orchestrationMode: 'assisted',
    wipLimitInProgress: 1,
  };
  const task1: KanbanTask = {
    id: 't1',
    boardSlug: 'main',
    title: 'Active task',
    description: '',
    column: 'in_progress',
    priority: 'high',
    assignee: 'red-queen',
    tags: [],
    comments: [],
    workerStatus: 'running',
    createdAt: 1,
    updatedAt: 2,
  };
  const task2: KanbanTask = {
    id: 't2',
    boardSlug: 'main',
    title: 'Pending task',
    description: '',
    column: 'todo',
    priority: 'urgent',
    assignee: 'red-queen',
    tags: ['core'],
    comments: [],
    createdAt: 1,
    updatedAt: 3,
  };

  const wipBlocked = validateKanbanTransition(task2, 'in_progress', board, [task1, task2]);
  assert.equal(wipBlocked.allowed, false);

  const runningBlocked = validateKanbanTransition(task1, 'backlog', board, [task1, task2]);
  assert.equal(runningBlocked.allowed, false);

  const grouped = groupTasksByColumn([task1, task2], 'pending');
  assert.equal(grouped.todo.length, 1);
  assert.equal(grouped.in_progress.length, 0);
});

test('gateway protocol injects profile scope and reduces live message stream', () => {
  const req = buildRpcRequest('1', 'session.list', {}, 'red-queen');
  assert.equal(req.params?.profile, 'red-queen');

  let msgs: ChatMessage[] = [];
  msgs = reduceChatStreamEvent(msgs, {
    method: 'message.start',
    params: { sessionId: 's1', messageId: 'm1', role: 'assistant', model: 'gemini-helium' },
  });
  msgs = reduceChatStreamEvent(msgs, {
    method: 'thinking.delta',
    params: { sessionId: 's1', messageId: 'm1', delta: 'Evaluating...' },
  });
  msgs = reduceChatStreamEvent(msgs, {
    method: 'tool.start',
    params: { sessionId: 's1', messageId: 'm1', toolCallId: 'tc1', name: 'system_inspect', args: {} },
  });
  msgs = reduceChatStreamEvent(msgs, {
    method: 'tool.complete',
    params: { sessionId: 's1', messageId: 'm1', toolCallId: 'tc1', status: 'completed', result: 'OK', durationMs: 12 },
  });
  msgs = reduceChatStreamEvent(msgs, {
    method: 'message.token',
    params: { sessionId: 's1', messageId: 'm1', token: 'Systems nominal.' },
  });
  msgs = reduceChatStreamEvent(msgs, {
    method: 'message.complete',
    params: { sessionId: 's1', messageId: 'm1', tokensIn: 100, tokensOut: 25 },
  });

  assert.equal(msgs.length, 1);
  assert.equal(msgs[0]?.content, 'Systems nominal.');
  assert.equal(msgs[0]?.thinking, 'Evaluating...');
  assert.equal(msgs[0]?.toolCalls?.[0]?.status, 'completed');
  assert.equal(msgs[0]?.isStreaming, false);
});

test('sandbox tokenizer blocks shell injection operators while preserving quoted code args', () => {
  assert.equal(tokenizeShellArgs('ls -la; rm -rf /').ok, false);
  assert.equal(tokenizeShellArgs('echo hello && cat README.md').ok, false);
  assert.equal(tokenizeShellArgs('cat README.md | grep Red').ok, false);
  assert.equal(tokenizeShellArgs('echo $(whoami)').ok, false);
  assert.equal(tokenizeShellArgs('cat `ls`').ok, false);
  assert.equal(tokenizeShellArgs('echo hi > out.txt').ok, false);

  const quotedCode = tokenizeShellArgs('node -e "const a = 2; console.log(a * 3);"');
  assert.equal(quotedCode.ok, true);
  assert.deepEqual(quotedCode.tokens, ['node', '-e', 'const a = 2; console.log(a * 3);']);
});

test('sandbox policy enforces strict workspace confinement, allowlist, risk tiers, and scrubbed env', () => {
  const root = path.resolve('/tmp/rq-test-workspace');

  // Allowed relative paths and backtracking within root
  const ok1 = resolveConfinedPath(root, 'policies', '../README.md');
  assert.equal(ok1.ok, true);
  assert.equal(ok1.relPath, 'README.md');

  // Escapes root
  assert.equal(resolveConfinedPath(root, '', '../../etc/passwd').ok, false);
  assert.equal(resolveConfinedPath(root, 'policies', '../../etc/passwd').ok, false);
  assert.equal(resolveConfinedPath(root, '', '/etc/passwd').ok, false);
  assert.equal(resolveConfinedPath(root, '', '~/secrets').ok, false);

  // Command validation
  const okLs = validateSandboxCommand('ls -la policies', root, '');
  assert.equal(okLs.ok, true);
  assert.equal(okLs.riskLevel, 'low');

  const highRm = validateSandboxCommand('rm reports/old.md', root, '');
  assert.equal(highRm.ok, true);
  assert.equal(highRm.riskLevel, 'high');

  const blockedCat = validateSandboxCommand('cat ../../etc/passwd', root, '');
  assert.equal(blockedCat.ok, false);

  const blockedBash = validateSandboxCommand('bash -c "whoami"', root, '');
  assert.equal(blockedBash.ok, false);

  const blockedDirectBin = validateSandboxCommand('/bin/ls -la', root, '');
  assert.equal(blockedDirectBin.ok, false);

  const blockedGitClone = validateSandboxCommand('git clone https://example.com/repo.git', root, '');
  assert.equal(blockedGitClone.ok, false);

  const okNodeEval = validateSandboxCommand('node -e "console.log(40+2)"', root, '');
  assert.equal(okNodeEval.ok, true);
  assert.equal(okNodeEval.riskLevel, 'low');

  // Scrubbed env never exposes sensitive vars
  const env = buildScrubbedEnv(root, root, [
    { key: 'GEMINI_API_KEY', maskedValue: 'xxx', rawValue: 'dummy-test-gemini-value', scope: 'global', updatedAt: 1 },
    { key: 'CUSTOM_SECRET_TOKEN', maskedValue: 'xxx', rawValue: 'tok123', scope: 'global', updatedAt: 1 },
    { key: 'NODE_OPTIONS', maskedValue: 'xxx', rawValue: '--require evil', scope: 'global', updatedAt: 1 },
    { key: 'REDQUEEN_ENV', maskedValue: 'lab', rawValue: 'lab', scope: 'global', updatedAt: 1 },
  ]);
  assert.equal(env.GEMINI_API_KEY, undefined);
  assert.equal(env.CUSTOM_SECRET_TOKEN, undefined);
  assert.equal(env.NODE_OPTIONS, undefined);
  assert.equal(env.REDQUEEN_ENV, 'lab');
  assert.equal(env.REDQUEEN_SANDBOX, '1');
  assert.equal(env.HOME, root);
});

test('bash shell validation, approval decision transitions, and awaiting_approval stream work', () => {
  assert.equal(validateBashShellCommand('   ').ok, false);
  assert.equal(validateBashShellCommand('ls -la | wc -l').riskLevel, 'low');
  assert.equal(validateBashShellCommand('rm -rf reports/').riskLevel, 'high');
  assert.equal(validateBashShellCommand('g++ main.cpp -o main && ./main').ok, true);

  assert.deepEqual(resolveShellApprovalDecision('pending', 'approve'), {
    ok: true,
    status: 'approved',
  });
  assert.deepEqual(resolveShellApprovalDecision('pending', 'reject'), {
    ok: true,
    status: 'rejected',
  });
  const doubleDecision = resolveShellApprovalDecision('approved', 'reject');
  assert.equal(doubleDecision.ok, false);
  assert.equal(doubleDecision.alreadyResolved, true);

  let msgs: ChatMessage[] = [
    {
      id: 'm1',
      sessionId: 's1',
      role: 'assistant',
      content: '',
      toolCalls: [{ id: 'tc1', name: 'terminal_exec', args: { command: 'ls' }, status: 'running', startedAt: 1 }],
      timestamp: 1,
    },
  ];
  msgs = reduceChatStreamEvent(msgs, {
    method: 'tool.awaiting_approval',
    params: { sessionId: 's1', messageId: 'm1', toolCallId: 'tc1' },
  });
  assert.equal(msgs[0]?.toolCalls?.[0]?.status, 'awaiting_approval');
});

test('multi-provider secret scrubbing, local toolchain paths, and provider inference work accurately', () => {
  const root = path.resolve('/tmp/rq-test-workspace');
  const localDir = path.resolve('/tmp/rq-test-local');

  const env = buildScrubbedEnv(
    root,
    root,
    [
      { key: 'OPENROUTER_API_KEY', maskedValue: 'xxx', rawValue: 'sk-or-secret', scope: 'global', updatedAt: 1 },
      { key: 'GROQ_API_KEY', maskedValue: 'xxx', rawValue: 'gsk_secret', scope: 'global', updatedAt: 1 },
      { key: 'XAI_API_KEY', maskedValue: 'xxx', rawValue: 'xai-secret', scope: 'global', updatedAt: 1 },
      { key: 'ANTHROPIC_API_KEY', maskedValue: 'xxx', rawValue: 'sk-ant-secret', scope: 'global', updatedAt: 1 },
      { key: 'OPENAI_API_KEY', maskedValue: 'xxx', rawValue: 'sk-openai-secret', scope: 'global', updatedAt: 1 },
      { key: 'SAFE_USER_VAR', maskedValue: 'ok', rawValue: 'ok', scope: 'global', updatedAt: 1 },
    ],
    undefined,
    localDir,
  );

  assert.equal(env.OPENROUTER_API_KEY, undefined);
  assert.equal(env.GROQ_API_KEY, undefined);
  assert.equal(env.XAI_API_KEY, undefined);
  assert.equal(env.ANTHROPIC_API_KEY, undefined);
  assert.equal(env.OPENAI_API_KEY, undefined);
  assert.equal(env.SAFE_USER_VAR, 'ok');
  assert.equal(env.RQ_LOCAL_DIR, localDir);
  assert.equal(env.PIP_BREAK_SYSTEM_PACKAGES, '1');
  assert.ok(env.PATH?.startsWith(path.join(localDir, 'bin')));
  assert.ok(env.PYTHONPATH?.includes(path.join(localDir, 'py', 'lib', 'python3.11', 'site-packages')));

  assert.deepEqual(inferProviderForModel('openrouter/free'), {
    provider: 'openrouter',
    apiModel: 'openrouter/free',
  });
  assert.deepEqual(inferProviderForModel('openrouter/nvidia/nemotron-3-ultra-550b-a55b:free'), {
    provider: 'openrouter',
    apiModel: 'nvidia/nemotron-3-ultra-550b-a55b:free',
  });
  assert.deepEqual(inferProviderForModel('groq/openai/gpt-oss-120b'), {
    provider: 'groq',
    apiModel: 'openai/gpt-oss-120b',
  });
  assert.deepEqual(inferProviderForModel('groq/qwen/qwen3.8-27b'), {
    provider: 'groq',
    apiModel: 'qwen/qwen3.8-27b',
  });
  assert.deepEqual(inferProviderForModel('grok-4.7'), {
    provider: 'xai-grok',
    apiModel: 'grok-4.7',
  });
  assert.deepEqual(inferProviderForModel('claude-sonnet-5-6'), {
    provider: 'anthropic',
    apiModel: 'claude-sonnet-5-6',
  });
  assert.deepEqual(inferProviderForModel('gpt-6.2-sol'), {
    provider: 'openai',
    apiModel: 'gpt-6.2-sol',
  });
  assert.deepEqual(inferProviderForModel('gemini-helium'), {
    provider: 'google-gemini',
    apiModel: 'gemini-helium',
  });
});

test('pickAllowedFields strips disallowed and prototype-pollution keys', () => {
  const untrusted = JSON.parse(
    '{"name":"Agent","role":"admin","__proto__":{"polluted":true},"constructor":{"bad":1},"prototype":{"bad":2}}',
  );
  const picked = pickAllowedFields(untrusted, ['name', '__proto__', 'constructor', 'prototype']);
  assert.deepEqual(picked, { name: 'Agent' });
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.deepEqual(pickAllowedFields(null, ['name']), {});
  assert.deepEqual(pickAllowedFields(['a'], ['0']), {});
});

test('isSafeMarkdownHref and isValidHttpUrl reject executable and unsafe URL schemes', () => {
  assert.equal(isSafeMarkdownHref('https://example.com/docs'), true);
  assert.equal(isSafeMarkdownHref('http://localhost:3000/test'), true);
  assert.equal(isSafeMarkdownHref('mailto:ops@example.com'), true);
  assert.equal(isSafeMarkdownHref('#section'), true);
  assert.equal(isSafeMarkdownHref('/local/path'), true);

  assert.equal(isSafeMarkdownHref('javascript:alert(1)'), false);
  assert.equal(isSafeMarkdownHref('JAVASCRIPT:alert(1)'), false);
  assert.equal(isSafeMarkdownHref('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeMarkdownHref('vbscript:msgbox(1)'), false);
  assert.equal(isSafeMarkdownHref('//evil.example/x'), false);

  assert.equal(isValidHttpUrl('https://hooks.example.com/rq'), true);
  assert.equal(isValidHttpUrl('http://127.0.0.1:8080/hook'), true);
  assert.equal(isValidHttpUrl('javascript:alert(1)'), false);
  assert.equal(isValidHttpUrl('ftp://example.com/file'), false);
  assert.equal(isValidHttpUrl('not a url'), false);
});

test('sanitizeBackupSnapshot removes secrets, tokens, raw env values, and appLockPin', () => {
  const snapshot = {
    envVars: [{ key: 'OPENAI_API_KEY', maskedValue: 'sk-•••', rawValue: 'sk-live-secret' }],
    connections: [{ id: 'c1', name: 'Remote', url: 'https://gw.example.com', token: 'tok-live' }],
    webhooks: [{ id: 'w1', url: 'https://hook.example.com', secret: 'whsec-live' }],
    settings: { appLockEnabled: true, appLockPin: '1234', theme: 'dark' },
    notes: 'keep me',
  };
  const sanitized = sanitizeBackupSnapshot(snapshot);
  assert.equal('rawValue' in (sanitized.envVars[0] as Record<string, unknown>), false);
  assert.equal('token' in (sanitized.connections[0] as Record<string, unknown>), false);
  assert.equal('secret' in (sanitized.webhooks[0] as Record<string, unknown>), false);
  assert.equal('appLockPin' in (sanitized.settings as Record<string, unknown>), false);
  assert.equal(sanitized.settings.theme, 'dark');
  assert.equal(sanitized.notes, 'keep me');
  // Original snapshot must remain unmutated
  assert.equal(snapshot.envVars[0]?.rawValue, 'sk-live-secret');
});

test('extractTextFromInteractionSteps extracts fallback model text cleanly', () => {
  const text = extractTextFromInteractionSteps([
    { type: 'thought', content: [{ type: 'text', text: 'hidden' }] },
    {
      type: 'model_output',
      content: [
        { type: 'text', text: 'Halo, ' },
        { type: 'text', text: 'semua normal.' },
      ],
    },
    { type: 'text', text: ' Siap.' },
  ]);
  assert.equal(text, 'Halo, semua normal. Siap.');
  assert.equal(extractTextFromInteractionSteps(null), '');
});

test('resolveStrictWorkspacePath blocks traversal, sibling-prefix, null bytes, and escaping symlinks', () => {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'rq-ws-test-'));
  const wsRoot = path.join(tmpBase, 'workspace');
  const siblingRoot = path.join(tmpBase, 'workspace-evil');
  fs.mkdirSync(wsRoot, { recursive: true });
  fs.mkdirSync(siblingRoot, { recursive: true });
  fs.writeFileSync(path.join(wsRoot, 'ok.txt'), 'safe');
  fs.writeFileSync(path.join(siblingRoot, 'secret.txt'), 'nope');
  const linkPath = path.join(wsRoot, 'escape-link');
  fs.symlinkSync(siblingRoot, linkPath);

  try {
    assert.equal(resolveStrictWorkspacePath(wsRoot, 'ok.txt'), path.join(wsRoot, 'ok.txt'));
    assert.throws(() => resolveStrictWorkspacePath(wsRoot, '../workspace-evil/secret.txt'));
    assert.throws(() => resolveStrictWorkspacePath(wsRoot, '../../etc/passwd'));
    assert.throws(() => resolveStrictWorkspacePath(wsRoot, 'ok.txt\0.png'));
    assert.throws(() => resolveStrictWorkspacePath(wsRoot, 'escape-link/secret.txt'));
    assert.throws(() => resolveStrictWorkspacePath(wsRoot, 'escape-link/new-file.txt'));
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});

test('isAllowedWsOrigin supports same-origin, proxy forwarded hosts, APP_URL, and Capacitor while blocking cross-site origins', () => {
  const aiStudioHost = 'ais-dev-example-123.asia-east1.run.app';
  const env = {
    APP_URL: `https://${aiStudioHost}`,
    NG_ALLOWED_HOSTS: aiStudioHost,
    ALLOWED_WS_ORIGINS: 'https://custom-app.example.org',
  };

  assert.equal(isAllowedWsOrigin(undefined, 'localhost:3000', undefined, env), true);
  assert.equal(isAllowedWsOrigin('http://localhost:3000', 'localhost:3000', undefined, env), true);
  assert.equal(isAllowedWsOrigin(`https://${aiStudioHost}`, 'localhost:3000', undefined, env), true);
  assert.equal(
    isAllowedWsOrigin(
      'https://ais-pre-shared-123.asia-east1.run.app',
      'localhost:3000',
      'ais-pre-shared-123.asia-east1.run.app',
      env,
    ),
    true,
  );
  assert.equal(isAllowedWsOrigin('https://custom-app.example.org', 'localhost:3000', undefined, env), true);
  assert.equal(isAllowedWsOrigin('capacitor://localhost', 'localhost:3000', undefined, env), true);

  assert.equal(isAllowedWsOrigin('https://evil.example.com', 'localhost:3000', undefined, env), false);
  assert.equal(isAllowedWsOrigin('null', 'localhost:3000', undefined, env), false);
  assert.equal(isAllowedWsOrigin('javascript:alert(1)', 'localhost:3000', undefined, env), false);
});

test('networkPolicy blocks SSRF hosts/IPs, audits HTTP headers, and detects static security issues', () => {
  assert.equal(isBlockedIpAddress('127.0.0.1'), true);
  assert.equal(isBlockedIpAddress('10.0.0.5'), true);
  assert.equal(isBlockedIpAddress('172.16.1.2'), true);
  assert.equal(isBlockedIpAddress('192.168.1.10'), true);
  assert.equal(isBlockedIpAddress('169.254.169.254'), true);
  assert.equal(isBlockedIpAddress('::1'), true);
  assert.equal(isBlockedIpAddress('::ffff:127.0.0.1'), true);
  assert.equal(isBlockedIpAddress('93.184.216.34'), false);

  assert.equal(validateExternalHttpUrl('https://example.com/api').ok, true);
  assert.equal(validateExternalHttpUrl('http://127.0.0.1:3000/api').ok, false);
  assert.equal(validateExternalHttpUrl('http://localhost/admin').ok, false);
  assert.equal(validateExternalHttpUrl('http://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(validateExternalHttpUrl('file:///etc/passwd').ok, false);
  assert.equal(validateExternalHttpUrl('https://user:pass@example.com/').ok, false);

  const findings = auditHttpResponseHeaders(
    'https://example.com/',
    {
      'content-security-policy': "default-src 'self' 'unsafe-inline'",
      'access-control-allow-origin': '*',
      'access-control-allow-credentials': 'true',
      server: 'nginx/1.24',
    },
    ['session=abc; Path=/'],
  );
  assert.ok(findings.some((f) => f.check === 'CORS Configuration' && f.status === 'fail'));
  assert.ok(findings.some((f) => f.check === 'Cookie Flags (session)' && f.detail.includes('HttpOnly')));
  assert.ok(findings.some((f) => f.check === 'Server Header Disclosure'));

  const staticIssues = scanCodeSnippetForIssues(
    'app.js',
    [
      'const out = eval(userInput);',
      'el.innerHTML = raw;',
      'const tls = { rejectUnauthorized: false };',
      'const cmd = execSync(`ls ${dir}`);',
    ].join('\n'),
  );
  assert.equal(staticIssues.length, 4);
  assert.ok(staticIssues.some((i) => i.rule === 'dynamic-code-exec' && i.line === 1));
  assert.ok(staticIssues.some((i) => i.rule === 'raw-html-sink' && i.line === 2));
  assert.ok(staticIssues.some((i) => i.rule === 'insecure-tls-disabled' && i.line === 3));
  assert.ok(staticIssues.some((i) => i.rule === 'shell-exec-interpolation' && i.line === 4));
});

test('bootstrap validation guards APK against HTML SPA fallbacks and normalizes gateway URLs', () => {
  assert.deepEqual(normalizeGatewayBaseUrl(''), { ok: true, url: '' });
  assert.deepEqual(normalizeGatewayBaseUrl('https://my-gateway.example.com/'), {
    ok: true,
    url: 'https://my-gateway.example.com',
  });
  assert.deepEqual(normalizeGatewayBaseUrl('my-gateway.example.com/rq/'), {
    ok: true,
    url: 'https://my-gateway.example.com/rq',
  });
  assert.equal(normalizeGatewayBaseUrl('javascript:alert(1)').ok, false);
  assert.equal(normalizeGatewayBaseUrl('data:text/html,hi').ok, false);
  assert.equal(normalizeGatewayBaseUrl('ftp://example.com').ok, false);
  assert.equal(normalizeGatewayBaseUrl('file:///etc/passwd').ok, false);

  assert.equal(looksLikeHtmlResponse('text/html; charset=utf-8', '{}'), true);
  assert.equal(looksLikeHtmlResponse('application/octet-stream', '<!doctype html><html></html>'), true);
  assert.equal(looksLikeHtmlResponse('application/json', '{"sessions":[]}'), false);

  assert.equal(isValidBootstrapPayload({ raw: '<!doctype html>' }), false);
  assert.equal(isValidBootstrapPayload({ sessions: [] }), false);
  assert.equal(
    isValidBootstrapPayload({
      sessions: [],
      profiles: [],
      activeProfileId: 'red-queen',
      messages: {},
    }),
    true,
  );

  assert.equal(isCapacitorOrigin('capacitor:', 'localhost'), true);
  assert.equal(isCapacitorOrigin('https:', 'localhost'), true);
  assert.equal(isCapacitorOrigin('http:', 'localhost'), false);
  assert.equal(isCapacitorOrigin('https:', 'ais-dev-example.run.app'), false);
});

test('liveCallAudio validates voices, resamples PCM, round-trips PCM16/base64, and formats duration', () => {
  assert.equal(isAllowedLiveVoice('Kore'), true);
  assert.equal(isAllowedLiveVoice('Zephyr'), true);
  assert.equal(isAllowedLiveVoice('InvalidVoice'), false);

  // Resample 48kHz -> 16kHz (ratio 3:1)
  const input = new Float32Array(480);
  for (let i = 0; i < input.length; i++) {
    input[i] = Math.sin((2 * Math.PI * 440 * i) / 48_000) * 0.5;
  }
  const downsampled = resampleFloat32(input, 48_000, 16_000);
  assert.equal(downsampled.length, 160);
  assert.equal(resampleFloat32(input, 16_000, 16_000), input);

  // PCM16 round-trip & clamping
  const samples = new Float32Array([-1.5, -0.5, 0, 0.5, 1.5]);
  const pcmBytes = float32ToPcm16Bytes(samples);
  assert.equal(pcmBytes.byteLength, 10);
  const decoded = pcm16BytesToFloat32(pcmBytes);
  assert.ok(Math.abs(decoded[0]! - -1) < 0.001);
  assert.ok(Math.abs(decoded[1]! - -0.5) < 0.001);
  assert.ok(Math.abs(decoded[2]!) < 0.001);
  assert.ok(Math.abs(decoded[3]! - 0.5) < 0.001);
  assert.ok(Math.abs(decoded[4]! - 1) < 0.001);

  // Base64 round-trip
  const b64 = bytesToBase64(pcmBytes);
  const restored = base64ToBytes(b64);
  assert.deepEqual(Array.from(restored), Array.from(pcmBytes));

  // RMS level & duration formatting
  assert.equal(computeRmsLevel(new Float32Array(0)), 0);
  assert.equal(computeRmsLevel(new Float32Array(100)), 0);
  assert.ok(computeRmsLevel(new Float32Array([0.5, -0.5, 0.5, -0.5])) > 0.9);

  assert.equal(formatCallDuration(-5), '00:00');
  assert.equal(formatCallDuration(65), '01:05');
  assert.equal(formatCallDuration(3661), '1:01:01');
});



