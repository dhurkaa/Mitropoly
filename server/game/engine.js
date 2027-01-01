'use strict';

/**
 * Authoritative game engine. Pure state machine: no sockets, no timers.
 * The room calls `act()` for player input and `tick()` once a second (auction timer).
 *
 * Phases (for the current player):
 *   roll    -> may roll (or pay/use card when in jail)
 *   buy     -> landed on unowned property: buy or auction
 *   auction -> everyone bids; ends on passes or timer
 *   rent    -> landed on someone's property: the owner collects or lets it slide (timer)
 *   end     -> may end turn
 *   over    -> game finished
 * Outstanding debts (state.debts) block roll/buy/end until the debtor pays or goes bankrupt.
 */

const BOARDS = require('./boards');

const PLAYER_COLORS = ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#fb8c00', '#00acc1', '#ec407a'];
const AUCTION_START_MS = 20000;
const AUCTION_BID_MS = 10000;
const RENT_DECISION_MS = 8000;
const MAX_EVENTS = 40;
const MAX_LOG = 80;

class GameError extends Error {}
const fail = (msg) => { throw new GameError(msg); };
const int = (v) => (Number.isInteger(v) ? v : NaN);

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

class Game {
  /**
   * @param {{id:string,name:string,seat:number}[]} players seat-ordered players
   * @param {{rng?:()=>number, now?:()=>number, board?:object, startingCash?:number, goSalary?:number}} [opts]
   */
  constructor(players, opts = {}) {
    if (players.length < 2 || players.length > 8) fail('Need 2–8 players');
    /** The board this game is played on (boards.compile): names, prices, rents, taxes, cards, currency. */
    this.B = opts.board || BOARDS.DEFAULT;
    this.rng = opts.rng || Math.random;
    this.now = opts.now || Date.now;
    /** (id) -> false when that player has lost their connection: their rent is collected at once. */
    this.isConnected = opts.isConnected || (() => true);
    /** Extra time on the rent timer while the dice and the token are still moving on screen. */
    this.rentGraceMs = opts.rentGraceMs || 0;
    const startingCash = opts.startingCash || this.B.STARTING_CASH;
    this.goSalary = Number.isInteger(opts.goSalary) ? opts.goSalary : this.B.GO_SALARY;
    this.seq = 0;

    this.players = players.map((p) => ({
      id: p.id,
      name: p.name,
      seat: p.seat,
      color: PLAYER_COLORS[p.seat % PLAYER_COLORS.length],
      cash: startingCash,
      pos: 0,
      inJail: false,
      jailTurns: 0,
      passes: [], // cards that get you out of the station, by deck: 'fati' | 'kasa'
      bankrupt: false,
      freeRent: [], // ids of players whose rent this player always waives (🤝)
    }));
    this.props = this.B.SPACES.map((s) => (this.B.isOwnable(s.index) ? { owner: null, houses: 0, mortgaged: false } : null));
    this.housesLeft = this.B.MAX_HOUSES;
    this.villasLeft = this.B.MAX_VILLAS;
    this.decks = {
      fati: shuffle(this.B.FATI.map((_, i) => i), this.rng),
      kasa: shuffle(this.B.KASA.map((_, i) => i), this.rng),
    };

    this.turn = Math.floor(this.rng() * this.players.length);
    this.phase = 'roll';
    this.dice = null;
    this.doublesCount = 0;
    this.extraRoll = false;
    this.pendingBuy = null;
    this.auction = null;
    this.rent = null; // { payer, owner, space, amount, reason, deadline, back }
    this.debts = [];
    this.trades = [];
    this.tradeSeq = 0;
    this.events = [];
    this.log = [];
    this.winner = null;

    this.addLog(`Game started. ${this.cur.name} goes first.`);
  }

  // ---------- helpers ----------
  get cur() { return this.players[this.turn]; }
  player(id) { return this.players.find((p) => p.id === id); }
  alive() { return this.players.filter((p) => !p.bankrupt); }
  money(n) { return this.B.money(n); }
  /** What the corners are called on this board. */
  get payday() { return this.B.SPACES[0].name; }
  get jailName() { return this.B.SPACES[this.B.JAIL_INDEX].name.split('/')[0].trim(); }
  /** Hundredths of a property's price, in whole Maka (integer sums: 350 * 0.66 is not 231). */
  share(i, hundredths, up = false) { return Math[up ? 'ceil' : 'floor']((this.B.SPACES[i].price * hundredths) / 100); }

