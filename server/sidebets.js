'use strict';

/**
 * Side bets: whoever watches a darts or pool match can put Maka on who wins. The club pays at the
 * odds that were shown. Bets are open from the start of the match until the first visit (or shot)
 * is over, and for at least 25 seconds.
 *
 * Nobody in the match can bet on it. A shared win, a walkover or a match that is called off gives
 * every stake back. A bet stays on when the one who made it goes home.
 */
const { hold, give } = require('./held');

const MIN = 5;
const OPEN_MS = 25000;
const MAX_BETTORS = 40;
// Simple fractional odds, by the chance they stand for.
const ODDS = [[1, 5], [1, 4], [1, 3], [1, 2], [2, 3], [4, 5], [1, 1], [5, 4], [3, 2], [2, 1], [5, 2], [3, 1], [4, 1], [5, 1], [7, 1]];
const KNOWN = 5; // matches before a record says anything

/** sides: [{ wins, games }] → the odds of each. Somebody new: even money (or 2/1 with three sides…). */
function oddsOf(sides) {
  if (sides.some((s) => s.games < KNOWN)) return sides.map(() => [sides.length - 1, 1]);
  const s = sides.map((x) => (x.wins + 2) / (x.games + 4));
  const all = s.reduce((a, b) => a + b, 0);
  return s.map((x) => { const want = (all - x) / x; return ODDS.reduce((a, b) => (Math.abs(Math.log(b[0] / b[1] / want)) < Math.abs(Math.log(a[0] / a[1] / want)) ? b : a)); });
}

class SideBets {
  constructor(room) { this.room = room; this.books = {}; this.due = []; this.seq = 0; }
  get max() { return this.room.settings.sideBets; }

  /** A match begins. sides: [{ name, ids }]; stat: 'da' or 'po', where their records are. */
  open(kind, game, sides, stat) {
    this.void(kind);
    if (!this.max || sides.length < 2) return;
    const record = (id, k) => { const p = this.room.progress.of(id); return (p && p.stat[`${stat}.${k}`]) || 0; };
    const odds = oddsOf(sides.map((s) => ({ wins: s.ids.reduce((n, id) => n + record(id, 'wins'), 0), games: s.ids.reduce((n, id) => n + record(id, 'games'), 0) })));
    this.books[kind] = { id: ++this.seq, game, sides: sides.map((s, i) => ({ ...s, odds: odds[i] })), bets: [], open: true, until: this.room.gameNow() + OPEN_MS, visit: false };
    this.send();
  }
  /** The first visit or shot is over. */
  first(kind) { const b = this.books[kind]; if (b && b.open) { b.visit = true; this.tick(); } }

  put(id, kind, side, stake) {
    const R = this.room;
    const b = this.books[kind];
    const p = R.players.get(id);
    if (!b || !p) throw new Error('There is no match to bet on');
    if (!b.open) throw new Error('Bets are closed');
    if (b.sides.some((s) => s.ids.includes(id))) throw new Error('You are in this match: no bets on it');
    if (!b.sides[side]) throw new Error('Pick who wins');
    if (!Number.isInteger(stake) || stake < MIN || stake > this.max) throw new Error(`A bet is ${MIN} to ${this.max} Maka`);
    if (b.bets.some((x) => x.by === id)) throw new Error('One bet a match');
    if (b.bets.length >= MAX_BETTORS) throw new Error('The book is full');
    R.spend(id, stake, 'that bet');
    b.bets.push({ by: id, name: p.name, side, stake });
    hold(R, id, stake);
    this.send();
  }

  /** ids: who won. at: when the screens have shown it (game clock). null: everybody gets their stake back. */
  over(kind, ids, at = 0) {
    const b = this.books[kind];
    if (!b) return;
    delete this.books[kind];
    const won = ids ? b.sides.map((s, i) => (s.ids.some((id) => ids.includes(id)) ? i : -1)).filter((i) => i >= 0) : [];
    this.due.push({ b, side: won.length === 1 ? won[0] : null, at });
    this.tick();
    this.send();
  }
  void(kind) { this.over(kind, null); }

  pay({ b, side }) {
    const R = this.room;
    b.bets.forEach((x) => {
      hold(R, x.by, -x.stake);
      const [n, d] = b.sides[x.side].odds;
      const back = side === null ? x.stake : x.side === side ? x.stake + Math.max(1, Math.floor((x.stake * n) / d)) : 0;
      give(R, x.by, back);
      if (back > x.stake) R.progress.add(x.by, 'so.bets');
      const p = R.players.get(x.by);
      if (p && p.connected) R.io.to(p.socketId).emit('notice', { good: back >= x.stake, text: side === null ? `📺 No result: your ${x.stake} Maka came back.` : back ? `📺 Your bet on ${b.sides[x.side].name} won: ${back} Maka!` : `📺 ${b.sides[side].name} won. Your ${x.stake} Maka on ${b.sides[x.side].name} are gone.` });
    });
  }

  tick() {
    const now = this.room.gameNow();
    Object.entries(this.books).forEach(([kind, b]) => {
      if (b.game() !== true) this.void(kind); // called off
      else if (b.open && b.visit && now >= b.until) { b.open = false; this.send(); }
    });
    const due = this.due.filter((d) => d.at <= now);
    this.due = this.due.filter((d) => d.at > now);
    due.forEach((d) => this.pay(d));
  }

  /** The server is stopping: results that are in are paid, everything else goes back. */
  refund() { const late = this.due; this.due = []; late.forEach((d) => this.pay(d)); Object.keys(this.books).forEach((k) => this.void(k)); }

  view() {
    return Object.fromEntries(Object.entries(this.books).map(([k, b]) => [k, { id: b.id, open: b.open, left: b.open ? Math.max(0, b.until - this.room.gameNow()) : 0, max: this.max, min: MIN, sides: b.sides.map(({ name, ids, odds }) => ({ name, ids, odds })), bets: b.bets }]));
  }
  send() { this.room.io.to(this.room.channel).emit('sidebets', this.view()); }
}

module.exports = { SideBets, oddsOf, OPEN_MS, MIN };
