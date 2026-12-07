'use strict';

const { Game } = require('./game/engine');
const { PokerGame, POKER_SEATS } = require('./game/poker');
const B = require('./game/board');

const MAX_PLAYERS = 8 + 8; // both tables full
const MONOPOLY_SEATS = 8;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LOBBY_GRACE_MS = 60 * 1000;
const EMPTY_ROOM_TTL_MS = 30 * 60 * 1000;
const MAX_IMAGE_CHARS = 200 * 1024;
const MONOPOLY_AROUND = [0, 1, 6, 7, 4, 5, 2, 3]; // turn order goes around the table
const EMOTES = ['wave', 'dance', 'laugh', 'facepalm', 'cheer', 'clap'];
const BLINDS = [[5, 10], [10, 20], [25, 50], [50, 100]];
const GO_OPTIONS = [100, 200, 300, 400];
const THEMES = ['classic', 'night', 'casino'];

// ---------- avatar schema ----------
const HEX = /^#[0-9a-f]{6}$/i;
const AVATAR_ENUMS = {
  hat: ['hood', 'none', 'cap', 'beanie', 'tophat', 'crown', 'cowboy'],
  nose: ['long', 'round', 'pointy', 'potato', 'hook'],
  beard: ['full', 'none', 'goatee', 'stubble', 'long'],
  mustache: ['classic', 'none', 'handlebar', 'walrus'],
  brows: ['bushy', 'thin', 'angry', 'unibrow'],
  eyes: ['normal', 'sleepy', 'wide', 'crazy'],
  ears: ['normal', 'big', 'pointy'],
  build: ['skinny', 'normal', 'chubby'],
  glasses: ['none', 'round', 'shades', 'nerd'],
  token: ['car', 'hat', 'dog', 'ship', 'boot', 'iron', 'thimble', 'cat'],
};
const AVATAR_COLORS = { skin: '#e8b08f', hair: '#9e9e9e', top: '#c62828', pants: '#b71c1c', shoes: '#d32f2f', hatColor: '#c62828' };

function sanitizeAvatar(a = {}) {
  const out = {};
  Object.entries(AVATAR_COLORS).forEach(([k, d]) => { out[k] = typeof a[k] === 'string' && HEX.test(a[k]) ? a[k] : d; });
  Object.entries(AVATAR_ENUMS).forEach(([k, list]) => { out[k] = list.includes(a[k]) ? a[k] : list[0]; });
  const num = (v, min, max, d) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : d);
  out.noseSize = num(a.noseSize, 0.5, 1.8, 1);
  out.height = num(a.height, 0.85, 1.2, 1);
  return out;
}

function sanitizeImage(img) {
  if (img === null || img === '') return null;
  if (typeof img !== 'string' || img.length > MAX_IMAGE_CHARS) return undefined;
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(img)) return undefined;
  return img;
}

function sanitizeName(name, fallback = 'Player', max = 16) {
  const clean = String(name || '').replace(/[<>]/g, '').trim().slice(0, max);
  return clean || fallback;
}

