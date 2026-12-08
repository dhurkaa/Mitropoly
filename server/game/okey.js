'use strict';

/**
 * Okey table (Turkish tile rummy) for 2–4 players. Pure state machine like the poker one:
 * the room calls sit/leave/act and tick() once a second. Each player only ever receives
 * their own rack (snapshot(viewerId)).
 *
 * Seats 0..3 go round the table so that seat+1 is on your RIGHT: turns pass to the right
 * (counter-clockwise), you take the tile your LEFT neighbour discarded and discard to your right.
 *
 * Modes (chosen when the game is created):
 *   classic – everyone starts on 20 points; a finished round costs the others 2/4/4/8 points;
 *             the game ends when someone is at 0 or below, highest score wins.
 *   maka    – every round is played for Maka from the saved bankroll: everyone puts in the bet,
 *             the winner takes the pot and losers pay extra for special finishes (×2 / ×4).
 */

const R = require('./okeyRules');

const SEATS = 4;
const TURN_MS = 20000;
const AWAY_TURN_MS = 6000;
const BETWEEN_MS = 9000;
const MAX_EVENTS = 40;
const MAX_LOG = 60;
const START_POINTS = 20;
const BETS = [25, 50, 100, 250, 500];

class OkeyError extends Error {}
const fail = (m) => { throw new OkeyError(m); };

/** Points the others lose (classic) or the multiplier on the bet (maka). */
function finishValue(kind, okeyFinish) {
  if (kind === 'pairs') return okeyFinish ? { points: 8, mult: 4 } : { points: 4, mult: 2 };
  return okeyFinish ? { points: 4, mult: 2 } : { points: 2, mult: 1 };
}

class OkeyTable {
  /**
   * @param {object} o
   * @param {function} [o.rng]
   * @param {function} [o.now]
   * @param {object} [o.bank] Maka for 'maka' tables: { balance(id), take(id, amount) -> taken, give(id, amount) }
   */
  constructor({ rng = Math.random, now = Date.now, bank = null } = {}) {
    this.rng = rng;
    this.now = now;
    this.bank = bank;
    this.seats = Array(SEATS).fill(null); // { id, name, connected }
    this.config = { mode: 'classic', bet: 50 };
    this.phase = 'idle'; // idle | playing | between | over
    this.game = null;    // { mode, bet, scores: {id: points}, roundNo, starter }
    this.round = null;
    this.seq = 0;
    this.events = [];
    this.log = [];
    this.nextAt = 0;
    this.winner = null;
    /** Called when a Maka round can't start for a player (bankroll too low): (id) */
    this.onBroke = null;
    /** Called after every round result: ({ mode, deltas: {id: change}, kind, okeyFinish }) */
    this.onRoundEnd = null;
  }

  money(n) { return `${n} Maka`; }
  addLog(text) { this.log.push({ seq: ++this.seq, text }); if (this.log.length > MAX_LOG) this.log.shift(); }
  emit(ev) { this.events.push({ seq: ++this.seq, ...ev }); if (this.events.length > MAX_EVENTS) this.events.shift(); }
  seatOf(id) { return this.seats.findIndex((s) => s && s.id === id); }
  nameAt(seat) { return this.seats[seat] ? this.seats[seat].name : (this.round && this.round.names[seat]) || 'Player'; }
  /** Most a player can lose in one round at this table. */
  stake() { return this.config.mode === 'maka' ? this.config.bet * 4 : 0; }
  roundRunning() { return Boolean(this.round && this.phase === 'playing'); }
  inRound(id) { const s = this.seatOf(id); return Boolean(this.round && this.phase === 'playing' && s >= 0 && this.round.active.includes(s)); }

  // ---------- seating ----------
  sit(id, name, seat) {
    if (this.seatOf(id) >= 0) fail('Already seated');
    if (!(seat >= 0 && seat < SEATS) || this.seats[seat]) fail('Seat taken');
    this.seats[seat] = { id, name, connected: true };
    this.addLog(`${name} sat down.`);
  }

  leave(id) {
    const s = this.seatOf(id);
    if (s < 0) return;
    const { name } = this.seats[s];
    this.seats[s] = null;
    this.addLog(`${name} left the table.`);
    if (this.round && this.phase === 'playing' && this.round.active.includes(s)) this.dropFromRound(s);
    if (this.game && this.game.mode === 'classic' && this.phase !== 'playing') this.checkClassicPlayers();
  }

  setConnected(id, on) {
    const s = this.seatOf(id);
    if (s >= 0) this.seats[s].connected = on;
  }

