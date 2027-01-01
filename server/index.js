'use strict';

const NAMES = require('./game/names');
const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { Weather } = require('./weather');
const { CLUB, RoomManager, sanitizeAvatar, sanitizeImage, sanitizeName, EMOTES } = require('./rooms');
const { PlayerStore, publicStats } = require('./store');
const { sendState } = require('./diff');
const { compressed, serviceWorker } = require('./shell');
const { sharedModule, sharedFiles } = require('./shared');
const { limiter } = require('./rateLimit');
const BOARDS = require('./game/boards');
const { BoardStore, BoardError } = require('./boardStore');
const { Safety } = require('./safety');
const { blockedOnBoard } = require('./words');
const { serverPacks, serverPack } = require('./friendsPack');
const { thirdParty } = require('./licenses');
const config = require('./config');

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
const AGE = PROD ? 3600 : 0;
app.get('/sw.js', serviceWorker({ root: ROOT, shared: sharedFiles() }));
// Text files go out compressed (Three.js: 690 KB -> 150 KB); images and the rest as they are.
app.use('/vendor/three/addons', compressed(path.join(ROOT, 'node_modules/three/examples/jsm'), 604800), express.static(path.join(ROOT, 'node_modules/three/examples/jsm'), { maxAge: '7d' }));
app.use('/vendor/three', compressed(path.join(ROOT, 'node_modules/three/build'), 604800), express.static(path.join(ROOT, 'node_modules/three/build'), { maxAge: '7d' }));
app.use(compressed(path.join(ROOT, 'public'), AGE), express.static(path.join(ROOT, 'public'), { maxAge: AGE * 1000 }));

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

app.get('/shared/:file', (req, res) => {
  const src = sharedModule(req.params.file);
  if (!src) { res.status(404).end(); return; }
  res.type('application/javascript').set('Cache-Control', 'no-cache').send(src);
});

app.get('/api/config', (_req, res) => res.json({ iceServers: iceServers(), contact: config.CONTACT_EMAIL }));
/** For the Legal pages: what the game is made of, and the licences. */
const docs = {};
app.get('/legal/:doc', (req, res) => {
  const make = { assets: () => fs.readFileSync(path.join(ROOT, 'ASSETS_LICENSES.md'), 'utf8'),
    'third-party': () => { try { return fs.readFileSync(path.join(ROOT, 'THIRD_PARTY_LICENSES'), 'utf8'); } catch { return thirdParty(ROOT); } } };
  const k = req.params.doc;
  if (!Object.hasOwn(make, k)) { res.status(404).end(); return; }
  if (!docs[k] || !PROD) docs[k] = make[k]();
  res.type('text/plain').set('Cache-Control', 'no-cache').send(docs[k]);
});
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
// 3 MB: a custom Mitro Tycoon board may carry up to 2 MB of pictures (every other event checks its own size).
const io = new Server(server, { maxHttpBufferSize: 3 * 1024 * 1024, pingInterval: 10000, pingTimeout: 16000 });
const store = new PlayerStore({ databaseUrl: process.env.DATABASE_URL, file: process.env.DATA_FILE });
const safety = new Safety(store);
const rooms = new RoomManager(io, store, safety);
const weather = new Weather({ anybody: () => [...rooms.rooms.values()].some((r) => !r.isEmpty()), tell: (kind) => io.emit('weather', kind) });
if (process.env.WEATHER !== 'off' && process.env.MAKPUB_TEST_HOOKS !== '1') setInterval(() => weather.tick(), 5000).unref();
const boards = new BoardStore(store);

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
  socket.data.diffs = Boolean(payload.diffs); // phones: only what changed (diff.js)
  socket.data.base = {};
  socket.data.clientId = clientId;
  socket.data.roomCode = room.code;
  socket.join(room.channel);

  const images = [...room.players.values()].filter((o) => room.imageOf(o)).map((o) => ({ id: o.id, image: o.image, version: o.imageVersion }));
  socket.emit('images', images);
  socket.emit('chatHistory', room.chat);
  socket.emit('weather', weather.kind);
  socket.emit('sidebets', room.sideBets.view());
  if (room.fame.list.length) socket.emit('fame', room.fame.view());
  if (room.raid.wall.length) socket.emit('raid', { t: 'wall', wall: room.raid.wall });
  if (room.imageOf(p)) socket.to(room.channel).emit('avatarImage', { id: p.id, image: p.image, version: p.imageVersion });
  setBlocks(p, payload.blocks);
  room.broadcastRoom();
  sendState(socket, 'tycoon', room.tycoon ? room.tycoon.snapshot() : null);
  sendState(socket, 'poker', room.pokerView(clientId));
  sendState(socket, 'darts', room.darts.snapshot());
  sendState(socket, 'okey', room.okey.snapshot(clientId));
  CLUB.forEach((name) => sendState(socket, name, room.clubView(name, clientId)));
  // Current positions of everyone already walking around.
  room.players.forEach((o) => { if (o.transform && o.id !== clientId) socket.emit('move', { id: o.id, ...o.transform }); });

  return { code: room.code, you: clientId, board: room.boardView() };
}

