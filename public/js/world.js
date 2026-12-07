import * as THREE from 'three';
import { Avatar, createToken, STAND_EYE, SEAT_HIP, AVATAR_SCALE } from './avatar.js';
import {
  paintBoard, BOARD_SIZE, tokenSpot, houseSpots, ownerSpot, spaceCenter, worldToSpace, spaceRect, TEX, CORNER, CELL,
} from './boardLayout.js';
import { buildRoom, ROOM_HALF } from './room.js';
import { simulateThrow, DIE_FACES } from './dicePhysics.js';
import * as sfx from './sfx.js';

const TABLE_TOP = 0.78;
const TABLE_HALF = 2.7;
const RAIL = 0.16; // wooden rim around the table top; the dice bounce off it
const BOARD_Y = TABLE_TOP + 0.012;
const DIE = 0.17;
const SEAT_DIST = 3.25;
const SEAT_EYE = SEAT_HIP + (1.74 - 0.9) * AVATAR_SCALE + 0.02;
const WALK_SPEED = 4;
const RUN_SPEED = 6.5;
const PLAYER_RADIUS = 0.3;
const AUTOCAM_KEY = 'mitropoly.autocam';

/** 8 seats, two per table side. Seat 0/1 south, 2/3 west, 4/5 north, 6/7 east. */
export const SEATS = [
  [-1.2, SEAT_DIST], [1.2, SEAT_DIST],
  [-SEAT_DIST, -1.2], [-SEAT_DIST, 1.2],
  [1.2, -SEAT_DIST], [-1.2, -SEAT_DIST],
  [SEAT_DIST, 1.2], [SEAT_DIST, -1.2],
].map(([x, z]) => {
  const dx = Math.abs(x) > Math.abs(z) ? -Math.sign(x) : 0;
  const dz = Math.abs(z) > Math.abs(x) ? -Math.sign(z) : 0;
  return { x, z, yaw: Math.atan2(-dx, -dz) };
});

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = {
  outBack: (t) => { const c = 1.70158; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; },
  outQuad: (t) => 1 - (1 - t) * (1 - t),
};
const FACE_UP = { 1: [0, 0, 0], 6: [Math.PI, 0, 0], 2: [-Math.PI / 2, 0, 0], 5: [Math.PI / 2, 0, 0], 3: [0, 0, Math.PI / 2], 4: [0, 0, -Math.PI / 2] };

function canvasTexture(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  t.anisotropy = 8;
  return t;
}

