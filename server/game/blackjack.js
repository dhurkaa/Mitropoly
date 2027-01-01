'use strict';

/**
 * Blackjack for up to 7 players against a live dealer. Six decks, dealer stands on all 17s,
 * blackjack pays 3:2, insurance 2:1, late surrender (host switch), double on any two cards (also
 * after a split), split equal values up to four hands, split aces get one card each.
 *
 * Bets leave the wallet when they are placed and come back (with the winnings) when the dealer has
 * finished paying. The hole card and the shoe are never sent before they are turned over.
 */

const { TableGame, fail } = require('./tableGame');

const SEATS = 7;
const DECKS = 6;
const BET_MS = 15000;
const TURN_MS = 20000;
const AWAY_TURN_MS = 3000;
const INSURANCE_MS = 10000;
const CUT_MS = 8000;
const MAX_HANDS = 4;
const SPEEDS = { relaxed: 1.4, normal: 1, fast: 0.5 };
const RANKS = '23456789TJQKA';
const SUITS = 'cdhs';

const valueOf = (c) => (c[0] === 'A' ? 11 : 'TJQK'.includes(c[0]) ? 10 : Number(c[0]));

/** { total, soft }: soft while an ace still counts as 11. */
function total(cards) {
  let t = cards.reduce((n, c) => n + valueOf(c), 0);
  let aces = cards.filter((c) => c[0] === 'A').length;
  while (t > 21 && aces) { t -= 10; aces -= 1; }
  return { total: t, soft: aces > 0 };
}
const isBlackjack = (cards) => cards.length === 2 && total(cards).total === 21;

