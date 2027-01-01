import type { ChatMessage, LlmProviderId } from '../src/core/types';
import { PROVIDER_CATALOG, resolveProviderApiKey } from './secretsStore';
import { store } from './store';

export interface UnifiedToolDef {
  type: 'function';
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ProviderStreamResult {
  totalToolCalls: number;
}

export type ToolRunnerFn = (
  name: string,
  args: Record<string, unknown>,
  sessionId?: string,
  messageId?: string,
  toolCallId?: string,
  onEvent?: (method: string, params: Record<string, unknown>) => void,
) => Promise<unknown>;

export function inferProviderForModel(modelId: string): {
  provider: LlmProviderId;
  apiModel: string;
} {
  const registered = store.get().models.find((m) => m.id === modelId);
  const providerHint = registered?.provider as LlmProviderId | undefined;

  if (providerHint === 'openrouter' || modelId.startsWith('openrouter/')) {
    const apiModel =
      modelId === 'openrouter/free'
        ? 'openrouter/free'
        : modelId.startsWith('openrouter/')
          ? modelId.slice('openrouter/'.length)
          : modelId;
    return {
      provider: 'openrouter',
      apiModel,
    };
  }
  if (providerHint === 'groq' || modelId.startsWith('groq/')) {
    return {
      provider: 'groq',
      apiModel: modelId.startsWith('groq/') ? modelId.slice('groq/'.length) : modelId,
    };
  }
  if (providerHint === 'xai-grok' || modelId.startsWith('grok-')) {
    return { provider: 'xai-grok', apiModel: modelId };
  }
  if (providerHint === 'anthropic' || modelId.startsWith('claude-')) {
    return { provider: 'anthropic', apiModel: modelId };
  }
  if (
    providerHint === 'openai' ||
    modelId.startsWith('gpt-') ||
    modelId.startsWith('o1') ||
    modelId.startsWith('o3') ||
    modelId.startsWith('o4')
  ) {
    return { provider: 'openai', apiModel: modelId };
  }
  return { provider: 'google-gemini', apiModel: modelId };
}

function getProviderMeta(providerId: LlmProviderId) {
  return PROVIDER_CATALOG.find((p) => p.id === providerId)!;
}

function requireKey(providerId: LlmProviderId): string {
  const resolved = resolveProviderApiKey(providerId);
  const meta = getProviderMeta(providerId);
  if (!resolved.key) {
    throw new Error(
      `${meta.name} API key is not configured. Open Providers in the sidebar to save your ${meta.envVar} key on the server.`,
    );
  }
  return resolved.key;
}

function buildOpenAiMessages(
  sessionId: string,
  systemInstruction: string,
  newUserText: string,
  attachments?: Array<{ mimeType: string; dataUrl?: string; name: string }>,
): Array<Record<string, unknown>> {
  const history = (store.get().messages[sessionId] ?? [])
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-16);

  const msgs: Array<Record<string, unknown>> = [{ role: 'system', content: systemInstruction }];
  for (const m of history) {
    if (!m.content.trim()) continue;
    msgs.push({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content });
  }

  if (attachments && attachments.some((a) => a.dataUrl && a.mimeType.startsWith('image/'))) {
    const parts: Array<Record<string, unknown>> = [];
    for (const att of attachments) {
      if (att.dataUrl && att.mimeType.startsWith('image/')) {
        parts.push({ type: 'image_url', image_url: { url: att.dataUrl } });
      } else {
        parts.push({ type: 'text', text: `[Attached file: ${att.name} (${att.mimeType})]` });
      }
    }
    parts.push({ type: 'text', text: newUserText });
    msgs.push({ role: 'user', content: parts });
  } else {
    msgs.push({ role: 'user', content: newUserText });
  }
  return msgs;
}

