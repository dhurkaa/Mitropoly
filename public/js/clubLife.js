import * as THREE from 'three';
import { mergeRig } from './perf.js';
import PD from '/shared/progressData.js';
import SPOTS from '/shared/roomSpots.js';
import { Avatar } from './avatar.js';
import { Ball, Cyl, Pill, Ring3, Rounded, TurnedSmooth } from './geo.js';
import { zoneAt } from './venueLayout.js';
import { upgrade } from './materials.js';
import * as TX from './textures.js';
import * as sfx from './sfx.js';

/**
 * What lives in the club besides the tables: the daily wheel by the bar, the bouncer with his velvet
 * rope at the VIP Lounge, the cat, and the little shows when somebody wins or walks in.
 */
const M = (color, roughness = 0.6, o = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...o });
const ease = (x) => 1 - (1 - x) ** 3;
const ROPE = { x: 3, z0: 14, z1: 16.6 };
export const CAT_REACH = 1.5;

// ---------------- the wheel ----------------
const SLICE = ['#8f1d2c', '#171a26', '#0e5138', '#a8741c'];
function wheelFace() {
  const n = PD.WHEEL.length;
  return TX.canvasTex(1024, 1024, (g, W) => {
    const c = W / 2;
    PD.WHEEL.forEach((p, i) => {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const half = Math.PI / n;
      g.fillStyle = p.kind === 'cosmetic' ? '#6b2bb0' : p.n >= 250 && p.kind === 'maka' ? '#d9a520' : SLICE[i % SLICE.length];
      g.beginPath(); g.moveTo(c, c); g.arc(c, c, c - 8, a - half, a + half); g.closePath(); g.fill();
      g.strokeStyle = '#e8c069'; g.lineWidth = 6; g.stroke();
      g.save(); g.translate(c, c); g.rotate(a + Math.PI / 2);
      g.textAlign = 'center'; g.fillStyle = p.kind === 'maka' && p.n >= 250 ? '#241600' : '#fff';
      g.font = '800 62px Fredoka, "Segoe UI", sans-serif'; g.fillText(p.kind === 'cosmetic' ? '🎁' : String(p.n), 0, -c + 96);
      g.font = '700 32px "Segoe UI", sans-serif'; g.fillText(p.kind === 'cosmetic' ? 'GIFT' : p.kind === 'xp' ? 'XP' : 'MAKA', 0, -c + 138);
      g.restore();
    });
  });
}

class Wheel {
  constructor(scene) {
    const g = this.group = new THREE.Group();
    const P = SPOTS.WHEEL;
    g.position.set(P.x, P.y, P.z);
    g.userData.dynamic = true;
    const brass = M('#c99a3c', 0.3, { metalness: 0.9 });
    const add = (geo, m, x = 0, y = 0, z = 0, rx = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.x = rx; g.add(o); return o; };
    add(Cyl(0.86, 0.9, 0.08, 56), M('#2a150b', 0.5), 0, 0, 0.04, Math.PI / 2);
    this.disc = new THREE.Group(); this.disc.position.z = 0.12; g.add(this.disc);
    const face = wheelFace();
    this.disc.add(new THREE.Mesh(new THREE.CircleGeometry(0.76, 72), new THREE.MeshStandardMaterial({ map: face, roughness: 0.45, emissive: '#ffffff', emissiveMap: face, emissiveIntensity: 0.16 })));
    const rim = new THREE.Mesh(Ring3(0.77, 0.03, 10, 72), brass); this.disc.add(rim);
    const n = PD.WHEEL.length;
    for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n) * Math.PI * 2; const peg = new THREE.Mesh(Cyl(0.012, 0.012, 0.07, 8), brass); peg.rotation.x = Math.PI / 2; peg.position.set(Math.sin(a) * 0.73, Math.cos(a) * 0.73, 0.04); this.disc.add(peg); }
    const hub = new THREE.Mesh(Ball(0.09, 24, 16), brass); hub.scale.z = 0.5; this.disc.add(hub);
    this.flap = new THREE.Group(); this.flap.position.set(0, 0.86, 0.17); g.add(this.flap);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.17, 4), M('#e33b4e', 0.35)); tip.rotation.x = Math.PI; tip.position.y = -0.07; this.flap.add(tip);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.375), new THREE.MeshBasicMaterial({ map: TX.neon('SPIN A DAY', '#ffc940'), transparent: true, toneMapped: false, color: new THREE.Color(1.7, 1.7, 1.7) })); sign.position.set(0, 1.13, 0.06); g.add(sign);
    upgrade(g);
    scene.add(g);
    this.angle = 0;
    this.spinning = null;
  }

  /** The server has decided: turn until `stop` is under the pointer. */
  spin(stop, ms) {
    const n = PD.WHEEL.length;
    const to = (stop / n) * Math.PI * 2 + (Math.random() - 0.5) * (1.1 / n) * Math.PI;
    const from = this.angle % (Math.PI * 2);
    this.spinning = { t0: performance.now(), ms, from, to: to + Math.PI * 2 * 7, last: 0 };
  }

  update(now, dt, near) {
    const s = this.spinning;
    if (s) {
      const k = Math.min(1, (now - s.t0) / s.ms);
      this.angle = s.from + (s.to - s.from) * (1 - (1 - k) ** 3.2);
      const peg = Math.floor((this.angle / (Math.PI * 2)) * PD.WHEEL.length + 0.5);
      if (peg !== s.last) { s.last = peg; this.flap.rotation.z = -0.5; if (near) sfx.play('peg', { at: this.group.position, ref: 1.6 }); }
      if (k === 1) this.spinning = null;
    }
    this.flap.rotation.z *= Math.exp(-dt * 14);
    this.disc.rotation.z = this.angle;
  }
}

