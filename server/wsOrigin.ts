export interface WsOriginEnv {
  APP_URL?: string;
  NG_ALLOWED_HOSTS?: string;
  ALLOWED_WS_ORIGINS?: string;
}

const NATIVE_APP_ORIGINS = new Set(['capacitor://localhost', 'ionic://localhost']);

function addHostTokens(target: Set<string>, raw: string | string[] | undefined): void {
  if (!raw) return;
  const list = Array.isArray(raw) ? raw : [raw];
  for (const item of list) {
    for (const part of item.split(',')) {
      const token = part.trim().toLowerCase();
      if (!token) continue;
      if (token.includes('://')) {
        try {
          target.add(new URL(token).host.toLowerCase());
        } catch {
          // Ignore malformed URL entries
        }
      } else {
        target.add(token);
      }
    }
  }
}

/**
 * Validates WebSocket upgrade Origin against:
 * - Same-origin Host header
 * - Reverse-proxy X-Forwarded-Host header (Cloud Run / Nginx / AI Studio preview)
 * - Configured APP_URL, NG_ALLOWED_HOSTS, and optional ALLOWED_WS_ORIGINS
 * - Native Capacitor/Ionic WebView origins
 *
 * Still rejects arbitrary cross-site origins (e.g. https://evil.example.com) and "null".
 */
export function isAllowedWsOrigin(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  forwardedHostHeader?: string | string[] | undefined,
  env: WsOriginEnv = {},
): boolean {
  if (!originHeader) return true; // Non-browser / CLI / native clients

  const trimmedOrigin = originHeader.trim();
  if (!trimmedOrigin || trimmedOrigin.toLowerCase() === 'null') return false;

  if (NATIVE_APP_ORIGINS.has(trimmedOrigin.toLowerCase())) {
    return true;
  }

  let originHost: string;
  let originHostname: string;
  try {
    const parsed = new URL(trimmedOrigin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    originHost = parsed.host.toLowerCase();
    originHostname = parsed.hostname.toLowerCase();
  } catch {
    return false;
  }

  const allowedHosts = new Set<string>();
  addHostTokens(allowedHosts, hostHeader);
  addHostTokens(allowedHosts, forwardedHostHeader);
  addHostTokens(allowedHosts, env.APP_URL);
  addHostTokens(allowedHosts, env.NG_ALLOWED_HOSTS);
  addHostTokens(allowedHosts, env.ALLOWED_WS_ORIGINS);

  if (allowedHosts.has(originHost)) return true;

  // Match hostname without port for TLS-terminated proxies forwarding internal ports
  for (const allowed of allowedHosts) {
    const allowedHostname = allowed.split(':')[0];
    if (allowedHostname && allowedHostname === originHostname && allowedHostname !== 'localhost' && allowedHostname !== '127.0.0.1') {
      return true;
    }
  }

  return false;
}
