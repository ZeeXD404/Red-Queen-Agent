import React, { useCallback, useEffect, useState } from 'react';
import { Globe, Monitor, RefreshCw, Smartphone } from 'lucide-react';
import { gateway } from '../services/gatewayClient';

interface PreviewPage {
  path: string;
  previewUrl: string;
  size: number;
  modifiedAt: number;
}

interface WorkspacePreviewPanelProps {
  initialPath?: string | null;
  reloadKey?: number;
}

export const WorkspacePreviewPanel: React.FC<WorkspacePreviewPanelProps> = ({
  initialPath,
  reloadKey = 0,
}) => {
  const [pages, setPages] = useState<PreviewPage[]>([]);
  const [selectedUrl, setSelectedUrl] = useState<string>('');
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [nonce, setNonce] = useState(0);
  const [loading, setLoading] = useState(true);

  const loadPages = useCallback(async () => {
    setLoading(true);
    try {
      const res = await gateway.rest<{ pages: PreviewPage[] }>('/api/preview/list');
      setPages(res.pages ?? []);
      if (initialPath) {
        const match = res.pages?.find((p) => p.path === initialPath || p.previewUrl === initialPath);
        if (match) {
          setSelectedUrl(match.previewUrl);
          return;
        }
      }
      setSelectedUrl((prev) => {
        if (prev && res.pages?.some((p) => p.previewUrl === prev)) return prev;
        return res.pages?.[0]?.previewUrl ?? '';
      });
    } catch {
      setPages([]);
    } finally {
      setLoading(false);
    }
  }, [initialPath]);

  useEffect(() => {
    loadPages();
  }, [loadPages, reloadKey]);

  const frameSrc = selectedUrl ? `${selectedUrl}?v=${nonce}_${reloadKey}` : '';

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[var(--rq-bg)]">
      <div className="shrink-0 px-3 py-2 border-b border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] flex items-center gap-2">
        <select
          value={selectedUrl}
          onChange={(e) => setSelectedUrl(e.target.value)}
          aria-label="Select HTML page to preview"
          className="flex-1 min-w-0 bg-[var(--rq-bg)] border border-[var(--rq-outline-variant)] rounded-lg px-2.5 py-1.5 text-xs font-mono outline-none focus:border-[var(--rq-primary)]"
        >
          {pages.length === 0 ? (
            <option value="">No HTML pages yet</option>
          ) : (
            pages.map((p) => (
              <option key={p.previewUrl} value={p.previewUrl}>
                {p.path}
              </option>
            ))
          )}
        </select>

        <div className="inline-flex rounded-lg border border-[var(--rq-outline-variant)] bg-[var(--rq-bg)] p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setViewport('desktop')}
            aria-label="Desktop preview width"
            title="Desktop"
            className={`p-1.5 rounded-md ${
              viewport === 'desktop'
                ? 'bg-[var(--rq-primary-container)] text-[var(--rq-on-primary-container)]'
                : 'text-[var(--rq-on-surface-variant)]'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setViewport('mobile')}
            aria-label="Mobile preview width"
            title="Mobile (390px)"
            className={`p-1.5 rounded-md ${
              viewport === 'mobile'
                ? 'bg-[var(--rq-primary-container)] text-[var(--rq-on-primary-container)]'
                : 'text-[var(--rq-on-surface-variant)]'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            loadPages();
            setNonce((n) => n + 1);
          }}
          aria-label="Refresh preview"
          title="Refresh preview"
          className="min-h-[32px] min-w-[32px] rounded-lg border border-[var(--rq-outline-variant)] bg-[var(--rq-bg)] flex items-center justify-center text-[var(--rq-on-surface-variant)] hover:text-[var(--rq-on-surface)] shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-3 flex justify-center bg-[var(--rq-surface-low)]/50">
        {!selectedUrl ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10 space-y-2 text-[var(--rq-on-surface-variant)]">
            <Globe className="w-6 h-6 text-[var(--rq-primary)] opacity-80" />
            <div className="text-xs font-medium text-[var(--rq-on-surface)]">
              Website Preview ready
            </div>
            <p className="text-[11px] max-w-[260px] leading-relaxed">
              Ask Red Queen to create an HTML website in the workspace and it will render safely here.
            </p>
          </div>
        ) : (
          <div
            className={`h-full min-h-[360px] rounded-xl overflow-hidden border border-[var(--rq-outline-variant)] bg-white transition-all ${
              viewport === 'mobile' ? 'w-[390px] max-w-full' : 'w-full'
            }`}
          >
            <iframe
              key={frameSrc}
              src={frameSrc}
              title="Workspace website preview"
              sandbox="allow-scripts allow-forms allow-modals"
              className="w-full h-full border-0 bg-white"
            />
          </div>
        )}
      </div>
    </div>
  );
};