  addLog(text) {
    this.log.push({ seq: ++this.seq, text });
    if (this.log.length > MAX_LOG) this.log.shift();
  }
  emit(ev) {
    this.events.push({ seq: ++this.seq, ...ev });
    if (this.events.length > MAX_EVENTS) this.events.shift();
  }
  roll() {
    return [1 + Math.floor(this.rng() * 6), 1 + Math.floor(this.rng() * 6)];
  }
  hasDebt(pid) { return this.debts.some((d) => d.debtor === pid); }
  ownedBy(pid) { return this.props.map((p, i) => (p && p.owner === pid ? i : -1)).filter((i) => i >= 0); }
  ownsGroup(pid, group) { return this.B.GROUP_MEMBERS[group].every((i) => this.props[i].owner === pid); }
  groupHasBuildings(group) { return this.B.GROUP_MEMBERS[group].some((i) => this.props[i].houses > 0); }

  /** Transfer money; if the payer can't cover it, record a debt instead. */
  pay(from, to, amount, reason) {
    if (amount <= 0) return;
    if (from.cash >= amount && !this.hasDebt(from.id)) {
      from.cash -= amount;
      if (to) to.cash += amount;
      this.addLog(`${from.name} paid ${this.money(amount)} ${to ? `to ${to.name}` : 'to the bank'}${reason ? ` (${reason})` : ''}.`);
      this.emit({ t: 'pay', from: from.id, to: to ? to.id : null, amount, rent: /^rent /.test(reason || '') });
    } else {
      this.debts.push({ debtor: from.id, creditor: to ? to.id : null, amount, reason: reason || 'payment' });
      this.addLog(`${from.name} owes ${this.money(amount)} ${to ? `to ${to.name}` : 'to the bank'} and must raise money.`);
    }
  }

  // ---------- rent ----------
  rentFor(i, { diceSum = 0, stationMult = 1, utilityTimes = 0 } = {}) {
    const s = this.B.SPACES[i];
    const prop = this.props[i];
    if (!prop.owner || prop.mortgaged) return 0;
    if (s.type === 'street') {
      if (prop.houses > 0) return s.rent[prop.houses];
      return this.ownsGroup(prop.owner, s.group) ? s.rent[0] * 2 : s.rent[0];
    }
    if (s.type === 'station') {
      const count = this.B.GROUP_MEMBERS.station.filter((k) => this.props[k].owner === prop.owner).length;
      return this.B.STATION_RENT[count] * stationMult;
    }
    const count = this.B.GROUP_MEMBERS.utility.filter((k) => this.props[k].owner === prop.owner).length;
    return (utilityTimes || this.B.UTILITY_MULT[count]) * diceSum;
  }

  // ---------- movement ----------
  moveTo(p, target, { collectGo = true, direct = false } = {}) {
    const from = p.pos;
    if (collectGo && target < from) this.passGo(p);
    p.pos = target;
    this.emit({ t: 'move', pid: p.id, from, to: target, direct });
  }
  moveBy(p, steps) {
    const from = p.pos;
    const to = (((from + steps) % 40) + 40) % 40;
    if (steps > 0 && from + steps >= 40) this.passGo(p);
    p.pos = to;
    this.emit({ t: 'move', pid: p.id, from, to, direct: steps < 0, back: steps < 0 });
  }
  passGo(p) {
    p.cash += this.goSalary;
    this.addLog(`${p.name} passed ${this.payday} and collected ${this.money(this.goSalary)}.`);
  }
  sendToJail(p) {
    const from = p.pos;
    p.pos = this.B.JAIL_INDEX;
    p.inJail = true;
    p.jailTurns = 0;
    this.extraRoll = false;
    this.doublesCount = 0;
    this.emit({ t: 'move', pid: p.id, from, to: this.B.JAIL_INDEX, direct: true });
    this.emit({ t: 'jail', pid: p.id });
    this.addLog(`${p.name} was taken to ${this.jailName}.`);
  }

