import type { IncomingMessage } from 'http';
import type { Duplex } from 'stream';
import { WebSocketServer, WebSocket } from 'ws';
import type { JsonRpcRequest } from '../src/core/gatewayProtocol';
import type { ChatMessage, ReasoningEffort } from '../src/core/types';
import { runAgentTurn, runOneShotLlm } from './geminiAgent';
import { requestShellApproval, resolvePendingApproval } from './sandboxExecutor';
import { store } from './store';

export interface WsGatewayHandle {
  broadcastEvent: (method: string, params: Record<string, unknown>) => void;
  getClientCount: () => number;
  handleUpgrade: (req: IncomingMessage, socket: Duplex, head: Buffer) => void;
}

const activeTurnAborts = new Map<string, AbortController>();

export function attachWebSocketGateway(): WsGatewayHandle {
  const wss = new WebSocketServer({ noServer: true });
  const clients = new Set<WebSocket>();

  function sendJson(ws: WebSocket, payload: unknown): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  function broadcastEvent(method: string, params: Record<string, unknown>): void {
    const frame = JSON.stringify({ jsonrpc: '2.0', method, params });
    for (const client of clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(frame);
      }
    }
  }

  wss.on('connection', (ws) => {
    clients.add(ws);
    let isAlive = true;
    ws.on('pong', () => {
      isAlive = true;
    });
    const heartbeat = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) {
        clearInterval(heartbeat);
        return;
      }
      if (!isAlive) {
        clearInterval(heartbeat);
        ws.terminate();
        return;
      }
      isAlive = false;
      try {
        ws.ping();
      } catch {
        clearInterval(heartbeat);
      }
    }, 25_000);
    ws.once('close', () => clearInterval(heartbeat));

    const s = store.get();

    sendJson(ws, {
      jsonrpc: '2.0',
      method: 'gateway.ready',
      params: {
        agent: 'Red Queen Agent',
        version: '2.4.0-redqueen',
        activeProfileId: s.activeProfileId,
        timestamp: Date.now(),
      },
    });

    ws.on('message', async (raw) => {
      let req: JsonRpcRequest;
      try {
        req = JSON.parse(raw.toString()) as JsonRpcRequest;
      } catch {
        return;
      }

      const id = req.id;
      const method = req.method;
      const params = req.params ?? {};

      const replyOk = (result: unknown) => {
        if (id) sendJson(ws, { jsonrpc: '2.0', id, result });
      };
      const replyErr = (code: number, message: string) => {
        if (id) sendJson(ws, { jsonrpc: '2.0', id, error: { code, message } });
      };

      try {
        switch (method) {
          case 'client.hello':
          case 'ping': {
            replyOk({ pong: true, timestamp: Date.now(), agent: 'Red Queen Agent' });
            break;
          }

          case 'runtime.describe': {
            const st = store.get();
            replyOk({
              agent: 'Red Queen Agent',
              activeProfileId: st.activeProfileId,
              models: st.models,
              skillsCount: st.skills.filter((k) => k.enabled).length,
            });
            break;
          }

          case 'session.list': {
            const profileId = typeof params.profile === 'string' ? params.profile : store.get().activeProfileId;
            const list = store.get().sessions.filter((x) => !profileId || x.profileId === profileId);
            replyOk({ sessions: list });
            break;
          }

          case 'session.create': {
            const st = store.get();
            const profile = st.profiles.find((p) => p.id === (params.profile || st.activeProfileId)) ?? st.profiles[0];
            const now = Date.now();
            const newId = `sess_${now}_${Math.random().toString(36).slice(2, 6)}`;
            const session = {
              id: newId,
              profileId: profile.id,
              projectId: typeof params.projectId === 'string' ? params.projectId : st.projects[0]?.id ?? null,
              title: typeof params.title === 'string' && params.title.trim() ? params.title.trim() : 'New Red Queen Session',
              model: typeof params.model === 'string' ? params.model : profile.model,
              provider: profile.provider,
              reasoningEffort: (params.reasoningEffort as ReasoningEffort) || profile.reasoningEffort,
              createdAt: now,
              updatedAt: now,
              archived: false,
              tokensIn: 0,
              tokensOut: 0,
              messageCount: 0,
              lastPreview: '',
            };
            store.mutate((d) => {
              d.sessions.unshift(session);
              d.messages[newId] = [];
            });
            replyOk({ session });
            broadcastEvent('session.updated', { session });
            break;
          }

          case 'session.resume': {
            const sessionId = String(params.sessionId ?? '');
            const session = store.get().sessions.find((x) => x.id === sessionId);
            if (!session) {
              replyErr(404, 'Session not found');
              break;
            }
            const messages = store.get().messages[sessionId] ?? [];
            replyOk({ session, messages });
            break;
          }

          case 'session.delete': {
            const sessionId = String(params.sessionId ?? '');
            store.mutate((d) => {
              d.sessions = d.sessions.filter((x) => x.id !== sessionId);
              delete d.messages[sessionId];
            });
            replyOk({ ok: true });
            break;
          }

          case 'session.archive': {
            const sessionId = String(params.sessionId ?? '');
            const archived = Boolean(params.archived ?? true);
            store.mutate((d) => {
              const s = d.sessions.find((x) => x.id === sessionId);
              if (s) s.archived = archived;
            });
            replyOk({ ok: true });
            break;
          }

          case 'session.mutate': {
            const sessionId = String(params.sessionId ?? '');
            const op = String(params.operation ?? '');
            const st = store.get();
            const session = st.sessions.find((x) => x.id === sessionId);
            if (!session) {
              replyErr(404, 'Session not found');
              break;
            }
            if (op === 'rename') {
              const title = String(params.title ?? '').trim();
              store.mutate((d) => {
                const s = d.sessions.find((x) => x.id === sessionId)!;
                s.title = title || s.title;
                s.updatedAt = Date.now();
              });
              replyOk({ session: store.get().sessions.find((x) => x.id === sessionId) });
            } else if (op === 'model') {
              store.mutate((d) => {
                const s = d.sessions.find((x) => x.id === sessionId)!;
                if (typeof params.model === 'string') s.model = params.model;
                if (typeof params.reasoningEffort === 'string') s.reasoningEffort = params.reasoningEffort as ReasoningEffort;
                s.updatedAt = Date.now();
              });
              replyOk({ session: store.get().sessions.find((x) => x.id === sessionId) });
            } else if (op === 'rewind') {
              const count = Number(params.count ?? 1);
              store.mutate((d) => {
                const list = d.messages[sessionId] ?? [];
                // Remove last N user+assistant pairs
                let removed = 0;
                while (list.length > 0 && removed < count * 2) {
                  list.pop();
                  removed++;
                }
                d.messages[sessionId] = list;
                const s = d.sessions.find((x) => x.id === sessionId)!;
                s.messageCount = list.length;
                s.updatedAt = Date.now();
              });
              replyOk({ messages: store.get().messages[sessionId] ?? [] });
            } else {
              replyOk({ ok: true });
            }
            break;
          }

          case 'session.branch': {
            const sessionId = String(params.sessionId ?? '');
            const parent = store.get().sessions.find((x) => x.id === sessionId);
            if (!parent) {
              replyErr(404, 'Parent session not found');
              break;
            }
            const upToMessageId = typeof params.messageId === 'string' ? params.messageId : undefined;
            const parentMsgs = store.get().messages[sessionId] ?? [];
            const cutIdx = upToMessageId ? parentMsgs.findIndex((m) => m.id === upToMessageId) : parentMsgs.length - 1;
            const copied = (cutIdx >= 0 ? parentMsgs.slice(0, cutIdx + 1) : parentMsgs).map((m) => ({ ...m }));
            const now = Date.now();
            const branchId = `sess_branch_${now}`;
            const branchSession = {
              ...parent,
              id: branchId,
              title: typeof params.title === 'string' && params.title ? params.title : `${parent.title} (Branch)`,
              createdAt: now,
              updatedAt: now,
              parentSessionId: parent.id,
              branchPointMessageId: upToMessageId,
              messageCount: copied.length,
            };
            for (const m of copied) m.sessionId = branchId;
            store.mutate((d) => {
              d.sessions.unshift(branchSession);
              d.messages[branchId] = copied;
            });
            replyOk({ session: branchSession, messages: copied });
            break;
          }

          case 'session.compress': {
            const sessionId = String(params.sessionId ?? '');
            const focus = String(params.focusTopic ?? '');
            const msgs = store.get().messages[sessionId] ?? [];
            const transcript = msgs.map((m) => `${m.role}: ${m.content}`).join('\n');
            const summary = await runOneShotLlm(
              `Compress and summarize this conversation preserving all technical decisions, file paths, and open tasks.${focus ? ` Focus on: ${focus}` : ''}\n\n${transcript}`,
              'You are a lossless technical context compressor.',
              store.get().auxTasks.compression,
            );
            const compactedMsg: ChatMessage = {
              id: `msg_comp_${Date.now()}`,
              sessionId,
              role: 'system',
              content: `Context Compressed Summary:\n\n${summary}`,
              timestamp: Date.now(),
            };
            store.mutate((d) => {
              d.messages[sessionId] = [compactedMsg];
              const s = d.sessions.find((x) => x.id === sessionId);
              if (s) {
                s.messageCount = 1;
                s.updatedAt = Date.now();
              }
            });
            replyOk({ messages: [compactedMsg] });
            break;
          }

          case 'session.interrupt':
          case 'prompt.cancel': {
            const sessionId = String(params.sessionId ?? '');
            const ctrl = activeTurnAborts.get(sessionId);
            if (ctrl) {
              ctrl.abort();
              activeTurnAborts.delete(sessionId);
            }
            replyOk({ ok: true });
            break;
          }

          case 'prompt.submit': {
            const sessionId = String(params.sessionId ?? '');
            const text = String(params.text ?? '').trim();
            const attachments = Array.isArray(params.attachments)
              ? (params.attachments as Array<{ id: string; name: string; mimeType: string; size: number; dataUrl?: string }>)
              : undefined;

            if (!sessionId || !text) {
              replyErr(400, 'sessionId and text are required');
              break;
            }

            const userMsg: ChatMessage = {
              id: `msg_u_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              sessionId,
              role: 'user',
              content: text,
              attachments,
              timestamp: Date.now(),
            };

            store.mutate((d) => {
              d.messages[sessionId] = [...(d.messages[sessionId] ?? []), userMsg];
              const s = d.sessions.find((x) => x.id === sessionId);
              if (s) {
                if (s.title === 'New Red Queen Session' && text.length > 2) {
                  const cleanTitle = text.replace(/^\[Terminal Directive\]\s*/i, '').trim() || text;
                  s.title = cleanTitle.slice(0, 44) + (cleanTitle.length > 44 ? '…' : '');
                }
                s.messageCount = d.messages[sessionId].length;
                s.updatedAt = Date.now();
                s.lastPreview = text.replace(/^\[Terminal Directive\]\s*/i, '').slice(0, 120);
              }
            });

            replyOk({ accepted: true, userMessage: userMsg });

            // Abort any stale running turn for the same session to avoid duplicate overlapping replies
            const priorCtrl = activeTurnAborts.get(sessionId);
            if (priorCtrl) {
              priorCtrl.abort();
              activeTurnAborts.delete(sessionId);
            }

            const abortController = new AbortController();
            activeTurnAborts.set(sessionId, abortController);
            runAgentTurn(
              sessionId,
              text,
              {
                onEvent: (evMethod, evParams) => broadcastEvent(evMethod, evParams),
                abortSignal: abortController.signal,
              },
              attachments,
            ).finally(() => {
              if (activeTurnAborts.get(sessionId) === abortController) {
                activeTurnAborts.delete(sessionId);
              }
            });
            break;
          }

          case 'prompt.btw': {
            const sessionId = String(params.sessionId ?? '');
            const question = String(params.question ?? '').trim();
            const st = store.get();
            const msgs = st.messages[sessionId] ?? [];
            const sessModel = st.sessions.find((x) => x.id === sessionId)?.model || 'gemini-3.5-flash-lite';
            const context = msgs.slice(-6).map((m) => `${m.role}: ${m.content}`).join('\n');
            const answer = await runOneShotLlm(
              `Context:\n${context}\n\nSide question (answer briefly without changing workflow): ${question}`,
              'You are Red Queen answering a quick side question.',
              sessModel,
            );
            broadcastEvent('btw.complete', {
              sessionId,
              messageId: `btw_${Date.now()}`,
              content: answer,
              model: sessModel,
            });
            replyOk({ content: answer });
            break;
          }

          case 'prompt.background': {
            const sessionId = String(params.sessionId ?? '');
            const text = String(params.text ?? '').trim();
            const st = store.get();
            const sessModel = st.sessions.find((x) => x.id === sessionId)?.model || 'gemini-3.5-flash-lite';
            const subId = `sub_${Date.now()}`;
            const sub = {
              id: subId,
              sessionId,
              name: text.slice(0, 32) || 'Background Worker',
              task: text,
              status: 'running' as const,
              startedAt: Date.now(),
              tokensUsed: 0,
              tail: ['Dispatched background prompt...'],
            };
            store.mutate((d) => {
              d.subagents.unshift(sub);
            });
            replyOk({ subagent: sub });
            broadcastEvent('subagent.event', { subagent: sub });

            runOneShotLlm(text, 'You are a Red Queen background subagent.', sessModel)
              .then((out) => {
                store.mutate((d) => {
                  const s = d.subagents.find((x) => x.id === subId);
                  if (s) {
                    s.status = 'completed';
                    s.tokensUsed = Math.round((text.length + out.length) / 4);
                    s.tail.push(out);
                  }
                });
                broadcastEvent('background.complete', { subagentId: subId, output: out });
              })
              .catch((err) => {
                store.mutate((d) => {
                  const s = d.subagents.find((x) => x.id === subId);
                  if (s) {
                    s.status = 'failed';
                    s.tail.push(String(err));
                  }
                });
              });
            break;
          }

          case 'subagent.list': {
            replyOk({ subagents: store.get().subagents, delegationPaused: store.get().delegationPaused });
            break;
          }

          case 'delegation.pause': {
            const paused = Boolean(params.paused);
            store.mutate((d) => {
              d.delegationPaused = paused;
            });
            replyOk({ delegationPaused: paused });
            break;
          }

          case 'model.options': {
            replyOk({ models: store.get().models });
            break;
          }

          case 'config.get': {
            replyOk({ config: store.get().gatewayConfigRaw });
            break;
          }

          case 'config.set': {
            if (params.config && typeof params.config === 'object') {
              store.mutate((d) => {
                d.gatewayConfigRaw = params.config as Record<string, unknown>;
              });
            }
            replyOk({ config: store.get().gatewayConfigRaw });
            break;
          }

          case 'pet.info': {
            const st = store.get();
            const pet = st.pets.find((p) => p.slug === st.activePetSlug) ?? st.pets[0];
            replyOk({ pet, pets: st.pets });
            break;
          }

          case 'pet.select': {
            const slug = String(params.slug ?? '');
            const exists = store.get().pets.some((p) => p.slug === slug);
            if (!exists) {
              replyErr(404, `Pet "${slug}" not found`);
              break;
            }
            store.mutate((d) => {
              d.activePetSlug = slug;
              const p = d.pets.find((x) => x.slug === slug);
              if (p) p.enabled = true;
            });
            replyOk({ activePetSlug: slug });
            break;
          }

          case 'pet.scale': {
            const scale = Math.max(0.5, Math.min(2.0, Number(params.scale ?? 1.0)));
            store.mutate((d) => {
              const p = d.pets.find((x) => x.slug === d.activePetSlug);
              if (p) p.scale = scale;
            });
            replyOk({ scale });
            break;
          }

          case 'pet.rename': {
            const name = String(params.name ?? '').trim();
            store.mutate((d) => {
              const p = d.pets.find((x) => x.slug === d.activePetSlug);
              if (p && name) p.name = name;
            });
            replyOk({ ok: true });
            break;
          }

          case 'pet.disable': {
            const enabled = Boolean(params.enabled ?? false);
            store.mutate((d) => {
              const p = d.pets.find((x) => x.slug === d.activePetSlug);
              if (p) p.enabled = enabled;
            });
            replyOk({ enabled });
            break;
          }

          case 'sandbox.exec': {
            const command = String(params.command ?? '').trim();
            if (!command) {
              replyErr(400, 'command is required');
              break;
            }
            const { approval } = requestShellApproval({
              kind: 'command',
              command,
              language: 'bash',
              source: 'user',
              broadcastEvent,
            });
            replyOk({ requiresApproval: true, approval });
            break;
          }

          case 'sandbox.runCode': {
            const code = String(params.code ?? '');
            const rawLang = String(params.language ?? 'javascript');
            const language =
              rawLang === 'python'
                ? 'python'
                : rawLang === 'typescript'
                  ? 'typescript'
                  : rawLang === 'cpp'
                    ? 'cpp'
                    : 'javascript';
            const { approval } = requestShellApproval({
              kind: 'code',
              command: `[${language}] ${code.split(/\r?\n/).length} line(s)`,
              language,
              code,
              source: 'code_runner',
              broadcastEvent,
            });
            replyOk({ requiresApproval: true, approval });
            break;
          }

          case 'sandbox.resolveApproval': {
            const approvalId = String(params.approvalId ?? '');
            const decision = params.decision === 'approve' ? 'approve' : 'reject';
            const res = await resolvePendingApproval(approvalId, decision, broadcastEvent);
            replyOk(res);
            break;
          }

          default: {
            replyOk({ ok: true, method, note: 'Executed on Red Queen Gateway' });
          }
        }
      } catch (err) {
        replyErr(500, err instanceof Error ? err.message : String(err));
      }
    });

    ws.on('close', () => {
      clients.delete(ws);
    });
  });

  return {
    broadcastEvent,
    getClientCount: () => clients.size,
    handleUpgrade: (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    },
  };
}
