import { mix, groupMark, spaceIcon, skyline, kilim, deckBack, fit, CORNER_ART } from './boardArt.js';
import { drawCoin, DISPLAY } from './brand.js';
import NAMES from '/shared/names.js';
/**
 * Board geometry + texture painting. Canvas coords (0..TEX) map onto a flat
 * square of BOARD_SIZE world units centered on the table.
 */
export const TEX = 2048;
export const CORNER = 270;
export const CELL = (TEX - CORNER * 2) / 9;
export const BOARD_SIZE = 4.4;

/** Rect of space i in canvas coords, plus the side (0 bottom, 1 left, 2 top, 3 right). */
export function spaceRect(i) {
  const S = TEX, C = CORNER, W = CELL;
  if (i === 0) return { x: S - C, y: S - C, w: C, h: C, side: 0, corner: true };
  if (i < 10) return { x: S - C - i * W, y: S - C, w: W, h: C, side: 0 };
  if (i === 10) return { x: 0, y: S - C, w: C, h: C, side: 1, corner: true };
  if (i < 20) return { x: 0, y: S - C - (i - 10) * W, w: C, h: W, side: 1 };
  if (i === 20) return { x: 0, y: 0, w: C, h: C, side: 2, corner: true };
  if (i < 30) return { x: C + (i - 21) * W, y: 0, w: W, h: C, side: 2 };
  if (i === 30) return { x: S - C, y: 0, w: C, h: C, side: 3, corner: true };
  return { x: S - C, y: C + (i - 31) * W, w: C, h: W, side: 3 };
}

/** Convert a point in a space's local frame (bottom-row orientation, origin at center) to canvas coords. */
export function localToCanvas(i, lx, ly) {
  const r = spaceRect(i);
  const a = (r.side * Math.PI) / 2;
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  return { x: cx + lx * Math.cos(a) - ly * Math.sin(a), y: cy + lx * Math.sin(a) + ly * Math.cos(a) };
}

export const canvasToWorld = (cx, cy) => ({ x: (cx / TEX - 0.5) * BOARD_SIZE, z: (cy / TEX - 0.5) * BOARD_SIZE });

export function worldToSpace(x, z) {
  const cx = (x / BOARD_SIZE + 0.5) * TEX;
  const cy = (z / BOARD_SIZE + 0.5) * TEX;
  for (let i = 0; i < 40; i++) {
    const r = spaceRect(i);
    if (cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h) return i;
  }
  return -1;
}

const TOKEN_SLOTS = [
  [-0.22, 0.1], [0.22, 0.1], [-0.22, 0.32], [0.22, 0.32],
  [-0.22, -0.12], [0.22, -0.12], [0, 0.21], [0, -0.01],
];
const CORNER_SLOTS = [
  [-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25],
  [0, -0.25], [0, 0.25], [-0.25, 0], [0.25, 0],
];

/** World position for token slot k on space i. The station has a place inside and a pavement for visitors. */
export function tokenSpot(i, k, inJail = false) {
  let p;
  if (i === 10) {
    // The station corner is bottom-left: cell = (0, TEX-C). The building is the upper-right part, the pavement goes round it.
    const jx = CORNER * 0.65, jy = TEX - CORNER * 0.65;
    if (inJail) {
      const [sx, sy] = CORNER_SLOTS[k % 8];
      p = { x: jx + sx * CORNER * 0.5, y: jy + sy * CORNER * 0.5 };
    } else {
      // Visiting: the L-shaped pavement along the outer edges.
      const t = (k % 8) / 7;
      p = t < 0.5
        ? { x: CORNER * 0.13, y: TEX - CORNER + CORNER * (0.2 + t * 1.5) }
        : { x: CORNER * (0.2 + (t - 0.5) * 1.5), y: TEX - CORNER * 0.13 };
    }
  } else if ([0, 20, 30].includes(i)) {
    const [sx, sy] = CORNER_SLOTS[k % 8];
    p = localToCanvas(i, sx * CORNER * 0.7, sy * CORNER * 0.7);
  } else {
    const [sx, sy] = TOKEN_SLOTS[k % 8];
    p = localToCanvas(i, sx * CELL, sy * CORNER);
  }
  return canvasToWorld(p.x, p.y);
}

