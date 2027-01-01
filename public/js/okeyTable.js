import * as THREE from 'three';
import { Cyl, Ball, Box, Rounded, Cushion, seg } from './geo.js';
import R from '/shared/okeyRules.js';
import * as TX from './textures.js';
import { enhance, surface } from './materials.js';

/**
 * The Okey table in the south-west corner: square, green felt, four club chairs, a lamp, a rug.
 * Each seat has a two-row wooden rack. You see your own tiles; everyone else's racks show backs.
 * The draw pile and the face-up indicator sit in the middle; each player's discards lie to their right.
 *
 * Seat k sits on side angle π/2 − k·π/2, so seat k+1 is on seat k's RIGHT (turns go right).
 */
export const OKEY_TOP = 0.76;
const HALF = 0.56;
const TW = 0.036;
const TH = 0.05;
const TD = 0.013;
const ROW = 15;
export const TILE_COLORS = ['#c98a00', '#1f6fb2', '#26262b', '#c0342b'];
/**
 * Our own mark under the number, one per colour, so nobody needs to tell the colours apart: a coffee bean,
 * a drop of the Ibër, a miner's lamp flame and a pepper. SVG paths in a 24 x 24 box (the rack bar draws
 * them too). The fake okey is a coffee cup.
 */
export const TILE_MARKS = [
  'M5 19C1 13 5 4 13 3c-3 5 1 8-2 12-2 2-4 2-6 4ZM8 20c2-2 5-2 7-5 3-4 0-7 1-11 6 3 7 12 1 16-3 2-6 2-9 0Z',
  'M12 2c5 7 8 10 8 14a8 7 0 0 1-16 0c0-4 3-7 8-14Z',
  'M12 1l5 7 6 4-6 4-5 7-5-7-6-4 6-4Z',
  'M14 6c6 0 7 5 4 9-4 5-9 7-16 7 6-3 6-7 7-11 1-3 2-5 5-5ZM13 5c0-2 1-3 4-4l1 2c-2 0-3 1-3 2Z',
];
export const CUP_MARK = 'M3 8h14v2h2a3.5 3.5 0 0 1 0 7h-2.400A6 5 0 0 1 11 21H9a6 6 0 0 1-6-6ZM17 12v3h2a1.500 1.500 0 0 0 0-3ZM6 6c-2-2 1-3 0-5h2c1 2-2 3 0 5ZM11 6c-2-2 1-3 0-5h2c1 2-2 3 0 5Z';
const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

const faceCache = new Map();
/** Canvas for a tile face: the number over its mark; the fake okey is a cup. */
export function tileFaceCanvas(id) {
  const t = R.tile(id);
  const c = document.createElement('canvas');
  c.width = 72; c.height = 100;
  const g = c.getContext('2d');
  g.fillStyle = '#f7f1e1'; g.fillRect(0, 0, 72, 100);
  const mark = (path, x, y, size) => { g.save(); g.translate(x, y); g.scale(size / 24, size / 24); g.fill(new Path2D(path), 'evenodd'); g.restore(); };
  g.strokeStyle = t.fake ? 'rgba(122,74,42,.5)' : `${TILE_COLORS[t.c]}55`; g.lineWidth = 3;
  g.beginPath(); g.roundRect(5, 5, 62, 90, 9); g.stroke();
  if (t.fake) {
    g.fillStyle = '#7a4a2a';
    mark(CUP_MARK, 13, 26, 48);
  } else {
    g.fillStyle = TILE_COLORS[t.c];
    g.font = '700 46px Fredoka, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(t.n), 36, 40);
    mark(TILE_MARKS[t.c], 25, 65, 22);
  }
  return c;
}
function faceTex(id) {
  const key = id === null ? 'blank' : R.tile(id).fake ? 'fake' : `${R.tile(id).c}-${R.tile(id).n}`;
  if (!faceCache.has(key)) {
    const canvas = id === null ? (() => { const c = document.createElement('canvas'); c.width = 8; c.height = 8; const g = c.getContext('2d'); g.fillStyle = '#f2ead6'; g.fillRect(0, 0, 8, 8); return c; })() : tileFaceCanvas(id);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    faceCache.set(key, tex);
  }
  return faceCache.get(key);
}

