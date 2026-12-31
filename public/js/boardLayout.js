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

/** World position for token slot k on space i. Jail has separate "in jail" and "visiting" areas. */
export function tokenSpot(i, k, inJail = false) {
  let p;
  if (i === 10) {
    // Jail corner is bottom-left: cell = (0, TEX-C). Jail box is the upper-right 70%.
    const jx = CORNER * 0.65, jy = TEX - CORNER * 0.65;
    if (inJail) {
      const [sx, sy] = CORNER_SLOTS[k % 8];
      p = { x: jx + sx * CORNER * 0.5, y: jy + sy * CORNER * 0.5 };
    } else {
      // Visiting: L-shaped strip along the outer edges.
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

/** Positions for houses (on the colour band) of a street. */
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

// ---------- painting ----------
const ICONS = { station: '🚆', chance: '?', chest: '💰', tax: '💸' };
const UTILITY_ICONS = ['💡', '🚰'];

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

function fitText(ctx, text, maxW, maxLines, size, weight = '700') {
  let s = size;
  let lines;
  do {
    ctx.font = `${weight} ${s}px "Segoe UI", system-ui, sans-serif`;
    lines = wrap(ctx, text, maxW);
    s -= 1;
  } while ((lines.length > maxLines || lines.some((l) => ctx.measureText(l).width > maxW)) && s > 12);
  return { lines, size: s + 1 };
}

/** Draw a single line, shrinking the font until it fits maxW. */
function fitLine(ctx, text, x, y, maxW, size, weight = '700') {
  let px = size;
  do {
    ctx.font = `${weight} ${px}px "Segoe UI", system-ui, sans-serif`;
    px -= 1;
  } while (ctx.measureText(text).width > maxW && px > 12);
  ctx.fillText(text, x, y);
}

/**
 * Paint a board (names, colours, prices, the title in the middle). `images`: pictures already
 * loaded from a custom board: { logo: <img>, photos: { [space]: <img> } } (see loadBoardImages).
 */
export function paintBoard(canvas, board, images = {}) {
  canvas.width = TEX;
  canvas.height = TEX;
  const ctx = canvas.getContext('2d');
  const M = (n) => `${n} ${board.currency}`.toUpperCase();
  const photos = images.photos || {};

  ctx.fillStyle = board.background || '#bfdcc5';
  ctx.fillRect(0, 0, TEX, TEX);

  // Center
  ctx.save();
  ctx.translate(TEX / 2, TEX / 2);
  ctx.rotate(-Math.PI / 4);
  ctx.fillStyle = '#c62828';
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 10;
  const bw = 980, bh = 210;
  ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
  ctx.strokeRect(-bw / 2 + 14, -bh / 2 + 14, bw - 28, bh - 28);
  ctx.fillStyle = '#fff';
  ctx.font = '900 150px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  fitLine(ctx, board.title, 0, images.logo ? 40 : 8, bw - 80, images.logo ? 110 : 150, '900');
  if (images.logo) {
    // The board's own picture above the title, inside a white frame.
    const im = images.logo;
    const k = Math.min(300 / im.width, 220 / im.height);
    const w = im.width * k, h = im.height * k;
    ctx.fillStyle = '#fff';
    ctx.fillRect(-w / 2 - 10, -bh / 2 - h - 30, w + 20, h + 20);
    ctx.drawImage(im, -w / 2, -bh / 2 - h - 20, w, h);
  }
  ctx.restore();

  const deck = (x, y, rot, color, label, icon) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = color;
    ctx.strokeStyle = '#1b3d23';
    ctx.lineWidth = 6;
    ctx.setLineDash([18, 10]);
    ctx.fillRect(-170, -110, 340, 220);
    ctx.strokeRect(-170, -110, 340, 220);
    ctx.setLineDash([]);
    ctx.fillStyle = '#1b1b1b';
    ctx.textAlign = 'center';
    ctx.font = '800 44px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(label, 0, 60);
    ctx.font = '90px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
    ctx.fillText(icon, 0, -10);
    ctx.restore();
  };
  deck(TEX * 0.33, TEX * 0.33, -Math.PI / 4, '#ffb74d', 'CHANCE', '❓');
  deck(TEX * 0.67, TEX * 0.67, -Math.PI / 4, '#81d4fa', 'COMMUNITY CHEST', '💰');

  // Grid lines
  ctx.strokeStyle = '#1b1b1b';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, TEX - 4, TEX - 4);
  ctx.strokeRect(CORNER, CORNER, TEX - 2 * CORNER, TEX - 2 * CORNER);

  let utilityIdx = 0;
  board.spaces.forEach((s, i) => {
    const r = spaceRect(i);
    ctx.strokeRect(r.x, r.y, r.w, r.h);
    if (r.corner) return paintCorner(ctx, s, i, r, M, board);

    ctx.save();
    ctx.translate(r.x + r.w / 2, r.y + r.h / 2);
    ctx.rotate((r.side * Math.PI) / 2);
    const W = CELL, H = CORNER;
    const top = -H / 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#111';

    if (s.type === 'street') {
      const band = H * 0.22;
      ctx.fillStyle = board.groups[s.group].color;
      ctx.fillRect(-W / 2, top, W, band);
      ctx.strokeRect(-W / 2, top, W, band);
      ctx.fillStyle = '#111';
      const photo = photos[i];
      const { lines, size } = fitText(ctx, s.name.toUpperCase(), W - 18, photo ? 2 : 3, photo ? 24 : 28);
      lines.forEach((l, k) => ctx.fillText(l, 0, top + band + 10 + k * (size + 4)));
      if (photo) {
        // A small photo between the name and the price, cropped to fill its box.
        const bx = W - 30, by = 66;
        const y0 = H / 2 - 48 - by;
        const k = Math.max(bx / photo.width, by / photo.height);
        const sw = bx / k, sh = by / k;
        ctx.drawImage(photo, (photo.width - sw) / 2, (photo.height - sh) / 2, sw, sh, -bx / 2, y0, bx, by);
        ctx.strokeRect(-bx / 2, y0, bx, by);
      }
      fitLine(ctx, M(s.price), 0, H / 2 - 40, W - 16, 26, '600');
    } else {
      const { lines, size } = fitText(ctx, s.name.toUpperCase(), W - 16, 2, 26);
      lines.forEach((l, k) => ctx.fillText(l, 0, top + 14 + k * (size + 4)));
      let icon = ICONS[s.type] || '';
      if (s.type === 'utility') icon = UTILITY_ICONS[utilityIdx++ % 2];
      if (s.icon && (s.type === 'station' || s.type === 'utility')) icon = s.icon; // the board's own icon
      ctx.textBaseline = 'middle';
      if (s.type === 'chance') {
        ctx.fillStyle = '#f57c00';
        ctx.font = '900 110px "Segoe UI", system-ui, sans-serif';
      } else {
        ctx.font = '72px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
      }
      ctx.fillText(icon, 0, 18);
      ctx.fillStyle = '#111';
      ctx.textBaseline = 'top';
      if (s.price) fitLine(ctx, M(s.price), 0, H / 2 - 40, W - 16, 26, '600');
      if (s.type === 'tax') fitLine(ctx, `PAY ${M(s.amount)}`, 0, H / 2 - 40, W - 16, 26, '600');
    }
    ctx.restore();
  });
  return canvas;
}

function paintCorner(ctx, s, i, r, M, board) {
  // Corner names can be the board's own: "Jail / Just Visiting" splits into the box and the strip.
  const name = String(s.name || '').toUpperCase();
  const [inside, visiting] = name.split('/').map((x) => x.trim());
  ctx.save();
  ctx.translate(r.x + r.w / 2, r.y + r.h / 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#111';
  const rot = { 0: -Math.PI / 4, 10: Math.PI / 4, 20: (3 * Math.PI) / 4, 30: (-3 * Math.PI) / 4 }[i];
  if (i === 10) {
    // Jail box in the inner (upper-right) part.
    const box = r.w * 0.7;
    ctx.fillStyle = '#ff9800';
    ctx.fillRect(r.w / 2 - box, -r.h / 2, box, box);
    ctx.strokeRect(r.w / 2 - box, -r.h / 2, box, box);
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 6;
    for (let k = 1; k < 5; k++) {
      const x = r.w / 2 - box + (box * k) / 5;
      ctx.beginPath(); ctx.moveTo(x, -r.h / 2 + 10); ctx.lineTo(x, -r.h / 2 + box - 10); ctx.stroke();
    }
    ctx.save();
    ctx.translate(r.w / 2 - box / 2, -r.h / 2 + box / 2);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#111';
    fitLine(ctx, i === 10 && inside && inside !== 'JAIL' ? inside : 'IN JAIL', 0, 0, box * 1.15, 44, '900');
    ctx.restore();
    // "JUST" up the left strip, "VISITING" along the bottom strip.
    ctx.fillStyle = '#111';
    ctx.save();
    ctx.translate(-r.w / 2 + (r.w - box) / 2, -r.h / 2 + box / 2);
    ctx.rotate(Math.PI / 2);
    const [v1, ...v2] = (visiting || 'JUST VISITING').split(' ');
    fitLine(ctx, v2.length ? v1 : '', 0, 0, box - 20, 34, '800');
    ctx.restore();
    fitLine(ctx, v2.length ? v2.join(' ') : v1, 18, r.h / 2 - (r.h - box) / 2, r.w - 40, 34, '800');
    ctx.restore();
    return;
  }
  ctx.rotate(rot);
  if (i === 0) {
    fitLine(ctx, `COLLECT ${M(board.goSalary ?? 200)}`, 0, -72, 230, 30, '800');
    fitLine(ctx, 'SALARY AS YOU PASS', 0, -38, 230, 30, '800');
    ctx.fillStyle = '#d32f2f';
    fitLine(ctx, name || 'GO', 0, 50, 240, 120, '900');
    ctx.font = '900 70px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('⟵', 0, 125);
  } else if (i === 20) {
    const [a, ...b] = (name || 'FREE PARKING').split(' ');
    fitLine(ctx, b.length ? a : '', 0, -80, 240, 36, '800');
    ctx.font = '90px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
    ctx.fillText('🅿️', 0, 0);
    fitLine(ctx, b.length ? b.join(' ') : a, 0, 82, 240, 36, '800');
  } else if (i === 30) {
    const words = (name || 'GO TO JAIL').split(' ');
    const cut = Math.max(1, words.length - 1);
    fitLine(ctx, words.slice(0, cut).join(' '), 0, -80, 240, 36, '800');
    ctx.font = '90px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
    ctx.fillText('👮', 0, 0);
    fitLine(ctx, words.slice(cut).join(' '), 0, 82, 240, 36, '800');
  }
  ctx.restore();
}

/** Load a custom board's pictures (data URLs) into images for paintBoard. */
export async function loadBoardImages(board) {
  const load = (src) => new Promise((ok) => { if (!src) { ok(null); return; } const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = src; });
  const photos = {};
  await Promise.all(Object.entries(board.photos || {}).map(async ([i, src]) => { const im = await load(src); if (im) photos[i] = im; }));
  return { logo: await load(board.logo), photos };
}
