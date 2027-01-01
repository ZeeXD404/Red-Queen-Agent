import fs from 'fs';
import type { IncomingMessage } from 'http';
import path from 'path';
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import { WebSocketServer, WebSocket } from 'ws';
import { buildScrubbedEnv, resolveConfinedPath } from '../src/core/sandboxPolicy';
import { getAllSecretValuesForRedaction } from './secretsStore';
import { store, WORKSPACE_DIR } from './store';
import { ensureUserToolchain } from './userToolchain';

const PYTHON_PTY_DRIVER = `
import base64, errno, fcntl, json, os, pty, select, signal, struct, sys, termios

cols = int(sys.argv[1]) if len(sys.argv) > 1 else 100
rows = int(sys.argv[2]) if len(sys.argv) > 2 else 28
shell_bin = "/usr/bin/bash" if os.path.exists("/usr/bin/bash") else "/bin/sh"

master_fd, slave_fd = pty.openpty()
fcntl.ioctl(master_fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))

pid = os.fork()
if pid == 0:
    os.close(master_fd)
    os.setsid()
    fcntl.ioctl(slave_fd, termios.TIOCSCTTY, 0)
    os.dup2(slave_fd, 0)
    os.dup2(slave_fd, 1)
    os.dup2(slave_fd, 2)
    if slave_fd > 2:
        os.close(slave_fd)
    args = [shell_bin, "--norc", "--noprofile", "-i"] if "bash" in shell_bin else [shell_bin, "-i"]
    os.execv(shell_bin, args)

os.close(slave_fd)

def cleanup(*_args):
    try:
        os.killpg(pid, signal.SIGTERM)
    except Exception:
        pass
    try:
        os.kill(pid, signal.SIGKILL)
    except Exception:
        pass

signal.signal(signal.SIGTERM, cleanup)
signal.signal(signal.SIGHUP, cleanup)

stdin_fd = sys.stdin.buffer.fileno()
flags = fcntl.fcntl(stdin_fd, fcntl.F_GETFL)
fcntl.fcntl(stdin_fd, fcntl.F_SETFL, flags | os.O_NONBLOCK)
m_flags = fcntl.fcntl(master_fd, fcntl.F_GETFL)
fcntl.fcntl(master_fd, fcntl.F_SETFL, m_flags | os.O_NONBLOCK)

stdin_buf = b""
stdin_closed = False

while True:
    watch_fds = [master_fd] + ([] if stdin_closed else [stdin_fd])
    try:
        rlist, _, _ = select.select(watch_fds, [], [], 0.25)
    except InterruptedError:
        continue

    if master_fd in rlist:
        try:
            data = os.read(master_fd, 8192)
            if not data:
                break
            sys.stdout.write(json.dumps({"op": "out", "b64": base64.b64encode(data).decode("ascii")}) + "\\n")
            sys.stdout.flush()
        except OSError as e:
            if e.errno in (errno.EAGAIN, errno.EWOULDBLOCK):
                pass
            else:
                break

    if not stdin_closed and stdin_fd in rlist:
        try:
            chunk = os.read(stdin_fd, 8192)
            if not chunk:
                stdin_closed = True
                cleanup()
                break
            stdin_buf += chunk
            while b"\\n" in stdin_buf:
                line, stdin_buf = stdin_buf.split(b"\\n", 1)
                if not line.strip():
                    continue
                try:
                    msg = json.loads(line.decode("utf-8"))
                    op = msg.get("op")
                    if op == "input":
                        raw = base64.b64decode(msg.get("b64", ""))
                        os.write(master_fd, raw)
                    elif op == "resize":
                        c = max(20, min(300, int(msg.get("cols", 100))))
                        r = max(5, min(120, int(msg.get("rows", 28))))
                        fcntl.ioctl(master_fd, termios.TIOCSWINSZ, struct.pack("HHHH", r, c, 0, 0))
                        try:
                            os.killpg(pid, signal.SIGWINCH)
                        except Exception:
                            pass
                except Exception:
                    pass
        except OSError as e:
            if e.errno not in (errno.EAGAIN, errno.EWOULDBLOCK):
                break

    wpid, status = os.waitpid(pid, os.WNOHANG)
    if wpid == pid:
        code = os.waitstatus_to_exitcode(status) if hasattr(os, "waitstatus_to_exitcode") else 0
        sys.stdout.write(json.dumps({"op": "exit", "code": code}) + "\\n")
        sys.stdout.flush()
        break

try:
    os.close(master_fd)
except Exception:
    pass
`;

const authorizedPtyTokens = new Map<string, { createdAt: number }>();
const activePtySessions = new Set<ChildProcessWithoutNullStreams>();

export function authorizePtySessionToken(token: string): void {
  // Prune tokens older than 10 minutes
  const cutoff = Date.now() - 10 * 60_000;
  for (const [k, v] of authorizedPtyTokens.entries()) {
    if (v.createdAt < cutoff) authorizedPtyTokens.delete(k);
  }
  authorizedPtyTokens.set(token, { createdAt: Date.now() });
}

export function getActivePtyCount(): number {
  return activePtySessions.size;
}