function buildAnthropicMessages(
  sessionId: string,
  newUserText: string,
  attachments?: Array<{ mimeType: string; dataUrl?: string; name: string }>,
): Array<Record<string, unknown>> {
  const history = (store.get().messages[sessionId] ?? [])
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-16);

  const msgs: Array<Record<string, unknown>> = [];
  for (const m of history) {
    if (!m.content.trim()) continue;
    const role = m.role === 'user' ? 'user' : 'assistant';
    if (msgs.length > 0 && msgs[msgs.length - 1]?.role === role) {
      msgs[msgs.length - 1]!.content = `${msgs[msgs.length - 1]!.content}\n\n${m.content}`;
    } else {
      msgs.push({ role, content: m.content });
    }
  }
  if (msgs.length > 0 && msgs[0]?.role !== 'user') {
    msgs.shift();
  }

  const userBlocks: Array<Record<string, unknown>> = [];
  if (attachments) {
    for (const att of attachments) {
      if (att.dataUrl && att.mimeType.startsWith('image/')) {
        const base64 = att.dataUrl.split(',')[1] ?? '';
        if (base64) {
          userBlocks.push({
            type: 'image',
            source: { type: 'base64', media_type: att.mimeType, data: base64 },
          });
        }
      } else {
        userBlocks.push({ type: 'text', text: `[Attached file: ${att.name} (${att.mimeType})]` });
      }
    }
  }
  userBlocks.push({ type: 'text', text: newUserText });

  if (msgs.length > 0 && msgs[msgs.length - 1]?.role === 'user') {
    const prevText = String(msgs[msgs.length - 1]!.content);
    msgs[msgs.length - 1]!.content = [{ type: 'text', text: prevText }, ...userBlocks];
  } else {
    msgs.push({ role: 'user', content: userBlocks });
  }
  return msgs;
}

