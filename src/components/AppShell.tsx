import React, { useEffect, useState } from 'react';
import { Lock, Menu, Server, WifiOff } from 'lucide-react';
import { useRedQueen } from '../context/RedQueenContext';
import { normalizeGatewayBaseUrl } from '../core/bootstrapValidation';
import { gateway } from '../services/gatewayClient';
import { NavigationDrawer } from './NavigationDrawer';

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    data,
    loading,
    loadingStep,
    error,
    wsStatus,
    toast,
    appUnlocked,
    unlockApp,
    setMobileDrawerOpen,
    refresh,
  } = useRedQueen();
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);
  const [showDisconnectBanner, setShowDisconnectBanner] = useState(false);
  const [gatewayUrlInput, setGatewayUrlInput] = useState(() => gateway.getBaseUrl());
  const [gatewayUrlError, setGatewayUrlError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    if (wsStatus === 'connected') {
      setShowDisconnectBanner(false);
      return;
    }
    if (wsStatus === 'disconnected') {
      const timer = window.setTimeout(() => setShowDisconnectBanner(true), 1500);
      return () => window.clearTimeout(timer);
    }
  }, [wsStatus]);

  if (loading && !data) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[#0F1416] text-[#DEE3E5] px-6">
        <div className="flex flex-col items-center gap-5 text-center">
          <img
            src="/red-queen-icon.png"
            alt="Red Queen Agent"
            className="w-24 h-24 rounded-3xl object-cover border border-[rgba(255,180,171,0.22)] shadow-[0_18px_48px_rgba(0,0,0,0.55),0_0_36px_rgba(153,0,0,0.24)]"
          />
          <div className="space-y-1">
            <h1 className="font-display text-xl font-semibold tracking-wide text-[#F5FAFC]">
              Red Queen Agent
            </h1>
            <p className="text-xs text-[#889294]">{loadingStep || 'Loading Red Queen…'}</p>
          </div>
          <div className="w-52 h-1 rounded-full bg-[#252B2D] overflow-hidden" role="progressbar" aria-label="Loading progress">
            <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-[#990000] via-[#FF6B6B] to-[#990000] rq-loading-bar" />
          </div>
        </div>
      </div>
    );
  }

  if (error && !data) {
    const handleConnectGateway = async (e: React.FormEvent) => {
      e.preventDefault();
      const check = normalizeGatewayBaseUrl(gatewayUrlInput);
      if (!check.ok) {
        setGatewayUrlError(check.error ?? 'Invalid server URL.');
        return;
      }
      setGatewayUrlError(null);
      setRetrying(true);
      try {
        gateway.setBaseUrl(check.url);
        await refresh();
      } finally {
        setRetrying(false);
      }
    };

    return (
      <div className="min-h-screen w-screen flex items-center justify-center bg-[#0F1416] text-[#DEE3E5] p-6">
        <div className="max-w-md w-full rounded-2xl border border-[#252B2D] bg-[#1B2022] p-6 space-y-5">
          <div className="flex flex-col items-center text-center gap-3">
            <img
              src="/red-queen-icon.png"
              alt="Red Queen Agent"
              className="w-16 h-16 rounded-2xl object-cover border border-[#303638] shadow-lg"
            />
            <div className="space-y-1">
              <div className="flex items-center justify-center gap-2 text-[#FFB4AB]">
                <WifiOff className="w-4 h-4" />
                <h1 className="font-display text-lg font-semibold">Connect Red Queen Gateway</h1>
              </div>
              <p className="text-xs text-[#BEC8CA] leading-relaxed">{error}</p>
            </div>
          </div>

          <form onSubmit={handleConnectGateway} className="space-y-3">
            <label className="block space-y-1.5">
              <span className="flex items-center gap-1.5 text-xs font-medium text-[#BEC8CA]">
                <Server className="w-3.5 h-3.5" />
                Gateway Server URL
              </span>
              <input
                type="url"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                value={gatewayUrlInput}
                onChange={(e) => {
                  setGatewayUrlInput(e.target.value);
                  setGatewayUrlError(null);
                }}
                placeholder="https://your-server.example.com"
                aria-label="Gateway Server URL"
                className="w-full px-3 py-2.5 rounded-xl bg-[#0F1416] border border-[#303638] text-sm text-[#DEE3E5] placeholder:text-[#667072] focus:outline-none focus:border-[#990000]"
              />
            </label>
            {gatewayUrlError && (
              <p className="text-xs text-[#FFB4AB]">{gatewayUrlError}</p>
            )}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={retrying}
                className="flex-1 py-2.5 rounded-xl bg-[#990000] hover:bg-[#b00000] disabled:opacity-60 text-[#F5FAFC] text-sm font-medium transition-colors"
              >
                {retrying ? 'Connecting…' : 'Connect'}
              </button>
              <button
                type="button"
                disabled={retrying}
                onClick={async () => {
                  setRetrying(true);
                  try {
                    gateway.reconnectNow();
                    await refresh();
                  } finally {
                    setRetrying(false);
                  }
                }}
                className="px-4 py-2.5 rounded-xl border border-[#303638] bg-[#252B2D] text-[#DEE3E5] text-sm font-medium"
              >
                Retry
              </button>
            </div>
          </form>

          <p className="text-[11px] text-[#889294] text-center leading-relaxed">
            This APK connects to your own running Red Queen backend server (Node.js/Express). Your URL is stored locally on this device.
          </p>
        </div>
      </div>
    );
  }

  if (data?.settings.appLockEnabled && !appUnlocked) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[var(--rq-bg)] text-[var(--rq-on-surface)] p-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!unlockApp(pinInput)) setPinError(true);
          }}
          className="max-w-sm w-full rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-6 space-y-4"
        >
          <div className="flex items-center gap-3">
            <Lock className="w-5 h-5 text-[var(--rq-primary)]" />
            <h1 className="font-display text-lg font-semibold">Red Queen App Lock</h1>
          </div>
          <p className="text-sm text-[var(--rq-on-surface-variant)]">
            Enter your security PIN to unlock the control plane.
          </p>
          <input
            type="password"
            value={pinInput}
            onChange={(e) => {
              setPinInput(e.target.value);
              setPinError(false);
            }}
            placeholder="Enter PIN"
            aria-label="App Lock PIN"
            className="w-full px-3 py-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
          />
          {pinError && <p className="text-xs text-[var(--rq-error)]">Incorrect PIN.</p>}
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-sm font-medium"
          >
            Unlock
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-[var(--rq-bg)] text-[var(--rq-on-surface)]">
      <NavigationDrawer />

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden relative">
        {showDisconnectBanner && wsStatus === 'disconnected' && (
          <div className="px-4 py-1.5 bg-[var(--rq-surface-high)] border-b border-[var(--rq-outline-variant)] text-xs text-[var(--rq-warning)] flex items-center justify-between gap-3">
            <span>WebSocket gateway disconnected. Reconnecting…</span>
            <button
              type="button"
              onClick={() => {
                gateway.reconnectNow();
                refresh();
              }}
              className="underline font-medium hover:opacity-80 shrink-0"
            >
              Sync
            </button>
          </div>
        )}

        <main className="flex-1 min-h-0 overflow-hidden flex flex-col">{children}</main>

        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-20 right-4 z-50 px-4 py-2.5 rounded-xl bg-[var(--rq-surface-highest)] border border-[var(--rq-outline-variant)] text-sm text-[var(--rq-on-surface)] shadow-lg"
          >
            {toast}
          </div>
        )}
      </div>
    </div>
  );
};

export const ScreenTopBar: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => {
  const { setMobileDrawerOpen } = useRedQueen();

  return (
    <header className="shrink-0 h-14 px-4 border-b border-[var(--rq-outline-variant)] bg-[var(--rq-surface)] flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={() => setMobileDrawerOpen(true)}
          aria-label="Open navigation menu"
          className="lg:hidden min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center rounded-xl hover:bg-[var(--rq-surface-high)] text-[var(--rq-on-surface)]"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <h1 className="font-display text-lg font-semibold leading-tight truncate">{title}</h1>
          {subtitle && (
            <p className="text-xs text-[var(--rq-on-surface-variant)] truncate">{subtitle}</p>
          )}
        </div>
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </header>
  );
};
