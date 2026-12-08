'use strict';

/**
 * Darts at the board on the east wall: one game at a time per lobby.
 *   301 / 501        – count down to exactly 0. Straight in or double in (nothing counts until a
 *                      double), straight out or double out. A bust (below 0, on 1 with double out,
 *                      or 0 without a double) puts the score back to where the turn started.
 *   Standard Cricket – 20–15 and the bull: 3 marks close a number (21 to close them all), extra
 *                      marks score while an opponent still has it open, first to close
 *                      everything with at least as many points wins. 1v1, 2v2 teams or 3–4
 *                      free-for-all, with an optional round limit (off by default).
 *   21 (Twenty One)  – seven rounds, one per target (20, 19, 18, 17, 16, 15, bull), 3 darts each
 *                      per round; only the round's target counts and marks above 3 count too.
 *                      Total in points (marks × the number, 25 a bull mark) or in marks. Solo
 *                      practice (personal best saved) or head-to-head with a tiebreaker.
 *   Around the Clock – hit 1, 2, … 20 in order, then the bull.
 * The client only sends the aim point, power and sway at release; the server decides where the
 * dart lands (dartsBoard.resolveThrow, with its own random spread) and scores it.
 */

const D = require('./dartsBoard');

const MAX_PLAYERS = 8;
const PULL_MS = 2300;     // pulling the darts out before the next player steps up
const TURN_IDLE_MS = 60000;
const MAX_EVENTS = 40;
const MAX_LOG = 40;
const TARGETS = D.CRICKET;            // 20 19 18 17 16 15 bull
const DEFAULT_ROUNDS = 0;             // Cricket round limit: off unless the host picks one
const MODES = ['301', '501', 'cricket', '21', 'clock'];
const ROUNDS_21 = TARGETS.length;     // 21: one round per target
const BULL_MARK = 25;                 // 21 in points: a bull mark is worth 25 (inner bull = 2 marks = 50)
const FORMATS = { '1v1': [2, 2], teams: [4, 4], ffa: [2, 4] }; // Cricket: [min, max] players

class DartsError extends Error {}
const fail = (m) => { throw new DartsError(m); };
const isX01 = (mode) => mode === '301' || mode === '501';
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** "501 · double out", "Cricket · 2v2 teams", "Cricket-Style 21 · solo practice", … */
function titleOf(g) {
  if (isX01(g.mode)) {
    const io = g.doubleIn && g.doubleOut ? 'double in + double out' : g.doubleIn ? 'double in' : g.doubleOut ? 'double out' : 'straight in/out';
    return `${g.mode} · ${io}`;
  }
  if (g.mode === 'cricket') return `Standard Cricket · ${{ '1v1': '1v1', teams: '2v2 teams', ffa: 'free-for-all' }[g.format]}${g.roundLimit ? ` · ${g.roundLimit} rounds` : ''}`;
  if (g.mode === '21') return `21 · ${g.style === 'solo' ? 'solo practice' : 'head-to-head'} · ${g.scoring === 'marks' ? 'marks' : 'points'}`;
  return 'Around the Clock';
}

class DartsGame {
  /**
   * @param {object} o
   * @param {object} [o.bank]  entry fees: { charge(id, amount) (throws if they can't), give(id, amount) }
   * @param {object} [o.bests] 21 personal bests (highest total, one per way of counting), saved
   *                           with the player's profile: { get(id, 'points'|'marks') → number | null, set(id, kind, total) }
   */
  constructor({ rng = Math.random, now = Date.now, bank = null, bests = null } = {}) {
    this.rng = rng;
    this.now = now;
    this.bank = bank;
    const mem = new Map();
    this.bests = bests || { get: (id, kind) => mem.get(`${id}:${kind}`) ?? null, set: (id, kind, n) => mem.set(`${id}:${kind}`, n) };
    this.game = null;
    this.seq = 0;
    this.events = [];
    this.log = [];
  }

