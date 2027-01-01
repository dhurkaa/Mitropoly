import { drawCoin, DISPLAY } from './brand.js';
/**
 * The pictures of the Mitro Tycoon board, all drawn here: the four big corners, the marks of the
 * colour groups, the small icons and the view of the town. Each function draws around 0,0.
 */
const TAU = Math.PI * 2;
const INK = '#2a2233';

export function mix(a, b, k) {
  const p = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const A = p(a), B = p(b);
  return `#${A.map((v, i) => Math.round(v + (B[i] - v) * k).toString(16).padStart(2, '0')).join('')}`;
}

const blob = (g, x, y, rx, ry = rx, rot = 0) => { g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, TAU); g.fill(); };
const slab = (g, x, y, w, h, r = 0) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
const poly = (g, pts) => { g.beginPath(); pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y)); g.closePath(); g.fill(); };
const line = (g, pts, w) => { g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.beginPath(); pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y)); g.stroke(); };

/** Each colour group also has a mark, so nobody needs to tell the colours apart. s = half its size. */
export function groupMark(g, group, s, color = '#fff') {
  g.save();
  g.scale(s / 10, s / 10);
  g.fillStyle = g.strokeStyle = color;
  switch (group) {
    case 'copper': slab(g, -9, -5, 18, 11, 5); g.strokeStyle = 'rgba(40,20,10,.5)'; [-4, 0, 4].forEach((x) => line(g, [[x - 1.5, -2], [x + 1.5, 2.5]], 1.4)); break; // a loaf
    case 'teal': [-4, 1, 6].forEach((y) => { g.lineWidth = 2.6; g.lineCap = 'round'; g.beginPath(); g.moveTo(-9, y); g.quadraticCurveTo(-4.5, y - 6, 0, y); g.quadraticCurveTo(4.5, y + 6, 9, y); g.stroke(); }); break; // the river
    case 'violet': line(g, [[-5, 8], [5, -5]], 2.6); g.lineWidth = 3; g.beginPath(); g.arc(-1.5, 4, 12, -1.45, -0.1); g.stroke(); break; // a pick
    case 'orange': slab(g, -8, -4, 12, 11, 4); g.lineWidth = 2; g.beginPath(); g.arc(5, 0.5, 3.4, -1.4, 1.4); g.stroke(); line(g, [[-4, -7], [-4, -9.5]], 1.6); line(g, [[0, -7], [0, -9.5]], 1.6); break; // a cup
    case 'raspberry': poly(g, Array.from({ length: 10 }, (_, k) => { const r = k % 2 ? 4 : 9.5, a = -Math.PI / 2 + (k * Math.PI) / 5; return [Math.cos(a) * r, Math.sin(a) * r]; })); break; // a star
    case 'lime': blob(g, 0, 2, 7.5, 6.8); blob(g, 4, -7, 4.4, 2, -0.6); line(g, [[0, -3], [0, -8]], 1.8); break; // an apple
    case 'forest': poly(g, [[0, -10], [6, -2], [-6, -2]]); poly(g, [[0, -5], [8, 5], [-8, 5]]); slab(g, -1.5, 5, 3, 4); break; // a pine
    case 'night': g.beginPath(); g.arc(0, 0, 9, 0.5, TAU - 0.9); g.quadraticCurveTo(-4, 0, 7.9, 4.3); g.fill(); break; // the moon
    default: blob(g, 0, 0, 7);
  }
  g.restore();
}

