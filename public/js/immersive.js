import NAMES from '/shared/names.js';
import * as THREE from 'three';
import { EMOTES } from './avatar.js';
import { scoreTableHtml } from './chalkboard.js';
import { tileHtml } from './okeyHud.js';
import { fade } from './ui.js';
import { isMobile, onPref } from './device.js';
import * as DS from './dartsScore.js';
import { TABLES, CLUB, whereText } from './tableList.js';
import { placeLine } from './clubMenus.js';

const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Number(n || 0).toLocaleString('en-US');
const HUD_KEY = 'makpub.hud';
const HINTS_KEY = 'makpub.hintsSeen';
const CHAT_LINE_MS = 6000;
const WHEEL_HOLD_MS = 220;

/** First-time hints, once per place. Dismissed ones never come back (until reset in Settings). */
const HINTS = {
  room: '<b>Welcome!</b> <kbd>WASD</kbd> walk · <kbd>E</kbd> use what you look at · hold <kbd>B</kbd> for emotes · <kbd>Enter</kbd> chat · hold <kbd>TAB</kbd> for players &amp; scores · <kbd>M</kbd> map · <kbd>Esc</kbd> menu',
  tycoon: `<b>${NAMES.tycoon}</b> · <kbd>R</kbd> roll · <kbd>B</kbd> buy · <kbd>E</kbd> end turn · <kbd>P</kbd> your property cards · <kbd>T</kbd> trade · <kbd>V</kbd> overhead view · hold <kbd>TAB</kbd> for money &amp; scores`,
  poker: '<b>Poker</b> · hold <kbd>SPACE</kbd> to peek · <kbd>F</kbd> fold · <kbd>C</kbd> check / call · type an amount and <kbd>Enter</kbd> to raise · hold <kbd>TAB</kbd> for scores',
  okey: '<b>Okey</b> · drag tiles on your rack · click the pile (or your left neighbour\'s tile) to draw · drag a tile to your discard spot on the right to throw it, or into the middle to finish · hold <kbd>TAB</kbd> for scores',
  blackjack: '<b>Blackjack</b> · put chips in your circle with the buttons, then <kbd>H</kbd> hit · <kbd>S</kbd> stand · <kbd>D</kbd> double · <kbd>P</kbd> split · get closer to 21 than the dealer · 📜 has the rules',
  liars: `<b>${NAMES.liars}</b> · hold <kbd>SPACE</kbd> to look at your cards · click 1 to 3 of them and play them face down · <kbd>L</kbd> calls GËNJESHTAR! (liar) · 📜 has the rules`,
  spy: `<b>${NAMES.spy}</b> · hold <kbd>SPACE</kbd> to open your folder · ask your questions out loud, then click who you asked · one of you has no idea where you are · 📜 has the rules`,
  werewolf: '<b>Werewolf</b> · hold <kbd>SPACE</kbd> to look at your card · at night the screen goes dark until it is your turn · by day: talk, then vote · 📜 has the rules',
  pool: '<b>Pool</b> · move the mouse to aim, <kbd>A</kbd> <kbd>D</kbd> for a hair · hold <kbd>left mouse</kbd>: <b>Drag back to set power, release to shoot</b> · <kbd>right mouse</kbd> or <kbd>Esc</kbd> while holding: no shot · 📜 has the rules',
  darts: '<b>Darts</b> · aim with the mouse · hold <kbd>left mouse</kbd> to wind up, release to throw · <kbd>right mouse</kbd> steadies your hand · hold <kbd>TAB</kbd> for the scoreboard (rules: Esc → Controls &amp; rules)',
};

function loadHud() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(HUD_KEY)) || {}; } catch { /* defaults */ }
  return { immersive: s.immersive !== false, opacity: Number.isFinite(s.opacity) ? s.opacity : 1 };
}

/**
 * The immersive HUD: the room on screen instead of panels. Screen UI shows up only when needed
 * and fades away: Esc menu, hold-TAB overlay, emote wheel, fading chat lines, a mic icon,
 * first-time hints, and little labels that float over the 3D room (action bubbles, the pot, darts scores).
 */
