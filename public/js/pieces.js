import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import NAMES from '/shared/names.js';
import LOOKS from '/shared/looks.js';
import { Cyl, Ball, Pill, Ring3, Box, Rounded, TurnedSmooth } from './geo.js';
import { canvasTex } from './textures.js';
import { drawCoin } from './brand.js';
import { deckBack, spaceIcon, fit, mix } from './boardArt.js';
/**
 * Everything that lies on the Mitro Tycoon table: the players' tokens, houses and villas, banknotes
 * and the two decks. All of it is our own design. Each piece is one merged shape with its colours in
 * the vertices, so it costs one draw call.
 */

/** Collects shapes; `part(geometry, colour, x, y, z, [rx, ry, rz], scale)`. */
function builder() {
  const parts = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  return {
    part(geo, color, x = 0, y = 0, z = 0, [rx, ry, rz] = [0, 0, 0], scale = [1, 1, 1]) {
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), new THREE.Vector3(...scale));
      g.applyMatrix4(m);
      const c = new THREE.Color(color);
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).map((_, i) => [c.r, c.g, c.b][i % 3]), 3));
      Object.keys(g.attributes).forEach((k) => { if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k); });
      parts.push(g);
      return this;
    },
    done() { const g = mergeGeometries(parts); parts.forEach((p) => p.dispose()); return g; },
  };
}

// ---------- tokens ----------
/** What a player can move around the board with (shared with the server: server/game/looks.js). */
export const TOKENS = LOOKS.OPTIONS.token;

