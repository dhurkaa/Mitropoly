'use strict';

const NAMES = require('./game/names');
const { Game } = require('./game/engine');
const { PokerGame, POKER_SEATS } = require('./game/poker');
const { DartsGame } = require('./game/darts');
const { OkeyTable, OKEY_SEATS } = require('./game/okey');
const { BlackjackTable, BLACKJACK_SEATS, SPEEDS } = require('./game/blackjack');
const { SpyTable, SPY_SEATS } = require('./game/spy');
const { WerewolfTable, WEREWOLF_SEATS } = require('./game/werewolf');
const { LiarsTable, LIARS_SEATS } = require('./game/liars');
const { PoolTable, POOL_SEATS } = require('./game/pool');
const DB = require('./game/dartsBoard');
const SPOTS = require('./game/roomSpots');
const { sendState } = require('./diff');
const { SessionBoard } = require('./session');
const { publicStats } = require('./store');
const LOOKS = require('./game/looks');
const B = require('./game/board');
const BOARDS = require('./game/boards');
const PD = require('./game/progressData');
const { Progress, SPIN_MS } = require('./progress');
const { Creator } = require('./creator');
const { ClubLife } = require('./clubLife');
const { Raid } = require('./raid');
const { Fame } = require('./fame');
const { Bounties } = require('./bounty');
const { SideBets } = require('./sidebets');
const held = require('./held');
const { findBlocked, blockedOnBoard } = require('./words');
const { HIDE_AT } = require('./safety');
const { checkPack } = require('./friendsPack');
const { hookProgress, hookTycoon } = require('./progressHooks');

const MAX_PLAYERS = 8 + 8 + 4; // every table full
const TYCOON_SEATS = 8;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LOBBY_GRACE_MS = 3 * 60 * 1000; // a phone call, a locked screen: the seat waits this long
const EMPTY_ROOM_TTL_MS = 30 * 60 * 1000;
const MAX_IMAGE_CHARS = 200 * 1024;
const TYCOON_AROUND = [0, 1, 6, 7, 4, 5, 2, 3]; // turn order goes around the table
const EMOTES = ['wave', 'dance', 'laugh', 'facepalm', 'cheer', 'clap'];
const BLINDS = [[5, 10], [10, 20], [25, 50], [50, 100]];
const GO_OPTIONS = [0, 100, 150, 200, 300, 400]; // 0: the board's own payday salary
const THEMES = ['classic', 'speakeasy', 'neon', 'chalet', 'tavern', 'night', 'casino']; // the looks are in public/js/interior.js
const SOBER_MS = 3 * 60 * 1000;
const TIPSY_FROM = 2.5;          // the third glass does it
const DRINKS = ['beer', 'wine', 'cocktail', 'rakia', 'coffee', 'soda'];
const DRINK_SIPS = 8;
const SIP_GAP_MS = 1100;
/** Where you can order at the bar (room coordinates, a little generous). See room.js. */
const BAR_ZONE = { minX: -4.6, maxX: 4.6, minZ: -9.6, maxZ: -6.2 };
const VOICE_LINES = ['check', 'call', 'raise', 'allin', 'fold', 'win', 'okey', 'liar', 'survived'];
const TABLES = { tycoon: TYCOON_SEATS, poker: POKER_SEATS, okey: OKEY_SEATS, blackjack: BLACKJACK_SEATS, spy: SPY_SEATS, werewolf: WEREWOLF_SEATS, liars: LIARS_SEATS, pool: POOL_SEATS };
/** The tables built on tableGame.js: they share seating, timers, snapshots and one socket event. */
const CLUB = ['blackjack', 'spy', 'werewolf', 'liars', 'pool'];
const CLUB_NAMES = { blackjack: 'Blackjack', spy: `the ${NAMES.spy} table`, werewolf: 'Werewolf', liars: NAMES.liars, pool: 'the pool table' };
const TIPS = [5, 10, 25];
/** The cigarette machine stands against the north wall, left of the bar. See room.js. */
const CIG_ZONE = { minX: -7.3, maxX: -5.0, minZ: -10.9, maxZ: -8.9 };
const PACK = 20;
const SMOKE_MS = 3 * 60 * 1000;
const FINISH_MS = 6000;          // the "put it out / flick it" choice
const FLICK_GAP_MS = 20 * 1000;  // one flick every 20 seconds
const ASHTRAY_REACH = 1.6;       // standing this close to an ashtray, you can grind it out there
const FLICK_RANGE = 7;           // heads and drinks within this distance can get hit
const DRINK_NAMES = { beer: 'beer', wine: 'wine', cocktail: 'cocktail', rakia: 'rakia', coffee: 'coffee', soda: 'soda' };
const PUFF_GAP_MS = 1200;
const OFFER_GAP_MS = 4000;
const OFFER_TTL_MS = 20000;
const GIFT_RANGE = 2.6; // metres (a little more than the 2 m in the prompt: positions lag)
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_REBUY_WAITS = [5, 15, 30];
const REFILL = 10000;             // Maka the game's creator gets each time they ask
const REFILL_MAX = 1000000000;    // (the database keeps whole numbers up to about two billion)
const inZone = (z, t) => Boolean(t && t.x >= z.minX && t.x <= z.maxX && t.z >= z.minZ && t.z <= z.maxZ);

/**
 * Minutes to wait after the n-th rebuy in a row (n >= 1): the host's list (default 5, 15, 30),
 * then doubling after the last entry, never more than 24 hours.
 */
function rebuyWaitMs(n, waits = DEFAULT_REBUY_WAITS) {
  const list = waits && waits.length ? waits : DEFAULT_REBUY_WAITS;
  const last = list[list.length - 1];
  const min = n <= list.length ? list[n - 1] : last * 2 ** (n - list.length);
  return Math.min(24 * 60, min) * 60 * 1000;
}

function sanitizeWaits(v) {
  const raw = Array.isArray(v) ? v : String(v ?? '').split(/[\s,;]+/);
  const list = raw.filter((x) => x !== '' && x !== null && x !== undefined).map(Number).filter((n) => Number.isFinite(n) && n >= 0).map((n) => Math.min(1440, Math.round(n))).slice(0, 10);
  return list.length ? list : [...DEFAULT_REBUY_WAITS];
}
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
function sanitizeAvatar(given) {
  const a = LOOKS.upgradeLook(given);
  const out = {};
  Object.entries(LOOKS.COLORS).forEach(([k, d]) => { out[k] = typeof a[k] === 'string' && HEX.test(a[k]) ? a[k] : d; });
  Object.entries(LOOKS.OPTIONS).forEach(([k, list]) => { out[k] = list.includes(a[k]) ? a[k] : list[0]; });
  const num = (v, min, max, d) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : d);
  out.noseSize = num(a.noseSize, 0.5, 1.8, LOOKS.DEFAULT.noseSize);
  out.height = num(a.height, 0.85, 1.2, LOOKS.DEFAULT.height);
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

