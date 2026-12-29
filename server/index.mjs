import http from 'http';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT || 3001);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
};

/**
 * Single-port HTTP + WebSocket Server.
 * - Serves built static files from `dist/` (for LAN & Online Tunnel hosting via 1 port!)
 * - Handles WebSocket connections on `/ws` (and root `/` for backwards compatibility)
 */
const httpServer = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }

  if (!fs.existsSync(DIST_DIR)) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(
      'CHONKAN WebSocket Server is running.\nRun "npm run build" to also serve the web app from this port.'
    );
    return;
  }

  const safePath = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(DIST_DIR, safePath === '/' ? 'index.html' : safePath);

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // SPA fallback
    filePath = path.join(DIST_DIR, 'index.html');
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': contentType });
  fs.createReadStream(filePath).pipe(res);
});

const wss = new WebSocketServer({ server: httpServer });

// Keep-alive ping every 25s so Cloudflare Tunnel / mobile Wi-Fi never drops idle sockets
setInterval(() => {
  wss.clients.forEach((client) => {
    if (client.readyState === 1) {
      client.ping();
    }
  });
}, 25000);

/** Map<pairCode, { host: WebSocket | null, phone: WebSocket | null }> */
const phonePairs = new Map();

/** Map<roomCode, { code, game, status, players: Map<playerId, { id, name, score, finished, isHost, ws }> }> */
const rooms = new Map();

function randomCode(digits = 4) {
  const min = Math.pow(10, digits - 1);
  const max = Math.pow(10, digits) - 1;
  return String(Math.floor(min + Math.random() * (max - min + 1)));
}

function sendJson(ws, payload) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoom(room) {
  const snapshot = {
    type: 'room_state',
    room: {
      code: room.code,
      game: room.game,
      status: room.status,
      players: Array.from(room.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        score: p.score,
        finished: p.finished,
        isHost: p.isHost,
      })),
    },
  };
  for (const p of room.players.values()) {
    sendJson(p.ws, snapshot);
  }
}

