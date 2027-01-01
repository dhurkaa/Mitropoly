import * as THREE from 'three';
import { castName } from './posters.js';

/**
 * The poker session scoreboard, hand-written in chalk on the slate in room.js.
 *
 *   const board = new Chalkboard(material, { onSound });
 *   board.set({ title: 'POKER NIGHT – Game Night', rows });   // rows from the server (room.scoreboard.rows)
 *   board.update(performance.now());                          // every frame (only redraws when needed)
 *
 * Letters are drawn one by one with a small, seeded wobble (so they don't jiggle between redraws),
 * then a grain mask eats into them like chalk on slate. When a row changes, it is wiped with the
 * eraser and written again, leaving a little dust behind.
 */
const W = 1600;
const H = 994; // same aspect as the 2.9 × 1.8 m board
const S = W / 2048; // layout below is in 2048-wide units
export const CHALK_FONT = '"Gochi Hand", "Segoe Print", "Comic Sans MS", cursive';
const MAX_ROWS = 7;
const ERASE_MS = 420;
const WRITE_MS = 900;
const COL = { name: 100, profit: 1290, rebuys: 1560, loss: 1950 };
const ROW0 = 452;
const ROW_H = 118;
const MINUS = '−';

function seeded(seed) {
  let h = 2166136261;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}

export const fmtProfit = (n) => (n > 0 ? `+${n}` : n < 0 ? `${MINUS}${-n}` : '0');

