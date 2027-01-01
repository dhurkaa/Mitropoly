import * as THREE from 'three';
import NAMES from '/shared/names.js';
import { capCanvas, phoneCap } from './textures.js';
import { drawCoin, paintLogo, DISPLAY } from './brand.js';
/**
 * The framed posters in the club: painters for each kind, the invented people on them (CAST), and
 * one shared texture per kind, so the same poster can hang in several rooms.
 */

const POSTER_W = 768;
const POSTER_H = 1088;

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

/**
 * A face for the posters: round head, big round nose, a moustache or not, and something on the head.
 * o: { skin, hair, hat: 'plis'|'none'|'band'|'cap'|'scarf', hatColor, tache, brows, shades, bruise, chin, mood, top }
 */
function drawPerson(g, cx, cy, s, o) {
  const { skin = '#f0bf95', hair = '#3b2a20', hat = 'none', hatColor = '#f4f0e4', tache = true, shades = false, bruise = false, chin = true, mood = 'smug', top = '#39415a' } = o;
  const E = (x, y, rx, ry, c, r = 0) => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, rx, ry, r, 0, Math.PI * 2); g.fill(); };
  g.save();
  g.translate(cx, cy);
  g.scale(s, s);
  // Shoulders and neck
  g.fillStyle = top; g.beginPath(); g.moveTo(-150, 250); g.quadraticCurveTo(-140, 140, -46, 124); g.lineTo(46, 124); g.quadraticCurveTo(140, 140, 150, 250); g.closePath(); g.fill();
  g.fillStyle = skin; g.beginPath(); g.roundRect(-30, 70, 60, 74, 18); g.fill();
  // Ears, head
  [-1, 1].forEach((k) => { E(k * 92, 0, 23, 30, skin); E(k * 94, 2, 11, 17, 'rgba(150,70,50,.35)'); });
  if (hat !== 'plis' && hat !== 'scarf') E(0, -38, 92, 76, hair);
  g.fillStyle = skin; g.beginPath(); g.moveTo(-88, -24); g.bezierCurveTo(-88, -118, 88, -118, 88, -24); g.bezierCurveTo(90, 54, chin ? 62 : 44, 108, 0, 110); g.bezierCurveTo(chin ? -62 : -44, 108, -90, 54, -88, -24); g.fill();
  if (chin) { g.fillStyle = 'rgba(60,40,30,.16)'; g.beginPath(); g.ellipse(0, 74, 66, 34, 0, 0, Math.PI * 2); g.fill(); }
  // Eyes
  const wide = mood === 'shock';
  [-1, 1].forEach((k) => {
    if (bruise && k > 0) E(34, -18, 27, 25, 'rgba(96,60,130,.6)');
    E(k * 33, -18, 17, wide ? 19 : bruise && k > 0 ? 5 : 12, '#fff'); E(k * 33 - 4, -16, 7, bruise && k > 0 ? 4 : 7, '#1d1a22');
  });
  if (shades) { g.fillStyle = '#14151c'; [-1, 1].forEach((k) => { g.beginPath(); g.roundRect(k * 36 - 31, -38, 62, 38, 13); g.fill(); }); g.fillRect(-12, -32, 24, 8); g.fillStyle = 'rgba(255,255,255,.28)'; [-1, 1].forEach((k) => { g.beginPath(); g.moveTo(k * 36 - 18, -36); g.lineTo(k * 36 - 4, -36); g.lineTo(k * 36 - 18, -4); g.lineTo(k * 36 - 26, -8); g.fill(); }); }
  g.strokeStyle = hair; g.lineCap = 'round'; g.lineWidth = 13;
  const tilt = mood === 'angry' ? 11 : mood === 'shock' ? -10 : -3;
  [-1, 1].forEach((k) => { g.beginPath(); g.moveTo(k * 16, -50 + tilt); g.quadraticCurveTo(k * 36, -62, k * 56, -50 - tilt * 0.4); g.stroke(); });
  // Mouth, moustache, nose
  if (wide) E(0, 76, 16, 20, '#5a1a1a');
  else { g.strokeStyle = '#7a3026'; g.lineWidth = 7; g.beginPath(); if (mood === 'angry') g.arc(0, 90, 20, Math.PI * 1.15, Math.PI * 1.85); else g.arc(4, 56, 26, 0.35, Math.PI - 0.6); g.stroke(); }
  if (tache) { g.fillStyle = hair; [-1, 1].forEach((k) => { g.beginPath(); g.moveTo(0, 40); g.bezierCurveTo(k * 26, 34, k * 52, 44, k * 66, 56); g.bezierCurveTo(k * 84, 62, k * 90, 40, k * 78, 30); g.bezierCurveTo(k * 102, 34, k * 100, 78, k * 66, 76); g.bezierCurveTo(k * 40, 74, k * 14, 66, 0, 58); g.fill(); }); }
  const n = g.createRadialGradient(-9, 4, 4, 0, 14, 34); n.addColorStop(0, '#ffd9bd'); n.addColorStop(1, '#dd8a6c');
  g.fillStyle = n; g.beginPath(); g.ellipse(0, 14, 29, 25, 0, 0, Math.PI * 2); g.fill();
  // On the head
  if (hat === 'plis') { g.fillStyle = hatColor; g.beginPath(); g.moveTo(-87, -50); g.bezierCurveTo(-92, -176, 92, -176, 87, -50); g.quadraticCurveTo(0, -80, -87, -50); g.fill(); g.strokeStyle = 'rgba(90,80,60,.3)'; g.lineWidth = 4; g.beginPath(); g.moveTo(-84, -62); g.quadraticCurveTo(0, -92, 84, -62); g.stroke(); }
  if (hat === 'band') { g.fillStyle = hatColor; g.beginPath(); g.moveTo(-88, -50); g.quadraticCurveTo(0, -86, 88, -50); g.lineTo(84, -76); g.quadraticCurveTo(0, -112, -84, -76); g.closePath(); g.fill(); g.beginPath(); g.moveTo(84, -62); g.lineTo(124, -86); g.lineTo(116, -58); g.lineTo(128, -38); g.closePath(); g.fill(); }
  if (hat === 'cap') { g.fillStyle = hatColor; g.beginPath(); g.moveTo(-90, -54); g.bezierCurveTo(-86, -140, 86, -140, 90, -54); g.quadraticCurveTo(0, -84, -90, -54); g.fill(); g.fillStyle = 'rgba(0,0,0,.45)'; g.beginPath(); g.moveTo(-84, -60); g.quadraticCurveTo(0, -92, 84, -60); g.quadraticCurveTo(50, -40, 0, -46); g.quadraticCurveTo(-50, -40, -84, -60); g.fill(); drawCoin(g, 0, -98, 16, 'M'); }
  if (hat === 'scarf') { g.fillStyle = hatColor; g.beginPath(); g.moveTo(-86, 72); g.bezierCurveTo(-130, -60, -90, -140, 0, -140); g.bezierCurveTo(90, -140, 130, -60, 86, 72); g.bezierCurveTo(104, -20, 74, -74, 0, -76); g.bezierCurveTo(-74, -74, -104, -20, -86, 72); g.fill(); g.fillStyle = 'rgba(255,255,255,.55)'; [[-70, -84], [-34, -112], [6, -116], [46, -106], [78, -76], [-94, -44], [98, -36]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); }); }
  g.restore();
}

