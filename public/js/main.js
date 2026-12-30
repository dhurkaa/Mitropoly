import { World } from './world.js';
import { LEVELS } from './perf.js';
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
import { PokerHud } from './pokerHud.js';
import { OkeyHud } from './okeyHud.js';
import { Voice } from './voice.js';
import { EMOTES } from './avatar.js';
import { renderCustomizer, loadProfile, saveProfile } from './customizer.js';
import * as sfx from './sfx.js';
import * as audio from './audio.js';
import { ROOM_THEMES } from './room.js';
import { DRINKS } from './drinks.js';
import { scoreTableHtml } from './chalkboard.js';
import { LinePlayer, mountRecorder, getLines, hasAnyLine, announce, announcerEnabled, setAnnouncer } from './voiceLines.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SESSION_KEY = 'mitropoly.session';
const LAST_ROOM_KEY = 'mitropoly.lastRoom';
const HOST_KEY = 'mitropoly.hostSettings';
const LOW = new URLSearchParams(location.search).has('lowgfx');
const EMOTE_KEYS = ['wave', 'dance', 'laugh', 'facepalm', 'cheer', 'clap'];
const VOLUME_KEY = 'mitropoly.volume';
const VOICE_ASKED_KEY = 'mitropoly.voiceLinesAsked';
const VOLUMES = [['master', 'Master', 0.9], ['sfx', 'Sound effects', 0.85], ['vo', 'Character voices & announcer', 0.9], ['voice', 'Voice chat', 1]];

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
  pokerSeq: 0,
  gotMonopoly: false,
  gotPoker: false,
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
};

// ======================= MENU =======================
// Phones: fewer polygons from the start (the menu's character and the room share their shapes).
if (isMobile() && touchDevice()) setDetail(isPhone() ? 0.8 : 1);
const stage = new AvatarStage($('#preview'));
const refreshStage = () => stage.set(app.profile.avatar, app.profile.image);
refreshStage();
renderCustomizer($('#customizer'), app.profile, (p) => { app.profile = p; saveProfile(p); refreshStage(); }, { stage });

const params = new URLSearchParams(location.search);
if (params.get('room')) $('#join-code').value = params.get('room').toUpperCase();
const lastRoom = localStorage.getItem(LAST_ROOM_KEY);
if (lastRoom) { $('#btn-rejoin').innerHTML = `↩ Rejoin <b>${esc(lastRoom)}</b>`; $('#btn-rejoin').classList.remove('hidden'); }

const menuError = (msg) => { $('#menu-error').textContent = msg || ''; };
const requireName = () => {
  if (!app.profile.name.trim()) { menuError('Type your name first.'); $('#cz-name')?.focus(); return false; }
  return true;
};
const joinPayload = (extra = {}) => ({
  ...extra, clientId: app.session.clientId, secret: app.session.secret,
  diffs: isMobile(), name: app.profile.name.trim() || 'Player', avatar: app.profile.avatar, image: app.profile.image,
});

$('#btn-create').onclick = () => { sfx.unlockAudio(); if (requireName()) openHostSetup(); };
const join = (code) => {
  sfx.unlockAudio();
  if (!requireName()) return;
  if (!code || code.length < 5) return menuError('Enter the 5-letter lobby code.');
  app.socket.emit('join', joinPayload({ code }), (res) => (res.ok ? enterRoom(res) : menuError(res.error)));
};
$('#btn-join').onclick = () => join($('#join-code').value.trim().toUpperCase());
$('#join-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#btn-join').click(); });
$('#btn-rejoin').onclick = () => join(lastRoom);

