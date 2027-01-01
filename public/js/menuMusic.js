import * as A from './audio.js';

/** Soft lounge music for the menu: an electric piano, a walking bass and brushes, made up as it goes. */
const KEY = 'mitropoly.menuMusic';
export const musicOn = () => localStorage.getItem(KEY) !== 'off';
const BEAT = 60 / 84;
// Chords as notes above C3, and where the bass walks.
const BARS = [
  { c: [4, 7, 11, 14], b: [-12, -8, -5, -3] }, { c: [0, 4, 7, 11], b: [-3, 0, -3, -5] },
  { c: [5, 9, 12, 16], b: [-10, -7, -3, -1] }, { c: [5, 9, 11, 16], b: [-17, -13, -10, -11] },
  { c: [4, 7, 11, 14], b: [-12, -10, -8, -7] }, { c: [4, 7, 10, 14], b: [-12, -8, -5, -2] },
  { c: [5, 9, 12, 14], b: [-7, -3, -5, -7] }, { c: [5, 8, 11, 14], b: [-5, -4, -3, -1] },
];
const SCALE = [12, 14, 16, 19, 21, 23, 24, 26];
const hz = (n) => 130.81 * 2 ** (n / 12);

export class MenuMusic {
  constructor() {
    this.beat = 0;
    this.timer = setInterval(() => this.ahead(), 250);
  }
  setOn(on) { localStorage.setItem(KEY, on ? 'on' : 'off'); if (!on) this.hush(0.25); }
  hush(s) { if (this.out) { const c = A.context(); this.out.gain.cancelScheduledValues(c.currentTime); const o = this.out; o.gain.setTargetAtTime(0, c.currentTime, s / 3); setTimeout(() => o.disconnect(), s * 1000 + 3500); /* after the last note */ this.out = null; } }
  stop() { clearInterval(this.timer); this.hush(1.2); }

  ahead() {
    if (!musicOn() || !A.running() || document.hidden) { if (this.out) this.hush(0.4); return; }
    const c = A.context();
    if (!this.out) {
      this.out = c.createGain(); this.out.gain.value = 0; this.out.gain.setTargetAtTime(1, c.currentTime, 0.8);
      this.out.connect(A.bus('music'));
      this.noise = this.noise || (() => { const b = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; })();
      this.at = c.currentTime + 0.1;
    }
    while (this.at < c.currentTime + 0.7) { this.play(this.beat, this.at); this.at += BEAT; this.beat += 1; }
  }

  note(f, t, dur, gain, type = 'sine', bright = 0) {
    const c = A.context();
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); g.connect(this.out);
    const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.connect(g); o.start(t); o.stop(t + dur + 0.05);
    if (bright) { const h = c.createOscillator(); const hg = c.createGain(); hg.gain.setValueAtTime(gain * bright, t); hg.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.35); h.frequency.value = f * 2; h.connect(hg).connect(this.out); h.start(t); h.stop(t + dur); }
  }
  brush(t, gain, dur) {
    const c = A.context();
    const s = c.createBufferSource(); s.buffer = this.noise; const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 5200;
    const g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(f).connect(g).connect(this.out); s.start(t, Math.random() * 0.5, dur + 0.02);
  }
  play(beat, t) {
    const bar = BARS[Math.floor(beat / 4) % BARS.length]; const b = beat % 4;
    this.note(hz(bar.b[b]) / 1, t, BEAT * 0.95, 0.2, 'triangle');
    if (b === 0 || (b === 2 && Math.random() < 0.45)) bar.c.forEach((n, i) => this.note(hz(n), t + i * 0.014 + (b === 2 ? BEAT * 0.66 : 0), BEAT * (b ? 1.4 : 2.6), 0.05, 'sine', 0.35));
    this.brush(t, b % 2 ? 0.035 : 0.014, b % 2 ? 0.16 : 0.07); if (b % 2) this.brush(t + BEAT * 0.66, 0.014, 0.06);
    if (beat > 15 && Math.random() < 0.36) { const n = SCALE[Math.floor(Math.random() * SCALE.length)]; this.note(hz(n), t + (Math.random() < 0.5 ? BEAT * 0.66 : 0), BEAT * 1.5, 0.045, 'sine', 0.5); }
  }
}
