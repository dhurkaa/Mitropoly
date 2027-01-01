/**
 * Every sound in the game, synthesized in code (no audio files).
 *
 *   play(name, { at, gain, delay, ...params })  – a one-shot effect; `at` places it in 3D
 *   say(text, { getPos, pitch })                – gibberish character voice on the voice-over channel
 *   startFire(pos)                              – looping fireplace roar + random crackles
 */
import * as A from './audio.js';

let enabled = true;
const warned = new Set();
/** Sounds never break the game, but say once in the console when one fails. */
function warn(name, err) {
  if (warned.has(name)) return;
  warned.add(name);
  console.warn(`[sfx] ${name} failed:`, err);
}
const rnd = (a, b) => a + Math.random() * (b - a);

// ---------------- noise buffers ----------------
let whiteBuf = null;
let brownBuf = null;
function white(c) {
  if (!whiteBuf) {
    whiteBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = whiteBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return whiteBuf;
}
function brown(c) {
  if (!brownBuf) {
    brownBuf = c.createBuffer(1, c.sampleRate * 4, c.sampleRate);
    const d = brownBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last * 3.5;
    }
  }
  return brownBuf;
}

// ---------------- building blocks ----------------
/** Percussive envelope: fast attack, exponential decay. */
function env(c, dest, t, { attack = 0.002, dur, gain }) {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + dur);
  g.connect(dest);
  return g;
}

export function tone(c, dest, t, { f, f2, type = 'sine', dur = 0.1, gain = 0.2, attack = 0.002 }) {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + attack + dur);
  o.connect(env(c, dest, t, { attack, dur, gain }));
  o.start(t);
  o.stop(t + attack + dur + 0.03);
  return attack + dur;
}

function hiss(c, dest, t, { dur = 0.05, gain = 0.2, type = 'bandpass', f = 2000, f2, q = 1, attack = 0.001 }) {
  const s = c.createBufferSource();
  s.buffer = white(c);
  s.loop = true;
  const fl = c.createBiquadFilter();
  fl.type = type;
  fl.frequency.setValueAtTime(f, t);
  fl.Q.value = q;
  if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + attack + dur);
  s.connect(fl).connect(env(c, dest, t, { attack, dur, gain }));
  s.start(t, Math.random() * 1.5);
  s.stop(t + attack + dur + 0.03);
  return attack + dur;
}

/** Wood creak: a stick-slip sawtooth with a wandering pitch and a stuttering amplitude. */
function creak(c, dest, t, { dur = 0.35, gain = 0.1, f = rnd(130, 230) }) {
  const o = c.createOscillator();
  o.type = 'sawtooth';
  const pitch = new Float32Array(24);
  let v = f;
  for (let i = 0; i < pitch.length; i++) { v *= 0.97 + Math.random() * 0.07; pitch[i] = v; }
  o.frequency.setValueCurveAtTime(pitch, t, dur);
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = rnd(900, 1500);
  bp.Q.value = 5;
  const g = c.createGain();
  g.gain.value = 0;
  const amp = new Float32Array(32);
  for (let i = 0; i < amp.length; i++) amp[i] = gain * (0.3 + Math.random() * 0.7) * Math.sin((Math.PI * i) / (amp.length - 1));
  g.gain.setValueCurveAtTime(amp, t, dur);
  o.connect(bp).connect(g).connect(dest);
  o.start(t);
  o.stop(t + dur + 0.02);
  return dur;
}