  /** Resolve the space the player is standing on. */
  landOn(p, opts = {}) {
    const i = p.pos;
    const s = this.B.SPACES[i];
    if (this.B.isOwnable(i)) {
      const prop = this.props[i];
      if (!prop.owner) {
        this.pendingBuy = i;
        this.phase = 'buy';
        return;
      }
      if (prop.owner === p.id) return;
      if (prop.mortgaged) {
        this.addLog(`${this.B.label(i)} is mortgaged — no rent.`);
        return;
      }
      const owner = this.player(prop.owner);
      const diceSum = opts.diceSum ?? (this.dice ? this.dice[0] + this.dice[1] : 0);
      const rent = this.rentFor(i, { diceSum, stationMult: opts.stationMult, utilityTimes: opts.utilityTimes });
      this.askRent(p, owner, i, rent);
      return;
    }
    switch (s.type) {
      case 'tax':
        this.pay(p, null, s.amount, s.name);
        break;
      case 'fati':
      case 'kasa':
        this.drawCard(p, s.type);
        break;
      case 'police':
        this.sendToJail(p);
        break;
      default:
        break;
    }
  }

  // ---------- rent decision ----------
  /**
   * Rent is due: the owner gets a few seconds to collect it or let it slide. Landing is always
   * the last thing that happens in a move, so the turn simply waits in the 'rent' phase.
   * Players on the owner's 🤝 list never pay; a disconnected owner collects at once.
   */
  askRent(p, owner, space, amount) {
    if (amount <= 0) return;
    const reason = `rent for ${this.B.label(space)}`;
    if (owner.freeRent.includes(p.id)) {
      this.addLog(`🤝 ${owner.name} lets ${p.name} stay at ${this.B.label(space)} for free (${this.money(amount)}).`);
      this.emit({ t: 'waive', owner: owner.id, pid: p.id, space, amount, auto: true });
      return;
    }
    if (!this.isConnected(owner.id)) { this.pay(p, owner, amount, reason); return; }
    this.rent = { payer: p.id, owner: owner.id, space, amount, reason, deadline: this.now() + RENT_DECISION_MS + this.rentGraceMs };
    this.phase = 'rent';
    this.addLog(`${p.name} landed on ${owner.name}'s ${this.B.label(space)}: rent ${this.money(amount)}.`);
    this.emit({ t: 'rentAsk', owner: owner.id, pid: p.id, space, amount });
  }

  /** The owner decided (or the timer ran out): take the rent, or waive all of it. */
  settleRent(waive) {
    const r = this.rent;
    if (!r) return;
    this.rent = null;
    const payer = this.player(r.payer);
    const owner = this.player(r.owner);
    if (payer && owner && !payer.bankrupt && !owner.bankrupt) {
      if (waive) {
        this.addLog(`${owner.name} let ${payer.name} off the hook (${this.money(r.amount)}).`);
        this.emit({ t: 'waive', owner: owner.id, pid: payer.id, space: r.space, amount: r.amount });
      } else this.pay(payer, owner, r.amount, r.reason);
    }
    if (this.phase === 'rent') {
      this.phase = 'end';
      this.afterLanding();
    }
  }

  a_rent(p, { collect }) {
    const r = this.rent;
    if (this.phase !== 'rent' || !r) fail('No rent to decide');
    if (r.owner !== p.id) fail('Only the owner decides');
    this.settleRent(!collect);
  }

  /** "Free rent for…": this player never pays you rent (no prompt). */
  a_freeRent(p, { to, on }) {
    const other = this.player(to);
    if (!other || other.id === p.id) fail('Pick another player');
    p.freeRent = p.freeRent.filter((id) => id !== other.id);
    if (on) p.freeRent.push(other.id);
    this.addLog(on ? `🤝 ${p.name} won't charge ${other.name} rent.` : `${p.name} charges ${other.name} rent again.`);
  }

  /** The owner lost their connection while deciding: collect now. */
  playerDisconnected(pid) {
    if (this.rent && this.rent.owner === pid) { this.settleRent(false); return true; }
    return false;
  }

