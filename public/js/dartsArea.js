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

const GOLD = 'rgba(255,226,122,0.95)';
const BLUE = 'rgba(159,217,255,0.92)';
const PINK = 'rgba(255,158,196,0.9)';
const CHALK_W = 'rgba(245,245,240,0.92)';

/**
 * The doors are redrawn while a new mark is being chalked (a few frames), so their wobble must not
 * change from one redraw to the next: a seeded random, reset at the start of every redraw.
 */
let chalkSeed = 1;
const chalkRand = () => { chalkSeed = (chalkSeed * 16807) % 2147483647; return (chalkSeed - 1) / 2147483646; };

/** A slightly wobbly chalk stroke; k < 1 draws only the first part of it (being written). */
function chalkLine(g, x0, y0, x1, y1, width = 4, color = CHALK_W, k = 1) {
  const mx = (x0 + x1) / 2 + (chalkRand() - 0.5) * 3;
  const my = (y0 + y1) / 2 + (chalkRand() - 0.5) * 3;
  if (k <= 0) return;
  g.strokeStyle = color;
  g.lineWidth = width;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x0, y0);
  if (k >= 1) g.quadraticCurveTo(mx, my, x1, y1);
  else {
    // De Casteljau: the curve from 0 to k.
    const ax = x0 + (mx - x0) * k, ay = y0 + (my - y0) * k;
    const bx = mx + (x1 - mx) * k, by = my + (y1 - my) * k;
    g.quadraticCurveTo(ax, ay, ax + (bx - ax) * k, ay + (by - ay) * k);
  }
  g.stroke();
}

/**
 * Marks in chalk: "/" for 1, "X" for 2, a circled X for 3. `from` marks were already there; the
 * strokes after them are drawn up to `k` (0..1) of the way: the chalk writing them.
 */
function chalkMark(g, cx, cy, n, r = 24, from = n, k = 1) {
  const shown = Math.min(3, n);
  const was = Math.min(3, from);
  const part = (i) => (i < was ? 1 : Math.max(0, Math.min(1, k * (shown - was) - (i - was))));
  if (shown >= 1) chalkLine(g, cx - r * 0.75, cy + r * 0.75, cx + r * 0.75, cy - r * 0.75, 5, CHALK_W, part(0));
  if (shown >= 2) chalkLine(g, cx - r * 0.75, cy - r * 0.75, cx + r * 0.75, cy + r * 0.75, 5, CHALK_W, part(1));
  if (shown >= 3 && part(2) > 0) {
    g.strokeStyle = CHALK_W;
    g.lineWidth = 4;
    g.beginPath();
    g.arc(cx, cy, r * 1.15, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * part(2));
    g.stroke();
  }
  // 21: marks past 3 as a small "+n" next to the circle.
  if (n > 3 && (from > 3 || k >= 1)) chalkText(g, `+${n - 3}`, cx + r * 1.25, cy - r * 0.45, Math.round(r * 0.95), { color: BLUE });
}

