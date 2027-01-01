import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { startCronDaemon } from './server/cronDaemon';
import { registerGatewayRestRoutes } from './server/gatewayRest';
import { attachWebSocketGateway } from './server/gatewayWs';
import { createLiveCallWebSocketServer } from './server/liveCallBridge';
import { createPtyWebSocketServer } from './server/ptyBridge';
import { isAllowedWsOrigin } from './server/wsOrigin';

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  app.use(express.json({ limit: '10mb' }));

  const server = http.createServer(app);
  const wsHandle = attachWebSocketGateway();
  const ptyWss = createPtyWebSocketServer(wsHandle.broadcastEvent);
  const callWss = createLiveCallWebSocketServer();

  server.on('upgrade', (req, socket, head) => {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;
    if (pathname === '/ws' || pathname === '/ws/pty' || pathname === '/ws/call') {
      if (
        !isAllowedWsOrigin(
          req.headers.origin,
          req.headers.host,
          req.headers['x-forwarded-host'],
          process.env,
        )
      ) {
        console.warn(
          `[ws] Rejected cross-origin upgrade on ${pathname}: origin=${req.headers.origin ?? 'none'} host=${req.headers.host ?? 'none'}`,
        );
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
    }
    if (pathname === '/ws') {
      wsHandle.handleUpgrade(req, socket, head);
    } else if (pathname === '/ws/pty') {
      ptyWss.handleUpgrade(req, socket, head, (ws) => {
        ptyWss.emit('connection', ws, req);
      });
    } else if (pathname === '/ws/call') {
      callWss.handleUpgrade(req, socket, head, (ws) => {
        callWss.emit('connection', ws, req);
      });
    } else {
      socket.destroy();
    }
  });

  registerGatewayRestRoutes(
    app,
    wsHandle.broadcastEvent,
    wsHandle.getClientCount,
  );
  startCronDaemon(wsHandle.broadcastEvent);

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Red Queen Agent server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Red Queen Agent server:', err);
  process.exit(1);
});
