/**
 * Shared audio system: one AudioContext for the whole game.
 *
 *   sources ─► [panner] ─► channel bus (sfx | vo | voice | music) ─► limiter ─► master ─► speakers
 *
 * The listener follows the local player's head every frame (update()), and sources can be
 * "tracked" so their panner keeps following a moving object (e.g. a voice-over at a head).
 */
let ctx = null;
let limiter = null;
let master = null;
const buses = {};
const tracked = new Set(); // { panner, getPos, until }
const VOLUME = { master: 0.9, sfx: 0.85, vo: 0.9, voice: 1, music: 0.5 };

export function context() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
    limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.knee.value = 10;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    master = ctx.createGain();
    master.gain.value = VOLUME.master;
    limiter.connect(master).connect(ctx.destination);
    ['sfx', 'vo', 'voice', 'music'].forEach((name) => {
      const g = ctx.createGain();
      g.gain.value = VOLUME[name];
      g.connect(limiter);
      buses[name] = g;
    });
  }
  return ctx;
}

/** The input node of a channel: 'sfx', 'vo' (voice-over) or 'voice' (voice chat). */
export function bus(name) { context(); return buses[name] || buses.sfx; }

export function running() { return Boolean(ctx && ctx.state === 'running'); }

/** Browsers only start audio after a user gesture. */
export function unlock() {
  try {
    const c = context();
    if (c.state === 'suspended') c.resume();
  } catch { /* no audio */ }
}
['pointerdown', 'touchend', 'click', 'keydown'].forEach((ev) => window.addEventListener(ev, unlock, { passive: true }));

/** The app went to the background (phones): stop the audio engine, and start it again on return. */
export function pause() { if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {}); }
export function resume() { if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); }

export function setVolume(channel, v) {
  VOLUME[channel] = v;
  if (!ctx) return; // applied when the context is created (after the first click)
  const node = channel === 'master' ? master : buses[channel];
  if (node) node.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
}
export function getVolume(channel) { return VOLUME[channel] ?? 1; }

/**
 * Walls between you and a sound: fn(from, to) → { gain, cutoff } (venueLayout.js hearing). Every
 * 3D sound goes through a filter that is only put in the way when there is a wall.
 */
let hearing = null;
export function setHearing(fn) { hearing = fn; }
const ears = () => lastPose && lastPose.pos;

/** A muffler for one source: set(pos) opens or closes it. Sits between the panner and the bus. */
export function muffler(out) {
  const c = context();
  const f = c.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 20000;
  f.Q.value = 0.4;
  const g = c.createGain();
  f.connect(g).connect(out);
  let last = null;
  return {
    input: f,
    set(pos, smooth = 0) {
      const to = ears();
      if (!hearing || !to || !pos) return;
      const h = hearing(pos, to);
      if (last && Math.abs(last.gain - h.gain) < 0.01 && Math.abs(last.cutoff - h.cutoff) < 60) return;
      last = h;
      if (smooth) { glide(f.frequency, h.cutoff, c.currentTime, smooth); glide(g.gain, h.gain, c.currentTime, smooth); } else { f.frequency.value = h.cutoff; g.gain.value = h.gain; }
    },
    disconnect() { f.disconnect(); g.disconnect(); },
  };
}

function setParam(param, v, t, smooth) {
  if (smooth) param.setTargetAtTime(v, t, smooth);
  else param.setValueAtTime(v, t);
}

export function setPosition(node, p, smooth = 0) {
  if (!ctx || !p) return;
  const t = ctx.currentTime;
  if (node.positionX) {
    if (smooth) {
      // Skip tiny moves; replace (don't stack) the previous glide.
      const last = node._lastPos;
      if (last && Math.abs(last.x - p.x) + Math.abs(last.y - p.y) + Math.abs(last.z - p.z) < 0.003) return;
      node._lastPos = { x: p.x, y: p.y, z: p.z };
      glide(node.positionX, p.x, t, smooth);
      glide(node.positionY, p.y, t, smooth);
      glide(node.positionZ, p.z, t, smooth);
    } else {
      setParam(node.positionX, p.x, t, 0);
      setParam(node.positionY, p.y, t, 0);
      setParam(node.positionZ, p.z, t, 0);
    }
  } else node.setPosition(p.x, p.y, p.z);
}