/**
 * Who is on the posters. All six are invented. A private lobby can put its own people there with a
 * Friends Pack (friendsPack.js → setCast).
 */
export const CAST = {
  wanted: { name: 'Dajë Rifati', face: { hat: 'plis', hair: '#8a8580', mood: 'smug', top: '#5b4636' } },
  movie: { name: 'Agent Qufo', face: { hair: '#1b1512', shades: true, tache: false, mood: 'angry', top: '#14151c' } },
  fight: { name: 'Bexhet Tornado', face: { hat: 'band', hatColor: '#c4161c', hair: '#3b2a20', bruise: true, mood: 'angry', top: '#f0bf95' } },
  wanted2: { name: 'Hallë Nurija', face: { hat: 'scarf', hatColor: '#8e2f3c', hair: '#9b958c', tache: false, chin: false, mood: 'smug', top: '#3f5f9a' } },
  movie2: { name: 'Kapiten Zymber', face: { hat: 'cap', hatColor: '#26344f', hair: '#a5501f', mood: 'angry', top: '#26344f' } },
  fight2: { name: 'Xhevat Dera', face: { hair: '#14120f', skin: '#d9a172', mood: 'angry', top: '#1f6f78' } },
};

/** "WANTED" western poster. */
function wanted(who) {
  const name = who.name.toUpperCase();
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
  drawPerson(g, w / 2, 448, 1.28, who.face);
  g.globalCompositeOperation = 'color'; g.globalAlpha = 0.75; g.fillStyle = '#9a7340'; g.fillRect(152, 257, w - 304, 376); g.globalCompositeOperation = 'source-over';
  g.restore();
  g.globalAlpha = 1;

  g.fillStyle = '#2b180b';
  fitText(g, name, w / 2, 745, w - 110, 104, '900 {s}px "Rockwell", "Georgia", serif');
  g.font = '700 30px Georgia, serif';
  g.fillText('FOR HOARDING EVERY VILLA IN TOWN', w / 2, 800);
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
function movie(who) {
  const name = who.name.toUpperCase();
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
  drawPerson(g, w / 2, 450, 1.55, who.face);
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
  g.fillText(`A ${NAMES.game} PICTURES PRODUCTION · RATED M FOR MAKA · NO REFUNDS`, w / 2, 1050);
  grain(g, w, h, 0.05);
  return c;
}

/** Boxing fight-night poster. */
function fight(who) {
  const name = who.name.toUpperCase();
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
  drawPerson(g, w / 2, 500, 1.3, who.face);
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

/** A notice on ruled paper: the other kind of "wanted". */
function wanted2(who) {
  const c = canvas(), g = c.getContext('2d'), w = c.width, h = c.height;
  g.fillStyle = '#eaf0e4'; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(70,110,150,.28)'; g.lineWidth = 2; for (let y = 60; y < h; y += 40) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  g.textAlign = 'center'; g.fillStyle = '#1f3a6e'; fitText(g, 'HAVE YOU SEEN', w / 2, 120, w - 90, 92, `700 {s}px ${DISPLAY}`); fitText(g, 'THIS PLAYER?', w / 2, 214, w - 90, 92, `700 {s}px ${DISPLAY}`);
  g.save(); g.beginPath(); g.roundRect(134, 260, 500, 430, 26); g.clip(); g.fillStyle = '#f3c65b'; g.fillRect(134, 260, 500, 430); drawPerson(g, w / 2, 490, 1.42, who.face); g.restore();
  g.fillStyle = '#b3202a'; fitText(g, who.name, w / 2, 786, w - 90, 96, `700 {s}px ${DISPLAY}`);
  g.fillStyle = '#26303c'; g.font = `600 34px ${DISPLAY}`; g.fillText('left the Okey table with four jokers', w / 2, 846); g.fillText('and somebody else’s coffee', w / 2, 890);
  g.font = `700 42px ${DISPLAY}`; g.fillText('Reward: one burek', w / 2, 964);
  g.font = '600 24px Inter, "Segoe UI", sans-serif'; for (let k = 0; k < 8; k++) { g.save(); g.translate(48 + k * 96, h - 50); g.rotate(-Math.PI / 2); g.fillText('ask at bar', 0, 8); g.restore(); g.strokeStyle = 'rgba(38,48,60,.5)'; g.setLineDash([6, 6]); g.beginPath(); g.moveTo(k * 96, h - 104); g.lineTo(k * 96, h); g.stroke(); } g.setLineDash([]);
  grain(g, w, h, 0.05);
  return c;
}

/** Disaster film on the high sea (or the Ibar). */
function movie2(who) {
  const c = canvas(), g = c.getContext('2d'), w = c.width, h = c.height;
  const sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, '#0e2a3c'); sky.addColorStop(0.55, '#2f7f86'); sky.addColorStop(1, '#0a1d2b'); g.fillStyle = sky; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#eafcff'; g.lineWidth = 7; g.beginPath(); g.moveTo(610, 0); g.lineTo(560, 130); g.lineTo(612, 140); g.lineTo(540, 300); g.stroke();
  drawPerson(g, w / 2, 400, 1.75, who.face);
  const wave = (y, c1, a, k) => { g.fillStyle = c1; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 8) g.lineTo(x, y + Math.sin(x / 70 + k) * a + Math.sin(x / 23 + k) * a * 0.3); g.lineTo(w, h); g.fill(); };
  wave(650, '#1f6f78', 34, 0); wave(716, '#175762', 28, 2); wave(800, '#0c3340', 20, 4);
  g.textAlign = 'center'; g.fillStyle = '#ffe9a8'; fitText(g, who.name.toUpperCase(), w / 2, 850, w - 70, 116, `700 {s}px ${DISPLAY}`, { stroke: 12, strokeStyle: '#0a1d2b' });
  g.fillStyle = '#fff'; g.font = `700 46px ${DISPLAY}`; g.fillText('and the River of Doom', w / 2, 918);
  g.font = `500 30px ${DISPLAY}`; g.fillStyle = '#9fe0e6'; g.fillText('He said the boat was fixed.', w / 2, 972); g.font = '500 18px Inter, "Segoe UI", sans-serif'; g.fillText(`${NAMES.game.toUpperCase()} PICTURES · IN ONE CINEMA, ONCE`, w / 2, 1036);
  grain(g, w, h, 0.05);
  return c;
}

