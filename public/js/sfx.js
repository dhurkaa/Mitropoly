/** Tiny synthesized sound effects — no audio files needed. */
let ctx = null;
let enabled = true;

function ac() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, { type = 'sine', gain = 0.12, at = 0, slide = 0 } = {}) {
  const a = ac();
  const t = a.currentTime + at;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur, at = 0, gain = 0.15, freq = 2500, q = 1) {
  const a = ac();
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(a.destination);
  src.start(a.currentTime + at);
}

/** Filtered noise sweep (camera moves, throws). */
function sweep(dur, from, to, gain) {
  const a = ac();
  const t = a.currentTime;
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.sin((i / len) * Math.PI);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 1.2;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(a.destination);
  src.start(t);
}

const SOUNDS = {
  dice: () => { for (let i = 0; i < 6; i++) noise(0.05, i * 0.11, 0.18); },
  // Dice rattling in cupped hands
  rattle: () => { for (let i = 0; i < 14; i++) noise(0.025, 0.22 + i * 0.058 + Math.random() * 0.02, 0.08 + Math.random() * 0.05, 3200 + Math.random() * 1500, 3); },
  // One die hitting the felt/board; strength 0..1
  clack: (s = 0.5) => { noise(0.03 + s * 0.03, 0, 0.06 + s * 0.22, 1800 + Math.random() * 1600, 2.5); tone(900 + Math.random() * 500, 0.03, { type: 'triangle', gain: 0.02 * s }); },
  whoosh: () => sweep(0.35, 600, 2400, 0.12),
  swoosh: () => sweep(0.9, 300, 1100, 0.05),
  tick: (s = 0.5) => tone(1400 + s * 500, 0.025, { type: 'square', gain: 0.012 + s * 0.02 }),
  coin: () => { tone(988, 0.08, { type: 'square', gain: 0.05 }); tone(1319, 0.25, { type: 'square', gain: 0.05, at: 0.08 }); },
  pay: () => { tone(520, 0.12, { type: 'triangle', at: 0 }); tone(390, 0.2, { type: 'triangle', at: 0.1 }); },
  turn: () => { tone(660, 0.12, { at: 0 }); tone(880, 0.12, { at: 0.12 }); tone(1100, 0.25, { at: 0.24 }); },
  card: () => tone(300, 0.35, { type: 'sawtooth', gain: 0.04, slide: 2.5 }),
  jail: () => { tone(220, 0.25, { type: 'square', gain: 0.06 }); tone(165, 0.4, { type: 'square', gain: 0.06, at: 0.25 }); },
  build: () => { tone(400, 0.06, { type: 'square', gain: 0.05 }); tone(600, 0.06, { type: 'square', gain: 0.05, at: 0.08 }); },
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, { type: 'triangle', at: i * 0.15, gain: 0.1 })),
  click: () => tone(800, 0.04, { gain: 0.04 }),
};

export function play(name, arg) {
  if (!enabled) return;
  try { SOUNDS[name] && SOUNDS[name](arg); } catch { /* audio not ready */ }
}
export function setEnabled(on) { enabled = on; }
export function unlockAudio() { try { ac(); } catch { /* ignore */ } }
