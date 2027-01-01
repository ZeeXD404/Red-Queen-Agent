export interface SecurityAuditFinding {
  check: string;
  severity: 'info' | 'low' | 'medium' | 'high';
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface StaticScanFinding {
  file: string;
  line: number;
  severity: 'low' | 'medium' | 'high';
  rule: string;
  message: string;
  excerpt: string;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

function parseIpv4(ip: string): number[] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return nums;
}

/**
 * Returns true if an IPv4 or IPv6 address belongs to loopback, private, link-local,
 * cloud metadata, CGNAT, multicast, or unspecified address space.
 */
export function isBlockedIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice('::ffff:'.length);
    if (parseIpv4(mapped)) return isBlockedIpAddress(mapped);
  }

  const v4 = parseIpv4(ip);
  if (v4) {
    const [a, b] = v4 as [number, number, number, number];
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 127) return true; // Loopback 127.0.0.0/8
    if (a === 169 && b === 254) return true; // Link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  // IPv6 checks
  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // Unique local fc00::/7
  if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
    return true; // Link-local fe80::/10
  }
  if (ip.startsWith('ff')) return true; // Multicast
  return false;
}

export function isBlockedHostname(rawHostname: string): boolean {
  const host = rawHostname.trim().toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (BLOCKED_HOSTNAMES.has(host)) return true;
  if (host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  if (parseIpv4(host) || host.includes(':')) {
    return isBlockedIpAddress(host);
  }
  return false;
}

/**
 * Validates that a target URL for http_fetch / security_audit_url uses http/https,
 * contains no embedded credentials, and does not point at local/internal networks.
 */
export function validateExternalHttpUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { ok: false, error: 'URL is required.' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: `Invalid URL: ${trimmed}` };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: `Unsupported protocol "${parsed.protocol}". Only http: and https: are allowed.` };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Embedded URL credentials are not allowed.' };
  }
  if (isBlockedHostname(parsed.hostname)) {
    return { ok: false, error: `Blocked internal/local host: ${parsed.hostname}` };
  }
  return { ok: true, url: parsed };
}

/**
 * Audits HTTP response headers, transport scheme, cookie flags, CORS policy,
 * and server version disclosure for authorized defensive assessments.
 */
export function auditHttpResponseHeaders(
  finalUrl: string,
  headers: Record<string, string>,
  setCookies: string[] = [],
): SecurityAuditFinding[] {
  const get = (name: string) => headers[name.toLowerCase()] ?? '';
  const findings: SecurityAuditFinding[] = [];
  const isHttps = finalUrl.toLowerCase().startsWith('https://');

  findings.push({
    check: 'Transport (HTTPS)',
    severity: isHttps ? 'info' : 'high',
    status: isHttps ? 'pass' : 'fail',
    detail: isHttps
      ? 'Final endpoint uses HTTPS.'
      : 'Final endpoint is served over unencrypted HTTP.',
  });

  if (isHttps) {
    const hsts = get('strict-transport-security');
    findings.push({
      check: 'Strict-Transport-Security',
      severity: hsts ? 'info' : 'medium',
      status: hsts ? 'pass' : 'warn',
      detail: hsts || 'Missing HSTS header.',
    });
  }

  const csp = get('content-security-policy');
  if (!csp) {
    findings.push({
      check: 'Content-Security-Policy',
      severity: 'medium',
      status: 'warn',
      detail: 'Missing Content-Security-Policy header.',
    });
  } else if (/unsafe-inline|unsafe-eval/i.test(csp)) {
    findings.push({
      check: 'Content-Security-Policy',
      severity: 'low',
      status: 'warn',
      detail: `CSP present but uses relaxed directive(s): ${csp.slice(0, 140)}`,
    });
  } else {
    findings.push({
      check: 'Content-Security-Policy',
      severity: 'info',
      status: 'pass',
      detail: 'CSP header present without unsafe-inline/unsafe-eval.',
    });
  }

  const xcto = get('x-content-type-options');
  findings.push({
    check: 'X-Content-Type-Options',
    severity: xcto.toLowerCase() === 'nosniff' ? 'info' : 'low',
    status: xcto.toLowerCase() === 'nosniff' ? 'pass' : 'warn',
    detail: xcto || 'Missing X-Content-Type-Options: nosniff.',
  });

  const xfo = get('x-frame-options');
  const hasFrameAncestors = /frame-ancestors/i.test(csp);
  findings.push({
    check: 'Clickjacking Protection',
    severity: xfo || hasFrameAncestors ? 'info' : 'low',
    status: xfo || hasFrameAncestors ? 'pass' : 'warn',
    detail: xfo || (hasFrameAncestors ? 'Protected by CSP frame-ancestors.' : 'Missing X-Frame-Options and CSP frame-ancestors.'),
  });

  const rp = get('referrer-policy');
  findings.push({
    check: 'Referrer-Policy',
    severity: rp ? 'info' : 'low',
    status: rp ? 'pass' : 'warn',
    detail: rp || 'Missing Referrer-Policy header.',
  });

  const pp = get('permissions-policy');
  findings.push({
    check: 'Permissions-Policy',
    severity: pp ? 'info' : 'info',
    status: pp ? 'pass' : 'warn',
    detail: pp || 'Missing Permissions-Policy header.',
  });

  const acao = get('access-control-allow-origin');
  const acac = get('access-control-allow-credentials');
  if (acao === '*' && acac.toLowerCase() === 'true') {
    findings.push({
      check: 'CORS Configuration',
      severity: 'high',
      status: 'fail',
      detail: 'Permissive Access-Control-Allow-Origin: * combined with Allow-Credentials: true.',
    });
  } else if (acao === '*') {
    findings.push({
      check: 'CORS Configuration',
      severity: 'low',
      status: 'warn',
      detail: 'Wildcard Access-Control-Allow-Origin: * detected (fine only for public non-sensitive APIs).',
    });
  }

  const disclosed = [get('server'), get('x-powered-by')].filter(Boolean);
  if (disclosed.length > 0) {
    findings.push({
      check: 'Server Header Disclosure',
      severity: 'low',
      status: 'warn',
      detail: `Server discloses technology headers: ${disclosed.join(' | ')}`,
    });
  }

  for (const cookie of setCookies.slice(0, 10)) {
    const cookieName = cookie.split('=')[0]?.trim() || 'cookie';
    const missing: string[] = [];
    if (isHttps && !/;\s*secure\b/i.test(cookie)) missing.push('Secure');
    if (!/;\s*httponly\b/i.test(cookie)) missing.push('HttpOnly');
    if (!/;\s*samesite=/i.test(cookie)) missing.push('SameSite');
    if (missing.length > 0) {
      findings.push({
        check: `Cookie Flags (${cookieName})`,
        severity: missing.includes('HttpOnly') || missing.includes('Secure') ? 'medium' : 'low',
        status: 'warn',
        detail: `Cookie "${cookieName}" is missing attribute(s): ${missing.join(', ')}.`,
      });
    }
  }

  return findings;
}