function openHostSetup() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(HOST_KEY)) || {}; } catch { /* none */ }
  const opt = (vals, cur, fmt) => vals.map((v) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${fmt(v)}</option>`).join('');
  const box = $('#menu-modal .modal-box');
  box.innerHTML = `
    <h2>🏠 Host a lobby</h2>
    <p class="muted">Your friends join with a 5-letter code. The room has a Monopoly table and a Texas Hold'em table. Everyone can sit wherever they like.</p>
    <div class="host-grid">
      <label class="field wide"><span>Lobby name</span><input id="h-name" maxlength="28" value="${esc(saved.lobbyName || `${app.profile.name.trim()}'s Game Night`)}"></label>
      <label class="field wide"><span>Room mood</span><select id="h-theme">${opt(Object.keys(ROOM_THEMES), saved.theme || 'classic', (v) => ROOM_THEMES[v].label)}</select></label>
      <div class="host-card m">
        <div class="hc-title">🎲 Monopoly</div>
        <label class="field"><span>Starting money</span><select id="h-cash">${opt([1000, 1500, 2000, 3000, 5000], saved.startingCash || 1500, (v) => `${v} Maka${v === 1500 ? ' (classic)' : ''}`)}</select></label>
        <label class="field"><span>Passing GO pays</span><select id="h-go-salary">${opt([100, 200, 300, 400], saved.goSalary || 200, (v) => `${v} Maka${v === 200 ? ' (classic)' : ''}`)}</select></label>
        <p class="muted small">Classic rules, auctions, trades, up to 8 players.</p>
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
    </div>
    <div class="modal-btns"><button class="btn ghost" id="h-cancel">Cancel</button><button class="btn primary big" id="h-go">Create lobby</button></div>`;
  $('#menu-modal').classList.remove('hidden');
  $('#h-cancel').onclick = () => $('#menu-modal').classList.add('hidden');
  $('#h-go').onclick = () => {
    const settings = {
      lobbyName: $('#h-name').value.trim(),
      startingCash: Number($('#h-cash').value),
      buyIn: Number($('#h-buyin').value),
      blindsLevel: Number($('#h-blinds').value),
      goSalary: Number($('#h-go-salary').value),
      theme: $('#h-theme').value,
      rebuyWaits: $('#h-waits').value.split(/[\s,;]+/).map(Number).filter((n) => Number.isFinite(n) && n >= 0),
      dartsFee: Number($('#h-darts').value),
      cigPrice: Number($('#h-cig').value),
    };
    localStorage.setItem(HOST_KEY, JSON.stringify(settings));
    $('#h-go').disabled = true;
    app.socket.emit('create', joinPayload({ settings }), (res) => {
      $('#menu-modal').classList.add('hidden');
      if (res.ok) enterRoom(res); else menuError(res.error);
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
  const order = table === 'okey' ? [0, 2, 1, 3] : [0, 4, 2, 6, 1, 5, 3, 7];
  const seat = order.find((s) => !taken.has(s));
  if (seat === undefined) return toast('That table is full.', 'err');
  sitAt(table, seat);
}
function stand() { emit('stand', null, (res) => !res.ok && toast(`⚠️ ${esc(res.error)}`, 'err')); }
function emote(name) { app.socket.emit('emote', name); }

function enterRoom(res) {
  app.code = res.code;
  app.board = res.board;
  localStorage.setItem(LAST_ROOM_KEY, res.code);
  const keep = new URLSearchParams(location.search);
  keep.set('room', res.code);
  history.replaceState(null, '', `?${keep}`);
  document.title = `${res.board.title} · ${res.code}`;
  if (app.world) return; // reconnect

  $('#menu').classList.add('hidden');
  $('#hud').classList.remove('hidden');
  document.documentElement.classList.add('in-room');
  stage.stop();
  app.lines.lazy = isMobile();

  app.world = new World($('#scene'), {
    board: res.board,
    low: LOW,
    mobile: isMobile() && touchDevice() || new URLSearchParams(location.search).has('phonegfx') ? { tablet: isTablet() } : null,
    onHover: (i, x, y) => app.hud && app.hud.hover(i, x, y),
    onLocalMove: (t) => app.socket.volatile.emit('move', t),
    onPrompt: (html) => { const el = $('#sit-prompt'); el.innerHTML = html || ''; el.classList.toggle('hidden', !html); },
  });
  app.world.setLocal(app.session.clientId);
  app.hud = new Hud({
    board: res.board, me: app.session.clientId, act, emit, onEditCharacter: openCharacterEditor, onLeave: leave, onSitAny: sitAny,
    onGift: (id) => openGift(id, true), onDarts: () => openDartsPanel(), onHouseRules: () => openHouseRules(),
  });
  app.okey = new OkeyHud({ me: app.session.clientId, emit, toast, onRack: (rows) => app.world.okey.setMyRack(rows), onStand: () => stand(),
    onSetup: () => app.mobile.openPanel('okey'), onConfirm: (title, html, yes) => app.hud.confirm(title, html, yes, { ok: 'Finish', kind: 'primary' }) });
  app.hud.onModal = (open) => { app.world.inputBlocked = open; if (open) app.world.unlock(); };
  app.poker = new PokerHud({
    me: app.session.clientId, currency: res.board.currency, emit, toast,
    onPeek: (on) => setPeek(on), onVoiceLines: () => openVoicePanel(), onScoreboard: () => openScoreboard(),
  });
  app.world.lines = app.lines;
  app.world.onAnnounce = (text) => announce(text);
  app.world.setShowSmoking(showSmoking());
  app.world.onFlickNote = (text) => { if (showSmoking()) toast(text, 'good'); };
  app.world.onDartThrow = (data) => {
    app.socket.emit('darts', { type: 'throw', data }, (r) => { if (!r.ok) toast(`⚠️ ${esc(r.error)}`, 'err'); });
  };
  app.world.onDartsTurn = () => { sfx.play('turn'); haptic('turn'); if (!app.world.stance) toast(tip('🎯 Your throw! Step up to the line (<kbd>E</kbd>).', '🎯 Your throw! Tap the darts line.'), 'good'); };
  app.voice = new Voice({ socket: app.socket, world: app.world, myId: app.session.clientId, onState: renderVoiceButton });
  setupMobile();
  // Every frame the listener follows your head; voices follow their speakers.
  app.world.onFrame = () => { audio.update(app.world.listenerPose()); app.voice.update(); flushHud(); renderDartMeter(); };
  setInterval(() => { renderDartsHud(); }, 500);

  // Emote bar
  $('#emote-bar').innerHTML = EMOTE_KEYS.map((k, i) => `<button class="emo" data-emote="${k}" title="${EMOTES[k].label} (${i + 1})">${EMOTES[k].label.split(' ')[0]}</button>`).join('');
  $('#emote-bar').querySelectorAll('[data-emote]').forEach((b) => { b.onclick = () => emote(b.dataset.emote); });

  if (app.pending.room) onRoom(app.pending.room);
  app.images.forEach((img, id) => app.world.setImage(id, img));
  if (app.pending.monopoly !== undefined) onMonopoly(app.pending.monopoly);
  if (app.pending.poker) onPoker(app.pending.poker);
  if (app.pending.darts) onDarts(app.pending.darts);
  if (app.pending.okey) onOkey(app.pending.okey);
  if (app.pending.chat) { app.hud.historyLoaded = true; app.pending.chat.forEach((m) => app.hud.addChat(m)); }
  uploadVoiceLines();
  app.world.start();
  setInterval(() => app.hud.setSpeaking(app.voice.speakingIds()), 400);
  setTimeout(() => toast(tip('👋 Walk up to a table and press <kbd>E</kbd> to sit. Press <kbd>1</kbd>–<kbd>6</kbd> for emotes.', '👋 Tap a chair to walk there and sit down.')), isMobile() ? 2500 : 800);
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
    seatedTap: (x, y) => {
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
      ${table === 'poker' ? item('panel-poker', '♠', 'Poker table') : table === 'okey' ? item('panel-okey', '🀄', 'Okey table') : table === 'monopoly' && app.hud.game ? item('panel-monopoly', '🎲', 'Monopoly players') : ''}
      ${table ? item('view', '🗺️', app.world.tableView ? 'Seat view' : 'View from above') : ''}
      ${item('panel-lobby', '👥', 'Players & tables')}
      ${item('voice', V.enabled ? '🔇' : '🎤', V.enabled ? 'Leave voice' : 'Join voice')}
      ${!amSmoking() ? item('light', '🚬', 'Light up') : ''}
      ${table ? '' : item('character', '🎨', 'Character')}
      ${item('panel-log', '📜', 'Chat & log')}
      ${table === 'monopoly' ? item('cam', '🎥', `Dice camera ${app.world.autoCam ? 'on' : 'off'}`) : ''}
      ${item('settings', '⚙️', 'Settings')}
      ${item('help', '❔', 'Help')}
      ${item('leave', '🚪', 'Leave', 'danger')}
    </div>`);
  const go = {
    invite: async () => {
      const url = `${location.origin}/?room=${app.code}`;
      try { if (navigator.share) await navigator.share({ title: 'MITROPOLY', text: `Join my game night, code ${app.code}`, url }); else { await navigator.clipboard.writeText(url); toast('📋 Invite link copied'); } } catch { /* closed the share sheet */ }
    },
    stand: () => stand(), view: () => toggleView(), light: () => smokeKey(), character: () => openCharacterEditor(),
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
  const wasStarted = app.room && app.room.monopolyStarted;
  const hadRoom = Boolean(app.room && app.world);
  const tableBefore = hadRoom ? myTable() : null;
  app.room = room;
  if (!app.world) { app.pending.room = room; return; }
  if (room.settings) app.world.setTheme(room.settings.theme);
  app.lines.sync(room.code, room.players);
  if (room.trays) app.world.setTrays(room.trays);
  if (room.scoreboard) {
    app.world.setScoreboard(`POKER NIGHT \u2013 ${room.settings.lobbyName}`, room.scoreboard.rows);
    if (app.float && app.float.kind === 'board') renderScoreboard();
  }
  if (hadRoom && room.monopolyStarted && !wasStarted) {
    const n = room.players.filter((p) => p.table === 'monopoly').length;
    toast(`🎲 Let's play! ${n} players · ${room.settings ? room.settings.startingCash : 1500} ${esc(app.board.currency)} each`, 'good');
  }
  app.world.setRoomPlayers(room.players);
  app.hud.setRoom(room);
  app.poker.setActive(myTable() === 'poker');
  app.okey.setActive(myTable() === 'okey');
  if (myTable() && app.world.stance) app.world.setStance(false);
  renderWallet();
  app.voice.reconcile(room.players);
  if (myTable() !== 'poker') setPeek(false);
  if (myTable() === 'poker' && tableBefore !== 'poker') {
    app.lines.warm(room.players.filter((p) => p.table === 'poker').map((p) => p.id));
    if (!isMobile()) askForVoiceLines(); // phones: in Settings, so nothing pops up over the table
  }
  if (myTable() === 'okey' && tableBefore !== 'okey' && isMobile()) app.world.me.pitch = -0.78; // the table above the rack
}