function diceFace(n) {
  return canvasTexture(128, 128, (g) => {
    const grad = g.createRadialGradient(64, 64, 20, 64, 64, 92);
    grad.addColorStop(0, '#fffdf6'); grad.addColorStop(1, '#e9e2d2');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    const P = { 1: [[64, 64]], 2: [[34, 34], [94, 94]], 3: [[30, 30], [64, 64], [98, 98]], 4: [[34, 34], [94, 34], [34, 94], [94, 94]], 5: [[32, 32], [96, 32], [64, 64], [32, 96], [96, 96]], 6: [[34, 28], [94, 28], [34, 64], [94, 64], [34, 100], [94, 100]] }[n];
    P.forEach(([x, y]) => {
      g.fillStyle = '#8f1010'; g.beginPath(); g.arc(x, y + 1.5, 13, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#c62828'; g.beginPath(); g.arc(x, y, 12, 0, Math.PI * 2); g.fill();
    });
  });
}

/** Box with softly rounded edges (for the dice). Keeps BoxGeometry's per-face material groups. */
function roundedBox(size, radius, seg = 4) {
  const g = new THREE.BoxGeometry(size, size, size, seg * 2, seg * 2, seg * 2);
  const p = g.attributes.position;
  const inner = size / 2 - radius;
  const v = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    c.set(THREE.MathUtils.clamp(v.x, -inner, inner), THREE.MathUtils.clamp(v.y, -inner, inner), THREE.MathUtils.clamp(v.z, -inner, inner));
    const d = v.clone().sub(c);
    if (d.lengthSq() > 0) v.copy(c).add(d.normalize().multiplyScalar(radius));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/** Critically damped spring towards a moving target (camera rig). */
class SpringVec {
  constructor(v) { this.x = v.clone(); this.v = new THREE.Vector3(); }
  step(target, dt, w) {
    const a = target.clone().sub(this.x).multiplyScalar(w * w).addScaledVector(this.v, -2 * w);
    this.v.addScaledVector(a, dt);
    this.x.addScaledVector(this.v, dt);
    return this.x;
  }
}

export class World {
  constructor(canvas, { board, onHover, onLocalMove }) {
    this.canvas = canvas;
    this.board = board;
    this.onHover = onHover || (() => {});
    this.onLocalMove = onLocalMove || (() => {});
    this.localId = null;
    this.mode = 'lobby';
    this.boardView = false;
    this.players = new Map(); // id -> { avatar, target, seat, moving }
    this.tokens = new Map();
    this.propKey = '';
    this.busyUntil = 0;
    this.cine = null;
    this.emoteQueue = [];
    this.effects = [];
    this.autoCam = localStorage.getItem(AUTOCAM_KEY) !== '0';

    // ?lowgfx=1 in the URL turns off shadows/antialiasing for weak PCs.
    const low = new URLSearchParams(location.search).has('lowgfx');
    this.low = low;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !low, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(low ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !low;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#140f0b');
    this.scene.fog = new THREE.Fog('#140f0b', 14, 30);
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.05, 80);
    this.camera.rotation.order = 'YXZ';

    // Local player state
    this.me = { x: 0, y: 0, z: 6, vy: 0, yaw: 0, pitch: 0, grounded: true };
    this.keys = new Set();
    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2(-9, -9);
    this.mouseClient = { x: 0, y: 0 };
    this.dragging = false;
    this.lastSend = 0;
    this.clock = new THREE.Clock();
    this.time = 0;

    const room = buildRoom(this.scene, { board, tableHalf: TABLE_HALF, low });
    this.colliders = room.colliders;
    this.roomUpdate = room.update;
    this.roomLights = room;
    this.buildTable();
    this.buildDice();
    this.setTheme('classic');
    this.bindInput();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  // ---------------- scene ----------------
  buildTable() {
    const s = this.scene;
    const woodTex = canvasTexture(512, 512, (g, w, h) => {
      g.fillStyle = '#4a2a17'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 160; i++) {
        g.strokeStyle = `rgba(${90 + Math.random() * 40},${45 + Math.random() * 20},20,0.35)`;
        g.lineWidth = 1 + Math.random() * 2;
        const y = Math.random() * h;
        g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w / 3, y + 10, (2 * w) / 3, y - 10, w, y + 4); g.stroke();
      }
    }, 2);
    const woodMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.35, metalness: 0.05 });
    const brass = new THREE.MeshStandardMaterial({ color: '#c9a25a', roughness: 0.3, metalness: 0.85 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(TABLE_HALF * 2, 0.08, TABLE_HALF * 2), woodMat);
    top.position.y = TABLE_TOP - 0.04;
    top.castShadow = true;
    top.receiveShadow = true;
    s.add(top);
    // Raised rail with a rounded top edge
    [[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(([x, z]) => {
      const len = TABLE_HALF * 2;
      const rail = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, len - 0.09, 4, 8), woodMat);
      if (x) rail.rotation.set(Math.PI / 2, 0, 0); else rail.rotation.set(0, 0, Math.PI / 2);
      rail.position.set(x * (TABLE_HALF - RAIL / 2), TABLE_TOP + 0.03, z * (TABLE_HALF - RAIL / 2));
      rail.castShadow = true;
      rail.receiveShadow = true;
      s.add(rail);
      const base = new THREE.Mesh(new THREE.BoxGeometry(x ? RAIL : len, 0.04, x ? len : RAIL), woodMat);
      base.position.set(x * (TABLE_HALF - RAIL / 2), TABLE_TOP + 0.005, z * (TABLE_HALF - RAIL / 2));
      base.receiveShadow = true;
      s.add(base);
    });
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([x, z]) => {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 10), brass);
      cap.position.set(x * (TABLE_HALF - RAIL / 2), TABLE_TOP + 0.04, z * (TABLE_HALF - RAIL / 2));
      s.add(cap);
    });
    const feltTex = canvasTexture(256, 256, (g, w, h) => {
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 6000; i++) { g.fillStyle = `rgba(${Math.random() > 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.05})`; g.fillRect(Math.random() * w, Math.random() * h, 1, 1); }
    }, 6);
    this.feltMat = new THREE.MeshStandardMaterial({ map: feltTex, roughness: 1 });
    const felt = new THREE.Mesh(new THREE.BoxGeometry(TABLE_HALF * 2 - RAIL * 2, 0.01, TABLE_HALF * 2 - RAIL * 2), this.feltMat);
    felt.position.y = TABLE_TOP;
    felt.receiveShadow = true;
    s.add(felt);
    // Apron + turned legs
    [[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(([x, z]) => {
      const ap = new THREE.Mesh(new THREE.BoxGeometry(x ? 0.06 : TABLE_HALF * 2 - 0.3, 0.16, x ? TABLE_HALF * 2 - 0.3 : 0.06), woodMat);
      ap.position.set(x * (TABLE_HALF - 0.2), TABLE_TOP - 0.16, z * (TABLE_HALF - 0.2));
      ap.castShadow = true;
      s.add(ap);
    });
    const legProfile = [[0.05, 0], [0.07, 0.04], [0.05, 0.1], [0.045, 0.25], [0.075, 0.33], [0.05, 0.4], [0.06, 0.55], [0.08, 0.62], [0.08, TABLE_TOP - 0.08]]
      .map(([r, y]) => new THREE.Vector2(r, y));
    const legGeo = new THREE.LatheGeometry(legProfile, 16);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([x, z]) => {
      const leg = new THREE.Mesh(legGeo, woodMat);
      leg.position.set(x * (TABLE_HALF - 0.25), 0, z * (TABLE_HALF - 0.25));
      leg.castShadow = true;
      s.add(leg);
    });

    // Board
    const boardCanvas = paintBoard(document.createElement('canvas'), this.board);
    const boardTex = new THREE.CanvasTexture(boardCanvas);
    boardTex.colorSpace = THREE.SRGBColorSpace;
    boardTex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.boardMesh = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_SIZE, BOARD_SIZE), new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.5 }));
    this.boardMesh.rotation.x = -Math.PI / 2;
    this.boardMesh.position.y = BOARD_Y;
    this.boardMesh.receiveShadow = true;
    s.add(this.boardMesh);
    const boardEdge = new THREE.Mesh(new THREE.BoxGeometry(BOARD_SIZE + 0.02, 0.012, BOARD_SIZE + 0.02), new THREE.MeshStandardMaterial({ color: '#d8d2c0', roughness: 0.6 }));
    boardEdge.position.y = BOARD_Y - 0.0065;
    boardEdge.receiveShadow = true;
    s.add(boardEdge);
    this.boardObjects = new THREE.Group();
    s.add(this.boardObjects);

    // Hover highlight
    this.highlight = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#ffeb3b', transparent: true, opacity: 0.28, depthWrite: false }));
    this.highlight.rotation.x = -Math.PI / 2;
    this.highlight.visible = false;
    s.add(this.highlight);

    // Pendant billiard lamp
    const shadeMat = new THREE.MeshStandardMaterial({ color: '#1f5e33', roughness: 0.35, metalness: 0.3, side: THREE.DoubleSide });
    const innerMat = new THREE.MeshBasicMaterial({ color: '#fff4d6', side: THREE.BackSide });
    const shade = new THREE.Group();
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.75, 0.42, 40, 1, true), shadeMat);
    const coneIn = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.74, 0.41, 40, 1, true), innerMat);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.015, 8, 48), brass);
    lip.rotation.x = Math.PI / 2; lip.position.y = -0.21;
    const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.22, 0.08, 24), brass);
    capTop.position.y = 0.25;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 12), new THREE.MeshBasicMaterial({ color: '#fff6dc' }));
    bulb.position.y = -0.08;
    shade.add(cone, coneIn, lip, capTop, bulb);
    shade.position.set(0, 3.0, 0);
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.6, 6), brass);
    chain.position.set(0, 3.5, 0);
    s.add(shade, chain);

    // Chairs: turned legs, spindle back, cushion
    const chairWood = new THREE.MeshStandardMaterial({ color: '#5a3320', roughness: 0.45 });
    const cushion = new THREE.MeshStandardMaterial({ color: '#7d1a22', roughness: 0.95 });
    const chairLeg = new THREE.LatheGeometry([[0.022, 0], [0.03, 0.05], [0.02, 0.2], [0.028, 0.3], [0.025, 0.44]].map(([r, y]) => new THREE.Vector2(r, y)), 10);
    SEATS.forEach((seat) => {
      const chair = new THREE.Group();
      const seatMesh = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.05, 0.58), chairWood);
      seatMesh.position.y = 0.44;
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.06, 0.52, 3, 1, 3), cushion);
      const pp = pad.geometry.attributes.position;
      for (let i = 0; i < pp.count; i++) if (pp.getY(i) > 0) pp.setY(i, pp.getY(i) + 0.02 * Math.cos(pp.getX(i) * 2.5) * Math.cos(pp.getZ(i) * 2.5));
      pad.geometry.computeVertexNormals();
      pad.position.y = 0.49;
      chair.add(seatMesh, pad);
      [[-0.26, -0.25], [0.26, -0.25], [-0.26, 0.25], [0.26, 0.25]].forEach(([x, z]) => {
        const leg = new THREE.Mesh(chairLeg, chairWood);
        leg.position.set(x, 0, z);
        chair.add(leg);
      });
      [-0.26, 0.26].forEach((x) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.62, 10), chairWood);
        post.position.set(x, 0.77, 0.27); chair.add(post);
      });
      for (let k = 0; k < 4; k++) {
        const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.42, 8), chairWood);
        sp.position.set(-0.15 + k * 0.1, 0.72, 0.27); chair.add(sp);
      }
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 0.05), chairWood);
      topRail.position.set(0, 1.05, 0.28);
      chair.add(topRail);
      chair.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
      chair.position.set(seat.x, 0, seat.z);
      chair.rotation.y = seat.yaw;
      s.add(chair);
    });

    // Each seat gets a drink and a fan of play money by the rail.
    const billColors = ['#e8e4d8', '#f4c2c2', '#bde3f2', '#cdeab8', '#f7e39a'];
    const billMats = billColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }));
    const mugMat = new THREE.MeshStandardMaterial({ color: '#f2ede4', roughness: 0.3, side: THREE.DoubleSide });
    const coffeeMat = new THREE.MeshStandardMaterial({ color: '#3b2314', roughness: 0.2 });
    const glassMat = new THREE.MeshStandardMaterial({ color: '#cfeaff', roughness: 0.05, transparent: true, opacity: 0.35 });
    const juiceMat = new THREE.MeshStandardMaterial({ color: '#e08a1e', roughness: 0.2, transparent: true, opacity: 0.85 });
    SEATS.forEach((seat, i) => {
      const fwd = new THREE.Vector2(-Math.sin(seat.yaw), -Math.cos(seat.yaw));
      const right = new THREE.Vector2(-fwd.y, fwd.x);
      const edge = SEAT_DIST - TABLE_HALF + RAIL + 0.1; // just inside the rail
      const at = (side) => new THREE.Vector3(seat.x + fwd.x * edge + right.x * side, TABLE_TOP + 0.005, seat.z + fwd.y * edge + right.y * side);
      const cash = new THREE.Group();
      billMats.forEach((m, k) => {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.004, 0.07), m);
        b.position.y = 0.003 + k * 0.004;
        b.rotation.y = (k - 2) * 0.14;
        b.castShadow = true;
        cash.add(b);
      });
      cash.position.copy(at(-0.34));
      cash.rotation.y = seat.yaw;
      s.add(cash);
      const drink = new THREE.Group();
      if (i % 2) {
        const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.036, 0.1, 18, 1, true), mugMat);
        mug.position.y = 0.05;
        const bottom = new THREE.Mesh(new THREE.CircleGeometry(0.036, 18), mugMat); bottom.rotation.x = -Math.PI / 2; bottom.position.y = 0.002;
        const coffee = new THREE.Mesh(new THREE.CircleGeometry(0.038, 18), coffeeMat); coffee.rotation.x = -Math.PI / 2; coffee.position.y = 0.085;
        const handle = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.007, 6, 12), mugMat); handle.position.set(0.045, 0.05, 0);
        drink.add(mug, bottom, coffee, handle);
      } else {
        const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.12, 18), glassMat);
        glass.position.y = 0.06;
        const juice = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.028, 0.08, 18), juiceMat);
        juice.position.y = 0.042;
        drink.add(juice, glass);
      }
      drink.traverse((o) => { o.castShadow = true; });
      drink.position.copy(at(0.36));
      s.add(drink);
    });
  }

  buildDice() {
    const mats = DIE_FACES.map((n) => new THREE.MeshStandardMaterial({ map: diceFace(n), roughness: 0.25 }));
    const geo = roundedBox(DIE, 0.022);
    this.dice = [0, 1].map((k) => {
      const d = new THREE.Mesh(geo, mats);
      d.castShadow = true;
      d.position.set(k ? 0.15 : -0.15, BOARD_Y + DIE / 2, 0.1);
      d.rotation.y = k ? 0.4 : -0.3;
      this.scene.add(d);
      return d;
    });
    this.diceAnim = null; // { state: 'held' | 'flying', ... }
    this.diceQueue = []; // rolls waiting for the previous throw (and its token move) to finish
    this.diceSeen = 0; // dice events received
    this.diceDone = 0; // dice throws that have landed
    this.ringTex = canvasTexture(128, 128, (g) => {
      g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 6;
      g.beginPath(); g.arc(64, 64, 52, 0, Math.PI * 2); g.stroke();
    });
  }

  /** The roller shakes the dice in their hands, throws, and the dice tumble to the server's numbers. */
  rollDice(ev) {
    this.diceSeen += 1;
    const roll = { ev, n: this.diceSeen };
    if (this.diceAnim || this.diceQueue.length || this.movesPending(this.diceDone)) this.diceQueue.push(roll);
    else this.throwDice(roll);
  }

  /** Any token still has moves from throws up to and including n. */
  movesPending(n) {
    for (const t of this.tokens.values()) {
      if (t.anim || t.queue.some((m) => m.gate <= n)) return true;
    }
    return false;
  }

  throwDice({ ev, n }) {
    const now = performance.now();
    const values = ev.dice;
    const entry = this.players.get(ev.pid);
    const avatar = entry && entry.avatar.seated ? entry.avatar : null;
    this.rollerId = ev.pid;
    if (this.diceAnim && this.diceAnim.state === 'flying') this.diceAnim = null;
    const release = () => {
      const from = [new THREE.Vector3(), new THREE.Vector3()];
      if (avatar) {
        const p = avatar.palmWorld(new THREE.Vector3());
        from[0].copy(p).add(new THREE.Vector3(-0.05, 0.02, 0));
        from[1].copy(p).add(new THREE.Vector3(0.05, 0.05, 0.02));
      } else {
        const seat = SEATS[(entry && entry.seat) || 0];
        const p = new THREE.Vector3(seat.x * 0.8, BOARD_Y + 0.45, seat.z * 0.8);
        from[0].copy(p).add(new THREE.Vector3(-0.06, 0, 0));
        from[1].copy(p).add(new THREE.Vector3(0.06, 0.03, 0));
      }
      // Never start inside the rail
      from.forEach((f) => { f.y = Math.max(f.y, BOARD_Y + 0.25); });
      const target = new THREE.Vector3((Math.random() - 0.5) * 0.6, BOARD_Y, (Math.random() - 0.5) * 0.6);
      const sim = simulateThrow({ from, target, values, floor: BOARD_Y, wall: TABLE_HALF - RAIL - 0.02, size: DIE });
      const t0 = performance.now();
      this.diceAnim = { state: 'flying', t0, sim, hitIdx: 0, n };
      this.busyUntil = Math.max(t0 + sim.duration + 350, performance.now());
      sfx.play('whoosh');
    };
    if (avatar) {
      let released = false;
      const once = () => { if (!released) { released = true; release(); } };
      this.diceAnim = { state: 'held', avatar, t0: now, release: once, n };
      avatar.playRoll(once);
      this.busyUntil = Math.max(this.busyUntil, now + 4000);
      sfx.play('rattle');
    } else {
      release();
    }
    if (this.mode === 'game' && this.autoCam) this.startCine('roll');
  }

  // ---------------- input ----------------
  bindInput() {
    const c = this.canvas;
    c.addEventListener('click', () => {
      if (this.mode === 'lobby' && !this.locked() && !this.inputBlocked && !this.cine) c.requestPointerLock();
    });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('mousedown', (e) => {
      if (this.mode === 'game' && (e.button === 2 || e.button === 1)) {
        this.dragging = true;
        if (this.cine) this.cine.skip = true;
      }
    });
    window.addEventListener('mouseup', () => { this.dragging = false; });
    window.addEventListener('mousemove', (e) => {
      if (this.locked() || this.dragging) {
        const k = this.locked() ? 0.0022 : 0.004;
        this.me.yaw -= e.movementX * k;
        this.me.pitch = THREE.MathUtils.clamp(this.me.pitch - e.movementY * k, -1.45, 1.45);
      }
      const r = c.getBoundingClientRect();
      this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      this.mouseClient = { x: e.clientX, y: e.clientY };
      this.mouseOverCanvas = e.target === c;
    });
    c.addEventListener('wheel', (e) => {
      if (this.mode !== 'game') return;
      this.camera.fov = THREE.MathUtils.clamp(this.camera.fov + Math.sign(e.deltaY) * 4, 28, 80);
      this.camera.updateProjectionMatrix();
    }, { passive: true });
    window.addEventListener('keydown', (e) => {
      if (this.inputBlocked || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      this.keys.add(e.code);
      if (e.code === 'Space' && this.mode === 'lobby') e.preventDefault();
      if (e.code === 'Escape' && this.cine) this.cine.skip = true;
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  locked() { return document.pointerLockElement === this.canvas; }
  unlock() { if (this.locked()) document.exitPointerLock(); }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Table-room mood picked by the host: 'classic' | 'night' | 'casino'. */
  setTheme(theme) {
    if (theme === this.theme) return;
    this.theme = theme;
    const T = {
      classic: { felt: '#1d5a2a', bg: '#140f0b', hemi: ['#ffe9cc', '#3a2a1c', 0.75], lamp: '#ffe2b0', lampI: 34, pts: '#ffc98a', ptsI: 12, fire: 6 },
      night: { felt: '#1f3466', bg: '#070a14', hemi: ['#9db8ff', '#0b0f1e', 0.45], lamp: '#dfe8ff', lampI: 30, pts: '#7f9cff', ptsI: 6, fire: 3 },
      casino: { felt: '#8a1626', bg: '#12060a', hemi: ['#ffd3a8', '#2a0a10', 0.65], lamp: '#fff0c8', lampI: 38, pts: '#ff4f9a', ptsI: 14, fire: 5 },
    }[theme] || null;
    if (!T) return;
    this.feltMat.color.set(T.felt);
    this.scene.background.set(T.bg);
    this.scene.fog.color.set(T.bg);
    const L = this.roomLights;
    L.hemi.color.set(T.hemi[0]); L.hemi.groundColor.set(T.hemi[1]); L.hemi.intensity = T.hemi[2];
    L.lamp.color.set(T.lamp); L.lamp.intensity = T.lampI;
    L.points.forEach((p) => { p.color.set(T.pts); p.intensity = T.ptsI; });
    L.fireBase = T.fire;
  }

  setAutoCam(on) {
    this.autoCam = on;
    localStorage.setItem(AUTOCAM_KEY, on ? '1' : '0');
    if (!on && this.cine) this.cine.skip = true;
  }

  // ---------------- players ----------------
  setLocal(id) { this.localId = id; }

  upsertPlayer(p) {
    let entry = this.players.get(p.id);
    if (!entry) {
      const avatar = new Avatar(p.avatar, { name: p.name });
      this.scene.add(avatar.group);
      const spawn = SEATS[p.seat] || SEATS[0];
      const sp = new THREE.Vector3(spawn.x * 1.75, 0, spawn.z * 1.75);
      avatar.group.position.copy(sp);
      entry = { avatar, target: { x: sp.x, y: 0, z: sp.z, ry: 0, rx: 0 }, seat: p.seat, moving: false, imageVersion: 0 };
      this.players.set(p.id, entry);
      if (p.id === this.localId) {
        this.me.x = sp.x; this.me.z = sp.z;
        this.me.yaw = Math.atan2(sp.x, sp.z);
      } else {
        avatar.emote('wave');
        this.spawnPuff(sp, '#ffffff', 1.2);
      }
    }
    entry.seat = p.seat;
    entry.connected = p.connected;
    entry.avatar.setName(p.name);
    const key = JSON.stringify(p.avatar);
    if (entry.cfgKey && entry.cfgKey !== key) {
      if (entry.avatar.setConfig(p.avatar)) entry.avatar.emote('hop');
    } else if (!entry.cfgKey) entry.avatar.setConfig(p.avatar);
    entry.cfgKey = key;
    entry.avatar.group.traverse((o) => {
      if (o.material && o.material.opacity !== undefined && o !== entry.avatar.tag) {
        o.material.transparent = o.material.transparent || !p.connected;
        if (!o.material.map || o === entry.avatar.print) o.material.opacity = p.connected ? 1 : 0.35;
      }
    });
    return entry;
  }

  removePlayer(id) {
    const e = this.players.get(id);
    if (!e) return;
    this.spawnPuff(e.avatar.group.position, '#ffffff', 1.2);
    this.scene.remove(e.avatar.group);
    e.avatar.dispose();
    this.players.delete(id);
    const t = this.tokens.get(id);
    if (t) { this.boardObjects.remove(t.obj); this.tokens.delete(id); }
  }

  setImage(id, image) {
    const e = this.players.get(id);
    if (e) e.avatar.setImage(image);
  }

  applyMove(id, t) {
    const e = this.players.get(id);
    if (!e || id === this.localId) return;
    e.target = t;
    e.moving = t.m;
  }

  setSpeaking(id, on) {
    const e = this.players.get(id);
    if (e) e.avatar.setSpeaking(on);
  }

  getHeadPosition(id, out = new THREE.Vector3()) {
    const e = this.players.get(id);
    return e ? e.avatar.headWorld(out) : null;
  }

  /** Queue a reaction; it plays once the dice and pieces have finished moving. */
  emote(id, type) {
    this.emoteQueue.push({ id, type, at: performance.now() + 150 });
  }

  // ---------------- game sync ----------------
  setMode(mode) {
    if (this.mode === mode) return;
    const prev = this.mode;
    this.mode = mode;
    this.unlock();
    if (mode === 'game') {
      const mine = this.players.get(this.localId);
      const seat = SEATS[mine ? mine.seat : 0];
      this.me.yaw = seat.yaw;
      this.me.pitch = -0.72;
      this.camera.fov = 65;
      this.camera.updateProjectionMatrix();
      // Fly around the table once when the host starts the game (not on a reconnect).
      if (prev === 'lobby' && this.sawLobby) this.startCine('intro');
    } else {
      this.cine = null;
      this.sawLobby = true;
    }
  }

  toggleBoardView(force) {
    this.boardView = typeof force === 'boolean' ? force : !this.boardView;
    return this.boardView;
  }

  /** Back to the lobby after a finished game: drop tokens, markers and any roll still playing. */
  resetGame() {
    this.game = null;
    this.diceAnim = null;
    this.diceQueue = [];
    this.diceSeen = 0;
    this.diceDone = 0;
    this.busyUntil = 0;
    this.emoteQueue = [];
    this.cine = null;
    [...this.tokens.values()].forEach((t) => this.boardObjects.remove(t.obj));
    this.tokens.clear();
    this.propKey = '';
    this.propSnapshot = null;
    this.syncProperties({ props: [] }, new Map());
    this.toggleBoardView(false);
  }

  /** True while dice or pieces are still showing the last roll. */
  isBusy() {
    if (performance.now() < this.busyUntil || this.diceAnim || this.diceQueue.length) return true;
    for (const t of this.tokens.values()) if (t.anim || t.queue.length) return true;
    return false;
  }

  /** Called with every game snapshot; `fresh` are events not yet seen by this client. */
  syncGame(state, fresh, animate) {
    this.game = state;
    const colorOf = new Map(state.players.map((p) => [p.id, p.color]));
    state.players.forEach((gp) => {
      const e = this.players.get(gp.id);
      if (e) e.avatar.setTagColor(gp.color);
      let tok = this.tokens.get(gp.id);
      if (!tok) {
        const kind = e ? e.avatar.cfg.token : 'car';
        const obj = createToken(kind, gp.color);
        obj.scale.setScalar(1.15);
        this.boardObjects.add(obj);
        tok = { obj, queue: [], anim: null, space: gp.pos, jail: gp.inJail };
        this.tokens.set(gp.id, tok);
        this.placeToken(gp.id, tok, gp.pos, gp.inJail);
      }
      tok.obj.visible = !gp.bankrupt;
    });

    if (animate) {
      fresh.forEach((ev) => {
        if (ev.t === 'dice') this.rollDice(ev);
        if (ev.t === 'move') {
          const tok = this.tokens.get(ev.pid);
          if (tok) tok.queue.push({ ...ev, gate: this.diceSeen });
        }
        if (ev.t === 'buy' || ev.t === 'build') this.emote(ev.pid, 'rub');
        if (ev.t === 'jail' || ev.t === 'bankrupt') this.emote(ev.pid, 'facepalm');
        if (ev.t === 'win') this.emote(ev.pid, 'cheer');
        if (ev.t === 'pay' && ev.to && ev.from && ev.amount >= 100) { this.emote(ev.to, 'cheer'); this.emote(ev.from, 'facepalm'); }
      });
    }
    // Snap anything not animating.
    state.players.forEach((gp) => {
      const tok = this.tokens.get(gp.id);
      tok.target = { space: gp.pos, jail: gp.inJail };
      if (!tok.anim && !tok.queue.length) this.placeToken(gp.id, tok, gp.pos, gp.inJail);
    });
    if (!animate && state.dice && !this.diceAnim) {
      this.dice.forEach((d, k) => d.quaternion.setFromEuler(new THREE.Euler(...FACE_UP[state.dice[k]])));
    }

    this.syncProperties(state, colorOf);
  }

  slotFor(pid, space, jail) {
    const same = this.game.players.filter((p) => !p.bankrupt && p.pos === space && p.inJail === jail);
    const k = same.findIndex((p) => p.id === pid);
    return k < 0 ? 7 : k;
  }

  placeToken(pid, tok, space, jail) {
    const spot = tokenSpot(space, this.slotFor(pid, space, jail), jail);
    tok.obj.position.set(spot.x, BOARD_Y, spot.z);
    tok.obj.rotation.y = (spaceRect(space).side * Math.PI) / 2;
    tok.space = space;
  }

  syncProperties(state, colorOf) {
    const key = JSON.stringify(state.props);
    if (key === this.propKey) return;
    const before = this.propSnapshot || [];
    this.propKey = key;
    this.propSnapshot = state.props.map((p) => (p ? { ...p } : null));
    // Remove all but tokens, then rebuild markers/houses.
    const keep = new Set([...this.tokens.values()].map((t) => t.obj));
    [...this.boardObjects.children].forEach((o) => {
      if (!keep.has(o)) { this.boardObjects.remove(o); o.traverse((c) => c.geometry && c.geometry.dispose()); }
    });
    const cellW = (CELL / TEX) * BOARD_SIZE;
    const cellH = (CORNER / TEX) * BOARD_SIZE;
    const houseMat = new THREE.MeshStandardMaterial({ color: '#2e7d32', roughness: 0.5 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#1b5e20', roughness: 0.5 });
    const hotelMat = new THREE.MeshStandardMaterial({ color: '#c62828', roughness: 0.5 });
    const now = performance.now();
    const later = Math.max(now, this.busyUntil);

    state.props.forEach((p, i) => {
      if (!p || !p.owner) return;
      const was = before[i];
      const o = ownerSpot(i);
      const marker = new THREE.Mesh(new THREE.BoxGeometry(cellW * 0.85, 0.012, 0.035), new THREE.MeshStandardMaterial({ color: colorOf.get(p.owner) || '#fff', emissive: colorOf.get(p.owner) || '#000', emissiveIntensity: 0.35 }));
      marker.position.set(o.x, BOARD_Y + 0.006, o.z);
      marker.rotation.y = -o.rot;
      if (before.length && (!was || was.owner !== p.owner)) {
        marker.userData.pop = { t0: later };
        marker.scale.set(0.001, 1, 1);
        this.spawnPuff(new THREE.Vector3(o.x, BOARD_Y, o.z), colorOf.get(p.owner), 0.5, later - now);
      }
      this.boardObjects.add(marker);

      if (p.mortgaged) {
        const c = spaceCenter(i);
        const side = spaceRect(i).side;
        const shade = new THREE.Mesh(new THREE.PlaneGeometry(side % 2 ? cellH : cellW, side % 2 ? cellW : cellH), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.45, depthWrite: false }));
        shade.rotation.x = -Math.PI / 2;
        shade.position.set(c.x, BOARD_Y + 0.002, c.z);
        this.boardObjects.add(shade);
      }

      if (p.houses > 0) {
        houseSpots(i, p.houses).forEach((h, k) => {
          const g = new THREE.Group();
          if (p.houses === 5) {
            const hotel = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.07, 0.07), hotelMat);
            hotel.position.y = 0.035;
            const roof = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.012, 0.08), roofMat);
            roof.position.y = 0.075;
            g.add(hotel, roof);
          } else {
            const body = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.045, 0.055), houseMat);
            body.position.y = 0.0225;
            const roof = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.035, 4), roofMat);
            roof.position.y = 0.062;
            roof.rotation.y = Math.PI / 4;
            g.add(body, roof);
          }
          g.traverse((c) => { c.castShadow = true; });
          g.position.set(h.x, BOARD_Y, h.z);
          g.rotation.y = -(spaceRect(i).side * Math.PI) / 2;
          const isNew = before.length && (!was || was.houses < p.houses) && (p.houses === 5 || k >= (was ? was.houses : 0));
          if (isNew) {
            g.userData.drop = { t0: later + k * 90 };
            g.position.y = BOARD_Y + 0.6;
            g.scale.setScalar(0.001);
          }
          this.boardObjects.add(g);
        });
      }
    });
  }

  /** Expanding ring at a spot (landing, buying, joining). */
  spawnPuff(pos, color = '#ffffff', size = 0.4, delayMs = 0) {
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.ringTex, color, transparent: true, opacity: 0, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, (pos.y || 0) + 0.01, pos.z);
    ring.scale.setScalar(0.001);
    this.scene.add(ring);
    this.effects.push({ obj: ring, t0: performance.now() + Math.max(0, delayMs), dur: 600, size });
  }

  // ---------------- camera cinematics ----------------
  firstPersonPose() {
    const me = this.me;
    const eye = this.mode === 'game' ? SEAT_EYE : STAND_EYE + me.y;
    const pos = new THREE.Vector3(me.x, eye, me.z);
    if (this.mode === 'game') pos.add(new THREE.Vector3(-Math.sin(me.yaw), 0, -Math.cos(me.yaw)).multiplyScalar(0.12));
    const fwd = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(me.pitch, me.yaw, 0, 'YXZ'));
    return { pos, look: pos.clone().addScaledVector(fwd, 3) };
  }

  startCine(type) {
    if (!this.cine) {
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      this.camPos = new SpringVec(this.camera.position);
      this.camLook = new SpringVec(this.camera.position.clone().addScaledVector(fwd, 3));
    }
    const now = performance.now();
    this.cine = { type, t0: now, phase: type === 'intro' ? 'orbit' : 'windup', phaseT: now, skip: false, simT: 0 };
    sfx.play('swoosh');
  }

  /** Where the camera wants to be for the current cinematic phase. */
  cineTarget(now) {
    const c = this.cine;
    const local = this.players.get(this.localId);
    const seat = SEATS[local ? local.seat : 0];
    const toSeat = new THREE.Vector3(seat.x, 0, seat.z).normalize();
    const side = new THREE.Vector3(-toSeat.z, 0, toSeat.x);
    const center = new THREE.Vector3(0, BOARD_Y, 0);
    const elapsed = c.simT;
    const tok = this.tokens.get(this.rollerId);
    const tokenBusy = tok && (tok.anim || tok.queue.length);
    const setPhase = (p) => { if (c.phase !== p) { c.phase = p; c.phaseT = now; } };

    if (c.skip) setPhase('return');
    if (c.type === 'intro' && c.phase === 'orbit') {
      const T = elapsed / 3.6;
      if (T >= 1) setPhase('return');
      const a = Math.atan2(toSeat.x, toSeat.z) + Math.PI + T * Math.PI * 1.25;
      const r = 4.6 - T * 1.2;
      return { pos: new THREE.Vector3(Math.sin(a) * r, 2.9 - T * 0.6, Math.cos(a) * r), look: center.clone(), w: 2.6 };
    }
    if (c.type === 'roll') {
      const dice = this.diceAnim;
      if (c.phase === 'windup' && (!dice || dice.state === 'flying')) setPhase('dice');
      if (c.phase === 'dice' && !dice && now - c.phaseT > 250) setPhase(tokenBusy ? 'token' : 'hold');
      if (c.phase === 'token' && !tokenBusy) setPhase('hold');
      if (c.phase === 'hold' && now - c.phaseT > 1100) setPhase('return');
      if (elapsed > 20) setPhase('return');

      if (c.phase === 'windup') {
        const roller = this.players.get(this.rollerId);
        const hand = roller ? roller.avatar.palmWorld(new THREE.Vector3()) : center.clone();
        return {
          pos: center.clone().addScaledVector(toSeat, 2.3).addScaledVector(side, 0.6).setY(BOARD_Y + 2.3),
          look: hand.lerp(center, 0.55),
          w: 3.2,
        };
      }
      if (c.phase === 'dice') {
        const mid = this.dice[0].position.clone().lerp(this.dice[1].position, 0.5);
        mid.y = BOARD_Y;
        const k = Math.min(1, (now - c.phaseT) / 1400);
        return {
          pos: mid.clone().addScaledVector(toSeat, 1.45 - k * 0.3).addScaledVector(side, 0.35).setY(BOARD_Y + 1.7 - k * 0.25),
          look: mid,
          w: 3.6,
        };
      }
      if (c.phase === 'token' || c.phase === 'hold') {
        const tp = tok ? tok.obj.position.clone() : center.clone();
        tp.y = BOARD_Y;
        // Hover between the centre and the piece so the piece and the spaces around it are in view.
        const base = center.clone().lerp(tp, 0.45).addScaledVector(toSeat, 1.3);
        return { pos: base.setY(BOARD_Y + 2.2), look: tp, w: 3.0 };
      }
    }
    return { ...this.firstPersonPose(), w: 4.2, final: true };
  }

  updateCine(dt, now) {
    this.cine.simT += dt;
    const target = this.cineTarget(now);
    const pos = this.camPos.step(target.pos, dt, target.w);
    const look = this.camLook.step(target.look, dt, target.w);
    this.camera.position.copy(pos);
    this.camera.lookAt(look);
    if (target.final && pos.distanceTo(target.pos) < 0.02 && look.distanceTo(target.look) < 0.05) this.cine = null;
  }

  // ---------------- loop ----------------
  start() {
    const loop = () => {
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, this.clock.getDelta());
      this.update(dt);
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  update(dt) {
    const now = performance.now();
    this.time += dt;
    this.updateLocal(dt);
    this.updateRemotes(dt);
    this.updateDice(now);
    this.updateTokens(now);
    this.updateEffects(now);
    this.updateEmotes(now);
    this.roomUpdate(dt, this.time);
    this.updateCamera(dt, now);
    this.updateHover();
    if (this.onFrame) this.onFrame(dt);
  }

  updateLocal(dt) {
    const me = this.me;
    const local = this.players.get(this.localId);
    if (this.mode === 'lobby') {
      const k = this.keys;
      const fwd = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
      const str = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
      const speed = k.has('ShiftLeft') || k.has('ShiftRight') ? RUN_SPEED : WALK_SPEED;
      let dx = 0, dz = 0;
      if (fwd || str) {
        const len = Math.hypot(fwd, str);
        const sin = Math.sin(me.yaw), cos = Math.cos(me.yaw);
        dx = ((-sin * fwd + cos * str) / len) * speed * dt;
        dz = ((-cos * fwd - sin * str) / len) * speed * dt;
      }
      this.moveWithCollision(dx, dz);
      if (k.has('Space') && me.grounded) { me.vy = 5; me.grounded = false; }
      me.vy -= 14 * dt;
      me.y = Math.max(0, me.y + me.vy * dt);
      if (me.y === 0) { me.vy = 0; me.grounded = true; }
      me.moving = Boolean(fwd || str);
      this.bob = (this.bob || 0) + (me.moving && me.grounded ? dt * (speed > WALK_SPEED ? 13 : 10) : 0);
      if (local) {
        local.avatar.group.position.set(me.x, me.y, me.z);
        local.avatar.group.rotation.y = me.yaw;
        local.avatar.setSeated(false);
        local.avatar.group.visible = false;
      }
    } else if (local) {
      const seat = SEATS[local.seat];
      me.x = seat.x; me.z = seat.z; me.y = 0; me.moving = false;
      local.avatar.group.position.set(seat.x, 0, seat.z);
      local.avatar.group.rotation.y = seat.yaw;
      local.avatar.headYaw = wrapAngle(me.yaw - seat.yaw);
      local.avatar.headPitch = me.pitch;
      local.avatar.setSeated(true);
      // Show yourself whenever the camera is away from your eyes.
      const camAway = this.camera.position.distanceTo(new THREE.Vector3(seat.x, SEAT_EYE, seat.z)) > 0.45;
      local.avatar.group.visible = this.boardView || Boolean(this.cine && camAway);
      local.avatar.update(dt, false);
    }

    const t = performance.now();
    if (t - this.lastSend > 66) {
      this.lastSend = t;
      this.onLocalMove({ x: me.x, y: me.y, z: me.z, ry: me.yaw, rx: me.pitch, m: Boolean(me.moving) });
    }
  }

  moveWithCollision(dx, dz) {
    const me = this.me;
    const tryAxis = (nx, nz) => {
      const lim = ROOM_HALF - PLAYER_RADIUS;
      if (Math.abs(nx) > lim || Math.abs(nz) > lim) return false;
      return !this.colliders.some((c) => nx > c.minX - PLAYER_RADIUS && nx < c.maxX + PLAYER_RADIUS && nz > c.minZ - PLAYER_RADIUS && nz < c.maxZ + PLAYER_RADIUS);
    };
    if (tryAxis(me.x + dx, me.z)) me.x += dx;
    if (tryAxis(me.x, me.z + dz)) me.z += dz;
  }

  updateRemotes(dt) {
    const a = 1 - Math.exp(-dt * 12);
    this.players.forEach((e, id) => {
      if (id === this.localId) return;
      const g = e.avatar.group;
      if (this.mode === 'game' && e.seat !== undefined && SEATS[e.seat] && this.isInGame(id)) {
        const seat = SEATS[e.seat];
        g.position.set(seat.x, 0, seat.z);
        g.rotation.y = seat.yaw;
        e.avatar.setSeated(true);
        e.avatar.headYaw += (wrapAngle((e.target.ry || 0) - seat.yaw) - e.avatar.headYaw) * a;
        e.avatar.headPitch += ((e.target.rx || 0) - e.avatar.headPitch) * a;
        e.avatar.update(dt, false);
        return;
      }
      e.avatar.setSeated(false);
      g.position.x += (e.target.x - g.position.x) * a;
      g.position.y += ((e.target.y || 0) - g.position.y) * a;
      g.position.z += (e.target.z - g.position.z) * a;
      g.rotation.y += wrapAngle((e.target.ry || 0) - g.rotation.y) * a;
      e.avatar.headYaw = 0;
      e.avatar.headPitch += ((e.target.rx || 0) - e.avatar.headPitch) * a;
      e.avatar.update(dt, e.moving);
    });
  }

  isInGame(id) {
    return Boolean(this.game && this.game.players.some((p) => p.id === id));
  }

  updateDice(now) {
    if (!this.diceAnim && this.diceQueue.length && now >= this.busyUntil && !this.movesPending(this.diceDone)) {
      this.throwDice(this.diceQueue.shift());
    }
    const an = this.diceAnim;
    if (!an) return;
    if (an.state === 'held') {
      // The avatar was removed or its gesture got interrupted: throw anyway.
      if (now - an.t0 > 3500 || !an.avatar.rolling) { an.release(); return; }
      // Rattle in the cupped hands
      const p = an.avatar.palmWorld(new THREE.Vector3());
      this.dice.forEach((d, k) => {
        const j = Math.sin(now * 0.05 + k * 2) * 0.012;
        d.position.set(p.x + (k ? 0.04 : -0.04) + j, p.y + 0.015 + Math.cos(now * 0.06 + k) * 0.012, p.z + j * 0.5);
        d.rotation.set(now * 0.013 + k, now * 0.011 * (k ? -1 : 1), now * 0.009);
      });
      return;
    }
    const sim = an.sim;
    const ft = Math.max(0, ((now - an.t0) / 1000) * 60);
    const f = Math.min(sim.frames[0].length - 1, Math.floor(ft));
    const frac = Math.min(1, ft - f);
    this.dice.forEach((d, k) => {
      const a = sim.frames[k][f];
      const b = sim.frames[k][Math.min(f + 1, sim.frames[k].length - 1)];
      d.position.lerpVectors(a.p, b.p, frac);
      d.quaternion.slerpQuaternions(a.q, b.q, frac);
    });
    const t = (now - an.t0) / 1000;
    while (an.hitIdx < sim.hits.length && sim.hits[an.hitIdx].t <= t) {
      const h = sim.hits[an.hitIdx++];
      if (an.lastHit === undefined || h.t - an.lastHit > 0.035) { sfx.play('clack', h.strength); an.lastHit = h.t; }
    }
    if (f >= sim.frames[0].length - 1) {
      this.diceAnim = null;
      this.diceDone = Math.max(this.diceDone, an.n || 0);
      const mid = this.dice[0].position.clone().lerp(this.dice[1].position, 0.5);
      mid.y = BOARD_Y;
      this.spawnPuff(mid, '#ffe9a8', 0.6);
    }
  }

  updateTokens(now) {
    this.tokens.forEach((tok, pid) => {
      if (!tok.anim && tok.queue.length && now >= this.busyUntil && !this.diceAnim && tok.queue[0].gate <= this.diceDone) {
        const ev = tok.queue.shift();
        const steps = [];
        if (ev.direct) steps.push(ev.to);
        else {
          let s = ev.from;
          while (s !== ev.to) { s = (s + 1) % 40; steps.push(s); }
        }
        tok.anim = { steps, idx: 0, t0: now, from: tok.obj.position.clone(), hop: ev.direct ? 700 : 210, direct: ev.direct };
      }
      const an = tok.anim;
      if (!an) {
        // Relax any landing squash back to rest
        const s = tok.obj.scale;
        s.y += (1.15 - s.y) * 0.18;
        s.x += (1.15 - s.x) * 0.18;
        s.z = s.x;
        return;
      }
      const t = Math.min(1, (now - an.t0) / an.hop);
      const space = an.steps[an.idx];
      const last = an.idx === an.steps.length - 1;
      const jail = last && tok.target && tok.target.space === space ? tok.target.jail : false;
      const spot = last ? tokenSpot(space, this.slotFor(pid, space, jail), jail) : tokenSpot(space, 7, false);
      const e = ease.outQuad(t);
      tok.obj.position.x = an.from.x + (spot.x - an.from.x) * e;
      tok.obj.position.z = an.from.z + (spot.z - an.from.z) * e;
      const height = an.direct ? 0.55 : last ? 0.16 : 0.09;
      const air = Math.sin(t * Math.PI);
      tok.obj.position.y = BOARD_Y + air * height;
      // Stretch in the air, squash on touchdown
      const sq = t > 0.85 ? 1 - ((t - 0.85) / 0.15) * 0.2 : 1 + air * 0.18;
      tok.obj.scale.set(1.15 / Math.sqrt(sq), 1.15 * sq, 1.15 / Math.sqrt(sq));
      const yaw = (spaceRect(space).side * Math.PI) / 2;
      tok.obj.rotation.y += wrapAngle(yaw - tok.obj.rotation.y) * 0.3;
      tok.obj.rotation.z = -air * 0.22;
      if (t >= 1) {
        an.idx += 1;
        an.from = tok.obj.position.clone();
        an.t0 = now;
        tok.obj.rotation.z = 0;
        sfx.play('tick', last ? 1 : 0.35);
        if (an.idx >= an.steps.length) {
          tok.anim = null;
          tok.space = space;
          tok.obj.rotation.y = (spaceRect(space).side * Math.PI) / 2;
          tok.obj.scale.set(1.45, 0.82, 1.45);
          this.spawnPuff(tok.obj.position, '#ffffff', 0.35);
          if (!tok.queue.length && tok.target) this.placeToken(pid, tok, tok.target.space, tok.target.jail);
        }
      }
    });
  }

  updateEffects(now) {
    this.effects = this.effects.filter((fx) => {
      const t = (now - fx.t0) / fx.dur;
      if (t < 0) return true;
      if (t >= 1) { this.scene.remove(fx.obj); fx.obj.geometry.dispose(); fx.obj.material.dispose(); return false; }
      fx.obj.scale.setScalar(fx.size * (0.2 + ease.outQuad(t)));
      fx.obj.material.opacity = (1 - t) * 0.8;
      return true;
    });
    // Ownership markers grow in, houses drop in and bounce
    this.boardObjects.children.forEach((o) => {
      const pop = o.userData.pop;
      if (pop) {
        const t = (now - pop.t0) / 450;
        if (t >= 0) o.scale.x = t >= 1 ? 1 : Math.max(0.001, ease.outBack(t));
        if (t >= 1) delete o.userData.pop;
      }
      const drop = o.userData.drop;
      if (drop) {
        const t = (now - drop.t0) / 550;
        if (t >= 0) {
          const k = Math.min(1, t);
          o.position.y = BOARD_Y + (1 - ease.outQuad(k)) * 0.6;
          o.scale.setScalar(Math.max(0.001, ease.outBack(k)));
          if (t >= 1) { delete o.userData.drop; sfx.play('tick', 0.8); }
        }
      }
    });
  }

  updateEmotes(now) {
    if (!this.emoteQueue.length || this.isBusy()) return;
    this.emoteQueue = this.emoteQueue.filter((q) => {
      if (now < q.at) return true;
      const e = this.players.get(q.id);
      if (e) e.avatar.emote(q.type);
      return false;
    });
  }

  updateCamera(dt, now) {
    if (this.cine) {
      this.updateCine(dt, now);
      return;
    }
    const me = this.me;
    const cam = this.camera;
    let pos, quat;
    if (this.mode === 'game' && this.boardView) {
      const local = this.players.get(this.localId);
      const seat = SEATS[local ? local.seat : 0];
      const fwd = new THREE.Vector3(-Math.sin(seat.yaw), 0, -Math.cos(seat.yaw));
      // Below the pendant lamp, tilted toward the board from your side.
      pos = new THREE.Vector3(0, BOARD_Y + 2.6, 0).addScaledVector(fwd, -2.1);
      quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.98, seat.yaw, 0, 'YXZ'));
    } else {
      pos = this.firstPersonPose().pos;
      if (this.mode === 'lobby' && me.moving && me.grounded) pos.y += Math.sin(this.bob) * 0.03;
      quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(me.pitch, me.yaw, 0, 'YXZ'));
    }
    const a = this.mode === 'lobby' ? 1 : 1 - Math.exp(-dt * 10);
    cam.position.lerp(pos, a);
    cam.quaternion.slerp(quat, a);
  }

  updateHover() {
    if (this.mode !== 'game' || this.locked() || this.dragging || !this.mouseOverCanvas || this.cine) {
      this.highlight.visible = false;
      this.onHover(-1);
      return;
    }
    this.raycaster.setFromCamera(this.mouse, this.camera);
    const hit = this.raycaster.intersectObject(this.boardMesh)[0];
    const i = hit ? worldToSpace(hit.point.x, hit.point.z) : -1;
    if (i >= 0) {
      const r = spaceRect(i);
      const c = spaceCenter(i);
      this.highlight.scale.set((r.w / TEX) * BOARD_SIZE, (r.h / TEX) * BOARD_SIZE, 1);
      this.highlight.position.set(c.x, BOARD_Y + 0.004, c.z);
      this.highlight.visible = true;
    } else this.highlight.visible = false;
    this.onHover(i, this.mouseClient.x, this.mouseClient.y);
  }

  /** Listener pose for spatial voice. */
  listenerPose() {
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    // In board view or during a camera move, voices still come from your seat.
    const away = this.boardView || this.cine;
    const pos = away ? new THREE.Vector3(this.me.x, SEAT_EYE, this.me.z) : this.camera.position.clone();
    return { pos, fwd, up };
  }
}