/** A little dart drawn in chalk (darts left this turn); a thrown one is just a faint outline. */
function chalkDart(g, x, y, live) {
  const c = live ? CHALK_W : 'rgba(245,245,240,0.18)';
  chalkLine(g, x - 22, y, x + 22, y, 5, c);
  chalkLine(g, x + 22, y, x + 30, y, 2, c);
  chalkLine(g, x - 22, y, x - 32, y - 9, 3, c);
  chalkLine(g, x - 22, y, x - 32, y + 9, 3, c);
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
    this.face.userData.dynamic = true; // kept as its own mesh: the room merges the rest (world.js)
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
    chalkSeed = 4242;
    const s = this.state && this.state.game;
    const slate = (g, w, h) => {
      g.fillStyle = '#20262a';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(255,255,255,${0.012 + chalkRand() * 0.02})`; g.beginPath(); g.arc(chalkRand() * w, chalkRand() * h, 20 + chalkRand() * 60, 0, Math.PI * 2); g.fill(); }
    };
    const doors = this.doorCanvas.map((cv) => { const g = cv.getContext('2d'); slate(g, cv.width, cv.height); return { cv, g, w: cv.width, h: cv.height }; });
    const playing = s && s.state !== 'lobby';
    if (playing && s.mode === 'cricket' && s.sides && s.sides.length) { this.drawCricket(doors[0], s); this.drawTurn(doors[1], s); }
    else if (playing && s.mode === '21') { this.draw21(doors[0], s); this.drawTurn(doors[1], s); }
    else { this.drawPlayers(doors[0], s); if (playing) this.drawTurn(doors[1], s); else this.drawRules(doors[1], s); }
    this.doorTex.forEach((t) => { t.needsUpdate = true; });
  }

  /** Left door, 301/501, Around the Clock, and any game waiting to start: the players and their scores. */
  drawPlayers({ g, w, h }, s) {
    chalkText(g, 'DARTS', w / 2, 70, 58, { align: 'center', color: GOLD });
    if (!s) {
      chalkText(g, 'Step up to', w / 2, 300, 40, { align: 'center' });
      chalkText(g, 'the line and', w / 2, 350, 40, { align: 'center' });
      chalkText(g, 'press E', w / 2, 400, 40, { align: 'center' });
      ['301 · 501', 'Cricket', '21', 'Around', 'the Clock'].forEach((t, i) => chalkText(g, t, w / 2, 500 + i * 44, 34, { align: 'center', color: BLUE }));
      return;
    }
    const short = { '301': '301', '501': '501', cricket: 'CRICKET', 21: 'TWENTY ONE', clock: 'CLOCK' }[s.mode] || '';
    chalkText(g, `${short}${(s.mode === '301' || s.mode === '501') ? `${s.doubleIn ? ' D/I' : ''}${s.doubleOut ? ' D/O' : ''}` : ''}`, w / 2, 125, 36, { align: 'center', color: BLUE });
    s.players.slice(0, 8).forEach((p, i) => {
      const y = 200 + i * 82;
      const won = (s.winners || []).includes(p.id);
      if (s.turn === p.id) chalkText(g, '▸', 14, y, 44, { color: GOLD });
      chalkText(g, p.name.slice(0, 9), 46, y, 40, { color: won ? GOLD : CHALK_W });
      const v = s.state === 'lobby' && (s.mode === 'cricket' || s.mode === '21') ? '' : (s.mode === '301' || s.mode === '501') ? String(p.score) : s.mode === 'clock' ? (p.target > 20 ? 'BULL' : String(p.target)) : '';
      chalkText(g, won ? '★' : v, w - 20, y, 44, { align: 'right', color: won ? GOLD : CHALK_W });
    });
    if (s.state === 'lobby') chalkText(g, `${s.players.length} waiting…`, w / 2, h - 60, 34, { align: 'center', color: PINK });
  }

  /** Right door before the game: house rules for the chosen game. */
  drawRules({ g, w }, s) {
    chalkText(g, 'HOUSE', w / 2, 90, 44, { align: 'center', color: GOLD });
    chalkText(g, 'RULES', w / 2, 140, 44, { align: 'center', color: GOLD });
    const rules = !s || s.mode === '301' || s.mode === '501' ? ['3 darts a turn', 'Bust = back', 'to your score', 'Toe the line!']
      : s.mode === 'cricket' ? ['20 to 15 + bull', '3 marks close', 'Extras score', 'Close all to win']
        : s.mode === '21' ? ['7 rounds:', '20 down to bull', '3 darts each', 'most wins']
          : ['1 to 20 in order', 'then the bull', '3 darts a turn', 'Toe the line!'];
    rules.forEach((t, i) => chalkText(g, t, w / 2, 260 + i * 60, 34, { align: 'center' }));
    if (s && s.fee) chalkText(g, `Pot ${s.pot}`, w / 2, 600, 40, { align: 'center', color: PINK });
  }

  /** Right door during a game: who's throwing, darts left, this turn's darts, the hint. */
  drawTurn({ g, w, h }, s) {
    const marks = s.mode === 'cricket' || s.mode === '21';
    const cur = s.players.find((p) => p.id === (s.turn || s.winner));
    chalkText(g, cur ? cur.name.slice(0, 10) : '', w / 2, 70, 42, { align: 'center', color: GOLD });
    if (s.state === 'over') {
      const names = (s.winners || []).map((id) => (s.players.find((p) => p.id === id) || {}).name).filter(Boolean);
      chalkText(g, s.mode === '21' && s.style === 'solo' ? 'DONE!' : names.length > 1 ? 'SHARED WIN' : 'WINNER', w / 2, 170, 44, { align: 'center', color: GOLD });
      names.slice(0, 4).forEach((n, i) => chalkText(g, n.slice(0, 11), w / 2, 240 + i * 52, 40, { align: 'center' }));
      if (s.result) chalkText(g, s.result.replace(/ · /g, ', ').slice(0, 22), w / 2, 480, 28, { align: 'center', color: BLUE });
    } else {
      // Darts left: three chalk darts, rubbed out as they're thrown.
      const left = s.pulling ? 0 : 3 - s.darts.length;
      for (let i = 0; i < 3; i++) chalkDart(g, w / 2 - 70 + i * 70, 112, i < left);
      for (let i = 0; i < 3; i++) {
        const d = s.darts[i];
        const y = 205 + i * 72;
        chalkText(g, `${i + 1}.`, 24, y, 34, { color: 'rgba(200,200,200,0.7)' });
        const text = !d ? '—' : marks ? (d.note || 'Miss') : `${d.label}${d.bust ? ' ✗' : ''}`;
        chalkText(g, text.slice(0, 18), 74, y, marks && d ? (text.length > 12 ? 26 : 32) : 44);
      }
      if (!marks) chalkText(g, `= ${s.darts.reduce((n, d) => n + d.score, 0)}`, w - 30, 440, 46, { align: 'right' });
      if (s.hint && s.hint.length) {
        chalkText(g, 'Checkout', w / 2, 520, 34, { align: 'center', color: BLUE });
        chalkText(g, s.hint.join(' '), w / 2, 576, 44, { align: 'center', color: BLUE });
      }
      if (s.tip) {
        // "Round 3 – Target: 18 (dart 2 of 3)" → chalk lines.
        const [a, b] = s.tip.split(' (');
        const [r1, r2] = a.split(' – ');
        chalkText(g, r2 ? r1 : a, w / 2, 470, r2 ? 32 : 36, { align: 'center', color: BLUE });
        if (r2) chalkText(g, r2, w / 2, 515, 40, { align: 'center', color: BLUE });
        if (b) chalkText(g, `(${b}`, w / 2, 556, 28, { align: 'center', color: BLUE });
      }
      if (s.mode === 'cricket' && s.roundLimit) chalkText(g, `Round ${s.round}/${s.roundLimit}`, w / 2, 470, 34, { align: 'center', color: BLUE });
    }
    if (s.mode === '21') {
      const unit = s.scoring === 'marks' ? 'marks' : 'pts';
      if (s.tiebreak && s.tiebreak.throws.length) {
        // Tiebreak: each tied player's dart, as a distance or bull / no bull.
        chalkText(g, 'TIEBREAK', w / 2, 600, 32, { align: 'center', color: PINK });
        s.tiebreak.throws.slice(-5).forEach((x, i) => {
          const n = (s.players.find((p) => p.id === x.id) || {}).name || '';
          chalkText(g, n.slice(0, 9), 24, 650 + i * 40, 28);
          chalkText(g, s.tiebreakRule === 'firstBull' ? (x.bull ? 'BULL!' : 'no') : x.dist === null ? 'miss' : `${x.dist}mm`, w - 24, 650 + i * 40, 28, { align: 'right', color: x.bull ? GOLD : CHALK_W });
        });
      } else if (s.style === 'solo') {
        const p = s.players[0];
        const rows = [['Total', `${p.total}`], ['MPR', (p.mpr || 0).toFixed(2)], ['Best', p.best ? `${p.best}` : '—']];
        rows.forEach(([k, v], i) => { chalkText(g, k, 40, 640 + i * 60, 34, { color: 'rgba(200,200,200,0.8)' }); chalkText(g, String(v), w - 40, 640 + i * 60, 38, { align: 'right' }); });
      } else {
        // Head-to-head: everyone's running total.
        chalkText(g, unit, w - 24, 580, 20, { align: 'right', color: 'rgba(200,200,200,0.6)' });
        s.players.slice(0, 6).forEach((p, i) => {
          const y = 612 + i * 42;
          chalkText(g, `${s.turn === p.id ? '▸' : ''}${p.name.slice(0, 9)}`, 24, y, 30, { color: s.turn === p.id ? GOLD : CHALK_W });
          chalkText(g, `${p.total}${p.full ? ' ✓' : ''}`, w - 24, y, 30, { align: 'right', color: p.full ? GOLD : CHALK_W });
        });
      }
    }
    if (s.fee) chalkText(g, `Pot ${s.pot || 0}`, w / 2, h - 30, 32, { align: 'center', color: PINK });
  }

  /** Left door, Cricket: the classic grid, numbers down the middle, a column per player/team. */
  drawCricket({ g, w, h }, s) {
    const sides = s.sides;
    const half = Math.ceil(sides.length / 2);
    const numW = 78;
    const colW = (w - numW - 16) / sides.length;
    const colX = (k) => 8 + (k < half ? k * colW : half * colW + numW + (k - half) * colW) + colW / 2; // centre of a side's column
    const numX = 8 + half * colW + numW / 2;
    const turnSide = s.turn ? (s.players.find((p) => p.id === s.turn) || {}).side : -1;
    chalkText(g, 'CRICKET', w / 2, 52, 40, { align: 'center', color: GOLD });
    const top = 150;
    const rowH = 76;
    // Whose turn: a light box round their column.
    if (turnSide >= 0 && s.state === 'playing') {
      g.fillStyle = 'rgba(255,226,122,0.08)';
      g.fillRect(colX(turnSide) - colW / 2 + 2, 70, colW - 4, top + rowH * 7 + 60 - 70);
      g.strokeStyle = 'rgba(255,226,122,0.55)';
      g.lineWidth = 3;
      g.strokeRect(colX(turnSide) - colW / 2 + 2, 70, colW - 4, top + rowH * 7 + 60 - 70);
    }
    const headSize = sides.length > 2 ? 24 : 30;
    sides.forEach((sd, k) => {
      const won = (s.winners || []).some((id) => sd.members.includes(id));
      const name = s.format === 'teams' ? sd.name.replace('Team ', 'TEAM ') : sd.name;
      chalkText(g, name.slice(0, sides.length > 2 ? 6 : 8), colX(k), 112, headSize, { align: 'center', color: won ? GOLD : sd.out ? 'rgba(245,245,240,0.4)' : CHALK_W });
    });
    D.CRICKET.forEach((t, i) => {
      const y = top + i * rowH;
      const cy = y + rowH / 2;
      chalkText(g, t === 25 ? 'B' : String(t), numX, cy + 14, 42, { align: 'center', color: GOLD });
      sides.forEach((sd, k) => { const [from, kk] = this.markAt(`c:${sd.id}:${t}`, sd.marks[t]); chalkMark(g, colX(k), cy, sd.marks[t], Math.min(26, colW * 0.32), from, kk); });
      if ((s.dead || []).includes(t)) chalkLine(g, 14, cy, w - 14, cy + 2, 4, 'rgba(245,245,240,0.75)');
    });
    const fy = top + rowH * 7 + 46;
    chalkLine(g, 14, fy - 38, w - 14, fy - 38, 2, 'rgba(245,245,240,0.35)');
    sides.forEach((sd, k) => {
      chalkText(g, String(sd.points), colX(k), fy, sides.length > 2 ? 30 : 40, { align: 'center' });
      chalkText(g, (sd.mpr || 0).toFixed(1), colX(k), fy + 52, 26, { align: 'center', color: 'rgba(200,200,200,0.8)' });
    });
    chalkText(g, 'PTS', numX, fy, 24, { align: 'center', color: 'rgba(200,200,200,0.7)' });
    chalkText(g, 'MPR', numX, fy + 52, 22, { align: 'center', color: 'rgba(200,200,200,0.7)' });
    void h;
  }

  /**
   * Left door, 21: the seven targets in order with a chalk arrow on this round's, one column per
   * player (up to 4 fit), marks per round as / X ⊗ and "+n", totals, and "21 ✓" in gold for 3+
   * marks on every target.
   */
  draw21({ g, w, h }, s) {
    chalkText(g, 'TWENTY ONE', w / 2, 52, 36, { align: 'center', color: GOLD });
    const ps = s.players.slice(0, 4);
    const numW = 96;
    const colW = (w - numW - 12) / Math.max(1, ps.length);
    const colX = (k) => numW + 6 + colW * k + colW / 2;
    const top = 130;
    const rowH = 82;
    const cur = s.state === 'playing' && !s.tiebreak && s.target !== null ? D.CRICKET.indexOf(s.target) : -1;
    ps.forEach((p, k) => {
      const won = (s.winners || []).includes(p.id);
      chalkText(g, p.name.slice(0, ps.length > 2 ? 5 : 8), colX(k), 100, ps.length > 2 ? 24 : 28, { align: 'center', color: won ? GOLD : s.turn === p.id ? BLUE : CHALK_W });
    });
    D.CRICKET.forEach((t, i) => {
      const cy = top + i * rowH + rowH / 2;
      const now = i === cur;
      if (now) { chalkText(g, '➜', 6, cy + 14, 36, { color: BLUE }); chalkLine(g, 40, cy + 26, numW - 6, cy + 26, 2, 'rgba(159,217,255,0.6)'); }
      chalkText(g, t === 25 ? 'BULL' : String(t), 62, cy + 13, t === 25 ? 30 : 40, { align: 'center', color: now ? BLUE : i < cur || cur < 0 ? 'rgba(245,245,240,0.55)' : GOLD });
      if (cur >= 0 && i > cur) return; // later rounds: nothing chalked yet
      ps.forEach((p, k) => {
        const [from, kk] = this.markAt(`t:${p.id}:${i}`, p.r21[i]);
        chalkMark(g, colX(k) - (p.r21[i] > 3 ? 12 : 0), cy, p.r21[i], Math.min(22, colW * 0.26), from, kk);
      });
    });
    const fy = top + rowH * 7 + 44;
    chalkLine(g, 14, fy - 36, w - 14, fy - 36, 2, 'rgba(245,245,240,0.35)');
    ps.forEach((p, k) => {
      chalkText(g, String(p.total), colX(k), fy, ps.length > 2 ? 30 : 38, { align: 'center' });
      if (p.full) chalkText(g, '21 ✓', colX(k), fy + 44, 28, { align: 'center', color: GOLD });
    });
    chalkText(g, s.scoring === 'marks' ? 'MARKS' : 'PTS', 52, fy, 22, { align: 'center', color: 'rgba(200,200,200,0.7)' });
    void h;
  }

  // ---------------- state ----------------
  /** Every mark on the boards right now: Cricket per side and target, 21 per player and round. */
  static markMap(s) {
    const out = {};
    if (!s || s.state === 'lobby') return out;
    if (s.mode === 'cricket' && s.sides) s.sides.forEach((sd) => D.CRICKET.forEach((t) => { out[`c:${sd.id}:${t}`] = sd.marks[t]; }));
    if (s.mode === '21') s.players.forEach((p) => p.r21.forEach((n, i) => { out[`t:${p.id}:${i}`] = n; }));
    return out;
  }

  /** [marks already there, how far the new strokes are written] for a cell on the board. */
  markAt(key, n) {
    const a = this.markAnim;
    if (!a || !(key in a.from) || a.from[key] >= n) return [n, 1];
    const k = (performance.now() - a.t0) / a.dur;
    return [a.from[key], Math.max(0, Math.min(1, k))];
  }

  /**
   * delayMs: how long the dart that made new marks is still in the air. The chalk writes them when
   * it lands: a quick scratch, stroke by stroke, with the sound (onChalk).
   */
  sync(state, delayMs = 0) {
    const before = this.marks || {};
    this.state = state;
    const now = DartsArea.markMap(state && state.game);
    const grew = Object.keys(now).filter((k) => k in before && now[k] > before[k]);
    this.marks = now;
    if (grew.length) {
      const from = {};
      grew.forEach((k) => { from[k] = before[k]; });
      const strokes = grew.reduce((n, k) => n + Math.max(1, Math.min(3, now[k]) - Math.min(3, before[k])), 0);
      this.markAnim = { from, t0: performance.now() + delayMs, dur: 160 + 140 * strokes, strokes, sounded: false, done: false };
    }
    this.drawDoors();
  }

  /** Redraw the doors while a mark is being chalked. */
  updateChalk(now) {
    const a = this.markAnim;
    if (!a || a.done || now < a.t0) return;
    if (!a.sounded) { a.sounded = true; if (this.onChalk) this.onChalk(a.strokes); }
    if (now >= a.t0 + a.dur) a.done = true;
    this.drawDoors();
  }

  // ---------------- the coin flip (21 head-to-head) ----------------
  /** A coin spun up from the darts table; lands heads or tails, then onDone(). */
  flipCoin(heads, onDone) {
    if (!this.coin) {
      const face = (text, bg) => {
        const c = document.createElement('canvas');
        c.width = c.height = 128;
        const g = c.getContext('2d');
        g.fillStyle = bg; g.beginPath(); g.arc(64, 64, 62, 0, Math.PI * 2); g.fill();
        g.strokeStyle = 'rgba(80,50,0,0.6)'; g.lineWidth = 6; g.beginPath(); g.arc(64, 64, 52, 0, Math.PI * 2); g.stroke();
        g.fillStyle = '#5a3d06'; g.font = '700 54px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 64, 68);
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        return new THREE.MeshStandardMaterial({ map: t, roughness: 0.3, metalness: 0.75 });
      };
      const edge = new THREE.MeshStandardMaterial({ color: '#c9a14a', roughness: 0.3, metalness: 0.9 });
      this.coin = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.006, 32), [edge, face('M', '#e6c46a'), face('21', '#d9b458')]);
      this.coin.castShadow = true;
      this.coin.userData.dynamic = true;
      this.scene.add(this.coin);
    }
    this.coin.visible = true;
    this.coin.position.copy(this.tableTop).setY(this.tableTop.y + 0.005);
    this.coinFlip = { t0: performance.now(), dur: 1500, heads, spins: 7 + Math.floor(Math.random() * 3), onDone, done: false, hideAt: 0 };
    if (this.onCoin) this.onCoin('flip', this.coin.position.clone());
  }

  updateCoin(now) {
    const f = this.coinFlip;
    if (!f) return;
    const k = Math.min(1, (now - f.t0) / f.dur);
    this.coin.position.y = this.tableTop.y + 0.005 + Math.sin(k * Math.PI) * 0.75;
    // Whole turns, plus a half turn for tails: it lands showing the right face.
    this.coin.rotation.set((f.spins + (f.heads ? 0 : 0.5)) * Math.PI * 2 * (1 - (1 - k) * (1 - k)), 0, 0);
    if (k >= 1 && !f.done) {
      f.done = true;
      f.hideAt = now + 4000;
      if (this.onCoin) this.onCoin('land', this.coin.position.clone());
      if (f.onDone) f.onDone();
    }
    if (f.done && now > f.hideAt) { this.coin.visible = false; this.coinFlip = null; }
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
    this.updateChalk(now);
    this.updateCoin(now);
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
