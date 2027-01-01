import React, { useState } from 'react';
import { Check, Edit3, Lock, Plus, Unlock, Users } from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import { useRedQueen } from '../context/RedQueenContext';
import type { AgentProfile } from '../core/types';
import { gateway } from '../services/gatewayClient';

export const ProfilesScreen: React.FC = () => {
  const { data, switchProfile, refresh, showToast } = useRedQueen();
  const [createOpen, setCreateOpen] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [description, setDescription] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [personality, setPersonality] = useState('');

  const [editing, setEditing] = useState<AgentProfile | null>(null);
  const [editPrompt, setEditPrompt] = useState('');
  const [editPersonality, setEditPersonality] = useState('');

  const profiles = data?.profiles ?? [];

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await gateway.rest('/api/profiles', {
        method: 'POST',
        body: JSON.stringify({ displayName, description, systemPrompt, personality }),
      });
      setCreateOpen(false);
      setDisplayName('');
      setDescription('');
      setSystemPrompt('');
      setPersonality('');
      await refresh();
      showToast('Agent profile created');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create profile');
    }
  };

  const toggleLock = async (p: AgentProfile) => {
    try {
      await gateway.rest(`/api/profiles/${encodeURIComponent(p.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ locked: !p.locked }),
      });
      await refresh();
      showToast(`${p.displayName} ${!p.locked ? 'locked' : 'unlocked'}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lock update failed');
    }
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    try {
      await gateway.rest(`/api/profiles/${encodeURIComponent(editing.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ systemPrompt: editPrompt, personality: editPersonality }),
      });
      setEditing(null);
      await refresh();
      showToast('Profile directives updated');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Save failed');
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <ScreenTopBar
        title="Agent Profiles"
        subtitle={`${profiles.length} multi-tenant personas · Active: ${data?.activeProfileId}`}
        actions={
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="min-h-[40px] px-3.5 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> New Profile
          </button>
        }
      />

      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-4">
          {profiles.map((p) => {
            const isActive = p.id === data?.activeProfileId;
            return (
              <div
                key={p.id}
                className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 ${
                  isActive
                    ? 'border-[var(--rq-primary)] bg-[var(--rq-surface-high)]'
                    : 'border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)]'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-center gap-3">
                    <img
                      src={p.avatar}
                      alt={p.displayName}
                      className="w-11 h-11 rounded-xl object-cover border border-[var(--rq-outline-variant)] shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h2 className="font-display font-semibold text-base truncate">{p.displayName}</h2>
                        {p.locked && <Lock className="w-3.5 h-3.5 text-[var(--rq-warning)] shrink-0" />}
                      </div>
                      <div className="text-xs font-mono text-[var(--rq-on-surface-variant)] truncate">
                        {p.model} · {p.reasoningEffort} reasoning
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-[var(--rq-on-surface-variant)]">{p.description}</p>
                  <div className="text-xs p-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] line-clamp-2 text-[var(--rq-on-surface-variant)]">
                    {p.systemPrompt}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--rq-outline-variant)]">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(p);
                        setEditPrompt(p.systemPrompt);
                        setEditPersonality(p.personality);
                      }}
                      className="min-h-[36px] px-2.5 rounded-xl border border-[var(--rq-outline-variant)] text-xs inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleLock(p)}
                      className="min-h-[36px] px-2.5 rounded-xl border border-[var(--rq-outline-variant)] text-xs inline-flex items-center gap-1"
                    >
                      {p.locked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                      {p.locked ? 'Unlock' : 'Lock'}
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={isActive}
                    onClick={() => switchProfile(p.id)}
                    className={`min-h-[36px] px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 ${
                      isActive
                        ? 'bg-[var(--rq-surface-container)] text-[var(--rq-primary)] border border-[var(--rq-primary)]'
                        : 'bg-[var(--rq-primary)] text-[var(--rq-on-primary)]'
                    }`}
                  >
                    {isActive ? <Check className="w-3.5 h-3.5" /> : <Users className="w-3.5 h-3.5" />}
                    {isActive ? 'Active' : 'Switch'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-md rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3"
          >
            <h3 className="font-display text-lg font-semibold">Create Agent Profile</h3>
            <input
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Display Name (e.g. Red Queen · Forensics)"
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
            />
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Role description"
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
            />
            <input
              value={personality}
              onChange={(e) => setPersonality(e.target.value)}
              placeholder="Personality traits"
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
            />
            <textarea
              rows={4}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="System prompt directives…"
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="min-h-[38px] px-4 rounded-xl border border-[var(--rq-outline-variant)] text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[38px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-sm font-medium"
              >
                Create Profile
              </button>
            </div>
          </form>
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={saveEdit}
            className="w-full max-w-lg rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3"
          >
            <h3 className="font-display text-lg font-semibold">Edit {editing.displayName}</h3>
            <div className="space-y-1">
              <label className="text-xs text-[var(--rq-on-surface-variant)]">Personality</label>
              <input
                value={editPersonality}
                onChange={(e) => setEditPersonality(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-[var(--rq-on-surface-variant)]">System Prompt</label>
              <textarea
                rows={5}
                value={editPrompt}
                onChange={(e) => setEditPrompt(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
              />
            </div>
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
                Save Directives
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