  drawCard(p, deckName) {
    const deck = this.decks[deckName];
    const idx = deck.shift();
    const card = (deckName === 'fati' ? this.B.FATI : this.B.KASA)[idx];
    if (card.kind === 'pass') p.passes.push(deckName);
    else deck.push(idx);

    const title = this.B.DECKS[deckName];
    this.emit({ t: 'card', pid: p.id, deck: deckName, text: card.text });
    this.addLog(`${p.name} drew ${title}: "${card.text}"`);

    switch (card.kind) {
      case 'advance':
        this.moveTo(p, card.to, { collectGo: true });
        this.landOn(p);
        break;
      case 'nearest': {
        let k = p.pos;
        do { k = (k + 1) % 40; } while (this.B.SPACES[k].group !== card.group);
        this.moveTo(p, k, { collectGo: true });
        const prop = this.props[k];
        if (prop.owner && prop.owner !== p.id && !prop.mortgaged && ['station', 'utility'].includes(card.group)) {
          if (card.group === 'station') {
            this.landOn(p, { stationMult: 2 });
          } else {
            const d = this.roll();
            this.emit({ t: 'dice', pid: p.id, dice: d, bonus: true });
            this.addLog(`${p.name} threw ${d[0]} + ${d[1]} for the utility.`);
            this.landOn(p, { diceSum: d[0] + d[1], utilityTimes: this.B.UTILITY_CARD_TIMES });
          }
        } else {
          this.landOn(p);
        }
        break;
      }
      case 'collect':
        p.cash += card.amount;
        this.emit({ t: 'pay', from: null, to: p.id, amount: card.amount });
        break;
      case 'pay':
        this.pay(p, null, card.amount, title);
        break;
      case 'pass':
        break;
      case 'jail':
        this.sendToJail(p);
        break;
      case 'back':
        this.moveBy(p, -card.n);
        this.landOn(p);
        break;
      case 'forward':
        this.moveBy(p, card.n);
        this.landOn(p);
        break;
      case 'repairs': {
        let houses = 0;
        let villas = 0;
        this.ownedBy(p.id).forEach((i) => {
          const h = this.props[i].houses;
          if (h === 5) villas++;
          else houses += h;
        });
        this.pay(p, null, houses * card.house + villas * card.villa, 'repairs');
        break;
      }
      case 'payEach':
        this.alive().filter((o) => o.id !== p.id).forEach((o) => this.pay(p, o, card.amount, title));
        break;
      case 'collectEach':
        this.alive().filter((o) => o.id !== p.id).forEach((o) => this.pay(o, p, card.amount, title));
        break;
      default:
        break;
    }
  }

  afterLanding() {
    if (this.phase === 'buy' || this.phase === 'rent') return;
    this.phase = this.extraRoll && !this.cur.inJail && !this.cur.bankrupt ? 'roll' : 'end';
  }

  // ---------- turn ----------
  nextTurn() {
    this.doublesCount = 0;
    this.extraRoll = false;
    this.pendingBuy = null;
    this.dice = null;
    if (this.alive().length <= 1) return this.finish();
    let t = this.turn;
    do { t = (t + 1) % this.players.length; } while (this.players[t].bankrupt);
    this.turn = t;
    this.phase = 'roll';
    this.emit({ t: 'turn', pid: this.cur.id });
    this.addLog(`It's ${this.cur.name}'s turn.`);
  }

  finish() {
    const alive = this.alive();
    this.phase = 'over';
    this.winner = alive[0] ? alive[0].id : null;
    this.auction = null;
    this.rent = null;
    this.trades = [];
    if (alive[0]) {
      this.addLog(`🏆 ${alive[0].name} wins the game!`);
      this.emit({ t: 'win', pid: alive[0].id });
    }
  }

  // ---------- actions ----------
  act(pid, type, payload = {}) {
    try {
      const p = this.player(pid);
      if (!p) fail('You are not in this game');
      if (this.phase === 'over') fail('The game is over');
      if (p.bankrupt) fail('You are bankrupt');
      const handler = this[`a_${type}`];
      if (typeof handler !== 'function') fail('Unknown action');
      handler.call(this, p, payload || {});
      return { ok: true };
    } catch (err) {
      if (err instanceof GameError) return { ok: false, error: err.message };
      throw err;
    }
  }

  requireTurn(p, ...phases) {
    if (this.cur.id !== p.id) fail("It's not your turn");
    if (phases.length && !phases.includes(this.phase)) fail('You cannot do that right now');
    if (this.debts.length) fail('Waiting for outstanding debts to be settled');
  }

  a_roll(p) {
    this.requireTurn(p, 'roll');
    const d = this.roll();
    const doubles = d[0] === d[1];
    const sum = d[0] + d[1];
    this.dice = d;
    this.emit({ t: 'dice', pid: p.id, dice: d });
    this.addLog(`${p.name} rolled ${d[0]} + ${d[1]}${doubles ? ' (doubles)' : ''}.`);

    if (p.inJail) {
      this.extraRoll = false;
      if (doubles) {
        p.inJail = false;
        p.jailTurns = 0;
        this.addLog(`${p.name} rolled doubles and walked out of ${this.jailName}.`);
      } else {
        p.jailTurns += 1;
        if (p.jailTurns < 3) {
          this.phase = 'end';
          return;
        }
        p.inJail = false;
        p.jailTurns = 0;
        this.pay(p, null, this.B.JAIL_FINE, 'the fine, after 3 turns');
      }
      this.moveBy(p, sum);
      this.landOn(p);
      return this.afterLanding();
    }

    if (doubles) {
      this.doublesCount += 1;
      if (this.doublesCount >= 3) {
        this.addLog(`${p.name} rolled doubles three times in a row. The police want to see those dice!`);
        this.sendToJail(p);
        this.phase = 'end';
        return;
      }
    }
    this.extraRoll = doubles;
    this.moveBy(p, sum);
    this.landOn(p);
    this.afterLanding();
  }

