import * as TX from './textures.js';

/**
 * Painted surfaces that repeat (walls and floors). Sizes are in metres: the walls and floors of the
 * club have one unit of their texture coordinates per metre (see wallGeo in venue.js).
 */
export const tile = (w, h, draw, sx, sy = sx) => TX.canvasTex(w, h, draw, { repeat: [1 / sx, 1 / sy] });
export const speckle = (g, W, HH, n, a) => { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${TX.rand() > 0.5 ? '255,255,255' : '0,0,0'},${TX.rand() * a})`; g.fillRect(TX.rand() * W, TX.rand() * HH, 2, 2); } };
export const checker = (a, b, size) => tile(512, 512, (g, W) => {
  const s = W / 2;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    g.fillStyle = (i + j) % 2 ? a : b; g.fillRect(i * s, j * s, s, s);
    g.save(); g.beginPath(); g.rect(i * s, j * s, s, s); g.clip();
    for (let k = 0; k < 7; k++) { g.strokeStyle = (i + j) % 2 ? 'rgba(0,0,0,.1)' : 'rgba(255,255,255,.1)'; g.lineWidth = 1 + TX.rand() * 2; g.beginPath(); let x = i * s + TX.rand() * s, y = j * s; g.moveTo(x, y); while (y < (j + 1) * s) { x += TX.rand() * 50 - 25; y += 24; g.lineTo(x, y); } g.stroke(); }
    g.restore();
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 3; g.strokeRect(i * s, j * s, s, s);
  }
}, size);
export const planks = (rgb, size, wear = 0) => tile(512, 512, (g, W, HH) => {
  for (let i = 0; i < 6; i++) {
    const s = 0.72 + TX.rand() * 0.45;
    g.fillStyle = `rgb(${rgb.map((c) => Math.round(c * s)).join(',')})`; g.fillRect(0, (i * HH) / 6, W, HH / 6);
    for (let k = 0; k < 60; k++) { g.fillStyle = `rgba(0,0,0,${TX.rand() * 0.16})`; g.fillRect(TX.rand() * W, ((i + TX.rand()) * HH) / 6, 30 + TX.rand() * 120, 1 + TX.rand()); }
    g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(0, (i * HH) / 6, W, 3); g.fillRect((i * 197) % W, (i * HH) / 6, 3, HH / 6);
    for (const nx of [6, -8]) { g.fillStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.arc(((i * 197) % W) + nx, ((i + 0.5) * HH) / 6, 2.5, 0, 7); g.fill(); }
  }
  if (wear) for (let k = 0; k < 900 * wear; k++) { g.fillStyle = `rgba(214,178,118,${TX.rand() * 0.3})`; g.fillRect(TX.rand() * W, TX.rand() * HH, 3 + TX.rand() * 5, 1.5); } // sawdust
}, size);
export const slabs = (base, size) => tile(512, 512, (g, W, HH) => {
  g.fillStyle = '#17130f'; g.fillRect(0, 0, W, HH);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) {
    const s = 0.75 + TX.rand() * 0.4; g.fillStyle = `rgb(${base.map((v) => Math.round(v * s)).join(',')})`;
    const x = ((c + (r % 2) * 0.5) * W) / 3; [x, x - W].forEach((px) => { g.beginPath(); g.roundRect(px + 4, (r * HH) / 4 + 4, W / 3 - 8, HH / 4 - 8, 10); g.fill(); });
  }
  speckle(g, W, HH, 5000, 0.12);
}, size);
export const damask = (bg, ink) => tile(256, 256, (g, W, HH) => {
  g.fillStyle = bg; g.fillRect(0, 0, W, HH); speckle(g, W, HH, 1800, 0.05);
  g.strokeStyle = ink; g.lineWidth = 3;
  [[64, 64], [192, 192]].forEach(([x, y]) => { for (let k = 0; k < 4; k++) { g.save(); g.translate(x, y); g.rotate((k * Math.PI) / 2); g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(20, -14, 26, -40, 0, -56); g.bezierCurveTo(-26, -40, -20, -14, 0, 0); g.stroke(); g.restore(); } });
}, 0.9);
export const plaster = (bg, stain = 0) => tile(512, 512, (g, W, HH) => {
  g.fillStyle = bg; g.fillRect(0, 0, W, HH); speckle(g, W, HH, 9000, 0.05);
  for (let i = 0; i < 14; i++) { const x = TX.rand() * W, y = TX.rand() * HH, r = 40 + TX.rand() * 90; const f = g.createRadialGradient(x, y, 0, x, y, r); f.addColorStop(0, `rgba(40,22,10,${0.05 + stain * TX.rand() * 0.2})`); f.addColorStop(1, 'rgba(40,22,10,0)'); g.fillStyle = f; g.fillRect(0, 0, W, HH); }
}, 3);
export const carpet = (a, b) => tile(256, 256, (g, W, HH) => {
  g.fillStyle = a; g.fillRect(0, 0, W, HH);
  g.strokeStyle = b; g.lineWidth = 5; [[0, 0], [W, 0], [0, HH], [W, HH], [W / 2, HH / 2]].forEach(([x, y]) => { [60, 34, 10].forEach((r) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); }); });
  speckle(g, W, HH, 4000, 0.09);
}, 1.6);
export const whiteTiles = () => tile(256, 256, (g, W) => { g.fillStyle = '#8b9296'; g.fillRect(0, 0, W, W); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const s = 205 + TX.rand() * 28; g.fillStyle = `rgb(${s},${s + 4},${s + 3})`; g.fillRect(i * 64 + 2, j * 64 + 2, 60, 60); } }, 0.8);

/** Parquet laid in a zigzag. rgb: the wood. */
export const herringbone = (rgb, size = 2.4) => tile(768, 768, (g, W) => {
  const L = W / 4, B = L / 4; // blocks of L × B, turned by 45° and shrunk to match: the picture repeats every W
  g.fillStyle = '#20130a'; g.fillRect(0, 0, W, W);
  g.save(); g.translate(W / 2, W / 2); g.rotate(Math.PI / 4); const k = Math.SQRT1_2; g.scale(k, k);
  for (let i = -44; i < 44; i++) for (let j = -7; j < 7; j++) {
    if (Math.abs(i * B + j * L * 2) > W * 1.5) continue;
    const at = (q) => { const s = Math.sin(((((i + 4 * j) % 16) + 16) % 16) * 12.9898 + (((j % 4) + 4) % 4) * 78.233 + q * 37.719) * 43758.5453; return s - Math.floor(s); };
    [[0, 0, L, B], [L, B - L, B, L]].forEach(([dx, dy, w, h], q) => {
      const x = i * B + j * L * 2 + dx, y = i * B + dy;
      const s = 0.74 + at(q) * 0.42;
      g.fillStyle = `rgb(${rgb.map((c) => Math.round(c * s)).join(',')})`; g.fillRect(x + 1, y + 1, w - 2, h - 2);
      for (let m = 0; m < 7; m++) { g.fillStyle = `rgba(20,8,0,${TX.rand() * 0.2})`; if (w > h) g.fillRect(x + 2 + TX.rand() * w * 0.5, y + 2 + TX.rand() * (h - 5), w * 0.45, 1.5); else g.fillRect(x + 2 + TX.rand() * (w - 5), y + 2 + TX.rand() * h * 0.5, 1.5, h * 0.45); }
    });
  }
  g.restore();
}, size);
/** Pressed tin: raised squares with a flower in them. */
export const tin = (base, light) => { const t = tile(256, 256, (g, W) => {
  g.fillStyle = base; g.fillRect(0, 0, W, W);
  const edge = (r, a, b2) => { g.lineWidth = 7; g.strokeStyle = a; g.beginPath(); g.moveTo(r, W - r); g.lineTo(r, r); g.lineTo(W - r, r); g.stroke(); g.strokeStyle = b2; g.beginPath(); g.moveTo(W - r, r); g.lineTo(W - r, W - r); g.lineTo(r, W - r); g.stroke(); };
  edge(6, light, 'rgba(0,0,0,.45)'); edge(30, 'rgba(0,0,0,.35)', light);
  for (let k = 0; k < 8; k++) { g.save(); g.translate(W / 2, W / 2); g.rotate((k * Math.PI) / 4); g.fillStyle = k % 2 ? light : 'rgba(0,0,0,.22)'; g.beginPath(); g.ellipse(0, -44, 13, 32, 0, 0, 7); g.fill(); g.restore(); }
  g.fillStyle = light; g.beginPath(); g.arc(W / 2, W / 2, 15, 0, 7); g.fill(); speckle(g, W, W, 1500, 0.08);
}, 1.2); return t; };
/** Art deco fans. */
export const deco = (bg, ink) => tile(256, 256, (g, W) => {
  g.fillStyle = bg; g.fillRect(0, 0, W, W); g.strokeStyle = ink;
  for (let r = -1; r < 3; r++) for (let c = -1; c < 3; c++) { const x = c * 128 + (r % 2 ? 64 : 0), y = r * 128 + 128; g.save(); g.beginPath(); g.arc(x, y, 64, Math.PI, 0); g.lineTo(x, y); g.fillStyle = bg; g.fill(); [62, 48, 34, 20].forEach((q, i) => { g.lineWidth = i ? 2 : 4; g.beginPath(); g.arc(x, y, q, Math.PI, 0); g.stroke(); }); g.lineWidth = 1.5; for (let k = 1; k < 8; k++) { const a = Math.PI + (k * Math.PI) / 8; g.beginPath(); g.moveTo(x + Math.cos(a) * 20, y + Math.sin(a) * 20); g.lineTo(x + Math.cos(a) * 62, y + Math.sin(a) * 62); g.stroke(); } g.restore(); }
}, 1.1);
/** Poured concrete: clouds, the joints of the boards, little holes. */
export const concrete = (bg) => tile(512, 512, (g, W) => {
  g.fillStyle = bg; g.fillRect(0, 0, W, W);
  for (let i = 0; i < 30; i++) { const x = TX.rand() * W, y = TX.rand() * W, r = 40 + TX.rand() * 110; const f = g.createRadialGradient(x, y, 0, x, y, r); f.addColorStop(0, TX.rand() > 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.1)'); f.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = f; g.fillRect(0, 0, W, W); }
  speckle(g, W, W, 7000, 0.07);
  g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(0, 0, W, 3); g.fillRect(0, 0, 3, W); [[60, 60], [452, 60], [60, 452], [452, 452]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); });
}, 2.4);
/** Walls of round logs. */
export const logs = (rgb) => tile(512, 512, (g, W) => {
  for (let i = 0; i < 6; i++) { const y = (i * W) / 6, h = W / 6; const s = 0.85 + TX.rand() * 0.25; const f = g.createLinearGradient(0, y, 0, y + h); const c = (k) => `rgb(${rgb.map((v) => Math.round(v * s * k)).join(',')})`; f.addColorStop(0, c(0.25)); f.addColorStop(0.25, c(0.9)); f.addColorStop(0.45, c(1.15)); f.addColorStop(0.85, c(0.6)); f.addColorStop(1, c(0.2)); g.fillStyle = f; g.fillRect(0, y, W, h);
    for (let k = 0; k < 50; k++) { g.fillStyle = `rgba(30,14,4,${TX.rand() * 0.25})`; g.fillRect(TX.rand() * W, y + TX.rand() * h, 40 + TX.rand() * 130, 1.5); } for (let k = 0; k < 2; k++) { g.fillStyle = 'rgba(40,18,6,.5)'; g.beginPath(); g.ellipse(TX.rand() * W, y + h * (0.3 + TX.rand() * 0.4), 9, 6, 0, 0, 7); g.fill(); } }
}, 2);
/** Whitewash with a woven band in it (every 3.35 m: once from the panelling to the ceiling). */
export const folk = (bg, a, b2) => tile(512, 1024, (g, W, HH) => {
  g.fillStyle = bg; g.fillRect(0, 0, W, HH); speckle(g, W, HH, 9000, 0.05);
  const top = HH * 0.2, n = 8, s = W / n; g.fillStyle = a; g.fillRect(0, top, W, 104); g.fillStyle = b2; g.fillRect(0, top + 8, W, 5); g.fillRect(0, top + 91, W, 5);
  for (let i = 0; i < n; i++) { const x = (i + 0.5) * s, y = top + 52; g.fillStyle = i % 2 ? '#f0e6d2' : b2; for (let k = -4; k <= 4; k++) { const w = (5 - Math.abs(k)) * 6; g.fillRect(x - w, y + k * 8 - 4, w * 2, 8); } g.fillStyle = a; for (let k = -1; k <= 1; k++) { const w = (2 - Math.abs(k)) * 6; g.fillRect(x - w, y + k * 8 - 4, w * 2, 8); } }
}, 1.67, 3.35);
/** Soft long fur, for rugs. */
export const fur = (c) => tile(256, 256, (g, W) => { g.fillStyle = c; g.fillRect(0, 0, W, W); for (let i = 0; i < 2600; i++) { const x = TX.rand() * W, y = TX.rand() * W; g.strokeStyle = `rgba(${TX.rand() > 0.5 ? '255,255,255' : '90,70,50'},${TX.rand() * 0.22})`; g.lineWidth = 1 + TX.rand(); g.beginPath(); g.moveTo(x, y); g.lineTo(x + TX.rand() * 12 - 6, y + 8 + TX.rand() * 14); g.stroke(); } }, 1.2);
