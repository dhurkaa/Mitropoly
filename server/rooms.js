'use strict';

const { Game } = require('./game/engine');
const { PokerGame, POKER_SEATS } = require('./game/poker');
const { SessionBoard } = require('./session');
const { publicStats } = require('./store');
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
const DRINKS = ['beer', 'wine', 'cocktail', 'rakia', 'coffee', 'soda'];
const DRINK_SIPS = 8;
const SIP_GAP_MS = 1100;
/** Where you can order at the bar (room coordinates, a little generous). See room.js. */
const BAR_ZONE = { minX: -4.6, maxX: 4.6, minZ: -9.6, maxZ: -6.2 };
const VOICE_LINES = ['check', 'call', 'raise', 'allin', 'fold', 'win'];
const MAX_VOICE_CHARS = 360 * 1024; // base64 of a ~270 KB clip
const nearBar = (t) => Boolean(t && t.x >= BAR_ZONE.minX && t.x <= BAR_ZONE.maxX && t.z >= BAR_ZONE.minZ && t.z <= BAR_ZONE.maxZ);

/** "data:audio/webm;codecs=opus;base64,..." -> { type, buf }, or null if it isn't a short audio clip. */
function parseVoiceClip(data) {
  if (typeof data !== 'string' || data.length > MAX_VOICE_CHARS) return null;
  const m = /^data:(audio\/[a-z0-9.+-]+)((?:;[a-z0-9-]+=[a-z0-9.,+-]+)*);base64,([A-Za-z0-9+/]+=*)$/i.exec(data);
  if (!m) return null;
  const buf = Buffer.from(m[3], 'base64');
  if (buf.length < 64) return null;
  return { type: m[1].toLowerCase() + m[2], buf };
}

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
  /**
   * @param {object} store    PlayerStore: saved poker bankrolls (store.js)
   * @param {function} [seatedElsewhere]  (id, code) -> true if that lobby still has them at its poker table
   */
  constructor(code, io, settings, store, seatedElsewhere = () => false) {
    this.code = code;
    this.io = io;
    this.store = store;
    this.seatedElsewhere = seatedElsewhere;
    this.settings = sanitizeSettings(settings);
    this.players = new Map();
    this.hostId = null;
    this.monopoly = null;
    this.poker = new PokerGame({ buyIn: this.settings.buyIn, smallBlind: this.settings.smallBlind, bigBlind: this.settings.bigBlind, currency: B.CURRENCY });
    this.poker.onHandEnd = (summary) => this.onHandEnd(summary);
    this.session = new SessionBoard();
    this.createdAt = Date.now();
    this.boardKey = '';
    this.lineSeq = 0;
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
      drink: p.drink ? { type: p.drink.type, sips: p.drink.sips } : null,
      lines: Object.fromEntries(Object.entries(p.lines || {}).map(([k, v]) => [k, v.v])),
    }));
  }

  /** The session chalkboard: one row per player who has sat at the poker table in this lobby. */
  scoreboard() {
    return {
      since: this.createdAt,
      rows: this.session.view({ chipsOf: (id) => this.poker.seatChips(id), potOf: (id) => this.poker.inPot(id) }),
    };
  }

  broadcastRoom() {
    const scoreboard = this.scoreboard();
    this.boardKey = JSON.stringify(scoreboard.rows);
    this.io.to(this.channel).emit('room', {
      code: this.code,
      hostId: this.hostId,
      settings: this.settings,
      monopolyStarted: Boolean(this.monopoly),
      players: this.publicPlayers(),
      scoreboard,
    });
  }

  broadcastMonopoly() {
    this.io.to(this.channel).emit('monopoly', this.monopoly ? this.monopoly.snapshot() : null);
  }

  /** Poker snapshots are per player (hole cards and your own bankroll stats are private). */
  broadcastPoker() {
    this.players.forEach((p) => {
      if (p.connected) this.io.to(p.socketId).emit('poker', this.pokerView(p.id));
    });
    // The chalkboard only changes when a hand ends, someone rebuys or sits: send it with the room data.
    if (JSON.stringify(this.scoreboard().rows) !== this.boardKey) this.broadcastRoom();
  }

  pokerView(id) {
    const view = this.poker.snapshot(id);
    const rec = this.store.peek(id);
    if (rec) {
      const seated = this.poker.seatChips(id);
      view.me = { ...publicStats(rec), bankroll: seated === null ? rec.chips : seated };
    }
    return view;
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
        table: null, seat: null, transform: null, drink: null, lines: {}, peeking: false,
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

  async sit(id, table, seat) {
    const p = this.players.get(id);
    if (!p) throw new Error('Not in this lobby');
    if (!['monopoly', 'poker'].includes(table)) throw new Error('Unknown table');
    const max = table === 'monopoly' ? MONOPOLY_SEATS : POKER_SEATS;
    if (!Number.isInteger(seat) || seat < 0 || seat >= max) throw new Error('Unknown seat');
    if (p.table === table && p.seat === seat) return;
    if (this.seatTaken(table, seat)) throw new Error('Someone is already sitting there');
    if (table === 'monopoly' && this.monopoly) throw new Error('A Monopoly game is running at that table');
    if (p.table === 'monopoly' && this.inMonopoly(id)) throw new Error("You're in a Monopoly game. Use Leave to quit it.");
    if (table === 'poker') {
      if (p.sitting) throw new Error('One moment…');
      // Your saved bankroll comes with you to any poker table, in any lobby.
      p.sitting = true;
      let rec;
      try { rec = await this.store.load(id, p.secret); } finally { p.sitting = false; }
      if (this.players.get(id) !== p) throw new Error('Not in this lobby');
      if (p.table === table && p.seat === seat) return;
      if (this.seatTaken(table, seat)) throw new Error('Someone is already sitting there');
      const other = this.store.activeLobby(id);
      if (other && other !== this.code && this.seatedElsewhere(id, other)) throw new Error(`You're already playing poker in lobby ${other}. Stand up there first.`);
      if (p.table) this.stand(id);
      const chips = rec ? rec.chips : this.settings.buyIn;
      if (rec) this.store.update(id, { name: p.name });
      else this.store.create(id, p.secret, p.name, chips);
      this.poker.sit(id, p.name, seat, chips);
      this.store.setActive(id, this.code);
      this.session.sit(id, p.name, chips);
    } else if (p.table) this.stand(id);
    p.table = table;
    p.seat = seat;
  }

  stand(id) {
    const p = this.players.get(id);
    if (!p || !p.table) return;
    if (p.table === 'monopoly' && this.inMonopoly(id)) throw new Error("You're in a Monopoly game. Use Leave to quit it.");
    if (p.table === 'poker') this.leavePoker(id);
    p.table = null;
    p.seat = null;
  }

  /** Off the poker table: chips they put in this hand stay in the pot, the rest is saved. */
  leavePoker(id) {
    const p = this.players.get(id);
    const chips = this.poker.leave(id);
    this.store.update(id, { chips });
    if (this.store.activeLobby(id) === this.code) this.store.setActive(id, null);
    this.session.stand(id, chips);
    if (p) p.peeking = false;
  }

  /** Save what's in front of a seated poker player right now (e.g. they lost connection). */
  savePokerSeat(id) {
    const chips = this.poker.seatChips(id);
    if (chips !== null) this.store.update(id, { chips });
  }

  pokerAct(id, type, data) {
    const res = this.poker.act(id, type, data);
    if (res.ok && type === 'rebuy') {
      const rec = this.store.peek(id);
      if (rec) this.store.update(id, { rebuys: rec.rebuys + 1, chips: this.poker.seatChips(id) });
      this.session.rebuy(id, this.poker.buyIn);
    }
    return res;
  }

  /** A hand was decided: update everyone's saved bankroll and stats, and the session board. */
  onHandEnd(summary) {
    summary.players.forEach((pl) => {
      const rec = this.store.peek(pl.id);
      if (!rec) return;
      const patch = { handsPlayed: rec.handsPlayed + 1, totalWon: rec.totalWon + pl.won - pl.put };
      if (pl.won > 0) { patch.handsWon = rec.handsWon + 1; patch.biggestPot = Math.max(rec.biggestPot, pl.won); }
      if (pl.chips !== null) patch.chips = pl.chips; // players who left were saved when they stood up
      this.store.update(pl.id, patch);
    });
    this.session.handEnd(summary);
  }

  // ---------- drinks (cosmetic, free) ----------
  drink(id, { op, type } = {}) {
    const p = this.players.get(id);
    if (!p) throw new Error('Not in this lobby');
    let mode;
    if (op === 'get') {
      if (!DRINKS.includes(type)) throw new Error('The bartender has never heard of that one');
      if (p.drink) throw new Error('One drink at a time. Press X to put yours down first.');
      if (p.table || (p.transform && !nearBar(p.transform))) throw new Error('Walk up to the bar first');
      p.drink = { type, sips: DRINK_SIPS };
    } else if (op === 'sip') {
      if (!p.drink) throw new Error('Get a drink at the bar first');
      if (p.drink.sips <= 0) throw new Error('Your glass is empty. Press X to put it down.');
      const now = Date.now();
      if (now - (p.lastSip || 0) < SIP_GAP_MS) return;
      p.lastSip = now;
      p.drink.sips -= 1;
    } else if (op === 'drop') {
      if (!p.drink) return;
      type = p.drink.type;
      mode = !p.table && nearBar(p.transform) ? 'bar' : 'toss';
      p.drink = null;
    } else throw new Error('Unknown drink action');
    this.io.to(this.channel).emit('drinkFx', { id, op, type: type || p.drink.type, mode });
    this.broadcastRoom();
  }

  // ---------- poker voice lines ----------
  setVoiceLine(id, line, data) {
    const p = this.players.get(id);
    if (!p) throw new Error('Not in this lobby');
    if (!VOICE_LINES.includes(line)) throw new Error('Unknown voice line');
    if (data === null) delete p.lines[line];
    else {
      const clip = parseVoiceClip(data);
      if (!clip) throw new Error('Voice lines must be short audio clips (under 270 KB)');
      p.lines[line] = { ...clip, v: ++this.lineSeq };
    }
    this.broadcastRoom();
  }

  voiceClip(id, line) {
    const p = this.players.get(id);
    return (p && p.lines && p.lines[line]) || null;
  }

  /** Peeking at your hole cards: only "on/off" is shared, never the cards. */
  setPeek(id, on) {
    const p = this.players.get(id);
    on = Boolean(on) && Boolean(p && p.table === 'poker');
    if (!p || p.peeking === on) return;
    p.peeking = on;
    this.io.to(this.channel).emit('peek', { id, on });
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
    if (p.table === 'poker') { this.savePokerSeat(id); this.setPeek(id, false); }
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
    if (p.table === 'poker') this.leavePoker(id);
    if (this.monopoly) this.monopoly.removePlayer(id);
    this.players.delete(id);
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
  constructor(io, store) {
    this.io = io;
    this.store = store;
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
    const room = new Room(this.newCode(), this.io, settings, this.store, (id, code) => {
      const other = this.rooms.get(code);
      const p = other && other.players.get(id);
      return Boolean(p && p.table === 'poker');
    });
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

  /**
   * The server is stopping: hands in progress will never finish, so everyone seated at a poker
   * table keeps their stack plus what they had put into the pot.
   */
  async saveAll() {
    for (const room of this.rooms.values()) {
      room.players.forEach((p) => {
        const chips = p.table === 'poker' ? room.poker.seatChips(p.id) : null;
        if (chips !== null) room.store.update(p.id, { chips: chips + room.poker.inPot(p.id) });
      });
    }
    await this.store.close();
  }
}

module.exports = { Room, RoomManager, sanitizeAvatar, sanitizeImage, sanitizeName, EMOTES, DRINKS, VOICE_LINES, BAR_ZONE };