// ---------------- the bouncer ----------------
class Bouncer {
  constructor(scene) {
    const g = this.group = new THREE.Group();
    const brass = M('#d2a448', 0.25, { metalness: 0.95 });
    [ROPE.z0 - 0.12, ROPE.z1 + 0.12].forEach((z) => {
      const post = new THREE.Group(); post.position.set(2.62, 0, z); g.add(post);
      [[Cyl(0.15, 0.17, 0.03, 28), 0.015], [Cyl(0.022, 0.022, 0.95, 14), 0.5], [Ball(0.045, 18, 12), 1.0]].forEach(([geo, y]) => { const m = new THREE.Mesh(geo, brass); m.position.y = y; m.castShadow = true; post.add(m); });
    });
    this.velvet = new THREE.MeshStandardMaterial({ color: '#8c1230', roughness: 0.9 });
    this.rope = new THREE.Mesh(new THREE.BufferGeometry(), this.velvet); this.rope.castShadow = true; g.add(this.rope);
    this.open = 0; this.shown = -1;
    this.avatar = new Avatar({ skin: '#c98f6b', hair: '#1b1512', top: '#14151a', pants: '#14151a', shoes: '#0b0b0d', hatColor: '#111111', hat: 'none', nose: 'potato', beard: 'stubble', mustache: 'handlebar', brows: 'unibrow', eyes: 'sleepy', ears: 'big', build: 'chubby', glasses: 'shades', token: 'hat', noseSize: 1.2, height: 1.18 }, { name: 'Bouncer', showName: false });
    this.avatar.group.position.set(2.05, 0, 13.25);
    this.avatar.group.rotation.y = Math.PI / 2 + 0.5;
    g.userData.dynamic = true;
    scene.add(g, this.avatar.group);
    this.shape(0);
  }

  /** k 0: across the door; 1: unhooked, hanging from its post. */
  shape(k) {
    if (Math.abs(k - this.shown) < 0.004) return;
    this.shown = k;
    const a = new THREE.Vector3(2.62, 0.93, ROPE.z0 - 0.12);
    const far = new THREE.Vector3(2.62, 0.93, ROPE.z1 + 0.12);
    const down = new THREE.Vector3(2.5, 0.08, ROPE.z0 - 0.02);
    const b = far.lerp(down, k);
    const mid = a.clone().lerp(b, 0.5); mid.y -= 0.42 * (1 - k * 0.8);
    const geo = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 22, 0.026, 10);
    this.rope.geometry.dispose(); this.rope.geometry = geo;
  }

  update(dt, now, world) {
    const e = world.mine();
    const me = world.me;
    const vip = Boolean(e && e.vip);
    const near = !world.mySeat() && Math.hypot(me.x - ROPE.x, me.z - 15.3) < 2.6;
    this.open += ((near && vip ? 1 : 0) - this.open) * Math.min(1, dt * 4);
    this.shape(this.open);
    // Only from the hallway: nobody gets locked in.
    world.ropeBox.minZ = vip || me.x > ROPE.x ? 999 : ROPE.z0;
    world.ropeBox.maxZ = vip || me.x > ROPE.x ? 999.1 : ROPE.z1;
    const av = this.avatar;
    if (near && !this.met) {
      this.met = true;
      if (vip) { av.play('wave'); world.onBouncer('Good evening. Your usual table is free.'); } else { av.play('no', 1.6); world.onBouncer('Members only, my friend. Come back with a diamond.'); }
      sfx.say(vip ? 'Good evening' : 'Members only my friend', { getPos: () => av.headWorld(new THREE.Vector3()), pitch: 92 });
      av.talk(1.8);
    }
    if (!near && Math.hypot(me.x - ROPE.x, me.z - 15.3) > 4.5) this.met = false;
    const dx = me.x - av.group.position.x; const dz = me.z - av.group.position.z;
    const want = Math.hypot(dx, dz) < 6 ? Math.atan2(-dx, -dz) - av.group.rotation.y : 0;
    av.lookYaw += (THREE.MathUtils.clamp(Math.atan2(Math.sin(want), Math.cos(want)), -1.1, 1.1) - av.lookYaw) * Math.min(1, dt * 5);
    av.update(dt);
  }
}

