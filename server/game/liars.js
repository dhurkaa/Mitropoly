'use strict';

/**
 * Gënjeshtari (The Liar), 2–4 players. Bluff with cards or dice; whoever is caught out (or accuses an
 * honest player) drinks the next of their six little cups. Five hold water, one holds chili sauce. A
 * player's tray stays as it is between rounds, so every drink is riskier. Last one sitting wins.
 *
 *   deck – 24 cards: 7 burek, 7 kafe, 7 qebapa, 3 xhoker (wild). Five cards each; every play is
 *          1–3 cards face down, claimed to be the table card.
 *   dice – five dice each under a cup; bids on how many dice of a face are on the whole table
 *          (ones are wild), each higher than the last.
 */

const NAMES = require('./names');
const { TableGame, fail } = require('./tableGame');

const SEATS = 4;
const TURN_MS = 30000;
const AWAY_TURN_MS = 4000;
const DRINK_MS = 8000; // to pick the cup up yourself; then it happens anyway
const OVER_MS = 9000;
const CUPS = 6;
const CARDS = 24;
const KINDS = ['B', 'K', 'Q'];
/** What card number 0–23 is. */
const kindOf = (c) => (c < 7 ? 'B' : c < 14 ? 'K' : c < 21 ? 'Q' : 'X');
const honest = (c, table) => kindOf(c) === table || kindOf(c) === 'X';
const CARD = { B: 'Burek', K: 'Kafe', Q: 'Qebapa' };

class LiarsTable extends TableGame {
  constructor(o = {}) {
    super({ ...o, seats: SEATS });
    this.buyIn = 0;
    this.game = null;
    this.deadline = 0;
    this.session = {}; // id -> { name, wins }
    this.onOver = null; // ({ winner, players })
  }

  actions() {
    return {
      start: (id, d) => this.start(id, d.mode),
      play: (id, d) => this.playCards(id, d.cards),
      bid: (id, d) => this.bid(id, d.count, d.face),
      liar: (id) => this.callLiar(id),
      drink: (id) => this.drink(id),
    };
  }

  running() { return this.phase === 'turn' || this.phase === 'drink'; }
  player(id) { return this.game ? this.game.players.find((p) => p.id === id) : null; }
  inGame(id) { const p = this.player(id); return Boolean(this.running() && p && p.alive); }
  alive() { return this.game.players.filter((p) => p.alive); }

  start(id, mode) {
    if (this.seatOf(id) < 0) fail(`Sit at the ${NAMES.liars} first`);
    if (this.running()) fail('A game is running');
    this.needReady();
    const seats = this.occupied();
    if (seats.length < 2) fail(`${NAMES.liars} needs at least 2 players`);
    const paid = [];
    try {
      if (this.buyIn) seats.forEach((s) => { this.bank.take(this.seats[s].id, this.buyIn); paid.push(this.seats[s].id); });
    } catch (err) {
      paid.forEach((pid) => this.bank.give(pid, this.buyIn));
      fail(err.message);
    }
    this.game = {
      mode: mode === 'dice' ? 'dice' : 'deck',
      players: seats.map((s) => ({
        seat: s, id: this.seats[s].id, name: this.seats[s].name, alive: true, hand: [], dice: [],
        cups: 0, hot: Math.floor(this.rng() * CUPS), // which cup is the chili: never leaves the server
      })),
      pot: this.buyIn * seats.length,
      table: null, turn: -1, last: null, bid: null, round: 0, drinker: null, reveal: null, winner: null,
    };
    this.addLog(`New game of ${mode === 'dice' ? "Liar's Dice" : NAMES.liars}${this.buyIn ? ` for ${this.game.pot} Maka` : ''}.`);
    this.newRound(this.pick(this.game.players));
  }

  newRound(starter) {
    const g = this.game;
    g.round += 1;
    g.last = null;
    g.bid = null;
    g.reveal = null;
    g.drinker = null;
    const live = this.alive();
    if (g.mode === 'deck') {
      const deck = this.shuffle(Array.from({ length: CARDS }, (_, i) => i));
      g.players.forEach((p) => { p.hand = p.alive ? deck.splice(0, 5) : []; });
      g.table = this.pick(KINDS);
      this.step(1800, { t: 'deal', seats: live.map((p) => p.seat) });
      this.step(1500, { t: 'tableCard', card: g.table, say: `Everybody plays ${CARD[g.table]}` });
    } else {
      g.players.forEach((p) => { p.dice = p.alive ? Array.from({ length: 5 }, () => 1 + Math.floor(this.rng() * 6)) : []; });
      this.step(1800, { t: 'shake', seats: live.map((p) => p.seat), say: 'Shake the dice' });
    }
    this.phase = 'turn';
    this.setTurn(starter);
  }

  setTurn(p) {
    this.game.turn = p.seat;
    this.step(0, { t: 'turn', seat: p.seat });
    this.deadline = this.readyAt + (this.away(p.id) ? AWAY_TURN_MS : TURN_MS);
  }

