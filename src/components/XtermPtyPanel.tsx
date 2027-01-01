import React, { useEffect, useRef, useState } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import { Square, CornerDownLeft } from 'lucide-react';

interface XtermPtyPanelProps {
  ptyToken: string;
  onExit: (code: number) => void;
  onError: (msg: string) => void;
}

export const XtermPtyPanel: React.FC<XtermPtyPanelProps> = ({ ptyToken, onExit, onError }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const onExitRef = useRef(onExit);
  const onErrorRef = useRef(onError);
  const [statusText, setStatusText] = useState<'connecting' | 'connected' | 'closed'>('connecting');

  useEffect(() => {
    onExitRef.current = onExit;
    onErrorRef.current = onError;
  }, [onExit, onError]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const cs = getComputedStyle(document.documentElement);
    const bg = cs.getPropertyValue('--rq-bg').trim() || '#0F1416';
    const fg = cs.getPropertyValue('--rq-on-surface').trim() || '#DEE3E5';
    const primary = cs.getPropertyValue('--rq-primary').trim() || '#FFB4AB';

    const term = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
      scrollback: 2500,
      theme: {
        background: bg,
        foreground: fg,
        cursor: primary,
        selectionBackground: 'rgba(153, 0, 0, 0.35)',
      },
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(el);
    fitAddon.fit();
    term.focus();

    termRef.current = term;
    fitRef.current = fitAddon;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/pty?token=${encodeURIComponent(ptyToken)}&cols=${term.cols}&rows=${term.rows}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      setStatusText('connected');
      fitAddon.fit();
      ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as {
          type?: string;
          data?: string;
          code?: number;
          message?: string;
        };
        if (msg.type === 'output' && msg.data) {
          term.write(msg.data);
        } else if (msg.type === 'exit') {
          setStatusText('closed');
          onExitRef.current(msg.code ?? 0);
        } else if (msg.type === 'error' && msg.message) {
          onErrorRef.current(msg.message);
        }
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onerror = () => {
      setStatusText('closed');
      onErrorRef.current('PTY WebSocket connection error');
    };

    ws.onclose = () => {
      setStatusText('closed');
    };

    const dataDisposable = term.onData((data) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'input', data }));
      }
    });

    const resizeObserver = new ResizeObserver(() => {
      try {
        fitAddon.fit();
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));
        }
      } catch {
        // Ignore resize error during unmount
      }
    });
    resizeObserver.observe(el);

    return () => {
      resizeObserver.disconnect();
      dataDisposable.dispose();
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'terminate' }));
        ws.close();
      }
      term.dispose();
      wsRef.current = null;
      termRef.current = null;
      fitRef.current = null;
    };
  }, [ptyToken]);

  const sendRaw = (seq: string) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'input', data: seq }));
      termRef.current?.focus();
    }
  };

  const handleTerminate = () => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'terminate' }));
      ws.close();
    }
    setStatusText('closed');
    onExitRef.current(0);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[var(--rq-bg)]">
      {/* Live PTY Toolbar */}
      <div className="shrink-0 px-3 py-2 border-b border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => sendRaw('\x03')}
            className="min-h-[36px] px-2.5 rounded-lg border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] hover:bg-[var(--rq-surface-high)] text-xs font-mono"
          >
            Ctrl+C
          </button>
          <button
            type="button"
            onClick={() => sendRaw('\x0c')}
            className="min-h-[36px] px-2.5 rounded-lg border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] hover:bg-[var(--rq-surface-high)] text-xs font-mono"
          >
            Ctrl+L
          </button>
          <button
            type="button"
            onClick={() => sendRaw('\t')}
            className="min-h-[36px] px-2.5 rounded-lg border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] hover:bg-[var(--rq-surface-high)] text-xs font-mono"
          >
            Tab
          </button>
          <button
            type="button"
            onClick={() => sendRaw('\r')}
            className="min-h-[36px] px-2.5 rounded-lg border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] hover:bg-[var(--rq-surface-high)] text-xs font-mono flex items-center gap-1"
          >
            <CornerDownLeft className="w-3 h-3" />
            <span>Enter</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span
            className="font-mono text-[11px]"
            style={{ color: statusText === 'connected' ? 'var(--rq-success)' : 'var(--rq-warning)' }}
          >
            {statusText === 'connected' ? 'PTY Active (bash)' : statusText === 'connecting' ? 'Connecting PTY…' : 'Session Closed'}
          </span>
          <button
            type="button"
            onClick={handleTerminate}
            className="min-h-[36px] px-3 rounded-lg border border-[var(--rq-error)] text-[var(--rq-error)] hover:bg-[var(--rq-surface-high)] text-xs font-medium flex items-center gap-1.5"
          >
            <Square className="w-3 h-3 fill-current" />
            <span>Terminate Shell</span>
          </button>
        </div>
      </div>

      {/* xterm.js Canvas */}
      <div
        ref={containerRef}
        data-testid="xterm-pty-container"
        className="flex-1 min-h-0 p-2 overflow-hidden"
        onClick={() => termRef.current?.focus()}
      />
    </div>
  );
};
