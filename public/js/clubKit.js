import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Cyl, Ball, Rounded, Cushion, TurnedSmooth } from './geo.js';
import PD from '/shared/progressData.js';
import * as TX from './textures.js';
import { access } from './a11y.js';
import { enhance, surface } from './materials.js';
import { LIAR_CARDS, drawLiarCard } from './liarCards.js';

/** What the newer tables are built from: cards, chips, chairs, and the clock that plays the dealer's steps. */

export const TOP = 0.78; // height of every table top (the ashtrays in roomSpots.js count on it)
export const CARD = { w: 0.112, h: 0.156, t: 0.0024 };
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t) => 1 - (1 - t) ** 3;

// ---------------- cards ----------------
const RANKS = '23456789TJQKA';
const SUITS = 'shdc';
const COLS = 8;
const ROWS = 8;
/** Every card of the deck, the joker and the back share one picture and one material: a card is one draw call. */
let atlas = null;
function deck() {
  if (atlas) return atlas;
  const CW = 200, CH = 280;
  const cells = new Map();
  const map = TX.canvasTex(CW * COLS, CH * ROWS, (g) => {
    const FONT = 'Georgia, "Times New Roman", serif';
    let n = 0;
    const cell = (code, draw) => {
      const x = (n % COLS) * CW, y = Math.floor(n / COLS) * CH;
      cells.set(code, [n % COLS, Math.floor(n / COLS)]);
      n += 1;
      g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, CW, CH); g.clip(); draw(); g.restore();
    };
    const face = (r, suit, color, big = suit) => {
      g.fillStyle = '#fdfdfb'; g.fillRect(0, 0, CW, CH);
      g.strokeStyle = '#c9c9c4'; g.lineWidth = 3; g.strokeRect(2, 2, CW - 4, CH - 4);
      g.fillStyle = color;
      const corner = () => { g.textAlign = 'center'; g.font = `700 54px ${FONT}`; g.fillText(r, 34, 56); g.font = '44px "Segoe UI Symbol", sans-serif'; g.fillText(suit, 34, 100); };
      corner();
      g.save(); g.translate(CW, CH); g.rotate(Math.PI); corner(); g.restore();
      g.textAlign = 'center';
      g.font = `${big === suit ? 128 : 96}px "Segoe UI Symbol", "Segoe UI Emoji", sans-serif`; g.fillText(big, CW / 2, CH / 2 + 44);
    };
    SUITS.split('').forEach((s) => RANKS.split('').forEach((r) => cell(r + s, () => face(r === 'T' ? '10' : r, { s: '♠', h: '♥', d: '♦', c: '♣' }[s], s === 'd' && access.four ? '#1f5fc4' : s === 'c' && access.four ? '#1d7a3a' : s === 'h' || s === 'd' ? '#c8202b' : '#14161c'))));
    cell('JK', () => { face('★', '★', '#6a1b9a', '🃏'); });
    Object.keys(LIAR_CARDS).forEach((k) => cell(`L${k}`, () => drawLiarCard(g, CW, CH, k))); // Gënjeshtari
    PD.COSMETICS.filter((c) => c.slot === 'back').forEach((c) => cell(c.id === PD.DEFAULTS.back ? '??' : c.id, () => {
      const [A, B] = c.id === PD.DEFAULTS.back ? ['#8e1a24', '#ffdc96'] : [c.look.a, c.look.b];
      g.fillStyle = '#fdfdfb'; g.fillRect(0, 0, CW, CH);
      g.fillStyle = A; g.fillRect(10, 10, CW - 20, CH - 20);
      g.strokeStyle = B; g.globalAlpha = 0.45; g.lineWidth = 2;
      g.beginPath(); for (let i = -CH; i < CW + CH; i += 16) { g.moveTo(i, 10); g.lineTo(i + CH, CH - 10); g.moveTo(i, CH - 10); g.lineTo(i + CH, 10); } g.save(); g.beginPath(); g.rect(10, 10, CW - 20, CH - 20); g.clip();
      g.beginPath(); for (let i = -CH; i < CW + CH; i += 16) { g.moveTo(i, 0); g.lineTo(i + CH, CH); g.moveTo(i, CH); g.lineTo(i + CH, 0); } g.stroke(); g.restore();
      g.globalAlpha = 1;
      g.fillStyle = A; g.beginPath(); g.arc(CW / 2, CH / 2, 42, 0, 7); g.fill();
      g.strokeStyle = B; g.lineWidth = 3; g.stroke();
      g.fillStyle = B; g.textAlign = 'center'; g.font = `700 44px ${FONT}`; g.fillText('M', CW / 2, CH / 2 + 15);
    }));
  });
  const material = new THREE.MeshStandardMaterial({ map, roughness: 0.92, metalness: 0, envMapIntensity: 0 });
  // Lamps never make a card glow: its colour stops just under the bloom's threshold.
  material.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(0.86));\n#include <tonemapping_fragment>'); };
  material.customProgramCacheKey = () => 'matte-no-bloom';
  material.userData.shared = true;
  atlas = { map, material, cells, geos: new Map() };
  return atlas;
}