  /** Living players after this seat, in turn order. */
  after(seat) {
    const live = this.alive().filter((p) => p.seat !== seat).sort((a, b) => a.seat - b.seat);
    return [...live.filter((p) => p.seat > seat), ...live.filter((p) => p.seat < seat)];
  }

  current(id) {
    const g = this.game;
    if (this.phase !== 'turn' || !g) fail('No turn to play');
    const p = this.player(id);
    if (!p || !p.alive || g.turn !== p.seat) fail("It's not your turn");
    this.needReady();
    return p;
  }

  /** Nothing left to play: the only move is to call the last play. */
  mustCall(p) { return this.game.mode === 'deck' && Boolean(this.game.last) && p.hand.length === 0; }

  playCards(id, cards) {
    const g = this.game;
    const p = this.current(id);
    if (g.mode !== 'deck') fail('This is a dice game');
    if (!Array.isArray(cards)) fail('Pick 1 to 3 cards');
    const list = [...new Set(cards.map(Number))];
    if (list.length < 1 || list.length > 3 || list.length !== cards.length) fail('Pick 1 to 3 cards');
    if (!list.every((c) => p.hand.includes(c))) fail("You don't have those cards");
    p.hand = p.hand.filter((c) => !list.includes(c));
    g.last = { seat: p.seat, count: list.length, cards: list };
    this.step(900, { t: 'play', seat: p.seat, count: list.length, say: `${['One', 'Two', 'Three'][list.length - 1]} ${CARD[g.table]}` });
    // Players who are out of cards are skipped; if nobody else has any, the next one has to call.
    const order = this.after(p.seat);
    this.setTurn(order.find((q) => q.hand.length) || order[0]);
  }

  bid(id, count, face) {
    const g = this.game;
    const p = this.current(id);
    if (g.mode !== 'dice') fail('This is a card game');
    count = Math.floor(Number(count));
    face = Math.floor(Number(face));
    const most = this.alive().length * 5;
    if (!(face >= 2 && face <= 6)) fail('Bid on twos to sixes (ones are wild)');
    if (!(count >= 1 && count <= most)) fail(`There are only ${most} dice on the table`);
    if (g.bid && !(count > g.bid.count || (count === g.bid.count && face > g.bid.face))) fail('Bid more dice, or the same number of a higher face');
    g.bid = { seat: p.seat, count, face };
    this.step(500, { t: 'bid', seat: p.seat, count, face, say: `${count} × ${face}` });
    this.setTurn(this.after(p.seat)[0]);
  }

  callLiar(id) {
    const g = this.game;
    const p = this.current(id);
    if (g.mode === 'deck' ? !g.last : !g.bid) fail('Nobody has claimed anything yet');
    this.doCall(p);
  }

  doCall(p) {
    const g = this.game;
    this.deadline = 0;
    this.step(1100, { t: 'liar', seat: p.seat, say: 'Liar!' });
    let lied;
    let accused;
    if (g.mode === 'deck') {
      accused = g.players.find((q) => q.seat === g.last.seat);
      lied = g.last.cards.some((c) => !honest(c, g.table));
      g.reveal = { seat: accused.seat, cards: g.last.cards.map(kindOf), lied };
      this.step(2200, { t: 'reveal', seat: accused.seat, cards: g.reveal.cards, lied });
    } else {
      accused = g.players.find((q) => q.seat === g.bid.seat);
      const all = this.alive().flatMap((q) => q.dice);
      const actual = all.filter((d) => d === g.bid.face || d === 1).length;
      lied = actual < g.bid.count;
      g.reveal = { seat: accused.seat, dice: Object.fromEntries(this.alive().map((q) => [q.seat, q.dice])), actual, bid: g.bid, lied };
      this.step(3000, { t: 'revealDice', ...g.reveal, say: `There ${actual === 1 ? 'is' : 'are'} ${actual}` });
    }
    const loser = lied ? accused : p;
    this.addLog(lied ? `${p.name} caught ${accused.name} lying.` : `${accused.name} told the truth. ${p.name} was wrong.`);
    this.toCup(loser);
  }

  toCup(p) {
    this.game.drinker = p.seat;
    this.game.turn = -1;
    this.phase = 'drink';
    this.step(1200, { t: 'lift', seat: p.seat, cups: p.cups, say: `${p.name}, pick up your next cup` });
    this.deadline = this.readyAt + (this.away(p.id) ? 500 : DRINK_MS);
  }

  drink(id) {
    const p = this.player(id);
    if (this.phase !== 'drink' || !p || this.game.drinker !== p.seat) fail("It's not your turn to drink");
    this.needReady();
    this.doDrink(p);
  }