const WORDS = ['', '', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty', 'Twenty-one'];
/** How the dealer says a hand: "Soft 17", "Twenty", "Bust!". */
function callTotal(cards) {
  const { total: t, soft } = total(cards);
  if (t > 21) return 'Bust!';
  return soft && t < 21 ? `Soft ${t}` : WORDS[t];
}

/** Basic strategy for these rules (6 decks, dealer stands on soft 17, double after split). */
function hint(hand, up, can) {
  const d = valueOf(up);
  const { total: t, soft } = total(hand.cards);
  const between = (a, b) => d >= a && d <= b;
  if (can.split) {
    const v = valueOf(hand.cards[0]);
    if (v === 11 || v === 8) return 'split';
    if (v === 9 && d !== 7 && d < 10) return 'split';
    if (v === 7 && between(2, 7)) return 'split';
    if (v === 6 && between(2, 6)) return 'split';
    if (v === 4 && between(5, 6)) return 'split';
    if ((v === 2 || v === 3) && between(2, 7)) return 'split';
  }
  if (can.surrender && !soft && ((t === 16 && d >= 9) || (t === 15 && d === 10))) return 'surrender';
  if (soft) {
    if (t >= 19) return 'stand';
    if (t === 18) return can.double && between(3, 6) ? 'double' : d >= 9 ? 'hit' : 'stand';
    const from = { 17: 3, 16: 4, 15: 4, 14: 5, 13: 5 }[t];
    return can.double && from && between(from, 6) ? 'double' : 'hit';
  }
  if (t >= 17) return 'stand';
  if (t >= 13) return d <= 6 ? 'stand' : 'hit';
  if (t === 12) return between(4, 6) ? 'stand' : 'hit';
  if (can.double && ((t === 11 && d !== 11) || (t === 10 && d <= 9) || (t === 9 && between(3, 6)))) return 'double';
  return 'hit';
}

class BlackjackTable extends TableGame {
  constructor(o = {}) {
    super({ ...o, seats: SEATS });
    this.min = 10;
    this.max = 500;
    this.surrenderOn = true;
    this.skipShuffle = false;
    this.shoe = [];
    this.used = [];
    this.cutAt = 0;      // when this many cards are left, the cut card comes out
    this.bets = {};      // seat -> amount (already taken from the wallet)
    this.lastBet = {};   // player id -> last amount, for "Repeat bet"
    this.round = null;
    this.deadline = 0;
    this.roundNo = 0;
    this.cut = null;     // { id, deadline } while a player places the cut card
    this.session = {};   // player id -> { name, net } for the chalkboard
    this.onSettled = null; // (results) for stats and XP
  }

  configure({ min, max, surrender, speed, skipShuffle } = {}) {
    if (min !== undefined) this.min = min;
    if (max !== undefined) this.max = Math.max(this.min, max);
    if (surrender !== undefined) this.surrenderOn = Boolean(surrender);
    if (speed !== undefined) this.pace = SPEEDS[speed] || 1;
    if (skipShuffle !== undefined) this.skipShuffle = Boolean(skipShuffle);
  }

  actions() {
    return {
      bet: (id, d) => this.bet(id, d.amount),
      unbet: (id) => this.unbet(id),
      deal: (id) => this.dealNow(id),
      cut: (id, d) => this.placeCut(id, d.at),
      insurance: (id, d) => this.insure(id, d.yes === true),
      hit: (id) => this.play(id, 'hit'),
      stand: (id) => this.play(id, 'stand'),
      double: (id) => this.play(id, 'double'),
      split: (id) => this.play(id, 'split'),
      surrender: (id) => this.play(id, 'surrender'),
    };
  }

  // ---------- betting ----------
  bettingOpen() { return this.phase === 'idle' || this.phase === 'betting'; }

  bet(id, amount) {
    const seat = this.seatOf(id);
    if (seat < 0) fail('Sit at the Blackjack table first');
    if (!this.bettingOpen()) fail('No more bets: wait for the next round');
    this.needReady();
    amount = Math.floor(Number(amount));
    if (!Number.isFinite(amount) || amount < this.min || amount > this.max) fail(`Bets are ${this.min} to ${this.max} Maka here`);
    const had = this.bets[seat] || 0;
    if (amount > had) this.charge(id, amount - had);
    else if (amount < had) this.bank.give(id, had - amount);
    this.bets[seat] = amount;
    this.lastBet[id] = amount;
    this.step(0, { t: 'bet', seat, id, amount });
    if (this.phase === 'idle') { this.phase = 'betting'; this.deadline = this.now() + BET_MS; }
    // Everybody has bet: no reason to wait for the clock.
    if (this.occupied().every((s) => this.bets[s])) this.deadline = Math.min(this.deadline, this.now() + 2500);
  }

  charge(id, amount) {
    try { this.bank.take(id, amount); } catch (err) { fail(err.message); }
  }

  unbet(id) {
    const seat = this.seatOf(id);
    if (!this.bettingOpen() || !this.bets[seat]) return;
    this.bank.give(id, this.bets[seat]);
    delete this.bets[seat];
    this.step(0, { t: 'bet', seat, id, amount: 0 });
    if (!Object.keys(this.bets).length) { this.phase = 'idle'; this.deadline = 0; }
  }

  dealNow(id) {
    if (this.phase !== 'betting' || !this.bets[this.seatOf(id)]) fail('Place a bet first');
    if (this.occupied().some((s) => !this.bets[s] && this.seats[s].connected)) fail('Someone is still placing a bet');
    this.closeBets();
  }

  // ---------- the shoe ----------
  closeBets() {
    this.deadline = 0;
    this.step(900, { t: 'closed', say: 'No more bets' });
    if (this.shoe.length <= this.cutAt) return this.newShoe();
    this.deal();
  }

  newShoe() {
    const cards = [];
    for (let d = 0; d < DECKS; d++) for (const r of RANKS) for (const s of SUITS) cards.push(r + s);
    this.shoe = this.shuffle(cards);
    this.used = [];
    this.setCut(0.5);
    if (this.skipShuffle) { this.burn(); return this.deal(); }
    this.step(5000, { t: 'shuffle', say: 'New shoe' });
    // Someone with a bet down gets to place the cut card.
    const seats = Object.keys(this.bets).map(Number).filter((s) => this.seats[s] && this.seats[s].connected);
    if (!seats.length) { this.burn(); return this.deal(); }
    const seat = this.pick(seats);
    this.cut = { id: this.seats[seat].id, seat };
    this.phase = 'cut';
    this.deadline = this.readyAt + CUT_MS;
    this.step(0, { t: 'askCut', seat, say: `${this.seats[seat].name}, cut the cards?` });
  }

  /** at 0..1: how deep the player pushed the card in. It ends up 20–30% from the back. */
  setCut(at) { this.cutAt = Math.round(DECKS * 52 * (0.2 + 0.1 * at)); }

  placeCut(id, at) {
    if (this.phase !== 'cut' || !this.cut || this.cut.id !== id) fail("It's not your cut");
    this.needReady();
    this.finishCut(Math.min(1, Math.max(0, Number(at) || 0)));
  }

  finishCut(at) {
    this.setCut(at);
    // The cards behind the cut go to the front, as at a real table.
    const n = Math.min(this.shoe.length - 1, Math.max(1, Math.round(at * this.shoe.length)));
    this.shoe = [...this.shoe.slice(n), ...this.shoe.slice(0, n)];
    this.step(1200, { t: 'cut', seat: this.cut.seat, pos: at });
    this.cut = null;
    this.deadline = 0;
    this.burn();
    this.deal();
  }

  burn() { this.used.push(this.shoe.pop()); this.step(600, { t: 'burn' }); }

  draw() {
    // Never in practice (a quarter of the shoe is still behind the cut card), but never crash either.
    if (!this.shoe.length) { this.shoe = this.shuffle(this.used); this.used = []; }
    return this.shoe.pop();
  }

  // ---------- a round ----------
  deal() {
    this.roundNo += 1;
    const seats = Object.keys(this.bets).map(Number).sort((a, b) => a - b); // first base to third base
    const hands = seats.map((seat) => ({
      seat, id: this.seats[seat].id, name: this.seats[seat].name, bet: this.bets[seat],
      cards: [], split: false, aces: false, doubled: false, done: false, result: null, pay: 0,
    }));
    this.round = { no: this.roundNo, hands, dealer: [], holeUp: false, turn: -1, insurance: {}, paid: false };
    this.bets = {};
    this.phase = 'playing';
    // Up to about 3–4 seconds for the whole deal, however many players there are.
    const ms = Math.min(600, Math.max(260, 3600 / (seats.length * 2 + 2)));
    for (let k = 0; k < 2; k++) {
      hands.forEach((h, i) => { const c = this.draw(); h.cards.push(c); this.step(ms, { t: 'card', hand: i, seat: h.seat, card: c }); });
      const c = this.draw();
      this.round.dealer.push(c);
      this.step(ms, k ? { t: 'hole' } : { t: 'dealerCard', card: c });
    }
    hands.forEach((h) => { if (isBlackjack(h.cards)) { h.done = true; h.blackjack = true; this.step(500, { t: 'say', seat: h.seat, say: 'Blackjack!', big: true }); } });
    const up = this.round.dealer[0];
    if (up[0] === 'A') {
      this.phase = 'insurance';
      this.step(500, { t: 'askInsurance', say: 'Insurance?' });
      this.deadline = this.readyAt + INSURANCE_MS;
      return;
    }
    if (valueOf(up) === 10) return this.peek();
    this.nextHand();
  }

  insure(id, yes) {
    const r = this.round;
    if (this.phase !== 'insurance') fail('Insurance is closed');
    const h = r.hands.find((x) => x.id === id);
    if (!h) fail('You have no hand this round');
    if (r.insurance[h.seat] !== undefined) return;
    this.needReady();
    const amount = yes ? Math.floor(h.bet / 2) : 0;
    if (amount) this.charge(id, amount);
    r.insurance[h.seat] = amount;
    this.step(0, { t: 'insurance', seat: h.seat, amount });
    if (r.hands.every((x) => r.insurance[x.seat] !== undefined)) this.closeInsurance();
  }

  closeInsurance() {
    this.phase = 'playing';
    this.deadline = 0;
    this.peek();
  }

  /** With an ace or a ten showing, the dealer looks under the corner of the hole card. */
  peek() {
    const r = this.round;
    this.step(1300, { t: 'peek' });
    const bj = isBlackjack(r.dealer);
    const insured = Object.entries(r.insurance).filter(([, n]) => n > 0);
    if (bj) {
      this.revealHole();
      insured.forEach(([seat, n]) => { r.hands.find((h) => h.seat === Number(seat)).insPay = n * 3; this.step(500, { t: 'insurancePaid', seat: Number(seat), amount: n * 3 }); });
      return this.settle();
    }
    if (insured.length) this.step(700, { t: 'insuranceLost', seats: insured.map(([s]) => Number(s)), say: 'No blackjack' });
    this.nextHand();
  }

  /** What this hand may do now. */
  options(h) {
    const r = this.round;
    const two = h.cards.length === 2;
    const same = two && valueOf(h.cards[0]) === valueOf(h.cards[1]);
    const count = r.hands.filter((x) => x.seat === h.seat).length;
    return {
      hit: true,
      stand: true,
      double: two && !h.aces,
      split: same && count < MAX_HANDS && !h.aces,
      surrender: this.surrenderOn && two && !h.split,
    };
  }

  nextHand() {
    const r = this.round;
    const i = r.hands.findIndex((h, k) => k > r.turn && !h.done);
    const j = i >= 0 ? i : r.hands.findIndex((h) => !h.done);
    if (j < 0) return this.dealerTurn();
    r.turn = j;
    const h = r.hands[j];
    if (h.cards.length < 2) {
      // The second hand of a split gets its card when its turn comes.
      this.giveCard(h, j, 600);
      if (h.done) return this.nextHand();
    }
    this.step(450, { t: 'turn', hand: j, seat: h.seat, say: callTotal(h.cards) });
    this.deadline = this.readyAt + (this.away(h.id) ? AWAY_TURN_MS : TURN_MS);
  }

  giveCard(h, i, ms, extra = {}) {
    const card = this.draw();
    h.cards.push(card);
    this.step(ms, { t: 'card', hand: i, seat: h.seat, card, ...extra });
    const { total: t } = total(h.cards);
    if (t > 21) { h.done = true; h.result = 'bust'; this.step(900, { t: 'bust', hand: i, seat: h.seat, say: 'Bust!' }); } else if (t === 21 || h.aces || h.doubled) h.done = true;
  }

  play(id, what) {
    const r = this.round;
    if (this.phase !== 'playing' || !r || r.turn < 0 || r.settled) fail("It's not your turn");
    const h = r.hands[r.turn];
    if (!h || h.id !== id || h.done) fail("It's not your turn");
    this.needReady();
    if (!this.options(h)[what]) fail(`You can't ${what} this hand`);
    this.doPlay(h, what);
  }

  doPlay(h, what) {
    const r = this.round;
    const i = r.turn;
    this.deadline = 0;
    if (what === 'hit') {
      this.step(0, { t: 'gesture', seat: h.seat, g: 'hit' });
      this.giveCard(h, i, 600);
      if (!h.done) {
        this.step(250, { t: 'say', seat: h.seat, say: callTotal(h.cards) });
        this.deadline = this.readyAt + TURN_MS;
        return;
      }
      if (!h.result) this.step(300, { t: 'say', seat: h.seat, say: callTotal(h.cards) });
    } else if (what === 'stand') {
      this.step(300, { t: 'gesture', seat: h.seat, g: 'stand' });
      h.done = true;
    } else if (what === 'double') {
      this.charge(h.id, h.bet);
      h.bet *= 2;
      h.doubled = true;
      this.step(500, { t: 'double', hand: i, seat: h.seat, bet: h.bet, say: h.bet >= this.max ? 'Double! Good luck' : 'Double' });
      this.giveCard(h, i, 700, { sideways: true });
      if (!h.result) this.step(300, { t: 'say', seat: h.seat, say: callTotal(h.cards) });
    } else if (what === 'split') {
      this.charge(h.id, h.bet);
      const second = { ...h, cards: [h.cards.pop()], split: true };
      h.split = true;
      const aces = h.cards[0][0] === 'A';
      h.aces = aces;
      second.aces = aces;
      r.hands.splice(i + 1, 0, second);
      this.step(800, { t: 'split', hand: i, seat: h.seat, say: 'Split' });
      this.giveCard(h, i, 600);
      if (!h.done) {
        this.step(250, { t: 'say', seat: h.seat, say: callTotal(h.cards) });
        this.deadline = this.readyAt + TURN_MS;
        return;
      }
    } else if (what === 'surrender') {
      h.done = true;
      h.result = 'surrender';
      this.step(900, { t: 'surrender', hand: i, seat: h.seat, say: 'Surrender' });
    }
    this.nextHand();
  }

  revealHole() {
    const r = this.round;
    r.holeUp = true;
    this.step(800, { t: 'reveal', card: r.dealer[1], say: isBlackjack(r.dealer) ? 'Dealer has blackjack' : `Dealer has ${total(r.dealer).total}` });
  }

  dealerTurn() {
    const r = this.round;
    r.turn = -1;
    this.revealHole();
    // Nobody left to beat (all bust, surrendered or paid as blackjack): no need to draw.
    if (r.hands.some((h) => !h.result && !h.blackjack)) {
      while (total(r.dealer).total < 17) {
        const card = this.draw();
        r.dealer.push(card);
        this.step(700, { t: 'dealerCard', card });
      }
      const t = total(r.dealer).total;
      this.step(700, { t: 'say', say: t > 21 ? 'Dealer busts!' : `Dealer has ${t}`, big: t > 21 });
    }
    this.settle();
  }

  settle() {
    const r = this.round;
    const d = total(r.dealer).total;
    const dBJ = isBlackjack(r.dealer);
    r.settled = true;
    r.hands.forEach((h) => {
      const t = total(h.cards).total;
      if (h.result === 'bust') h.pay = 0;
      else if (h.result === 'surrender') h.pay = Math.floor(h.bet / 2);
      else if (h.blackjack) { h.result = dBJ ? 'push' : 'blackjack'; h.pay = dBJ ? h.bet : h.bet + Math.floor(h.bet * 1.5); }
      else if (dBJ) { h.result = 'lose'; h.pay = 0; }
      else if (d > 21 || t > d) { h.result = 'win'; h.pay = h.bet * 2; }
      else if (t === d) { h.result = 'push'; h.pay = h.bet; }
      else { h.result = 'lose'; h.pay = 0; }
    });
    // From right to left, as dealers do.
    const ms = Math.min(700, 2600 / r.hands.length);
    r.hands.map((h, i) => [h, i]).reverse().forEach(([h, i]) => {
      if (h.result === 'bust' || h.result === 'surrender') return; // already collected
      this.step(ms, { t: 'pay', hand: i, seat: h.seat, result: h.result, bet: h.bet, pay: h.pay });
    });
    const best = r.hands.reduce((m, h) => Math.max(m, h.pay - h.bet), 0);
    if (best >= this.max) this.step(1200, { t: 'say', say: 'Nice hand!', clap: true });
    this.step(1300, { t: 'clear' });
    this.phase = 'settling';
    this.deadline = this.readyAt;
  }

  /** The dealer has finished paying: now the Maka is really back in the wallets. */
  payOut() {
    const r = this.round;
    if (!r || r.paid) return;
    r.paid = true;
    const by = new Map();
    r.hands.forEach((h) => {
      const x = by.get(h.id) || { id: h.id, name: h.name, back: 0, put: 0, hands: 0, won: 0, blackjack: false };
      x.back += h.pay + (h.insPay || 0);
      x.put += h.bet;
      x.hands += 1;
      if (h.pay > h.bet) x.won += 1;
      if (h.result === 'blackjack') x.blackjack = true;
      if (h.doubled && h.pay > h.bet) x.doubled = true;
      by.set(h.id, x);
    });
    Object.entries(r.insurance).forEach(([seat, n]) => { by.get(r.hands.find((h) => h.seat === Number(seat)).id).put += n; });
    by.forEach((x) => {
      if (x.back) this.bank.give(x.id, x.back);
      const s = this.session[x.id] = this.session[x.id] || { net: 0 };
      s.name = x.name;
      s.net += x.back - x.put;
    });
    r.hands.forEach((h) => this.used.push(...h.cards));
    this.used.push(...r.dealer);
    if (this.onSettled) this.onSettled([...by.values()]);
  }

  /** The server is stopping mid-round: bets go back, finished rounds are paid. */
  refund() {
    Object.entries(this.bets).forEach(([seat, n]) => this.bank.give(this.seats[seat].id, n));
    this.bets = {};
    const r = this.round;
    if (!r || r.paid) return;
    if (r.settled) return this.payOut();
    r.paid = true;
    r.hands.forEach((h) => this.bank.give(h.id, h.bet));
    Object.entries(r.insurance).forEach(([seat, n]) => { if (n) this.bank.give(r.hands.find((h) => h.seat === Number(seat)).id, n); });
  }

  /** Maka of theirs that is on the table right now. */
  atStake(id) {
    const seat = this.seatOf(id);
    const r = this.round;
    return (this.bets[seat] || 0) + (r && !r.paid ? r.hands.filter((h) => h.id === id).reduce((n, h) => n + h.bet, 0) : 0);
  }

  onLeave(id, seat) {
    if (this.bets[seat]) this.unbet(id);
    if (this.cut && this.cut.id === id) this.finishCut(this.rng());
    // Cards already on the table are played out: they stand, and any winnings reach their wallet.
    const r = this.round;
    if (!r || r.settled) return;
    if (this.phase === 'insurance' && r.hands.some((h) => h.id === id) && r.insurance[seat] === undefined) {
      r.insurance[seat] = 0;
      if (r.hands.every((x) => r.insurance[x.seat] !== undefined)) this.closeInsurance();
    }
    const mine = r.turn >= 0 && r.hands[r.turn] && r.hands[r.turn].id === id;
    r.hands.forEach((h) => { if (h.id === id) h.done = true; });
    if (mine && !r.settled && this.phase === 'playing') this.nextHand();
  }

  afterLeave() {
    if (this.phase === 'betting' && this.occupied().length && this.occupied().every((s) => this.bets[s])) this.deadline = Math.min(this.deadline, this.now() + 2500);
  }

  tick() {
    const now = this.now();
    if (!this.deadline || now < this.deadline) {
      // Someone who has been gone for a minute doesn't hold up the table.
      const r = this.round;
      const h = this.phase === 'playing' && r && r.turn >= 0 && r.hands[r.turn];
      if (h && this.deadline > now + AWAY_TURN_MS && now >= this.readyAt && this.away(h.id)) { this.deadline = now + AWAY_TURN_MS; return true; }
      return false;
    }
    this.deadline = 0;
    if (this.phase === 'betting') this.closeBets();
    else if (this.phase === 'cut') this.finishCut(this.rng());
    else if (this.phase === 'insurance') {
      this.round.hands.forEach((h) => { if (this.round.insurance[h.seat] === undefined) this.round.insurance[h.seat] = 0; });
      this.closeInsurance();
    } else if (this.phase === 'playing') {
      this.addLog(`${this.round.hands[this.round.turn].name} ran out of time and stands.`);
      this.doPlay(this.round.hands[this.round.turn], 'stand');
    } else if (this.phase === 'settling') {
      this.payOut();
      this.phase = 'idle';
      this.step(0, { t: 'open', say: 'Place your bets' });
    } else return false;
    return true;
  }

  snapshot(viewerId) {
    const r = this.round;
    const live = r && this.phase !== 'idle' && this.phase !== 'betting' && this.phase !== 'cut';
    const seat = this.seatOf(viewerId);
    const turn = live && r.turn >= 0 ? r.hands[r.turn] : null;
    const mine = turn && turn.id === viewerId;
    const can = mine ? this.options(turn) : null;
    return {
      ...this.base(),
      min: this.min, max: this.max, surrender: this.surrenderOn, pace: this.pace,
      bets: this.bets,
      cut: this.cut && this.phase === 'cut' ? this.cut.seat : null,
      remaining: this.phase === 'settling' ? 0 : this.left(this.deadline),
      round: live ? {
        no: r.no,
        hands: r.hands.map((h) => ({
          seat: h.seat, id: h.id, name: h.name, bet: h.bet, cards: h.cards, doubled: h.doubled, split: h.split,
          done: h.done, result: h.result, pay: r.settled ? h.pay : 0, total: total(h.cards).total, soft: total(h.cards).soft, call: h.blackjack ? 'Blackjack' : callTotal(h.cards),
        })),
        // The hole card is only ever in here once it has been turned over.
        dealer: r.holeUp ? r.dealer : r.dealer.map((c, i) => (i === 1 ? null : c)),
        dealerTotal: r.holeUp ? total(r.dealer).total : null,
        turn: r.turn,
        insurance: r.insurance,
      } : null,
      me: seat >= 0 ? {
        lastBet: this.lastBet[viewerId] || 0,
        can,
        hint: mine ? hint(turn, r.dealer[0], can) : null,
        needInsurance: Boolean(this.phase === 'insurance' && r.hands.some((h) => h.id === viewerId) && r.insurance[seat] === undefined),
      } : null,
      shoe: Math.round((this.shoe.length / (DECKS * 52)) * 20) / 20, // how full it looks, not the count
      session: Object.values(this.session),
    };
  }
}

module.exports = { BlackjackTable, BLACKJACK_SEATS: SEATS, total, isBlackjack, callTotal, hint, SPEEDS };
