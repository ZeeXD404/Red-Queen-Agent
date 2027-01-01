import React, { useMemo, useState } from 'react';
import {
  Blocks,
  CheckCircle2,
  FileCode2,
  Plug,
  Plus,
  Search,
  Server,
  ShieldCheck,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import { useRedQueen } from '../context/RedQueenContext';
import type { PluginItem, SkillItem, ToolsetItem } from '../core/types';
import { gateway } from '../services/gatewayClient';

type CapTab = 'skills' | 'toolsets' | 'plugins' | 'mcp';

export const CapabilitiesScreen: React.FC = () => {
  const { data, refresh, showToast } = useRedQueen();
  const [tab, setTab] = useState<CapTab>('skills');
  const [search, setSearch] = useState('');
  const [skillFilter, setSkillFilter] = useState<'all' | 'installed' | 'hub'>('all');
  const [inspectSkill, setInspectSkill] = useState<SkillItem | null>(null);
  const [skillContentDraft, setSkillContentDraft] = useState('');
  const [createSkillOpen, setCreateSkillOpen] = useState(false);
  const [newSkillName, setNewSkillName] = useState('');
  const [newSkillDesc, setNewSkillDesc] = useState('');
  const [newSkillCat, setNewSkillCat] = useState('Engineering');
  const [newSkillMd, setNewSkillMd] = useState('');

  const [inspectToolset, setInspectToolset] = useState<ToolsetItem | null>(null);
  const [inspectPlugin, setInspectPlugin] = useState<PluginItem | null>(null);

  const [addMcpOpen, setAddMcpOpen] = useState(false);
  const [mcpName, setMcpName] = useState('');
  const [mcpTransport, setMcpTransport] = useState<'stdio' | 'sse' | 'http'>('stdio');
  const [mcpCmd, setMcpCmd] = useState('');
  const [mcpJsonMode, setMcpJsonMode] = useState(false);
  const [mcpJsonRaw, setMcpJsonRaw] = useState(
    '{\n  "name": "filesystem-extra",\n  "transport": "stdio",\n  "commandOrUrl": "npx -y @modelcontextprotocol/server-filesystem /workspace"\n}',
  );

  const skills = data?.skills ?? [];
  const toolsets = data?.toolsets ?? [];
  const plugins = data?.plugins ?? [];
  const mcpServers = data?.mcpServers ?? [];

  const filteredSkills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return skills.filter((s) => {
      if (skillFilter === 'installed' && !s.installed) return false;
      if (skillFilter === 'hub' && s.source !== 'hub') return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q)
      );
    });
  }, [skills, search, skillFilter]);

  const toggleSkill = async (skill: SkillItem) => {
    try {
      await gateway.rest('/api/skills/toggle', {
        method: 'POST',
        body: JSON.stringify({ id: skill.id, enabled: !skill.enabled }),
      });
      await refresh();
      showToast(`${skill.name} ${!skill.enabled ? 'enabled' : 'disabled'}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to toggle skill');
    }
  };

  const saveSkillContent = async () => {
    if (!inspectSkill) return;
    try {
      await gateway.rest(`/api/skills/${encodeURIComponent(inspectSkill.id)}`, {
        method: 'PUT',
        body: JSON.stringify({ content: skillContentDraft }),
      });
      setInspectSkill(null);
      await refresh();
      showToast('SKILL.md saved');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Save failed');
    }
  };

  const createSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await gateway.rest('/api/skills', {
        method: 'POST',
        body: JSON.stringify({
          name: newSkillName,
          description: newSkillDesc,
          category: newSkillCat,
          content: newSkillMd,
        }),
      });
      setCreateSkillOpen(false);
      setNewSkillName('');
      setNewSkillDesc('');
      setNewSkillMd('');
      await refresh();
      showToast('Custom skill created');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Create failed');
    }
  };

  const toggleToolset = async (ts: ToolsetItem) => {
    try {
      await gateway.rest(`/api/tools/toolsets/${encodeURIComponent(ts.name)}`, {
        method: 'PUT',
        body: JSON.stringify({ enabled: !ts.enabled }),
      });
      await refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Toolset toggle failed');
    }
  };

  const togglePlugin = async (pl: PluginItem) => {
    try {
      await gateway.rest(`/api/plugins/${encodeURIComponent(pl.id)}`, {
        method: 'PUT',
        body: JSON.stringify({ enabled: !pl.enabled }),
      });
      await refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Plugin toggle failed');
    }
  };

  const addMcpServer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      let payload: Record<string, unknown>;
      if (mcpJsonMode) {
        payload = JSON.parse(mcpJsonRaw) as Record<string, unknown>;
      } else {
        payload = { name: mcpName, transport: mcpTransport, commandOrUrl: mcpCmd };
      }
      await gateway.rest('/api/mcp/servers', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setAddMcpOpen(false);
      setMcpName('');
      setMcpCmd('');
      await refresh();
      showToast('MCP connector added');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Invalid MCP configuration');
    }
  };

  const toggleMcp = async (id: string, enabled: boolean) => {
    try {
      await gateway.rest(`/api/mcp/servers/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify({ enabled: !enabled, status: !enabled ? 'connected' : 'disconnected' }),
      });
      await refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'MCP update failed');
    }
  };

  const deleteMcp = async (id: string) => {
    try {
      await gateway.rest(`/api/mcp/servers/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await refresh();
      showToast('MCP connector removed');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const tabs: Array<{ id: CapTab; label: string; count: number; icon: React.ReactNode }> = [
    { id: 'skills', label: 'Skills', count: skills.length, icon: <FileCode2 className="w-4 h-4" /> },
    { id: 'toolsets', label: 'Toolsets', count: toolsets.length, icon: <Wrench className="w-4 h-4" /> },
    { id: 'plugins', label: 'Plugins', count: plugins.length, icon: <Blocks className="w-4 h-4" /> },
    { id: 'mcp', label: 'MCP & Connectors', count: mcpServers.length, icon: <Plug className="w-4 h-4" /> },
  ];

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <ScreenTopBar
        title="Capabilities Hub"
        subtitle={`${skills.filter((s) => s.enabled).length} skills · ${toolsets.filter((t) => t.enabled).length} toolsets · ${mcpServers.length} MCP servers`}
        actions={
          tab === 'skills' ? (
            <button
              type="button"
              onClick={() => setCreateSkillOpen(true)}
              className="min-h-[40px] px-3.5 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" /> New Skill
            </button>
          ) : tab === 'mcp' ? (
            <button
              type="button"
              onClick={() => setAddMcpOpen(true)}
              className="min-h-[40px] px-3.5 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" /> Add MCP
            </button>
          ) : undefined
        }
      />

      {/* Tab Strip */}
      <div className="shrink-0 px-4 border-b border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] flex items-center gap-1 overflow-x-auto">
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`min-h-[44px] px-3.5 text-sm font-medium inline-flex items-center gap-2 border-b-2 whitespace-nowrap transition-colors ${
                active
                  ? 'border-[var(--rq-primary)] text-[var(--rq-primary)]'
                  : 'border-transparent text-[var(--rq-on-surface-variant)] hover:text-[var(--rq-on-surface)]'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
              <span className="text-xs opacity-70 tabular-nums">{t.count}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="max-w-5xl mx-auto space-y-4">
          {tab === 'skills' && (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--rq-on-surface-variant)]" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search skills or categories…"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[var(--rq-surface-container)] border border-[var(--rq-outline-variant)] text-sm"
                  />
                </div>
                <div className="flex rounded-xl border border-[var(--rq-outline-variant)] overflow-hidden text-xs">
                  {(['all', 'installed', 'hub'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setSkillFilter(f)}
                      className={`px-3 py-2 capitalize ${
                        skillFilter === f
                          ? 'bg-[var(--rq-primary)] text-[var(--rq-on-primary)] font-medium'
                          : 'bg-[var(--rq-surface-container)] text-[var(--rq-on-surface-variant)]'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredSkills.map((sk) => (
                  <div
                    key={sk.id}
                    className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display font-semibold text-base truncate">{sk.name}</h3>
                        <span className="text-xs font-mono text-[var(--rq-on-surface-variant)]">
                          v{sk.version}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--rq-on-surface-variant)] line-clamp-2">
                        {sk.description}
                      </p>
                      <div className="text-xs text-[var(--rq-on-surface-variant)] flex items-center gap-2">
                        <span>{sk.category}</span>
                        <span>· {sk.source}</span>
                        <span className="inline-flex items-center gap-1 text-[var(--rq-success)]">
                          · <ShieldCheck className="w-3.5 h-3.5" /> {sk.scanStatus}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--rq-outline-variant)]">
                      <button
                        type="button"
                        onClick={() => {
                          setInspectSkill(sk);
                          setSkillContentDraft(sk.content);
                        }}
                        className="text-xs font-medium text-[var(--rq-primary)] hover:underline"
                      >
                        Inspect SKILL.md
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleSkill(sk)}
                        className={`min-h-[36px] px-3 rounded-xl border text-xs font-medium ${
                          sk.enabled
                            ? 'border-[var(--rq-primary)] bg-[var(--rq-surface-high)] text-[var(--rq-primary)]'
                            : 'border-[var(--rq-outline-variant)] text-[var(--rq-on-surface-variant)]'
                        }`}
                      >
                        {sk.enabled ? 'Enabled' : sk.installed ? 'Enable' : 'Install'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'toolsets' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {toolsets.map((ts) => (
                <div
                  key={ts.name}
                  className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display font-semibold text-base">{ts.label}</h3>
                      <span className="text-xs font-mono text-[var(--rq-on-surface-variant)]">
                        {ts.tools.length} tool(s)
                      </span>
                    </div>
                    <p className="text-xs text-[var(--rq-on-surface-variant)]">{ts.description}</p>
                    <p className="text-xs font-mono text-[var(--rq-on-surface-variant)] truncate">
                      {ts.tools.join(', ')}
                    </p>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[var(--rq-outline-variant)]">
                    <button
                      type="button"
                      onClick={() => setInspectToolset(ts)}
                      className="text-xs font-medium text-[var(--rq-primary)] hover:underline"
                    >
                      View Toolset Spec
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleToolset(ts)}
                      className={`min-h-[36px] px-3 rounded-xl border text-xs font-medium ${
                        ts.enabled
                          ? 'border-[var(--rq-primary)] bg-[var(--rq-surface-high)] text-[var(--rq-primary)]'
                          : 'border-[var(--rq-outline-variant)] text-[var(--rq-on-surface-variant)]'
                      }`}
                    >
                      {ts.enabled ? 'Active' : 'Disabled'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'plugins' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {plugins.map((pl) => (
                <div
                  key={pl.id}
                  className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display font-semibold text-base">{pl.name}</h3>
                      <span className="text-xs font-mono text-[var(--rq-on-surface-variant)]">
                        {pl.kind} · v{pl.version}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--rq-on-surface-variant)]">{pl.description}</p>
                    <p className="text-xs text-[var(--rq-on-surface-variant)]">Author: {pl.author}</p>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[var(--rq-outline-variant)]">
                    <button
                      type="button"
                      onClick={() => setInspectPlugin(pl)}
                      className="text-xs font-medium text-[var(--rq-primary)] hover:underline"
                    >
                      Plugin Surface & Config
                    </button>
                    <button
                      type="button"
                      onClick={() => togglePlugin(pl)}
                      className={`min-h-[36px] px-3 rounded-xl border text-xs font-medium ${
                        pl.enabled
                          ? 'border-[var(--rq-primary)] bg-[var(--rq-surface-high)] text-[var(--rq-primary)]'
                          : 'border-[var(--rq-outline-variant)] text-[var(--rq-on-surface-variant)]'
                      }`}
                    >
                      {pl.enabled ? 'Loaded' : 'Disabled'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'mcp' && (
            <div className="space-y-3">
              {mcpServers.map((srv) => (
                <div
                  key={srv.id}
                  className="rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <Server className="w-4 h-4 text-[var(--rq-primary)] shrink-0" />
                      <h3 className="font-display font-semibold text-base">{srv.name}</h3>
                      <span className="text-xs font-mono text-[var(--rq-on-surface-variant)] uppercase">
                        {srv.transport}
                      </span>
                      <span
                        className={`text-xs inline-flex items-center gap-1 ${
                          srv.status === 'connected' ? 'text-[var(--rq-success)]' : 'text-[var(--rq-on-surface-variant)]'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> {srv.status}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-[var(--rq-on-surface-variant)] truncate">
                      {srv.commandOrUrl}
                    </p>
                    <p className="text-xs text-[var(--rq-on-surface-variant)]">
                      {srv.toolCount} exposed tool(s): {srv.tools.join(', ')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleMcp(srv.id, srv.enabled)}
                      className={`min-h-[38px] px-3 rounded-xl border text-xs font-medium ${
                        srv.enabled
                          ? 'border-[var(--rq-primary)] text-[var(--rq-primary)]'
                          : 'border-[var(--rq-outline-variant)] text-[var(--rq-on-surface-variant)]'
                      }`}
                    >
                      {srv.enabled ? 'Connected' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteMcp(srv.id)}
                      aria-label={`Remove ${srv.name}`}
                      className="min-h-[38px] min-w-[38px] rounded-xl border border-[var(--rq-outline-variant)] flex items-center justify-center text-[var(--rq-error)]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Inspect & Edit SKILL.md Modal */}
      {inspectSkill && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold">{inspectSkill.name} — SKILL.md</h3>
              <button
                type="button"
                onClick={() => setInspectSkill(null)}
                className="p-1.5 rounded-lg hover:bg-[var(--rq-surface-high)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              rows={12}
              value={skillContentDraft}
              onChange={(e) => setSkillContentDraft(e.target.value)}
              className="w-full p-3 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-xs font-mono"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setInspectSkill(null)}
                className="min-h-[38px] px-4 rounded-xl border border-[var(--rq-outline-variant)] text-sm"
              >
                Close
              </button>
              <button
                type="button"
                onClick={saveSkillContent}
                className="min-h-[38px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-sm font-medium"
              >
                Save SKILL.md
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Inspect Toolset */}
      {inspectToolset && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold">{inspectToolset.label}</h3>
              <button type="button" onClick={() => setInspectToolset(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-[var(--rq-on-surface-variant)]">{inspectToolset.description}</p>
            <div className="space-y-1">
              <div className="text-xs font-medium text-[var(--rq-on-surface-variant)]">Registered Tools</div>
              <ul className="text-xs font-mono space-y-1 bg-[var(--rq-surface-low)] p-3 rounded-xl border border-[var(--rq-outline-variant)]">
                {inspectToolset.tools.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Inspect Plugin */}
      {inspectPlugin && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold">{inspectPlugin.name}</h3>
              <button type="button" onClick={() => setInspectPlugin(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-[var(--rq-on-surface-variant)]">{inspectPlugin.description}</p>
            <pre className="text-xs font-mono p-3 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] overflow-auto">
              {JSON.stringify(inspectPlugin.config, null, 2)}
            </pre>
          </div>
        </div>
      )}

      {/* Create Skill Modal */}
      {createSkillOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={createSkill}
            className="w-full max-w-lg rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3"
          >
            <h3 className="font-display text-lg font-semibold">Create Custom Skill</h3>
            <input
              required
              value={newSkillName}
              onChange={(e) => setNewSkillName(e.target.value)}
              placeholder="Skill name (e.g. Incident Triage)"
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
            />
            <input
              value={newSkillCat}
              onChange={(e) => setNewSkillCat(e.target.value)}
              placeholder="Category"
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
            />
            <input
              value={newSkillDesc}
              onChange={(e) => setNewSkillDesc(e.target.value)}
              placeholder="Short description"
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
            />
            <textarea
              rows={5}
              value={newSkillMd}
              onChange={(e) => setNewSkillMd(e.target.value)}
              placeholder="# SKILL.md instructions…"
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-xs font-mono"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateSkillOpen(false)}
                className="min-h-[38px] px-4 rounded-xl border border-[var(--rq-outline-variant)] text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[38px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-sm font-medium"
              >
                Create Skill
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add MCP Server Modal */}
      {addMcpOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={addMcpServer}
            className="w-full max-w-lg rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold">Add MCP Connector</h3>
              <button
                type="button"
                onClick={() => setMcpJsonMode((v) => !v)}
                className="text-xs text-[var(--rq-primary)] hover:underline"
              >
                {mcpJsonMode ? 'Use Form' : 'Import JSON'}
              </button>
            </div>
            {mcpJsonMode ? (
              <textarea
                rows={7}
                value={mcpJsonRaw}
                onChange={(e) => setMcpJsonRaw(e.target.value)}
                className="w-full p-3 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-xs font-mono"
              />
            ) : (
              <>
                <input
                  required
                  value={mcpName}
                  onChange={(e) => setMcpName(e.target.value)}
                  placeholder="Server name (e.g. github-mcp)"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
                />
                <select
                  value={mcpTransport}
                  onChange={(e) => setMcpTransport(e.target.value as 'stdio' | 'sse' | 'http')}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
                >
                  <option value="stdio">stdio</option>
                  <option value="sse">sse</option>
                  <option value="http">http</option>
                </select>
                <input
                  required
                  value={mcpCmd}
                  onChange={(e) => setMcpCmd(e.target.value)}
                  placeholder="Command or endpoint URL"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm font-mono"
                />
              </>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddMcpOpen(false)}
                className="min-h-[38px] px-4 rounded-xl border border-[var(--rq-outline-variant)] text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[38px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-sm font-medium"
              >
                Add Connector
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
