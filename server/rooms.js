'use strict';

const { Game } = require('./game/engine');

const MAX_PLAYERS = 8;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LOBBY_GRACE_MS = 60 * 1000; // disconnected lobby players are removed after this
const EMPTY_ROOM_TTL_MS = 30 * 60 * 1000;
const MAX_IMAGE_CHARS = 200 * 1024;

const SKIN = /^#[0-9a-f]{6}$/i;
const HAIR = ['none', 'short', 'long', 'mohawk', 'buzz'];
const HATS = ['none', 'cap', 'beanie', 'tophat', 'crown'];
const TOKENS = ['car', 'hat', 'dog', 'ship', 'boot', 'iron', 'thimble', 'cat'];

/** Whitelist + clamp everything a client sends about its avatar. */
function sanitizeAvatar(a = {}) {
  const color = (v, d) => (typeof v === 'string' && SKIN.test(v) ? v : d);
  return {
    skin: color(a.skin, '#e0ac69'),
    shirt: color(a.shirt, '#1e88e5'),
    pants: color(a.pants, '#263238'),
    hairColor: color(a.hairColor, '#3b2314'),
    hair: HAIR.includes(a.hair) ? a.hair : 'short',
    hat: HATS.includes(a.hat) ? a.hat : 'none',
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
    this.lastActive = Date.now();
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
      inGame: Boolean(this.game && this.game.player(p.id)),
    }));
  }

  broadcastRoom() {
    this.io.to(this.channel).emit('room', {
      code: this.code,
      hostId: this.hostId,
      started: Boolean(this.game),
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
      if (seat < 0) throw new Error('Lobby is full (8 players)');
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
    this.game = new Game(list.map((p) => ({ id: p.id, name: p.name, seat: p.seat })));
    this.broadcastRoom();
    this.broadcastGame();
  }

  /** Host sends everyone back to the lobby after a finished game. */
  restart(requesterId) {
    if (requesterId !== this.hostId) throw new Error('Only the host can do that');
    if (!this.game || this.game.phase !== 'over') throw new Error('The game is still running');
    this.game = null;
    [...this.players.values()].filter((p) => !p.connected).forEach((p) => this.players.delete(p.id));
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

module.exports = { RoomManager, sanitizeAvatar, sanitizeImage, sanitizeName, MAX_IMAGE_CHARS };
