import * as THREE from 'three';
import SPOTS from '/shared/roomSpots.js';
import { EMOTES } from './avatar.js';
import { ZONES, zoneAt } from './venueLayout.js';
import * as sfx from './sfx.js';

/**
 * Photo mode: your view comes loose and flies about the room you are in (P, or 📸 in the menu). The
 * games go on meanwhile. A picture can be saved, or pinned to the Wall of Fame in the hallway
 * (server/fame.js), where everybody in the lobby sees it.
 */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SPEED = 2.4;
const REACH = 7;              // never further from yourself than this
const PIN_CHARS = 195 * 1024;
const date = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** How each look changes the picture: css shows it live, px does the same to the finished one. */
const LOOKS = {
  plain: { label: 'Plain', css: 'none' },
  warm: { label: 'Warm', css: 'sepia(.28) saturate(1.25) brightness(1.04)', px: (r, g, b) => [r * 1.1 + 8, g * 1.02 + 3, b * 0.84] },
  cold: { label: 'Cold', css: 'saturate(.8) hue-rotate(-8deg) brightness(1.03)', px: (r, g, b) => [r * 0.88, g * 0.99 + 2, b * 1.14 + 6] },
  mono: { label: 'Black & white', css: 'grayscale(1) contrast(1.15)', px: (r, g, b) => { const v = ((r * 0.3 + g * 0.59 + b * 0.11) - 128) * 1.15 + 128; return [v, v, v]; } },
  film: { label: 'Old film', css: 'sepia(.5) contrast(1.1) brightness(.98)', grain: 26, px: (r, g, b) => { const v = r * 0.3 + g * 0.59 + b * 0.11; return [(r * 0.5 + v * 0.58 - 128) * 1.1 + 130, (g * 0.5 + v * 0.5 - 128) * 1.1 + 126, (b * 0.5 + v * 0.38 - 128) * 1.1 + 118]; } },
};
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; };

export class PhotoMode {
  constructor(app, { toast, emit }) {
    Object.assign(this, { app, toast, emit });
    this.keys = new Set();
    this.fingers = new Map();
    window.addEventListener('keydown', (e) => this.key(e, true), true); // before the tables hear it
    window.addEventListener('keyup', (e) => this.key(e, false), true);
    window.addEventListener('blur', () => this.keys.clear());
  }
  get on() { return Boolean(this.el); }

