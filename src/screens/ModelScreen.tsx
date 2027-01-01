import React, { useMemo, useState } from 'react';
import { Check, Cpu, KeyRound, Plus, Sparkles, Trash2 } from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import { useRedQueen } from '../context/RedQueenContext';
import type { LlmProviderId, ModelOption, ReasoningEffort } from '../core/types';
import { gateway } from '../services/gatewayClient';

const EFFORT_LEVELS: Array<{ id: ReasoningEffort; label: string; desc: string }> = [
  { id: 'minimal', label: 'Minimal', desc: 'Fastest direct response' },
  { id: 'low', label: 'Low', desc: 'Light verification' },
  { id: 'medium', label: 'Medium', desc: 'Balanced analysis' },
  { id: 'high', label: 'High', desc: 'Deep multi-step reasoning' },
  { id: 'xhigh', label: 'X-High', desc: 'Maximum deliberation depth' },
];

const PROVIDER_ORDER: Array<{ id: LlmProviderId; label: string }> = [
  { id: 'google-gemini', label: 'Google Gemini' },
  { id: 'openrouter', label: 'OpenRouter' },
  { id: 'groq', label: 'Groq' },
  { id: 'xai-grok', label: 'xAI Grok' },
  { id: 'anthropic', label: 'Anthropic Claude' },
  { id: 'openai', label: 'OpenAI' },
];