export class Immersive {
  constructor(app, { onEmote, emotes, onMenuAction }) {
    this.app = app;
    this.onEmote = onEmote;
    this.emotes = emotes;
    this.onMenuAction = onMenuAction;
    this.settings = loadHud();
    if (new URLSearchParams(location.search).get('hud') === 'classic') this.settings.immersive = false;
    this.anchors = [];
    this.menuOpen = false;
    this.tabHeld = false;
    this.wheel = null;
    this.el = {
      menu: $('#esc-menu'), tab: $('#tab-overlay'), wheel: $('#emote-wheel'), mic: $('#mic-ind'),
      lines: $('#chat-lines'), anchors: $('#anchors'), hint: $('#first-hint'), chatInput: $('#chat-input'),
    };
    this.apply();
    onPref((key) => { if (key === 'controls') { this.apply(); if (this.onChange) this.onChange(); } });
    this.buildWheel();
    this.el.chatInput.addEventListener('focus', () => document.body.classList.add('typing'));
    this.el.chatInput.addEventListener('blur', () => document.body.classList.remove('typing'));
    window.addEventListener('mousemove', (e) => this.wheelMove(e));
    window.addEventListener('blur', () => { this.showTab(false); this.closeWheel(false); });
    setInterval(() => { if (this.tabHeld) this.renderTab(); }, 500);
  }

  /** Phones and tablets have their own clean screen (mobileHud.js). */
  get on() { return this.settings.immersive && !isMobile(); }

  save() { localStorage.setItem(HUD_KEY, JSON.stringify(this.settings)); }

  apply() {
    document.body.classList.toggle('immersive', this.on);
    document.documentElement.style.setProperty('--hud-op', String(this.settings.opacity));
    const w = this.app.world;
    if (w) { w.compactPrompts = this.on; w.okeyLookDown = this.on; }
    if (!this.on) { this.closeMenu(); this.anchors.forEach((a) => a.el.remove()); this.anchors = []; }
  }

  setEnabled(on) { this.settings.immersive = Boolean(on); this.save(); this.apply(); if (this.onChange) this.onChange(); }
  setOpacity(v) { this.settings.opacity = Math.min(1, Math.max(0.3, Number(v) || 1)); this.save(); this.apply(); }

  // ---------------- Esc menu ----------------
  toggleMenu() {
    // Some browsers deliver the Esc that freed the mouse as a key press too: don't close what it just opened.
    if (this.menuOpen && performance.now() - (this.openedAt || 0) < 300) return;
    if (this.menuOpen) this.closeMenu(); else this.openMenu();
  }

  openMenu() {
    if (!this.on || !this.app.room) return;
    this.menuOpen = true;
    this.openedAt = performance.now();
    this.renderMenu();
    fade(this.el.menu, true);
    if (this.app.world) this.app.world.unlock();
  }

  closeMenu(resume = false) {
    if (!this.menuOpen) return;
    this.menuOpen = false;
    fade(this.el.menu, false);
    const w = this.app.world;
    if (resume && w && !w.mySeat() && !w.inputBlocked) {
      try { const p = w.canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* the browser wants a moment */ }
    }
  }