  a_payJail(p) {
    this.requireTurn(p, 'roll');
    if (!p.inJail) fail(`You are not in ${this.jailName}`);
    if (p.cash < this.B.JAIL_FINE) fail('Not enough cash');
    p.cash -= this.B.JAIL_FINE;
    p.inJail = false;
    p.jailTurns = 0;
    this.addLog(`${p.name} paid ${this.money(this.B.JAIL_FINE)} to leave ${this.jailName}.`);
  }

  a_useCard(p) {
    this.requireTurn(p, 'roll');
    if (!p.inJail) fail(`You are not in ${this.jailName}`);
    if (!p.passes.length) fail('You have no card that gets you out');
    const deck = p.passes.shift();
    const list = deck === 'fati' ? this.B.FATI : this.B.KASA;
    this.decks[deck].push(list.findIndex((c) => c.kind === 'pass'));
    p.inJail = false;
    p.jailTurns = 0;
    this.addLog(`${p.name} used a card to get out of ${this.jailName}.`);
  }

  a_buy(p) {
    this.requireTurn(p, 'buy');
    const i = this.pendingBuy;
    const s = this.B.SPACES[i];
    if (p.cash < s.price) fail('Not enough cash — mortgage something or auction it');
    p.cash -= s.price;
    this.props[i].owner = p.id;
    this.pendingBuy = null;
    this.emit({ t: 'buy', pid: p.id, space: i });
    this.addLog(`${p.name} bought ${this.B.label(i)} for ${this.money(s.price)}.`);
    this.afterBuyPhase();
  }

  a_auction(p) {
    this.requireTurn(p, 'buy');
    const i = this.pendingBuy;
    this.pendingBuy = null;
    this.auction = {
      space: i,
      highBid: 0,
      highBidder: null,
      active: this.alive().map((o) => o.id),
      deadline: this.now() + AUCTION_START_MS,
    };
    this.phase = 'auction';
    this.addLog(`${this.B.label(i)} is up for auction!`);
    this.emit({ t: 'auction', space: i });
  }

  a_bid(p, { amount }) {
    const a = this.auction;
    if (this.phase !== 'auction' || !a) fail('No auction running');
    if (!a.active.includes(p.id)) fail('You have left this auction');
    amount = int(amount);
    if (!(amount > a.highBid)) fail(`Bid must be more than ${this.money(a.highBid)}`);
    if (amount > p.cash) fail('You cannot bid more than your cash');
    a.highBid = amount;
    a.highBidder = p.id;
    a.deadline = Math.max(a.deadline, this.now() + AUCTION_BID_MS);
    this.addLog(`${p.name} bid ${this.money(amount)}.`);
    this.checkAuction();
  }

  a_pass(p) {
    const a = this.auction;
    if (this.phase !== 'auction' || !a) fail('No auction running');
    if (!a.active.includes(p.id)) fail('Already passed');
    if (a.highBidder === p.id) fail('You are the highest bidder');
    a.active = a.active.filter((id) => id !== p.id);
    this.addLog(`${p.name} passed.`);
    this.checkAuction();
  }

  checkAuction() {
    const a = this.auction;
    if (!a) return;
    const done = a.active.length === 0 || (a.active.length === 1 && a.active[0] === a.highBidder);
    if (done) this.endAuction();
  }

  endAuction() {
    const a = this.auction;
    this.auction = null;
    const winner = a.highBidder && this.player(a.highBidder);
    if (winner && !winner.bankrupt && winner.cash >= a.highBid) {
      winner.cash -= a.highBid;
      this.props[a.space].owner = winner.id;
      this.emit({ t: 'buy', pid: winner.id, space: a.space, auction: true });
      this.addLog(`${winner.name} won ${this.B.label(a.space)} for ${this.money(a.highBid)}.`);
    } else {
      this.addLog(`No one bought ${this.B.label(a.space)}.`);
    }
    this.afterBuyPhase();
  }

