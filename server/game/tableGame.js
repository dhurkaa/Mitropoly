'use strict';

/**
 * What every newer table has in common (Blackjack, Spy, Werewolf, Liar's Table): seats, the log,
 * the event list, a 60 second grace for players who lose their connection, and a timeline.
 *
 * The timeline is how a dealer or narrator performs live: the rules are decided at once, but every
 * step carries the moment it happens (`at`, server time) and how long it takes. All screens play
 * the same steps at the same time, and decision timers only start at `readyAt`, once the last step
 * has landed. Someone who reconnects gets the finished state; steps in the past are not replayed.
 *
 * A game never puts anything secret in an event: events go to everybody. Secrets go in
 * snapshot(viewerId), and only to the player they belong to.
 */

const crypto = require('crypto');

const GRACE_MS = 60 * 1000;
const MAX_EVENTS = 60;
const MAX_LOG = 60;

class TableError extends Error {}
const fail = (m) => { throw new TableError(m); };
/** Nobody can predict these: cards, roles and the cup with the chili all come from here. */
const secureRandom = () => crypto.randomInt(2 ** 32) / 2 ** 32;

class TableGame {
  constructor({ seats, rng = secureRandom, now = Date.now, bank = null } = {}) {
    this.rng = rng;
    this.now = now;
    this.bank = bank; // Maka: { balance(id), take(id, amount) (throws if they can't), give(id, amount) }
    this.seats = Array(seats).fill(null); // { id, name, connected, awayAt }
    this.seq = 0;
    this.events = [];
    this.log = [];
    this.clock = 0;   // where the timeline has got to
    this.readyAt = 0; // decisions are possible from here on
    this.pace = 1;
    this.phase = 'idle';
  }

  // ---------- small helpers ----------
  addLog(text) { this.log.push({ seq: ++this.seq, text }); if (this.log.length > MAX_LOG) this.log.shift(); }

  /** Something everybody sees. ms: how long it takes; the next step starts after it. */
  step(ms, ev) {
    const at = Math.max(this.now(), this.clock);
    const dur = Math.round(ms * this.pace);
    this.clock = at + dur;
    this.readyAt = this.clock;
    this.events.push({ seq: ++this.seq, at, dur, ...ev });
    if (this.events.length > MAX_EVENTS) this.events.shift();
    return at;
  }

  pick(list) { return list[Math.min(list.length - 1, Math.floor(this.rng() * list.length))]; }

  shuffle(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  seatOf(id) { return this.seats.findIndex((s) => s && s.id === id); }
  occupied() { return this.seats.map((s, i) => (s ? i : -1)).filter((i) => i >= 0); }
  connected(id) { const s = this.seats[this.seatOf(id)]; return Boolean(s && s.connected); }
  /** Gone for longer than the grace period: the game carries on without waiting for them. */
  away(id) { const s = this.seats[this.seatOf(id)]; return !s || (!s.connected && this.now() - s.awayAt >= GRACE_MS); }
  needReady() { if (this.now() < this.readyAt) fail('One moment…'); }

  // ---------- seating ----------
  sit(id, name, seat) {
    if (this.seatOf(id) >= 0) fail('Already seated');
    if (!(seat >= 0 && seat < this.seats.length) || this.seats[seat]) fail('Seat taken');
    this.seats[seat] = { id, name, connected: true, awayAt: 0 };
    this.addLog(`${name} sat down.`);
    this.onSit(id, seat);
  }

  leave(id) {
    const seat = this.seatOf(id);
    if (seat < 0) return;
    const { name } = this.seats[seat];
    this.onLeave(id, seat);
    this.seats[seat] = null;
    this.addLog(`${name} left the table.`);
    this.afterLeave(id, seat);
  }

  setConnected(id, on) {
    const s = this.seats[this.seatOf(id)];
    if (!s || s.connected === on) return;
    s.connected = on;
    s.awayAt = on ? 0 : this.now();
  }

  onSit() {}
  onLeave() {}
  afterLeave() {}

  // ---------- acting ----------
  /** Subclasses list what players can do in `actions()`: { name: (id, data) => … }. */
  act(id, type, data = {}) {
    try {
      const actions = this.actions();
      if (!Object.prototype.hasOwnProperty.call(actions, type)) fail('Unknown action');
      actions[type](id, data && typeof data === 'object' ? data : {});
      return { ok: true };
    } catch (e) {
      if (e instanceof TableError) return { ok: false, error: e.message };
      throw e;
    }
  }

  /** What every snapshot starts with. Times are sent as "milliseconds from now". */
  base() {
    const now = this.now();
    return {
      phase: this.phase,
      now,
      readyIn: Math.max(0, this.readyAt - now),
      seats: this.seats.map((s, i) => s && { seat: i, id: s.id, name: s.name, connected: s.connected }),
      events: this.events,
      log: this.log,
    };
  }

  left(at) { return at ? Math.max(0, at - this.now()) : 0; }
}

module.exports = { TableGame, TableError, fail, secureRandom, GRACE_MS };
