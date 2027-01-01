import NAMES from '/shared/names.js';
import PD from '/shared/progressData.js';
import { renderCustomizer, saveProfile, randomAvatar } from './customizer.js';
import { mountProfile, badgeHtml, challengesHtml } from './profileView.js';
import { MenuMusic, musicOn } from './menuMusic.js';
import { LANGS, lang, setLang, t, watch } from './i18n.js';
import { ACCESS, access, setAccess } from './a11y.js';
import { LEVELS, ORDER } from './perf.js';
import { isMobile } from './device.js';
import { NEWS } from './news.js';
import { FUN_NOTE } from './legal.js';
import * as sfx from './sfx.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TAB_KEY = 'makpub.menuTab';
const RECENT_KEY = 'makpub.recent';
const QUALITY_KEY = 'makpub.quality';
export const TABS = [['play', '🎲', 'Play'], ['character', '🧍', 'Character'], ['boards', '🎨', 'Boards'], ['profile', '🏅', 'Profile'], ['settings', '⚙️', 'Settings'], ['news', '📰', "What's new"]];

export function recentLobbies() { try { const l = JSON.parse(localStorage.getItem(RECENT_KEY)); return Array.isArray(l) ? l.filter((r) => r && /^[A-Z0-9]{5}$/.test(r.code)) : []; } catch { return []; } }
export function rememberLobby(code, name) { localStorage.setItem(RECENT_KEY, JSON.stringify([{ code, name, at: Date.now() }, ...recentLobbies().filter((r) => r.code !== code)].slice(0, 5))); }

/**
 * The start screen: tabs, and what is in them. What starts a game stays in main.js:
 * api { join(code), host(), boards(start), settings: { volumes, device, bindDevice, checks } }.
 */