function onMonopoly(state) {
  if (!app.world) { app.pending.monopoly = state; return; }
  if (!state) { app.world.syncMonopoly(null, [], false); app.hud.setGame(null); return; }
  const fresh = state.events.filter((e) => e.seq > app.monoSeq);
  const initial = !app.gotMonopoly;
  app.gotMonopoly = true;
  if (state.events.length) app.monoSeq = Math.max(app.monoSeq, state.events[state.events.length - 1].seq);
  // Skip the animations when the tab is in the background or a backlog arrives after a reconnect,
  // otherwise every missed roll would replay one after another.
  const backlog = fresh.filter((e) => e.t === 'dice').length > 2;
  const animate = !initial && !document.hidden && !backlog;
  app.hud.animEndsAt = app.world.syncMonopoly(state, fresh, animate);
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
  // The first snapshot carries the table's recent history: don't replay it (sounds, voice lines).
  const fresh = app.gotPoker ? state.events.filter((e) => e.seq > app.pokerSeq) : [];
  app.gotPoker = true;
  if (state.events.length) app.pokerSeq = Math.max(app.pokerSeq, state.events[state.events.length - 1].seq);
  app.world.syncPoker(state, fresh);
  app.poker.setState(state, fresh, (html) => app.hud.addFeed(html));
  if (app.peeking && !app.poker.peekable()) setPeek(false);
}

