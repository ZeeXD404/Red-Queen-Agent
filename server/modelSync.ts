import type { LlmProviderId, ModelOption } from '../src/core/types';
import { PROVIDER_CATALOG, resolveProviderApiKey } from './secretsStore';
import { store } from './store';

interface RemoteModelRecord {
  id?: unknown;
  name?: unknown;
  display_name?: unknown;
  context_length?: unknown;
  active?: unknown;
}

const SKIP_GROQ_MODEL_RE = /whisper|tts|playai|orpheus|allam|guard|safeguard|embed|rerank/i;
const KEEP_OPENAI_CHAT_RE = /^(gpt-|o1|o3|o4|o5)/i;
const SKIP_OPENAI_NON_CHAT_RE = /audio|realtime|transcribe|tts|whisper|image|embed|moderation|davinci|babbage/i;

function formatShortLabel(providerPrefix: string, rawId: string, displayName?: string): string {
  const clean = (displayName || rawId).replace(/:free$/i, ' (Free)').trim();
  if (clean.toLowerCase().startsWith(providerPrefix.toLowerCase())) return clean;
  return `${providerPrefix} · ${clean}`;
}

export async function syncLiveModelsForProvider(
  providerId: Exclude<LlmProviderId, 'google-gemini'>,
): Promise<{ ok: true; provider: LlmProviderId; count: number; models: ModelOption[] }> {
  const meta = PROVIDER_CATALOG.find((p) => p.id === providerId);
  if (!meta) throw new Error(`Unsupported provider: ${providerId}`);

  const resolved = resolveProviderApiKey(providerId);
  if (providerId !== 'openrouter' && !resolved.key) {
    throw new Error(`Save your ${meta.name} API key (${meta.envVar}) first before syncing live models.`);
  }

  let url = `${meta.baseUrl}/models`;
  const headers: Record<string, string> = {};

  if (providerId === 'anthropic') {
    headers['x-api-key'] = resolved.key!;
    headers['anthropic-version'] = '2023-06-01';
    url = `${meta.baseUrl}/models?limit=100`;
  } else if (resolved.key) {
    headers.Authorization = `Bearer ${resolved.key}`;
  }

  const res = await fetch(url, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`${meta.name} /models failed (${res.status}): ${body.slice(0, 220)}`);
  }

  const payload = (await res.json()) as { data?: RemoteModelRecord[] };
  const rows = Array.isArray(payload.data) ? payload.data : [];
  const synced: ModelOption[] = [];

  if (providerId === 'openrouter') {
    // Always keep free auto-router first, then all live :free models
    const freeRows = rows
      .filter(
        (r) =>
          typeof r.id === 'string' &&
          (r.id === 'openrouter/free' || r.id.endsWith(':free')) &&
          !r.id.startsWith('~'),
      )
      .sort((a, b) => {
        if (a.id === 'openrouter/free') return -1;
        if (b.id === 'openrouter/free') return 1;
        return String(a.id).localeCompare(String(b.id));
      })
      .slice(0, 25);

    for (const r of freeRows) {
      const rawId = String(r.id);
      const localId = rawId === 'openrouter/free' ? 'openrouter/free' : `openrouter/${rawId}`;
      const displayName = typeof r.name === 'string' ? r.name : rawId;
      const ctx = typeof r.context_length === 'number' && r.context_length > 0 ? r.context_length : 128000;
      synced.push({
        id: localId,
        label: rawId === 'openrouter/free' ? 'OpenRouter · Free Router (Auto)' : formatShortLabel('OpenRouter', rawId, displayName),
        provider: 'openrouter',
        contextWindow: ctx,
        supportsReasoning: /reasoning|think|r1|glm|intellect|nemotron/i.test(rawId),
        tier: /1\.7b|nano|lightning|mini|flash/i.test(rawId) ? 'fast' : /ultra|550b|super/i.test(rawId) ? 'deep' : 'balanced',
        description: `Live OpenRouter free model (${Math.round(ctx / 1000)}K ctx).`,
      });
    }
  } else if (providerId === 'groq') {
    const active = rows
      .filter((r) => typeof r.id === 'string' && r.active !== false && !SKIP_GROQ_MODEL_RE.test(r.id))
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));

    for (const r of active) {
      const rawId = String(r.id);
      const ctx = typeof r.context_length === 'number' && r.context_length > 0 ? r.context_length : 131072;
      synced.push({
        id: `groq/${rawId}`,
        label: formatShortLabel('Groq', rawId),
        provider: 'groq',
        contextWindow: ctx,
        supportsReasoning: /gpt-oss|qwen|think|reason|r1/i.test(rawId),
        tier: /20b|8b|fast|mini/i.test(rawId) ? 'fast' : /120b/i.test(rawId) ? 'deep' : 'balanced',
        description: `Live Groq LPU model synced from your account (${Math.round(ctx / 1000)}K ctx).`,
      });
    }
  } else if (providerId === 'xai-grok') {
    const chatRows = rows
      .filter((r) => typeof r.id === 'string' && !/image|video|imagine|embed|voice/i.test(r.id))
      .sort((a, b) => String(b.id).localeCompare(String(a.id)));

    for (const r of chatRows.slice(0, 15)) {
      const rawId = String(r.id);
      synced.push({
        id: rawId,
        label: formatShortLabel('xAI', rawId),
        provider: 'xai-grok',
        contextWindow: typeof r.context_length === 'number' && r.context_length > 0 ? r.context_length : 256000,
        supportsReasoning: true,
        tier: /mini|fast/i.test(rawId) ? 'fast' : 'deep',
        description: `Live xAI model synced from /v1/models.`,
      });
    }
  } else if (providerId === 'anthropic') {
    for (const r of rows.slice(0, 15)) {
      if (typeof r.id !== 'string') continue;
      const rawId = r.id;
      const label = formatShortLabel('Anthropic', rawId, typeof r.display_name === 'string' ? r.display_name : undefined);
      synced.push({
        id: rawId,
        label,
        provider: 'anthropic',
        contextWindow: 200000,
        supportsReasoning: !/haiku/i.test(rawId),
        tier: /haiku/i.test(rawId) ? 'fast' : /opus|fable|mythos/i.test(rawId) ? 'deep' : 'balanced',
        description: `Live Anthropic Claude model synced from /v1/models.`,
      });
    }
  } else if (providerId === 'openai') {
    const chatRows = rows
      .filter(
        (r) =>
          typeof r.id === 'string' &&
          KEEP_OPENAI_CHAT_RE.test(r.id) &&
          !SKIP_OPENAI_NON_CHAT_RE.test(r.id),
      )
      .sort((a, b) => String(b.id).localeCompare(String(a.id)));

    for (const r of chatRows.slice(0, 18)) {
      const rawId = String(r.id);
      synced.push({
        id: rawId,
        label: formatShortLabel('OpenAI', rawId),
        provider: 'openai',
        contextWindow: 256000,
        supportsReasoning: /astra|sol|o1|o3|o4|o5/i.test(rawId),
        tier: /luna|mini|nano/i.test(rawId) ? 'fast' : /astra|pro/i.test(rawId) ? 'deep' : 'balanced',
        description: `Live OpenAI model synced from /v1/models.`,
      });
    }
  }

  if (synced.length === 0) {
    throw new Error(`No compatible chat models returned by ${meta.name} /models.`);
  }

  store.mutate((st) => {
    const others = st.models.filter((m) => m.provider !== providerId);
    // Keep google-gemini models pinned at the front for default ergonomics
    const gemini = others.filter((m) => m.provider === 'google-gemini');
    const rest = others.filter((m) => m.provider !== 'google-gemini');
    st.models = [...gemini, ...rest, ...synced];

    const validIds = new Set(st.models.map((m) => m.id));
    const fallbackId = synced[0]?.id ?? 'gemini-3.5-flash-lite';
    for (const session of st.sessions) {
      if (!validIds.has(session.model) && inferIsProviderMatch(session.model, providerId)) {
        session.model = fallbackId;
      }
    }
    for (const profile of st.profiles) {
      if (!validIds.has(profile.model) && inferIsProviderMatch(profile.model, providerId)) {
        profile.model = fallbackId;
      }
    }
  });

  store.appendLog('INFO', 'models.sync', `Synced ${synced.length} live model(s) from ${meta.name}.`);
  return { ok: true, provider: providerId, count: synced.length, models: synced };
}

function inferIsProviderMatch(modelId: string, providerId: LlmProviderId): boolean {
  if (providerId === 'groq') return modelId.startsWith('groq/');
  if (providerId === 'openrouter') return modelId.startsWith('openrouter/');
  if (providerId === 'xai-grok') return modelId.startsWith('grok-');
  if (providerId === 'anthropic') return modelId.startsWith('claude-');
  if (providerId === 'openai') return /^(gpt-|o1|o3|o4|o5)/i.test(modelId);
  return false;
}