// ---------------- character preview (menu) ----------------
export class AvatarPreview {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 30);
    this.camBase = new THREE.Vector3(0, 1.2, 4.6);
    this.lookBase = new THREE.Vector3(0, 0.98, 0);
    this.camera.position.copy(this.camBase);
    this.curLook = this.lookBase.clone();
    this.camera.lookAt(this.curLook);
    // Studio lighting: soft key, cool rim, warm fill
    this.scene.add(new THREE.HemisphereLight('#fff4e6', '#2a2440', 0.9));
    const key = new THREE.SpotLight('#fff3e0', 24, 12, Math.PI / 6, 0.6, 1.2);
    key.position.set(2.2, 4, 3);
    key.target.position.set(0, 0.9, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0004;
    this.scene.add(key, key.target);
    const rim = new THREE.DirectionalLight('#8ab4ff', 2.2);
    rim.position.set(-2.5, 2.5, -3);
    this.scene.add(rim);
    const fill = new THREE.PointLight('#ffb27a', 4, 6);
    fill.position.set(-2, 1, 2);
    this.scene.add(fill);
    // Turntable with a glowing ring
    const plat = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.9, 0.08, 64), new THREE.MeshStandardMaterial({ color: '#1d2033', roughness: 0.35, metalness: 0.4 }));
    plat.position.y = -0.04;
    plat.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.87, 0.012, 8, 96), new THREE.MeshBasicMaterial({ color: '#ffc940' }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.002;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(4, 64), new THREE.ShadowMaterial({ opacity: 0.35 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.079;
    floor.receiveShadow = true;
    this.scene.add(plat, ring, floor);
    this.avatar = new Avatar(undefined, { showName: false });
    this.scene.add(this.avatar.group);
    this.token = null;
    this.spin = Math.PI + 0.5;
    this.spinVel = 0;
    this.drag = null;
    this.zoom = 0;
    this.focus = 'body';
    canvas.addEventListener('pointerdown', (e) => { this.drag = e.clientX; this.spinVel = 0; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      if (this.drag === null) return;
      const d = (e.clientX - this.drag) * 0.01;
      this.spin += d;
      this.spinVel = d * 60;
      this.drag = e.clientX;
    });
    canvas.addEventListener('pointerup', () => { this.drag = null; });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom = THREE.MathUtils.clamp(this.zoom - Math.sign(e.deltaY) * 0.25, 0, 1); }, { passive: false });
    this.canvas = canvas;
    this.running = true;
    this.clock = new THREE.Clock();
    this.firstSet = true;
    const loop = () => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, this.clock.getDelta());
      this.resize();
      if (this.drag === null) {
        this.spinVel *= Math.exp(-dt * 3);
        this.spin += (this.spinVel + 0.25) * dt;
      }
      this.avatar.group.rotation.y = this.spin;
      plat.rotation.y = this.spin;
      this.avatar.update(dt, false);
      if (this.token) {
        this.token.rotation.y -= dt * 1.2;
        this.token.position.y = 0.06 + Math.sin(this.clock.elapsedTime * 2) * 0.04;
      }
      // Camera eases between full body and a face close-up
      const z = this.focus === 'face' ? 1 : this.zoom;
      const camTarget = this.camBase.clone().lerp(new THREE.Vector3(0, 1.52, 2.9), z);
      const lookTarget = this.lookBase.clone().lerp(new THREE.Vector3(0, 1.38, 0), z);
      const k = 1 - Math.exp(-dt * 5);
      this.camera.position.lerp(camTarget, k);
      this.curLook.lerp(lookTarget, k);
      this.camera.lookAt(this.curLook);
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  resize() {
    const pr = this.renderer.getPixelRatio();
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    if (this.canvas.width !== Math.floor(w * pr) || this.canvas.height !== Math.floor(h * pr)) {
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
  }

  setFocus(f) { this.focus = f; }
  react(type) { this.avatar.emote(type); }

  set(cfg, image) {
    const shapeChanged = this.avatar.setConfig(cfg);
    this.avatar.setImage(image);
    if (this.firstSet) { this.avatar.emote('wave'); this.firstSet = false; } else if (shapeChanged) this.avatar.emote('hop');
    if (!this.token || this.tokenKind !== cfg.token) {
      if (this.token) this.scene.remove(this.token);
      this.token = createToken(cfg.token, '#ffc940');
      this.token.scale.setScalar(3.2);
      this.token.position.set(0.8, 0.06, 0.45);
      this.tokenKind = cfg.token;
      this.scene.add(this.token);
    }
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    if (this.avatar && this.avatar.dispose) this.avatar.dispose();
    this.renderer.dispose();
    // Free the WebGL context now: browsers only allow a handful, and the game table needs one.
    this.renderer.forceContextLoss();
  }
}