  afterBuyPhase() {
    if (this.cur.bankrupt) return this.nextTurn();
    this.phase = this.extraRoll && !this.cur.inJail ? 'roll' : 'end';
  }

  a_endTurn(p) {
    this.requireTurn(p, 'end');
    this.nextTurn();
  }

  // ---------- property management ----------
  ownStreet(p, i) {
    i = int(i);
    const s = this.B.SPACES[i];
    if (!s || !this.B.isOwnable(i)) fail('Not a property');
    if (this.props[i].owner !== p.id) fail('You do not own that');
    return { i, s, prop: this.props[i] };
  }

  a_build(p, { space }) {
    const { i, s, prop } = this.ownStreet(p, space);
    if (s.type !== 'street') fail('You can only build on streets');
    if (this.hasDebt(p.id)) fail('Settle your debt first');
    if (this.phase === 'auction') fail('Wait for the auction to finish');
    if (!this.ownsGroup(p.id, s.group)) fail('You need the whole colour set');
    const members = this.B.GROUP_MEMBERS[s.group];
    if (members.some((k) => this.props[k].mortgaged)) fail('Unmortgage the set first');
    if (prop.houses >= 5) fail('There is a villa already');
    const min = Math.min(...members.map((k) => this.props[k].houses));
    if (prop.houses > min) fail('Build evenly across the set');
    const cost = this.B.GROUPS[s.group].houseCost;
    if (p.cash < cost) fail('Not enough cash');
    if (prop.houses === 4) {
      if (this.villasLeft < 1) fail('The bank has no villas left');
      this.villasLeft -= 1;
      this.housesLeft += 4;
    } else {
      if (this.housesLeft < 1) fail('The bank has no houses left');
      this.housesLeft -= 1;
    }
    prop.houses += 1;
    p.cash -= cost;
    this.emit({ t: 'build', pid: p.id, space: i });
    this.addLog(`${p.name} built ${prop.houses === 5 ? 'a villa' : 'a house'} on ${this.B.label(i)}.`);
  }

  a_sell(p, { space }) {
    const { i, s, prop } = this.ownStreet(p, space);
    if (s.type !== 'street' || prop.houses === 0) fail('Nothing to sell there');
    const members = this.B.GROUP_MEMBERS[s.group];
    const max = Math.max(...members.map((k) => this.props[k].houses));
    if (prop.houses < max) fail('Sell evenly across the set');
    const half = Math.floor(this.B.GROUPS[s.group].houseCost / 2); // custom boards can have odd prices: whole Maka only
    if (prop.houses === 5) {
      this.villasLeft += 1;
      if (this.housesLeft >= 4) {
        this.housesLeft -= 4;
        prop.houses = 4;
        p.cash += half;
      } else {
        // Bank short of houses: the villa goes back completely.
        p.cash += half * 5;
        prop.houses = 0;
      }
    } else {
      prop.houses -= 1;
      this.housesLeft += 1;
      p.cash += half;
    }
    this.emit({ t: 'build', pid: p.id, space: i });
    this.addLog(`${p.name} sold a building on ${this.B.label(i)}.`);
  }

  a_mortgage(p, { space }) {
    const { i, s, prop } = this.ownStreet(p, space);
    if (prop.mortgaged) fail('Already mortgaged');
    if (s.group && this.groupHasBuildings(s.group) && s.type === 'street') fail('Sell the buildings in this set first');
    prop.mortgaged = true;
    const get = this.share(i, this.B.MORTGAGE.value);
    p.cash += get;
    this.addLog(`${p.name} mortgaged ${this.B.label(i)} for ${this.money(get)}.`);
  }

  a_unmortgage(p, { space }) {
    const { i, prop } = this.ownStreet(p, space);
    if (!prop.mortgaged) fail('Not mortgaged');
    if (this.hasDebt(p.id)) fail('Settle your debt first');
    const cost = this.share(i, this.B.MORTGAGE.redeem, true);
    if (p.cash < cost) fail('Not enough cash');
    prop.mortgaged = false;
    p.cash -= cost;
    this.addLog(`${p.name} unmortgaged ${this.B.label(i)} for ${this.money(cost)}.`);
  }