  renderMenu() {
    const a = this.app;
    const room = a.room;
    const me = room.players.find((p) => p.id === a.session.clientId);
    const table = me && me.table;
    const v = a.voice;
    const voiceLabel = !v || !v.enabled ? '🎤 Join voice' : !v.stream ? '🎧 Leave voice' : v.muted ? '🔇 Unmute' : '🎙️ Mute';
    const body = document.body.classList;
    const item = (act, label, cls = '', key = '') => `<button class="em-item ${cls}" data-m="${act}"><span>${label}</span>${key ? `<kbd>${key}</kbd>` : ''}</button>`;
    this.el.menu.innerHTML = `
      <div class="em-head">
        <div class="em-title">${esc(room.settings.lobbyName)}</div>
        <button class="em-code" data-m="invite" title="Copy the invite link">Code <b>${esc(room.code)}</b> · 📋 Copy invite</button>
      </div>
      <div class="em-list">
        ${item('resume', '▶ Resume', 'primary', 'Esc')}
        ${item('lobby', `👥 Players &amp; tables${body.contains('pin-lobby') ? ' (shown)' : ''}`)}
        ${item('voice', voiceLabel, v && v.enabled && !v.muted ? 'on' : '', v && v.enabled && v.stream ? 'K' : '')}
        ${item('map', '🧭 Map &amp; go to…', '', 'M')}
        ${item('photo', '📸 Photo mode', '', table ? '' : 'P')}
        ${table ? item('table', `📋 ${TABLES[table].short || TABLES[table].name} panel${body.contains('pin-table') ? ' (shown)' : ''}`) : ''}
        ${table === 'tycoon' ? item('cam', `🎥 Dice camera: ${a.world.autoCam ? 'on' : 'off'}`) : ''}
        ${table ? item('view', '🗺️ Overhead view', '', 'V') : ''}
        ${table === 'poker' ? item('lines', '🎙️ My voice lines') + item('board', '📋 Poker scoreboard') + item('tip', '🪙 Tip the dealer') : ''}
        ${CLUB.includes(table) ? item('rules', `📜 ${TABLES[table].name}: rules`) : ''}
        ${item('profile', '🏅 Profile &amp; locker')}
        ${a.wallet && a.wallet.refill ? item('refill', `👑 Refill ${fmt(a.wallet.refill)} Maka`) : ''}
        ${table ? '' : item('character', '🎨 Edit character')}
        ${item('settings', '⚙️ Settings')}
        ${item('help', '❔ Controls &amp; rules')}
        ${table ? item('stand', '🚶 Stand up', '', 'Q') : ''}
        ${item('leave', '🚪 Leave lobby', 'danger')}
      </div>
      <p class="em-foot">The game keeps running behind this menu.</p>`;
    this.el.menu.querySelectorAll('[data-m]').forEach((b) => {
      b.onclick = () => {
        const m = b.dataset.m;
        if (m === 'resume') { this.closeMenu(true); return; }
        const keep = ['voice', 'cam', 'lobby', 'table'].includes(m);
        if (!keep) this.closeMenu(false);
        this.onMenuAction(m);
        if (keep && this.menuOpen) setTimeout(() => this.menuOpen && this.renderMenu(), 60);
      };
    });
  }

  // ---------------- hold TAB ----------------
  showTab(on) {
    if (on === this.tabHeld) return;
    this.tabHeld = on;
    document.body.classList.toggle('tab-held', on);
    if (on) this.renderTab();
    fade(this.el.tab, on);
  }

