const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

export const SENSITIVE_ENV_NAME_RE =
  /GEMINI_API_KEY|OPENROUTER_API_KEY|GROQ_API_KEY|XAI_API_KEY|GROK_API_KEY|ANTHROPIC_API_KEY|OPENAI_API_KEY|API_KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL|PRIVATE_KEY|AUTH|COOKIE/i;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Picks only explicitly allowlisted plain keys from an untrusted input object.
 * Drops prototype-pollution keys and ignores non-object inputs.
 */
export function pickAllowedFields<T extends Record<string, unknown>>(
  raw: unknown,
  allowedKeys: ReadonlyArray<string>,
): Partial<T> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const source = raw as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const key of allowedKeys) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    if (Object.prototype.hasOwnProperty.call(source, key)) {
      result[key] = source[key];
    }
  }
  return result as Partial<T>;
}

/**
 * Validates that a Markdown link destination uses a safe URL scheme.
 * Blocks javascript:, data:, vbscript:, and other executable schemes.
 */
export function isSafeMarkdownHref(rawHref: string): boolean {
  const trimmed = rawHref.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('#') || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return SAFE_PROTOCOLS.has(parsed.protocol.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Validates that a webhook or remote gateway URL is a well-formed http/https URL.
 */
export function isValidHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Strips sensitive fields (raw env values, gateway tokens, webhook secrets, PINs)
 * from backup snapshots before downloading.
 */
export function sanitizeBackupSnapshot<T extends Record<string, unknown>>(snapshot: T): T {
  const clone = JSON.parse(JSON.stringify(snapshot)) as Record<string, unknown>;
  if (Array.isArray(clone.envVars)) {
    clone.envVars = clone.envVars.map((item) => {
      if (!item || typeof item !== 'object') return item;
      const copy = { ...(item as Record<string, unknown>) };
      delete copy.rawValue;
      return copy;
    });
  }
  if (Array.isArray(clone.connections)) {
    clone.connections = clone.connections.map((item) => {
      if (!item || typeof item !== 'object') return item;
      const copy = { ...(item as Record<string, unknown>) };
      delete copy.token;
      return copy;
    });
  }
  if (Array.isArray(clone.webhooks)) {
    clone.webhooks = clone.webhooks.map((item) => {
      if (!item || typeof item !== 'object') return item;
      const copy = { ...(item as Record<string, unknown>) };
      delete copy.secret;
      return copy;
    });
  }
  if (clone.settings && typeof clone.settings === 'object') {
    const settingsCopy = { ...(clone.settings as Record<string, unknown>) };
    delete settingsCopy.appLockPin;
    clone.settings = settingsCopy;
  }
  return clone as T;
}

/**
 * Extracts assistant text from Gemini Interactions API `interaction.completed` steps
 * when streaming delta frames were omitted or empty.
 */
export function extractTextFromInteractionSteps(steps: unknown): string {
  if (!Array.isArray(steps)) return '';
  const chunks: string[] = [];
  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const s = step as { type?: unknown; content?: unknown; text?: unknown };
    if (s.type === 'model_output' && Array.isArray(s.content)) {
      for (const block of s.content) {
        if (!block || typeof block !== 'object') continue;
        const b = block as { type?: unknown; text?: unknown };
        if (b.type === 'text' && typeof b.text === 'string' && b.text) {
          chunks.push(b.text);
        }
      }
    } else if (s.type === 'text' && typeof s.text === 'string' && s.text) {
      chunks.push(s.text);
    }
  }
  return chunks.join('');
}
