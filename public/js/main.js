import NAMES from '/shared/names.js';
import { fontsReady } from './brand.js';
import PD from '/shared/progressData.js';
import { World } from './world.js';
import { surfacesOn } from './materials.js';
import { setDetail } from './geo.js';
import { prefs, setPref, onPref, isMobile, isTablet, isPhone, tip, haptic, onCellular, touchDevice, isIOS, isInstalled } from './device.js';
import * as shell from './appShell.js';
import { TouchControls } from './touch.js';
import { MobileHud } from './mobileHud.js';
import { Overview } from './overlay.js';
import { patch } from './diff.js';
import { AvatarStage } from './preview.js';
import { Hud } from './hud.js';
import { PokerHud, cornerFaceUp, setCornerFaceUp } from './pokerHud.js';
import { openBoardEditor } from './boardEditor.js';
import { OkeyHud } from './okeyHud.js';
import { Voice } from './voice.js';
import { EMOTES } from './avatar.js';
import { renderCustomizer, loadProfile, saveProfile } from './customizer.js';
import * as sfx from './sfx.js';
import * as audio from './audio.js';
import { ROOM_THEMES } from './room.js';
import { suggested } from './interior.js';
import { DRINKS } from './drinks.js';
import { scoreTableHtml } from './chalkboard.js';
import { LinePlayer, mountRecorder, getLines, hasAnyLine, announce, announcerEnabled, setAnnouncer } from './voiceLines.js';
import { Immersive } from './immersive.js';
import { isImmersive } from './ui.js';
import * as DS from './dartsScore.js';
import { LEVELS, ORDER } from './perf.js';
import { ClubHud, bjHint, setBjHint, autoTip, setAutoTip } from './clubHud.js';
import { CLUB_RULES } from './clubRules.js';
import { TABLES, CLUB } from './tableList.js';
import { PoolControls } from './poolHud.js';
import { clubFieldsHtml, readClubFields, openMap, walkToPlace, openPlaces, savedPlaces, setupMiniMap } from './clubMenus.js';
import { ProgressHud, showsOn, setShows } from './progressHud.js';
import { RaidHud } from './raid.js';
import { PhotoMode, openGallery } from './photo.js';
import { BetCard } from './tvs.js';
import { newYear, setTipsy, tipsyOn } from './mood.js';
import { sky } from './sky.js';
import { Menu, showLoading, rememberLobby } from './menu.js';
import { MenuScene } from './menuScene.js';
import { t } from './i18n.js';
import { Ambience } from './ambience.js';
import { openFull } from './mobileHud.js';
import { startSweets, setSweets, sweets } from './sweets.js';
import { setCast } from './posters.js';
import * as safe from './safety.js';
import { openLegal, FUN_NOTE } from './legal.js';
import LOOKS from '/shared/looks.js';

const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SESSION_KEY = 'makpub.session';
const LAST_ROOM_KEY = 'makpub.lastRoom';
const HOST_KEY = 'makpub.hostSettings';
const LOW = new URLSearchParams(location.search).has('lowgfx');
const EMOTE_KEYS = ['wave', 'dance', 'laugh', 'facepalm', 'cheer', 'clap'];
const VOLUME_KEY = 'makpub.volume';
const VOICE_ASKED_KEY = 'makpub.voiceLinesAsked';
/** The interior themes, for the host: the one that fits the time of year says so. */
const themeOptions = (now) => Object.entries(ROOM_THEMES).map(([k, T]) => `<option value="${k}" ${k === (now || 'classic') ? 'selected' : ''}>${T.label}${k === suggested() ? ' ❄️ (suggested)' : ''}</option>`).join('');
const VOLUMES = [['master', 'Master', 0.9], ['sfx', 'Sound effects', 0.85], ['vo', 'Character voices & announcer', 0.9], ['voice', 'Voice chat', 1], ['music', 'Menu music', 0.5]];

function loadVolumes() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(VOLUME_KEY)) || {}; } catch { /* defaults */ }
  const v = {};
  VOLUMES.forEach(([k, , d]) => { v[k] = Number.isFinite(saved[k]) ? saved[k] : d; audio.setVolume(k, v[k]); });
  return v;
}

function session() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY));
    if (s && s.clientId && s.secret) return s;
  } catch { /* new */ }
  const rand = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
  const s = { clientId: rand(), secret: rand() };
  localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  return s;
}

const app = {
  club: {}, // the newest state of each of the newer tables
  socket: io({ transports: ['websocket', 'polling'] }),
  session: session(),
  profile: loadProfile(),
  code: null,
  world: null,
  hud: null,
  poker: null,
  voice: null,
  room: null,
  monoSeq: 0,
  gotTycoon: false,
  images: new Map(),
  pending: {},
  volumes: loadVolumes(),
  lines: new LinePlayer(),
  peeking: false,
  float: null,
  okey: null,
  darts: null,
  dartsSeq: 0,
  okeySeq: 0,
  gotDarts: false,
  gotOkey: false,
  wallet: null,
  imm: null,
};

// ======================= MENU =======================
// Phones: fewer polygons from the start (the menu's character and the room share their shapes).
if (isMobile() && touchDevice()) setDetail(isPhone() ? 0.8 : 1);
const stage = new MenuScene($('#preview'));
const refreshStage = () => stage.set(app.profile.avatar, app.profile.image);
refreshStage();

const menuError = (msg) => { $('#menu-error').textContent = t(msg || ''); };
const requireName = () => {
  if (!app.profile.name.trim()) { menu.show('play'); menuError('Type your name first.'); $('#cz-name').focus(); return false; }
  return true;
};
const joinPayload = (extra = {}) => ({
  ...extra, clientId: app.session.clientId, secret: app.session.secret,
  diffs: isMobile(), name: app.profile.name.trim() || 'Player', avatar: app.profile.avatar, image: safe.picturesOk() ? app.profile.image : null,
  pictureRules: safe.picturesOk(), adult: safe.adult(), blocks: safe.blockedList().map((b) => b.id),
});
/** A shirt picture from before the rules for pictures: they come first. Without a yes you go in without it. */
const picturesAsked = async () => { if (app.profile.image) await safe.askPictures(); };

/** "Delete my account and data": everything on the server. Resolves to what went wrong, or null. */
const deleteAccount = () => new Promise((done) => { app.socket.emit('deleteAccount', { clientId: app.session.clientId, secret: app.session.secret, sure: 'DELETE' }, (r) => done(r.ok ? null : r.error)); });
const legal = (page) => openLegal(page, deleteAccount);

/** Settings: who you have blocked, with a way back. */
function blockedRows(box) {
  if (!box) return;
  const list = safe.blockedList();
  box.innerHTML = list.length ? `<ul class="rp-list">${list.map((b) => `<li><span>${esc(b.name || '?')}</span><button class="btn tiny" data-unblock="${esc(b.id)}">Unblock</button></li>`).join('')}</ul>` : '<p class="muted small">Nobody.</p>';
  box.querySelectorAll('[data-unblock]').forEach((b) => { b.onclick = () => { block(b.dataset.unblock, null); blockedRows(box); }; });
}
/** name: null unblocks. */
function block(id, name) {
  safe.setBlocked(id, name);
  if (!app.world || !app.room) return;
  emit('blocks', safe.blockedList().map((b) => b.id));
  showImage(id);
  onRoom(app.room);
}
/** The picture on somebody's shirt, unless you have blocked them. */
function showImage(id) { if (app.world) app.world.setImage(id, safe.isBlocked(id) ? null : app.images.get(id) || null); }

const join = async (code) => {
  sfx.unlockAudio();
  if (!requireName()) return;
  if (!code || code.length < 5) return menuError('Enter the 5-letter lobby code.');
  await picturesAsked();
  app.socket.emit('join', joinPayload({ code }), (res) => (res.ok ? enterRoom(res) : menuError(res.error)));
};
const volumesHtml = () => `<div class="vol-grid">${VOLUMES.map(([k, label]) => `
      <label class="vol"><span>${label}</span><input type="range" min="0" max="1" step="0.05" data-vol="${k}" value="${app.volumes[k]}"><b>${Math.round(app.volumes[k] * 100)}%</b></label>`).join('')}</div>`;
function bindVolumes(root) {
  root.querySelectorAll('[data-vol]').forEach((r) => {
    r.oninput = () => {
      const k = r.dataset.vol;
      app.volumes[k] = Number(r.value);
      audio.setVolume(k, app.volumes[k]);
      r.nextElementSibling.textContent = `${Math.round(app.volumes[k] * 100)}%`;
      localStorage.setItem(VOLUME_KEY, JSON.stringify(app.volumes));
    };
  });
}
const menu = new Menu(app, stage, {
  join, error: menuError,
  host: () => { sfx.unlockAudio(); if (requireName()) openHostSetup(); },
  boards: (start) => { sfx.unlockAudio(); openBoards(start); }, legal,
  settings: {
    blocked: blockedRows, volumes: volumesHtml, bindVolumes, device: () => deviceSettingsHtml(), bindDevice: (root) => bindDeviceSettings(root),
    get checks() { return [['Show other players’ victory moves', showsOn, setShows], ['Lollipops instead of cigarettes', () => sweets.on, setSweets],
      ['Tipsy: sway a little after three drinks', tipsyOn, setTipsy],
      ['Blackjack: show the basic strategy', bjHint, setBjHint], ['Tip the dealer automatically on big wins', autoTip, setAutoTip], ['Announcer reads out poker actions', announcerEnabled, setAnnouncer]]; },
  },
});
app.menu = menu;
const params = new URLSearchParams(location.search);
safe.ageGate().then(startSweets);
if (params.get('room')) { $('#join-code').value = params.get('room').toUpperCase(); menu.show('play', true); }

// ======================= PERFORMANCE OVERLAY (F3) =======================
/** FPS counter (Settings) or the full overlay (F3): fps, frame time, draw calls, memory, network. */
let perfShownAt = 0;
function renderPerfOverlay(force) {
  const el = $('#perf-overlay');
  const w = app.world;
  const on = app.perfFull || w.gfx.fps;
  el.classList.toggle('hidden', !on);
  document.body.classList.toggle('perf-on', Boolean(on)); // the Mitro Tycoon minimap moves down under it
  if (!on || !w.stats) return;
  const now = performance.now();
  if (!force && now - perfShownAt < 500) return;
  perfShownAt = now;
  const s = w.stats;
  if (!app.perfFull) { el.textContent = `${s.fps} fps`; return; }
  const r = w.renderer;
  const mem = performance.memory ? `${Math.round(performance.memory.usedJSHeapSize / 1048576)} MB` : 'n/a';
  const q = w.quality;
  el.innerHTML = `<b>${s.fps}</b> fps · ${s.avgMs.toFixed(1)} ms<br>${s.calls} draw calls · ${(s.tris / 1000).toFixed(0)}k triangles
    <br>${r.info.memory.textures} textures · ${r.info.memory.geometries} geometries · JS ${mem}
    <br>${s.netPerSec} network msgs/s · ${LEVELS[q.level].label}${q.mode === 'auto' ? ' (auto)' : ''} · ${Math.round((w.gfx.resolution === 'auto' ? q.scale : Number(w.gfx.resolution)) * 100)}% · ${w.players.size} players`;
}

// ======================= TYCOON BOARDS =======================
const boardAuth = () => ({ clientId: app.session.clientId, secret: app.session.secret, name: app.profile.name });
/** The board editor: from the main menu, or from the Mitro Tycoon table ("Put on the table" then works). */
function openBoards(start) {
  const inLobby = Boolean(app.world && app.code);
  if (inLobby) { app.world.inputBlocked = true; app.world.unlock(); }
  openBoardEditor({
    socket: app.socket,
    auth: boardAuth,
    start: start || (app.board && app.board.source && /^BRD-/.test(app.board.source) ? { code: app.board.source } : { template: 'tycoon' }),
    onUse: inLobby ? (from) => app.socket.emit('tableBoard', from, (res) => { if (!res.ok) toast(`⚠️ ${esc(res.error)}`, 'err'); else toast('🎲 The board is on the table.', 'good'); }) : null,
    onClose: () => { if (app.world) app.world.inputBlocked = false; },
  });
}

