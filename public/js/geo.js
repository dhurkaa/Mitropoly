import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/**
 * High-poly shapes. Round things get more segments than the code asks for (`setDetail` lowers that
 * on slow machines), boxes get bevelled edges that catch the light, and upholstery is really puffed.
 * Shapes with 6 sides or fewer are meant to be angular and stay that way.
 */
let detail = 1.8;
/** 1 = as written, 1.8 = high-poly. Set before anything is built. */
export function setDetail(k) { detail = k; }
/** Build something with fewer segments (characters in the distance), then go back. */
export function withDetail(k, make) {
  const was = detail;
  detail = Math.min(was, k);
  try { return make(); } finally { detail = was; }
}
export const detailNow = () => detail;
export const seg = (n) => (n <= 6 ? n : Math.round(n * detail));

export const Cyl = (rt, rb, h, s = 24, ...rest) => new THREE.CylinderGeometry(rt, rb, h, seg(s), ...rest);
export const Ball = (r, w = 24, h = 16, ...rest) => new THREE.SphereGeometry(r, seg(w), seg(h), ...rest);
export const Pill = (r, len, cap = 6, radial = 12) => new THREE.CapsuleGeometry(r, len, Math.round(cap * detail), seg(radial));
export const Ring3 = (r, tube, a = 8, b = 24, ...rest) => new THREE.TorusGeometry(r, tube, seg(a), seg(b), ...rest);
export const Turned = (pts, s = 20, ...rest) => new THREE.LatheGeometry(pts, seg(s), ...rest);
/** Lathe through a smooth curve (bottles, legs, pots) instead of straight pieces. */
export const TurnedSmooth = (pts, s = 20, steps = 28) => {
  const c = new THREE.CatmullRomCurve3(pts.map(([r, y]) => new THREE.Vector3(r, y, 0)), false, 'centripetal');
  return Turned(c.getPoints(Math.round(steps * Math.min(1.4, detail))).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y)), s);
};

/** A box with a small bevel (same arguments as BoxGeometry). */
export function Box(w, h, d, bevel = 0.008) {
  const r = Math.min(bevel, w * 0.3, h * 0.3, d * 0.3);
  return detail <= 1 || r < 0.0006 ? new THREE.BoxGeometry(w, h, d).toNonIndexed() : new RoundedBoxGeometry(w, h, d, 1, r);
}
/** RoundedBoxGeometry with smoother corners. */
export const Rounded = (w, h, d, s = 2, r = 0.02) => new RoundedBoxGeometry(w, h, d, detail > 1 ? s + 2 : s, r);

/** Smooth normals across duplicated edge vertices (keeps the texture coordinates). */
function smoothNormals(geo) {
  geo.computeVertexNormals();
  const p = geo.attributes.position, n = geo.attributes.normal;
  const sum = new Map();
  const key = (i) => `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)}`;
  for (let i = 0; i < p.count; i++) {
    const k = key(i);
    const v = sum.get(k) || [0, 0, 0];
    v[0] += n.getX(i); v[1] += n.getY(i); v[2] += n.getZ(i);
    sum.set(k, v);
  }
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = sum.get(key(i));
    const l = Math.hypot(x, y, z) || 1;
    n.setXYZ(i, x / l, y / l, z / l);
  }
  return geo;
}

/**
 * Upholstery: a soft box whose faces bulge. `tufts` = { face: 'x'|'y'|'z', sign, cols, rows, depth }
 * pulls buttons into one face, with folds between them. Returns the geometry; `buttons` on it lists
 * where the buttons sit.
 */
