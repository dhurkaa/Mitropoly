import * as audio from './audio.js';
import { zoneAt } from './venueLayout.js';

/**
 * What each area sounds like when nothing happens: people murmuring in the Main Hall, rain on the
 * Back Room's windows, a creaking floor and a piano that plays by itself in Liar's Corner, a hum
 * in the restroom. Everything is made here (no files), very quiet, and only one or two loops run.
 */
const LEVELS = { // loop → how loud in which area
  murmur: { main: 1, games: 0.5, entrance: 0.35, hall: 0.25, vip: 0.12 },
  rain: { back: 1, liars: 0.22, entrance: 0.3 },
  hum: { rest: 1, liars: 0.35, entrance: 0.15 },
};
const GAIN = { murmur: 0.05, rain: 0.045, hum: 0.018 };
// Slow, a little out of tune: [beat, semitones from A3, beats long].
const TUNES = [
  [[0, 0, 1.5], [1.5, 3, 0.5], [2, 7, 2], [4, 5, 1.5], [5.5, 3, 0.5], [6, 0, 2], [8, -4, 1.5], [9.5, 0, 0.5], [10, 3, 2], [12, 2, 1], [13, -1, 1], [14, 0, 3]],
  [[0, 7, 1], [1, 7, 0.5], [1.5, 8, 0.5], [2, 7, 1], [3, 3, 1], [4, 5, 1], [5, 5, 0.5], [5.5, 7, 0.5], [6, 5, 1], [7, 2, 1], [8, 3, 1], [9, 2, 1], [10, 0, 3]],
];

export class Ambience {
  constructor(world) {
    this.world = world;
    this.loops = {};
    this.nextPiano = performance.now() + 25000;
    this.timer = setInterval(() => this.tick(), 400);
  }

  /** Two seconds of noise, looped, shaped by filters and a slow wobble. */
  loop(name) {
    const c = audio.context();
    const buf = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
    const d = buf.getChannelData(0);
    let low = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; low = low * 0.96 + w * 0.04; d[i] = name === 'rain' ? w * 0.5 : low * 6; }
    for (let i = 0; i < 2000; i++) d[i] = d[i] * (i / 2000) + d[d.length - 2000 + i] * (1 - i / 2000); // no click where it repeats
    const src = c.createBufferSource();
    src.buffer = buf; src.loop = true; src.loopEnd = 3 - 2000 / c.sampleRate;
    const f = c.createBiquadFilter();
    f.type = name === 'rain' ? 'highpass' : name === 'hum' ? 'lowpass' : 'bandpass';
    f.frequency.value = { rain: 2600, hum: 130, murmur: 420 }[name];
    f.Q.value = name === 'murmur' ? 0.8 : 0.5;
    const wob = c.createGain();
    if (name !== 'hum') [0.31, 0.83, 2.3].forEach((hz, i) => { const o = c.createOscillator(); const g = c.createGain(); o.frequency.value = hz * (name === 'murmur' ? 1.7 : 0.6); g.gain.value = [0.25, 0.2, 0.15][i]; o.connect(g).connect(wob.gain); o.start(); });
    const g = c.createGain();
    g.gain.value = 0;
    src.connect(f).connect(wob).connect(g).connect(audio.bus('sfx'));
    src.start();
    return g;
  }

  tick() {
    if (!audio.running() || document.hidden) return;
    const c = audio.context();
    const w = this.world;
    const zone = zoneAt(w.me.x, w.me.z);
    const busy = Math.min(1, 0.45 + w.players.size * 0.06); // a fuller club murmurs more
    Object.entries(LEVELS).forEach(([name, at]) => {
      const v = (at[zone] || 0) * GAIN[name] * (name === 'murmur' ? busy : 1);
      if (!v && !this.loops[name]) return;
      const g = this.loops[name] || (this.loops[name] = this.loop(name));
      if (g.want === v) return;
      g.want = v;
      g.gain.setTargetAtTime(v, c.currentTime, 0.7);
    });
    if (performance.now() > this.nextPiano) {
      this.nextPiano = performance.now() + 80000 + Math.random() * 90000;
      if (['liars', 'entrance', 'back'].includes(zone)) this.piano();
    }
  }

  /** The dusty piano plays a few bars by itself. */
  piano() {
    const c = audio.context();
    const out = audio.panner(this.world.venue.pianoAt, { ref: 2.2, hold: true });
    const beat = 0.42 + Math.random() * 0.08;
    const tune = TUNES[Math.floor(Math.random() * TUNES.length)];
    let end = 0;
    tune.forEach(([b, n, len]) => {
      [[n, 1], [n - 12, 0.5]].forEach(([semi, vol]) => {
        const t = c.currentTime + 0.1 + b * beat + Math.random() * 0.025;
        const hz = 220 * 2 ** (semi / 12) * (1 + (Math.random() - 0.5) * 0.007);
        const g = c.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.09 * vol, t + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0006, t + len * beat + 0.7);
        g.connect(out);
        [[1, 1], [2.003, 0.35], [3.01, 0.13]].forEach(([k, a]) => { const o = c.createOscillator(); const p = c.createGain(); o.type = 'triangle'; o.frequency.value = hz * k; p.gain.value = a; o.connect(p).connect(g); o.start(t); o.stop(t + len * beat + 0.8); });
        end = Math.max(end, b * beat + len * beat + 1);
      });
    });
    this.pianoUntil = performance.now() + end * 1000;
    setTimeout(() => { out.disconnect(); if (out.muffler) out.muffler.disconnect(); }, end * 1000 + 500);
  }
}