/** Small pictures for the spaces without a street. A board's own icon (an emoji) is looked up here first. */
const wheel = (g, x, y, r) => { g.fillStyle = INK; blob(g, x, y, r); g.fillStyle = '#c9ced6'; blob(g, x, y, r * 0.45); };
const van = (g, body, long) => {
  g.fillStyle = body; slab(g, -46, -24, 92, 42, 9); if (!long) poly(g, [[30, -24], [46, -2], [46, 6], [20, 6]]);
  g.fillStyle = '#cfeaf2'; for (let x = -38; x < 24; x += 19) slab(g, x, -17, 14, 14, 3); slab(g, 26, -17, 15, 17, 3);
  g.fillStyle = '#fff3c4'; slab(g, 40, 3, 6, 6, 2);
  wheel(g, -25, 20, 9); wheel(g, 25, 20, 9);
};
const ICONS = {
  '🚂': (g) => {
    g.fillStyle = '#3d4654'; slab(g, -40, -12, 58, 26, 8); g.fillStyle = '#c0532d'; slab(g, 10, -34, 32, 48, 5);
    g.fillStyle = '#cfeaf2'; slab(g, 17, -27, 18, 15, 3); g.fillStyle = '#3d4654'; slab(g, -32, -30, 11, 20, 2); slab(g, -36, -34, 19, 6, 3);
    g.fillStyle = '#e2b23c'; slab(g, -10, -19, 10, 8, 4); [-28, -6, 24].forEach((x) => wheel(g, x, 20, 10));
    g.fillStyle = 'rgba(255,255,255,.85)'; blob(g, -18, -44, 9); blob(g, -4, -51, 7); blob(g, 8, -55, 5);
  },
  '🚌': (g) => van(g, '#3b4da0', true),
  '🚐': (g) => van(g, '#3f8a64', false),
  '🚕': (g) => {
    g.fillStyle = '#f0b429'; slab(g, -46, -8, 92, 25, 10); poly(g, [[-26, -6], [-16, -27], [16, -27], [29, -6]]);
    g.fillStyle = '#cfeaf2'; poly(g, [[-18, -8], [-12, -22], [-2, -22], [-2, -8]]); poly(g, [[2, -8], [2, -22], [13, -22], [21, -8]]);
    g.fillStyle = INK; slab(g, -9, -37, 18, 9, 2); for (let x = -40; x < 40; x += 10) slab(g, x, 1, 5, 4); wheel(g, -26, 18, 9); wheel(g, 26, 18, 9);
  },
  '💡': (g) => {
    g.fillStyle = 'rgba(255,214,79,.35)'; blob(g, 0, -10, 42); g.fillStyle = '#ffd64f'; blob(g, 0, -12, 25, 26); poly(g, [[-13, 6], [13, 6], [9, 18], [-9, 18]]);
    g.fillStyle = '#7b8290'; slab(g, -10, 18, 20, 6, 2); slab(g, -8, 26, 16, 6, 3); g.strokeStyle = '#b06a00'; line(g, [[-8, 8], [-8, -12], [0, -4], [8, -12], [8, 8]], 3);
  },
  '🚰': (g) => {
    g.fillStyle = '#8e97a8'; slab(g, -38, -18, 48, 16, 4); slab(g, 2, -18, 20, 30, 8); slab(g, -16, -34, 8, 18, 2); slab(g, -26, -38, 28, 8, 4);
    g.fillStyle = '#3ea7dd'; g.beginPath(); g.moveTo(12, 16); g.quadraticCurveTo(25, 34, 12, 38); g.quadraticCurveTo(-1, 34, 12, 16); g.fill();
  },
  fati: (g) => { // a four-leaf clover
    g.strokeStyle = '#1f6a3a'; g.lineWidth = 6; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, 2); g.quadraticCurveTo(4, 26, 18, 40); g.stroke();
    for (let k = 0; k < 4; k++) { g.save(); g.rotate((k * Math.PI) / 2 + Math.PI / 4); g.fillStyle = k % 2 ? '#2f9150' : '#3aa75f'; blob(g, -9, -23, 13, 14); blob(g, 9, -23, 13, 14); poly(g, [[0, 0], [-19, -17], [19, -17]]); g.strokeStyle = 'rgba(255,255,255,.35)'; line(g, [[0, -6], [0, -24]], 2); g.restore(); }
  },
  kasa: (g) => { // a pickle jar with the neighbours' coins in it
    [[-15, 24], [2, 26], [16, 22], [-8, 11], [9, 9], [-1, -2]].forEach(([x, y]) => drawCoin(g, x, y, 11, ''));
    g.fillStyle = 'rgba(205,235,245,.55)'; slab(g, -32, -24, 64, 64, 14); g.strokeStyle = '#6d93a5'; g.lineWidth = 4; g.beginPath(); g.roundRect(-32, -24, 64, 64, 14); g.stroke();
    g.fillStyle = '#c84b3c'; slab(g, -28, -38, 56, 15, 5); g.fillStyle = INK; slab(g, -11, -34, 22, 5, 2);
    g.fillStyle = 'rgba(255,255,255,.7)'; slab(g, -24, -14, 6, 36, 3); drawCoin(g, 12, -51, 12, 'M');
  },
  tax: (g) => { // a receipt as long as your arm
    g.fillStyle = '#fffdf5'; poly(g, [[-22, -38], [22, -38], [22, 34], [14, 28], [7, 35], [0, 28], [-7, 35], [-14, 28], [-22, 34]]);
    g.fillStyle = '#b9b3a3'; [-28, -18, -8].forEach((y, k) => { slab(g, -15, y, 18 - k * 3, 4, 2); slab(g, 8, y, 8, 4, 2); }); g.fillStyle = '#c84b3c'; slab(g, -15, 6, 30, 6, 2);
    g.save(); g.translate(20, 16); g.rotate(-0.3); g.strokeStyle = '#c84b3c'; g.lineWidth = 4; g.beginPath(); g.arc(0, 0, 15, 0, TAU); g.stroke(); g.fillStyle = '#c84b3c'; g.font = `700 20px ${DISPLAY}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('%', 0, 1); g.restore();
  },
  fine: (g) => { // a wheel clamp on a tyre
    wheel(g, 0, 2, 34); g.fillStyle = '#f0b429'; g.save(); g.rotate(-0.5); slab(g, -8, -42, 16, 84, 6); slab(g, -30, -9, 60, 18, 6); g.fillStyle = INK; [-34, -18, 20].forEach((y) => slab(g, -8, y, 16, 6)); g.restore(); g.fillStyle = '#c84b3c'; blob(g, 0, 2, 9);
  },
};

/** An icon about `size` across. Unknown emoji are written as they are. */
export function spaceIcon(g, key, size) {
  g.save();
  g.scale(size / 92, size / 92);
  if (ICONS[key]) ICONS[key](g);
  else { g.font = '76px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = INK; g.fillText(key || '', 0, 4); }
  g.restore();
}

/** A house, or a villa, as a small flat picture (about 32 wide, 52 for the villa) around x, y. */
export function houseIcon(g, x, y, villa) {
  g.save(); g.translate(x, y);
  if (villa) {
    g.fillStyle = '#fdf6e6'; slab(g, -25, 0, 50, 18, 2); slab(g, -20, -15, 28, 18, 2); g.fillStyle = '#8a2f4a'; poly(g, [[-25, -14], [-14, -27], [2, -27], [13, -14]]); slab(g, 8, -3, 19, 4, 2);
    g.fillStyle = '#6fb3cf'; [[-15, -9], [-2, -9], [-20, 5], [12, 5]].forEach(([a, b]) => slab(g, a, b, 8, 8, 1)); g.fillStyle = '#6b3f22'; slab(g, -5, 4, 10, 14, 1);
  } else {
    g.fillStyle = '#f6e7c8'; slab(g, -12, -4, 24, 20, 2); g.fillStyle = '#bf4b2c'; poly(g, [[-17, -3], [-7, -16], [7, -16], [17, -3]]); g.fillStyle = '#6b3f22'; slab(g, 1, 4, 7, 12, 1); g.fillStyle = '#6fb3cf'; slab(g, -8, 3, 6, 6, 1);
  }
  g.restore();
}
/** The same as an <img> tag for the HUD. */
const houseImg = {};
export function houseHtml(villa) {
  const k = villa ? 'villa' : 'house';
  if (!houseImg[k]) { const c = document.createElement('canvas'); c.width = villa ? 112 : 76; c.height = 92; const g = c.getContext('2d'); g.scale(2, 2); houseIcon(g, c.width / 4, 27, villa); houseImg[k] = c.toDataURL(); }
  return `<img class="hs-ico" src="${houseImg[k]}" alt="${villa ? 'villa' : 'house'}">`;
}

// ---------- the four corners (each in a 260 × 260 tile, 0,0 in the middle) ----------
export const CORNER_ART = {
  payday(g) { // the cash register
    g.fillStyle = '#ffe9a8'; blob(g, 0, 4, 104);
    g.fillStyle = 'rgba(255,255,255,.5)'; for (let k = 0; k < 12; k++) { g.save(); g.rotate((k / 12) * TAU); poly(g, [[-9, -62], [9, -62], [15, -112], [-15, -112]]); g.restore(); }
    g.fillStyle = '#8e2f3c'; poly(g, [[-62, 34], [62, 34], [48, -30], [-48, -30]]); g.fillStyle = '#b8404f'; slab(g, -74, 30, 148, 40, 8);
    g.fillStyle = '#2b3038'; slab(g, -40, -74, 80, 38, 7); g.fillStyle = '#8df0a8'; g.font = `700 25px ${DISPLAY}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('MAKA', 0, -54);
    g.fillStyle = '#e6c06a'; slab(g, -7, -38, 14, 12); for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) { g.fillStyle = c === 4 ? '#ffd64f' : '#fff6e3'; slab(g, -42 + c * 17, -22 + r * 17, 13, 11, 4); }
    g.fillStyle = '#5b1f2a'; slab(g, -60, 42, 120, 22, 4); g.fillStyle = '#7cc08a'; slab(g, -50, 36, 44, 20, 3); g.fillStyle = '#8fb9e0'; slab(g, -14, 34, 44, 22, 3); g.fillStyle = '#e6c06a'; slab(g, -10, 48, 20, 8, 4);
    [[-84, -40, 15], [84, -22, 18], [70, -72, 12], [-70, -80, 11]].forEach(([x, y, r]) => drawCoin(g, x, y, r, 'M'));
  },
  cafe(g) { // a cup on its saucer
    g.fillStyle = '#d7efe6'; blob(g, 0, 4, 104);
    g.fillStyle = '#fff'; blob(g, 0, 60, 88, 20); g.fillStyle = '#d9a441'; blob(g, 0, 58, 72, 14); g.fillStyle = '#fff'; blob(g, 0, 56, 60, 11);
    g.fillStyle = '#c84b3c'; g.beginPath(); g.moveTo(-54, -18); g.lineTo(54, -18); g.quadraticCurveTo(52, 54, 14, 58); g.lineTo(-14, 58); g.quadraticCurveTo(-52, 54, -54, -18); g.fill();
    g.strokeStyle = '#c84b3c'; g.lineWidth = 12; g.beginPath(); g.arc(56, 12, 20, -1.5, 1.7); g.stroke();
    g.fillStyle = '#fff6e3'; for (let k = -2; k <= 2; k++) { g.save(); g.translate(k * 20, 14); g.rotate(Math.PI / 4); g.fillRect(-6, -6, 12, 12); g.restore(); }
    g.fillStyle = '#8c2f27'; blob(g, 0, -18, 54, 13); g.fillStyle = '#3c2015'; blob(g, 0, -16, 46, 9); g.fillStyle = '#9b6a42'; blob(g, -8, -17, 20, 3.6);
    g.strokeStyle = 'rgba(120,110,120,.55)'; g.lineWidth = 7; g.lineCap = 'round'; [-22, 2, 26].forEach((x) => { g.beginPath(); g.moveTo(x, -38); g.bezierCurveTo(x - 16, -52, x + 16, -66, x, -84); g.stroke(); });
    g.fillStyle = '#fff'; g.save(); g.translate(-76, 48); g.rotate(-0.3); slab(g, -13, -11, 24, 20, 4); g.fillStyle = '#e8e2d2'; slab(g, -13, 2, 24, 7, 3); g.restore(); // a lump of sugar
  },
  police(g, label) { // the patrol car
    g.fillStyle = '#cfdcf3'; blob(g, 0, 4, 104);
    g.fillStyle = 'rgba(70,120,255,.35)'; poly(g, [[-6, -46], [-100, -96], [-104, -44]]); g.fillStyle = 'rgba(255,70,70,.35)'; poly(g, [[6, -46], [100, -96], [104, -44]]);
    g.fillStyle = '#26344f'; slab(g, -66, 50, 30, 24, 7); slab(g, 36, 50, 30, 24, 7);
    g.fillStyle = '#fff'; poly(g, [[-52, 4], [-38, -36], [38, -36], [52, 4]]); g.fillStyle = '#22314d'; poly(g, [[-42, 2], [-32, -29], [32, -29], [42, 2]]); g.fillStyle = 'rgba(255,255,255,.25)'; poly(g, [[-22, 2], [-12, -29], [0, -29], [-10, 2]]);
    g.fillStyle = '#fff'; slab(g, -76, 0, 152, 56, 16); g.fillStyle = '#2b4ea0'; slab(g, -76, 22, 152, 17);
    g.fillStyle = '#ffe27a'; blob(g, -58, 13, 11, 9); blob(g, 58, 13, 11, 9); g.fillStyle = '#39415a'; slab(g, -34, 42, 68, 10, 4);
    g.fillStyle = '#fff'; g.font = `700 15px ${DISPLAY}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, 0, 31);
    g.fillStyle = '#39415a'; slab(g, -28, -46, 56, 10, 3); g.fillStyle = '#3f7bff'; slab(g, -26, -54, 24, 12, 4); g.fillStyle = '#ff4a4a'; slab(g, 2, -54, 24, 12, 4);
  },
  /** The station house fills its box (w × h from 0,0 at the top left). */
  station(g, w, h, label) {
    g.fillStyle = '#8fb4d9'; slab(g, 0, 0, w, h, 24); g.fillStyle = '#a9c8e4'; slab(g, 0, 0, w, h * 0.45, 24);
    g.fillStyle = '#e9dcc0'; slab(g, 14, 42, w - 28, h - 42, 5); g.fillStyle = '#2b4ea0'; slab(g, 6, 26, w - 12, 36, 7);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; fit(g, label, w / 2, 45, w - 30, 26);
    [26, w - 72].forEach((x) => { g.fillStyle = '#2b3248'; slab(g, x, 76, 46, 42, 4); g.strokeStyle = '#aab3c4'; for (let k = 1; k < 4; k++) line(g, [[x + k * 11.5, 78], [x + k * 11.5, 116]], 3.4); });
    g.fillStyle = '#3e63b8'; slab(g, w / 2 - 20, 78, 40, h - 78, 4); g.fillStyle = '#ffe27a'; blob(g, w / 2 + 11, h - 32, 3.5); g.fillStyle = '#cfeaf2'; slab(g, w / 2 - 12, 86, 24, 22, 3);
    g.fillStyle = '#3f7bff'; blob(g, w / 2, 20, 9, 10); g.fillStyle = 'rgba(63,123,255,.35)'; blob(g, w / 2, 20, 19);
    g.fillStyle = '#c9b894'; slab(g, 14, h - 14, w - 28, 14, 3);
  },
};

/** One line of text, made smaller until it fits. */
export function fit(g, text, x, y, maxW, size, weight = 700) {
  let px = size;
  do { g.font = `${weight} ${px}px ${DISPLAY}`; px -= 1; } while (g.measureText(text).width > maxW && px > 10);
  g.fillText(text, x, y);
}

/** The town from the river: hills with the old fortress, the clock tower, blocks, the mine and the small bridge. w × h. */
export function skyline(g, w, h) {
  g.save();
  g.beginPath(); g.roundRect(0, 0, w, h, 44); g.clip();
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#2e4a86'); sky.addColorStop(0.38, '#e57a5f'); sky.addColorStop(0.62, '#ffd08a');
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  const H = h * 0.74; // the ground
  g.fillStyle = 'rgba(255,240,190,.35)'; blob(g, w * 0.68, H - 110, 150); g.fillStyle = '#fff0bd'; blob(g, w * 0.68, H - 110, 92);
  g.fillStyle = 'rgba(255,255,255,.35)'; [[0.14, 0.14, 90], [0.24, 0.19, 60], [0.5, 0.1, 80], [0.88, 0.2, 70]].forEach(([x, y, r]) => { slab(g, w * x - r, h * y, r * 2, 14, 7); slab(g, w * x - r * 0.5, h * y - 15, r * 1.3, 14, 7); });
  const hill = (c, pts) => { g.fillStyle = c; g.beginPath(); g.moveTo(-20, H + 20); pts.forEach(([x, y, cx, cy]) => g.quadraticCurveTo(w * cx, H - cy, w * x, H - y)); g.lineTo(w + 20, H + 20); g.closePath(); g.fill(); };
  hill('#7c5a8c', [[0.3, 190, 0.14, 120], [0.62, 120, 0.44, 250], [1.03, 200, 0.84, 60]]);
  hill('#5d4a80', [[0.24, 235, 0.08, 120], [0.46, 70, 0.34, 250], [1.03, 110, 0.74, 20]]);
  // The fortress on its hill
  g.save(); g.translate(w * 0.245, H - 236); g.fillStyle = '#3f3261'; poly(g, [[-90, 30], [-90, -20], [-76, -20], [-76, -8], [-62, -8], [-62, -24], [-40, -24], [-40, -60], [-28, -60], [-28, -50], [-16, -50], [-16, -66], [2, -58], [2, -14], [34, -6], [34, -20], [48, -12], [64, 34]]); g.fillStyle = '#ffd08a'; slab(g, -26, -36, 8, 14, 4); g.restore();
  // Blocks of flats
  const win = (x, y, cw, ch, c, cols, rows, seed) => { g.fillStyle = c; slab(g, x, H - ch, cw, ch + 4, 4); for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) { g.fillStyle = (r * 7 + k * 5 + seed) % 3 ? 'rgba(20,16,50,.45)' : '#ffdf8a'; slab(g, x + 9 + k * ((cw - 10) / cols), H - ch + 13 + r * ((ch - 16) / rows), (cw - 10) / cols - 8, (ch - 16) / rows - 10, 2); } };
  win(w * 0.03, 0, 92, 190, '#3c3a6b', 4, 7, 1); win(w * 0.13, 0, 74, 138, '#4b3f74', 3, 5, 2);
  win(w * 0.42, 0, 84, 210, '#39366a', 4, 8, 4); win(w * 0.505, 0, 70, 160, '#4b3f74', 3, 6, 3); win(w * 0.8, 0, 78, 176, '#3c3a6b', 3, 7, 5);
  // Little houses with red roofs
  [[0.215, '#f0d9b5'], [0.27, '#e7c39a'], [0.6, '#f0d9b5'], [0.66, '#dcb48c'], [0.745, '#f0d9b5']].forEach(([x, c], k) => { const X = w * x, hh = 56 + (k % 2) * 14; g.fillStyle = c; slab(g, X, H - hh, 62, hh + 4, 2); g.fillStyle = '#b3472f'; poly(g, [[X - 9, H - hh + 2], [X + 31, H - hh - 32], [X + 71, H - hh + 2]]); g.fillStyle = '#4a2f3c'; slab(g, X + 24, H - 28, 15, 30, 2); g.fillStyle = '#ffdf8a'; slab(g, X + 8, H - hh + 12, 12, 13, 2); slab(g, X + 43, H - hh + 12, 12, 13, 2); });
  // The clock tower
  g.save(); g.translate(w * 0.365, H); g.fillStyle = '#d9b98a'; slab(g, -24, -262, 48, 266, 3); g.fillStyle = '#c29e6d'; slab(g, -31, -210, 62, 10, 3); slab(g, -31, -270, 62, 12, 3); g.fillStyle = '#8b3b2c'; poly(g, [[-32, -268], [0, -336], [32, -268]]); g.fillStyle = '#fff8e2'; blob(g, 0, -236, 17); g.strokeStyle = INK; line(g, [[0, -236], [0, -247]], 3); line(g, [[0, -236], [8, -232]], 3); g.fillStyle = '#6d4a35'; slab(g, -8, -42, 16, 46, 8); [-180, -130, -84].forEach((y) => slab(g, -5, y, 10, 22, 5)); g.restore();
  // The mine: a winding tower with its wheel
  g.save(); g.translate(w * 0.92, H); g.strokeStyle = '#2c2748'; line(g, [[-44, 0], [-10, -190], [14, -190], [30, 0]], 8); line(g, [[-34, -56], [25, -56]], 5); line(g, [[-24, -116], [20, -116]], 5); line(g, [[-34, -56], [20, -116]], 4); line(g, [[25, -56], [-24, -116]], 4); g.lineWidth = 6; g.beginPath(); g.arc(2, -204, 25, 0, TAU); g.stroke(); for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI; line(g, [[2 - Math.cos(a) * 24, -204 - Math.sin(a) * 24], [2 + Math.cos(a) * 24, -204 + Math.sin(a) * 24]], 3); } g.fillStyle = '#2c2748'; slab(g, -96, -58, 50, 60, 3); g.restore();
  // The river and the small stone bridge
  const water = g.createLinearGradient(0, H, 0, h);
  water.addColorStop(0, '#3c7f9c'); water.addColorStop(1, '#1f4c6e');
  g.fillStyle = water; g.fillRect(0, H, w, h - H);
  g.fillStyle = 'rgba(255,224,160,.5)'; for (let k = 0; k < 9; k++) slab(g, w * 0.68 - 78 + k * 8, H + 14 + k * 15, 156 - k * 16, 5, 3);
  g.fillStyle = 'rgba(255,255,255,.25)'; for (let k = 0; k < 16; k++) slab(g, (k * 197) % w, H + 24 + ((k * 53) % (h - H - 40)), 46, 4, 2);
  g.save(); g.translate(w * 0.33, H); const bw = w * 0.32, by = 20;
  g.fillStyle = '#b89c7c'; g.beginPath(); g.moveTo(-bw / 2 - 40, by); g.quadraticCurveTo(0, by - 56, bw / 2 + 40, by); g.lineTo(bw / 2 + 40, by + 96); g.lineTo(-bw / 2 - 40, by + 96); g.closePath(); g.fill();
  g.fillStyle = '#2b6785'; [-1, 0, 1].forEach((k) => { g.beginPath(); g.arc(k * bw * 0.32, by + 96, bw * 0.125, Math.PI, 0); g.fill(); });
  g.strokeStyle = '#8f7558'; g.lineWidth = 9; g.beginPath(); g.moveTo(-bw / 2 - 40, by); g.quadraticCurveTo(0, by - 56, bw / 2 + 40, by); g.stroke(); g.restore();
  g.restore();
}

/** A woven border: a row of diamonds between two lines, along a rounded frame. */
export function kilim(g, x, y, w, h, band = 34) {
  const colors = ['#b8404f', '#e2a531', '#2f8f8a', '#3b4da0'];
  g.save();
  g.strokeStyle = '#6b3d2e'; g.lineWidth = 5;
  g.beginPath(); g.roundRect(x, y, w, h, 34); g.stroke();
  g.beginPath(); g.roundRect(x + band, y + band, w - band * 2, h - band * 2, 18); g.stroke();
  const put = (cx, cy, k) => { g.save(); g.translate(cx, cy); g.fillStyle = colors[k % 4]; poly(g, [[0, -12], [14, 0], [0, 12], [-14, 0]]); g.fillStyle = '#fff3d8'; poly(g, [[0, -5], [6, 0], [0, 5], [-6, 0]]); g.restore(); };
  const n = Math.round((w - band * 2) / 34), m = Math.round((h - band * 2) / 34);
  for (let k = 0; k <= n; k++) { const t = x + band + ((w - band * 2) * k) / n; put(t, y + band / 2, k); put(t, y + h - band / 2, k); }
  for (let k = 1; k < m; k++) { const t = y + band + ((h - band * 2) * k) / m; put(x + band / 2, t, k); put(x + w - band / 2, t, k); }
  g.restore();
}

/** Back (and the pile on the board) of the two decks. Fills w × h from 0,0. */
export function deckBack(g, w, h, deck, name) {
  const fati = deck === 'fati';
  const c = fati ? ['#1f7a4d', '#2f9a63', '#ffd64f'] : ['#8e2f3c', '#b0454f', '#ffe2a8'];
  g.save();
  g.beginPath(); g.roundRect(0, 0, w, h, h * 0.1); g.clip();
  g.fillStyle = c[0]; g.fillRect(0, 0, w, h);
  g.strokeStyle = c[1]; g.lineWidth = h * 0.045;
  for (let k = -h; k < w + h; k += h * 0.17) { g.beginPath(); if (fati) { g.moveTo(k, 0); g.lineTo(k + h / 2, h / 2); g.lineTo(k, h); } else { g.moveTo(k, 0); g.lineTo(k - h / 2, h / 2); g.lineTo(k, h); } g.stroke(); }
  g.strokeStyle = c[2]; g.lineWidth = h * 0.02; g.beginPath(); g.roundRect(h * 0.05, h * 0.05, w - h * 0.1, h - h * 0.1, h * 0.07); g.stroke();
  g.fillStyle = '#fff8e6'; blob(g, w / 2, h * 0.42, h * 0.29);
  g.save(); g.translate(w / 2, h * 0.43); spaceIcon(g, deck, h * 0.43); g.restore();
  g.fillStyle = c[2]; g.textAlign = 'center'; g.textBaseline = 'middle'; fit(g, name, w / 2, h * 0.84, w * 0.84, h * 0.15);
  g.restore();
}