/** At the Mitro Tycoon table before a game: pick the board from templates, your boards or a share code. */
function openBoardPick() {
  openFloat('board-pick', `
    <div class="fp-head"><h3>🎨 ${NAMES.tycoon} board</h3><button class="x" data-close title="Close (Esc)">✕</button></div>
    <div class="bp-body"><p class="muted small">Loading…</p></div>`, { wide: true });
  app.socket.emit('boards', { op: 'list', ...boardAuth() }, (res) => {
    if (!app.float || app.float.kind !== 'board-pick') return;
    app.boardList = res.ok ? res : { mine: [], templates: [] };
    renderBoardPick();
  });
}
function renderBoardPick() {
  const f = app.float;
  if (!f || f.kind !== 'board-pick' || !app.boardList) return;
  const cur = app.board && app.board.source;
  const S = app.room.settings;
  const me = app.room.players.find((p) => p.id === app.session.clientId);
  const may = !app.room.tycoonStarted && (S.boardPicker === 'seated' ? me && me.table === 'tycoon' : app.room.hostId === app.session.clientId);
  const item = (src, name, sub) => `<li class="${cur === src ? 'on' : ''}"><span><b>${esc(name)}</b> <span class="muted small">${esc(sub)}</span></span>
    ${cur === src ? '<span class="muted small">on the table</span>' : `<button class="btn tiny" data-pick="${esc(src)}" ${may ? '' : 'disabled'}>Use</button>`}</li>`;
  $('.bp-body', f.el).innerHTML = `
    <p class="muted small">On the table now: <b>${esc(app.board.name || app.board.title)}</b>${app.board.by ? ` (picked by ${esc(app.board.by)})` : ''}.${/^BRD-/.test(cur || '') && !app.boardList.mine.some((b) => b.code === cur) ? ' <button class="linkish" id="bp-report">🚩 Report this board</button>' : ''}
      ${app.room.tycoonStarted ? 'A game is running: the board is locked until it ends.' : may ? 'Everyone in the lobby sees the change at once.' : S.boardPicker === 'seated' ? `Sit at the ${NAMES.tycoon} table to change it.` : 'Only the host can change it (House rules).'}</p>
    <h4>Templates</h4><ul class="bp-list">${app.boardList.templates.map((t) => item(`template:${t.id}`, t.name, 'template')).join('')}</ul>
    <h4>My boards</h4><ul class="bp-list">${app.boardList.mine.map((b) => item(b.code, b.name, b.code)).join('') || '<li class="muted small">None yet: make one in the board editor.</li>'}</ul>
    <div class="bp-code"><input id="bp-code" placeholder="Share code: BRD-XXXX" maxlength="8" aria-label="Share code" spellcheck="false"><button class="btn tiny" id="bp-code-go" ${may ? '' : 'disabled'}>Use this code</button></div>
    <div class="modal-btns"><button class="btn ghost" id="bp-edit">🎨 Open the board editor</button></div>`;
  if ($('#bp-report', f.el)) $('#bp-report', f.el).onclick = () => reportBoard(cur, app.board.name || app.board.title);
  f.el.querySelectorAll('[data-pick]').forEach((b) => {
    b.onclick = () => {
      const src = b.dataset.pick;
      app.socket.emit('tableBoard', src.startsWith('template:') ? { template: src.slice(9) } : { code: src }, (res) => { if (!res.ok) toast(`⚠️ ${esc(res.error)}`, 'err'); });
    };
  });
  $('#bp-code-go', f.el).onclick = () => {
    const code = $('#bp-code', f.el).value.trim().toUpperCase();
    app.socket.emit('tableBoard', { code }, (res) => { if (!res.ok) toast(`⚠️ ${esc(res.error)}`, 'err'); });
  };
  $('#bp-edit', f.el).onclick = () => { closeFloat(); openBoards(); };
}
function openHostSetup() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(HOST_KEY)) || {}; } catch { /* none */ }
  const opt = (vals, cur, fmt) => vals.map((v) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${fmt(v)}</option>`).join('');
  const box = $('#menu-modal .modal-box');
  box.innerHTML = `
    <h2>🏠 Host a lobby</h2>
    <p class="muted">Everyone can sit wherever they like. You can change most of this later in 🏠 House rules.</p>
    <div class="host-grid">
      <label class="field wide"><span>Lobby name</span><input id="h-name" maxlength="28" value="${esc(saved.lobbyName || `${app.profile.name.trim()}'s Game Night`)}"></label>
      <label class="field wide"><span>Who can come in</span><select id="h-public">${opt(['private', 'public'], saved.public ? 'public' : 'private', (v) => (v === 'private' ? '🔒 Private: only with the 5-letter code' : '🌍 Public: everybody can find it in the menu'))}</select></label>
      <label class="field wide"><span>Interior</span><select id="h-theme">${themeOptions(saved.theme)}</select></label>
      <div class="host-card m">
        <div class="hc-title">🎲 ${NAMES.tycoon}</div>
        <label class="field"><span>Starting money</span><select id="h-cash">${opt([1000, 1500, 2000, 3000, 5000], saved.startingCash || 2000, (v) => `${v} Maka${v === 2000 ? ' (usual)' : ''}`)}</select></label>
        <label class="field"><span>Passing payday pays</span><select id="h-go-salary">${opt([0, 150, 200, 300, 400], saved.goSalary ?? 0, (v) => (v ? `${v}` : `The board's own (250 on ${NAMES.tycoon})`))}</select></label>
        <label class="field"><span>Who picks the board</span><select id="h-board-pick">${opt(['host', 'seated'], saved.boardPicker || 'host', (v) => (v === 'host' ? 'The host' : 'Anyone at the table'))}</select></label>
        <p class="muted small">Property trading: auctions, rent, deals, up to 8 players. Play on ${NAMES.tycoon} or any board from the 🎨 board editor.</p>
      </div>
      <div class="host-card p">
        <div class="hc-title">♠ Texas Hold'em</div>
        <label class="field"><span>Buy-in</span><select id="h-buyin">${opt([500, 1000, 2000, 5000, 10000], saved.buyIn || 1000, (v) => `${v} Maka`)}</select></label>
        <label class="field"><span>Blinds</span><select id="h-blinds">${opt([0, 1, 2, 3], saved.blindsLevel ?? 0, (v) => ['5 / 10', '10 / 20', '25 / 50', '50 / 100'][v])}</select></label>
        <label class="field"><span>Rebuy waits (min)</span><input id="h-waits" value="${esc((saved.rebuyWaits || [5, 15, 30]).join(', '))}" title="Wait after the 1st, 2nd, 3rd rebuy… then it doubles (max 24 h)"></label>
      </div>
      <div class="host-card m">
        <div class="hc-title">🎯 Darts · 🚬 Bar</div>
        <label class="field"><span>Darts entry fee</span><select id="h-darts">${opt([0, 25, 50, 100, 250], saved.dartsFee || 0, (v) => (v ? `${v} Maka` : 'Off'))}</select></label>
        <label class="field"><span>Pack of cigarettes</span><select id="h-cig">${opt([20, 50, 100, 200], saved.cigPrice || 50, (v) => `${v} Maka`)}</select></label>
      </div>
      <div class="host-card p"><div class="hc-title">🎉 In the club</div>${[['entrances', 'Announce everyone who walks in'], ['happyHour', 'Happy hour about once an hour (double XP)'], ['outages', 'A power cut now and then (one minute by candlelight)'], ['tipsy', 'Three drinks make you tipsy (only how it looks)']].map(([k, label]) => `<label class="check-row"><input type="checkbox" data-life="${k}" ${saved[k] === false ? '' : 'checked'}> <span>${label}</span></label>`).join('')}</div>
      ${clubFieldsHtml(saved)}
    </div>
    <div class="modal-btns"><button class="btn ghost" id="h-cancel">Cancel</button><button class="btn primary big" id="h-go">Create lobby</button></div>`;
  $('#menu-modal').classList.remove('hidden');
  $('#h-cancel').onclick = () => $('#menu-modal').classList.add('hidden');
  $('#h-go').onclick = async () => {
    const settings = {
      public: $('#h-public').value === 'public',
      lobbyName: $('#h-name').value.trim(),
      startingCash: Number($('#h-cash').value),
      buyIn: Number($('#h-buyin').value),
      blindsLevel: Number($('#h-blinds').value),
      goSalary: Number($('#h-go-salary').value),
      boardPicker: $('#h-board-pick').value,
      theme: $('#h-theme').value,
      rebuyWaits: $('#h-waits').value.split(/[\s,;]+/).map(Number).filter((n) => Number.isFinite(n) && n >= 0),
      dartsFee: Number($('#h-darts').value),
      cigPrice: Number($('#h-cig').value),
      ...Object.fromEntries([...box.querySelectorAll('[data-life]')].map((c) => [c.dataset.life, c.checked])),
      ...readClubFields(box),
    };
    localStorage.setItem(HOST_KEY, JSON.stringify(settings));
    $('#h-go').disabled = true;
    await picturesAsked();
    app.socket.emit('create', joinPayload({ settings }), (res) => {
      $('#menu-modal').classList.add('hidden');
      if (res.ok) enterRoom(res); else menuError(res.error);
      if (res.ok && savedPlaces().length) emit('spyLocations', { list: savedPlaces() });
    });
  };
}

// ======================= ROOM =======================
function act(type, data, onOk) {
  app.socket.emit('action', { type, data }, (res) => {
    if (!res.ok) app.hud.toast(`⚠️ ${esc(res.error)}`, 'err');
    else if (onOk) onOk();
  });
}
function emit(event, data, cb) { app.socket.emit(event, data, cb || (() => {})); }
const toast = (m, k) => app.hud && app.hud.toast(m, k);

function sitAt(table, seat) {
  emit('sit', { table, seat }, (res) => { if (!res.ok) toast(`⚠️ ${esc(res.error)}`, 'err'); });
}
function sitAny(table) {
  const taken = new Set(app.room.players.filter((p) => p.table === table).map((p) => p.seat));
  const order = { okey: [0, 2, 1, 3], liars: [0, 2, 1, 3], blackjack: [3, 2, 4, 1, 5, 0, 6], werewolf: [0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15] }[table] || [0, 4, 2, 6, 1, 5, 3, 7];
  const seat = order.find((s) => !taken.has(s));
  if (seat === undefined) return toast('That table is full.', 'err');
  sitAt(table, seat);
}
function stand(then) { emit('stand', null, (res) => { if (!res.ok) toast(`⚠️ ${esc(res.error)}`, 'err'); else if (typeof then === 'function') then(); }); }
function emote(name) { app.socket.emit('emote', name); }

/**
 * The Mitro Tycoon board changed (picked at the table, or the game's own board on joining): names,
 * prices and the currency in the HUD, and the 3D board on the table.
 */
function applyBoard(board, { quiet = false } = {}) {
  const prev = app.board;
  app.board = board;
  if (app.hud) {
    app.hud.board = board;
    if (app.room) app.hud.setRoom(app.room); // the lobby panel names the board
    if (!app.hud.game && app.hud.el.actions) app.hud.renderActions(); // and so does the Start pill
  }
  if (app.world) { app.world.board = board; app.world.tycoon.setBoard(board); }
  if (!quiet && prev && board.by && board.source !== prev.source && app.hud) toast(`🎨 ${esc(board.by)} put <b>${esc(board.name)}</b> on the ${NAMES.tycoon} table`, 'good');
  if (app.float && app.float.kind === 'board-pick') renderBoardPick();
}

function enterRoom(res) {
  app.code = res.code;
  if (app.world) { applyBoard(res.board, { quiet: true }); } else app.board = res.board;
  localStorage.setItem(LAST_ROOM_KEY, res.code);
  const keep = new URLSearchParams(location.search);
  keep.set('room', res.code);
  history.replaceState(null, '', `?${keep}`);
  document.title = `${NAMES.game} · ${res.code}`;
  if (app.world || app.entering) return; // reconnect
  app.entering = true;
  const loading = showLoading();
  Promise.all([loading.painted, fontsReady()]).then(() => { buildRoom3D(res, loading); app.entering = false; });
}

/** Everything in the room is made here, in one go: the loading screen is already up. */
function buildRoom3D(res, loading) {
  $('#menu').classList.add('hidden');
  $('#hud').classList.remove('hidden');
  document.documentElement.classList.add('in-room');
  app.menu.stop();
  app.lines.lazy = isMobile();

  app.world = new World($('#scene'), {
    board: res.board,
    theme: (app.pending.room && app.pending.room.settings.theme) || 'classic',
    low: LOW,
    mobile: isMobile() && touchDevice() || new URLSearchParams(location.search).has('phonegfx') ? { tablet: isTablet() } : null,
    onHover: (i, x, y) => app.hud && app.hud.hoverBoard(i, x, y),
    onLocalMove: (t) => app.socket.volatile.emit('move', t),
    onPrompt: (html) => { const el = $('#sit-prompt'); el.innerHTML = html || ''; el.classList.toggle('hidden', !html); },
  });
  app.world.setLocal(app.session.clientId);
  app.hud = new Hud({
    board: res.board, me: app.session.clientId, act, emit, onEditCharacter: openCharacterEditor, onLeave: leave, onSitAny: sitAny,
    onGift: (id) => openGift(id, true), onDarts: () => openDartsPanel(), onHouseRules: () => openHouseRules(), onChangeBoard: () => openBoardPick(),
    onReport: (id) => report(id), onGoTo: (t) => goThere(t), clubState: (t) => app.club[t],
  });
  app.okey = new OkeyHud({
    me: app.session.clientId, emit, toast, onRack: (rows) => app.world.okey.setMyRack(rows), onStand: () => stand(),
    onSetup: () => app.mobile.openPanel('okey'), onConfirm: (title, html, yes) => app.hud.confirm(title, html, yes, { ok: 'Finish', kind: 'primary' }),
    onRules: () => openOkeyRules(), onScores: () => openFloat('okey-scores', `<div class="fp-head"><h3>📋 Okey score sheet</h3><button class="x" data-close title="Close (Esc)">✕</button></div>${app.imm.tabOkey()}`),
  });
  app.hud.onModal = (open) => { app.world.inputBlocked = open; if (open) app.world.unlock(); };
  app.poker = new PokerHud({
    me: app.session.clientId, currency: 'Maka', emit, toast, // poker chips are the Maka wallet, whatever the board says
    onPeek: (on) => setPeek(on), onVoiceLines: () => openVoicePanel(), onScoreboard: () => openScoreboard(), onTip: () => openTip(),
  });
  setupClub();
  app.progress = new ProgressHud(app);
  app.raid = new RaidHud(app, { toast, openFloat, closeFloat });
  app.photo = new PhotoMode(app, { toast, emit });
  app.bets = new BetCard(app, { toast, emit });
  if (app.pending.bets) { app.bets.set(app.pending.bets); app.pending.bets = null; }
  app.world.fame.onFetch = (id, cb) => emit('photo', { op: 'get', id }, (r) => cb(r.ok ? r.image : null));
  app.world.mood.onIdle = (on) => emit('asleep', { on });
  if (app.pending.fame) { app.world.fame.set(app.pending.fame); app.pending.fame = null; }
  if (app.pending.raid) { app.raid.message(app.pending.raid); app.pending.raid = null; }
  app.world.onBouncer = (text) => toast(`💎 “${esc(text)}”`);
  app.world.lines = app.lines;
  app.world.onAnnounce = (text) => announce(text);
  app.world.onFlickNote = (text) => toast(text, 'good');
  app.world.onDartThrow = (data) => {
    app.socket.emit('darts', { type: 'throw', data }, (r) => { if (!r.ok) toast(`⚠️ ${esc(r.error)}`, 'err'); });
  };
  app.world.onDartsTurn = () => { sfx.play('turn'); haptic('turn'); if (!app.world.stance) toast(tip('🎯 Your throw! Step up to the line (<kbd>E</kbd>).', '🎯 Your throw! Tap the darts line.'), 'good'); };
  setupImmersive();
  app.voice = new Voice({ socket: app.socket, world: app.world, myId: app.session.clientId, onState: renderVoiceButton });
  setupMobile();
  // Every frame the listener follows your head; voices follow their speakers.
  app.socket.onAny(() => { if (app.world.stats) app.world.stats.net += 1; });
  if (app.socket.onAnyOutgoing) app.socket.onAnyOutgoing(() => { if (app.world.stats) app.world.stats.net += 1; });
  app.world.onFrame = (dt) => {
    app.photo.update(dt);
    if (app.pool) { app.world.poolFollow = app.pool.follow; app.pool.update(performance.now(), dt || 0.016); }
    renderPerfOverlay();
    audio.update(app.world.listenerPose()); app.voice.update(); flushHud(); renderDartMeter();
    app.imm.update();
    app.world.okey.setTimer(isImmersive() && myTable() === 'okey' ? app.okey.timerFrac() : null);
    if (app.world.stance && isImmersive()) app.imm.hint('darts');
  };
  setInterval(() => { renderDartsHud(); }, 500);

  // Emote bar
  $('#emote-bar').innerHTML = EMOTE_KEYS.map((k, i) => `<button class="emo" data-emote="${k}" title="${EMOTES[k].label} (${i + 1})">${EMOTES[k].label.split(' ')[0]}</button>`).join('');
  $('#emote-bar').querySelectorAll('[data-emote]').forEach((b) => { b.onclick = () => emote(b.dataset.emote); });

  if (app.pending.room) onRoom(app.pending.room);
  app.images.forEach((img, id) => showImage(id));
  if (app.pending.tycoon !== undefined) onTycoon(app.pending.tycoon);
  if (app.pending.poker) onPoker(app.pending.poker);
  if (app.pending.darts) onDarts(app.pending.darts);
  if (app.pending.okey) onOkey(app.pending.okey);
  CLUB.forEach((n) => { if (app.club[n]) onClub(n, app.club[n]); });
  if (app.pending.chat) { app.hud.historyLoaded = true; app.loadingHistory = true; app.pending.chat.filter((m) => !safe.isBlocked(m.id)).forEach((m) => app.hud.addChat(m)); app.loadingHistory = false; }
  uploadVoiceLines();
  app.world.start();
  loading.to(0.7);
  const t0 = performance.now();
  const wait = setInterval(() => {
    loading.to(Math.min(0.96, 0.7 + (performance.now() - t0) / 40000));
    if (!app.world.ready && !isMobile()) return; // (phones have “Tap to start” from here on)
    clearInterval(wait);
    loading.done();
  }, 120);
  setInterval(() => app.hud.setSpeaking(app.voice.speakingIds()), 400);
  setTimeout(() => (isImmersive() ? app.imm.hint('room') : toast(tip('👋 Walk up to a table and press <kbd>E</kbd> to sit. Press <kbd>1</kbd>–<kbd>6</kbd> for emotes.', '👋 Tap a chair to walk there and sit down.'))), isMobile() ? 2500 : 800);
}

// ======================= PHONES =======================
/** Touch controls, the phone HUD, "tap to start", and what happens when the app goes to the background. */
function setupMobile() {
  app.overview = new Overview(app);
  const useHit = (h) => {
    const w = app.world;
    if (h.type === 'player') {
      if (h.dist <= 2.2 || myTable()) { openGift(h.id); return; }
      if (h.dist < 6) w.walkTo(h.x, h.z, () => openGift(h.id), { reach: 1.4 });
      return;
    }
    if (h.dist > 4.6) { toast('👣 A bit closer, then tap it.'); return; }
    haptic('tap');
    const act = {
      seat: () => sitAt(h.table, h.seat),
      bar: () => (myDrink() ? openShop('bar') : openDrinkMenu()),
      machine: () => openShop('machine'),
      darts: () => dartsKey(),
    }[h.type];
    const there = h.type === 'seat' ? h.dist < 1.2 : h.dist < 0.4;
    if (there || !w.walkTo(h.x, h.z, act)) act();
  };
  app.mobile = new MobileHud({
    app, overview: app.overview, emote, closeFloat, menu: openMenu, useNearby,
    voice: () => toggleVoice(), talk: (on) => app.voice.toggleMute(!on),
    drink: (op) => drink(op), smoke: (op) => emit('smoke', { op }),
    giveNearby: () => { const id = app.world.lookTarget(3); if (id) openGift(id); else toast('🤝 Tap somebody to give them a cigarette.'); },
    stepBack: () => app.world.setStance(false), steady: () => app.world.steady(),
    chat: (text) => emit('chat', text),
    drinkEmoji: () => { const d = myDrink(); return d ? DRINKS[d.type].emoji : null; },
    smoking: () => amSmoking(),
  });
  app.hud.onChatLine = (m) => app.mobile.addChat(m.sys ? '' : m.name, m.text);
  app.touch = new TouchControls(app.world, {
    use: useHit,
    hold: (space, x, y) => app.hud.hover(space, x, y),
    holdEnd: () => app.hud.hover(-1),
    doubleTap: () => toggleView(),
    drag: (x, y, dx, dy, f) => Boolean(app.pool && app.pool.active() && app.pool.touchDrag(x, y, dx, dy, f)),
    dragEnd: (f, cancelled) => { if (app.pool) app.pool.touchEnd(f, cancelled); },
    busy: () => Boolean(app.pool && app.pool.pull),
    seatedTap: (x, y) => {
      if (myTable() === 'pool') return Boolean(app.pool && app.pool.touchTap(x, y));
      if (myTable() !== 'okey') return false;
      const O = app.world.okey;
      const me = O.mySeat;
      const near = (v, r) => { const p = v && app.world.onScreen(v); return p && Math.hypot(p.x - x, p.y - y) < r; };
      const spot = (k) => O.root.localToWorld(O.discardSpot(k));
      if (near(O.pileWorld(), 60)) return app.okey.tableTap('pile');
      const left = [1, 2, 3].map((k) => (me - k + 4) % 4).find((k) => app.okey.state.round && app.okey.state.round.active.includes(k));
      if (left !== undefined && near(spot(left), 44)) return app.okey.tableTap('left');
      if (me >= 0 && near(spot(me), 44)) return app.okey.tableTap('discard');
      return false;
    },
    topSwipe: () => app.overview.show(),
    anyTouch: () => app.mobile.anyTouch(),
  });
  app.world.quality.onThermal = () => toast('❄️ Lowered graphics to keep your phone cool');
  $('#darts-hud').addEventListener('click', () => { if (isMobile()) $('#darts-hud').classList.toggle('full'); });
  app.checkRotate = shell.watchOrientation();
  if (isMobile()) shell.tapToStart({ ready: () => app.world.ready, onStart: () => { sfx.unlockAudio(); audio.unlock(); } });
  shell.watchVisibility({
    onHide: () => { if (isMobile() && !(app.voice && app.voice.enabled)) audio.pause(); },
    onShow: (away) => { audio.resume(); if (away > 4000) checkConnection(); },
  });
}

/** Back from the background: a phone may have quietly dropped the connection. Ask, and reconnect if nobody answers. */
function checkConnection() {
  const s = app.socket;
  if (!s.connected) { s.connect(); return; }
  const timer = setTimeout(() => { s.disconnect(); s.connect(); }, 2500);
  s.emit('hello', null, () => clearTimeout(timer));
}

/** ☰ on phones: everything that isn't needed all the time. */
function openMenu() {
  const table = myTable();
  const w = app.wallet || {};
  const cigs = (w.cigarettes || 0) + (w.packs || 0) * 20;
  const V = app.voice;
  const item = (id, icon, label, cls = '') => `<button class="mm-item ${cls}" data-m="${id}"><span>${icon}</span>${label}</button>`;
  const f = openFloat('menu', `
    <div class="mm-head"><div><b>${esc(app.room.settings.lobbyName)}</b><span class="muted">Code <b class="code">${app.code}</b>${w.maka !== undefined && w.maka !== null ? ` · 👛 ${Number(w.maka).toLocaleString('en-US')} · 🚬 ${cigs}` : ''}</span></div><button class="btn primary" data-m="invite">Invite</button></div>
    <div class="mm-grid">
      ${table ? item('stand', '🚶', 'Stand up') : ''}
      ${table === 'poker' ? item('panel-poker', '♠', 'Poker table') : table === 'okey' ? item('panel-okey', '🀄', 'Okey table') : table === 'tycoon' && app.hud.game ? item('panel-tycoon', '🎲', `${NAMES.tycoon} players`) : ''}
      ${TABLES[table] && CLUB.includes(table) ? item('panel-club', TABLES[table].icon, `${TABLES[table].name}: scores`) : ''}
      ${table === 'poker' ? item('tip', '🪙', 'Tip the dealer') : ''}
      ${item('map', '🧭', 'Map & go to…')}
      ${item('photo', '📸', 'Photo mode')}
      ${table ? item('view', '🗺️', app.world.tableView ? 'Seat view' : 'View from above') : ''}
      ${item('panel-lobby', '👥', 'Players & tables')}
      ${item('voice', V.enabled ? '🔇' : '🎤', V.enabled ? 'Leave voice' : 'Join voice')}
      ${!amSmoking() ? item('light', '🚬', 'Light up') : ''}
      ${table ? '' : item('character', '🎨', 'Character')}
      ${item('profile', '🏅', 'Profile')}
      ${w.refill ? item('refill', '👑', `Refill ${Number(w.refill).toLocaleString('en-US')}`) : ''}
      ${item('panel-log', '📜', 'Chat & log')}
      ${table === 'tycoon' ? item('cam', '🎥', `Dice camera ${app.world.autoCam ? 'on' : 'off'}`) : ''}
      ${item('settings', '⚙️', 'Settings')}
      ${item('help', '❔', 'Help')}
      ${item('leave', '🚪', 'Leave', 'danger')}
    </div>`);
  const go = {
    invite: async () => {
      const url = `${location.origin}/?room=${app.code}`;
      try { if (navigator.share) await navigator.share({ title: NAMES.game, text: `Join my game night, code ${app.code}`, url }); else { await navigator.clipboard.writeText(url); toast('📋 Invite link copied'); } } catch { /* closed the share sheet */ }
    },
    stand: () => stand(), view: () => toggleView(), light: () => smokeKey(), character: () => openCharacterEditor(), profile: () => app.progress.open(openFloat), map: () => showMap(), photo: () => app.photo.open(), tip: () => openTip(), refill: () => refill(),
    voice: () => (V.enabled ? V.disable() : toggleVoice()),
    cam: () => $('#btn-cam').click(), settings: () => openSettings(), help: () => app.hud.showHelp(), leave: () => $('#btn-leave').click(),
  };
  f.el.querySelectorAll('[data-m]').forEach((b) => {
    b.onclick = () => {
      const m = b.dataset.m;
      closeFloat();
      if (m.startsWith('panel-')) app.mobile.openPanel(m.slice(6)); else go[m]();
    };
  });
}

/** The nearest thing you can use (E on a keyboard, the round button on a phone). */
function useNearby() {
  const w = app.world;
  if (w.nearSeat) sitAt(w.nearSeat.table, w.nearSeat.seat);
  else if (w.nearBar) openDrinkMenu();
  else if (w.nearCat) emit('petCat', null, (r) => { if (!r.ok) toast(`🐈 ${esc(r.error)}`, 'err'); });
  else if (w.nearWheel) app.progress.spin();
  else if (w.nearLocker) app.raid.openLocker();
  else if (w.nearFame) openGallery(app, openFloat, emit, toast);
  else if (w.nearMachine) openShop('machine');
  else if (w.nearOche || w.stance) dartsKey();
  else return false;
  return true;
}
function dartsKey() {
  const g = dartsGame();
  if (g && g.state === 'playing' && g.turn === app.session.clientId) app.world.setStance(true);
  else openDartsPanel();
}

function myTable() {
  const me = app.room && app.room.players.find((p) => p.id === app.session.clientId);
  return me ? me.table : null;
}

function onRoom(room) {
  const wasStarted = app.room && app.room.tycoonStarted;
  const hadRoom = Boolean(app.room && app.world);
  const tableBefore = hadRoom ? myTable() : null;
  // Somebody you have blocked is the usual character to you, without their recorded lines.
  room.players = room.players.map((p) => (safe.isBlocked(p.id) ? { ...p, avatar: LOOKS.DEFAULT, lines: {} } : p));
  app.room = room;
  setCast(room.pack && room.pack.posters);
  if (room.settings && app.code) rememberLobby(app.code, room.settings.lobbyName);
  if (!app.world) { app.pending.room = room; return; }
  if (room.settings) app.world.setTheme(room.settings.theme);
  app.lines.sync(room.code, room.players);
  if (room.trays) app.world.setTrays(room.trays);
  // The server books a hand at once: the scores wait until the dealer has turned the cards.
  const P = app.world && app.world.poker;
  if (room.scoreboard && P && P.view && P.view !== P.state) { app.laterBoard = room.scoreboard; room.scoreboard = app.shownBoard || room.scoreboard; } else app.laterBoard = null;
  app.shownBoard = room.scoreboard;
  if (room.scoreboard) {
    app.world.setScoreboard(`POKER NIGHT \u2013 ${room.settings.lobbyName}`, room.scoreboard.rows);
    if (app.float && app.float.kind === 'board') renderScoreboard();
  }
  if (hadRoom && room.tycoonStarted && !wasStarted) {
    const n = room.players.filter((p) => p.table === 'tycoon').length;
    toast(`🎲 Let's play! ${n} players · ${room.settings ? room.settings.startingCash : 2000} ${esc(app.board.currency)} each`, 'good');
  }
  app.world.setRoomPlayers(room.players);
  app.progress.start(room.life);
  app.raid.room(room.players);
  app.progress.nemesis();
  app.hud.setRoom(room);
  funNote();
  app.poker.setActive(myTable() === 'poker');
  app.okey.setActive(myTable() === 'okey');
  app.clubHud.setActive(CLUB.includes(myTable()) ? myTable() : null);
  if (room.settings) app.world.club.setLook(room.settings.dealerLook);
  voiceRule();
  if (myTable() && app.world.stance) app.world.setStance(false);
  renderWallet();
  app.voice.reconcile(room.players);
  if (hadRoom && myTable() !== tableBefore) setPeek(false);
  if (myTable() === 'poker' && tableBefore !== 'poker') {
    app.lines.warm(room.players.filter((p) => p.table === 'poker').map((p) => p.id));
    if (!isMobile()) askForVoiceLines(); // phones: in Settings, so nothing pops up over the table
  }
  if (myTable() === 'okey' && tableBefore !== 'okey' && isMobile()) app.world.me.pitch = -0.78; // the table above the rack
  if (hadRoom && myTable() !== tableBefore) {
    if (tableBefore) app.imm.dropHint(tableBefore);
    if (myTable()) { app.imm.dropHint('room'); app.imm.hint(myTable()); app.progress.grudge(myTable()); }
  }
}