wss.on('connection', (ws) => {
  const clientId = `p-${Math.random().toString(36).slice(2, 9)}`;
  let joinedRoomCode = null;
  let pairCode = null;
  let pairRole = null;

  sendJson(ws, { type: 'welcome', clientId });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }

    // ===== Phone-as-Camera / Gyro Pairing =====
    if (msg.type === 'pair_host') {
      const code = msg.code || randomCode(4);
      pairCode = code;
      pairRole = 'host';
      const entry = phonePairs.get(code) || { host: null, phone: null };
      entry.host = ws;
      phonePairs.set(code, entry);
      sendJson(ws, { type: 'pair_hosted', code, phoneConnected: Boolean(entry.phone) });
      return;
    }

    if (msg.type === 'pair_phone') {
      const code = String(msg.code || '').trim();
      const entry = phonePairs.get(code);
      if (!entry || !entry.host) {
        sendJson(ws, { type: 'pair_error', message: 'ไม่พบรหัสจับคู่นี้บนหน้าจอคอม' });
        return;
      }
      pairCode = code;
      pairRole = 'phone';
      entry.phone = ws;
      sendJson(ws, { type: 'pair_connected', code });
      sendJson(entry.host, { type: 'phone_connected', code });
      return;
    }

    if (msg.type === 'hand_frame' && pairCode && pairRole === 'phone') {
      const entry = phonePairs.get(pairCode);
      if (entry && entry.host) {
        sendJson(entry.host, { type: 'hand_frame', frame: msg.frame });
      }
      return;
    }

    // ===== Multiplayer Rooms (6-digit code) =====
    if (msg.type === 'room_check') {
      const code = String(msg.code || '').trim();
      const room = rooms.get(code);
      sendJson(ws, {
        type: 'room_check_result',
        code,
        exists: Boolean(room),
        playerCount: room ? room.players.size : 0,
      });
      return;
    }

    if (msg.type === 'room_create') {
      let code = String(msg.code || '').trim();
      if (!/^\d{6}$/.test(code) || rooms.has(code)) {
        code = randomCode(6);
        while (rooms.has(code)) code = randomCode(6);
      }
      const room = {
        code,
        game: msg.game || 'darts-classic',
        status: 'lobby',
        players: new Map(),
      };
      room.players.set(clientId, {
        id: clientId,
        name: String(msg.name || 'Host').slice(0, 20),
        score: 0,
        finished: false,
        isHost: true,
        ws,
      });
      rooms.set(code, room);
      joinedRoomCode = code;
      broadcastRoom(room);
      return;
    }

    if (msg.type === 'room_join') {
      const code = String(msg.code || '').trim();
      const room = rooms.get(code);
      if (!room) {
        sendJson(ws, { type: 'room_error', message: `ไม่พบห้องหมายเลข ${code}` });
        return;
      }
      room.players.set(clientId, {
        id: clientId,
        name: String(msg.name || 'Player').slice(0, 20),
        score: 0,
        finished: false,
        isHost: false,
        ws,
      });
      joinedRoomCode = code;
      broadcastRoom(room);
      return;
    }

    if (msg.type === 'room_select_game' && joinedRoomCode) {
      const room = rooms.get(joinedRoomCode);
      if (!room) return;
      const player = room.players.get(clientId);
      if (player && player.isHost) {
        room.game = msg.game;
        broadcastRoom(room);
      }
      return;
    }

    if (msg.type === 'room_start' && joinedRoomCode) {
      const room = rooms.get(joinedRoomCode);
      if (!room) return;
      const player = room.players.get(clientId);
      if (player && player.isHost) {
        room.status = 'playing';
        for (const p of room.players.values()) {
          p.score = 0;
          p.finished = false;
        }
        broadcastRoom(room);
      }
      return;
    }

    if (msg.type === 'room_score' && joinedRoomCode) {
      const room = rooms.get(joinedRoomCode);
      if (!room) return;
      const player = room.players.get(clientId);
      if (player) {
        player.score = Number(msg.score || 0);
        player.finished = Boolean(msg.finished);
        const allFinished = Array.from(room.players.values()).every((p) => p.finished);
        if (allFinished) room.status = 'finished';
        broadcastRoom(room);
      }
      return;
    }

    if (msg.type === 'room_rematch' && joinedRoomCode) {
      const room = rooms.get(joinedRoomCode);
      if (!room) return;
      room.status = 'lobby';
      for (const p of room.players.values()) {
        p.score = 0;
        p.finished = false;
      }
      broadcastRoom(room);
      return;
    }

    if (msg.type === 'room_leave' && joinedRoomCode) {
      leaveRoom();
    }
  });

  function leaveRoom() {
    if (!joinedRoomCode) return;
    const room = rooms.get(joinedRoomCode);
    joinedRoomCode = null;
    if (!room) return;
    room.players.delete(clientId);
    if (room.players.size === 0) {
      rooms.delete(room.code);
    } else {
      const hasHost = Array.from(room.players.values()).some((p) => p.isHost);
      if (!hasHost) {
        const first = room.players.values().next().value;
        if (first) first.isHost = true;
      }
      broadcastRoom(room);
    }
  }

  ws.on('close', () => {
    leaveRoom();
    if (pairCode) {
      const entry = phonePairs.get(pairCode);
      if (entry) {
        if (pairRole === 'phone') {
          entry.phone = null;
          sendJson(entry.host, { type: 'phone_disconnected' });
        } else if (pairRole === 'host') {
          phonePairs.delete(pairCode);
        }
      }
    }
  });
});

httpServer.listen(PORT, '0.0.0.0', () => {
  const nets = os.networkInterfaces();
  const lanIps = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        lanIps.push(net.address);
      }
    }
  }

  console.log(`CHONKAN Server running on http://localhost:${PORT} (WebSocket: /ws)`);
  if (lanIps.length > 0) {
    console.log('LAN URLs (same Wi-Fi):');
    lanIps.forEach((ip) => console.log(`  http://${ip}:${PORT}`));
  }
});
