import {
  isCapacitorOrigin,
  looksLikeHtmlResponse,
  normalizeGatewayBaseUrl,
} from '../core/bootstrapValidation';
import { buildRpcRequest, type JsonRpcResponse } from '../core/gatewayProtocol';

type EventListener = (method: string, params: Record<string, unknown>) => void;
type StatusListener = (status: 'connecting' | 'connected' | 'disconnected') => void;

const GATEWAY_URL_STORAGE_KEY = 'rq_gateway_url';

function readStoredGatewayUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const raw = window.localStorage.getItem(GATEWAY_URL_STORAGE_KEY) ?? '';
    const check = normalizeGatewayBaseUrl(raw);
    return check.ok ? check.url : '';
  } catch {
    return '';
  }
}

class GatewayClient {
  private ws: WebSocket | null = null;
  private pending = new Map<string, { resolve: (val: unknown) => void; reject: (err: Error) => void }>();
  private eventListeners = new Set<EventListener>();
  private statusListeners = new Set<StatusListener>();
  private status: 'connecting' | 'connected' | 'disconnected' = 'disconnected';
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private listenersBound = false;
  private rpcSeq = 1;
  private activeProfileId = 'red-queen';
  private baseUrl = readStoredGatewayUrl();

  private bindNetworkListeners(): void {
    if (this.listenersBound || typeof window === 'undefined') return;
    this.listenersBound = true;
    window.addEventListener('online', () => this.reconnectNow());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && (!this.ws || this.ws.readyState === WebSocket.CLOSED)) {
        this.reconnectNow();
      }
    });
  }

  isStandaloneUnconfigured(): boolean {
    if (typeof window === 'undefined') return false;
    return !this.baseUrl && isCapacitorOrigin(window.location.protocol, window.location.hostname);
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  getWebSocketUrl(pathname: string): string {
    const cleanPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
    if (this.baseUrl && (this.baseUrl.startsWith('http://') || this.baseUrl.startsWith('https://'))) {
      return this.baseUrl.replace(/^http/i, 'ws') + cleanPath;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}${cleanPath}`;
  }

  reconnectNow(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectAttempt = 0;
    if (this.ws && this.ws.readyState !== WebSocket.OPEN && this.ws.readyState !== WebSocket.CONNECTING) {
      this.ws = null;
    }
    this.connect();
  }

  setProfile(profileId: string): void {
    this.activeProfileId = profileId;
  }

  setBaseUrl(url: string): void {
    const check = normalizeGatewayBaseUrl(url);
    const trimmed = check.ok ? check.url : url.trim().replace(/\/+$/, '');
    if (typeof window !== 'undefined') {
      try {
        if (trimmed) {
          window.localStorage.setItem(GATEWAY_URL_STORAGE_KEY, trimmed);
        } else {
          window.localStorage.removeItem(GATEWAY_URL_STORAGE_KEY);
        }
      } catch {
        // ignore storage errors
      }
    }
    if (trimmed !== this.baseUrl) {
      this.baseUrl = trimmed;
      this.disconnect();
      this.reconnectAttempt = 0;
      this.connect();
    }
  }

  getStatus(): 'connecting' | 'connected' | 'disconnected' {
    return this.status;
  }

  onEvent(fn: EventListener): () => void {
    this.eventListeners.add(fn);
    return () => this.eventListeners.delete(fn);
  }

  onStatus(fn: StatusListener): () => void {
    this.statusListeners.add(fn);
    fn(this.status);
    return () => this.statusListeners.delete(fn);
  }

  private setStatus(next: 'connecting' | 'connected' | 'disconnected'): void {
    this.status = next;
    for (const fn of this.statusListeners) fn(next);
  }

  connect(): void {
    if (typeof window === 'undefined') return;
    this.bindNetworkListeners();
    if (this.isStandaloneUnconfigured()) {
      this.setStatus('disconnected');
      return;
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    let wsUrl: string;
    if (this.baseUrl && (this.baseUrl.startsWith('http://') || this.baseUrl.startsWith('https://'))) {
      wsUrl = this.baseUrl.replace(/^http/, 'ws') + '/ws';
    } else {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      wsUrl = `${proto}//${window.location.host}/ws`;
    }

    this.setStatus('connecting');
    try {
      const socket = new WebSocket(wsUrl);
      this.ws = socket;

      socket.onopen = () => {
        this.reconnectAttempt = 0;
        this.setStatus('connected');
        this.rpc('client.hello', { client: 'red-queen-web', version: '2.4.0' }).catch(() => {});
      };

      socket.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data)) as JsonRpcResponse;
          if (msg.id && this.pending.has(msg.id)) {
            const p = this.pending.get(msg.id)!;
            this.pending.delete(msg.id);
            if (msg.error) {
              p.reject(new Error(msg.error.message || 'RPC error'));
            } else {
              p.resolve(msg.result);
            }
          } else if (msg.method) {
            for (const fn of this.eventListeners) {
              fn(msg.method, msg.params ?? {});
            }
          }
        } catch {
          // ignore malformed frames
        }
      };

      socket.onclose = () => {
        if (this.ws === socket) {
          this.ws = null;
          this.setStatus('disconnected');
          this.scheduleReconnect();
        }
      };

      socket.onerror = () => {
        // onclose always follows and triggers reconnect cleanly
      };
    } catch {
      this.setStatus('disconnected');
      this.scheduleReconnect();
    }
  }

  disconnect(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      old.close();
    }
  }

  private scheduleReconnect(): void {
    if (typeof window === 'undefined' || this.reconnectTimer !== null || this.isStandaloneUnconfigured()) {
      return;
    }
    const delayMs = Math.min(5000, 1500 + this.reconnectAttempt * 1000);
    this.reconnectAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delayMs);
  }

  async rpc<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.connect();
      await new Promise<void>((resolve, reject) => {
        const start = Date.now();
        const check = () => {
          if (this.ws?.readyState === WebSocket.OPEN) return resolve();
          if (Date.now() - start > 5000) return reject(new Error('WebSocket connection timed out'));
          window.setTimeout(check, 60);
        };
        check();
      });
    }

    const id = `rpc_${this.rpcSeq++}`;
    const frame = buildRpcRequest(id, method, params, this.activeProfileId);

    return new Promise<T>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`RPC timeout for ${method}`));
        }
      }, 45000);

      this.pending.set(id, {
        resolve: (v) => {
          window.clearTimeout(timer);
          resolve(v as T);
        },
        reject: (e) => {
          window.clearTimeout(timer);
          reject(e);
        },
      });

      this.ws!.send(JSON.stringify(frame));
    });
  }

  async rest<T = unknown>(path: string, init?: RequestInit): Promise<T> {
    if (this.isStandaloneUnconfigured() && path.startsWith('/api/')) {
      throw new Error(
        'No Red Queen Gateway server is configured yet. Enter your Gateway Server URL below to connect this APK.',
      );
    }
    const url = this.baseUrl ? `${this.baseUrl}${path}` : path;
    const res = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
    const text = await res.text();
    const contentType = res.headers.get('content-type');
    if (path.startsWith('/api/') && looksLikeHtmlResponse(contentType, text)) {
      throw new Error(
        'Gateway endpoint returned HTML instead of JSON. Enter a valid Red Queen Gateway Server URL below.',
      );
    }
    let data: unknown = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      if (path.startsWith('/api/')) {
        throw new Error('Gateway returned an invalid JSON response.');
      }
      data = { raw: text };
    }
    if (!res.ok) {
      const errMsg =
        typeof data === 'object' && data !== null && 'error' in data
          ? String((data as { error: unknown }).error)
          : `HTTP ${res.status}`;
      throw new Error(errMsg);
    }
    return data as T;
  }
}

export const gateway = new GatewayClient();
