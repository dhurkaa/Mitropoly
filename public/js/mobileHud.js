import { isMobile, prefs, haptic } from './device.js';
import { closeKeypad } from './keypad.js';
import { EMOTES } from './avatar.js';
import { TABLES } from './tableList.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CHIPS = ['GG', 'Nice!', 'Your turn 😴', 'Hurry up!'];
const CHIPS_OKEY = ['GG', 'Nice tile!', 'Your turn 😴', 'One more tile…', 'Hurry up!'];
const PANELS = { lobby: '#lobby-panel', monopoly: '#players-panel', poker: '#poker-panel', okey: '#okey-panel', club: '#club-panel', log: '#chat' };
const LINE_MS = 7000;

/** Press and hold: calls long() after `ms`, or tap() for a short press. */
export function pressable(el, { tap, long, ms = 420 }) {
  let timer = null;
  let fired = false;
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); fired = false; clearTimeout(timer); timer = setTimeout(() => { fired = true; haptic('tap'); long(el); }, ms); });
  el.addEventListener('pointerup', () => { clearTimeout(timer); if (!fired) tap(el); });
  ['pointerleave', 'pointercancel'].forEach((n) => el.addEventListener(n, () => { clearTimeout(timer); fired = true; }));
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}

/**
 * The phone HUD: ☰ 💬 📊 top left, 😀 🎤 top right, and at the bottom only what you can do right
 * now. Everything else is a bottom sheet that opens on demand.
 *
 * api (from main.js): { app, menu(), voice(), talk(on), overview, emote(name), useNearby(), drink(op), smoke(op), giveNearby(), stepBack(), steady(), chat(text), closeFloat() }
 */
export class MobileHud {
  constructor(api) {
    this.api = api;
    this.app = api.app;
    this.unread = 0;
    this.panel = null;
    this.buildCorners();
    this.buildChat();
    this.buildWheel();
    this.watchSheets();
    setInterval(() => this.tick(), 150);
  }

  buildCorners() {
    $('#m-menu').onclick = () => (this.app.float && this.app.float.kind === 'menu' ? this.api.closeFloat() : this.api.menu());
    $('#m-score').onclick = () => this.api.overview.toggle();
    // Microphone: tap to join / mute, or hold to talk.
    const mic = $('#m-mic');
    mic.addEventListener('pointerdown', (e) => { e.preventDefault(); if (prefs.ptt && this.app.voice.enabled) { this.talking = true; this.api.talk(true); } });
    const stop = () => { if (this.talking) { this.talking = false; this.api.talk(false); this.justTalked = performance.now(); } };
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    mic.onclick = () => { if (prefs.ptt && this.app.voice.enabled) return; this.api.voice(); };
    // Bottom corner.
    $('#m-jump').addEventListener('pointerdown', (e) => { e.preventDefault(); this.app.world.stopRoute(); this.app.world.jump(); });
    $('#m-use').onclick = () => { haptic('tap'); this.app.world.stopRoute(); this.useAction && this.useAction.run(); };
    pressable($('#m-drink'), { tap: () => this.api.drink('sip'), long: (el) => this.popup(el, [['⬇️ Put it down / throw it away', () => this.api.drink('drop')]]) });
    pressable($('#m-smoke'), {
      tap: () => this.api.smoke('puff'),
      long: (el) => this.popup(el, [['😎 Finish it: flick or put out', () => this.api.smoke('finish')], ['🤝 Give a cigarette to someone', () => this.api.giveNearby()]]),
    });
    document.addEventListener('pointerdown', (e) => { if (this.pop && !e.target.closest('#m-pop')) this.closePopup(); }, true);
  }

