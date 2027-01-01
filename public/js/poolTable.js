import * as THREE from 'three';
import P from '/shared/poolPhysics.js';
import { Cyl, Ball, Rounded, TurnedSmooth } from './geo.js';
import * as TX from './textures.js';
import PD from '/shared/progressData.js';
import { ClubTable, TOP, Label, wood, brass } from './clubKit.js';

const { R, HX, HZ, POCKETS, HEAD, FOOT } = P;
const RAIL = 0.155;             // wood and cushion around the cloth
const CUSHION = 0.05;           // how deep the cushion is, nose to wood
const CUE = 1.47;
const STROKE_MS = 260;          // the cue comes forward before the balls move (server/game/pool.js counts on it)
const REST = 0.03, DRAW = 0.3; // tip to ball: at rest, and how much further a full drag takes it (m)
/** How long the cue takes from all the way back to the ball: the harder, the shorter (never longer than STROKE_MS). */
const forwardMs = (power) => STROKE_MS - 180 * power;
const WALK = 2.3;               // m/s around the table
export const BALL_COLORS = { 1: '#e8b81c', 2: '#1f4fb4', 3: '#cf2b2b', 4: '#5b2c83', 5: '#e8701c', 6: '#1c7a45', 7: '#7d1f2a', 8: '#15161a' };
export const colorOf = (n) => BALL_COLORS[n > 8 ? n - 8 : n];
const CUES = ['#a8632c', '#2f4b7c', '#7a2230', '#2b2b30', '#3e6b45', '#c49a3a'];
const UP = new THREE.Vector3(0, 1, 0);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** The direction you look in at this yaw (three.js: yaw 0 looks along −z). */
const dirOf = (yaw) => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });

/** All sixteen balls on one picture, and one draw call for the lot. */
function ballMesh() {
  const S = 256;
  const map = TX.canvasTex(S * 4, S * 2, (g) => {
    for (let n = 0; n < 16; n++) {
      const x = (n % 4) * S, y = Math.floor(n / 4) * (S / 2), h = S / 2;
      g.save();
      g.beginPath(); g.rect(x, y, S, h); g.clip();
      g.fillStyle = n === 0 || n > 8 ? '#f6f1e2' : colorOf(n); g.fillRect(x, y, S, h);
      if (n > 8) { g.fillStyle = colorOf(n); g.fillRect(x, y + h * 0.27, S, h * 0.46); }
      if (n === 0) { g.fillStyle = '#c4202c'; [[0.25, 0.5], [0.75, 0.5], [0, 0.5], [0.5, 0.5], [1, 0.5]].forEach(([u, v]) => { g.beginPath(); g.arc(x + u * S, y + v * h, 3.4, 0, 7); g.fill(); }); } else {
        [0.25, 0.75].forEach((u) => {
          g.fillStyle = '#f9f6ec'; g.beginPath(); g.arc(x + u * S, y + h / 2, 19, 0, 7); g.fill();
          g.fillStyle = '#14151a'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `800 ${n > 9 ? 22 : 27}px Inter, "Segoe UI", sans-serif`; g.fillText(String(n), x + u * S, y + h / 2 + 1);
          if (n === 6 || n === 9) g.fillRect(x + u * S - 7, y + h / 2 + 12, 14, 2.4);
        });
      }
      g.restore();
    }
  });
  const geo = Ball(R, 28, 20);
  const cell = new Float32Array(16 * 2);
  for (let n = 0; n < 16; n++) { cell[n * 2] = (n % 4) / 4; cell[n * 2 + 1] = 1 - (Math.floor(n / 4) + 1) / 4; }
  geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cell, 2));
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.12, metalness: 0, envMapIntensity: 1.1, color: '#dedad2' });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aCell;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vMapUv * 0.25 + aCell;');
  };
  m.customProgramCacheKey = () => 'pool-balls';
  const mesh = new THREE.InstancedMesh(geo, m, 16);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.userData.dynamic = true;
  return mesh;
}

/** Soft dark spots where the balls touch the cloth. */
function contactMesh() {
  const map = TX.canvasTex(64, 64, (g) => {
    const f = g.createRadialGradient(32, 32, 3, 32, 32, 31);
    f.addColorStop(0, 'rgba(0,0,0,.85)'); f.addColorStop(0.4, 'rgba(0,0,0,.42)'); f.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = f; g.fillRect(0, 0, 64, 64);
  });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }), 16);
  mesh.frustumCulled = false;
  mesh.userData.dynamic = true;
  mesh.renderOrder = 1;
  return mesh;
}

/** The edge of the opening in the wooden frame: the cloth, the cushions and the six holes together. */
function opening(grow = 0) {
  const X = HX + CUSHION + grow, Z = HZ + CUSHION + grow;
  const far = (a) => {
    const c = Math.cos(a), s = Math.sin(a);
    let best = Math.min(Math.abs(c) > 1e-6 ? X / Math.abs(c) : 9, Math.abs(s) > 1e-6 ? Z / Math.abs(s) : 9);
    POCKETS.forEach((p) => {
      const b = p.x * c + p.z * s;
      const r = p.r + 0.006 + grow;
      const d = b * b - (p.x * p.x + p.z * p.z - r * r);
      if (d > 0) best = Math.max(best, b + Math.sqrt(d));
    });
    return [c * best, s * best];
  };
  const pts = [];
  for (let i = 0; i < 720; i++) pts.push(far((i / 720) * Math.PI * 2));
  return pts;
}
const shapeOf = (pts) => new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
/** A flat shape (drawn in x, −z) lying on its back, `h` thick. */
function slab(shape, h, bevel = 0) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 10 });
  return g.rotateX(-Math.PI / 2);
}

