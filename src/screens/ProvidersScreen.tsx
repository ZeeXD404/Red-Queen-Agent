import React, { useState } from 'react';
import { Check, CheckCircle2, KeyRound, Lock, Plus, RefreshCw, Shield, Trash2 } from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import { useRedQueen } from '../context/RedQueenContext';
import type { LlmProviderId } from '../core/types';
import { gateway } from '../services/gatewayClient';

export const ProvidersScreen: React.FC = () => {
  const { data, refresh, showToast } = useRedQueen();
  const [addOpen, setAddOpen] = useState(false);
  const [provider, setProvider] = useState('tavily');
  const [label, setLabel] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [savingProvider, setSavingProvider] = useState<string | null>(null);
  const [syncingProvider, setSyncingProvider] = useState<string | null>(null);

  const aiProviders = data?.providers ?? [];
  const oauthProviders = data?.oauthProviders ?? [];
  const credentialPool = data?.credentialPool ?? [];

  const syncProviderModels = async (providerId: LlmProviderId) => {
    if (providerId === 'google-gemini') return;
    setSyncingProvider(providerId);
    try {
      const res = await gateway.rest<{ count: number }>(
        `/api/providers/${encodeURIComponent(providerId)}/models/sync`,
        { method: 'POST' },
      );
      await refresh();
      showToast(`Synced ${res.count} live model(s) from ${providerId}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Model sync failed');
    } finally {
      setSyncingProvider(null);
    }
  };

  const saveProviderKey = async (providerId: LlmProviderId) => {
    const rawKey = (keyDrafts[providerId] ?? '').trim();
    if (!rawKey) return;
    setSavingProvider(providerId);
    try {
      await gateway.rest('/api/providers/keys', {
        method: 'POST',
        body: JSON.stringify({ provider: providerId, apiKey: rawKey }),
      });
      setKeyDrafts((prev) => ({ ...prev, [providerId]: '' }));
      // Auto-sync live available models for this account immediately
      let syncNote = '';
      if (providerId !== 'google-gemini') {
        try {
          const synced = await gateway.rest<{ count: number }>(
            `/api/providers/${encodeURIComponent(providerId)}/models/sync`,
            { method: 'POST' },
          );
          syncNote = ` · ${synced.count} live models synced`;
        } catch {
          syncNote = ' · click Sync to load live models';
        }
      }
      await refresh();
      showToast(`Saved ${providerId} API key${syncNote}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save API key');
    } finally {
      setSavingProvider(null);
    }
  };

  const removeProviderKey = async (providerId: LlmProviderId) => {
    setSavingProvider(providerId);
    try {
      await gateway.rest(`/api/providers/keys/${encodeURIComponent(providerId)}`, {
        method: 'DELETE',
      });
      await refresh();
      showToast(`Removed saved key for ${providerId}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to remove key');
    } finally {
      setSavingProvider(null);
    }
  };

  const addCredential = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await gateway.rest('/api/credentials/pool', {
        method: 'POST',
        body: JSON.stringify({ provider, label: label || provider, key: secretKey }),
      });
      setAddOpen(false);
      setLabel('');
      setSecretKey('');
      await refresh();
      showToast('Credential added to pool');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to add credential');
    }
  };

  const removeCredential = async (id: string) => {
    try {
      await gateway.rest(`/api/credentials/pool/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await refresh();
      showToast('Credential removed');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const configuredCount = aiProviders.filter((p) => p.configured).length;

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <ScreenTopBar
        title="AI Providers & Key Vault"
        subtitle={`${configuredCount}/${aiProviders.length} inference providers active · ${credentialPool.length} pooled key(s)`}
        actions={
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="min-h-[40px] px-3.5 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> Add Pool Key
          </button>
        }
      />

      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="max-w-4xl mx-auto space-y-6">
          {/* Multi-Provider LLM API Keys */}
          <section className="space-y-3">
            <div>
              <h2 className="font-display text-base font-semibold">Inference Providers (Server-Side Vault)</h2>
              <p className="text-xs text-[var(--rq-on-surface-variant)]">
                External keys are stored strictly on the Red Queen server outside the workspace and redacted from all shell subprocesses. Saving a key automatically syncs live models from that provider.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {aiProviders.map((prov) => {
                const isGemini = prov.id === 'google-gemini';
                const draft = keyDrafts[prov.id] ?? '';
                const isBusy = savingProvider === prov.id;
                const isSyncing = syncingProvider === prov.id;
                const canSync = prov.id === 'openrouter' || prov.configured;

                return (
                  <div
                    key={prov.id}
                    data-testid={`provider-card-${prov.id}`}
                    className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 space-y-3 flex flex-col justify-between"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display font-semibold text-sm flex items-center gap-2">
                          <KeyRound className="w-4 h-4 text-[var(--rq-primary)] shrink-0" />
                          {prov.name}
                        </span>
                        <span
                          className="text-xs font-mono whitespace-nowrap"
                          style={{
                            color: prov.configured ? 'var(--rq-success)' : 'var(--rq-on-surface-variant)',
                          }}
                        >
                          {prov.configured ? `Ready · ${prov.source}` : 'Not configured'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[11px] font-mono text-[var(--rq-on-surface-variant)] truncate">
                          {prov.envVar}
                          {prov.maskedKey ? ` · ${prov.maskedKey}` : ''}
                        </div>
                        {!isGemini && (
                          <button
                            type="button"
                            disabled={!canSync || isSyncing}
                            onClick={() => syncProviderModels(prov.id)}
                            className="text-[11px] font-medium text-[var(--rq-primary)] hover:underline inline-flex items-center gap-1 disabled:opacity-40 shrink-0"
                          >
                            <RefreshCw className={`w-3 h-3 ${isSyncing ? 'animate-spin' : ''}`} />
                            {isSyncing ? 'Syncing…' : prov.id === 'openrouter' ? 'Sync Free' : 'Sync Models'}
                          </button>
                        )}
                      </div>
                    </div>

                    {isGemini ? (
                      <div className="rounded-xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] px-3 py-2 text-xs text-[var(--rq-on-surface-variant)] flex items-center gap-2">
                        <Lock className="w-3.5 h-3.5 text-[var(--rq-primary)] shrink-0" />
                        <span>Managed automatically via server runtime secret.</span>
                      </div>
                    ) : (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          saveProviderKey(prov.id);
                        }}
                        className="flex items-center gap-2"
                      >
                        <input
                          type="password"
                          value={draft}
                          onChange={(e) =>
                            setKeyDrafts((prev) => ({ ...prev, [prov.id]: e.target.value }))
                          }
                          placeholder={prov.configured ? 'Replace API key…' : `Paste ${prov.name} API key…`}
                          aria-label={`${prov.name} API key`}
                          className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-xs font-mono outline-none focus:border-[var(--rq-primary)]"
                        />
                        <button
                          type="submit"
                          disabled={!draft.trim() || isBusy}
                          aria-label={`Save ${prov.name} key`}
                          className="min-h-[38px] px-3 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1 disabled:opacity-40 shrink-0"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Save
                        </button>
                        {prov.source === 'vault' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => removeProviderKey(prov.id)}
                            aria-label={`Remove ${prov.name} key`}
                            className="min-h-[38px] min-w-[38px] rounded-xl border border-[var(--rq-outline-variant)] flex items-center justify-center text-[var(--rq-error)] hover:bg-[var(--rq-surface-high)] shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-base font-semibold">OAuth & Identity Providers</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {oauthProviders.map((op) => (
                <div
                  key={op.id}
                  className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display font-semibold text-sm flex items-center gap-2">
                      <Shield className="w-4 h-4 text-[var(--rq-primary)]" />
                      {op.name}
                    </span>
                    <span
                      className={`text-xs inline-flex items-center gap-1 ${
                        op.connected ? 'text-[var(--rq-success)]' : 'text-[var(--rq-on-surface-variant)]'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {op.connected ? 'Connected' : 'Disconnected'}
                    </span>
                  </div>
                  {op.accountEmail && (
                    <p className="text-xs text-[var(--rq-on-surface-variant)]">{op.accountEmail}</p>
                  )}
                  <p className="text-xs font-mono text-[var(--rq-on-surface-variant)]">
                    Scopes: {op.scopes.join(', ') || 'server-managed'}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-base font-semibold">Credential Pool (Masked Tool Keys)</h2>
            {credentialPool.length === 0 && (
              <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-6 text-sm text-[var(--rq-on-surface-variant)]">
                No extra pooled tool keys configured.
              </div>
            )}
            <div className="space-y-2.5">
              {credentialPool.map((c) => (
                <div
                  key={c.id}
                  className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-[var(--rq-primary)]" />
                      <span className="font-medium text-sm">{c.label}</span>
                      <span className="text-xs font-mono text-[var(--rq-on-surface-variant)]">
                        · {c.provider}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-[var(--rq-on-surface-variant)] tabular-nums">
                      {c.maskedKey} · {c.healthy ? 'Healthy' : 'Degraded'} · Uses: {c.usageCount}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeCredential(c.id)}
                    aria-label={`Delete ${c.label}`}
                    className="min-h-[38px] min-w-[38px] rounded-xl border border-[var(--rq-outline-variant)] flex items-center justify-center text-[var(--rq-error)]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {addOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={addCredential}
            className="w-full max-w-md rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3"
          >
            <h3 className="font-display text-lg font-semibold">Add External Tool Pool Key</h3>
            <input
              required
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              placeholder="Provider (e.g. github, tavily, custom)"
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
            />
            <input
              required
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Friendly label"
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
            />
            <input
              required
              type="password"
              value={secretKey}
              onChange={(e) => setSecretKey(e.target.value)}
              placeholder="Secret key (stored masked on server)"
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm font-mono"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="min-h-[38px] px-4 rounded-xl border border-[var(--rq-outline-variant)] text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[38px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-sm font-medium"
              >
                Add Key
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