// ---------------- the cat ----------------
export class Cat {
  constructor(scene) {
    const g = this.group = new THREE.Group();
    g.userData.dynamic = true; g.userData.reach = 1.2;
    const hair = M('#ffffff', 0.95, { vertexColors: true }); // one material, the colour is in the shapes: then each part of it is one piece
    const fur = new THREE.Color('#d98b3a'); const pale = new THREE.Color('#f3dfc0'); const dark = new THREE.Color('#9a5b1e'); const black = M('#15120f', 0.3);
    const mesh = (geo, m, p, x = 0, y = 0, z = 0, r = [0, 0, 0]) => {
      if (m.isColor) { const n = geo.attributes.position.count; geo = geo.clone(); geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => [m.r, m.g, m.b][i % 3]), 3)); }
      const o = new THREE.Mesh(geo, m.isColor ? hair : m); o.position.set(x, y, z); o.rotation.set(...r); o.castShadow = true; p.add(o); return o;
    };
    this.body = new THREE.Group(); g.add(this.body);
    mesh(Pill(0.085, 0.2, 8, 18), fur, this.body, 0, 0, 0, [Math.PI / 2, 0, 0]);
    mesh(Ball(0.08, 16, 12), pale, this.body, 0, -0.022, -0.06).scale.set(0.85, 0.8, 1.2);
    [-0.06, 0, 0.06].forEach((z) => { const s = mesh(Ring3(0.083, 0.01, 6, 20), dark, this.body, 0, 0.006, z); s.scale.y = 1; });
    this.head = new THREE.Group(); this.head.position.set(0, 0.085, -0.2); this.body.add(this.head);
    mesh(Ball(0.082, 20, 15), fur, this.head).scale.set(1.08, 0.95, 0.95); mesh(Ball(0.038, 12, 9), pale, this.head, 0, -0.025, -0.062).scale.set(1.3, 0.8, 0.8); mesh(Ball(0.011, 8, 6), M('#d4677a', 0.5), this.head, 0, -0.008, -0.095);
    [-1, 1].forEach((s) => { mesh(new THREE.ConeGeometry(0.032, 0.062, 4), fur, this.head, s * 0.052, 0.082, 0.005, [0, 0.6, s * -0.22]); mesh(Ball(0.016, 10, 8), M('#b9dd5a', 0.15), this.head, s * 0.034, 0.02, -0.068); mesh(Ball(0.009, 8, 6), black, this.head, s * 0.035, 0.02, -0.08).scale.x = 0.5; });
    this.lids = [-1, 1].map((s) => mesh(Ball(0.019, 10, 8), fur, this.head, s * 0.034, 0.022, -0.067));
    this.legs = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => { const p = new THREE.Group(); p.position.set(x * 0.045, -0.045, z * 0.095); this.body.add(p); mesh(Pill(0.022, 0.1, 5, 10), fur, p, 0, -0.06, 0); mesh(Ball(0.027, 10, 8), pale, p, 0, -0.125, -0.008); return p; });
    this.tail = []; let at = this.body; for (let i = 0; i < 6; i++) { const t = new THREE.Group(); t.position.set(0, i ? 0 : 0.03, i ? 0.055 : 0.155); at.add(t); mesh(Pill(0.019 - i * 0.0015, 0.045, 4, 9), i > 3 ? dark : fur, t, 0, 0, 0.028, [Math.PI / 2, 0, 0]); this.tail.push(t); at = t; }
    upgrade(g);
    this.lids.forEach((l) => { l.userData.dynamic = true; }); // they blink
    mergeRig(g, new Set([this.body, this.head, ...this.legs, ...this.tail])); // 30 small pieces would be 30 draw calls, in every pass
    scene.add(g);
    this.to = null; this.path = []; this.pose = 'sleep'; this.lie = 1; this.pet = 0; this.t = 0; this.speed = 0;
    g.position.set(1.6, 0, 8.9);
  }

  /** The server says where it goes next: { x, z, y, pose }. */
  go(spot, path, jump) {
    this.to = spot;
    this.path = path && !jump ? path.slice() : [];
    if (jump || !this.path.length) { this.group.position.set(spot.x, spot.y || 0, spot.z); this.group.rotation.y = spot.ry || 0; }
  }

  update(dt, now, world) {
    this.t += dt;
    const g = this.group; const p = g.position;
    const next = this.path[0];
    let want = 0;
    if (next) {
      const dx = next.x - p.x; const dz = next.z - p.z; const d = Math.hypot(dx, dz);
      want = 0.85;
      if (d < 0.12) this.path.shift();
      else { const yaw = Math.atan2(-dx, -dz); g.rotation.y += Math.atan2(Math.sin(yaw - g.rotation.y), Math.cos(yaw - g.rotation.y)) * Math.min(1, dt * 7); const s = Math.min(d, this.speed * dt); p.x += (dx / d) * s; p.z += (dz / d) * s; }
      if (!this.path.length && this.to) g.rotation.y = this.to.ry === undefined ? g.rotation.y : this.to.ry;
    }
    this.speed += (want - this.speed) * Math.min(1, dt * 4);
    const still = !next && this.to;
    const y = still ? this.to.y || 0 : 0;
    p.y += (y - p.y) * Math.min(1, dt * 7);
    const lie = still && this.to.pose === 'sleep' && this.pet < 0.3 ? 1 : 0;
    this.lie += (lie - this.lie) * Math.min(1, dt * 2.2);
    this.pet = Math.max(0, this.pet - dt * 0.35);
    const sit = still && this.to.pose === 'sit' ? 1 : 0;
    this.sit = (this.sit || 0) + (sit - (this.sit || 0)) * Math.min(1, dt * 3);
    const L = this.lie; const S = this.sit * (1 - L);
    this.body.position.y = 0.19 - L * 0.105 + S * 0.03 + Math.sin(this.t * (L > 0.5 ? 1.6 : 2.4)) * 0.0035;
    this.body.rotation.set(S * 0.62 - this.pet * 0.1, 0, L * 0.22);
    this.head.rotation.set(-S * 0.55 + L * 0.35 - this.pet * 0.25, L * 0.9 + (1 - L) * Math.sin(this.t * 0.6) * 0.45, this.pet * 0.3 * Math.sin(this.t * 3));
    const shut = L > 0.6 || this.pet > 0.25 || Math.sin(this.t * 0.9) > 0.985;
    this.lids.forEach((l) => { l.visible = shut; });
    const w = this.t * 9;
    this.legs.forEach((l, i) => { const swing = Math.sin(w + (i === 0 || i === 3 ? 0 : Math.PI)) * 0.6 * (this.speed / 0.85); l.rotation.x = swing * (1 - L) + L * (i < 2 ? -1.35 : 1.35) - S * (i < 2 ? 0.62 : -0.7); });
    this.tail.forEach((t, i) => { t.rotation.y = Math.sin(this.t * 1.7 - i * 0.5) * 0.18 + L * 0.42; t.rotation.x = -(0.24 * (1 - L)) * (1 - S) + S * 0.1; });
    if (this.pet > 0.05 && now > (this.purrAt || 0) && world.near(p, 4)) { this.purrAt = now + 900; sfx.play('purr', { at: p, ref: 0.9 }); }
  }
}

