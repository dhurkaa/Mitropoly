import NAMES from '/shared/names.js';
import * as THREE from 'three';

/** Procedural canvas textures, so the game ships with zero image assets. */

let seed = 1337;
export const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const FONT = '"Segoe UI", system-ui, sans-serif';

/** Phones: no texture larger than this (the picture is painted at full size, then scaled down). */
let maxSize = Infinity;
export function setTextureCap(n) { maxSize = n; }
/** Small pictures on far walls: `n` pixels are enough on a phone; elsewhere no limit of their own. */
export const phoneCap = (n) => (maxSize < 2048 ? Math.min(n, maxSize) : maxSize);
export function capCanvas(c, max = maxSize) {
  const k = Math.min(1, max / Math.max(c.width, c.height));
  if (k >= 1) return c;
  const s = document.createElement('canvas');
  s.width = Math.round(c.width * k); s.height = Math.round(c.height * k);
  const g = s.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(c, 0, 0, s.width, s.height);
  c.width = c.height = 0; // give the big one's memory back now
  return s;
}

export function canvasTex(w, h, draw, { repeat, srgb = true, aniso = 8, max = 0 } = {}) { // max: enough for a phone
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h, c);
  const t = new THREE.CanvasTexture(capCanvas(c, max ? phoneCap(max) : maxSize));
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  t.anisotropy = maxSize < 2048 ? Math.min(2, aniso) : aniso;
  return t;
}

/**
 * A texture that knows what it shows (materials.js turns it into normal and roughness maps).
 * The picture is painted once per key; every further use shares it, only the repeat differs.
 */
const painted = new Map();
function material(kind, key, w, h, draw, repeat) {
  const id = `${kind}|${key}`;
  if (!painted.has(id)) painted.set(id, canvasTex(w, h, draw, { repeat }));
  const t = painted.get(id).clone();
  t.repeat.set(repeat[0], repeat[1]);
  t.userData = { kind };
  t.needsUpdate = true;
  return t;
}

function grain(g, x, y, w, h, base, amount = 30) {
  g.fillStyle = base; g.fillRect(x, y, w, h);
  for (let i = 0; i < (w * h) / 120; i++) {
    const a = rand() * 0.12;
    g.fillStyle = rand() > 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a * 0.5})`;
    const lx = x + rand() * w, ly = y + rand() * h;
    g.fillRect(lx, ly, 6 + rand() * amount, 1 + rand() * 1.5);
  }
}

export const woodFloor = () => canvasTex(1024, 1024, (g, W, H) => {
  // Herringbone parquet
  const pw = 64, pl = 256;
  g.fillStyle = '#5a3a22'; g.fillRect(0, 0, W, H);
  for (let row = -4; row < 12; row++) {
    for (let col = -2; col < 10; col++) {
      const shade = 0.75 + rand() * 0.35;
      const base = `rgb(${Math.floor(150 * shade)},${Math.floor(98 * shade)},${Math.floor(58 * shade)})`;
      [[0, 1], [1, -1]].forEach(([k, dir]) => {
        g.save();
        g.translate(col * pl / 2 + k * pw, row * pl / 2 + col * 0 + (k ? pw : 0));
        g.rotate(dir * Math.PI / 4);
        grain(g, 0, 0, pl, pw, base, 50);
        g.strokeStyle = 'rgba(30,15,5,0.55)'; g.lineWidth = 2; g.strokeRect(0, 0, pl, pw);
        g.restore();
      });
    }
  }
}, { repeat: [7, 5] });

export const plankFloor = () => material('plank', '', 512, 512, (g, W, H) => {
  for (let i = 0; i < 8; i++) {
    const s = 0.8 + rand() * 0.3;
    grain(g, 0, (i * H) / 8, W, H / 8, `rgb(${Math.floor(140 * s)},${Math.floor(92 * s)},${Math.floor(55 * s)})`, 60);
    g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(0, (i * H) / 8, W, 2);
    g.fillRect((i * 151) % W, (i * H) / 8, 2, H / 8);
  }
}, [4, 4]);

export const darkWood = (rep = [1, 1]) => material('wood', '', 512, 512, (g, W, H) => {
  grain(g, 0, 0, W, H, '#3b2416', 120);
  for (let i = 0; i < 40; i++) {
    g.strokeStyle = `rgba(20,10,4,${0.15 + rand() * 0.2})`;
    g.lineWidth = 1 + rand() * 2;
    const y = rand() * H;
    g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(W / 3, y + rand() * 20 - 10, (2 * W) / 3, y + rand() * 20 - 10, W, y); g.stroke();
  }
}, rep);

export const wallpaper = () => material('wallpaper', '', 256, 256, (g, W, H) => {
  g.fillStyle = '#2f4a3e'; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,0.05)';
  for (let x = 0; x < W; x += 32) g.fillRect(x, 0, 2, H);
  // Damask-ish motif
  const motif = (cx, cy) => {
    g.save(); g.translate(cx, cy);
    g.strokeStyle = 'rgba(214,190,120,0.35)'; g.lineWidth = 2.5;
    for (let k = 0; k < 4; k++) {
      g.rotate(Math.PI / 2);
      g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(14, -10, 22, -28, 0, -40); g.bezierCurveTo(-22, -28, -14, -10, 0, 0); g.stroke();
    }
    g.fillStyle = 'rgba(214,190,120,0.4)'; g.beginPath(); g.arc(0, 0, 4, 0, Math.PI * 2); g.fill();
    g.restore();
  };
  motif(64, 64); motif(192, 192); motif(192, 64 - 64 + 0); motif(64, 192 + 64 - 64 - 128 + 128);
}, [10, 2]);

export const brick = () => material('brick', '', 512, 512, (g, W, H) => {
  g.fillStyle = '#4a2a20'; g.fillRect(0, 0, W, H);
  const bh = 32, bw = W / 5;
  for (let r = 0; r < H / bh; r++) {
    for (let c = -1; c < W / bw + 1; c++) {
      const x = c * bw + (r % 2 ? bw / 2 : 0);
      const s = 0.7 + rand() * 0.4;
      g.fillStyle = `rgb(${Math.floor(150 * s)},${Math.floor(70 * s)},${Math.floor(50 * s)})`;
      g.fillRect(x + 3, r * bh + 3, bw - 6, bh - 6);
    }
  }
}, [2, 2]);

export const fabric = (color, rep = [3, 3]) => material('fabric', color, 128, 128, (g, W, H) => {
  g.fillStyle = color; g.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 2) { g.fillStyle = `rgba(0,0,0,${0.04 + rand() * 0.05})`; g.fillRect(0, y, W, 1); }
  for (let x = 0; x < W; x += 2) { g.fillStyle = `rgba(255,255,255,${rand() * 0.04})`; g.fillRect(x, 0, 1, H); }
}, rep);

export const marble = () => material('marble', '', 512, 512, (g, W, H) => {
  g.fillStyle = '#1d1d22'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 26; i++) {
    g.strokeStyle = `rgba(220,220,230,${0.05 + rand() * 0.15})`; g.lineWidth = 0.5 + rand() * 2;
    g.beginPath(); let x = rand() * W, y = 0; g.moveTo(x, y);
    while (y < H) { x += rand() * 40 - 20; y += 20 + rand() * 30; g.lineTo(x, y); }
    g.stroke();
  }
}, [3, 1]);

export const felt = (color, logo, sub) => canvasTex(1024, 640, (g, W, H) => {
  const grad = g.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.6);
  grad.addColorStop(0, color); grad.addColorStop(1, '#0b3d1f');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(0,0,0,${rand() * 0.06})`; g.fillRect(rand() * W, rand() * H, 2, 2); }
  if (logo) {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.strokeStyle = 'rgba(255,215,120,0.28)'; g.lineWidth = 4;
    g.beginPath(); g.ellipse(W / 2, H / 2, W * 0.33, H * 0.25, 0, 0, Math.PI * 2); g.stroke();
    g.fillStyle = 'rgba(255,215,120,0.3)';
    g.font = `900 64px ${FONT}`; g.fillText(logo, W / 2, H / 2 - 12);
    g.font = `600 26px ${FONT}`; g.fillText(sub || '', W / 2, H / 2 + 40);
  }
});