/** The shape of one card: this face on top, the back below (your own back on your own cards). */
export function cardGeo(code, back = '??') {
  const D = deck();
  const key = `${code}|${back}`;
  if (D.geos.has(key)) return D.geos.get(key);
  const plane = (c, down) => {
    const g = new THREE.PlaneGeometry(CARD.w, CARD.h);
    const [cx, cy] = D.cells.get(c) || D.cells.get('??');
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (cx + 0.004 + uv.getX(i) * 0.992) / COLS, 1 - (cy + 1 - (0.004 + uv.getY(i) * 0.992)) / ROWS);
    g.rotateX(down ? Math.PI / 2 : -Math.PI / 2);
    g.translate(0, (down ? -1 : 1) * CARD.t / 2, 0);
    return g;
  };
  const geo = mergeGeometries([plane(code === '??' ? back : code, false), plane(back, true)]);
  D.geos.set(key, geo);
  return geo;
}
export const cardMaterial = () => deck().material;

export function makeCard(code = '??', back = '??') {
  const m = new THREE.Mesh(cardGeo(code, back), cardMaterial());
  m.userData.back = back;
  m.castShadow = false;
  m.receiveShadow = true;
  m.userData.dynamic = true;
  m.userData.code = code;
  return m;
}
export function setFace(m, code) { if (m.userData.code !== code) { m.userData.code = code; m.geometry = cardGeo(code, m.userData.back); } }
/** Lying flat, readable from the side `yaw` looks from. turn: turned sideways (doubled). */
export const cardQuat = (up, yaw, turn = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(up ? 0 : Math.PI, yaw + turn, 0, 'YXZ'));

// ---------------- chips ----------------
export const CHIPS = [[500, '#6a1b9a'], [100, '#23262d'], [25, '#2e7d32'], [5, '#c62828'], [1, '#e8e8e8']];
const CHIP_R = 0.024;
const CHIP_H = 0.0072;
/** Chips of an amount, biggest first: [colour, …] (at most `max`, a big stack is only a sign of its size). */
export function chipsFor(amount, max = 24) {
  const out = [];
  let rest = Math.max(0, Math.round(amount));
  CHIPS.forEach(([v, c]) => { while (rest >= v && out.length < max) { rest -= v; out.push(c); } if (out.length >= max) rest = 0; });
  return out;
}