  addLog(text) { this.log.push({ seq: ++this.seq, text }); if (this.log.length > MAX_LOG) this.log.shift(); }
  emit(ev) { this.events.push({ seq: ++this.seq, ...ev }); if (this.events.length > MAX_EVENTS) this.events.shift(); }
  player(id) { return this.game ? this.game.players.find((p) => p.id === id) : null; }
  current() { const g = this.game; return g && g.state === 'playing' ? g.players[g.turn] : null; }
  /** 21: the target of the round being played (null in a tiebreak). */
  target21(g = this.game) { return g.tiebreak ? null : TARGETS[Math.min(ROUNDS_21, Math.max(1, g.round)) - 1]; }
  isPlaying(id) { const g = this.game; return Boolean(g && g.state !== 'over' && this.player(id)); }
  maxPlayers(g = this.game) {
    if (g.mode === 'cricket') return FORMATS[g.format][1];
    if (g.mode === '21') return g.style === 'solo' ? 1 : MAX_PLAYERS;
    return MAX_PLAYERS;
  }

  act(id, name, type, data = {}) {
    try {
      switch (type) {
        case 'create': this.create(id, name, data); break;
        case 'join': this.join(id, name); break;
        case 'leave': this.leave(id); break;
        case 'start': this.start(id); break;
        case 'throw': return { ok: true, dart: this.throwDart(id, data) };
        default: fail('Unknown darts action');
      }
      return { ok: true };
    } catch (e) {
      if (e instanceof DartsError) return { ok: false, error: e.message };
      throw e;
    }
  }

  /**
   * { mode: '301' | '501' | 'cricket' | '21' | 'clock', fee,
   *   doubleIn, doubleOut            (301/501),
   *   format: '1v1' | 'teams' | 'ffa', rounds: 0 (no limit) – 99   (Cricket),
   *   style: 'solo' | 'h2h', scoring: 'points' | 'marks', tiebreak: 'closest' | 'firstBull'   (21) }
   */
  create(id, name, { mode, doubleIn, doubleOut, format, rounds, style, scoring, tiebreak, fee } = {}) {
    if (this.game && this.game.state !== 'over') fail('A darts game is already set up: join it');
    mode = MODES.includes(String(mode)) ? String(mode) : '501';
    style = style === 'h2h' ? 'h2h' : 'solo';
    fee = mode === '21' && style === 'solo' ? 0 : Math.max(0, Math.floor(Number(fee) || 0)); // nobody to win a solo pot from
    const r = Math.floor(Number(rounds));
    this.game = {
      mode,
      doubleIn: isX01(mode) && doubleIn === true,
      doubleOut: isX01(mode) && doubleOut !== false,
      format: mode === 'cricket' ? (FORMATS[format] ? format : '1v1') : null,
      roundLimit: mode === 'cricket' ? (rounds === undefined || rounds === null || rounds === '' || !Number.isFinite(r) ? DEFAULT_ROUNDS : Math.min(99, Math.max(0, r))) : 0,
      style: mode === '21' ? style : null,
      scoring: mode === '21' ? (scoring === 'marks' ? 'marks' : 'points') : null,
      tiebreakRule: mode === '21' ? (tiebreak === 'firstBull' ? 'firstBull' : 'closest') : null,
      tiebreak: null, // 21: { ids: [tied players], throws: [{ id, dist, bull, round }], round }
      coin: null,     // 21 head-to-head: who the coin flip sent first
      fee,
      pot: 0,
      creator: id,
      state: 'lobby', // lobby | playing | over
      players: [],
      sides: [],      // Cricket: a side is a player, or a team of two
      turn: 0,
      round: 0,
      darts: [],      // this turn's darts
      turnStart: 0,   // 301/501: score at the start of the turn
      turnOpened: false,
      pullUntil: 0,
      lastAction: this.now(),
      winner: null,
      winners: [],
      result: '',
    };
    try { this.join(id, name); } catch (err) { this.game = null; throw err; } // couldn't pay: no game
    this.addLog(`${name} set up a game of ${titleOf(this.game)}${fee ? ` · entry ${fee} Maka` : ''}.`);
  }