const TOKEN_SHAPES = {
  burek(b, C) { // the rolled pie, coiled like a snail, on its tin
    b.part(Cyl(0.07, 0.066, 0.014, 32), C, 0, 0.007);
    b.part(Ring3(0.068, 0.006, 8, 36), C, 0, 0.014, 0, [Math.PI / 2, 0, 0]);
    const pts = Array.from({ length: 60 }, (_, k) => { const a = (k / 59) * Math.PI * 2 * 2.6, r = 0.006 + 0.049 * (k / 59); return new THREE.Vector3(Math.cos(a) * r, 0.031 + 0.006 * (1 - k / 59), Math.sin(a) * r); });
    b.part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 110, 0.0125, 8), '#e0a04a');
  },
  xhezve(b, C) { // the little coffee pot with its long handle
    b.part(TurnedSmooth([[0.0001, 0], [0.046, 0], [0.05, 0.008], [0.046, 0.035], [0.03, 0.06], [0.03, 0.068], [0.042, 0.088], [0.038, 0.088], [0.0001, 0.082]], 32, 30), C);
    b.part(Cyl(0.034, 0.034, 0.003, 24), '#3a1f12', 0, 0.084);
    b.part(Pill(0.0055, 0.1, 4, 10), C, 0.086, 0.088, 0, [0, 0, -Math.PI / 2 + 0.35]);
    b.part(Pill(0.008, 0.035, 4, 10), '#6b3f22', 0.118, 0.1, 0, [0, 0, -Math.PI / 2 + 0.35]);
    b.part(new THREE.ConeGeometry(0.012, 0.02, 4), C, -0.042, 0.086, 0, [0, 0, 1.1]);
  },
  football(b, C) {
    b.part(Ball(0.052, 30, 20), '#f7f5ee', 0, 0.06);
    const phi = (1 + Math.sqrt(5)) / 2;
    [[0, 1, phi], [0, -1, phi], [0, 1, -phi], [0, -1, -phi], [1, phi, 0], [-1, phi, 0], [1, -phi, 0], [-1, -phi, 0], [phi, 0, 1], [phi, 0, -1], [-phi, 0, 1], [-phi, 0, -1]].forEach((p) => {
      const n = new THREE.Vector3(...p).normalize();
      const r = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n));
      b.part(Cyl(0.0165, 0.0175, 0.004, 5), C, n.x * 0.0505, 0.06 + n.y * 0.0505, n.z * 0.0505, [r.x, r.y, r.z]);
    });
    b.part(Ring3(0.03, 0.006, 8, 28), C, 0, 0.006, 0, [Math.PI / 2, 0, 0]);
  },
  tractor(b, C) {
    b.part(Rounded(0.07, 0.035, 0.036, 2, 0.008), C, -0.03, 0.05);
    b.part(Rounded(0.035, 0.014, 0.05, 2, 0.005), C, 0.032, 0.056);
    b.part(Rounded(0.06, 0.006, 0.062, 2, 0.003), C, 0.03, 0.118);
    [[0.008, 0.026], [0.008, -0.026], [0.054, 0.026], [0.054, -0.026]].forEach(([x, z]) => b.part(Cyl(0.0026, 0.0026, 0.062, 6), '#33363d', x, 0.087, z));
    b.part(Cyl(0.004, 0.004, 0.04, 8), '#33363d', -0.045, 0.083);
    [-1, 1].forEach((s) => { b.part(Cyl(0.036, 0.036, 0.018, 24), '#26282e', 0.036, 0.036, s * 0.035, [Math.PI / 2, 0, 0]); b.part(Cyl(0.017, 0.017, 0.02, 16), '#f0c93c', 0.036, 0.036, s * 0.035, [Math.PI / 2, 0, 0]); b.part(Cyl(0.02, 0.02, 0.014, 20), '#26282e', -0.046, 0.02, s * 0.028, [Math.PI / 2, 0, 0]); b.part(Cyl(0.009, 0.009, 0.016, 12), '#f0c93c', -0.046, 0.02, s * 0.028, [Math.PI / 2, 0, 0]); });
  },
  goat(b, C) {
    b.part(Pill(0.026, 0.05, 6, 16), C, 0.008, 0.068, 0, [0, 0, Math.PI / 2], [1, 1, 0.92]);
    [[-0.022, 0.014], [-0.022, -0.014], [0.038, 0.014], [0.038, -0.014]].forEach(([x, z]) => { b.part(Cyl(0.0065, 0.005, 0.045, 10), C, x, 0.027, z); b.part(Cyl(0.006, 0.0065, 0.008, 10), '#33363d', x, 0.004, z); });
    b.part(Pill(0.012, 0.03, 4, 12), C, -0.042, 0.092, 0, [0, 0, 0.7]);
    b.part(Ball(0.0175, 16, 12), C, -0.058, 0.115, 0, [0, 0, 0.35], [1.4, 0.95, 0.85]);
    [-1, 1].forEach((s) => { b.part(Ring3(0.022, 0.0042, 8, 20, 2.3), '#e9dcc0', -0.034, 0.122, s * 0.009, [0, s * -0.25, 0.4]); b.part(Ball(0.008, 8, 6), C, -0.046, 0.117, s * 0.02, [s * 0.7, 0, 0], [0.7, 0.5, 1.7]); });
    b.part(new THREE.ConeGeometry(0.006, 0.026, 8), '#e9dcc0', -0.067, 0.09, 0, [Math.PI, 0, -0.15]); // the beard
    b.part(new THREE.ConeGeometry(0.007, 0.022, 8), C, 0.062, 0.088, 0, [0, 0, -0.8]);
  },
  cifteli(b, C) { // the two-stringed lute, standing on a little stand
    b.part(Cyl(0.036, 0.04, 0.01, 28), '#33363d', 0, 0.005);
    b.part(Ball(0.034, 22, 16), C, 0, 0.048, 0, [0, 0, 0], [0.95, 1.2, 0.5]);
    b.part(Cyl(0.024, 0.024, 0.003, 20), '#f0d9a8', 0, 0.05, 0.0165, [Math.PI / 2, 0, 0], [1, 1, 1.25]);
    b.part(Cyl(0.006, 0.006, 0.004, 14), '#33231a', 0, 0.054, 0.018, [Math.PI / 2, 0, 0]);
    b.part(Rounded(0.01, 0.1, 0.008, 2, 0.003), '#6b3f22', 0, 0.128, 0.004);
    b.part(Rounded(0.016, 0.026, 0.009, 2, 0.003), C, 0, 0.184, 0.002, [-0.2, 0, 0]);
    [-1, 1].forEach((s) => { b.part(Pill(0.0028, 0.012, 3, 6), '#e9dcc0', s * 0.012, 0.184 + s * 0.005, 0.002, [0, 0, Math.PI / 2]); b.part(Cyl(0.0007, 0.0007, 0.15, 4), '#f7f5ee', s * 0.0025, 0.105, 0.019, [-0.04, 0, 0]); });
  },
  hatch(b, C) { // a small square hatchback, no badge on it
    b.part(Rounded(0.136, 0.03, 0.062, 3, 0.009), C, 0, 0.034);
    const s = new THREE.Shape(); s.moveTo(-0.034, 0); s.lineTo(-0.014, 0.032); s.lineTo(0.046, 0.032); s.lineTo(0.064, 0); s.closePath();
    const cab = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 2 });
    b.part(cab, '#26303c', 0, 0.046, -0.025);
    b.part(Rounded(0.062, 0.006, 0.056, 2, 0.003), C, 0.016, 0.081);
    [-1, 1].forEach((k) => { [-0.042, 0.044].forEach((x) => { b.part(Cyl(0.0165, 0.0165, 0.013, 20), '#26282e', x, 0.0165, k * 0.028, [Math.PI / 2, 0, 0]); b.part(Cyl(0.0085, 0.0085, 0.015, 12), '#c9ced6', x, 0.0165, k * 0.028, [Math.PI / 2, 0, 0]); }); b.part(Cyl(0.0065, 0.0065, 0.004, 12), '#fff3c4', -0.068, 0.038, k * 0.021, [0, 0, Math.PI / 2]); b.part(Box(0.004, 0.011, 0.009), '#d23b32', 0.068, 0.04, k * 0.024); b.part(Cyl(0.0028, 0.0028, 0.034, 6), C, 0.018, 0.064, k * 0.0285); });
    b.part(Box(0.004, 0.007, 0.024), '#f7f5ee', -0.0685, 0.027, 0);
  },
  mic(b, C) {
    b.part(Cyl(0.036, 0.04, 0.01, 28), '#33363d', 0, 0.005);
    b.part(Cyl(0.0125, 0.009, 0.075, 18), C, 0, 0.048, 0, [0, 0, -0.2]);
    b.part(Cyl(0.0185, 0.014, 0.012, 20), '#33363d', 0.0095, 0.093, 0, [0, 0, -0.2]);
    b.part(Ball(0.025, 22, 16), '#c9ced6', 0.0145, 0.114, 0);
    [0, 0.8, 1.6, 2.4].forEach((a) => b.part(Ring3(0.0251, 0.0012, 6, 24), '#7b8290', 0.0145, 0.114, 0, [0, a, 0]));
    b.part(Box(0.005, 0.012, 0.004), '#f0c93c', -0.0005, 0.058, 0.011, [0, 0, -0.2]);
  },
  checker(b, C) { // a stack of two tavëll pieces
    [0, 1].forEach((k) => { const c = k ? C : '#f2e6cc', x = k ? 0.008 : 0, y = k * 0.027; b.part(Cyl(0.052, 0.052, 0.018, 36), c, x, y + 0.013); b.part(Cyl(0.047, 0.052, 0.004, 36), c, x, y + 0.024); b.part(Cyl(0.052, 0.047, 0.004, 36), c, x, y + 0.002); });
    [0.038, 0.024].forEach((r) => b.part(Ring3(r, 0.003, 8, 32), C, 0.008, 0.053, 0, [Math.PI / 2, 0, 0]));
    b.part(Ball(0.01, 14, 8), '#f0c93c', 0.008, 0.053, 0, [0, 0, 0], [1, 0.5, 1]);
  },
  horseshoe(b, C) { // standing up, ends to the sky so the luck stays in
    b.part(Rounded(0.07, 0.014, 0.036, 2, 0.005), '#6b3f22', 0, 0.007);
    b.part(Ring3(0.042, 0.0105, 10, 34, Math.PI * 1.34), C, 0, 0.064, 0, [0, 0, Math.PI * 0.83], [1, 1.08, 0.8]);
    for (let k = 0; k < 7; k++) { const a = Math.PI * (0.95 + k * 0.183); b.part(Cyl(0.0032, 0.0032, 0.021, 8), '#33363d', Math.cos(a) * 0.042, 0.064 + Math.sin(a) * 0.045, 0, [Math.PI / 2, 0, 0]); }
  },
};