/** Arm wrestling, the other kind of fight night. */
function fight2(who) {
  const c = canvas(), g = c.getContext('2d'), w = c.width, h = c.height;
  g.fillStyle = '#f0b429'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#e29a14'; for (let k = 0; k < 20; k++) { g.beginPath(); g.moveTo(w / 2, 480); g.arc(w / 2, 480, 1100, (k / 20) * Math.PI * 2, ((k + 0.5) / 20) * Math.PI * 2); g.fill(); }
  g.fillStyle = '#14120f'; g.fillRect(0, 0, w, 150); g.textAlign = 'center'; g.fillStyle = '#f0b429'; fitText(g, 'ARM WRESTLING', w / 2, 106, w - 60, 96, `700 {s}px ${DISPLAY}`);
  drawPerson(g, w / 2, 420, 1.7, who.face);
  // Two fists over the table
  g.fillStyle = '#6b3f22'; g.fillRect(0, 690, w, 60); g.strokeStyle = '#d9a172'; g.lineCap = 'round'; g.lineWidth = 78; g.beginPath(); g.moveTo(170, 700); g.lineTo(350, 590); g.stroke(); g.strokeStyle = '#f0bf95'; g.beginPath(); g.moveTo(600, 700); g.lineTo(420, 590); g.stroke(); g.fillStyle = '#d9a172'; g.beginPath(); g.arc(372, 580, 54, 0, 7); g.fill(); g.fillStyle = '#f0bf95'; [0, 1, 2, 3].forEach((k) => { g.beginPath(); g.roundRect(352 + k * 21, 530, 18, 62, 9); g.fill(); });
  g.fillStyle = '#14120f'; g.fillRect(0, 750, w, h - 750); g.fillStyle = '#fff'; fitText(g, who.name.toUpperCase(), w / 2, 862, w - 70, 112, `700 {s}px ${DISPLAY}`);
  g.fillStyle = '#f0b429'; g.font = `600 36px ${DISPLAY}`; g.fillText('“Doors open. I don’t.”', w / 2, 926); g.fillStyle = '#fff'; g.font = `500 28px ${DISPLAY}`; g.fillText('SATURDAY · AFTER THE MARKET · BRING A DOCTOR', w / 2, 990);
  grain(g, w, h, 0.05);
  return c;
}