  open() {
    const w = this.app.world;
    if (this.on || !w || !w.ready || !w.mine()) return;
    w.unlock(); w.keys.clear(); w.stick = null; w.stopRoute();
    const c = w.camera;
    const e = new THREE.Euler().setFromQuaternion(c.quaternion, 'YXZ');
    this.fov = c.fov;
    // One step back, so that you are in your own picture.
    const pos = c.position.clone();
    this.home = pos.clone(); this.zone = zoneAt(pos.x, pos.z);
    w.free = { pos, yaw: e.y, pitch: THREE.MathUtils.clamp(e.x, -1.2, 1.2), roll: 0, fov: 62 };
    if (!w.mySeat()) this.move(Math.sin(e.y) * 1.7, 0.12, Math.cos(e.y) * 1.7);
    this.look = 'plain'; this.soft = false;
    const el = this.el = document.createElement('div');
    el.id = 'photo';
    el.innerHTML = `
      <div class="ph-view"></div><div class="ph-soft hidden"></div><div class="ph-grain hidden"></div><div class="ph-frame"><i></i><i></i></div><div class="ph-flash"></div>
      <div class="ph-top"><span class="ph-keys"><b>WASD</b> fly · <b>E</b> / <b>Q</b> up and down · drag to look · wheel to zoom · <b>Enter</b> picture</span><span class="ph-touch">One finger looks · two fingers move and zoom</span><button class="btn" data-p="close" aria-label="Leave photo mode">✕ Done</button></div>
      <div class="ph-bar panel">
        <div class="ph-row"><div class="ph-looks" role="group" aria-label="Look">${Object.entries(LOOKS).map(([k, L]) => `<button class="btn small" data-look="${k}" aria-pressed="${k === 'plain'}">${L.label}</button>`).join('')}<button class="btn small" data-p="soft" aria-pressed="false">Soft edges</button></div></div>
        <div class="ph-row">
          <label class="ph-sl"><span>Zoom</span><input type="range" data-r="zoom" min="18" max="90" value="46" aria-label="Zoom"></label>
          <label class="ph-sl"><span>Tilt</span><input type="range" data-r="tilt" min="-45" max="45" value="0" aria-label="Tilt"></label>
          <select data-p="pose" aria-label="Your pose"><option value="">Your pose…</option>${Object.entries(EMOTES).filter(([, E]) => E.label).map(([k, E]) => `<option value="${k}">${E.label}</option>`).join('')}</select>
          <button class="btn primary ph-shot" data-p="shot" aria-label="Take the picture">📸</button>
        </div>
      </div>`;
    document.body.append(el);
    document.body.classList.add('photo-on');
    el.addEventListener('click', (ev) => this.click(ev));
    el.addEventListener('input', (ev) => { const r = ev.target.dataset.r; if (r === 'zoom') w.free.fov = 108 - Number(ev.target.value); if (r === 'tilt') w.free.roll = (-Number(ev.target.value) * Math.PI) / 180; });
    el.querySelector('select').addEventListener('change', (ev) => this.pose(ev.target.value));
    const v = el.querySelector('.ph-view');
    v.addEventListener('pointerdown', (ev) => { v.setPointerCapture(ev.pointerId); this.fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }); if (document.activeElement) document.activeElement.blur(); });
    v.addEventListener('pointermove', (ev) => this.drag(ev));
    ['pointerup', 'pointercancel'].forEach((n) => v.addEventListener(n, (ev) => this.fingers.delete(ev.pointerId)));
    v.addEventListener('wheel', (ev) => { ev.preventDefault(); this.zoom(w.free.fov + Math.sign(ev.deltaY) * 3); }, { passive: false });
  }

  close() {
    if (!this.on) return;
    const w = this.app.world;
    this.el.remove(); this.el = null; this.shot = null;
    this.keys.clear(); this.fingers.clear();
    document.body.classList.remove('photo-on');
    w.canvas.style.filter = '';
    const me = w.mine();
    if (me && me.avatar.hold) { me.avatar.hold = false; me.avatar.action = null; }
    w.free = null;
    w.players.forEach((e) => { if (e.avatar.tag) e.avatar.tag.visible = true; });
    w.camera.fov = this.fov; w.camera.updateProjectionMatrix();
    w.wasOverview = false;
  }

  key(e, down) {
    if (!this.on) return;
    const typing = ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName) && document.activeElement.type !== 'range';
    if (e.code === 'F3' || e.key === 'Tab') return;
    e.stopImmediatePropagation();
    if (!down) { this.keys.delete(e.code); return; }
    if (e.key === 'Escape') { if (this.shot) this.again(); else this.close(); return; }
    if (typing) { if (e.key === 'Enter') this.pin(); return; }
    if (this.shot) return;
    if (document.activeElement && ['SELECT', 'BUTTON'].includes(document.activeElement.tagName) && ['Enter', 'Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) return;
    if (e.code === 'KeyP' && !e.repeat) { this.close(); return; }
    if (e.code === 'Enter' && !e.repeat) { this.take(); return; }
    if (/^Arrow|^Space$/.test(e.code)) e.preventDefault();
    this.keys.add(e.code);
  }

  click(ev) {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.look) {
      this.look = b.dataset.look;
      this.el.querySelectorAll('[data-look]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      this.app.world.canvas.style.filter = LOOKS[this.look].css;
      this.el.querySelector('.ph-grain').classList.toggle('hidden', !LOOKS[this.look].grain);
      return;
    }
    const go = { close: () => this.close(), shot: () => this.take(), again: () => this.again(), save: () => this.save(), pin: () => this.pin(), soft: () => { this.soft = !this.soft; b.setAttribute('aria-pressed', this.soft); this.el.querySelector('.ph-soft').classList.toggle('hidden', !this.soft); } }[b.dataset.p];
    if (go) go();
  }

  // ---------------- flying ----------------
  zoom(fov) { const F = this.app.world.free; F.fov = THREE.MathUtils.clamp(fov, 18, 90); const r = this.el.querySelector('[data-r="zoom"]'); r.value = 108 - F.fov; }
  /** Stays in this room, near you, between the floor and the ceiling. */
  move(dx, dy, dz) {
    const p = this.app.world.free.pos;
    const Z = ZONES[this.zone];
    p.x = THREE.MathUtils.clamp(p.x + dx, Z.x0 + 0.3, Z.x1 - 0.3);
    p.z = THREE.MathUtils.clamp(p.z + dz, Z.z0 + 0.3, Z.z1 - 0.3);
    p.y = THREE.MathUtils.clamp(p.y + dy, 0.2, 3.1);
    const d = p.clone().sub(this.home);
    if (d.length() > REACH) p.copy(this.home).add(d.setLength(REACH));
  }
  drag(ev) {
    const f = this.fingers.get(ev.pointerId);
    if (!f || this.shot) return;
    const F = this.app.world.free;
    const dx = ev.clientX - f.x, dy = ev.clientY - f.y;
    const other = [...this.fingers.entries()].find(([id]) => id !== ev.pointerId);
    if (other) {
      const o = other[1];
      const was = Math.hypot(f.x - o.x, f.y - o.y), is = Math.hypot(ev.clientX - o.x, ev.clientY - o.y);
      const fwd = (is - was) * 0.008, side = -dx * 0.003;
      this.move(-Math.sin(F.yaw) * fwd + Math.cos(F.yaw) * side, dy * 0.003, -Math.cos(F.yaw) * fwd - Math.sin(F.yaw) * side);
    } else {
      const k = 0.0042 * (F.fov / 70);
      F.yaw -= dx * k; F.pitch = THREE.MathUtils.clamp(F.pitch - dy * k, -1.4, 1.4); // the same way as walking about
    }
    f.x = ev.clientX; f.y = ev.clientY;
  }
  update(dt) {
    if (!this.on) return;
    this.app.world.players.forEach((e) => { if (e.avatar.tag) e.avatar.tag.visible = false; }); // no name tags in pictures
    if (this.shot) return;
    const k = this.keys, F = this.app.world.free;
    const on = (...c) => (c.some((x) => k.has(x)) ? 1 : 0);
    const fwd = on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown'), side = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft'), up = on('KeyE', 'Space') - on('KeyQ', 'KeyC');
    if (!fwd && !side && !up) return;
    const s = SPEED * dt * (on('ShiftLeft', 'ShiftRight') ? 2 : 1);
    this.move((-Math.sin(F.yaw) * fwd + Math.cos(F.yaw) * side) * s, up * s, (-Math.cos(F.yaw) * fwd - Math.sin(F.yaw) * side) * s);
  }

  /** You hold still in the middle of an emote. Only in your own picture. */
  pose(name) {
    const av = this.app.world.mine().avatar;
    av.hold = Boolean(name);
    if (name) av.play(name); else av.action = null;
  }

  // ---------------- the picture ----------------
  take() {
    if (this.shot) return;
    const w = this.app.world;
    w.renderFrame();
    const src = w.canvas; // read in the same task: the browser keeps the frame that long
    const c = this.shot = canvas(src.width, src.height);
    const g = c.getContext('2d');
    g.drawImage(src, 0, 0);
    if (this.soft) {
      const small = canvas(c.width / 14, c.height / 14); const sg = small.getContext('2d'); sg.imageSmoothingQuality = 'high'; sg.drawImage(c, 0, 0, small.width, small.height);
      const blur = canvas(c.width, c.height); const bg = blur.getContext('2d'); bg.imageSmoothingQuality = 'high'; bg.drawImage(small, 0, 0, c.width, c.height);
      bg.globalCompositeOperation = 'destination-in'; bg.translate(c.width / 2, c.height / 2); bg.scale(c.width / 2, c.height / 2);
      const m = bg.createRadialGradient(0, 0, 0.42, 0, 0, 1.15); m.addColorStop(0, 'rgba(0,0,0,0)'); m.addColorStop(0.6, 'rgba(0,0,0,1)'); m.addColorStop(1, 'rgba(0,0,0,1)'); bg.fillStyle = m; bg.fillRect(-1, -1, 2, 2);
      g.drawImage(blur, 0, 0);
    }
    const L = LOOKS[this.look];
    if (L.px) {
      const d = g.getImageData(0, 0, c.width, c.height); const p = d.data;
      for (let i = 0; i < p.length; i += 4) { const n = L.grain ? (Math.random() - 0.5) * L.grain : 0; const [r, gg, b] = L.px(p[i], p[i + 1], p[i + 2]); p[i] = r + n; p[i + 1] = gg + n; p[i + 2] = b + n; }
      g.putImageData(d, 0, 0);
    }
    sfx.play('shutter');
    const fl = this.el.querySelector('.ph-flash'); fl.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go');
    this.card();
  }
  card() {
    const d = document.createElement('div');
    d.className = 'ph-card'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Your picture');
    d.innerHTML = `<div class="ph-pol"><div class="ph-img"></div><input maxlength="40" placeholder="Write something on it…" aria-label="Caption" autocomplete="off"><small>${date(Date.now())}</small></div>
      <div class="ph-btns"><button class="btn primary" data-p="pin">📌 Pin to the Wall of Fame</button><button class="btn" data-p="save">💾 Save</button><button class="btn ghost" data-p="again">Take another</button></div>`;
    const s = this.crop(640); s.className = 'ph-pic'; d.querySelector('.ph-img').append(s);
    this.el.append(d);
  }
  again() { this.shot = null; const d = this.el.querySelector('.ph-card'); if (d) d.remove(); }
  get caption() { const i = this.el.querySelector('.ph-card input'); return i ? i.value.trim() : ''; }
  /** The middle of it, 4:3, this wide. */
  crop(W) {
    const s = this.shot; const H = W * 0.75;
    const k = Math.min(s.width / 4, s.height / 3); const sw = k * 4, sh = k * 3;
    const c = canvas(W, H); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
    g.drawImage(s, (s.width - sw) / 2, (s.height - sh) / 2, sw, sh, 0, 0, W, H);
    return c;
  }
  save() {
    this.shot.toBlob((b) => {
      const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `mak-pub-${new Date().toISOString().slice(0, 10)}.jpg`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      this.toast('💾 Saved with your downloads.');
    }, 'image/jpeg', 0.92);
  }
  pin() {
    if (!this.shot || this.busy) return;
    let image = '';
    for (const [W, q] of [[720, 0.84], [720, 0.7], [600, 0.7], [480, 0.65], [400, 0.5]]) { image = this.crop(W).toDataURL('image/jpeg', q); if (image.length <= PIN_CHARS) break; }
    this.busy = true;
    this.emit('photo', { op: 'pin', image, caption: this.caption }, (r) => {
      this.busy = false;
      if (!r.ok) { this.toast(`⚠️ ${esc(r.error)}`, 'err'); return; }
      this.toast('📌 It hangs on the Wall of Fame, in the hallway.', 'good');
      if (this.on) this.again();
    });
  }
}

