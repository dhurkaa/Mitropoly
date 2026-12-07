/**
 * Canvas painters for the framed posters in the table room.
 * Each returns a <canvas> (portrait, 768 x 1088). The headline names are
 * in-jokes from the players and must stay exactly as written.
 */

export const POSTER_W = 768;
export const POSTER_H = 1088;

function canvas() {
  const c = document.createElement('canvas');
  c.width = POSTER_W; c.height = POSTER_H;
  return c;
}

function grain(g, w, h, alpha = 0.06, n = 9000) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = Math.random() > 0.5 ? `rgba(0,0,0,${Math.random() * alpha})` : `rgba(255,255,255,${Math.random() * alpha})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
}

/** Fit text to a width by shrinking the font size. */
function fitText(g, text, x, y, maxW, size, font, opts = {}) {
  let s = size;
  g.font = `${font.replace('{s}', s)}`;
  while (g.measureText(text).width > maxW && s > 10) { s -= 2; g.font = font.replace('{s}', s); }
  if (opts.stroke) { g.lineWidth = opts.stroke; g.strokeStyle = opts.strokeStyle || '#000'; g.lineJoin = 'round'; g.strokeText(text, x, y); }
  g.fillText(text, x, y);
  return s;
}

/** Cartoon gnome head: hood, long droopy nose, big beard — matches the in-game characters. */
function drawCharacter(g, cx, cy, scale, { hood = '#c62828', skin = '#f3c39b', beard = '#c9c5bd', mood = 'smug', glasses = false } = {}) {
  g.save();
  g.translate(cx, cy);
  g.scale(scale, scale);
  // hood tail
  g.fillStyle = hood;
  g.beginPath();
  g.moveTo(-60, -90); g.bezierCurveTo(-20, -260, 120, -250, 170, -120);
  g.bezierCurveTo(190, -60, 200, 20, 185, 90); g.lineTo(165, 90);
  g.bezierCurveTo(165, 10, 130, -90, 60, -110); g.closePath(); g.fill();
  g.fillStyle = '#f4f1ea';
  g.beginPath(); g.arc(178, 105, 26, 0, Math.PI * 2); g.fill();
  // hood around face
  g.fillStyle = hood;
  g.beginPath(); g.ellipse(0, -10, 118, 130, 0, 0, Math.PI * 2); g.fill();
  // face
  g.fillStyle = skin;
  g.beginPath(); g.ellipse(-8, 0, 84, 100, 0, 0, Math.PI * 2); g.fill();
  // ears
  g.beginPath(); g.ellipse(-92, 8, 16, 28, 0, 0, Math.PI * 2); g.fill();
  // beard
  g.fillStyle = beard;
  g.beginPath();
  g.moveTo(-85, 20);
  for (let k = 0; k <= 14; k++) {
    const a = Math.PI * (k / 14);
    const r = 92 + (k % 2 ? 14 : 0);
    g.lineTo(-8 - Math.cos(a) * r, 30 + Math.sin(a) * r * 1.35);
  }
  g.lineTo(70, 20); g.closePath(); g.fill();
  // mouth
  g.fillStyle = '#4a1414';
  g.beginPath();
  if (mood === 'shock') g.ellipse(-4, 62, 16, 22, 0, 0, Math.PI * 2);
  else g.ellipse(-4, 58, 24, 9, 0, 0, Math.PI);
  g.fill();
  // brows + eyes
  g.fillStyle = beard;
  const browTilt = mood === 'angry' ? 0.35 : mood === 'smug' ? -0.15 : -0.3;
  [-1, 1].forEach((s) => {
    g.save(); g.translate(-8 + s * 34, -40); g.rotate(browTilt * s);
    g.beginPath(); g.ellipse(0, 0, 26, 9, 0, 0, Math.PI * 2); g.fill(); g.restore();
    g.fillStyle = '#fff';
    g.beginPath(); g.ellipse(-8 + s * 32, -18, 12, mood === 'shock' ? 14 : 8, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#222';
    g.beginPath(); g.arc(-8 + s * 32 - 3, -17, 5, 0, Math.PI * 2); g.fill();
    g.fillStyle = beard;
  });
  if (glasses) {
    g.strokeStyle = '#222'; g.lineWidth = 5;
    [-1, 1].forEach((s) => { g.beginPath(); g.arc(-8 + s * 32, -18, 20, 0, Math.PI * 2); g.stroke(); });
  }
  // the nose — long and droopy, drawn last so it hangs over the beard
  const ng = g.createLinearGradient(-20, -10, -160, 60);
  ng.addColorStop(0, skin); ng.addColorStop(1, '#e8907a');
  g.fillStyle = ng;
  g.beginPath();
  g.moveTo(-10, -20);
  g.bezierCurveTo(-60, -20, -120, 0, -150, 40);
  g.bezierCurveTo(-170, 66, -140, 86, -118, 70);
  g.bezierCurveTo(-90, 50, -40, 40, 0, 24);
  g.closePath(); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.beginPath(); g.ellipse(-130, 44, 9, 5, -0.6, 0, Math.PI * 2); g.fill();
  g.restore();
}

/** "WANTED" western poster. */
export function wantedPoster(name) {
  const c = canvas();
  const g = c.getContext('2d');
  const w = c.width, h = c.height;
  const paper = g.createRadialGradient(w / 2, h / 2, 100, w / 2, h / 2, 700);
  paper.addColorStop(0, '#f1dfb2'); paper.addColorStop(1, '#c9a66b');
  g.fillStyle = paper; g.fillRect(0, 0, w, h);
  // stains + burnt edges
  for (let i = 0; i < 18; i++) {
    g.fillStyle = `rgba(120,80,30,${Math.random() * 0.1})`;
    g.beginPath(); g.arc(Math.random() * w, Math.random() * h, 20 + Math.random() * 90, 0, Math.PI * 2); g.fill();
  }
  const edge = g.createLinearGradient(0, 0, 0, h);
  edge.addColorStop(0, 'rgba(70,40,10,.45)'); edge.addColorStop(0.08, 'rgba(70,40,10,0)'); edge.addColorStop(0.92, 'rgba(70,40,10,0)'); edge.addColorStop(1, 'rgba(70,40,10,.5)');
  g.fillStyle = edge; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#3b2412'; g.lineWidth = 6; g.strokeRect(30, 30, w - 60, h - 60);
  g.lineWidth = 2; g.strokeRect(44, 44, w - 88, h - 88);

  g.fillStyle = '#2b180b';
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  fitText(g, 'WANTED', w / 2, 175, w - 120, 150, '900 {s}px "Rockwell", "Georgia", serif');
  g.font = 'italic 600 34px Georgia, serif';
  g.fillText('— BROKE OR BANKRUPT —', w / 2, 225);

  // portrait frame
  g.fillStyle = '#e6d1a0';
  g.fillRect(150, 255, w - 300, 380);
  g.strokeStyle = '#2b180b'; g.lineWidth = 5; g.strokeRect(150, 255, w - 300, 380);
  g.save(); g.beginPath(); g.rect(152, 257, w - 304, 376); g.clip();
  g.globalAlpha = 0.9;
  drawCharacter(g, w / 2 + 20, 450, 1.2, { hood: '#7a3b1b', skin: '#d9b48a', beard: '#6d655a', mood: 'smug' });
  g.restore();
  g.globalAlpha = 1;

  g.fillStyle = '#2b180b';
  fitText(g, name, w / 2, 745, w - 110, 104, '900 {s}px "Rockwell", "Georgia", serif');
  g.font = '700 30px Georgia, serif';
  g.fillText('FOR HOARDING EVERY HOTEL IN TOWN', w / 2, 800);
  g.fillText('& NEVER PAYING RENT', w / 2, 840);
  g.font = '900 66px "Rockwell", Georgia, serif';
  g.fillText('REWARD', w / 2, 935);
  g.fillStyle = '#7a1b0b';
  g.font = '900 72px "Rockwell", Georgia, serif';
  g.fillText('5,000 MAKA', w / 2, 1012);
  grain(g, w, h, 0.08);
  // nail holes
  g.fillStyle = '#2a1a0c';
  [[60, 60], [w - 60, 60], [60, h - 60], [w - 60, h - 60]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fill(); });
  return c;
}

/** Retro 80s action-movie poster. */
export function moviePoster(name) {
  const c = canvas();
  const g = c.getContext('2d');
  const w = c.width, h = c.height;
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#120428'); sky.addColorStop(0.45, '#6a1b6e'); sky.addColorStop(0.62, '#ff6a3d'); sky.addColorStop(0.63, '#1a0633'); sky.addColorStop(1, '#05010d');
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  // stars
  for (let i = 0; i < 140; i++) { g.fillStyle = `rgba(255,255,255,${Math.random()})`; g.fillRect(Math.random() * w, Math.random() * h * 0.5, 2, 2); }
  // striped sun
  const sy = h * 0.55;
  const sun = g.createLinearGradient(0, sy - 200, 0, sy + 60);
  sun.addColorStop(0, '#ffe66d'); sun.addColorStop(1, '#ff3d7f');
  g.save(); g.beginPath(); g.arc(w / 2, sy, 230, Math.PI, 0); g.clip();
  g.fillStyle = sun; g.fillRect(0, sy - 240, w, 260);
  g.fillStyle = '#6a1b6e';
  for (let k = 0; k < 7; k++) g.fillRect(0, sy - 18 - k * 26, w, 4 + k * 1.2);
  g.restore();
  // city skyline silhouette
  g.fillStyle = '#1a0633';
  for (let x = 0; x < w; x += 46) { const bh = 40 + ((x * 37) % 140); g.fillRect(x, h * 0.63 - bh, 40, bh); }
  // perspective grid
  g.strokeStyle = 'rgba(255,61,200,.85)'; g.lineWidth = 2;
  const hy = h * 0.63;
  for (let k = -12; k <= 12; k++) { g.beginPath(); g.moveTo(w / 2 + k * 18, hy); g.lineTo(w / 2 + k * 160, h); g.stroke(); }
  for (let k = 1; k < 12; k++) { const y = hy + (h - hy) * (k / 12) ** 1.8; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  // hero
  drawCharacter(g, w / 2 - 10, 470, 1.25, { hood: '#1e88e5', skin: '#f3c39b', beard: '#3d2b1f', mood: 'angry', glasses: true });
  // sunglasses shine
  // title
  g.textAlign = 'center';
  g.font = '700 30px "Segoe UI", system-ui, sans-serif';
  g.fillStyle = '#ffd1f2';
  g.fillText('THIS SUMMER… HE BUYS EVERYTHING.', w / 2, 70);
  const chrome = g.createLinearGradient(0, 760, 0, 880);
  chrome.addColorStop(0, '#ffffff'); chrome.addColorStop(0.45, '#9fd8ff'); chrome.addColorStop(0.5, '#1b2a6b'); chrome.addColorStop(0.75, '#ff9de6'); chrome.addColorStop(1, '#ffffff');
  g.fillStyle = chrome;
  g.save(); g.translate(w / 2, 860); g.transform(1, 0, -0.18, 1, 0, 0);
  fitText(g, name, 0, 0, w - 70, 120, 'italic 900 {s}px "Impact", "Arial Black", sans-serif', { stroke: 8, strokeStyle: '#120428' });
  g.restore();
  g.font = '700 34px "Segoe UI", system-ui, sans-serif';
  g.fillStyle = '#ffe66d';
  g.fillText('★★★★★  "Absolutely ruthless"', w / 2, 935);
  g.font = '800 40px "Impact", "Arial Black", sans-serif';
  g.fillStyle = '#fff';
  g.fillText('IN CINEMAS NOW', w / 2, 1000);
  g.font = '500 16px "Segoe UI", system-ui, sans-serif';
  g.fillStyle = 'rgba(255,255,255,.6)';
  g.fillText('A MITROPOLY PICTURES PRODUCTION · RATED M FOR MONEY · NO REFUNDS', w / 2, 1050);
  grain(g, w, h, 0.05);
  return c;
}

/** Boxing fight-night poster. */
export function fightPoster(name) {
  const c = canvas();
  const g = c.getContext('2d');
  const w = c.width, h = c.height;
  g.fillStyle = '#f4e4c1'; g.fillRect(0, 0, w, h);
  // red halftone top band
  g.fillStyle = '#c4161c'; g.fillRect(0, 0, w, 330);
  g.fillStyle = 'rgba(0,0,0,.18)';
  for (let y = 10; y < 330; y += 16) for (let x = (y / 16) % 2 ? 8 : 0; x < w; x += 16) { g.beginPath(); g.arc(x, y, 3 + (y / 330) * 4, 0, Math.PI * 2); g.fill(); }
  g.textAlign = 'center';
  g.fillStyle = '#ffe14d';
  fitText(g, 'FIGHT NIGHT', w / 2, 120, w - 80, 120, '900 {s}px "Impact", "Arial Black", sans-serif', { stroke: 6, strokeStyle: '#3a0507' });
  g.fillStyle = '#fff';
  g.font = '800 34px "Impact", "Arial Black", sans-serif';
  g.fillText('MAIN EVENT · 12 ROUNDS · NO MERCY', w / 2, 175);
  // portrait in a circle with lightning bolts
  g.save(); g.beginPath(); g.arc(w / 2, 470, 210, 0, Math.PI * 2); g.fillStyle = '#1d1d1d'; g.fill(); g.clip();
  const rays = g.createRadialGradient(w / 2, 470, 20, w / 2, 470, 220);
  rays.addColorStop(0, '#ffcf33'); rays.addColorStop(1, '#c4161c');
  g.fillStyle = rays;
  for (let k = 0; k < 24; k++) { g.beginPath(); g.moveTo(w / 2, 470); g.arc(w / 2, 470, 240, (k / 24) * Math.PI * 2, ((k + 0.5) / 24) * Math.PI * 2); g.fill(); }
  drawCharacter(g, w / 2 + 10, 500, 1.15, { hood: '#2e7d32', skin: '#f0bf95', beard: '#1d1d1d', mood: 'angry' });
  g.restore();
  g.strokeStyle = '#1d1d1d'; g.lineWidth = 10; g.beginPath(); g.arc(w / 2, 470, 210, 0, Math.PI * 2); g.stroke();
  // gloves
  ['#c4161c', '#1565c0'].forEach((col, k) => {
    const x = k ? w - 110 : 110;
    g.fillStyle = col;
    g.beginPath(); g.ellipse(x, 560, 70, 85, k ? -0.4 : 0.4, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.ellipse(x - 20, 530, 20, 30, 0.4, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.fillRect(x - 40, 630, 80, 40);
  });
  g.fillStyle = '#1d1d1d';
  g.font = '800 38px "Impact", "Arial Black", sans-serif';
  g.fillText('THE LANDLORD OF MITROVICA', w / 2, 735);
  g.fillStyle = '#c4161c';
  fitText(g, name, w / 2, 850, w - 70, 130, '900 {s}px "Impact", "Arial Black", sans-serif', { stroke: 4, strokeStyle: '#1d1d1d' });
  g.fillStyle = '#1d1d1d';
  g.font = '700 32px "Impact", "Arial Black", sans-serif';
  g.fillText('vs. THE BANK', w / 2, 905);
  g.fillRect(60, 935, w - 120, 6);
  g.font = '700 28px "Segoe UI", system-ui, sans-serif';
  g.fillText('TONIGHT · AT THE TABLE · TICKETS 200 MAKA', w / 2, 990);
  g.font = '500 20px "Segoe UI", system-ui, sans-serif';
  g.fillText('Doors open when the dice roll. Loser buys the burek.', w / 2, 1035);
  grain(g, w, h, 0.07);
  return c;
}

/** The game's own poster (south wall). */
export function titlePoster(title) {
  const c = canvas();
  const g = c.getContext('2d');
  const w = c.width, h = c.height;
  g.fillStyle = '#b71c1c'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#fff'; g.fillRect(28, 28, w - 56, h - 56);
  g.fillStyle = '#c62828'; g.fillRect(52, 52, w - 104, h - 104);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  fitText(g, title, w / 2, h / 2 - 60, w - 140, 120, '900 {s}px "Fredoka", "Segoe UI", system-ui, sans-serif');
  g.font = '600 40px "Fredoka", "Segoe UI", system-ui, sans-serif';
  g.fillText('MITROVICA EDITION', w / 2, h / 2 + 10);
  drawCharacter(g, w / 2, h / 2 + 260, 0.9, { hood: '#ffc940', mood: 'smug' });
  grain(g, w, h, 0.04);
  return c;
}