function sanitizeSettings(s = {}) {
  const int = (v, min, max, d) => (Number.isInteger(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : d);
  const blinds = BLINDS[int(s.blindsLevel, 0, BLINDS.length - 1, 0)];
  return {
    lobbyName: sanitizeName(s.lobbyName, 'Game Night', 28),
    startingCash: int(s.startingCash, 500, 5000, B.STARTING_CASH),
    buyIn: int(s.buyIn, 100, 20000, 1000),
    smallBlind: blinds[0],
    bigBlind: blinds[1],
    blindsLevel: BLINDS.indexOf(blinds),
    goSalary: GO_OPTIONS.includes(Number(s.goSalary)) ? Number(s.goSalary) : B.GO_SALARY,
    theme: THEMES.includes(s.theme) ? s.theme : 'classic',
  };
}

class Room {
  constructor(code, io, settings) {
    this.code = code;
    this.io = io;
    this.settings = sanitizeSettings(settings);
    this.players = new Map();
    this.hostId = null;
    this.monopoly = null;
    this.poker = new PokerGame({ buyIn: this.settings.buyIn, smallBlind: this.settings.smallBlind, bigBlind: this.settings.bigBlind, currency: B.CURRENCY });
    this.pokerBank = new Map(); // chips kept when a player stands up
    this.chat = [];
    this.lastActive = Date.now();
  }

  get channel() { return `room:${this.code}`; }

  monopolyRunning() { return Boolean(this.monopoly && this.monopoly.phase !== 'over'); }
  inMonopoly(id) { const p = this.monopoly && this.monopoly.player(id); return Boolean(p && !p.bankrupt && this.monopolyRunning()); }

  publicPlayers() {
    return [...this.players.values()].map((p) => ({
      id: p.id, name: p.name, avatar: p.avatar, imageVersion: p.imageVersion,
      connected: p.connected, voice: p.voice, table: p.table, seat: p.seat,
    }));
  }

  broadcastRoom() {
    this.io.to(this.channel).emit('room', {
      code: this.code,
      hostId: this.hostId,
      settings: this.settings,
      monopolyStarted: Boolean(this.monopoly),
      players: this.publicPlayers(),
    });
  }

  broadcastMonopoly() {
    this.io.to(this.channel).emit('monopoly', this.monopoly ? this.monopoly.snapshot() : null);
  }

  /** Poker snapshots are per player (hole cards are private). */
  broadcastPoker() {
    this.players.forEach((p) => {
      if (p.connected) this.io.to(p.socketId).emit('poker', this.poker.snapshot(p.id));
    });
  }

  addPlayer({ clientId, name, avatar, image }, socket) {
    let p = this.players.get(clientId);
    if (p) {
      if (p.removeTimer) clearTimeout(p.removeTimer);
      p.socketId = socket.id;
      p.connected = true;
      p.name = sanitizeName(name || p.name);
      if (avatar) p.avatar = sanitizeAvatar(avatar);
      this.poker.setConnected(clientId, true);
    } else {
      if (this.players.size >= MAX_PLAYERS) throw new Error('Lobby is full');
      p = {
        id: clientId, socketId: socket.id, name: sanitizeName(name), avatar: sanitizeAvatar(avatar),
        image: sanitizeImage(image) || null, imageVersion: 0, connected: true, voice: false,
        table: null, seat: null, transform: null,
      };
      if (p.image) p.imageVersion = 1;
      this.players.set(clientId, p);
    }
    if (!this.hostId || !this.players.get(this.hostId)) this.hostId = clientId;
    this.lastActive = Date.now();
    return p;
  }

  // ---------- seating ----------
  seatTaken(table, seat) {
    return [...this.players.values()].some((o) => o.table === table && o.seat === seat);
  }

  sit(id, table, seat) {
    const p = this.players.get(id);
    if (!p) throw new Error('Not in this lobby');
    if (!['monopoly', 'poker'].includes(table)) throw new Error('Unknown table');
    const max = table === 'monopoly' ? MONOPOLY_SEATS : POKER_SEATS;
    if (!Number.isInteger(seat) || seat < 0 || seat >= max) throw new Error('Unknown seat');
    if (p.table === table && p.seat === seat) return;
    if (this.seatTaken(table, seat)) throw new Error('Someone is already sitting there');
    if (table === 'monopoly' && this.monopoly) throw new Error('A Monopoly game is running at that table');
    if (p.table) this.stand(id);
    if (table === 'poker') {
      const chips = this.pokerBank.has(id) ? this.pokerBank.get(id) : this.settings.buyIn;
      this.poker.sit(id, p.name, seat, chips);
      this.pokerBank.delete(id);
    }
    p.table = table;
    p.seat = seat;
  }

  stand(id) {
    const p = this.players.get(id);
    if (!p || !p.table) return;
    if (p.table === 'monopoly' && this.inMonopoly(id)) throw new Error("You're in a Monopoly game. Use Leave to quit it.");
    if (p.table === 'poker') {
      const chips = this.poker.leave(id);
      this.pokerBank.set(id, chips);
    }
    p.table = null;
    p.seat = null;
  }

  startMonopoly(id) {
    const p = this.players.get(id);
    if (!p || p.table !== 'monopoly') throw new Error('Sit at the Monopoly table first');
    if (this.monopoly) throw new Error('Game already started');
    const list = [...this.players.values()]
      .filter((o) => o.table === 'monopoly' && o.connected)
      .sort((a, b) => MONOPOLY_AROUND.indexOf(a.seat) - MONOPOLY_AROUND.indexOf(b.seat));
    if (list.length < 2) throw new Error('Need at least 2 players at the Monopoly table');
    this.monopoly = new Game(list.map((o) => ({ id: o.id, name: o.name, seat: o.seat })), { startingCash: this.settings.startingCash, goSalary: this.settings.goSalary });
    this.broadcastRoom();
    this.broadcastMonopoly();
  }

  resetMonopoly(id) {
    const p = this.players.get(id);
    if (!this.monopoly) throw new Error('No game to reset');
    if (this.monopolyRunning()) throw new Error('The game is still running');
    if (!p || (p.table !== 'monopoly' && id !== this.hostId)) throw new Error('Only players at the table can do that');
    this.monopoly = null;
    this.io.to(this.channel).emit('monopolyReset');
    this.broadcastRoom();
    this.broadcastMonopoly();
  }

  // ---------- presence ----------
  disconnect(id) {
    const p = this.players.get(id);
    if (!p) return;
    p.connected = false;
    p.voice = false;
    this.poker.setConnected(id, false);
    this.lastActive = Date.now();
    if (p.removeTimer) clearTimeout(p.removeTimer);
    p.removeTimer = setTimeout(() => {
      if (!p.connected && !this.inMonopoly(id)) this.remove(id);
    }, LOBBY_GRACE_MS);
    this.reassignHost();
    this.broadcastRoom();
    this.broadcastPoker();
  }

  remove(id) {
    const p = this.players.get(id);
    if (!p) return;
    if (p.removeTimer) clearTimeout(p.removeTimer);
    if (p.table === 'poker') this.poker.leave(id);
    if (this.monopoly) this.monopoly.removePlayer(id);
    this.players.delete(id);
    this.pokerBank.delete(id);
    this.io.to(this.channel).emit('playerLeft', { id });
    this.reassignHost();
    this.broadcastRoom();
    this.broadcastMonopoly();
    this.broadcastPoker();
  }

  reassignHost() {
    const host = this.players.get(this.hostId);
    if (host && host.connected) return;
    const next = [...this.players.values()].find((o) => o.connected);
    if (next) this.hostId = next.id;
  }

  isEmpty() { return ![...this.players.values()].some((p) => p.connected); }
}

class RoomManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
    setInterval(() => this.tick(), 1000).unref();
  }

  newCode() {
    let code;
    do {
      code = Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
    } while (this.rooms.has(code));
    return code;
  }

  create(settings) {
    const room = new Room(this.newCode(), this.io, settings);
    this.rooms.set(room.code, room);
    return room;
  }

  get(code) { return this.rooms.get(String(code || '').toUpperCase().trim()); }

  tick() {
    const now = Date.now();
    for (const room of this.rooms.values()) {
      if (room.monopoly && room.monopoly.tick()) room.broadcastMonopoly();
      if (room.poker.tick()) room.broadcastPoker();
      if (room.isEmpty() && now - room.lastActive > EMPTY_ROOM_TTL_MS) this.rooms.delete(room.code);
    }
  }
}

module.exports = { RoomManager, sanitizeAvatar, sanitizeImage, sanitizeName, EMOTES };
