import * as THREE from 'three';
import P from '/shared/poolPhysics.js';
import { isMobile, prefs, haptic } from './device.js';
import { colorOf } from './poolTable.js';
import * as sfx from './sfx.js';

const $ = (s, r = document) => r.querySelector(s);
const PULL_PX = 230;     // how far the mouse comes back for a full stroke
const FULL_SPEED = 2.6;  // px/ms forward: a full-power stroke
const FOLLOW_KEY = 'mitropoly.poolFollow';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * Hands on the pool cue.
 *   mouse  move: aim (A/D: a hair) · hold left, pull back, push forward: strike · right: from above
 *          (with the power bar setting: hold left, let go at the strength you want)
 *          Space + mouse, or drag on the picture of the cue ball: where the tip hits
 *   touch  drag: aim · the wheel: a hair · the slider: pull down, let go
 * Everything ends in shoot(); the server checks it.
 */
export class PoolControls {
  constructor(app, { act, toast }) {
    Object.assign(this, { app, act, toast });
    this.el = $('#pool-ui');
    this.el.innerHTML = `
      <div class="pl-spin" title="Where the cue hits: drag the dot"><div class="pl-ball"><i></i></div><small>Spin</small></div>
      <label class="pl-lift"><span>Cue up</span><input type="range" min="0" max="100" value="0" aria-label="How steep the cue is"></label>
      <div class="pl-power"><i></i><b></b></div>
      <div class="pl-fine" aria-label="Fine aim"><i></i></div>
      <div class="pl-slide" aria-label="Pull down and let go to shoot"><i></i><span>⬇</span></div>`;
    this.dot = $('.pl-ball i', this.el);
    this.pull = null;
    this.keysAt = 0;
    this.lastSend = 0;
    const c = app.world.canvas;
    const on = () => this.active() && !isMobile();
    c.addEventListener('mousedown', (e) => { if (on()) this.mouseDown(e); });
    window.addEventListener('mouseup', (e) => { if (e.button === 0) this.mouseUp(); });
    window.addEventListener('mousemove', (e) => { if (on()) this.mouseMove(e); });
    this.spinBall();
    this.touchBits();
    $('.pl-lift input', this.el).addEventListener('input', (e) => { this.t.mine.lift = Number(e.target.value) / 100; });
  }

  get w() { return this.app.world; }
  get t() { return this.app.world.club.tables.pool; }
  active() { const s = this.w && this.w.mySeat(); return Boolean(s && s.table === 'pool'); }
  get follow() { return localStorage.getItem(FOLLOW_KEY) !== 'off'; }
  setFollow(on) { localStorage.setItem(FOLLOW_KEY, on ? 'on' : 'off'); }
  get above() { return Boolean(this.w.tableView); }
  toggleAbove(on = !this.above) { this.w.tableView = on; if (on) this.w.unlock(); }

  /** A turn begins, or the cue ball was put down: the view that fits. */
  turned() {
    const t = this.t;
    if (!this.active() || !t.g) return;
    const placing = t.placing();
    const key = `${t.turnKey}|${placing}`;
    if (key === this.viewKey) return;
    this.viewKey = key;
    this.cancel();
    if (!t.myShot()) return;
    this.setSpin(0, 0);
    $('.pl-lift input', this.el).value = 0;
    this.w.me.pitch = -0.3;
    this.toggleAbove(placing); // the cue ball is put down from above
  }

