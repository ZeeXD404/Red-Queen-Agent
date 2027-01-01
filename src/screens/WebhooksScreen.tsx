import React, { useState } from 'react';
import { Copy, Eye, EyeOff, Plus, Send, Trash2, Webhook } from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import { useRedQueen } from '../context/RedQueenContext';
import type { WebhookConfig } from '../core/types';
import { gateway } from '../services/gatewayClient';

const EVENT_OPTIONS = [
  'turn.complete',
  'tool.approval_needed',
  'cron.finished',
  'kanban.moved',
  'subagent.finished',
];

export const WebhooksScreen: React.FC = () => {
  const { data, refresh, showToast } = useRedQueen();
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState('');
  const [events, setEvents] = useState<string[]>(['turn.complete']);
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, boolean>>({});
  const [testingId, setTestingId] = useState<string | null>(null);

  const webhooks = data?.webhooks ?? [];

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await gateway.rest('/api/webhooks', {
        method: 'POST',
        body: JSON.stringify({ name, url, secret: secret || undefined, events }),
      });
      setModalOpen(false);
      setName('');
      setUrl('');
      setSecret('');
      await refresh();
      showToast('Webhook created');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create webhook');
    }
  };

  const toggleEnabled = async (wh: WebhookConfig) => {
    try {
      await gateway.rest(`/api/webhooks/${encodeURIComponent(wh.id)}/enabled`, {
        method: 'PUT',
        body: JSON.stringify({ enabled: !wh.enabled }),
      });
      await refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const testTrigger = async (wh: WebhookConfig) => {
    setTestingId(wh.id);
    try {
      const res = await gateway.rest<{ statusCode: number }>(`/api/webhooks/${encodeURIComponent(wh.id)}/test`, {
        method: 'POST',
      });
      await refresh();
      showToast(`Test delivered to ${wh.name} (HTTP ${res.statusCode})`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Test trigger failed');
    } finally {
      setTestingId(null);
    }
  };

  const removeWebhook = async (id: string) => {
    try {
      await gateway.rest(`/api/webhooks/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await refresh();
      showToast('Webhook deleted');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const copyText = (text: string, label: string) => {
    navigator.clipboard?.writeText(text);
    showToast(`${label} copied`);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <ScreenTopBar
        title="Webhooks"
        subtitle={`${webhooks.length} endpoint(s) · event-driven dispatch`}
        actions={
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="min-h-[40px] px-3.5 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add Webhook
          </button>
        }
      />

      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="max-w-5xl mx-auto space-y-3">
          {webhooks.length === 0 && (
            <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-8 text-center space-y-2">
              <Webhook className="w-8 h-8 mx-auto text-[var(--rq-on-surface-variant)]" />
              <p className="text-sm font-medium">No webhooks configured</p>
            </div>
          )}

          {webhooks.map((wh) => {
            const revealed = Boolean(revealedSecrets[wh.id]);
            return (
              <div
                key={wh.id}
                className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 space-y-3"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h2 className="font-display font-semibold text-base">{wh.name}</h2>
                      <span className="text-xs text-[var(--rq-on-surface-variant)] font-mono truncate">
                        {wh.url}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--rq-on-surface-variant)] flex flex-wrap items-center gap-2 tabular-nums">
                      <span>Events: {wh.events.join(', ')}</span>
                      <span>· Deliveries: {wh.deliveryCount}</span>
                      {wh.lastTriggeredAt && (
                        <span>
                          · Last HTTP {wh.lastStatusCode} at {new Date(wh.lastTriggeredAt).toLocaleTimeString()}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() => toggleEnabled(wh)}
                      className={`min-h-[40px] px-3 rounded-xl border text-xs font-medium whitespace-nowrap ${
                        wh.enabled
                          ? 'border-[var(--rq-primary)] text-[var(--rq-primary)] bg-[var(--rq-surface-high)]'
                          : 'border-[var(--rq-outline-variant)] text-[var(--rq-on-surface-variant)]'
                      }`}
                    >
                      {wh.enabled ? 'Active' : 'Disabled'}
                    </button>
                    <button
                      type="button"
                      disabled={testingId === wh.id}
                      onClick={() => testTrigger(wh)}
                      className="min-h-[40px] px-3 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {testingId === wh.id ? 'Sending…' : 'Test Trigger'}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeWebhook(wh.id)}
                      aria-label={`Delete ${wh.name}`}
                      className="min-h-[40px] min-w-[40px] rounded-xl border border-[var(--rq-outline-variant)] flex items-center justify-center text-[var(--rq-error)] hover:bg-[var(--rq-surface-high)]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-xs font-mono">
                  <span className="text-[var(--rq-on-surface-variant)]">Signing Secret:</span>
                  <span className="flex-1 truncate">{revealed ? wh.secret : '••••••••••••••••••••'}</span>
                  <button
                    type="button"
                    onClick={() => setRevealedSecrets((p) => ({ ...p, [wh.id]: !p[wh.id] }))}
                    aria-label="Toggle secret visibility"
                    className="p-1 hover:text-[var(--rq-primary)]"
                  >
                    {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText(wh.secret, 'Secret')}
                    aria-label="Copy secret"
                    className="p-1 hover:text-[var(--rq-primary)]"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-lg rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-4"
          >
            <h2 className="font-display text-lg font-semibold">Add Webhook Endpoint</h2>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--rq-on-surface-variant)]">Name</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="CI Deployment Notifier"
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--rq-on-surface-variant)]">Payload URL</label>
              <input
                required
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com/hooks/redqueen"
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--rq-on-surface-variant)]">
                Signing Secret (optional, auto-generated if blank)
              </label>
              <input
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                placeholder="rq_sec_..."
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--rq-on-surface-variant)]">Subscribed Events</label>
              <div className="grid grid-cols-2 gap-2">
                {EVENT_OPTIONS.map((ev) => {
                  const checked = events.includes(ev);
                  return (
                    <label key={ev} className="flex items-center gap-2 text-xs font-mono">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setEvents((prev) =>
                            checked ? prev.filter((x) => x !== ev) : [...prev, ev],
                          )
                        }
                      />
                      {ev}
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[40px] px-4 rounded-xl border border-[var(--rq-outline-variant)] text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-sm font-medium"
              >
                Create Webhook
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
