import type { IncomingMessage } from 'http';
import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import { isAllowedLiveVoice, type LiveVoiceName } from '../src/core/liveCallAudio';
import { store } from './store';

// Dedicated module-scope Live API client on v1beta (BidiGenerateContent requires v1beta).
const liveAi = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

const MAX_VIDEO_FRAME_B64_CHARS = 1_500_000; // ~1.1 MB JPEG safety cap
const MAX_AUDIO_CHUNK_B64_CHARS = 250_000;

interface ClientCallFrame {
  type?: string;
  voice?: string;
  language?: string;
  audio?: string;
  video?: string;
  mimeType?: string;
  text?: string;
}

function buildCallSystemInstruction(language: string): string {
  const langClause =
    language === 'id'
      ? 'Respond naturally in Bahasa Indonesia unless the user switches languages.'
      : language === 'en'
        ? 'Respond naturally in English unless the user switches languages.'
        : 'Match the language the user speaks (for example Bahasa Indonesia or English).';

  const activeProfile = store
    .get()
    .profiles.find((p) => p.id === store.get().activeProfileId);

  return [
    `You are Red Queen (${activeProfile?.displayName ?? 'Red Queen'}), a sharp, calm, helpful AI assistant speaking on a real-time voice and video call.`,
    langClause,
    'Keep spoken replies concise, conversational, and natural — avoid reading raw markdown symbols, long lists, or code syntax aloud unless explicitly asked.',
    'When camera frames are shared, you may gently observe visible objects, text, or facial expressions (like smiling, confused, or tired) only as helpful visual context; never claim certainty about hidden emotions.',
    'If the user asks for destructive actions or private system access, explain that shell and file changes happen safely through Chat/Terminal with explicit approval.',
  ].join(' ');
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // socket closing
    }
  }
}

export function createLiveCallWebSocketServer(): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', (clientWs: WebSocket, req: IncomingMessage) => {
    const reqUrl = new URL(req.url || '/ws/call', 'http://localhost');
    const requestedVoice = reqUrl.searchParams.get('voice') ?? 'Kore';
    const voiceName: LiveVoiceName = isAllowedLiveVoice(requestedVoice) ? requestedVoice : 'Kore';
    const language = reqUrl.searchParams.get('language') ?? 'auto';

    if (!liveAi || !process.env.GEMINI_API_KEY) {
      sendJson(clientWs, {
        type: 'error',
        message: 'Gemini Live API key is not configured on the server (GEMINI_API_KEY). Add it in Settings > Secrets and restart.',
      });
      clientWs.close(1011, 'Missing GEMINI_API_KEY');
      return;
    }

    let closed = false;
    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let lastVideoAt = 0;

    store.appendLog('INFO', 'live.call', `Starting Gemini Live call session (voice=${voiceName}, lang=${language}).`);

    const sessionPromise = liveAi.live
      .connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: buildCallSystemInstruction(language),
        },
        callbacks: {
          onopen: () => {
            if (!closed) {
              sendJson(clientWs, { type: 'ready', model: 'gemini-4-live', voice: voiceName });
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (closed) return;
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              sendJson(clientWs, {
                type: 'input_transcript',
                text: content.inputTranscription.text,
              });
            }
            if (content?.outputTranscription?.text) {
              sendJson(clientWs, {
                type: 'output_transcript',
                text: content.outputTranscription.text,
              });
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendJson(clientWs, {
                  type: 'audio',
                  data: part.inlineData.data,
                  mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
                });
              }
            }
            if (content?.interrupted) {
              sendJson(clientWs, { type: 'interrupted' });
            }
            if (content?.turnComplete) {
              sendJson(clientWs, { type: 'turn_complete' });
            }
          },
          onerror: (err) => {
            const msg = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? 'Live API error');
            store.appendLog('ERROR', 'live.call', `Gemini Live error: ${msg}`);
            if (!closed) {
              sendJson(clientWs, { type: 'error', message: msg });
            }
          },
          onclose: (evt) => {
            const reason = (evt as { reason?: string })?.reason || '';
            const code = (evt as { code?: number })?.code ?? 1000;
            store.appendLog('INFO', 'live.call', `Gemini Live session closed (code=${code}${reason ? `, reason=${reason}` : ''}).`);
            if (!closed) {
              sendJson(clientWs, {
                type: 'closed',
                code,
                reason: reason || (code !== 1000 ? `Call ended by server (code ${code}).` : 'Call ended.'),
              });
              closed = true;
              clientWs.close();
            }
          },
        },
      })
      .then((session) => {
        if (closed) {
          try {
            session.close();
          } catch {
            // ignore
          }
          return null;
        }
        liveSession = session;
        return session;
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        store.appendLog('ERROR', 'live.call', `Failed to open Gemini Live session: ${msg}`);
        if (!closed) {
          sendJson(clientWs, { type: 'error', message: msg });
          closed = true;
          clientWs.close(1011, 'Gemini Live connection failed');
        }
        return null;
      });

    clientWs.on('message', (raw) => {
      if (closed) return;
      let frame: ClientCallFrame;
      try {
        frame = JSON.parse(raw.toString()) as ClientCallFrame;
      } catch {
        return;
      }

      if (frame.type === 'end') {
        closed = true;
        try {
          liveSession?.close();
        } catch {
          // ignore
        }
        clientWs.close(1000, 'Ended by user');
        return;
      }

      void sessionPromise.then((session) => {
        if (!session || closed) return;
        try {
          if (frame.type === 'audio' && typeof frame.audio === 'string') {
            if (frame.audio.length === 0 || frame.audio.length > MAX_AUDIO_CHUNK_B64_CHARS) return;
            session.sendRealtimeInput({
              audio: {
                data: frame.audio,
                mimeType: 'audio/pcm;rate=16000',
              },
            });
          } else if (frame.type === 'video' && typeof frame.video === 'string') {
            const now = Date.now();
            // Enforce max ~1 FPS frame rate to avoid overwhelming Live API
            if (now - lastVideoAt < 850) return;
            if (frame.video.length === 0 || frame.video.length > MAX_VIDEO_FRAME_B64_CHARS) return;
            lastVideoAt = now;
            session.sendRealtimeInput({
              video: {
                data: frame.video,
                mimeType: frame.mimeType === 'image/png' ? 'image/png' : 'image/jpeg',
              },
            });
          } else if (frame.type === 'text' && typeof frame.text === 'string' && frame.text.trim()) {
            session.sendRealtimeInput({ text: frame.text.trim().slice(0, 1000) });
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          sendJson(clientWs, { type: 'error', message: msg });
        }
      });
    });

    let alive = true;
    clientWs.on('pong', () => {
      alive = true;
    });
    const heartbeat = setInterval(() => {
      if (clientWs.readyState !== WebSocket.OPEN) {
        clearInterval(heartbeat);
        return;
      }
      if (!alive) {
        clearInterval(heartbeat);
        clientWs.terminate();
        return;
      }
      alive = false;
      try {
        clientWs.ping();
      } catch {
        clearInterval(heartbeat);
      }
    }, 25_000);

    clientWs.on('close', () => {
      clearInterval(heartbeat);
      closed = true;
      try {
        liveSession?.close();
      } catch {
        // ignore
      }
      liveSession = null;
    });
  });

  return wss;
}
