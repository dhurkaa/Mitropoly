import * as audio from './audio.js';
import { zoneAt } from './venueLayout.js';
import { WINDOWS } from './room.js';
import { VIP_WINDOWS } from './venue.js';
import { sky } from './sky.js';

/**
 * What the club sounds like when nothing happens: nothing, apart from a piano that plays by itself in
 * Liar's Corner now and then, and rain on the windows while it rains in Mitrovica. Everything is made
 * here (no files). No steady noise of any kind: the murmur, the hum and the wobbling rain that used to
 * be here all sounded like wind. (The fireplace is in sfx.js.)
 */
const GLASS = [...WINDOWS, ...VIP_WINDOWS].map((z) => ({ x: 14.9, y: 2.1, z })); // all in the east wall
const RAIN_REACH = 5; // m: further from a window you don't hear it
const RAIN_GAIN = 0.2;
const wet = () => ['rain', 'storm'].includes(sky().kind);
// Slow, a little out of tune: [beat, semitones from A3, beats long].
const TUNES = [
  [[0, 0, 1.5], [1.5, 3, 0.5], [2, 7, 2], [4, 5, 1.5], [5.5, 3, 0.5], [6, 0, 2], [8, -4, 1.5], [9.5, 0, 0.5], [10, 3, 2], [12, 2, 1], [13, -1, 1], [14, 0, 3]],
  [[0, 7, 1], [1, 7, 0.5], [1.5, 8, 0.5], [2, 7, 1], [3, 3, 1], [4, 5, 1], [5, 5, 0.5], [5.5, 7, 0.5], [6, 5, 1], [7, 2, 1], [8, 3, 1], [9, 2, 1], [10, 0, 3]],
];

export class Ambience {
  constructor(world) {
    this.world = world;
    this.rain = null;
    this.nextPiano = performance.now() + 25000;
    this.timer = setInterval(() => this.tick(), 400);
  }

  /** Six seconds of single drops on glass, dulled by the pane. They wrap around, so the loop has no seam. */
  drops() {
    if (this.buf) return this.buf;
    const c = audio.context();
    const R = c.sampleRate, n = R * 6;
    const d = (this.buf = c.createBuffer(1, n, R)).getChannelData(0);
    for (let i = 0; i < 6 * 60; i++) {
      const at = Math.floor(Math.random() * n), hz = 500 + Math.random() * 900, v = 0.08 + Math.random() ** 3 * 0.5, len = R * (0.006 + Math.random() * 0.01);
      for (let k = 0; k < len * 4; k++) d[(at + k) % n] += v * Math.sin((2 * Math.PI * hz * k) / R) * Math.exp(-k / len) * Math.min(1, k / 24);
    }
    return this.buf;
  }

  /** The window you would hear the rain on, or null: it has to rain, and you have to stand near one. */
  rainAt(zone) {
    if (!wet()) return null;
    const { x, z } = this.world.me;
    const near = GLASS.filter((g) => zoneAt(g.x, g.z) === zone).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
    return near && Math.hypot(near.x - x, near.z - z) < RAIN_REACH ? near : null;
  }
  startRain(at) {
    const c = audio.context();
    const src = c.createBufferSource(); src.buffer = this.drops(); src.loop = true;
    const pane = c.createBiquadFilter(); pane.type = 'lowpass'; pane.frequency.value = 1100;
    const g = c.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(RAIN_GAIN, c.currentTime, 0.5);
    const p = audio.panner(at, { ref: 1, max: RAIN_REACH, rolloff: 1, distance: 'linear' });
    src.connect(pane).connect(g).connect(p);
    src.start();
    this.rain = { src, g, p, at };
  }
  stopRain() {
    const { src, g, p } = this.rain;
    this.rain = null;
    const t = audio.context().currentTime;
    g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, 0.15);
    src.onended = () => { src.disconnect(); g.disconnect(); audio.release(p); };
    src.stop(t + 0.9);
  }

  tick() {
    if (!audio.running()) return;
    const zone = zoneAt(this.world.me.x, this.world.me.z);
    const at = this.rainAt(zone);
    if (this.rain && this.rain.at !== at) this.stopRain();
    if (at && !this.rain) this.startRain(at);
    if (performance.now() > this.nextPiano && !document.hidden) {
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
    setTimeout(() => { audio.release(out); }, end * 1000 + 500);
  }
}
