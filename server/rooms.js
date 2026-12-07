'use strict';

const { Game } = require('./game/engine');

const MAX_PLAYERS = 8;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LOBBY_GRACE_MS = 60 * 1000; // disconnected lobby players are removed after this
const EMPTY_ROOM_TTL_MS = 30 * 60 * 1000;
const MAX_IMAGE_CHARS = 200 * 1024;

const SKIN = /^#[0-9a-f]{6}$/i;
const HAIR = ['none', 'short', 'long', 'mohawk', 'buzz', 'wild'];
const HATS = ['hood', 'none', 'cap', 'beanie', 'tophat', 'crown'];
const NOSES = ['long', 'hook', 'potato', 'pointy', 'button'];
const BEARDS = ['full', 'goatee', 'mustache', 'none'];
const BODIES = ['lanky', 'chubby', 'buff'];
const CASH_OPTIONS = [1000, 1500, 2000, 2500, 3000];
const GO_OPTIONS = [100, 200, 300, 400];
const THEMES = ['classic', 'night', 'casino'];
const TOKENS = ['car', 'hat', 'dog', 'ship', 'boot', 'iron', 'thimble', 'cat'];

/** Whitelist + clamp everything a client sends about its avatar. */
function sanitizeAvatar(a = {}) {
  const color = (v, d) => (typeof v === 'string' && SKIN.test(v) ? v : d);
  return {
    skin: color(a.skin, '#f6c9a3'),
    shirt: color(a.shirt, '#c62828'),
    pants: color(a.pants, '#8e1b1b'),
    hairColor: color(a.hairColor, '#b0aca6'),
    shoes: color(a.shoes, '#c62828'),
    hair: HAIR.includes(a.hair) ? a.hair : 'none',
    hat: HATS.includes(a.hat) ? a.hat : 'hood',
    nose: NOSES.includes(a.nose) ? a.nose : 'long',
    beard: BEARDS.includes(a.beard) ? a.beard : 'full',
    body: BODIES.includes(a.body) ? a.body : 'lanky',
    glasses: Boolean(a.glasses),
    token: TOKENS.includes(a.token) ? a.token : 'car',
  };
}

function sanitizeImage(img) {
  if (img === null || img === '') return null;
  if (typeof img !== 'string' || img.length > MAX_IMAGE_CHARS) return undefined;
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(img)) return undefined;
  return img;
}

/** Host-editable lobby settings. Unknown or out-of-range values keep the current setting. */
function sanitizeSettings(next = {}, cur = defaultSettings()) {
  const pick = (v, list, d) => (list.includes(v) ? v : d);
  const lobbyName = typeof next.lobbyName === 'string' ? next.lobbyName.replace(/[<>]/g, '').trim().slice(0, 28) : cur.lobbyName;
  return {
    lobbyName: lobbyName || cur.lobbyName,
    maxPlayers: Number.isInteger(next.maxPlayers) && next.maxPlayers >= 2 && next.maxPlayers <= MAX_PLAYERS ? next.maxPlayers : cur.maxPlayers,
    startingCash: pick(next.startingCash, CASH_OPTIONS, cur.startingCash),
    goSalary: pick(next.goSalary, GO_OPTIONS, cur.goSalary),
    theme: pick(next.theme, THEMES, cur.theme),
  };
}

function defaultSettings() {
  return { lobbyName: 'Game night', maxPlayers: MAX_PLAYERS, startingCash: 1500, goSalary: 200, theme: 'classic' };
}

function sanitizeName(name) {
  const clean = String(name || '').replace(/[<>]/g, '').trim().slice(0, 16);
  return clean || 'Player';
}

class Room {
  constructor(code, io) {
    this.code = code;
    this.io = io;
    this.players = new Map(); // clientId -> player
    this.hostId = null;
    this.game = null;
    this.chat = [];
    this.settings = defaultSettings();
    this.lastActive = Date.now();
  }

  updateSettings(requesterId, next) {
    if (requesterId !== this.hostId) throw new Error('Only the host can change the settings');
    if (this.game) throw new Error('The game has already started');
    const s = sanitizeSettings(next, this.settings);
    if (s.maxPlayers < this.players.size) throw new Error(`There are already ${this.players.size} players here`);
    this.settings = s;
    this.broadcastRoom();
  }

  setReady(clientId, ready) {
    const p = this.players.get(clientId);
    if (!p || this.game) return;
    p.ready = Boolean(ready);
    this.broadcastRoom();
  }

  get channel() { return `room:${this.code}`; }

  /** Fill seats so players spread around the table (opposite sides first). */
  freeSeat() {
    const used = new Set([...this.players.values()].map((p) => p.seat));
    const order = [0, 4, 2, 6, 1, 5, 3, 7];
    const seat = order.find((s) => !used.has(s));
    return seat === undefined ? -1 : seat;
  }