  join(id, name) {
    const g = this.game;
    if (!g || g.state === 'over') fail('No darts game is waiting. Create one.');
    if (g.state !== 'lobby') fail('That game has already started');
    if (this.player(id)) return;
    const max = this.maxPlayers();
    if (g.players.length >= max) fail(max === 1 ? 'That is a solo practice game' : `The game is full (${max} players)`);
    if (g.fee) {
      try { this.bank.charge(id, g.fee); } catch (err) { fail(err.message); }
      g.pot += g.fee;
    }
    g.players.push({
      id, name, turns: 0, last: [], thrown: 0,
      score: isX01(g.mode) ? Number(g.mode) : 0, opened: !g.doubleIn,  // 301/501
      target: 1,                                                       // Around the Clock
      side: -1, marks: 0,                                              // Cricket (marks: for MPR)
      r21: [0, 0, 0, 0, 0, 0, 0],                                      // 21: marks per round
      hits: Object.fromEntries(TARGETS.map((t) => [t, { darts: 0, hits: 0 }])),
    });
    this.emit({ t: 'join', id });
    if (g.players.length > 1) this.addLog(`${name} joined the darts game.`);
  }

  leave(id) {
    const g = this.game;
    if (!g) return;
    const i = g.players.findIndex((p) => p.id === id);
    if (i < 0) return;
    const p = g.players[i];
    if (g.state === 'lobby') {
      if (g.fee) { g.pot -= g.fee; this.bank.give(id, g.fee); } // not started: entry fee back
      g.players.splice(i, 1);
      if (!g.players.length) { this.game = null; this.emit({ t: 'closed' }); return; }
      if (g.creator === id) g.creator = g.players[0].id;
      return;
    }
    if (g.state === 'over') { g.players.splice(i, 1); if (!g.players.length) this.game = null; return; }
    // Mid-game: out of the rotation; their entry fee stays in the pot.
    this.addLog(`${p.name} left the darts game.`);
    const wasTurn = g.turn === i;
    g.players.splice(i, 1);
    if (!g.players.length) { this.game = null; this.emit({ t: 'closed' }); return; }
    if (g.mode === 'cricket') {
      const side = g.sides[p.side];
      side.members = side.members.filter((m) => m !== id);
      if (!side.members.length) side.out = true; // a team plays on while one partner is left
      const live = g.sides.filter((s) => !s.out);
      if (live.length === 1 && g.fee) return this.win(live[0].members.map((m) => this.player(m)), 'walkover');
    } else if (g.players.length === 1 && g.fee) return this.win([g.players[0]], 'walkover');
    if (g.tiebreak) {
      // 21 tiebreak: they're out of it; the last one left wins it.
      const tb = g.tiebreak;
      tb.ids = tb.ids.filter((x) => x !== id);
      if (i < g.turn) g.turn -= 1;
      if (tb.ids.length === 1) return this.win([this.player(tb.ids[0])], 'tiebreak');
      if (wasTurn) { g.turn = Math.min(g.turn, g.players.length - 1); this.startTiebreak(tb.ids, tb.round); }
      return;
    }
    if (i < g.turn) g.turn -= 1;
    if (wasTurn) {
      if (g.turn >= g.players.length) {
        g.turn = g.players.length - 1;
        if (this.endOfRound()) return; // they were the last to throw this round
        g.turn = 0;
        g.round += 1;
      }
      this.beginTurn();
    }
  }

  start(id) {
    const g = this.game;
    if (!g || g.state !== 'lobby') fail('Nothing to start');
    if (g.creator !== id) fail('The player who created the game starts it');
    const n = g.players.length;
    if (g.mode === 'cricket') {
      const [min, max] = FORMATS[g.format];
      if (n < min || n > max) fail(g.format === '1v1' ? 'Cricket 1v1 needs exactly 2 players' : g.format === 'teams' ? '2v2 teams need exactly 4 players' : 'Free-for-all Cricket needs 2–4 players');
      // Teams: 1st and 3rd to join are team A, 2nd and 4th team B, so turns go A1, B1, A2, B2.
      const groups = g.format === 'teams' ? [[g.players[0], g.players[2]], [g.players[1], g.players[3]]] : g.players.map((p) => [p]);
      g.sides = groups.map((ps, k) => {
        ps.forEach((p) => { p.side = k; });
        return {
          id: String.fromCharCode(65 + k),
          name: g.format === 'teams' ? `Team ${String.fromCharCode(65 + k)}` : ps[0].name,
          members: ps.map((p) => p.id),
          marks: Object.fromEntries(TARGETS.map((t) => [t, 0])),
          points: 0,
          out: false,
        };
      });
    }
    if (g.mode === '21' && g.style === 'h2h' && n < 2) fail('Head-to-head needs 2–8 players (or pick solo practice)');
    if (g.mode === '21' && n > 1) {
      // A coin flip decides who throws first (with more than two, the coin picks one of them);
      // everyone else keeps the order they joined in, after them.
      const k = Math.floor(this.rng() * n) % n;
      g.players = [...g.players.slice(k), ...g.players.slice(0, k)];
      g.coin = { first: g.players[0].id, heads: this.rng() < 0.5 };
      this.addLog(`🪙 Coin flip: ${g.players[0].name} throws first.`);
      this.emit({ t: 'coin', id: g.players[0].id, heads: g.coin.heads });
    }
    g.state = 'playing';
    g.turn = 0;
    g.round = 1;
    const who = g.mode === 'cricket' && g.format === 'teams'
      ? g.sides.map((s) => `${s.name}: ${s.members.map((m) => this.player(m).name).join(' & ')}`).join(' vs ')
      : g.players.map((p) => p.name).join(', ');
    this.addLog(`Game on! ${who}.`);
    this.emit({ t: 'start' });
    this.beginTurn();
  }