/** All chips of a table: one mesh with a colour per chip. Stacks have names and slide from place to place. */
export class Chips {
  constructor(parent, max = 420, size = 1) {
    this.r = CHIP_R * size;
    this.h = CHIP_H * size;
    const geo = Cyl(this.r, this.r, this.h * 0.94, 16);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.75, envMapIntensity: 0.15 });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.setColorAt(0, new THREE.Color('#fff'));
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.userData.dynamic = true;
    this.max = max;
    this.stacks = new Map(); // key → { amount, colors, pos, from, to, t0, dur, gone }
    this.dirty = true;
    parent.add(this.mesh);
  }

  /** Put (or change) a stack. from: where it comes sliding from; dur in ms. */
  set(key, amount, pos, { from = null, dur = 0, gone = false, columns = 1, delay = 0 } = {}) {
    if (!amount) { this.remove(key); return; }
    const old = this.stacks.get(key);
    const start = from || (old ? old.pos.clone() : pos.clone());
    this.stacks.set(key, { amount, columns, colors: chipsFor(amount), pos: dur ? start.clone() : pos.clone(), from: start.clone(), to: pos.clone(), t0: performance.now() + delay, dur, gone });
    this.dirty = true;
  }
  move(key, pos, dur, gone = false, delay = 0) { const s = this.stacks.get(key); if (s) this.set(key, s.amount, pos, { dur, gone, columns: s.columns, delay }); }
  remove(key) { if (this.stacks.delete(key)) this.dirty = true; }
  has(key) { return this.stacks.has(key); }
  clear() { if (this.stacks.size) { this.stacks.clear(); this.dirty = true; } }

  update(now) {
    this.stacks.forEach((s, key) => {
      if (!s.dur) return;
      const t = Math.min(1, Math.max(0, (now - s.t0) / s.dur));
      s.pos.lerpVectors(s.from, s.to, ease(t));
      this.dirty = true;
      if (t >= 1) { s.dur = 0; if (s.gone) this.stacks.delete(key); }
    });
    if (!this.dirty) return;
    this.dirty = false;
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    let n = 0;
    this.stacks.forEach((s) => {
      s.colors.forEach((col, i) => {
        if (n >= this.max) return;
        const k = i % s.columns;
        // Real stacks are never quite straight.
        const wob = ((i * 7919) % 13 - 6) * 0.00022;
        m.makeRotationY(i * 1.7).setPosition(s.pos.x + (k - (s.columns - 1) / 2) * this.r * 2.15 + wob, s.pos.y + this.h * (Math.floor(i / s.columns) + 0.5), s.pos.z - wob);
        this.mesh.setMatrixAt(n, m);
        this.mesh.setColorAt(n, c.set(col));
        n += 1;
      });
    });
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

// ---------------- furniture ----------------
export const wood = (color = '#ffffff', rep = [2, 2]) => new THREE.MeshStandardMaterial({ map: TX.darkWood(rep), color, roughness: 0.42 });
export const brass = () => new THREE.MeshStandardMaterial({ color: '#c9a14a', roughness: 0.28, metalness: 0.9 });
export const hide = (color) => enhance(surface(new THREE.MeshStandardMaterial({ map: TX.leather(color), roughness: 0.5 })), { noise: 0.35, scale: 24, rim: 0.12 });

/** A chair; seat height as everywhere (0.54), so everybody sits right. style: 'club' | 'wood' | 'wolf' | 'saloon'. */
export function chair(style, mats) {
  const g = new THREE.Group();
  const add = (geo, m, x, y, z, rx = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.x = rx; o.rotation.z = rz; o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  if (style === 'club') {
    add(Cushion(0.54, 0.14, 0.52, { r: 0.05, puff: 0.03 }), mats.soft, 0, 0.47, 0);
    add(Cushion(0.54, 0.5, 0.1, { r: 0.05, puff: 0.02, tufts: { face: 'z', sign: -1, cols: 3, rows: 2, depth: 0.025 } }), mats.soft, 0, 0.82, 0.27, 0.1);
    add(Cyl(0.03, 0.03, 0.38, 10), mats.metal, 0, 0.21, 0);
    add(TurnedSmooth([[0, 0], [0.25, 0], [0.26, 0.012], [0.2, 0.032], [0.08, 0.05], [0.035, 0.1]], 24), mats.metal, 0, 0.004, 0);
    return g;
  }
  const w = style === 'wolf' ? 0.52 : 0.46;
  add(Rounded(w, 0.05, 0.46, 2, 0.018), mats.wood, 0, 0.5, 0);
  if (mats.soft) add(Cushion(w - 0.06, 0.05, 0.4, { r: 0.022, puff: 0.014 }), mats.soft, 0, 0.535, 0);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => add(TurnedSmooth([[0.026, 0], [0.02, 0.08], [0.03, 0.2], [0.02, 0.3], [0.028, 0.48]], 12), mats.wood, sx * (w / 2 - 0.05), 0, sz * 0.18, 0, 0));
  const high = style === 'wolf' ? 0.78 : 0.5;
  [-1, 1].forEach((s) => add(Cyl(0.02, 0.026, high, 10), mats.wood, s * (w / 2 - 0.035), 0.52 + high / 2, 0.21, 0.07));
  if (style === 'wolf') {
    add(Rounded(w - 0.1, 0.56, 0.035, 2, 0.014), mats.wood, 0, 0.92, 0.222, 0.07);
    // A carved wolf's head on top: snout forward, two pointed ears.
    add(Ball(0.075, 14, 10), mats.wood, 0, 1.36, 0.25).scale.set(1, 0.95, 0.9);
    add(new THREE.ConeGeometry(0.042, 0.13, 10), mats.wood, 0, 1.335, 0.165, -Math.PI / 2);
    [-1, 1].forEach((s) => { add(new THREE.ConeGeometry(0.026, 0.085, 4), mats.wood, s * 0.048, 1.445, 0.265, 0, -s * 0.2); add(Ball(0.009, 6, 5), mats.eye || mats.wood, s * 0.029, 1.375, 0.188); });
  } else if (style === 'saloon') {
    [0.68, 0.8, 0.94].forEach((y, i) => add(Rounded(w - 0.06, i === 2 ? 0.1 : 0.04, 0.026, 2, 0.01), mats.wood, 0, y, 0.215 + i * 0.008, 0.07));
  } else {
    add(Rounded(w - 0.06, 0.13, 0.028, 2, 0.012), mats.wood, 0, 0.92, 0.232, 0.07);
    [-0.1, 0, 0.1].forEach((x) => add(Cyl(0.009, 0.009, 0.34, 8), mats.wood, x, 0.7, 0.218, 0.07));
  }
  return g;
}

/** A round table: top with a rim, turned column, foot. */
export function roundTable(r, { top, body, rim = 0.05 }) {
  const g = new THREE.Group();
  const add = (geo, m, y) => { const o = new THREE.Mesh(geo, m); o.position.y = y; o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  add(Cyl(r + rim, r + rim - 0.02, 0.055, 64), body, TOP - 0.029);
  // The rim's grain runs around the table, as if bent.
  const edge = new THREE.RingGeometry(r - 0.004, r + rim - 0.001, 72, 1).rotateX(-Math.PI / 2);
  for (let i = 0; i < edge.attributes.uv.count; i++) {
    const x = edge.attributes.position.getX(i), z = edge.attributes.position.getZ(i);
    edge.attributes.uv.setXY(i, Math.hypot(x, z) * 0.5, Math.abs(Math.atan2(z, x)) * r * 0.5);
  }
  add(edge, body, TOP - 0.0012).castShadow = false;
  const felt = new THREE.CircleGeometry(r, 72).rotateX(-Math.PI / 2);
  add(felt, top, TOP + 0.0004).castShadow = false;
  const col = Math.min(0.34, r * 0.3);
  add(TurnedSmooth([[col * 1.5, 0], [col * 1.45, 0.05], [col, 0.11], [col * 0.62, 0.2], [col * 0.55, 0.34], [col * 0.8, 0.5], [col * 1.2, TOP - 0.06]], 32, 36), body, 0);
  add(Cyl(r * 0.52, r * 0.56, 0.05, 40), body, 0.026);
  return g;
}

// ---------------- a table that performs on the server's clock ----------------
/**
 * The server decides at once and says when each step happens; here every step is played at its
 * moment, so everybody sees the same thing. `view` is the newest state whose steps have all been
 * played: the screens use it, so nothing gives a result away. Someone who arrives (or comes back)
 * gets the finished table, without a replay.
 */
export class ClubTable {
  constructor(scene, name, center, { reach = 2.6 } = {}) {
    this.name = name;
    this.center = new THREE.Vector3(center.x, 0, center.z);
    this.root = new THREE.Group();
    this.root.position.copy(this.center);
    this.root.userData.reach = reach;
    scene.add(this.root);
    this.statics = new THREE.Group();
    this.root.add(this.statics);
    this.state = null;
    this.view = null;
    this.waiting = []; // states whose steps are still being played: { seq, state, at }
    this.queue = [];
    this.seq = -1;
    this.offset = null; // server time − our clock
    this.tweens = [];
    this.myId = null;
    this.onSound = () => {};
    this.onSay = () => {};   // (text, { big }) the dealer or narrator speaks
    this.onView = () => {};  // the screens can be drawn again
    this.onEvent = () => {}; // (ev) as it is played
    this.person = () => null; // (seat) → Avatar, set by world.js
    this.peeks = new Map(); // seat → eased 0..1
    this.peekOn = new Set();
  }

  /** Where you look when you sit down: a little up from the table, faces matter here. */
  get lookDown() { return -0.36; }

  serverNow() { return performance.now() + (this.offset || 0); }

  sync(state, myId) {
    this.myId = myId;
    const off = state.now - performance.now();
    // The least delayed message tells the time best.
    this.offset = this.offset === null || Math.abs(off - this.offset) > 1500 ? off : Math.max(off, this.offset - 2);
    const first = this.state === null;
    this.state = state;
    const last = state.events.length ? state.events[state.events.length - 1] : null;
    const fresh = state.events.filter((e) => e.seq > this.seq);
    if (last) this.seq = Math.max(this.seq, last.seq);
    const stamp = { state, seq: this.seq, at: performance.now() };
    // Nobody waits for a backlog: after a lost connection or a sleeping tab, show how it is now.
    const late = fresh.length && fresh[fresh.length - 1].at + fresh[fresh.length - 1].dur < this.serverNow() - 1500 && fresh.length > 3;
    if (first || late || (typeof document !== 'undefined' && document.hidden)) {
      this.queue = [];
      this.waiting = [];
      this.busyUntil = 0;
      this.show(stamp, true);
      return;
    }
    this.queue.push(...fresh);
    this.waiting.push(stamp);
    this.pump();
  }

  show(stamp, instant) {
    this.view = stamp.state;
    this.viewAt = stamp.at;
    this.layout(this.view, instant);
    this.onView(this.view);
  }

  /** Milliseconds left on the running decision, as the server counts them. */
  left(ms = this.view ? this.view.remaining : 0) { return ms ? Math.max(0, ms - (performance.now() - this.viewAt)) : 0; }
  /** Can anything be decided yet? */
  ready() { return Boolean(this.view) && !this.queue.length && this.view === this.state && this.view.readyIn - (performance.now() - this.viewAt) <= 0; }

  pump() {
    const now = this.serverNow();
    while (this.queue.length && this.queue[0].at <= now + 8) {
      const ev = this.queue.shift();
      this.busyUntil = Math.max(this.busyUntil || 0, ev.at + ev.dur);
      const ms = Math.max(120, ev.at + ev.dur - now);
      this.playing = ev;
      if (ev.say) this.onSay(ev.say, ev);
      this.play(ev, ms);
      this.onEvent(ev);
    }
    const next = this.queue.length ? this.queue[0].seq : Infinity;
    let show = null;
    while (this.waiting.length && this.waiting[0].seq < next && (now >= (this.busyUntil || 0) - 20 || this.waiting.length > 1)) show = this.waiting.shift();
    if (show) this.show(show, false);
  }

  /** Play one step. ms: how long it may take. */
  play() {}
  /** Put everything where this state says it is. instant: no movement. */
  layout() {}

  tween(obj, { to, rotTo = null, dur = 400, delay = 0, arc = 0.06, spin = 0, done = null }) {
    this.tweens = this.tweens.filter((t) => t.obj !== obj);
    if (dur <= 0) { obj.position.copy(to); if (rotTo) obj.quaternion.copy(rotTo); if (done) done(); return; }
    this.tweens.push({ obj, from: obj.position.clone(), to: to.clone(), rotFrom: obj.quaternion.clone(), rotTo, t0: performance.now() + delay, dur, arc, spin, done });
  }
  moving(obj) { return this.tweens.some((t) => t.obj === obj); }

  update(now, dt) {
    this.pump();
    const q = this.tmpQ || (this.tmpQ = new THREE.Quaternion());
    const landed = []; // called afterwards: what they start must not get lost
    this.tweens = this.tweens.filter((tw) => {
      if (now < tw.t0) return true;
      const t = Math.min(1, (now - tw.t0) / tw.dur);
      tw.obj.position.lerpVectors(tw.from, tw.to, easeOut(t));
      tw.obj.position.y += Math.sin(t * Math.PI) * tw.arc;
      if (tw.rotTo) tw.obj.quaternion.slerpQuaternions(tw.rotFrom, tw.rotTo, ease(t));
      if (tw.spin && t < 1) tw.obj.quaternion.premultiply(q.setFromAxisAngle(UP, (1 - easeOut(t)) * tw.spin));
      if (t >= 1 && tw.done) landed.push(tw.done);
      return t < 1;
    });
    landed.forEach((f) => f());
    if (this.chips) this.chips.update(now);
    this.seats.forEach((_, k) => {
      const want = this.peekOn.has(k) ? 1 : 0;
      const w = this.peeks.get(k) || 0;
      if (want || w > 0.002) this.peeks.set(k, w + (want - w) * Math.min(1, dt * 9));
    });
  }

  setPeek(seat, on) { if (on) this.peekOn.add(seat); else this.peekOn.delete(seat); }

  /** A point on the table in front of seat k: `out` metres from the middle, `side` to the player's right. */
  spot(k, out, side = 0, y = TOP) {
    const { yaw } = this.seats[k];
    return new THREE.Vector3(Math.sin(yaw) * out + Math.cos(yaw) * side, y, Math.cos(yaw) * out - Math.sin(yaw) * side);
  }
  world(v) { return v.clone().add(this.center); }
  mySeat() { return this.state ? this.state.seats.findIndex((s) => s && s.id === this.myId) : -1; }
  seatOfId(id) { return this.state ? this.state.seats.findIndex((s) => s && s.id === id) : -1; }

  collider(r = this.radius) { return { minX: this.center.x - r, maxX: this.center.x + r, minZ: this.center.z - r, maxZ: this.center.z + r }; }

  /** From above and a little behind the seat. */
  tableCamera(yaw) {
    const back = 1.05, up = 2.35;
    const pos = this.center.clone().add(new THREE.Vector3(Math.sin(yaw) * back, TOP + up, Math.cos(yaw) * back));
    return { pos, quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.atan2(up, back), yaw, 0, 'YXZ')) };
  }

  drinkSpot(k) { return this.world(this.spot(k, this.drinkAt || this.radius - 0.2, 0.3, TOP + 0.002)); }
  /** Points that must stay in view from this seat (nobody's head may cover them). */
  important() { return [this.world(new THREE.Vector3(0, TOP + 0.03, 0))]; }
  dispose() {}
}
const UP = new THREE.Vector3(0, 1, 0);