async function* parseSseStream(
  body: ReadableStream<Uint8Array>,
  abortSignal?: AbortSignal,
): AsyncGenerator<{ event?: string; data: string }> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf8');
  let buffer = '';
  let currentEvent: string | undefined;

  try {
    while (true) {
      if (abortSignal?.aborted) break;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let nl = buffer.indexOf('\n');
      while (nl !== -1) {
        const rawLine = buffer.slice(0, nl).replace(/\r$/, '');
        buffer = buffer.slice(nl + 1);

        if (rawLine === '') {
          currentEvent = undefined;
        } else if (rawLine.startsWith('event:')) {
          currentEvent = rawLine.slice(6).trim();
        } else if (rawLine.startsWith('data:')) {
          const payload = rawLine.slice(5).trim();
          yield { event: currentEvent, data: payload };
        }
        nl = buffer.indexOf('\n');
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export async function runOpenAiCompatibleAgentLoop(params: {
  provider: 'openrouter' | 'groq' | 'xai-grok' | 'openai';
  apiModel: string;
  sessionId: string;
  assistantMsg: ChatMessage;
  userPrompt: string;
  systemInstruction: string;
  tools: UnifiedToolDef[];
  attachments?: Array<{ mimeType: string; dataUrl?: string; name: string }>;
  executeTool: ToolRunnerFn;
  onEvent: (method: string, payload: Record<string, unknown>) => void;
  abortSignal?: AbortSignal;
}): Promise<ProviderStreamResult> {
  const {
    provider,
    apiModel,
    sessionId,
    assistantMsg,
    userPrompt,
    systemInstruction,
    tools,
    attachments,
    executeTool,
    onEvent,
    abortSignal,
  } = params;

  const apiKey = requireKey(provider);
  const meta = getProviderMeta(provider);
  const endpoint = `${meta.baseUrl}/chat/completions`;
  const messages = buildOpenAiMessages(sessionId, systemInstruction, userPrompt, attachments);
  const openAiTools = tools.map((t) => ({
    type: 'function' as const,
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));

  let totalToolCalls = 0;

  for (let stepIdx = 0; stepIdx < 12; stepIdx++) {
    if (abortSignal?.aborted) throw new Error('Turn interrupted by user.');

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    };
    if (provider === 'openrouter') {
      headers['HTTP-Referer'] = process.env.APP_URL || 'http://localhost:3000';
      headers['X-Title'] = 'Red Queen Agent';
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal: abortSignal,
      body: JSON.stringify({
        model: apiModel,
        messages,
        ...(openAiTools.length > 0 ? { tools: openAiTools, tool_choice: 'auto' } : {}),
        stream: true,
      }),
    });

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`${meta.name} (${res.status}): ${errText.slice(0, 400)}`);
    }

    let stepText = '';
    const tcMap = new Map<number, { id: string; name: string; argumentsText: string }>();

    for await (const frame of parseSseStream(res.body, abortSignal)) {
      if (frame.data === '[DONE]') break;
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(frame.data) as Record<string, unknown>;
      } catch {
        continue;
      }

      const choices = parsed.choices as Array<Record<string, unknown>> | undefined;
      const delta = (choices?.[0]?.delta as Record<string, unknown> | undefined) ?? {};

      const reasoningChunk =
        (typeof delta.reasoning_content === 'string' && delta.reasoning_content) ||
        (typeof delta.reasoning === 'string' && delta.reasoning) ||
        '';
      if (reasoningChunk) {
        assistantMsg.thinking = (assistantMsg.thinking ?? '') + reasoningChunk;
        onEvent('thinking.delta', { sessionId, messageId: assistantMsg.id, delta: reasoningChunk });
      }

      if (typeof delta.content === 'string' && delta.content) {
        stepText += delta.content;
        assistantMsg.content += delta.content;
        onEvent('message.token', { sessionId, messageId: assistantMsg.id, token: delta.content });
      }

      const deltaCalls = delta.tool_calls as Array<Record<string, unknown>> | undefined;
      if (Array.isArray(deltaCalls)) {
        for (const tc of deltaCalls) {
          const idx = typeof tc.index === 'number' ? tc.index : 0;
          const existing = tcMap.get(idx) ?? {
            id: typeof tc.id === 'string' && tc.id ? tc.id : `call_${Date.now()}_${idx}`,
            name: '',
            argumentsText: '',
          };
          if (typeof tc.id === 'string' && tc.id) existing.id = tc.id;
          const fn = tc.function as Record<string, unknown> | undefined;
          if (fn) {
            if (typeof fn.name === 'string') existing.name += fn.name;
            if (typeof fn.arguments === 'string') existing.argumentsText += fn.arguments;
          }
          tcMap.set(idx, existing);
        }
      }
    }

    const assembledCalls = Array.from(tcMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, v]) => v)
      .filter((v) => v.name);

    if (assembledCalls.length === 0) break;

    messages.push({
      role: 'assistant',
      content: stepText || null,
      tool_calls: assembledCalls.map((c) => ({
        id: c.id,
        type: 'function',
        function: { name: c.name, arguments: c.argumentsText || '{}' },
      })),
    });

    for (const call of assembledCalls) {
      totalToolCalls += 1;
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = call.argumentsText ? (JSON.parse(call.argumentsText) as Record<string, unknown>) : {};
      } catch {
        parsedArgs = {};
      }

      const tStart = Date.now();
      assistantMsg.toolCalls = [
        ...(assistantMsg.toolCalls ?? []),
        { id: call.id, name: call.name, args: parsedArgs, status: 'running', startedAt: tStart },
      ];
      onEvent('tool.start', {
        sessionId,
        messageId: assistantMsg.id,
        toolCallId: call.id,
        name: call.name,
        args: parsedArgs,
      });

      let output: unknown;
      let status: 'completed' | 'error' = 'completed';
      let errStr: string | undefined;
      try {
        output = await executeTool(call.name, parsedArgs, sessionId, assistantMsg.id, call.id, onEvent);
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
      onEvent('tool.complete', {
        sessionId,
        messageId: assistantMsg.id,
        toolCallId: call.id,
        status,
        result: resultStr,
        error: errStr,
        durationMs,
      });

      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: resultStr,
      });
    }
  }

  return { totalToolCalls };
}