  // ---------------- mouse ----------------
  mouseDown(e) {
    const t = this.t;
    if (e.button === 2) { if (this.pull) this.cancel(); else this.toggleAbove(); this.w.dragging = false; return; }
    if (e.button !== 0) return;
    if (this.above) {
      const p = this.cloth(e);
      if (t.placing()) { if (p) t.hover(p.x, p.z); this.putDown(); return; }
      if (p && this.callAt(p)) return;
    } else if (!this.w.locked() && !this.w.inputBlocked) {
      this.w.canvas.requestPointerLock();
      if (!t.myShot()) return;
      if (!this.lockedOnce) { this.lockedOnce = true; return; } // the first click only takes the mouse
    }
    if (t.myShot()) this.draw();
  }
  mouseMove(e) {
    const t = this.t;
    if (!t.myShot() || this.w.inputBlocked || this.w.dragging) return;
    if (this.pull) { this.stroke(e.movementX, e.movementY, e.timeStamp || performance.now()); return; }
    if (this.w.keys.has('Space') && !this.above) { this.setSpin(t.mine.side + e.movementX / 130, t.mine.top - e.movementY / 130); return; }
    if (this.above) {
      if (e.target !== this.w.canvas) return;
      const p = this.cloth(e);
      if (!p) return;
      if (t.placing()) { t.hover(p.x, p.z); return; }
      if (Math.hypot(p.x - t.mine.x, p.z - t.mine.z) > 0.05) t.mine.yaw = Math.atan2(-(p.x - t.mine.x), -(p.z - t.mine.z));
      return;
    }
    if (!this.w.locked() && e.target !== this.w.canvas) return;
    t.mine.yaw -= e.movementX * 0.0011;
    if (!this.w.locked()) this.w.me.pitch = clamp(this.w.me.pitch - e.movementY * 0.002, -1.25, -0.1); // locked: world.js turns the head
  }
  mouseUp() {
    if (!this.pull) return;
    if (prefs.poolBar) { const p = this.pull.power; this.pull = null; this.shoot(Math.max(0.04, p)); return; }
    this.cancel(); // let go without a push: nothing happens
  }
  draw() { this.pull = { back: 0, far: 0, power: 0, t0: performance.now(), trail: [] }; }
  cancel() { this.pull = null; if (this.w && this.w.club) this.t.mine.pull = 0; }

  /** The mouse while the button is down: back is down the screen, forward is up. */
  stroke(dx, dy, now) {
    const p = this.pull;
    if (prefs.poolBar) return;
    if (dy < 0 && p.far > 24) p.trail.push({ t: now, d: -dy });
    else if (dy > 0) p.trail = [];
    p.back = clamp(p.back + dy, 0, PULL_PX);
    p.far = Math.max(p.far, p.back);
    this.t.mine.pull = p.back / PULL_PX;
    if (p.trail.length && p.back <= p.far * 0.35) {
      const ms = Math.max(12, now - p.trail[0].t);
      const speed = p.trail.reduce((a, k) => a + k.d, 0) / ms;
      // How fast you push decides; a short backswing can't become a hard shot.
      const power = clamp(speed / FULL_SPEED, 0.05, 1) * (0.25 + 0.75 * (p.far / PULL_PX));
      this.pull = null;
      this.shoot(power);
    }
  }

  cloth(e) {
    const r = this.w.canvas.getBoundingClientRect();
    const v = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const ray = this.ray || (this.ray = new THREE.Raycaster());
    ray.setFromCamera(v, this.w.camera);
    return this.t.clothPoint(ray.ray);
  }

  // ---------------- what you can do ----------------
  putDown() {
    const t = this.t;
    if (!t.placing()) return;
    if (!t.mine.legal) { this.toast(t.g.inHand === 'kitchen' ? '🎱 Behind the line, and not on another ball.' : '🎱 Not there: another ball is in the way.', 'err'); return; }
    const c = t.cueBall();
    c.x = t.mine.x; c.z = t.mine.z;
    t.placed = true;
    this.act('place', { x: c.x, z: c.z });
    sfx.play('poolClick', { strength: 0.2 });
    haptic('tap');
    t.mine.yaw = t.firstAim(t.g);
    this.turned();
  }
  /** Pick the cue ball up again (ball in hand, before you shoot). */
  lift() { const t = this.t; if (t.myShot() && t.g.inHand && t.placed) { t.placed = false; this.turned(); this.app.clubHud.render(); } }

  callAt(p) {
    const t = this.t;
    if (!t.myShot() || !t.g.onEight) return false;
    const k = t.pocketNear(p.x, p.z);
    if (k < 0) return false;
    this.act('call', { pocket: k });
    return true;
  }
  callLikely() { const t = this.t; if (t.myShot() && t.g.onEight) this.act('call', { pocket: t.likelyPocket() }); }

  shoot(power) {
    const t = this.t;
    if (!t.myShot()) return;
    if (t.placing()) { this.toast('🎱 Put the cue ball down first.', 'err'); this.cancel(); return; }
    if (t.g.onEight && t.g.called === null) { this.toast(isMobile() ? '🎱 Call the pocket for the 8 first: tap it from above.' : '🎱 Call the pocket for the 8 first (<kbd>E</kbd>, or click it from above).', 'err'); this.cancel(); return; }
    const m = t.mine;
    const shot = { ax: -Math.sin(m.yaw), az: -Math.cos(m.yaw), power: clamp(power, 0.02, 1), side: m.side, top: m.top, lift: t.view.liftOn ? m.lift : 0 };
    haptic('tap');
    t.fire(shot);
    m.pull = 0;
    this.act('shoot', shot, (r) => { if (!r.ok) t.undo(); });
  }