// ---------------- the wall ----------------
const COLS = 6;
/** Two boards in the hallway: every picture on one side, the favourite in the frame of honour on the other. */
export class FameWall {
  constructor(world) {
    this.world = world;
    this.list = [];
    this.pics = new Map();
    const k = world.lite ? 0.6 : 1;
    const make = (w, h, W, H, x, ry) => {
      const c = canvas(W * k, H * k); const g = c.getContext('2d'); g.scale(k, k);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = world.lite ? 2 : 8;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.14 }));
      m.position.set(x, 1.95, 18.2); m.rotation.y = ry; m.userData.dynamic = true; world.scene.add(m);
      return { c, g, tex, m };
    };
    this.wall = make(2.5, 1.6, 1500, 960, 2.8, -Math.PI / 2);
    this.best = make(1.08, 1.02, 640, 604, -2.8, Math.PI / 2);
    this.draw();
  }
  addTo(byArea) { (byArea.hall = byArea.hall || []).push(this.wall.m, this.best.m); }

  set(list) {
    this.list = list;
    const here = new Set(list.map((f) => f.id));
    [...this.pics.keys()].forEach((id) => { if (!here.has(id)) this.pics.delete(id); });
    this.draw();
    if (this.onChange) this.onChange();
  }
  favourite() { return this.list.reduce((a, f) => (f.stars.length > (a ? a.stars.length : 0) ? f : a), null); }

  polaroid(g, f, x, y, w, turn) {
    const h = w * 1.02, pic = this.pics.get(f.id);
    g.save(); g.translate(x, y); g.rotate(turn);
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(-w / 2 + 4, -h / 2 + 6, w, h);
    g.fillStyle = '#f7f4ea'; g.fillRect(-w / 2, -h / 2, w, h);
    const m = w * 0.05, pw = w - m * 2, ph = pw * 0.75;
    g.fillStyle = '#23262e'; g.fillRect(-w / 2 + m, -h / 2 + m, pw, ph);
    if (pic && pic.width) g.drawImage(pic, -w / 2 + m, -h / 2 + m, pw, ph);
    g.fillStyle = '#1e2026'; g.textAlign = 'center'; g.font = `italic 700 ${w * 0.078}px Georgia, serif`; g.fillText(f.caption || f.name, 0, -h / 2 + m + ph + w * 0.1, pw);
    g.fillStyle = '#6a6455'; g.font = `600 ${w * 0.052}px "Segoe UI", sans-serif`; g.fillText(`${f.caption ? `${f.name} · ` : ''}${date(f.at)}${f.stars.length ? ` · ⭐ ${f.stars.length}` : ''}`, 0, h / 2 - w * 0.04, pw);
    g.fillStyle = '#c62f3d'; g.beginPath(); g.arc(0, -h / 2 + 2, w * 0.03, 0, 7); g.fill();
    g.restore();
  }
  draw() {
    const W = 1500, H = 960;
    let g = this.wall.g;
    g.fillStyle = '#3b2415'; g.fillRect(0, 0, W, H); g.fillStyle = '#7d5a37'; g.fillRect(24, 24, W - 48, H - 48);
    let n = 7; const r = () => { n = (n * 16807) % 2147483647; return n / 2147483647; }; // (the same cork every time)
    for (let i = 0; i < 5200; i++) { g.fillStyle = i % 2 ? 'rgba(50,28,10,.3)' : 'rgba(224,184,132,.24)'; g.fillRect(24 + r() * (W - 52), 24 + r() * (H - 52), 2 + r() * 4, 2 + r() * 3); }
    g.fillStyle = '#16110c'; g.fillRect(W / 2 - 330, 34, 660, 76); g.strokeStyle = '#d8a94a'; g.lineWidth = 4; g.strokeRect(W / 2 - 322, 42, 644, 60);
    g.fillStyle = '#f0c873'; g.textAlign = 'center'; g.font = '800 46px Georgia, serif'; g.fillText('WALL OF FAME', W / 2, 88);
    if (!this.list.length) { g.fillStyle = '#f3e6cc'; g.font = 'italic 44px Georgia, serif'; g.fillText('Nothing here yet.', W / 2, 500); g.fillText('Take a picture and pin it up!', W / 2, 560); }
    this.list.forEach((f, i) => this.polaroid(g, f, 142 + (i % COLS) * 243, 248 + Math.floor(i / COLS) * 268, 222, (((f.id * 37) % 9) - 4) * 0.012));
    this.wall.tex.needsUpdate = true;
    // The frame of honour.
    g = this.best.g;
    const gold = g.createLinearGradient(0, 0, 640, 604); ['#8a5f1d', '#f5d98a', '#a87425', '#f3d27c', '#7f5518'].forEach((c, i) => gold.addColorStop(i / 4, c));
    g.fillStyle = gold; g.fillRect(0, 0, 640, 604); g.fillStyle = '#1c120b'; g.fillRect(36, 36, 568, 532);
    const f = this.favourite(); const pic = f && this.pics.get(f.id);
    if (pic && pic.width) g.drawImage(pic, 52, 52, 536, 402);
    g.fillStyle = '#f0c873'; g.textAlign = 'center'; g.font = '800 30px Georgia, serif'; g.fillText(f ? '⭐ FRAME OF HONOUR ⭐' : 'FRAME OF HONOUR', 320, 496);
    g.fillStyle = '#e9dcc0'; g.font = 'italic 26px Georgia, serif'; g.fillText(f ? `${f.caption || 'Untitled'} – ${f.name}` : 'Star a picture to hang it here', 320, 540, 540);
    this.best.tex.needsUpdate = true;
  }

  near() { const { me } = this.world; return Math.hypot(me.x - SPOTS.FAME.x, me.z - SPOTS.FAME.z) < 1.5; }

  /** Get a picture from the server (once), then cb. */
  fetch(f, cb) {
    if (this.pics.has(f.id)) return;
    const img = new Image();
    this.pics.set(f.id, img);
    img.onload = () => { this.draw(); if (cb) cb(); };
    this.onFetch(f.id, (src) => { if (src) img.src = src; });
  }
  /** One at a time, once you are in the hallway. */
  update(now) {
    if (now < (this.next || 0) || !this.onFetch || !this.world.venue.visible.has('hall') || zoneAt(this.world.camera.position.x, this.world.camera.position.z) !== 'hall') return;
    const f = this.list.find((x) => !this.pics.has(x.id));
    this.next = now + 350;
    if (f) this.fetch(f);
  }
}

