import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronRight,
  Eye,
  FileText,
  Folder,
  FolderPlus,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  ArrowLeft,
} from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import { WorkspacePreviewPanel } from '../components/WorkspacePreviewPanel';
import { useRedQueen } from '../context/RedQueenContext';
import type { FileEntry } from '../core/types';
import { gateway } from '../services/gatewayClient';

export const FilesScreen: React.FC = () => {
  const { showToast } = useRedQueen();
  const [cwd, setCwd] = useState('');
  const [items, setItems] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [openFilePath, setOpenFilePath] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState('');
  const [newFileOpen, setNewFileOpen] = useState(false);
  const [newFileName, setNewFileName] = useState('');
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewReloadKey, setPreviewReloadKey] = useState(0);
  const [scanResult, setScanResult] = useState<{
    scannedFiles: number;
    summary: { high: number; medium: number; low: number };
    findings: Array<{ file: string; line: number; severity: string; rule: string; message: string; excerpt: string }>;
  } | null>(null);
  const [scanning, setScanning] = useState(false);

  const runSecurityScan = async () => {
    setScanning(true);
    try {
      const res = await gateway.rest<{
        scannedFiles: number;
        summary: { high: number; medium: number; low: number };
        findings: Array<{ file: string; line: number; severity: string; rule: string; message: string; excerpt: string }>;
      }>('/api/security/scan-workspace', {
        method: 'POST',
        body: JSON.stringify({ subdir: cwd }),
      });
      setScanResult(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Security scan failed');
    } finally {
      setScanning(false);
    }
  };

  const loadDir = useCallback(
    async (relPath: string) => {
      setLoading(true);
      try {
        const res = await gateway.rest<{ path: string; items: FileEntry[] }>(
          `/api/files?path=${encodeURIComponent(relPath)}`,
        );
        setCwd(res.path);
        setItems(
          [...res.items].sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name)),
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to list files');
      } finally {
        setLoading(false);
      }
    },
    [showToast],
  );

  useEffect(() => {
    loadDir('');
  }, [loadDir]);

  const openEntry = async (entry: FileEntry) => {
    if (entry.isDir) {
      setOpenFilePath(null);
      await loadDir(entry.path);
      return;
    }
    try {
      const res = await gateway.rest<{ path: string; content: string }>(
        `/api/files/read?path=${encodeURIComponent(entry.path)}`,
      );
      setOpenFilePath(res.path);
      setFileContent(res.content);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Read failed');
    }
  };

  const saveOpenFile = async () => {
    if (!openFilePath) return;
    try {
      await gateway.rest('/api/files/upload', {
        method: 'POST',
        body: JSON.stringify({ path: openFilePath, content: fileContent }),
      });
      setPreviewReloadKey((k) => k + 1);
      await loadDir(cwd);
      showToast(`Saved ${openFilePath}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Save failed');
    }
  };

  const createNewFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFileName.trim()) return;
    const rel = cwd ? `${cwd}/${newFileName.trim()}` : newFileName.trim();
    try {
      await gateway.rest('/api/files/upload', {
        method: 'POST',
        body: JSON.stringify({ path: rel, content: '' }),
      });
      setNewFileOpen(false);
      setNewFileName('');
      await loadDir(cwd);
      setOpenFilePath(rel);
      setFileContent('');
      showToast(`Created ${rel}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Create file failed');
    }
  };

  const createNewFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    const rel = cwd ? `${cwd}/${newFolderName.trim()}` : newFolderName.trim();
    try {
      await gateway.rest('/api/files/mkdir', {
        method: 'POST',
        body: JSON.stringify({ path: rel }),
      });
      setNewFolderOpen(false);
      setNewFolderName('');
      await loadDir(cwd);
      showToast(`Created folder ${rel}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Mkdir failed');
    }
  };

  const deleteEntry = async (entry: FileEntry) => {
    try {
      await gateway.rest(`/api/files?path=${encodeURIComponent(entry.path)}`, { method: 'DELETE' });
      if (openFilePath === entry.path) setOpenFilePath(null);
      await loadDir(cwd);
      showToast(`Deleted ${entry.name}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const segments = cwd ? cwd.split('/').filter(Boolean) : [];

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <ScreenTopBar
        title="Workspace Files"
        subtitle={cwd ? `/workspace/${cwd}` : '/workspace'}
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setNewFolderOpen(true)}
              className="min-h-[38px] px-3 rounded-xl border border-[var(--rq-outline-variant)] text-xs font-medium inline-flex items-center gap-1.5"
            >
              <FolderPlus className="w-4 h-4" /> New Folder
            </button>
            <button
              type="button"
              onClick={() => setNewFileOpen(true)}
              className="min-h-[38px] px-3 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> New File
            </button>
          </div>
        }
      />

      {/* Breadcrumbs */}
      <div className="shrink-0 px-4 py-2.5 border-b border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] flex items-center gap-1.5 text-xs overflow-x-auto">
        <button
          type="button"
          onClick={() => {
            setOpenFilePath(null);
            loadDir('');
          }}
          className="font-mono font-medium hover:text-[var(--rq-primary)]"
        >
          workspace
        </button>
        {segments.map((seg, i) => {
          const target = segments.slice(0, i + 1).join('/');
          return (
            <React.Fragment key={target}>
              <ChevronRight className="w-3.5 h-3.5 text-[var(--rq-on-surface-variant)]" />
              <button
                type="button"
                onClick={() => {
                  setOpenFilePath(null);
                  loadDir(target);
                }}
                className="font-mono hover:text-[var(--rq-primary)]"
              >
                {seg}
              </button>
            </React.Fragment>
          );
        })}
      </div>

      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
        {/* Directory Listing */}
        <div className="w-full md:w-80 border-b md:border-b-0 md:border-r border-[var(--rq-outline-variant)] overflow-y-auto p-3 space-y-1">
          {cwd && (
            <button
              type="button"
              onClick={() => {
                const parent = segments.slice(0, -1).join('/');
                loadDir(parent);
              }}
              className="w-full px-3 py-2 rounded-xl hover:bg-[var(--rq-surface-high)] text-xs flex items-center gap-2 text-[var(--rq-on-surface-variant)]"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> .. (Parent Directory)
            </button>
          )}
          {loading && <p className="p-3 text-xs text-[var(--rq-on-surface-variant)]">Loading…</p>}
          {!loading &&
            items.map((item) => (
              <div
                key={item.path}
                className={`group flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-sm ${
                  openFilePath === item.path
                    ? 'bg-[var(--rq-surface-high)] text-[var(--rq-primary)]'
                    : 'hover:bg-[var(--rq-surface-container)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => openEntry(item)}
                  className="flex-1 min-w-0 flex items-center gap-2 text-left"
                >
                  {item.isDir ? (
                    <Folder className="w-4 h-4 text-[var(--rq-primary)] shrink-0" />
                  ) : (
                    <FileText className="w-4 h-4 text-[var(--rq-on-surface-variant)] shrink-0" />
                  )}
                  <span className="truncate font-mono text-xs">{item.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => deleteEntry(item)}
                  aria-label={`Delete ${item.name}`}
                  className="opacity-60 hover:opacity-100 text-[var(--rq-error)] p-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
        </div>

        {/* File Viewer / Editor */}
        <div className="flex-1 flex flex-col min-h-0 p-4">
          {openFilePath ? (
            <div className="flex-1 flex flex-col min-h-0 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-mono text-xs font-semibold truncate">{openFilePath}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={scanning}
                    onClick={runSecurityScan}
                    className="min-h-[36px] px-3 rounded-xl border border-[var(--rq-outline-variant)] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--rq-surface-high)] disabled:opacity-50"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" /> {scanning ? 'Scanning…' : 'Scan'}
                  </button>
                  {/\.(html|htm)$/i.test(openFilePath) && (
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewOpen((v) => !v);
                        setPreviewReloadKey((k) => k + 1);
                      }}
                      className={`min-h-[36px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 ${
                        previewOpen
                          ? 'bg-[var(--rq-primary-container)] text-[var(--rq-on-primary-container)] border-[var(--rq-primary)]'
                          : 'border-[var(--rq-outline-variant)] hover:bg-[var(--rq-surface-high)]'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" /> {previewOpen ? 'Editor' : 'Preview'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={saveOpenFile}
                    className="min-h-[36px] px-3 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <Save className="w-3.5 h-3.5" /> Save Changes
                  </button>
                </div>
              </div>
              {previewOpen && /\.(html|htm)$/i.test(openFilePath) ? (
                <div className="flex-1 min-h-0 rounded-2xl overflow-hidden border border-[var(--rq-outline-variant)]">
                  <WorkspacePreviewPanel initialPath={openFilePath} reloadKey={previewReloadKey} />
                </div>
              ) : (
                <textarea
                  value={fileContent}
                  onChange={(e) => setFileContent(e.target.value)}
                  className="flex-1 w-full p-4 rounded-2xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] font-mono text-xs leading-relaxed resize-none"
                />
              )}
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-sm text-[var(--rq-on-surface-variant)]">
              <span>Select a workspace file to inspect or edit inline.</span>
              <button
                type="button"
                disabled={scanning}
                onClick={runSecurityScan}
                className="min-h-[38px] px-4 rounded-xl border border-[var(--rq-outline-variant)] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--rq-surface-high)] disabled:opacity-50"
              >
                <ShieldCheck className="w-4 h-4 text-[var(--rq-primary)]" />
                {scanning ? 'Scanning workspace…' : 'Run Security Scan'}
              </button>
            </div>
          )}
        </div>
      </div>

      {scanResult && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-xl max-h-[80vh] flex flex-col rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-semibold">Workspace Security Scan</h3>
                <p className="text-xs text-[var(--rq-on-surface-variant)]">
                  {scanResult.scannedFiles} file(s) scanned · {scanResult.summary.high} high · {scanResult.summary.medium} medium · {scanResult.summary.low} low
                </p>
              </div>
              <button
                type="button"
                onClick={() => setScanResult(null)}
                className="min-h-[34px] px-3 rounded-xl border border-[var(--rq-outline-variant)] text-xs"
              >
                Close
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-2">
              {scanResult.findings.length === 0 ? (
                <div className="rounded-xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] p-4 text-xs text-[var(--rq-success)]">
                  No static security issues found in the scanned workspace files.
                </div>
              ) : (
                scanResult.findings.map((f, i) => (
                  <div
                    key={`${f.file}:${f.line}:${i}`}
                    className="rounded-xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] p-3 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono">
                      <span className="truncate font-medium">
                        {f.file}:{f.line}
                      </span>
                      <span
                        className="uppercase text-[11px] shrink-0"
                        style={{
                          color:
                            f.severity === 'high'
                              ? 'var(--rq-error)'
                              : f.severity === 'medium'
                                ? 'var(--rq-warning)'
                                : 'var(--rq-on-surface-variant)',
                        }}
                      >
                        {f.severity}
                      </span>
                    </div>
                    <p className="text-[var(--rq-on-surface-variant)]">{f.message}</p>
                    <pre className="text-[11px] font-mono bg-[var(--rq-bg)] rounded-lg px-2 py-1 overflow-x-auto">
                      {f.excerpt}
                    </pre>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {newFileOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={createNewFile}
            className="w-full max-w-sm rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3"
          >
            <h3 className="font-display text-base font-semibold">Create Workspace File</h3>
            <input
              required
              value={newFileName}
              onChange={(e) => setNewFileName(e.target.value)}
              placeholder="filename.md"
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm font-mono"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewFileOpen(false)}
                className="min-h-[36px] px-3 rounded-xl border border-[var(--rq-outline-variant)] text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[36px] px-3 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium"
              >
                Create
              </button>
            </div>
          </form>
        </div>
      )}

      {newFolderOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={createNewFolder}
            className="w-full max-w-sm rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-3"
          >
            <h3 className="font-display text-base font-semibold">Create Folder</h3>
            <input
              required
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="folder-name"
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm font-mono"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewFolderOpen(false)}
                className="min-h-[36px] px-3 rounded-xl border border-[var(--rq-outline-variant)] text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[36px] px-3 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium"
              >
                Create
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