function cueMesh(color) {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color, roughness: 0.3 });
  const maple = new THREE.MeshStandardMaterial({ color: '#dcb981', roughness: 0.35 });
  const ivory = new THREE.MeshStandardMaterial({ color: '#f3ecdb', roughness: 0.4 });
  const tip = new THREE.MeshStandardMaterial({ color: '#3b6ea8', roughness: 0.9 });
  const part = (r0, r1, a, b, m) => { const x = new THREE.Mesh(Cyl(r1, r0, b - a, 14), m); x.rotation.x = Math.PI / 2; x.position.z = (a + b) / 2; x.castShadow = true; g.add(x); };
  // The tip is at z = 0, the butt at z = CUE.
  part(0.0062, 0.0064, 0, 0.008, tip);
  part(0.0064, 0.0066, 0.008, 0.032, ivory);
  part(0.0066, 0.0108, 0.032, 0.74, maple);
  part(0.0108, 0.0112, 0.74, 0.755, ivory);
  part(0.0112, 0.0148, 0.755, CUE - 0.02, dark);
  part(0.0148, 0.0146, CUE - 0.02, CUE, ivory);
  // Cylinders point their top along −z here: swap the radii back.
  g.children.forEach((m) => m.rotation.set(-Math.PI / 2, 0, 0));
  g.userData.dynamic = true;
  g.userData.mats = { dark, maple, house: [`#${maple.color.getHexString()}`, color] };
  return g;
}
/** The cue from your locker: its shaft and its butt. */
function paintCue(cue, id) {
  const U = cue.userData;
  if (U.cue === id) return;
  U.cue = id;
  const c = PD.cosmetic(id);
  const own = c && c.slot === 'cue' && c.id !== PD.DEFAULTS.cue;
  U.mats.maple.color.set(own ? c.look.a : U.mats.house[0]); U.mats.dark.color.set(own ? c.look.b : U.mats.house[1]);
}

/**
 * The pool table. The balls follow a recording of the shot (server) or, for the shooter, the same
 * shot worked out here in the same moment; both use server/game/poolPhysics.js.
 */
export class PoolTable3D extends ClubTable {
  constructor(scene, center) {
    super(scene, 'pool', center, { reach: 2.2 });
    this.stands = true;      // nobody sits here
    this.radius = HX + RAIL;
    const at = (x, z) => ({ x: center.x + x, z: center.z + z * (HZ + RAIL + 0.42), yaw: z > 0 ? 0 : Math.PI });
    this.seats = [at(-0.72, 1), at(0.72, -1), at(0.72, 1), at(-0.72, -1)];
    this.bodies = this.seats.map((s) => ({ x: s.x, z: s.z, yaw: s.yaw, speed: 0 }));
    this.recs = new Map();   // shot id → recording
    this.balls = Array.from({ length: 16 }, (_, n) => ({ n, on: false, x: 0, y: 0, z: 0, q: new THREE.Quaternion().setFromEuler(new THREE.Euler(n * 1.7, n * 2.3, n)), hint: 0, dx: 0, dz: 0 }));
    this.shot = null;        // what is rolling: { rec, t0, own, sounds }
    this.aims = {};          // seat → how they are aiming, as they send it
    this.mine = { yaw: 0, pull: 0, side: 0, top: 0, lift: 0, x: HEAD, z: 0, legal: true };
    this.strokes = {};       // seat → the stroke being played
    this.help = 'short';
    this.build();
  }

  get lookDown() { return -0.42; }
  collider() { const x = HX + RAIL + 0.04, z = HZ + RAIL + 0.04; return { minX: this.center.x - x, maxX: this.center.x + x, minZ: this.center.z - z, maxZ: this.center.z + z }; }