  beginTurn() {
    const g = this.game;
    const p = g.players[g.turn];
    g.darts = [];
    g.turnStart = p.score;
    g.turnOpened = p.opened;
    g.pullUntil = 0;
    g.lastAction = this.now();
    this.emit({ t: 'turn', id: p.id });
  }

  /** data: { aim: {x,y}, power, sway: {x,y}, from: {x,y,z} } → the dart */
  throwDart(id, data) {
    const g = this.game;
    if (!g || g.state !== 'playing') fail('No darts game is being played');
    const p = this.current();
    if (!p || p.id !== id) fail("It's not your turn");
    if (g.pullUntil) fail('Wait for the darts to come out of the board');
    const res = D.resolveThrow(data, this.rng);
    const dart = { n: g.darts.length + 1, ...res, by: id };
    const from = data && data.from;
    if (from && [from.x, from.y, from.z].every(Number.isFinite)) dart.from = { x: from.x, y: from.y, z: from.z };
    g.darts.push(dart);
    p.thrown += 1;
    g.lastAction = this.now();
    const out = { x01: () => this.scoreX01(p, dart), cricket: () => this.scoreCricket(p, dart), 21: () => (g.tiebreak ? this.scoreTiebreak(p, dart) : this.score21(p, dart)), clock: () => this.scoreClock(p, dart) }[isX01(g.mode) ? 'x01' : g.mode]();
    const end = out.end || g.darts.length >= (g.tiebreak ? 1 : 3);
    this.emit({ t: 'dart', id, dart });
    const total = g.darts.reduce((n, d) => n + d.score, 0);
    if (g.darts.length === 3 && total === 180) this.emit({ t: 'oneEighty', id });
    if (dart.seg === 25 && dart.where === 'board') this.emit({ t: 'bull', id, double: dart.double });
    if (out.bust) this.emit({ t: 'bust', id });
    if (out.won) { this.win(out.won, 'finish'); return dart; }
    if (end) this.endTurn(false, out.bust);
    return dart;
  }

  // ---------------- 301 / 501 ----------------
  scoreX01(p, dart) {
    const g = this.game;
    dart.note = dart.where === 'board' && dart.score ? `${dart.label} – ${dart.score}` : 'Miss';
    if (!p.opened) {
      if (!(dart.double && dart.where === 'board')) { if (dart.score) dart.note += ' (double in first)'; dart.score = 0; return {}; }
      p.opened = true;
      dart.opened = true;
    }
    const left = p.score - dart.score;
    if (left < 0 || (g.doubleOut && left === 1) || (left === 0 && g.doubleOut && !dart.double)) {
      p.score = g.turnStart;
      p.opened = g.turnOpened;
      dart.bust = true;
      this.addLog(`${p.name}: bust! Back to ${p.score}.`);
      return { bust: true, end: true };
    }
    p.score = left;
    if (left === 0) return { won: [p] };
    return {};
  }

  // ---------------- Around the Clock ----------------
  scoreClock(p, dart) {
    const want = p.target === 21 ? 25 : p.target;
    dart.note = dart.where === 'board' && dart.score ? dart.label : 'Miss';
    if (dart.score > 0 && dart.seg === want) {
      dart.hit = true;
      if (p.target === 21) return { won: [p] };
      p.target += 1;
    }
    return {};
  }