/** The small print at every table where Maka is at stake. */
function funNote() {
  const S = app.room.settings, T = myTable();
  const on = T === 'poker' || T === 'blackjack' || (T === 'okey' && app.okeyState && app.okeyState.game && app.okeyState.game.mode === 'maka') || (T === 'liars' && S.liarsFee > 0) || (T === 'pool' && S.poolFee > 0);
  const el = $('#fun-note');
  el.classList.toggle('hidden', !on);
  if (on && !el.textContent) el.textContent = FUN_NOTE;
}

function onTycoon(state) {
  if (!app.world) { app.pending.tycoon = state; return; }
  if (!state) { app.world.syncTycoon(null, [], false); app.hud.setGame(null); return; }
  const fresh = state.events.filter((e) => e.seq > app.monoSeq);
  const initial = !app.gotTycoon;
  app.gotTycoon = true;
  if (state.events.length) app.monoSeq = Math.max(app.monoSeq, state.events[state.events.length - 1].seq);
  // Skip the animations when the tab is in the background or a backlog arrives after a reconnect,
  // otherwise every missed roll would replay one after another.
  const backlog = fresh.filter((e) => e.t === 'dice').length > 2;
  const animate = !initial && !document.hidden && !backlog;
  app.hud.animEndsAt = app.world.syncTycoon(state, fresh, animate);
  // Hold HUD updates (log lines, buy prompts, toasts) until the dice and the token have landed,
  // so the result isn't spoiled before you see it on the board. Auctions run on a timer: never held.
  if (!animate || state.auction || (!app.world.isBusy() && !app.hudQueue)) {
    const held = app.hudQueue ? app.hudQueue.fresh : [];
    app.hudQueue = null;
    app.hud.setGame(state, [...held, ...fresh], initial);
    return;
  }
  const q = app.hudQueue || { fresh: [], since: performance.now() };
  q.state = state;
  q.fresh.push(...fresh);
  app.hudQueue = q;
}

function flushHud() {
  const q = app.hudQueue;
  if (!q) return;
  if (app.world.isBusy() && performance.now() - q.since < 15000) return;
  app.hudQueue = null;
  app.hud.setGame(q.state, q.fresh, false);
}

function onPoker(state) {
  if (!app.world) { app.pending.poker = state; return; }
  app.world.poker.sync(state, app.session.clientId); // plays the dealer's steps, then shows the state (setupPoker)
}

/** The poker screen follows the table: it shows a state once the dealer has played everything that led to it. */
function setupPokerTable() {
  const P = app.world.poker;
  let played = [];
  const event = P.onEvent;
  P.onEvent = (ev) => { played.push(ev); event(ev); };
  P.onView = (v) => {
    const fresh = played;
    played = [];
    app.world.onPokerView(v);
    app.poker.setState(v, fresh, (html) => app.hud.addFeed(html, 'log', 'poker'), v === P.view ? P.viewAt : performance.now());
    if (app.peeking && myTable() === 'poker' && !app.poker.peekable()) setPeek(false);
    else if (app.peekHeld && !app.peeking && myTable() === 'poker' && app.poker.peekable()) setPeek(true); // Space was already down when the cards came
    autoTipPoker(v);
    if (app.laterBoard && v === P.state) {
      app.room.scoreboard = app.shownBoard = app.laterBoard;
      app.laterBoard = null;
      app.world.setScoreboard(`POKER NIGHT \u2013 ${app.room.settings.lobbyName}`, app.room.scoreboard.rows);
    }
  };
}