export function createPtyWebSocketServer(
  broadcastEvent: (method: string, params: Record<string, unknown>) => void,
): WebSocketServer {
  const ptyWss = new WebSocketServer({ noServer: true });

  ptyWss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const reqUrl = new URL(req.url || '/ws/pty', 'http://localhost');
    const token = reqUrl.searchParams.get('token') ?? '';
    const cols = Number(reqUrl.searchParams.get('cols') ?? 100) || 100;
    const rows = Number(reqUrl.searchParams.get('rows') ?? 28) || 28;

    if (!token || !authorizedPtyTokens.has(token)) {
      ws.send(JSON.stringify({ type: 'error', message: 'PTY session token missing or unapproved. Approve a shell session first.' }));
      ws.close(1008, 'Unauthorized PTY session');
      return;
    }
    // Single-use token consumption
    authorizedPtyTokens.delete(token);

    ensureUserToolchain();
    fs.mkdirSync(WORKSPACE_DIR, { recursive: true });
    fs.mkdirSync(path.join(WORKSPACE_DIR, '.sandbox-tmp'), { recursive: true });

    const s = store.get();
    const cwdCheck = resolveConfinedPath(WORKSPACE_DIR, s.sandboxCwd || '', '.');
    const absCwd = cwdCheck.ok && fs.existsSync(cwdCheck.absPath) ? cwdCheck.absPath : WORKSPACE_DIR;
    const scrubbedEnv = buildScrubbedEnv(WORKSPACE_DIR, absCwd, s.envVars, process.env.PATH);
    scrubbedEnv.PS1 = '\\[\\e[1;31m\\]redqueen\\[\\e[0m\\]:\\[\\e[36m\\]\\w\\[\\e[0m\\]$ ';

    const child = spawn('python3', ['-u', '-c', PYTHON_PTY_DRIVER, String(cols), String(rows)], {
      shell: false,
      cwd: absCwd,
      env: scrubbedEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    activePtySessions.add(child);
    store.appendLog('INFO', 'sandbox.pty', 'Started approved interactive Bash PTY session.');
    broadcastEvent('pty.status', { activeCount: activePtySessions.size });

    let lineBuf = '';
    const redact = (text: string) => {
      let out = text;
      for (const secret of getAllSecretValuesForRedaction()) {
        out = out.split(secret).join('[REDACTED_SECRET]');
      }
      return out;
    };

    child.stdout.on('data', (chunk: Buffer) => {
      lineBuf += chunk.toString('utf8');
      let nlIdx = lineBuf.indexOf('\n');
      while (nlIdx !== -1) {
        const line = lineBuf.slice(0, nlIdx).trim();
        lineBuf = lineBuf.slice(nlIdx + 1);
        if (line) {
          try {
            const parsed = JSON.parse(line) as { op?: string; b64?: string; code?: number };
            if (parsed.op === 'out' && parsed.b64 && ws.readyState === WebSocket.OPEN) {
              const decoded = Buffer.from(parsed.b64, 'base64').toString('utf8');
              ws.send(JSON.stringify({ type: 'output', data: redact(decoded) }));
            } else if (parsed.op === 'exit' && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'exit', code: parsed.code ?? 0 }));
            }
          } catch {
            // Ignore partial/malformed frame
          }
        }
        nlIdx = lineBuf.indexOf('\n');
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'output', data: redact(chunk.toString('utf8')) }));
      }
    });

    child.on('close', (code) => {
      activePtySessions.delete(child);
      broadcastEvent('pty.status', { activeCount: activePtySessions.size });
      store.appendLog('INFO', 'sandbox.pty', `Interactive Bash PTY session closed (exit ${code ?? 0}).`);
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'exit', code: code ?? 0 }));
        ws.close();
      }
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; data?: string; cols?: number; rows?: number };
        if (msg.type === 'input' && typeof msg.data === 'string' && !child.killed && child.stdin.writable) {
          const b64 = Buffer.from(msg.data, 'utf8').toString('base64');
          child.stdin.write(JSON.stringify({ op: 'input', b64 }) + '\n');
        } else if (msg.type === 'resize' && typeof msg.cols === 'number' && typeof msg.rows === 'number' && !child.killed && child.stdin.writable) {
          child.stdin.write(JSON.stringify({ op: 'resize', cols: msg.cols, rows: msg.rows }) + '\n');
        } else if (msg.type === 'terminate') {
          child.kill('SIGTERM');
        }
      } catch {
        // Ignore malformed client message
      }
    });

    let ptyAlive = true;
    ws.on('pong', () => {
      ptyAlive = true;
    });
    const ptyHeartbeat = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) {
        clearInterval(ptyHeartbeat);
        return;
      }
      if (!ptyAlive) {
        clearInterval(ptyHeartbeat);
        ws.terminate();
        return;
      }
      ptyAlive = false;
      try {
        ws.ping();
      } catch {
        clearInterval(ptyHeartbeat);
      }
    }, 25_000);

    ws.on('close', () => {
      clearInterval(ptyHeartbeat);
      if (!child.killed) {
        child.kill('SIGTERM');
      }
    });
  });

  return ptyWss;
}