  /** Keys at the table. True: used. */
  key(code) {
    const t = this.t;
    if (code === 'KeyE' && t.placing()) { this.putDown(); return true; }
    if (code === 'KeyE' && t.myShot() && t.g.onEight) { this.callLikely(); return true; }
    if (code === 'KeyR' && t.myShot() && t.g.inHand) { this.lift(); return true; }
    if (code === 'KeyC' && !this.app.room.players.find((p) => p.id === this.app.session.clientId)?.smoke) { this.chalk(); return true; }
    return false;
  }
  chalk() { const t = this.t; const k = t.mySeat(); const b = t.bodies[k]; t.sound('poolChalk', b.x - t.center.x, b.z - t.center.z); this.w.mine().avatar.play('shrug', 0.9); }

  // ---------------- spin ----------------
  setSpin(side, top) {
    const d = Math.hypot(side, top);
    if (d > 1) { side /= d; top /= d; }
    if (Math.abs(side) < 0.02) side = 0;
    if (Math.abs(top) < 0.02) top = 0;
    this.t.mine.side = side; this.t.mine.top = top;
    this.dot.style.transform = `translate(calc(-50% + ${side * 0.3 * this.ballPx()}px), calc(-50% + ${-top * 0.3 * this.ballPx()}px))`;
  }
  ballPx() { return this.dot.parentElement.clientWidth || 74; }
  spinBall() {
    const b = this.dot.parentElement;
    const at = (e) => { const r = b.getBoundingClientRect(); this.setSpin(((e.clientX - r.left) / r.width - 0.5) / 0.3, -((e.clientY - r.top) / r.height - 0.5) / 0.3); };
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); this.spinning = true; at(e); });
    b.addEventListener('pointermove', (e) => { if (this.spinning) at(e); });
    ['pointerup', 'pointercancel'].forEach((n) => b.addEventListener(n, () => { this.spinning = false; }));
    b.addEventListener('dblclick', () => this.setSpin(0, 0));
  }

  // ---------------- touch ----------------
  touchBits() {
    const fine = $('.pl-fine', this.el), slide = $('.pl-slide', this.el), knob = $('.pl-slide i', this.el);
    let fx = null, sy = null;
    fine.addEventListener('pointerdown', (e) => { e.preventDefault(); fine.setPointerCapture(e.pointerId); fx = e.clientY; });
    fine.addEventListener('pointermove', (e) => { if (fx === null) return; this.t.mine.yaw += (e.clientY - fx) * 0.00055; fx = e.clientY; fine.style.backgroundPositionY = `${e.clientY}px`; });
    const pull = (y) => { const h = slide.clientHeight - knob.clientHeight; const k = clamp((y - sy) / h, 0, 1); knob.style.transform = `translateY(${k * h}px)`; this.t.mine.pull = k; return k; };
    slide.addEventListener('pointerdown', (e) => { e.preventDefault(); if (!this.t.myShot()) return; slide.setPointerCapture(e.pointerId); sy = e.clientY; this.slid = 0; });
    slide.addEventListener('pointermove', (e) => { if (sy !== null) this.slid = pull(e.clientY); });
    const end = (ok) => {
      if (sy === null) return;
      sy = null;
      const k = this.slid;
      knob.style.transform = '';
      if (ok && k > 0.06) this.shoot(k); else this.t.mine.pull = 0;
    };
    slide.addEventListener('pointerup', () => end(true));
    slide.addEventListener('pointercancel', () => end(false));
    ['pointerup', 'pointercancel'].forEach((n) => fine.addEventListener(n, () => { fx = null; }));
  }
  /** A finger on the 3D view (touch.js). true: used. */
  touchDrag(x, y, dx, dy) {
    const t = this.t;
    if (!t.myShot()) return false;
    if (this.above) {
      const p = this.cloth({ clientX: x, clientY: y });
      if (!p) return true;
      if (t.placing()) { t.hover(p.x, p.z); return true; }
      if (Math.hypot(p.x - t.mine.x, p.z - t.mine.z) > 0.06) t.mine.yaw = Math.atan2(-(p.x - t.mine.x), -(p.z - t.mine.z));
      return true;
    }
    t.mine.yaw -= dx * 0.0026 * prefs.look;
    this.w.me.pitch = clamp(this.w.me.pitch - dy * 0.003, -1.2, -0.1);
    return true;
  }
  touchTap(x, y) {
    if (!this.above) return false;
    const p = this.cloth({ clientX: x, clientY: y });
    if (!p) return false;
    if (this.t.placing()) { this.t.hover(p.x, p.z); return true; }
    return this.callAt(p);
  }

  // ---------------- every frame ----------------
  update(now, dt) {
    const on = this.active();
    this.el.classList.toggle('hidden', !on);
    if (!on) { this.viewKey = null; return; }
    const t = this.t;
    t.overhead = this.above;
    t.barOnTop = isMobile() && window.innerWidth > window.innerHeight && window.innerHeight <= 600; // mobile.css puts the bar there
    t.lamp.visible = !this.above;
    this.turned();
    const mine = t.myShot() && !t.placing();
    if (mine !== this.wasMine) { this.wasMine = mine; this.el.classList.toggle('aim', mine); if (!mine) this.pull = null; }
    this.el.classList.toggle('lift', Boolean(mine && t.view.liftOn));
    if (mine) {
      const k = this.w.keys;
      const fine = (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) - (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0);
      if (fine) { this.held = Math.min(1.2, (this.held || 0) + dt); t.mine.yaw += fine * dt * (0.012 + this.held * this.held * 0.16); } else this.held = 0;
      if (this.pull && prefs.poolBar) { // the bar runs up and down until you let go
        const u = ((now - this.pull.t0) / 1300) % 2;
        this.pull.power = u < 1 ? u : 2 - u;
        t.mine.pull = this.pull.power;
      }
      if (!this.above) this.w.me.yaw = t.mine.yaw;
    }
    const bar = $('.pl-power', this.el);
    const pull = mine ? t.mine.pull : 0;
    bar.classList.toggle('on', pull > 0.01);
    bar.firstElementChild.style.height = `${pull * 100}%`;
    bar.lastElementChild.textContent = `${Math.round(pull * 100)}%`;
    // The others see your cue move.
    if (t.myShot() && now - this.lastSend > 90) {
      this.lastSend = now;
      const m = t.mine;
      const d = { a: +m.yaw.toFixed(4), pull: +m.pull.toFixed(2), x: +m.x.toFixed(3), z: +m.z.toFixed(3), lift: +m.lift.toFixed(2) };
      const s = JSON.stringify(d);
      if (s !== this.sent || now - this.sentAt > 1500) { this.sent = s; this.sentAt = now; this.app.socket.emit('poolAim', d); }
    }
  }
}

