import dns from 'dns/promises';
import fs from 'fs';
import path from 'path';
import {
  auditHttpResponseHeaders,
  isBlockedIpAddress,
  scanCodeSnippetForIssues,
  validateExternalHttpUrl,
  type StaticScanFinding,
} from '../src/core/networkPolicy';
import { resolveStrictWorkspacePath } from './workspacePath';

const MAX_RESPONSE_BYTES = 128 * 1024;
const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 15_000;
const SKIP_SCAN_DIRS = new Set(['node_modules', '.git', '.sandbox-tmp', 'dist', 'build', '.next']);
const SCAN_EXTENSIONS = new Set([
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.jsx',
  '.py',
  '.sh',
  '.html',
  '.htm',
  '.css',
  '.json',
  '.yaml',
  '.yml',
  '.env',
  '.sql',
  '.go',
  '.rs',
  '.c',
  '.cpp',
  '.h',
]);

async function assertHostResolvesPublic(hostname: string): Promise<void> {
  const cleanHost = hostname.trim().replace(/^\[|\]$/g, '');
  if (isBlockedIpAddress(cleanHost)) {
    throw new Error(`Blocked internal/local IP: ${cleanHost}`);
  }
  // If already a public IP literal, skip DNS lookup
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(cleanHost) || cleanHost.includes(':')) {
    return;
  }
  const records = await dns.lookup(cleanHost, { all: true });
  if (!records.length) {
    throw new Error(`DNS resolution returned no addresses for ${cleanHost}`);
  }
  for (const rec of records) {
    if (isBlockedIpAddress(rec.address)) {
      throw new Error(`Blocked hostname "${cleanHost}" resolving to private/local IP ${rec.address}`);
    }
  }
}

export interface SafeHttpFetchResult {
  ok: boolean;
  requestedUrl: string;
  finalUrl: string;
  redirects: string[];
  status: number;
  statusText: string;
  durationMs: number;
  headers: Record<string, string>;
  setCookies: string[];
  bodyTruncated: boolean;
  bodyBytes: number;
  bodyPreview: string;
}

export async function runSafeHttpFetch(params: {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  includeBody?: boolean;
}): Promise<SafeHttpFetchResult> {
  const method = (params.method || 'GET').toUpperCase();
  const allowedMethods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
  if (!allowedMethods.has(method)) {
    throw new Error(`Unsupported HTTP method: ${method}`);
  }

  let currentUrl = params.url;
  const redirects: string[] = [];
  const start = Date.now();
  const safeReqHeaders: Record<string, string> = {
    'User-Agent': 'RedQueen-Agent/2.4 (Authorized Security & Dev Tool)',
  };
  if (params.headers && typeof params.headers === 'object') {
    for (const [k, v] of Object.entries(params.headers)) {
      const lower = k.toLowerCase();
      if (lower === 'host' || lower === 'content-length') continue;
      if (typeof v === 'string') safeReqHeaders[k] = v;
    }
  }

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const check = validateExternalHttpUrl(currentUrl);
    if (!check.ok) throw new Error(check.error);
    await assertHostResolvesPublic(check.url.hostname);

    const res = await fetch(check.url.toString(), {
      method: hop === 0 ? method : 'GET',
      headers: safeReqHeaders,
      body: hop === 0 && method !== 'GET' && method !== 'HEAD' ? params.body : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    const location = res.headers.get('location');
    if (location && res.status >= 300 && res.status < 400 && hop < MAX_REDIRECTS) {
      const nextUrl = new URL(location, check.url).toString();
      redirects.push(nextUrl);
      currentUrl = nextUrl;
      continue;
    }

    const headersObj: Record<string, string> = {};
    res.headers.forEach((value, key) => {
      headersObj[key.toLowerCase()] = value;
    });
    const setCookies =
      typeof (res.headers as { getSetCookie?: () => string[] }).getSetCookie === 'function'
        ? (res.headers as { getSetCookie: () => string[] }).getSetCookie()
        : res.headers.get('set-cookie')
          ? [res.headers.get('set-cookie')!]
          : [];

    let bodyPreview = '';
    let bodyBytes = 0;
    let bodyTruncated = false;

    if (params.includeBody !== false && method !== 'HEAD' && res.body) {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        bodyBytes += value.byteLength;
        if (bodyBytes <= MAX_RESPONSE_BYTES) {
          chunks.push(value);
        } else {
          const remaining = MAX_RESPONSE_BYTES - (bodyBytes - value.byteLength);
          if (remaining > 0) chunks.push(value.slice(0, remaining));
          bodyTruncated = true;
          await reader.cancel().catch(() => {});
          break;
        }
      }
      bodyPreview = Buffer.concat(chunks).toString('utf8');
    }

    return {
      ok: res.ok,
      requestedUrl: params.url,
      finalUrl: check.url.toString(),
      redirects,
      status: res.status,
      statusText: res.statusText,
      durationMs: Date.now() - start,
      headers: headersObj,
      setCookies,
      bodyTruncated,
      bodyBytes,
      bodyPreview: bodyPreview.slice(0, 16_000),
    };
  }

  throw new Error(`Exceeded maximum redirect limit (${MAX_REDIRECTS}).`);
}