// ---------------- the sounds ----------------
// Each takes (context, destination, start time, params) and returns its length in seconds.
const SOUNDS = {
  /** One foot contact. surface: 'wood' | 'rug'; run: louder and sharper. */
  step(c, d, t, o) {
    const v = (o.run ? 1.55 : 1) * rnd(0.8, 1.1);
    if (o.surface === 'rug') {
      hiss(c, d, t, { type: 'lowpass', f: 420, q: 0.7, attack: 0.012, dur: 0.09, gain: 0.2 * v });
      tone(c, d, t, { f: 75, f2: 50, dur: 0.07, gain: 0.1 * v });
      return 0.15;
    }
    tone(c, d, t, { f: rnd(85, 110), f2: 50, dur: 0.09, gain: 0.4 * v }); // thump
    hiss(c, d, t, { type: 'lowpass', f: 700, dur: 0.05, gain: 0.22 * v }); // sole on board
    hiss(c, d, t, { type: 'bandpass', f: rnd(250, 380), q: 8, dur: 0.06, gain: 0.16 * v }); // board resonance
    hiss(c, d, t + 0.004, { type: 'highpass', f: 3500, dur: 0.014, gain: (o.run ? 0.1 : 0.06) * v }); // click
    if (Math.random() < (o.run ? 0.04 : 0.08)) creak(c, d, t + 0.03, { gain: 0.05 * v, dur: rnd(0.2, 0.35) });
    return 0.45;
  },

  /** Landing after a jump. air: seconds in the air. */
  land(c, d, t, o) {
    const v = Math.min(1.5, 0.75 + (o.air || 0.4));
    if (o.surface === 'rug') {
      hiss(c, d, t, { type: 'lowpass', f: 350, attack: 0.008, dur: 0.14, gain: 0.32 * v });
      tone(c, d, t, { f: 62, f2: 40, dur: 0.12, gain: 0.3 * v });
      return 0.3;
    }
    tone(c, d, t, { f: 80, f2: 42, dur: 0.16, gain: 0.7 * v });
    hiss(c, d, t, { type: 'lowpass', f: 600, dur: 0.1, gain: 0.38 * v });
    hiss(c, d, t, { type: 'bandpass', f: 300, q: 6, dur: 0.08, gain: 0.22 * v });
    if (Math.random() < 0.3) creak(c, d, t + 0.06, { gain: 0.06, dur: 0.3 });
    return 0.6;
  },

  /** A wooden chair taking (or losing) someone's weight. up: standing up. */
  chair(c, d, t, o) {
    tone(c, d, t, { f: 160, f2: 110, dur: 0.07, gain: 0.25 });
    hiss(c, d, t, { type: 'bandpass', f: 420, q: 5, dur: 0.06, gain: 0.2 });
    creak(c, d, t + 0.05, { dur: rnd(0.3, 0.5), gain: 0.12, f: o.up ? rnd(190, 260) : rnd(130, 180) });
    if (o.up) hiss(c, d, t + 0.02, { type: 'bandpass', f: 700, f2: 450, q: 3, attack: 0.03, dur: 0.22, gain: 0.1 }); // scrape back
    else creak(c, d, t + 0.4, { dur: 0.2, gain: 0.06 }); // settle
    return 0.8;
  },

  /** Dice knocking together in a cupped hand. */
  diceRattle(c, d, t) {
    for (let i = 0; i < 3; i++) {
      const tt = t + rnd(0, 0.07);
      tone(c, d, tt, { f: rnd(1800, 3200), dur: 0.02, gain: 0.06 });
      hiss(c, d, tt, { type: 'highpass', f: 3000, dur: 0.012, gain: 0.07 });
    }
    return 0.15;
  },

  /** A die hitting the board. strength 0..1 (bounces get weaker). */
  diceHit(c, d, t, o) {
    const s = o.strength ?? 1;
    tone(c, d, t, { type: 'triangle', f: rnd(650, 900), f2: rnd(480, 600), dur: 0.05, gain: 0.22 * s });
    hiss(c, d, t, { type: 'bandpass', f: rnd(2200, 3200), q: 1.5, dur: 0.025, gain: 0.28 * s });
    tone(c, d, t, { f: 170, f2: 120, dur: 0.06, gain: 0.16 * s }); // board thunk
    return 0.2;
  },

  /** A token hopping onto a space. big: a long jump (e.g. to Jail). */
  tokenTap(c, d, t, o) {
    tone(c, d, t, { type: 'triangle', f: rnd(1100, 1500) * (o.big ? 0.6 : 1), dur: 0.03, gain: o.big ? 0.14 : 0.07 });
    hiss(c, d, t, { type: 'highpass', f: 2500, dur: 0.01, gain: 0.05 });
    if (o.big) tone(c, d, t, { f: 200, f2: 130, dur: 0.08, gain: 0.2 });
    return 0.15;
  },

  /** Clay poker chips clacking. count: how many. */
  chips(c, d, t, o) {
    const n = Math.max(1, Math.min(12, o.count || 3));
    let tt = t;
    for (let i = 0; i < n; i++) {
      const f = rnd(3000, 4600);
      tone(c, d, tt, { f, dur: 0.035, gain: 0.06 });
      tone(c, d, tt, { f: f * 2.3, dur: 0.02, gain: 0.025 });
      hiss(c, d, tt, { type: 'highpass', f: 5000, dur: 0.008, gain: 0.05 });
      tt += rnd(0.03, 0.055);
    }
    return tt - t + 0.1;
  },

  /** A card sliding across felt and landing. */
  deal(c, d, t) {
    hiss(c, d, t, { type: 'bandpass', f: 1500, f2: 4500, q: 1.1, attack: 0.025, dur: 0.09, gain: 0.16 });
    hiss(c, d, t + 0.11, { type: 'highpass', f: 2500, dur: 0.012, gain: 0.07 });
    tone(c, d, t + 0.11, { f: 260, dur: 0.03, gain: 0.04 });
    return 0.2;
  },

  /** Two knuckle taps on the table (a poker check). */
  knock(c, d, t) {
    [0, 0.13].forEach((k) => {
      tone(c, d, t + k, { f: 190, f2: 130, dur: 0.06, gain: 0.3 });
      hiss(c, d, t + k, { type: 'lowpass', f: 900, dur: 0.03, gain: 0.2 });
    });
    return 0.3;
  },

  /** Air past the dice as they leave the hand. */
  whoosh(c, d, t) { return hiss(c, d, t, { type: 'bandpass', f: 600, f2: 2400, q: 1.2, attack: 0.12, dur: 0.23, gain: 0.12 }); },
  /** The dice camera swinging over the board. */
  swoosh(c, d, t) { return hiss(c, d, t, { type: 'bandpass', f: 300, f2: 1100, q: 1.2, attack: 0.4, dur: 0.5, gain: 0.05 }); },

  // ---- drinks ----
  /** A swallow: a throat thump, a short gurgle and the liquid's "glk". Two of them per sip. */
  gulp(c, d, t) {
    [0, 0.42].forEach((k, i) => {
      const tt = t + k + rnd(-0.02, 0.02);
      tone(c, d, tt, { f: rnd(150, 190), f2: 70, dur: 0.11, gain: 0.32 - i * 0.06 });
      tone(c, d, tt + 0.02, { type: 'triangle', f: rnd(420, 520), f2: rnd(220, 280), dur: 0.07, gain: 0.08 });
      hiss(c, d, tt + 0.01, { type: 'bandpass', f: 600, f2: 300, q: 4, dur: 0.09, gain: 0.08 });
    });
    return 0.75;
  },
  /** Glass set down on a hard surface. */
  clink(c, d, t, o) {
    const s = o.strength ?? 1;
    const f = rnd(2300, 3100);
    tone(c, d, t, { f, dur: 0.35, gain: 0.07 * s });
    tone(c, d, t, { f: f * 2.71, dur: 0.18, gain: 0.03 * s });
    tone(c, d, t, { f: 420, f2: 300, dur: 0.05, gain: 0.08 * s });
    return 0.4;
  },
  /** The bartender pouring: a bubbly stream. */
  pour(c, d, t) {
    hiss(c, d, t, { type: 'bandpass', f: 900, q: 2, attack: 0.08, dur: 0.75, gain: 0.07 });
    for (let i = 0; i < 9; i++) tone(c, d, t + 0.05 + i * rnd(0.05, 0.09), { type: 'sine', f: rnd(500, 1100), f2: rnd(900, 1500), dur: 0.035, gain: 0.025 });
    return 0.9;
  },
  /** A glass thrown away: a whoosh, then it breaks on the floor. */
  shatter(c, d, t) {
    hiss(c, d, t, { type: 'highpass', f: 2500, attack: 0.002, dur: 0.25, gain: 0.16 });
    for (let i = 0; i < 7; i++) tone(c, d, t + rnd(0, 0.18), { f: rnd(2500, 6000), dur: rnd(0.05, 0.2), gain: rnd(0.02, 0.05) });
    tone(c, d, t, { f: 300, f2: 150, dur: 0.05, gain: 0.08 });
    return 0.5;
  },

  // ---- chalkboard ----
  /** Chalk scratching out a row of numbers. */
  chalk(c, d, t, o) {
    const n = o.strokes || 7;
    let tt = t;
    for (let i = 0; i < n; i++) {
      const dur = rnd(0.04, 0.11);
      hiss(c, d, tt, { type: 'bandpass', f: rnd(2600, 4200), q: 3, attack: 0.006, dur, gain: 0.05 });
      if (Math.random() < 0.15) tone(c, d, tt, { type: 'sawtooth', f: rnd(1700, 2300), dur: 0.05, gain: 0.006 }); // the odd squeak
      tt += dur + rnd(0.02, 0.07);
    }
    return tt - t + 0.05;
  },
  /** Felt eraser wiping a row. */
  eraser(c, d, t) { return hiss(c, d, t, { type: 'lowpass', f: 1200, f2: 700, attack: 0.05, dur: 0.3, gain: 0.08 }); },

  // ---- darts ----
  /** A dart sinking into the board (sisal: dull) or the wall (wood: harder). */
  thunk(c, d, t, o) {
    const wall = o.surface === 'wall';
    tone(c, d, t, { f: wall ? 420 : 240, f2: wall ? 180 : 110, dur: 0.07, gain: 0.35 });
    hiss(c, d, t, { type: 'bandpass', f: wall ? 2600 : 1400, q: 1.5, dur: 0.03, gain: 0.25 });
    tone(c, d, t + 0.005, { type: 'triangle', f: rnd(1700, 2100), dur: 0.12, gain: 0.03 }); // the flight shivering
    return 0.2;
  },
  /** A dart clattering on the floorboards. */
  clatter(c, d, t) {
    [0, 0.09, 0.15].forEach((k, i) => { tone(c, d, t + k, { f: rnd(900, 1400), dur: 0.04, gain: 0.08 / (i + 1) }); hiss(c, d, t + k, { type: 'highpass', f: 3000, dur: 0.02, gain: 0.08 / (i + 1) }); });
    return 0.3;
  },
  /** Darts being worked out of the board. */
  pull(c, d, t) {
    [0, 0.25, 0.5].forEach((k) => hiss(c, d, t + k + rnd(0, 0.05), { type: 'bandpass', f: 1800, f2: 900, q: 2, attack: 0.02, dur: 0.12, gain: 0.07 }));
    return 0.7;
  },
  /** A small crowd cheering (180, a bull, a win). */
  cheer(c, d, t, o) {
    const big = o.big ? 1.4 : 1;
    hiss(c, d, t, { type: 'bandpass', f: 900, f2: 1300, q: 0.7, attack: 0.15, dur: 1.4 * big, gain: 0.1 });
    for (let i = 0; i < 10; i++) tone(c, d, t + rnd(0, 0.6), { type: 'sawtooth', f: rnd(260, 520), f2: rnd(400, 700), attack: 0.05, dur: rnd(0.25, 0.6), gain: 0.012 });
    for (let i = 0; i < 14; i++) hiss(c, d, t + 0.4 + rnd(0, 1.1 * big), { type: 'bandpass', f: rnd(1500, 2500), q: 2, dur: 0.02, gain: 0.05 }); // claps
    return 1.7 * big;
  },
  /** "Ohhh": a disappointed groan (a bust). */
  groan(c, d, t) {
    for (let i = 0; i < 5; i++) {
      const f = rnd(140, 220);
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * 1.15, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.8, t + 1);
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 600; bp.Q.value = 2;
      o.connect(bp).connect(env(c, d, t + rnd(0, 0.1), { attack: 0.15, dur: 0.9, gain: 0.04 }));
      o.start(t); o.stop(t + 1.2);
    }
    return 1.2;
  },

  // ---- okey ----
  /** Tile on tile. */
  clack(c, d, t, o) {
    const n = o.count || 1;
    let tt = t;
    for (let i = 0; i < n; i++) {
      const f = rnd(1800, 2600);
      tone(c, d, tt, { f, dur: 0.03, gain: 0.09 });
      tone(c, d, tt, { f: f * 1.7, dur: 0.015, gain: 0.04 });
      hiss(c, d, tt, { type: 'highpass', f: 4000, dur: 0.01, gain: 0.05 });
      tt += rnd(0.04, 0.09);
    }
    return tt - t + 0.05;
  },
  /** All the tiles being mixed on the table. */
  shuffle(c, d, t) {
    hiss(c, d, t, { type: 'bandpass', f: 2200, q: 0.8, attack: 0.1, dur: 1.4, gain: 0.05 });
    for (let i = 0; i < 40; i++) {
      const f = rnd(1500, 3000);
      tone(c, d, t + rnd(0, 1.5), { f, dur: 0.02, gain: rnd(0.02, 0.06) });
    }
    return 1.6;
  },

  // ---- pool ----
  /** The tip on the cue ball: a dull tock, harder with a strong shot. */
  poolTip(c, d, t, o) {
    const k = 0.25 + (o.strength ?? 0.5) * 0.75;
    tone(c, d, t, { f: 520, f2: 260, type: 'triangle', dur: 0.045, gain: 0.3 * k });
    hiss(c, d, t, { type: 'bandpass', f: 1500 + 1500 * k, q: 1.2, dur: 0.018, gain: 0.3 * k });
    return 0.1;
  },
  /** Two balls: a bright, short click. */
  poolClick(c, d, t, o) {
    const k = Math.max(0.03, o.strength ?? 0.4);
    const f = rnd(2350, 2750);
    tone(c, d, t, { f, dur: 0.022 + k * 0.03, gain: 0.05 + 0.3 * k, attack: 0.0006 });
    tone(c, d, t, { f: f * 2.71, dur: 0.012, gain: 0.02 + 0.12 * k, attack: 0.0006 });
    hiss(c, d, t, { type: 'highpass', f: 5200, dur: 0.006, gain: 0.03 + 0.14 * k });
    return 0.1;
  },
  /** Into a cushion. */
  poolRail(c, d, t, o) {
    const k = Math.max(0.05, o.strength ?? 0.4);
    tone(c, d, t, { f: 150, f2: 82, dur: 0.09, gain: 0.34 * k });
    hiss(c, d, t, { type: 'lowpass', f: 620, dur: 0.05, gain: 0.3 * k });
    return 0.15;
  },
  /** Against the back of a pocket, down into the leather, and away along the return. */
  poolPocket(c, d, t, o) {
    const k = 0.45 + (o.strength ?? 0.4) * 0.55;
    tone(c, d, t + 0.03, { f: 210, f2: 95, dur: 0.11, gain: 0.36 * k });
    hiss(c, d, t + 0.03, { type: 'lowpass', f: 900, dur: 0.08, gain: 0.26 * k });
    tone(c, d, t + 0.16, { f: rnd(700, 900), dur: 0.03, gain: 0.1 * k });
    hiss(c, d, t + 0.26, { type: 'bandpass', f: 420, f2: 300, q: 2.5, attack: 0.1, dur: 0.75, gain: 0.07 });
    return 1.2;
  },
  /** A whole set of balls rolling home. */
  poolReturn(c, d, t) {
    hiss(c, d, t, { type: 'bandpass', f: 380, f2: 520, q: 1.6, attack: 0.15, dur: 0.9, gain: 0.1 });
    for (let i = 0; i < 9; i++) tone(c, d, t + rnd(0.1, 1), { f: rnd(1600, 2400), dur: 0.02, gain: rnd(0.02, 0.05) });
    return 1.2;
  },
  /** Chalk on the tip: three squeaky twists. */
  poolChalk(c, d, t) {
    [0, 0.2, 0.4].forEach((k) => hiss(c, d, t + k, { type: 'bandpass', f: 2600, f2: 3400, q: 3, attack: 0.03, dur: 0.1, gain: 0.07 }));
    return 0.6;
  },

  // ---- cigarettes ----
  /** Lighter: flint click, then the gas catching. */
  lighter(c, d, t) {
    tone(c, d, t, { type: 'square', f: 2400, dur: 0.01, gain: 0.08 });
    hiss(c, d, t, { type: 'highpass', f: 5000, dur: 0.015, gain: 0.2 });
    hiss(c, d, t + 0.06, { type: 'bandpass', f: 900, q: 0.8, attack: 0.04, dur: 0.6, gain: 0.07 });
    return 0.7;
  },
  /** A drag: the tip crackles and the smoke is breathed in, then out. */
  puff(c, d, t) {
    for (let i = 0; i < 8; i++) hiss(c, d, t + rnd(0, 0.5), { type: 'highpass', f: 4500, dur: 0.008, gain: 0.04 });
    hiss(c, d, t, { type: 'bandpass', f: 1200, q: 0.6, attack: 0.2, dur: 0.45, gain: 0.025 });
    hiss(c, d, t + 0.9, { type: 'lowpass', f: 900, f2: 500, attack: 0.08, dur: 0.7, gain: 0.05 }); // exhale
    return 1.6;
  },
  /** The cigarette machine dropping a pack. */
  machine(c, d, t) {
    tone(c, d, t, { type: 'square', f: 120, f2: 70, dur: 0.12, gain: 0.08 });
    hiss(c, d, t, { type: 'lowpass', f: 800, dur: 0.1, gain: 0.15 });
    tone(c, d, t + 0.35, { f: 300, f2: 150, dur: 0.06, gain: 0.15 });
    hiss(c, d, t + 0.35, { type: 'bandpass', f: 1500, dur: 0.04, gain: 0.1 });
    return 0.5;
  },
  /** Something handed over. */
  handover(c, d, t) { return hiss(c, d, t, { type: 'bandpass', f: 2500, q: 1, attack: 0.03, dur: 0.12, gain: 0.05 }); },

  // ---- cigarette butts ----
  /** An empty pack crumpled in the fist. */
  crunch(c, d, t) {
    for (let i = 0; i < 14; i++) hiss(c, d, t + rnd(0, 0.35), { type: 'bandpass', f: rnd(2500, 6000), q: 1.5, dur: rnd(0.01, 0.04), gain: rnd(0.04, 0.1) });
    return 0.45;
  },
  /** "Tsk": tongue click as the butt is flicked. */
  tsk(c, d, t) {
    hiss(c, d, t, { type: 'highpass', f: 3500, dur: 0.02, gain: 0.25 });
    tone(c, d, t, { f: 1800, f2: 900, dur: 0.02, gain: 0.08 });
    return 0.06;
  },
  /** Grinding it out in an ashtray. */
  grind(c, d, t) {
    for (let i = 0; i < 3; i++) hiss(c, d, t + i * 0.12, { type: 'bandpass', f: 1400, f2: 800, q: 2, attack: 0.02, dur: 0.09, gain: 0.07 });
    return 0.4;
  },
  /** A butt landing on something hard. */
  tap(c, d, t) { tone(c, d, t, { f: rnd(1500, 2200), dur: 0.02, gain: 0.05 }); return hiss(c, d, t, { type: 'highpass', f: 3000, dur: 0.01, gain: 0.05 }); },
  /** Cartoon bonk on the head. */
  bonk(c, d, t) {
    tone(c, d, t, { type: 'triangle', f: 700, f2: 260, dur: 0.18, gain: 0.25 });
    tone(c, d, t + 0.02, { type: 'sine', f: 1500, f2: 1200, dur: 0.12, gain: 0.05 });
    return 0.25;
  },
  /** Splash into a drink, then the fizz as the ember goes out. */
  splash(c, d, t) {
    hiss(c, d, t, { type: 'bandpass', f: 1200, q: 0.8, attack: 0.005, dur: 0.18, gain: 0.2 });
    for (let i = 0; i < 6; i++) tone(c, d, t + rnd(0, 0.15), { f: rnd(600, 1400), f2: rnd(1400, 2400), dur: 0.03, gain: 0.04 });
    hiss(c, d, t + 0.18, { type: 'highpass', f: 4500, attack: 0.02, dur: 0.6, gain: 0.08 }); // pssst
    return 0.85;
  },
  /** The smoke alarm's chirp. */
  chirp(c, d, t) {
    [0, 0.35, 0.7].forEach((k) => tone(c, d, t + k, { type: 'square', f: 3150, dur: 0.12, gain: 0.05 }));
    return 0.9;
  },
  /** A cough (deeper or higher with pitch). */
  cough(c, d, t, o) {
    const p = o.pitch || 1;
    [0, 0.28].forEach((k, i) => {
      hiss(c, d, t + k, { type: 'bandpass', f: 600 * p, f2: 350 * p, q: 1.2, attack: 0.01, dur: 0.16, gain: 0.18 - i * 0.05 });
      tone(c, d, t + k, { type: 'sawtooth', f: 140 * p, f2: 90 * p, dur: 0.1, gain: 0.03 });
    });
    return 0.5;
  },
  /** The fire flaring up. */
  flare(c, d, t) {
    hiss(c, d, t, { type: 'lowpass', f: 400, f2: 1800, attack: 0.1, dur: 0.6, gain: 0.2 });
    for (let i = 0; i < 10; i++) tone(c, d, t + 0.1 + rnd(0, 0.5), { f: rnd(2500, 5000), dur: 0.01, gain: 0.04 });
    return 0.8;
  },

  // ---- the Liar's Table and the Back Room ----
  heartbeat(c, d, t) { tone(c, d, t, { f: 62, f2: 42, dur: 0.13, gain: 0.55 }); tone(c, d, t + 0.2, { f: 54, f2: 38, dur: 0.16, gain: 0.4 }); return 0.4; },
  gunCock(c, d, t) { [0, 0.13].forEach((k, i) => { hiss(c, d, t + k, { type: 'highpass', f: 2600, dur: 0.02, gain: 0.16 }); tone(c, d, t + k, { type: 'square', f: i ? 520 : 380, dur: 0.02, gain: 0.05 }); }); return 0.2; },
  gunClick(c, d, t) { hiss(c, d, t, { type: 'highpass', f: 3200, dur: 0.018, gain: 0.3 }); tone(c, d, t, { type: 'square', f: 900, f2: 500, dur: 0.02, gain: 0.08 }); return 0.05; },
  /** A cork and a party popper, not a gunshot. */
  bang(c, d, t) { tone(c, d, t, { f: 420, f2: 70, dur: 0.12, gain: 0.5 }); hiss(c, d, t, { type: 'lowpass', f: 3000, f2: 500, dur: 0.16, gain: 0.4 }); for (let i = 0; i < 9; i++) tone(c, d, t + 0.1 + i * 0.05 + Math.random() * 0.03, { type: 'triangle', f: 1200 + Math.random() * 1500, dur: 0.05, gain: 0.03 }); return 0.7; },
  thud(c, d, t) { tone(c, d, t + 0.45, { f: 95, f2: 45, dur: 0.2, gain: 0.5 }); hiss(c, d, t + 0.45, { type: 'lowpass', f: 500, dur: 0.12, gain: 0.25 }); return 0.8; },
  howl(c, d, t) { tone(c, d, t, { type: 'triangle', f: 330, f2: 620, attack: 0.25, dur: 0.6, gain: 0.07 }); return tone(c, d, t + 0.75, { type: 'triangle', f: 620, f2: 360, attack: 0.08, dur: 1.5, gain: 0.07 }) + 0.75; },
  rooster(c, d, t) { [[700, 0.12], [940, 0.12], [1180, 0.3], [820, 0.45]].reduce((k, [f, dur]) => { tone(c, d, t + k, { type: 'sawtooth', f, f2: f * 0.94, dur, gain: 0.03 }); return k + dur + 0.03; }, 0); return 1.2; },
  paper(c, d, t) { hiss(c, d, t, { type: 'bandpass', f: 3200, f2: 1800, q: 0.7, attack: 0.03, dur: 0.12, gain: 0.12 }); hiss(c, d, t + 0.13, { type: 'highpass', f: 2600, attack: 0.02, dur: 0.08, gain: 0.08 }); return 0.3; },

  // ---- the club ----
  fanfare(c, d, t) { [[0, 392], [0.14, 392], [0.28, 392], [0.42, 523], [0.72, 466], [0.9, 523], [1.05, 659]].forEach(([k, f], i) => [1, 1.5].forEach((m) => tone(c, d, t + k, { type: 'sawtooth', f: f * m, attack: 0.02, dur: i === 6 ? 0.9 : i === 3 ? 0.3 : 0.14, gain: 0.03 }))); return 2; },
  purr(c, d, t) { for (let i = 0; i < 22; i++) hiss(c, d, t + i * 0.042, { type: 'lowpass', f: 190 + Math.sin(i * 0.3) * 50, dur: 0.03, gain: 0.3 }); return 0.95; },
  meow(c, d, t) { tone(c, d, t, { type: 'sawtooth', f: 520, f2: 820, attack: 0.06, dur: 0.2, gain: 0.03 }); return tone(c, d, t + 0.17, { type: 'sawtooth', f: 820, f2: 430, attack: 0.03, dur: 0.38, gain: 0.03 }) + 0.17; },
  bell(c, d, t) { [0, 0.28, 0.56].forEach((k) => [880, 2217, 3520].forEach((f, i) => tone(c, d, t + k, { f, dur: 0.9 / (i + 1), gain: 0.12 / (i + 1) }))); return 1.5; },
  siren(c, d, t) { for (let i = 0; i < 2; i++) { tone(c, d, t + i * 0.85, { type: 'triangle', f: 640, f2: 960, attack: 0.05, dur: 0.44, gain: 0.09 }); tone(c, d, t + i * 0.85 + 0.42, { type: 'triangle', f: 960, f2: 640, attack: 0.05, dur: 0.44, gain: 0.09 }); } return 1.8; },
  whistle(c, d, t) { [[0, 1320, 1480], [0.22, 1480, 1320], [0.44, 1175, 1760], [0.9, 1568, 1320]].forEach(([k, f, f2]) => tone(c, d, t + k, { f, f2, attack: 0.03, dur: 0.24, gain: 0.05 })); return 1.3; },
  cuffs(c, d, t) { [0, 0.07, 0.14, 0.34, 0.41].forEach((k) => { hiss(c, d, t + k, { type: 'highpass', f: 3600, dur: 0.02, gain: 0.2 }); tone(c, d, t + k, { type: 'square', f: 2100, f2: 1500, dur: 0.02, gain: 0.04 }); }); return 0.5; },
  chain(c, d, t) { [0, 0.05, 0.11, 0.15].forEach((k) => tone(c, d, t + k, { type: 'square', f: rnd(2200, 3600), dur: 0.025, gain: 0.018 })); return hiss(c, d, t, { type: 'bandpass', f: 380, q: 1, attack: 0.05, dur: 0.25, gain: 0.08 }); },
  shutter(c, d, t) { hiss(c, d, t, { type: 'highpass', f: 2200, dur: 0.03, gain: 0.35 }); return hiss(c, d, t + 0.09, { type: 'highpass', f: 1500, dur: 0.05, gain: 0.25 }); },
  snore(c, d, t) { hiss(c, d, t, { type: 'bandpass', f: 180, f2: 260, q: 2.5, attack: 0.35, dur: 1, gain: 0.35 }); return hiss(c, d, t + 1.35, { type: 'bandpass', f: 950, f2: 520, q: 1.5, attack: 0.2, dur: 0.9, gain: 0.07 }) + 1.35; },
  hiccup(c, d, t) { tone(c, d, t, { type: 'triangle', f: 290, f2: 660, attack: 0.01, dur: 0.07, gain: 0.16 }); hiss(c, d, t, { type: 'bandpass', f: 1300, q: 2, dur: 0.05, gain: 0.12 }); return 0.1; },
  gasp(c, d, t) { return hiss(c, d, t, { type: 'bandpass', f: 700, f2: 1900, q: 1.4, attack: 0.12, dur: 0.22, gain: 0.2 }); },
  sigh(c, d, t) { return hiss(c, d, t, { type: 'bandpass', f: 900, f2: 380, q: 0.8, attack: 0.15, dur: 0.8, gain: 0.16 }); },
  powerDown(c, d, t) { tone(c, d, t, { f: 90, f2: 45, dur: 0.16, gain: 0.5 }); hiss(c, d, t, { type: 'lowpass', f: 700, dur: 0.1, gain: 0.3 }); return tone(c, d, t + 0.06, { type: 'sawtooth', f: 220, f2: 36, dur: 0.9, gain: 0.05 }) + 0.06; },
  powerUp(c, d, t) { tone(c, d, t, { type: 'sawtooth', f: 50, f2: 118, attack: 0.2, dur: 0.7, gain: 0.06 }); tone(c, d, t + 0.6, { type: 'square', f: 1200, dur: 0.02, gain: 0.08 }); return 0.8; },
  levelUp(c, d, t) { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(c, d, t + i * 0.09, { type: 'triangle', f, dur: i === 4 ? 0.6 : 0.16, gain: 0.1 })); return 1; },
  peg(c, d, t) { hiss(c, d, t, { type: 'bandpass', f: 2400, q: 2, dur: 0.02, gain: 0.3 }); tone(c, d, t, { type: 'triangle', f: 1100, f2: 700, dur: 0.03, gain: 0.1 }); return 0.05; },

  // ---- interface cues ----
  /** The rebuy button lights up again. */
  ready(c, d, t) { [784, 1175].forEach((f, i) => tone(c, d, t + i * 0.1, { type: 'triangle', f, dur: 0.25, gain: 0.08 })); return 0.4; },
  coin(c, d, t) { tone(c, d, t, { type: 'square', f: 988, dur: 0.08, gain: 0.05 }); return tone(c, d, t + 0.08, { type: 'square', f: 1319, dur: 0.25, gain: 0.05 }) + 0.08; },
  pay(c, d, t) { tone(c, d, t, { type: 'triangle', f: 520, dur: 0.12, gain: 0.12 }); return tone(c, d, t + 0.1, { type: 'triangle', f: 390, dur: 0.2, gain: 0.12 }) + 0.1; },
  turn(c, d, t) { [660, 880, 1100].forEach((f, i) => tone(c, d, t + i * 0.12, { f, dur: i === 2 ? 0.25 : 0.12, gain: 0.12 })); return 0.5; },
  card(c, d, t) { return tone(c, d, t, { type: 'sawtooth', f: 300, f2: 750, dur: 0.35, gain: 0.04 }); },
  jail(c, d, t) { tone(c, d, t, { type: 'square', f: 220, dur: 0.25, gain: 0.06 }); return tone(c, d, t + 0.25, { type: 'square', f: 165, dur: 0.4, gain: 0.06 }) + 0.25; },
  build(c, d, t) { tone(c, d, t, { type: 'square', f: 400, dur: 0.06, gain: 0.05 }); return tone(c, d, t + 0.08, { type: 'square', f: 600, dur: 0.06, gain: 0.05 }) + 0.08; },
  win(c, d, t) { [523, 659, 784, 1047].forEach((f, i) => tone(c, d, t + i * 0.15, { type: 'triangle', f, dur: 0.3, gain: 0.1 })); return 0.8; },
  click(c, d, t) { return tone(c, d, t, { f: 800, dur: 0.04, gain: 0.04 }); },
};