// ======================= PEEKING =======================
/** Hold Space (or press the cards) to look at your hole cards. Only "peeking on/off" goes to the server. */
function setPeek(on) {
  const want = Boolean(on) && Boolean(app.poker) && myTable() === 'poker' && app.poker.peekable();
  if (want === app.peeking) return;
  app.peeking = want;
  app.poker.setPeek(want);
  app.world.setPeek(app.session.clientId, want);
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
    <div class="shop-row"><div><b>🚬 Cigarettes</b><div class="muted small">Pack of 20 from the bartender</div></div><button class="btn" id="bar-cigs">${app.room.settings.cigPrice ?? 50} ${esc(app.board.currency)}</button></div>`);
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
  el.innerHTML = `👛 <b>${Number(w.maka).toLocaleString('en-US')}</b> ${esc(app.board.currency)} <span class="muted">·</span> <span class="${cigs ? '' : 'muted'}">🚬 ${cigs} left</span>`;
}

// ======================= CIGARETTES =======================
const SMOKING_KEY = 'mitropoly.showSmoking';
const showSmoking = () => localStorage.getItem(SMOKING_KEY) !== 'off';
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
  if (w && !(w.cigarettes || w.packs)) { toast(`🚬 Out of cigarettes – buy a pack at the machine (${app.room.settings.cigPrice ?? 50} ${esc(app.board.currency)})`, 'err'); return; }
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
    <div class="shop-row"><div><b>Pack of 20</b><div class="muted small">MAKA Filters · a lighter comes free</div></div><button class="btn primary" id="shop-buy">${price} ${esc(app.board.currency)}</button></div>
    <p class="muted small">You have 👛 ${w.maka ?? '…'} ${esc(app.board.currency)} · 🚬 ${(w.cigarettes || 0) + (w.packs || 0) * 20}. Paid from your saved bankroll.</p>
    <p class="muted small keys"><kbd>C</kbd> light up / take a drag · <kbd>C</kbd><kbd>C</kbd> put it out · <kbd>F</kbd> offer one to the player you're looking at</p>`);
  $('#shop-buy', f.el).onclick = () => {
    app.socket.emit('cigs', null, (res) => {
      if (!res.ok) { toast(`⚠️ ${esc(res.error)}`, 'err'); return; }
      toast(`🚬 A fresh pack of 20 (−${res.price} ${esc(app.board.currency)}). ${tip('Press <kbd>C</kbd> to light up.', 'Light up from the ☰ menu.')}`, 'good');
      closeFloat();
    });
  };
}