function canvas(w = W, h = H) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export class Chalkboard {
  constructor(material, { onSound } = {}) {
    this.onSound = onSound || (() => {});
    this.canvas = canvas();
    this.g = this.canvas.getContext('2d');
    this.layer = canvas(); // the chalk itself, before compositing on the slate
    this.lg = this.layer.getContext('2d');
    this.dust = canvas(); // smudges left by erasing, kept forever
    this.dg = this.dust.getContext('2d');
    this.bg = this.slate();
    this.grain = this.grainPattern();
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 8;
    material.map = this.tex;
    material.emissiveMap = this.tex;
    material.needsUpdate = true;
    this.title = 'POKER NIGHT';
    this.slots = []; // what each row slot shows now: { key, row }
    this.anims = new Map(); // slot -> { t0, from, to }
    this.dirty = true;
    if (document.fonts && document.fonts.load) document.fonts.load(`60px ${CHALK_FONT}`).then(() => { this.dirty = true; }).catch(() => {});
  }

  // ---------- data ----------
  set({ title, rows }) {
    if (title && title !== this.title) { this.title = title; this.dirty = true; }
    const list = (rows || []).slice();
    const overflow = list.length > MAX_ROWS ? list.length - (MAX_ROWS - 1) : 0;
    const shown = overflow ? list.slice(0, MAX_ROWS - 1) : list;
    const leader = list.length && list[0].profit > 0 ? list[0].id : null;
    const last = list[list.length - 1];
    const loser = last && last.profit < 0 ? last.id : null;
    const next = shown.map((r) => ({
      key: [r.name, fmtProfit(r.profit), r.rebuys, r.lost, r.seated ? 1 : 0, r.id === leader ? 'C' : '', r.id === loser ? 'S' : ''].join('|'),
      row: { ...r, crown: r.id === leader, skull: r.id === loser },
    }));
    if (overflow) next.push({ key: `more|${overflow}`, row: { more: overflow } });
    const now = performance.now();
    let changed = false;
    const n = Math.max(next.length, this.slots.length);
    for (let i = 0; i < n; i++) {
      const before = this.slots[i];
      const after = next[i];
      if ((before && before.key) === (after && after.key)) continue;
      changed = true;
      this.anims.set(i, { t0: now + this.anims.size * 120, from: before ? before.row : null, to: after ? after.row : null, sounded: false });
    }
    this.slots = next;
    if (changed) this.dirty = true;
  }

  update(now) {
    if (!this.dirty && !this.anims.size) return;
    this.dirty = false;
    this.draw(now);
    this.tex.needsUpdate = true;
  }

  // ---------- drawing ----------
  draw(now) {
    const g = this.lg;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    g.setTransform(S, 0, 0, S, 0, 0);
    // Title + date
    this.text(g, this.title, 80, 150, 124, { seed: `t${this.title}`, max: 1880 });
    this.squiggle(g, 80, 186, Math.min(1880, this.measure(g, this.title, 124) + 20), 'title');
    const date = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    this.text(g, date, 1960, 252, 58, { align: 'right', seed: `d${date}`, alpha: 0.85 });
    // Column heads
    this.text(g, 'Player', COL.name, 318, 64, { seed: 'h1', alpha: 0.9 });
    this.text(g, 'Profit', COL.profit, 318, 64, { seed: 'h2', align: 'right', alpha: 0.9 });
    this.text(g, 'Rebuys', COL.rebuys, 318, 64, { seed: 'h3', align: 'center', alpha: 0.9 });
    this.text(g, 'Total Loss', COL.loss, 318, 64, { seed: 'h4', align: 'right', alpha: 0.9 });
    this.line(g, 80, 342, 1970, 346, 'head');

    if (!this.slots.length && !this.anims.size) {
      this.text(g, 'No hands yet. Take a seat!', 1024, 700, 96, { align: 'center', seed: 'empty', alpha: 0.75 });
    }
    // Rows (and the ones being erased / rewritten)
    const n = Math.max(this.slots.length, ...[...this.anims.keys()].map((k) => k + 1), 0);
    for (let i = 0; i < n; i++) {
      const y = ROW0 + i * ROW_H;
      const anim = this.anims.get(i);
      if (!anim) { if (this.slots[i]) this.row(g, this.slots[i].row, y, i); continue; }
      const t = now - anim.t0;
      if (t < 0) { if (anim.from) this.row(g, anim.from, y, i); continue; }
      if (!anim.sounded) { anim.sounded = true; if (anim.from) this.onSound('eraser'); }
      if (t < ERASE_MS && anim.from) {
        // Eraser wipes from left to right.
        this.row(g, anim.from, y, i);
        const x = 80 + (t / ERASE_MS) * 1900;
        g.save();
        g.globalCompositeOperation = 'destination-out';
        g.fillStyle = '#000';
        g.fillRect(60, y - 104, x - 60, 126);
        g.restore();
        continue;
      }
      if (!anim.wrote) {
        anim.wrote = true;
        if (anim.from) this.smudge(y, i);
        if (anim.to) this.onSound('chalk');
      }
      const w = Math.min(1, (t - (anim.from ? ERASE_MS : 0)) / WRITE_MS);
      if (anim.to) {
        g.save();
        g.beginPath();
        g.rect(0, y - 108, 80 + w * 1900, 136);
        g.clip();
        this.row(g, anim.to, y, i);
        g.restore();
      }
      if (w >= 1) this.anims.delete(i);
    }

    // Chalk grain: bits of every stroke missing.
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.save();
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = this.grain;
    g.fillRect(0, 0, W, H);
    g.restore();

    const out = this.g;
    out.drawImage(this.bg, 0, 0);
    out.drawImage(this.dust, 0, 0);
    out.drawImage(this.layer, 0, 0);
  }

  row(g, r, y, i) {
    if (r.more) { this.text(g, `+ ${r.more} more (see 📋 Scoreboard)`, COL.name, y, 64, { seed: `more${r.more}`, alpha: 0.7 }); return; }
    const alpha = r.seated ? 1 : 0.42; // left the table: greyed out
    const name = r.name.length > 14 ? `${r.name.slice(0, 13)}…` : r.name;
    this.text(g, name, COL.name, y, 100, { seed: `n${r.id}`, alpha, max: 760 });
    const nameW = Math.min(760, this.measure(g, name, 100));
    if (r.crown) this.crown(g, COL.name + nameW + 40, y - 38, `c${r.id}`);
    if (r.skull) this.skull(g, COL.name + nameW + 40, y - 34, `s${r.id}`);
    this.text(g, fmtProfit(r.profit), COL.profit, y, 108, { seed: `p${r.id}${r.profit}`, align: 'right', alpha, color: r.profit > 0 ? '#e9ffd9' : r.profit < 0 ? '#ffe0dc' : undefined });
    this.text(g, String(r.rebuys), COL.rebuys, y, 100, { seed: `r${r.id}${r.rebuys}`, align: 'center', alpha });
    this.text(g, String(r.lost), COL.loss, y, 100, { seed: `l${r.id}${r.lost}`, align: 'right', alpha });
    if (i % 2 === 0) this.line(g, 90, y + 26, 1960, y + 28, `u${i}`, 0.09);
  }

  measure(g, text, size) {
    g.font = `${size}px ${CHALK_FONT}`;
    return g.measureText(text).width;
  }

  /** Chalk lettering: each character slightly rotated, lifted and resized; a faint second pass thickens it. */
  text(g, text, x, y, size, { align = 'left', seed = text, alpha = 1, color = '#f2f2ea', max = Infinity } = {}) {
    const rnd = seeded(seed + text);
    g.font = `${size}px ${CHALK_FONT}`;
    g.textBaseline = 'alphabetic';
    g.textAlign = 'left';
    const full = g.measureText(text).width;
    const squash = full > max ? max / full : 1;
    const width = full * squash;
    let cx = align === 'right' ? x - width : align === 'center' ? x - width / 2 : x;
    g.fillStyle = color;
    for (const ch of text) {
      const w = g.measureText(ch).width * squash;
      const rot = (rnd() - 0.5) * 0.09;
      const dy = (rnd() - 0.5) * size * 0.08;
      const sc = 0.95 + rnd() * 0.1;
      g.save();
      g.translate(cx + w / 2, y + dy);
      g.rotate(rot);
      g.scale(sc * squash, sc);
      g.globalAlpha = alpha * (0.82 + rnd() * 0.18);
      g.fillText(ch, -w / 2 / squash, 0);
      g.globalAlpha = alpha * 0.35;
      g.fillText(ch, -w / 2 / squash + 1.6, 1.2);
      g.restore();
      cx += w;
    }
    g.globalAlpha = 1;
  }

  line(g, x0, y0, x1, y1, seed, alpha = 0.6) {
    const rnd = seeded(seed);
    g.save();
    g.strokeStyle = '#f2f2ea';
    g.globalAlpha = alpha;
    g.lineWidth = 5;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x0, y0);
    const n = 8;
    for (let i = 1; i <= n; i++) g.lineTo(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n + (rnd() - 0.5) * 5);
    g.stroke();
    g.restore();
  }

  squiggle(g, x, y, w, seed) {
    const rnd = seeded(seed);
    g.save();
    g.strokeStyle = '#ffe27a';
    g.globalAlpha = 0.75;
    g.lineWidth = 6;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k <= w; k += 40) g.quadraticCurveTo(x + k + 20, y + (rnd() > 0.5 ? 9 : -7), x + k + 40, y + (rnd() - 0.5) * 4);
    g.stroke();
    g.restore();
  }

  /** Leader: a little chalk crown. */
  crown(g, x, y, seed) {
    const rnd = seeded(seed);
    const j = () => (rnd() - 0.5) * 4;
    g.save();
    g.strokeStyle = '#ffe27a';
    g.lineWidth = 5;
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(x + j(), y + 28 + j());
    g.lineTo(x + 4 + j(), y - 14 + j());
    g.lineTo(x + 20 + j(), y + 8 + j());
    g.lineTo(x + 36 + j(), y - 22 + j());
    g.lineTo(x + 52 + j(), y + 8 + j());
    g.lineTo(x + 68 + j(), y - 14 + j());
    g.lineTo(x + 72 + j(), y + 28 + j());
    g.closePath();
    g.stroke();
    [[4, -14], [36, -22], [68, -14]].forEach(([dx, dy]) => { g.beginPath(); g.arc(x + dx, y + dy - 7, 5, 0, Math.PI * 2); g.stroke(); });
    g.restore();
  }

  /** Biggest loser: a little chalk skull. */
  skull(g, x, y, seed) {
    const rnd = seeded(seed);
    g.save();
    g.strokeStyle = '#f2f2ea';
    g.fillStyle = '#f2f2ea';
    g.lineWidth = 4.5;
    g.beginPath();
    g.ellipse(x + 30, y - 4, 28 + rnd() * 2, 24, 0, Math.PI * 0.85, Math.PI * 2.15);
    g.lineTo(x + 46, y + 26);
    g.lineTo(x + 14, y + 26);
    g.closePath();
    g.stroke();
    g.beginPath(); g.arc(x + 20, y - 2, 6.5, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(x + 40, y - 2, 6.5, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(x + 30, y + 6); g.lineTo(x + 26, y + 14); g.lineTo(x + 34, y + 14); g.closePath(); g.fill();
    [20, 27, 34, 41].forEach((tx) => { g.beginPath(); g.moveTo(x + tx, y + 18); g.lineTo(x + tx, y + 26); g.stroke(); });
    g.restore();
  }

  /** Dust left where a row was wiped. */
  smudge(y, i) {
    const g = this.dg;
    const rnd = seeded(`smudge${i}${Math.random()}`);
    g.save();
    g.setTransform(S, 0, 0, S, 0, 0);
    for (let k = 0; k < 5; k++) {
      g.globalAlpha = 0.012 + rnd() * 0.02;
      g.fillStyle = '#e8ede8';
      g.beginPath();
      g.ellipse(200 + rnd() * 1650, y - 30 + (rnd() - 0.5) * 30, 140 + rnd() * 260, 22 + rnd() * 16, (rnd() - 0.5) * 0.08, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  // ---------- one-off textures ----------
  /** Slate: dark green-grey, mottled, with faint smudges and ghosts of old erased writing. */
  slate() {
    const c = canvas();
    const g = c.getContext('2d');
    const rnd = seeded('slate');
    const grad = g.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#2b3631');
    grad.addColorStop(1, '#232c28');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.05)';
      g.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 3, 2 + rnd() * 3);
    }
    // Old erasures: wide faint swipes.
    for (let i = 0; i < 16; i++) {
      g.save();
      g.globalAlpha = 0.025 + rnd() * 0.035;
      g.fillStyle = '#dfe6e0';
      g.translate(rnd() * W, rnd() * H);
      g.rotate((rnd() - 0.5) * 0.25);
      g.beginPath();
      g.ellipse(0, 0, 120 + rnd() * 380, 14 + rnd() * 40, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    // Ghost scribbles from earlier nights.
    g.font = `48px ${CHALK_FONT}`;
    ['IOU 50', '7 ♣', `${castName('wanted')} owes me`, '+120', 'x2', '2 burek ☆', '1-0'].forEach((t) => {
      g.save();
      g.globalAlpha = 0.04 + rnd() * 0.03;
      g.fillStyle = '#f0f0e8';
      g.translate(rnd() * (W - 300) + 60, rnd() * (H - 100) + 80);
      g.rotate((rnd() - 0.5) * 0.3);
      g.fillText(t, 0, 0);
      g.restore();
    });
    // Chalk dust gathered along the bottom edge.
    const dust = g.createLinearGradient(0, H - 70, 0, H);
    dust.addColorStop(0, 'rgba(240,240,230,0)');
    dust.addColorStop(1, 'rgba(240,240,230,0.12)');
    g.fillStyle = dust;
    g.fillRect(0, H - 70, W, 70);
    return c;
  }

  grainPattern() {
    const c = canvas(256, 256);
    const g = c.getContext('2d');
    const rnd = seeded('grain');
    for (let i = 0; i < 5200; i++) {
      g.fillStyle = `rgba(0,0,0,${0.25 + rnd() * 0.6})`;
      g.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 2.2, 1 + rnd() * 1.6);
    }
    return this.lg.createPattern(c, 'repeat');
  }
}

/**
 * The smaller slates next to the newer tables: a title, up to two lists (name, number) side by side,
 * and a line at the bottom. Painted again only when something on it changes.
 */
const SLATE = { w: 960, h: 600, rows: 5 };
export class ScoreSlate {
  constructor({ w = 2.3, onSound = () => {} } = {}) {
    this.onSound = onSound;
    this.canvas = canvas(SLATE.w, SLATE.h);
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    const h = (w * SLATE.h) / SLATE.w;
    const wood = new THREE.MeshStandardMaterial({ color: '#5b3a20', roughness: 0.55 });
    this.group = new THREE.Group();
    const back = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, h + 0.16, 0.05), wood); back.position.z = 0.025;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: this.tex, color: new THREE.Color(0.72, 0.72, 0.72) })); face.position.z = 0.056;
    face.userData.dynamic = true;
    const ledge = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 0.03, 0.1), wood); ledge.position.set(0, -h / 2 - 0.09, 0.07);
    this.group.add(back, face, ledge);
    this.key = null;
    this.set({ title: '', lists: [] });
    if (document.fonts && document.fonts.load) document.fonts.load(`60px ${CHALK_FONT}`).then(() => { const d = this.data; this.key = null; this.set(d, true); }).catch(() => {});
  }

  /** lists: [{ head, unit, rows: [[name, number], …] }], best first. */
  set(data, quiet = false) {
    const key = JSON.stringify(data);
    if (key === this.key) return;
    const first = this.key === null;
    this.key = key;
    this.data = data;
    const g = this.canvas.getContext('2d');
    const P = Chalkboard.prototype; // its chalk handwriting
    const { w, h } = SLATE;
    const layer = canvas(w, h);
    const c = layer.getContext('2d');
    P.text.call(P, c, data.title, 44, 84, 66, { max: w - 88, seed: data.title });
    P.squiggle.call(P, c, 44, 104, Math.min(w - 90, P.measure.call(P, c, data.title, 66)), data.title);
    const many = data.lists.length;
    data.lists.forEach((l, i) => {
      const x0 = 44 + (i * (w - 60)) / many, x1 = x0 + (w - 60) / many - 36;
      P.text.call(P, c, l.head, x0, 168, 42, { alpha: 0.85, seed: l.head });
      P.text.call(P, c, l.unit, x1, 168, 36, { align: 'right', alpha: 0.7, seed: l.unit });
      P.line.call(P, c, x0, 184, x1, 186, l.head, 0.5);
      if (!l.rows.length) P.text.call(P, c, 'Nobody yet', (x0 + x1) / 2, 320, 46, { align: 'center', alpha: 0.55, seed: 'none' });
      l.rows.slice(0, SLATE.rows).forEach(([name, n], k) => {
        const y = 244 + k * 62;
        P.text.call(P, c, name, x0, y, 50, { max: (x1 - x0) * 0.68, seed: name });
        P.text.call(P, c, typeof n === 'string' ? n : String(n), x1, y, 52, { align: 'right', seed: `${name}${n}`, color: String(n).startsWith(MINUS) ? '#ffe0dc' : String(n).startsWith('+') ? '#e9ffd9' : undefined });
      });
    });
    if (data.foot) P.text.call(P, c, data.foot, w / 2, h - 28, 42, { align: 'center', color: '#ffe27a', max: w - 88, seed: data.foot });
    const rnd = seeded('grain');
    c.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 9000; i++) { c.fillStyle = `rgba(0,0,0,${0.25 + rnd() * 0.6})`; c.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 1.6, 1 + rnd() * 1.4); }
    const s = seeded('slate');
    g.fillStyle = '#26302c'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { g.fillStyle = s() > 0.5 ? 'rgba(255,255,255,.03)' : 'rgba(0,0,0,.06)'; g.fillRect(s() * w, s() * h, 2 + s() * 3, 2 + s() * 3); }
    g.drawImage(layer, 0, 0);
    this.tex.needsUpdate = true;
    if (!first && !quiet) this.onSound('chalk');
  }
}