// ---------------- bits that fly about ----------------
const BITS = 220;
class Bits {
  constructor(scene, lite) {
    this.n = lite ? 90 : BITS;
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), this.n);
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.userData.dynamic = true; this.mesh.userData.keep = true;
    for (let i = 0; i < this.n; i++) this.mesh.setColorAt(i, new THREE.Color('#fff'));
    scene.add(this.mesh);
    this.list = Array.from({ length: this.n }, () => ({ life: 0 }));
    this.next = 0; this.o = new THREE.Object3D(); this.o.scale.setScalar(0); this.o.updateMatrix();
    for (let i = 0; i < this.n; i++) this.mesh.setMatrixAt(i, this.o.matrix);
  }

  throw(pos, vel, { color, w = 0.035, h = 0.05, life = 3, fall = 2.2, drag = 1.6, floor = 0.01 }) {
    const i = this.next; this.next = (this.next + 1) % this.n;
    Object.assign(this.list[i], { p: pos.clone(), v: vel.clone(), w, h, life, all: life, fall, drag, floor, r: [Math.random() * 6, Math.random() * 6, Math.random() * 6], s: [Math.random() * 9 - 4.5, Math.random() * 9 - 4.5, Math.random() * 5 - 2.5] });
    this.mesh.setColorAt(i, new THREE.Color(color)); this.mesh.instanceColor.needsUpdate = true;
    this.mesh.visible = true;
  }

  update(dt) {
    if (!this.mesh.visible) return;
    let any = false;
    this.list.forEach((b, i) => {
      if (!(b.life > 0)) return;
      b.life -= dt; any = true;
      const k = Math.exp(-b.drag * dt);
      b.v.x *= k; b.v.z *= k; b.v.y = b.v.y * k - b.fall * dt;
      b.p.addScaledVector(b.v, dt);
      if (b.p.y < b.floor) { b.p.y = b.floor; b.v.set(0, 0, 0); b.s = [0, 0, 0]; b.r[0] = Math.PI / 2; b.r[1] = 0; }
      b.r.forEach((_, n) => { b.r[n] += b.s[n] * dt; });
      const fade = Math.min(1, b.life / 0.5);
      this.o.position.copy(b.p); this.o.rotation.set(...b.r); this.o.scale.set(b.w * fade, b.h * fade, 1); this.o.updateMatrix();
      this.mesh.setMatrixAt(i, this.o.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = any;
  }
}

const glow = () => TX.canvasTex(128, 128, (g) => { const r = g.createRadialGradient(64, 64, 2, 64, 64, 64); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,.35)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); });
const PARTY = ['#ff4d6d', '#ffc940', '#4cc9f0', '#7ae582', '#b06bff', '#ffffff'];
const V = () => new THREE.Vector3();

