import React, { useState } from 'react';
import { CheckCircle2, Radio, Settings2, X } from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import { useRedQueen } from '../context/RedQueenContext';
import type { MessagingChannel } from '../core/types';
import { gateway } from '../services/gatewayClient';

export const ChannelsScreen: React.FC = () => {
  const { data, refresh, showToast } = useRedQueen();
  const [editing, setEditing] = useState<MessagingChannel | null>(null);
  const [handleInput, setHandleInput] = useState('');
  const [configDraft, setConfigDraft] = useState<Record<string, string>>({});

  const channels = data?.channels ?? [];

  const toggleChannel = async (ch: MessagingChannel) => {
    try {
      await gateway.rest(`/api/messaging/platforms/${encodeURIComponent(ch.id)}`, {
        method: 'PUT',
        body: JSON.stringify({
          enabled: !ch.enabled,
          status: !ch.enabled ? 'connected' : 'unconfigured',
        }),
      });
      await refresh();
      showToast(`${ch.label} ${!ch.enabled ? 'enabled' : 'disabled'}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Channel toggle failed');
    }
  };

  const saveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    try {
      await gateway.rest(`/api/messaging/platforms/${encodeURIComponent(editing.id)}`, {
        method: 'PUT',
        body: JSON.stringify({
          handle: handleInput,
          config: configDraft,
          enabled: true,
          status: 'connected',
        }),
      });
      setEditing(null);
      await refresh();
      showToast(`${editing.label} configuration saved`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Save failed');
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <ScreenTopBar
        title="Messaging Channels"
        subtitle={`${channels.filter((c) => c.enabled).length} connected platform bridge(s)`}
      />

      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-4">
          {channels.map((ch) => (
            <div
              key={ch.id}
              className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Radio className="w-4 h-4 text-[var(--rq-primary)]" />
                    <h2 className="font-display text-base font-semibold">{ch.label}</h2>
                  </div>
                  <span
                    className={`text-xs inline-flex items-center gap-1 ${
                      ch.status === 'connected' ? 'text-[var(--rq-success)]' : 'text-[var(--rq-on-surface-variant)]'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> {ch.status}
                  </span>
                </div>
                <p className="text-xs text-[var(--rq-on-surface-variant)] font-mono">
                  Platform: {ch.platform} {ch.handle ? `· ${ch.handle}` : ''}
                </p>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--rq-outline-variant)]">
                <button
                  type="button"
                  onClick={() => {
                    setEditing(ch);
                    setHandleInput(ch.handle ?? '');
                    setConfigDraft({ ...ch.config });
                  }}
                  className="min-h-[38px] px-3 rounded-xl border border-[var(--rq-outline-variant)] text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Settings2 className="w-3.5 h-3.5" /> Configure
                </button>
                <button
                  type="button"
                  onClick={() => toggleChannel(ch)}
                  className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-medium ${
                    ch.enabled
                      ? 'border-[var(--rq-primary)] bg-[var(--rq-surface-high)] text-[var(--rq-primary)]'
                      : 'border-[var(--rq-outline-variant)] text-[var(--rq-on-surface-variant)]'
                  }`}
                >
                  {ch.enabled ? 'Connected' : 'Enable'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={saveConfig}
            className="w-full max-w-md rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold">Configure {editing.label}</h3>
              <button type="button" onClick={() => setEditing(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-[var(--rq-on-surface-variant)]">Bot Handle / Endpoint</label>
              <input
                value={handleInput}
                onChange={(e) => setHandleInput(e.target.value)}
                placeholder="@redqueen_bot"
                className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm font-mono"
              />
            </div>
            {Object.entries(configDraft).map(([k, v]) => (
              <div key={k} className="space-y-1">
                <label className="text-xs text-[var(--rq-on-surface-variant)] font-mono">{k}</label>
                <input
                  value={v}
                  onChange={(e) => setConfigDraft((p) => ({ ...p, [k]: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm font-mono"
                />
              </div>
            ))}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="min-h-[38px] px-4 rounded-xl border border-[var(--rq-outline-variant)] text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[38px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-sm font-medium"
              >
                Save Bridge
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