/** The pictures up close: star them, save them, take them down. */
export function openGallery(app, openFloat, emit, toast) {
  const wall = app.world.fame;
  const me = app.session.clientId;
  const f = openFloat('fame', `<div class="fp-head"><h3>🖼️ Wall of Fame</h3><button class="x" data-close title="Close (Esc)" aria-label="Close">✕</button></div>
    <p class="muted small">The picture with the most stars hangs in the frame of honour. The wall is kept until this lobby closes.</p><div class="fame-grid"></div>
    <div class="modal-btns"><button class="btn primary" id="fame-take">📸 Take a picture</button></div>`, { wide: true, onClose: () => { wall.onChange = null; } });
  const grid = f.el.querySelector('.fame-grid');
  const draw = () => {
    grid.innerHTML = wall.list.length ? wall.list.map((p) => `<figure data-id="${p.id}"><div class="fame-pic"></div><figcaption><b>${esc(p.caption || 'Untitled')}</b><small>${esc(p.name)} · ${date(p.at)}</small>
      <span><button class="btn small" data-f="star" aria-pressed="${p.stars.includes(me)}" aria-label="Star this picture">⭐ ${p.stars.length}</button><button class="btn small ghost" data-f="save" aria-label="Save this picture">💾</button>${p.by === me || app.room.hostId === me ? '<button class="btn small ghost" data-f="remove" aria-label="Take it down">🗑️</button>' : ''}</span></figcaption></figure>`).join('') : '<p class="muted">No pictures yet. Be the first!</p>';
    wall.list.forEach((p) => {
      const put = () => { const box = grid.querySelector(`[data-id="${p.id}"] .fame-pic`); const img = wall.pics.get(p.id); if (box && img && img.src) { const i = new Image(); i.src = img.src; i.alt = p.caption || `Picture by ${p.name}`; box.replaceChildren(i); } };
      if (wall.pics.has(p.id)) put(); else wall.fetch(p, put);
    });
  };
  wall.onChange = draw;
  grid.onclick = (e) => {
    const b = e.target.closest('[data-f]'); if (!b) return;
    const id = Number(b.closest('[data-id]').dataset.id);
    if (b.dataset.f === 'save') { const a = document.createElement('a'); a.href = wall.pics.get(id).src; a.download = `mak-pub-${id}.jpg`; a.click(); return; }
    emit('photo', { op: b.dataset.f, id }, (r) => { if (!r.ok) toast(`⚠️ ${esc(r.error)}`, 'err'); });
  };
  f.el.querySelector('#fame-take').onclick = () => { f.el.querySelector('[data-close]').click(); app.photo.open(); };
  draw();
}