export class OkeyTable {
  constructor(scene, center) {
    this.center = new THREE.Vector3(center.x, 0, center.z);
    this.root = new THREE.Group();
    this.root.position.copy(this.center);
    scene.add(this.root);
    this.tiles = new Map();   // tile id -> mesh (tiles we can see the face of)
    this.temps = [];          // tiles flying for an animation
    this.tweens = [];
    this.state = null;
    this.myRows = null;
    this.mySeat = -1;
    this.tilt = [0, 0, 0, 0];  // winning rack tilting toward the table
    this.draggingId = null;   // a tile of yours being dragged in 3D
    this.dirs = [0, 1, 2, 3].map((k) => { const a = Math.PI / 2 - (k * Math.PI) / 2; return new THREE.Vector3(Math.round(Math.cos(a)), 0, Math.round(Math.sin(a))); });
    this.seats = this.dirs.map((d) => ({ x: center.x + d.x * 1.0, z: center.z + d.z * 1.0, yaw: Math.atan2(d.x, d.z) }));
    this.geo = Rounded(TW, TH, TD, 2, 0.003);
    this.backMat = new THREE.MeshStandardMaterial({ color: '#efe6cf', roughness: 0.5 });
    this.sideMat = new THREE.MeshStandardMaterial({ color: '#e9dfc4', roughness: 0.5 });
    this.build();
  }

  /** The player's right on seat k (along their rack, left → right). */
  right(k) { const d = this.dirs[k]; return new THREE.Vector3(d.z, 0, -d.x); }