  /** A few choices above a button (long press). */
  popup(anchor, items) {
    const el = $('#m-pop');
    el.innerHTML = items.map(([label], i) => `<button class="btn" data-i="${i}">${label}</button>`).join('');
    el.classList.remove('hidden');
    this.pop = true;
    const a = anchor.getBoundingClientRect();
    el.style.bottom = `${window.innerHeight - a.top + 8}px`;
    el.style.left = `${Math.max(8, Math.min(window.innerWidth - el.offsetWidth - 8, a.left + a.width / 2 - el.offsetWidth / 2))}px`;
    el.querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => { this.closePopup(); items[Number(b.dataset.i)][1](); }; });
  }
  closePopup() { this.pop = false; $('#m-pop').classList.add('hidden'); }

  // ---------------- what you can do right now ----------------
  tick() {
    if (!isMobile()) return;
    const w = this.app.world;
    const me = w.mine();
    const seated = Boolean(w.mySeat());
    let act = null;
    if (!seated && me) {
      if (w.stance) act = { label: w.myDartsTurn() ? 'Steady' : 'Step back', icon: w.myDartsTurn() ? '🫁' : '↩️', run: () => (w.myDartsTurn() ? this.api.steady() : this.api.stepBack()) };
      else if (w.nearSeat) act = { label: w.nearSeat.table === 'poker' ? 'Cards' : w.nearSeat.table === 'pool' ? 'Play' : 'Sit', icon: TABLES[w.nearSeat.table].icon, run: this.api.useNearby };
      else if (w.nearOche) act = { label: 'Darts', icon: '🎯', run: this.api.useNearby };
      else if (w.nearCat) act = { label: 'Pet', icon: '🐈', run: this.api.useNearby };
      else if (w.nearWheel) act = { label: 'Spin', icon: '🎡', run: this.api.useNearby };
      else if (w.nearLocker) act = { label: 'Bail', icon: '🔒', run: this.api.useNearby };
      else if (w.nearFame) act = { label: 'Pictures', icon: '🖼️', run: this.api.useNearby };
      else if (w.nearMachine) act = { label: 'Cigarettes', icon: '🚬', run: this.api.useNearby };
      else if (w.nearBar) act = me.drink ? { label: 'Put down', icon: '⬇️', run: () => this.api.drink('drop') } : { label: 'Drink', icon: '🍸', run: this.api.useNearby };
    }
    this.useAction = act;
    const key = `${act ? act.label : ''}|${seated}|${w.stance}|${me && me.drink ? me.drink.type : ''}|${this.api.drinkEmoji() || ''}|${this.api.smoking()}`;
    if (key !== this.actKey) {
      this.actKey = key;
      const use = $('#m-use');
      use.classList.toggle('hidden', !act);
      if (act) use.innerHTML = `<span>${act.icon}</span>${act.label}`;
      $('#m-jump').classList.toggle('hidden', seated || w.stance);
      const d = this.api.drinkEmoji();
      $('#m-drink').classList.toggle('hidden', !d);
      if (d) $('#m-drink').textContent = d;
      $('#m-smoke').classList.toggle('hidden', !this.api.smoking());
      document.documentElement.classList.toggle('m-seated', seated);
      document.documentElement.classList.toggle('m-darts', Boolean(w.stance));
      if (seated !== this.wasSeated) { this.wasSeated = seated; this.closePanel(); }
    }
    this.fadeChat();
  }

  setVoice(s) {
    const b = $('#m-mic');
    b.className = `m-btn ${s.enabled ? (s.muted ? 'muted-mic' : 'live') : 'off'} ${s.speaking ? 'speaking' : ''}`;
    b.textContent = !s.enabled ? '🎤' : s.listenOnly ? '🎧' : s.muted && !prefs.ptt ? '🔇' : '🎙️';
    b.setAttribute('aria-label', !s.enabled ? 'Join voice chat' : prefs.ptt ? 'Hold to talk' : s.muted ? 'Unmute' : 'Mute');
  }

  // ---------------- bottom sheets ----------------
  /** Show one of the big panels (lobby, players, poker, okey, log) as a sheet. */
  openPanel(name) {
    this.api.closeFloat();
    this.closePanel();
    const el = $(PANELS[name]);
    if (!el) return;
    this.panel = el;
    el.classList.add('sheet-open');
    el.scrollTop = 0;
  }
  closePanel() { if (this.panel) this.panel.classList.remove('sheet-open'); this.panel = null; }

  /** Swipe down to close, tap outside to close, and keep the turn's buttons above any open sheet. */
  watchSheets() {
    const sheets = [...Object.values(PANELS), '#float-panel', '#keypad', '#modal .modal-box'].map((s) => $(s));
    const close = (el) => {
      if (el === this.panel) this.closePanel();
      else if (el.id === 'float-panel') this.api.closeFloat();
      else if (el.id === 'keypad') closeKeypad();
      else this.app.hud.closeModal();
    };
    sheets.forEach((el) => {
      let y0 = null;
      let dy = 0;
      el.addEventListener('touchstart', (e) => {
        const scroller = e.target.closest('.kp-digits, input[type=range], select, canvas');
        y0 = isMobile() && !scroller && el.scrollTop <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null;
        dy = 0;
      }, { passive: true });
      el.addEventListener('touchmove', (e) => {
        if (y0 === null) return;
        dy = Math.max(0, e.touches[0].clientY - y0);
        if (el.scrollTop > 0) { y0 = null; dy = 0; }
        el.style.transform = dy > 6 ? `translateY(${dy}px)` : '';
      }, { passive: true });
      const end = () => { el.style.transform = ''; if (y0 !== null && dy > 70) close(el); y0 = null; };
      el.addEventListener('touchend', end);
      el.addEventListener('touchcancel', end);
    });
    const measure = () => {
      let h = 0;
      if (isMobile()) sheets.forEach((el) => { if (el.offsetParent !== null || getComputedStyle(el).position === 'fixed') h = Math.max(h, el.offsetHeight); }); // not the rectangle: it is still sliding in
      if (h === this.sheetH) return;
      this.sheetH = h;
      document.documentElement.style.setProperty('--sheet-h', `${Math.round(h)}px`);
      document.documentElement.classList.toggle('m-sheet', h > 0);
    };
    const ro = new ResizeObserver(measure);
    sheets.forEach((el) => ro.observe(el));
    window.addEventListener('resize', measure);
    this.measure = measure;
    // A touch on the 3D view closes whatever is open.
    this.anyTouch = () => { this.closePanel(); if (this.app.float) this.api.closeFloat(); if (this.app.hud.modalKind) this.app.hud.closeModal(); closeKeypad(); if (this.chatOpen) this.toggleChat(false); };
  }

  // ---------------- chat ----------------
  buildChat() {
    this.lines = [];
    $('#m-chat-btn').onclick = () => this.toggleChat();
    const input = $('#m-chat input');
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key !== 'Enter') return;
      const text = input.value.trim();
      input.value = '';
      input.blur();
      if (text) this.api.chat(text);
    });
    input.addEventListener('focus', () => $('#m-chat').classList.add('typing'));
    input.addEventListener('blur', () => $('#m-chat').classList.remove('typing'));
  }
  toggleChat(on = !this.chatOpen) {
    this.chatOpen = on;
    $('#m-chat').classList.toggle('hidden', !on);
    if (!on) { $('#m-chat input').blur(); return; }
    this.unread = 0;
    this.badge();
    const okey = Boolean(this.app.world.mySeat() && this.app.world.mySeat().table === 'okey');
    $('.mc-chips').innerHTML = (okey ? CHIPS_OKEY : CHIPS).map((t) => `<button class="btn small">${t}</button>`).join('');
    $('.mc-chips').querySelectorAll('button').forEach((b) => { b.onclick = () => { this.api.chat(b.textContent); this.toggleChat(false); }; });
    const now = performance.now();
    this.lines.slice(-4).forEach((l) => { l.at = now; });
    this.drawChat();
  }
  addChat(name, text) {
    this.lines.push({ name, text, at: performance.now() });
    if (this.lines.length > 30) this.lines.shift();
    if (!this.chatOpen) { this.unread += 1; this.badge(); } else this.drawChat();
  }
  badge() { const b = $('#m-chat-btn i'); b.textContent = this.unread > 9 ? '9+' : this.unread; b.classList.toggle('hidden', !this.unread); }
  drawChat() {
    const now = performance.now();
    $('.mc-lines').innerHTML = this.lines.slice(-4).filter((l) => now - l.at < LINE_MS).map((l) => `<div class="${now - l.at > LINE_MS - 1200 ? 'fade' : ''}">${l.name ? `<b>${esc(l.name)}</b> ` : ''}${esc(l.text)}</div>`).join('');
  }
  fadeChat() { if (this.chatOpen && performance.now() - (this.lastFade || 0) > 500) { this.lastFade = performance.now(); this.drawChat(); } }

  // ---------------- emote wheel ----------------
  buildWheel() {
    const names = ['wave', 'dance', 'laugh', 'facepalm', 'cheer', 'clap'];
    const el = $('#wheel');
    const R = 74;
    el.innerHTML = `<div class="wh-mid"></div>${names.map((n, i) => { const a = -Math.PI / 2 + (i * Math.PI * 2) / names.length; return `<button data-e="${n}" style="left:${Math.cos(a) * R}px;top:${Math.sin(a) * R}px" aria-label="${EMOTES[n].label}">${EMOTES[n].label.split(' ')[0]}</button>`; }).join('')}`;
    const btn = $('#m-emote');
    let c = null;
    let pick = null;
    let t0 = 0;
    const hide = () => { el.classList.add('hidden'); c = null; pick = null; };
    const mark = (n) => {
      pick = n;
      el.querySelectorAll('[data-e]').forEach((b) => b.classList.toggle('on', b.dataset.e === n));
      $('.wh-mid', el).textContent = n ? EMOTES[n].label.replace(/^\S+\s*/, '') : '';
    };
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (!el.classList.contains('hidden')) { hide(); return; }
      const M = 118;
      c = { x: Math.max(M, Math.min(window.innerWidth - M, e.clientX)), y: Math.max(M, Math.min(window.innerHeight - M, e.clientY)) };
      el.style.left = `${c.x}px`; el.style.top = `${c.y}px`;
      el.classList.remove('hidden');
      mark(null);
      t0 = performance.now();
      this.wheelDrag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    window.addEventListener('pointermove', (e) => {
      const d = this.wheelDrag;
      if (!d || d.id !== e.pointerId || !c) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 14) return;
      const dx = e.clientX - c.x, dy = e.clientY - c.y;
      if (Math.hypot(dx, dy) < 26) { mark(null); return; }
      const i = Math.round((Math.atan2(dy, dx) + Math.PI / 2) / ((Math.PI * 2) / names.length));
      mark(names[(i + names.length) % names.length]);
    });
    window.addEventListener('pointerup', (e) => {
      const d = this.wheelDrag;
      if (!d || d.id !== e.pointerId) return;
      this.wheelDrag = null;
      if (pick) { haptic('tap'); this.api.emote(pick); hide(); } else if (performance.now() - t0 > 400) hide(); // a quick tap leaves it open
    });
    el.querySelectorAll('[data-e]').forEach((b) => { b.onclick = () => { haptic('tap'); this.api.emote(b.dataset.e); hide(); }; });
    document.addEventListener('pointerdown', (e) => { if (!el.classList.contains('hidden') && !e.target.closest('#wheel') && !e.target.closest('#m-emote')) hide(); }, true);
  }
}

// ---------------- full-screen sheets with tabs (Okey rules, scores) ----------------
/** tabs: [{ label, html }]. Swipe sideways or tap a tab. */
export function openFull(title, tabs) {
  const el = $('#fullsheet');
  el.innerHTML = `<header><h3>${title}</h3><nav>${tabs.map((t, i) => `<button data-t="${i}" class="${i ? '' : 'on'}">${t.label}</button>`).join('')}</nav><button class="x" aria-label="Close">✕</button></header>
    <div class="fs-pages">${tabs.map((t) => `<section>${t.html}</section>`).join('')}</div>`;
  el.classList.remove('hidden');
  const pages = $('.fs-pages', el);
  const buttons = [...el.querySelectorAll('[data-t]')];
  buttons.forEach((b, i) => { b.onclick = () => pages.scrollTo({ left: i * pages.clientWidth, behavior: 'smooth' }); });
  pages.addEventListener('scroll', () => { const i = Math.round(pages.scrollLeft / Math.max(1, pages.clientWidth)); buttons.forEach((b, k) => b.classList.toggle('on', k === i)); }, { passive: true });
  $('.x', el).onclick = () => { el.classList.add('hidden'); el.innerHTML = ''; };
}
