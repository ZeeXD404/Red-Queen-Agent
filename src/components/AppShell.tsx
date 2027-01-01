import React, { useEffect, useState } from 'react';
import { Lock, Menu, WifiOff } from 'lucide-react';
import { useRedQueen } from '../context/RedQueenContext';
import { gateway } from '../services/gatewayClient';
import { NavigationDrawer } from './NavigationDrawer';

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    data,
    loading,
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
      <div className="h-screen w-screen flex items-center justify-center bg-[var(--rq-bg)] text-[var(--rq-on-surface)]">
        <div className="flex flex-col items-center gap-4">
          <img
            src="/src/assets/images/red_queen_emblem_1798802128464.jpg"
            alt="Red Queen Agent"
            className="w-16 h-16 rounded-2xl object-cover border border-[var(--rq-outline-variant)]"
          />
          <div className="text-sm font-medium text-[var(--rq-on-surface-variant)]">
            Connecting to Red Queen Gateway…
          </div>
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[var(--rq-bg)] text-[var(--rq-on-surface)] p-6">
        <div className="max-w-md w-full rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-6 space-y-4">
          <div className="flex items-center gap-3 text-[var(--rq-error)]">
            <WifiOff className="w-5 h-5" />
            <h1 className="font-display text-lg font-semibold">Gateway Unreachable</h1>
          </div>
          <p className="text-sm text-[var(--rq-on-surface-variant)]">{error}</p>
          <button
            type="button"
            onClick={() => refresh()}
            className="px-4 py-2 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-sm font-medium"
          >
            Retry Connection
          </button>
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