export const ModelScreen: React.FC = () => {
  const { data, refresh, navigate, showToast } = useRedQueen();
  const activeProfile =
    data?.profiles.find((p) => p.id === data.activeProfileId) ?? data?.profiles[0];
  const models = useMemo(() => data?.models ?? [], [data?.models]);
  const providers = useMemo(() => data?.providers ?? [], [data?.providers]);
  const auxTasks = data?.auxTasks;

  const [addOpen, setAddOpen] = useState(false);
  const [newProvider, setNewProvider] = useState<LlmProviderId>('openrouter');
  const [newId, setNewId] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newTier, setNewTier] = useState<'lite' | 'flash' | 'pro'>('pro');
  const [newCtx, setNewCtx] = useState('128000');

  const grouped = useMemo(() => {
    return PROVIDER_ORDER.map((p) => ({
      ...p,
      status: providers.find((x) => x.id === p.id),
      items: models.filter((m) => (m.provider as LlmProviderId) === p.id),
    })).filter((g) => g.items.length > 0);
  }, [models, providers]);

  const setProfileModel = async (modelId: string) => {
    if (!activeProfile) return;
    try {
      await gateway.rest(`/api/profiles/${encodeURIComponent(activeProfile.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ model: modelId }),
      });
      await refresh();
      showToast(`Default model set to ${modelId}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Model update failed');
    }
  };

  const setReasoning = async (effort: ReasoningEffort) => {
    if (!activeProfile) return;
    try {
      await gateway.rest(`/api/profiles/${encodeURIComponent(activeProfile.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ reasoningEffort: effort }),
      });
      await refresh();
      showToast(`Reasoning effort set to ${effort}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Effort update failed');
    }
  };

  const setAuxModel = async (key: keyof NonNullable<typeof auxTasks>, modelId: string) => {
    try {
      await gateway.rest('/api/models/aux', {
        method: 'PUT',
        body: JSON.stringify({ [key]: modelId }),
      });
      await refresh();
      showToast(`Auxiliary ${key} model updated`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const addCustomModel = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = newId.trim();
    if (!id) return;
    try {
      await gateway.rest('/api/models', {
        method: 'POST',
        body: JSON.stringify({
          id,
          label: newLabel.trim() || id,
          provider: newProvider,
          tier: newTier,
          contextWindow: Number(newCtx) || 128000,
        }),
      });
      setAddOpen(false);
      setNewId('');
      setNewLabel('');
      await refresh();
      showToast(`Registered model ${id}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to register model');
    }
  };

  const deleteModel = async (m: ModelOption) => {
    try {
      await gateway.rest(`/api/models/${encodeURIComponent(m.id)}`, { method: 'DELETE' });
      await refresh();
      showToast(`Removed ${m.label}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <ScreenTopBar
        title="Model & Multi-Provider Routing"
        subtitle={
          activeProfile
            ? `Active Profile: ${activeProfile.displayName} · ${activeProfile.model} (${activeProfile.reasoningEffort})`
            : 'Model selection'
        }
        actions={
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="min-h-[40px] px-3.5 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> Add Model
          </button>
        }
      />

      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="max-w-4xl mx-auto space-y-6">
          {/* Provider-Grouped Models */}
          {grouped.map((grp) => {
            const configured = grp.status?.configured ?? grp.id === 'google-gemini';
            return (
              <section key={grp.id} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-base font-semibold">{grp.label}</h2>
                    <span
                      className="text-xs font-mono"
                      style={{
                        color: configured ? 'var(--rq-success)' : 'var(--rq-warning)',
                      }}
                    >
                      · {configured ? 'Ready' : 'API Key Required'}
                    </span>
                  </div>
                  {!configured && (
                    <button
                      type="button"
                      onClick={() => navigate('providers')}
                      className="text-xs text-[var(--rq-primary)] hover:underline inline-flex items-center gap-1"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Configure Key in Providers
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {grp.items.map((m) => {
                    const selected = activeProfile?.model === m.id;
                    return (
                      <div
                        key={m.id}
                        className={`rounded-2xl border p-4 space-y-2 transition-colors flex flex-col justify-between ${
                          selected
                            ? 'border-[var(--rq-primary)] bg-[var(--rq-surface-high)]'
                            : 'border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] hover:border-[var(--rq-outline)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setProfileModel(m.id)}
                          className="text-left space-y-1.5 w-full"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-display font-semibold text-sm flex items-center gap-1.5 min-w-0">
                              <Cpu className="w-4 h-4 text-[var(--rq-primary)] shrink-0" />
                              <span className="truncate">{m.label}</span>
                            </span>
                            {selected && <Check className="w-4 h-4 text-[var(--rq-primary)] shrink-0" />}
                          </div>
                          <p className="text-xs text-[var(--rq-on-surface-variant)] line-clamp-2">
                            {m.description}
                          </p>
                        </button>

                        <div className="flex items-center justify-between gap-2 pt-1 text-[11px] font-mono text-[var(--rq-on-surface-variant)]">
                          <span className="truncate">
                            {m.id} · {(m.contextWindow / 1000).toFixed(0)}k · {m.tier}
                          </span>
                          {models.length > 1 && (
                            <button
                              type="button"
                              onClick={() => deleteModel(m)}
                              aria-label={`Remove ${m.label}`}
                              className="p-1 rounded-md hover:text-[var(--rq-error)] shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}

          {/* Reasoning Effort */}
          <section className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--rq-primary)]" />
              <h2 className="font-display text-base font-semibold">Reasoning Depth</h2>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {EFFORT_LEVELS.map((lv) => {
                const selected = activeProfile?.reasoningEffort === lv.id;
                return (
                  <button
                    key={lv.id}
                    type="button"
                    onClick={() => setReasoning(lv.id)}
                    className={`p-3 rounded-xl border text-left space-y-0.5 ${
                      selected
                        ? 'border-[var(--rq-primary)] bg-[var(--rq-surface-high)]'
                        : 'border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)]'
                    }`}
                  >
                    <div className="text-xs font-semibold">{lv.label}</div>
                    <div className="text-[11px] text-[var(--rq-on-surface-variant)]">{lv.desc}</div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Auxiliary Tasks */}
          {auxTasks && (
            <section className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-4">
              <div>
                <h2 className="font-display text-base font-semibold">Auxiliary Task Routing</h2>
                <p className="text-xs text-[var(--rq-on-surface-variant)]">
                  Assign specialized models for background summarization, context compression, titles, and vision.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {(
                  [
                    { key: 'summarization', label: 'Inbox & Log Summarization' },
                    { key: 'compression', label: 'Lossless Context Compression' },
                    { key: 'titleGeneration', label: 'Session Title Generation' },
                    { key: 'vision', label: 'Multimodal Vision Inspection' },
                  ] as const
                ).map((item) => (
                  <div key={item.key} className="space-y-1.5">
                    <label className="text-xs font-medium text-[var(--rq-on-surface-variant)]">
                      {item.label}
                    </label>
                    <select
                      value={auxTasks[item.key]}
                      onChange={(e) => setAuxModel(item.key, e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
                    >
                      {models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label} ({m.id})
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>

      {addOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={addCustomModel}
            className="w-full max-w-md rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3"
          >
            <h3 className="font-display text-lg font-semibold">Add Custom Provider Model</h3>
            <div className="space-y-1">
              <label className="text-xs text-[var(--rq-on-surface-variant)]">Provider</label>
              <select
                value={newProvider}
                onChange={(e) => setNewProvider(e.target.value as LlmProviderId)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
              >
                {PROVIDER_ORDER.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-[var(--rq-on-surface-variant)]">Model ID</label>
              <input
                required
                value={newId}
                onChange={(e) => setNewId(e.target.value)}
                placeholder="e.g. openrouter/deepseek/deepseek-r1 or gpt-4.1-mini"
                className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm font-mono"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-[var(--rq-on-surface-variant)]">Display Name</label>
              <input
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Friendly label (optional)"
                className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-xs text-[var(--rq-on-surface-variant)]">Tier</label>
                <select
                  value={newTier}
                  onChange={(e) => setNewTier(e.target.value as 'lite' | 'flash' | 'pro')}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
                >
                  <option value="lite">lite</option>
                  <option value="flash">flash</option>
                  <option value="pro">pro</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs text-[var(--rq-on-surface-variant)]">Context Window</label>
                <input
                  type="number"
                  value={newCtx}
                  onChange={(e) => setNewCtx(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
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
                Save Model
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