  occupied() { return this.seats.map((x, i) => (x ? i : -1)).filter((i) => i >= 0); }

  // ---------- starting ----------
  /** A seated player sets up a game: { mode: 'classic' | 'maka', bet } and starts it. */
  start(id, { mode, bet } = {}) {
    if (this.seatOf(id) < 0) fail('Sit at the Okey table first');
    if (this.phase === 'playing') fail('A round is being played');
    if (this.phase === 'between') fail('The next round starts in a moment');
    mode = mode === 'maka' ? 'maka' : 'classic';
    bet = BETS.includes(Number(bet)) ? Number(bet) : 50;
    const seated = this.occupied();
    if (seated.length < 2) fail('Okey needs at least 2 players');
    if (mode === 'maka') {
      if (!this.bank) fail('Maka tables are not available');
      const broke = seated.filter((s) => this.bank.balance(this.seats[s].id) < bet * 4);
      if (broke.length) fail(`${broke.map((s) => this.seats[s].name).join(', ')} need${broke.length === 1 ? 's' : ''} at least ${this.money(bet * 4)} to play for ${this.money(bet)}`);
    }
    this.config = { mode, bet };
    this.winner = null;
    this.game = { mode, bet, scores: {}, roundNo: 0, starter: seated[Math.floor(this.rng() * seated.length)] };
    seated.forEach((s) => { this.game.scores[this.seats[s].id] = START_POINTS; });
    this.addLog(mode === 'maka' ? `New Okey Plus table: ${this.money(bet)} a round.` : 'New Okey game: everyone starts on 20 points.');
    this.startRound();
  }