/** The same scoreboard as an HTML table (the 📋 Scoreboard popup). */
export function scoreTableHtml(rows, { me, esc }) {
  if (!rows || !rows.length) return '<p class="muted">No hands yet. Sit down at the poker table to get on the board.</p>';
  const leader = rows[0].profit > 0 ? rows[0].id : null;
  const loser = rows[rows.length - 1].profit < 0 ? rows[rows.length - 1].id : null;
  return `<table class="score-table">
    <thead><tr><th></th><th>Player</th><th class="num">Profit</th><th class="num">Rebuys</th><th class="num">Total Loss</th></tr></thead>
    <tbody>${rows.map((r, i) => `<tr class="${r.seated ? '' : 'left'} ${r.id === me ? 'me' : ''}">
      <td class="rank">${r.id === leader ? '👑' : r.id === loser ? '💀' : i + 1}</td>
      <td>${esc(r.name)}${r.id === me ? ' <span class="muted">(you)</span>' : ''}${r.seated ? '' : ' <span class="muted small">left</span>'}</td>
      <td class="num ${r.profit > 0 ? 'pos' : r.profit < 0 ? 'neg' : ''}">${fmtProfit(r.profit)}</td>
      <td class="num">${r.rebuys}</td>
      <td class="num">${r.lost}</td></tr>`).join('')}</tbody></table>`;
}