/** "Tip automatically on big wins": once a hand, 5, 10 or 25 Maka. */
function autoTipPoker(v) {
  const won = v.phase === 'showdown' && v.hand && v.hand.results && v.hand.results.winners.find((w) => w.id === app.session.clientId);
  if (!won || !autoTip() || myTable() !== 'poker' || app.tippedHand === v.handNo) return;
  app.tippedHand = v.handNo;
  const me = v.seats.find((s) => s && s.id === app.session.clientId);
  const net = won.amount - (me ? me.total : 0);
  if (net < v.blinds[1] * 20) return;
  tipDealer(net >= v.blinds[1] * 100 ? 25 : net >= v.blinds[1] * 50 ? 10 : 5);
}
function openTip() {
  const f = openFloat('tip', `<div class="fp-head"><h3>🪙 Tip the dealer</h3><button class="x" data-close title="Close" aria-label="Close">✕</button></div>
    <div class="cb-row">${[5, 10, 25].map((n) => `<button class="btn" data-tip="${n}">${n} Maka</button>`).join('')}</div>
    <label class="check-row"><input type="checkbox" id="tip-auto" ${autoTip() ? 'checked' : ''}> Tip automatically on big wins</label>`);
  f.el.querySelectorAll('[data-tip]').forEach((b) => { b.onclick = () => { closeFloat(); tipDealer(Number(b.dataset.tip)); }; });
  $('#tip-auto', f.el).onchange = (e) => setAutoTip(e.target.checked);
}
const tipDealer = (amount) => emit('tip', { amount }, (r) => { if (!r.ok) toast(`⚠️ ${esc(r.error)}`, 'err'); });

// ======================= PEEKING =======================
/** Hold Space (or press the cards) to look at your hole cards. Only "peeking on/off" goes to the server. */
function setPeek(on) {
  app.peekHeld = Boolean(on);
  const table = myTable();
  const want = Boolean(on) && Boolean(app.poker) && (table === 'poker' ? app.poker.peekable() : app.world.club.canPeek(table));
  if (want === app.peeking) return;
  app.peeking = want;
  if (table === 'poker' || !want) app.poker.setPeek(want);
  app.world.setPeek(app.session.clientId, want);
  if (app.clubHud) app.clubHud.render();
  app.socket.emit('peek', want);
}

// ======================= DRINKS =======================
function drink(op, type) {
  app.socket.emit('drink', { op, type }, (res) => {
    if (!res.ok) { toast(`⚠️ ${esc(res.error)}`, 'err'); return; }
    if (op === 'get') toast(`${DRINKS[type].emoji} Cheers! ${tip('<kbd>G</kbd> to sip · <kbd>X</kbd> to put it down', 'Tap it to sip, hold it to put it down')}`, 'good');
  });
}
function myDrink() {
  const me = app.room && app.room.players.find((p) => p.id === app.session.clientId);
  return me ? me.drink : null;
}

function openDrinkMenu() {
  if (myDrink()) { openShop('bar'); toast(tip('One drink at a time (<kbd>X</kbd> puts yours down). The bartender sells cigarettes too.', 'One drink at a time. The bartender sells cigarettes too.')); return; }
  openFloat('drinks', `
    <div class="fp-head"><h3>🍸 The bar</h3><button class="x" data-close title="Close (Esc)">✕</button></div>
    <p class="muted small">Drinks are on the house. One at a time.</p>
    <div class="drink-grid">${Object.entries(DRINKS).map(([k, d]) => `<button class="drink-btn" data-drink="${k}"><span class="de">${d.emoji}</span><b>${d.name}</b><span class="muted small">${d.note}</span></button>`).join('')}</div>
    ${tip('<p class="muted small"><kbd>G</kbd> sip · <kbd>X</kbd> put it down or throw it away · take it to a table and it waits in front of your seat</p>', '')}
    <div class="shop-row"><div><b>🚬 Cigarettes</b><div class="muted small">Pack of 20 from the bartender</div></div><button class="btn" id="bar-cigs">${app.room.settings.cigPrice ?? 50} Maka</button></div>`);
  app.float.el.querySelectorAll('[data-drink]').forEach((b) => { b.onclick = () => { closeFloat(); drink('get', b.dataset.drink); }; });
  $('#bar-cigs', app.float.el).onclick = () => openShop('bar');
}


// ======================= WALLET =======================
/** 👛 your Maka (the saved poker bankroll) and cigarettes, shown when you're not at a table. */
function renderWallet() {
  const el = $('#wallet');
  const w = app.wallet;
  const show = Boolean(w && w.maka !== null && w.maka !== undefined && !myTable());
  el.classList.toggle('hidden', !show);
  if (!show) return;
  const cigs = (w.cigarettes || 0) + (w.packs || 0) * 20;
  const held = w.locked ? Math.ceil((w.locked - (performance.now() - w.at)) / 1000) : 0;
  if (held > 0) { el.innerHTML = `🔒 <b>0</b> Maka <span class="muted">– confiscated (${Math.floor(held / 60)}:${String(held % 60).padStart(2, '0')})</span>`; return; }
  el.innerHTML = `👛 <b>${Number(w.maka).toLocaleString('en-US')}</b> Maka <span class="muted">·</span> <span class="${cigs ? '' : 'muted'}">🚬 ${cigs} left</span>`;
}

/** The creator of the game: more Maka. (Only after the password in Settings; nobody else sees the button.) */
function refill() {
  emit('refill', null, (r) => { if (r.ok) sfx.play('coin'); toast(r.ok ? `👑 You have ${Number(r.maka).toLocaleString('en-US')} Maka.` : `⚠️ ${esc(r.error)}`, r.ok ? 'good' : 'err'); });
}

// ======================= CIGARETTES =======================
function amSmoking() {
  const me = app.room && app.room.players.find((p) => p.id === app.session.clientId);
  return Boolean(me && me.smoke);
}
/** C: light up; C while smoking: a drag; C twice quickly: finish it (put it out or flick it). */
function smokeKey() {
  const now = performance.now();
  const double = now - (app.lastC || 0) < 380;
  app.lastC = now;
  if (amSmoking()) {
    if (app.choice) return; // already deciding
    if (double) { app.lastC = 0; emit('smoke', { op: 'finish' }); return; }
    emit('smoke', { op: 'puff' });
    return;
  }
  const w = app.wallet;
  if (w && !(w.cigarettes || w.packs)) { toast(`🚬 Out of cigarettes – buy a pack at the machine (${app.room.settings.cigPrice ?? 50} Maka)`, 'err'); return; }
  app.socket.emit('smoke', { op: 'light' }, (res) => { if (!res.ok) toast(`⚠️ ${esc(res.error)}`, 'err'); });
}

/** Burnt down to the filter (or C C): put it out, or flick it 😎. 6 seconds, then it's put out. */
function showFinishChoice({ seconds = 6, flickIn = 0 }) {
  closeFinishChoice();
  const box = document.createElement('div');
  box.className = 'gift-card smoke-choice';
  box.innerHTML = `<div>🚬 Your cigarette is finished.</div>
    <div class="btns"><button class="btn small" data-c="out">🫳 Put it out</button><button class="btn small primary" data-c="flick">Flick it 😎</button></div>
    <div class="gift-time" style="animation-duration:${seconds}s"></div>`;
  $('#smoke-choice').appendChild(box);
  const flickBtn = box.querySelector('[data-c=flick]');
  const readyAt = performance.now() + flickIn;
  const tick = () => {
    const left = Math.ceil((readyAt - performance.now()) / 1000);
    flickBtn.disabled = left > 0;
    flickBtn.textContent = left > 0 ? `Flick it 😎 (${left} s)` : 'Flick it 😎';
  };
  tick();
  const timer = setInterval(tick, 250);
  box.querySelectorAll('[data-c]').forEach((b) => {
    b.onclick = () => {
      app.socket.emit('smoke', { op: b.dataset.c }, (res) => { if (!res.ok) toast(`⚠️ ${esc(res.error)}`, 'err'); });
      closeFinishChoice();
    };
  });
  app.choice = { box, timer, until: setTimeout(closeFinishChoice, seconds * 1000 + 300) };
}
function closeFinishChoice() {
  const c = app.choice;
  if (!c) return;
  app.choice = null;
  clearInterval(c.timer);
  clearTimeout(c.until);
  c.box.remove();
}

function openShop(where) {
  const price = app.room.settings.cigPrice ?? 50;
  const w = app.wallet || {};
  const f = openFloat('shop', `
    <div class="fp-head"><h3>🚬 ${where === 'bar' ? 'From the bartender' : 'Cigarette machine'}</h3><button class="x" data-close title="Close (Esc)">✕</button></div>
    <div class="shop-row"><div><b>Pack of 20</b><div class="muted small">MAKA Filters · a lighter comes free</div></div><button class="btn primary" id="shop-buy">${price} Maka</button></div>
    <p class="muted small">You have 👛 ${w.maka ?? '…'} Maka · 🚬 ${(w.cigarettes || 0) + (w.packs || 0) * 20}. Paid from your saved bankroll.</p>
    <p class="muted small keys"><kbd>C</kbd> light up / take a drag · <kbd>C</kbd><kbd>C</kbd> put it out · <kbd>F</kbd> offer one to the player you're looking at</p>`);
  $('#shop-buy', f.el).onclick = () => {
    app.socket.emit('cigs', null, (res) => {
      if (!res.ok) { toast(`⚠️ ${esc(res.error)}`, 'err'); return; }
      toast(`🚬 A fresh pack of 20 (−${res.price} Maka). ${tip('Press <kbd>C</kbd> to light up.', 'Light up from the ☰ menu.')}`, 'good');
      closeFloat();
    });
  };
}

const GIFT_LABEL = { cig: 'a cigarette', pack: 'a pack of cigarettes', light: 'a light' };
function openGift(targetId, viaLobby = false) {
  const t = app.room.players.find((p) => p.id === targetId);
  if (!t) return;
  const w = app.wallet || {};
  const diamond = PD.tierOf((app.room.players.find((p) => p.id === app.session.clientId) || {}).level || 1).id === 'diamond';
  const f = openFloat('gift', `
    <div class="fp-head"><h3>🤝 ${esc(t.name)}</h3><button class="x" data-close title="Close (Esc)">✕</button></div>
    <div class="gift-btns">
      <button class="btn" data-g="cig" ${(w.cigarettes || 0) + (w.packs || 0) ? '' : 'disabled'}>🚬 Offer a cigarette</button>
      <button class="btn" data-g="pack" ${w.packs ? '' : 'disabled'}>📦 Offer a whole pack</button>
      ${viaLobby ? '' : `<button class="btn" data-g="light" ${t.smoke ? 'disabled' : ''}>🔥 Light their cigarette</button>`}
    </div>
    <p class="muted small">${esc(t.name)} gets to say yes or no.</p>
    <form class="bounty-row" id="g-bounty"><label class="field"><span>🤠 Bounty: whoever knocks them out at poker collects it</span><input type="number" min="10" max="5000" step="10" value="50" inputmode="numeric" aria-label="Bounty in Maka"></label><button class="btn">Put it up</button></form>
    ${diamond && !t.vip ? `<button class="btn" id="g-vip">💎 Take ${esc(t.name)} into the VIP Lounge</button>` : ''}
    <div class="person-btns">${personButtons(t)}</div>`);
  bindPerson(f.el, t);
  $('#g-bounty', f.el).onsubmit = (e) => {
    e.preventDefault();
    emit('bounty', { id: targetId, amount: Number($('input', e.target).value) }, (r) => { if (r.ok) closeFloat(); else toast(`⚠️ ${esc(r.error)}`, 'err'); });
  };
  if ($('#g-vip', f.el)) $('#g-vip', f.el).onclick = () => emit('vipGuest', { id: targetId }, (r) => { toast(r.ok ? `💎 ${esc(t.name)} is your guest in the VIP Lounge.` : `⚠️ ${esc(r.error)}`, r.ok ? 'good' : 'err'); closeFloat(); });
  f.el.querySelectorAll('[data-g]').forEach((b) => {
    b.onclick = () => {
      app.socket.emit('gift', { to: targetId, kind: b.dataset.g, viaLobby }, (res) => {
        if (!res.ok) { toast(`⚠️ ${esc(res.error)}`, 'err'); return; }
        toast(`Offered ${GIFT_LABEL[b.dataset.g]} to ${esc(t.name)}…`);
        closeFloat();
      });
    };
  });
}

/** What you can do about a player: for everybody, whoever is the host. */
const personButtons = (t) => `${t.voice ? `<button class="btn small" data-p="mute">${app.voice.mutes.has(t.id) ? '🔊 Hear them again' : '🔇 Mute their voice'}</button>` : ''}
      <button class="btn small" data-p="block">${safe.isBlocked(t.id) ? 'Unblock' : '🚫 Block'}</button><button class="btn small danger" data-p="report">🚩 Report</button>`;
function bindPerson(root, t) {
  const on = { mute: () => { const now = !app.voice.mutes.has(t.id); app.voice.mutePlayer(t.id, now); toast(now ? `🔇 You don't hear ${esc(t.name)} any more.` : `🔊 You hear ${esc(t.name)} again.`); },
    block: () => { const now = !safe.isBlocked(t.id); block(t.id, now ? t.name : null); toast(now ? `🚫 ${esc(t.name)} is blocked: no voice, chat or picture of theirs. Undo it in Settings.` : `${esc(t.name)} is not blocked any more.`); },
    report: () => report(t.id) };
  root.querySelectorAll('[data-p]').forEach((b) => { b.onclick = () => { closeFloat(); on[b.dataset.p](); }; });
}
async function report(id) {
  const t = app.room.players.find((p) => p.id === id);
  if (!t) return;
  const r = await safe.askReport(t.name);
  if (!r) return;
  emit('report', { id, kind: r.kind, reason: r.reason }, (res) => toast(res.ok ? '🚩 Thank you. Your report was sent.' : `⚠️ ${esc(res.error)}`, res.ok ? 'good' : 'err'));
  if (r.block) block(id, t.name);
}
async function reportBoard(code, name) {
  const reason = await safe.askBoardReport(name);
  if (reason !== null) emit('report', { kind: 'board', code, reason, ...boardAuth() }, (res) => toast(res.ok ? '🚩 Thank you. Your report was sent.' : `⚠️ ${esc(res.error)}`, res.ok ? 'good' : 'err'));
}

function giftKey() {
  const id = app.world.lookTarget();
  if (!id) { toast('🤝 Look at someone within about 2 m and press <kbd>F</kbd>.'); return; }
  openGift(id);
}

/** Someone offers you something: a small card with Accept / No thanks. */
function onGiftOffer({ id, from, name, kind }) {
  if (safe.isBlocked(from)) return; // (they see it run out)
  haptic('gift');
  const box = document.createElement('div');
  box.className = 'gift-card';
  box.innerHTML = `<div>🚬 <b>${esc(name)}</b> offers you ${GIFT_LABEL[kind] || 'something'}</div>
    <div class="btns"><button class="btn small primary" data-a="1">Accept</button><button class="btn small ghost" data-a="0">No thanks</button></div><div class="gift-time"></div>`;
  $('#gift-offers').appendChild(box);
  const done = () => box.remove();
  box.querySelectorAll('[data-a]').forEach((b) => {
    b.onclick = () => {
      app.socket.emit('giftAnswer', { offer: id, accept: b.dataset.a === '1' }, (res) => { if (!res.ok) toast(`⚠️ ${esc(res.error)}`, 'err'); });
      done();
    };
  });
  setTimeout(done, 19000);
}

// ======================= DARTS =======================
function dartsGame() { return app.darts && app.darts.game; }
function inDarts() { const g = dartsGame(); return Boolean(g && g.players.some((p) => p.id === app.session.clientId)); }