  publicPlayers() {
    return [...this.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      seat: p.seat,
      avatar: p.avatar,
      imageVersion: p.imageVersion,
      connected: p.connected,
      voice: p.voice,
      ready: Boolean(p.ready),
      inGame: Boolean(this.game && this.game.player(p.id)),
    }));
  }

  broadcastRoom() {
    this.io.to(this.channel).emit('room', {
      code: this.code,
      hostId: this.hostId,
      started: Boolean(this.game),
      settings: this.settings,
      players: this.publicPlayers(),
    });
  }

  broadcastGame() {
    if (this.game) this.io.to(this.channel).emit('game', this.game.snapshot());
  }

  addPlayer({ clientId, name, avatar, image }, socket) {
    let p = this.players.get(clientId);
    if (p) {
      // Reconnect: rebind socket, keep seat and game slot.
      if (p.removeTimer) clearTimeout(p.removeTimer);
      p.socketId = socket.id;
      p.connected = true;
      p.name = sanitizeName(name || p.name);
      if (avatar) p.avatar = sanitizeAvatar(avatar);
    } else {
      if (this.game) throw new Error('This game has already started');
      const seat = this.freeSeat();
      if (seat < 0 || this.players.size >= this.settings.maxPlayers) throw new Error(`Lobby is full (${this.settings.maxPlayers} players)`);
      p = {
        id: clientId,
        socketId: socket.id,
        name: sanitizeName(name),
        avatar: sanitizeAvatar(avatar),
        image: sanitizeImage(image) || null,
        imageVersion: 0,
        seat,
        connected: true,
        voice: false,
        transform: null,
      };
      if (p.image) p.imageVersion = 1;
      this.players.set(clientId, p);
    }
    if (!this.hostId || !this.players.get(this.hostId)) this.hostId = clientId;
    this.lastActive = Date.now();
    return p;
  }

  disconnect(clientId) {
    const p = this.players.get(clientId);
    if (!p) return;
    p.connected = false;
    p.voice = false;
    this.lastActive = Date.now();
    if (!this.game) {
      if (p.removeTimer) clearTimeout(p.removeTimer);
      p.removeTimer = setTimeout(() => {
        if (!p.connected) this.remove(clientId);
      }, LOBBY_GRACE_MS);
    }
    this.reassignHost();
    this.broadcastRoom();
  }

  remove(clientId) {
    const p = this.players.get(clientId);
    if (!p) return;
    if (p.removeTimer) clearTimeout(p.removeTimer);
    if (this.game) {
      this.game.removePlayer(clientId);
      this.broadcastGame();
    }
    this.players.delete(clientId);
    this.io.to(this.channel).emit('playerLeft', { id: clientId });
    this.reassignHost();
    this.broadcastRoom();
  }

  reassignHost() {
    const host = this.players.get(this.hostId);
    if (host && host.connected) return;
    const next = [...this.players.values()].find((p) => p.connected);
    if (next) this.hostId = next.id;
  }

  start(requesterId) {
    if (requesterId !== this.hostId) throw new Error('Only the host can start the game');
    if (this.game) throw new Error('Game already started');
    // Turn order goes around the table.
    const AROUND = [0, 1, 6, 7, 4, 5, 2, 3];
    const list = [...this.players.values()].filter((p) => p.connected).sort((a, b) => AROUND.indexOf(a.seat) - AROUND.indexOf(b.seat));
    if (list.length < 2) throw new Error('Need at least 2 players');
    // Drop disconnected lobby players so the game only has present people.
    [...this.players.values()].filter((p) => !p.connected).forEach((p) => this.players.delete(p.id));
    this.game = new Game(list.map((p) => ({ id: p.id, name: p.name, seat: p.seat })), {
      startingCash: this.settings.startingCash,
      goSalary: this.settings.goSalary,
    });
    this.broadcastRoom();
    this.broadcastGame();
  }

  /** Host sends everyone back to the lobby after a finished game. */
  restart(requesterId) {
    if (requesterId !== this.hostId) throw new Error('Only the host can do that');
    if (!this.game || this.game.phase !== 'over') throw new Error('The game is still running');
    this.game = null;
    [...this.players.values()].filter((p) => !p.connected).forEach((p) => this.players.delete(p.id));
    this.players.forEach((p) => { p.ready = false; });
    this.io.to(this.channel).emit('gameReset');
    this.broadcastRoom();
  }

  isEmpty() {
    return ![...this.players.values()].some((p) => p.connected);
  }
}

class RoomManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
    // Auction timer + cleanup.
    setInterval(() => this.tick(), 1000).unref();
  }

  newCode() {
    let code;
    do {
      code = Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
    } while (this.rooms.has(code));
    return code;
  }

  create() {
    const room = new Room(this.newCode(), this.io);
    this.rooms.set(room.code, room);
    return room;
  }

  get(code) {
    return this.rooms.get(String(code || '').toUpperCase().trim());
  }

  tick() {
    const now = Date.now();
    for (const room of this.rooms.values()) {
      if (room.game && room.game.tick()) room.broadcastGame();
      if (room.isEmpty() && now - room.lastActive > EMPTY_ROOM_TTL_MS) this.rooms.delete(room.code);
    }
  }
}

module.exports = { RoomManager, sanitizeAvatar, sanitizeImage, sanitizeName, sanitizeSettings, MAX_IMAGE_CHARS };