/** Positions for houses: the free row along a tile's inner edge (5 = one villa). */
export function houseSpots(i, count) {
  const bandY = -CORNER / 2 + CORNER * 0.11;
  if (count === 5) return [canvasToWorld(...Object.values(localToCanvas(i, 0, bandY)))];
  return Array.from({ length: count }, (_, k) => {
    const p = localToCanvas(i, (k - 1.5) * CELL * 0.23, bandY);
    return canvasToWorld(p.x, p.y);
  });
}

/** Outer-edge strip for the owner's colour marker. */
export function ownerSpot(i) {
  const p = localToCanvas(i, 0, CORNER / 2 - 14);
  return { ...canvasToWorld(p.x, p.y), rot: (spaceRect(i).side * Math.PI) / 2 };
}

export function spaceCenter(i) {
  const r = spaceRect(i);
  return canvasToWorld(r.x + r.w / 2, r.y + r.h / 2);
}

/** Where the two decks lie in the middle (canvas coords of their centre) and how big they are. */
export const DECK_SPOTS = { fati: { x: 620, y: 1512 }, kasa: { x: TEX - 620, y: 1512 }, w: 330, h: 210 };

// ---------- painting ----------
const INK = '#2a2233';
const GAP = 5; // half the space between two tiles

function wrap(ctx, text, maxW) {
  const words = String(text).split(' ');
  const lines = [];
  let line = '';
  words.forEach((w) => {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
  });
  if (line) lines.push(line);
  return lines;
}

/** Centred lines, made smaller until they fit; y is the middle of the block. */
function block(ctx, text, x, y, maxW, maxLines, size) {
  if (maxLines > 2) { // two lines read better than three, as long as the letters stay big
    ctx.font = `700 25px ${DISPLAY}`;
    const two = wrap(ctx, text, maxW);
    if (two.length < 3 && two.every((l) => ctx.measureText(l).width <= maxW)) maxLines = 2;
  }
  let s = size;
  let lines;
  do {
    ctx.font = `700 ${s}px ${DISPLAY}`;
    lines = wrap(ctx, text, maxW);
    s -= 1;
  } while ((lines.length > maxLines || lines.some((l) => ctx.measureText(l).width > maxW)) && s > 12);
  const step = (s + 1) * 1.04;
  lines.slice(0, maxLines).forEach((l, k) => ctx.fillText(l, x, y + (k - (Math.min(lines.length, maxLines) - 1) / 2) * step));
}

/** The price: a little ticket with a hole punched at both ends. */
function ticket(ctx, text, y, w, color) {
  ctx.fillStyle = '#fffaf0';
  ctx.beginPath();
  ctx.roundRect(-w / 2, y - 19, w, 38, 9);
  ctx.fill();
  ctx.fillStyle = color;
  [-1, 1].forEach((s) => { ctx.beginPath(); ctx.arc((s * w) / 2, y, 7, 0, Math.PI * 2); ctx.fill(); });
  ctx.fillStyle = INK;
  fit(ctx, text, 0, y + 1, w - 26, 25, 600);
}

/**
 * Paint a board (names, colours, prices, the title in the middle). `images`: pictures already
 * loaded from a custom board: { logo: <img>, photos: { [space]: <img> } } (see loadBoardImages).
 */