const tokenGeo = new Map();
/** A token in the player's colour (one mesh in a group). */
export function createToken(kind, color) {
  const k = TOKEN_SHAPES[kind] ? kind : TOKENS[0];
  const key = `${k}|${color}`;
  if (!tokenGeo.has(key)) { const b = builder(); TOKEN_SHAPES[k](b, color); tokenGeo.set(key, b.done()); }
  const g = new THREE.Group();
  const m = new THREE.Mesh(tokenGeo.get(key), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.34 }));
  m.castShadow = true;
  m.scale.setScalar(0.92);
  g.add(m);
  return g;
}

// ---------- houses and villas ----------
/** A roof with four slopes and a ridge: w × d at the bottom, `ridge` long at the top. */
function hipRoof(w, h, d, ridge) {
  const g = new THREE.BufferGeometry();
  const a = [-w / 2, 0, d / 2], b = [w / 2, 0, d / 2], c = [w / 2, 0, -d / 2], e = [-w / 2, 0, -d / 2], p = [-ridge / 2, h, 0], q = [ridge / 2, h, 0];
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([a, b, q, a, q, p, c, e, p, c, p, q, b, c, q, e, a, p].flat()), 3));
  g.computeVertexNormals();
  return g;
}
const buildingGeo = {};
function houseGeo() {
  const b = builder();
  b.part(Box(0.056, 0.036, 0.046, 0.002), '#f6e7c8', 0, 0.018);
  b.part(hipRoof(0.07, 0.026, 0.06, 0.026), '#bf4b2c', 0, 0.035);
  b.part(Box(0.009, 0.02, 0.009, 0), '#8d5a45', 0.016, 0.056, -0.008);
  b.part(Box(0.012, 0.021, 0.003, 0), '#6b3f22', 0.008, 0.0105, 0.0232);
  b.part(Box(0.012, 0.011, 0.003, 0), '#6fb3cf', -0.014, 0.021, 0.0232);
  return b.done();
}
function villaGeo() {
  const b = builder();
  b.part(Box(0.15, 0.006, 0.078, 0), '#7da05a', 0, 0.003);
  b.part(Box(0.104, 0.034, 0.052, 0.002), '#fdf6e6', -0.012, 0.022, -0.006);
  b.part(Box(0.07, 0.032, 0.046, 0.002), '#fdf6e6', -0.028, 0.055, -0.008);
  b.part(hipRoof(0.088, 0.024, 0.062, 0.04), '#8a2f4a', -0.028, 0.071, -0.008);
  b.part(Box(0.05, 0.004, 0.056, 0), '#d9cdb4', 0.028, 0.041, -0.006); // the terrace
  [0.006, 0.028, 0.05].forEach((x) => b.part(Cyl(0.0014, 0.0014, 0.012, 5), '#8a2f4a', x, 0.048, 0.02)); b.part(Box(0.047, 0.0024, 0.0024, 0), '#8a2f4a', 0.028, 0.054, 0.02);
  [-0.05, -0.012].forEach((x) => b.part(Cyl(0.0034, 0.0034, 0.036, 10), '#ffffff', x, 0.023, 0.029)); b.part(Box(0.052, 0.004, 0.018, 0), '#d9cdb4', -0.031, 0.041, 0.026);
  b.part(Box(0.014, 0.025, 0.003, 0), '#6b3f22', -0.031, 0.0185, 0.0205); [0.008, 0.028].forEach((x) => b.part(Box(0.013, 0.014, 0.003, 0), '#6fb3cf', x, 0.024, 0.0205)); [-0.046, -0.01].forEach((x) => b.part(Box(0.013, 0.014, 0.003, 0), '#6fb3cf', x, 0.057, 0.0155));
  b.part(Box(0.028, 0.002, 0.018, 0), '#5cc4e0', 0.055, 0.0068, 0.024); // the pool
  [[0.064, -0.02], [0.066, -0.034]].forEach(([x, z]) => { b.part(new THREE.ConeGeometry(0.0085, 0.034, 8), '#3a7547', x, 0.026, z); });
  return b.done();
}
const buildingMat = () => (buildingGeo.mat = buildingGeo.mat || new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }));
/** One house, or the villa that replaces four of them. Shared shapes: never dispose them. */
export function createBuilding(villa) {
  const k = villa ? 'villa' : 'house';
  buildingGeo[k] = buildingGeo[k] || (villa ? villaGeo() : houseGeo());
  const m = new THREE.Mesh(buildingGeo[k], buildingMat());
  m.castShadow = true;
  m.userData.shared = true;
  return m;
}