  // ---------- debts & bankruptcy ----------
  a_payDebt(p) {
    const d = this.debts.find((x) => x.debtor === p.id);
    if (!d) fail('You have no debt');
    if (p.cash < d.amount) fail(`You need ${this.money(d.amount - p.cash)} more`);
    const creditor = d.creditor && this.player(d.creditor);
    p.cash -= d.amount;
    if (creditor && !creditor.bankrupt) creditor.cash += d.amount;
    this.debts.splice(this.debts.indexOf(d), 1);
    this.addLog(`${p.name} paid ${this.money(d.amount)} ${creditor ? `to ${creditor.name}` : 'to the bank'}.`);
    this.emit({ t: 'pay', from: p.id, to: creditor ? creditor.id : null, amount: d.amount, rent: /^rent /.test(d.reason) });
  }

  a_bankrupt(p) {
    this.declareBankrupt(p);
  }

  /** Used for voluntary resignation, unpaid debt, and players removed by the host. */
  declareBankrupt(p) {
    if (p.bankrupt) return;
    const myDebts = this.debts.filter((d) => d.debtor === p.id);
    const creditorIds = [...new Set(myDebts.map((d) => d.creditor))];
    const creditor = creditorIds.length === 1 && creditorIds[0] ? this.player(creditorIds[0]) : null;
    const toPlayer = creditor && !creditor.bankrupt ? creditor : null;

    // Buildings go back to the bank at half price first.
    this.ownedBy(p.id).forEach((i) => {
      const prop = this.props[i];
      if (prop.houses > 0) {
        const half = Math.floor(this.B.GROUPS[this.B.SPACES[i].group].houseCost / 2);
        if (prop.houses === 5) { this.villasLeft += 1; p.cash += half * 5; } else { this.housesLeft += prop.houses; p.cash += half * prop.houses; }
        prop.houses = 0;
      }
    });

    if (toPlayer) {
      toPlayer.cash += p.cash;
      this.ownedBy(p.id).forEach((i) => { this.props[i].owner = toPlayer.id; });
      toPlayer.passes.push(...p.passes);
      this.addLog(`${p.name} is bankrupt! Everything goes to ${toPlayer.name}.`);
    } else {
      this.ownedBy(p.id).forEach((i) => { this.props[i] = { owner: null, houses: 0, mortgaged: false }; });
      p.passes.forEach((deck) => {
        const list = deck === 'fati' ? this.B.FATI : this.B.KASA;
        this.decks[deck].push(list.findIndex((c) => c.kind === 'pass'));
      });
      this.addLog(`${p.name} is bankrupt! Their properties return to the bank.`);
    }
    p.cash = 0;
    p.passes = [];
    p.bankrupt = true;
    p.inJail = false;
    this.debts = this.debts.filter((d) => d.debtor !== p.id);
    this.debts.forEach((d) => { if (d.creditor === p.id) d.creditor = null; });
    this.trades = this.trades.filter((t) => t.from !== p.id && t.to !== p.id);
    this.players.forEach((o) => { o.freeRent = o.freeRent.filter((id) => id !== p.id); });
    this.emit({ t: 'bankrupt', pid: p.id });
    // A rent decision involving them is void (waived rent never creates a debt either).
    if (this.rent && (this.rent.payer === p.id || this.rent.owner === p.id)) {
      const payerGone = this.rent.payer === p.id;
      this.rent = null;
      if (this.phase === 'rent' && !payerGone) { this.phase = 'end'; this.afterLanding(); }
    }

    if (this.auction) {
      const a = this.auction;
      a.active = a.active.filter((id) => id !== p.id);
      if (a.highBidder === p.id) { a.highBidder = null; a.highBid = 0; }
      this.checkAuction();
    }

    if (this.alive().length <= 1) return this.finish();
    if (this.cur.id === p.id) {
      if (this.auction) return; // auction resolves, then afterBuyPhase advances the turn
      this.nextTurn();
    }
  }

  // ---------- trading ----------
  normalizeSide(side, owner) {
    const cash = int(side && side.cash !== undefined ? side.cash : 0);
    const cards = int(side && side.cards !== undefined ? side.cards : 0);
    const props = Array.isArray(side && side.props) ? [...new Set(side.props.map(int))] : [];
    if (!(cash >= 0) || !(cards >= 0)) fail('Invalid amounts');
    if (cash > owner.cash) fail(`${owner.name} does not have ${this.money(cash)}`);
    if (cards > owner.passes.length) fail(`${owner.name} does not have that many of those cards`);
    props.forEach((i) => {
      if (!this.B.isOwnable(i) || this.props[i].owner !== owner.id) fail(`${owner.name} does not own one of those properties`);
      const s = this.B.SPACES[i];
      if (s.type === 'street' && this.groupHasBuildings(s.group)) fail(`Sell buildings in ${this.B.GROUPS[s.group].label} before trading`);
    });
    return { cash, cards, props };
  }

