import NAMES from '/shared/names.js';
import * as THREE from 'three';
import { Box, Rounded, Cyl } from './geo.js';
import { colorOf } from './poolTable.js';
import * as sfx from './sfx.js';
import { castName } from './posters.js';

/**
 * Two televisions above the bar: the dartboard on the left one, the pool table on the right, live
 * from the tables themselves, with the odds and who has bet. And the card that offers a bet to
 * whoever is watching (server/sidebets.js).
 */
const W = 640, H = 360;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const odds = (o) => (o[0] === o[1] ? 'evens' : o.join('/'));
const SEG = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const ADS = [
  ['THE WHEEL BY THE BAR', 'One free spin, every day'], ['HAPPY HOUR', 'The bell rings, XP counts double'], ['SMILE!', 'Press P for photo mode'],
  ['THE CAT SAYS', 'Pet me.'], ['NOT RESPONSIBLE', () => `for Maka lost to ${castName('wanted')}`], ['TONIGHT’S SPECIAL', 'Rakia. Like every night.'],
];

class Tv {
  constructor(scene, x, kind) {
    this.kind = kind;
    const c = this.canvas = document.createElement('canvas'); c.width = W; c.height = H;
    this.g = c.getContext('2d');
    this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    const g = this.group = new THREE.Group(); g.position.set(x, 3.42, -10.78); g.rotation.x = 0.16;
    const black = new THREE.MeshStandardMaterial({ color: '#0c0d10', roughness: 0.3, metalness: 0.4 });
    const shell = new THREE.Mesh(Rounded(1.72, 1.0, 0.07, 2, 0.02), black);
    const arm = new THREE.Mesh(Box(0.3, 0.2, 0.16), black); arm.position.z = -0.1;
    const screen = this.screen = new THREE.Mesh(new THREE.PlaneGeometry(1.64, 0.9225), new THREE.MeshBasicMaterial({ map: this.tex })); screen.position.z = 0.037;
    const led = new THREE.Mesh(Cyl(0.006, 0.006, 0.01, 8), new THREE.MeshBasicMaterial({ color: '#ff3b30' })); led.rotation.x = Math.PI / 2; led.position.set(0.8, -0.478, 0.036);
    g.add(shell, arm, screen, led);
    g.userData.dynamic = true;
    scene.add(g);
  }

  bar(title, live) {
    const g = this.g;
    g.fillStyle = '#10131c'; g.fillRect(0, 0, W, 44);
    g.textAlign = 'left'; g.textBaseline = 'middle'; g.font = '800 22px Fredoka, "Segoe UI", sans-serif'; g.fillStyle = '#fff'; g.fillText(title, 16, 23, 430);
    if (live) { g.fillStyle = '#e53935'; g.beginPath(); g.roundRect(W - 84, 10, 68, 25, 6); g.fill(); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '800 16px "Segoe UI", sans-serif'; g.fillText('LIVE', W - 50, 23); }
  }
  /** Who has bet, along the bottom. */
  book(b) {
    const g = this.g;
    g.fillStyle = '#0a2a1c'; g.fillRect(0, H - 46, W, 46);
    g.textBaseline = 'middle'; g.textAlign = 'left'; g.font = '700 19px "Segoe UI", sans-serif';
    if (!b) { g.fillStyle = '#9fb3a8'; g.fillText(`${NAMES.game} SPORTS`, 16, H - 22); return; }
    const on = (i) => b.bets.filter((x) => x.side === i).reduce((n, x) => n + x.stake, 0);
    g.fillStyle = '#f0c873'; g.fillText(`${b.open ? 'BETS OPEN' : 'BETS CLOSED'}  ·  ${b.sides.map((s, i) => `${s.name} ${odds(s.odds)}${on(i) ? ` (${on(i)} Maka)` : ''}`).join('   ')}`, 16, H - 22, W - 32);
  }

  idle(t) {
    const g = this.g; const [a, b] = ADS[Math.floor(t / 9 + (this.kind === 'pool' ? 3 : 0)) % ADS.length];
    const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#1b1030'); bg.addColorStop(1, '#4a1230'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffd36b'; g.font = '800 46px Fredoka, "Segoe UI", sans-serif'; g.fillText(a, W / 2, 150, W - 50);
    g.fillStyle = '#fff'; g.font = '600 28px "Segoe UI", sans-serif'; g.fillText(typeof b === 'function' ? b() : b, W / 2, 210, W - 50);
    g.fillStyle = '#ff5f8f'; g.font = '800 20px Fredoka, "Segoe UI", sans-serif'; g.fillText(`${NAMES.game} TV`, W / 2, 318);
  }