export const leather = (color) => material('leather', color, 256, 256, (g, W, H) => {
  g.fillStyle = color; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(0,0,0,${rand() * 0.12})`; g.beginPath(); g.arc(rand() * W, rand() * H, rand() * 2, 0, Math.PI * 2); g.fill(); }
}, [6, 1]);

/** Emissive neon sign text. */
export const neon = (text, color, sub) => canvasTex(1024, 256, (g, W, H) => {
  g.clearRect(0, 0, W, H);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `italic 900 120px ${FONT}`;
  g.shadowColor = color; g.shadowBlur = 40; g.fillStyle = color;
  g.fillText(text, W / 2, sub ? H / 2 - 20 : H / 2);
  g.shadowBlur = 12; g.fillStyle = '#fff'; g.globalAlpha = 0.85; g.fillText(text, W / 2, sub ? H / 2 - 20 : H / 2);
  if (sub) { g.globalAlpha = 1; g.font = `700 40px ${FONT}`; g.shadowBlur = 20; g.fillStyle = '#ffd54f'; g.fillText(sub, W / 2, H / 2 + 70); }
});

export function cardTexture(code) {
  return canvasTex(256, 356, (g, W, H) => {
    if (code === '??') {
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#b71c1c'; g.fillRect(12, 12, W - 24, H - 24);
      g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 3;
      for (let i = -H; i < W + H; i += 18) { g.beginPath(); g.moveTo(i, 12); g.lineTo(i + H, H); g.stroke(); }
      g.fillStyle = '#fff'; g.font = `900 46px ${FONT}`; g.textAlign = 'center'; g.fillText('M', W / 2, H / 2 + 16);
      return;
    }
    const r = code[0] === 'T' ? '10' : code[0];
    const suit = { s: '♠', h: '♥', d: '♦', c: '♣' }[code[1]];
    const red = code[1] === 'h' || code[1] === 'd';
    g.fillStyle = '#fdfdfb'; g.fillRect(0, 0, W, H);
    g.strokeStyle = '#bbb'; g.lineWidth = 4; g.strokeRect(2, 2, W - 4, H - 4);
    g.fillStyle = red ? '#d32f2f' : '#111';
    g.font = `800 64px ${FONT}`; g.textAlign = 'left'; g.fillText(r, 16, 70);
    g.font = `54px ${FONT}`; g.fillText(suit, 18, 126);
    g.textAlign = 'center'; g.font = `150px ${FONT}`; g.fillText(suit, W / 2, H / 2 + 70);
  });
}
