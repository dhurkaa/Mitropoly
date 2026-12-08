'use strict';

const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const B = require('./game/board');
const { RoomManager, sanitizeAvatar, sanitizeImage, sanitizeName, EMOTES } = require('./rooms');
const { PlayerStore } = require('./store');
const { limiter } = require('./rateLimit');

const PORT = Number(process.env.PORT) || 3000;
const ROOT = path.join(__dirname, '..');

// ---------- HTTP ----------
const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
  });
  next();
});
// In development the game's own files are never cached, so an edit shows up on reload.
const PROD = process.env.NODE_ENV === 'production';
app.use(express.static(path.join(ROOT, 'public'), { maxAge: PROD ? '1h' : 0 }));
app.use('/vendor/three/addons', express.static(path.join(ROOT, 'node_modules/three/examples/jsm'), { maxAge: '7d' }));
app.use('/vendor/three', express.static(path.join(ROOT, 'node_modules/three/build'), { maxAge: '7d' }));

/** ICE servers for WebRTC voice. Add a TURN server via env for players behind strict NATs. */
function iceServers() {
  if (process.env.ICE_SERVERS) {
    try { return JSON.parse(process.env.ICE_SERVERS); } catch { console.warn('ICE_SERVERS is not valid JSON, using defaults'); }
  }
  const servers = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  if (process.env.TURN_URL) {
    servers.push({ urls: process.env.TURN_URL.split(','), username: process.env.TURN_USERNAME, credential: process.env.TURN_CREDENTIAL });
  }
  return servers;
}

const BOARD = {
  title: B.GAME_TITLE,
  currency: B.CURRENCY,
  spaces: B.SPACES,
  groups: B.GROUPS,
  groupMembers: B.GROUP_MEMBERS,
  stationRent: B.STATION_RENT,
  utilityMult: B.UTILITY_MULT,
  jailFine: B.JAIL_FINE,
};

/**
 * Rule files shared with the browser (dart scoring, Okey hand checks): the same CommonJS file
 * the server runs, wrapped as an ES module. The server and the players can never disagree.
 */
const SHARED = { 'dartsBoard.js': 'game/dartsBoard.js', 'okeyRules.js': 'game/okeyRules.js', 'roomSpots.js': 'game/roomSpots.js' };
const sharedCache = new Map();
app.get('/shared/:file', (req, res) => {
  const rel = SHARED[req.params.file];
  if (!rel) { res.status(404).end(); return; }
  if (!sharedCache.has(rel)) {
    const src = fs.readFileSync(path.join(__dirname, rel), 'utf8');
    sharedCache.set(rel, `const module = { exports: {} };
const exports = module.exports;
${src}
export default module.exports;
`);
  }
  res.type('application/javascript').set('Cache-Control', 'no-cache').send(sharedCache.get(rel));
});

app.get('/api/config', (_req, res) => res.json({ iceServers: iceServers() }));
/** A player's recorded poker voice line (the URL carries ?v=version, so it can be cached). */
app.get('/api/voice/:code/:id/:line', (req, res) => {
  const room = rooms.get(req.params.code);
  const clip = room && room.voiceClip(req.params.id, req.params.line);
  if (!clip) { res.status(404).end(); return; }
  res.set({ 'Content-Type': clip.type, 'Cache-Control': 'private, max-age=86400' });
  res.send(clip.buf);
});
app.get('/health', (_req, res) => res.json({ ok: true }));
/** Ready once the player store is open (Render's health check can point here). */
let ready = false;
app.get('/ready', (_req, res) => res.status(ready ? 200 : 503).json({ ok: ready, lobbies: ready ? rooms.rooms.size : 0 }));
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal error' });
});

const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 512 * 1024, pingInterval: 10000, pingTimeout: 8000 });
const store = new PlayerStore({ databaseUrl: process.env.DATABASE_URL, file: process.env.DATA_FILE });
const rooms = new RoomManager(io, store);

// ---------- Socket helpers ----------
const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const finite = (v, min, max) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : 0);
const allow = limiter();
/** For events with an answer: too fast gets "Slow down" instead of being dropped silently. */
const throttle = (socket, key) => { if (!allow(socket.data, key)) throw new Error('Slow down a moment'); };
const MAX_RTC_CHARS = 16 * 1024; // an SDP offer is a few KB

/** A saved player ID only gets into a lobby with its own key (checked before it enters anything). */
async function admit(payload) {
  const { clientId, secret } = payload || {};
  if (!ID_RE.test(clientId || '') || !ID_RE.test(secret || '')) throw new Error('Invalid client id');
  await rooms.admit(clientId, secret);
}

