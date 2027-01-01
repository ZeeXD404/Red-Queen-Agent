import React, { useState } from 'react';
import {
  Award,
  BarChart3,
  Bot,
  Brain,
  ChevronDown,
  Clock,
  Cloud,
  Cpu,
  FolderOpen,
  History,
  Inbox,
  Layers,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Phone,
  Plus,
  Radio,
  Server,
  Settings,
  Sparkles,
  UserCircle,
  View,
  Webhook,
  X,
} from 'lucide-react';
import type { DrawerSection, ScreenId } from '../core/types';
import { useRedQueen } from '../context/RedQueenContext';

interface NavEntry {
  id: ScreenId;
  label: string;
  section?: DrawerSection;
  icon: React.ComponentType<{ className?: string }>;
}

export const ALL_NAV_ENTRIES: NavEntry[] = [
  // Converse
  { id: 'chat', label: 'Chat', section: 'converse', icon: MessageSquare },
  { id: 'call', label: 'Call', section: 'converse', icon: Phone },
  { id: 'history', label: 'History', section: 'converse', icon: History },
  { id: 'inbox', label: 'Inbox', section: 'converse', icon: Inbox },
  { id: 'projects', label: 'Projects', section: 'converse', icon: Layers },
  // Automate
  { id: 'bots', label: 'Bots & Rooms', section: 'automate', icon: Bot },
  { id: 'cron', label: 'Cron Jobs', section: 'automate', icon: Clock },
  { id: 'webhooks', label: 'Webhooks', section: 'automate', icon: Webhook },
  { id: 'kanban', label: 'Kanban', section: 'automate', icon: View },
  // Configure
  { id: 'capabilities', label: 'Capabilities', section: 'configure', icon: Cpu },
  { id: 'memory', label: 'Memory', section: 'configure', icon: Brain },
  { id: 'models', label: 'Models', section: 'configure', icon: Sparkles },
  { id: 'channels', label: 'Channels', section: 'configure', icon: Radio },
  { id: 'providers', label: 'Providers', section: 'configure', icon: Cloud },
  // Inspect
  { id: 'system', label: 'System', section: 'inspect', icon: Server },
  { id: 'analytics', label: 'Analytics', section: 'inspect', icon: BarChart3 },
  { id: 'files', label: 'Files', section: 'inspect', icon: FolderOpen },
];

export const DRAWER_ITEMS: NavEntry[] = ALL_NAV_ENTRIES;

const SECTIONS: Array<{ id: DrawerSection; label: string }> = [
  { id: 'converse', label: 'Converse' },
  { id: 'automate', label: 'Automate' },
  { id: 'configure', label: 'Configure' },
  { id: 'inspect', label: 'Inspect' },
];

