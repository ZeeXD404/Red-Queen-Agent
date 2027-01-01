export interface GatewayUrlValidation {
  ok: boolean;
  url: string;
  error?: string;
}

/**
 * Normalizes and validates a user-supplied Red Queen Gateway base URL.
 * Allows http:// and https:// only, strips trailing slashes and query/hash fragments.
 */
export function normalizeGatewayBaseUrl(raw: string): GatewayUrlValidation {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, url: '' };
  }
  if (/^(javascript|data|file|ftp|vbscript|about):/i.test(trimmed)) {
    return { ok: false, url: '', error: 'Only http:// and https:// gateway URLs are supported.' };
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { ok: false, url: '', error: 'Enter a valid http:// or https:// server URL.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, url: '', error: 'Only http:// and https:// gateway URLs are supported.' };
  }
  if (!parsed.hostname) {
    return { ok: false, url: '', error: 'Gateway URL is missing a hostname.' };
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return {
    ok: true,
    url: `${parsed.origin}${cleanPath}`,
  };
}

/**
 * Guards the frontend against SPA HTML fallbacks (e.g. Capacitor serving index.html
 * with HTTP 200 for /api/bootstrap inside a standalone Android APK).
 */
export function isValidBootstrapPayload(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  return (
    Array.isArray(obj.sessions) &&
    Array.isArray(obj.profiles) &&
    typeof obj.activeProfileId === 'string' &&
    obj.messages !== null &&
    typeof obj.messages === 'object'
  );
}

/**
 * Detects HTML document responses when JSON API data is expected.
 */
export function looksLikeHtmlResponse(contentType: string | null, bodyText: string): boolean {
  if (contentType && /text\/html/i.test(contentType)) return true;
  const head = bodyText.trimStart().slice(0, 64).toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html');
}

/**
 * Identifies standalone mobile WebView origins where no embedded Express backend exists.
 */
export function isCapacitorOrigin(protocol: string, hostname: string): boolean {
  const proto = protocol.toLowerCase();
  const host = hostname.toLowerCase();
  if (proto === 'capacitor:' || proto === 'ionic:' || proto === 'file:') return true;
  // Capacitor Android defaults to https://localhost with no port and no local Node backend
  if (proto === 'https:' && host === 'localhost') return true;
  return false;
}