// ---------------- the bar at the bottom ----------------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Number(n || 0).toLocaleString('en-US');
const WORD = { solid: 'solids', stripe: 'stripes' };
/** A little ball with its number. */
export const ballHtml = (n, gone = false) => `<i class="pb ${n > 8 ? 'st' : ''} ${gone ? 'gone' : ''}" style="--c:${colorOf(n)}">${n}</i>`;
const groupBalls = (g) => (g === 'solid' ? [1, 2, 3, 4, 5, 6, 7] : [9, 10, 11, 12, 13, 14, 15]);

/** Both sides: names, wins, and their balls (the ones that are down are pale). */
export function poolScore(g) {
  return g.teams.map((t, i) => `<div class="ps-team ${g.team === i && g.turn >= 0 ? 'on' : ''}"><b>${t.players.map((p) => esc(p.name)).join(' & ')}</b>${g.raceTo > 1 ? `<span class="ps-wins">${t.wins}</span>` : ''}<span class="ps-balls">${t.group ? groupBalls(t.group).map((n) => ballHtml(n, g.down.includes(n))).join('') + ballHtml(8, g.down.includes(8)) : '<small class="muted">table open</small>'}</span></div>`).join('');
}

export function poolBar(hud, v) {
  const n = v.seats.filter(Boolean).length;
  const g = v.game;
  const t = hud.tables.pool;
  const seat = v.seats.findIndex((s) => s && s.id === hud.me);
  const M = isMobile();
  const K = (k) => (M ? '' : ` <kbd>${k}</kbd>`);
  const rules = '<button class="btn icon" data-c="rules" title="Rules" aria-label="Rules">📜</button>';
  const at = (k) => { const s = v.seats[k]; return s ? esc(s.name) : '…'; };
  const follow = hud.app.pool && seat !== (g && g.turn) ? `<button class="btn icon ${hud.app.pool.follow ? 'on' : ''}" data-c="follow" title="Camera follows the ball" aria-label="Camera follows the ball">🎥</button>` : '';
  if (!g || v.phase === 'idle' || v.phase === 'over') {
    const w = g && v.phase === 'over' ? g.teams[g.winner] : null;
    return {
      status: w ? `🏆 <b class="gold">${w.players.map((p) => esc(p.name)).join(' & ')}</b> won the match!` : `${v.fee ? `Everybody puts in <b>${fmt(v.fee)} Maka</b>. ` : ''}${n < 2 ? 'Practise, or wait for somebody to play against.' : 'Rack them up.'}`,
      main: `<button class="btn big ${n >= 2 ? 'primary' : ''}" data-c="start:1v1" ${n < 2 ? 'disabled' : ''}>🎱 1 against 1</button><button class="btn big" data-c="start:2v2" ${n < 4 ? 'disabled' : ''}>👥 2 against 2</button><button class="btn big" data-c="start:practice">🎯 Practice</button>${rules}`,
    };
  }
  const score = g.mode === 'practice' ? '' : `<div class="ps">${poolScore(g)}</div>`;
  if (g.mode === 'practice') {
    const mine = g.turn === seat;
    return {
      status: mine ? (t.placing() ? '🎯 Practice. <b>Put the cue ball where you like.</b>' : '🎯 Practice: any ball, no rules.') : `🎯 ${at(g.turn)} is practising.`,
      main: `${mine ? (t.placing() ? `<button class="btn big primary" data-c="putDown">Put it down${K('E')}</button>` : `<button class="btn" data-c="liftBall">✋ Move the cue ball${K('R')}</button>`) : '<button class="btn" data-c="take">Take the cue</button>'}<button class="btn" data-c="rerack">🔺 Rack again</button><button class="btn ghost" data-c="stop">Stop</button>${follow}${rules}`,
    };
  }
  if (v.phase === 'between') return { status: `Frame ${g.frame} is over. Next one in a moment.`, main: '', extra: score };
  if (v.phase === 'choose') {
    return g.turn === seat
      ? { status: 'That was not a legal break. <b>What now?</b>', main: '<button class="btn big primary" data-c="choose:rerack">🔺 Rack again, I break</button><button class="btn big" data-c="choose:play">Play on from here</button>', extra: score }
      : { status: `Not a legal break. ${at(g.turn)} decides…`, extra: score };
  }
  if (g.turn !== seat) return { status: `${g.lag ? 'Lag for the break: ' : g.isBreak ? 'Break: ' : ''}<b>${at(g.turn)}</b> ${g.inHand && !g.isBreak ? 'has the ball in hand.' : 'is at the table.'}`, main: follow, extra: score };
  const team = g.teams[g.team];
  const what = g.lag ? 'To the far rail and back: the closest to this end breaks.' : g.isBreak ? 'Your break.' : g.onEight ? (g.called === null ? 'Only the 8 is left. <b>Call its pocket.</b>' : 'The 8, in the pocket with the arrow.') : team.group ? `Your turn: <b>${WORD[team.group]}</b>.` : 'Your turn. The table is open.';
  if (t.placing()) return { status: `✋ Ball in hand${g.inHand === 'kitchen' ? ', behind the line' : ''}. ${M ? 'Drag it where you want it.' : 'Move the mouse, click to put it down.'}`, main: `<button class="btn big primary" data-c="putDown">Put it down${K('E')}</button>`, extra: score };
  const tools = [
    g.onEight ? `<button class="btn ${g.called === null ? 'primary' : ''}" data-c="callNow">🎯 Call this pocket${K('E')}</button>` : '',
    g.inHand ? `<button class="btn" data-c="liftBall">✋ Move the cue ball${K('R')}</button>` : '',
    `<button class="btn icon" data-c="above" title="From above" aria-label="From above">🔭</button>`, rules,
  ].join('');
  const how = M ? 'Drag to aim, pull the slider down and let go.' : prefs.poolBar ? 'Hold the left button, let go at the strength you want.' : 'Hold the left button, pull back, push forward.';
  return { status: `${what} <span class="muted">${how}</span>`, main: tools, extra: score };
}