export async function runSecurityAuditUrl(targetUrl: string) {
  const fetchResult = await runSafeHttpFetch({
    url: targetUrl,
    method: 'GET',
    includeBody: true,
  });

  const findings = auditHttpResponseHeaders(
    fetchResult.finalUrl,
    fetchResult.headers,
    fetchResult.setCookies,
  );

  // Extract page title and visible tech hints from HTML if applicable
  const contentType = fetchResult.headers['content-type'] ?? '';
  const isHtml = contentType.includes('text/html');
  let htmlTitle = '';
  let formsWithoutHttpsAction = 0;
  let scriptCount = 0;
  if (isHtml && fetchResult.bodyPreview) {
    const titleMatch = fetchResult.bodyPreview.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (titleMatch?.[1]) htmlTitle = titleMatch[1].replace(/\s+/g, ' ').trim().slice(0, 120);
    scriptCount = (fetchResult.bodyPreview.match(/<script\b/gi) ?? []).length;
    formsWithoutHttpsAction = (fetchResult.bodyPreview.match(/action\s*=\s*["']http:\/\//gi) ?? []).length;
    if (formsWithoutHttpsAction > 0) {
      findings.push({
        check: 'Mixed-Content Form Actions',
        severity: 'medium',
        status: 'warn',
        detail: `${formsWithoutHttpsAction} form(s) submit over plain http://.`,
      });
    }
  }

  return {
    targetUrl,
    finalUrl: fetchResult.finalUrl,
    status: fetchResult.status,
    durationMs: fetchResult.durationMs,
    redirects: fetchResult.redirects,
    contentType,
    htmlTitle,
    scriptCount,
    summary: {
      fail: findings.filter((f) => f.status === 'fail').length,
      warn: findings.filter((f) => f.status === 'warn').length,
      pass: findings.filter((f) => f.status === 'pass').length,
    },
    findings,
  };
}

export function runWorkspaceSecurityScan(workspaceRoot: string, subdir = '') {
  const startDir = resolveStrictWorkspacePath(workspaceRoot, subdir || '');
  if (!fs.existsSync(startDir)) {
    return { error: `Directory not found: ${subdir || '/'}` };
  }

  const findings: StaticScanFinding[] = [];
  let scannedFiles = 0;
  const maxFiles = 150;

  const walk = (dir: string) => {
    if (scannedFiles >= maxFiles) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (scannedFiles >= maxFiles) break;
      if (SKIP_SCAN_DIRS.has(entry.name)) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(abs);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!SCAN_EXTENSIONS.has(ext) && !entry.name.startsWith('.env')) continue;
        const stat = fs.statSync(abs);
        if (stat.size > 256 * 1024) continue;
        const rel = path.relative(workspaceRoot, abs).split(path.sep).join('/');
        const text = fs.readFileSync(abs, 'utf8');
        scannedFiles += 1;
        findings.push(...scanCodeSnippetForIssues(rel, text));
      }
    }
  };

  if (fs.statSync(startDir).isFile()) {
    const rel = path.relative(workspaceRoot, startDir).split(path.sep).join('/');
    scannedFiles = 1;
    findings.push(...scanCodeSnippetForIssues(rel, fs.readFileSync(startDir, 'utf8')));
  } else {
    walk(startDir);
  }

  const severityOrder = { high: 0, medium: 1, low: 2 };
  findings.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  return {
    scannedRoot: subdir || '/',
    scannedFiles,
    summary: {
      high: findings.filter((f) => f.severity === 'high').length,
      medium: findings.filter((f) => f.severity === 'medium').length,
      low: findings.filter((f) => f.severity === 'low').length,
    },
    findings: findings.slice(0, 60),
  };
}

export function inspectWorkspaceSitePreview(workspaceRoot: string, relPath = 'index.html') {
  const cleanRel = (relPath || 'index.html').replace(/^\/+/, '');
  const abs = resolveStrictWorkspacePath(workspaceRoot, cleanRel);
  if (!fs.existsSync(abs)) {
    return { ok: false, error: `Site entry not found in workspace: ${cleanRel}` };
  }

  let entryAbs = abs;
  let entryRel = cleanRel;
  if (fs.statSync(abs).isDirectory()) {
    entryAbs = path.join(abs, 'index.html');
    entryRel = path.posix.join(cleanRel, 'index.html');
    if (!fs.existsSync(entryAbs)) {
      return { ok: false, error: `No index.html inside folder "${cleanRel}".` };
    }
  }

  const html = fs.readFileSync(entryAbs, 'utf8');
  const entryDir = path.dirname(entryAbs);
  const refs = new Set<string>();
  const refRegex = /\b(?:src|href)\s*=\s*["']([^"'#?]+)(?:[?#][^"']*)?["']/gi;
  let m: RegExpExecArray | null;
  while ((m = refRegex.exec(html)) !== null) {
    const target = (m[1] ?? '').trim();
    if (
      !target ||
      /^(https?:|mailto:|tel:|data:|javascript:|\/\/)/i.test(target)
    ) {
      continue;
    }
    refs.add(target);
  }

  const missingAssets: string[] = [];
  for (const ref of refs) {
    const candidate = ref.startsWith('/')
      ? resolveStrictWorkspacePath(workspaceRoot, ref.slice(1))
      : path.resolve(entryDir, ref);
    const normRoot = path.resolve(workspaceRoot);
    if (
      (candidate !== normRoot && !candidate.startsWith(normRoot + path.sep)) ||
      !fs.existsSync(candidate)
    ) {
      missingAssets.push(ref);
    }
  }

  const previewUrl = `/api/preview/${entryRel.split('/').map(encodeURIComponent).join('/')}`;
  return {
    ok: true,
    entryPath: entryRel,
    previewUrl,
    bytes: Buffer.byteLength(html, 'utf8'),
    localAssetCount: refs.size,
    missingAssets,
  };
}