/**
 * Play a sound effect. With `at` ({x,y,z}) it comes from that point in the room;
 * without it, it plays straight to the ears (interface cues). Returns its length in seconds.
 */
export function play(name, opts = {}) {
  const fn = SOUNDS[name];
  if (!enabled || !fn || !A.running()) return 0;
  try {
    const c = A.context();
    const delay = opts.delay || 0;
    const t = c.currentTime + 0.005 + delay;
    const p = opts.at ? A.panner(opts.at, opts) : null;
    const out = c.createGain();
    out.gain.value = opts.gain ?? 1;
    out.connect(p || A.bus('sfx'));
    const dur = fn(c, out, t, opts) || 1;
    setTimeout(() => { out.disconnect(); if (p) p.disconnect(); }, (dur + delay) * 1000 + 400);
    return dur;
  } catch (err) { warn(name, err); return 0; }
}

// ---------------- voice-over: gibberish character voices ----------------
// A sawtooth "vocal cord" through two formant filters; each syllable of the text picks
// the formants of its vowel, so "Mine!" and "Oh no!" sound different.
const VOWELS = { a: [800, 1200], e: [450, 2000], i: [320, 2500], o: [520, 900], u: [360, 850], y: [320, 2400] };

/**
 * Say a line in a character's voice. getPos() is polled each frame so the voice follows
 * the speaker's head. Returns the length in seconds (0 if audio isn't running).
 */