/** After the wallet loaded: if the key turned out wrong after all (two tabs racing for a new ID), out. */
function expelIfDenied(socket, room, id) {
  const p = room.players.get(id);
  if (!p || !p.walletDenied) return;
  socket.leave(room.channel);
  socket.data.roomCode = null;
  room.remove(id);
  throw new Error('That player ID belongs to someone else');
}

/** Wrap a handler so thrown errors go back through the ack instead of crashing. */
function safe(handler) {
  return async (...args) => {
    const ack = typeof args[args.length - 1] === 'function' ? args.pop() : () => {};
    try {
      const result = await handler(...args);
      ack({ ok: true, ...(result || {}) });
    } catch (err) {
      if (!(err instanceof Error)) console.error(err);
      ack({ ok: false, error: (err && err.message) || 'Something went wrong', ...(err && err.bad ? { bad: err.bad } : {}) });
    }
  };
}

function ctx(socket) {
  const room = socket.data.roomCode && rooms.get(socket.data.roomCode);
  const player = room && room.players.get(socket.data.clientId);
  if (!room || !player) throw new Error('Join a lobby first');
  return { room, player };
}

function enterRoom(socket, room, payload) {
  const { clientId, secret } = payload || {};
  if (!ID_RE.test(clientId || '') || !ID_RE.test(secret || '')) throw new Error('Invalid client id');
  const existing = room.players.get(clientId);
  if (existing && existing.secret !== secret) throw new Error('That player slot belongs to someone else');

  // Switching lobbies: let the old one know this socket has gone.
  if (socket.data.roomCode && socket.data.roomCode !== room.code) detach(socket);
  // The same player connected from another tab: that tab loses the seat.
  if (existing && existing.connected && existing.socketId !== socket.id) {
    const old = io.sockets.sockets.get(existing.socketId);
    if (old) {
      old.leave(room.channel);
      old.data.roomCode = null;
      old.emit('replaced');
    }
  }

  const p = room.addPlayer(payload, socket);
  p.secret = secret;
  socket.data.clientId = clientId;
  socket.data.roomCode = room.code;
  socket.join(room.channel);

  const images = [...room.players.values()].filter((o) => o.image).map((o) => ({ id: o.id, image: o.image, version: o.imageVersion }));
  socket.emit('images', images);
  socket.emit('chatHistory', room.chat);
  if (p.image) socket.to(room.channel).emit('avatarImage', { id: p.id, image: p.image, version: p.imageVersion });
  room.broadcastRoom();
  socket.emit('monopoly', room.monopoly ? room.monopoly.snapshot() : null);
  socket.emit('poker', room.pokerView(clientId));
  socket.emit('darts', room.darts.snapshot());
  socket.emit('okey', room.okey.snapshot(clientId));
  // Current positions of everyone already walking around.
  room.players.forEach((o) => { if (o.transform && o.id !== clientId) socket.emit('move', { id: o.id, ...o.transform }); });

  return { code: room.code, you: clientId, board: BOARD };
}

/** Take a socket out of its lobby as if it had disconnected. */
function detach(socket) {
  const room = socket.data.roomCode && rooms.get(socket.data.roomCode);
  socket.data.roomCode = null;
  if (!room) return;
  socket.leave(room.channel);
  const p = room.players.get(socket.data.clientId);
  if (p && p.socketId === socket.id) room.disconnect(p.id);
}