/** House rules of the newer tables. */
function clubSettings(s = {}) {
  const int = (v, min, max, d) => (v !== '' && v !== null && Number.isInteger(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : d);
  const bjMin = int(s.bjMin, 1, 1000, 10);
  return {
    bjMin,
    bjMax: Math.max(bjMin, int(s.bjMax, 1, 20000, 500)),
    bjSurrender: s.bjSurrender !== false,
    dealerSpeed: SPEEDS[s.dealerSpeed] ? s.dealerSpeed : 'normal',
    dealerLook: ['classic', 'bordeaux', 'royal'].includes(s.dealerLook) ? s.dealerLook : 'classic',
    skipShuffle: s.skipShuffle === true,
    liarsFee: int(s.liarsFee, 0, 10000, 0),
    spyMinutes: int(s.spyMinutes, 2, 20, 8),
    wolves: int(s.wolves, 0, 5, 0), // 0: by the number of players
    wolfMinutes: int(s.wolfMinutes, 1, 15, 4),
    humanNarrator: s.humanNarrator === true,
    poolFee: int(s.poolFee, 0, 10000, 0),
    poolClock: [0, 30, 60].includes(Number(s.poolClock)) && s.poolClock !== '' && s.poolClock !== null ? Number(s.poolClock) : 30,
    poolRace: [1, 3, 5].includes(Number(s.poolRace)) ? Number(s.poolRace) : 1,
    poolHelp: ['full', 'short', 'off'].includes(s.poolHelp) ? s.poolHelp : 'short',
    poolOpening: s.poolOpening === 'lag' ? 'lag' : 'coin',
    poolBreaks: s.poolBreaks === 'winner' ? 'winner' : 'alternate',
    poolEight: s.poolEight === 'win' ? 'win' : 'rerack',
    poolKitchen: s.poolKitchen !== false,
    poolSwerve: s.poolSwerve !== false,
    poolLift: s.poolLift === true,
  };
}

function sanitizeSettings(s = {}) {
  const int = (v, min, max, d) => (Number.isInteger(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : d);
  const blinds = BLINDS[int(s.blindsLevel, 0, BLINDS.length - 1, 0)];
  const open = s.public === true;
  const lobbyName = sanitizeName(s.lobbyName, 'Game Night', 28);
  return {
    // Public: anybody can find it in the menu. Chosen when the lobby is opened and never changed
    // afterwards, so nobody who came to a private one ends up among strangers.
    public: open,
    lobbyName: open && findBlocked(lobbyName).length ? 'Game Night' : lobbyName,
    startingCash: int(s.startingCash, 500, 5000, B.STARTING_CASH),
    buyIn: int(s.buyIn, 100, 20000, 1000),
    smallBlind: blinds[0],
    bigBlind: blinds[1],
    blindsLevel: BLINDS.indexOf(blinds),
    goSalary: GO_OPTIONS.includes(Number(s.goSalary)) ? Number(s.goSalary) : 0,
    // Who may change the Mitro Tycoon board before a game: the host, or anyone seated at the table.
    boardPicker: s.boardPicker === 'seated' ? 'seated' : 'host',
    theme: THEMES.includes(s.theme) ? s.theme : 'classic',
    rebuyWaits: sanitizeWaits(s.rebuyWaits),
    cigPrice: int(s.cigPrice, 0, 10000, 50),
    dartsFee: int(s.dartsFee, 0, 10000, 0),
    entrances: s.entrances !== false,
    happyHour: s.happyHour !== false,
    outages: s.outages !== false,
    tipsy: s.tipsy !== false,                  // three drinks: you sway a little
    sideBets: [0, 50, 100, 250, 500].includes(Number(s.sideBets ?? 100)) ? Number(s.sideBets ?? 100) : 100, // the largest bet on a match, 0: none
    raids: ['on', 'fake', 'off'].includes(s.raids) ? s.raids : 'on',
    raidReal: int(s.raidReal, 0, 100, 33),     // how many of 100 raids are real
    raidLuck: int(s.raidLuck, 0, 100, 20),     // everybody hid: how likely it is that they take somebody anyway
    raidMinutes: [2, 5, 10, 15].includes(Number(s.raidMinutes)) ? Number(s.raidMinutes) : 5,
    raidFine: [0, 5, 10].includes(Number(s.raidFine)) ? Number(s.raidFine) : 0,
    raidGap: int(s.raidGap, 30, 240, 30),
    ...clubSettings(s),
  };
}

const fmtWait = (ms) => {
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};

class Room {
  /**
   * @param {object} store    PlayerStore: saved poker bankrolls (store.js)
   * @param {function} [seatedElsewhere]  (id, code) -> 'poker' | 'Okey for Maka' if that lobby has them at a money table
   * @param {Creator} [creator]  the creator password (creator.js), one for all lobbies
   * @param {Safety} [safety]    reports and bans (safety.js); without it reports count in this lobby only
   */
  constructor(code, io, settings, store, seatedElsewhere = () => false, creator = new Creator(), safety = null) {
    this.creator = creator;
    this.safety = safety;
    this.reports = new Map(); // player -> who reported their character here
    this.out = new Set();     // removed by the host of a public lobby: they can't come straight back
    this.pack = null;         // a Friends Pack (friendsPack.js): { name, posters }
    this.code = code;
    this.io = io;
    this.store = store;
    this.seatedElsewhere = seatedElsewhere;
    this.settings = sanitizeSettings(settings);
    this.players = new Map();
    // The board on the Mitro Tycoon table: { source: 'template:tycoon' | 'BRD-XXXX', spec, compiled }.
    // A game copies it when it starts, so later edits or changes never reach a running game.
    this.board = { source: 'template:tycoon', spec: BOARDS.tycoon(), compiled: BOARDS.DEFAULT, by: null };
    this.hostId = null;
    this.tycoon = null;
    this.now = () => Date.now();
    this.lag = 0;         // how long the games have stood still so far (police raids)
    this.frozenAt = 0;
    const gameNow = () => this.gameNow();
    this.poker = new PokerGame({ now: gameNow, buyIn: this.settings.buyIn, smallBlind: this.settings.smallBlind, bigBlind: this.settings.bigBlind, currency: B.CURRENCY });
    this.poker.onHandEnd = (summary) => this.onHandEnd(summary);
    this.session = new SessionBoard();
    this.createdAt = Date.now();
    this.boardKey = '';
    this.lineSeq = 0;
    this.chat = [];
    this.lastActive = Date.now();
    this.offers = new Map(); // gift offers waiting for an answer
    this.trays = SPOTS.ASHTRAYS.map(() => 0); // butts in each ashtray: they fill up during the night
    this.offerSeq = 0;
    // Darts at the east wall; entry fees come out of the Maka wallet.
    this.darts = new DartsGame({
      now: gameNow,
      bank: {
        charge: (id, amount) => this.spend(id, amount, 'the entry fee'),
        give: (id, amount) => this.adjustWallet(id, amount),
      },
      // 21 personal bests (highest total, in points and in marks) live in the player's saved record.
      bests: {
        get: (id, kind) => { const rec = this.record(id); const v = rec && rec[kind === 'marks' ? 'darts21Marks' : 'darts21Points']; return v > 0 ? v : null; },
        set: (id, kind, total) => { if (this.record(id)) this.store.update(id, { [kind === 'marks' ? 'darts21Marks' : 'darts21Points']: total }); },
      },
    });
    // The Okey table; Okey 101 tables play for Maka from the wallet.
    this.okey = new OkeyTable({
      now: gameNow,
      bank: {
        balance: (id) => this.walletOf(id) ?? 0,
        take: (id, amount) => { const n = Math.max(0, Math.min(amount, this.walletOf(id) ?? 0)); if (n) this.adjustWallet(id, -n); return n; },
        give: (id, amount) => { if (amount > 0) this.adjustWallet(id, amount); },
      },
    });
    this.buildClub();
    this.owed = new Map(); // id -> Maka that waits for the end of their hand
    this.vipGuests = new Map(); // guest -> the Diamond member who brought them
    this.progress = new Progress({
      record: (id) => this.record(id), save: (id, patch) => this.store.update(id, patch), now: () => this.now(), lag: () => this.now() - this.gameNow(),
      pay: (id, n) => this.credit(id, n),
      tell: (id, msg) => { const p = this.players.get(id); if (p && p.connected) this.io.to(p.socketId).emit('progress', msg); if (msg.t === 'level') this.broadcastRoom(); },
      cheer: (msg) => this.io.to(this.channel).emit('progress', msg),
    });
    hookProgress(this);
    this.entrances = []; // who is still to be announced
    this.life = new ClubLife(this);
    this.raid = new Raid(this);
    this.fame = new Fame(this);
    this.bounties = new Bounties(this);
    this.sideBets = new SideBets(this);
    this.okey.onBroke = (id) => {
      const p = this.players.get(id);
      if (p && p.table === 'okey') { this.stand(id); this.notice(id, `You need ${this.okey.stake()} Maka to stay at this Okey table.`); }
    };
  }

  /** The newer tables. Bets go through spend(), so every rule about when you may spend Maka applies. */
  buildClub() {
    const now = () => this.gameNow();
    const bank = (what) => ({
      balance: (id) => this.walletOf(id) ?? 0,
      take: (id, n) => { this.spend(id, n, what); this.syncActive(id, true); },
      give: (id, n) => { if (n > 0) this.adjustWallet(id, n); },
    });
    this.club = {
      blackjack: new BlackjackTable({ now, bank: bank('that bet') }),
      spy: new SpyTable({ now }),
      werewolf: new WerewolfTable({ now }),
      liars: new LiarsTable({ now, bank: bank('the buy-in') }),
      pool: new PoolTable({ now, bank: bank('the stake') }),
    };
    // The recording of a shot goes out once, on its own: it is far bigger than a snapshot.
    this.club.pool.onShot = (rec) => this.broadcastShot(rec);
    this.tips = {}; // table -> Maka in the dealer's tip box tonight
    this.applyClubSettings();
  }

  applyClubSettings() {
    const s = this.settings;
    this.club.blackjack.configure({ min: s.bjMin, max: s.bjMax, surrender: s.bjSurrender, speed: s.dealerSpeed, skipShuffle: s.skipShuffle });
    this.poker.configure({ speed: SPEEDS[s.dealerSpeed], skipShuffle: s.skipShuffle });
    this.club.spy.configure({ minutes: s.spyMinutes });
    this.club.werewolf.configure({ wolves: s.wolves, minutes: s.wolfMinutes, human: s.humanNarrator });
    this.club.liars.buyIn = s.liarsFee;
    this.club.pool.configure({ fee: s.poolFee, clock: s.poolClock, race: s.poolRace, help: s.poolHelp, opening: s.poolOpening, nextBreak: s.poolBreaks, eight: s.poolEight, kitchen: s.poolKitchen, swerve: s.poolSwerve, lift: s.poolLift });
  }

  // ---------- the games' clock ----------
  /** Time at the tables: it stands still during a police raid, and so does every timer. */
  gameNow() { return (this.frozenAt || this.now()) - this.lag; }
  freeze() { if (!this.frozenAt) this.frozenAt = this.now(); }
  thaw() {
    if (!this.frozenAt) return;
    this.lag += this.now() - this.frozenAt;
    this.frozenAt = 0;
    this.broadcastTycoon(); this.broadcastPoker(); this.broadcastDarts(); this.broadcastOkey();
    CLUB.forEach((n) => this.broadcastClub(n));
  }
  /** Nobody plays while the police are about. */
  notNow() { if (this.frozenAt) throw new Error('Nobody moves: the police are here!'); }

  /** Is there Maka on the table in front of them? (For the police.) */
  gambling(id) {
    const g = this.darts.game;
    return Boolean(this.poker.seatChips(id) !== null || this.moneyAt(id) || (g && g.fee && this.darts.isPlaying(id)));
  }

  /** What this player has Maka riding on at the newer tables, or null. Counts after standing up too: the hand is played out. */
  clubStake(id) {
    if (this.club.blackjack.atStake(id)) return 'Blackjack';
    if (this.club.liars.atStake(id)) return NAMES.liars;
    if (this.club.pool.atStake(id)) return 'the pool table';
    return null;
  }

  /** While Maka is on one of those tables, this lobby owns the wallet (see busyElsewhere). */
  syncActive(id, staking = false) {
    if (staking || this.clubStake(id)) this.store.setActive(id, this.code);
    else if (this.store.activeLobby(id) === this.code && !this.moneyTable(id)) this.store.setActive(id, null);
  }

  /** Poker, or an Okey table for Maka that is running: false if neither. */
  moneyTable(id) {
    const p = this.players.get(id);
    if (!p) return false;
    if (p.table === 'poker') return 'poker';
    return p.table === 'okey' && this.okey.config.mode === 'maka' && ['playing', 'between'].includes(this.okey.phase) ? 'Okey for Maka' : false;
  }

  /** Why another lobby can't touch this player's wallet right now. */
  moneyAt(id) { return this.moneyTable(id) || this.clubStake(id) || false; }

  clubView(name, id) {
    const view = this.club[name].snapshot(id);
    if (name === 'blackjack') view.tips = this.tips.blackjack || 0;
    return view;
  }

  /** Everybody in the room plays this back. The tracks go out as one block of 16-bit numbers (Socket.IO refuses a message with more than 10 blocks); `parts` says whose is whose. */
  broadcastShot(rec) {
    const list = Object.entries(rec.tracks);
    const parts = list.map(([n, t]) => [Number(n), t.length]);
    const tracks = Buffer.from(Int16Array.from(list.flatMap(([, t]) => t)).buffer);
    this.io.to(this.channel).emit('poolShot', { ...rec, parts, tracks }); // not through broadcast(): phones would get a diff
  }

  /** One snapshot per player: hands, roles and the spy's secret only go to their owner. */
  broadcastClub(name) {
    this.players.forEach((p) => { if (p.connected) this.push(p, name, this.clubView(name, p.id)); });
  }

  /** Maka that was won outside the games. In a poker hand, nothing is added to a stack: it waits. */
  credit(id, n) {
    if (!(n > 0)) return;
    const hp = this.poker.handPlayer(id);
    if (hp && this.poker.phase === 'playing') this.owed.set(id, (this.owed.get(id) || 0) + n); else this.adjustWallet(id, n);
  }

  payOwed(id) { const n = this.owed.get(id); if (n) { this.owed.delete(id); this.adjustWallet(id, n); } }

  /** Somebody won a game: their victory move, when the screens have got there. */
  celebrate(id, at = 0) {
    const p = this.players.get(id);
    if (!p) return;
    this.progress.say(null, { t: 'victory', id, fx: (PD.cosmetic(this.progress.card(id).look.victory) || { look: { fx: 'cheer' } }).look.fx }, at);
  }

  /** A turn at the wheel by the bar. */
  spinWheel(id) {
    const p = this.players.get(id);
    if (!p || p.table) throw new Error('Stand up first');
    if (p.transform && Math.hypot(p.transform.x - SPOTS.WHEEL.x, p.transform.z - SPOTS.WHEEL.z) > 3.2) throw new Error('Walk up to the wheel first');
    if (this.now() < (this.wheelUntil || 0)) throw new Error('The wheel is still turning');
    const stop = this.progress.spin(id);
    this.wheelUntil = this.now() + SPIN_MS + 500;
    this.io.to(this.channel).emit('wheel', { id, stop, ms: SPIN_MS });
    return { stop };
  }

  // ---------- the VIP Lounge ----------
  isVip(id) { return PD.tierOf(this.progress.card(id).level).id === 'diamond' || this.vipGuests.has(id); }
  /** A Diamond member brings one guest at a time. */
  bringGuest(id, guest) {
    if (PD.tierOf(this.progress.card(id).level).id !== 'diamond') throw new Error('Only Diamond members can bring a guest');
    const o = this.players.get(guest);
    if (!o || guest === id) throw new Error('Pick another player');
    [...this.vipGuests].forEach(([g, by]) => { if (by === id) this.vipGuests.delete(g); });
    this.vipGuests.set(guest, id);
    this.notice(guest, `💎 ${this.players.get(id).name} put you on the list: the VIP Lounge is open to you`);
    this.broadcastRoom();
  }

  clubAct(id, table, type, data) {
    const p = this.players.get(id);
    if (!CLUB.includes(table)) throw new Error('Unknown table');
    const g = this.club[table];
    this.notNow();
    // Werewolf ghosts may walk around, but nothing else is played standing up.
    if (!p || p.table !== table) throw new Error(`Sit at ${CLUB_NAMES[table]} first`);
    const res = g.act(id, type, data);
    if (!res.ok) throw new Error(res.error);
    this.afterClub(table);
  }

  afterClub(name) {
    if (name === 'blackjack' || name === 'liars' || name === 'pool') this.players.forEach((p) => { if (this.store.activeLobby(p.id) === this.code) this.syncActive(p.id); });
    this.broadcastClub(name);
  }

  /** Several times a second: the dealer and the narrator work in fractions of a second. */
  tickClub() {
    CLUB.forEach((name) => { if (this.club[name].tick()) this.afterClub(name); });
  }

  /** A tip for the dealer at the poker or Blackjack table. */
  tipDealer(id, amount) {
    const p = this.players.get(id);
    const table = p && p.table;
    if (table !== 'poker' && table !== 'blackjack') throw new Error('Sit at a table with a dealer first');
    if (!TIPS.includes(amount)) throw new Error('Tip 5, 10 or 25 Maka');
    this.spend(id, amount, 'a tip');
    this.tips[table] = (this.tips[table] || 0) + amount;
    this.progress.add(id, 'so.tips');
    this.io.to(this.channel).emit('tip', { id, table, amount, total: this.tips[table] });
  }

  notice(id, text) {
    const p = this.players.get(id);
    if (p && p.connected) this.io.to(p.socketId).emit('notice', { text });
  }

  get channel() { return `room:${this.code}`; }

  tycoonRunning() { return Boolean(this.tycoon && this.tycoon.phase !== 'over'); }
  inTycoon(id) { const p = this.tycoon && this.tycoon.player(id); return Boolean(p && !p.bankrupt && this.tycoonRunning()); }

  publicPlayers() {
    return [...this.players.values()].map((p) => ({
      id: p.id, name: p.name, avatar: this.hidden(p) ? sanitizeAvatar(null) : p.avatar, imageVersion: p.imageVersion, hidden: this.hidden(p),
      connected: p.connected, voice: p.voice, voiceTable: Boolean(p.voiceTable), table: p.table, seat: p.seat,
      drink: p.drink ? { type: p.drink.type, sips: p.drink.sips, cloudy: Boolean(p.drink.cloudy) } : null,
      smoke: p.smoke ? { age: this.now() - p.smoke.since, puffs: p.smoke.puffs, finishing: Boolean(p.smoke.finishAt) } : null,
      jail: p.jail ? Math.max(0, p.jail - this.now()) : 0, cuffed: Boolean(this.progress.locked(p.id)),
      tipsy: this.tipsy(p), asleep: Boolean(p.asleep && p.connected), bounty: this.bounties.on(p.id),
      lines: Object.fromEntries(Object.entries(p.lines || {}).map(([k, v]) => [k, v.v])),
      ...this.progress.card(p.id), vip: this.isVip(p.id),
    }));
  }

  /** The session chalkboard: one row per player who has sat at the poker table in this lobby. */
  scoreboard() {
    return {
      since: this.createdAt,
      rows: this.session.view({ chipsOf: (id) => this.poker.seatChips(id), potOf: (id) => this.poker.inPot(id) }),
    };
  }

  /** The players' sockets that asked for patches instead of whole states (phones, see diff.js). */
  diffSockets() {
    const all = this.io.sockets && this.io.sockets.sockets;
    if (!all) return [];
    return [...this.players.values()].filter((p) => p.connected).map((p) => all.get(p.socketId)).filter((s) => s && s.data.diffs);
  }

  /** Same state for everybody in the lobby. */
  broadcast(name, state) {
    const phones = this.diffSockets();
    if (!phones.length) { this.io.to(this.channel).emit(name, state); return; }
    this.io.to(this.channel).except(phones.map((s) => s.id)).emit(name, state);
    phones.forEach((s) => sendState(s, name, state));
  }

  /** A state only this player may see. */
  push(p, name, state) {
    const all = this.io.sockets && this.io.sockets.sockets;
    const s = all && all.get(p.socketId);
    if (s && s.data.diffs) sendState(s, name, state); else this.io.to(p.socketId).emit(name, state);
  }

  broadcastRoom() {
    const scoreboard = this.scoreboard();
    this.boardKey = JSON.stringify(scoreboard.rows);
    this.broadcast('room', {
      code: this.code,
      hostId: this.hostId,
      settings: this.settings,
      life: this.life.state(),
      tycoonStarted: Boolean(this.tycoon),
      pack: this.pack,
      players: this.publicPlayers(),
      scoreboard,
      trays: this.trays,
    });
    this.players.forEach((p) => this.sendWallet(p.id));
  }

  broadcastDarts() { this.broadcast('darts', this.darts.snapshot()); }

  /** Okey snapshots are per player: each client only gets its own rack. */
  broadcastOkey() {
    this.players.forEach((p) => { if (p.connected) this.push(p, 'okey', this.okey.snapshot(p.id)); });
  }

  broadcastTycoon() {
    this.broadcast('tycoon', this.tycoon ? this.tycoon.snapshot() : null);
  }

  /** Poker snapshots are per player (hole cards and your own bankroll stats are private). */
  broadcastPoker() {
    this.players.forEach((p) => {
      if (p.connected) this.push(p, 'poker', this.pokerView(p.id));
    });
    // The chalkboard only changes when a hand ends, someone rebuys or sits: send it with the room data.
    if (JSON.stringify(this.scoreboard().rows) !== this.boardKey) this.broadcastRoom();
  }

  pokerView(id) {
    const view = this.poker.snapshot(id);
    const rec = this.record(id);
    if (rec) {
      const seated = this.poker.seatChips(id);
      view.me = { ...publicStats(rec), bankroll: seated === null ? rec.chips : seated, ...this.rebuyInfo(rec) };
    }
    return view;
  }

  /** Time left before this player may rebuy (ms), and how long the wait after the next rebuy will be. */
  rebuyInfo(rec) {
    if (this.isCreator(rec.id)) return { rebuyIn: 0, nextRebuyWait: 0 };
    const now = this.now();
    const streak = now - (rec.lastRebuyAt || 0) >= DAY_MS ? 0 : rec.rebuyStep || 0;
    return { rebuyIn: Math.max(0, (rec.rebuyReadyAt || 0) - now), nextRebuyWait: rebuyWaitMs(streak + 1, this.settings.rebuyWaits) };
  }

  // ---------- the game's creator ----------
  /** Someone who gave the creator password (creator.js). record(): never somebody who only borrowed the ID. */
  isCreator(id) { return this.creator.knows(this.record(id)); }
  /** The creator password, typed in Settings: this player is the creator from now on, in every lobby. */
  async unlockCreator(id, password) {
    await this.needRecord(id);
    await this.creator.check(password);
    const p = this.progress.of(id);
    if (!p) throw new Error('Not in this lobby'); // (they left in the meantime)
    p.creator = this.creator.mark(id);
    this.progress.keep(id, p);
    this.progress.makeDiamond(id);
    this.creatorChanged(id);
  }
  /** Off again on this device. The level stays. */
  lockCreator(id) {
    const p = this.progress.of(id);
    if (!p || !p.creator) return;
    delete p.creator;
    this.progress.keep(id, p);
    this.creatorChanged(id);
  }
  creatorChanged(id) {
    this.sendWallet(id);
    this.broadcastRoom(); // the level on their name
    if (this.poker.seatOf(id) >= 0) this.broadcastPoker(); // the wait for a rebuy
  }
  /** More Maka, as often as they like. Returns what they have now. */
  refill(id) {
    if (!this.isCreator(id)) throw new Error('Only the creator of the game can do that');
    const block = this.spendBlock(id);
    if (block) throw new Error(block);
    if (this.walletOf(id) + REFILL > REFILL_MAX) throw new Error('Your wallet is full');
    this.adjustWallet(id, REFILL);
    if (this.poker.seatOf(id) >= 0) { this.poker.wake(); this.broadcastPoker(); }
    return this.walletOf(id);
  }

  // ---------- wallet (the saved poker bankroll, in Maka) ----------
  /** Load (or start) this player's saved record. Called when they join. */
  async loadWallet(id) {
    const p = this.players.get(id);
    if (!p) return null;
    try {
      const rec = await this.store.ensure(id, p.secret, p.name, this.settings.buyIn);
      p.walletError = null;
      p.walletDenied = false;
      held.restore(this, id);
      this.sendWallet(id);
      if (!p.announced) { p.announced = true; this.broadcastRoom(); if (this.settings.entrances) this.entrances.push(id); } // (level and title are known now)
      return rec;
    } catch (err) {
      p.walletError = err.message;
      // Someone else's saved ID: nothing in this lobby may read or spend that record (see record()).
      p.walletDenied = err.code === 'KEY_MISMATCH';
      this.sendWallet(id);
      return null;
    }
  }

  /**
   * The saved record of a player, for everything that reads or spends it. Never the record of an
   * ID that joined with the wrong key: the store's cache is shared by every lobby, so without
   * this check a stranger could spend someone's Maka just by knowing their (public) player ID.
   */
  record(id) {
    const p = this.players.get(id);
    return p && p.walletDenied ? null : this.store.peek(id);
  }

  async needRecord(id) {
    const p = this.players.get(id);
    if (!p) throw new Error('Not in this lobby');
    if (p.walletDenied) throw new Error(p.walletError || 'That player ID belongs to someone else');
    const rec = this.record(id) || (await this.store.ensure(id, p.secret, p.name, this.settings.buyIn));
    return rec;
  }

  /** Maka right now: the stack in front of them at this poker table, otherwise the saved bankroll. */
  walletOf(id) {
    const rec = this.record(id);
    if (!rec) return null;
    const seated = this.poker.seatChips(id);
    return seated === null ? rec.chips : seated;
  }

  sendWallet(id) {
    const p = this.players.get(id);
    if (!p || !p.connected) return;
    const rec = this.record(id);
    this.io.to(p.socketId).emit('wallet', rec ? {
      maka: this.walletOf(id), cigarettes: rec.cigarettes, packs: rec.packs, ...this.rebuyInfo(rec), ...(this.isCreator(id) ? { refill: REFILL } : {}), creator: this.creator.on, // (is there a password to type?)
      locked: this.progress.locked(id) ? this.progress.locked(id).until - this.now() : 0,
    } : { maka: null, cigarettes: 0, packs: 0, error: p.walletError || null });
  }

  /** Playing for Maka in another lobby (poker, or an Okey 101 table): that lobby owns the wallet. */
  busyElsewhere(id) {
    const other = this.store.activeLobby(id);
    return other && other !== this.code && this.seatedElsewhere(id, other) ? other : null;
  }

  busyMessage(id, other) {
    const what = this.seatedElsewhere(id, other);
    return `You're already playing ${what === 'poker' ? 'poker' : what} in lobby ${other}. Stand up there first.`;
  }

  /** Why this player can't spend Maka right now, or null. */
  spendBlock(id) {
    const l = this.progress.locked(id);
    if (l) return `🔒 Your Maka is in the evidence locker (${fmtWait(l.until - this.now())})`;
    const hp = this.poker.handPlayer(id);
    if (hp && this.poker.phase === 'playing' && !hp.folded) return 'Wait until your poker hand is over';
    if (this.okey.inRound(id) && this.okey.config.mode === 'maka') return 'Wait until your Okey round is over';
    const other = this.busyElsewhere(id);
    if (other) return `You're playing ${this.seatedElsewhere(id, other)} in lobby ${other}: spend your Maka there`;
    return null;
  }

  /** Change the wallet; seated at poker here, it's the stack in front of them. */
  adjustWallet(id, delta) {
    const rec = this.record(id);
    if (!rec || !delta) return;
    const s = this.poker.seatOf(id);
    if (s >= 0) {
      this.poker.seats[s].chips += delta;
      this.session.shift(id, delta); // not a poker win or loss
      this.store.update(id, { chips: this.poker.seats[s].chips });
    } else this.store.update(id, { chips: rec.chips + delta });
    this.sendWallet(id);
  }

  /** Take `amount` Maka for something (throws with a clear message if they can't pay). */
  spend(id, amount, what = 'that') {
    const block = this.spendBlock(id);
    if (block) throw new Error(block);
    const have = this.walletOf(id);
    if (have === null) throw new Error((this.players.get(id) || {}).walletError || 'Your wallet is still loading');
    if (have < amount) throw new Error(`You need ${amount} Maka for ${what} (you have ${have})`);
    this.adjustWallet(id, -amount);
  }

  // ---------- keeping it decent ----------
  get open() { return this.settings.public; }

  /** Reported by three players: everybody sees the usual character instead of theirs. */
  hidden(p) { return Boolean(p.hidden || (this.safety && this.safety.hiddenCharacter(p.id))); }
  /** The shirt picture the others may see. */
  imageOf(p) { return this.hidden(p) ? null : p.image; }
  sendImage(p) { this.io.to(this.channel).emit('avatarImage', { id: p.id, image: this.imageOf(p), version: p.imageVersion }); }

  /**
   * Somebody reports a player's character or what they say. Three different players hide a character
   * (in this lobby; from a public lobby it follows the player until the creator of the game has looked).
   * The host can remove a player at any time, without a report.
   */
  async report(by, { id, kind, reason } = {}) {
    const p = this.players.get(id);
    if (!p || !this.players.has(by)) throw new Error('That player has left');
    if (id === by) throw new Error('That is you');
    if (!['character', 'voice'].includes(kind)) throw new Error('Unknown report');
    const was = this.hidden(p);
    if (this.safety) await this.safety.report(kind, id, by, { name: p.name, reason, lobby: this.settings.lobbyName, open: this.open });
    if (kind === 'character') {
      if (!this.reports.has(id)) this.reports.set(id, new Set());
      this.reports.get(id).add(by);
      if (this.reports.get(id).size >= HIDE_AT) p.hidden = true;
    }
    const host = this.players.get(this.hostId);
    if (host && host.id !== by && host.id !== id) this.notice(host.id, `🚩 ${p.name} was reported (${kind === 'voice' ? 'what they say' : 'their character'}). You can remove them in the list of players.`);
    if (!was && this.hidden(p)) { this.sendImage(p); this.notice(id, 'Three players reported your character, so everybody sees the usual one instead.'); this.broadcastRoom(); }
    return { hidden: this.hidden(p) };
  }
  /** The reports were looked at and were wrong. */
  unhide(id) {
    this.reports.delete(id);
    const p = this.players.get(id);
    if (!p) return;
    p.hidden = false;
    this.sendImage(p);
    this.broadcastRoom();
  }

  /** Why this player may not use their microphone here, or null. Under 16 (or no answer): not among strangers. */
  voiceBlock(p) { return this.open && !p.adult ? 'Voice chat in public lobbies is for players of 16 and over. It works in private lobbies.' : null; }
  /** May a call go between these two? Not if one has blocked the other. */
  mayTalk(a, b) { return !this.voiceBlock(a) && !this.voiceBlock(b) && !(a.blocks && a.blocks.has(b.id)) && !(b.blocks && b.blocks.has(a.id)); }

  /** The host puts up a Friends Pack, or takes it down with null. Private lobbies only. */
  setPack(id, raw) {
    if (id !== this.hostId) throw new Error('Only the host can load a Friends Pack');
    if (this.open) throw new Error('Friends Packs only work in private lobbies');
    const pack = raw ? checkPack(raw) : null;
    if (pack && pack.board) {
      if (this.tycoon) throw new Error('A game is running on this board: load the pack when it ends');
      this.board = { source: 'pack', spec: pack.board, compiled: BOARDS.compile(pack.board), by: this.players.get(id).name };
    } else if (!pack && this.board.source === 'pack' && !this.tycoon) this.board = { source: 'template:tycoon', spec: BOARDS.tycoon(), compiled: BOARDS.DEFAULT, by: null };
    this.pack = pack && { name: pack.name, posters: pack.posters };
    this.broadcastBoard();
    this.broadcastRoom();
  }

  addPlayer({ clientId, name, avatar, image, adult, pictureRules }, socket) {
    if (this.out.has(clientId)) throw new Error('The host removed you from this lobby');
    if (!pictureRules) image = undefined; // (pictures only after the rules for them were accepted)
    let p = this.players.get(clientId);
    if (p) {
      if (p.removeTimer) clearTimeout(p.removeTimer);
      p.socketId = socket.id;
      p.connected = true;
      p.name = sanitizeName(name || p.name);
      if (avatar) p.avatar = sanitizeAvatar(avatar);
      this.poker.setConnected(clientId, true);
      this.okey.setConnected(clientId, true);
      CLUB.forEach((n) => this.club[n].setConnected(clientId, true));
    } else {
      if (this.players.size >= MAX_PLAYERS) throw new Error('Lobby is full');
      p = {
        id: clientId, socketId: socket.id, name: sanitizeName(name), avatar: sanitizeAvatar(avatar),
        image: sanitizeImage(image) || null, imageVersion: 0, connected: true, voice: false,
        table: null, seat: null, transform: null, drink: null, lines: {}, peeking: false, smoke: null,
      };
      if (p.image) p.imageVersion = 1;
      this.players.set(clientId, p);
    }
    p.adult = adult === true; // 16 or over, by their own answer. Never told to the others.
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
    if (!TABLES[table]) throw new Error('Unknown table');
    const max = TABLES[table];
    if (!Number.isInteger(seat) || seat < 0 || seat >= max) throw new Error('Unknown seat');
    if (p.table === table && p.seat === seat) return;
    if (p.jail) throw new Error('You are in jail');
    if (this.seatTaken(table, seat)) throw new Error('Someone is already sitting there');
    if (table === 'poker' && this.progress.locked(id)) throw new Error(this.spendBlock(id));
    if (table === 'tycoon' && this.tycoon) throw new Error(`A ${NAMES.tycoon} game is running at that table`);
    if (p.table === 'tycoon' && this.inTycoon(id)) throw new Error(`You're in a ${NAMES.tycoon} game. Use Leave to quit it.`);
    if (p.table === 'okey' && this.okey.inRound(id)) throw new Error("You're in an Okey round. Stand up to leave it.");
    if (this.darts.isPlaying(id)) throw new Error("You're in a darts game. Leave it first (darts panel).");
    if (table === 'poker' || table === 'okey') {
      if (p.sitting) throw new Error('One moment…');
      // Your saved bankroll comes with you to any table, in any lobby.
      p.sitting = true;
      let rec;
      try { rec = await this.store.load(id, p.secret); } finally { p.sitting = false; }
      if (this.players.get(id) !== p) throw new Error('Not in this lobby');
      if (p.table === table && p.seat === seat) return;
      if (this.seatTaken(table, seat)) throw new Error('Someone is already sitting there');
      if (!rec) rec = this.record(id) || this.store.create(id, p.secret, p.name, this.settings.buyIn);
      else this.store.update(id, { name: p.name });
      const other = this.busyElsewhere(id);
      if (table === 'poker') {
        if (other) throw new Error(this.busyMessage(id, other));
        if (p.table) this.stand(id);
        this.poker.sit(id, p.name, seat, rec.chips);
        this.store.setActive(id, this.code);
        this.session.sit(id, p.name, rec.chips);
      } else {
        const ok = this.okey;
        const maka = ok.config.mode === 'maka' && ok.phase !== 'idle' && ok.phase !== 'over';
        if (maka && other) throw new Error(this.busyMessage(id, other));
        if (maka && this.progress.locked(id)) throw new Error(this.spendBlock(id));
        if (maka && rec.chips < ok.stake()) throw new Error(`This Okey table plays for ${ok.config.bet} Maka: you need at least ${ok.stake()} Maka to sit down`);
        if (p.table) this.stand(id);
        ok.sit(id, p.name, seat);
        if (maka) this.store.setActive(id, this.code);
      }
    } else if (this.club[table]) {
      const g = this.club[table];
      if (p.table) this.stand(id);
      try { g.sit(id, p.name, seat); } catch (err) { throw new Error(err.message); }
      this.broadcastClub(table);
    } else if (p.table) this.stand(id);
    p.table = table;
    p.seat = seat;
  }

  stand(id) {
    const p = this.players.get(id);
    if (!p || !p.table) return;
    if (p.table === 'tycoon' && this.inTycoon(id)) throw new Error(`You're in a ${NAMES.tycoon} game. Use Leave to quit it.`);
    if (p.table === 'poker') this.leavePoker(id);
    if (p.table === 'okey') {
      this.okey.leave(id);
      if (this.store.activeLobby(id) === this.code) this.store.setActive(id, null);
    }
    this.leaveClub(id);
    p.table = null;
    p.seat = null;
    this.syncActive(id);
  }

  /** Up from one of the newer tables (or gone for good). */
  leaveClub(id) {
    CLUB.forEach((n) => { if (this.club[n].seatOf(id) >= 0) { this.club[n].leave(id); this.afterClub(n); } });
  }

  /** Off the poker table: chips they put in this hand stay in the pot, the rest is saved. */
  leavePoker(id) {
    const p = this.players.get(id);
    const chips = this.poker.leave(id);
    this.store.update(id, { chips });
    if (this.store.activeLobby(id) === this.code) this.store.setActive(id, null);
    this.session.stand(id, chips);
    if (p) p.peeking = false;
    this.payOwed(id);
  }

  /** Save what's in front of a seated poker player right now (e.g. they lost connection). */
  savePokerSeat(id) {
    const chips = this.poker.seatChips(id);
    if (chips !== null) this.store.update(id, { chips });
  }

  pokerAct(id, type, data) {
    let rec = null;
    if (this.frozenAt) return { ok: false, error: 'Nobody moves: the police are here!' };
    if (type === 'rebuy' && this.progress.locked(id)) return { ok: false, error: this.spendBlock(id) };
    if (type === 'rebuy') {
      // The cooldown belongs to the player (saved with their bankroll), not to the table or lobby.
      rec = this.record(id);
      const now = this.now();
      if (rec && !this.isCreator(id) && (rec.rebuyReadyAt || 0) > now) return { ok: false, error: `You can rebuy in ${fmtWait(rec.rebuyReadyAt - now)}` };
    }
    const res = this.poker.act(id, type, data);
    if (res.ok && type === 'rebuy') {
      if (rec) {
        const now = this.now();
        const step = (now - (rec.lastRebuyAt || 0) >= DAY_MS ? 0 : rec.rebuyStep || 0) + 1;
        this.store.update(id, {
          rebuys: rec.rebuys + 1, chips: this.poker.seatChips(id),
          rebuyStep: step, lastRebuyAt: now, rebuyReadyAt: now + rebuyWaitMs(step, this.settings.rebuyWaits),
        });
      }
      this.session.rebuy(id, this.poker.buyIn);
    }
    return res;
  }

  /** A hand was decided: update everyone's saved bankroll and stats, and the session board. */
  onHandEnd(summary) {
    summary.players.forEach((pl) => {
      const rec = this.record(pl.id);
      if (!rec) return;
      const patch = { handsPlayed: rec.handsPlayed + 1, totalWon: rec.totalWon + pl.won - pl.put };
      if (pl.won > 0) { patch.handsWon = rec.handsWon + 1; patch.biggestPot = Math.max(rec.biggestPot, pl.won); }
      if (pl.chips !== null) patch.chips = pl.chips; // players who left were saved when they stood up
      this.store.update(pl.id, patch);
    });
    this.session.handEnd(summary);
  }

  // ---------- drinks (cosmetic, free) ----------
  /** Glasses still to be felt: one wears off every three minutes. */
  glasses(p) { return p.booze ? Math.max(0, p.booze.n - (Date.now() - p.booze.at) / SOBER_MS) : 0; }
  /** How long this player stays tipsy (ms, 0: sober). Only a look: no game ever asks. */
  tipsy(p) { const n = this.settings.tipsy === false ? 0 : this.glasses(p); return n > TIPSY_FROM ? Math.round((n - TIPSY_FROM) * SOBER_MS) : 0; }

  /** Nobody has touched the keyboard for a while (their browser says so). */
  doze(id, on) {
    const p = this.players.get(id);
    if (!p || Boolean(p.asleep) === on) return;
    p.asleep = on;
    this.broadcastRoom();
  }

  drink(id, { op, type } = {}) {
    const p = this.players.get(id);
    if (!p) throw new Error('Not in this lobby');
    let mode;
    if (op === 'get') {
      if (!DRINKS.includes(type)) throw new Error('The bartender has never heard of that one');
      if (p.drink) throw new Error('One drink at a time. Press X to put yours down first.');
      if (p.table || (p.transform && !nearBar(p.transform))) throw new Error('Walk up to the bar first');
      p.drink = { type, sips: DRINK_SIPS };
      this.progress.add(id, 'so.drinks');
      if (type === 'rakia') this.progress.add(id, 'so.rakia');
    } else if (op === 'sip') {
      if (!p.drink) throw new Error('Get a drink at the bar first');
      if (p.drink.sips <= 0) throw new Error('Your glass is empty. Press X to put it down.');
      const now = Date.now();
      if (now - (p.lastSip || 0) < SIP_GAP_MS) return;
      p.lastSip = now;
      p.drink.sips -= 1;
      if (p.drink.sips === DRINK_SIPS - 3) { // enough of this glass to count
        const k = { rakia: 1.5, coffee: -1.5, soda: 0 }[p.drink.type];
        p.booze = { n: Math.min(6, Math.max(0, this.glasses(p) + (k === undefined ? 1 : k))), at: now };
      }
    } else if (op === 'drop') {
      if (!p.drink) return;
      type = p.drink.type;
      mode = !p.table && nearBar(p.transform) ? 'bar' : 'toss';
      p.drink = null;
    } else throw new Error('Unknown drink action');
    this.io.to(this.channel).emit('drinkFx', { id, op, type: type || p.drink.type, mode });
    this.broadcastRoom();
  }

  // ---------- cigarettes ----------
  /** Buy a pack at the machine by the bar (or from the bartender). */
  async buyCigarettes(id) {
    const p = this.players.get(id);
    if (!p) throw new Error('Not in this lobby');
    if (p.table || (p.transform && !inZone(CIG_ZONE, p.transform) && !nearBar(p.transform))) throw new Error('Walk up to the cigarette machine or the bar first');
    await this.needRecord(id);
    const price = this.settings.cigPrice;
    this.spend(id, price, 'a pack');
    const rec = this.record(id);
    this.store.update(id, { packs: rec.packs + 1 });
    this.io.to(this.channel).emit('shopFx', { id, at: inZone(CIG_ZONE, p.transform) ? 'machine' : 'bar' });
    this.sendWallet(id);
    return { price };
  }

  /**
   * One cigarette out of the player's own pack (opening a new one if needed). false if they have
   * none. When the last one leaves an open pack, the empty pack is crumpled and thrown away.
   */
  takeCigarette(id) {
    const rec = this.record(id);
    if (!rec) return false;
    if (rec.cigarettes > 0) this.store.update(id, { cigarettes: rec.cigarettes - 1 });
    else if (rec.packs > 0) this.store.update(id, { packs: rec.packs - 1, cigarettes: PACK - 1 });
    else return false;
    if (rec.cigarettes === 0) {
      const p = this.players.get(id);
      const t = p && p.transform;
      const tray = t ? SPOTS.nearestAshtray(t.x, t.z) : { index: -1, dist: Infinity };
      this.io.to(this.channel).emit('packFx', { id, tray: tray.dist < 8 ? tray.index : -1 });
    }
    return true;
  }
  cigarettesOf(id) { const rec = this.record(id); return rec ? rec.cigarettes + rec.packs * PACK : 0; }
  outOfCigarettes() { return `Out of cigarettes – buy a pack at the machine (${this.settings.cigPrice} Maka)`; }

  /**
   * C: light up / take a drag. C twice quickly ('finish'), or burning down to the filter, offers
   * the choice: 'out' (grind it into an ashtray, or underfoot) or 'flick' (comedy). After 6 seconds
   * it's put out automatically.
   */
  smoke(id, op) {
    const p = this.players.get(id);
    if (!p) throw new Error('Not in this lobby');
    const now = this.now();
    if (op === 'light') {
      if (p.smoke) return this.smoke(id, 'puff');
      if (!this.takeCigarette(id)) throw new Error(this.outOfCigarettes());
      this.lightUp(p, null);
      return null;
    }
    if (!p.smoke) return null;
    if (op === 'puff') {
      if (p.smoke.finishAt || now - p.smoke.lastPuff < PUFF_GAP_MS) return null;
      p.smoke.lastPuff = now;
      p.smoke.puffs += 1;
      this.io.to(this.channel).emit('smokeFx', { id, op: 'puff' });
    } else if (op === 'finish') {
      this.startFinish(p);
    } else if (op === 'out') {
      this.putOut(p);
    } else if (op === 'flick') {
      return this.flick(p);
    }
    return null;
  }

  startFinish(p) {
    if (!p.smoke || p.smoke.finishAt) return;
    p.smoke.finishAt = this.now() + FINISH_MS;
    const flickIn = Math.max(0, (p.lastFlick || 0) + FLICK_GAP_MS - this.now());
    this.io.to(this.channel).emit('smokeFx', { id: p.id, op: 'finish', seconds: FINISH_MS / 1000, flickIn });
    this.broadcastRoom();
  }

  /** Grind it into the nearest ashtray (seated, or standing next to one), or stub it out underfoot. */
  putOut(p) {
    if (!p.smoke) return;
    p.smoke = null;
    const t = p.transform;
    const near = t ? SPOTS.nearestAshtray(t.x, t.z) : { index: -1, dist: Infinity };
    const into = near.index >= 0 && (p.table ? near.dist < 3 : near.dist <= ASHTRAY_REACH);
    if (into) this.trays[near.index] += 1;
    this.io.to(this.channel).emit('smokeFx', {
      id: p.id, op: 'out', tray: into ? near.index : -1,
      pos: !into && t ? { x: t.x, y: 0.006, z: t.z } : null,
    });
    this.broadcastRoom();
  }

  /** A comedy flick: the server picks what it hits so everyone sees the same thing. */
  flick(p) {
    const now = this.now();
    if (now - (p.lastFlick || 0) < FLICK_GAP_MS) throw new Error(`Easy, cowboy: you can flick again in ${Math.ceil(((p.lastFlick || 0) + FLICK_GAP_MS - now) / 1000)} s`);
    p.lastFlick = now;
    p.smoke = null;
    const t = p.transform || { x: 0, y: 0, z: 0 };
    const area = SPOTS.areaAt(t.x, t.z); // nothing flies through a wall
    const near = (o) => o.transform && SPOTS.areaAt(o.transform.x, o.transform.z) === area && Math.hypot(o.transform.x - t.x, o.transform.z - t.z) <= FLICK_RANGE;
    const others = [...this.players.values()].filter((o) => o.id !== p.id && o.connected && near(o));
    const drinks = others.filter((o) => o.drink);
    const pick = (list) => list[Math.floor(Math.random() * list.length)];
    const options = [
      ['head', others.length ? 3 : 0],
      ['drink', drinks.length ? 2.5 : 0],
      ['ashtray', SPOTS.nearestAshtray(t.x, t.z).index >= 0 ? 2 : 0],
      ['dartboard', area === 'main' ? 1.5 : 0],
      ['wall', 2],
      ['alarm', area === 'main' ? 1 : 0],
      ['fireplace', area === 'main' ? 1 : 0],
    ];
    const total = options.reduce((n, [, w]) => n + w, 0);
    let r = Math.random() * total;
    const outcome = options.find(([, w]) => (r -= w) < 0)[0];
    const fx = { id: p.id, outcome };
    let text;
    if (outcome === 'head') {
      const o = pick(others);
      fx.target = o.id;
      text = `and it bounced off ${o.name}'s head!`;
    } else if (outcome === 'drink') {
      const o = pick(drinks);
      fx.target = o.id;
      o.drink.cloudy = true;
      text = `straight into ${o.name}'s ${DRINK_NAMES[o.drink.type] || 'drink'}!`;
    } else if (outcome === 'ashtray') {
      // Across the room: any ashtray but the one right next to you.
      const far = SPOTS.ASHTRAYS.map((a, i) => [i, Math.hypot(a.x - t.x, a.z - t.z), SPOTS.areaAt(a.x, a.z)]).filter(([, d, where]) => where === area && d > 1.2 && d < 14);
      const i = far.length ? pick(far)[0] : SPOTS.nearestAshtray(t.x, t.z).index;
      fx.tray = i;
      this.trays[i] += 1;
      text = `and it landed in the ashtray on ${SPOTS.ASHTRAYS[i].where}. Nothing but net!`;
    } else if (outcome === 'dartboard') {
      const bull = Math.random() < 0.15;
      const a = Math.random() * Math.PI * 2;
      const rr = bull ? Math.random() * DB.R.bull * 0.8 : DB.R.outerBull + Math.random() * (DB.R.doubleOut - DB.R.outerBull);
      fx.board = { x: Math.cos(a) * rr, y: Math.sin(a) * rr };
      fx.bull = bull;
      text = bull ? 'and it stuck in the dartboard… BULLSEYE?!' : 'and it stuck in the dartboard like a dart!';
    } else if (outcome === 'wall') {
      // Off the nearest wall, then it rolls under the nearest table.
      const A = SPOTS.AREAS[area];
      const walls = [
        { x: A.x0 + 0.05, z: t.z, d: t.x - A.x0 },
        { x: A.x1 - 0.05, z: t.z, d: A.x1 - t.x },
        { x: t.x, z: A.z0 + 0.05, d: t.z - A.z0 },
        { x: t.x, z: A.z1 - 0.05, d: A.z1 - t.z },
      ].sort((a, b) => a.d - b.d)[0];
      const table = SPOTS.UNDER_TABLES.filter((u) => SPOTS.areaAt(u.x, u.z) === area).map((u) => [u, Math.hypot(u.x - t.x, u.z - t.z)]).sort((a, b) => a[1] - b[1]).map(([u]) => u)[0];
      fx.via = { x: walls.x, y: 1.2, z: walls.z };
      const end = table || { x: (walls.x + t.x) / 2, z: (walls.z + t.z) / 2 };
      fx.end = { x: end.x + (Math.random() - 0.5) * 0.6, y: 0.008, z: end.z + (Math.random() - 0.5) * 0.6 };
      text = table ? `it bounced off the wall and rolled under ${table.name}.` : 'it bounced off the wall and rolled away.';
    } else if (outcome === 'alarm') {
      text = 'and set off the smoke alarm!';
    } else {
      text = 'into the fireplace. Whoosh!';
    }
    this.progress.add(p.id, 'so.flicks');
    if (outcome === 'drink') this.progress.add(p.id, 'so.flickDrink');
    this.io.to(this.channel).emit('flickFx', fx);
    this.systemChat(`😎 ${p.name} flicked a cigarette… ${text}`);
    this.broadcastRoom();
    return { outcome };
  }

  /** A line in the chat from the room itself. */
  systemChat(text) {
    const msg = { id: null, name: '', text, ts: Date.now(), sys: true };
    this.chat.push(msg);
    if (this.chat.length > 50) this.chat.shift();
    this.io.to(this.channel).emit('chat', msg);
  }

  lightUp(p, by) {
    const now = this.now();
    p.smoke = { since: now, lastPuff: now, puffs: 0 };
    this.io.to(this.channel).emit('smokeFx', { id: p.id, op: 'light', by });
    this.sendWallet(p.id);
    this.broadcastRoom();
  }

  /** F: offer a cigarette, a whole pack, or a light. The other player accepts or not. */
  offerGift(id, { to, kind, viaLobby } = {}) {
    const p = this.players.get(id);
    const o = this.players.get(to);
    if (!p) throw new Error('Not in this lobby');
    if (!o || !o.connected || o.id === id) throw new Error('Pick another player');
    if (!['cig', 'pack', 'light'].includes(kind)) throw new Error('Unknown offer');
    const now = this.now();
    if (now - (p.lastOffer || 0) < OFFER_GAP_MS) throw new Error('Wait a few seconds before offering again');
    const near = p.transform && o.transform && Math.hypot(p.transform.x - o.transform.x, p.transform.z - o.transform.z) <= GIFT_RANGE;
    if (!near && (kind === 'light' || !viaLobby)) throw new Error(`Walk up to ${o.name} first`);
    if (kind === 'cig' && this.cigarettesOf(id) < 1) throw new Error("You don't have any cigarettes");
    if (kind === 'pack' && !(this.record(id) && this.record(id).packs > 0)) throw new Error("You don't have an unopened pack");
    if (kind === 'light') {
      if (o.smoke) throw new Error(`${o.name} is already smoking`);
      if (this.cigarettesOf(o.id) < 1) throw new Error(`${o.name} has no cigarettes to light`);
    }
    p.lastOffer = now;
    const offer = { id: ++this.offerSeq, from: id, to, kind, expires: now + OFFER_TTL_MS };
    this.offers.set(offer.id, offer);
    this.io.to(o.socketId).emit('giftOffer', { id: offer.id, from: id, name: p.name, kind });
    return { offer: offer.id };
  }

  answerGift(id, { offer, accept } = {}) {
    const o = this.offers.get(Number(offer));
    if (!o || o.to !== id) throw new Error('That offer has gone');
    this.offers.delete(o.id);
    const giver = this.players.get(o.from);
    const me = this.players.get(id);
    if (!giver || !me) throw new Error('They left');
    if (this.now() > o.expires) throw new Error('That offer has run out');
    if (!accept) {
      if (giver.connected) this.io.to(giver.socketId).emit('giftAnswer', { to: id, name: me.name, kind: o.kind, accepted: false });
      return;
    }
    if (o.kind === 'light') {
      if (me.smoke) throw new Error("You're already smoking");
      if (!this.takeCigarette(id)) throw new Error('You have no cigarettes left');
      this.io.to(this.channel).emit('giftFx', { from: o.from, to: id, kind: 'light' });
      this.progress.add(o.from, 'so.gifts');
      this.lightUp(me, o.from);
      return;
    }
    const a = this.record(o.from);
    const b = this.record(id);
    if (!a || !b) throw new Error('Wallet not loaded yet');
    if (o.kind === 'pack') {
      if (a.packs < 1) throw new Error(`${giver.name} has no pack left`);
      this.store.update(o.from, { packs: a.packs - 1 });
      this.store.update(id, { packs: b.packs + 1 });
    } else {
      if (!this.takeCigarette(o.from)) throw new Error(`${giver.name} has no cigarettes left`);
      this.store.update(id, { cigarettes: b.cigarettes + 1 });
    }
    this.io.to(this.channel).emit('giftFx', { from: o.from, to: id, kind: o.kind });
    this.progress.add(o.from, 'so.gifts');
    this.sendWallet(o.from);
    this.sendWallet(id);
  }

  // ---------- darts ----------
  atOche(p) {
    const t = p.transform;
    if (!t) return true; // no position yet (tests, a fresh join): trust it
    return t.x >= DB.PLACE.ocheX - 1.8 && t.x <= DB.PLACE.ocheX + 0.4 && Math.abs(t.z - DB.PLACE.board.z) <= DB.PLACE.laneHalf + 0.6;
  }

  async dartsAct(id, type, data = {}) {
    const p = this.players.get(id);
    if (!p) throw new Error('Not in this lobby');
    if (type !== 'leave') this.notNow();
    if (p.jail) throw new Error('You are in jail');
    if (type === 'throw') {
      if (p.table) throw new Error('Stand up to throw darts');
      if (!this.atOche(p)) throw new Error('Step up to the throw line');
    }
    if ((type === 'create' || type === 'join') && p.table) throw new Error('Stand up first: darts are played at the board');
    const fee = type === 'create' ? this.settings.dartsFee : 0;
    if (type === 'create' || (type === 'join' && this.darts.game && this.darts.game.fee)) await this.needRecord(id);
    else if (type === 'join' && this.darts.game && this.darts.game.mode === '21') await this.needRecord(id).catch(() => null); // personal best
    const res = this.darts.act(id, p.name, type, type === 'create' ? { ...data, fee } : data);
    if (!res.ok) throw new Error(res.error);
    this.broadcastDarts();
    return res.dart ? { dart: res.dart } : {};
  }

  // ---------- Okey ----------
  okeyAct(id, type, data = {}) {
    const p = this.players.get(id);
    if (!p || p.table !== 'okey') throw new Error('Sit at the Okey table first');
    this.notNow();
    if (type === 'start' && data.mode === 'maka') {
      const broke = this.okey.occupied().map((s) => this.okey.seats[s].id).find((pid) => this.progress.locked(pid));
      if (broke) throw new Error(`${this.players.get(broke).name}'s Maka is in the evidence locker`);
      // Everyone at a Maka table plays from their wallet here, and nowhere else at the same time.
      const busy = this.okey.occupied().map((s) => this.okey.seats[s].id).find((pid) => this.busyElsewhere(pid));
      if (busy) throw new Error(`${this.players.get(busy).name} is playing for Maka in another lobby`);
    }
    const res = this.okey.act(id, type, data);
    if (!res.ok) { const err = new Error(res.error); err.bad = res.bad; throw err; }
    if (type === 'start' && this.okey.config.mode === 'maka') this.okey.occupied().forEach((s) => this.store.setActive(this.okey.seats[s].id, this.code));
    this.broadcastOkey();
  }

  // ---------- host: house rules ----------
  setHouseRules(id, rules = {}) {
    if (id !== this.hostId) throw new Error('Only the host can change the house rules');
    const next = sanitizeSettings({ ...this.settings, ...rules, blindsLevel: this.settings.blindsLevel });
    this.settings.rebuyWaits = next.rebuyWaits;
    this.settings.cigPrice = next.cigPrice;
    this.settings.dartsFee = next.dartsFee;
    ['entrances', 'happyHour', 'outages', 'theme', 'tipsy', 'sideBets', 'raids', 'raidReal', 'raidLuck', 'raidMinutes', 'raidFine', 'raidGap'].forEach((k) => { this.settings[k] = next[k]; });
    Object.keys(clubSettings()).forEach((k) => { this.settings[k] = next[k]; });
    this.applyClubSettings();
    CLUB.forEach((n) => this.broadcastClub(n));
    if (rules.boardPicker !== undefined) this.settings.boardPicker = next.boardPicker;
    this.broadcastRoom();
    this.broadcastPoker();
  }

  // ---------- poker voice lines ----------
  setVoiceLine(id, line, data) {
    const p = this.players.get(id);
    if (!p) throw new Error('Not in this lobby');
    if (!VOICE_LINES.includes(line)) throw new Error('Unknown voice line');
    if (data === null) delete p.lines[line];
    else {
      const block = this.voiceBlock(p);
      if (block) throw new Error(block);
      const clip = parseVoiceClip(data);
      if (!clip) throw new Error('Voice lines must be short audio clips (under 270 KB)');
      p.lines[line] = { ...clip, v: ++this.lineSeq };
    }
    this.broadcastRoom();
  }

  voiceClip(id, line) {
    const p = this.players.get(id);
    return (p && p.lines && VOICE_LINES.includes(line) && p.lines[line]) || null;
  }

  /** Peeking at your hole cards: only "on/off" is shared, never the cards. */
  setPeek(id, on) {
    const p = this.players.get(id);
    on = Boolean(on) && Boolean(p && p.table === 'poker');
    if (!p || p.peeking === on) return;
    p.peeking = on;
    this.io.to(this.channel).emit('peek', { id, on });
  }

  startTycoon(id) {
    const p = this.players.get(id);
    if (!p || p.table !== 'tycoon') throw new Error(`Sit at the ${NAMES.tycoon} table first`);
    if (this.tycoon) throw new Error('Game already started');
    const list = [...this.players.values()]
      .filter((o) => o.table === 'tycoon' && o.connected)
      .sort((a, b) => TYCOON_AROUND.indexOf(a.seat) - TYCOON_AROUND.indexOf(b.seat));
    if (list.length < 2) throw new Error(`Need at least 2 players at the ${NAMES.tycoon} table`);
    // Checked once more on the way in, then compiled afresh from its own copy: the game owns it.
    const { board, errors } = BOARDS.check(BOARDS.clone(this.board.spec));
    if (errors.length) throw new Error(`This board can't be played: ${errors[0].msg}`);
    const compiled = BOARDS.compile(board);
    const game = new Game(list.map((o) => ({ id: o.id, name: o.name, seat: o.seat })), {
      board: compiled,
      now: () => this.gameNow(),
      startingCash: this.settings.startingCash,
      goSalary: this.settings.goSalary || undefined,
      isConnected: (pid) => { const o = this.players.get(pid); return Boolean(o && o.connected); },
      rentGraceMs: 2500, // the 8 seconds start once the token has landed on screen
    });
    hookTycoon(this, game);
    this.tycoon = game;
    this.broadcastRoom();
    this.broadcastTycoon();
  }

  /** The board players see now: the running game's own copy, or the one on the table. */
  boardView() {
    const g = this.tycoon;
    const client = g && g.B ? g.B.client : this.board.compiled.client;
    return { ...client, source: g ? 'game' : this.board.source, by: g ? null : this.board.by, locked: Boolean(g) };
  }

  broadcastBoard() { this.io.to(this.channel).emit('board', this.boardView()); }

  /**
   * Put a board on the Mitro Tycoon table (before a game starts). spec: an already loaded and checked
   * board; source: 'template:<id>' or its share code. In a public lobby nothing on it may be a name
   * that belongs to somebody else (words.js); a private one may use anything.
   */
  setTableBoard(id, source, spec) {
    const p = this.players.get(id);
    if (!p) throw new Error('Not in this lobby');
    if (this.tycoon) throw new Error('A game is running on this board: it is locked until the game ends');
    if (this.settings.boardPicker === 'host' ? id !== this.hostId : p.table !== 'tycoon') {
      throw new Error(this.settings.boardPicker === 'host' ? 'Only the host can change the board' : `Sit at the ${NAMES.tycoon} table to change the board`);
    }
    const { board, errors } = BOARDS.check(spec);
    if (errors.length) throw new Error(`That board isn't finished: ${errors[0].msg}`);
    const bad = this.open ? blockedOnBoard(board) : [];
    if (bad.length) throw new Error(`That board can't be used in a public lobby: it says ${bad.slice(0, 3).map((w) => `“${w}”`).join(', ')}`);
    this.board = { source, spec: board, compiled: BOARDS.compile(board), by: p.name };
    this.broadcastBoard();
  }

  resetTycoon(id) {
    const p = this.players.get(id);
    if (!this.tycoon) throw new Error('No game to reset');
    if (this.tycoonRunning()) throw new Error('The game is still running');
    if (!p || (p.table !== 'tycoon' && id !== this.hostId)) throw new Error('Only players at the table can do that');
    this.tycoon = null;
    this.io.to(this.channel).emit('tycoonReset');
    this.broadcastBoard(); // the table's board again (the finished game had its own copy)
    this.broadcastRoom();
    this.broadcastTycoon();
  }

  // ---------- presence ----------
  disconnect(id) {
    const p = this.players.get(id);
    if (!p) return;
    p.connected = false;
    p.voice = false;
    if (p.table === 'poker') { this.savePokerSeat(id); this.setPeek(id, false); }
    this.poker.setConnected(id, false);
    this.okey.setConnected(id, false);
    CLUB.forEach((n) => { if (this.club[n].seatOf(id) >= 0) { this.club[n].setConnected(id, false); this.broadcastClub(n); } });
    if (this.tycoon && this.tycoon.playerDisconnected(id)) this.broadcastTycoon();
    this.lastActive = Date.now();
    if (p.removeTimer) clearTimeout(p.removeTimer);
    p.removeTimer = setTimeout(() => {
      if (!p.connected && !this.inTycoon(id)) this.remove(id);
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
    if (p.table === 'okey') { this.okey.leave(id); if (this.store.activeLobby(id) === this.code) this.store.setActive(id, null); }
    if (this.tycoon) this.tycoon.removePlayer(id);
    this.leaveClub(id);
    this.darts.leave(id);
    [...this.offers.values()].forEach((o) => { if (o.from === id || o.to === id) this.offers.delete(o.id); });
    this.bounties.left(id);
    this.payOwed(id);
    [...this.vipGuests].forEach(([g, by]) => { if (by === id || g === id) this.vipGuests.delete(g); });
    this.players.delete(id);
    this.io.to(this.channel).emit('playerLeft', { id });
    this.reassignHost();
    this.broadcastRoom();
    this.broadcastTycoon();
    this.broadcastPoker();
    this.broadcastDarts();
    this.broadcastOkey();
  }

  reassignHost() {
    const host = this.players.get(this.hostId);
    if (host && host.connected) return;
    const next = [...this.players.values()].find((o) => o.connected);
    if (next) this.hostId = next.id;
  }

  isEmpty() { return ![...this.players.values()].some((p) => p.connected); }

  /** The server is stopping: Maka sitting in an Okey 101 pot or a darts pot goes back to the players. */
  refundPots() {
    this.club.blackjack.refund();
    this.club.liars.refund();
    this.club.pool.refund();
    this.bounties.refund();
    this.sideBets.refund();
    const ok = this.okey;
    const r = ok.round;
    if (r && ok.phase === 'playing' && ok.game && ok.game.mode === 'maka' && r.pot > 0) {
      const ids = Object.values(r.ids);
      ids.forEach((id) => { const back = Math.min(r.pot, ok.game.bet); r.pot -= back; this.adjustWallet(id, back); });
    }
    const g = this.darts.game;
    if (g && g.pot > 0 && g.state !== 'over' && g.players.length) {
      const share = Math.floor(g.pot / g.players.length);
      g.players.forEach((p, i) => this.adjustWallet(p.id, share + (i === 0 ? g.pot - share * g.players.length : 0)));
      g.pot = 0;
    }
  }

  /** Newcomers are announced one at a time. */
  announce(now) {
    if (!this.entrances.length || now < (this.nextEntrance || 0)) return;
    const id = this.entrances.shift();
    const p = this.players.get(id);
    if (!p || !p.connected || !this.settings.entrances) return;
    this.nextEntrance = now + 5000;
    const c = this.progress.card(id);
    this.io.to(this.channel).emit('entrance', { id, name: p.name, title: c.title, tune: c.look.tune || PD.DEFAULTS.tune });
  }

  /** Once a second: cigarettes burn down, gift offers run out, darts and Okey timers. */
  tick() {
    const now = this.now();
    let room = false;
    this.players.forEach((p) => {
      // Burnt down to the filter: put it out or flick it? Nothing chosen in 6 s: put out.
      if (p.smoke && !p.smoke.finishAt && now - p.smoke.since >= SMOKE_MS) this.startFinish(p);
      else if (p.smoke && p.smoke.finishAt && now >= p.smoke.finishAt) { this.putOut(p); room = false; }
    });
    this.offers.forEach((o) => { if (now > o.expires) this.offers.delete(o.id); });
    if (this.owed.size && this.poker.phase !== 'playing') [...this.owed.keys()].forEach((id) => this.payOwed(id));
    this.announce(now);
    this.life.tick();
    this.raid.tick();
    this.bounties.tick();
    this.sideBets.tick();
    if (room) this.broadcastRoom();
    if (this.darts.tick()) this.broadcastDarts();
    if (this.okey.tick()) this.broadcastOkey();
  }
}

class RoomManager {
  constructor(io, store, safety = null) {
    this.io = io;
    this.store = store;
    this.safety = safety;
    this.rooms = new Map();
    this.creator = new Creator(); // one for all lobbies: it counts the wrong passwords
    // The same records, for the menu: no lobby around them.
    this.progress = new Progress({ record: (id) => store.peek(id), save: (id, patch) => store.update(id, patch) });
    setInterval(() => this.tick(), 1000).unref();
    setInterval(() => { for (const room of this.rooms.values()) { room.tickClub(); room.progress.flush(); } }, 200).unref();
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
      return other ? other.moneyAt(id) : false;
    }, this.creator, this.safety);
    this.rooms.set(room.code, room);
    return room;
  }

  get(code) { return this.rooms.get(String(code || '').toUpperCase().trim()); }

  /**
   * Before anyone enters a lobby: a player ID that is already saved only gets in with its own key.
   * (New IDs pass. If the store can't be reached they pass too, and play without a wallet.)
   */
  async admit(clientId, secret) {
    if (this.safety && this.safety.banned(clientId)) throw new Error('You can’t play here any more: the rules of the club were broken');
    try {
      await this.store.load(clientId, secret);
    } catch (err) {
      if (err.code === 'KEY_MISMATCH') throw new Error('That player ID belongs to someone else');
    }
  }

  /** Public lobbies somebody is in, the fullest first: what the menu lists. */
  openLobbies() {
    return [...this.rooms.values()].filter((r) => r.open && !r.isEmpty()).map((r) => ({
      code: r.code, name: r.settings.lobbyName, host: (r.players.get(r.hostId) || {}).name || '',
      players: [...r.players.values()].filter((p) => p.connected).length, max: MAX_PLAYERS,
    })).filter((r) => r.players < r.max).sort((a, b) => b.players - a.players).slice(0, 30);
  }

  /**
   * "Delete my account and data": out of every lobby, then the saved record goes. The boards and the
   * reports are deleted by the caller (index.js), which has those stores.
   */
  async forget(id) {
    for (const room of this.rooms.values()) {
      if (room.players.has(id)) room.remove(id);
      room.chat = room.chat.filter((m) => m.id !== id);
      room.session.forget(id);
      room.fame.forget(id);
      room.raid.forget(id);
      room.reports.delete(id);
    }
    held.HELD.delete(id);
    await this.store.forget(id);
  }

  tick() {
    const now = Date.now();
    for (const room of this.rooms.values()) {
      if (room.tycoon && room.tycoon.tick()) room.broadcastTycoon();
      if (room.poker.tick()) room.broadcastPoker();
      room.tick();
      if (room.isEmpty() && now - room.lastActive > EMPTY_ROOM_TTL_MS) this.rooms.delete(room.code);
    }
  }

  /**
   * The server is stopping: hands in progress will never finish, so everyone seated at a poker
   * table keeps their stack plus what they had put into the pot.
   */
  async saveAll() {
    for (const room of this.rooms.values()) {
      room.refundPots();
      [...room.owed].forEach(([id, n]) => { const chips = room.poker.seatChips(id); if (chips === null) room.payOwed(id); else { room.owed.delete(id); room.poker.seats[room.poker.seatOf(id)].chips += n; } });
      room.players.forEach((p) => {
        const chips = p.table === 'poker' ? room.poker.seatChips(p.id) : null;
        if (chips !== null) room.store.update(p.id, { chips: chips + room.poker.inPot(p.id) });
      });
    }
    await this.store.close();
  }
}

module.exports = { CLUB, Room, RoomManager, sanitizeAvatar, sanitizeImage, sanitizeName, EMOTES, DRINKS, VOICE_LINES, BAR_ZONE, CIG_ZONE, rebuyWaitMs, PACK };