export function say(text, { getPos, pitch = 160, gain = 1 } = {}) {
  if (!enabled || !A.running()) return 0;
  try {
    const c = A.context();
    const syl = [];
    String(text).toLowerCase().split(/\s+/).filter(Boolean).forEach((word, wi) => {
      const groups = word.match(/[aeiouy]+/g) || ['a'];
      groups.forEach((g, gi) => syl.push({ v: g[0], gap: gi === 0 && wi > 0, stress: gi === 0 }));
      if (/[!?]$/.test(word)) syl[syl.length - 1].mark = word.endsWith('?') ? 'q' : 'e';
    });
    if (!syl.length) return 0;

    const t0 = c.currentTime + 0.03;
    const p = A.panner(getPos ? getPos() : null, { channel: 'vo', ref: 1.6, rolloff: 1.1 });
    const out = c.createGain();
    out.gain.value = 0.45 * gain;
    out.connect(p);

    const src = c.createOscillator();
    src.type = 'sawtooth';
    src.frequency.setValueAtTime(pitch, t0);
    const vib = c.createOscillator();
    vib.frequency.value = 5.5;
    const vibAmt = c.createGain();
    vibAmt.gain.value = pitch * 0.02;
    vib.connect(vibAmt).connect(src.frequency);

    const amp = c.createGain();
    amp.gain.value = 0;
    const f1 = c.createBiquadFilter(); f1.type = 'bandpass'; f1.Q.value = 6;
    const f2 = c.createBiquadFilter(); f2.type = 'bandpass'; f2.Q.value = 8;
    const f2g = c.createGain(); f2g.gain.value = 0.6;
    const body = c.createBiquadFilter(); body.type = 'lowpass'; body.frequency.value = pitch * 3;
    const bodyg = c.createGain(); bodyg.gain.value = 0.25;
    src.connect(f1).connect(amp);
    src.connect(f2).connect(f2g).connect(amp);
    src.connect(body).connect(bodyg).connect(amp);
    amp.connect(out);

    let t = t0;
    syl.forEach((s) => {
      if (s.gap) t += 0.06;
      const dur = s.stress ? rnd(0.12, 0.17) : rnd(0.08, 0.12);
      const [F1, F2] = VOWELS[s.v] || VOWELS.a;
      const f0 = pitch * (s.stress ? 1.08 : 0.97) * rnd(0.94, 1.06) * (s.mark === 'e' ? 1.25 : 1);
      src.frequency.setTargetAtTime(f0, t, 0.02);
      if (s.mark === 'q') src.frequency.setTargetAtTime(f0 * 1.35, t + dur * 0.4, 0.04);
      f1.frequency.setTargetAtTime(F1, t, 0.015);
      f2.frequency.setTargetAtTime(F2, t, 0.015);
      amp.gain.setTargetAtTime(1, t, 0.012);
      amp.gain.setTargetAtTime(0, t + dur * 0.75, 0.025);
      hiss(c, out, t, { type: 'highpass', f: rnd(2500, 5000), dur: 0.02, gain: 0.12 }); // consonant
      t += dur;
    });
    const total = t - t0 + 0.15;
    src.start(t0); vib.start(t0);
    src.stop(t0 + total); vib.stop(t0 + total);
    if (getPos) A.track(p, getPos, total + 0.2);
    setTimeout(() => { out.disconnect(); p.disconnect(); }, total * 1000 + 500);
    return total;
  } catch (err) { warn('say', err); return 0; }
}

