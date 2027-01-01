'use strict';

/**
 * Police raids. The server decides everything: whether it is a real one, who is caught, for how long
 * their Maka is locked away, and when they get out. It starts the same either way, so nobody can tell.
 *
 *   hide (6 s) → false alarm (3.5 s) or the real thing (the police come in, arrest, leave: 11 s)
 *
 * Every game stands still meanwhile: the tables run on the room's game clock (Room.gameNow), which
 * stops. Maka is never moved: "confiscated" means this player can't spend any until the time is up
 * (Room.spendBlock), so nothing can be lost when the server restarts.
 */
const SPOTS = require('./game/roomSpots');

const MIN = 60 * 1000;
const HIDE_MS = 6000;
const LATE_MS = 700;           // the line is slow, the key was in time
const FALSE_MS = 3500;
const REAL_MS = 11000;
const BUST_MS = 5600;          // into the real one: they have got to the table
const JAIL_MS = 60 * 1000;
const QUIET_MS = 10 * MIN;     // never in the first ten minutes of a lobby
const MAX_WALL = 30;
const KEYS = ['F', 'G', 'J', 'K', 'L', 'N', 'V', 'B'];
const ODD = ['Suspicious Moustache', 'Running a Card Ring', 'Looking Far Too Innocent', 'Loitering with a Coffee'];

class Raid {
  constructor(room, rng = Math.random) {
    this.room = room;
    this.rng = rng;
    this.now = null;             // the raid going on: { phase, until, real, hid, keys, caught }
    this.wall = [];              // mugshots of this lobby, newest first
    this.nextAt = room.now() + QUIET_MS + rng() * 35 * MIN;
  }

  pick(list) { return list[Math.min(list.length - 1, Math.floor(this.rng() * list.length))]; }
  send(msg) { this.room.io.to(this.room.channel).emit('raid', msg); }

  /** For someone who walks in now. */
  state() {
    const R = this.now;
    return { on: R ? R.phase : null, left: R ? Math.max(0, R.until - this.room.now()) : 0 };
  }

  tick() {
    const now = this.room.now();
    this.room.players.forEach((p) => {
      if (p.jail && now >= p.jail) this.free(p.id, 'You are free to go. Stay out of trouble.');
      this.released(p.id);
    });
    const R = this.now;
    if (R) {
      if (R.phase === 'real' && !R.busted && now >= R.until - (REAL_MS - BUST_MS)) this.bust();
      if (now >= R.until) this.next();
      return;
    }
    if (now < this.nextAt) return;
    const S = this.room.settings;
    this.nextAt = now + S.raidGap * MIN * (1 + this.rng() * 0.6);
    const here = [...this.room.players.values()].some((p) => p.connected);
    if (S.raids === 'off' || !here) return;
    if (this.room.club.werewolf.phase === 'night') { this.nextAt = now + MIN; return; }
    this.start(S.raids === 'on' && this.rng() * 100 < S.raidReal);
  }

  // ---------------- the raid itself ----------------
  start(real) {
    if (this.now) return;
    const now = this.room.now();
    this.now = { phase: 'hide', until: now + HIDE_MS + LATE_MS, real, hid: new Set(), keys: {}, caught: [] };
    this.room.freeze();
    this.room.players.forEach((p) => {
      if (!p.connected) return;
      const key = this.now.keys[p.id] = this.pick(KEYS);
      this.room.io.to(p.socketId).emit('raid', { t: 'hide', ms: HIDE_MS, key });
    });
  }

  /** H and the right key, in time. */
  hide(id, key) {
    const R = this.now;
    const p = this.room.players.get(id);
    if (!p || !R || R.phase !== 'hide') throw new Error('Too late to hide');
    if (R.hid.has(id)) return;
    if (!R.keys[id] || key !== R.keys[id]) throw new Error('Wrong key!');
    R.hid.add(id);
    this.room.progress.add(id, 'so.hides');
    this.send({ t: 'hid', id });
  }

  next() {
    const R = this.now;
    const now = this.room.now();
    if (R.phase === 'hide') {
      // A cigarette that was hidden in time is gone; so are the drinks nobody saw.
      R.hid.forEach((id) => { const p = this.room.players.get(id); if (p && p.smoke) this.room.putOut(p); });
      if (!R.real) { R.phase = 'false'; R.until = now + FALSE_MS; this.send({ t: 'false', ms: FALSE_MS }); return; }
      R.caught = this.judge();
      R.phase = 'real';
      R.until = now + REAL_MS;
      this.send({ t: 'real', ms: REAL_MS, bust: BUST_MS, caught: R.caught });
      return;
    }
    if (R.phase === 'real') this.lockUp();
    this.now = null;
    this.room.thaw();
    this.send({ t: 'end' });
    this.room.broadcastRoom();
  }

  /** Nobody looks in the restroom. */
  safe(p) { return Boolean(p.transform && SPOTS.areaAt(p.transform.x, p.transform.z) === 'rest'); }

