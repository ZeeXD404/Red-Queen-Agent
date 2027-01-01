import React, { useMemo, useState } from 'react';
import { CheckCheck, Inbox as InboxIcon } from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { useRedQueen } from '../context/RedQueenContext';
import { gateway } from '../services/gatewayClient';

export const InboxScreen: React.FC = () => {
  const { data, refresh, showToast } = useRedQueen();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const items = useMemo(() => {
    const all = data?.inbox ?? [];
    return filter === 'unread' ? all.filter((i) => !i.read) : all;
  }, [data?.inbox, filter]);

  const unreadCount = (data?.inbox ?? []).filter((i) => !i.read).length;

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <ScreenTopBar
        title="Cron Inbox"
        subtitle={`${unreadCount} unread alert(s)`}
        actions={
          <button
            type="button"
            onClick={async () => {
              await gateway.rest('/api/inbox/read-all', { method: 'POST' });
              await refresh();
              showToast('Marked all inbox items read');
            }}
            className="h-9 px-3 rounded-xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] hover:bg-[var(--rq-surface-high)] text-xs font-medium inline-flex items-center gap-1.5"
          >
            <CheckCheck className="w-4 h-4" /> Mark All Read
          </button>
        }
      />

      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="max-w-4xl mx-auto space-y-4">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--rq-surface-container)] border border-[var(--rq-outline-variant)] w-fit">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                filter === 'all'
                  ? 'bg-[var(--rq-surface-highest)] text-[var(--rq-on-surface)]'
                  : 'text-[var(--rq-on-surface-variant)]'
              }`}
            >
              All ({data?.inbox.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setFilter('unread')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                filter === 'unread'
                  ? 'bg-[var(--rq-surface-highest)] text-[var(--rq-on-surface)]'
                  : 'text-[var(--rq-on-surface-variant)]'
              }`}
            >
              Unread ({unreadCount})
            </button>
          </div>

          {items.length === 0 ? (
            <div className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-10 text-center space-y-2">
              <InboxIcon className="w-8 h-8 mx-auto text-[var(--rq-on-surface-variant)]" />
              <p className="text-sm text-[var(--rq-on-surface-variant)]">
                No inbox alerts to display.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <span>{item.jobName}</span>
                      <span className="text-xs font-mono text-[var(--rq-on-surface-variant)]">
                        · {item.status} · {new Date(item.timestamp).toLocaleString()}
                      </span>
                    </div>
                    {!item.read && (
                      <button
                        type="button"
                        onClick={async () => {
                          await gateway.rest(`/api/inbox/${item.id}/read`, { method: 'POST' });
                          await refresh();
                        }}
                        className="text-xs text-[var(--rq-primary)] hover:underline"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                  <div className="text-sm text-[var(--rq-on-surface-variant)]">
                    <MarkdownRenderer content={item.output || item.summary} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