  shuffle(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  startRound() {
    const g = this.game;
    let seated = this.occupied();
    if (g.mode === 'maka') {
      // Everyone must be able to cover the worst case; the rest sit this one out.
      const broke = seated.filter((s) => this.bank.balance(this.seats[s].id) < g.bet * 4);
      broke.forEach((s) => { this.addLog(`${this.seats[s].name} doesn't have ${this.money(g.bet * 4)} for this table.`); if (this.onBroke) this.onBroke(this.seats[s].id); });
      seated = this.occupied().filter((s) => !broke.includes(s));
    } else {
      seated.forEach((s) => { if (g.scores[this.seats[s].id] === undefined) g.scores[this.seats[s].id] = START_POINTS; });
    }
    if (seated.length < 2) {
      this.phase = 'idle';
      this.round = null;
      this.game = g.mode === 'classic' ? this.game : null;
      this.addLog('Not enough players for another round.');
      if (g.mode === 'classic') this.endGame();
      return;
    }
    g.roundNo += 1;
    // The starting seat moves one player to the right each round.
    if (g.roundNo > 1 || !seated.includes(g.starter)) g.starter = this.nextIn(seated, g.starter);
    let tiles = this.shuffle(Array.from({ length: R.TILE_COUNT }, (_, i) => i));
    // Indicator: a random tile face up (never a fake okey).
    let k = Math.floor(this.rng() * tiles.length);
    while (R.tile(tiles[k]).fake) k = Math.floor(this.rng() * tiles.length);
    const indicator = tiles[k];
    tiles = tiles.filter((_, i) => i !== k);
    const hands = {};
    // Deal: 15 to the starter, 14 to everyone else, in turns of 1 (it's the pile that matters).
    let seat = g.starter;
    seated.forEach(() => { hands[seat] = tiles.splice(0, seat === g.starter ? 15 : 14); seat = this.nextIn(seated, seat); });
    const names = {};
    seated.forEach((s) => { names[s] = this.seats[s].name; });
    this.round = {
      no: g.roundNo,
      active: seated,
      ids: Object.fromEntries(seated.map((s) => [s, this.seats[s].id])),
      names,
      hands,
      pile: tiles,
      discards: [[], [], [], []],
      indicator,
      okey: R.okeyOf(indicator),
      turn: g.starter,
      step: 'discard', // the starter begins by discarding
      deadline: 0,
      drew: null,
      played: [],   // seats that have discarded at least once
      shown: null,  // seat that showed the indicator
      dead: [],     // tiles of players who left mid-round
      pot: 0,
      result: null,
      finishTile: null,
    };
    if (g.mode === 'maka') {
      seated.forEach((s) => { this.round.pot += this.bank.take(this.seats[s].id, g.bet); });
    }
    this.phase = 'playing';
    this.setDeadline();
    this.emit({ t: 'deal', round: g.roundNo, starter: g.starter, seats: seated });
    const ind = R.tile(indicator);
    this.addLog(`— Round ${g.roundNo} — indicator ${R.COLORS[ind.c]} ${ind.n}, okey ${R.COLORS[this.round.okey.c]} ${this.round.okey.n}. ${this.nameAt(g.starter)} starts.`);
  }

  nextIn(list, seat) {
    for (let k = 1; k <= SEATS; k++) { const s = (seat + k) % SEATS; if (list.includes(s)) return s; }
    return list[0];
  }
  prevIn(list, seat) {
    for (let k = 1; k <= SEATS; k++) { const s = (seat - k + SEATS * 2) % SEATS; if (list.includes(s)) return s; }
    return list[0];
  }
  /** Whose discards you may take: the player on your left (the one before you). */
  leftOf(seat) { return this.prevIn(this.round.active, seat); }

  setDeadline() {
    const r = this.round;
    const s = this.seats[r.turn];
    r.deadline = this.now() + (s && s.connected ? TURN_MS : AWAY_TURN_MS);
  }

  // ---------- actions ----------
  act(id, type, data = {}) {
    try {
      if (type === 'start') { this.start(id, data); return { ok: true }; }
      const r = this.round;
      if (this.phase !== 'playing' || !r) fail('No round in progress');
      const seat = this.seatOf(id);
      if (seat < 0 || !r.active.includes(seat)) fail("You're not playing this round");
      if (type === 'show') { this.showIndicator(seat); return { ok: true }; }
      if (r.turn !== seat) fail("It's not your turn");
      switch (type) {
        case 'draw': this.draw(seat, data.from === 'left' ? 'left' : 'pile'); break;
        case 'discard': this.discard(seat, Number(data.tile)); break;
        case 'finish': return this.finish(seat, Number(data.tile), data.groups);
        default: fail('Unknown action');
      }
      return { ok: true };
    } catch (e) {
      if (e instanceof OkeyError) return { ok: false, error: e.message, bad: e.bad };
      throw e;
    }
  }

  draw(seat, from) {
    const r = this.round;
    if (r.step !== 'draw') fail('Discard a tile first');
    let tile;
    if (from === 'left') {
      const pile = r.discards[this.leftOf(seat)];
      if (!pile.length) fail('Nothing to take from your left');
      tile = pile.pop();
    } else {
      if (!r.pile.length) fail('The pile is empty');
      tile = r.pile.pop();
    }
    r.hands[seat].push(tile);
    r.drew = tile;
    r.step = 'discard';
    this.emit({ t: 'draw', seat, from, tile: from === 'left' ? tile : null, left: r.pile.length });
  }

  discard(seat, tile) {
    const r = this.round;
    if (r.step !== 'discard') fail('Take a tile first');
    const hand = r.hands[seat];
    const i = hand.indexOf(tile);
    if (i < 0) fail("That tile isn't on your rack");
    hand.splice(i, 1);
    r.discards[seat].push(tile);
    if (!r.played.includes(seat)) r.played.push(seat);
    this.emit({ t: 'discard', seat, tile });
    this.nextTurn();
  }

  nextTurn() {
    const r = this.round;
    r.turn = this.nextIn(r.active, r.turn);
    r.step = 'draw';
    r.drew = null;
    // Pile used up and nobody finished: the round ends with no winner.
    if (!r.pile.length) return this.endRound(null);
    this.setDeadline();
    this.emit({ t: 'turn', seat: r.turn });
  }

  /** A player holding the indicator's twin shows it on their first turn: everyone else pays a little. */
  showIndicator(seat) {
    const r = this.round;
    if (r.shown !== null) fail('The indicator was already shown');
    if (r.turn !== seat || r.played.includes(seat)) fail('Show it on your first turn, before you discard');
    const twin = r.hands[seat].find((id) => R.sameFace(id, r.indicator));
    if (twin === undefined) fail("You don't have the indicator tile");
    r.shown = seat;
    const g = this.game;
    const deltas = {};
    if (g.mode === 'classic') {
      r.active.filter((s) => s !== seat).forEach((s) => { g.scores[r.ids[s]] -= 1; deltas[r.ids[s]] = -1; });
    } else {
      const bonus = Math.round(g.bet * 0.25);
      let got = 0;
      r.active.filter((s) => s !== seat).forEach((s) => { const t = this.bank.take(r.ids[s], bonus); got += t; deltas[r.ids[s]] = -t; });
      this.bank.give(r.ids[seat], got);
      deltas[r.ids[seat]] = got;
    }
    this.emit({ t: 'show', seat, tile: twin, deltas });
    this.addLog(`${this.nameAt(seat)} showed the indicator${g.mode === 'classic' ? ': everyone else −1' : `: +${this.money(Object.values(deltas).filter((d) => d > 0)[0] || 0)}`}.`);
  }

  /**
   * Finish: lay out the 14 tiles in groups and put the 15th (`tile`) face down in the middle.
   * An invalid hand is refused with the indexes of the wrong groups (no penalty).
   */
  finish(seat, tile, groups) {
    const r = this.round;
    if (r.step !== 'discard') fail('Take a tile first');
    const hand = r.hands[seat];
    if (!hand.includes(tile)) fail("That tile isn't on your rack");
    if (!Array.isArray(groups) || groups.length > 14 || groups.some((g) => !Array.isArray(g) || g.length > 14)) fail('Lay out your groups');
    const flat = groups.flat().map(Number);
    const rest = hand.filter((id) => id !== tile);
    const same = flat.length === rest.length && new Set(flat).size === flat.length && flat.every((id) => rest.includes(id));
    if (!same) fail('Those groups must be exactly the other 14 tiles on your rack');
    const check = R.checkHand(groups.map((g) => g.map(Number)), r.okey);
    if (!check.ok) {
      const err = new OkeyError(check.error || 'That hand is not finished yet');
      err.bad = check.bad;
      throw err;
    }
    hand.splice(hand.indexOf(tile), 1);
    r.finishTile = tile;
    const okeyFinish = R.isWild(tile, r.okey);
    this.endRound({ seat, kind: check.kind, okeyFinish, groups: groups.map((g) => g.map(Number)) });
    return { ok: true };
  }

  /** A player left mid-round: their tiles go out of play; with one player left, they win the pot. */
  dropFromRound(seat) {
    const r = this.round;
    r.dead.push(...r.hands[seat]);
    r.hands[seat] = [];
    const wasTurn = r.turn === seat;
    r.active = r.active.filter((s) => s !== seat);
    if (r.active.length < 2) {
      const last = r.active[0];
      if (last === undefined) return this.endRound(null);
      return this.endRound({ seat: last, kind: 'walkover', okeyFinish: false, groups: [] });
    }
    if (wasTurn) {
      r.turn = this.prevIn(r.active, seat);
      this.nextTurn();
    }
  }

  endRound(win) {
    const r = this.round;
    const g = this.game;
    const deltas = {};
    if (win) {
      const winnerId = r.ids[win.seat];
      const { points, mult } = win.kind === 'walkover' ? { points: 0, mult: 1 } : finishValue(win.kind, win.okeyFinish);
      if (g.mode === 'classic') {
        r.active.filter((s) => s !== win.seat).forEach((s) => { g.scores[r.ids[s]] -= points; deltas[r.ids[s]] = -points; });
        // Players who left mid-round lose too.
        Object.entries(r.ids).forEach(([s, id]) => { if (!r.active.includes(Number(s)) && g.scores[id] !== undefined && deltas[id] === undefined && win.kind !== 'walkover') { g.scores[id] -= points; deltas[id] = -points; } });
      } else {
        let won = r.pot;
        Object.entries(r.ids).forEach(([s, id]) => { if (Number(s) !== win.seat) deltas[id] = -g.bet; });
        if (mult > 1) {
          r.active.filter((s) => s !== win.seat).forEach((s) => {
            const extra = this.bank.take(r.ids[s], g.bet * (mult - 1));
            won += extra;
            deltas[r.ids[s]] -= extra;
          });
        }
        this.bank.give(winnerId, won);
        deltas[winnerId] = won - g.bet;
        r.pot = 0;
      }
      r.result = { winner: win.seat, winnerId, name: this.nameAt(win.seat), kind: win.kind, okeyFinish: win.okeyFinish, groups: win.groups, tile: r.finishTile, deltas, points, mult };
      const what = win.kind === 'walkover' ? 'is the last one left' : `finished${win.kind === 'pairs' ? ' with pairs' : ''}${win.okeyFinish ? ' with the okey' : ''}`;
      this.addLog(`🏆 ${this.nameAt(win.seat)} ${what}!${g.mode === 'maka' ? ` +${this.money(deltas[winnerId])}` : points ? ` Everyone else −${points}.` : ''}`);
    } else {
      if (g.mode === 'maka') {
        // No winner: everyone gets their bet back.
        const share = r.pot;
        const ids = Object.values(r.ids);
        let left = share;
        ids.forEach((id, i) => { const back = i === ids.length - 1 ? left : Math.min(left, g.bet); left -= back; this.bank.give(id, back); });
        r.pot = 0;
      }
      r.result = { winner: null, kind: 'pile', deltas };
      this.addLog('The pile is empty: nobody wins this round.');
    }
    r.turn = -1;
    this.phase = 'between';
    this.nextAt = this.now() + BETWEEN_MS;
    this.emit({ t: 'end', result: r.result });
    if (this.onRoundEnd) this.onRoundEnd({ mode: g.mode, deltas, result: r.result });
    if (g.mode === 'classic' && Object.values(g.scores).some((p) => p <= 0)) this.endGame();
  }

  /** Classic game over: highest score wins. */
  endGame() {
    const g = this.game;
    if (!g) return;
    const ranked = Object.entries(g.scores).sort((a, b) => b[1] - a[1]);
    this.phase = 'over';
    this.winner = ranked.length ? ranked[0][0] : null;
    const name = this.winner ? this.nameOfId(this.winner) : '';
    if (this.winner) this.addLog(`🏆 ${name} wins the game with ${ranked[0][1]} points!`);
    this.emit({ t: 'gameOver', winner: this.winner, scores: { ...g.scores } });
  }

  nameOfId(id) {
    const s = this.seatOf(id);
    if (s >= 0) return this.seats[s].name;
    const r = this.round;
    const k = r ? Object.keys(r.ids).find((x) => r.ids[x] === id) : undefined;
    return k !== undefined ? r.names[k] : 'Player';
  }

  checkClassicPlayers() {
    if (this.phase === 'between' && this.occupied().length < 2) this.endGame();
  }

  // ---------- timers ----------
  tick() {
    const now = this.now();
    if (this.phase === 'between' && now >= this.nextAt) {
      if (this.occupied().length >= 2) this.startRound();
      else { this.phase = this.game && this.game.mode === 'classic' ? 'over' : 'idle'; if (this.phase === 'over') this.endGame(); }
      return true;
    }
    const r = this.round;
    if (this.phase !== 'playing' || !r || now < r.deadline) return false;
    // Out of time: draw from the pile and throw the drawn tile away.
    const seat = r.turn;
    this.addLog(`${this.nameAt(seat)} ran out of time.`);
    if (r.step === 'draw') {
      if (!r.pile.length) { this.endRound(null); return true; }
      this.draw(seat, 'pile');
    }
    const hand = r.hands[seat];
    this.discard(seat, r.drew !== null && hand.includes(r.drew) ? r.drew : hand[hand.length - 1]);
    return true;
  }

  /** Every tile is somewhere exactly once (for tests). */
  allTiles() {
    const r = this.round;
    if (!r) return [];
    return [r.indicator, ...r.pile, ...r.discards.flat(), ...Object.values(r.hands).flat(), ...r.dead, ...(r.finishTile !== null ? [r.finishTile] : [])];
  }

  // ---------- view ----------
  snapshot(viewerId) {
    const r = this.round;
    const g = this.game;
    const me = this.seatOf(viewerId);
    const now = this.now();
    const ended = r && this.phase !== 'playing';
    return {
      phase: this.phase,
      config: this.config,
      bets: BETS,
      seats: this.seats.map((s, i) => s && {
        seat: i, id: s.id, name: s.name, connected: s.connected,
        playing: Boolean(r && r.active.includes(i) && this.phase === 'playing'),
        tiles: r && r.hands[i] ? r.hands[i].length : 0,
        score: g && g.scores[s.id] !== undefined ? g.scores[s.id] : null,
      }),
      game: g && { mode: g.mode, bet: g.bet, roundNo: g.roundNo, scores: g.scores },
      winner: this.winner,
      round: r && {
        no: r.no,
        active: r.active,
        indicator: r.indicator,
        okey: r.okey,
        pile: r.pile.length,
        discards: r.discards,
        turn: r.turn,
        step: r.step,
        remaining: this.phase === 'playing' ? Math.max(0, r.deadline - now) : 0,
        shown: r.shown,
        pot: r.pot,
        result: ended ? r.result : null,
        // Your own rack only. (A finished hand is shown to everyone in result.groups.)
        rack: me >= 0 && r.hands[me] ? r.hands[me] : null,
        canShow: me >= 0 && r.shown === null && r.turn === me && !r.played.includes(me) && Boolean(r.hands[me] && r.hands[me].some((id) => R.sameFace(id, r.indicator))),
        nextIn: this.phase === 'between' ? Math.max(0, this.nextAt - now) : 0,
      },
      events: this.events,
      log: this.log,
    };
  }
}

module.exports = { OkeyTable, OKEY_SEATS: SEATS, OKEY_BETS: BETS, finishValue, TURN_MS: TURN_MS };