/** Round-table seats: n of them, r from the middle, the first to the south. */
export function ring(center, n, r, turn = 0) {
  return Array.from({ length: n }, (_, k) => {
    const a = turn + (k / n) * Math.PI * 2;
    return { x: center.x + Math.sin(a) * r, z: center.z + Math.cos(a) * r, yaw: a };
  });
}

/** A glow on the table in front of whoever's turn it is. */
export function turnGlow(r = 0.17) {
  const m = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.016, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.05, 0.22), transparent: true, opacity: 0.9, toneMapped: false, depthWrite: false }));
  m.visible = false;
  m.userData.dynamic = true;
  m.renderOrder = 1;
  return m;
}

/** A little sign with changing text (canvas, repainted only when the text changes). */
export class Sign {
  constructor(w, h, { px = 512, glow = 1, side = THREE.FrontSide } = {}) {
    this.c = document.createElement('canvas');
    this.c.width = px; this.c.height = Math.round((px * h) / w);
    this.tex = new THREE.CanvasTexture(this.c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: this.tex, side, color: new THREE.Color(glow, glow, glow) }));
    this.mesh.userData.dynamic = true;
    this.key = null;
  }
  set(key, draw) {
    if (key === this.key) return;
    this.key = key;
    draw(this.c.getContext('2d'), this.c.width, this.c.height);
    this.tex.needsUpdate = true;
  }
}