  renderTab() {
    const a = this.app;
    const room = a.room;
    if (!room) return;
    const meId = a.session.clientId;
    const me = room.players.find((p) => p.id === meId);
    const table = me && me.table;
    const where = (p) => whereText(p.table);
    const cur = 'Maka'; // the wallet, not the Mitro Tycoon board's money
    const lobby = `<section><h4>👥 ${esc(room.settings.lobbyName)} <span class="muted">· ${esc(room.code)} · ${room.players.length} here</span></h4>
      <ul class="tb-list">${room.players.map((p) => `<li class="${p.connected ? '' : 'off'}">
        <span class="swatch-mini" style="background:${esc(p.avatar.top)}"></span>
        <span class="pname">${esc(p.name)}${p.id === meId ? ' <span class="muted">(you)</span>' : ''}</span>
        ${p.id === room.hostId ? '👑' : ''}${p.voice ? (a.hud.speaking.has(p.id) ? '🔊' : '🎙️') : ''}${p.smoke ? '🚬' : ''}
        <span class="muted small">${where(p)}</span></li>`).join('')}</ul></section>`;

    let tableHtml = '';
    if (table === 'tycoon') tableHtml = this.tabTycoon(a.board ? a.board.currency : cur);
    else if (table === 'poker') tableHtml = this.tabPoker(cur);
    else if (table === 'okey') tableHtml = this.tabOkey();
    else if (CLUB.includes(table)) tableHtml = `<section><h4>${TABLES[table].icon} ${TABLES[table].name}</h4>${a.clubHud.scores(table)}</section>${this.tabSummary()}`;
    const darts = a.darts && a.darts.game;
    const nearDarts = a.world && Math.hypot(a.world.me.x - 12.5, a.world.me.z + 0.8) < 7;
    if (!table && darts && (darts.players.some((p) => p.id === meId) || nearDarts)) tableHtml = this.tabDarts(darts);
    if (!tableHtml && !table) tableHtml = this.tabSummary();

    const w = a.wallet;
    const cigs = w ? (w.cigarettes || 0) + (w.packs || 0) * 20 : 0;
    const wallet = `<section><h4>👛 You</h4>
      <div class="tb-stats">
        ${w && w.maka !== null && w.maka !== undefined ? `<div><span>Maka (saved bankroll)</span><b>${fmt(w.maka)} ${esc(cur)}</b></div>` : ''}
        <div><span>Cigarettes left</span><b>🚬 ${cigs}</b></div>
        ${a.poker && a.poker.state && a.poker.state.me ? `<div><span>Poker: biggest pot</span><b>${fmt(a.poker.state.me.biggestPot)}</b></div><div><span>Hands won</span><b>${a.poker.state.me.handsWon} / ${a.poker.state.me.handsPlayed}</b></div>` : ''}
      </div></section>`;
    const feed = [...document.querySelectorAll('#feed .feed-line')].slice(-40).map((l) => `<div class="${l.className}">${l.innerHTML}</div>`).join('');
    this.el.tab.innerHTML = `
      <div class="tb-grid">
        <div class="tb-col">${lobby}${wallet}${a.progress ? a.progress.challengesHtml() : ''}</div>
        <div class="tb-col wide">${tableHtml}</div>
        <div class="tb-col"><section><h4>💬 Chat &amp; log</h4><div class="tb-feed">${feed || '<span class="muted">Nothing yet.</span>'}</div></section></div>
      </div>
      <div class="tb-foot">Release <kbd>TAB</kbd> to close</div>`;
    const f = $('.tb-feed', this.el.tab);
    if (f) f.scrollTop = f.scrollHeight;
  }

  tabTycoon(cur) {
    const g = this.app.hud.game;
    if (!g) return `<section><h4>🎲 ${NAMES.tycoon}</h4><p class="muted">Waiting for the game to start.</p></section>`;
    const rows = g.players.map((p) => {
      const props = g.props.filter((x) => x && x.owner === p.id).length;
      const turn = g.current === p.id && g.phase !== 'over';
      return `<tr class="${turn ? 'turn' : ''} ${p.bankrupt ? 'out' : ''} ${p.id === this.app.session.clientId ? 'me' : ''}">
        <td><i class="dot" style="background:${esc(p.color)}"></i>${esc(p.name)}${turn ? ' 🎲' : ''}</td>
        <td class="num">${p.bankrupt ? '—' : `${fmt(p.cash)} ${esc(cur)}`}</td>
        <td class="num">🏠 ${props}</td>
        <td>${p.bankrupt ? 'Bankrupt' : `${p.inJail ? '⛓️ Held ' : ''}${p.passes.length ? `🃏${p.passes.length}` : ''}`}</td></tr>`;
    }).join('');
    return `<section><h4>🎲 ${NAMES.tycoon} <span class="muted">· bank ${g.housesLeft} houses · ${g.villasLeft} villas</span></h4>
      <table class="score-table"><thead><tr><th>Player</th><th class="num">Cash</th><th class="num">Props</th><th></th></tr></thead><tbody>${rows}</tbody></table></section>`;
  }

