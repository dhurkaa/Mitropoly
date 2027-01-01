import * as THREE from 'three';
import * as sfx from './sfx.js';
import { access } from './a11y.js';
import { newYearIn } from './sky.js';

/**
 * How people are: tipsy after a few glasses, asleep after three minutes without touching anything,
 * with a price on their head. It only changes how somebody looks and, when you are the tipsy one
 * and walking about, how your view sways. Aiming, cards, tables and timers never ask.
 */
const SLEEPY_MS = 3 * 60 * 1000;
const TIPSY_KEY = 'mitropoly.tipsy';
export const tipsyOn = () => localStorage.getItem(TIPSY_KEY) !== 'off';
export const setTipsy = (on) => localStorage.setItem(TIPSY_KEY, on ? 'on' : 'off');

function label(w, h, paint) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const sprite = (map, sx, sy) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false })); s.scale.set(sx, sy, 1); s.userData.dynamic = true; return s; };

export class Mood {
  constructor(world) {
    this.world = world;
    this.zs = new Map();
    this.tags = new Map();
    this.at = new THREE.Vector3();
    this.idle = false;
    const stir = () => { world.lastInput = performance.now(); if (this.idle) this.check(); };
    ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart', 'pointerdown'].forEach((n) => window.addEventListener(n, stir, { passive: true }));
    setInterval(() => this.check(), 5000);
  }

  /** Awake or not? Talking counts. */
  check() {
    const w = this.world;
    const me = w.mine();
    if (!me) return;
    if (me.avatar.speaking) w.lastInput = performance.now();
    const idle = performance.now() - w.lastInput > SLEEPY_MS;
    if (idle === this.idle) return;
    this.idle = idle;
    if (this.onIdle) this.onIdle(idle);
  }

  /** The players as the server tells it. */
  sync(players) {
    const now = performance.now();
    players.forEach((p) => {
      const e = this.world.players.get(p.id);
      if (!e) return;
      e.tipsyUntil = p.tipsy ? now + p.tipsy : 0;
      if (Boolean(e.asleep) !== Boolean(p.asleep)) {
        e.asleep = Boolean(p.asleep);
        e.avatar.dozing = e.asleep;
        if (!e.asleep) { e.avatar.play('startled', 0.7); sfx.play('gasp', { at: e.avatar.group.position, ref: 1 }); }
      }
      this.bounty(p.id, p.bounty || 0);
    });
  }

  /** 0 sober … 1. */
  tipsy(id) {
    const e = this.world.players.get(id);
    const left = e && e.tipsyUntil ? e.tipsyUntil - performance.now() : 0;
    return left > 0 ? Math.min(1, 0.45 + left / 600000) : 0;
  }
  /** Your own view: only on your feet, and never at the darts line. */
  sway() {
    const w = this.world;
    if (w.mySeat() || w.stance || w.free || access.calm || !tipsyOn()) return 0;
    return this.tipsy(w.localId);
  }

  bounty(id, n) {
    const t = this.tags.get(id);
    if (t && t.n === n) return;
    if (t) { this.world.scene.remove(t.s); t.s.material.map.dispose(); t.s.material.dispose(); this.tags.delete(id); }
    if (!n) return;
    const s = sprite(label(512, 128, (g) => {
      g.fillStyle = '#e9b93c'; g.beginPath(); g.roundRect(26, 14, 460, 100, 18); g.fill();
      g.strokeStyle = '#5b3a08'; g.lineWidth = 6; g.beginPath(); g.roundRect(36, 24, 440, 80, 12); g.stroke();
      g.fillStyle = '#3a2405'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 50px Georgia, serif'; g.fillText(`WANTED 💰 ${n.toLocaleString('en-US')}`, 256, 67, 420);
    }), 0.82, 0.205);
    this.world.scene.add(s);
    this.tags.set(id, { s, n });
  }

  zzz(id, e, now) {
    let z = this.zs.get(id);
    if (!e.asleep) { if (z) { z.list.forEach((s) => { this.world.scene.remove(s); s.material.dispose(); }); this.zs.delete(id); } return; }
    if (!z) {
      this.z = this.z || label(64, 64, (g) => { g.font = '800 54px Fredoka, "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 8; g.strokeStyle = '#1b2340'; g.strokeText('Z', 32, 34); g.fillStyle = '#cfe0ff'; g.fillText('Z', 32, 34); });
      z = { list: [0, 1, 2].map(() => { const s = sprite(this.z, 0.1, 0.1); this.world.scene.add(s); return s; }), snore: now + 1500 };
      this.zs.set(id, z);
    }
    const shown = e.avatar.group.visible && e.avatar.j.neck.visible;
    e.avatar.headWorld(this.at);
    z.list.forEach((s, i) => {
      const k = ((now / 2600 + i / 3) % 1);
      s.visible = shown;
      s.position.set(this.at.x + 0.14 + Math.sin(k * 6 + i) * 0.05, this.at.y + 0.16 + k * 0.5, this.at.z);
      s.scale.setScalar(0.06 + k * 0.1); s.material.opacity = Math.min(1, k * 5, (1 - k) * 2.5);
    });
    if (now > z.snore) { z.snore = now + 3900; sfx.play('snore', { at: this.at.clone(), ref: 0.8 }); }
  }

  update(now) {
    const w = this.world;
    w.players.forEach((e, id) => {
      this.zzz(id, e, now);
      const k = this.tipsy(id);
      e.avatar.sway = k;
      if (k) {
        if (!e.hicAt) e.hicAt = now + 4000 + Math.random() * 9000;
        if (now > e.hicAt) {
          e.hicAt = now + 11000 + Math.random() * 16000;
          if (!e.avatar.action && !e.asleep) { e.avatar.play('hiccup', 0.45); sfx.play('hiccup', { at: e.avatar.headWorld(new THREE.Vector3()), ref: 1 }); if (id === w.localId) this.hic = now; }
        }
      } else e.hicAt = 0;
      const t = this.tags.get(id);
      if (t) {
        t.s.visible = e.avatar.group.visible && e.avatar.j.neck.visible && !w.free;
        if (t.s.visible) { e.avatar.headWorld(this.at); t.s.position.set(this.at.x, this.at.y + 0.86 + Math.sin(now / 600) * 0.015, this.at.z); }
      }
    });
    [this.zs, this.tags].forEach((m) => m.forEach((v, id) => { if (w.players.has(id)) return; (v.list || [v.s]).forEach((s) => { w.scene.remove(s); s.material.dispose(); }); m.delete(id); }));
  }
}

/** New Year in Kosovo: the last ten seconds, then everybody cheers. Fireworks: sky.js. */
export function newYear(app) {
  let last = null;
  setInterval(() => {
    const n = newYearIn();
    const w = app.world;
    if (n === last || !w || !app.room || !app.progress) { last = n; return; }
    const was = last; last = n;
    if (n === null) return;
    if (n > 0 && n <= 10) { app.progress.banner(String(n), 'to the new year', 950); sfx.play('peg'); }
    if (n <= 0 && was !== null && was > 0) { app.progress.banner('🎆 Happy New Year!', 'Gëzuar Vitin e Ri!', 8000); sfx.play('fanfare'); w.players.forEach((e) => e.avatar.play('cheer', 4)); }
  }, 250);
}