export class Menu {
  constructor(app, stage, api) {
    this.app = app; this.stage = stage; this.api = api;
    this.el = $('#menu');
    this.fresh = !app.profile.name.trim();
    this.music = new MenuMusic();
    const nav = $('.mn-tabs');
    nav.innerHTML = TABS.map(([k, icon, label]) => `<button role="tab" id="tab-${k}" data-tabto="${k}" aria-controls="pane-${k}"><i>${icon}</i><span>${label}</span></button>`).join('');
    nav.onclick = (e) => { const b = e.target.closest('[data-tabto]'); if (b) this.show(b.dataset.tabto); };
    nav.onkeydown = (e) => {
      const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!d) return;
      e.preventDefault(); this.step(d); $(`#tab-${this.tab}`).focus();
    };
    this.play();
    watch(this.el);
    this.el.addEventListener('click', (e) => { if (e.target.closest('button')) sfx.play('click'); });
    this.el.addEventListener('pointerover', (e) => { const b = e.pointerType === 'mouse' && e.target.closest('button, .mn-card'); if (b && b !== this.hovered) sfx.play('click', { gain: 0.25 }); this.hovered = b; });
    const m = $('#mn-music');
    const draw = () => { m.textContent = musicOn() ? '🎵' : '🔇'; m.setAttribute('aria-pressed', String(musicOn())); m.title = musicOn() ? 'Turn the music off' : 'Turn the music on'; };
    m.onclick = () => { this.music.setOn(!musicOn()); draw(); };
    draw();
    window.addEventListener('keydown', this.onKey = (e) => this.key(e));
    this.pad = setInterval(() => this.gamepad(), 90);
    const last = localStorage.getItem(TAB_KEY);
    this.show(!this.fresh && TABS.some(([k]) => k === last) && last !== 'news' ? last : 'play', true);
    this.me();
    app.socket.on('connect', this.onConnect = () => { this.me(); this.lobbies(); });
  }

  stop() { clearInterval(this.pad); this.music.stop(); window.removeEventListener('keydown', this.onKey); this.app.socket.off('connect', this.onConnect); this.stage.stop(); }
  ask(op, id, cb) { this.app.socket.emit('profile', { op, id, clientId: this.app.session.clientId, secret: this.app.session.secret }, cb); }
  get modal() { return !$('#menu-modal').classList.contains('hidden'); }

  // ---------------- tabs ----------------
  show(tab, quiet = false) {
    this.tab = tab;
    if (!quiet) localStorage.setItem(TAB_KEY, tab);
    document.querySelectorAll('.mn-tabs [role=tab]').forEach((b) => { const on = b.dataset.tabto === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
    document.querySelectorAll('.mn-pane').forEach((p) => p.classList.toggle('hidden', p.id !== `pane-${tab}`));
    this.el.dataset.tab = tab;
    $('.mn-body').scrollTop = 0;
    if (tab !== 'character') this.stage.focus('body');
    const pane = $(`#pane-${tab}`);
    if (tab === 'play') { this.lobbies(); this.draw(); }
    if (tab === 'character') this.character(pane);
    if (tab === 'boards') this.boards(pane);
    if (tab === 'profile') { pane.innerHTML = '<div class="pf"></div>'; mountProfile(pane.firstChild, (...a) => this.ask(...a), { tab: this.pfTab || 'me', onChange: (r) => this.badge(r) }); this.pfTab = null; }
    if (tab === 'settings') this.settings(pane);
    if (tab === 'news') pane.innerHTML = `<h2>What's new</h2>${NEWS.map((n) => `<article class="mn-news"><h3>${esc(n.title)}</h3><small class="muted">${esc(n.date)}</small><ul>${n.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></article>`).join('')}`;
  }
  step(d) { const i = TABS.findIndex(([k]) => k === this.tab); this.show(TABS[(i + d + TABS.length) % TABS.length][0]); }

  // ---------------- who you are, in the corner ----------------
  me() { this.ask('get', null, (r) => { if (r.ok) this.badge(r); }); }
  badge(r) {
    this.data = r;
    const v = r.profile;
    const a = v && v.title && PD.ACHIEVEMENTS.find((x) => x.id === v.title);
    $('#mn-me').innerHTML = `${badgeHtml(v ? v.level : 1)}<div><b>${esc(this.app.profile.name || t('Welcome'))}</b>${a && a.title ? `<small>${esc(a.title)}</small>` : ''}</div>${Number.isFinite(r.maka) ? `<span class="mn-maka">👛 ${r.maka.toLocaleString('en-US')}</span>` : ''}`;
    const box = $('#mn-challenges');
    if (v && box) { box.innerHTML = challengesHtml({ ...v, week: [] }).split('<h5>This week')[0].replace(/<h5>.*?<\/h5>/, ''); $('#mn-today').classList.remove('hidden'); }
  }

  // ---------------- play ----------------
  play() {
    const P = this.app.profile;
    $('#pane-play').innerHTML = `
      <div id="install-hint" class="hidden"></div>
      ${this.fresh ? '<div class="mn-first"><b>Welcome</b><span>Three quick steps and you are in.</span><ol><li data-step="1">Type your name.</li><li data-step="2">Pick a look.</li><li data-step="3">Host a lobby, or join a friend.</li></ol></div>' : ''}
      <button id="btn-rejoin" class="mn-card mn-rejoin hidden"></button>
      <div class="mn-name"><label class="field"><span>Your name</span><input id="cz-name" maxlength="16" placeholder="Type your name" autocomplete="off" value="${esc(P.name)}"></label>
        <button class="btn" id="mn-random">🎲 <span>Random look</span></button></div>
      <div class="mn-card mn-host"><div><h2>Host a lobby</h2><p>Open the club and send your friends the code.</p></div><button id="btn-create" class="btn primary big">🏠 <span>Host a lobby</span></button></div>
      <div class="mn-card mn-join"><div><h2>Join with a code</h2><p>Five letters, from whoever is hosting.</p></div>
        <div class="join-row"><div class="code-boxes"><input id="join-code" maxlength="5" aria-label="Join with a code" autocomplete="off" autocapitalize="characters" autocorrect="off" inputmode="text" enterkeyhint="go" spellcheck="false">${'<i></i>'.repeat(5)}</div><button id="btn-join" class="btn big">Join</button></div></div>
      <p id="menu-error" class="error" role="alert"></p>
      <section id="mn-recent" class="hidden"><h3>Recent lobbies</h3><ul></ul></section>
      <section id="mn-open" class="mn-open hidden"><h3>🌍 <span>Open lobbies</span></h3><ul class="mn-list"></ul></section>
      <section id="mn-today" class="hidden"><h3>Today's challenges <button class="btn tiny ghost" id="mn-all">All of them</button></h3><div id="mn-challenges"></div></section>
      <footer class="mn-legal"><p>${FUN_NOTE}</p><nav class="linkish-row" aria-label="Legal"><button data-legal="terms">Terms of Use</button><button data-legal="privacy">Privacy Policy</button><button data-legal="credits">Credits & Licences</button></nav></footer>`;
    $('#pane-play').querySelectorAll('[data-legal]').forEach((b) => { b.onclick = () => this.api.legal(b.dataset.legal); });
    const name = $('#cz-name');
    name.addEventListener('input', () => { this.app.profile.name = name.value; saveProfile(this.app.profile); this.steps(); if (this.data) this.badge(this.data); });
    $('#mn-random').onclick = () => { this.app.profile.avatar = randomAvatar(); this.save(); this.looked = true; this.stage.play('cheer'); this.steps(); };
    $('#btn-create').onclick = () => this.api.host();
    const code = $('#join-code');
    code.addEventListener('input', () => { this.api.error(''); this.draw(); if (code.value.length === 5 && document.activeElement === code && !isMobile()) $('#btn-join').focus(); });
    code.addEventListener('paste', (e) => { // a whole invite link works too
      const s = e.clipboardData ? e.clipboardData.getData('text') : '';
      const m = /[?&]room=([A-Za-z0-9]{5})/.exec(s) || /^\s*([A-Za-z0-9]{5})\s*$/.exec(s);
      if (m) { e.preventDefault(); code.value = m[1].toUpperCase(); code.dispatchEvent(new Event('input')); }
    });
    code.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#btn-join').click(); });
    $('#btn-join').onclick = () => this.api.join(code.value.trim().toUpperCase());
    $('#mn-all').onclick = () => this.show('profile');
    this.steps();
  }
  steps() {
    const on = [this.app.profile.name.trim(), this.looked];
    document.querySelectorAll('.mn-first li').forEach((li, i) => { li.classList.toggle('done', Boolean(on[i])); });
  }
  /** The letters in their boxes. The real field lies over them, so typing, pasting and phone keyboards just work. */
  draw() {
    const code = $('#join-code');
    const v = code.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.value !== v) code.value = v;
    $('.code-boxes').querySelectorAll('i').forEach((b, i) => { b.textContent = v[i] || ''; b.classList.toggle('at', i === Math.min(4, v.length)); });
  }
  /** Lobbies you were in: which are still open, and whether your game is running. */
  lobbies() {
    this.openOnes();
    const list = recentLobbies();
    if (!list.length) return;
    this.app.socket.emit('lobbies', { codes: list.map((r) => r.code), clientId: this.app.session.clientId }, (r) => {
      if (!r.ok || !$('#mn-recent')) return;
      const open = new Map(r.open.map((o) => [o.code, o]));
      const mine = r.open.find((o) => o.playing) || open.get(list[0].code);
      const b = $('#btn-rejoin');
      b.classList.toggle('hidden', !mine);
      if (mine) { b.innerHTML = `<span><b>${mine.playing ? 'Your game is still running' : esc(mine.name)}</b><small>${mine.playing ? `${esc(mine.name)} · ` : ''}${mine.code} · 👥 ${mine.players}</small></span><em>Rejoin</em>`; b.onclick = () => this.api.join(mine.code); }
      const rest = list.filter((x) => !mine || x.code !== mine.code);
      $('#mn-recent').classList.toggle('hidden', !rest.length);
      $('#mn-recent ul').innerHTML = rest.map((x) => { const o = open.get(x.code); return `<li class="${o ? '' : 'off'}"><span><b>${esc((o && o.name) || x.name || x.code)}</b><small>${x.code}${o ? ` · ${esc(o.host)} · 👥 ${o.players}` : ''}</small></span>${o ? `<button class="btn" data-code="${x.code}">Rejoin</button>` : '<small>closed</small>'}</li>`; }).join('');
      $('#mn-recent ul').querySelectorAll('[data-code]').forEach((x) => { x.onclick = () => this.api.join(x.dataset.code); });
    });
  }

  /** Public lobbies that anybody may join. */
  openOnes() {
    this.app.socket.emit('openLobbies', null, (r) => {
      const box = $('#mn-open');
      if (!box || !r.ok) return;
      box.classList.toggle('hidden', !r.list.length);
      $('ul', box).innerHTML = r.list.map((l) => `<li><span><b>${esc(l.name)}</b><small>${esc(l.host)} · 👥 ${l.players}/${l.max}</small></span><button class="btn" data-code="${esc(l.code)}">Join</button></li>`).join('');
      box.querySelectorAll('[data-code]').forEach((x) => { x.onclick = () => this.api.join(x.dataset.code); });
    });
  }

  // ---------------- character ----------------
  save() { saveProfile(this.app.profile); this.stage.set(this.app.profile.avatar, this.app.profile.image); }
  character(pane) {
    pane.innerHTML = '<div id="customizer" class="customizer"></div><div class="mn-card mn-locker"><div><h3>🎁 Your locker</h3><p>Card backs, dice, cues, victory moves and your entrance tune.</p></div><button class="btn">Open the locker</button></div>';
    renderCustomizer($('#customizer'), this.app.profile, (p) => { this.app.profile = { ...p, name: this.app.profile.name }; this.looked = true; this.steps(); this.save(); }, { showName: false, stage: this.stage });
    $('.mn-locker button', pane).onclick = () => { this.pfTab = 'locker'; this.show('profile'); };
  }

  // ---------------- boards ----------------
  boards(pane) {
    pane.innerHTML = `<div class="mn-card mn-host"><div><h2>${NAMES.tycoon} boards</h2><p>Make your own board: names, prices, rents, cards and pictures. Everyone at your table plays on it.</p></div><button id="btn-boards" class="btn primary big">🎨 <span>Open the board editor</span></button></div><section><h3>Your boards</h3><ul class="mn-list"><li><span>Loading…</span></li></ul></section>`;
    $('#btn-boards').onclick = () => this.api.boards();
    this.app.socket.emit('boards', { op: 'list', clientId: this.app.session.clientId, secret: this.app.session.secret, name: this.app.profile.name }, (r) => {
      const ul = $('.mn-list', pane);
      if (!ul) return;
      const mine = r.ok ? r.mine : [];
      ul.innerHTML = mine.map((b) => `<li><span><b>${esc(b.name)}</b><small>${esc(b.code)}</small></span><button class="btn" data-b="${esc(b.code)}">Edit</button></li>`).join('') || '<li><span class="muted">None yet.</span></li>';
      ul.querySelectorAll('[data-b]').forEach((x) => { x.onclick = () => this.api.boards({ code: x.dataset.b }); });
    });
  }

  // ---------------- settings ----------------
  settings(pane) {
    const S = this.api.settings;
    const mode = localStorage.getItem(QUALITY_KEY) || 'auto';
    const check = (id, label, on) => `<label class="check-row"><input type="checkbox" ${id} ${on ? 'checked' : ''}> <span>${label}</span></label>`;
    pane.innerHTML = `<h2>Settings</h2>
      <h4>Language</h4><div class="pills">${Object.entries(LANGS).map(([k, l]) => `<button class="pill ${k === lang() ? 'on' : ''}" data-lang="${k}">${l}</button>`).join('')}</div>
      <h4>Sound</h4>${S.volumes()}
      <h4>Graphics</h4><label class="vol"><span>Quality</span><select id="mn-gfx">${['auto', ...ORDER.slice().reverse()].map((k) => `<option value="${k}" ${k === mode ? 'selected' : ''}>${k === 'auto' ? 'Automatic' : LEVELS[k].label}</option>`).join('')}</select><b></b></label>
      <h4>Easier to see</h4>${Object.entries(ACCESS).map(([k, l]) => check(`data-access="${k}"`, l, access[k])).join('')}
      <h4>In the games</h4>${S.checks.map(([label, get], i) => check(`data-check="${i}"`, label, get())).join('')}
      ${S.device()}
      <h4>Blocked players</h4><div id="mn-blocked"></div>
      <h4>Legal</h4><div class="linkish-row">${[['credits', 'Credits & Licences'], ['terms', 'Terms of Use'], ['privacy', 'Privacy Policy'], ['privacy', 'Delete my account and data']].map(([k, l]) => `<button data-legal="${k}">${l}</button>`).join(' &nbsp; ')}</div>
      <p class="muted">More settings are in ⚙️ once you are in the club.</p>`;
    S.bindVolumes(pane); S.bindDevice(pane); S.blocked($('#mn-blocked', pane));
    pane.querySelectorAll('[data-legal]').forEach((b) => { b.onclick = () => this.api.legal(b.dataset.legal); });
    pane.querySelectorAll('[data-lang]').forEach((b) => { b.onclick = () => { if (b.dataset.lang !== lang()) setLang(b.dataset.lang); }; });
    $('#mn-gfx', pane).onchange = (e) => localStorage.setItem(QUALITY_KEY, e.target.value);
    pane.querySelectorAll('[data-access]').forEach((c) => { c.onchange = () => setAccess(c.dataset.access, c.checked); });
    pane.querySelectorAll('[data-check]').forEach((c) => { c.onchange = () => S.checks[Number(c.dataset.check)][2](c.checked); });
  }

  // ---------------- keyboard and gamepad ----------------
  key(e) {
    if (e.key !== 'Escape' || document.querySelector('#board-editor, .be-root')) return;
    if (this.modal) $('#menu-modal').classList.add('hidden'); else if (this.tab !== 'play') { this.show('play'); $('#tab-play').focus(); }
  }
  gamepad() {
    if (document.hidden || !navigator.getGamepads) return;
    const g = [...navigator.getGamepads()].find(Boolean);
    if (!g) return;
    const down = (i) => Boolean(g.buttons[i] && g.buttons[i].pressed);
    const ax = (i) => (Math.abs(g.axes[i] || 0) > 0.6 ? Math.sign(g.axes[i]) : 0);
    const now = `${down(0)}${down(1)}${down(4)}${down(5)}${down(12)}${down(13)}${down(14)}${down(15)}${ax(0)}${ax(1)}`;
    if (now === this.padWas) { this.padSame = (this.padSame || 0) + 1; if (this.padSame < 5 || down(0) || down(1) || down(4) || down(5)) return; } else this.padSame = 0;
    this.padWas = now;
    if (down(0)) this.press(); else if (down(1)) this.key({ key: 'Escape' }); else if (down(4)) this.step(-1); else if (down(5)) this.step(1);
    const dx = (down(15) ? 1 : 0) - (down(14) ? 1 : 0) || ax(0), dy = (down(13) ? 1 : 0) - (down(12) ? 1 : 0) || ax(1);
    if (dx || dy) this.move(dx, dy);
  }
  press() { const el = document.activeElement; if (el && el !== document.body) el.click(); }
  /** To the nearest thing in that direction; left and right also turn a slider or a list. */
  move(dx, dy) {
    const el = document.activeElement;
    if (dx && el && (el.type === 'range' || el.tagName === 'SELECT')) {
      if (el.type === 'range') el[dx > 0 ? 'stepUp' : 'stepDown'](); else el.selectedIndex = Math.max(0, Math.min(el.options.length - 1, el.selectedIndex + dx));
      el.dispatchEvent(new Event(el.type === 'range' ? 'input' : 'change', { bubbles: true }));
      return;
    }
    const root = this.modal ? $('#menu-modal') : this.el;
    const all = [...root.querySelectorAll('button, input, select')].filter((x) => x.offsetWidth && !x.disabled && x.type !== 'file');
    const at = el && root.contains(el) ? el.getBoundingClientRect() : null;
    if (!at) { (this.modal ? all[0] : $(`#tab-${this.tab}`)).focus(); return; }
    const c = { x: at.left + at.width / 2, y: at.top + at.height / 2 };
    const best = all.filter((x) => x !== el).map((x) => { const r = x.getBoundingClientRect(); const px = r.left + r.width / 2 - c.x, py = r.top + r.height / 2 - c.y; const along = px * dx + py * dy; return { x, along, score: along + Math.abs(px * dy + py * dx) * 2.2 }; }).filter((o) => o.along > 6).sort((a, b) => a.score - b.score)[0];
    if (best) { best.x.focus(); best.x.scrollIntoView({ block: 'nearest' }); }
  }
}

// ---------------- the loading screen ----------------
const TIPS = ['Hold SPACE to peek at your cards.', 'Press 2 to dance.', 'Tip the dealer for good luck.', 'Spin the wheel by the bar once a day.', 'M opens the map. It can walk you to any table.', 'Hold B for the emote wheel.', 'Pet the cat. She remembers.', 'The bouncer lets Diamond members into the VIP Lounge.', 'Hold TAB to see who is where, and your challenges.', 'Happy hour doubles your XP. Listen for the bell.', 'Your card back, dice and cue come from the locker.'];
const TOUCH_TIPS = ['Tap a chair to walk there and sit down.', 'Tip the dealer for good luck.', 'Spin the wheel by the bar once a day.', 'The map in ☰ can walk you to any table.', 'Pet the cat. She remembers.', 'The bouncer lets Diamond members into the VIP Lounge.', '📊 shows who is where, and your challenges.', 'Happy hour doubles your XP. Listen for the bell.'];
/** Shown while the club is built. Resolves once it is on the screen. */
export function showLoading() {
  const el = $('#loading');
  const list = isMobile() ? TOUCH_TIPS : TIPS;
  let i = Math.floor(Math.random() * list.length);
  const tip = () => { $('.ld-tip', el).textContent = `💡 ${list[i++ % list.length]}`; };
  tip();
  el.classList.remove('hidden', 'out');
  const timer = setInterval(tip, 3200);
  const bar = $('.ld-bar i', el);
  const api = {
    to: (k) => { bar.style.width = `${Math.round(k * 100)}%`; },
    done: () => { clearInterval(timer); api.to(1); el.classList.add('out'); setTimeout(() => el.classList.add('hidden'), 450); },
    painted: new Promise((r) => { setTimeout(r, 400); requestAnimationFrame(() => requestAnimationFrame(r)); }),
  };
  api.to(0.12);
  return api;
}