/** Who this player has blocked (their own list, kept in their browser): no calls between the two. */
function setBlocks(p, list) { p.blocks = new Set((Array.isArray(list) ? list : []).filter((id) => ID_RE.test(id)).slice(0, 200)); }

function kickOut(room, id) {
  const target = room.players.get(id);
  if (target.connected) {
    io.to(target.socketId).emit('kicked');
    const ts = io.sockets.sockets.get(target.socketId);
    if (ts) { ts.leave(room.channel); ts.data.roomCode = null; }
  }
  room.remove(id);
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

  // A phone coming back from the background checks that the line is still alive.
  socket.on('hello', safe(() => {}));

  socket.on('avatar', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    throttle(socket, 'avatar');
    if (payload.name !== undefined && !player.table) player.name = sanitizeName(payload.name);
    if (payload.avatar) player.avatar = sanitizeAvatar(payload.avatar);
    if (payload.image !== undefined) {
      const img = sanitizeImage(payload.image);
      if (img === undefined) throw new Error('Image must be a JPG/PNG under 200 KB');
      if (img && payload.pictureRules !== true) throw new Error('Accept the rules for pictures first');
      player.image = img;
      player.imageVersion += 1;
      room.sendImage(player);
    }
    room.broadcastRoom();
  }));

  socket.on('move', (t) => {
    const room = socket.data.roomCode && rooms.get(socket.data.roomCode);
    if (!room || !t || typeof t !== 'object' || !allow(socket.data, 'move')) return;
    const player = room.players.get(socket.data.clientId);
    if (!player) return;
    player.transform = room.raid.hold(player, {
      x: finite(t.x, -36, 16), y: finite(t.y, -5, 10), z: finite(t.z, -12, 26),
      ry: finite(t.ry, -100, 100), rx: finite(t.rx, -2, 2), m: finite(t.m, 0, 2),
    });
    const cm = (v) => Math.round(v * 100) / 100; // centimetres are plenty, and much less data
    const p = player.transform;
    socket.volatile.to(room.channel).emit('move', { id: player.id, x: cm(p.x), y: cm(p.y), z: cm(p.z), ry: cm(p.ry), rx: cm(p.rx), m: p.m });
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

  socket.on('startTycoon', safe(() => {
    const { room, player } = ctx(socket);
    room.startTycoon(player.id);
  }));

  socket.on('resetTycoon', safe(() => {
    const { room, player } = ctx(socket);
    room.resetTycoon(player.id);
  }));

  socket.on('action', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    if (!room.tycoon) throw new Error('The game has not started');
    room.notNow();
    const res = room.tycoon.act(player.id, String(payload.type || ''), payload.data);
    if (!res.ok) throw new Error(res.error);
    room.broadcastTycoon();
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

  // ---- Blackjack, Spiuni, Werewolf, Gënjeshtari (tableGame.js checks the action's name) ----
  socket.on('club', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    throttle(socket, 'club');
    room.clubAct(player.id, String(payload.table || ''), String(payload.type || ''), payload.data || {});
  }));

  /** The shooter's cue while they aim, for the others to see. Only a picture: the server never uses it. */
  socket.on('poolAim', (d) => {
    const room = socket.data.roomCode && rooms.get(socket.data.roomCode);
    if (!room || !d || typeof d !== 'object' || !allow(socket.data, 'move')) return;
    const pool = room.club.pool;
    const seat = pool.seatOf(socket.data.clientId);
    if (seat < 0 || pool.phase !== 'shoot' || pool.game.turn !== seat) return;
    socket.volatile.to(room.channel).emit('poolAim', { seat, a: finite(d.a, -100, 100), pull: finite(d.pull, 0, 1), x: finite(d.x, -2, 2), z: finite(d.z, -1, 1), lift: finite(d.lift, 0, 1) });
  });

  socket.on('tip', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    throttle(socket, 'club');
    room.tipDealer(player.id, Number(payload.amount));
  }));

  // ---- your profile: from the menu as well as from inside a lobby ----
  /** { op: 'get' | 'title' | 'wear' | 'buy' | 'reroll', id }. Only with the player's own key. */
  socket.on('profile', safe(async (payload = {}) => {
    throttle(socket, 'profile');
    const { clientId, secret, op, id } = payload || {};
    await admit({ clientId, secret });
    const room = socket.data.roomCode && socket.data.clientId === clientId ? rooms.get(socket.data.roomCode) : null;
    const pr = room ? room.progress : rooms.progress;
    const rec = store.peek(clientId);
    if (!rec) return { profile: null }; // a new player: nothing saved yet
    if (op === 'title') pr.setTitle(clientId, id);
    else if (op === 'wear') pr.wear(clientId, id);
    else if (op === 'reroll') pr.reroll(clientId, id);
    else if (op === 'buy') {
      pr.buy(clientId, id, (n) => {
        if (room) { room.spend(clientId, n, 'that'); return; }
        if (pr.locked(clientId)) throw new Error('🔒 Your Maka is in the evidence locker');
        if (store.activeLobby(clientId)) throw new Error('You are at a table in a lobby: buy it there');
        if (rec.chips < n) throw new Error(`You need ${n} Maka for that (you have ${rec.chips})`);
        store.update(clientId, { chips: rec.chips - n });
      });
    }
    if (room && op !== 'get') room.broadcastRoom();
    return { profile: pr.view(clientId), maka: room ? room.walletOf(clientId) : rec.chips, stats: publicStats(rec), darts21: [rec.darts21Points, rec.darts21Marks] };
  }));

  /** Which of the lobbies you were in are still open. You have to know the code, as for joining. */
  socket.on('lobbies', safe((payload = {}) => {
    throttle(socket, 'profile');
    const codes = Array.isArray(payload && payload.codes) ? payload.codes.slice(0, 6).map(String) : [];
    return { open: codes.map((c) => rooms.get(c)).filter(Boolean).map((r) => ({ code: r.code, name: r.settings.lobbyName, host: (r.players.get(r.hostId) || {}).name || '', players: [...r.players.values()].filter((p) => p.connected).length, playing: r.inTycoon(payload.clientId) })) };
  }));

  /** The public lobbies, for the menu. */
  socket.on('openLobbies', safe(() => { throttle(socket, 'profile'); return { list: rooms.openLobbies() }; }));

  // ---- keeping it decent: reports, blocking, deleting everything ----
  /** { kind: 'character' | 'voice', id, reason } about a player here, or { kind: 'board', code, reason }. */
  socket.on('report', safe(async (payload = {}) => {
    throttle(socket, 'report');
    const { kind, reason } = payload || {};
    if (kind !== 'board') {
      const { room, player } = ctx(socket);
      return room.report(player.id, { id: String(payload.id || ''), kind, reason });
    }
    const by = await boardOwner(payload);
    const r = await boards.get(payload.code);
    if (!r) throw new Error('No board with that code');
    if (r.owner === by) throw new Error('That is your own board');
    await safety.report('board', r.code, by, { name: r.spec.name, reason, open: true });
    return {};
  }));
  socket.on('blocks', safe((list) => {
    const { player } = ctx(socket);
    throttle(socket, 'profile');
    setBlocks(player, list);
  }));

  /** Everything about a player: the record, their boards, the reports, and their place in any lobby. */
  socket.on('deleteAccount', safe(async (payload = {}) => {
    throttle(socket, 'lobby');
    const { clientId, secret, sure } = payload || {};
    if (sure !== 'DELETE') throw new Error('Type DELETE to confirm');
    if (!ID_RE.test(clientId || '') || !ID_RE.test(secret || '')) throw new Error('Invalid client id');
    await store.load(clientId, secret); // only with their own key (also somebody who was banned)
    for (const r of rooms.rooms.values()) { const p = r.players.get(clientId); if (p && p.secret !== secret) throw new Error('That player ID belongs to someone else'); }
    rooms.rooms.forEach((r) => {
      const p = r.players.get(clientId);
      const s = p && io.sockets.sockets.get(p.socketId);
      if (s) { s.leave(r.channel); s.data.roomCode = null; if (s !== socket) s.emit('deleted'); }
    });
    await rooms.forget(clientId);
    await safety.forget(clientId, await boards.removeAll(clientId));
    socket.data.boardOwner = null;
    return {};
  }));

  /**
   * What was reported, for the creator of the game (see creator.js): { op: 'list' | 'clear' | 'board' | 'ban' }.
   * 'board' takes a board down by its code, also without a report (a complaint by mail).
   */
  socket.on('reports', safe(async (payload = {}) => {
    const { room, player } = ctx(socket);
    throttle(socket, 'profile');
    if (!room.isCreator(player.id)) throw new Error('Only the creator of the game can do that');
    const { op, kind, target } = payload || {};
    const id = String(target || '').trim();
    if (op === 'clear') { await safety.clear(String(kind), id); if (kind === 'character') rooms.rooms.forEach((r) => r.unhide(id)); }
    else if (op === 'board') { const r = await boards.takeDown(id); await safety.clear('board', r.code); }
    else if (op === 'ban') {
      if (!ID_RE.test(id) || id === player.id) throw new Error('Player not found');
      await safety.ban(id, player.id, payload.name);
      rooms.rooms.forEach((r) => { if (r.players.has(id)) kickOut(r, id); });
      for (const k of ['character', 'voice']) await safety.clear(k, id);
    } else if (op !== 'list') throw new Error('Unknown action');
    return { list: safety.list() };
  }));

  /** The host's Friends Pack: { pack } from a file, { server: id } from this server, { off: true } takes it down. */
  socket.on('friendsPack', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    throttle(socket, 'pack');
    const { pack, server: id, off, list } = payload || {};
    if (list) return { packs: room.open ? [] : serverPacks() };
    room.setPack(player.id, off ? null : id ? serverPack(String(id)) : pack || {});
    return {};
  }));

  /** The daily wheel by the bar. */
  socket.on('spin', safe(() => {
    const { room, player } = ctx(socket);
    throttle(socket, 'profile');
    return room.spinWheel(player.id);
  }));

  socket.on('petCat', safe(() => {
    const { room, player } = ctx(socket);
    throttle(socket, 'profile');
    room.life.pet(player.id);
  }));

  // ---- police raids ----
  socket.on('hide', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    throttle(socket, 'club');
    room.raid.hide(player.id, String((payload || {}).key || ''));
  }));
  socket.on('bail', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    throttle(socket, 'profile');
    return room.raid.bail(player.id, String((payload || {}).id || ''));
  }));

  // ---- the Wall of Fame, bounties, dozing off ----
  socket.on('photo', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    const { op, id } = payload || {};
    throttle(socket, op === 'pin' ? 'photo' : 'profile');
    if (op === 'pin') room.fame.pin(player.id, payload);
    else if (op === 'star') room.fame.star(player.id, id);
    else if (op === 'remove') room.fame.remove(player.id, id);
    else if (op === 'get') return { image: room.fame.find(id).image };
    else throw new Error('Unknown action');
    return {};
  }));
  socket.on('bounty', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    throttle(socket, 'profile');
    room.bounties.put(player.id, String((payload || {}).id || ''), (payload || {}).amount);
  }));
  socket.on('sidebet', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    throttle(socket, 'profile');
    const { kind, side, stake } = payload || {};
    room.sideBets.put(player.id, kind === 'pool' ? 'pool' : 'darts', Number(side), Number(stake));
  }));
  socket.on('asleep', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    throttle(socket, 'profile');
    room.doze(player.id, Boolean((payload || {}).on));
  }));

  socket.on('vipGuest', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    throttle(socket, 'profile');
    room.bringGuest(player.id, String((payload || {}).id));
  }));

  /** { password } switches the creator's extras on for this player, { off: true } switches them off. */
  socket.on('creator', safe(async (payload = {}) => {
    const { room, player } = ctx(socket);
    throttle(socket, 'profile');
    if ((payload || {}).off) room.lockCreator(player.id);
    else await room.unlockCreator(player.id, (payload || {}).password);
  }));

  /** The creator of the game fills up their wallet. */
  socket.on('refill', safe(() => {
    const { room, player } = ctx(socket);
    throttle(socket, 'profile');
    return { maka: room.refill(player.id) };
  }));

  /** The host's own secret locations for the Spy table. */
  socket.on('spyLocations', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    throttle(socket, 'boards');
    if (player.id !== room.hostId) throw new Error('Only the host can add locations');
    room.club.spy.configure({ custom: payload.list });
    room.broadcastClub('spy');
    return { list: room.club.spy.custom };
  }));

  // ---- custom Mitro Tycoon boards (the editor works from the main menu too, before any lobby) ----
  /**
   * Who is asking: their player ID, checked against its saved key (a brand-new ID gets a record,
   * so from now on its boards answer to that key only).
   */
  const boardOwner = async (payload) => {
    const { clientId, secret } = payload || {};
    await admit(payload);
    if (!socket.data.boardOwner || socket.data.boardOwner !== clientId) {
      await store.ensure(clientId, secret, sanitizeName(payload.name), 1000);
      socket.data.boardOwner = clientId;
    }
    return clientId;
  };
  /** me: who is asking, already checked. */
  const loadBoard = async (from, me) => {
    if (from && from.template) {
      const spec = BOARDS.template(String(from.template));
      if (!spec) throw new Error('No such template');
      return { spec, source: `template:${from.template}`, owner: null, code: null };
    }
    const r = await boards.get(from && from.code);
    if (!r) throw new Error('No board with that code');
    if (r.owner !== me && safety.hiddenBoard(r.code)) throw new Error('That board was reported by several players and is hidden');
    return { spec: BOARDS.clone(r.spec), source: r.code, owner: r.owner, code: r.code };
  };
  /** Somebody else's board, opened or copied with its code: only with names anybody may use (words.js). */
  const shareable = (b, owner) => {
    const bad = b.code && b.owner !== owner ? blockedOnBoard(b.spec) : [];
    if (bad.length) throw new Error(`That board can't be shared: it says ${bad.slice(0, 3).map((w) => `“${w}”`).join(', ')}. It can still be played in a private lobby.`);
  };
  socket.on('boards', safe(async (payload = {}) => {
    throttle(socket, 'boards');
    const owner = await boardOwner(payload);
    const op = String(payload.op || '');
    try {
      if (op === 'list') {
        return { mine: await boards.list(owner), templates: Object.entries(BOARDS.TEMPLATES).map(([id, t]) => ({ id, name: t.name })), limits: BOARDS.LIMITS, icons: BOARDS.ICONS };
      }
      if (op === 'get') {
        const b = await loadBoard(payload, owner);
        shareable(b, owner);
        return { spec: b.spec, code: b.code, mine: b.owner === owner, source: b.source };
      }
      if (op === 'save') {
        const { board, errors } = BOARDS.check(payload.spec);
        if (errors.length) return { saved: false, errors };
        // Kept as it is, but the editor says what stops it from being shared.
        const blocked = blockedOnBoard(board);
        if (payload.code) { await boards.update(String(payload.code).toUpperCase(), owner, board); return { saved: true, code: String(payload.code).toUpperCase(), spec: board, blocked }; }
        return { saved: true, code: await boards.create(owner, board), spec: board, blocked };
      }
      if (op === 'delete') { await boards.remove(String(payload.code || '').toUpperCase(), owner); return {}; }
      if (op === 'copy') {
        // Duplicate one of yours, import someone's by share code, or start from a template.
        const b = await loadBoard(payload, owner);
        shareable(b, owner);
        const spec = b.spec;
        if (payload.rename !== false) spec.name = BOARDS.cleanText(`${b.code && b.owner !== owner ? '' : 'Copy of '}${spec.name}`, BOARDS.LIMITS.name).slice(0, BOARDS.LIMITS.name);
        const { board, errors } = BOARDS.check(spec);
        if (errors.length) throw new Error(`That board isn't valid: ${errors[0].msg}`);
        return { code: await boards.create(owner, board), spec: board };
      }
      throw new Error('Unknown board action');
    } catch (err) {
      if (err instanceof BoardError) throw new Error(err.message);
      throw err;
    }
  }));

  /** Put a board on this lobby's Mitro Tycoon table (template or share code), before the game starts. */
  socket.on('tableBoard', safe(async (payload = {}) => {
    const { room, player } = ctx(socket);
    throttle(socket, 'boards');
    const b = await loadBoard(payload, player.id);
    room.setTableBoard(player.id, b.source, b.spec);
  }));

  socket.on('houseRules', safe((payload = {}) => {
    const { room, player } = ctx(socket);
    room.setHouseRules(player.id, payload);
  }));

  // Test hooks for the browser test (test/browser-games.mjs): a known Okey hand, a rigged Mitro Tycoon roll.
  // Only when the server is started with MAKPUB_TEST_HOOKS=1.
  if (process.env.MAKPUB_TEST_HOOKS === '1') {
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
    socket.on('test:raid', safe(({ real } = {}) => { const { room } = ctx(socket); room.raid.start(Boolean(real)); }));
    // Which cup is the chili, by seat (0: the first).
    socket.on('test:chiliCups', safe(({ hot } = {}) => {
      const { room } = ctx(socket);
      room.club.liars.game.players.forEach((p) => { if (hot[p.seat] !== undefined) p.hot = hot[p.seat]; });
    }));
    socket.on('test:tycoonRoll', safe(({ space, owner, dice } = {}) => {
      const { room } = ctx(socket);
      const g = room.tycoon;
      g.props[space].owner = owner;
      const vals = dice.map((v) => (v - 1) / 6 + 0.01);
      let k = 0;
      const rng = g.rng;
      g.rng = () => (k < vals.length ? vals[k++] : rng());
      room.broadcastTycoon();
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
    // Werewolf: nobody talks at night, and ghosts are only read by other ghosts.
    const to = room.club.werewolf.chatFor(player.id);
    if (to === null) throw new Error("It's night: no talking until the sun comes up");
    if (Array.isArray(to)) {
      msg.ghost = room.club.werewolf.isGhost(player.id);
      to.forEach((id) => { const o = room.players.get(id); if (o && o.connected) io.to(o.socketId).emit('chat', msg); });
      return;
    }
    room.chat.push(msg);
    if (room.chat.length > 50) room.chat.shift();
    io.to(room.channel).emit('chat', msg);
  }));

  socket.on('voice', safe((on) => {
    const { room, player } = ctx(socket);
    // true / false, or { on, tableOnly } ("Voice: my table only")
    player.voice = Boolean(on && typeof on === 'object' ? on.on : on);
    const block = player.voice && room.voiceBlock(player);
    if (block) { player.voice = false; throw new Error(block); }
    player.voiceTable = Boolean(player.voice && on.tableOnly);
    room.broadcastRoom();
  }));

  // WebRTC signaling relay (offers/answers/ICE) between players in the same room.
  socket.on('rtc', (msg) => {
    const room = socket.data.roomCode && rooms.get(socket.data.roomCode);
    if (!room || !msg || typeof msg !== 'object' || !allow(socket.data, 'rtc')) return;
    const target = room.players.get(msg.to);
    const from = room.players.get(socket.data.clientId);
    if (!target || !target.connected || !from || !room.mayTalk(from, target)) return;
    let size = 0;
    try { size = JSON.stringify(msg.data === undefined ? null : msg.data).length; } catch { return; }
    if (size > MAX_RTC_CHARS) return;
    io.to(target.socketId).emit('rtc', { from: socket.data.clientId, data: msg.data });
  });

  socket.on('kick', safe(({ id } = {}) => {
    const { room, player } = ctx(socket);
    if (player.id !== room.hostId) throw new Error('Only the host can remove players');
    if (id === player.id) throw new Error('You cannot remove yourself');
    if (!room.players.has(id)) throw new Error('Player not found');
    if (room.open) room.out.add(id); // among strangers: out means out. Friends may come back with the code.
    kickOut(room, id);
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

store.init().then(() => boards.init()).then(() => safety.init()).then(() => {
  ready = true;
  server.listen(PORT, () => console.log(`${NAMES.game} running on http://localhost:${PORT}`));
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
