import fs from 'fs';
import path from 'path';
import type { LlmProviderId, ProviderStatusItem } from '../src/core/types';

const DATA_DIR = path.resolve(process.cwd(), '.redqueen-data');
const KEYS_FILE = path.join(DATA_DIR, 'provider-keys.json');

interface StoredKeyRecord {
  key: string;
  updatedAt: number;
}

type KeyMap = Partial<Record<LlmProviderId, StoredKeyRecord>>;

interface ProviderMetadata {
  id: LlmProviderId;
  name: string;
  baseUrl: string;
  envVar: string;
  altEnvVar?: string;
  envManagedOnly?: boolean;
  placeholder: string;
}

export const PROVIDER_CATALOG: ProviderMetadata[] = [
  {
    id: 'google-gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com',
    envVar: 'GEMINI_API_KEY',
    envManagedOnly: true,
    placeholder: 'Managed via Settings > Secrets (GEMINI_API_KEY)',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    envVar: 'OPENROUTER_API_KEY',
    placeholder: 'sk-or-v1-...',
  },
  {
    id: 'groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    envVar: 'GROQ_API_KEY',
    placeholder: 'gsk_...',
  },
  {
    id: 'xai-grok',
    name: 'xAI Grok',
    baseUrl: 'https://api.x.ai/v1',
    envVar: 'XAI_API_KEY',
    altEnvVar: 'GROK_API_KEY',
    placeholder: 'xai-...',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    baseUrl: 'https://api.anthropic.com/v1',
    envVar: 'ANTHROPIC_API_KEY',
    placeholder: 'sk-ant-...',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    envVar: 'OPENAI_API_KEY',
    placeholder: 'sk-...',
  },
];

function readKeysFromDisk(): KeyMap {
  try {
    if (!fs.existsSync(KEYS_FILE)) return {};
    const raw = fs.readFileSync(KEYS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as KeyMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeKeysToDisk(map: KeyMap): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${KEYS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(map, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, KEYS_FILE);
  try {
    fs.chmodSync(KEYS_FILE, 0o600);
  } catch {
    // Ignore chmod failures on virtual filesystems
  }
}

export function maskSecretKey(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'Not Configured';
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••••••${trimmed.slice(-4)}`;
}

export function resolveProviderApiKey(providerId: LlmProviderId): {
  key: string | null;
  source: 'env' | 'vault' | 'none';
  updatedAt?: number;
} {
  const meta = PROVIDER_CATALOG.find((p) => p.id === providerId);
  if (!meta) return { key: null, source: 'none' };

  if (providerId === 'google-gemini') {
    const k = process.env.GEMINI_API_KEY?.trim();
    return k ? { key: k, source: 'env' } : { key: null, source: 'none' };
  }

  const disk = readKeysFromDisk();
  const stored = disk[providerId];
  if (stored?.key?.trim()) {
    return { key: stored.key.trim(), source: 'vault', updatedAt: stored.updatedAt };
  }

  const envPrimary = process.env[meta.envVar]?.trim();
  if (envPrimary) return { key: envPrimary, source: 'env' };
  if (meta.altEnvVar) {
    const envAlt = process.env[meta.altEnvVar]?.trim();
    if (envAlt) return { key: envAlt, source: 'env' };
  }

  return { key: null, source: 'none' };
}

export function saveProviderApiKey(providerId: LlmProviderId, rawKey: string): ProviderStatusItem {
  if (providerId === 'google-gemini') {
    throw new Error('Gemini API key is managed exclusively through server environment secrets.');
  }
  const meta = PROVIDER_CATALOG.find((p) => p.id === providerId);
  if (!meta) {
    throw new Error(`Unsupported AI provider: ${providerId}`);
  }
  const clean = rawKey.trim();
  if (!clean) {
    throw new Error('API key cannot be empty.');
  }
  const disk = readKeysFromDisk();
  disk[providerId] = { key: clean, updatedAt: Date.now() };
  writeKeysToDisk(disk);
  return getProviderStatuses().find((p) => p.id === providerId)!;
}

export function deleteProviderApiKey(providerId: LlmProviderId): ProviderStatusItem {
  if (providerId === 'google-gemini') {
    throw new Error('Gemini API key is managed via server environment.');
  }
  const disk = readKeysFromDisk();
  delete disk[providerId];
  writeKeysToDisk(disk);
  return getProviderStatuses().find((p) => p.id === providerId)!;
}

export function getProviderStatuses(): ProviderStatusItem[] {
  return PROVIDER_CATALOG.map((meta) => {
    const resolved = resolveProviderApiKey(meta.id);
    return {
      id: meta.id,
      name: meta.name,
      baseUrl: meta.baseUrl,
      envVar: meta.envVar,
      configured: Boolean(resolved.key),
      source: resolved.source,
      maskedKey: resolved.key ? maskSecretKey(resolved.key) : 'Not Configured',
      envManagedOnly: meta.envManagedOnly,
      placeholder: meta.placeholder,
      updatedAt: resolved.updatedAt,
    };
  });
}

export function getAllSecretValuesForRedaction(): string[] {
  const secrets = new Set<string>();
  const envKeys = [
    'GEMINI_API_KEY',
    'OPENROUTER_API_KEY',
    'GROQ_API_KEY',
    'XAI_API_KEY',
    'GROK_API_KEY',
    'ANTHROPIC_API_KEY',
    'OPENAI_API_KEY',
  ];
  for (const ek of envKeys) {
    const val = process.env[ek]?.trim();
    if (val && val.length >= 8) secrets.add(val);
  }
  const disk = readKeysFromDisk();
  for (const rec of Object.values(disk)) {
    if (rec?.key && rec.key.trim().length >= 8) {
      secrets.add(rec.key.trim());
    }
  }
  return Array.from(secrets);
}