const GIFT_LABEL = { cig: 'a cigarette', pack: 'a pack of cigarettes', light: 'a light' };
function openGift(targetId, viaLobby = false) {
  const t = app.room.players.find((p) => p.id === targetId);
  if (!t) return;
  const w = app.wallet || {};
  const f = openFloat('gift', `
    <div class="fp-head"><h3>🤝 ${esc(t.name)}</h3><button class="x" data-close title="Close (Esc)">✕</button></div>
    <div class="gift-btns">
      <button class="btn" data-g="cig" ${(w.cigarettes || 0) + (w.packs || 0) ? '' : 'disabled'}>🚬 Offer a cigarette</button>
      <button class="btn" data-g="pack" ${w.packs ? '' : 'disabled'}>📦 Offer a whole pack</button>
      ${viaLobby ? '' : `<button class="btn" data-g="light" ${t.smoke ? 'disabled' : ''}>🔥 Light their cigarette</button>`}
    </div>
    <p class="muted small">${esc(t.name)} gets to say yes or no.</p>`);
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

function giftKey() {
  const id = app.world.lookTarget();
  if (!id) { toast('🤝 Look at someone within about 2 m and press <kbd>F</kbd>.'); return; }
  openGift(id);
}

/** Someone offers you something: a small card with Accept / No thanks (hidden with "Show smoking" off). */
function onGiftOffer({ id, name, kind }) {
  if (!showSmoking()) return; // they'll see it run out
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
  state.log.filter((l) => l.seq > (app.dartsLog || 0)).forEach((l) => { if (app.gotDartsLog) app.hud.addFeed(`🎯 ${esc(l.text)}`); });
  if (state.log.length) app.dartsLog = state.log[state.log.length - 1].seq;
  app.gotDartsLog = true;
  fresh.forEach((ev) => {
    if (ev.t === 'dart' && ev.id === app.session.clientId) {
      const d = ev.dart;
      if (d.bust) setTimeout(() => haptic('bust'), (d.flight || 0.4) * 1000);
      setTimeout(() => toast(d.where === 'board' ? `🎯 <b>${d.label === 'MISS' ? 'Off the scoring area' : d.label}</b>${d.score ? ` · ${d.score}` : ''}${d.bust ? ' · <b>BUST</b>' : ''}` : d.where === 'wall' ? '🎯 Into the wall!' : '🎯 On the floor…', d.bust ? 'err' : ''), (d.flight || 0.4) * 1000);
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
  if (!show) return;
  // Only rebuild when something changed (this runs twice a second).
  const key = JSON.stringify([g.state, g.turn, g.darts, g.players.map((p) => [p.score, p.target]), g.hint, g.pot, g.winner, app.session.clientId === g.turn]);
  if (key === app.dartsHudKey) return;
  app.dartsHudKey = key;
  const cur = g.players.find((p) => p.id === g.turn);
  const left = g.state === 'playing' ? 3 - g.darts.length : 3;
  const mine = g.turn === app.session.clientId;
  el.innerHTML = `
    <div class="dh-head"><b>🎯 ${g.mode === '501' ? `501${g.doubleOut ? ' · double out' : ''}` : 'Around the Clock'}</b>${g.fee ? `<span class="muted small"> · pot ${g.pot}</span>` : ''}</div>
    ${g.state === 'lobby' ? `<div class="muted small">${g.players.length} waiting · ${g.creator === app.session.clientId ? 'you start it (E at the line)' : 'the creator starts it'}</div>` : ''}
    ${g.state === 'playing' && cur ? `<div class="dh-need">${g.mode === '501' ? cur.score : cur.target > 20 ? 'Bull' : cur.target}</div>` : ''}
    ${g.state === 'playing' ? `<div class="dh-turn ${mine ? 'mine' : ''}">${mine ? '<b>Your throw</b>' : `<b>${esc(cur ? cur.name : '')}</b> to throw`} <span class="darts-left">${'<i class="dart-ico"></i>'.repeat(Math.max(0, left))}${'<i class="dart-ico used"></i>'.repeat(3 - Math.max(0, left))}</span></div>
      <div class="dh-darts">${g.darts.map((d) => `<span class="${d.bust ? 'bad' : ''}">${d.label}</span>`).join(' ') || '&nbsp;'}</div>` : ''}
    ${g.state === 'over' ? `<div>🏆 <b>${esc((g.players.find((p) => p.id === g.winner) || {}).name || '')}</b> wins!</div>` : ''}
    <div class="dh-scores">${g.players.map((p) => `<div class="${p.id === g.turn ? 'cur' : ''}"><span>${esc(p.name)}</span><b>${g.mode === '501' ? p.score : p.target > 20 ? 'Bull' : p.target}</b></div>`).join('')}</div>
    ${g.hint && g.hint.length ? `<div class="dh-hint">Checkout: <b>${g.hint.join(' ')}</b></div>` : ''}`;
}

function renderDartsPanel() {
  const f = app.float;
  if (!f || f.kind !== 'darts') return;
  const g = dartsGame();
  const me = app.session.clientId;
  const fee = app.room.settings.dartsFee || 0;
  const body = $('.fp-darts', f.el);
  if (!g || g.state === 'over') {
    body.innerHTML = `
      ${g && g.state === 'over' ? `<p>🏆 Last game: <b>${esc((g.players.find((p) => p.id === g.winner) || {}).name || '')}</b> won.</p>` : '<p class="muted">No game waiting. Set one up and others can join.</p>'}
      <label class="field"><span>Game</span><select id="dg-mode"><option value="501">501</option><option value="clock">Around the Clock (1–20, then the bull)</option></select></label>
      <label class="check-row" id="dg-do-row"><input type="checkbox" id="dg-do" checked> Double out (finish on a double or the bull)</label>
      ${fee ? `<p class="muted small">Entry fee: <b>${fee} ${esc(app.board.currency)}</b> each, from your bankroll. The winner takes the pot.</p>` : ''}
      <div class="modal-btns"><button class="btn primary" id="dg-create">🎯 Create game</button></div>`;
    $('#dg-mode', body).onchange = (e) => { $('#dg-do-row', body).classList.toggle('hidden', e.target.value !== '501'); };
    $('#dg-create', body).onclick = () => dartsAct('create', { mode: $('#dg-mode', body).value, doubleOut: $('#dg-do', body).checked });
    return;
  }
  const joined = g.players.some((p) => p.id === me);
  body.innerHTML = `
    <p><b>${g.mode === '501' ? `501${g.doubleOut ? ' · double out' : ''}` : 'Around the Clock'}</b>${g.fee ? ` · entry ${g.fee} · pot <b>${g.pot}</b>` : ''} · ${g.state === 'lobby' ? 'waiting to start' : 'playing'}</p>
    <ul class="dp-list">${g.players.map((p) => `<li>${esc(p.name)}${p.id === g.creator ? ' <span class="muted small">(host)</span>' : ''}${p.id === me ? ' <span class="muted small">(you)</span>' : ''}<b>${g.mode === '501' ? p.score : p.target > 20 ? 'Bull' : p.target}</b></li>`).join('')}</ul>
    <div class="modal-btns">
      ${!joined && g.state === 'lobby' ? `<button class="btn primary" id="dg-join">Join${g.fee ? ` (${g.fee} ${esc(app.board.currency)})` : ''}</button>` : ''}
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
  if (!on) return;
  const now = performance.now();
  const flick = isMobile() && !prefs.easyAim;
  const shown = app.touch && app.touch.lastFlick && now - app.touch.lastFlick.at < 900 ? app.touch.lastFlick.power : null;
  const p = shown ?? w.powerAt(now);
  el.classList.toggle('flick', flick);
  if (flick) $('.dm-arc path.v', el).style.strokeDashoffset = String(100 - (shown ?? 0) * 100);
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
  app.okey.setState(state, fresh, myTable() === 'okey' ? (html) => app.hud.addFeed(html) : null);
  app.world.syncOkey(state, fresh);
}

// ======================= HOUSE RULES (host) =======================
function openHouseRules() {
  const S = app.room.settings;
  const f = openFloat('rules', `
    <div class="fp-head"><h3>🏠 House rules</h3><button class="x" data-close title="Close (Esc)">✕</button></div>
    <label class="field"><span>Poker rebuy waits (minutes, then doubling, max 24 h)</span><input id="hr-waits" value="${esc((S.rebuyWaits || [5, 15, 30]).join(', '))}"></label>
    <label class="field"><span>Pack of cigarettes (Maka)</span><input id="hr-cig" type="number" min="0" max="10000" value="${S.cigPrice ?? 50}"></label>
    <label class="field"><span>Darts entry fee (Maka, 0 = off)</span><input id="hr-darts" type="number" min="0" max="10000" value="${S.dartsFee || 0}"></label>
    <div class="modal-btns"><button class="btn primary" id="hr-save">Save</button></div>`);
  $('#hr-save', f.el).onclick = () => {
    emit('houseRules', { rebuyWaits: $('#hr-waits', f.el).value, cigPrice: Number($('#hr-cig', f.el).value), dartsFee: Number($('#hr-darts', f.el).value) }, (res) => {
      if (!res.ok) toast(`⚠️ ${esc(res.error)}`, 'err'); else { toast('🏠 House rules saved.', 'good'); closeFloat(); }
    });
  };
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
    ${check('faceUp', 'Poker: my cards always face up (only I see them)')}${check('ptt', M ? 'Hold the microphone button to talk' : 'Hold M to talk')}${check('voiceTable', 'Voice: my table only')}`;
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
    <div class="vol-grid">${VOLUMES.map(([k, label]) => `
      <label class="vol"><span>${label}</span><input type="range" min="0" max="1" step="0.05" data-vol="${k}" value="${app.volumes[k]}"><b>${Math.round(app.volumes[k] * 100)}%</b></label>`).join('')}
    </div>
    ${deviceSettingsHtml()}
    <h4>Graphics</h4>
    <label class="vol gfx-row"><span>Quality</span><select id="set-gfx">${[['auto', 'Auto (keeps it smooth)'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra (strong graphics cards)']].filter(([k]) => k === 'auto' || app.world.quality.levels[k]).map(([k, l]) => `<option value="${k}" ${app.world.quality.mode === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <div class="muted small" id="gfx-now"></div>
    <label class="check-row"><input type="checkbox" id="set-ann" ${announcerEnabled() ? 'checked' : ''}> Poker announcer reads out actions for lines nobody recorded</label>
    <label class="check-row"><input type="checkbox" id="set-smoke" ${showSmoking() ? 'checked' : ''}> Show smoking (cigarettes, smoke and offers; only on your screen)</label>
    <h4>🎙️ My poker voice lines</h4>
    <div class="fp-rec"></div>`);
  f.el.querySelectorAll('[data-vol]').forEach((r) => {
    r.oninput = () => {
      const k = r.dataset.vol;
      app.volumes[k] = Number(r.value);
      audio.setVolume(k, app.volumes[k]);
      r.nextElementSibling.textContent = `${Math.round(app.volumes[k] * 100)}%`;
      localStorage.setItem(VOLUME_KEY, JSON.stringify(app.volumes));
    };
  });
  bindDeviceSettings(f.el);
  const gfxNow = () => {
    const Q = app.world.quality;
    if (Q.mobile) {
      $('#gfx-now', f.el).textContent = `Now: ${Q.levels[Q.level].label}, ${Math.round((Q.ratio() / (window.devicePixelRatio || 1)) * 100)}% resolution. It adjusts itself to stay smooth and cool.`;
      return;
    }
    const what = { low: 'no shadows or effects, fastest', medium: 'shadows, ambient occlusion, light in the air, glow', high: '+ soft shadows, moonlight, floor reflections', ultra: '+ sharper everything' };
    $('#gfx-now', f.el).textContent = `${Q.mode === 'auto' ? `Now: ${LEVELS[Q.level].label}. ` : ''}${LEVELS[Q.level].label}: ${what[Q.level]}.${Q.level !== 'low' && !surfacesOn() ? ' Reload the page to get the detailed surfaces too.' : ''}`;
  };
  gfxNow();
  $('#set-gfx', f.el).onchange = (e) => { app.world.quality.setMode(e.target.value); gfxNow(); };
  $('#set-ann', f.el).onchange = (e) => setAnnouncer(e.target.checked);
  $('#set-smoke', f.el).onchange = (e) => { localStorage.setItem(SMOKING_KEY, e.target.checked ? 'on' : 'off'); app.world.setShowSmoking(e.target.checked); };
  const rec = mountRecorder($('.fp-rec', f.el), { onChange: sendVoiceLine });
  f.onClose = () => rec.destroy();
}

const S = app.socket;
/** Table states come whole, or (phones) as patches against the last one: "poker~". */
const states = {};
function onState(name, handler) {
  S.on(name, (s) => { states[name] = s; handler(s); });
  S.on(`${name}~`, (p) => { if (states[name]) { states[name] = patch(states[name], p); handler(states[name]); } });
}
onState('room', onRoom);
onState('monopoly', onMonopoly);
onState('poker', onPoker);
S.on('move', (t) => app.world && app.world.applyMove(t.id, t));
S.on('emote', ({ id, name }) => app.world && app.world.playEmote(id, name));
S.on('images', (list) => list.forEach(({ id, image }) => { app.images.set(id, image); app.world && app.world.setImage(id, image); }));
S.on('avatarImage', ({ id, image }) => { app.images.set(id, image); app.world && app.world.setImage(id, image); });
S.on('chat', (m) => app.hud && app.hud.addChat(m));
S.on('chatHistory', (list) => {
  if (!app.hud) { app.pending.chat = list; return; }
  if (!app.hud.historyLoaded) { app.hud.historyLoaded = true; list.forEach((m) => app.hud.addChat(m)); }
});
S.on('playerLeft', ({ id }) => app.world && app.world.removePlayer(id));
S.on('drinkFx', (fx) => app.world && app.world.drinkFx(fx));
onState('darts', onDarts);
onState('okey', onOkey);
S.on('wallet', (w) => { app.wallet = w; if (app.hud) renderWallet(); });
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
  if (fx.id === app.session.clientId && showSmoking()) toast('🚬 That was the last one: the empty pack goes in the ashtray.');
});
S.on('giftFx', (fx) => {
  if (!app.world) return;
  app.world.giftFx(fx);
  if (fx.to === app.session.clientId && fx.kind !== 'light' && showSmoking()) toast(`🚬 ${esc(app.hud.nameOf(fx.from))} gave you ${GIFT_LABEL[fx.kind]}.`, 'good');
  if (fx.from === app.session.clientId) toast(`🤝 ${esc(app.hud.nameOf(fx.to))} accepted.`, 'good');
});
S.on('shopFx', (fx) => app.world && app.world.shopFx(fx));
S.on('giftOffer', onGiftOffer);
S.on('giftAnswer', ({ name, kind }) => toast(`${esc(name)} said no thanks to ${GIFT_LABEL[kind] || 'that'}.`));
S.on('notice', ({ text }) => toast(`⚠️ ${esc(text)}`, 'err'));
S.on('peek', ({ id, on }) => { if (app.world && id !== app.session.clientId) app.world.setPeek(id, on); });
S.on('monopolyReset', () => { app.hudQueue = null; app.gotMonopoly = false; app.monoSeq = 0; if (app.hud) app.hud.closeModal(); });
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
$('#btn-leave').onclick = () => app.hud.confirm('Leave the lobby?', myTable() === 'monopoly' && app.room.monopolyStarted ? 'You will be declared bankrupt in the Monopoly game.' : 'You can join again with the code.', leave);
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
  if (!v.enabled && isMobile() && !sure && !sessionStorage.getItem('mitropoly.voiceData')) {
    const cell = onCellular();
    if (cell || (cell === null && isPhone())) {
      sessionStorage.setItem('mitropoly.voiceData', '1');
      app.hud.confirm('🎙️ Join voice chat?', `${cell ? 'You are on mobile data.' : 'If you are on mobile data:'} Voice uses about 30 MB an hour for each person you talk with. “Voice: my table only” in Settings uses less.`, () => toggleVoice(true));
      return;
    }
  }
  if (!v.enabled) {
    try {
      const r = await v.enable();
      toast(r.listenOnly ? '🎧 No microphone access — you can listen but not talk.' : prefs.ptt ? tip('🎙️ Voice on. Hold M to talk.', '🎙️ Voice on. Hold the microphone to talk.') : tip('🎙️ Voice on. Press M to mute.', '🎙️ Voice on. Tap the microphone to mute.'), r.listenOnly ? 'err' : '');
    } catch (err) { toast(`⚠️ Voice failed: ${esc(err.message)}`, 'err'); }
  } else if (v.stream) v.toggleMute();
  else v.disable();
}

function renderVoiceButton(s) {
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
      if (p.image !== lastImage) { payload.image = p.image; lastImage = p.image; }
      emit('avatar', payload, (res) => !res.ok && toast(`⚠️ ${esc(res.error)}`, 'err'));
    }, 250);
  }, { stage: st });
  app.hud.onModalClose = () => st.stop();
}

// ======================= KEYBOARD =======================
window.addEventListener('keydown', (e) => {
  if (!app.hud) return;
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  if (e.key === 'Tab' && !typing && app.overview) { e.preventDefault(); if (!e.repeat) app.overview.show(); return; }
  if (e.key === 'Escape' && app.hud.modalKind) { app.hud.closeModal(); return; }
  if (e.key === 'Escape' && app.float) { closeFloat(); return; }
  if (typing || app.hud.modalKind) return;
  const seated = myTable();
  if (e.code === 'Space' && seated) {
    // Seated: Space never jumps (or presses a focused button). At poker it peeks.
    e.preventDefault();
    if (document.activeElement && document.activeElement.tagName === 'BUTTON') document.activeElement.blur();
    if (seated === 'poker' && !e.repeat) setPeek(true);
    return;
  }
  if (e.code === 'KeyG' && !e.repeat) { if (myDrink()) drink('sip'); else toast('🍸 Walk up to the bar and press <kbd>E</kbd> for a drink.'); return; }
  // At the poker table C and F stay check/call and fold while it's your turn.
  const pokerTurn = seated === 'poker' && app.poker.isMyTurn();
  if (e.code === 'KeyC' && !e.repeat && !pokerTurn) { smokeKey(); return; }
  if (e.code === 'KeyF' && !e.repeat && !pokerTurn) { giftKey(); return; }
  if (e.code === 'KeyX' && !e.repeat && myDrink()) { drink('drop'); return; }
  if (e.key === 'Enter') { e.preventDefault(); app.world.unlock(); $('#chat-input').focus(); return; }
  if (e.code === 'KeyM' && app.voice.enabled) { if (prefs.ptt) { if (!e.repeat) app.voice.toggleMute(false); } else app.voice.toggleMute(); return; }
  if (e.code === 'KeyV') { toggleView(); return; }
  const n = Number(e.key);
  if (n >= 1 && n <= EMOTE_KEYS.length) { emote(EMOTE_KEYS[n - 1]); return; }
  const table = myTable();
  if (!table && e.code === 'KeyE' && useNearby()) return;
  if (table && e.code === 'KeyQ') { stand(); return; }
  if (table === 'poker' && app.poker.hotkey(e.code)) return;
  if (table === 'monopoly') app.hud.hotkey(e.code);
});
window.addEventListener('keyup', (e) => {
  if (e.key === 'Tab' && app.overview) app.overview.close();
  if (e.code === 'KeyM' && prefs.ptt && app.voice && app.voice.enabled) app.voice.toggleMute(true);
  if (e.code !== 'Space' || !app.hud) return;
  if (app.peeking) setPeek(false);
  if (myTable() && document.activeElement && document.activeElement.tagName === 'BUTTON') e.preventDefault();
});
window.addEventListener('blur', () => { if (app.peeking) setPeek(false); });
document.addEventListener('pointerlockchange', () => {
  $('#crosshair').classList.toggle('hidden', !app.world || !app.world.locked());
  $('#click-hint').classList.toggle('dim', Boolean(app.world && app.world.locked()));
});

shell.registerWorker({ inRoom: () => Boolean(app.world) });
if (isMobile() && !app.code) setTimeout(shell.showInstallHint, 1200);
// The code field opens the letter keyboard, in capitals.
$('#join-code').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });

window.__app = app; // handy for debugging in the console