/**
 * A 3D panner placed at `pos`, routed to a channel. Equal-power panning by default: HRTF sounds
 * a bit more 3D but costs far more audio-thread time, and dozens of sound effects at once would
 * starve voice chat.
 * Inverse distance (default): full volume within `ref` metres, then fades with distance.
 * Linear distance: fades from full at `ref` to silent at `max` metres.
 */
export function panner(pos, { ref = 1.5, rolloff = 1.2, max = 40, channel = 'sfx', model = 'equalpower', distance = 'inverse', hold = false } = {}) {
  const c = context();
  const p = c.createPanner();
  p.panningModel = model;
  p.distanceModel = distance;
  p.refDistance = ref;
  p.rolloffFactor = rolloff;
  p.maxDistance = max;
  setPosition(p, pos);
  const wall = hearing && pos && ears() ? hearing(pos, ears()) : null;
  if (hearing && (hold || (wall && wall.gain < 1))) {
    const m = muffler(bus(channel));
    m.set(pos);
    p.connect(m.input);
    p.muffler = m; // moving or lasting sounds: muffler.set(pos) as they or you move
  } else p.connect(bus(channel));
  return p;
}

/** How far your ears are from a point (m). */
export function distance(p) { const e = ears(); return e ? Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z) : Infinity; }

/** A 3D sound is over: take its panner (and the muffler behind it) out of the graph. */
export function release(p) { p.disconnect(); if (p.muffler) p.muffler.disconnect(); }

/** Keep a panner glued to a moving object until `seconds` from now. */
export function track(node, getPos, seconds) {
  if (!ctx) return;
  const entry = { node, getPos, until: ctx.currentTime + seconds };
  tracked.add(entry);
}

/**
 * Move an AudioParam smoothly without piling up automation: each call replaces the previous
 * ramp (a fresh setTargetAtTime every frame would stack hundreds of events in the audio thread,
 * which is what makes voices crackle on a busy machine).
 */
function glide(param, v, t, smooth) {
  if (Math.abs(param.value - v) < 1e-4 && !param._gliding) return;
  if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(t); else param.cancelScheduledValues(t);
  param.setTargetAtTime(v, t, smooth);
  param._gliding = true;
}

const UPDATE_EVERY = 1000 / 30; // the ears and moving sounds are updated 30 times a second
let lastUpdate = 0;
let lastPose = null;

/** Every frame: move the listener to the player's head, and tracked sources to their objects. */
export function update(pose) {
  if (!ctx || !pose || ctx.state !== 'running') return;
  const now = performance.now();
  if (now - lastUpdate < UPDATE_EVERY) return;
  lastUpdate = now;
  const L = ctx.listener;
  const t = ctx.currentTime;
  const { pos, fwd, up } = pose;
  // Only when the head actually moved or turned.
  const moved = !lastPose || pos.distanceToSquared(lastPose.pos) > 1e-6 || fwd.distanceToSquared(lastPose.fwd) > 1e-6 || up.distanceToSquared(lastPose.up) > 1e-6;
  if (moved) {
    lastPose = { pos: pos.clone(), fwd: fwd.clone(), up: up.clone() };
    if (L.positionX) {
      glide(L.positionX, pos.x, t, 0.03); glide(L.positionY, pos.y, t, 0.03); glide(L.positionZ, pos.z, t, 0.03);
      glide(L.forwardX, fwd.x, t, 0.03); glide(L.forwardY, fwd.y, t, 0.03); glide(L.forwardZ, fwd.z, t, 0.03);
      glide(L.upX, up.x, t, 0.03); glide(L.upY, up.y, t, 0.03); glide(L.upZ, up.z, t, 0.03);
    } else {
      L.setPosition(pos.x, pos.y, pos.z);
      L.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
    }
  }
  tracked.forEach((e) => {
    if (t > e.until) { tracked.delete(e); return; }
    const p = e.getPos();
    if (p) { setPosition(e.node, p, 0.04); if (e.node.muffler) e.node.muffler.set(p, 0.08); }
  });
}