/** The club's own sign on paper. */
function title() {
  const c = canvas(), g = c.getContext('2d'), w = c.width, h = c.height;
  const bg = g.createRadialGradient(w / 2, 380, 40, w / 2, 480, 760); bg.addColorStop(0, '#4a2440'); bg.addColorStop(1, '#160d1b'); g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#f2b51f'; g.lineWidth = 6; g.beginPath(); g.roundRect(30, 30, w - 60, h - 60, 30); g.stroke();
  const logo = document.createElement('canvas'); logo.width = 1024; logo.height = 400; paintLogo(logo.getContext('2d'), 1024, 400); g.drawImage(logo, 50, 190, 668, 261);
  [[260, 690, 92, '5'], [508, 704, 84, '1'], [384, 620, 112, 'M']].forEach(([x, y, r, t]) => drawCoin(g, x, y, r, t));
  g.textAlign = 'center'; g.fillStyle = '#ffe9a8'; g.font = `600 46px ${DISPLAY}`; g.fillText('Cards · dice · darts · pool', w / 2, 890); g.fillStyle = '#e9b9cf'; g.font = `500 34px ${DISPLAY}`; g.fillText('The pub where you play for Maka', w / 2, 946);
  return c;
}

/** Card night. */
function cards() {
  const c = canvas(), g = c.getContext('2d'), w = c.width, h = c.height;
  g.fillStyle = '#0f4a38'; g.fillRect(0, 0, w, h); g.strokeStyle = '#f2b51f'; g.lineWidth = 8; g.beginPath(); g.roundRect(30, 30, w - 60, h - 60, 30); g.stroke();
  g.textAlign = 'center'; g.fillStyle = '#ffe9a8'; fitText(g, 'CARD NIGHT', w / 2, 190, w - 140, 130, `700 {s}px ${DISPLAY}`);
  ['♠', '♥', '♦', '♣'].forEach((s, i) => { g.save(); g.translate(w / 2 + (i - 1.5) * 112, 520 + Math.abs(i - 1.5) * 26); g.rotate((i - 1.5) * 0.19); g.fillStyle = '#fffaf0'; g.beginPath(); g.roundRect(-88, -140, 176, 280, 18); g.fill(); g.fillStyle = i % 3 ? '#c4302b' : '#1d1a22'; g.font = '150px "Segoe UI Symbol", serif'; g.textBaseline = 'middle'; g.fillText(s, 0, 10); g.restore(); });
  g.textBaseline = 'alphabetic'; g.fillStyle = '#fff'; g.font = `600 42px ${DISPLAY}`; g.fillText('Hold’em · Blackjack · Gënjeshtari', w / 2, 830); g.fillStyle = '#9fd3c1'; g.font = `500 34px ${DISPLAY}`; g.fillText('All in, or all out of coffee.', w / 2, 890); g.font = '500 20px Inter, "Segoe UI", sans-serif'; g.fillText('Simulated gambling for fun. Maka has no real-world value.', w / 2, 1010);
  return c;
}

