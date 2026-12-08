'use strict';

/**
 * Darts at the board on the east wall: one game at a time per lobby, 1–8 players.
 *   501          – count down from 501; bust (below 0, on 1 with double-out, or out without a double)
 *                  puts the score back to where the turn started.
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
const START = 501;

class DartsError extends Error {}
const fail = (m) => { throw new DartsError(m); };

class DartsGame {
  /**
   * @param {object} o
   * @param {object} [o.bank] entry fees: { charge(id, amount) (throws if they can't), give(id, amount) }
   */
  constructor({ rng = Math.random, now = Date.now, bank = null } = {}) {
    this.rng = rng;
    this.now = now;
    this.bank = bank;
    this.game = null;
    this.seq = 0;
    this.events = [];
    this.log = [];
  }

  addLog(text) { this.log.push({ seq: ++this.seq, text }); if (this.log.length > MAX_LOG) this.log.shift(); }
  emit(ev) { this.events.push({ seq: ++this.seq, ...ev }); if (this.events.length > MAX_EVENTS) this.events.shift(); }
  player(id) { return this.game ? this.game.players.find((p) => p.id === id) : null; }
  current() { const g = this.game; return g && g.state === 'playing' ? g.players[g.turn] : null; }
  isPlaying(id) { const g = this.game; return Boolean(g && g.state !== 'over' && this.player(id)); }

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

  /** { mode: '501' | 'clock', doubleOut, fee } */
  create(id, name, { mode, doubleOut, fee } = {}) {
    if (this.game && this.game.state !== 'over') fail('A darts game is already set up: join it');
    fee = Math.max(0, Math.floor(Number(fee) || 0));
    this.game = {
      mode: mode === 'clock' ? 'clock' : '501',
      doubleOut: mode === 'clock' ? false : doubleOut !== false,
      fee,
      pot: 0,
      creator: id,
      state: 'lobby', // lobby | playing | over
      players: [],
      turn: 0,
      darts: [],      // this turn's darts
      turnStart: 0,   // score at the start of the turn (501)
      pullUntil: 0,
      lastAction: this.now(),
      winner: null,
    };
    try { this.join(id, name); } catch (err) { this.game = null; throw err; } // couldn't pay: no game
    this.addLog(`${name} set up a game of ${this.game.mode === '501' ? `501${this.game.doubleOut ? ' (double out)' : ''}` : 'Around the Clock'}${fee ? ` · entry ${fee} Maka` : ''}.`);
  }

  join(id, name) {
    const g = this.game;
    if (!g || g.state === 'over') fail('No darts game is waiting. Create one.');
    if (g.state !== 'lobby') fail('That game has already started');
    if (this.player(id)) return;
    if (g.players.length >= MAX_PLAYERS) fail('The game is full (8 players)');
    if (g.fee) {
      try { this.bank.charge(id, g.fee); } catch (err) { fail(err.message); }
      g.pot += g.fee;
    }
    g.players.push({ id, name, score: g.mode === '501' ? START : 0, target: 1, turns: 0, last: [] });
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
    if (g.players.length === 1 && g.fee) return this.win(g.players[0], 'walkover');
    if (i < g.turn) g.turn -= 1;
    if (wasTurn) { g.turn = g.turn % g.players.length; this.beginTurn(); }
  }

  start(id) {
    const g = this.game;
    if (!g || g.state !== 'lobby') fail('Nothing to start');
    if (g.creator !== id) fail('The player who created the game starts it');
    g.state = 'playing';
    g.turn = 0;
    this.addLog(`Game on! ${g.players.map((p) => p.name).join(', ')}.`);
    this.emit({ t: 'start' });
    this.beginTurn();
  }

  beginTurn() {
    const g = this.game;
    const p = g.players[g.turn];
    g.darts = [];
    g.turnStart = p.score;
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
    g.lastAction = this.now();
    let end = g.darts.length >= 3;
    let bust = false;
    let won = false;
    if (g.mode === '501') {
      const left = p.score - dart.score;
      if (left < 0 || (g.doubleOut && left === 1) || (left === 0 && g.doubleOut && !dart.double)) bust = true;
      else if (left === 0) won = true;
      else p.score = left;
    } else if (dart.score > 0 && dart.seg === (p.target === 21 ? 25 : p.target)) {
      dart.hit = true;
      if (p.target === 21) won = true;
      else p.target += 1;
    }
    if (bust) {
      p.score = g.turnStart;
      dart.bust = true;
      end = true;
      this.addLog(`${p.name}: bust! Back to ${p.score}.`);
    }
    if (won) { p.score = g.mode === '501' ? 0 : p.score; end = true; }
    this.emit({ t: 'dart', id, dart });
    const total = g.darts.reduce((n, d) => n + d.score, 0);
    if (g.darts.length === 3 && total === 180) this.emit({ t: 'oneEighty', id });
    if (dart.seg === 25 && dart.where === 'board') this.emit({ t: 'bull', id, double: dart.double });
    if (bust) this.emit({ t: 'bust', id });
    if (won) { this.win(p, 'finish'); return dart; }
    if (end) {
      p.turns += 1;
      p.last = g.darts.map((d) => d.label);
      if (!bust) this.addLog(`${p.name}: ${g.darts.map((d) => d.label).join(' ')} (${total})${g.mode === '501' ? `, ${p.score} left` : ''}.`);
      g.pullUntil = this.now() + PULL_MS;
      this.emit({ t: 'pull', id });
    }
    return dart;
  }

  win(p, how) {
    const g = this.game;
    g.state = 'over';
    g.winner = p.id;
    g.pullUntil = 0;
    if (g.pot) { this.bank.give(p.id, g.pot); this.addLog(`🏆 ${p.name} wins the darts game and the pot of ${g.pot} Maka!`); } else this.addLog(`🏆 ${p.name} wins the darts game!`);
    this.emit({ t: 'win', id: p.id, how, pot: g.pot });
    g.pot = 0;
  }

  tick() {
    const g = this.game;
    if (!g || g.state !== 'playing') return false;
    const now = this.now();
    if (g.pullUntil && now >= g.pullUntil) {
      g.turn = (g.turn + 1) % g.players.length;
      this.beginTurn();
      return true;
    }
    if (!g.pullUntil && now - g.lastAction > TURN_IDLE_MS) {
      // Wandered off: their turn is skipped.
      const p = g.players[g.turn];
      this.addLog(`${p.name} took too long: turn skipped.`);
      p.score = g.turnStart;
      g.turn = (g.turn + 1) % g.players.length;
      this.beginTurn();
      return true;
    }
    return false;
  }

  snapshot() {
    const g = this.game;
    const cur = this.current();
    return {
      game: g && {
        mode: g.mode, doubleOut: g.doubleOut, fee: g.fee, pot: g.pot, creator: g.creator, state: g.state,
        players: g.players.map((p) => ({ id: p.id, name: p.name, score: p.score, target: p.target, turns: p.turns, last: p.last })),
        turn: g.state === 'playing' ? g.players[g.turn].id : null,
        darts: g.darts,
        pulling: Boolean(g.pullUntil),
        winner: g.winner,
        hint: cur && g.mode === '501' && !g.pullUntil ? D.checkout(cur.score, 3 - g.darts.length, g.doubleOut) : null,
      },
      events: this.events,
      log: this.log,
    };
  }
}

module.exports = { DartsGame, MAX_DARTS_PLAYERS: MAX_PLAYERS };