  build() {
    const r = this.root;
    this.statics = new THREE.Group(); // merged by world.js (perf.mergeStatic)
    r.add(this.statics);
    const st = this.statics;
    const wood = new THREE.MeshStandardMaterial({ map: TX.darkWood([2, 2]), roughness: 0.4 });
    const frame = new THREE.Mesh(Rounded(HALF * 2 + 0.12, 0.07, HALF * 2 + 0.12, 3, 0.02), wood);
    frame.position.y = OKEY_TOP - 0.035;
    frame.castShadow = frame.receiveShadow = true;
    st.add(frame);
    this.feltMat = new THREE.MeshStandardMaterial({ map: TX.fabric('#1f6b35', [2, 2]), roughness: 1 });
    const felt = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2 - 0.02, HALF * 2 - 0.02), this.feltMat);
    felt.rotation.x = -Math.PI / 2;
    felt.position.y = OKEY_TOP + 0.001;
    felt.receiveShadow = true;
    r.add(felt);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([x, z]) => {
      const leg = new THREE.Mesh(Box(0.07, OKEY_TOP - 0.07, 0.07), wood);
      leg.position.set(x * (HALF - 0.02), (OKEY_TOP - 0.07) / 2, z * (HALF - 0.02));
      leg.castShadow = true;
      st.add(leg);
    });
    // Club chairs
    const leather = enhance(surface(new THREE.MeshStandardMaterial({ map: TX.leather('#4a2617'), roughness: 0.45 })), { noise: 0.35, scale: 24, rim: 0.12 });
    this.seats.forEach((s) => {
      const g = new THREE.Group();
      const seat = new THREE.Mesh(Cushion(0.62, 0.16, 0.6, { r: 0.06, puff: 0.03 }), leather); seat.position.y = 0.46;
      const back = new THREE.Mesh(Cushion(0.62, 0.7, 0.14, { r: 0.06, puff: 0.025, tufts: { face: 'z', sign: -1, cols: 3, rows: 3, depth: 0.035 } }), leather); back.position.set(0, 0.86, 0.3); back.rotation.x = 0.12;
      const armL = new THREE.Mesh(Cushion(0.12, 0.22, 0.54, { r: 0.055, puff: 0.01 }), leather); armL.position.set(-0.31, 0.6, 0.02);
      const armR = armL.clone(); armR.position.x = 0.31;
      [seat, back, armL, armR].forEach((m) => { m.castShadow = true; m.receiveShadow = true; g.add(m); });
      [[-0.25, -0.22], [0.25, -0.22], [-0.25, 0.25], [0.25, 0.25]].forEach(([x, z]) => { const l = new THREE.Mesh(Cyl(0.025, 0.02, 0.4, 8), wood); l.position.set(x, 0.2, z); g.add(l); });
      g.position.set(s.x - this.center.x, 0, s.z - this.center.z);
      g.rotation.y = s.yaw;
      st.add(g);
    });
    // Racks
    this.racks = this.dirs.map((d, k) => {
      const g = new THREE.Group();
      g.position.copy(d).multiplyScalar(HALF - 0.1).setY(OKEY_TOP);
      g.rotation.y = this.seats[k].yaw; // local -z points to the middle, +x is the player's right
      r.add(g);
      const base = new THREE.Mesh(Rounded(ROW * (TW + 0.002) + 0.04, 0.012, 0.11, 2, 0.004), wood);
      base.position.y = 0.006;
      const step = new THREE.Mesh(Rounded(ROW * (TW + 0.002) + 0.04, 0.03, 0.045, 2, 0.006), wood);
      step.position.set(0, 0.022, -0.035);
      const lip = new THREE.Mesh(Rounded(ROW * (TW + 0.002) + 0.04, 0.016, 0.012, 2, 0.004), wood);
      lip.position.set(0, 0.014, 0.05);
      [base, step, lip].forEach((m) => { m.castShadow = true; m.receiveShadow = true; g.add(m); });
      const holder = new THREE.Group(); // tiles live here (tilted when showing a winning hand)
      g.add(holder);
      return { g, holder };
    });
    // Lamp
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.24, seg(24), 1, true), new THREE.MeshStandardMaterial({ color: '#7a4a1e', roughness: 0.6, side: THREE.DoubleSide }));
    shade.position.y = 2.75;
    const bulb = new THREE.Mesh(Ball(0.07, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe2ae').multiplyScalar(5) }));
    bulb.position.y = 2.68;
    const cord = new THREE.Mesh(Cyl(0.006, 0.006, 1.8, 6), new THREE.MeshStandardMaterial({ color: '#222' }));
    cord.position.y = 2.87 + 0.9;
    st.add(shade, bulb, cord);
    const spot = new THREE.SpotLight('#ffe2b0', 7, 6, 0.95, 0.85, 1.6);
    spot.position.set(this.center.x, 2.66, this.center.z);
    spot.target.position.set(this.center.x, 0, this.center.z);
    spot.castShadow = true;
    spot.shadow.mapSize.set(1024, 1024);
    spot.shadow.bias = -0.0003;
    spot.shadow.normalBias = 0.01;
    spot.shadow.camera.far = 12;
    spot.userData.soft = 34;
    r.parent.add(spot, spot.target);
    this.lights = [[spot, 7]];
    // Rug
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 4.2), new THREE.MeshStandardMaterial({
      map: TX.canvasTex(512, 512, (g, w, h) => {
        g.fillStyle = '#3a1d4a'; g.fillRect(0, 0, w, h);
        g.strokeStyle = '#d8b46a'; g.lineWidth = 16; g.strokeRect(22, 22, w - 44, h - 44);
        g.lineWidth = 4; g.strokeRect(56, 56, w - 112, h - 112);
        g.fillStyle = 'rgba(216,180,106,0.35)';
        for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) { g.beginPath(); g.arc(108 + i * 60, 108 + j * 60, 12, 0, Math.PI * 2); g.fill(); }
      }),
      roughness: 1,
    }));
    rug.rotation.x = -Math.PI / 2;
    rug.position.y = 0.006;
    rug.receiveShadow = true;
    r.add(rug);
    // Turn marker
    this.turnRing = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.075, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.8, 0.4), transparent: true, opacity: 0.8, toneMapped: false, side: THREE.DoubleSide }));
    this.turnRing.rotation.x = -Math.PI / 2;
    this.turnRing.visible = false;
    r.add(this.turnRing);
    // Your turn timer: a thin glowing line along the front of your rack (moved to your rack in render).
    this.timerLine = new THREE.Mesh(new THREE.BoxGeometry(ROW * (TW + 0.002) + 0.03, 0.003, 0.004), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.9, 0.5), toneMapped: false, transparent: true, opacity: 0.95 }));
    this.timerLine.visible = false;
    // The okey of the round: a soft glow around the indicator tile.
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(TW * 1.9, TH * 1.6), new THREE.MeshBasicMaterial({
      map: TX.canvasTex(64, 64, (g, w, h) => {
        const grad = g.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
        grad.addColorStop(0, 'rgba(255,215,90,1)'); grad.addColorStop(0.55, 'rgba(255,190,60,0.55)'); grad.addColorStop(1, 'rgba(255,170,40,0)');
        g.fillStyle = grad; g.fillRect(0, 0, w, h);
      }),
      color: new THREE.Color(1.6, 1.4, 0.8), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    this.glow.visible = false;
    r.add(this.glow);
    this.hoverMark = new THREE.Mesh(new THREE.PlaneGeometry(TW + 0.004, TH + 0.004), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.5, 0.4), transparent: true, opacity: 0.45, depthWrite: false, toneMapped: false }));
    this.hoverMark.visible = false;
    r.add(this.hoverMark);
  }

  // ---------------- clicking and dragging tiles in 3D ----------------
  /** Meshes of the tiles on your own rack (for raycasting). */
  myTileMeshes() {
    if (this.mySeat < 0) return [];
    const holder = this.racks[this.mySeat].holder;
    return [...this.tiles.values()].filter((m) => m.parent === holder);
  }

  /** Where a ray meets the table / rack height, in table (root) coordinates. */
  pointOnTable(ray, y = OKEY_TOP + 0.03) {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(this.root.position.y + y));
    const hit = new THREE.Vector3();
    if (!ray.intersectPlane(plane, hit)) return null;
    return this.root.worldToLocal(hit);
  }

  /** The rack slot [row, col] under a table point, or null when it isn't over your rack. */
  slotAt(local) {
    if (this.mySeat < 0 || !local) return null;
    const rack = this.racks[this.mySeat].g;
    const p = rack.worldToLocal(this.root.localToWorld(local.clone()));
    const span = (ROW * (TW + 0.002)) / 2 + 0.03;
    if (Math.abs(p.x) > span || p.z < -0.09 || p.z > 0.1) return null;
    const col = THREE.MathUtils.clamp(Math.round(p.x / (TW + 0.002) + (ROW - 1) / 2), 0, ROW - 1);
    return [p.z < -0.007 ? 0 : 1, col];
  }

  /** 'pile' | 'left' | 'discard' | 'finish' | null for a point on the table (root coordinates). */
  zoneAt(local, leftSeat) {
    if (!local || this.mySeat < 0) return null;
    const flat = (v) => Math.hypot(local.x - v.x, local.z - v.z);
    if (flat(this.discardSpot(this.mySeat)) < 0.1) return 'discard';
    if (leftSeat >= 0 && leftSeat !== this.mySeat && flat(this.discardSpot(leftSeat)) < 0.1) return 'left';
    if (Math.hypot(local.x, local.z) < 0.17) return 'middle';
    return null;
  }

  /** Highlight a slot of your rack (or hide the mark with null). */
  markSlot(slot) {
    if (!slot || this.mySeat < 0) { this.hoverMark.visible = false; return; }
    const spot = this.tileOnRack(this.mySeat, slot[0], slot[1], true);
    const local = spot.pos.clone().add(new THREE.Vector3(0, 0, TD / 2 + 0.001).applyQuaternion(spot.quat));
    this.hoverMark.position.copy(this.root.worldToLocal(spot.parent.localToWorld(local)));
    const rootQ = this.root.getWorldQuaternion(new THREE.Quaternion()).invert();
    this.hoverMark.quaternion.copy(rootQ.multiply(spot.parent.getWorldQuaternion(new THREE.Quaternion())).multiply(spot.quat));
    this.hoverMark.visible = true;
  }

  /** Lift a tile you're dragging so it follows the pointer over the table. */
  dragTile(id, local) {
    const m = this.tiles.get(id);
    if (!m || !local) return;
    if (m.parent !== this.root) this.root.attach(m);
    this.tweens = this.tweens.filter((t) => t.obj !== m);
    m.position.set(local.x, OKEY_TOP + 0.06, local.z);
    const k = Math.max(0, this.mySeat);
    m.quaternion.setFromEuler(new THREE.Euler(-1.1, this.seats[k].yaw, 0, 'YXZ'));
  }

  /**
   * The tile you're dragging is drawn over everything else (your hands included): it gets its own
   * copies of the materials with the depth test off while it's lifted.
   */
  liftTile(id, on) {
    const m = this.tiles.get(id);
    if (!m) return;
    if (on && !m.userData.lifted) {
      m.userData.lifted = m.material;
      m.material = m.material.map((x) => { const c = x.clone(); c.depthTest = false; return c; });
      m.renderOrder = 20;
    } else if (!on && m.userData.lifted) {
      m.material.forEach((x, i) => { if (i !== 4) x.dispose(); });
      // The face may have been re-painted meanwhile: keep the current face texture.
      const face = m.material[4].map;
      m.material = m.userData.lifted;
      if (face) m.material[4].map = face;
      m.userData.lifted = null;
      m.renderOrder = 0;
    }
  }

  /** Turn timer along the front of your rack: frac 0..1, or null to hide it. */
  setTimer(frac) {
    const on = frac !== null && frac !== undefined && this.mySeat >= 0;
    if (on && this.timerLine.parent !== this.racks[this.mySeat].g) {
      this.racks[this.mySeat].g.add(this.timerLine);
      this.timerLine.position.set(0, 0.024, 0.058);
    }
    this.timerLine.visible = on;
    if (on) {
      this.timerLine.scale.x = Math.max(0.001, frac);
      this.timerLine.material.color.setRGB(frac < 0.25 ? 2.6 : 2.4, frac < 0.25 ? 0.7 : 1.9, frac < 0.25 ? 0.4 : 0.5);
    }
  }

  collider() {
    const c = this.center;
    return { minX: c.x - HALF - 0.1, maxX: c.x + HALF + 0.1, minZ: c.z - HALF - 0.1, maxZ: c.z + HALF + 0.1 };
  }

  /** Where a seated player's drink / ashtray go: on the table to their left. */
  drinkSpot(k) {
    return this.center.clone().addScaledVector(this.dirs[k], HALF - 0.2).addScaledVector(this.right(k), -0.42).setY(OKEY_TOP + 0.002);
  }
  ashtraySpot() { return this.center.clone().add(new THREE.Vector3(HALF - 0.12, OKEY_TOP + 0.001, -HALF + 0.12)); }

  // ---------------- tiles ----------------
  makeTile(id) {
    const front = new THREE.MeshStandardMaterial({ map: faceTex(id), roughness: 0.45, envMapIntensity: 0.3 });
    const m = new THREE.Mesh(this.geo, [this.sideMat, this.sideMat, this.sideMat, this.sideMat, front, this.backMat]);
    m.castShadow = true;
    m.userData.id = id;
    return m;
  }
  setFace(m, id) {
    if (m.userData.id === id) return;
    m.userData.id = id;
    m.material[4].map = faceTex(id);
    m.material[4].needsUpdate = true;
  }

  /** Local (root) position + rotation for slot i of row (0 = top/back tier, 1 = front) on seat k's rack. */
  rackSlot(k, row, i, count = ROW) {
    const along = (i - (count - 1) / 2) * (TW + 0.002);
    const local = new THREE.Vector3(along, row === 0 ? 0.037 + TH / 2 : 0.012 + TH / 2, row === 0 ? -0.035 : 0.022);
    return local;
  }

  tileOnRack(k, row, i, faceOut = true) {
    const rack = this.racks[k];
    const local = this.rackSlot(k, row, i);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.22, faceOut ? 0 : Math.PI, 0));
    return { parent: rack.holder, pos: local, quat: q };
  }

  /** A tile lying on the felt, face up (or down), turned to read from seat k. */
  lying(pos, k = 0, up = true, spin = 0) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(up ? -Math.PI / 2 : Math.PI / 2, this.seats[k].yaw + spin, 0, 'YXZ'));
    return { parent: this.root, pos: pos.clone(), quat: q };
  }

  discardSpot(k) {
    return this.dirs[k].clone().multiplyScalar(HALF - 0.27).addScaledVector(this.right(k), 0.34).setY(OKEY_TOP + TD / 2 + 0.001);
  }
  pileSpot(i) {
    // Columns of 8 in the middle.
    const col = Math.floor(i / 8);
    const h = i % 8;
    const x = ((col % 4) - 1.5) * (TW + 0.004);
    const z = (Math.floor(col / 4) - 1.5) * (TH + 0.004);
    return new THREE.Vector3(x, OKEY_TOP + TD / 2 + 0.001 + h * TD, z);
  }

  /** Move a mesh to a place (re-parenting keeps its world pose so the tween starts where it is). */
  place(m, spot, { animate = true, dur = 420, delay = 0, arc = 0.08 } = {}) {
    if (m.parent !== spot.parent) {
      if (m.parent) spot.parent.attach(m); else { spot.parent.add(m); m.position.copy(spot.pos); m.quaternion.copy(spot.quat); return; }
    }
    if (!animate) { m.position.copy(spot.pos); m.quaternion.copy(spot.quat); this.tweens = this.tweens.filter((t) => t.obj !== m); return; }
    if (m.position.distanceToSquared(spot.pos) < 1e-8 && m.quaternion.angleTo(spot.quat) < 1e-3) return;
    this.tweens = this.tweens.filter((t) => t.obj !== m);
    this.tweens.push({ obj: m, from: m.position.clone(), to: spot.pos.clone(), rotFrom: m.quaternion.clone(), rotTo: spot.quat.clone(), t0: performance.now() + delay, dur, arc });
  }

  /** Fly a throw-away tile from one world point to another (other players' draws, the deal). */
  ghost(fromWorld, toWorld, { delay = 0, dur = 380 } = {}) {
    const m = this.makeTile(null);
    this.root.add(m);
    m.position.copy(this.root.worldToLocal(fromWorld.clone()));
    m.quaternion.setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
    m.visible = delay <= 0;
    this.temps.push({ m, from: m.position.clone(), to: this.root.worldToLocal(toWorld.clone()), t0: performance.now() + delay, dur });
  }

  rackWorld(k) { return this.racks[k].g.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.05, 0)); }
  pileWorld() { return this.root.localToWorld(this.pileSpot(0).add(new THREE.Vector3(0, 0.05, 0))); }

  /** My rack layout from the rack panel: rows of tile ids / null. */
  setMyRack(rows) { this.myRows = rows; if (this.state) this.render(false); }

  sync(state, myId, fresh = []) {
    const prev = this.state;
    this.state = state;
    this.mySeat = state.seats.findIndex((s) => s && s.id === myId);
    this.render(Boolean(prev), fresh);
  }

  render(animate = true, fresh = []) {
    const s = this.state;
    const r = s && s.round;
    const seen = new Set();
    const use = (id) => {
      seen.add(id);
      let m = this.tiles.get(id);
      if (!m) { m = this.makeTile(id); this.tiles.set(id, m); }
      return m;
    };
    // Where a newly seen tile should fly in from.
    const source = new Map();
    fresh.forEach((ev) => {
      if (ev.t === 'discard') source.set(ev.tile, { seat: ev.seat });
      if (ev.t === 'draw' && ev.seat === this.mySeat) source.set('mine', ev.from === 'left' ? 'left' : 'pile');
    });
    const backsNeeded = [];
    const tiltTarget = [0, 0, 0, 0];
    if (r) {
      const result = r.result;
      // Indicator: face up on the pile.
      const ind = use(r.indicator);
      const top = this.pileSpot(0);
      top.y += Math.min(8, r.pile) * TD;
      this.place(ind, this.lying(top, Math.max(0, this.mySeat), true, 0.25), { animate });
      // Pile backs.
      for (let i = 0; i < r.pile; i++) backsNeeded.push(this.lying(this.pileSpot(i), 0, false));
      // Discards: last 4 of each pile visible, face up, slightly fanned.
      r.discards.forEach((pile, k) => {
        pile.slice(-4).forEach((id, j, arr) => {
          const m = use(id);
          const base = this.discardSpot(k).add(new THREE.Vector3(0, j * TD, 0)).addScaledVector(this.dirs[k], -(arr.length - 1 - j) * 0.008);
          const spot = this.lying(base, k, true, (j % 2 ? 0.05 : -0.04));
          if (!m.parent && source.has(id)) {
            // Fly in from the discarding player's rack.
            const from = this.racks[source.get(id).seat].g.localToWorld(new THREE.Vector3(0.2, 0.05, 0));
            this.root.add(m);
            m.position.copy(this.root.worldToLocal(from));
            m.quaternion.copy(spot.quat);
          }
          this.place(m, spot, { animate, dur: 380 });
        });
      });
      // Racks
      const winner = result && result.winner !== null && result.winner !== undefined ? result.winner : -1;
      [0, 1, 2, 3].forEach((k) => {
        if (k === winner && result.groups && result.groups.length) {
          // Everyone sees the winning hand: groups with gaps, rack tilted toward the table.
          let i = 0;
          let row = 0;
          result.groups.forEach((grp) => {
            if (i + grp.length > ROW) { row = 1; i = 0; }
            grp.forEach((id) => { const m = use(id); this.place(m, this.tileOnRack(k, row, i++, true), { animate }); });
            i += 1;
          });
          tiltTarget[k] = 1;
          return;
        }
        if (k === this.mySeat && r.rack) {
          const rows = this.myRows || R.layoutRack({ groups: [], rest: r.rack });
          const onRack = new Set(r.rack);
          rows.forEach((list, row) => list.forEach((id, i) => {
            if (id === null || id === undefined || !onRack.has(id)) return;
            const m = use(id);
            if (id === this.draggingId) return; // following the pointer
            const spot = this.tileOnRack(k, row, i, true);
            if (!m.parent) {
              const from = source.get('mine') === 'left' ? null : this.pileWorld();
              if (from) { this.root.add(m); m.position.copy(this.root.worldToLocal(from)); }
            }
            this.place(m, spot, { animate });
          }));
          return;
        }
        const n = s.seats[k] && s.seats[k].playing ? s.seats[k].tiles : 0;
        for (let i = 0; i < n; i++) backsNeeded.push(this.tileOnRack(k, i < ROW ? 1 : 0, i % ROW, true));
      });
      // The finishing tile, face down in the middle.
      if (result && result.tile !== undefined && result.tile !== null && winner >= 0) {
        const m = use(result.tile);
        this.place(m, this.lying(new THREE.Vector3(0.12, OKEY_TOP + TD / 2 + 0.002, 0.14), winner, false, 0.3), { animate });
      }
      // Turn marker
      this.turnRing.visible = r.turn >= 0 && s.phase === 'playing';
      if (this.turnRing.visible) this.turnRing.position.copy(this.dirs[r.turn]).multiplyScalar(HALF - 0.2).setY(OKEY_TOP + 0.003);
    } else this.turnRing.visible = false;
    this.tilt = this.tilt.map((v, k) => (tiltTarget[k] ? v : 0));
    this.tiltTarget = tiltTarget;

    // Remove tiles that are no longer visible.
    this.tiles.forEach((m, id) => {
      if (seen.has(id)) return;
      if (m.parent) m.parent.remove(m);
      m.material[4].dispose();
      this.tiles.delete(id);
      this.tweens = this.tweens.filter((t) => t.obj !== m);
    });
    // Anonymous backs (the pile, other players' racks): one instanced draw call for all of them.
    if (!this.backInst) {
      this.backInst = new THREE.InstancedMesh(this.geo, this.backMat, R.TILE_COUNT + 8);
      this.backInst.frustumCulled = false;
      this.backInst.castShadow = false;
      this.backInst.receiveShadow = true;
      this.root.add(this.backInst);
    }
    this.root.updateMatrixWorld(true);
    const rootInv = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
    const m = new THREE.Matrix4();
    const pm = new THREE.Matrix4();
    const one = new THREE.Vector3(1, 1, 1);
    const n = Math.min(backsNeeded.length, R.TILE_COUNT + 8);
    for (let i = 0; i < n; i++) {
      const spot = backsNeeded[i];
      m.compose(spot.pos, spot.quat, one);
      if (spot.parent !== this.root) m.premultiply(pm.multiplyMatrices(rootInv, spot.parent.matrixWorld));
      this.backInst.setMatrixAt(i, m);
    }
    this.backInst.count = n;
    this.backInst.instanceMatrix.needsUpdate = true;
  }

  update(now, dt = 1 / 60) {
    this.tweens = this.tweens.filter((tw) => {
      if (now < tw.t0) return true;
      const t = Math.min(1, (now - tw.t0) / tw.dur);
      const e = easeIO(t);
      tw.obj.position.lerpVectors(tw.from, tw.to, e);
      tw.obj.position.y += Math.sin(t * Math.PI) * tw.arc;
      tw.obj.quaternion.slerpQuaternions(tw.rotFrom, tw.rotTo, e);
      return t < 1;
    });
    this.temps = this.temps.filter((g) => {
      if (now < g.t0) return true;
      g.m.visible = true;
      const t = Math.min(1, (now - g.t0) / g.dur);
      g.m.position.lerpVectors(g.from, g.to, easeIO(t));
      g.m.position.y += Math.sin(t * Math.PI) * 0.1;
      if (t >= 1) { this.root.remove(g.m); g.m.material[4].dispose(); return false; }
      return true;
    });
    const target = this.tiltTarget || [0, 0, 0, 0];
    this.racks.forEach((rk, k) => {
      this.tilt[k] += (target[k] - this.tilt[k]) * Math.min(1, dt * 4);
      rk.holder.rotation.x = -this.tilt[k] * 1.15;
      rk.holder.position.y = this.tilt[k] * 0.02;
      rk.holder.position.z = -this.tilt[k] * 0.03;
    });
    if (this.turnRing.visible) {
      const sc = 1 + Math.sin(now * 0.006) * 0.08;
      this.turnRing.scale.set(sc, sc, sc);
    }
    const r = this.state && this.state.round;
    const ind = r && this.tiles.get(r.indicator);
    this.glow.visible = Boolean(ind && ind.parent === this.root);
    if (this.glow.visible) {
      this.glow.quaternion.copy(ind.quaternion);
      this.glow.position.copy(ind.position).add(new THREE.Vector3(0, 0, -TD / 2 + 0.0015).applyQuaternion(ind.quaternion));
      this.glow.material.opacity = 0.6 + Math.sin(now * 0.004) * 0.25;
    }
  }

  setFelt(color) { this.feltMat.color.set(color).multiplyScalar(1.6); }

  /** Top-down view (V): the whole table, your rack at the bottom; tiles can still be dragged. */
  tableCamera(seatYaw) {
    const fwd = new THREE.Vector3(-Math.sin(seatYaw), 0, -Math.cos(seatYaw));
    const pos = this.center.clone().setY(OKEY_TOP + 1.3).addScaledVector(fwd, -0.3);
    const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.3, seatYaw, 0, 'YXZ'));
    return { pos, quat };
  }
}