  /** Who goes with them, and what for: [{ id, charge }, …]. */
  judge() {
    const R = this.now;
    const open = [...this.room.players.values()].filter((p) => p.connected && !this.safe(p) && !p.jail);
    const out = open.filter((p) => !R.hid.has(p.id)).map((p) => {
      if (this.room.gambling(p.id)) return { id: p.id, charge: 'Illegal Gambling' };
      if (p.smoke) return { id: p.id, charge: 'Smoking Indoors' };
      return null;
    }).filter(Boolean);
    if (!out.length && this.rng() * 100 < this.room.settings.raidLuck) {
      const rich = open.filter((p) => this.room.gambling(p.id)).sort((a, b) => (this.room.walletOf(b.id) || 0) - (this.room.walletOf(a.id) || 0))[0];
      if (rich) out.push({ id: rich.id, charge: this.pick(ODD) });
    }
    return out;
  }

  /** Handcuffs, a photo, and the Maka goes in the evidence locker. */
  bust() {
    const R = this.now;
    R.busted = true;
    const S = this.room.settings;
    const now = this.room.now();
    R.caught.forEach(({ id, charge }) => {
      const p = this.room.players.get(id);
      if (!p) return;
      const seated = this.room.poker.seatChips(id) !== null; // what lies on a table stays there
      const amount = seated ? 0 : this.room.walletOf(id) || 0;
      const fine = this.room.busyElsewhere(id) ? 0 : Math.floor((amount * S.raidFine) / 100);
      if (fine) this.room.adjustWallet(id, -fine);
      this.room.progress.lock(id, { until: now + S.raidMinutes * MIN, amount: amount - fine, charge });
      if (p.smoke) this.room.putOut(p);
      this.room.progress.add(id, 'so.arrests');
      this.wall.unshift({ id, name: p.name, avatar: p.avatar, charge, at: now });
      if (fine) this.room.notice(id, `🧾 Fine: ${fine} Maka`);
      this.room.sendWallet(id);
    });
    this.wall.length = Math.min(this.wall.length, MAX_WALL);
    if (!R.caught.length) return;
    this.send({ t: 'wall', wall: this.wall });
    this.room.systemChat(`🚔 Busted: ${R.caught.map(({ id, charge }) => `${(this.room.players.get(id) || {}).name || 'someone'} (${charge})`).join(', ')}`);
  }

  /** Whoever isn't at a table or at the dartboard sits in the cell for a minute. */
  lockUp() {
    this.now.caught.forEach(({ id }) => {
      const p = this.room.players.get(id);
      if (!p || p.table || this.room.darts.isPlaying(id)) return;
      p.jail = this.room.now() + JAIL_MS;
      p.transform = { ...(p.transform || { y: 0, ry: 0, rx: 0, m: 0 }), x: SPOTS.CELL.x, z: SPOTS.CELL.z };
    });
  }

  free(id, text) {
    const p = this.room.players.get(id);
    if (!p || !p.jail) return;
    p.jail = 0;
    this.send({ t: 'free', id });
    if (text) this.room.notice(id, `🔓 ${text}`);
    this.room.broadcastRoom();
  }

  /** Somebody deleted their account: no mugshot either. */
  forget(id) {
    if (!this.wall.some((m) => m.id === id)) return;
    this.wall = this.wall.filter((m) => m.id !== id);
    this.send({ t: 'wall', wall: this.wall });
  }

  /** Where a player may be: in the cell, the walls are the limit. */
  hold(p, t) {
    if (!p.jail) return t;
    const C = SPOTS.CELL;
    return { ...t, x: Math.min(C.x1, Math.max(C.x0, t.x)), z: Math.min(C.z1, Math.max(C.z0, t.z)) };
  }

  // ---------------- the evidence locker ----------------
  /** Time's up: tell them, once. */
  released(id) {
    const l = this.room.progress.expired(id);
    if (!l) return;
    this.room.notice(id, '🔓 Your Maka has been released');
    this.room.sendWallet(id);
    this.room.broadcastRoom();
  }

  bailFor(id) { const l = this.room.progress.locked(id); return l ? Math.max(10, Math.ceil(l.amount / 10)) : 0; }

  /** A friend pays, at the barred window by the entrance. */
  bail(id, who) {
    const p = this.room.players.get(id);
    const o = this.room.players.get(who);
    if (!p || p.table || p.jail) throw new Error('Walk up to the evidence locker first');
    if (p.transform && Math.hypot(p.transform.x - SPOTS.LOCKER.x, p.transform.z - SPOTS.LOCKER.z) > 3) throw new Error('Walk up to the evidence locker first');
    if (!o || who === id) throw new Error('Somebody else has to pay your bail');
    const price = this.bailFor(who);
    if (!price) throw new Error(`${o.name} has nothing in there`);
    this.room.spend(id, price, 'the bail');
    this.room.progress.unlock(who);
    this.room.progress.add(id, 'so.bail');
    this.free(who);
    this.room.notice(who, `🔓 ${p.name} paid your bail!`);
    this.room.systemChat(`🔓 ${p.name} paid ${o.name}'s bail (${price} Maka)`);
    this.room.sendWallet(who);
    this.room.broadcastRoom();
    return { price };
  }
}

module.exports = { Raid, HIDE_MS, LATE_MS, FALSE_MS, REAL_MS, BUST_MS, JAIL_MS, QUIET_MS, KEYS };
