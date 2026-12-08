import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import D from '/shared/dartsBoard.js';
import * as TX from './textures.js';

/**
 * The darts corner on the east wall: a cabinet whose open doors are chalk scoreboards, the board
 * (drawn from the same geometry the server scores with), the oche on the floor, a high table with
 * a cup of darts, and the darts themselves: flights, sticking, dropping and being pulled out.
 *
 * Board coordinates (what the server uses): metres from the bull as the thrower sees it,
 * +x right, +y up. The thrower faces +x (east), so board +x is world +z.
 */
export const DARTS = D;
const P = D.PLACE;
const FACE_X = P.board.x - 0.001;
const WALL_X = 14.985;
const CHALK = '"Gochi Hand", "Comic Sans MS", cursive';
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** Board point → world. */
export function boardToWorld(bx, by, x = FACE_X) { return new THREE.Vector3(x, P.board.y + by, P.board.z + bx); }
/** World → board point (on the board's plane). */
export function worldToBoard(v) { return { x: v.z - P.board.z, y: v.y - P.board.y }; }

/** Where the thrower stands, and where everyone else waits. */
export const STANCE = { x: P.ocheX - 0.28, z: P.board.z + 0.12, yaw: -Math.PI / 2 };
export const WAIT_SPOT = { x: P.ocheX - 1.7, z: P.board.z - 0.9 };

/** True when (x, z) is in the throwing lane right behind the line. */
export function nearOche(x, z, range = 1.4) {
  return x <= P.ocheX + 0.3 && x >= P.ocheX - range && Math.abs(z - P.board.z) <= P.laneHalf + 0.4;
}

function boardTexture() {
  const S = 1024;
  return TX.canvasTex(S, S, (g) => {
    const c = S / 2;
    const k = c / D.R.board; // px per metre
    const ring = (r0, r1, a0, a1, color) => {
      g.fillStyle = color;
      g.beginPath();
      g.arc(c, c, r1 * k, a0, a1);
      g.arc(c, c, r0 * k, a1, a0, true);
      g.closePath();
      g.fill();
    };
    g.fillStyle = '#121212';
    g.fillRect(0, 0, S, S);
    // Segments: board angle a (from the top, clockwise) → canvas angle a − 90°.
    D.SEGMENTS.forEach((seg, i) => {
      const a0 = ((i * 18 - 9 - 90) * Math.PI) / 180;
      const a1 = ((i * 18 + 9 - 90) * Math.PI) / 180;
      const dark = i % 2 === 0;
      ring(D.R.outerBull, D.R.trebleIn, a0, a1, dark ? '#1b1b1b' : '#efe2c4');
      ring(D.R.trebleIn, D.R.trebleOut, a0, a1, dark ? '#c62828' : '#2e7d32');
      ring(D.R.trebleOut, D.R.doubleIn, a0, a1, dark ? '#1b1b1b' : '#efe2c4');
      ring(D.R.doubleIn, D.R.doubleOut, a0, a1, dark ? '#c62828' : '#2e7d32');
      // Number ring
      const na = (i * 18 * Math.PI) / 180;
      const nr = (D.R.doubleOut + D.R.board) / 2;
      g.save();
      g.translate(c + Math.sin(na) * nr * k, c - Math.cos(na) * nr * k);
      g.fillStyle = '#f1f1f1';
      g.font = `700 ${Math.round(0.032 * k)}px Arial, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(seg), 0, 0);
      g.restore();
    });
    ring(D.R.bull, D.R.outerBull, 0, Math.PI * 2, '#2e7d32');
    ring(0, D.R.bull, 0, Math.PI * 2, '#c62828');
    // Wires
    g.strokeStyle = 'rgba(210,210,210,0.85)';
    g.lineWidth = 2;
    [D.R.bull, D.R.outerBull, D.R.trebleIn, D.R.trebleOut, D.R.doubleIn, D.R.doubleOut].forEach((r) => { g.beginPath(); g.arc(c, c, r * k, 0, Math.PI * 2); g.stroke(); });
    for (let i = 0; i < 20; i++) {
      const a = ((i * 18 - 9) * Math.PI) / 180;
      g.beginPath();
      g.moveTo(c + Math.sin(a) * D.R.outerBull * k, c - Math.cos(a) * D.R.outerBull * k);
      g.lineTo(c + Math.sin(a) * D.R.doubleOut * k, c - Math.cos(a) * D.R.doubleOut * k);
      g.stroke();
    }
    // Sisal speckle
    for (let i = 0; i < 9000; i++) {
      const r = Math.sqrt(Math.random()) * D.R.doubleOut * k;
      const a = Math.random() * Math.PI * 2;
      g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},0.06)`;
      g.fillRect(c + Math.cos(a) * r, c + Math.sin(a) * r, 2, 2);
    }
  }, { aniso: 8 });
}

/** A dart pointing along +x (tip at the origin's +x end). */
export function createDart(color = '#c62828') {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: '#cfd4da', roughness: 0.25, metalness: 0.9 });
  const tung = new THREE.MeshStandardMaterial({ color: '#5b6066', roughness: 0.35, metalness: 0.85 });
  const shaftM = new THREE.MeshStandardMaterial({ color: '#202020', roughness: 0.5 });
  const flightM = new THREE.MeshStandardMaterial({ color, roughness: 0.6, side: THREE.DoubleSide });
  const along = (geo) => { geo.rotateZ(-Math.PI / 2); return geo; }; // y axis → +x
  const point = new THREE.Mesh(along(new THREE.ConeGeometry(0.0022, 0.035, 8)), steel);
  point.position.x = 0.0175;
  const barrel = new THREE.Mesh(along(new THREE.CylinderGeometry(0.0055, 0.0045, 0.05, 12)), tung);
  barrel.position.x = -0.025;
  const shaft = new THREE.Mesh(along(new THREE.CylinderGeometry(0.0025, 0.0028, 0.045, 8)), shaftM);
  shaft.position.x = -0.072;
  g.add(point, barrel, shaft);
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(-0.04, 0), new THREE.Vector2(-0.052, 0.018), new THREE.Vector2(-0.018, 0.014)])), flightM);
    f.position.x = -0.082;
    f.rotation.x = (i * Math.PI * 2) / 3;
    g.add(f);
  }
  g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  g.scale.setScalar(1.33); // the board is 1.33× life size, so are the darts
  return g;
}