  // ---------------- Cricket ----------------
  scoreCricket(p, dart) {
    const g = this.game;
    const side = g.sides[p.side];
    const t = dart.seg;
    const m = D.marksOf(dart);
    dart.marks = 0;
    dart.points = 0;
    if (!m || !TARGETS.includes(t)) { dart.note = D.markNote(dart, false); if (!m) dart.note = 'Miss'; return {}; }
    const before = side.marks[t];
    const closing = Math.min(m, 3 - before);
    const extra = m - closing;
    side.marks[t] = before + closing;
    // Extra marks score only while someone still has the number open.
    const open = g.sides.some((s) => s !== side && !s.out && s.marks[t] < 3);
    const pts = extra && open ? extra * D.markValue(t) : 0;
    side.points += pts;
    p.marks += closing + (pts ? extra : 0);
    dart.marks = m;
    dart.points = pts;
    dart.note = `${D.markNote(dart)}${pts ? ` · +${pts}` : ''}`;
    const name = t === 25 ? 'the bull' : String(t);
    if (before < 3 && side.marks[t] === 3) {
      dart.closed = t;
      this.emit({ t: 'shut', id: p.id, target: t });
      if (this.isDead(t)) { this.addLog(`${name === 'the bull' ? 'The bull' : name} is dead: everyone has closed it.`); this.emit({ t: 'dead', target: t }); }
    }
    const won = this.cricketWinner(side);
    return won ? { won: side.members.map((id) => this.player(id)).filter(Boolean) } : {};
  }

  /** Every mark a side has counted (closing marks and scoring marks), for the round-limit tiebreak. */
  sideMarks(side) { return side.members.reduce((n, id) => n + ((this.player(id) || {}).marks || 0), 0) + (side.leftMarks || 0); }

  isDead(t) { return this.game.sides.filter((s) => !s.out).every((s) => s.marks[t] >= 3); }
  closedCount(side) { return TARGETS.filter((t) => side.marks[t] >= 3).length; }

  /** Everything closed and at least level on points with every opponent. */
  cricketWinner(side) {
    const others = this.game.sides.filter((s) => s !== side && !s.out);
    return this.closedCount(side) === TARGETS.length && others.every((s) => side.points >= s.points);
  }

  // ---------------- 21 (Twenty One) ----------------
  /** One round per target; only the round's target counts, and marks above 3 count too. */
  score21(p, dart) {
    const g = this.game;
    const idx = g.round - 1;
    const t = TARGETS[idx];
    const m = dart.seg === t ? D.marksOf(dart) : 0;
    p.hits[t].darts += 1;
    dart.target = t;
    dart.marks = m;
    if (!m) { dart.note = D.marksOf(dart) ? D.markNote(dart, false) : 'Miss'; return {}; }
    p.hits[t].hits += 1;
    p.r21[idx] += m;
    p.marks += m;
    const over = p.r21[idx] - 3;
    dart.note = `${D.markNote(dart)}${over > 0 ? ` (+${over})` : ''}`;
    if (p.r21[idx] >= 3 && p.r21[idx] - m < 3) dart.completed = t;
    return {};
  }

  /** 21: what a player's marks are worth (marks × the number, 25 a bull mark), or just the marks. */
  total21(p, g = this.game) {
    if (g.scoring === 'marks') return p.r21.reduce((n, m) => n + m, 0);
    return p.r21.reduce((n, m, i) => n + m * (TARGETS[i] === 25 ? BULL_MARK : TARGETS[i]), 0);
  }

  /** At least 3 marks on every target: "21 ✓". */
  static full21(p) { return p.r21.every((m) => m >= 3); }

  /** After the bull round: the highest total wins; a tie goes to the tiebreaker. */
  finish21() {
    const g = this.game;
    g.players.forEach((p) => {
      p.total = this.total21(p);
      if (DartsGame.full21(p)) { p.full = true; this.emit({ t: 'full21', id: p.id }); this.addLog(`✓ ${p.name} got all 21 (3+ marks on every target).`); }
    });
    if (g.style === 'solo') {
      const p = g.players[0];
      this.saveBest(p);
      this.win([p], 'solo');
      return;
    }
    const best = Math.max(...g.players.map((p) => p.total));
    const top = g.players.filter((p) => p.total === best);
    if (top.length === 1) { this.win(top, 'total'); return; }
    this.startTiebreak(top.map((p) => p.id), 1);
  }

