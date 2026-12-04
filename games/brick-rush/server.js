// games/brick-rush/server.js
// Bridge server for Brick Rush (same pattern as games/snake):
//   - UDP :9101  → receives backend packets (inputs, player_join, player_leave)
//   - SSE /events → forwards every UDP packet to the browser game
//   - POST /end-session → proxies player elimination to the backend
//   - GET  /queue-state → proxies the totem queue view (rotation + HUD)
//   - HTTP :9100 → serves the static game files
// Zero dependencies — plain Node.

import http from 'http';
import dgram from 'dgram';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { serveStatic } from '../shared/static.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env manually — standalone game, no dotenv.
try {
  const envFile = fs.readFileSync(path.join(__dirname, '.env'), 'utf-8');
  for (const line of envFile.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) process.env[key] = value;
  }
} catch {
  console.warn('[BOOT] No .env file found — relying on shell environment variables');
}

// Ports are overridable for tests / a second cabinet on the same machine.
const HTTP_PORT   = Number(process.env.BRIDGE_HTTP_PORT) || 9100;
const UDP_PORT    = Number(process.env.BRIDGE_UDP_PORT) || 9101;
const BACKEND_URL = process.env.BACKEND_URL || '';
// Totem key from the dashboard (Editar → Chave do jogo). Sent as X-Totem-Key on
// every backend call; required for totems created after keys were introduced.
const TOTEM_KEY   = process.env.TOTEM_KEY || '';
const keyHeader   = TOTEM_KEY ? { 'X-Totem-Key': TOTEM_KEY } : {};

// Static identity of this totem — set in .env, or learned from player_join packets.
let currentTotemId = process.env.TOTEM_ID || null;

console.log(`[BOOT] BACKEND_URL  : ${BACKEND_URL || '(none)'}`);
console.log(`[BOOT] TOTEM_ID     : ${currentTotemId || '(will be learned via UDP)'}`);

// ── SSE Clients ─────────────────────────────────────────────────────────────
let sseClients = [];

function broadcast(payload) {
  const msg = `data: ${typeof payload === 'string' ? payload : JSON.stringify(payload)}\n\n`;
  sseClients.forEach(client => { try { client.write(msg); } catch {} });
}