  // ---------------- building ----------------
  build() {
    const frameWood = wood('#8a5a34', [1.2, 1.2]);
    const cloth = new THREE.MeshStandardMaterial({ map: TX.canvasTex(1024, 512, (g, W, H) => {
      g.fillStyle = '#0f5a5c'; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 26000; i++) { g.fillStyle = `rgba(${TX.rand() > 0.5 ? '190,255,240' : '0,20,24'},${0.03 + TX.rand() * 0.05})`; g.fillRect(TX.rand() * W, TX.rand() * H, 2 + TX.rand() * 5, 1); } // the nap runs along the table
      g.strokeStyle = 'rgba(235,255,250,.34)'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(W / 4, 0); g.lineTo(W / 4, H); g.stroke();
      g.fillStyle = 'rgba(8,16,18,.7)'; [[0.75, 0.5], [0.25, 0.5]].forEach(([u, v]) => { g.beginPath(); g.arc(u * W, v * H, 3.4, 0, 7); g.fill(); });
    }), roughness: 0.97, envMapIntensity: 0.25 });
    cloth.userData.plain = true;
    const S = this.statics;
    const add = (geo, m, x = 0, y = 0, z = 0, cast = false) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = cast; o.receiveShadow = true; S.add(o); return o; };

    // The cloth, with the six holes cut out of it.
    const bed = new THREE.Shape([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => new THREE.Vector2(a * (HX + CUSHION + 0.01), b * (HZ + CUSHION + 0.01))));
    POCKETS.forEach((p) => { const h = new THREE.Path(); h.absarc(p.x, -p.z, p.r, 0, Math.PI * 2, true); bed.holes.push(h); });
    const bg = new THREE.ShapeGeometry(bed, 24);
    const uv = bg.attributes.uv, pos = bg.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) + HX) / (2 * HX), (pos.getY(i) + HZ) / (2 * HZ));
    bg.rotateX(-Math.PI / 2);
    add(bg, cloth, 0, TOP, 0);

    // Six cushions, cut exactly where the physics has them.
    const green = new THREE.MeshStandardMaterial({ color: '#0b4a4b', roughness: 0.95, envMapIntensity: 0.25 });
    green.userData.keep = true;
    P.WALLS.filter((w) => !w.jaw).forEach((w) => {
      const jaws = [[w.ax, w.az], [w.bx, w.bz]].map(([x, z]) => P.WALLS.find((j) => j.jaw && Math.hypot(j.ax - x, j.az - z) < 1e-6));
      const back = (j) => { const k = CUSHION / Math.abs(j.tx * w.nx + j.tz * w.nz); return [j.ax + j.tx * k, j.az + j.tz * k]; };
      const [a, b] = jaws.map(back);
      const pts = [[w.ax, w.az], [w.bx, w.bz], b, a];
      const area = pts.reduce((s, p, i) => { const q = pts[(i + 1) % 4]; return s + p[0] * -q[1] + q[0] * p[1]; }, 0);
      add(slab(shapeOf(area > 0 ? pts : pts.reverse()), 0.03, 0.004), green, 0, TOP + 0.012, 0);
    });

    // The wooden frame around it, with diamonds; an apron and four heavy legs under it.
    const X = HX + RAIL, Z = HZ + RAIL, r = 0.07;
    const frame = new THREE.Shape();
    frame.moveTo(-X + r, -Z); frame.lineTo(X - r, -Z); frame.quadraticCurveTo(X, -Z, X, -Z + r); frame.lineTo(X, Z - r); frame.quadraticCurveTo(X, Z, X - r, Z); frame.lineTo(-X + r, Z); frame.quadraticCurveTo(-X, Z, -X, Z - r); frame.lineTo(-X, -Z + r); frame.quadraticCurveTo(-X, -Z, -X + r, -Z);
    frame.holes.push(new THREE.Path(opening(0.004).map(([x, z]) => new THREE.Vector2(x, -z)).reverse()));
    const fg = slab(frame, 0.052, 0.004);
    const fuv = fg.attributes.uv; for (let i = 0; i < fuv.count; i++) fuv.setXY(i, fuv.getX(i) * 0.9, fuv.getY(i) * 0.9);
    add(fg, frameWood, 0, TOP - 0.006, 0, true);
    const pearl = new THREE.MeshStandardMaterial({ color: '#efe9d8', roughness: 0.25 });
    const dot = (x, z) => add(Cyl(0.0065, 0.0065, 0.002, 12), pearl, x, TOP + 0.0505, z);
    [-3, -2, -1, 1, 2, 3].forEach((i) => [-1, 1].forEach((s) => dot((i * HX) / 4, s * (HZ + 0.1))));
    [-1, 0, 1].forEach((i) => [-1, 1].forEach((s) => dot(s * (HX + 0.1), (i * HZ) / 2)));
    const side = (w, d, x, z) => add(Rounded(w, 0.19, d, 2, 0.02), frameWood, x, TOP - 0.1, z, true);
    side(2 * X - 0.05, 0.035, 0, Z - 0.05); side(2 * X - 0.05, 0.035, 0, -Z + 0.05); side(0.035, 2 * Z - 0.13, X - 0.05, 0); side(0.035, 2 * Z - 0.13, -X + 0.05, 0);
    add(Rounded(2 * X - 0.3, 0.02, 2 * Z - 0.3, 1, 0.005), new THREE.MeshStandardMaterial({ color: '#17100b', roughness: 0.9 }), 0, TOP - 0.19, 0);
    const leg = TurnedSmooth([[0.001, 0], [0.085, 0], [0.09, 0.04], [0.06, 0.09], [0.075, 0.2], [0.05, 0.34], [0.085, 0.5], [0.095, 0.6], [0.001, 0.602]], 26, 30);
    [-1, 1].forEach((a) => [-1, 1].forEach((b) => add(leg, frameWood, a * (X - 0.24), 0, b * (Z - 0.2), true)));

    // Leather pockets hanging in the holes.
    const leather = new THREE.MeshStandardMaterial({ map: TX.leather('#4a2b17'), roughness: 0.6, side: THREE.DoubleSide });
    const black = new THREE.MeshStandardMaterial({ color: '#0a0806', roughness: 1, side: THREE.DoubleSide });
    POCKETS.forEach((p) => {
      add(TurnedSmooth([[0.02, -0.15], [p.r * 0.8, -0.12], [p.r + 0.001, -0.03], [p.r + 0.002, 0.0]], 24, 16), black, p.x, TOP - 0.002, p.z);
      add(TurnedSmooth([[0.001, -0.2], [0.05, -0.19], [p.r + 0.012, -0.12], [p.r + 0.008, -0.05]], 20, 16), leather, p.x, TOP - 0.02, p.z);
    });
    // Chalk on the rail.
    const blue = new THREE.MeshStandardMaterial({ color: '#2f6fb3', roughness: 0.95 });
    [[0.3, HZ + 0.118], [-0.95, -HZ - 0.118]].forEach(([x, z]) => add(Rounded(0.022, 0.02, 0.022, 1, 0.002), blue, x, TOP + 0.06, z));

    // The lamp: three shades on a brass bar. Out of the way when you look from above.
    this.lamp = new THREE.Group();
    this.lamp.userData.dynamic = true;
    const gold = brass();
    const shade = new THREE.MeshStandardMaterial({ color: '#14614f', roughness: 0.35, side: THREE.DoubleSide, emissive: '#0c3a2c', emissiveIntensity: 0.5 });
    const put = (geo, m, x, y, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, 0); o.rotation.z = rz; this.lamp.add(o); };
    put(Cyl(0.014, 0.014, 2.1, 12), gold, 0, 0.3, Math.PI / 2);
    [-0.78, 0, 0.78].forEach((x) => {
      put(Cyl(0.05, 0.24, 0.17, 28, 1, true), shade, x, 0.1);
      put(Cyl(0.012, 0.05, 0.12, 12), gold, x, 0.24);
      put(Ball(0.055, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.2, 2.9), toneMapped: false }), x, 0.06);
    });
    [-0.6, 0.6].forEach((x) => put(Cyl(0.004, 0.004, 2.2, 6), gold, x, 1.4));
    this.lamp.position.y = TOP + 1.16;
    this.root.add(this.lamp);

    // The rack on the west wall and its cues. Yours leaves it when you join.
    this.rackAt = { x: -34.93 - this.center.x, z: 1.1 };
    const rx = this.rackAt.x;
    [[1.5, 0.05], [0.42, 0.09]].forEach(([y, d]) => add(Rounded(d, 0.07, 1.02, 2, 0.012), frameWood, rx + d / 2, y, this.rackAt.z, true));
    [4, 5].forEach((i) => { const c = cueMesh(CUES[i]); this.hang(c, i); c.userData.dynamic = false; S.add(c); });
    this.cues = [0, 1, 2, 3].map((i) => { const c = cueMesh(CUES[i]); this.root.add(c); return c; });

    this.ballMesh = ballMesh();
    this.contacts = contactMesh();
    this.root.add(this.contacts, this.ballMesh);

    // The triangle.
    const t = new THREE.Group();
    const L = 5 * 2 * R + 0.032;
    [0, 1, 2].forEach((i) => { const a = (i / 3) * Math.PI * 2; const b = new THREE.Mesh(Rounded(0.014, 0.04, L, 2, 0.004), frameWood); const q = L * 0.2887; b.position.set(Math.cos(a) * q, 0, Math.sin(a) * q); b.rotation.y = -a; b.castShadow = true; t.add(b); });
    t.userData.dynamic = true;
    this.triangle = t;
    this.root.add(t);

    // Aiming help: two lines, the ghost ball, and the arrow over a called pocket.
    const line = (color, n = 2) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false })); l.frustumCulled = false; l.userData.dynamic = true; l.visible = false; l.renderOrder = 3; this.root.add(l); return l; };
    this.lines = { aim: line('#ffffff'), ball: line('#ffd35a'), cue: line('#9fe8ff') };
    const ringMat = (c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false });
    this.ghost = new THREE.Mesh(new THREE.RingGeometry(R * 0.9, R, 40).rotateX(-Math.PI / 2), ringMat('#ffffff'));
    this.hand = new THREE.Mesh(new THREE.RingGeometry(R * 1.25, R * 1.6, 40).rotateX(-Math.PI / 2), ringMat('#4be08a'));
    this.arrow = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.09, 4).rotateX(Math.PI), ringMat('#ffc940'));
    [this.ghost, this.hand, this.arrow].forEach((m) => { m.userData.dynamic = true; m.visible = false; m.renderOrder = 3; this.root.add(m); });
    this.label = new Label(this.root, 0.1);
  }

  hang(c, i) { c.position.set(this.rackAt.x + 0.055, 1.83, this.rackAt.z - 0.42 + i * 0.168); c.rotation.set(Math.PI / 2, 0, 0); }
  /** Hands of your own on the cue (first person), made by world.js. */
  setHands(hands) { this.hands = hands; hands.forEach((h) => { h.visible = false; h.userData.dynamic = true; this.root.add(h); }); }

  // ---------------- the state ----------------
  get g() { return this.view && this.view.game; }
  shooter(v = this.view) { return v && v.phase === 'shoot' && v.game ? v.game.turn : -1; }
  myShot() { const k = this.mySeat(); return k >= 0 && this.shooter() === k && this.ready() && !this.shot; }
  /** Put the cue ball down first? */
  placing() { return this.myShot() && Boolean(this.g.inHand) && !this.placed; }
  onTable() { return this.balls.filter((b) => b.on).map((b) => ({ n: b.n, x: b.x, z: b.z })); }
  cueBall() { return this.balls[0]; }

  layout(v, instant) {
    const g = v.game;
    this.help = v.help;
    if (this.shot && !instant && !this.shot.over) this.finishShot();
    if (instant) { this.shot = null; this.strokes = {}; this.racking = null; }
    if (!g) { this.balls.forEach((b) => { b.on = false; }); this.fresh(null); return; }
    const on = new Map(g.balls.map(([n, x, z]) => [n, [x, z]]));
    this.balls.forEach((b) => {
      const p = on.get(b.n);
      b.on = Boolean(p);
      b.falling = null;
      if (p) { [b.x, b.z] = p; b.y = 0; b.dx = b.dz = 0; }
    });
    this.fresh(g);
  }

  /** A new shot to take: nothing chosen yet. */
  fresh(g) {
    const key = g && this.view.phase === 'shoot' ? `${g.frame}|${g.turn}|${this.view.events.length ? this.view.events.reduce((m, e) => (e.t === 'turn' ? e.seq : m), 0) : 0}` : null;
    if (key === this.turnKey) { if (g && g.inHand && this.placed) { const c = this.cueBall(); this.mine.x = c.x; this.mine.z = c.z; } return; }
    this.turnKey = key;
    this.placed = false;
    this.aims = {};
    if (!key) return;
    const c = this.cueBall();
    Object.assign(this.mine, { pull: 0, side: 0, top: 0, lift: 0, x: c.x, z: c.z, legal: true });
    if (g.turn === this.mySeat()) { this.mine.yaw = this.firstAim(g); this.aimSet = true; }
  }

  /** Where to look first: at the rack, the 8, or the nearest ball that counts. */
  firstAim(g) {
    const c = this.cueBall();
    if (g.lag) return -Math.PI / 2;
    const team = g.teams[g.team] || {};
    const mine = this.balls.filter((b) => b.on && b.n && (g.onEight ? b.n === 8 : g.isBreak ? b.x < FOOT + 0.01 : !team.group ? b.n !== 8 : (b.n < 8 ? 'solid' : b.n > 8 ? 'stripe' : '') === team.group));
    const b = mine.sort((p, q) => Math.hypot(p.x - c.x, p.z - c.z) - Math.hypot(q.x - c.x, q.z - c.z))[0];
    return b ? Math.atan2(-(b.x - c.x), -(b.z - c.z)) : -Math.PI / 2;
  }

  // ---------------- playing steps ----------------
  sound(name, x, z, o = {}) { this.onSound(name, this.world(new THREE.Vector3(x, TOP, z)), o); }

  play(ev, ms) {
    const now = performance.now();
    switch (ev.t) {
      case 'rack': {
        const order = this.state.game ? this.state.game.balls : [];
        this.shot = null;
        this.balls.forEach((b) => { b.on = false; b.falling = null; });
        this.racking = { t0: now, ms: ms * 0.92, order, seen: 0 };
        this.sound('poolReturn', FOOT, HZ, { gain: 0.6 });
        break;
      }
      case 'shot': this.playShot(ev, now); break;
      case 'spot': { const g = this.state.game; const p = g && g.balls.find((b) => b[0] === ev.n); const b = this.balls[ev.n]; if (p) { b.on = true; b.x = p[1]; b.z = p[2]; b.y = 0; b.falling = null; this.sound('poolClick', b.x, b.z, { strength: 0.2 }); } break; }
      case 'call': this.sound('tap', POCKETS[ev.pocket].x, POCKETS[ev.pocket].z); break;
      case 'match': this.sound('cheer', 0, 0); break;
      default: break;
    }
  }

  /** The recording of a shot arrives apart from the state. */
  addRec(rec) {
    const b = rec.tracks;
    const all = new Int16Array(b instanceof ArrayBuffer ? b : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    const tracks = {};
    let from = 0;
    rec.parts.forEach(([n, len]) => { tracks[n] = all.subarray(from, from + len); from += len; });
    this.recs.set(rec.id, { ...rec, tracks });
    if (this.recs.size > 6) this.recs.delete(this.recs.keys().next().value);
  }

  playShot(ev, now) {
    const rec = this.recs.get(ev.shot);
    if (!rec) return; // joined in the middle of it: the next state shows how it ended
    const own = this.shot && this.shot.own;
    if (own) {
      // Already rolling here: carry on with the server's version, sliding over any difference.
      const t = now - this.shot.t0;
      const o = {};
      this.balls.forEach((b) => {
        const k = rec.tracks[b.n];
        if (!k || !b.on) return;
        P.sample(k, t, o);
        b.dx += b.x - o.x; b.dz += b.z - o.z; b.hint = 0;
      });
      this.shot.rec = rec;
      this.shot.own = false;
      return;
    }
    const hit = now + Math.max(0, STROKE_MS - Math.max(0, this.serverNow() - ev.at));
    this.swing(ev.seat, { yaw: Math.atan2(-ev.ax, -ev.az), power: ev.power, lift: ev.lift, side: ev.side, top: ev.top }, now, hit, this.aims[ev.seat] ? this.aims[ev.seat].pull : 0);
    this.begin(rec, hit, ev, false);
  }

  begin(rec, t0, ev, own) {
    this.balls.forEach((b) => { b.hint = 0; b.dx = b.dz = 0; });
    this.shot = { rec, t0, own, next: 0, over: false, power: ev.power, struck: false };
  }

  /** Your own shot, this very moment: the answer of the server comes later and is nearly always the same. */
  fire(shot) {
    const v = this.view;
    const balls = this.onTable();
    const res = P.simulate(balls, shot, { swerve: v.swerve });
    const now = performance.now();
    const hit = now + forwardMs(shot.power);
    this.swing(this.mySeat(), { yaw: this.mine.yaw, power: shot.power, lift: shot.lift, side: shot.side, top: shot.top }, now, hit, this.mine.pull);
    this.begin(res, hit, shot, true);
  }
  /** The cue comes forward by itself and meets the ball at `hit`. drawn: how far back it is now (0…1). */
  swing(k, shot, now, hit, drawn) {
    const from = REST + (drawn > 0.02 ? drawn : Math.sqrt(shot.power)) * DRAW;
    this.strokes[k] = { ...shot, t0: now, hit, ms: forwardMs(shot.power), from, start: REST + drawn * DRAW };
  }
  /** The server said no. */
  undo() { this.shot = null; this.strokes = {}; if (this.view) this.layout(this.view, true); }

  finishShot() { if (this.shot) this.shot.over = true; this.shot = null; }

  // ---------------- every frame ----------------
  update(now, dt) {
    super.update(now, dt);
    this.time = now;
    if (this.shot) this.roll(now, dt);
    if (this.racking) this.rackUp(now);
    this.moveBodies(dt);
    this.drawBalls(now, dt);
    this.drawCues(now, dt);
    this.drawHelp(now);
  }

  roll(now, dt) {
    const s = this.shot;
    const t = now - s.t0;
    if (t < 0) return;
    if (!s.struck) { s.struck = true; const c = this.cueBall(); this.sound('poolTip', c.x, c.z, { strength: s.power }); }
    const o = this.tmp || (this.tmp = {});
    const q = this.tmpQ2 || (this.tmpQ2 = new THREE.Quaternion());
    const axis = this.tmpV || (this.tmpV = new THREE.Vector3());
    const fade = Math.exp(-dt * 9);
    this.balls.forEach((b) => {
      const k = s.rec.tracks[b.n];
      if (!k || !b.on || b.falling) return;
      b.hint = P.sample(k, t, o, b.hint);
      b.dx *= fade; b.dz *= fade;
      b.x = o.x + b.dx; b.z = o.z + b.dz; b.y = o.y;
      const w = Math.hypot(o.wx, o.wy, o.wz);
      if (w > 0.02) b.q.premultiply(q.setFromAxisAngle(axis.set(o.wx / w, o.wy / w, o.wz / w), Math.min(w * dt, 2.6)));
      const end = k[k.length - P.FIELDS];
      if (t >= end) {
        const d = s.rec.down.find((x) => x.n === b.n);
        if (d) b.falling = { t0: now, x: b.x, z: b.z, p: POCKETS[d.pocket] };
        else if (s.rec.off.includes(b.n)) b.on = false;
      }
    });
    const list = s.rec.sounds;
    while (s.next < list.length && list[s.next][0] <= t) {
      const [, kind, v, x, z] = list[s.next++];
      if (kind === 'ball') this.sound('poolClick', x, z, { strength: Math.min(1, v / 5) });
      else if (kind === 'rail') this.sound('poolRail', x, z, { strength: Math.min(1, v / 4) });
      else if (kind === 'pocket') { this.sound('poolPocket', x, z, { strength: Math.min(1, v / 4) }); } else this.sound('thunk', x, z, {});
    }
  }

  rackUp(now) {
    const k = this.racking;
    const u = (now - k.t0) / k.ms;
    // The balls drop into the triangle, it slides up to the spot, and lifts away.
    const slide = 1 - Math.min(1, Math.max(0, (u - 0.55) / 0.2));
    k.order.forEach(([n, x, z], i) => {
      const b = this.balls[n];
      const a = Math.min(1, Math.max(0, (u - 0.04 - i * 0.03) / 0.07));
      b.on = a > 0;
      b.x = x - (n ? slide * 0.14 : 0); b.z = z; b.y = (1 - a * a) * 0.14; b.dx = b.dz = 0;
      if (a >= 1 && i >= k.seen) { k.seen = i + 1; if (i) this.sound('poolClick', b.x, b.z, { strength: 0.12 }); }
    });
    const T = this.triangle;
    T.visible = u < 1;
    const up = Math.min(1, Math.max(0, (u - 0.8) / 0.2));
    T.position.set(FOOT + 4 * R * 1.155 - slide * 0.14, TOP + 0.022 + up * up * 0.5, 0);
    if (u >= 1) this.racking = null;
  }

  drawBalls(now, dt) {
    const m = this.tmpM || (this.tmpM = new THREE.Matrix4());
    const v = this.tmpP || (this.tmpP = new THREE.Vector3());
    const one = this.tmpS || (this.tmpS = new THREE.Vector3(1, 1, 1));
    const flat = this.tmpF || (this.tmpF = new THREE.Vector3());
    const id = this.tmpI || (this.tmpI = new THREE.Quaternion());
    const placing = this.placing();
    this.balls.forEach((b) => {
      let { x, y, z } = b;
      let show = b.on;
      if (b.n === 0 && placing) { x = this.mine.x; z = this.mine.z; y = 0.004; }
      else if (b.n === 0 && show && this.shooter() >= 0 && this.g.inHand && this.aims[this.shooter()] && !this.shot) { const a = this.aims[this.shooter()]; x = a.x; z = a.z; }
      if (b.falling) { // over the edge and down into the leather
        const f = b.falling, t = (now - f.t0) / 1000;
        const k = Math.min(1, t * 5);
        x = f.x + (f.p.x - f.x) * k; z = f.z + (f.p.z - f.z) * k; y = -4.9 * t * t;
        if (y < -0.16) { b.on = false; b.falling = null; show = false; }
      }
      flat.setScalar(show ? 1 : 0);
      m.compose(v.set(x, TOP + R + y, z), b.q, flat);
      this.ballMesh.setMatrixAt(b.n, m);
      const s = show && !b.falling ? Math.max(0, 1 - y * 5) * R * 3.1 : 0;
      m.compose(v.set(x, TOP + 0.0015, z), id, one.set(s, 1, s));
      this.contacts.setMatrixAt(b.n, m);
    });
    this.ballMesh.instanceMatrix.needsUpdate = true;
    this.contacts.instanceMatrix.needsUpdate = true;
  }

  /** Where somebody is aiming: you, or what they last sent. */
  aimOf(k) {
    if (k === this.mySeat()) return this.mine;
    const a = this.aims[k];
    const c = this.cueBall();
    if (!a) return { yaw: this.shooterYaw ?? this.firstAim(this.g), pull: 0, lift: 0, side: 0, top: 0, x: c.x, z: c.z };
    return a;
  }
  /** Somebody else's cue, ten times a second. */
  aimFrom({ seat, a, pull, x, z, lift }) {
    const old = this.aims[seat];
    this.aims[seat] = old ? Object.assign(old, { toYaw: a, toPull: pull, toX: x, toZ: z, lift }) : { yaw: a, toYaw: a, pull, toPull: pull, x, z, toX: x, toZ: z, lift, side: 0, top: 0 };
  }

  drawCues(now, dt) {
    const turn = this.shooter();
    const k14 = Math.min(1, dt * 12);
    Object.values(this.aims).forEach((a) => { a.yaw += wrap(a.toYaw - a.yaw) * k14; a.pull += (a.toPull - a.pull) * k14; a.x += (a.toX - a.x) * k14; a.z += (a.toZ - a.z) * k14; });
    if (this.hands) this.hands.forEach((h) => { h.visible = false; });
    this.cues.forEach((cue, k) => {
      const s = this.state && this.state.seats[k];
      if (!s) { this.hang(cue, k); cue.visible = true; paintCue(cue, null); return; }
      if (this.look) paintCue(cue, this.look(k).cue);
      const st = this.strokes[k];
      const aiming = st || (k === turn && !this.shot && !(k === this.mySeat() && this.placing()) && !this.racking);
      if (aiming) {
        const a = st || this.aimOf(k);
        const c = this.cueBall();
        const base = st && this.struckFrom ? this.struckFrom : { x: a.x ?? c.x, z: a.z ?? c.z };
        let pull = REST + (a.pull || 0) * DRAW;
        if (st) {
          const t = now - st.hit;
          if (t < -st.ms) pull = st.start + (st.from - st.start) * Math.min(1, (now - st.t0) / Math.max(1, st.hit - st.ms - st.t0)); // others: still drawing back
          else if (t < 0) { const u = (t + st.ms) / st.ms; pull = st.from * (1 - u * u); } // faster and faster, to the ball
          else pull = -(0.02 + 0.06 * st.power) * (1 - Math.exp(-t / 50)); // and a little through it
          if (t > 570) { delete this.strokes[k]; }
        } else if (k !== this.mySeat() || !a.pull) pull += Math.sin(now * 0.0021) * 0.006;
        if (!st) this.struckFrom = { x: base.x, z: base.z };
        this.poseCue(cue, base, a, pull, k);
        cue.visible = true;
      } else {
        // Standing by: the cue upright beside you, its butt on the floor.
        const b = this.bodies[k];
        const sx = Math.cos(b.yaw) * 0.3 - Math.sin(b.yaw) * 0.16, sz = -Math.sin(b.yaw) * 0.3 - Math.cos(b.yaw) * 0.16;
        cue.position.set(b.x + sx - this.center.x, CUE + 0.01, b.z + sz - this.center.z);
        cue.rotation.set(Math.PI / 2, 0, 0);
        cue.visible = k !== this.mySeat() || this.overhead;
      }
    });
  }

  /** How steep the cue has to be to clear the rail behind the cue ball, and no flatter than you asked. */
  slope(p, yaw, lift) {
    const d = dirOf(yaw);
    const back = Math.min(d.x > 1e-4 ? (p.x + HX) / d.x : d.x < -1e-4 ? (p.x - HX) / d.x : 9, d.z > 1e-4 ? (p.z + HZ) / d.z : d.z < -1e-4 ? (p.z - HZ) / d.z : 9);
    return Math.max(0.045, Math.atan2(0.034, Math.max(0.02, back)), 2 * Math.atan(lift * 0.57735));
  }
  poseCue(cue, p, a, pull, k) {
    const d = dirOf(a.yaw);
    const tilt = this.slope(p, a.yaw, a.lift || 0);
    const off = R * P.MAX_TIP;
    const side = (a.side || 0) * off, top = (a.top || 0) * off;
    const back = R + pull;
    const c = Math.cos(tilt), s = Math.sin(tilt);
    cue.position.set(p.x - d.x * back * c - d.z * side, TOP + R + top * c + back * s, p.z - d.z * back * c + d.x * side);
    cue.rotation.set(-tilt, a.yaw, 0, 'YXZ');
    cue.rotation.order = 'YXZ';
    if (k === this.mySeat() && this.hands && !this.overhead) {
      // The bridge on the cloth, and the other hand on the butt.
      const [l, r] = this.hands;
      const b = 0.2;
      l.visible = true;
      l.position.set(p.x - d.x * b - d.z * (side - 0.012), TOP + 0.014, p.z - d.z * b + d.x * (side - 0.012));
      l.rotation.set(-Math.PI / 2 + 0.16, 0, a.yaw + 0.25, 'YXZ'); l.rotation.order = 'YXZ'; l.rotation.set(-Math.PI / 2 + 0.16, a.yaw + 0.25, 0);
      r.visible = true;
      const h = 1.12 + pull;
      r.position.set(p.x - d.x * h * c, TOP + R + h * s - 0.03, p.z - d.z * h * c);
      r.rotation.order = 'YXZ'; r.rotation.set(-0.4, a.yaw, 0);
    }
  }

  // ---------------- people ----------------
  /** Where this player stands right now (x, z in the room, and which way they face). */
  pose(k) { return this.bodies[k]; }
  /** Behind the cue ball, off the table; everybody else keeps their place by the rail. */
  target(k) {
    const home = this.seats[k];
    if (k !== this.shooter() || this.racking) return home;
    const a = this.aimOf(k);
    const d = dirOf(a.yaw);
    const X = HX + RAIL + 0.3, Z = HZ + RAIL + 0.3;
    const px = a.x ?? this.cueBall().x, pz = a.z ?? this.cueBall().z;
    const out = Math.min(d.x > 1e-4 ? (px + X) / d.x : d.x < -1e-4 ? (px - X) / d.x : 9, d.z > 1e-4 ? (pz + Z) / d.z : d.z < -1e-4 ? (pz - Z) / d.z : 9);
    const t = Math.max(0.78, out);
    return { x: this.center.x + px - d.x * t, z: this.center.z + pz - d.z * t, yaw: a.yaw };
  }
  /** Walk around the table, never across it. */
  moveBodies(dt) {
    const X = HX + RAIL + 0.3, Z = HZ + RAIL + 0.3;
    this.seats.forEach((home, k) => {
      const b = this.bodies[k];
      if (!this.state || !this.state.seats[k]) { Object.assign(b, { x: home.x, z: home.z, yaw: home.yaw, speed: 0 }); return; }
      const to = this.target(k);
      const lx = b.x - this.center.x, lz = b.z - this.center.z, tx = to.x - this.center.x, tz = to.z - this.center.z;
      let gx = tx, gz = tz;
      const crosses = (ax, az, bx, bz) => { for (let i = 1; i < 12; i++) { const u = i / 12; if (Math.abs(ax + (bx - ax) * u) < X - 0.06 && Math.abs(az + (bz - az) * u) < Z - 0.06) return true; } return false; };
      if (crosses(lx, lz, tx, tz)) {
        // By way of the corners: the shorter way round.
        const C = [[X, Z], [X, -Z], [-X, -Z], [-X, Z]];
        let best = Infinity;
        C.forEach(([cx, cz], i) => {
          if (crosses(lx, lz, cx, cz)) return;
          const first = Math.hypot(cx - lx, cz - lz);
          [[i], [i, (i + 1) % 4], [i, (i + 3) % 4]].forEach((way) => {
            const last = C[way[way.length - 1]];
            if (crosses(last[0], last[1], tx, tz)) return;
            const len = first + (way.length > 1 ? Math.hypot(last[0] - cx, last[1] - cz) : 0) + Math.hypot(tx - last[0], tz - last[1]);
            if (len < best && first > 0.05) { best = len; gx = cx; gz = cz; }
          });
        });
      }
      const dx = gx - lx, dz = gz - lz;
      const d = Math.hypot(dx, dz);
      const v = Math.min(WALK, d * 7);
      const step = Math.min(d, v * dt);
      if (d > 1e-4) { b.x += (dx / d) * step; b.z += (dz / d) * step; }
      b.speed += ((d > 0.03 ? v : 0) - b.speed) * Math.min(1, dt * 10);
      const yaw = b.speed > 0.6 && d > 0.15 ? Math.atan2(-dx, -dz) : to.yaw;
      b.yaw += wrap(yaw - b.yaw) * Math.min(1, dt * 9);
      b.cueing = k === this.shooter() && d < 0.25 && !this.racking ? 1 : this.strokes[k] ? 1 : 0;
      b.pull = this.strokes[k] ? 0 : (this.aimOf2(k) || 0);
    });
  }
  aimOf2(k) { return k === this.shooter() ? this.aimOf(k).pull : 0; }

  // ---------------- cameras ----------------
  /** From above. yaw: the side you are on. On an upright screen the table stands upright too. */
  tableCamera(yaw, cam) {
    const tan = Math.tan(((cam ? cam.fov : 62) * Math.PI) / 360);
    const aspect = cam ? cam.aspect : 1.6;
    const upright = aspect < 0.9;
    const w = (upright ? HZ : HX) + RAIL + 0.1, h = (upright ? HX : HZ) + RAIL + 0.16;
    const room = cam && upright ? 0.8 : 0.77; // the bar takes the bottom of the screen
    const up = Math.min(3.62, Math.max(w / (tan * aspect), h / (tan * room)));
    const y = (Math.abs(wrap(yaw)) < Math.PI / 2 ? 0 : Math.PI) + (upright ? Math.PI / 2 : 0);
    const down = up * tan * (1 - room) * (this.barOnTop ? -1 : 1);
    return { pos: this.center.clone().add(new THREE.Vector3(Math.sin(y) * down, TOP + up, Math.cos(y) * down)), quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, y, 0, 'YXZ')) };
  }

  /** Low, behind the cue ball, along the cue; the height follows the mouse. null: look around freely. */
  shotCamera(me, follow) {
    const k = this.mySeat();
    const turn = this.shooter();
    if (k < 0) return null;
    const mine = turn === k && !this.racking && !this.placing();
    const c = this.cueBall();
    if (mine || (this.strokes[k] && this.struckFrom)) {
      const p = this.shot || this.strokes[k] ? this.struckFrom || c : this.mine;
      const yaw = this.mine.yaw;
      const d = dirOf(yaw);
      const tilt = Math.min(1.25, Math.max(this.slope(p, yaw, this.mine.lift) + 0.13, -me.pitch));
      const dist = this.zoomed || 0.92;
      const after = this.shot && this.shot.struck ? Math.min(1, (performance.now() - this.shot.t0) / 900) : 0; // stand up after the shot
      const eye = new THREE.Vector3(p.x - d.x * (dist + after * 0.5) * Math.cos(tilt), TOP + R + Math.sin(tilt) * dist + after * 0.45, p.z - d.z * (dist + after * 0.5) * Math.cos(tilt));
      const look = new THREE.Vector3(p.x + d.x * 0.55, TOP + R, p.z + d.z * 0.55);
      return this.lookAt(eye, look);
    }
    if (!follow || turn < 0) return null;
    // Watching: your own place at the rail, your eyes on the ball.
    const b = this.bodies[k];
    const e = new THREE.Vector3(b.x - this.center.x, 1.78, b.z - this.center.z);
    const f = this.followAt || (this.followAt = new THREE.Vector3(c.x, TOP, c.z));
    f.lerp(new THREE.Vector3(c.x * 0.7, TOP, c.z * 0.7), 0.04);
    return this.lookAt(e, f);
  }
  lookAt(eye, at) {
    const m = new THREE.Matrix4().lookAt(eye, at, UP);
    return { pos: eye.add(this.center), quat: new THREE.Quaternion().setFromRotationMatrix(m) };
  }

  // ---------------- help on the cloth ----------------
  drawHelp(now) {
    const { aim, ball, cue } = this.lines;
    [aim, ball, cue, this.ghost, this.hand, this.arrow].forEach((m) => { m.visible = false; });
    const g = this.g;
    const k = this.mySeat();
    this.label.set('');
    if (!g || this.shot || this.racking || this.view !== this.state) return;
    const y = TOP + 0.006;
    if (g.onEight && g.called !== null) {
      const p = POCKETS[g.called];
      this.arrow.visible = true;
      this.arrow.position.set(p.x, TOP + 0.2 + Math.sin(now * 0.005) * 0.02, p.z);
      this.arrow.rotation.y = now * 0.002;
    }
    if (!this.myShot()) return;
    if (this.placing()) {
      this.hand.visible = true;
      this.hand.position.set(this.mine.x, y, this.mine.z);
      this.hand.material.color.set(this.mine.legal ? '#4be08a' : '#ff4a4a');
      return;
    }
    if (this.help === 'off' || this.mine.lift > 0.2) return;
    const d = dirOf(this.mine.yaw);
    const a = P.aim(this.onTable(), this.mine.x, this.mine.z, d.x, d.z);
    const set = (l, x0, z0, x1, z1) => { const p = l.geometry.attributes.position; p.setXYZ(0, x0, y, z0); p.setXYZ(1, x1, y, z1); p.needsUpdate = true; l.visible = true; };
    set(aim, this.mine.x + d.x * R * 1.3, this.mine.z + d.z * R * 1.3, a.x, a.z);
    this.ghost.visible = true;
    this.ghost.position.set(a.x, y, a.z);
    const full = this.help === 'full';
    if (a.ball) {
      let far = 0.16;
      if (full) { const o = P.aim(this.onTable().filter((b) => b.n !== a.ball.n), a.ball.x, a.ball.z, a.ball.dx, a.ball.dz); far = Math.hypot(o.x - a.ball.x, o.z - a.ball.z); }
      set(ball, a.ball.x, a.ball.z, a.ball.x + a.ball.dx * far, a.ball.z + a.ball.dz * far);
      const c = (full ? 0.5 : 0.14);
      if (Math.hypot(a.cx, a.cz) > 0.03) set(cue, a.x, a.z, a.x + a.cx * c, a.z + a.cz * c);
    } else if (full) set(cue, a.x, a.z, a.x + a.cx * 0.5, a.z + a.cz * 0.5);
  }

  // ---------------- for the controls ----------------
  /** A point at the height of the balls, in the room. */
  ballAt(x, z) { return this.world(new THREE.Vector3(x, TOP + R, z)); }
  /** The point of the cloth under a ray, or null. */
  clothPoint(ray) {
    const t = (TOP + R - ray.origin.y) / ray.direction.y;
    if (!(t > 0)) return null;
    return { x: ray.origin.x + ray.direction.x * t - this.center.x, z: ray.origin.z + ray.direction.z * t - this.center.z };
  }
  /** Hold the cue ball here. */
  hover(x, z) {
    const m = this.mine;
    m.x = Math.max(-HX + R, Math.min(HX - R, x)); m.z = Math.max(-HZ + R, Math.min(HZ - R, z));
    m.legal = P.canPlace(this.onTable(), m.x, m.z, this.g.inHand === 'kitchen');
  }
  pocketNear(x, z, r = 0.16) { let best = -1, bd = r; POCKETS.forEach((p, i) => { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = i; } }); return best; }
  /** The pocket the 8 would go to, as you are aiming now. */
  likelyPocket() {
    const d = dirOf(this.mine.yaw);
    const a = P.aim(this.onTable(), this.mine.x, this.mine.z, d.x, d.z);
    const from = a.ball || { x: this.mine.x, z: this.mine.z, dx: d.x, dz: d.z };
    let best = 0, bv = -2;
    POCKETS.forEach((p, i) => { const x = p.x - from.x, z = p.z - from.z; const v = (x * from.dx + z * from.dz) / Math.hypot(x, z); if (v > bv) { bv = v; best = i; } });
    return best;
  }

  drinkSpot(k) { const s = this.seats[k]; const side = s.yaw ? -1 : 1; return this.world(new THREE.Vector3(s.x - this.center.x + 0.34 * side, TOP + 0.052, side * (HZ + 0.108))); }
  important() { const c = this.cueBall(); return [this.world(new THREE.Vector3(c.x, TOP + R, c.z)), this.world(new THREE.Vector3(0, TOP + R, 0))]; }
}