function onDarts(state) {
  if (!app.world) { app.pending.darts = state; return; }
  const fresh = app.gotDarts ? state.events.filter((e) => e.seq > app.dartsSeq) : [];
  app.gotDarts = true;
  if (state.events.length) app.dartsSeq = Math.max(app.dartsSeq, state.events[state.events.length - 1].seq);
  app.darts = state;
  app.world.syncDarts(state, fresh);
  app.hud.setSideGames(null, state);
  state.log.filter((l) => l.seq > (app.dartsLog || 0)).forEach((l) => { if (app.gotDartsLog) app.hud.addFeed(`🎯 ${esc(l.text)}`, 'log', 'darts'); });
  if (state.log.length) app.dartsLog = state.log[state.log.length - 1].seq;
  app.gotDartsLog = true;
  fresh.forEach((ev) => {
    if (ev.t === 'pb' && ev.id === app.session.clientId) setTimeout(() => toast(`🎉 New personal best in 21: <b>${ev.total} ${ev.kind}</b>${ev.before ? ` (was ${ev.before})` : ''}`, 'good'), 900);
    if (ev.t === 'full21') setTimeout(() => toast(`✓ <b>${esc((state.game && (state.game.players.find((p) => p.id === ev.id) || {}).name) || '')}</b> got all 21: 3 marks or more on every target!`, 'good'), 1200);
    // Immersive HUD: the score floats up at the board instead (world.onDartLand).
    if (ev.t === 'dart' && ev.id === app.session.clientId && !isImmersive()) {
      const d = ev.dart;
      if (d.bust) setTimeout(() => haptic('bust'), (d.flight || 0.4) * 1000);
      const marksGame = dartsGame() && (dartsGame().mode === 'cricket' || dartsGame().mode === '21');
      const what = marksGame ? `<b>${esc(d.note || 'Miss')}</b>` : `<b>${d.label === 'MISS' ? 'Off the scoring area' : d.label}</b>${d.score ? ` · ${d.score}` : ''}`;
      setTimeout(() => toast(d.where === 'board' ? `🎯 ${what}${d.bust ? ' · <b>BUST</b>' : ''}` : d.where === 'wall' ? `🎯 Into the wall!${marksGame ? ' Miss' : ''}` : `🎯 On the floor…${marksGame ? ' Miss' : ''}`, d.bust ? 'err' : ''), (d.flight || 0.4) * 1000);
    }
  });
  renderDartsHud();
  if (app.float && app.float.kind === 'darts') renderDartsPanel();
}

function renderDartsHud() {
  const el = $('#darts-hud');
  const g = dartsGame();
  const near = app.world && Math.hypot(app.world.me.x - 12.5, app.world.me.z + 0.8) < 6;
  const show = Boolean(g && g.state !== 'over' && (inDarts() || near) && !myTable()) || Boolean(g && g.state === 'over' && inDarts() && near);
  el.classList.toggle('hidden', !show);
  renderDartsTip();
  if (!show) return;
  // Only rebuild when something changed (this runs twice a second).
  const me = app.session.clientId;
  const key = JSON.stringify([g.state, g.turn, g.darts, g.players, g.sides, g.hint, g.tip, g.pot, g.winners, g.pulling, g.tiebreak, me]);
  if (key === app.dartsHudKey) return;
  app.dartsHudKey = key;
  el.innerHTML = `
    <div class="dh-head"><b>🎯 ${esc(g.title)}</b>${g.fee ? `<span class="muted small"> · pot ${g.pot}</span>` : ''}${g.state === 'playing' && g.mode === 'cricket' && g.roundLimit ? `<span class="muted small"> · round ${g.round}/${g.roundLimit}</span>` : ''}</div>
    ${g.state === 'lobby' ? `<div class="muted small">${g.players.length} waiting · ${g.creator === me ? 'you start it (E at the line)' : 'the creator starts it'}</div>` : ''}
    ${g.state === 'playing' && isMobile() ? `<div class="dh-need">${needNow(g)}</div>` : ''}
    ${DS.turnHtml(g, me)}
    ${g.state === 'over' ? `<div>${DS.winnerText(g)}</div>` : ''}
    ${g.mode === 'cricket' || g.mode === '21' ? `<div class="dh-grid">${DS.scoreHtml(g, me)}</div>`
    : `<div class="dh-scores">${g.players.map((p) => `<div class="${p.id === g.turn ? 'cur' : ''}"><span>${esc(p.name)}</span><b>${DS.simpleValue(g, p)}</b></div>`).join('')}</div>`}`;
}

/** The small hint under the crosshair on your turn: darts left, and in 21 the round and target. */
function renderDartsTip() {
  const el = $('#darts-tip');
  const g = dartsGame();
  const on = Boolean(g && g.state === 'playing' && g.turn === app.session.clientId && app.world && app.world.stance);
  el.classList.toggle('hidden', !on);
  if (!on) return;
  const html = `${g.tip ? esc(g.tip) : g.hint && g.hint.length ? `Checkout: ${g.hint.join(' ')}` : g.mode === 'cricket' ? `${esc(g.sides[(g.players.find((p) => p.id === g.turn) || {}).side]?.name || '')} · ${(g.sides[(g.players.find((p) => p.id === g.turn) || {}).side] || {}).points || 0} pts` : ''} <span class="darts-left">${'<i class="dart-ico"></i>'.repeat(Math.max(0, DS.dartsLeft(g)))}</span>`;
  if (el.innerHTML !== html) el.innerHTML = html;
}

const DARTS_MODES = [
  ['301', '301'], ['501', '501'], ['cricket', 'Standard Cricket'], ['21', '21 (Twenty One)'], ['clock', 'Around the Clock (1–20, then the bull)'],
];