// ── HTTP Server ──────────────────────────────────────────────────────────────
const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');

  // SSE endpoint — the game browser subscribes here to receive UDP events
  if (req.url === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection':   'keep-alive',
    });
    res.write('data: {"type":"connected"}\n\n');
    if (currentTotemId) {
      res.write(`data: ${JSON.stringify({ type: 'init', totemId: currentTotemId })}\n\n`);
    }
    sseClients.push(res);
    req.on('close', () => { sseClients = sseClients.filter(c => c !== res); });
    return;
  }

  // Proxy: eliminates one player's session (match rotation / death rules)
  if (req.method === 'POST' && req.url === '/end-session') {
    if (!BACKEND_URL || !currentTotemId) {
      console.warn('[HTTP] /end-session called but no totemId registered');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, reason: 'no totemId registered' }));
      return;
    }

    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      let playerId = null;
      let score = null;
      try {
        const msg = JSON.parse(body || '{}');
        playerId = msg.pid ?? null;
        // points for the ranking (optional, forwarded as-is)
        if (Number.isFinite(msg.score) && msg.score >= 0) score = msg.score;
      } catch {}

      console.log(`[HTTP] Eliminating player — totem: ${currentTotemId}, player: ${playerId || '(unknown)'}`);
      fetch(`${BACKEND_URL}/api/totems/${currentTotemId}/end-session`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json', ...keyHeader },
        body:    JSON.stringify(score === null ? { playerId } : { playerId, score }),
      })
        .then(r => r.json())
        .then(json => {
          console.log('[HTTP] end-session response:', json);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(json));
        })
        .catch(err => {
          console.error('[HTTP] end-session proxy failed:', err.message);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false }));
        });
    });
    return;
  }

  // Game config from .env (rounds, timers) — consumed by match.js at boot
  if (req.method === 'GET' && req.url === '/config') {
    const num = (v, def) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : def }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      rounds:      num(process.env.GAME_ROUNDS, 3),
      roundMs:     num(process.env.ROUND_TIME_S, 90) * 1000,
      graceMs:     num(process.env.GRACE_TIME_S, 10) * 1000,
      lobbyWaitMs: num(process.env.LOBBY_WAIT_S, 30) * 1000,
    }));
    return;
  }

  // Proxy: totem queue/sessions view (rotation K and HUD queue size)
  // Proxy: best scores of this totem today (lobby/side board). Same shape as
  // the embed's /ranking: [{ position, name, score }].
  if (req.method === 'GET' && req.url === '/ranking') {
    if (!BACKEND_URL || !currentTotemId) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('[]');
      return;
    }
    fetch(`${BACKEND_URL}/api/totems/${currentTotemId}/ranking?range=24h&limit=10`, { headers: keyHeader })
      .then(r => (r.ok ? r.json() : []))
      .then(rows => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify((Array.isArray(rows) ? rows : []).map(r => ({ position: r.position, name: r.nickname ?? 'Jogador', score: r.score }))));
      })
      .catch(() => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('[]'); });
    return;
  }

  if (req.method === 'GET' && req.url === '/queue-state') {
    if (!BACKEND_URL || !currentTotemId) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ sessions: [], queue: [], maxPlayers: 0 }));
      return;
    }
    fetch(`${BACKEND_URL}/api/totems/${currentTotemId}/queue`, { headers: keyHeader })
      .then(r => r.json())
      .then(json => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(json));
      })
      .catch(() => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ sessions: [], queue: [], maxPlayers: 0 }));
      });
    return;
  }

  // Proxy: som no celular do jogador (o backend repassa o cue ao WebSocket dele).
  // Falha nunca atrapalha o jogo: responde 200 mesmo sem backend.
  if (req.method === 'POST' && req.url === '/cue') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const done = (ok) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok })); };
      if (!BACKEND_URL || !currentTotemId) return done(false);
      let msg = {};
      try { msg = JSON.parse(body || '{}'); } catch {}
      fetch(`${BACKEND_URL}/api/totems/${currentTotemId}/cue`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json', ...keyHeader },
        body:    JSON.stringify(msg.pid ? { cue: msg.cue, playerId: msg.pid } : { cue: msg.cue }),
      }).then(r => done(r.ok)).catch(() => done(false));
    });
    return;
  }

  // QR permanente do totem, para o cartão sobre o jogo (a ponte não conhece o PUBLIC_URL: o backend gera a imagem).
  if (req.method === 'GET' && req.url.split('?')[0] === '/qr') {
    if (!BACKEND_URL || !currentTotemId) { res.writeHead(404); res.end(); return; }
    fetch(`${BACKEND_URL}/api/totems/${currentTotemId}/qr`)
      .then(async r => {
        if (!r.ok) throw new Error(String(r.status));
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
        res.end(Buffer.from(await r.arrayBuffer()));
      })
      .catch(() => { res.writeHead(502); res.end(); });
    return;
  }

  // Static files: only inside public/ (+ the repo's brand fonts/marks).
  serveStatic(req, res, path.join(__dirname, 'public'));
});

server.listen(HTTP_PORT, () => {
  console.log(`[HTTP] Listening on http://localhost:${HTTP_PORT}`);
});

// ── UDP Server ───────────────────────────────────────────────────────────────
const udpServer = dgram.createSocket('udp4');

udpServer.on('error', (err) => {
  console.error(`[UDP] Error:\n${err.stack}`);
  udpServer.close();
});

udpServer.on('message', (msg) => {
  try {
    const payload = msg.toString('utf8');
    const data = JSON.parse(payload);

    // Learn totemId from player_join packets
    if (data.type === 'player_join') {
      if (data.tid && process.env.TOTEM_ID && data.tid !== currentTotemId) {
        // TOTEM_ID do .env manda: um pacote UDP não pode redirecionar a ponte para outro totem.
        console.warn(`[UDP] totemId ignorado (${data.tid}); este jogo é do totem ${currentTotemId}`);
      } else if (data.tid) {
        if (currentTotemId && currentTotemId !== data.tid) {
          console.warn(`[UDP] totemId changed: ${currentTotemId} → ${data.tid}`);
        }
        currentTotemId = data.tid;
        console.log(`[UDP] Player join — totem: ${data.tid} | session: ${data.sid} | player: ${data.pid}`);
      }
    }

    broadcast(payload);
  } catch (e) {
    console.error('[UDP] Parse error:', e.message);
  }
});

udpServer.on('listening', () => {
  const { port } = udpServer.address();
  console.log(`[UDP] Listening on port ${port}`);
});

udpServer.bind(UDP_PORT);
