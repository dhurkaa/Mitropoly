'use strict';

/**
 * Keeps count for the progression (game/progressData.js): XP and levels, achievements, challenges, the
 * daily wheel, cosmetics, head-to-head records. Everything is in the player's saved record, under
 * `progress`, and only the server changes it.
 *
 * What a game decides is known here before the cards have been turned over on the screens, so the
 * messages ("+20 XP") carry the moment they may be shown and wait for it (flush()).
 */

const crypto = require('crypto');
const D = require('./game/progressData');

const ZONE = 'Europe/Belgrade'; // Kosovo time
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
/** "2027-01-01": the day it is in Kosovo. */
const dayKey = (t) => dayFormat.format(new Date(t));
/** The Monday of that week. */
function weekKey(t) {
  const d = new Date(`${dayKey(t)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
const MAX_RIVALS = 40;
const MAX_RECENT = 12;
const SESSION_MS = 30 * 60 * 1000; // hands of the same game within half an hour are one line in "recent games"
const DEALT = 3;

/** Players the owner made Diamond: their IDs, with commas between them (DIAMOND_PLAYERS in the server's settings). */
const DIAMOND_XP = D.xpFor(D.TIERS.find((t) => t.id === 'diamond').from);
const ids = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);
const diamondList = () => ids(process.env.DIAMOND_PLAYERS);

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
/** Whatever was saved, in the shape the code expects. */
function shape(p) {
  const o = isObject(p) ? p : {};
  ['ach', 'stat', 'riv', 'use'].forEach((k) => { if (!isObject(o[k])) o[k] = {}; });
  ['own', 'recent', 'played'].forEach((k) => { if (!Array.isArray(o[k])) o[k] = []; });
  if (!Number.isFinite(o.xp)) o.xp = 0;
  return o;
}

class Progress {
  /**
   * @param {object} o
   * @param {function} o.record  (id) -> the saved record, or null if this player has none (or a wrong key)
   * @param {function} o.save    (id, patch)
   * @param {function} [o.pay]   (id, maka): into their wallet
   * @param {function} [o.tell]  (id, message): to that player only
   * @param {function} [o.cheer] (message): to the whole lobby
   * @param {function} [o.lag]   how far the games' clock is behind (ms): it stops during a police raid
   */
  constructor({ record, save, pay = () => {}, tell = () => {}, cheer = () => {}, now = Date.now, lag = () => 0, rng = Math.random, diamonds = diamondList() }) {
    Object.assign(this, { record, save, pay, tell, cheer, now, lag, rng });
    this.diamonds = new Set(diamonds);
    this.queue = [];
    this.boost = 1; // happy hour: 2
  }

  /** The player's progress with today's challenges in it, or null. */
  of(id) {
    const rec = this.record(id);
    if (!rec) return null;
    const p = shape(rec.progress);
    if (rec.progress !== p) rec.progress = p;
    if (this.diamonds.has(id)) this.makeDiamond(id, p);
    this.deal(id, p);
    return p;
  }

  /** At least level 40, and saved. */
  makeDiamond(id, p = this.of(id)) {
    if (!p || p.xp >= DIAMOND_XP) return;
    p.xp = DIAMOND_XP;
    this.keep(id, p);
  }

  keep(id, p) { this.save(id, { progress: p }); }

  /** New challenges at midnight and on Monday. The same day always deals the same ones, whatever the server does. */
  deal(id, p) {
    const now = this.now();
    [['day', dayKey(now), D.DAILY], ['week', weekKey(now), D.WEEKLY]].forEach(([k, key, list]) => {
      if (p[k] && p[k].key === key && Array.isArray(p[k].list)) return;
      const order = list.map((c) => [crypto.createHash('sha256').update(`${id}:${key}:${c.id}`).digest('hex'), c]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, c]) => c);
      p[k] = { key, list: order.slice(0, DEALT).map((c) => ({ id: c.id, from: p.stat[c.stat] || 0, done: false })), kinds: [] };
      if (k === 'day') p.day.reroll = true;
      this.keep(id, p);
    });
  }

  say(id, msg, at = 0) { this.queue.push({ id, msg, at }); if (at <= this.now()) this.flush(); }
  /** Send what may be shown by now. */
  flush() {
    const now = this.now();
    const lag = this.lag();
    const due = this.queue.filter((q) => !q.at || q.at + lag <= now);
    if (!due.length) return;
    this.queue = this.queue.filter((q) => q.at && q.at + lag > now);
    due.forEach((q) => (q.id ? this.tell(q.id, q.msg) : this.cheer(q.msg)));
  }

  // ---------------- counting ----------------
  /** Something happened n times. */
  add(id, stat, n = 1, at = 0) {
    const p = n > 0 && this.of(id);
    if (!p) return;
    p.stat[stat] = (p.stat[stat] || 0) + n;
    this.check(id, p, stat, at);
    this.keep(id, p);
  }

  /** A record: only counts when it is higher than before. */
  best(id, stat, v, at = 0) {
    const p = this.of(id);
    if (!p || !(v > (p.stat[stat] || 0))) return;
    p.stat[stat] = v;
    this.check(id, p, stat, at);
    this.keep(id, p);
  }

  /** A streak: goes on, or back to nothing. Its longest run is the counter. */
  streak(id, stat, on, at = 0) {
    const p = this.of(id);
    if (!p) return;
    const k = `${stat}.now`;
    p.stat[k] = on ? (p.stat[k] || 0) + 1 : 0;
    if (on) this.best(id, stat, p.stat[k], at); else this.keep(id, p);
  }

  check(id, p, stat, at) {
    const v = p.stat[stat] || 0;
    D.ACHIEVEMENTS.forEach((a) => {
      if (a.stat !== stat || p.ach[a.id] || v < a.goal) return;
      p.ach[a.id] = this.now();
      this.say(id, { t: 'ach', id: a.id }, at);
      this.gain(id, p, a.xp, a.name, at);
    });
    [['day', D.DAILY, D.REWARD.daily], ['week', D.WEEKLY, D.REWARD.weekly]].forEach(([k, list, reward]) => {
      p[k].list.forEach((ch) => {
        const c = list.find((x) => x.id === ch.id);
        if (!c || c.stat !== stat || ch.done || v - ch.from < c.goal) return;
        ch.done = true;
        const gift = k === 'week' ? this.gift(p) : null;
        this.say(id, { t: 'challenge', week: k === 'week', text: c.text, ...reward, gift }, at);
        this.pay(id, reward.maka);
        this.gain(id, p, reward.xp, 'Challenge', at, false);
        p.stat['so.challenges'] = (p.stat['so.challenges'] || 0) + 1;
        if (k === 'day') p.stat['so.daily'] = (p.stat['so.daily'] || 0) + 1;
        this.check(id, p, 'so.challenges', at);
        if (k === 'day') this.check(id, p, 'so.daily', at);
      });
    });
  }

  /** A cosmetic they don't have yet, from the ones that are given away. null when they have them all. */
  gift(p) {
    const left = D.COSMETICS.filter((c) => c.how.week && !p.own.includes(c.id));
    if (!left.length) return null;
    const c = left[Math.min(left.length - 1, Math.floor(this.rng() * left.length))];
    p.own.push(c.id);
    return c.id;
  }

  gain(id, p, n, why, at = 0, boost = true) {
    const xp = Math.round(n * (boost ? this.boost : 1));
    const before = D.levelOf(p.xp);
    p.xp += xp;
    const level = D.levelOf(p.xp);
    this.say(id, { t: 'xp', n: xp, why, total: p.xp, level }, at);
    if (level > before) {
      this.say(id, { t: 'level', level, unlocked: D.COSMETICS.filter((c) => c.how.level > before && c.how.level <= level).map((c) => c.id) }, at);
      const tier = D.tierOf(level);
      if (tier !== D.tierOf(before)) this.say(null, { t: 'tier', id, tier: tier.id, level }, at);
      p.stat.level = level;
      this.check(id, p, 'level', at);
    }
  }

  /**
   * A game or hand is over. players: [{ id, won }] (everybody who played). at: when the screens have shown it.
   * @param {object} [o]
   * @param {number} [o.scale]   for long games (a pool match of several frames)
   * @param {Array} [o.beat]     [[winner, loser], …] for the head-to-head records; default: everyone who won over everyone who didn't
   * @param {string} [o.recent]  'merge': hands add up to one line
   */
  game(kind, players, { at = 0, scale = 1, beat = null, merge = false } = {}) {
    const [play, win] = D.XP[kind];
    players.forEach(({ id, won }) => {
      const p = this.of(id);
      if (!p) return;
      const n = Math.round((play + (won ? win : 0)) * scale);
      if (!p.played.includes(kind)) { p.played.push(kind); p.stat.kinds = p.played.length; this.check(id, p, 'kinds', at); }
      [['day', 'dayKinds'], ['week', 'weekKinds']].forEach(([k, stat]) => {
        if (!Array.isArray(p[k].kinds)) p[k].kinds = [];
        if (p[k].kinds.includes(kind)) return;
        p[k].kinds.push(kind);
        p.stat[stat] = (p.stat[stat] || 0) + 1;
        this.check(id, p, stat, at);
      });
      this.gain(id, p, n, D.GAMES[kind], at);
      const last = p.recent[0];
      const now = this.now();
      if (merge && last && last.g === kind && now - last.at < SESSION_MS) Object.assign(last, { at: now, n: last.n + 1, w: last.w + (won ? 1 : 0), xp: last.xp + n });
      else { p.recent.unshift({ g: kind, at: now, n: 1, w: won ? 1 : 0, xp: n }); p.recent.length = Math.min(p.recent.length, MAX_RECENT); }
      this.keep(id, p);
    });
    const pairs = beat || players.filter((a) => a.won).flatMap((a) => players.filter((b) => !b.won).map((b) => [a.id, b.id]));
    pairs.forEach(([w, l]) => { if (w !== l) { this.met(w, l, true); this.met(l, w, false); } });
  }

  // ---------------- rivals ----------------
  met(id, other, won) {
    const p = this.of(id);
    const o = this.record(other);
    if (!p || !o) return;
    const month = dayKey(this.now()).slice(0, 7);
    const r = p.riv[other] = isObject(p.riv[other]) ? p.riv[other] : { w: 0, l: 0, m: month, ml: 0 };
    if (r.m !== month) { r.m = month; r.ml = 0; }
    r.name = o.name;
    r.at = this.now();
    if (won) r.w += 1; else { r.l += 1; r.ml += 1; }
    const ids = Object.keys(p.riv);
    if (ids.length > MAX_RIVALS) delete p.riv[ids.sort((a, b) => p.riv[a].w + p.riv[a].l - p.riv[b].w - p.riv[b].l || p.riv[a].at - p.riv[b].at)[0]];
    this.keep(id, p);
  }

  /** Who beat them most this month (3 times at least), or null. */
  nemesis(p) {
    const month = dayKey(this.now()).slice(0, 7);
    const [id, r] = Object.entries(p.riv).filter(([, x]) => x.m === month && x.ml >= 3).sort((a, b) => b[1].ml - a[1].ml)[0] || [];
    return id ? { id, name: r.name, n: r.ml } : null;
  }

  // ---------------- confiscated ----------------
  /** The police have their Maka until then: { until, amount, charge }. It stays in the wallet; it just can't be spent. */
  lock(id, l) { const p = this.of(id); if (p) { p.lock = l; this.keep(id, p); } }
  locked(id) { const rec = this.record(id); const l = rec && rec.progress && rec.progress.lock; return l && l.until > this.now() ? l : null; }
  unlock(id) { const p = this.of(id); if (p && p.lock) { delete p.lock; this.keep(id, p); } }
  /** The one that has just run out, once. */
  expired(id) { const rec = this.record(id); const l = rec && rec.progress && rec.progress.lock; if (!l || l.until > this.now()) return null; this.unlock(id); return l; }

  /** Maka in bounties right now (bounty.js). */
  held(id) { const rec = this.record(id); const n = rec && rec.progress && Number(rec.progress.held); return n > 0 ? n : 0; }
  setHeld(id, n) { const p = this.of(id); if (!p) return; if (n > 0) p.held = n; else delete p.held; this.keep(id, p); }

  // ---------------- choosing ----------------
  has(p, c) {
    if (p.own.includes(c.id)) return true;
    if (c.how.level) return D.levelOf(p.xp) >= c.how.level;
    if (c.how.ach) return Boolean(p.ach[c.how.ach]);
    return !c.how.price && !c.how.week;
  }

  need(id) { const p = this.of(id); if (!p) throw new Error('Your profile is still loading'); return p; }

  setTitle(id, ach) {
    const p = this.need(id);
    const a = D.ACHIEVEMENTS.find((x) => x.id === ach && x.title);
    if (ach && (!a || !p.ach[a.id])) throw new Error("You haven't earned that title yet");
    p.title = a ? a.id : null;
    this.keep(id, p);
  }

  wear(id, cid) {
    const p = this.need(id);
    const c = D.cosmetic(String(cid));
    if (!c || !this.has(p, c)) throw new Error("You don't have that yet");
    p.use[c.slot] = c.id;
    this.keep(id, p);
  }

  /** charge(maka) takes it from the wallet or throws. */
  buy(id, cid, charge) {
    const p = this.need(id);
    const c = D.cosmetic(String(cid));
    if (!c || !c.how.price) throw new Error("That isn't for sale");
    if (this.has(p, c)) throw new Error('You already have it');
    charge(c.how.price);
    p.own.push(c.id);
    p.use[c.slot] = c.id;
    this.keep(id, p);
  }

  /** One free swap of a daily challenge a day. */
  reroll(id, cid) {
    const p = this.need(id);
    const i = p.day.list.findIndex((c) => c.id === cid && !c.done);
    if (i < 0) throw new Error("That challenge can't be swapped");
    if (!p.day.reroll) throw new Error('One swap a day: try again tomorrow');
    const left = D.DAILY.filter((c) => !p.day.list.some((x) => x.id === c.id));
    const c = left[Math.min(left.length - 1, Math.floor(this.rng() * left.length))];
    p.day.list[i] = { id: c.id, from: p.stat[c.stat] || 0, done: false };
    p.day.reroll = false;
    this.keep(id, p);
  }

  /** The wheel by the bar: once a day (Kosovo time), always free. Returns the index it stops at. */
  spin(id) {
    const p = this.need(id);
    const today = dayKey(this.now());
    if (p.spin === today) throw new Error('You have had your spin today. Come back tomorrow');
    let r = this.rng() * D.WHEEL.reduce((n, x) => n + x.w, 0);
    let k = D.WHEEL.findIndex((x) => (r -= x.w) < 0);
    if (k < 0) k = 0;
    const prize = D.WHEEL[k];
    p.spin = today;
    const at = this.now() - this.lag() + D_SPIN_MS;
    let gift = null;
    if (prize.kind === 'cosmetic') gift = this.gift(p);
    if (prize.kind === 'maka' || (prize.kind === 'cosmetic' && !gift)) this.pay(id, gift ? 0 : prize.kind === 'maka' ? prize.n : 200);
    if (prize.kind === 'xp') this.gain(id, p, prize.n, '🎡', at, false);
    p.stat['so.spins'] = (p.stat['so.spins'] || 0) + 1;
    this.check(id, p, 'so.spins', at);
    this.keep(id, p);
    this.say(id, { t: 'spun', ...prize, n: prize.kind === 'cosmetic' && !gift ? 200 : prize.n, kind: prize.kind === 'cosmetic' && !gift ? 'maka' : prize.kind, gift }, at);
    return k;
  }

  // ---------------- what the screens get ----------------
  /** What everybody sees of a player. */
  card(id) {
    const p = this.of(id);
    if (!p) return { level: 1, title: null, look: {} };
    const a = p.title && D.ACHIEVEMENTS.find((x) => x.id === p.title);
    return { level: D.levelOf(p.xp), title: a ? a.title : null, look: this.look(p) };
  }

  look(p) {
    return Object.fromEntries(Object.keys(D.SLOTS).map((s) => { const c = p.use[s] && D.cosmetic(p.use[s]); return [s, c && this.has(p, c) ? c.id : D.DEFAULTS[s]]; }));
  }

  /** Everything about yourself: the Profile. */
  view(id) {
    const p = this.of(id);
    if (!p) return null;
    const level = D.levelOf(p.xp);
    const todo = (k, list) => p[k].list.map((ch) => { const c = list.find((x) => x.id === ch.id) || { text: '?', stat: '', goal: 1 }; return { id: ch.id, text: c.text, goal: c.goal, n: ch.done ? c.goal : Math.max(0, Math.min(c.goal, (p.stat[c.stat] || 0) - ch.from)), done: ch.done }; });
    return {
      xp: p.xp, level, from: D.xpFor(level), to: level >= D.MAX_LEVEL ? null : D.xpFor(level + 1),
      title: p.title || null, ach: p.ach, stat: p.stat, day: todo('day', D.DAILY), week: todo('week', D.WEEKLY), reroll: Boolean(p.day.reroll),
      spun: p.spin === dayKey(this.now()), own: D.COSMETICS.filter((c) => this.has(p, c)).map((c) => c.id), look: this.look(p),
      rivals: Object.entries(p.riv).map(([rid, r]) => ({ id: rid, name: r.name, w: r.w, l: r.l, at: r.at })).sort((a, b) => b.w + b.l - a.w - a.l).slice(0, 12),
      nemesis: this.nemesis(p), recent: p.recent,
    };
  }
}
/** How long the wheel turns. */
const D_SPIN_MS = 6500;

module.exports = { Progress, dayKey, weekKey, shape, SPIN_MS: D_SPIN_MS };
