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

// ---------- Funny posters ----------
/** A caricature face drawn in canvas (big nose, beard) to put on the posters. */
function caricature(g, cx, cy, s, { skin = '#e8b08f', hood = '#c62828', beard = '#cfcfcf', angry = false, shades = false, crown = false } = {}) {
  g.save(); g.translate(cx, cy); g.scale(s, s);
  // hood
  g.fillStyle = hood; g.beginPath(); g.moveTo(-70, 10); g.quadraticCurveTo(-60, -110, 30, -120); g.quadraticCurveTo(140, -110, 160, 60); g.lineTo(120, 70); g.quadraticCurveTo(80, -60, 0, -50); g.closePath(); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(160, 70, 18, 0, Math.PI * 2); g.fill();
  // head
  g.fillStyle = skin; g.beginPath(); g.ellipse(0, 0, 62, 70, 0, 0, Math.PI * 2); g.fill();
  // beard
  g.fillStyle = beard;
  for (let i = 0; i < 26; i++) { const a = Math.PI * (0.05 + 0.9 * (i / 25)); g.beginPath(); g.arc(Math.cos(a) * 52, 18 + Math.sin(a) * 60, 18, 0, Math.PI * 2); g.fill(); }
  // eyes
  if (shades) { g.fillStyle = '#111'; g.fillRect(-46, -26, 40, 20); g.fillRect(6, -26, 40, 20); g.fillRect(-8, -22, 16, 4); }
  else {
    g.fillStyle = '#fff'; g.beginPath(); g.ellipse(-22, -18, 13, 15, 0, 0, Math.PI * 2); g.ellipse(22, -18, 13, 15, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#222'; g.beginPath(); g.arc(-18, -15, 6, 0, Math.PI * 2); g.arc(26, -15, 6, 0, Math.PI * 2); g.fill();
  }
  // brows
  g.strokeStyle = beard; g.lineWidth = 9; g.lineCap = 'round';
  g.beginPath(); g.moveTo(-40, angry ? -46 : -40); g.lineTo(-6, angry ? -34 : -44); g.moveTo(40, angry ? -46 : -40); g.lineTo(6, angry ? -34 : -44); g.stroke();
  // nose
  g.fillStyle = '#e09a84'; g.beginPath(); g.ellipse(-30, 8, 52, 20, -0.15, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.ellipse(-50, 0, 14, 5, -0.15, 0, Math.PI * 2); g.fill();
  // mouth
  g.strokeStyle = '#5d2a1a'; g.lineWidth = 5; g.beginPath(); g.arc(0, 36, 16, 0.2, Math.PI - 0.2); g.stroke();
  if (crown) {
    g.fillStyle = '#ffc107'; g.beginPath(); g.moveTo(-40, -70); g.lineTo(-40, -110); g.lineTo(-20, -88); g.lineTo(0, -120); g.lineTo(20, -88); g.lineTo(40, -110); g.lineTo(40, -70); g.closePath(); g.fill();
  }
  g.restore();
}

export const POSTERS = [
  {
    title: 'HAMA MAKIN',
    draw: (g, W, H) => {
      // Wanted poster
      g.fillStyle = '#e8d5a6'; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(120,80,30,${rand() * 0.08})`; g.fillRect(rand() * W, rand() * H, 3, 3); }
      g.strokeStyle = '#5b3a1a'; g.lineWidth = 12; g.strokeRect(20, 20, W - 40, H - 40);
      g.fillStyle = '#3b2208'; g.textAlign = 'center';
      g.font = `900 120px Georgia, serif`; g.fillText('WANTED', W / 2, 150);
      g.font = `700 40px Georgia, serif`; g.fillText('DEAD OR BROKE', W / 2, 205);
      g.fillStyle = '#d9c08a'; g.fillRect(90, 240, W - 180, 380);
      caricature(g, W / 2, 440, 1.7, { hood: '#6d4c41', beard: '#5d4037', angry: true });
      g.fillStyle = '#3b2208';
      g.font = `900 78px Georgia, serif`; g.fillText('HAMA MAKIN', W / 2, 720);
      g.font = `italic 600 30px Georgia, serif`; g.fillText('for stealing every Free Parking', W / 2, 770);
      g.font = `900 52px Georgia, serif`; g.fillText('REWARD: 1,000,000 MAKA', W / 2, 860);
    },
  },
  {
    title: 'PALLM DEKQIMI',
    draw: (g, W, H) => {
      // Action movie poster
      const grad = g.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, '#0d1b3d'); grad.addColorStop(0.6, '#b23a10'); grad.addColorStop(1, '#ff9800');
      g.fillStyle = grad; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(255,${150 + rand() * 100},0,${rand() * 0.6})`; g.beginPath(); g.arc(rand() * W, H * 0.55 + rand() * H * 0.45, 4 + rand() * 30, 0, Math.PI * 2); g.fill(); }
      caricature(g, W / 2, 400, 2.1, { hood: '#212121', beard: '#3e2723', shades: true });
      g.textAlign = 'center';
      g.fillStyle = '#fff'; g.font = `italic 700 34px ${FONT}`; g.fillText('THIS SUMMER... HE ROLLS DOUBLES', W / 2, 90);
      g.font = `900 92px ${FONT}`; g.fillStyle = '#ffd54f'; g.shadowColor = '#000'; g.shadowBlur = 20;
      g.fillText('PALLM', W / 2, 730); g.fillText('DEKQIMI', W / 2, 830);
      g.shadowBlur = 0; g.fillStyle = '#fff'; g.font = `700 28px ${FONT}`; g.fillText('IN CINEMAS NEVER  ·  RATED M FOR MAKA', W / 2, 900);
    },
  },
  {
    title: 'DHURIM PACOVI',
    draw: (g, W, H) => {
      // Boxing fight poster
      g.fillStyle = '#f5f0e1'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#b71c1c'; g.fillRect(0, 0, W, 170); g.fillRect(0, H - 150, W, 150);
      g.textAlign = 'center'; g.fillStyle = '#fff';
      g.font = `900 64px ${FONT}`; g.fillText('CHAMPIONSHIP', W / 2, 80);
      g.font = `700 36px ${FONT}`; g.fillText('WORLD CHAMPION OF NOTHING', W / 2, 135);
      caricature(g, W / 2, 440, 1.9, { hood: '#1565c0', beard: '#9e9e9e', crown: true });
      // boxing gloves
      [[-190, 560], [190, 560]].forEach(([x, y]) => { g.fillStyle = '#c62828'; g.beginPath(); g.ellipse(W / 2 + x, y, 70, 85, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = '#fff'; g.fillRect(W / 2 + x - 55, y + 70, 110, 30); });
      g.fillStyle = '#111'; g.font = `900 84px ${FONT}`; g.fillText('DHURIM PACOVI', W / 2, 760, W - 60);
      g.font = `italic 600 30px ${FONT}`; g.fillText('"I never lose. I just go bankrupt."', W / 2, 812);
      g.fillStyle = '#fff'; g.font = `800 36px ${FONT}`; g.fillText('LIVE AT THE MAK PUB ARENA', W / 2, H - 70);
    },
  },
  {
    title: 'MAK PUB',
    draw: (g, W, H) => {
      g.fillStyle = '#c62828'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#fff'; g.fillRect(30, 30, W - 60, H - 60);
      g.fillStyle = '#c62828'; g.fillRect(50, 50, W - 100, H - 100);
      g.fillStyle = '#fff'; g.textAlign = 'center';
      g.font = `900 140px ${FONT}`; g.fillText('MAK PUB', W / 2, 330, W - 120);
      g.font = `700 40px ${FONT}`; g.fillText('MITROVICA · SINCE FOREVER', W / 2, 400);
      caricature(g, W / 2, 640, 1.4, { hood: '#2e7d32', beard: '#eee' });
    },
  },
  {
    title: 'POKER NIGHT',
    draw: (g, W, H) => {
      g.fillStyle = '#0b3d1f'; g.fillRect(0, 0, W, H);
      g.strokeStyle = '#ffd54f'; g.lineWidth = 10; g.strokeRect(30, 30, W - 60, H - 60);
      g.textAlign = 'center'; g.fillStyle = '#ffd54f';
      g.font = `900 100px ${FONT}`; g.fillText('POKER', W / 2, 200); g.fillText('NIGHT', W / 2, 300);
      const suits = ['♠', '♥', '♦', '♣'];
      suits.forEach((s, i) => { g.fillStyle = i % 3 ? '#e53935' : '#fff'; g.font = `140px ${FONT}`; g.fillText(s, 150 + i * 160, 540); });
      g.fillStyle = '#fff'; g.font = `700 38px ${FONT}`; g.fillText("TEXAS HOLD'EM · NO LIMIT", W / 2, 720);
      g.font = `italic 30px ${FONT}`; g.fillText('All in or all out.', W / 2, 790);
    },
  },
];

const posterMaps = new Map(); // the same poster hangs in more than one area
export const posterTex = (p) => { if (!posterMaps.has(p)) posterMaps.set(p, canvasTex(720, 960, p.draw, { max: 640 })); return posterMaps.get(p); };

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