  darts(game, b) {
    const g = this.g;
    g.fillStyle = '#151a26'; g.fillRect(0, 0, W, H);
    this.bar(`Darts · ${game.title || game.mode}`, game.state === 'playing');
    // The board, and this visit's darts where they really are (metres from the middle; 0.225 is the edge).
    const cx = 148, cy = 179, R = 124, k = R / 0.225;
    g.fillStyle = '#0b0b0c'; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
    SEG.forEach((n, i) => {
      const a0 = ((i - 0.5) / 20) * Math.PI * 2 - Math.PI / 2, a1 = a0 + Math.PI / 10;
      [[0.17, i % 2 ? '#e9dfc6' : '#17181b'], [0.17, i % 2 ? '#1f7a46' : '#c2302e', 0.162], [0.107, i % 2 ? '#1f7a46' : '#c2302e', 0.099]].forEach(([r1, c, r0 = 0]) => { g.fillStyle = c; g.beginPath(); g.arc(cx, cy, r1 * k, a0, a1); g.arc(cx, cy, r0 * k, a1, a0, true); g.fill(); });
      const am = (i / 20) * Math.PI * 2; g.fillStyle = '#f2f2ee'; g.font = '700 14px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), cx + Math.sin(am) * 0.197 * k, cy - Math.cos(am) * 0.197 * k);
    });
    g.fillStyle = '#1f7a46'; g.beginPath(); g.arc(cx, cy, 0.016 * k, 0, 7); g.fill(); g.fillStyle = '#c2302e'; g.beginPath(); g.arc(cx, cy, 0.0064 * k + 1, 0, 7); g.fill();
    (game.darts || []).forEach((d) => { if (!Number.isFinite(d.x)) return; const x = cx + THREE.MathUtils.clamp(d.x, -0.25, 0.25) * k, y = cy - THREE.MathUtils.clamp(d.y, -0.25, 0.25) * k; g.fillStyle = '#4fc3ff'; g.strokeStyle = '#06233a'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); g.stroke(); });
    const list = game.players.slice(0, 6);
    const h = Math.min(46, 250 / list.length);
    list.forEach((p, i) => {
      const y = 58 + i * h, on = p.id === game.turn, won = (game.winners || []).includes(p.id) && game.state === 'over';
      g.fillStyle = won ? '#8a6a1c' : on ? '#22406b' : '#1d2332'; g.beginPath(); g.roundRect(292, y, 332, h - 6, 8); g.fill();
      g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.font = '700 21px "Segoe UI", sans-serif'; g.fillText(`${won ? '🏆 ' : on ? '▸ ' : ''}${p.name}`, 304, y + (h - 6) / 2, 200);
      const side = game.sides && game.sides.find((s) => s.members.includes(p.id));
      g.textAlign = 'right'; g.font = '800 25px "Segoe UI", sans-serif'; g.fillText(String(side ? side.points : p.total ?? p.score), 612, y + (h - 6) / 2);
    });
    this.book(b);
  }

  pool(game, balls, b) {
    const g = this.g;
    g.fillStyle = '#151a26'; g.fillRect(0, 0, W, H);
    this.bar(game.mode === 'practice' ? 'Pool · practice' : `Pool · ${game.teams.map((t) => `${t.players.map((p) => p.name).join(' & ')} ${t.wins}`).join(' – ')}`, true);
    const k = 196, cx = W / 2, cy = 178, hw = 1.27 * k, hh = 0.635 * k * 0.95;
    g.fillStyle = '#4b2714'; g.beginPath(); g.roundRect(cx - hw - 14, cy - hh - 14, hw * 2 + 28, hh * 2 + 28, 12); g.fill();
    g.fillStyle = '#12683f'; g.fillRect(cx - hw, cy - hh, hw * 2, hh * 2);
    g.fillStyle = '#050505'; [-1, 0, 1].forEach((x) => [-1, 1].forEach((z) => { g.beginPath(); g.arc(cx + x * hw, cy + z * (hh + (x ? 0 : 4)), 12, 0, 7); g.fill(); }));
    balls.forEach(({ n, x, z }) => {
      const px = cx + x * k, py = cy + z * k * 0.95;
      g.fillStyle = n === 0 || n > 8 ? '#f5f2e6' : colorOf(n); g.beginPath(); g.arc(px, py, 7.5, 0, 7); g.fill();
      if (n > 8) { g.fillStyle = colorOf(n); g.fillRect(px - 7, py - 3.4, 14, 6.8); }
    });
    this.book(b);
  }
}