// ---------- Socket events ----------
io.on('connection', (socket) => {
  socket.on('create', safe(async (payload = {}) => {
    throttle(socket, 'lobby');
    await admit(payload);
    const room = rooms.create(payload.settings);
    let res;
    try {
      res = enterRoom(socket, room, payload);
    } catch (err) {
      rooms.rooms.delete(room.code); // don't leave an empty lobby behind
      throw err;
    }
    await room.loadWallet(res.you);
    try { expelIfDenied(socket, room, res.you); } catch (err) { if (room.isEmpty()) rooms.rooms.delete(room.code); throw err; }
    return res;
  }));

  socket.on('join', safe(async (payload) => {
    const room = rooms.get(payload && payload.code);
    if (!room) throw new Error('No lobby with that code');
    throttle(socket, 'lobby');
    await admit(payload);
    const res = enterRoom(socket, room, payload);
    await room.loadWallet(res.you); // your Maka wallet and cigarettes
    expelIfDenied(socket, room, res.you);
    room.broadcastPoker();
    return res;
  }));

  socket.on('avatar', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    throttle(socket, 'avatar');
    if (payload.name !== undefined && !player.table) player.name = sanitizeName(payload.name);
    if (payload.avatar) player.avatar = sanitizeAvatar(payload.avatar);
    if (payload.image !== undefined) {
      const img = sanitizeImage(payload.image);
      if (img === undefined) throw new Error('Image must be a JPG/PNG under 200 KB');
      player.image = img;
      player.imageVersion += 1;
      io.to(room.channel).emit('avatarImage', { id: player.id, image: img, version: player.imageVersion });
    }
    room.broadcastRoom();
  }));

  socket.on('move', (t) => {
    const room = socket.data.roomCode && rooms.get(socket.data.roomCode);
    if (!room || !t || typeof t !== 'object' || !allow(socket.data, 'move')) return;
    const player = room.players.get(socket.data.clientId);
    if (!player) return;
    player.transform = {
      x: finite(t.x, -30, 30), y: finite(t.y, -5, 10), z: finite(t.z, -30, 30),
      ry: finite(t.ry, -100, 100), rx: finite(t.rx, -2, 2), m: finite(t.m, 0, 2),
    };
    socket.volatile.to(room.channel).emit('move', { id: player.id, ...player.transform });
  });

  socket.on('sit', safe(async ({ table, seat } = {}) => {
    const { room, player } = ctx(socket);
    await room.sit(player.id, table, seat);
    room.broadcastRoom();
    room.broadcastPoker();
    room.broadcastOkey();
  }));

  socket.on('stand', safe(() => {
    const { room, player } = ctx(socket);
    room.stand(player.id);
    room.broadcastRoom();
    room.broadcastPoker();
    room.broadcastOkey();
  }));

  socket.on('startMonopoly', safe(() => {
    const { room, player } = ctx(socket);
    room.startMonopoly(player.id);
  }));

  socket.on('resetMonopoly', safe(() => {
    const { room, player } = ctx(socket);
    room.resetMonopoly(player.id);
  }));

  socket.on('action', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    if (!room.monopoly) throw new Error('The game has not started');
    const res = room.monopoly.act(player.id, String(payload.type || ''), payload.data);
    if (!res.ok) throw new Error(res.error);
    room.broadcastMonopoly();
  }));

  socket.on('poker', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    if (player.table !== 'poker') throw new Error('Sit at the poker table first');
    const res = room.pokerAct(player.id, String(payload.type || ''), payload.data || {});
    if (!res.ok) throw new Error(res.error);
    room.broadcastPoker();
  }));

  socket.on('peek', (on) => {
    const room = socket.data.roomCode && rooms.get(socket.data.roomCode);
    if (room && allow(socket.data, 'peek')) room.setPeek(socket.data.clientId, on);
  });

  socket.on('drink', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    room.drink(player.id, { op: String(payload.op || ''), type: String(payload.type || '') });
  }));

  // ---- cigarettes ----
  socket.on('cigs', safe(async () => {
    const { room, player } = ctx(socket);
    return room.buyCigarettes(player.id);
  }));

  socket.on('smoke', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    return room.smoke(player.id, ['light', 'puff', 'finish', 'out', 'flick'].includes(payload.op) ? payload.op : 'light');
  }));

  socket.on('gift', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    return room.offerGift(player.id, { to: String(payload.to || ''), kind: String(payload.kind || ''), viaLobby: Boolean(payload.viaLobby) });
  }));

  socket.on('giftAnswer', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    room.answerGift(player.id, { offer: payload.offer, accept: Boolean(payload.accept) });
  }));

  // ---- darts ----
  socket.on('darts', safe(async (payload = {}) => {
    const { room, player } = ctx(socket);
    const type = String(payload.type || '');
    if (!['create', 'join', 'leave', 'start', 'throw'].includes(type)) throw new Error('Unknown darts action');
    return room.dartsAct(player.id, type, payload.data || {});
  }));

  // ---- Okey ----
  socket.on('okey', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    const type = String(payload.type || '');
    if (!['start', 'draw', 'discard', 'finish', 'show'].includes(type)) throw new Error('Unknown Okey action');
    room.okeyAct(player.id, type, payload.data || {});
  }));

  socket.on('houseRules', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    room.setHouseRules(player.id, payload);
  }));

  // Test hooks for the browser test (test/browser-games.mjs): a known Okey hand, a rigged Monopoly roll.
  // Only when the server is started with MITROPOLY_TEST_HOOKS=1.
  if (process.env.MITROPOLY_TEST_HOOKS === '1') {
    socket.on('test:okeyHand', safe(({ hand } = {}) => {
      const { room, player } = ctx(socket);
      const r = room.okey.round;
      const seat = room.okey.seatOf(player.id);
      if (!r || seat < 0) throw new Error('No round');
      const places = [r.pile, ...Object.values(r.hands)];
      hand.forEach((id) => {
        if (r.hands[seat].includes(id)) return;
        const from = places.find((list) => list.includes(id));
        if (!from) throw new Error(`tile ${id} is not available`);
        const give = r.hands[seat].find((x) => !hand.includes(x));
        from[from.indexOf(id)] = give;
        r.hands[seat][r.hands[seat].indexOf(give)] = id;
      });
      r.deadline = room.okey.now() + 90000; // headless browsers are slow: more time for this turn
      room.broadcastOkey();
    }));
    socket.on('test:monopolyRoll', safe(({ space, owner, dice } = {}) => {
      const { room } = ctx(socket);
      const g = room.monopoly;
      g.props[space].owner = owner;
      const vals = dice.map((v) => (v - 1) / 6 + 0.01);
      let k = 0;
      const rng = g.rng;
      g.rng = () => (k < vals.length ? vals[k++] : rng());
      room.broadcastMonopoly();
    }));
  }

  socket.on('voiceLine', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    throttle(socket, 'voiceLine');
    room.setVoiceLine(player.id, String(payload.line || ''), payload.data === null ? null : payload.data);
  }));

  socket.on('emote', (name) => {
    const room = socket.data.roomCode && rooms.get(socket.data.roomCode);
    if (!room || !EMOTES.includes(name)) return;
    const now = Date.now();
    if (socket.data.lastEmote && now - socket.data.lastEmote < 800) return; // light rate limit
    socket.data.lastEmote = now;
    io.to(room.channel).emit('emote', { id: socket.data.clientId, name });
  });

  socket.on('chat', safe((text) => {
    const { room, player } = ctx(socket);
    const clean = String(text || '').trim().slice(0, 200);
    if (!clean) return;
    throttle(socket, 'chat');
    const msg = { id: player.id, name: player.name, text: clean, ts: Date.now() };
    room.chat.push(msg);
    if (room.chat.length > 50) room.chat.shift();
    io.to(room.channel).emit('chat', msg);
  }));

  socket.on('voice', safe((on) => {
    const { room, player } = ctx(socket);
    player.voice = Boolean(on);
    room.broadcastRoom();
  }));

  // WebRTC signaling relay (offers/answers/ICE) between players in the same room.
  socket.on('rtc', (msg) => {
    const room = socket.data.roomCode && rooms.get(socket.data.roomCode);
    if (!room || !msg || typeof msg !== 'object' || !allow(socket.data, 'rtc')) return;
    const target = room.players.get(msg.to);
    if (!target || !target.connected) return;
    let size = 0;
    try { size = JSON.stringify(msg.data === undefined ? null : msg.data).length; } catch { return; }
    if (size > MAX_RTC_CHARS) return;
    io.to(target.socketId).emit('rtc', { from: socket.data.clientId, data: msg.data });
  });

  socket.on('kick', safe(({ id } = {}) => {
    const { room, player } = ctx(socket);
    if (player.id !== room.hostId) throw new Error('Only the host can remove players');
    if (id === player.id) throw new Error('You cannot remove yourself');
    const target = room.players.get(id);
    if (!target) throw new Error('Player not found');
    if (target.connected) {
      io.to(target.socketId).emit('kicked');
      const ts = io.sockets.sockets.get(target.socketId);
      if (ts) { ts.leave(room.channel); ts.data.roomCode = null; }
    }
    room.remove(id);
  }));

  socket.on('leave', safe(() => {
    const { room, player } = ctx(socket);
    socket.leave(room.channel);
    socket.data.roomCode = null;
    room.remove(player.id);
  }));

  socket.on('disconnect', () => {
    const room = socket.data.roomCode && rooms.get(socket.data.roomCode);
    if (!room) return;
    const p = room.players.get(socket.data.clientId);
    if (p && p.socketId === socket.id) room.disconnect(p.id);
  });
});

store.init().then(() => {
  ready = true;
  server.listen(PORT, () => console.log(`${B.GAME_TITLE} running on http://localhost:${PORT}`));
});

// Render (and Ctrl+C) stop the server with a signal: save every seated poker stack first.
let stopping = false;
['SIGTERM', 'SIGINT'].forEach((sig) => process.on(sig, async () => {
  if (stopping) return;
  stopping = true;
  const force = setTimeout(() => process.exit(0), 5000);
  try { await rooms.saveAll(); } catch (err) { console.error('[store] final save failed', err); }
  clearTimeout(force);
  process.exit(0);
}));