/** Small floating text over the table (a hand's total, a bid). */
const labels = new Map();
export class Label {
  constructor(parent, size = 0.1) {
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, depthTest: false }));
    this.sprite.visible = false;
    this.sprite.renderOrder = 6;
    this.sprite.layers.set(2); // not in the floor's reflection
    this.sprite.userData.dynamic = true;
    this.size = size;
    parent.add(this.sprite);
  }
  set(text, color = '#ffffff') {
    this.sprite.visible = Boolean(text);
    const key = `${text}|${color}`;
    if (!text || key === this.key) return;
    this.key = key;
    if (!labels.has(key)) {
      if (labels.size > 90) { const k = labels.keys().next().value; labels.get(k).tex.dispose(); labels.delete(k); }
      const c = document.createElement('canvas');
      const g = c.getContext('2d');
      const font = '700 44px Inter, "Segoe UI", sans-serif';
      g.font = font;
      c.width = Math.ceil(g.measureText(text).width) + 44; c.height = 68;
      g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = 'rgba(10,12,20,.78)'; g.beginPath(); g.roundRect(2, 2, c.width - 4, 64, 30); g.fill();
      g.fillStyle = color; g.fillText(text, c.width / 2, 37);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      labels.set(key, { tex, ratio: c.width / c.height });
    }
    const L = labels.get(key);
    this.sprite.material.map = L.tex;
    this.sprite.material.needsUpdate = true;
    this.sprite.scale.set(this.size * L.ratio, this.size, 1);
  }
}