  tabPoker(cur) {
    const s = this.app.poker && this.app.poker.state;
    if (!s) return '';
    const h = s.hand;
    const rows = s.seats.filter(Boolean).map((x) => {
      const tags = [s.dealer === x.seat ? 'D' : '', h && h.sbSeat === x.seat ? 'SB' : '', h && h.bbSeat === x.seat ? 'BB' : ''].filter(Boolean).map((t) => `<span class="ptag ${t === 'D' ? 'd' : ''}">${t}</span>`).join('');
      const turn = h && h.toActSeat === x.seat;
      return `<tr class="${turn ? 'turn' : ''} ${x.folded ? 'out' : ''} ${x.id === this.app.session.clientId ? 'me' : ''}">
        <td>${esc(x.name)} ${tags}</td><td class="num">${fmt(x.chips)}</td>
        <td>${x.folded ? 'Folded' : x.allIn ? '<b class="allin">ALL-IN</b>' : esc(x.last || '')}${x.bet ? ` · bet ${x.bet}` : ''}</td></tr>`;
    }).join('');
    const room = this.app.room;
    return `<section><h4>♠ Poker <span class="muted">· blinds ${s.blinds[0]}/${s.blinds[1]}${s.handNo ? ` · hand #${s.handNo}` : ''}${h ? ` · pot ${fmt(h.pot)}` : ''}</span></h4>
      <table class="score-table"><thead><tr><th>Seat</th><th class="num">Chips</th><th>Last</th></tr></thead><tbody>${rows}</tbody></table></section>
      <section><h4>📋 Poker night</h4>${scoreTableHtml(room.scoreboard ? room.scoreboard.rows : [], { me: this.app.session.clientId, esc })}</section>`;
  }

  tabOkey() {
    const s = this.app.okeyState;
    if (!s) return '';
    const r = s.round;
    const g = s.game;
    const rows = s.seats.map((x, k) => (x ? `<tr class="${r && s.phase === 'playing' && r.turn === k ? 'turn' : ''} ${x.id === this.app.session.clientId ? 'me' : ''}">
      <td>${esc(x.name)}</td><td class="num">${x.playing ? `${x.tiles} tiles` : ''}</td><td class="num">${x.score !== null && g && g.mode === 'classic' ? x.score : ''}</td></tr>` : '')).join('');
    const okeyId = r && r.okey ? r.okey.c * 13 + r.okey.n - 1 : null;
    return `<section><h4>🀄 Okey <span class="muted">· ${g ? (g.mode === 'maka' ? `Okey 101 · ${g.bet} Maka` : `Classic · round ${g.roundNo}`) : 'no game yet'}</span></h4>
      ${r ? `<div class="tb-okey">Okey ${tileHtml(okeyId, { cls: 'mini wild' })} Indicator ${tileHtml(r.indicator, { cls: 'mini' })} · 🀫 ${r.pile} left${r.pot ? ` · pot ${r.pot} Maka` : ''}</div>` : ''}
      <table class="score-table"><thead><tr><th>Player</th><th class="num">Rack</th><th class="num">Points</th></tr></thead><tbody>${rows}</tbody></table></section>`;
  }

  tabDarts(g) {
    const me = this.app.session.clientId;
    return `<section><h4>🎯 ${esc(g.title)} <span class="muted">· ${g.state === 'lobby' ? 'waiting to start' : g.state === 'over' ? 'game over' : g.mode === 'cricket' && g.roundLimit ? `round ${g.round}/${g.roundLimit}` : 'playing'}${g.fee ? ` · pot ${g.pot}` : ''}</span></h4>
      ${g.state === 'playing' ? `<div class="tb-darts">${DS.turnHtml(g, me)}</div>` : ''}
      ${g.state === 'over' ? `<div class="tb-okey">${DS.winnerText(g)}</div>` : ''}
      ${DS.scoreHtml(g, me)}</section>`;
  }

  tabSummary() {
    const line = (k, name) => `<div><span>${name}</span><b>${esc(placeLine(this.app, k))}</b></div>`;
    return `<section><h4>🏠 Tables</h4><div class="tb-stats">${Object.entries(TABLES).map(([k, T]) => line(k, `${T.icon} ${T.name}`)).join('')}${line('darts', '🎯 Darts')}</div>
      <p class="muted small"><kbd>M</kbd> opens the map: it can walk you to any table.</p></section>`;
  }

  // ---------------- emote wheel (hold B) ----------------
  buildWheel() {
    const n = this.emotes.length;
    this.el.wheel.innerHTML = `${this.emotes.map((k, i) => {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      return `<div class="ew-item" data-i="${i}" style="left:${50 + Math.cos(a) * 36}%;top:${50 + Math.sin(a) * 36}%"><span>${EMOTES[k].label.split(' ')[0]}</span><small>${EMOTES[k].label.split(' ').slice(1).join(' ')} <kbd>${i + 1}</kbd></small></div>`;
    }).join('')}<div class="ew-center">Move to pick<br><small>release <kbd>B</kbd></small></div>`;
  }

  /** B pressed: a quick tap is left to the game (B buys at Mitro Tycoon); holding it opens the wheel. */
  wheelKeyDown(onTap) {
    if (this.wheel) return;
    this.wheel = { open: false, v: { x: 0, y: 0 }, pick: -1, onTap, timer: setTimeout(() => this.openWheel(), WHEEL_HOLD_MS) };
  }

  openWheel() {
    const w = this.wheel;
    if (!w) return;
    w.open = true;
    w.center = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    if (this.app.world) this.app.world.lookBlocked = true;
    this.el.wheel.querySelectorAll('.ew-item').forEach((x) => x.classList.remove('on'));
    fade(this.el.wheel, true);
  }

  wheelMove(e) {
    const w = this.wheel;
    if (!w || !w.open) return;
    if (this.app.world && this.app.world.locked()) {
      w.v.x += e.movementX; w.v.y += e.movementY;
      const len = Math.hypot(w.v.x, w.v.y);
      if (len > 140) { w.v.x *= 140 / len; w.v.y *= 140 / len; }
    } else w.v = { x: e.clientX - w.center.x, y: e.clientY - w.center.y };
    const len = Math.hypot(w.v.x, w.v.y);
    const n = this.emotes.length;
    w.pick = len < 28 ? -1 : Math.round(((Math.atan2(w.v.y, w.v.x) + Math.PI / 2 + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2 / n)) % n;
    this.el.wheel.querySelectorAll('.ew-item').forEach((x) => x.classList.toggle('on', Number(x.dataset.i) === w.pick));
  }

  wheelKeyUp() {
    const w = this.wheel;
    if (!w) return;
    clearTimeout(w.timer);
    if (!w.open) { this.wheel = null; if (w.onTap) w.onTap(); return; }
    this.closeWheel(true);
  }

  closeWheel(play) {
    const w = this.wheel;
    if (!w) return;
    clearTimeout(w.timer);
    this.wheel = null;
    if (this.app.world) this.app.world.lookBlocked = false;
    fade(this.el.wheel, false);
    if (play && w.pick >= 0) this.onEmote(this.emotes[w.pick]);
  }

  // ---------------- chat lines ----------------
  /** A chat message (or a line from your table) shows faintly for 6 s, then fades. TAB shows the history. */
  flashLine(html, kind) {
    if (!this.on) return;
    const line = document.createElement('div');
    line.className = `cl-line ${kind}`;
    line.innerHTML = html;
    this.el.lines.appendChild(line);
    while (this.el.lines.children.length > 6) this.el.lines.firstChild.remove();
    setTimeout(() => line.classList.add('out'), CHAT_LINE_MS);
    setTimeout(() => line.remove(), CHAT_LINE_MS + 700);
  }

  // ---------------- mic ----------------
  /** A small mic in the corner, only while you talk or while you're muted. */
  setVoice(s) {
    const show = Boolean(s && s.enabled && !s.listenOnly && (s.muted || s.speaking));
    this.el.mic.textContent = s && s.muted ? '🔇' : '🎙️';
    this.el.mic.classList.toggle('muted', Boolean(s && s.muted));
    fade(this.el.mic, show);
  }

  // ---------------- first-time hints ----------------
  seenHints() {
    if (!this.seen) { try { this.seen = new Set(JSON.parse(localStorage.getItem(HINTS_KEY)) || []); } catch { this.seen = new Set(); } }
    return this.seen;
  }

  hint(key) {
    if (isMobile()) return; // these cards teach keys; phones have the Touch controls page in Help
    if (!HINTS[key] || this.hintKey === key || this.seenHints().has(key)) return;
    this.hintKey = key;
    const el = this.el.hint;
    el.innerHTML = `<div class="fh-text">${HINTS[key]}</div><button class="btn tiny" data-h="ok">Got it</button><button class="x" data-h="x" title="Don't show again">✕</button>`;
    el.querySelectorAll('[data-h]').forEach((b) => { b.onclick = () => this.dismissHint(); });
    fade(el, true);
  }

  dismissHint(forever = true) {
    if (!this.hintKey) return;
    if (forever) { const s = this.seenHints(); s.add(this.hintKey); localStorage.setItem(HINTS_KEY, JSON.stringify([...s])); }
    this.hintKey = null;
    fade(this.el.hint, false);
  }

  /** The hint for somewhere else isn't wanted any more (stood up, walked away): hide it, keep it for next time. */
  dropHint(key) { if (this.hintKey === key) this.dismissHint(false); }

  resetHints() { localStorage.removeItem(HINTS_KEY); this.seen = null; }

  // ---------------- labels over the 3D room ----------------
  addAnchor({ get, html, cls = '', ttl = 2600, key }) {
    if (!this.on) return null;
    if (key) this.anchors.filter((a) => a.key === key).forEach((a) => this.removeAnchor(a));
    const el = document.createElement('div');
    el.className = `anchor ${cls}`;
    el.innerHTML = html;
    this.el.anchors.appendChild(el);
    const a = { el, get, key, until: ttl ? performance.now() + ttl : 0 };
    this.anchors.push(a);
    this.placeAnchor(a);
    return a;
  }

  removeAnchor(a) {
    this.anchors = this.anchors.filter((x) => x !== a);
    a.el.classList.add('out');
    setTimeout(() => a.el.remove(), 400);
  }

  /** "Raise 60" over a player's head, fading after a moment. */
  bubble(id, text, kind = '') {
    const w = this.app.world;
    if (!w || !w.players.has(id)) return;
    this.addAnchor({
      key: `b:${id}`, cls: `bubble ${kind}`, html: esc(text), ttl: kind === 'win' ? 5000 : 2600,
      get: () => { const v = w.getHeadPosition(id); return v ? v.add(new THREE.Vector3(0, 0.42, 0)) : null; },
    });
  }

  /** A short label at a point in the room (darts scores). */
  floatAt(pos, html, { cls = '', ttl = 1800 } = {}) {
    const p = pos.clone();
    this.addAnchor({ html, cls: `float ${cls}`, ttl, get: () => p });
  }

  placeAnchor(a) {
    const w = this.app.world;
    const pos = w && a.get();
    if (!pos) { a.el.style.visibility = 'hidden'; return; }
    const cam = w.camera;
    const v = pos.clone().project(cam);
    const behind = v.z > 1 || cam.position.distanceTo(pos) > 14;
    a.el.style.visibility = behind ? 'hidden' : '';
    a.el.style.transform = `translate(${((v.x + 1) / 2) * window.innerWidth}px, ${((1 - v.y) / 2) * window.innerHeight}px) translate(-50%, -100%)`;
  }

  /** Every frame: move the labels with the room, retire old ones, keep the pot number up to date. */
  update() {
    if (!this.on || !this.app.world) return;
    const now = performance.now();
    this.anchors.slice().forEach((a) => {
      if (a.until && now > a.until) { this.removeAnchor(a); return; }
      this.placeAnchor(a);
    });
    this.updatePot();
  }

  updatePot() {
    const a = this.app;
    const w = a.world;
    const h = a.poker && a.poker.state && a.poker.state.hand;
    const near = w.nearPoker();
    const pot = h && h.pot > 0 && near && !w.poker.potLabels[0].sprite.visible ? h.pot : 0; // side pots have their own signs on the table
    if (!pot) { if (this.pot) { this.removeAnchor(this.pot); this.pot = null; } return; }
    if (!this.pot || !this.anchors.includes(this.pot)) {
      const at = w.poker.root.localToWorld(new THREE.Vector3(0, 0.9, 0.3));
      this.pot = this.addAnchor({ cls: 'pot', html: '', ttl: 0, get: () => at });
    }
    const text = `Pot ${fmt(pot)}`;
    if (this.pot && this.pot.text !== text) { this.pot.text = text; this.pot.el.textContent = text; }
  }
}