export function Cushion(w, h, d, { r = 0.05, puff = 0.02, tufts = null } = {}) {
  const hi = detail > 1;
  const fine = tufts ? [30, 34] : [18, 22]; // without buttons the shape is smooth: fewer pieces do
  const n = (len) => Math.max(4, Math.min(hi ? fine[0] : 10, Math.round(len * (hi ? fine[1] : 12))));
  const geo = new THREE.BoxGeometry(w, h, d, n(w), n(h), n(d));
  const p = geo.attributes.position;
  const half = [w / 2, h / 2, d / 2];
  r = Math.min(r, ...half.map((v) => v * 0.98));
  const inner = half.map((v) => v - r);
  const v = [0, 0, 0];
  const axes = { x: 0, y: 1, z: 2 };
  const ax = tufts ? axes[tufts.face] : -1;
  const [au, av] = ax === 0 ? [2, 1] : ax === 1 ? [0, 2] : [0, 1];
  const spots = [];
  if (tufts) {
    for (let j = 0; j < tufts.rows; j++) {
      const shift = tufts.rows > 1 && j % 2 ? 0.5 : 0;
      for (let i = 0; i < tufts.cols - (shift ? 1 : 0); i++) spots.push([((i + shift + 0.5) / tufts.cols - 0.5) * half[au] * 2 * 0.92, ((j + 0.5) / tufts.rows - 0.5) * half[av] * 2 * 0.86]);
    }
  }
  for (let i = 0; i < p.count; i++) {
    v[0] = p.getX(i); v[1] = p.getY(i); v[2] = p.getZ(i);
    const flat = [Math.abs(v[0]) / half[0], Math.abs(v[1]) / half[1], Math.abs(v[2]) / half[2]];
    // round the edges
    const c = v.map((x, k) => Math.max(-inner[k], Math.min(inner[k], x)));
    const e = v.map((x, k) => x - c[k]);
    const l = Math.hypot(...e) || 1;
    const q = c.map((x, k) => x + (e[k] / l) * r);
    // puff each face outwards in the middle
    for (let k = 0; k < 3; k++) {
      if (flat[k] < 0.999) continue;
      const a = (k + 1) % 3, b = (k + 2) % 3;
      const dome = (1 - flat[a] ** 2) * (1 - flat[b] ** 2);
      let push = puff * dome;
      if (k === ax && Math.sign(v[k]) === tufts.sign) {
        let near = 9;
        spots.forEach(([su, sv]) => { near = Math.min(near, Math.hypot(v[au] - su, v[av] - sv)); });
        const reach = (half[au] * 2) / tufts.cols;
        push -= tufts.depth * Math.exp(-((near / (reach * 0.26)) ** 2)) * Math.min(1, dome * 6);
      }
      q[k] += Math.sign(v[k]) * push;
    }
    p.setXYZ(i, q[0], q[1], q[2]);
  }
  smoothNormals(geo);
  geo.userData.buttons = spots.map(([su, sv]) => { const b = [0, 0, 0]; b[au] = su; b[av] = sv; b[ax] = tufts.sign * (half[ax] + puff * 0.7 - tufts.depth * 0.75); return b; });
  return geo;
}

/** A plant leaf: pointed oval, folded along the middle and arching over. */
export function Leaf(len = 0.6, width = 0.14, arch = 0.9) {
  const nx = detail > 1 ? 6 : 2, ny = detail > 1 ? 16 : 6;
  const g = new THREE.PlaneGeometry(1, 1, nx, ny);
  const p = g.attributes.position;
  let y = 0, z = 0;
  const spine = [[0, 0]];
  for (let j = 1; j <= ny; j++) { const a = arch * (j / ny) ** 1.4; y += Math.cos(a) * (len / ny); z += Math.sin(a) * (len / ny); spine.push([y, z]); }
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * 2, t = p.getY(i) + 0.5;
    const wd = width * Math.sin(Math.PI * Math.min(1, 0.06 + t * 0.94) ** 0.75) * 0.5;
    const [sy, sz] = spine[Math.round(t * ny)];
    p.setXYZ(i, u * wd, sy, sz - Math.abs(u) * wd * 0.45 + Math.sin(t * 26) * 0.0025 * Math.abs(u));
  }
  g.computeVertexNormals();
  return g;
}

/** Heavy curtain cloth with deep folds. */
export function Drape(w, h, folds = 6, depth = 0.05) {
  const g = new THREE.PlaneGeometry(w, h, Math.round(folds * 8 * Math.min(1.5, detail)), 12);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), t = 0.5 - p.getY(i) / h; // 0 at the rod, 1 at the hem
    const a = (x / w) * folds * Math.PI * 2;
    p.setX(i, x + Math.sin(a * 0.5 + t * 2) * 0.012 * t);
    p.setZ(i, (Math.sin(a) * 0.8 + Math.sin(a * 0.5 + 1.3) * 0.35) * depth * (0.65 + 0.35 * t));
  }
  g.computeVertexNormals();
  return g;
}