/** Chalk text helper for the door boards. */
function chalkText(g, text, x, y, size, { color = 'rgba(245,245,240,0.92)', align = 'left' } = {}) {
  g.font = `${size}px ${CHALK}`;
  g.textAlign = align;
  g.fillStyle = color;
  g.fillText(text, x, y);
}

export class DartsArea {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.flying = [];  // darts in the air
    this.stuck = [];   // darts in the board / wall / on the floor
    this.state = null;
    this.colliders = [];
    this.build();
  }

  build() {
    const r = this.root;
    const wood = new THREE.MeshStandardMaterial({ map: TX.darkWood([1, 2]), color: '#8a5a32', roughness: 0.55 });
    const bz = P.board.z;
    const by = P.board.y;
    // Cabinet back + sides
    const W = 0.78;
    const H = 0.86;
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.03, H, W), wood);
    back.position.set(WALL_X - 0.015, by, bz);
    r.add(back);
    [[0, H / 2], [0, -H / 2]].forEach(([, dy]) => { const b = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.03, W), wood); b.position.set(WALL_X - 0.065, by + dy, bz); b.castShadow = true; r.add(b); });
    [-1, 1].forEach((s) => { const b = new THREE.Mesh(new THREE.BoxGeometry(0.13, H, 0.03), wood); b.position.set(WALL_X - 0.065, by, bz + s * W / 2); b.castShadow = true; r.add(b); });
    // The board: black rim + the printed face (a disc facing the room).
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(D.R.board, D.R.board, 0.04, 48), new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.8 }));
    rim.rotation.z = Math.PI / 2;
    rim.position.set(FACE_X + 0.021, by, bz);
    r.add(rim);
    this.face = new THREE.Mesh(new THREE.CircleGeometry(D.R.board, 96), new THREE.MeshStandardMaterial({ map: boardTexture(), roughness: 0.95 }));
    this.face.rotation.y = -Math.PI / 2;
    this.face.position.set(FACE_X, by, bz);
    this.face.receiveShadow = true;
    r.add(this.face);
    // Board light
    // The board lamp is faked with a little self-light on the face (a real light costs every pixel).
    this.face.material.emissive = new THREE.Color('#ffffff');
    this.face.material.emissiveMap = this.face.material.map;
    this.face.material.emissiveIntensity = 0.32;
    const lamp = { position: new THREE.Vector3(WALL_X - 0.55, by + 0.75, bz) };
    const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, 0.08, 16, 1, true), new THREE.MeshStandardMaterial({ color: '#222', roughness: 0.4, metalness: 0.6, side: THREE.DoubleSide }));
    hood.position.copy(lamp.position);
    hood.rotation.z = -0.9;
    r.add(hood);

    // Doors: open, angled toward the oche; their inside is a chalkboard.
    this.doorCanvas = [];
    this.doorTex = [];
    [-1, 1].forEach((side, i) => {
      const dw = W / 2;
      const hinge = new THREE.Vector3(WALL_X - 0.13, by, bz + side * W / 2);
      const phi = (52 * Math.PI) / 180; // opened 128°: 52° off the wall
      const along = new THREE.Vector3(-Math.sin(phi), 0, side * Math.cos(phi)); // from the hinge outwards
      const c = hinge.clone().addScaledVector(along, dw / 2);
      const n = new THREE.Vector3(-Math.cos(phi), 0, -side * Math.sin(phi)); // the chalk side faces the players
      const g = new THREE.Group();
      g.position.copy(c);
      g.lookAt(c.clone().add(n));
      r.add(g);
      const slab = new THREE.Mesh(new RoundedBoxGeometry(dw, H, 0.03, 2, 0.008), wood);
      slab.position.z = -0.018;
      slab.castShadow = true;
      g.add(slab);
      const canvas = document.createElement('canvas');
      canvas.width = 384; canvas.height = 880;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      const slate = new THREE.Mesh(new THREE.PlaneGeometry(dw - 0.04, H - 0.05), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.14 }));
      slate.position.z = 0.0005;
      g.add(slate);
      this.doorCanvas[i] = canvas;
      this.doorTex[i] = tex;
    });

    // The oche: a brass strip on the floor.
    const oche = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, P.laneHalf * 2 * 0.8), new THREE.MeshStandardMaterial({ color: '#c9a14a', roughness: 0.3, metalness: 0.85 }));
    oche.position.set(P.ocheX, 0.006, bz);
    oche.receiveShadow = true;
    r.add(oche);
    const mat = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 1.5), new THREE.MeshStandardMaterial({ map: TX.fabric('#22262a', [3, 2]), roughness: 1 }));
    mat.rotation.x = -Math.PI / 2;
    mat.position.set((P.ocheX + WALL_X) / 2 - 0.1, 0.004, bz);
    mat.receiveShadow = true;
    r.add(mat);
    const label = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.12), new THREE.MeshBasicMaterial({ map: TX.canvasTex(256, 64, (g) => { g.fillStyle = '#d8c27a'; g.font = '700 40px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('OCHE', 128, 34); }), transparent: true, opacity: 0.8 }));
    label.rotation.set(-Math.PI / 2, 0, -Math.PI / 2);
    label.position.set(P.ocheX - 0.12, 0.007, bz);
    r.add(label);

    // High table with the cup of darts (and an ashtray, see world.js).
    const tx = P.ocheX - 0.9;
    const tz = bz - 1.45;
    this.tableTop = new THREE.Vector3(tx, 1.06, tz);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.04, 32), wood);
    top.position.set(tx, 1.04, tz);
    top.castShadow = top.receiveShadow = true;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.02, 12), new THREE.MeshStandardMaterial({ color: '#2a2a2a', roughness: 0.4, metalness: 0.7 }));
    leg.position.set(tx, 0.51, tz);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.03, 24), leg.material);
    foot.position.set(tx, 0.015, tz);
    r.add(top, leg, foot);
    this.colliders.push({ minX: tx - 0.33, maxX: tx + 0.33, minZ: tz - 0.33, maxZ: tz + 0.33 });
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.035, 0.1, 20, 1, true), new THREE.MeshStandardMaterial({ color: '#b0b8c0', roughness: 0.3, metalness: 0.8, side: THREE.DoubleSide }));
    cup.position.set(tx + 0.1, 1.11, tz + 0.06);
    r.add(cup);
    this.cupPos = cup.position.clone().setY(1.16);
    ['#c62828', '#1565c0', '#2e7d32', '#f9a825', '#6a1b9a', '#ef6c00'].forEach((col, i) => {
      const d = createDart(col);
      d.rotation.z = Math.PI / 2 - 0.1 * (i % 3 - 1);
      d.rotation.y = (i / 6) * Math.PI * 2;
      d.position.set(cup.position.x + Math.cos(i) * 0.015, 1.13, cup.position.z + Math.sin(i) * 0.015);
      r.add(d);
    });
    this.ashtraySpot = new THREE.Vector3(tx - 0.12, 1.06, tz - 0.08);
    this.drawDoors();
  }

  // ---------------- chalk scoreboard on the doors ----------------
  drawDoors() {
    const s = this.state && this.state.game;
    const slate = (g, w, h) => {
      g.fillStyle = '#20262a';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(255,255,255,${0.012 + Math.random() * 0.02})`; g.beginPath(); g.arc(Math.random() * w, Math.random() * h, 20 + Math.random() * 60, 0, Math.PI * 2); g.fill(); }
    };
    // Left door: the players.
    {
      const cv = this.doorCanvas[0];
      const g = cv.getContext('2d');
      slate(g, cv.width, cv.height);
      chalkText(g, 'DARTS', cv.width / 2, 70, 58, { align: 'center', color: 'rgba(255,226,122,0.95)' });
      if (!s) {
        chalkText(g, 'Step up to', cv.width / 2, 300, 40, { align: 'center' });
        chalkText(g, 'the line and', cv.width / 2, 350, 40, { align: 'center' });
        chalkText(g, 'press E', cv.width / 2, 400, 40, { align: 'center' });
        chalkText(g, '501 · Around', cv.width / 2, 520, 34, { align: 'center', color: 'rgba(159,217,255,0.9)' });
        chalkText(g, 'the Clock', cv.width / 2, 560, 34, { align: 'center', color: 'rgba(159,217,255,0.9)' });
      } else {
        chalkText(g, s.mode === '501' ? `501${s.doubleOut ? ' D/O' : ''}` : 'CLOCK', cv.width / 2, 125, 36, { align: 'center', color: 'rgba(159,217,255,0.9)' });
        s.players.slice(0, 8).forEach((p, i) => {
          const y = 200 + i * 82;
          const cur = s.turn === p.id;
          const won = s.winner === p.id;
          if (cur) chalkText(g, '▸', 14, y, 44, { color: 'rgba(255,226,122,0.95)' });
          chalkText(g, p.name.slice(0, 9), 46, y, 40, { color: won ? 'rgba(255,226,122,1)' : 'rgba(245,245,240,0.92)' });
          const v = s.mode === '501' ? String(p.score) : p.target > 20 ? 'BULL' : String(p.target);
          chalkText(g, won ? '★' : v, cv.width - 20, y, 44, { align: 'right', color: won ? 'rgba(255,226,122,1)' : 'rgba(245,245,240,0.92)' });
        });
        if (s.state === 'lobby') chalkText(g, `${s.players.length} waiting…`, cv.width / 2, cv.height - 60, 34, { align: 'center', color: 'rgba(255,158,196,0.9)' });
      }
      this.doorTex[0].needsUpdate = true;
    }
    // Right door: this turn's darts and the checkout.
    {
      const cv = this.doorCanvas[1];
      const g = cv.getContext('2d');
      slate(g, cv.width, cv.height);
      if (!s || s.state === 'lobby') {
        chalkText(g, 'HOUSE', cv.width / 2, 90, 44, { align: 'center', color: 'rgba(255,226,122,0.95)' });
        chalkText(g, 'RULES', cv.width / 2, 140, 44, { align: 'center', color: 'rgba(255,226,122,0.95)' });
        ['3 darts a turn', 'Bust = back', 'to your score', 'Toe the line!'].forEach((t, i) => chalkText(g, t, cv.width / 2, 260 + i * 60, 34, { align: 'center' }));
        if (s && s.fee) chalkText(g, `Pot ${s.pot}`, cv.width / 2, 600, 40, { align: 'center', color: 'rgba(255,158,196,0.9)' });
      } else {
        const cur = s.players.find((p) => p.id === (s.turn || s.winner));
        chalkText(g, cur ? cur.name.slice(0, 10) : '', cv.width / 2, 80, 42, { align: 'center', color: 'rgba(255,226,122,0.95)' });
        for (let i = 0; i < 3; i++) {
          const d = s.darts[i];
          chalkText(g, `${i + 1}.`, 40, 200 + i * 80, 38, { color: 'rgba(200,200,200,0.7)' });
          chalkText(g, d ? `${d.label}${d.bust ? ' ✗' : ''}` : '—', 110, 200 + i * 80, 46);
        }
        const total = s.darts.reduce((n, d) => n + d.score, 0);
        chalkText(g, `= ${total}`, cv.width - 30, 470, 46, { align: 'right' });
        if (s.hint && s.hint.length) {
          chalkText(g, 'Checkout', cv.width / 2, 580, 34, { align: 'center', color: 'rgba(159,217,255,0.9)' });
          chalkText(g, s.hint.join(' '), cv.width / 2, 640, 44, { align: 'center', color: 'rgba(159,217,255,0.95)' });
        }
        if (s.fee) chalkText(g, `Pot ${s.pot || 0}`, cv.width / 2, cv.height - 50, 36, { align: 'center', color: 'rgba(255,158,196,0.9)' });
      }
      this.doorTex[1].needsUpdate = true;
    }
  }

  // ---------------- state ----------------
  sync(state) {
    this.state = state;
    this.drawDoors();
  }

  /**
   * A dart was thrown (server result). from: where it left the hand (world). onLand(where, pos)
   * fires when it hits.
   */
  throwDart(dart, from, onLand, color) {
    const m = createDart(color);
    this.scene.add(m);
    let to;
    let end = 'stick';
    if (dart.where === 'board') to = boardToWorld(dart.x, dart.y, FACE_X + 0.006);
    else if (dart.where === 'wall') to = boardToWorld(dart.x, dart.y, WALL_X - 0.004);
    else {
      // Floor: short throws drop in front of the line; bounces fall from the wall.
      end = 'drop';
      to = dart.short ? new THREE.Vector3(Math.min(P.ocheX + dart.short * 2.5, WALL_X - 0.4), Math.max(0.3, P.board.y + dart.y), P.board.z + dart.x) : boardToWorld(dart.x, dart.y, WALL_X - 0.02);
    }
    const start = from ? new THREE.Vector3(from.x, from.y, from.z) : new THREE.Vector3(STANCE.x + 0.2, 1.6, STANCE.z);
    const dist = start.distanceTo(to);
    const f = { m, start, to, t0: performance.now(), dur: Math.max(0.25, (dart.flight || 0.4)) * 1000, h: 0.08 + dist * 0.045, end, dart, onLand, spin: 18 + Math.random() * 10 };
    m.position.copy(start);
    this.flying.push(f);
    return f;
  }

  /** The darts come out of the board and go back to the cup. */
  pullOut() {
    const now = performance.now();
    this.stuck.forEach((s) => { if (!s.pulling) { s.pulling = now; s.from = s.m.position.clone(); } });
  }

  clearAll() {
    [...this.stuck, ...this.flying].forEach((s) => this.scene.remove(s.m));
    this.stuck = [];
    this.flying = [];
  }

  update(dt, now) {
    const tmp = new THREE.Vector3();
    this.flying = this.flying.filter((f) => {
      const k = Math.min(1, (now - f.t0) / f.dur);
      const p = f.start.clone().lerp(f.to, k);
      p.y += Math.sin(k * Math.PI) * f.h * (f.end === 'drop' && f.dart.short ? 1.6 : 1);
      // Point along the path.
      const k2 = Math.min(1, k + 0.02);
      tmp.copy(f.start).lerp(f.to, k2);
      tmp.y += Math.sin(k2 * Math.PI) * f.h;
      f.m.position.copy(p);
      if (tmp.distanceToSquared(p) > 1e-10) f.m.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), tmp.sub(p).normalize());
      f.m.rotateX(k * f.spin);
      if (k < 1) return true;
      if (f.end === 'stick') {
        // In the board with a little droop.
        f.m.quaternion.setFromEuler(new THREE.Euler((Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.15, 0.12 + Math.random() * 0.12, 'YXZ'));
        this.stuck.push({ m: f.m, kind: f.dart.where });
      } else {
        this.stuck.push({ m: f.m, kind: 'floor', vel: new THREE.Vector3(-0.6 - Math.random() * 0.5, f.dart.short ? -0.5 : 0.3, (Math.random() - 0.5) * 0.6), spin: 8 + Math.random() * 6, landed: false });
      }
      if (f.onLand) f.onLand(f.dart, f.to.clone());
      return false;
    });
    this.stuck = this.stuck.filter((s) => {
      if (s.kind === 'floor' && !s.landed) {
        s.vel.y -= 9.8 * dt;
        s.m.position.addScaledVector(s.vel, dt);
        s.m.rotateZ(s.spin * dt);
        if (s.m.position.y <= 0.012) {
          s.m.position.y = 0.012;
          s.landed = true;
          s.m.quaternion.setFromEuler(new THREE.Euler(0, Math.random() * Math.PI * 2, 0));
          if (this.onClatter) this.onClatter(s.m.position.clone());
        }
      }
      if (s.pulling) {
        const k = Math.min(1, (now - s.pulling) / 900);
        const out = s.from.clone().add(new THREE.Vector3(-0.08, 0, 0));
        if (k < 0.3) s.m.position.lerpVectors(s.from, out, k / 0.3);
        else {
          const q = ease((k - 0.3) / 0.7);
          s.m.position.lerpVectors(out, this.cupPos, q);
          s.m.position.y += Math.sin(q * Math.PI) * 0.4;
          s.m.scale.setScalar(1 - q * 0.6);
        }
        if (k >= 1) { this.scene.remove(s.m); return false; }
      }
      return true;
    });
  }
}