  a_proposeTrade(p, { to, offer, request }) {
    const other = this.player(to);
    if (!other || other.bankrupt || other.id === p.id) fail('Pick another active player');
    const o = this.normalizeSide(offer, p);
    const r = this.normalizeSide(request, other);
    if (!o.cash && !o.cards && !o.props.length && !r.cash && !r.cards && !r.props.length) fail('The trade is empty');
    this.trades = this.trades.filter((t) => t.from !== p.id);
    const trade = { id: ++this.tradeSeq, from: p.id, to: other.id, offer: o, request: r };
    this.trades.push(trade);
    this.addLog(`${p.name} proposed a trade to ${other.name}.`);
    this.emit({ t: 'trade', id: trade.id, from: p.id, to: other.id });
  }

  findTrade(id) {
    const t = this.trades.find((x) => x.id === int(id));
    if (!t) fail('That trade no longer exists');
    return t;
  }

  a_acceptTrade(p, { id }) {
    const t = this.findTrade(id);
    if (t.to !== p.id) fail('This trade is not for you');
    const from = this.player(t.from);
    try {
      this.normalizeSide(t.offer, from);
      this.normalizeSide(t.request, p);
    } catch (e) {
      this.trades = this.trades.filter((x) => x.id !== t.id);
      throw e;
    }
    // Whoever receives a mortgaged property pays a small fee.
    const fee = (ids) => ids.filter((i) => this.props[i].mortgaged).reduce((sum, i) => sum + this.share(i, this.B.MORTGAGE.transfer, true), 0);
    const feeTo = fee(t.offer.props);
    const feeFrom = fee(t.request.props);
    if (p.cash - t.request.cash + t.offer.cash < feeTo) fail(`You need ${this.money(feeTo)} for mortgage interest`);
    if (from.cash - t.offer.cash + t.request.cash < feeFrom) fail(`${from.name} can't cover the mortgage interest`);

    from.cash += t.request.cash - t.offer.cash - feeFrom;
    p.cash += t.offer.cash - t.request.cash - feeTo;
    t.offer.props.forEach((i) => { this.props[i].owner = p.id; });
    t.request.props.forEach((i) => { this.props[i].owner = from.id; });
    p.passes.push(...from.passes.splice(0, t.offer.cards));
    from.passes.push(...p.passes.splice(0, t.request.cards));

    this.trades = this.trades.filter((x) => x.id !== t.id);
    this.addLog(`${p.name} accepted ${from.name}'s trade.`);
    this.emit({ t: 'tradeDone', from: from.id, to: p.id });
  }

  a_rejectTrade(p, { id }) {
    const t = this.findTrade(id);
    if (t.to !== p.id && t.from !== p.id) fail('Not your trade');
    this.trades = this.trades.filter((x) => x.id !== t.id);
    this.addLog(t.from === p.id ? `${p.name} cancelled their trade.` : `${p.name} rejected the trade.`);
  }

  // ---------- server hooks ----------
  /** Called every second by the room; returns true when state changed. */
  tick() {
    if (this.auction && this.now() >= this.auction.deadline) {
      this.endAuction();
      return true;
    }
    if (this.rent && this.now() >= this.rent.deadline) {
      this.settleRent(false);
      return true;
    }
    return false;
  }

  removePlayer(pid) {
    const p = this.player(pid);
    if (!p || p.bankrupt || this.phase === 'over') return;
    this.addLog(`${p.name} left the game.`);
    this.debts = this.debts.filter((d) => d.debtor !== pid);
    this.declareBankrupt(p);
  }

  snapshot() {
    const now = this.now();
    return {
      players: this.players,
      props: this.props,
      turn: this.turn,
      current: this.cur.id,
      phase: this.phase,
      dice: this.dice,
      extraRoll: this.extraRoll,
      pendingBuy: this.pendingBuy,
      auction: this.auction && { ...this.auction, remaining: Math.max(0, this.auction.deadline - now) },
      rent: this.rent && { payer: this.rent.payer, owner: this.rent.owner, space: this.rent.space, amount: this.rent.amount, remaining: Math.max(0, this.rent.deadline - now), total: RENT_DECISION_MS },
      debts: this.debts,
      trades: this.trades,
      housesLeft: this.housesLeft,
      villasLeft: this.villasLeft,
      events: this.events,
      log: this.log,
      winner: this.winner,
    };
  }
}

module.exports = { Game, PLAYER_COLORS };
