'use strict';

/**
 * What happens in the club by itself: the cat walks about, happy hour, the lights going out. The server
 * decides when and where, so everyone sees the same thing. Nothing here touches a game: cards, timers
 * and aim stay as they are.
 */
const SPOTS = require('./game/roomSpots');

const MIN = 60 * 1000;
const HAPPY_MS = 10 * MIN;
const DARK_MS = 60 * 1000;
const PET_GAP = 1500; // she takes her time

class ClubLife {
  constructor(room, rng = Math.random) {
    this.room = room;
    this.rng = rng;
    const now = room.now();
    this.cat = 0;
    this.catAt = now + this.between(40, 90) * 1000;
    this.catSince = now;
    this.happyUntil = 0;
    this.happyAt = now + this.between(45, 75) * MIN;
    this.darkUntil = 0;
    this.darkAt = now + this.between(25, 70) * MIN;
    this.petted = new Map();
  }

  between(a, b) { return a + this.rng() * (b - a); }

  /** For someone who walks in now. */
  state() {
    const now = this.room.now();
    return { cat: this.cat, happy: Math.max(0, this.happyUntil - now), dark: Math.max(0, this.darkUntil - now) };
  }

  send(msg) { this.room.io.to(this.room.channel).emit('life', msg); }

  /** She only sleeps on a card table while nobody plays there. */
  free(i) {
    const t = SPOTS.CAT[i].table;
    return !t || ![...this.room.players.values()].some((p) => p.table === t);
  }

  tick() {
    const now = this.room.now();
    const S = this.room.settings;
    if (now >= this.catAt || !this.free(this.cat)) {
      const list = SPOTS.CAT.map((_, i) => i).filter((i) => i !== this.cat && this.free(i));
      this.cat = list[Math.floor(this.rng() * list.length)];
      this.catSince = now;
      this.catAt = now + this.between(45, 150) * 1000;
      this.send({ t: 'cat', spot: this.cat });
    }
    if (this.happyUntil && now >= this.happyUntil) { this.happyUntil = 0; this.room.progress.boost = 1; this.send({ t: 'happy', ms: 0 }); }
    if (this.darkUntil && now >= this.darkUntil) { this.darkUntil = 0; this.send({ t: 'dark', ms: 0 }); }
    if (now >= this.happyAt) { this.happyAt = now + this.between(45, 75) * MIN; if (S.happyHour) this.happyHour(); }
    if (now >= this.darkAt) { this.darkAt = now + this.between(40, 90) * MIN; if (S.outages) this.lightsOut(); }
  }

  /** XP counts double. */
  happyHour(ms = HAPPY_MS) { this.happyUntil = this.room.now() + ms; this.room.progress.boost = 2; this.send({ t: 'happy', ms }); }
  lightsOut(ms = DARK_MS) { this.darkUntil = this.room.now() + ms; this.send({ t: 'dark', ms }); }

  /** Petting the cat: near enough, and one hand at a time. */
  pet(id) {
    const p = this.room.players.get(id);
    const now = this.room.now();
    if (!p || p.table) throw new Error('Stand up first');
    const c = SPOTS.CAT[this.cat];
    const walking = now - this.catSince < 60000; // on her way: the browsers show where she is
    if (!walking && p.transform && Math.hypot(p.transform.x - c.x, p.transform.z - c.z) > 3) throw new Error('The cat is too far away');
    if (now - (this.petted.get(id) || -PET_GAP) < PET_GAP) return;
    this.petted.set(id, now);
    this.room.progress.add(id, 'so.cat');
    this.send({ t: 'pet', id });
  }
}

module.exports = { ClubLife, HAPPY_MS, DARK_MS };
