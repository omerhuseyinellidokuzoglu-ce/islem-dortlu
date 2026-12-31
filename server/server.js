'use strict';

const path = require('path');
const crypto = require('crypto');
const { WebSocketServer, WebSocket } = require('ws');

const { createStaticServer } = require('./http.js');
const { createRoomManager } = require('./rooms.js');

const ROOT_DIR = path.resolve(__dirname, '..');
const IS_CLOUD = Boolean(
  process.env.RENDER ||
  process.env.FLY_APP_NAME ||
  process.env.RAILWAY_ENVIRONMENT ||
  process.env.NODE_ENV === 'production'
);
const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || 8765;
const HOST = process.env.HOST || (IS_CLOUD ? '0.0.0.0' : '127.0.0.1');
const MAX_SOCKETS_GLOBAL = Number(process.env.MAX_SOCKETS_GLOBAL) || 5000;
const MAX_SOCKETS_PER_IP = Number(process.env.MAX_SOCKETS_PER_IP) || 20;
const AUTH_TIMEOUT_MS = Number(process.env.AUTH_TIMEOUT_MS) || 8000;

if (IS_PROD && !process.env.TOKEN_SECRET) {
  console.warn('[WARN] TOKEN_SECRET not set in production — sessions/penalties will reset on restart.');
}

const manager = createRoomManager({
  reconnectGraceMs: Number(process.env.RECONNECT_GRACE_MS) || 45000,
  botDelayMs: Number(process.env.BOT_DELAY_MS) || 780,
  roomIdleCleanupMs: Number(process.env.ROOM_IDLE_CLEANUP_MS) || 10 * 60 * 1000,
  tokenSecret: process.env.TOKEN_SECRET || crypto.randomBytes(32).toString('hex'),
  maxRooms: Number(process.env.MAX_ROOMS) || 2000,
  maxRoomsPerIp: Number(process.env.MAX_ROOMS_PER_IP) || 6,
  publicFillBotsWaitMs: process.env.PUBLIC_FILL_BOTS_WAIT_MS !== undefined
    ? Number(process.env.PUBLIC_FILL_BOTS_WAIT_MS)
    : 15000,
  trustProxy: process.env.TRUST_PROXY === '1' ||
    process.env.TRUST_PROXY === 'true' ||
    Boolean(process.env.RENDER || process.env.FLY_APP_NAME || process.env.RAILWAY_ENVIRONMENT),
  allowedOrigins: process.env.ALLOWED_ORIGINS
    ? new Set(process.env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean))
    : null
});

const server = createStaticServer(ROOT_DIR, {
  publicWsOrigin: process.env.PUBLIC_WS_ORIGIN || '',
  isProduction: IS_PROD
});
const ipSocketCounts = new Map();

const wss = new WebSocketServer({
  server,
  maxPayload: 16 * 1024,
  verifyClient: (info, cb) => {
    const allowed = manager.isAllowedOrigin(info.origin, info.req && info.req.headers && info.req.headers.host);
    if (!allowed) return cb(false, 403, 'Forbidden Origin');
    return cb(true);
  }
});

wss.on('connection', (ws, req) => {
  const ip = manager.getClientIp(req);
  const ipCount = ipSocketCounts.get(ip) || 0;
  if (wss.clients.size > MAX_SOCKETS_GLOBAL || ipCount >= MAX_SOCKETS_PER_IP) {
    try { ws.close(1013, 'server_busy'); } catch (e) {}
    return;
  }
  ipSocketCounts.set(ip, ipCount + 1);

  ws._isAlive = true;
  const session = {
    ip,
    playerToken: null,
    name: 'Misafir',
    msgTimes: [],
    lastPingTs: 0,
    authTimer: setTimeout(() => {
      if (!session.playerToken && ws.readyState === WebSocket.OPEN) {
        try { ws.close(4001, 'auth_timeout'); } catch (e) {}
      }
    }, AUTH_TIMEOUT_MS)
  };

  ws.on('pong', () => { ws._isAlive = true; });

  ws.on('message', (data) => {
    let msg;
    try {
      msg = JSON.parse(data.toString('utf8'));
    } catch (e) {
      return manager.sendError(ws, 'invalid_json', 'JSON çözümlenemedi.');
    }
    try {
      manager.handleMessage(ws, session, msg);
    } catch (err) {
      console.error('WS handler error:', err);
      manager.sendError(ws, 'server_error', 'Sunucu hatası oluştu.');
    }
  });

  ws.on('close', () => {
    if (session.authTimer) {
      clearTimeout(session.authTimer);
      session.authTimer = null;
    }
    const cur = ipSocketCounts.get(ip) || 1;
    if (cur <= 1) ipSocketCounts.delete(ip);
    else ipSocketCounts.set(ip, cur - 1);
    if (session.playerToken) manager.handleDisconnect(session.playerToken, ws);
  });

  ws.on('error', () => {});
});

const serverTimerLoop = setInterval(() => manager.tickTimedRooms(), 1000);

const heartbeatTimer = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (ws._isAlive === false) {
      try { ws.terminate(); } catch (e) {}
      return;
    }
    ws._isAlive = false;
    try { ws.ping(); } catch (e) {}
  });
}, 25000);

const gcTimer = setInterval(() => manager.gcTick(), 60000);

server.listen(PORT, HOST, () => {
  console.log(`İşlem Dörtlüsü server listening on http://${HOST}:${PORT}/`);
});

function shutdown() {
  clearInterval(serverTimerLoop);
  clearInterval(heartbeatTimer);
  clearInterval(gcTimer);
  manager.clearAllTimers();
  wss.close(() => server.close(() => process.exit(0)));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
