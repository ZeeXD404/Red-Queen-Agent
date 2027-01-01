import React, { useState } from 'react';
import { ArrowUp, Plus, Users, X } from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { useRedQueen } from '../context/RedQueenContext';
import { gateway } from '../services/gatewayClient';

export const BotsScreen: React.FC = () => {
  const { data, refresh, showToast } = useRedQueen();
  const [tab, setTab] = useState<'bots' | 'rooms'>('rooms');
  const [selectedRoomId, setSelectedRoomId] = useState<string>(data?.rooms[0]?.id ?? '');
  const [roomInput, setRoomInput] = useState('');
  const [sendingRoom, setSendingRoom] = useState(false);

  const [showNewBot, setShowNewBot] = useState(false);
  const [botName, setBotName] = useState('');
  const [botRole, setBotRole] = useState('');
  const [botPrompt, setBotPrompt] = useState('');

  const [showNewRoom, setShowNewRoom] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [roomTopic, setRoomTopic] = useState('');
  const [selectedBotIds, setSelectedBotIds] = useState<string[]>(['bot_rq', 'bot_sentinel']);

  const activeRoom =
    data?.rooms.find((r) => r.id === selectedRoomId) ?? data?.rooms[0];

  const handleSendRoom = async () => {
    if (!activeRoom || !roomInput.trim() || sendingRoom) return;
    const text = roomInput.trim();
    setRoomInput('');
    setSendingRoom(true);
    try {
      await gateway.rest(`/api/rooms/${activeRoom.id}/send`, {
        method: 'POST',
        body: JSON.stringify({ content: text }),
      });
      await refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Room dispatch failed');
    } finally {
      setSendingRoom(false);
    }
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <ScreenTopBar
        title="Bots & Hosted Rooms"
        subtitle="Multi-agent bot roster and live collaborative deliberation rooms"
        actions={
          <button
            type="button"
            onClick={() => (tab === 'bots' ? setShowNewBot(true) : setShowNewRoom(true))}
            className="h-9 px-3 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> {tab === 'bots' ? 'New Bot' : 'New Room'}
          </button>
        }
      />

      <div className="px-4 py-2 border-b border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] flex items-center gap-2">
        <button
          type="button"
          onClick={() => setTab('rooms')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors ${
            tab === 'rooms'
              ? 'bg-[var(--rq-surface-highest)] text-[var(--rq-primary)]'
              : 'text-[var(--rq-on-surface-variant)] hover:bg-[var(--rq-surface-high)]'
          }`}
        >
          Hosted Rooms ({data?.rooms.length ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setTab('bots')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors ${
            tab === 'bots'
              ? 'bg-[var(--rq-surface-highest)] text-[var(--rq-primary)]'
              : 'text-[var(--rq-on-surface-variant)] hover:bg-[var(--rq-surface-high)]'
          }`}
        >
          Bots ({data?.bots.length ?? 0})
        </button>
      </div>

      {tab === 'bots' ? (
        <div className="flex-1 overflow-y-auto p-4 md:p-6">
          <div className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-4">
            {(data?.bots ?? []).map((bot) => (
              <div
                key={bot.id}
                className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3"
              >
                <div className="flex items-center gap-3">
                  <img
                    src={bot.avatar}
                    alt={bot.name}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-xl object-cover border border-[var(--rq-outline-variant)]"
                  />
                  <div className="min-w-0">
                    <h2 className="font-display font-semibold text-sm truncate">{bot.name}</h2>
                    <div className="text-xs font-mono text-[var(--rq-on-surface-variant)]">
                      {bot.handle} · {bot.model}
                    </div>
                  </div>
                </div>
                <div className="text-xs font-medium text-[var(--rq-primary)]">{bot.role}</div>
                <p className="text-xs text-[var(--rq-on-surface-variant)] leading-relaxed">
                  {bot.systemPrompt}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Room List */}
          <div className="w-full md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] p-3 space-y-1.5 overflow-y-auto">
            {(data?.rooms ?? []).map((room) => (
              <button
                key={room.id}
                type="button"
                onClick={() => setSelectedRoomId(room.id)}
                className={`w-full text-left px-3 py-2.5 rounded-xl transition-colors ${
                  activeRoom?.id === room.id
                    ? 'bg-[var(--rq-surface-highest)] text-[var(--rq-primary)]'
                    : 'hover:bg-[var(--rq-surface-high)]'
                }`}
              >
                <div className="text-sm font-medium truncate">{room.name}</div>
                <div className="text-xs text-[var(--rq-on-surface-variant)] truncate">
                  {room.memberBotIds.length} agents · {room.messages.length} msgs
                </div>
              </button>
            ))}
          </div>

          {/* Active Room Stream */}
          {activeRoom ? (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="px-4 py-3 border-b border-[var(--rq-outline-variant)] bg-[var(--rq-surface)] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-display font-semibold text-sm truncate">
                    {activeRoom.name}
                  </div>
                  <div className="text-xs text-[var(--rq-on-surface-variant)] truncate">
                    {activeRoom.topic}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 text-xs text-[var(--rq-on-surface-variant)] font-mono shrink-0">
                  <Users className="w-3.5 h-3.5" />
                  <span>{activeRoom.memberBotIds.length} bots</span>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {activeRoom.messages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-2xl border border-[var(--rq-outline-variant)] p-3.5 space-y-1.5 ${
                      m.senderKind === 'user'
                        ? 'bg-[var(--rq-primary-container)] text-[var(--rq-on-primary-container)] ml-8'
                        : 'bg-[var(--rq-surface-container)] mr-8'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-medium">
                      {m.avatar && (
                        <img
                          src={m.avatar}
                          alt={m.senderName}
                          className="w-5 h-5 rounded-md object-cover"
                        />
                      )}
                      <span>{m.senderName}</span>
                      <span className="font-mono text-[11px] opacity-70">
                        · {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <MarkdownRenderer content={m.content} />
                  </div>
                ))}
                {sendingRoom && (
                  <div className="text-xs font-mono text-[var(--rq-primary)] px-2">
                    Multi-agent deliberation in progress…
                  </div>
                )}
              </div>

              <div className="p-3 border-t border-[var(--rq-outline-variant)] bg-[var(--rq-surface)] flex gap-2">
                <input
                  type="text"
                  value={roomInput}
                  onChange={(e) => setRoomInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSendRoom();
                  }}
                  placeholder="Broadcast directive to Hosted Room agents…"
                  aria-label="Broadcast directive to room"
                  className="flex-1 px-3 py-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm outline-none"
                />
                <button
                  type="button"
                  disabled={sendingRoom || !roomInput.trim()}
                  onClick={handleSendRoom}
                  className="px-4 py-2.5 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  <ArrowUp className="w-4 h-4" /> Send
                </button>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center text-sm text-[var(--rq-on-surface-variant)]">
              Create a Hosted Room to begin multi-agent orchestration.
            </div>
          )}
        </div>
      )}

      {/* Create Bot Dialog */}
      {showNewBot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await gateway.rest('/api/bots', {
                method: 'POST',
                body: JSON.stringify({ name: botName, role: botRole, systemPrompt: botPrompt }),
              });
              setBotName('');
              setBotRole('');
              setBotPrompt('');
              setShowNewBot(false);
              await refresh();
              showToast('Bot created');
            }}
            className="max-w-md w-full rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold">Create Specialist Bot</h2>
              <button type="button" onClick={() => setShowNewBot(false)} aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <input
                required
                placeholder="Bot Name (e.g. Cryptographer)"
                value={botName}
                onChange={(e) => setBotName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
              />
              <input
                placeholder="Role (e.g. Zero-Knowledge Analyst)"
                value={botRole}
                onChange={(e) => setBotRole(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
              />
              <textarea
                rows={3}
                placeholder="System instruction…"
                value={botPrompt}
                onChange={(e) => setBotPrompt(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowNewBot(false)} className="px-4 py-2 rounded-xl border border-[var(--rq-outline-variant)] text-xs">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium">
                Create Bot
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Room Dialog */}
      {showNewRoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await gateway.rest<{ room: { id: string } }>('/api/rooms', {
                method: 'POST',
                body: JSON.stringify({ name: roomName, topic: roomTopic, memberBotIds: selectedBotIds }),
              });
              setRoomName('');
              setRoomTopic('');
              setShowNewRoom(false);
              await refresh();
              if (res?.room?.id) setSelectedRoomId(res.room.id);
              showToast('Hosted Room created');
            }}
            className="max-w-md w-full rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold">Create Hosted Room</h2>
              <button type="button" onClick={() => setShowNewRoom(false)} aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <input
                required
                placeholder="Room Name"
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
              />
              <input
                placeholder="Topic / Mission"
                value={roomTopic}
                onChange={(e) => setRoomTopic(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
              />
              <div className="space-y-1.5">
                <div className="text-xs text-[var(--rq-on-surface-variant)]">Participating Bots</div>
                {(data?.bots ?? []).map((b) => {
                  const checked = selectedBotIds.includes(b.id);
                  return (
                    <label key={b.id} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedBotIds((prev) =>
                            checked ? prev.filter((id) => id !== b.id) : [...prev, b.id],
                          )
                        }
                      />
                      <span>{b.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowNewRoom(false)} className="px-4 py-2 rounded-xl border border-[var(--rq-outline-variant)] text-xs">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium">
                Create Room
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