// ---------- Maka banknotes ----------
/** Value, colours, width (bigger notes are longer) and the picture on each. */
export const NOTES = [
  { v: 500, c: ['#3b2a6b', '#e8b64c'], w: 0.17, pic: 'tower' },
  { v: 200, c: ['#8e2f3c', '#f6d9a0'], w: 0.163, pic: 'bridge' },
  { v: 100, c: ['#1f6f78', '#f2e3b6'], w: 0.156, pic: 'train' },
  { v: 25, c: ['#b8681c', '#ffe9b8'], w: 0.149, pic: 'cup' },
  { v: 10, c: ['#4b7a32', '#eef0c4'], w: 0.142, pic: 'burek' },
  { v: 5, c: ['#3f5f9a', '#dfeaf7'], w: 0.135, pic: 'goat' },
  { v: 1, c: ['#6a625c', '#f3eee4'], w: 0.128, pic: 'shoe' },
];
const NOTE_PICS = {
  tower: (g) => { g.fillRect(-13, -34, 26, 74); g.beginPath(); g.moveTo(-18, -34); g.lineTo(0, -58); g.lineTo(18, -34); g.fill(); g.clearRect(-3, 20, 6, 20); g.beginPath(); g.arc(0, -18, 8, 0, 7); g.globalCompositeOperation = 'destination-out'; g.fill(); },
  bridge: (g) => { g.beginPath(); g.moveTo(-62, 6); g.quadraticCurveTo(0, -38, 62, 6); g.lineTo(62, 38); g.lineTo(-62, 38); g.fill(); g.globalCompositeOperation = 'destination-out'; [-36, 0, 36].forEach((x) => { g.beginPath(); g.arc(x, 38, 14, Math.PI, 0); g.fill(); }); },
  train: (g) => { g.fillRect(-46, -12, 62, 32); g.fillRect(10, -36, 36, 56); g.fillRect(-36, -34, 12, 24); [-30, -4, 28].forEach((x) => { g.beginPath(); g.arc(x, 27, 12, 0, 7); g.fill(); }); g.globalCompositeOperation = 'destination-out'; g.fillRect(18, -28, 20, 18); },
  cup: (g) => { g.beginPath(); g.moveTo(-34, -22); g.lineTo(28, -22); g.quadraticCurveTo(24, 32, -3, 34); g.quadraticCurveTo(-32, 32, -34, -22); g.fill(); g.lineWidth = 8; g.beginPath(); g.arc(32, -2, 13, -1.5, 1.6); g.stroke(); g.lineWidth = 5; [-18, 0, 16].forEach((x) => { g.beginPath(); g.moveTo(x, -30); g.quadraticCurveTo(x - 8, -40, x, -50); g.stroke(); }); },
  burek: (g) => { g.lineWidth = 13; g.beginPath(); for (let k = 0; k <= 90; k++) { const a = (k / 90) * Math.PI * 4.6, r = 4 + 40 * (k / 90); g[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r * 1.15, Math.sin(a) * r * 0.95); } g.stroke(); },
  goat: (g) => { g.beginPath(); g.ellipse(6, 2, 34, 18, 0, 0, 7); g.fill(); [-18, -8, 24, 32].forEach((x) => g.fillRect(x, 8, 6, 34)); g.beginPath(); g.ellipse(-36, -22, 18, 11, 0.3, 0, 7); g.fill(); g.beginPath(); g.moveTo(-34, -14); g.lineTo(-12, -12); g.lineTo(-22, 8); g.fill(); g.lineWidth = 6; g.beginPath(); g.arc(-16, -32, 16, Math.PI * 0.95, Math.PI * 1.9); g.stroke(); g.beginPath(); g.moveTo(-44, -14); g.lineTo(-34, -12); g.lineTo(-41, 4); g.fill(); },
  shoe: (g) => { g.lineWidth = 15; g.beginPath(); g.arc(0, 2, 30, -0.75, Math.PI + 0.75); g.stroke(); },
};
/** The face of a note (also used in the pictures of the help screen). */
export function paintNote(g, W, H, n) {
  const [dark, light] = n.c;
  g.save();
  g.fillStyle = light; g.fillRect(0, 0, W, H);
  // Woven waves in the paper.
  g.strokeStyle = mix(light, dark, 0.28); g.lineWidth = H * 0.008;
  for (let k = 0; k < 15; k++) { g.beginPath(); for (let x = 0; x <= W; x += 8) g[x ? 'lineTo' : 'moveTo'](x, H * (k / 14) + Math.sin(x / W * 9 + k * 0.9) * H * 0.05); g.stroke(); }
  g.fillStyle = dark; g.fillRect(0, 0, W * 0.27, H);
  g.fillStyle = light; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.save(); g.translate(W * 0.135, H / 2); g.rotate(-Math.PI / 2); fit(g, String(n.v), 0, H * 0.03, H * 0.86, H * 0.42); g.restore();
  // The picture, painted apart so that its windows can be cut out.
  const pic = document.createElement('canvas'); pic.width = pic.height = 160;
  const p = pic.getContext('2d'); p.translate(80, 84); p.fillStyle = p.strokeStyle = dark; p.lineCap = 'round'; NOTE_PICS[n.pic](p);
  g.drawImage(pic, W * 0.47 - H * 0.36, H * 0.1, H * 0.72, H * 0.72);
  g.fillStyle = dark; fit(g, 'MAKA', W * 0.82, H * 0.3, W * 0.26, H * 0.2); g.globalAlpha = 0.8; fit(g, NAMES.city, W * 0.82, H * 0.48, W * 0.24, H * 0.1, 500); g.globalAlpha = 1;
  drawCoin(g, W * 0.82, H * 0.74, H * 0.15, 'M');
  g.strokeStyle = dark; g.lineWidth = H * 0.025; g.strokeRect(H * 0.02, H * 0.02, W - H * 0.04, H - H * 0.04);
  g.restore();
}
/** { geo, mat } for a pile of one kind of note: 1 high, scaled up as the pile grows; the top shows the note, the sides its paper. */
export function noteStack(n) {
  const geo = new THREE.BoxGeometry(n.w, 1, 0.078);
  geo.translate(0, 0.5, 0);
  // The four sides and the bottom look at one pale spot of the picture.
  const uv = geo.attributes.uv, N = geo.attributes.normal;
  for (let i = 0; i < uv.count; i++) if (N.getY(i) < 0.5) uv.setXY(i, 0.3 + uv.getX(i) * 0.002, 0.5 + uv.getY(i) * 0.3);
  const mat = new THREE.MeshStandardMaterial({ map: canvasTex(440, 202, (g, W, H) => paintNote(g, W, H, n), { max: 256 }), roughness: 0.85 });
  return { geo, mat };
}

