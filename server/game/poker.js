'use strict';

/**
 * No-limit Texas Hold'em cash table for up to 8 seats.
 * Pure state machine: the room calls act(), sit(), leave(), and tick() once a second.
 * Hole cards are only included in snapshot(viewerId) for the viewer (or everyone at showdown).
 *
 * A dealer performs every hand. The rules are decided at once; each event says when it happens
 * (`at`, server time) and how long it takes (`dur`), as at the newer tables (tableGame.js), and
 * clocks only start once the dealer's hands are still. `pace` 0 (the default here) means no dealer:
 * everything happens at once.
 */

const { newDeck, bestHand, compare } = require('./pokerEval');

const SEATS = 8;
const ACTION_MS = 30000;
const DISCONNECTED_ACTION_MS = 8000;
const NEXT_HAND_MS = 3500;
const SHOWDOWN_MS = 7000;
const MAX_EVENTS = 40;
const MAX_LOG = 60;

class PokerError extends Error {}
const fail = (m) => { throw new PokerError(m); };

/** What the dealer's work takes, in ms at normal speed. */
const WORK = { shuffle: 1900, quickShuffle: 450, blind: 480, card: 105, land: 350, act: 620, collect: 750, burn: 380, flop: 1200, street: 850, show: 950, pot: 1500, clear: 600 };
const ONE = ['', '', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King', 'Ace'];
const MANY = ONE.map((w) => (w === 'Six' ? 'Sixes' : `${w}s`));
/** A hand as a dealer says it: "Two pair, Kings and Nines". */
function handWords({ score: [cat, a, b], name }) {
  return [`${ONE[a]} high`, `Pair of ${MANY[a]}`, `Two pair, ${MANY[a]} and ${MANY[b]}`, `Three ${MANY[a]}`, `Straight, ${ONE[a]} high`, `Flush, ${ONE[a]} high`, `Full house, ${MANY[a]} full of ${MANY[b]}`, `Four ${MANY[a]}`, name === 'Royal Flush' ? 'Royal flush' : `Straight flush, ${ONE[a]} high`][cat];
}
const list = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

class PokerGame {
  constructor({ buyIn = 1000, smallBlind = 5, bigBlind = 10, currency = 'Maka', rng = Math.random, now = Date.now } = {}) {
    this.buyIn = buyIn;
    this.sb = smallBlind;
    this.bb = bigBlind;
    this.currency = currency;
    this.rng = rng;
    this.now = now;
    this.seats = Array(SEATS).fill(null); // { id, name, chips, connected }
    this.hand = null;
    this.handNo = 0;
    this.dealer = -1;
    this.phase = 'waiting'; // waiting | playing | showdown
    this.nextHandAt = 0;
    this.seq = 0;
    this.events = [];
    this.log = [];
    /** Called with { handNo, players: [{ id, name, put, won, chips }] } when a hand is decided. */
    this.onHandEnd = null;
    this.pace = 0;
    this.skipShuffle = false;
    this.clock = 0; // the dealer is busy until then
  }

  configure({ speed, skipShuffle }) { this.pace = speed; this.skipShuffle = Boolean(skipShuffle); }
  /** When the dealer has done everything so far. */
  ready() { return Math.max(this.now(), this.clock); }

  money(n) { return `${n} ${this.currency}`; }
  addLog(text) { this.log.push({ seq: ++this.seq, text }); if (this.log.length > MAX_LOG) this.log.shift(); }
  /** Something everybody sees. ms: how long it keeps the dealer busy. */
  emit(ev, ms = 0) {
    const at = this.ready();
    const dur = Math.round(ms * this.pace);
    this.clock = at + dur;
    this.events.push({ seq: ++this.seq, at, dur, ...ev });
    if (this.events.length > MAX_EVENTS) this.events.shift();
  }
  seatOf(id) { return this.seats.findIndex((s) => s && s.id === id); }

  // ---------- seating ----------
  sit(id, name, seat, chips) {
    if (this.seatOf(id) >= 0) fail('Already seated');
    if (!(seat >= 0 && seat < SEATS) || this.seats[seat]) fail('Seat taken');
    this.seats[seat] = { id, name, chips: chips ?? this.buyIn, connected: true };
    this.addLog(`${name} sat down with ${this.money(this.seats[seat].chips)}.`);
    if (this.phase === 'waiting') this.nextHandAt = this.now() + NEXT_HAND_MS;
  }

  /** Removes the player; returns chips they walk away with. */
  leave(id) {
    const s = this.seatOf(id);
    if (s < 0) return 0;
    const p = this.handPlayer(id);
    if (p && !p.folded && this.phase === 'playing') {
      if (this.current() === p) this.doFold(p);
      else {
        // Fold out of turn without moving the action away from whoever is deciding.
        p.folded = true;
        p.acted = true;
        p.last = 'Fold';
        const live = this.hand.players.filter((x) => !x.folded);
        if (live.length === 1) this.winByFold(live[0]);
        else if (this.roundComplete()) this.nextStreet();
      }
    }
    const { chips, name } = this.seats[s];
    this.seats[s] = null;
    this.addLog(`${name} left the table.`);
    return chips;
  }

  setConnected(id, on) {
    const s = this.seatOf(id);
    if (s >= 0) this.seats[s].connected = on;
  }

  rebuy(id) {
    const s = this.seatOf(id);
    if (s < 0) fail('Sit down first');
    const seat = this.seats[s];
    if (this.handPlayer(id) && this.phase === 'playing' && !this.handPlayer(id).folded) fail('Wait for the hand to finish');
    if (seat.chips >= this.bb) fail('You still have chips');
    seat.chips += this.buyIn;
    this.addLog(`${seat.name} bought back in for ${this.money(this.buyIn)}.`);
    this.wake();
  }
  /** Somebody has chips again: if the table was waiting, the next hand can start. */
  wake() { if (this.phase === 'waiting') this.nextHandAt = this.now() + NEXT_HAND_MS; }

  // ---------- hand flow ----------
  eligibleSeats() {
    return this.seats.map((s, i) => (s && s.chips > 0 ? i : -1)).filter((i) => i >= 0);
  }

  nextSeat(from, list) {
    for (let k = 1; k <= SEATS; k++) {
      const s = (from + k) % SEATS;
      if (list.includes(s)) return s;
    }
    return -1;
  }

  shuffle() {
    const d = newDeck();
    for (let i = d.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [d[i], d[j]] = [d[j], d[i]];
    }
    return d;
  }

  startHand() {
    const seats = this.eligibleSeats();
    if (seats.length < 2) { this.phase = 'waiting'; this.hand = null; return; }
    this.handNo += 1;
    this.dealer = this.nextSeat(this.dealer < 0 ? seats[seats.length - 1] : this.dealer, seats);
    const headsUp = seats.length === 2;
    const sbSeat = headsUp ? this.dealer : this.nextSeat(this.dealer, seats);
    const bbSeat = this.nextSeat(sbSeat, seats);
    const deck = this.shuffle();

    const order = [];
    for (let k = 1; k <= SEATS; k++) {
      const s = (this.dealer + k) % SEATS;
      if (seats.includes(s)) order.push(s);
    }
    this.hand = {
      no: this.handNo,
      deck,
      board: [],
      street: 'preflop',
      players: order.map((s) => ({ id: this.seats[s].id, name: this.seats[s].name, seat: s, hole: [], bet: 0, total: 0, folded: false, allIn: false, acted: false, last: null })),
      currentBet: 0,
      minRaise: this.bb,
      dealerSeat: this.dealer,
      sbSeat,
      bbSeat,
      toAct: -1,
      deadline: 0,
      results: null,
      reveal: {},
    };
    this.phase = 'playing';
    // Two rounds of dealing, starting left of the dealer.
    for (let r = 0; r < 2; r++) this.hand.players.forEach((p) => p.hole.push(deck.pop()));
    this.emit({ t: 'shuffle', hand: this.handNo, dealer: this.dealer, quick: this.skipShuffle }, this.skipShuffle ? WORK.quickShuffle : WORK.shuffle);
    this.addLog(`— Hand #${this.handNo} — dealer: ${this.seats[this.dealer].name}`);

    this.postBlind(this.hp(sbSeat), this.sb, 'SB');
    this.postBlind(this.hp(bbSeat), this.bb, 'BB');
    this.hand.currentBet = this.bb;
    const round = this.hand.players.map((p) => p.seat);
    this.emit({ t: 'deal', hand: this.handNo, seats: round, dealer: this.dealer }, round.length * 2 * WORK.card + WORK.land);
    // First to act preflop: left of the big blind (heads-up: the dealer/SB).
    this.setTurn(this.indexOfSeat(this.nextSeat(bbSeat, seats)));
    this.skipIfRoundDone();
  }

  hp(seat) { return this.hand.players.find((p) => p.seat === seat); }
  indexOfSeat(seat) { return this.hand.players.findIndex((p) => p.seat === seat); }
  handPlayer(id) { return this.hand ? this.hand.players.find((p) => p.id === id) : null; }
  current() { return this.hand && this.hand.toAct >= 0 ? this.hand.players[this.hand.toAct] : null; }

  postBlind(p, amount, label) {
    const seat = this.seats[p.seat];
    const amt = Math.min(amount, seat.chips);
    this.putIn(p, amt);
    p.last = label;
    this.addLog(`${seat.name} posts ${label} ${this.money(amt)}.`);
    this.emit({ t: 'blind', seat: p.seat, amount: amt, big: label === 'BB', stack: seat.chips }, WORK.blind);
  }

  putIn(p, amount) {
    const seat = this.seats[p.seat];
    seat.chips -= amount;
    p.bet += amount;
    p.total += amount;
    if (seat.chips === 0) p.allIn = true;
  }

  setTurn(idx) {
    const h = this.hand;
    h.toAct = idx;
    if (idx >= 0) {
      const seat = this.seats[h.players[idx].seat];
      h.deadline = this.ready() + (seat && seat.connected ? ACTION_MS : DISCONNECTED_ACTION_MS);
      this.emit({ t: 'turn', seat: h.players[idx].seat });
    }
  }

  canAct(p) { return !p.folded && !p.allIn; }

  /** Next player after index i who can still act, or -1. */
  nextActor(i) {
    const n = this.hand.players.length;
    for (let k = 1; k <= n; k++) {
      const j = (i + k) % n;
      if (this.canAct(this.hand.players[j])) return j;
    }
    return -1;
  }

  roundComplete() {
    const h = this.hand;
    const actors = h.players.filter((p) => this.canAct(p));
    if (actors.length === 0) return true;
    if (actors.length === 1 && actors[0].bet >= h.currentBet) return true;
    return actors.every((p) => p.acted && p.bet === h.currentBet);
  }

  skipIfRoundDone() {
    if (this.phase !== 'playing') return;
    const live = this.hand.players.filter((p) => !p.folded);
    if (live.length === 1) return this.winByFold(live[0]);
    const cur = this.current();
    if (this.roundComplete() || !cur || !this.canAct(cur)) this.afterAction();
  }

  // ---------- actions ----------
  act(id, type, payload = {}) {
    try {
      if (type === 'rebuy') { this.rebuy(id); return { ok: true }; }
      if (this.phase !== 'playing') fail('No hand in progress');
      const p = this.current();
      if (!p || p.id !== id) fail("It's not your turn");
      const seat = this.seats[p.seat];
      const h = this.hand;
      const toCall = h.currentBet - p.bet;
      switch (type) {
        case 'fold':
          this.doFold(p);
          return { ok: true };
        case 'check':
          if (toCall > 0) fail(`You must call ${this.money(toCall)} or fold`);
          p.last = 'Check';
          this.addLog(`${seat.name} checks.`);
          break;
        case 'call': {
          if (toCall <= 0) fail('Nothing to call — check instead');
          const amt = Math.min(toCall, seat.chips);
          this.putIn(p, amt);
          p.last = p.allIn ? 'All-in' : 'Call';
          this.addLog(`${seat.name} ${p.allIn ? 'calls all-in' : 'calls'} ${this.money(amt)}.`);
          this.emit({ t: 'chips', seat: p.seat, amount: amt, bet: p.bet, stack: seat.chips });
          break;
        }
        case 'raise':
        case 'allin': {
          const max = p.bet + seat.chips;
          let to = type === 'allin' ? max : Math.floor(Number(payload.to));
          if (!Number.isFinite(to)) fail('Invalid amount');
          if (to > max) fail('Not enough chips');
          if (to <= h.currentBet) {
            if (type === 'allin') { // all-in for less than (or equal to) a call
              const amt = seat.chips;
              this.putIn(p, amt);
              p.last = 'All-in';
              this.addLog(`${seat.name} calls all-in ${this.money(amt)}.`);
              this.emit({ t: 'chips', seat: p.seat, amount: amt, bet: p.bet, stack: seat.chips });
              break;
            }
            fail(`Raise must be more than ${this.money(h.currentBet)}`);
          }
          const raiseBy = to - h.currentBet;
          if (raiseBy < h.minRaise && to !== max) fail(`Minimum raise is to ${this.money(h.currentBet + h.minRaise)}`);
          const amt = to - p.bet;
          const wasBet = h.currentBet === 0;
          this.putIn(p, amt);
          if (raiseBy >= h.minRaise) h.minRaise = raiseBy;
          h.currentBet = to;
          // Re-open action for everyone else.
          h.players.forEach((o) => { if (o !== p && this.canAct(o)) o.acted = false; });
          p.last = p.allIn ? 'All-in' : wasBet ? 'Bet' : 'Raise';
          this.addLog(`${seat.name} ${p.allIn ? 'goes all-in to' : wasBet ? 'bets' : 'raises to'} ${this.money(to)}.`);
          this.emit({ t: 'chips', seat: p.seat, amount: amt, bet: p.bet, stack: seat.chips });
          break;
        }
        default:
          fail('Unknown action');
      }
      p.acted = true;
      this.emit({ t: 'act', seat: p.seat, action: p.last, bet: p.bet }, WORK.act);
      this.afterAction();
      return { ok: true };
    } catch (e) {
      if (e instanceof PokerError) return { ok: false, error: e.message };
      throw e;
    }
  }

  doFold(p) {
    p.folded = true;
    p.acted = true;
    p.last = 'Fold';
    const seat = this.seats[p.seat];
    this.addLog(`${seat ? seat.name : 'Player'} folds.`);
    this.emit({ t: 'act', seat: p.seat, action: 'Fold' }, WORK.act);
    this.afterAction();
  }

  afterAction() {
    if (this.phase !== 'playing') return;
    const h = this.hand;
    const live = h.players.filter((p) => !p.folded);
    if (live.length === 1) return this.winByFold(live[0]);
    if (!this.roundComplete()) {
      const nxt = this.nextActor(h.toAct < 0 ? h.players.length - 1 : h.toAct);
      return this.setTurn(nxt);
    }
    this.nextStreet();
  }

  nextStreet() {
    const h = this.hand;
    this.collect();
    h.players.forEach((p) => { p.bet = 0; p.acted = false; if (!p.folded && !p.allIn) p.last = null; });
    h.currentBet = 0;
    h.minRaise = this.bb;
    const deal = (n) => { for (let i = 0; i < n; i++) h.board.push(h.deck.pop()); };
    if (h.street === 'preflop') { h.street = 'flop'; deal(3); } else if (h.street === 'flop') { h.street = 'turn'; deal(1); } else if (h.street === 'turn') { h.street = 'river'; deal(1); } else return this.showdown();
    this.emit({ t: 'burn' }, WORK.burn);
    this.emit({ t: 'board', street: h.street, board: [...h.board] }, h.street === 'flop' ? WORK.flop : WORK.street);
    this.addLog(`${h.street[0].toUpperCase() + h.street.slice(1)}: ${h.board.join(' ')}`);

    const actors = h.players.filter((p) => this.canAct(p));
    if (actors.length <= 1) return this.nextStreet(); // everyone all-in: run it out
    // First to act post-flop: first player left of the dealer who can act.
    this.setTurn(this.nextActor(h.players.length - 1));
  }

  /**
   * What lies in the middle, split the way it will be won: [{ amount, players }] with the main pot
   * first. `players` can win it; money from folded hands is in there too.
   */
  pots() {
    const h = this.hand;
    const live = h.players.filter((p) => !p.folded);
    const out = [];
    let prev = 0;
    [...new Set(h.players.map((p) => p.total).filter((t) => t > 0))].sort((a, b) => a - b).forEach((level) => {
      const amount = h.players.reduce((s, p) => s + Math.max(0, Math.min(p.total, level) - prev), 0);
      prev = level;
      let players = live.filter((p) => p.total >= level);
      if (!players.length) players = live;
      const last = out[out.length - 1];
      // Pots the same people can win are one pot.
      if (last && last.players.length === players.length && players.every((p) => last.players.includes(p))) last.amount += amount;
      else out.push({ amount, players });
    });
    return out;
  }

  /** The bets go to the middle. */
  collect() {
    if (this.hand.players.some((p) => p.bet > 0)) this.emit({ t: 'collect', pots: this.pots().map((p) => p.amount) }, WORK.collect);
  }

  winByFold(winner) {
    const h = this.hand;
    this.collect();
    const pot = h.players.reduce((s, p) => s + p.total, 0);
    const seat = this.seats[winner.seat];
    if (seat) seat.chips += pot;
    h.toAct = -1;
    h.results = { byFold: true, winners: [{ id: winner.id, seat: winner.seat, amount: pot }] };
    this.addLog(`${seat ? seat.name : 'Player'} wins ${this.money(pot)}.`);
    this.emit({ t: 'pot', k: 0, amount: pot, to: [{ seat: winner.seat, amount: pot }], say: `${winner.name} takes the pot` }, WORK.pot);
    this.emit({ t: 'win', winners: h.results.winners });
    this.phase = 'showdown';
    this.nextHandAt = this.ready() + NEXT_HAND_MS;
    this.finishHand(new Map([[winner.id, pot]]));
  }

  /** Report who put what in and who won what (bankrolls and the scoreboard listen). */
  finishHand(winnings, evals = null) {
    if (!this.onHandEnd) return;
    const h = this.hand;
    const players = h.players.map((p) => {
      const s = this.seatOf(p.id);
      return { id: p.id, name: p.name, put: p.total, won: winnings.get(p.id) || 0, chips: s >= 0 ? this.seats[s].chips : null, folded: p.folded, allIn: Boolean(p.allIn), hole: p.hole, cat: evals && evals.has(p.id) ? evals.get(p.id).score[0] : null };
    });
    this.onHandEnd({ handNo: h.no, byFold: !evals, players }); // (stays on the server: it has everybody's cards)
  }

  /** Chips this player has in the pot of the hand being played (0 between hands). */
  inPot(id) {
    if (this.phase !== 'playing' || !this.hand) return 0;
    const p = this.handPlayer(id);
    return p ? p.total : 0;
  }

  /** The pots already in the middle (bets of this round still lie in front of the players). */
  collected() {
    const out = this.pots().map((p) => p.amount);
    let bets = this.hand.players.reduce((s, p) => s + p.bet, 0);
    for (let i = out.length - 1; i >= 0 && bets > 0; i--) { const n = Math.min(out[i], bets); out[i] -= n; bets -= n; }
    return out.filter((n) => n > 0);
  }

  seatChips(id) {
    const s = this.seatOf(id);
    return s >= 0 ? this.seats[s].chips : null;
  }

  showdown() {
    const h = this.hand;
    h.toAct = -1;
    h.street = 'showdown';
    const live = h.players.filter((p) => !p.folded);
    const evals = new Map(live.map((p) => [p.id, bestHand([...p.hole, ...h.board])]));
    live.forEach((p) => { h.reveal[p.id] = p.hole; });

    const winnings = new Map();
    const pots = this.pots();
    // Everyone still in turns their cards up, one after the other, starting left of the button.
    live.forEach((p) => this.emit({ t: 'show', seat: p.seat, cards: p.hole, say: `${p.name}: ${handWords(evals.get(p.id))}` }, WORK.show));

    const potResults = pots.map((pot, k) => {
      let best = null;
      let winners = [];
      pot.players.forEach((p) => {
        const e = evals.get(p.id);
        const c = best ? compare(e.score, best.score) : 1;
        if (c > 0) { best = e; winners = [p]; } else if (c === 0) winners.push(p);
      });
      const share = Math.floor(pot.amount / winners.length);
      let rest = pot.amount - share * winners.length;
      const to = winners.map((w) => {
        const amt = share + (rest > 0 ? 1 : 0);
        if (rest > 0) rest -= 1;
        winnings.set(w.id, (winnings.get(w.id) || 0) + amt);
        return { seat: w.seat, amount: amt };
      });
      const label = k === 0 ? (pots.length > 1 ? 'main pot' : 'pot') : pots.length > 2 ? `side pot ${k}` : 'side pot';
      const names = list(winners.map((w) => w.name));
      // A bet nobody could match comes back: nothing was won.
      const back = k > 0 && pot.players.length === 1;
      const say = back ? `${names} takes ${pot.amount} back` : winners.length > 1 ? `${handWords(best)}. ${names} split the ${label}` : `${handWords(best)}. The ${label} goes to ${names}`;
      this.emit({ t: 'pot', k, amount: pot.amount, to, cards: back ? [] : best.cards, back, say, clap: !back && (best.score[0] === 8 || pot.amount >= this.bb * 100) }, back ? WORK.clear : WORK.pot);
      return { name: k === 0 ? 'Main pot' : `Side pot ${k}`, amount: pot.amount, winners: winners.map((w) => w.id), hand: best.name };
    });

    const winnersList = [];
    winnings.forEach((amount, id) => {
      const p = h.players.find((x) => x.id === id);
      const seat = this.seats[p.seat];
      if (seat && seat.id === id) seat.chips += amount;
      const e = evals.get(id);
      winnersList.push({ id, seat: p.seat, amount, hand: e.name, cards: e.cards });
      this.addLog(`${seat ? seat.name : 'Player'} wins ${this.money(amount)} with ${e.name}.`);
    });
    h.results = {
      byFold: false,
      winners: winnersList,
      pots: potResults,
      hands: live.map((p) => ({ id: p.id, seat: p.seat, hand: evals.get(p.id).name })),
    };
    this.emit({ t: 'win', winners: winnersList, showdown: true });
    this.phase = 'showdown';
    this.nextHandAt = this.ready() + (this.pace ? NEXT_HAND_MS : SHOWDOWN_MS);
    this.finishHand(winnings, evals);
  }

  // ---------- timers ----------
  tick() {
    const now = this.now();
    if (this.phase === 'playing') {
      const p = this.current();
      if (p && now >= this.hand.deadline) {
        const toCall = this.hand.currentBet - p.bet;
        const seat = this.seats[p.seat];
        this.addLog(`${seat ? seat.name : 'Player'} ran out of time.`);
        if (toCall <= 0) this.act(p.id, 'check'); else this.doFold(p);
        return true;
      }
      return false;
    }
    if (now >= this.nextHandAt) {
      const ready = this.eligibleSeats().length >= 2;
      if (this.phase === 'showdown' || (this.phase === 'waiting' && ready)) {
        this.hand = null;
        this.startHand();
        return true;
      }
    }
    return false;
  }

  totalChips() {
    const inSeats = this.seats.reduce((s, x) => s + (x ? x.chips : 0), 0);
    const inPot = this.hand && this.phase === 'playing' ? this.hand.players.reduce((s, p) => s + p.total, 0) : 0;
    return inSeats + inPot;
  }

  // ---------- view ----------
  snapshot(viewerId) {
    const h = this.hand;
    const now = this.now();
    const showdown = this.phase === 'showdown' && h && !h.results?.byFold;
    return {
      phase: this.phase,
      now,
      readyIn: Math.max(0, this.clock - now),
      handNo: this.handNo,
      blinds: [this.sb, this.bb],
      buyIn: this.buyIn,
      dealer: this.dealer,
      seats: this.seats.map((s, i) => {
        if (!s) return null;
        const p = h && h.players.find((x) => x.id === s.id);
        let hole = null;
        if (p) {
          if (s.id === viewerId || (showdown && h.reveal[s.id])) hole = p.hole;
          else hole = p.folded ? [] : ['??', '??'];
        }
        return {
          seat: i, id: s.id, name: s.name, chips: s.chips, connected: s.connected,
          inHand: Boolean(p), folded: p ? p.folded : false, allIn: p ? p.allIn : false,
          bet: p ? p.bet : 0, total: p ? p.total : 0, last: p ? p.last : null, hole,
        };
      }),
      hand: h && {
        street: h.street,
        board: h.board,
        pot: h.players.reduce((s, p) => s + p.total, 0),
        pots: this.phase === 'playing' ? this.collected() : [],
        currentBet: h.currentBet,
        minRaise: h.minRaise,
        toActSeat: h.toAct >= 0 ? h.players[h.toAct].seat : -1,
        remaining: h.toAct >= 0 ? Math.max(0, h.deadline - now) : 0,
        sbSeat: h.sbSeat,
        bbSeat: h.bbSeat,
        results: h.results,
      },
      events: this.events,
      log: this.log,
    };
  }
}

module.exports = { PokerGame, POKER_SEATS: SEATS };