export class ClubLife {
  constructor(world) {
    this.world = world;
    this.wheel = new Wheel(world.scene);
    this.bouncer = new Bouncer(world.scene);
    this.cat = new Cat(world.scene);
    this.bits = new Bits(world.scene, Boolean(world.lite));
    this.shows = [];
    this.darkTo = 0; this.darkNow = 0;
    // A cone of light for the winner. Not a lamp: a new light would make three.js build every shader again.
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.95, 4.2, 40, 1, true), new THREE.MeshBasicMaterial({ color: '#ffe9b0', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.beam.userData.dynamic = true; this.beam.visible = false; world.scene.add(this.beam);
    world.ropeBox = { minX: 2.8, maxX: 3.2, minZ: ROPE.z0, maxZ: ROPE.z1 };
    this.postBox = { minX: 2.5, maxX: 2.75, minZ: ROPE.z0 - 0.25, maxZ: ROPE.z0 - 0.02 };
    world.near = (p, r) => Math.hypot(world.me.x - p.x, world.me.z - p.z) < r;
  }

  addTo(byArea) {
    byArea.main.push(this.wheel.group);
    byArea.hall = byArea.hall || [];
    byArea.hall.push(this.bouncer.group, this.bouncer.avatar.group);
  }

  /** The cat's spots are in the list both sides share. */
  nearWheel() { const { me } = this.world; return Math.hypot(me.x - SPOTS.WHEEL.x, me.z - SPOTS.WHEEL.z) < 2.4; }
  // ---------------- the power cut ----------------
  /** A candle stands by every ashtray, so there is one on each table. They are only lit in the dark. */
  candles() {
    const list = SPOTS.ASHTRAYS;
    const wax = new THREE.InstancedMesh(Cyl(0.022, 0.026, 0.11, 14), M('#f1e6c8', 0.6, { emissive: '#ff9a3c', emissiveIntensity: 0.35 }), list.length);
    const flame = new THREE.InstancedMesh(new THREE.ConeGeometry(0.011, 0.045, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.7, 0.55), toneMapped: false }), list.length);
    const halo = new THREE.InstancedMesh(new THREE.CircleGeometry(0.62, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glow(), color: '#ff9a3c', transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }), list.length);
    const m = new THREE.Matrix4();
    list.forEach((a, i) => { const x = a.x + 0.1, z = a.z + 0.06; wax.setMatrixAt(i, m.makeTranslation(x, a.y + 0.055, z)); flame.setMatrixAt(i, m.makeTranslation(x, a.y + 0.137, z)); halo.setMatrixAt(i, m.makeTranslation(x, a.y + 0.012, z)); });
    const g = new THREE.Group(); g.add(wax, flame, halo); g.userData.dynamic = true; g.children.forEach((o) => { o.frustumCulled = false; });
    this.world.scene.add(g);
    return g;
  }
  dark(on) { if (on && !this.darkNow) this.envBase = this.world.scene.environmentIntensity; this.darkTo = on ? 1 : 0; if (on && !this.lit) this.lit = this.candles(); }
  /** Everything that glows by electricity: lamp bulbs, neon, lit signs. The fire and the candles don't. */
  glowing() {
    const fire = this.world.room.sounds.fire;
    const seen = new Map();
    const p = V();
    const skip = new Set(); [this.lit, this.cat.group, this.bits.mesh, this.beam].forEach((g) => g.traverse((o) => skip.add(o)));
    this.world.scene.traverse((o) => {
      if (!o.material || skip.has(o)) return;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => {
        if (seen.has(m) || m.userData.shared) return;
        const lamp = m.emissive && m.emissiveIntensity > 0.05 && m.emissive.r + m.emissive.g + m.emissive.b > 0.1;
        const neon = !m.emissive && m.color && Math.max(m.color.r, m.color.g, m.color.b) > 1.05;
        if ((lamp || neon) && o.getWorldPosition(p).distanceTo(fire) > 1.8) seen.set(m, lamp ? m.emissiveIntensity : m.color.clone());
      });
    });
    return seen;
  }
  light(k, flicker) {
    if (k > 0 && !this.glow) this.glow = this.glowing();
    if (this.glow) this.glow.forEach((base, m) => { if (m.emissive) m.emissiveIntensity = base * (1 - k * 0.94); else m.color.copy(base).multiplyScalar(1 - k * 0.9); });
    if (k === 0) this.glow = null;
    this.world.room.setDark(k, flicker);
    this.world.venue.dark = k;
    this.world.scene.environmentIntensity = this.envBase * (1 - k * 0.7);
    if (this.lit) { this.lit.visible = k > 0.1; this.lit.children[2].material.opacity = 0.5 * flicker; }
  }

  nearCat() { const p = this.cat.group.position; return zoneAt(p.x, p.z) === zoneAt(this.world.me.x, this.world.me.z) && this.world.near(p, CAT_REACH); }

  catTo(i, jump = false) {
    const spot = SPOTS.CAT[i] || SPOTS.CAT[0];
    const p = this.cat.group.position;
    const path = jump ? null : this.world.pathBetween(p.x, p.z, spot.x, spot.z);
    this.cat.go(spot, path, jump || !path);
  }
  petted(id) {
    this.cat.pet = 1;
    const e = this.world.players.get(id);
    if (e && !e.table) e.avatar.play('pet', 1.4);
    const at = this.cat.group.position.clone().setY(0.45);
    for (let i = 0; i < 4; i++) this.bits.throw(at, V().set((Math.random() - 0.5) * 0.5, 0.7 + Math.random() * 0.4, (Math.random() - 0.5) * 0.5), { color: '#ff6b8b', w: 0.035, h: 0.035, life: 1.1, fall: -0.2, drag: 1 });
  }

  spin({ stop, ms }) { this.wheel.spin(stop, ms); }

  /** A winner's move: 3 to 4 seconds, and nothing waits for it. */
  victory(id, fx) {
    const e = this.world.players.get(id);
    if (!e || this.world.noShows) return;
    const av = e.avatar;
    if (!e.table) av.play(fx === 'dance' ? 'dance' : 'cheer'); else av.play('cheer');
    if (fx === 'cheer') return;
    const at = av.group.position;
    this.shows.push({ id, fx, t: 0, until: fx === 'money' ? 3 : 2.6, next: 0 });
    if (fx === 'confetti') { this.pop(at.clone().setY(1.3), 70); sfx.play('bang', { at, ref: 1.5, gain: 0.35 }); }
    if (fx === 'spotlight') sfx.play('fanfare', { at, ref: 2 });
    if (fx === 'money') sfx.play('coin', { at, ref: 2 });
  }

  pop(from, n, colors = PARTY) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.283; const s = 0.8 + Math.random() * 2.2; this.bits.throw(from, V().set(Math.cos(a) * s, 2.5 + Math.random() * 3.4, Math.sin(a) * s), { color: colors[i % colors.length] }); } }

  /** A new tier: the whole room sees it. */
  tierUp(id, tier) {
    const e = this.world.players.get(id);
    if (!e || this.world.noShows) return;
    this.shows.push({ id, fx: 'spotlight', t: 0, until: 3.6, next: 0 });
    const T = PD.TIERS.find((x) => x.id === tier) || PD.TIERS[0];
    this.pop(e.avatar.group.position.clone().setY(1.4), 90, [T.color, '#ffffff', '#ffc940']);
    sfx.play('fanfare', { at: e.avatar.group.position, ref: 2.5 });
  }

  update(now, dt) {
    const w = this.world;
    const inMain = w.venue.visible.has('main');
    if (inMain || this.wheel.spinning) this.wheel.update(now, dt, inMain);
    if (w.venue.visible.has('hall')) this.bouncer.update(dt, now, w); else { w.ropeBox.minZ = ROPE.z0; w.ropeBox.maxZ = ROPE.z1; }
    const cz = zoneAt(this.cat.group.position.x, this.cat.group.position.z);
    this.cat.group.visible = w.venue.visible.has(cz);
    this.cat.update(dt, now, w);
    if (this.darkTo !== this.darkNow) {
      this.darkNow += Math.sign(this.darkTo - this.darkNow) * Math.min(Math.abs(this.darkTo - this.darkNow), dt * (this.darkTo ? 9 : 2.2));
      if (this.darkNow === 0) this.light(0, 1);
    }
    if (this.darkNow > 0) this.light(this.darkNow, 0.86 + Math.sin(now * 0.011) * 0.07 + Math.sin(now * 0.027) * 0.07);
    let beam = null;
    this.shows = this.shows.filter((s) => {
      s.t += dt;
      const e = w.players.get(s.id);
      if (!e || s.t > s.until) return false;
      const p = e.avatar.group.position;
      if (s.fx === 'spotlight' && s.id !== w.localId) beam = { p, k: Math.min(1, s.t * 3, (s.until - s.t) * 2) };
      if (s.t < s.next) return true;
      if (s.fx === 'money') { s.next = s.t + 0.045; this.bits.throw(V().set(p.x + (Math.random() - 0.5) * 1.5, 3.6, p.z + (Math.random() - 0.5) * 1.5), V().set(0, -0.3, 0), { color: ['#7fbf7a', '#a5d29a', '#5f9f63'][Math.floor(Math.random() * 3)], w: 0.14, h: 0.07, life: 3.2, fall: 1.1, drag: 1.1 }); }
      if (s.fx === 'fireworks') { s.next = s.t + 0.5; const at = V().set(p.x + (Math.random() - 0.5) * 2.4, 2.7 + Math.random() * 0.9, p.z + (Math.random() - 0.5) * 2.4); const c = PARTY[Math.floor(Math.random() * 5)]; for (let i = 0; i < 26; i++) this.bits.throw(at, V().set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(2.6), { color: c, w: 0.03, h: 0.03, life: 0.9, fall: 1.2, drag: 2 }); sfx.play('bang', { at, ref: 1.2, gain: 0.25 }); }
      if (s.fx === 'dance') { s.next = s.t + 0.25; this.bits.throw(V().set(p.x, 1.9, p.z), V().set((Math.random() - 0.5) * 1.4, 1.2, (Math.random() - 0.5) * 1.4), { color: PARTY[Math.floor(Math.random() * 5)], w: 0.05, h: 0.05, life: 1.2, fall: 0.6 }); }
      return true;
    });
    this.beam.visible = Boolean(beam);
    if (beam) { this.beam.position.set(beam.p.x, 2.1, beam.p.z); this.beam.material.opacity = 0.2 * ease(beam.k); }
    this.bits.update(dt);
  }
}