function renderDartsPanel() {
  const f = app.float;
  if (!f || f.kind !== 'darts') return;
  const g = dartsGame();
  const me = app.session.clientId;
  const fee = app.room.settings.dartsFee || 0;
  const body = $('.fp-darts', f.el);
  if (!g || g.state === 'over') {
    const tag = g ? `over:${g.winners.join(',')}` : 'none';
    if (body.querySelector('#dg-create') && body.dataset.menu === tag) return; // keep the menu as the player set it
    body.dataset.menu = tag;
    body.innerHTML = `
      ${g && g.state === 'over' ? `<p>Last game: ${DS.winnerText(g)}</p>` : '<p class="muted">No game waiting. Set one up and others can join.</p>'}
      <label class="field"><span>Game</span><select id="dg-mode">${DARTS_MODES.map(([v, l]) => `<option value="${v}" ${v === '501' ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field" data-for="x01"><span>In / out</span><select id="dg-io">
        <option value="so">Straight in / straight out</option><option value="do" selected>Double out</option><option value="di">Double in</option><option value="dido">Double in + double out</option></select></label>
      <label class="field hidden" data-for="cricket"><span>Players</span><select id="dg-format">
        <option value="1v1">1v1 (2 players)</option><option value="teams">2v2 teams (4 players: partners alternate)</option><option value="ffa">Free-for-all (2–4 players)</option></select></label>
      <label class="field hidden" data-for="cricket"><span>Round limit</span><select id="dg-rounds">
        ${[0, 10, 15, 20, 25, 30].map((n) => `<option value="${n}" ${n === 0 ? 'selected' : ''}>${n ? `${n} rounds` : 'No limit'}</option>`).join('')}</select></label>
      <label class="field hidden" data-for="21"><span>Play</span><select id="dg-style">
        <option value="solo">Solo practice (personal best is saved)</option><option value="h2h">Head-to-head (2–8 players)</option></select></label>
      <label class="field hidden" data-for="21"><span>Total</span><select id="dg-scoring">
        <option value="points">Points: each mark is worth the number (bull 25)</option><option value="marks">Marks only</option></select></label>
      <label class="field hidden" data-for="21" data-h2h><span>Tiebreaker</span><select id="dg-tiebreak">
        <option value="closest">Closest to the bull (one dart each)</option><option value="firstBull">First to hit the bull</option></select></label>
      <p class="muted small" id="dg-rules"></p>
      ${fee ? `<p class="muted small" id="dg-fee">Entry fee: <b>${fee} Maka</b> each, from your bankroll. The winner takes the pot.</p>` : ''}
      <div class="modal-btns"><button class="btn primary" id="dg-create">🎯 Create game</button></div>`;
    const RULES = {
      x01: 'Count down to exactly 0. Double in: nothing counts until you hit a double. Double out: finish on a double or the bull.',
      cricket: '20–15 and the bull. 3 marks close a number (21 marks close them all); extra marks score while an opponent still has it open. Close everything with at least as many points to win.',
      21: 'Seven rounds: 20, 19, 18, 17, 16, 15, then the bull. 3 darts each per round, only the round\'s target counts, and marks above 3 count too. Highest total wins. 3+ marks on every target: 21 ✓.',
      clock: 'Hit 1, 2, 3 … 20 in order, then the bull.',
    };
    const sync = () => {
      const m = $('#dg-mode', body).value;
      const kind = m === '301' || m === '501' ? 'x01' : m;
      const solo = m === '21' && $('#dg-style', body).value === 'solo';
      body.querySelectorAll('[data-for]').forEach((x) => x.classList.toggle('hidden', x.dataset.for !== kind || (x.hasAttribute('data-h2h') && solo)));
      $('#dg-rules', body).textContent = RULES[kind];
      const feeEl = $('#dg-fee', body);
      if (feeEl) feeEl.classList.toggle('hidden', solo);
    };
    $('#dg-mode', body).onchange = sync;
    $('#dg-style', body).onchange = sync;
    sync();
    $('#dg-create', body).onclick = () => {
      const io = $('#dg-io', body).value;
      dartsAct('create', {
        mode: $('#dg-mode', body).value,
        doubleIn: io === 'di' || io === 'dido',
        doubleOut: io === 'do' || io === 'dido',
        format: $('#dg-format', body).value,
        rounds: Number($('#dg-rounds', body).value),
        style: $('#dg-style', body).value,
        scoring: $('#dg-scoring', body).value,
        tiebreak: $('#dg-tiebreak', body).value,
      });
    };
    return;
  }
  body.dataset.menu = '';
  const joined = g.players.some((p) => p.id === me);
  const full = g.players.length >= (g.maxPlayers || 8);
  const teams = g.mode === 'cricket' && g.format === 'teams' && g.state === 'lobby'
    ? `<p class="muted small">Teams: 1st &amp; 3rd to join are Team A, 2nd &amp; 4th Team B. Turns go A1, B1, A2, B2.</p>` : '';
  body.innerHTML = `
    <p><b>${esc(g.title)}</b>${g.fee ? ` · entry ${g.fee} · pot <b>${g.pot}</b>` : ''} · ${g.state === 'lobby' ? 'waiting to start' : 'playing'}</p>
    ${g.state === 'lobby' || (g.mode !== 'cricket' && g.mode !== '21')
    ? `<ul class="dp-list">${g.players.map((p) => `<li>${esc(p.name)}${p.id === g.creator ? ' <span class="muted small">(host)</span>' : ''}${p.id === me ? ' <span class="muted small">(you)</span>' : ''}<b>${g.state === 'lobby' && (g.mode === 'cricket' || g.mode === '21') ? '' : DS.simpleValue(g, p)}</b></li>`).join('')}</ul>`
    : DS.scoreHtml(g, me)}
    ${teams}
    <div class="modal-btns">
      ${!joined && g.state === 'lobby' && !full ? `<button class="btn primary" id="dg-join">Join${g.fee ? ` (${g.fee} Maka)` : ''}</button>` : ''}
      ${joined && g.state === 'lobby' && g.creator === me ? `<button class="btn primary" id="dg-start">▶ Start (${g.players.length} player${g.players.length === 1 ? '' : 's'})</button>` : ''}
      ${joined ? `<button class="btn ghost" id="dg-leave">Leave${g.state === 'playing' && g.fee ? ' (fee stays in the pot)' : ''}</button>` : ''}
    </div>
    <p class="muted small">Throwing: stand at the line, ${tip('aim with the mouse, hold <kbd>left</kbd> to wind up and release to throw. Power sets how high it lands. Hold <kbd>right</kbd> to steady your hand for a moment.', 'drag to aim, pull down and flick up to throw. The flick speed is the power: harder lands higher. 🫁 steadies your hand. Settings has an easier way to throw.')}</p>`;
  const b = (id, fn) => { const x = $(id, body); if (x) x.onclick = fn; };
  b('#dg-join', () => dartsAct('join'));
  b('#dg-start', () => dartsAct('start', null, () => { closeFloat(); if (app.world.nearOche || Math.hypot(app.world.me.x - 12.5, app.world.me.z + 0.8) < 4.5) app.world.setStance(true); }));
  b('#dg-leave', () => dartsAct('leave'));
}

function dartsAct(type, data, onOk) {
  app.socket.emit('darts', { type, data }, (res) => {
    if (!res.ok) toast(`⚠️ ${esc(res.error)}`, 'err');
    else if (onOk) onOk(res);
  });
}

function openDartsPanel() {
  openFloat('darts', `
    <div class="fp-head"><h3>🎯 Darts</h3><button class="x" data-close title="Close (Esc)">✕</button></div>
    <div class="fp-darts"></div>`);
  renderDartsPanel();
}

/** Power meter + steadiness while you're at the line. */
function renderDartMeter() {
  const w = app.world;
  const el = $('#dart-meter');
  const on = Boolean(w && w.stance && w.myDartsTurn());
  el.classList.toggle('hidden', !on);
  const arc = $('#dart-arc');
  arc.classList.toggle('hidden', !on);
  if (!on) return;
  const now = performance.now();
  const flick = isMobile() && !prefs.easyAim;
  const shown = app.touch && app.touch.lastFlick && now - app.touch.lastFlick.at < 900 ? app.touch.lastFlick.power : null;
  const p = shown ?? w.powerAt(now);
  el.classList.toggle('flick', flick);
  if (flick) $('.dm-arc path.v', el).style.strokeDashoffset = String(100 - (shown ?? 0) * 100);
  // Immersive: a thin arc around the crosshair fills while you wind up.
  $('.da-fill', arc).style.strokeDashoffset = String(100 - p * 100);
  arc.classList.toggle('winding', w.aim.pull >= 0);
  $('.da-steady', arc).textContent = now < w.aim.steadyUntil ? 'steady…' : now >= w.aim.steadyReady ? '' : 'catching your breath';
  $('.dm-fill', el).style.height = `${p * 100}%`;
  el.classList.toggle('winding', w.aim.pull >= 0);
  const steady = now < w.aim.steadyUntil;
  const ready = now >= w.aim.steadyReady;
  $('.dm-steady', el).textContent = steady ? '🫁 steady…' : isMobile() ? (w.aim.drawn ? 'Flick up!' : prefs.easyAim ? 'Hold, then let go' : 'Pull down, flick up') : ready ? '🫁 right mouse: steady' : '🫁 catching your breath';
}

// ======================= OKEY =======================
function onOkey(state) {
  if (!app.world) { app.pending.okey = state; return; }
  const fresh = app.gotOkey ? state.events.filter((e) => e.seq > app.okeySeq) : [];
  app.gotOkey = true;
  if (state.events.length) app.okeySeq = Math.max(app.okeySeq, state.events[state.events.length - 1].seq);
  app.okeyState = state;
  app.hud.setSideGames(state, null);
  app.okey.setState(state, fresh, myTable() === 'okey' ? (html) => app.hud.addFeed(html, 'log', 'okey') : null);
  app.world.syncOkey(state, fresh);
  funNote(); // (Okey is for Maka only in some games)
}

// ======================= BLACKJACK, SPY, WEREWOLF, LIAR'S TABLE =======================
function setupClub() {
  const C = app.world.club;
  app.clubHud = new ClubHud({
    app, me: app.session.clientId, toast, rules: (t) => openClubRules(t),
    act: (table, type, data) => emit('club', { table, type, data }, (r) => { if (!r.ok) toast(`⚠️ ${esc(r.error)}`, 'err'); }),
    tip: tipDealer,
  });
  setupPokerTable();
  app.pool = new PoolControls(app, { toast, act: (type, data, done) => emit('club', { table: 'pool', type, data }, (r) => { if (!r.ok) toast(`⚠️ ${esc(r.error)}`, 'err'); if (done) done(r); }) });
  app.standUp = () => stand();
  app.openPlaces = showPlaces;
  setupMiniMap(app);
  app.clubHud.onPeek = (on) => setPeek(on);
  C.onCaption = (table, text, ev) => app.clubHud.caption(table, text, ev);
  C.onView = (table, v) => {
    app.clubHud.viewed(table, v);
    if (table === 'blackjack' && myTable() === table) app.clubHud.autoTipFor(v);
    if (app.peeking && myTable() === table && !C.canPeek(table)) setPeek(false);
    else if (app.peekHeld && myTable() === table) setPeek(true); // Space was already down when the cards came
  };
  C.onEvent = (table, ev) => { // only water: your own "I survived!", if you recorded one
    if (table !== 'liars' || ev.t !== 'water') return;
    const s = app.club.liars.seats[ev.seat];
    if (s) setTimeout(() => app.world.speakLine(s.id, 'survived', null, null, true), 700);
  };
  app.ambience = new Ambience(app.world);
}
function onClub(name, state) {
  app.club[name] = state;
  if (!app.world || !app.clubHud) return;
  app.world.club.sync(name, state, app.session.clientId);
  if (name === 'werewolf') voiceRule();
  app.hud.setClubLine(name);
}
/**
 * Who hears you during a Werewolf game: at night only the other werewolves, as a ghost only the
 * ghosts. The server says who (me.hear); your browser then sends your voice to nobody else.
 */
function voiceRule() {
  const w = app.club.werewolf;
  const me = w && w.me;
  const key = me && me.hear && !me.outside ? me.hear.slice().sort().join() : null;
  if (key === app.hearKey || !app.voice) return;
  app.hearKey = key;
  const ids = key === null ? null : new Set(me.hear);
  app.voice.setRule(ids && ((id) => ids.has(id)));
}
/** The host's own places for Spiuni. */
function showPlaces() { openPlaces(openFloat, (list, cb) => emit('spyLocations', { list }, cb), (t) => toast(t, 'good')); }
function openClubRules(table) { app.world.unlock(); openFull(CLUB_RULES[table].title, CLUB_RULES[table].tabs); }
function showMap() { if (app.float && app.float.kind === 'map') closeFloat(); else openMap(app, openFloat, goThere); }
function goThere(key) {
  closeFloat();
  if (app.imm) app.imm.closeMenu();
  if (app.mobile) app.mobile.closePanel();
  walkToPlace(app, key, { say: (t) => toast(t, 'err'), stand });
}

// ======================= HOUSE RULES (host) =======================
function openHouseRules() {
  const S = app.room.settings;
  const box = (k, text) => `<label class="check-row"><input type="checkbox" data-life="${k}" ${S[k] === false ? '' : 'checked'}> ${text}</label>`;
  const f = openFloat('rules', `
    <div class="fp-head"><h3>🏠 House rules</h3><button class="x" data-close title="Close (Esc)">✕</button></div>
    <label class="field"><span>Poker rebuy waits (minutes, then doubling, max 24 h)</span><input id="hr-waits" value="${esc((S.rebuyWaits || [5, 15, 30]).join(', '))}"></label>
    <label class="field"><span>Pack of cigarettes (Maka)</span><input id="hr-cig" type="number" min="0" max="10000" value="${S.cigPrice ?? 50}"></label>
    <label class="field"><span>Darts entry fee (Maka, 0 = off)</span><input id="hr-darts" type="number" min="0" max="10000" value="${S.dartsFee || 0}"></label>
    <label class="field"><span>Who can change the ${NAMES.tycoon} board</span><select id="hr-board">${['host', 'seated'].map((v) => `<option value="${v}" ${S.boardPicker === v ? 'selected' : ''}>${v === 'host' ? 'The host only' : 'Anyone seated at the table'}</option>`).join('')}</select></label>
    <label class="field"><span>Interior</span><select id="hr-theme">${themeOptions(S.theme)}</select></label>
    ${box('entrances', '🎤 Announce everyone who walks in')}${box('happyHour', '🔔 Happy hour about once an hour (double XP)')}${box('outages', '🕯️ A power cut now and then (one minute by candlelight)')}${box('tipsy', '🍺 Three drinks make you tipsy (only how it looks)')}
    <div class="host-grid">${clubFieldsHtml(S)}</div>
    ${S.public ? '' : `<h4>🎁 Friends Pack</h4><p class="muted small">Your own board and names on the posters, from a file. Only in this private lobby.${app.room.pack ? ` Up now: <b>${esc(app.room.pack.name)}</b>.` : ''}</p>
      <div class="person-btns" id="hr-pack"><label class="btn small">Load a Friends Pack…<input type="file" accept=".json,application/json" hidden></label>${app.room.pack ? '<button class="btn small ghost" data-pack-off>Take it down</button>' : ''}</div>`}
    <div class="modal-btns"><button class="btn" id="hr-places">🕵️ Your own places for ${NAMES.spy}…</button><button class="btn primary" id="hr-save">Save</button></div>`);
  $('#hr-places', f.el).onclick = showPlaces;
  if (!S.public) bindPack($('#hr-pack', f.el));
  $('#hr-save', f.el).onclick = () => {
    emit('houseRules', { rebuyWaits: $('#hr-waits', f.el).value, cigPrice: Number($('#hr-cig', f.el).value), dartsFee: Number($('#hr-darts', f.el).value), boardPicker: $('#hr-board', f.el).value, theme: $('#hr-theme', f.el).value, ...Object.fromEntries([...f.el.querySelectorAll('[data-life]')].map((c) => [c.dataset.life, c.checked])), ...readClubFields(f.el) }, (res) => {
      if (!res.ok) toast(`⚠️ ${esc(res.error)}`, 'err'); else { toast('🏠 House rules saved.', 'good'); closeFloat(); }
    });
  };
}

/** House rules of a private lobby: a Friends Pack from a file, or one that lies on a friends' own server. */
function bindPack(root) {
  const send = (data, done) => emit('friendsPack', data, (r) => { toast(r.ok ? done : `⚠️ ${esc(r.error)}`, r.ok ? 'good' : 'err'); if (r.ok) closeFloat(); });
  const UP = '🎁 The Friends Pack is up: the board is on the table and the posters are changed.';
  $('input', root).onchange = async (e) => {
    try { send({ pack: JSON.parse(await e.target.files[0].text()) }, UP); } catch { toast('⚠️ That file isn’t a Friends Pack.', 'err'); }
  };
  if ($('[data-pack-off]', root)) $('[data-pack-off]', root).onclick = () => send({ off: true }, '🎁 The Friends Pack is down again.');
  emit('friendsPack', { list: true }, (r) => (r.packs || []).forEach((p) => {
    const b = document.createElement('button');
    b.className = 'btn small'; b.textContent = `🎁 ${p.name}`;
    b.onclick = () => send({ server: p.id }, UP);
    root.append(b);
  }));
}

// ======================= IMMERSIVE HUD =======================
function setupImmersive() {
  const w = app.world;
  app.imm = new Immersive(app, { onEmote: emote, emotes: EMOTE_KEYS, onMenuAction: menuAction });
  app.imm.onChange = () => {
    app.hud.refreshTycoonVisibility();
    if (app.poker.active) app.poker.render();
    if (app.okey.active) app.okey.render();
    if (!isImmersive()) { app.hud.toggleFan(false); w.okey.setTimer(null); }
    w.promptHtml = undefined; // redraw the look-at hint in the new style
    w.updatePrompt();
  };
  // Lines in the feed: chat always flashes; game lines only from the table you're at.
  app.hud.onLine = (html, kind, src) => {
    if (!app.imm || !app.imm.on || app.loadingHistory) return;
    if (kind.startsWith('chat')) { app.imm.flashLine(html, kind.includes('sys') ? 'sys' : 'chat'); return; }
    const t = myTable();
    if (src && (src === t || (src === 'darts' && inDarts()))) app.imm.flashLine(html, 'log');
  };
  app.hud.onCard3D = (ev, who) => w.tycoon.showCard3D({ deck: ev.deck, text: ev.text, who });
  app.hud.onFan = (cards) => { if (cards) w.fan.show(cards); else w.fan.hide(); };
  w.onFanPick = (space) => { w.fan.selected = app.hud.fanSelect(space); };
  w.onOkeyAction = (a) => app.okey.action3d(a);
  w.onActBubble = (id, text, kind) => app.imm.bubble(id, text, kind);
  w.onDartLand = (ev, dart, at) => {
    if (!app.imm.on || !at) return;
    const miss = dart.where !== 'board' || dart.label === 'MISS';
    const marks = dart.marks !== undefined; // Standard Cricket / 21: "T20 – 3 marks"
    const text = dart.where === 'wall' ? 'Wall! Miss' : dart.where !== 'board' ? 'Floor… Miss' : miss ? 'Miss' : marks ? esc(dart.note) : `${esc(dart.label)} – ${dart.score}${dart.bust ? ' · BUST' : ''}`;
    app.imm.floatAt(at.clone().setX(at.x - 0.08), text, { cls: miss || dart.bust || (marks && !dart.marks) ? 'bad' : (marks ? dart.marks >= 3 || dart.closed || dart.completed : dart.score >= 50) ? 'big' : '' });
  };
}

function menuAction(m) {
  const body = document.body.classList;
  switch (m) {
    case 'invite': $('#code-chip').click(); break;
    case 'lobby': {
      const on = !body.contains('pin-lobby') || app.hud.el.lobby.classList.contains('hidden');
      body.toggle('pin-lobby', on);
      app.hud.lobbyPinned = on;
      app.hud.el.lobby.classList.toggle('hidden', !on);
      break;
    }
    case 'table': body.toggle('pin-table'); break;
    case 'voice': toggleVoice(); break;
    case 'cam': $('#btn-cam').click(); break;
    case 'map': showMap(); break;
    case 'photo': app.photo.open(); break;
    case 'profile': app.progress.open(openFloat); break;
    case 'tip': openTip(); break;
    case 'refill': refill(); break;
    case 'rules': openClubRules(myTable()); break;
    case 'view': toggleView(); break;
    case 'lines': openVoicePanel(); break;
    case 'board': openScoreboard(); break;
    case 'character': openCharacterEditor(); break;
    case 'settings': openSettings(); break;
    case 'help': app.hud.showHelp(); break;
    case 'stand': stand(); break;
    case 'leave': $('#btn-leave').click(); break;
    default: break;
  }
}

function openOkeyRules() {
  openFloat('okey-rules', `
    <div class="fp-head"><h3>📜 Okey rules</h3><button class="x" data-close title="Close (Esc)">✕</button></div>
    <div class="help">
      <p>Turns go to the right. Take the top of the pile or the tile your left neighbour just threw away, then throw one away to your right.</p>
      <p>Finish with 14 tiles in <b>runs</b> (same colour, in a row; 12-13-1 is fine, 13-1-2 isn't) and <b>sets</b> (same number, different colours), or <b>seven pairs</b>. The okey (one above the face-up indicator, same colour, it glows) is wild; the ★ tiles count as the okey.</p>
      <p><b>In 3D:</b> drag tiles on your rack to sort them (gaps split groups) · click the pile, or your left neighbour's tile, to draw (or drag it onto your rack) · drag a tile to your discard spot on the right to throw it, or into the middle of the table to finish. 🔢 / 👯 arrange runs or pairs. 20 seconds a turn: the line along the front of your rack runs down.</p>
      <p><b>Classic:</b> 20 points each; a finish costs the others 2 (okey or pairs 4, pairs with the okey 8). <b>Okey 101:</b> every round for Maka: the winner takes the bets, special finishes pay ×2 / ×4, showing the indicator earns 25% of the bet from each player.</p>
    </div>`);
}

// ======================= FLOATING PANELS =======================
// Panels that sit over the room without blocking it: you stay seated and the game keeps going.
function openFloat(kind, html, { onClose, wide } = {}) {
  closeFloat();
  const el = $('#float-panel');
  el.innerHTML = html;
  el.classList.toggle('wide', Boolean(wide));
  el.classList.remove('hidden');
  app.float = { kind, el, onClose };
  el.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => closeFloat(); });
  app.world.unlock();
  return app.float;
}
function closeFloat() {
  const f = app.float;
  if (!f) return;
  app.float = null;
  f.el.classList.add('hidden');
  f.el.innerHTML = '';
  if (f.onClose) f.onClose();
}

function uploadVoiceLines() {
  Object.entries(getLines()).forEach(([line, data]) => sendVoiceLine(line, data));
}
function sendVoiceLine(line, data) {
  app.socket.emit('voiceLine', { line, data }, (res) => { if (!res.ok) toast(`⚠️ Voice line: ${esc(res.error)}`, 'err'); });
}

/** The recorder over the poker table. If it's your turn, your clock keeps running and shows here. */
function openVoicePanel() {
  const f = openFloat('lines', `
    <div class="fp-head"><h3>🎙️ My voice lines</h3><button class="x" data-close title="Close (Esc)">✕</button></div>
    <div class="fp-turn hidden"><span></span><div class="p-timer mine"><div class="bar"></div></div></div>
    <p class="muted small">Your character says these at the table. Record up to 4 seconds each.</p>
    <div class="fp-rec"></div>`);
  const rec = mountRecorder($('.fp-rec', f.el), { onChange: sendVoiceLine });
  const turn = $('.fp-turn', f.el);
  const tick = () => {
    const info = app.poker.turnInfo();
    const mine = Boolean(info && info.mine && myTable() === 'poker');
    turn.classList.toggle('hidden', !mine);
    if (mine) {
      $('span', turn).innerHTML = `⏱ <b>Your turn</b>: ${Math.ceil(info.left / 1000)} s left`;
      $('.bar', turn).style.width = `${(info.left / 30000) * 100}%`;
    }
  };
  tick();
  const timer = setInterval(tick, 200);
  f.onClose = () => { clearInterval(timer); rec.destroy(); };
}

function askForVoiceLines() {
  if (hasAnyLine() || localStorage.getItem(VOICE_ASKED_KEY)) return;
  localStorage.setItem(VOICE_ASKED_KEY, '1');
  const f = openFloat('ask', `
    <div class="ask-card">
      <div class="ask-emoji">🎙️</div>
      <h3>Record your poker voice lines?</h3>
      <p class="muted">Say your own “Check”, “Call”, “Raise”, “All-in”, “Fold” and a victory line. Everyone hears them from your character. It takes a minute, and you stay at the table.</p>
      <div class="modal-btns"><button class="btn ghost" data-close>Maybe later</button><button class="btn primary" id="ask-rec">⏺ Record now</button></div>
    </div>`);
  $('#ask-rec', f.el).onclick = () => openVoicePanel();
}

function renderScoreboard() {
  const f = app.float;
  if (!f || f.kind !== 'board' || !app.room) return;
  const since = new Date((app.room.scoreboard && app.room.scoreboard.since) || Date.now());
  $('.fp-board', f.el).innerHTML = scoreTableHtml(app.room.scoreboard ? app.room.scoreboard.rows : [], { me: app.session.clientId, esc });
  $('.fp-since', f.el).textContent = `Since the lobby opened at ${since.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · Profit = chips now (incl. the pot) − starting chips − rebuys`;
}
function openScoreboard() {
  openFloat('board', `
    <div class="fp-head"><h3>📋 Poker night: ${esc(app.room.settings.lobbyName)}</h3><button class="x" data-close title="Close (Esc)">✕</button></div>
    <div class="fp-board"></div><p class="muted small fp-since"></p>`, { wide: true });
  renderScoreboard();
}

// ======================= SETTINGS =======================
/** Controls and, on phones, the HUD and battery settings (device.js keeps them). */
function deviceSettingsHtml() {
  const sel = (key, label, options) => `<label class="vol gfx-row"><span>${label}</span><select data-pref="${key}">${options.map(([v, l]) => `<option value="${v}" ${String(prefs[key]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
  const check = (key, label) => `<label class="check-row"><input type="checkbox" data-pref="${key}" ${prefs[key] ? 'checked' : ''}> ${label}</label>`;
  const range = (key, label, min, max, step) => `<label class="vol"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" data-pref="${key}" value="${prefs[key]}"><b>${Math.round(prefs[key] * 100)}%</b></label>`;
  const M = isMobile();
  return `<h4>Controls</h4><div class="vol-grid">
      ${sel('controls', 'Controls', [['auto', 'Automatic'], ['desktop', 'Desktop (mouse & keyboard)'], ['mobile', 'Mobile (touch)']])}
      ${M ? `${range('look', 'Look sensitivity', 0.4, 2.2, 0.05)}
      ${sel('hudSize', 'Button size', [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']])}
      ${range('hudOpacity', 'Button opacity', 0.4, 1, 0.05)}
      ${sel('fpsCap', 'Frame rate', [[0, `Automatic (${isTablet() ? 60 : 30})`], [30, '30 per second'], [60, '60 per second']])}` : ''}
    </div>
    ${M ? `${check('saver', 'Battery saver (30 frames, half resolution)')}${check('lefty', 'Left-handed (joystick on the right)')}${isIOS() ? '' : check('haptics', 'Vibrate')}${check('easyAim', 'Darts: easy aim (hold to fill the meter, let go to throw)')}` : ''}
    ${check('faceUp', 'Poker: my cards always face up (only I see them)')}${check('ptt', M ? 'Hold the microphone button to talk' : 'Hold K to talk')}${check('voiceTable', 'Voice: my table only')}`;
}
function bindDeviceSettings(root) {
  root.querySelectorAll('[data-pref]').forEach((el) => {
    const key = el.dataset.pref;
    const read = () => (el.type === 'checkbox' ? el.checked : el.type === 'range' || key === 'fpsCap' ? Number(el.value) : el.value);
    el[el.type === 'range' ? 'oninput' : 'onchange'] = () => { setPref(key, read()); if (el.type === 'range') el.nextElementSibling.textContent = `${Math.round(prefs[key] * 100)}%`; };
  });
}
onPref((key) => {
  if (!app.world) return;
  if (key === 'saver') app.world.quality.setScale(app.world.quality.scale);
  if (key === 'faceUp') app.poker.render();
  if (key === 'voiceTable' && app.voice.enabled) { app.voice.announce(); app.voice.reconcile(app.room.players); }
  if (key === 'ptt' && app.voice.enabled) app.voice.toggleMute(prefs.ptt);
  if (key === 'controls') {
    // Everything redraws in the new layout; phone graphics start with the next visit to a room.
    app.world.unlock();
    app.world.stopRoute();
    app.touch.reset();
    app.mobile.actKey = null;
    app.poker.mobileHtml = null;
    app.hud.actionsHtml = null;
    app.poker.render(); app.okey.render(); app.hud.setRoom(app.room);
    if (app.checkRotate) app.checkRotate();
    closeFloat();
  }
});

function openSettings() {
  const f = openFloat('settings', `
    <div class="fp-head"><h3>⚙️ Settings</h3><button class="x" data-close title="Close (Esc)">✕</button></div>
    <h4>Volume</h4>
    ${volumesHtml()}
    ${deviceSettingsHtml()}
    <label class="check-row"><input type="checkbox" id="set-ann" ${announcerEnabled() ? 'checked' : ''}> Poker announcer reads out actions for lines nobody recorded</label>
    <label class="check-row"><input type="checkbox" id="set-sweet" ${sweets.on ? 'checked' : ''}> Lollipops instead of cigarettes (only on your screen)</label>
    <label class="check-row"><input type="checkbox" id="set-tipsy" ${tipsyOn() ? 'checked' : ''}> Tipsy: sway a little after three drinks (never while you play)</label>
    <label class="check-row"><input type="checkbox" id="set-shows" ${showsOn() ? 'checked' : ''}> Show other players’ victory moves</label>
    <h4>Graphics</h4>
    <label class="vol"><span>Quality</span><select id="set-gfx">${gfxOptions()}</select><b></b></label>
    <p class="muted small">${tip('Auto watches the first 10 seconds, picks a level for this computer, and lowers the render resolution for a moment when things get busy. Ultra is only ever picked by hand.', 'It adjusts itself to stay smooth and cool.')} <span id="set-gfx-now"></span></p>
    ${isMobile() ? '' : `<div class="gfx-grid">
      ${[['shadows', 'Shadows'], ['bloom', 'Glow (bloom)'], ['reflections', 'Reflections'], ['smoke', 'Smoke particles'], ['fps', 'FPS counter (F3: details)']].map(([k, l]) => `<label class="check-row"><input type="checkbox" data-gfx="${k}" ${app.world.gfx[k] ? 'checked' : ''}> ${l}</label>`).join('')}
    </div>
    <label class="vol"><span>Character detail</span><select data-gfx-sel="characters">${[['high', 'High (full detail nearby)'], ['low', 'Low (simpler characters)']].map(([v, l]) => `<option value="${v}" ${app.world.gfx.characters === v ? 'selected' : ''}>${l}</option>`).join('')}</select><b></b></label>
    <label class="vol"><span>Render resolution</span><select data-gfx-sel="resolution">${[['auto', 'Auto (70–100%)'], ['1', '100%'], ['0.9', '90%'], ['0.8', '80%'], ['0.7', '70%']].map(([v, l]) => `<option value="${v}" ${String(app.world.gfx.resolution) === v ? 'selected' : ''}>${l}</option>`).join('')}</select><b></b></label>
    <h4>Poker</h4>
    <label class="check-row"><input type="checkbox" id="set-corner-up" ${cornerFaceUp() ? 'checked' : ''}> Always show my cards face up in the corner (no need to hold <kbd>SPACE</kbd>; only on your screen)</label>
    <h4>HUD</h4>
    <label class="check-row"><input type="checkbox" id="set-imm" ${app.imm.on ? 'checked' : ''}> Immersive HUD (the room on screen, UI only when it's needed). Off: the classic panels.</label>
    <label class="vol"><span>HUD opacity</span><input type="range" min="0.3" max="1" step="0.05" id="set-hud-op" value="${app.imm.settings.opacity}"><b>${Math.round(app.imm.settings.opacity * 100)}%</b></label>
    <button class="btn tiny ghost" id="set-hints">Show the first-time hints again</button>`}
    <h4>🂡 Blackjack</h4>
    <label class="check-row"><input type="checkbox" id="set-bjhint" ${bjHint() ? 'checked' : ''}> Show the basic strategy (the best move lights up)</label>
    <label class="check-row"><input type="checkbox" id="set-autotip" ${autoTip() ? 'checked' : ''}> Tip the dealer automatically on big wins</label>
    <div id="set-creator"></div>
    <h4>🎙️ My poker voice lines</h4>
    <div class="fp-rec"></div>
    <h4>🚫 Blocked players</h4><div id="set-blocked"></div>
    <h4>Legal</h4><div class="linkish-row">${[['credits', 'Credits & Licences'], ['terms', 'Terms of Use'], ['privacy', 'Privacy Policy'], ['privacy', 'Delete my account and data']].map(([k, l]) => `<button data-legal="${k}">${l}</button>`).join(' &nbsp; ')}</div>`);
  renderCreator();
  bindVolumes(f.el);
  bindDeviceSettings(f.el);
  const q = app.world.quality;
  const showGfx = () => { const el = $('#set-gfx-now', f.el); if (el) el.textContent = gfxNow(q); };
  f.el.querySelectorAll('[data-gfx]').forEach((c) => { c.onchange = () => { app.world.setGfx(c.dataset.gfx, c.checked); renderPerfOverlay(true); }; });
  f.el.querySelectorAll('[data-gfx-sel]').forEach((c) => { c.onchange = () => app.world.setGfx(c.dataset.gfxSel, c.value); });
  $('#set-gfx', f.el).onchange = (e) => { q.setMode(e.target.value); showGfx(); };
  q.onChange = showGfx;
  showGfx();
  $('#set-bjhint', f.el).onchange = (e) => { setBjHint(e.target.checked); app.clubHud.html = null; app.clubHud.render(); };
  $('#set-autotip', f.el).onchange = (e) => setAutoTip(e.target.checked);
  $('#set-tipsy', f.el).onchange = (e) => setTipsy(e.target.checked);
  $('#set-shows', f.el).onchange = (e) => setShows(e.target.checked);
  $('#set-ann', f.el).onchange = (e) => setAnnouncer(e.target.checked);
  $('#set-sweet', f.el).onchange = (e) => { setSweets(e.target.checked); app.world.sweetsChanged(); renderWallet(); openSettings(); };
  blockedRows($('#set-blocked', f.el));
  f.el.querySelectorAll('[data-legal]').forEach((b) => { b.onclick = () => legal(b.dataset.legal); });
  if (!isMobile()) {
    $('#set-imm', f.el).onchange = (e) => app.imm.setEnabled(e.target.checked);
    $('#set-corner-up', f.el).onchange = (e) => { setCornerFaceUp(e.target.checked); app.poker.renderCorner(); };
    $('#set-hud-op', f.el).oninput = (e) => { app.imm.setOpacity(e.target.value); e.target.nextElementSibling.textContent = `${Math.round(app.imm.settings.opacity * 100)}%`; };
    $('#set-hints', f.el).onclick = () => { app.imm.resetHints(); toast('💡 Hints will show again.'); if (myTable()) app.imm.hint(myTable()); };
  }
  const rec = mountRecorder($('.fp-rec', f.el), { onChange: sendVoiceLine });
  f.onClose = () => { rec.destroy(); q.onChange = null; };
}

/** Settings: the creator's password, or the switch to turn it off. Only on a server that has one. */
function renderCreator() {
  const box = $('#set-creator');
  const w = app.wallet || {};
  const state = !w.creator ? '' : w.refill ? 'on' : 'off';
  if (!box || box.dataset.state === state) return; // (a wallet update must not wipe what is being typed)
  box.dataset.state = state;
  box.innerHTML = !state ? '' : `<h4>👑 Creator of the game</h4>${state === 'on'
    ? `<p class="muted small">On for this device: you are a Diamond member, and <b>👑 Refill</b> is in the menu (${tip('<kbd>Esc</kbd>', '☰')}).</p><button class="btn tiny" id="set-reports">🚩 Reports</button> <button class="btn tiny ghost" id="set-creator-off">Switch off on this device</button>`
    : `<form class="creator-row field"><input type="password" maxlength="200" placeholder="Creator password" aria-label="Creator password" autocomplete="current-password"><button class="btn tiny">Unlock</button></form>`}`;
  const ask = (data, done) => emit('creator', data, (r) => toast(r.ok ? done : `⚠️ ${esc(r.error)}`, r.ok ? 'good' : 'err'));
  const form = box.querySelector('form'); // ($ looks in the whole page)
  if (form) form.onsubmit = (e) => { e.preventDefault(); ask({ password: form.querySelector('input').value }, '👑 Welcome, boss. Refill is in the menu now.'); };
  else if (state) {
    $('#set-creator-off').onclick = () => ask({ off: true }, '👑 Switched off on this device.');
    $('#set-reports').onclick = showReports;
  }
}

/** What players have reported, for the creator: look, forgive, take a board down, or ban somebody. */
function showReports() {
  const what = { character: '🧍 Character', board: '🎲 Board', voice: '🎙️ Voice', ban: '⛔ Banned' };
  const f = openFloat('reports', `<div class="fp-head"><h3>🚩 Reports</h3><button class="x" data-close title="Close (Esc)">✕</button></div>
    <div id="reports-list" class="reports"></div>
    <form class="creator-row field"><input maxlength="12" placeholder="Code of a board to take down" aria-label="Code of a board to take down"><button class="btn tiny danger">Take it down</button></form>`, { wide: true });
  const list = f.el.querySelector('#reports-list');
  const send = (data) => emit('reports', data, (r) => {
    if (!r.ok) { toast(`⚠️ ${esc(r.error)}`, 'err'); return; }
    list.innerHTML = r.list.map((x, i) => `<div class="report-row"><b>${what[x.kind] || esc(x.kind)}</b> <span>${esc(x.name || x.target)}</span> <small class="muted">${x.kind === 'ban' ? '' : `${x.n} ×`} ${esc([...new Set(x.reasons)].join(', '))}</small>
      <span class="report-do">${x.kind === 'board' ? `<button class="btn tiny danger" data-do="board" data-i="${i}">Take it down</button>` : x.kind === 'ban' ? '' : `<button class="btn tiny danger" data-do="ban" data-i="${i}">Ban</button>`}<button class="btn tiny ghost" data-do="clear" data-i="${i}">${x.kind === 'ban' ? 'Lift the ban' : 'Nothing wrong'}</button></span></div>`).join('') || '<p class="muted">Nobody has reported anything.</p>';
    list.querySelectorAll('[data-do]').forEach((b) => {
      const x = r.list[b.dataset.i];
      b.onclick = () => {
        const go = () => send({ op: b.dataset.do, kind: x.kind, target: x.target, name: x.name });
        if (b.dataset.do === 'clear') go();
        else app.hud.confirm(b.dataset.do === 'ban' ? `Ban ${esc(x.name || 'this player')}?` : 'Take this board down?', b.dataset.do === 'ban' ? '<p>They are out of every lobby on this server until you lift it.</p>' : '<p>It is deleted for everybody, its owner too.</p>', go, { ok: b.dataset.do === 'ban' ? 'Ban' : 'Take it down', kind: 'danger' });
      };
    });
  });
  f.el.querySelector('form').onsubmit = (e) => { e.preventDefault(); const code = f.el.querySelector('form input').value.trim(); if (code) send({ op: 'board', target: code }); };
  send({ op: 'list' });
}

/** The graphics levels, best first, with Auto on top. */
function gfxOptions() {
  const mode = app.world.quality.mode;
  const opt = (v, label) => `<option value="${v}" ${mode === v ? 'selected' : ''}>${label}</option>`;
  return opt('auto', 'Auto') + [...ORDER].reverse().filter((k) => app.world.quality.levels[k]).map((k) => opt(k, LEVELS[k].label)).join('');
}

/** What the graphics are doing right now, in one line. */
function gfxNow(q) {
  if (q.mobile) return `Now: ${q.levels[q.level].label}, ${Math.round((q.ratio() / (window.devicePixelRatio || 1)) * 100)}% resolution.`;
  const what = { potato: 'the bare minimum', low: 'no shadows or effects', medium: 'shadows, ambient occlusion, light in the air, glow', high: 'also soft shadows, moonlight and floor reflections', ultra: 'everything, sharper' };
  return `${q.mode === 'auto' ? 'Right now: ' : ''}${LEVELS[q.level].label}${q.scale < 1 ? ` at ${Math.round(q.scale * 100)}% resolution` : ''} (${what[q.level]}).${!['potato', 'low'].includes(q.level) && !surfacesOn() ? ' Reload the page to get the detailed surfaces too.' : ''}`;
}

/** Darts chip on phones: the one number that matters now (score left, or the target). */
function needNow(g) {
  const p = g.players.find((x) => x.id === g.turn);
  if (!p) return '';
  if (g.mode === 'cricket' || g.mode === '21') { const s = g.sides && g.sides[p.side]; return s && s.points !== undefined ? `${s.points}` : esc(g.tip || ''); }
  return DS.simpleValue(g, p);
}

const S = app.socket;
/** Table states come whole, or (phones) as patches against the last one: "poker~". */
const states = {};
function onState(name, handler) {
  S.on(name, (s) => { states[name] = s; handler(s); });
  S.on(`${name}~`, (p) => { if (states[name]) { states[name] = patch(states[name], p); handler(states[name]); } });
}
onState('room', onRoom);
onState('tycoon', onTycoon);
onState('poker', onPoker);
S.on('board', (b) => applyBoard(b));
S.on('move', (t) => app.world && app.world.applyMove(t.id, t));
S.on('emote', ({ id, name }) => app.world && app.world.playEmote(id, name));
S.on('images', (list) => list.forEach(({ id, image }) => { app.images.set(id, image); showImage(id); }));
S.on('avatarImage', ({ id, image }) => { app.images.set(id, image); showImage(id); });
S.on('chat', (m) => app.hud && !safe.isBlocked(m.id) && app.hud.addChat(m));
S.on('deleted', () => { localStorage.clear(); sessionStorage.clear(); location.href = '/'; }); // (the account was deleted in another tab)
S.on('chatHistory', (list) => {
  if (!app.hud) { app.pending.chat = list; return; }
  if (!app.hud.historyLoaded) { app.hud.historyLoaded = true; app.loadingHistory = true; list.forEach((m) => app.hud.addChat(m)); app.loadingHistory = false; }
});
S.on('playerLeft', ({ id }) => app.world && app.world.removePlayer(id));
S.on('drinkFx', (fx) => app.world && app.world.drinkFx(fx));
onState('darts', onDarts);
onState('okey', onOkey);
CLUB.forEach((n) => onState(n, (s) => onClub(n, s)));
S.on('poolShot', (rec) => app.world && app.world.club.tables.pool.addRec(rec));
S.on('poolAim', (d) => app.world && app.world.club.tables.pool.aimFrom(d));
S.on('tip', (t) => app.world && app.world.club.tip(t));
S.on('progress', (m) => app.progress && app.progress.message(m));
S.on('wheel', (m) => app.world && app.world.life.spin(m));
S.on('entrance', (m) => app.progress && app.progress.entrance(m));
S.on('raid', (m) => { if (app.raid) app.raid.message(m); else if (m.t === 'wall') app.pending.raid = m; });
S.on('life', (m) => app.progress && app.progress.life(m));
S.on('fame', (list) => { if (app.world) app.world.fame.set(list); else app.pending.fame = list; });
S.on('sidebets', (b) => { if (app.bets) app.bets.set(b); else app.pending.bets = b; });
S.on('weather', (kind) => sky().setWeather(kind));
newYear(app);
S.on('wallet', (w) => { app.wallet = w; w.at = performance.now(); if (app.hud) renderWallet(); renderCreator(); });
setInterval(() => { if (app.wallet && app.wallet.locked && app.hud && app.room) renderWallet(); }, 1000);
S.on('smokeFx', (fx) => {
  if (!app.world) return;
  app.world.smokeFx(fx);
  if (fx.id === app.session.clientId && fx.op === 'finish') showFinishChoice(fx);
  if (fx.id === app.session.clientId && fx.op === 'out') closeFinishChoice();
});
S.on('flickFx', (fx) => { if (!app.world) return; app.world.flickFx(fx); if (fx.id === app.session.clientId) closeFinishChoice(); });
S.on('packFx', (fx) => {
  if (!app.world) return;
  app.world.packFx(fx);
  if (fx.id === app.session.clientId) toast('🚬 That was the last one: the empty pack goes in the ashtray.');
});
S.on('giftFx', (fx) => {
  if (!app.world) return;
  app.world.giftFx(fx);
  if (fx.to === app.session.clientId && fx.kind !== 'light') toast(`🚬 ${esc(app.hud.nameOf(fx.from))} gave you ${GIFT_LABEL[fx.kind]}.`, 'good');
  if (fx.from === app.session.clientId) toast(`🤝 ${esc(app.hud.nameOf(fx.to))} accepted.`, 'good');
});
S.on('shopFx', (fx) => app.world && app.world.shopFx(fx));
S.on('giftOffer', onGiftOffer);
S.on('giftAnswer', ({ name, kind }) => toast(`${esc(name)} said no thanks to ${GIFT_LABEL[kind] || 'that'}.`));
S.on('notice', ({ text, good }) => toast(good ? esc(text) : `⚠️ ${esc(text)}`, good ? 'good' : 'err'));
S.on('peek', ({ id, on }) => { if (app.world && id !== app.session.clientId) app.world.setPeek(id, on); });
S.on('tycoonReset', () => { app.hudQueue = null; app.gotTycoon = false; app.monoSeq = 0; if (app.hud) app.hud.closeModal(); });
S.on('kicked', () => { localStorage.removeItem(LAST_ROOM_KEY); alert('The host removed you from the lobby.'); location.href = '/'; });
S.on('connect', () => {
  if (!app.code) return;
  S.emit('join', joinPayload({ code: app.code }), (res) => {
    if (!res.ok) { toast(`⚠️ ${esc(res.error)}`, 'err'); return; }
    if (app.voice && app.voice.enabled) app.voice.announce();
    uploadVoiceLines();
  });
});
S.on('replaced', () => {
  // The same player opened the game in another tab; stop this one from taking the seat back.
  app.code = null;
  toast('🪟 You opened this game in another tab. This tab is no longer connected to the lobby.', 'err');
});
S.on('disconnect', () => toast('Connection lost — reconnecting…', 'err'));

// ======================= TOP BAR =======================
$('#code-chip').onclick = async () => {
  const link = `${location.origin}/?room=${app.code}`;
  try { await navigator.clipboard.writeText(link); toast('📋 Invite link copied'); } catch { toast(esc(link)); }
};
$('#btn-help').onclick = () => app.hud.showHelp();
$('#btn-settings').onclick = () => (app.float && app.float.kind === 'settings' ? closeFloat() : openSettings());
$('#btn-lobby').onclick = () => app.hud.toggleLobby();
$('#btn-stand').onclick = () => stand();
$('#btn-leave').onclick = () => app.hud.confirm('Leave the lobby?', myTable() === 'tycoon' && app.room.tycoonStarted ? `You will be declared bankrupt in the ${NAMES.tycoon} game.` : 'You can join again with the code.', leave);
$('#btn-view').onclick = () => toggleView();
$('#btn-voice').onclick = () => toggleVoice();
$('#btn-cam').onclick = () => {
  app.world.autoCam = !app.world.autoCam;
  $('#btn-cam').classList.toggle('on', app.world.autoCam);
  toast(app.world.autoCam ? '🎥 Dice camera on' : '🎥 Dice camera off');
};

function toggleView() {
  if (!myTable()) return;
  $('#btn-view').classList.toggle('on', app.world.toggleTableView());
}

async function toggleVoice(sure = false) {
  const v = app.voice;
  if (!v.enabled && !safe.adult()) {
    if (app.room.settings.public) { toast('🎤 Voice chat in public lobbies is for players of 16 and over. It works in private lobbies.', 'err'); return; }
    if (!sessionStorage.getItem('makpub.voiceFriends')) {
      app.hud.confirm('🎙️ Do you know everybody here?', 'Only talk with friends and family. If somebody asks for your address, your school, a photo or to meet, leave and tell an adult you trust.', () => { sessionStorage.setItem('makpub.voiceFriends', '1'); toggleVoice(sure); });
      return;
    }
  }
  if (!v.enabled && isMobile() && !sure && !sessionStorage.getItem('makpub.voiceData')) {
    const cell = onCellular();
    if (cell || (cell === null && isPhone())) {
      sessionStorage.setItem('makpub.voiceData', '1');
      app.hud.confirm('🎙️ Join voice chat?', `${cell ? 'You are on mobile data.' : 'If you are on mobile data:'} Voice uses about 30 MB an hour for each person you talk with. “Voice: my table only” in Settings uses less.`, () => toggleVoice(true));
      return;
    }
  }
  if (!v.enabled) {
    try {
      const r = await v.enable();
      toast(r.listenOnly ? '🎧 No microphone access — you can listen but not talk.' : prefs.ptt ? tip('🎙️ Voice on. Hold K to talk.', '🎙️ Voice on. Hold the microphone to talk.') : tip('🎙️ Voice on. Press K to mute.', '🎙️ Voice on. Tap the microphone to mute.'), r.listenOnly ? 'err' : '');
    } catch (err) { toast(`⚠️ Voice failed: ${esc(err.message)}`, 'err'); }
  } else if (v.stream) v.toggleMute();
  else v.disable();
}

function renderVoiceButton(s) {
  if (app.imm) app.imm.setVoice(s);
  const b = $('#btn-voice');
  b.classList.toggle('on', s.enabled && !s.muted);
  b.classList.toggle('speaking', Boolean(s.speaking));
  if (app.mobile) app.mobile.setVoice(s);
  b.textContent = !s.enabled ? '🎤 Join voice' : s.listenOnly ? '🎧 Listening' : s.muted ? '🔇 Muted' : '🎙️ Voice on';
}

function leave() {
  localStorage.removeItem(LAST_ROOM_KEY);
  app.socket.emit('leave', null, () => { location.href = '/'; });
  setTimeout(() => { location.href = '/'; }, 800);
}

// ======================= CHARACTER EDITOR (in room) =======================
function openCharacterEditor() {
  if (myTable()) { toast('Stand up first to change your character.', 'err'); return; }
  app.hud.openModal('character', `
    <h2>🎨 Your character</h2>
    <div class="editor small"><div class="stage-wrap"><canvas id="preview2"></canvas><span class="hint">drag to spin</span></div><div id="customizer2" class="customizer"></div></div>
    <div class="modal-btns"><button class="btn primary" data-close>Done</button></div>`);
  const st = new AvatarStage($('#preview2'));
  st.set(app.profile.avatar, app.profile.image);
  let lastImage = app.profile.image;
  let timer = null;
  renderCustomizer($('#customizer2'), app.profile, (p) => {
    app.profile = p;
    saveProfile(p);
    st.set(p.avatar, p.image);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const payload = { name: p.name, avatar: p.avatar };
      if (p.image !== lastImage) { payload.image = p.image; payload.pictureRules = safe.picturesOk(); lastImage = p.image; }
      emit('avatar', payload, (res) => !res.ok && toast(`⚠️ ${esc(res.error)}`, 'err'));
    }, 250);
  }, { stage: st });
  app.hud.onModalClose = () => st.stop();
}

// ======================= KEYBOARD =======================
window.addEventListener('keydown', (e) => {
  if (!app.hud) return;
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  if (e.key === 'Escape' && app.pool && app.pool.escape()) return; // the cue goes back, no shot
  if (e.key === 'Escape' && app.hud.modalKind) { app.hud.closeModal(); return; }
  if (e.key === 'Escape' && !$('#fullsheet').classList.contains('hidden')) { $('#fullsheet .x').click(); return; }
  if (e.key === 'Escape' && app.float) { closeFloat(); return; }
  if (e.key === 'Escape' && app.hud.fanOpen) { app.hud.toggleFan(false); return; }
  if (e.key === 'Escape' && app.imm.wheel) { app.imm.closeWheel(false); return; }
  if (e.key === 'Escape' && !typing && app.imm.on) { app.imm.toggleMenu(); return; }
  // Hold TAB: everything (players, the table's scores, wallet, chat history). Release: gone.
  if (e.key === 'Tab' && !typing && !app.hud.modalKind) { e.preventDefault(); app.imm.showTab(true); return; }
  if (e.code === 'F3') { e.preventDefault(); app.perfFull = !app.perfFull; renderPerfOverlay(true); return; }
  if (typing || app.hud.modalKind) return;
  const seated = myTable();
  // Hold B: emote wheel. A quick tap of B still buys at the Mitro Tycoon table.
  if (e.code === 'KeyB') {
    if (!e.repeat) app.imm.wheelKeyDown(() => { if (seated === 'tycoon') app.hud.hotkey('KeyB'); });
    return;
  }
  if (e.code === 'Space' && seated) {
    // Seated: Space never jumps (or presses a focused button). At poker it peeks.
    e.preventDefault();
    if (document.activeElement && document.activeElement.tagName === 'BUTTON') document.activeElement.blur();
    if (!e.repeat) setPeek(true);
    return;
  }
  if (e.code === 'KeyG' && !e.repeat) { if (myDrink()) drink('sip'); else toast('🍸 Walk up to the bar and press <kbd>E</kbd> for a drink.'); return; }
  if (seated === 'pool' && !e.repeat && app.pool.key(e.code)) return;
  // At the poker table C and F stay check/call and fold while it's your turn.
  const pokerTurn = seated === 'poker' && app.poker.isMyTurn();
  if (e.code === 'KeyC' && !e.repeat && !pokerTurn) { smokeKey(); return; }
  if (e.code === 'KeyF' && !e.repeat && !pokerTurn) { giftKey(); return; }
  if (e.code === 'KeyX' && !e.repeat && myDrink()) { drink('drop'); return; }
  if (e.key === 'Enter') { e.preventDefault(); app.world.unlock(); $('#chat-input').focus(); return; }
  if (e.code === 'KeyM') { showMap(); return; }
  if (e.code === 'KeyK' && app.voice.enabled) { if (prefs.ptt) { if (!e.repeat) app.voice.toggleMute(false); } else app.voice.toggleMute(); return; }
  if (e.code === 'KeyV') { toggleView(); return; }
  if (e.code === 'KeyP' && !seated && !e.repeat) { closeFloat(); app.photo.open(); return; } // (at a table P is part of the game: use the menu)
  const n = Number(e.key);
  if (n >= 1 && n <= EMOTE_KEYS.length) { emote(EMOTE_KEYS[n - 1]); return; }
  const table = myTable();
  if (!table && e.code === 'KeyE' && useNearby()) return;
  if (table && e.code === 'KeyQ') { stand(); return; }
  if (table === 'poker' && app.poker.hotkey(e.code)) return;
  if (!e.repeat && app.clubHud.hotkey(e.code)) return;
  if (table === 'tycoon') app.hud.hotkey(e.code);
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyK' && prefs.ptt && app.voice && app.voice.enabled) app.voice.toggleMute(true);
  if (!app.hud) return;
  if (e.key === 'Tab') { app.imm.showTab(false); return; }
  if (e.code === 'KeyB') { app.imm.wheelKeyUp(); return; }
  if (e.code !== 'Space') return;
  if (app.peeking || app.peekHeld) setPeek(false);
  if (myTable() && document.activeElement && document.activeElement.tagName === 'BUTTON') e.preventDefault();
});
window.addEventListener('blur', () => { if (app.peeking || app.peekHeld) setPeek(false); });
document.addEventListener('pointerlockchange', () => {
  const w = app.world;
  const locked = Boolean(w && w.locked());
  $('#crosshair').classList.toggle('hidden', !locked);
  $('#click-hint').classList.toggle('dim', locked);
  if (!w || !app.imm) return;
  if (locked) { app.imm.closeMenu(); w.selfUnlock = false; return; }
  // Esc while walking frees the mouse (the browser eats that key press): open the menu, like any game.
  const ours = w.selfUnlock;
  w.selfUnlock = false;
  if (app.pool && app.pool.escape()) return; // Esc with the cue drawn back only puts the cue back
  if (!ours && app.imm.on && !app.hud.modalKind && !app.float && !app.imm.wheel) app.imm.openMenu();
});

shell.registerWorker({ inRoom: () => Boolean(app.world) });
if (isMobile() && !app.code) setTimeout(shell.showInstallHint, 1200);
// The code field opens the letter keyboard, in capitals.
$('#join-code').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });

window.__app = app; // handy for debugging in the console