export class Tvs {
  constructor(world) {
    this.world = world;
    this.list = [new Tv(world.scene, -3.5, 'darts'), new Tv(world.scene, 3.5, 'pool')];
    this.books = {};
    this.list.forEach((tv) => tv.idle(0));
  }
  addTo(byArea) { this.list.forEach((tv) => (byArea.main = byArea.main || []).push(tv.group)); }

  /** What is on: a picture a few times a second while the balls roll, otherwise when something changed. */
  update(now) {
    const w = this.world;
    if (now < (this.next || 0) || !w.venue.visible.has('main') || w.camera.position.z > 8) return;
    this.next = now + (w.lite ? 900 : 200);
    this.list.forEach((tv) => {
      const b = this.books[tv.kind];
      let key, draw;
      if (tv.kind === 'darts') {
        const g = w.dartsState && w.dartsState.game;
        const on = g && g.state !== 'lobby';
        key = on ? JSON.stringify([g.state, g.turn, g.darts, g.players.map((p) => p.score ?? p.total), b]) : `ad${Math.floor(now / 9000)}`;
        draw = () => (on ? tv.darts(g, b) : tv.idle(now / 1000));
      } else {
        const T = w.club.tables.pool; const v = T.view; const g = v && v.game;
        const balls = g ? T.onTable() : [];
        key = g ? JSON.stringify([balls.map((x) => [Math.round(x.x * 200), Math.round(x.z * 200)]), g.teams.map((t) => t.wins), b]) : `ad${Math.floor(now / 9000)}`;
        draw = () => (g ? tv.pool(g, balls, b) : tv.idle(now / 1000));
      }
      if (key === tv.key) return;
      tv.key = key; draw(); tv.tex.needsUpdate = true;
    });
  }
}

/** The card that offers a bet. It goes when the bets close, or when you wave it away. */
export class BetCard {
  constructor(app, { emit, toast }) { Object.assign(this, { app, emit, toast, seen: {}, el: null }); setInterval(() => this.clock(), 250); }

  set(books) {
    this.app.world.tvs.books = books;
    const me = this.app.session.clientId;
    const kind = ['pool', 'darts'].find((k) => books[k] && books[k].open && this.seen[k] !== books[k].id && !books[k].sides.some((s) => s.ids.includes(me)) && !books[k].bets.some((x) => x.by === me));
    const b = kind && books[kind];
    if (!b) { if (this.el && !(books[this.kind] && books[this.kind].open && books[this.kind].id === this.id)) this.close(); return; }
    if (this.el && this.id === b.id) return;
    this.close();
    Object.assign(this, { kind, id: b.id, until: performance.now() + b.left });
    const most = this.app.wallet && Number.isFinite(this.app.wallet.maka) ? this.app.wallet.maka : 0;
    const stakes = [10, 25, 50, 100, 250, 500].filter((n) => n <= b.max && n <= most);
    if (!stakes.length) return;
    const el = this.el = document.createElement('div');
    el.className = 'gift-card bet-card';
    el.innerHTML = `<div>📺 <b>${kind === 'pool' ? 'Pool' : 'Darts'}</b>: who wins? <small></small><button class="x" aria-label="No bet">✕</button></div>
      <div class="bet-stakes" role="group" aria-label="Stake in Maka">${stakes.slice(-4).map((n, i) => `<button class="btn small" data-n="${n}" aria-pressed="${i === 0}">${n}</button>`).join('')}</div>
      <div class="bet-sides">${b.sides.map((s, i) => `<button class="btn primary" data-s="${i}"><span>${esc(s.name)}</span><b>${odds(s.odds)}</b></button>`).join('')}</div>`;
    let stake = stakes.slice(-4)[0];
    el.onclick = (e) => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.classList.contains('x')) { this.seen[kind] = b.id; this.close(); return; }
      if (t.dataset.n) { stake = Number(t.dataset.n); el.querySelectorAll('[data-n]').forEach((x) => x.setAttribute('aria-pressed', x === t)); return; }
      this.emit('sidebet', { kind, side: Number(t.dataset.s), stake }, (r) => {
        if (!r.ok) { this.toast(`⚠️ ${esc(r.error)}`, 'err'); return; }
        const s = b.sides[Number(t.dataset.s)];
        this.seen[kind] = b.id; this.close(); sfx.play('chips');
        this.toast(`📺 ${stake} Maka on ${esc(s.name)} at ${odds(s.odds)}. Watch it on the TVs above the bar.`, 'good');
      });
    };
    document.querySelector('#gift-offers').append(el);
    this.clock();
  }
  clock() { if (!this.el) return; const s = Math.ceil((this.until - performance.now()) / 1000); this.el.querySelector('small').textContent = s > 0 ? `${s} s` : 'closing…'; }
  close() { if (this.el) this.el.remove(); this.el = null; this.id = null; }
}