export function paintBoard(canvas, board, images = {}) {
  canvas.width = TEX;
  canvas.height = TEX;
  const ctx = canvas.getContext('2d');
  const M = (n) => `${n} ${board.currency}`;
  const photos = images.photos || {};
  const paper = board.background || '#f3e7cf';

  ctx.fillStyle = mix(paper, INK, 0.82);
  ctx.fillRect(0, 0, TEX, TEX);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';

  // The middle: title, the town, the two decks.
  const inner = { x: CORNER + GAP, w: TEX - 2 * (CORNER + GAP) };
  ctx.fillStyle = paper;
  ctx.beginPath(); ctx.roundRect(inner.x, inner.x, inner.w, inner.w, 40); ctx.fill();
  kilim(ctx, inner.x + 22, inner.x + 22, inner.w - 44, inner.w - 44);
  paintTitle(ctx, board.title);
  ctx.save(); ctx.translate(394, 628); skyline(ctx, 1260, 690); ctx.restore();
  ctx.strokeStyle = '#6b3d2e'; ctx.lineWidth = 8;
  ctx.beginPath(); ctx.roundRect(394, 628, 1260, 690, 44); ctx.stroke();
  const decks = board.decks || {};
  ['fati', 'kasa'].forEach((d) => {
    const { w, h } = DECK_SPOTS;
    const p = DECK_SPOTS[d];
    ctx.fillStyle = 'rgba(60,35,25,.3)';
    ctx.beginPath(); ctx.roundRect(p.x - w / 2 + 9, p.y - h / 2 + 11, w, h, 22); ctx.fill();
    ctx.save(); ctx.translate(p.x - w / 2, p.y - h / 2); deckBack(ctx, w, h, d, decks[d] || (d === 'fati' ? 'FATI' : 'KASA E LAGJES')); ctx.restore();
  });
  if (images.logo) {
    // The board's own picture, between the decks.
    const im = images.logo;
    const k = Math.min(360 / im.width, 230 / im.height);
    const w = im.width * k, h = im.height * k;
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.roundRect(TEX / 2 - w / 2 - 10, 1512 - h / 2 - 10, w + 20, h + 20, 14); ctx.fill();
    ctx.drawImage(im, TEX / 2 - w / 2, 1512 - h / 2, w, h);
  } else {
    drawCoin(ctx, TEX / 2 - 52, 1530, 58, '5'); drawCoin(ctx, TEX / 2 + 54, 1536, 50, '1'); drawCoin(ctx, TEX / 2, 1482, 66, 'M');
  }

  board.spaces.forEach((s, i) => {
    const r = spaceRect(i);
    ctx.save();
    ctx.translate(r.x + r.w / 2, r.y + r.h / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (r.corner) { paintCorner(ctx, s, i, M, board); ctx.restore(); return; }
    ctx.rotate((r.side * Math.PI) / 2);
    const W = CELL - GAP * 2, H = CORNER - GAP * 2;
    const own = s.type === 'street' ? board.groups[s.group].color : { station: '#5b6577', utility: '#4f9db0', fati: '#2f9a63', kasa: '#b0454f', tax: '#8a7fa0' }[s.type];
    const tint = mix(own, '#fff6e2', s.type === 'street' ? 0.56 : 0.7);
    // The whole tile wears the colour.
    const shade = ctx.createLinearGradient(0, -H / 2, 0, H / 2);
    shade.addColorStop(0, mix(tint, '#ffffff', 0.25)); shade.addColorStop(1, tint);
    ctx.fillStyle = shade;
    ctx.beginPath(); ctx.roundRect(-W / 2, -H / 2, W, H, 20); ctx.fill();
    if (s.type === 'street') {
      // Four building plots along the inner edge.
      ctx.strokeStyle = mix(own, INK, 0.25); ctx.globalAlpha = 0.4; ctx.lineWidth = 2.5; ctx.setLineDash([7, 6]);
      for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.roundRect((k - 1.5) * CELL * 0.23 - 18, -CORNER / 2 + CORNER * 0.11 - 17, 36, 34, 7); ctx.stroke(); }
      ctx.setLineDash([]); ctx.globalAlpha = 1;
      // The badge on the side, with the mark of the group.
      ctx.fillStyle = own;
      ctx.beginPath(); ctx.roundRect(-W / 2, -52, 31, 104, [0, 16, 16, 0]); ctx.fill();
      ctx.save(); ctx.translate(-W / 2 + 15, 0); groupMark(ctx, s.group, 11); ctx.restore();
      const photo = photos[i];
      ctx.fillStyle = INK;
      block(ctx, s.name, 16, photo ? -48 : -26, W - 40, photo ? 2 : 3, photo ? 26 : 30);
      if (photo) {
        // A small photo between the name and the price, cropped to fill its box.
        const bx = W - 62, by = 74;
        const k = Math.max(bx / photo.width, by / photo.height);
        const sw = bx / k, sh = by / k;
        ctx.save();
        ctx.beginPath(); ctx.roundRect(20 - bx / 2, -14, bx, by, 12); ctx.clip();
        ctx.drawImage(photo, (photo.width - sw) / 2, (photo.height - sh) / 2, sw, sh, 20 - bx / 2, -14, bx, by);
        ctx.restore();
      } else {
        ctx.save(); ctx.globalAlpha = 0.3; ctx.translate(20, 44); groupMark(ctx, s.group, 20, mix(own, INK, 0.35)); ctx.restore();
      }
      ticket(ctx, M(s.price), 86, W - 30, shade);
    } else {
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      ctx.beginPath(); ctx.arc(0, 16, 58, 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.translate(0, 16);
      spaceIcon(ctx, s.type === 'tax' ? (i < 20 ? 'tax' : 'fine') : s.type === 'station' ? (s.icon || '🚂') : s.type === 'utility' ? (s.icon || '💡') : s.type, 88);
      ctx.restore();
      ctx.fillStyle = INK;
      block(ctx, s.name, 0, -84, W - 20, 2, 30);
      if (s.price) ticket(ctx, M(s.price), 102, W - 30, shade);
      if (s.type === 'tax') ticket(ctx, `− ${M(s.amount)}`, 102, W - 30, shade);
    }
    ctx.restore();
  });
  return canvas;
}

/** The title, straight across the top of the middle: thick letters standing on their own shadow. */
function paintTitle(ctx, title) {
  ctx.save();
  ctx.translate(TEX / 2, 484);
  let size = 190;
  do { ctx.font = `700 ${size}px ${DISPLAY}`; size -= 4; } while (ctx.measureText(title).width > 1120 && size > 40);
  for (let k = 14; k > 0; k--) { ctx.fillStyle = k > 11 ? 'rgba(60,35,25,.25)' : '#8e2f3c'; ctx.fillText(title, k * 0.5, k); }
  ctx.lineWidth = 14; ctx.strokeStyle = '#fff6e2'; ctx.strokeText(title, 0, 0);
  const fill = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
  fill.addColorStop(0, '#f2a93b'); fill.addColorStop(1, '#d8503f');
  ctx.fillStyle = fill; ctx.fillText(title, 0, 0);
  const w = ctx.measureText(title).width / 2;
  ctx.restore();
  if (w < 540) [-1, 1].forEach((s) => drawCoin(ctx, TEX / 2 + s * (w + 74), 486, 40, 'M'));
}

function paintCorner(ctx, s, i, M, board) {
  const name = String(s.name || '');
  const C = CORNER - GAP * 2;
  const tile = (color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(-C / 2, -C / 2, C, C, 50); ctx.fill(); };
  if (i === 10) {
    // The pavement goes round two sides, the station stands on the rest (tokenSpot uses the same plan).
    const [inside, visiting] = name.split('/').map((x) => x.trim());
    tile('#c8c2b4');
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 3;
    for (let k = -4; k < 5; k++) { ctx.beginPath(); ctx.moveTo(-C / 2, k * 32); ctx.lineTo(-C / 2 + 62, k * 32); ctx.moveTo(k * 32, C / 2); ctx.lineTo(k * 32, C / 2 - 62); ctx.stroke(); }
    const w = C - 76;
    ctx.save(); ctx.translate(C / 2 - w - 7, -C / 2 + 7); CORNER_ART.station(ctx, w, w, inside || 'STACIONI'); ctx.restore();
    ctx.fillStyle = INK;
    fit(ctx, visiting || 'Vetëm vizitë', 14, C / 2 - 34, C - 70, 32);
    return;
  }
  ctx.rotate((spaceRect(i).side * Math.PI) / 2);
  const look = { 0: ['payday', '#f6cf63'], 20: ['cafe', '#9fd3c1'], 30: ['police', '#9db7e6'] }[i];
  tile(look[1]);
  ctx.save(); ctx.translate(0, i === 0 ? -26 : -20); ctx.scale(0.94, 0.94); CORNER_ART[look[0]](ctx, NAMES.police); ctx.restore();
  ctx.fillStyle = INK;
  ctx.beginPath(); ctx.roundRect(-C / 2 + 14, C / 2 - (i === 0 ? 78 : 62), C - 28, i === 0 ? 64 : 48, 22); ctx.fill();
  ctx.fillStyle = '#fff6e2';
  fit(ctx, name, 0, C / 2 - (i === 0 ? 56 : 37), C - 52, 33);
  if (i === 0) { ctx.fillStyle = '#ffd64f'; fit(ctx, `+ ${M(board.goSalary ?? 250)}`, 0, C / 2 - 29, C - 60, 23, 600); }
}

/** Load a custom board's pictures (data URLs) into images for paintBoard. */
export async function loadBoardImages(board) {
  const load = (src) => new Promise((ok) => { if (!src) { ok(null); return; } const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = src; });
  const photos = {};
  await Promise.all(Object.entries(board.photos || {}).map(async ([i, src]) => { const im = await load(src); if (im) photos[i] = im; }));
  return { logo: await load(board.logo), photos };
}
