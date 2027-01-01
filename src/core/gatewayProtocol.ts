import type { ChatMessage, ToolCallRecord } from './types';

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: string;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id?: string;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
  method?: string;
  params?: Record<string, unknown>;
}

// Mirror of WsMethods.PROFILE_SCOPED_METHODS from hermes-mobile
export const PROFILE_SCOPED_METHODS = new Set<string>([
  'session.create',
  'session.list',
  'session.resume',
  'session.delete',
  'session.status',
  'session.export',
  'session.archive',
  'session.interrupt',
  'session.mutate',
  'session.steer',
  'session.branch',
  'session.compress',
  'session.stats',
  'model.options',
  'config.get',
  'config.set',
  'prompt.submit',
  'prompt.btw',
  'prompt.background',
  'prompt.cancel',
  'inbox.list',
  'inbox.read',
  'projects.list',
  'projects.create',
  'projects.update',
  'projects.delete',
  'projects.archive',
  'plugins.manage',
  'mcp.servers.status',
  'pet.info',
  'pet.gallery',
  'pet.select',
  'pet.remove',
  'pet.rename',
  'pet.disable',
  'pet.scale',
  'rollback.list',
  'rollback.diff',
  'rollback.restore',
  'subagent.list',
  'subagent.tail',
  'skills.reload',
  'clarify.respond',
  'approval.respond',
]);

export function buildRpcRequest(
  id: string,
  method: string,
  params: Record<string, unknown> = {},
  activeProfileId?: string,
): JsonRpcRequest {
  const finalParams = { ...params };
  if (
    activeProfileId &&
    PROFILE_SCOPED_METHODS.has(method) &&
    finalParams.profile === undefined
  ) {
    finalParams.profile = activeProfileId;
  }
  return {
    jsonrpc: '2.0',
    id,
    method,
    params: finalParams,
  };
}

export interface StreamEventPayload {
  method: string;
  params: Record<string, unknown>;
}

/**
 * Pure reducer applying live WebSocket streaming events to an in-memory message list
 * (mirroring ChatWsEventReducer.kt).
 */
export function reduceChatStreamEvent(
  messages: ChatMessage[],
  event: StreamEventPayload,
): ChatMessage[] {
  const { method, params } = event;
  const sessionId = String(params.sessionId ?? '');
  const messageId = String(params.messageId ?? '');

  if (method === 'message.start') {
    if (!messageId) return messages;
    const exists = messages.some((m) => m.id === messageId);
    if (exists) return messages;
    const nextMsg: ChatMessage = {
      id: messageId,
      sessionId,
      role: (params.role as ChatMessage['role']) || 'assistant',
      content: '',
      thinking: '',
      toolCalls: [],
      model: typeof params.model === 'string' ? params.model : undefined,
      timestamp: typeof params.timestamp === 'number' ? params.timestamp : Date.now(),
      isStreaming: true,
    };
    return [...messages, nextMsg];
  }

  if (method === 'message.token') {
    const token = String(params.token ?? '');
    return messages.map((m) =>
      m.id === messageId ? { ...m, content: m.content + token, isStreaming: true } : m,
    );
  }

  if (method === 'thinking.delta' || method === 'reasoning.delta') {
    const delta = String(params.delta ?? '');
    return messages.map((m) =>
      m.id === messageId
        ? { ...m, thinking: (m.thinking ?? '') + delta, isStreaming: true }
        : m,
    );
  }

  if (method === 'tool.start') {
    const toolId = String(params.toolCallId ?? '');
    const toolName = String(params.name ?? 'tool');
    const args = (params.args as Record<string, unknown>) ?? {};
    return messages.map((m) => {
      if (m.id !== messageId) return m;
      const existing = m.toolCalls ?? [];
      if (existing.some((t) => t.id === toolId)) return m;
      const record: ToolCallRecord = {
        id: toolId,
        name: toolName,
        args,
        status: 'running',
        startedAt: Date.now(),
      };
      return { ...m, toolCalls: [...existing, record] };
    });
  }

  if (method === 'tool.awaiting_approval') {
    const toolId = String(params.toolCallId ?? '');
    return messages.map((m) => {
      if (m.id !== messageId) return m;
      const updated = (m.toolCalls ?? []).map((t) =>
        t.id === toolId ? { ...t, status: 'awaiting_approval' as const } : t,
      );
      return { ...m, toolCalls: updated };
    });
  }

  if (method === 'tool.complete') {
    const toolId = String(params.toolCallId ?? '');
    const status = (params.status as ToolCallRecord['status']) ?? 'completed';
    const result = typeof params.result === 'string' ? params.result : undefined;
    const error = typeof params.error === 'string' ? params.error : undefined;
    const durationMs = typeof params.durationMs === 'number' ? params.durationMs : undefined;
    return messages.map((m) => {
      if (m.id !== messageId) return m;
      const updated = (m.toolCalls ?? []).map((t) =>
        t.id === toolId
          ? { ...t, status, result, error, durationMs, completedAt: Date.now() }
          : t,
      );
      return { ...m, toolCalls: updated };
    });
  }

  if (method === 'message.complete' || method === 'message.done') {
    const finalContent =
      typeof params.content === 'string' ? params.content : undefined;
    const tokensIn =
      typeof params.tokensIn === 'number' ? params.tokensIn : undefined;
    const tokensOut =
      typeof params.tokensOut === 'number' ? params.tokensOut : undefined;
    const error = typeof params.error === 'string' ? params.error : undefined;
    return messages.map((m) =>
      m.id === messageId
        ? {
            ...m,
            content: finalContent !== undefined ? finalContent : m.content,
            tokensIn: tokensIn ?? m.tokensIn,
            tokensOut: tokensOut ?? m.tokensOut,
            error: error ?? m.error,
            isStreaming: false,
          }
        : m,
    );
  }

  if (method === 'btw.complete') {
    const btwMsg: ChatMessage = {
      id: messageId || `btw_${Date.now()}`,
      sessionId,
      role: 'btw',
      content: String(params.content ?? ''),
      model: typeof params.model === 'string' ? params.model : undefined,
      timestamp: Date.now(),
      isStreaming: false,
    };
    return [...messages, btwMsg];
  }

  return messages;
}
