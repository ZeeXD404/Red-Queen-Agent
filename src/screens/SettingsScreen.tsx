import React, { useState } from 'react';
import {
  ArrowLeft,
  Bell,
  ChevronRight,
  Globe,
  Info,
  KeyRound,
  Lock,
  MessageSquare,
  Palette,
  PanelLeft,
  Plus,
  QrCode,
  Server,
  ShieldCheck,
  Sliders,
  Trash2,
} from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import { DRAWER_ITEMS } from '../components/NavigationDrawer';
import { useRedQueen } from '../context/RedQueenContext';
import { THEME_PRESETS } from '../core/themes';
import type {
  AppSettings,
  ChatBubbleStyle,
  SettingsSubPage,
  ThemeModePreference,
  ThemePresetId,
} from '../core/types';
import { gateway } from '../services/gatewayClient';

export const SettingsScreen: React.FC = () => {
  const {
    data,
    settingsPage,
    navigate,
    updateTheme,
    updateSettings,
    refresh,
    showToast,
  } = useRedQueen();

  const [connName, setConnName] = useState('');
  const [connUrl, setConnUrl] = useState('');
  const [connToken, setConnToken] = useState('');

  const [customAccentInput, setCustomAccentInput] = useState(data?.theme.customAccent ?? '');
  const [customBgInput, setCustomBgInput] = useState(data?.theme.customBackground ?? '');

  const [pinDraft, setPinDraft] = useState(data?.settings.appLockPin ?? '1234');

  const [vaultLabel, setVaultLabel] = useState('');
  const [vaultUser, setVaultUser] = useState('');
  const [vaultDomain, setVaultDomain] = useState('');
  const [vaultSecret, setVaultSecret] = useState('');

  const [pairDeviceName, setPairDeviceName] = useState('');

  const theme = data?.theme;
  const settings = data?.settings;

  const setPage = (sub: SettingsSubPage) => navigate('settings', { settingsPage: sub });

  const addConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await gateway.rest('/api/connections', {
        method: 'POST',
        body: JSON.stringify({ name: connName, url: connUrl, token: connToken || undefined }),
      });
      setConnName('');
      setConnUrl('');
      setConnToken('');
      await refresh();
      showToast('Gateway connection added');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to add connection');
    }
  };

  const removeConnection = async (id: string) => {
    try {
      await gateway.rest(`/api/connections/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const addVaultEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await gateway.rest('/api/vault', {
        method: 'POST',
        body: JSON.stringify({
          label: vaultLabel,
          username: vaultUser,
          domain: vaultDomain,
          secret: vaultSecret,
        }),
      });
      setVaultLabel('');
      setVaultUser('');
      setVaultDomain('');
      setVaultSecret('');
      await refresh();
      showToast('Credential saved to vault');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Vault save failed');
    }
  };

  const deleteVaultEntry = async (id: string) => {
    try {
      await gateway.rest(`/api/vault/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const generatePairing = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await gateway.rest('/api/pairing/generate', {
        method: 'POST',
        body: JSON.stringify({ deviceName: pairDeviceName || 'Companion Device' }),
      });
      setPairDeviceName('');
      await refresh();
      showToast('Pairing code generated');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Pairing failed');
    }
  };

  const approvePairing = async (code: string) => {
    await gateway.rest('/api/pairing/approve', { method: 'POST', body: JSON.stringify({ code }) });
    await refresh();
  };

  const revokePairing = async (code: string) => {
    await gateway.rest('/api/pairing/revoke', { method: 'POST', body: JSON.stringify({ code }) });
    await refresh();
  };

  const hubLinks: Array<{
    id: SettingsSubPage;
    label: string;
    desc: string;
    icon: React.ReactNode;
  }> = [
    { id: 'appearance', label: 'Appearance & Themes', desc: '7 presets, light/dark mode, custom hex & chat bubbles', icon: <Palette className="w-4 h-4" /> },
    { id: 'connection', label: 'Gateway Connections', desc: 'Embedded & remote Red Queen WebSocket endpoints', icon: <Server className="w-4 h-4" /> },
    { id: 'chat', label: 'Chat Preferences', desc: 'Thinking traces, markdown streaming, voice & TTS', icon: <MessageSquare className="w-4 h-4" /> },
    { id: 'behavior', label: 'Agent Behavior & Safety', desc: 'Busy input routing, dangerous tool approvals, YOLO mode', icon: <Sliders className="w-4 h-4" /> },
    { id: 'sidebar', label: 'Navigation Sidebar', desc: 'Show or hide drawer modules', icon: <PanelLeft className="w-4 h-4" /> },
    { id: 'security', label: 'App Lock & Security', desc: 'Require PIN lock on startup', icon: <Lock className="w-4 h-4" /> },
    { id: 'vault', label: 'Credential Vault', desc: 'Stored service usernames & domain secrets', icon: <KeyRound className="w-4 h-4" /> },
    { id: 'pairing', label: 'Device Pairing', desc: 'Approve companion pairing codes', icon: <QrCode className="w-4 h-4" /> },
    { id: 'certificates', label: 'Client Certificates', desc: 'mTLS identity certificates', icon: <ShieldCheck className="w-4 h-4" /> },
    { id: 'notifications', label: 'Notifications', desc: 'Cron completion & Kanban worker alerts', icon: <Bell className="w-4 h-4" /> },
    { id: 'language', label: 'Language & Locale', desc: 'Interface localization', icon: <Globe className="w-4 h-4" /> },
    { id: 'about', label: 'About Red Queen Agent', desc: 'Gateway architecture & runtime info', icon: <Info className="w-4 h-4" /> },
  ];

  const pageTitle =
    settingsPage === 'hub'
      ? 'Settings'
      : hubLinks.find((h) => h.id === settingsPage)?.label ?? 'Settings';

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <ScreenTopBar
        title={pageTitle}
        subtitle={settingsPage === 'hub' ? 'Control plane configuration' : 'Settings sub-page'}
        actions={
          settingsPage !== 'hub' ? (
            <button
              type="button"
              onClick={() => setPage('hub')}
              className="min-h-[38px] px-3 rounded-xl border border-[var(--rq-outline-variant)] text-xs font-medium inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> All Settings
            </button>
          ) : undefined
        }
      />

      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="max-w-4xl mx-auto space-y-5">
          {settingsPage === 'hub' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {hubLinks.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPage(item.id)}
                  className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] hover:border-[var(--rq-primary)] p-4 flex items-center justify-between gap-3 text-left transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="p-2 rounded-xl bg-[var(--rq-surface-high)] text-[var(--rq-primary)] shrink-0">
                      {item.icon}
                    </div>
                    <div className="min-w-0">
                      <div className="font-display font-semibold text-sm">{item.label}</div>
                      <div className="text-xs text-[var(--rq-on-surface-variant)] line-clamp-1">{item.desc}</div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[var(--rq-on-surface-variant)] shrink-0" />
                </button>
              ))}
            </div>
          )}

          {settingsPage === 'appearance' && theme && (
            <div className="space-y-6">
              {/* Theme Mode */}
              <section className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3">
                <h2 className="font-display text-base font-semibold">Color Mode</h2>
                <div className="grid grid-cols-3 gap-2">
                  {(['dark', 'light', 'system'] as ThemeModePreference[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => updateTheme({ mode })}
                      className={`min-h-[42px] rounded-xl border text-sm capitalize font-medium ${
                        theme.mode === mode
                          ? 'border-[var(--rq-primary)] bg-[var(--rq-primary)] text-[var(--rq-on-primary)]'
                          : 'border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)]'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </section>

              {/* 7 Presets */}
              <section className="space-y-3">
                <h2 className="font-display text-base font-semibold">Theme Presets</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {(Object.keys(THEME_PRESETS) as ThemePresetId[]).map((presetId) => {
                    const def = THEME_PRESETS[presetId];
                    const active = theme.preset === presetId;
                    const sw = def.dark;
                    return (
                      <button
                        key={presetId}
                        type="button"
                        onClick={() => updateTheme({ preset: presetId })}
                        className={`rounded-2xl border p-4 text-left space-y-2 transition-colors ${
                          active
                            ? 'border-[var(--rq-primary)] bg-[var(--rq-surface-high)]'
                            : 'border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] hover:border-[var(--rq-outline)]'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-display font-semibold text-sm">{def.name}</span>
                          <div className="flex items-center gap-1">
                            <span
                              className="w-3.5 h-3.5 rounded-full border border-white/20"
                              style={{ backgroundColor: sw.background }}
                            />
                            <span
                              className="w-3.5 h-3.5 rounded-full border border-white/20"
                              style={{ backgroundColor: sw.primary }}
                            />
                            <span
                              className="w-3.5 h-3.5 rounded-full border border-white/20"
                              style={{ backgroundColor: sw.tertiary }}
                            />
                          </div>
                        </div>
                        <p className="text-xs text-[var(--rq-on-surface-variant)]">{def.description}</p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Chat Bubble Style */}
              <section className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3">
                <h2 className="font-display text-base font-semibold">User Chat Bubble Style</h2>
                <div className="grid grid-cols-3 gap-2">
                  {(['solid', 'soft', 'neutral'] as ChatBubbleStyle[]).map((style) => (
                    <button
                      key={style}
                      type="button"
                      onClick={() => updateTheme({ bubbleStyle: style })}
                      className={`min-h-[40px] rounded-xl border text-xs capitalize font-medium ${
                        theme.bubbleStyle === style
                          ? 'border-[var(--rq-primary)] bg-[var(--rq-primary)] text-[var(--rq-on-primary)]'
                          : 'border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)]'
                      }`}
                    >
                      {style}
                    </button>
                  ))}
                </div>
              </section>

              {/* Custom Accent & Background */}
              <section className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3">
                <h2 className="font-display text-base font-semibold">Custom Accent & Surface Overrides</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs text-[var(--rq-on-surface-variant)]">Custom Accent Hex</label>
                    <div className="flex gap-2">
                      <input
                        value={customAccentInput}
                        onChange={(e) => setCustomAccentInput(e.target.value)}
                        placeholder="#DC2626"
                        className="flex-1 px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => updateTheme({ customAccent: customAccentInput || null })}
                        className="px-3 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium"
                      >
                        Apply
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-[var(--rq-on-surface-variant)]">Custom Background Hex</label>
                    <div className="flex gap-2">
                      <input
                        value={customBgInput}
                        onChange={(e) => setCustomBgInput(e.target.value)}
                        placeholder="#0F1416"
                        className="flex-1 px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => updateTheme({ customBackground: customBgInput || null })}
                        className="px-3 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium"
                      >
                        Apply
                      </button>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCustomAccentInput('');
                    setCustomBgInput('');
                    updateTheme({ customAccent: null, customBackground: null });
                  }}
                  className="text-xs text-[var(--rq-primary)] hover:underline"
                >
                  Clear custom hex overrides
                </button>
              </section>
            </div>
          )}

          {settingsPage === 'connection' && (
            <div className="space-y-4">
              {(data?.connections ?? []).map((c) => (
                <div
                  key={c.id}
                  className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-display font-semibold text-sm">
                      {c.name}{' '}
                      <span className="text-xs font-mono text-[var(--rq-primary)]">({c.kind})</span>
                    </div>
                    <div className="text-xs font-mono text-[var(--rq-on-surface-variant)] truncate">{c.url}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        gateway.setBaseUrl(c.kind === 'embedded' ? '' : c.url);
                        showToast(`Switched gateway target to ${c.name}`);
                      }}
                      className="min-h-[36px] px-3 rounded-xl border border-[var(--rq-outline-variant)] text-xs"
                    >
                      Connect
                    </button>
                    {c.kind !== 'embedded' && (
                      <button
                        type="button"
                        onClick={() => removeConnection(c.id)}
                        className="min-h-[36px] min-w-[36px] rounded-xl border border-[var(--rq-outline-variant)] flex items-center justify-center text-[var(--rq-error)]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
              <form
                onSubmit={addConnection}
                className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 space-y-3"
              >
                <h3 className="font-display text-sm font-semibold">Add Remote Gateway</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    required
                    value={connName}
                    onChange={(e) => setConnName(e.target.value)}
                    placeholder="Endpoint name"
                    className="px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
                  />
                  <input
                    required
                    value={connUrl}
                    onChange={(e) => setConnUrl(e.target.value)}
                    placeholder="https://gateway.example.com"
                    className="px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm font-mono"
                  />
                  <input
                    type="password"
                    value={connToken}
                    onChange={(e) => setConnToken(e.target.value)}
                    placeholder="Bearer token (optional)"
                    className="px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm font-mono"
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-[38px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" /> Add Connection
                </button>
              </form>
            </div>
          )}

          {settingsPage === 'chat' && settings && (
            <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-4">
              {(
                [
                  { key: 'showThinkingBlocks', label: 'Show Thinking & Reasoning Traces' },
                  { key: 'showTimestamps', label: 'Show Message Timestamps' },
                  { key: 'streamMarkdown', label: 'Stream Live Markdown Rendering' },
                  { key: 'enterToSend', label: 'Press Enter to Submit Prompt' },
                  { key: 'voiceInputEnabled', label: 'Enable Voice Dictation Input' },
                  { key: 'readAloudEnabled', label: 'Enable Read-Aloud TTS Playback' },
                  { key: 'petCompanionInChat', label: 'Show Petdex Companion Bar in Chat' },
                  { key: 'autoScrollOnStream', label: 'Auto-Scroll During Live Token Stream' },
                ] as const
              ).map((item) => (
                <label key={item.key} className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                  <span className="text-sm">{item.label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(settings[item.key])}
                    onChange={(e) => updateSettings({ [item.key]: e.target.checked } as Partial<AppSettings>)}
                    className="w-4 h-4 accent-[var(--rq-primary)]"
                  />
                </label>
              ))}
              <div className="pt-2 space-y-1">
                <div className="flex justify-between text-xs text-[var(--rq-on-surface-variant)]">
                  <span>Chat Font Scale</span>
                  <span>{settings.chatFontScale.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={0.85}
                  max={1.3}
                  step={0.05}
                  value={settings.chatFontScale}
                  onChange={(e) => updateSettings({ chatFontScale: Number(e.target.value) })}
                  className="w-full accent-[var(--rq-primary)]"
                />
              </div>
            </div>
          )}

          {settingsPage === 'behavior' && settings && (
            <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--rq-on-surface-variant)]">
                  Busy Stream Input Behavior
                </label>
                <select
                  value={settings.busyInputMode}
                  onChange={(e) =>
                    updateSettings({ busyInputMode: e.target.value as AppSettings['busyInputMode'] })
                  }
                  className="w-full px-3 py-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
                >
                  <option value="queue">Queue (wait for active turn)</option>
                  <option value="steer">Steer (interrupt & redirect)</option>
                  <option value="redirect">Side-question (/btw)</option>
                </select>
              </div>
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-sm">Confirm Dangerous File & System Operations</span>
                <input
                  type="checkbox"
                  checked={settings.confirmDangerousTools}
                  onChange={(e) => updateSettings({ confirmDangerousTools: e.target.checked })}
                  className="w-4 h-4 accent-[var(--rq-primary)]"
                />
              </label>
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-sm text-[var(--rq-warning)]">
                  YOLO Mode (auto-approve all tool calls without confirmation)
                </span>
                <input
                  type="checkbox"
                  checked={settings.yoloMode}
                  onChange={(e) => updateSettings({ yoloMode: e.target.checked })}
                  className="w-4 h-4 accent-[var(--rq-primary)]"
                />
              </label>
            </div>
          )}

          {settingsPage === 'sidebar' && settings && (
            <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3">
              <p className="text-xs text-[var(--rq-on-surface-variant)]">
                Toggle visibility of optional modules in the navigation drawer.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {DRAWER_ITEMS.filter((i) => !['chat', 'settings'].includes(i.id)).map((item) => {
                  const visible = !settings.hiddenSidebarIds.includes(item.id);
                  return (
                    <label
                      key={item.id}
                      className="flex items-center justify-between p-3 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] cursor-pointer"
                    >
                      <span className="text-sm">{item.label}</span>
                      <input
                        type="checkbox"
                        checked={visible}
                        onChange={() => {
                          const next = visible
                            ? [...settings.hiddenSidebarIds, item.id]
                            : settings.hiddenSidebarIds.filter((x) => x !== item.id);
                          updateSettings({ hiddenSidebarIds: next });
                        }}
                        className="w-4 h-4 accent-[var(--rq-primary)]"
                      />
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {settingsPage === 'security' && settings && (
            <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-4">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-sm font-medium">Enable App Lock PIN</span>
                <input
                  type="checkbox"
                  checked={settings.appLockEnabled}
                  onChange={(e) => updateSettings({ appLockEnabled: e.target.checked })}
                  className="w-4 h-4 accent-[var(--rq-primary)]"
                />
              </label>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={pinDraft}
                  onChange={(e) => setPinDraft(e.target.value)}
                  placeholder="PIN code"
                  className="flex-1 px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm font-mono"
                />
                <button
                  type="button"
                  onClick={() => {
                    updateSettings({ appLockPin: pinDraft || '1234' });
                    showToast('App Lock PIN updated');
                  }}
                  className="px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium"
                >
                  Save PIN
                </button>
              </div>
            </div>
          )}

          {settingsPage === 'vault' && (
            <div className="space-y-4">
              {(data?.vault ?? []).map((v) => (
                <div
                  key={v.id}
                  className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="font-semibold text-sm">{v.label}</div>
                    <div className="text-xs font-mono text-[var(--rq-on-surface-variant)]">
                      {v.username} · {v.domain} · {v.maskedSecret}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteVaultEntry(v.id)}
                    className="p-2 text-[var(--rq-error)]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
              <form
                onSubmit={addVaultEntry}
                className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 space-y-3"
              >
                <h3 className="font-display text-sm font-semibold">Store Vault Credential</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    required
                    value={vaultLabel}
                    onChange={(e) => setVaultLabel(e.target.value)}
                    placeholder="Service Label"
                    className="px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
                  />
                  <input
                    required
                    value={vaultUser}
                    onChange={(e) => setVaultUser(e.target.value)}
                    placeholder="Username / Email"
                    className="px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
                  />
                  <input
                    value={vaultDomain}
                    onChange={(e) => setVaultDomain(e.target.value)}
                    placeholder="Domain (optional)"
                    className="px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
                  />
                  <input
                    required
                    type="password"
                    value={vaultSecret}
                    onChange={(e) => setVaultSecret(e.target.value)}
                    placeholder="Secret"
                    className="px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-[38px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium"
                >
                  Save to Vault
                </button>
              </form>
            </div>
          )}

          {settingsPage === 'pairing' && (
            <div className="space-y-4">
              <form
                onSubmit={generatePairing}
                className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 flex gap-2"
              >
                <input
                  value={pairDeviceName}
                  onChange={(e) => setPairDeviceName(e.target.value)}
                  placeholder="Device name (e.g. Red Queen Tablet)"
                  className="flex-1 px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
                />
                <button
                  type="submit"
                  className="min-h-[38px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium"
                >
                  Generate Code
                </button>
              </form>
              {(data?.pairingCodes ?? []).map((p) => (
                <div
                  key={p.code}
                  className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="font-mono font-semibold text-base">{p.code}</div>
                    <div className="text-xs text-[var(--rq-on-surface-variant)]">
                      {p.deviceName} · Status: {p.status}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => approvePairing(p.code)}
                      className="px-3 py-1.5 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => revokePairing(p.code)}
                      className="px-3 py-1.5 rounded-xl border border-[var(--rq-outline-variant)] text-xs text-[var(--rq-error)]"
                    >
                      Revoke
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {settingsPage === 'certificates' && (
            <div className="space-y-3">
              {(data?.certificates ?? []).map((cert) => (
                <div
                  key={cert.id}
                  className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 space-y-1 text-xs font-mono"
                >
                  <div className="font-display font-semibold text-sm">{cert.alias}</div>
                  <div>Subject: {cert.subject}</div>
                  <div>Issuer: {cert.issuer}</div>
                  <div>Expires: {cert.expiresAt}</div>
                  <div className="text-[var(--rq-on-surface-variant)] truncate">FP: {cert.fingerprint}</div>
                </div>
              ))}
            </div>
          )}

          {settingsPage === 'notifications' && settings && (
            <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-sm">Notify on Cron Job Completion</span>
                <input
                  type="checkbox"
                  checked={settings.notifyOnCronComplete}
                  onChange={(e) => updateSettings({ notifyOnCronComplete: e.target.checked })}
                  className="w-4 h-4 accent-[var(--rq-primary)]"
                />
              </label>
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-sm">Notify on Kanban Worker Completion</span>
                <input
                  type="checkbox"
                  checked={settings.notifyOnKanbanUpdate}
                  onChange={(e) => updateSettings({ notifyOnKanbanUpdate: e.target.checked })}
                  className="w-4 h-4 accent-[var(--rq-primary)]"
                />
              </label>
            </div>
          )}

          {settingsPage === 'language' && settings && (
            <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3">
              <label className="text-xs text-[var(--rq-on-surface-variant)]">Interface Language</label>
              <select
                value={settings.language}
                onChange={(e) => updateSettings({ language: e.target.value as AppSettings['language'] })}
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
              >
                <option value="en">English (en)</option>
                <option value="id">Bahasa Indonesia (id)</option>
                <option value="ja">日本語 (ja)</option>
                <option value="es">Español (es)</option>
                <option value="de">Deutsch (de)</option>
                <option value="fr">Français (fr)</option>
                <option value="zh">中文 (zh)</option>
              </select>
            </div>
          )}

          {settingsPage === 'about' && (
            <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-6 space-y-4">
              <div className="flex items-center gap-4">
                <img
                  src="/src/assets/images/red_queen_emblem_1798802128464.jpg"
                  alt="Red Queen Agent"
                  className="w-16 h-16 rounded-2xl object-cover border border-[var(--rq-outline-variant)]"
                />
                <div>
                  <h2 className="font-display text-lg font-semibold">Red Queen Agent</h2>
                  <p className="text-xs text-[var(--rq-on-surface-variant)]">
                    Autonomous Control Plane · JSON-RPC 2.0 WebSocket Gateway + Gemini Interactions Engine
                  </p>
                </div>
              </div>
              <p className="text-sm text-[var(--rq-on-surface-variant)] leading-relaxed">
                Full-stack TypeScript autonomous agent workbench featuring real-time streaming inference,
                9 sandboxed workspace & memory tools, multi-agent hosted deliberation rooms, Kanban worker
                dispatch, scheduled cron execution, 7 adaptive theme presets, and Petdex pixel companions.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