  doDrink(p) {
    this.deadline = 0;
    const chili = p.cups >= p.hot;
    p.cups += 1;
    this.step(2600, { t: 'heartbeat', seat: p.seat, cups: p.cups });
    if (chili) {
      this.step(2400, { t: 'chili', seat: p.seat, cups: p.cups, say: 'Chili!' });
      this.step(3200, { t: 'milk', seat: p.seat });
      this.addLog(`CHILI! ${p.name} runs for the milk and is out.`);
      this.out(p);
    } else {
      this.step(1800, { t: 'water', seat: p.seat, cups: p.cups });
      this.addLog(`Only water. ${p.name} is still in (${p.cups}/6).`);
    }
    if (this.finished()) return;
    this.newRound(p.alive ? p : this.after(p.seat)[0]);
  }

  out(p) { p.alive = false; p.hand = []; p.dice = []; }

  finished() {
    const g = this.game;
    const live = this.alive();
    if (live.length > 1) return false;
    const w = live[0] || null;
    g.winner = w ? w.id : null;
    g.turn = -1;
    this.phase = 'over';
    if (w) {
      if (g.pot) this.bank.give(w.id, g.pot);
      const s = this.session[w.id] = this.session[w.id] || { wins: 0 };
      s.name = w.name;
      s.wins += 1;
      this.step(2500, { t: 'win', seat: w.seat, pot: g.pot, say: `${w.name} wins!` });
      this.addLog(`${w.name} is the last one sitting${g.pot ? ` and takes ${g.pot} Maka` : ''}.`);
    }
    if (this.onOver) this.onOver({ winner: g.winner, pot: g.pot, players: g.players.map((p) => ({ id: p.id, name: p.name, water: p.alive ? p.cups : Math.max(0, p.cups - 1) })) });
    g.pot = 0;
    this.deadline = this.readyAt + OVER_MS;
    return true;
  }

  onLeave(id) {
    const p = this.player(id);
    if (!p || !p.alive || !this.running()) return;
    const g = this.game;
    const had = g.turn === p.seat;
    const drinking = g.drinker === p.seat;
    this.out(p);
    this.step(0, { t: 'gone', seat: p.seat });
    if (this.finished()) return;
    // The play they left behind can't be checked against them any more: deal again.
    if (had || drinking || (g.last && g.last.seat === p.seat) || (g.bid && g.bid.seat === p.seat)) this.newRound(this.after(p.seat)[0]);
  }

  refund() {
    const g = this.game;
    if (!g || !g.pot || !this.running()) return;
    const live = this.alive();
    const share = Math.floor(g.pot / live.length);
    live.forEach((p, i) => this.bank.give(p.id, share + (i === 0 ? g.pot - share * live.length : 0)));
    g.pot = 0;
  }

  atStake(id) { return this.game && this.game.pot && this.inGame(id) ? this.buyIn : 0; }

  tick() {
    const now = this.now();
    const g = this.game;
    if (!this.deadline || now < this.deadline) {
      const p = this.phase === 'turn' && g.players.find((q) => q.seat === g.turn);
      if (p && now >= this.readyAt && this.deadline > now + AWAY_TURN_MS && this.away(p.id)) { this.deadline = now + AWAY_TURN_MS; return true; }
      return false;
    }
    this.deadline = 0;
    if (this.phase === 'turn') {
      const p = g.players.find((q) => q.seat === g.turn);
      if (g.mode === 'deck') {
        if (this.mustCall(p)) this.doCall(p);
        else this.playCards(p.id, [p.hand.find((c) => honest(c, g.table)) ?? p.hand[0]]); // out of time: one card, an honest one if there is one
      } else if (g.bid) this.doCall(p);
      else this.bid(p.id, 1, 2);
    } else if (this.phase === 'drink') this.doDrink(g.players.find((q) => q.seat === g.drinker));
    else if (this.phase === 'over') { this.phase = 'idle'; this.game = null; } else return false;
    return true;
  }

  snapshot(viewerId) {
    const g = this.game;
    const me = this.player(viewerId);
    return {
      ...this.base(),
      buyIn: this.buyIn,
      remaining: this.left(this.deadline),
      game: g && {
        mode: g.mode, round: g.round, table: g.table, turn: g.turn, pot: g.pot, drinker: g.drinker, winner: g.winner,
        players: g.players.map((p) => ({ seat: p.seat, id: p.id, name: p.name, alive: p.alive, cards: p.hand.length, dice: p.dice.length, cups: p.cups })),
        last: g.last && { seat: g.last.seat, count: g.last.count }, // what they really were: only in `reveal`
        bid: g.bid,
        reveal: g.reveal,
      },
      me: me ? {
        alive: me.alive,
        hand: me.hand.map((c) => ({ c, k: kindOf(c) })),
        dice: me.dice,
        mustCall: this.phase === 'turn' && g.turn === me.seat && this.mustCall(me),
        canCall: this.phase === 'turn' && g.turn === me.seat && Boolean(g.mode === 'deck' ? g.last : g.bid),
      } : null,
      session: Object.values(this.session),
    };
  }
}

module.exports = { LiarsTable, LIARS_SEATS: SEATS, CARDS, CUPS, kindOf, honest };