const STATIC_RULES: Array<{
  rule: string;
  severity: 'low' | 'medium' | 'high';
  regex: RegExp;
  message: string;
  redact?: boolean;
}> = [
  {
    rule: 'hardcoded-api-key',
    severity: 'high',
    regex: /\b(AIza[0-9A-Za-z_-]{25,}|sk-ant-[0-9A-Za-z_-]{20,}|sk-or-v1-[0-9A-Za-z_-]{20,}|gsk_[0-9A-Za-z_-]{20,}|xai-[0-9A-Za-z_-]{20,}|sk-proj-[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16})\b/,
    message: 'Possible hardcoded API key or cloud credential detected.',
    redact: true,
  },
  {
    rule: 'private-key-material',
    severity: 'high',
    regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/,
    message: 'Private key material detected inside workspace file.',
    redact: true,
  },
  {
    rule: 'dynamic-code-exec',
    severity: 'high',
    regex: /\b(eval\s*\(|new\s+Function\s*\()/,
    message: 'Dynamic code execution can allow injection if input is untrusted.',
  },
  {
    rule: 'raw-html-sink',
    severity: 'medium',
    regex: /(dangerouslySetInnerHTML|\.innerHTML\s*=|document\.write\s*\()/,
    message: 'Raw HTML sink detected; verify escaping/sanitization to avoid XSS.',
  },
  {
    rule: 'shell-exec-interpolation',
    severity: 'high',
    regex: /\b(exec|execSync)\s*\(\s*`[^`]*\$\{/,
    message: 'Shell command string interpolation detected; prefer spawn/execFile with argument arrays.',
  },
  {
    rule: 'javascript-url-scheme',
    severity: 'medium',
    regex: /href\s*=\s*["']\s*javascript:/i,
    message: 'Executable javascript: URI detected.',
  },
  {
    rule: 'insecure-tls-disabled',
    severity: 'high',
    regex: /rejectUnauthorized\s*:\s*false/,
    message: 'TLS certificate verification disabled.',
  },
  {
    rule: 'permissive-cors-wildcard',
    severity: 'low',
    regex: /Access-Control-Allow-Origin['"]?\s*[:=,]\s*['"]\*['"]/,
    message: 'Wildcard CORS header detected; restrict origin for authenticated endpoints.',
  },
];

export function scanCodeSnippetForIssues(relPath: string, content: string): StaticScanFinding[] {
  const findings: StaticScanFinding[] = [];
  const lines = content.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx] ?? '';
    if (!line || line.length > 2000) continue;
    for (const rule of STATIC_RULES) {
      if (rule.regex.test(line)) {
        findings.push({
          file: relPath,
          line: idx + 1,
          severity: rule.severity,
          rule: rule.rule,
          message: rule.message,
          excerpt: rule.redact ? '[REDACTED_SECRET_MATCH]' : line.trim().slice(0, 140),
        });
      }
    }
  }
  return findings;
}