  startTiebreak(ids, round) {
    const g = this.game;
    const names = ids.map((id) => this.player(id).name).join(', ');
    g.tiebreak = { ids, throws: [], round, k: 0 };
    this.addLog(round === 1
      ? `Tie on ${this.player(ids[0]).total} between ${names}: ${g.tiebreakRule === 'firstBull' ? 'first to hit the bull wins' : 'one dart each, closest to the bull wins'}.`
      : `Still level (${names}): one more dart each.`);
    this.emit({ t: 'tiebreak', ids, round });
    // The darts come out of the board first, then the first tied player steps up.
    g.nextId = ids[0];
    g.pullUntil = this.now() + PULL_MS;
    this.emit({ t: 'pull', id: g.players[g.turn] ? g.players[g.turn].id : ids[0] });
  }

  /** Tiebreak: one dart per turn. */
  scoreTiebreak(p, dart) {
    const g = this.game;
    const tb = g.tiebreak;
    const bull = dart.where === 'board' && dart.seg === 25;
    // Distance from the bull centre, in millimetres; a dart that never reached the wall is worst.
    const dist = dart.where === 'floor' ? null : Math.round(Math.hypot(dart.x, dart.y) * 1000);
    tb.throws.push({ id: p.id, dist, bull, round: tb.round });
    dart.tiebreak = true;
    dart.dist = dist;
    dart.note = g.tiebreakRule === 'firstBull' ? (bull ? `${D.hitName(dart)}!` : `${D.hitName(dart)} – no bull`) : dist === null ? 'Miss' : `${dist} mm from the bull`;
    if (g.tiebreakRule === 'firstBull' && bull) return { won: [p] };
    return { end: true };
  }

  /** Whose dart is next in a tiebreak, or null when everyone tied has thrown this round. */
  nextTiebreak() {
    const g = this.game;
    const tb = g.tiebreak;
    tb.k += 1;
    if (tb.k < tb.ids.length) return tb.ids[tb.k];
    if (g.tiebreakRule === 'firstBull') { tb.k = 0; tb.round += 1; return tb.ids[0]; } // round after round until someone hits it
    // Closest to the bull: the best distance wins; exactly level, those players throw again.
    const mine = tb.throws.filter((x) => x.round === tb.round);
    const best = Math.min(...mine.map((x) => (x.dist === null ? Infinity : x.dist)));
    const top = mine.filter((x) => (x.dist === null ? Infinity : x.dist) === best).map((x) => x.id);
    if (top.length === 1) { this.win([this.player(top[0])], 'tiebreak'); return null; }
    this.startTiebreak(top, tb.round + 1);
    return null;
  }

  saveBest(p) {
    const g = this.game;
    const kind = g.scoring === 'marks' ? 'marks' : 'points';
    const best = this.bests.get(p.id, kind);
    if (!best || p.total > best) {
      this.bests.set(p.id, kind, p.total);
      this.emit({ t: 'pb', id: p.id, total: p.total, kind, before: best || null });
      if (best) this.addLog(`🎉 ${p.name}: new personal best, ${p.total} ${kind} (was ${best}).`);
    }
  }

  // ---------------- turns, rounds, winning ----------------
  /** A turn is over (3 darts, a bust, a finish or a skipped turn). */
  endTurn(idle, bust) {
    const g = this.game;
    const p = g.players[g.turn];
    p.turns += 1;
    p.last = g.darts.map((d) => d.label);
    if (!bust && !idle) {
      const total = g.darts.reduce((n, d) => n + d.score, 0);
      const tail = isX01(g.mode) ? ` (${total}), ${p.score} left`
        : g.mode === 'cricket' ? `, ${g.sides[p.side].points} pts`
          : g.mode === '21' && !g.tiebreak ? `, ${this.total21(p)} ${g.scoring === 'marks' ? 'marks' : 'pts'}` : '';
      if (!g.tiebreak) this.addLog(`${p.name}: ${g.darts.map((d) => (g.mode === 'cricket' || g.mode === '21' ? D.hitName(d) : d.label)).join(' ')}${tail}.`);
      else if (g.darts[0]) this.addLog(`${p.name}: ${g.darts[0].note}.`);
    }
    if (g.tiebreak) {
      const next = this.nextTiebreak();
      if (!next) return; // decided, or a new tiebreak round has begun
      g.nextId = next;
      g.pullUntil = this.now() + PULL_MS;
      this.emit({ t: 'pull', id: p.id });
      return;
    }
    if (g.turn === g.players.length - 1 && this.endOfRound()) return;
    if (idle) { this.next(); return; }
    g.pullUntil = this.now() + PULL_MS;
    this.emit({ t: 'pull', id: p.id });
  }