const FOOTER_ENTRIES: NavEntry[] = [
  { id: 'achievements', label: 'Achievements', icon: Award },
  { id: 'profiles', label: 'Profiles', icon: UserCircle },
  { id: 'pet', label: 'Petdex', icon: Sparkles },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const NavigationDrawer: React.FC = () => {
  const {
    data,
    wsStatus,
    activeScreen,
    navigate,
    createNewSession,
    switchProfile,
    updateSettings,
    mobileDrawerOpen,
    setMobileDrawerOpen,
  } = useRedQueen();

  const [switcherOpen, setSwitcherOpen] = useState(false);

  const collapsed = Boolean(data?.settings.sidebarCollapsed);
  const hiddenIds = new Set(data?.settings.hiddenSidebarIds ?? []);
  const unreadInbox = (data?.inbox ?? []).filter((i) => !i.read).length;
  const activeProfile =
    data?.profiles.find((p) => p.id === data.activeProfileId) ?? data?.profiles[0];

  const handleToggleCollapse = () => {
    updateSettings({ sidebarCollapsed: !collapsed }).catch(() => {});
  };

  const renderBody = (isMobileOverlay: boolean) => {
    const isRail = !isMobileOverlay && collapsed;
    return (
      <div
        className={`flex flex-col h-full bg-[var(--rq-surface-low)] border-r border-[var(--rq-outline-variant)] text-[var(--rq-on-surface)] select-none transition-all duration-200 ${
          isRail ? 'w-[72px]' : 'w-[272px]'
        }`}
      >
        {/* Top Header + Collapse / Close */}
        <div className={`flex items-center ${isRail ? 'justify-center py-3' : 'justify-between px-4 py-3'} border-b border-[var(--rq-outline-variant)]`}>
          {!isRail && (
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/src/assets/images/red_queen_emblem_1798802128464.jpg"
                alt="Red Queen Agent"
                referrerPolicy="no-referrer"
                className="w-7 h-7 rounded-lg object-cover shrink-0 border border-[var(--rq-outline-variant)]"
              />
              <span className="font-display font-semibold text-base tracking-tight truncate">
                Red Queen
              </span>
            </div>
          )}
          {isMobileOverlay ? (
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(false)}
              aria-label="Close navigation menu"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-[var(--rq-surface-high)] text-[var(--rq-on-surface-variant)]"
            >
              <X className="w-5 h-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleToggleCollapse}
              aria-label={isRail ? 'Expand sidebar' : 'Collapse sidebar'}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-[var(--rq-surface-high)] text-[var(--rq-on-surface-variant)]"
            >
              {isRail ? <PanelLeftOpen className="w-5 h-5" /> : <PanelLeftClose className="w-5 h-5" />}
            </button>
          )}
        </div>

        {/* Agent Profile Switcher + New Chat */}
        <div className={`p-3 border-b border-[var(--rq-outline-variant)] ${isRail ? 'flex flex-col items-center gap-2' : 'space-y-2.5'}`}>
          <div className="relative w-full">
            <button
              type="button"
              onClick={() => setSwitcherOpen((v) => !v)}
              aria-label="Switch active agent profile"
              className={`w-full flex items-center ${isRail ? 'justify-center p-1.5' : 'justify-between px-2.5 py-2'} rounded-xl bg-[var(--rq-surface-container)] hover:bg-[var(--rq-surface-high)] border border-[var(--rq-outline-variant)] transition-colors`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="relative shrink-0">
                  <img
                    src={activeProfile?.avatar || '/src/assets/images/red_queen_emblem_1798802128464.jpg'}
                    alt={activeProfile?.displayName || 'Red Queen'}
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-full object-cover"
                  />
                  {/* Live WebSocket telemetry indicator */}
                  <span
                    title={`Gateway WebSocket: ${wsStatus}`}
                    className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[var(--rq-surface-container)]"
                    style={{
                      backgroundColor:
                        wsStatus === 'connected'
                          ? 'var(--rq-success)'
                          : wsStatus === 'connecting'
                            ? 'var(--rq-warning)'
                            : 'var(--rq-error)',
                    }}
                  />
                </div>
                {!isRail && (
                  <div className="text-left min-w-0">
                    <div className="text-sm font-medium truncate">
                      {activeProfile?.displayName || 'Red Queen'}
                    </div>
                    <div className="text-[11px] text-[var(--rq-on-surface-variant)] truncate">
                      {wsStatus === 'connected' ? 'Gateway Connected' : wsStatus === 'connecting' ? 'Connecting…' : 'Disconnected'}
                    </div>
                  </div>
                )}
              </div>
              {!isRail && <ChevronDown className="w-4 h-4 shrink-0 text-[var(--rq-on-surface-variant)]" />}
            </button>

            {switcherOpen && !isRail && (
              <div className="absolute left-0 right-0 mt-1.5 z-30 rounded-xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-high)] shadow-lg py-1">
                {(data?.profiles ?? []).map((prof) => (
                  <button
                    key={prof.id}
                    type="button"
                    onClick={() => {
                      setSwitcherOpen(false);
                      switchProfile(prof.id);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-[var(--rq-surface-highest)] ${
                      prof.id === data?.activeProfileId ? 'text-[var(--rq-primary)] font-medium' : ''
                    }`}
                  >
                    <img
                      src={prof.avatar}
                      alt={prof.displayName}
                      referrerPolicy="no-referrer"
                      className="w-6 h-6 rounded-full object-cover shrink-0"
                    />
                    <span className="truncate flex-1">{prof.displayName}</span>
                  </button>
                ))}
                <div className="border-t border-[var(--rq-outline-variant)] mt-1 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSwitcherOpen(false);
                      navigate('profiles');
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-[var(--rq-on-surface-variant)] hover:bg-[var(--rq-surface-highest)]"
                  >
                    Manage Profiles…
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => createNewSession()}
            aria-label="New Chat"
            className={`flex items-center justify-center gap-2 rounded-xl font-medium text-sm transition-colors whitespace-nowrap ${
              isRail
                ? 'w-11 h-11 bg-[var(--rq-primary-container)] text-[var(--rq-on-primary-container)] hover:opacity-90'
                : 'w-full h-10 px-3 bg-[var(--rq-primary-container)] text-[var(--rq-on-primary-container)] hover:opacity-90'
            }`}
          >
            <Plus className="w-4 h-4 shrink-0" />
            {!isRail && <span>New Chat</span>}
          </button>
        </div>

        {/* Scrollable Sections */}
        <nav aria-label="Main navigation" className="flex-1 overflow-y-auto py-2 px-2 space-y-3">
          {SECTIONS.map((sec) => {
            const entries = ALL_NAV_ENTRIES.filter(
              (e) => e.section === sec.id && (e.id === 'chat' || !hiddenIds.has(e.id)),
            );
            if (entries.length === 0) return null;
            return (
              <div key={sec.id}>
                {!isRail && (
                  <div className="px-3 py-1 text-xs font-medium text-[var(--rq-on-surface-variant)]">
                    {sec.label}
                  </div>
                )}
                <div className="space-y-0.5">
                  {entries.map((entry) => {
                    const Icon = entry.icon;
                    const selected = activeScreen === entry.id;
                    const badge = entry.id === 'inbox' ? unreadInbox : 0;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => navigate(entry.id)}
                        title={isRail ? entry.label : undefined}
                        aria-label={entry.label}
                        aria-current={selected ? 'page' : undefined}
                        className={`w-full flex items-center ${
                          isRail ? 'justify-center h-11' : 'justify-between px-3 h-10'
                        } rounded-xl text-sm transition-colors whitespace-nowrap ${
                          selected
                            ? 'bg-[var(--rq-surface-highest)] text-[var(--rq-primary)] font-medium'
                            : 'text-[var(--rq-on-surface-variant)] hover:bg-[var(--rq-surface-high)] hover:text-[var(--rq-on-surface)]'
                        }`}
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <Icon className="w-4 h-4 shrink-0" />
                          {!isRail && <span className="truncate">{entry.label}</span>}
                        </span>
                        {!isRail && badge > 0 && (
                          <span className="font-mono text-xs text-[var(--rq-primary)] font-semibold">
                            {badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Pinned Footer Destinations */}
        <div className="p-2 border-t border-[var(--rq-outline-variant)] space-y-0.5">
          {FOOTER_ENTRIES.map((entry) => {
            const Icon = entry.icon;
            const selected = activeScreen === entry.id;
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => navigate(entry.id)}
                title={isRail ? entry.label : undefined}
                aria-label={entry.label}
                aria-current={selected ? 'page' : undefined}
                className={`w-full flex items-center ${
                  isRail ? 'justify-center h-11' : 'gap-3 px-3 h-10'
                } rounded-xl text-sm transition-colors whitespace-nowrap ${
                  selected
                    ? 'bg-[var(--rq-surface-highest)] text-[var(--rq-primary)] font-medium'
                    : 'text-[var(--rq-on-surface-variant)] hover:bg-[var(--rq-surface-high)] hover:text-[var(--rq-on-surface)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!isRail && <span className="truncate">{entry.label}</span>}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Permanent Sidebar */}
      <aside className="hidden lg:block h-full shrink-0">{renderBody(false)}</aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full max-w-[85vw]">{renderBody(true)}</aside>
        </div>
      )}
    </>
  );
};