const PAINT = { wanted, movie, fight, wanted2, movie2, fight2, title, cards };

// ---------------- hanging them ----------------
const hung = new Map(); // kind → { tex }
let guests = {};        // kind → a person from a Friends Pack
const paint = (kind) => PAINT[kind](guests[kind] ? { ...CAST[kind], ...guests[kind] } : CAST[kind]);
export const RATIO = POSTER_H / POSTER_W;

/** The texture of a poster; every frame that shows this kind shares it. */
export function posterTexture(kind) {
  if (!hung.has(kind)) {
    const tex = new THREE.CanvasTexture(capCanvas(paint(kind), phoneCap(512)));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    hung.set(kind, tex);
  }
  return hung.get(kind);
}

/** Put other people on the posters ({ wanted: { name }, movie: … }), or the usual ones with nothing. */
export function setCast(people) {
  const next = people || {};
  if (JSON.stringify(next) === JSON.stringify(guests)) return;
  guests = next;
  hung.forEach((tex, kind) => { if (CAST[kind]) { tex.image = capCanvas(paint(kind), phoneCap(512)); tex.needsUpdate = true; } });
}
/** The name on a poster right now (the chalkboard and the TVs joke about them). */
export const castName = (kind) => (guests[kind] || CAST[kind]).name;