  next() {
    const g = this.game;
    if (g.tiebreak) {
      g.turn = Math.max(0, g.players.findIndex((p) => p.id === g.nextId));
      this.beginTurn();
      return;
    }
    g.turn = (g.turn + 1) % g.players.length;
    if (g.turn === 0) g.round += 1;
    this.beginTurn();
  }

  /** The last player of a round has thrown: does the game end here? */
  endOfRound() {
    const g = this.game;
    if (g.mode === '21' && g.round >= ROUNDS_21) { this.finish21(); return true; }
    if (g.mode === 'cricket' && g.roundLimit && g.round >= g.roundLimit) {
      // Round limit: most points, then most marks; still level: shared.
      const live = g.sides.filter((s) => !s.out);
      const best = Math.max(...live.map((s) => s.points));
      let top = live.filter((s) => s.points === best);
      const most = Math.max(...top.map((s) => this.sideMarks(s)));
      top = top.filter((s) => this.sideMarks(s) === most);
      this.addLog(`Round limit (${g.roundLimit}) reached.`);
      this.win(top.flatMap((s) => s.members.map((id) => this.player(id)).filter(Boolean)), 'limit');
      return true;
    }
    return false;
  }

  /** ps: the winning player(s); a team or a tie shares the pot. */
  win(ps, how) {
    const g = this.game;
    g.state = 'over';
    g.winner = ps[0].id;
    g.winners = ps.map((p) => p.id);
    g.pullUntil = 0;
    let names = ps.map((p) => p.name).join(' & ');
    if (g.mode === 'cricket' && g.format === 'teams' && ps.length) {
      const sides = [...new Set(ps.map((p) => p.side))].map((k) => g.sides[k]);
      names = sides.map((s) => `${s.name} (${s.members.map((m) => this.player(m).name).join(' & ')})`).join(' & ');
    }
    const shared = ps.length > 1 && !(g.mode === 'cricket' && g.format === 'teams' && new Set(ps.map((p) => p.side)).size === 1);
    g.tiebreak = how === 'tiebreak' || how === 'finish' ? g.tiebreak : null;
    const unit = g.scoring === 'marks' ? 'marks' : 'points';
    if (g.mode === '21' && how === 'solo') g.result = `${ps[0].total} ${unit}${ps[0].full ? ' · 21 ✓' : ''}`;
    else if (g.mode === '21' && (how === 'total' || how === 'tiebreak' || how === 'finish')) {
      g.result = `${ps[0].total ?? this.total21(ps[0])} ${unit}${how !== 'total' ? ` · won the tiebreak (${g.tiebreakRule === 'firstBull' ? 'first bull' : 'closest to the bull'})` : ''}`;
    } else g.result = shared ? 'shared win' : '';
    const verb = shared ? 'share the win' : ps.length > 1 || (g.mode === 'cricket' && g.format === 'teams') ? 'win' : 'wins';
    if (g.pot) {
      const share = Math.floor(g.pot / ps.length);
      ps.forEach((p, i) => this.bank.give(p.id, share + (i === 0 ? g.pot - share * ps.length : 0)));
      this.addLog(`🏆 ${names} ${verb} the darts game and the pot of ${g.pot} Maka!`);
    } else if (g.mode === '21' && g.style === 'solo') this.addLog(`🏁 ${names}: ${g.result}.`);
    else this.addLog(`🏆 ${names} ${verb} the darts game${g.mode === '21' && g.result ? ` (${g.result})` : ''}!`);
    this.emit({ t: 'win', id: ps[0].id, ids: g.winners, how, pot: g.pot });
    g.pot = 0;
  }