export async function runAnthropicAgentLoop(params: {
  apiModel: string;
  sessionId: string;
  assistantMsg: ChatMessage;
  userPrompt: string;
  systemInstruction: string;
  tools: UnifiedToolDef[];
  attachments?: Array<{ mimeType: string; dataUrl?: string; name: string }>;
  executeTool: ToolRunnerFn;
  onEvent: (method: string, payload: Record<string, unknown>) => void;
  abortSignal?: AbortSignal;
}): Promise<ProviderStreamResult> {
  const {
    apiModel,
    sessionId,
    assistantMsg,
    userPrompt,
    systemInstruction,
    tools,
    attachments,
    executeTool,
    onEvent,
    abortSignal,
  } = params;

  const apiKey = requireKey('anthropic');
  const endpoint = 'https://api.anthropic.com/v1/messages';
  const messages = buildAnthropicMessages(sessionId, userPrompt, attachments);
  const claudeTools = tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.parameters,
  }));

  let totalToolCalls = 0;

  for (let stepIdx = 0; stepIdx < 12; stepIdx++) {
    if (abortSignal?.aborted) throw new Error('Turn interrupted by user.');

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      signal: abortSignal,
      body: JSON.stringify({
        model: apiModel,
        max_tokens: 4096,
        system: systemInstruction,
        messages,
        ...(claudeTools.length > 0 ? { tools: claudeTools } : {}),
        stream: true,
      }),
    });

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Anthropic Claude (${res.status}): ${errText.slice(0, 400)}`);
    }

    const blocks = new Map<
      number,
      { type: string; text?: string; thinking?: string; id?: string; name?: string; jsonStr?: string }
    >();

    for await (const frame of parseSseStream(res.body, abortSignal)) {
      if (!frame.data || frame.data === '[DONE]') continue;
      let ev: Record<string, unknown>;
      try {
        ev = JSON.parse(frame.data) as Record<string, unknown>;
      } catch {
        continue;
      }

      const evType = String(ev.type ?? frame.event ?? '');
      if (evType === 'content_block_start') {
        const idx = Number(ev.index ?? 0);
        const cb = (ev.content_block as Record<string, unknown>) ?? {};
        const t = String(cb.type ?? 'text');
        if (t === 'tool_use') {
          blocks.set(idx, {
            type: 'tool_use',
            id: String(cb.id ?? `tool_${Date.now()}_${idx}`),
            name: String(cb.name ?? 'tool'),
            jsonStr: '',
          });
        } else if (t === 'thinking') {
          blocks.set(idx, { type: 'thinking', thinking: '' });
        } else {
          blocks.set(idx, { type: 'text', text: '' });
        }
      } else if (evType === 'content_block_delta') {
        const idx = Number(ev.index ?? 0);
        const delta = (ev.delta as Record<string, unknown>) ?? {};
        const b = blocks.get(idx);
        if (!b) continue;
        if (delta.type === 'text_delta' && typeof delta.text === 'string') {
          b.text = (b.text ?? '') + delta.text;
          assistantMsg.content += delta.text;
          onEvent('message.token', { sessionId, messageId: assistantMsg.id, token: delta.text });
        } else if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string') {
          b.thinking = (b.thinking ?? '') + delta.thinking;
          assistantMsg.thinking = (assistantMsg.thinking ?? '') + delta.thinking;
          onEvent('thinking.delta', { sessionId, messageId: assistantMsg.id, delta: delta.thinking });
        } else if (delta.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
          b.jsonStr = (b.jsonStr ?? '') + delta.partial_json;
        }
      } else if (evType === 'error') {
        const errObj = ev.error as { message?: string } | undefined;
        throw new Error(`Anthropic stream error: ${errObj?.message ?? 'Unknown error'}`);
      }
    }

    const orderedBlocks = Array.from(blocks.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, b]) => b);

    const toolUses = orderedBlocks.filter((b) => b.type === 'tool_use' && b.name);
    if (toolUses.length === 0) break;

    const assistantBlocks: Array<Record<string, unknown>> = [];
    for (const b of orderedBlocks) {
      if (b.type === 'text' && b.text) {
        assistantBlocks.push({ type: 'text', text: b.text });
      } else if (b.type === 'tool_use' && b.id && b.name) {
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = b.jsonStr ? (JSON.parse(b.jsonStr) as Record<string, unknown>) : {};
        } catch {
          parsedArgs = {};
        }
        assistantBlocks.push({ type: 'tool_use', id: b.id, name: b.name, input: parsedArgs });
      }
    }
    messages.push({ role: 'assistant', content: assistantBlocks });

    const toolResultBlocks: Array<Record<string, unknown>> = [];
    for (const tu of toolUses) {
      totalToolCalls += 1;
      const callId = tu.id!;
      const callName = tu.name!;
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = tu.jsonStr ? (JSON.parse(tu.jsonStr) as Record<string, unknown>) : {};
      } catch {
        parsedArgs = {};
      }

      const tStart = Date.now();
      assistantMsg.toolCalls = [
        ...(assistantMsg.toolCalls ?? []),
        { id: callId, name: callName, args: parsedArgs, status: 'running', startedAt: tStart },
      ];
      onEvent('tool.start', {
        sessionId,
        messageId: assistantMsg.id,
        toolCallId: callId,
        name: callName,
        args: parsedArgs,
      });

      let output: unknown;
      let status: 'completed' | 'error' = 'completed';
      let errStr: string | undefined;
      try {
        output = await executeTool(callName, parsedArgs, sessionId, assistantMsg.id, callId, onEvent);
      } catch (err) {
        status = 'error';
        errStr = err instanceof Error ? err.message : String(err);
        output = { error: errStr };
      }

      const durationMs = Date.now() - tStart;
      const resultStr = JSON.stringify(output, null, 2);
      assistantMsg.toolCalls = (assistantMsg.toolCalls ?? []).map((t) =>
        t.id === callId
          ? { ...t, status, result: resultStr, error: errStr, durationMs, completedAt: Date.now() }
          : t,
      );
      onEvent('tool.complete', {
        sessionId,
        messageId: assistantMsg.id,
        toolCallId: callId,
        status,
        result: resultStr,
        error: errStr,
        durationMs,
      });

      toolResultBlocks.push({
        type: 'tool_result',
        tool_use_id: callId,
        content: resultStr,
      });
    }

    messages.push({ role: 'user', content: toolResultBlocks });
  }

  return { totalToolCalls };
}

export async function runOneShotExternalProvider(
  provider: Exclude<LlmProviderId, 'google-gemini'>,
  apiModel: string,
  prompt: string,
  systemInstruction: string,
): Promise<string> {
  const apiKey = requireKey(provider);
  const meta = getProviderMeta(provider);

  if (provider === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: AbortSignal.timeout(45_000),
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: apiModel,
        max_tokens: 2048,
        system: systemInstruction,
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => res.statusText);
      throw new Error(`Anthropic (${res.status}): ${txt.slice(0, 300)}`);
    }
    const json = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
    return (json.content ?? [])
      .filter((c) => c.type === 'text' && c.text)
      .map((c) => c.text)
      .join('')
      .trim();
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  if (provider === 'openrouter') {
    headers['HTTP-Referer'] = process.env.APP_URL || 'http://localhost:3000';
    headers['X-Title'] = 'Red Queen Agent';
  }
  const res = await fetch(`${meta.baseUrl}/chat/completions`, {
    method: 'POST',
    signal: AbortSignal.timeout(45_000),
    headers,
    body: JSON.stringify({
      model: apiModel,
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: prompt },
      ],
    }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => res.statusText);
    throw new Error(`${meta.name} (${res.status}): ${txt.slice(0, 300)}`);
  }
  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return json.choices?.[0]?.message?.content?.trim() ?? '';
}
