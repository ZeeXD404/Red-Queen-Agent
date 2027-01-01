import React, { useState } from 'react';
import { FolderPlus, MessageSquarePlus, Plus, Trash2, X } from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import { useRedQueen } from '../context/RedQueenContext';
import { gateway } from '../services/gatewayClient';

export const ProjectsScreen: React.FC = () => {
  const { data, createNewSession, refresh, showToast } = useRedQueen();
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [primaryPath, setPrimaryPath] = useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await gateway.rest('/api/projects', {
      method: 'POST',
      body: JSON.stringify({ name, description, primaryPath }),
    });
    setName('');
    setDescription('');
    setPrimaryPath('');
    setShowCreate(false);
    await refresh();
    showToast('Project created');
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <ScreenTopBar
        title="Projects & Workspaces"
        subtitle="Scoped directory roots and assigned agent profiles"
        actions={
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="h-9 px-3 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> New Project
          </button>
        }
      />

      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-4">
          {(data?.projects ?? []).map((proj) => (
            <div
              key={proj.id}
              className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-display text-base font-semibold">{proj.name}</h2>
                  <button
                    type="button"
                    onClick={async () => {
                      await gateway.rest(`/api/projects/${proj.id}`, { method: 'DELETE' });
                      await refresh();
                      showToast('Removed project');
                    }}
                    aria-label={`Delete ${proj.name}`}
                    className="p-1.5 rounded-lg hover:bg-[var(--rq-surface-high)] text-[var(--rq-on-surface-variant)]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-sm text-[var(--rq-on-surface-variant)]">
                  {proj.description || 'No description provided.'}
                </p>
                <div className="text-xs font-mono text-[var(--rq-on-surface-variant)] truncate">
                  Root: {proj.primaryPath}
                </div>
                <div className="text-xs text-[var(--rq-on-surface-variant)]">
                  Agents: {proj.assignedAgents.join(', ')}
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-[var(--rq-outline-variant)]">
                <button
                  type="button"
                  onClick={() => createNewSession({ title: `${proj.name} Session`, projectId: proj.id })}
                  className="px-3 py-2 rounded-xl bg-[var(--rq-primary-container)] text-[var(--rq-on-primary-container)] text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5" /> Open Chat
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const folder = window.prompt('Enter folder path to attach:');
                    if (!folder) return;
                    await gateway.rest(`/api/projects/${proj.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ folders: [...proj.folders, folder] }),
                    });
                    await refresh();
                  }}
                  className="px-3 py-2 rounded-xl border border-[var(--rq-outline-variant)] hover:bg-[var(--rq-surface-high)] text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <FolderPlus className="w-3.5 h-3.5" /> Add Folder
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleCreate}
            className="max-w-md w-full rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold">Create Project</h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg hover:bg-[var(--rq-surface-high)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs text-[var(--rq-on-surface-variant)]" htmlFor="proj-name">
                  Project Name
                </label>
                <input
                  id="proj-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full mt-1 px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
                />
              </div>
              <div>
                <label className="text-xs text-[var(--rq-on-surface-variant)]" htmlFor="proj-desc">
                  Description
                </label>
                <input
                  id="proj-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full mt-1 px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
                />
              </div>
              <div>
                <label className="text-xs text-[var(--rq-on-surface-variant)]" htmlFor="proj-path">
                  Workspace Path (optional)
                </label>
                <input
                  id="proj-path"
                  value={primaryPath}
                  onChange={(e) => setPrimaryPath(e.target.value)}
                  placeholder="Defaults to Red Queen workspace sandbox"
                  className="w-full mt-1 px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 rounded-xl border border-[var(--rq-outline-variant)] text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium"
              >
                Create Project
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