  tick() {
    const g = this.game;
    if (!g || g.state !== 'playing') return false;
    const now = this.now();
    if (g.pullUntil && now >= g.pullUntil) {
      this.next();
      return true;
    }
    if (!g.pullUntil && now - g.lastAction > TURN_IDLE_MS) {
      // Wandered off: their turn is skipped.
      const p = g.players[g.turn];
      this.addLog(`${p.name} took too long: turn skipped.`);
      p.score = g.turnStart;
      p.opened = g.turnOpened;
      this.endTurn(true, false);
      return true;
    }
    return false;
  }

  // ---------------- what the clients see ----------------
  /** Marks per round: counted marks ÷ (darts ÷ 3). */
  static mpr(marks, darts) { return darts ? Math.round((marks / (darts / 3)) * 100) / 100 : 0; }

  /** The line under the crosshair: "Round 3 – Target: 18 (dart 2 of 3)", or the tiebreak. */
  tip() {
    const g = this.game;
    const p = this.current();
    if (!p || g.pullUntil || g.mode !== '21') return null;
    if (g.tiebreak) return g.tiebreakRule === 'firstBull' ? 'Tiebreak – hit the bull (1 dart)' : 'Tiebreak – closest to the bull (1 dart)';
    const t = this.target21();
    return `Round ${g.round} – Target: ${t === 25 ? 'Bull' : t} (dart ${Math.min(3, g.darts.length + 1)} of 3)`;
  }

  snapshot() {
    const g = this.game;
    const cur = this.current();
    return {
      game: g && {
        mode: g.mode, title: titleOf(g), doubleIn: g.doubleIn, doubleOut: g.doubleOut, format: g.format, roundLimit: g.roundLimit, style: g.style,
        scoring: g.scoring, tiebreakRule: g.tiebreakRule, coin: g.coin,
        target: g.mode === '21' && g.state === 'playing' ? this.target21(g) : null,
        tiebreak: g.tiebreak && { ids: g.tiebreak.ids, round: g.tiebreak.round, throws: g.tiebreak.throws },
        fee: g.fee, pot: g.pot, creator: g.creator, state: g.state, round: g.round, maxPlayers: this.maxPlayers(g),
        players: g.players.map((p) => {
          const out = { id: p.id, name: p.name, score: p.score, target: p.target, turns: p.turns, last: p.last, darts: p.thrown };
          if (isX01(g.mode)) out.opened = p.opened;
          if (g.mode === 'cricket') { out.side = p.side; out.marks = p.marks; out.mpr = DartsGame.mpr(p.marks, p.thrown); }
          if (g.mode === '21') {
            Object.assign(out, {
              r21: p.r21, total: this.total21(p, g), full: DartsGame.full21(p), marks: p.marks,
              mpr: DartsGame.mpr(p.marks, p.thrown), hits: p.hits, best: this.bests.get(p.id, g.scoring) || null,
            });
          }
          return out;
        }),
        sides: g.mode === 'cricket' ? g.sides.map((s) => ({
          id: s.id, name: s.name, members: s.members, marks: s.marks, points: s.points, out: s.out, closed: this.closedCount(s),
          mpr: DartsGame.mpr(s.members.reduce((n, id) => n + ((this.player(id) || {}).marks || 0), 0), s.members.reduce((n, id) => n + ((this.player(id) || {}).thrown || 0), 0)),
        })) : null,
        dead: g.mode === 'cricket' && g.sides.length ? TARGETS.filter((t) => this.isDead(t)) : [],
        turn: g.state === 'playing' ? g.players[g.turn].id : null,
        darts: g.darts,
        pulling: Boolean(g.pullUntil),
        winner: g.winner,
        winners: g.winners,
        result: g.result,
        hint: cur && isX01(g.mode) && cur.opened && !g.pullUntil ? D.checkout(cur.score, 3 - g.darts.length, g.doubleOut) : null,
        tip: this.tip(),
      },
      events: this.events,
      log: this.log,
    };
  }
}

module.exports = { DartsGame, MAX_DARTS_PLAYERS: MAX_PLAYERS, TARGETS, DEFAULT_ROUNDS, ROUNDS_21, BULL_MARK };
