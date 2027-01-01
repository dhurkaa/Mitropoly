'use strict';

/**
 * Bounties at the poker table: put Maka on a friend's head, and whoever takes their last chips
 * collects it. The Maka leaves the wallet at once (held.js) and comes back if either of them leaves.
 */
const { hold, give } = require('./held');

const MIN = 10;
const MAX = 5000;

class Bounties {
  constructor(room) { this.room = room; this.list = []; }

  on(id) { return this.list.reduce((n, b) => n + (b.on === id ? b.amount : 0), 0); }
  put(by, on, amount) {
    const R = this.room;
    const t = R.players.get(on);
    const n = Number(amount);
    if (!t || on === by) throw new Error('Pick another player');
    if (!Number.isInteger(n) || n < MIN || n > MAX) throw new Error(`A bounty is ${MIN} to ${MAX} Maka`);
    if (this.list.some((b) => b.by === by && b.on === on)) throw new Error(`You already have a bounty on ${t.name}`);
    R.spend(by, n, 'a bounty');
    this.list.push({ by, on, amount: n });
    hold(R, by, n);
    R.io.to(R.channel).emit('notice', { text: `🤠 ${R.players.get(by).name} puts ${n} Maka on ${t.name}'s head. Knock them out at poker to collect!`, good: true });
    R.broadcastRoom();
  }

  /** The winner of the pot took this player's last chips. at: when the cards have been shown (game clock). */
  claim(winner, loser, at = 0) { this.list.forEach((b) => { if (b.on === loser && !b.to) Object.assign(b, { to: winner, at }); }); this.tick(); }
  tick(all = false) {
    const due = this.list.filter((b) => b.to && (all || b.at <= this.room.gameNow()));
    new Set(due.map((b) => b.on)).forEach((loser) => this.pay(due.filter((b) => b.on === loser)));
  }
  pay(won) {
    const R = this.room;
    const { to: winner, on: loser } = won[0];
    const n = won.reduce((s, b) => s + b.amount, 0);
    this.list = this.list.filter((b) => !won.includes(b));
    won.forEach((b) => hold(R, b.by, -b.amount));
    give(R, winner, n);
    R.progress.add(winner, 'pk.bounty');
    const name = (id) => (R.players.get(id) || {}).name || '?';
    R.io.to(R.channel).emit('notice', { text: `🤠 ${name(winner)} collects the ${n} Maka bounty on ${name(loser)}!`, good: true });
    R.broadcastRoom();
  }

  /** Somebody goes home: their bounties and the ones on them go back to whoever paid. */
  left(id) {
    this.tick(true); // won already, the cards were still being turned over
    const back = this.list.filter((b) => b.by === id || b.on === id);
    this.list = this.list.filter((b) => !back.includes(b));
    back.forEach((b) => { hold(this.room, b.by, -b.amount); give(this.room, b.by, b.amount); });
  }

  /** The server is stopping. */
  refund() { [...new Set(this.list.map((b) => b.by))].forEach((id) => this.left(id)); }
}

module.exports = { Bounties, MIN, MAX };
