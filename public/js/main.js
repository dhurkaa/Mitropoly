import { World } from './world.js';
import { AvatarStage } from './preview.js';
import { Hud } from './hud.js';
import { PokerHud } from './pokerHud.js';
import { Voice } from './voice.js';
import { EMOTES } from './avatar.js';
import { renderCustomizer, loadProfile, saveProfile } from './customizer.js';
import * as sfx from './sfx.js';
import * as audio from './audio.js';
import { ROOM_THEMES } from './room.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SESSION_KEY = 'mitropoly.session';
const LAST_ROOM_KEY = 'mitropoly.lastRoom';
const HOST_KEY = 'mitropoly.hostSettings';
const LOW = new URLSearchParams(location.search).has('lowgfx');
const EMOTE_KEYS = ['wave', 'dance', 'laugh', 'facepalm', 'cheer', 'clap'];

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
  images: new Map(),
  pending: {},
};

// ======================= MENU =======================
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
  name: app.profile.name.trim() || 'Player', avatar: app.profile.avatar, image: app.profile.image,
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
  const order = table === 'monopoly' ? [0, 4, 2, 6, 1, 5, 3, 7] : [0, 4, 2, 6, 1, 5, 3, 7];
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
  stage.stop();

  app.world = new World($('#scene'), {
    board: res.board,
    low: LOW,
    onHover: (i, x, y) => app.hud && app.hud.hover(i, x, y),
    onLocalMove: (t) => app.socket.volatile.emit('move', t),
    onPrompt: (html) => { const el = $('#sit-prompt'); el.innerHTML = html || ''; el.classList.toggle('hidden', !html); },
  });
  app.world.setLocal(app.session.clientId);
  app.hud = new Hud({ board: res.board, me: app.session.clientId, act, emit, onEditCharacter: openCharacterEditor, onLeave: leave, onSitAny: sitAny });
  app.hud.onModal = (open) => { app.world.inputBlocked = open; if (open) app.world.unlock(); };
  app.poker = new PokerHud({ me: app.session.clientId, currency: res.board.currency, emit, toast });
  app.voice = new Voice({ socket: app.socket, world: app.world, myId: app.session.clientId, onState: renderVoiceButton });
  // Every frame the listener follows your head; voices follow their speakers.
  app.world.onFrame = () => { audio.update(app.world.listenerPose()); app.voice.update(); flushHud(); };

  // Emote bar
  $('#emote-bar').innerHTML = EMOTE_KEYS.map((k, i) => `<button class="emo" data-emote="${k}" title="${EMOTES[k].label} (${i + 1})">${EMOTES[k].label.split(' ')[0]}</button>`).join('');
  $('#emote-bar').querySelectorAll('[data-emote]').forEach((b) => { b.onclick = () => emote(b.dataset.emote); });

  if (app.pending.room) onRoom(app.pending.room);
  app.images.forEach((img, id) => app.world.setImage(id, img));
  if (app.pending.monopoly !== undefined) onMonopoly(app.pending.monopoly);
  if (app.pending.poker) onPoker(app.pending.poker);
  if (app.pending.chat) { app.hud.historyLoaded = true; app.pending.chat.forEach((m) => app.hud.addChat(m)); }
  app.world.start();
  setInterval(() => app.hud.setSpeaking(app.voice.speakingIds()), 400);
  setTimeout(() => toast('👋 Walk up to a table and press <kbd>E</kbd> to sit. Press <kbd>1</kbd>–<kbd>6</kbd> for emotes.'), 800);
}

function myTable() {
  const me = app.room && app.room.players.find((p) => p.id === app.session.clientId);
  return me ? me.table : null;
}

function onRoom(room) {
  const wasStarted = app.room && app.room.monopolyStarted;
  const hadRoom = Boolean(app.room && app.world);
  app.room = room;
  if (!app.world) { app.pending.room = room; return; }
  if (room.settings) app.world.setTheme(room.settings.theme);
  if (hadRoom && room.monopolyStarted && !wasStarted) {
    const n = room.players.filter((p) => p.table === 'monopoly').length;
    toast(`🎲 Let's play! ${n} players · ${room.settings ? room.settings.startingCash : 1500} ${esc(app.board.currency)} each`, 'good');
  }
  app.world.setRoomPlayers(room.players);
  app.hud.setRoom(room);
  app.poker.setActive(myTable() === 'poker');
  app.voice.reconcile(room.players);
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
  const fresh = state.events.filter((e) => e.seq > app.pokerSeq);
  if (state.events.length) app.pokerSeq = Math.max(app.pokerSeq, state.events[state.events.length - 1].seq);
  app.world.syncPoker(state, fresh);
  app.poker.setState(state, fresh, (html) => app.hud.addFeed(html));
}

const S = app.socket;
S.on('room', onRoom);
S.on('monopoly', onMonopoly);
S.on('poker', onPoker);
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
S.on('monopolyReset', () => { app.hudQueue = null; app.gotMonopoly = false; app.monoSeq = 0; if (app.hud) app.hud.closeModal(); });
S.on('kicked', () => { localStorage.removeItem(LAST_ROOM_KEY); alert('The host removed you from the lobby.'); location.href = '/'; });
S.on('connect', () => {
  if (!app.code) return;
  S.emit('join', joinPayload({ code: app.code }), (res) => {
    if (!res.ok) { toast(`⚠️ ${esc(res.error)}`, 'err'); return; }
    if (app.voice && app.voice.enabled) S.emit('voice', true);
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

async function toggleVoice() {
  const v = app.voice;
  if (!v.enabled) {
    try {
      const r = await v.enable();
      toast(r.listenOnly ? '🎧 No microphone access — you can listen but not talk.' : '🎙️ Voice on. Press M to mute.', r.listenOnly ? 'err' : '');
    } catch (err) { toast(`⚠️ Voice failed: ${esc(err.message)}`, 'err'); }
  } else if (v.stream) v.toggleMute();
  else v.disable();
}

function renderVoiceButton(s) {
  const b = $('#btn-voice');
  b.classList.toggle('on', s.enabled && !s.muted);
  b.classList.toggle('speaking', Boolean(s.speaking));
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
  if (e.key === 'Escape' && app.hud.modalKind) { app.hud.closeModal(); return; }
  if (typing || app.hud.modalKind) return;
  if (e.key === 'Enter') { e.preventDefault(); app.world.unlock(); $('#chat-input').focus(); return; }
  if (e.code === 'KeyM' && app.voice.enabled) { app.voice.toggleMute(); return; }
  if (e.code === 'KeyV') { toggleView(); return; }
  const n = Number(e.key);
  if (n >= 1 && n <= EMOTE_KEYS.length) { emote(EMOTE_KEYS[n - 1]); return; }
  const table = myTable();
  if (!table && e.code === 'KeyE' && app.world.nearSeat) { sitAt(app.world.nearSeat.table, app.world.nearSeat.seat); return; }
  if (table && e.code === 'KeyQ') { stand(); return; }
  if (table === 'poker' && app.poker.hotkey(e.code)) return;
  if (table === 'monopoly') app.hud.hotkey(e.code);
});
document.addEventListener('pointerlockchange', () => {
  $('#crosshair').classList.toggle('hidden', !app.world || !app.world.locked());
  $('#click-hint').classList.toggle('dim', Boolean(app.world && app.world.locked()));
});

window.__app = app; // handy for debugging in the console