// ---------- the cards of the two decks ----------
function wrapText(g, text, maxW) {
  const lines = [];
  let line = '';
  String(text || '').split(/\s+/).forEach((w) => {
    const next = line ? `${line} ${w}` : w;
    if (g.measureText(next).width > maxW && line) { lines.push(line); line = w; } else line = next;
  });
  if (line) lines.push(line);
  return lines;
}
/** The front: a coloured spine with the picture of the deck, the text on paper beside it. */
export function paintCard(g, w, h, { deck, name, text, who }) {
  const fati = deck === 'fati';
  const c = fati ? '#1f7a4d' : '#8e2f3c';
  g.save();
  g.beginPath(); g.roundRect(0, 0, w, h, 34); g.clip();
  g.fillStyle = '#fff8e8'; g.fillRect(0, 0, w, h);
  g.fillStyle = c; g.fillRect(0, 0, w * 0.25, h);
  g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 12;
  for (let k = -1; k < 7; k++) { g.beginPath(); g.moveTo(0, k * 70); g.lineTo(w * 0.125, k * 70 + 45); g.lineTo(w * 0.25, k * 70); g.stroke(); }
  g.fillStyle = '#fff8e8'; g.beginPath(); g.arc(w * 0.125, h / 2, w * 0.098, 0, 7); g.fill();
  g.save(); g.translate(w * 0.125, h / 2 + 4); spaceIcon(g, deck, w * 0.135); g.restore();
  const x = w * 0.625;
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillStyle = c; fit(g, name, x, 72, w * 0.66, 46);
  g.fillStyle = 'rgba(42,34,51,.6)'; g.font = '500 24px Inter, "Segoe UI", sans-serif';
  if (who) g.fillText(`for ${who}`, x, 108);
  g.strokeStyle = mix(c, '#fff8e8', 0.55); g.lineWidth = 3; g.setLineDash([10, 9]); g.beginPath(); g.moveTo(w * 0.31, 128); g.lineTo(w * 0.95, 128); g.stroke(); g.setLineDash([]);
  g.fillStyle = '#2a2233';
  let size = 35, lines;
  do { g.font = `600 ${size}px Inter, "Segoe UI", sans-serif`; lines = wrapText(g, text, w * 0.66); size -= 2; } while (lines.length * (size + 11) > h - 165 && size > 16);
  const step = size + 11, y0 = 128 + (h - 128 - lines.length * step) / 2 + step * 0.72;
  lines.forEach((l, i) => g.fillText(l, x, y0 + i * step));
  g.restore();
}
export { deckBack };