// ---------------- recorded clips ----------------
/**
 * Play a decoded recording (a player's poker voice line) from a moving point, on the
 * voice-over channel. Cut off after `max` seconds. Returns its length in seconds.
 */
export function playClip(buffer, { getPos, gain = 1, max = 4 } = {}) {
  if (!enabled || !A.running() || !buffer) return 0;
  try {
    const c = A.context();
    const p = A.panner(getPos ? getPos() : null, { channel: 'vo', ref: 1.6, rolloff: 1.1 });
    const out = c.createGain();
    out.gain.value = gain;
    out.connect(p);
    const src = c.createBufferSource();
    src.buffer = buffer;
    src.connect(out);
    const len = Math.min(max, buffer.duration);
    const t = c.currentTime + 0.02;
    src.start(t);
    out.gain.setValueAtTime(gain, t + Math.max(0, len - 0.05));
    out.gain.linearRampToValueAtTime(0, t + len);
    src.stop(t + len + 0.02);
    if (getPos) A.track(p, getPos, len + 0.2);
    setTimeout(() => { out.disconnect(); p.disconnect(); }, len * 1000 + 400);
    return len;
  } catch (err) { warn('clip', err); return 0; }
}

// ---------------- ambience ----------------
/** The fireplace: a low breathing roar, an airy hiss, and random crackles and pops. */
export function startFire(pos) {
  const st = { started: false, stopped: false, out: null, nodes: [] };
  const begin = (c) => {
    // Local to the lounge: full at 1 m, fading to silence at 6 m. On the sfx bus, so it follows that slider.
    const p = A.panner(pos, { ref: 1, max: 6, rolloff: 1, distance: 'linear', hold: true });
    st.out = c.createGain();
    st.out.connect(p);
    st.panner = p;
    const roar = c.createBufferSource();
    roar.buffer = brown(c);
    roar.loop = true;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 320;
    const rg = c.createGain(); rg.gain.value = 0.3;
    const lfo = c.createOscillator(); lfo.frequency.value = 0.23;
    const lfoAmt = c.createGain(); lfoAmt.gain.value = 0.1;
    lfo.connect(lfoAmt).connect(rg.gain);
    roar.connect(lp).connect(rg).connect(st.out);
    const air = c.createBufferSource();
    air.buffer = white(c);
    air.loop = true;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 0.6;
    const ag = c.createGain(); ag.gain.value = 0.018;
    air.connect(bp).connect(ag).connect(st.out);
    roar.start(); air.start(); lfo.start();
    st.nodes = [roar, air, lfo];
  };
  const tick = () => {
    if (st.stopped || !A.running()) return;
    const c = A.context();
    if (!st.started) { begin(c); st.started = true; }
    st.out.gain.setTargetAtTime(enabled ? 1 : 0, c.currentTime, 0.1);
    if (!enabled) return;
    const n = Math.random() < 0.7 ? 1 + Math.floor(Math.random() * 3) : 0;
    for (let i = 0; i < n; i++) {
      const tt = c.currentTime + 0.02 + Math.random() * 0.15;
      const big = Math.random() < 0.12;
      // Crackles at 40% of their old level.
      hiss(c, st.out, tt, { type: 'highpass', f: rnd(1200, 4000), q: 0.8, dur: big ? rnd(0.01, 0.03) : rnd(0.002, 0.012), gain: (big ? rnd(0.3, 0.5) : rnd(0.06, 0.25)) * 0.4 });
      if (big) tone(c, st.out, tt, { f: rnd(90, 140), f2: 60, dur: 0.05, gain: 0.14 * 0.4 });
    }
  };
  const timer = setInterval(() => { if (st.panner && st.panner.muffler) st.panner.muffler.set(pos, 0.1); tick(); }, 150);
  return {
    stop() {
      st.stopped = true;
      clearInterval(timer);
      st.nodes.forEach((n) => { try { n.stop(); } catch { /* already stopped */ } });
      if (st.out) st.out.disconnect();
      if (st.panner) st.panner.disconnect();
    },
  };
}

export function setEnabled(on) { enabled = on; }
export function unlockAudio() { A.unlock(); }
