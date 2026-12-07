import { World, AvatarPreview } from './world.js';
import { Hud } from './hud.js';
import { Voice } from './voice.js';
import { renderCustomizer, loadProfile, saveProfile } from './customizer.js';
import { renderSettingsForm, DEFAULT_SETTINGS } from './lobbySettings.js';
import * as sfx from './sfx.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SESSION_KEY = 'mitropoly.session';
const LAST_ROOM_KEY = 'mitropoly.lastRoom';

// ---------- identity ----------
function session() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY));
    if (s && s.clientId && s.secret) return s;
  } catch { /* new session */ }
  const rand = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
  const s = { clientId: rand(), secret: rand() };
  localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  return s;
}

const app = {
  socket: io({ transports: ['websocket', 'polling'] }),
  session: session(),
  profile: loadProfile(),
  board: null,
  code: null,
  world: null,
  hud: null,
  voice: null,
  room: null,
  lastSeq: 0,
  gotGame: false,
  images: new Map(),
};

// ---------- menu ----------
const preview = new AvatarPreview($('#preview'));
const refreshPreview = () => {
  preview.set(app.profile.avatar, app.profile.image);
  $('#stage-name').textContent = app.profile.name.trim() || 'Your name here';
};
refreshPreview();

renderCustomizer($('#customizer'), app.profile, (p) => {
  app.profile = p;
  saveProfile(p);
  refreshPreview();
}, { onFocus: (f) => preview.setFocus(f) });
$('#pv-face').onclick = () => preview.setFocus('face');
$('#pv-body').onclick = () => { preview.setFocus('body'); preview.zoom = 0; };
$('#pv-wave').onclick = () => preview.react('wave');
$('#pv-cheer').onclick = () => preview.react('cheer');

const params = new URLSearchParams(location.search);
if (params.get('room')) $('#join-code').value = params.get('room').toUpperCase();
const lastRoom = localStorage.getItem(LAST_ROOM_KEY);
if (lastRoom) {
  $('#btn-rejoin').textContent = `↩ Rejoin ${lastRoom}`;
  $('#btn-rejoin').classList.remove('hidden');
}

function menuError(msg) { $('#menu-error').textContent = msg || ''; }

function joinPayload(extra = {}) {
  return {
    ...extra,
    clientId: app.session.clientId,
    secret: app.session.secret,
    name: app.profile.name.trim() || 'Player',
    avatar: app.profile.avatar,
    image: app.profile.image,
  };
}

function requireName() {
  if (!app.profile.name.trim()) { menuError('Pick a name first.'); $('#cz-name')?.focus(); return false; }
  return true;
}

// Host setup: pick the lobby settings before the lobby opens.
const HOST_KEY = 'mitropoly.hostSettings';
let hostSettings = { ...DEFAULT_SETTINGS };
try { hostSettings = { ...hostSettings, ...JSON.parse(localStorage.getItem(HOST_KEY) || '{}') }; } catch { /* defaults */ }
$('#btn-create').onclick = () => {
  sfx.unlockAudio();
  if (!requireName()) return;
  menuError('');
  renderSettingsForm($('#host-form'), hostSettings, (s) => { hostSettings = s; });
  $('#host-setup').classList.remove('hidden', 'closing');
  setTimeout(() => $('#set-name')?.focus(), 50);
};
const closeHostSetup = () => {
  $('#host-setup').classList.add('closing');
  setTimeout(() => $('#host-setup').classList.add('hidden'), 220);
};
$('#host-cancel').onclick = closeHostSetup;
$('#host-setup').addEventListener('mousedown', (e) => { if (e.target.id === 'host-setup') closeHostSetup(); });
$('#host-go').onclick = () => {
  localStorage.setItem(HOST_KEY, JSON.stringify(hostSettings));
  $('#host-go').disabled = true;
  app.socket.emit('create', joinPayload({ settings: hostSettings }), (res) => {
    $('#host-go').disabled = false;
    if (res.ok) { closeHostSetup(); enterRoom(res); } else { closeHostSetup(); menuError(res.error); }
  });
};
const join = (code) => {
  sfx.unlockAudio();
  if (!requireName()) return;
  if (!code || code.length < 5) return menuError('Enter the 5-letter lobby code.');
  app.socket.emit('join', joinPayload({ code }), (res) => (res.ok ? enterRoom(res) : menuError(res.error)));
};
$('#btn-join').onclick = () => join($('#join-code').value.trim().toUpperCase());
$('#join-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#btn-join').click(); });
$('#btn-rejoin').onclick = () => join(lastRoom);

// ---------- room ----------
function act(type, data, onOk) {
  app.socket.emit('action', { type, data }, (res) => {
    if (!res.ok) app.hud.toast(`⚠️ ${esc(res.error)}`, 'err');
    else if (onOk) onOk();
  });
}
function emit(event, data, cb) { app.socket.emit(event, data, cb || (() => {})); }

function enterRoom(res) {
  app.code = res.code;
  app.board = res.board;
  localStorage.setItem(LAST_ROOM_KEY, res.code);
  const keep = new URLSearchParams(location.search);
  keep.set('room', res.code);
  history.replaceState(null, '', `?${keep}`);
  document.title = `${res.board.title} · ${res.code}`;
  if (app.world) return; // reconnect: world already running

  $('#menu').classList.add('leaving');
  setTimeout(() => { $('#menu').classList.add('hidden'); preview.stop(); }, 650);
  $('#hud').classList.remove('hidden');

  app.world = new World($('#scene'), {
    board: res.board,
    onHover: (i, x, y) => app.hud && app.hud.hover(i, x, y),
    onLocalMove: (t) => app.socket.volatile.emit('move', t),
  });
  app.world.setLocal(app.session.clientId);
  app.hud = new Hud({
    board: res.board,
    me: app.session.clientId,
    act,
    emit,
    onEditCharacter: openCharacterEditor,
    onLeave: leave,
  });
  app.hud.onModal = (open) => { app.world.inputBlocked = open; if (open) app.world.unlock(); };
  app.voice = new Voice({
    socket: app.socket,
    world: app.world,
    myId: app.session.clientId,
    onState: renderVoiceButton,
  });
  app.world.onFrame = () => {
    app.voice.update();
    flushHud();
  };
  renderAutoCam();
  // Apply anything that arrived before the world existed.
  if (app.room) onRoom(app.room);
  app.images.forEach((img, id) => app.world.setImage(id, img));
  if (app.pendingGame) onGame(app.pendingGame);
  if (app.pendingChat) { app.hud.historyLoaded = true; app.pendingChat.forEach((m) => app.hud.addChat(m)); }
  app.world.start();
  setInterval(() => app.hud.setSpeaking(app.voice.speakingIds()), 400);
}

function onRoom(room) {
  const wasStarted = app.room && app.room.started;
  const hadRoom = Boolean(app.room && app.world);
  app.room = room;
  if (!app.world) return;
  if (room.settings) app.world.setTheme(room.settings.theme);
  if (hadRoom && room.started && !wasStarted) app.hud.banner('Let\'s play!', `${room.players.length} players · ${room.settings ? room.settings.startingCash : 1500} ${app.board.currency} each`);
  const ids = new Set(room.players.map((p) => p.id));
  [...app.world.players.keys()].forEach((id) => { if (!ids.has(id)) app.world.removePlayer(id); });
  room.players.forEach((p) => app.world.upsertPlayer(p));
  app.world.setMode(room.started ? 'game' : 'lobby');
  app.hud.setRoom(room);
  app.voice.reconcile(room.players);
  $('#btn-view').classList.toggle('hidden', !room.started);
  $('#btn-autocam').classList.toggle('hidden', !room.started);
}

function onGame(state) {
  if (!app.world) { app.pendingGame = state; return; }
  const fresh = state.events.filter((e) => e.seq > app.lastSeq);
  const initial = !app.gotGame;
  app.gotGame = true;
  if (state.events.length) app.lastSeq = Math.max(app.lastSeq, state.events[state.events.length - 1].seq);
  // Skip the animations when the tab is in the background or a backlog arrives after a reconnect,
  // otherwise every missed roll would replay one after another.
  const backlog = fresh.filter((e) => e.t === 'dice').length > 2;
  const animate = !initial && !document.hidden && !backlog;
  app.world.syncGame(state, fresh, animate);
  // Hold HUD updates (log lines, buy prompts, toasts) until the dice and the piece have landed,
  // so the result isn't spoiled before you see it on the board.
  // Auctions run on a timer, so they are never held back.
  if (!animate || state.auction || (!app.world.isBusy() && !app.hudQueue)) {
    const held = app.hudQueue ? app.hudQueue.fresh : [];
    if (app.hudQueue) { app.hudQueue = null; app.hud.setBusy(false); }
    app.hud.setGame(state, [...held, ...fresh], initial);
    return;
  }
  const q = app.hudQueue || { fresh: [], since: performance.now() };
  q.state = state;
  q.fresh.push(...fresh);
  app.hudQueue = q;
  app.hud.setBusy(true);
}

function flushHud() {
  const q = app.hudQueue;
  if (!q) return;
  if (app.world.isBusy() && performance.now() - q.since < 15000) return;
  app.hudQueue = null;
  app.hud.setBusy(false);
  app.hud.setGame(q.state, q.fresh, false);
}

app.socket.on('room', onRoom);
app.socket.on('game', onGame);
app.socket.on('move', (t) => app.world && app.world.applyMove(t.id, t));
app.socket.on('images', (list) => list.forEach(({ id, image }) => { app.images.set(id, image); app.world && app.world.setImage(id, image); }));
app.socket.on('avatarImage', ({ id, image }) => { app.images.set(id, image); app.world && app.world.setImage(id, image); });
app.socket.on('chat', (m) => app.hud && app.hud.addChat(m));
app.socket.on('chatHistory', (list) => {
  if (!app.hud) { app.pendingChat = list; return; }
  if (!app.hud.historyLoaded) { app.hud.historyLoaded = true; list.forEach((m) => app.hud.addChat(m)); }
});
app.socket.on('playerLeft', ({ id }) => app.world && app.world.removePlayer(id));
app.socket.on('gameReset', () => {
  app.hudQueue = null;
  app.hud.setBusy(false);
  app.gotGame = false;
  app.lastSeq = 0;
  app.world.resetGame();
  $('#btn-view').classList.remove('on');
  app.hud.resetGame();
  app.hud.closeModal();
});
app.socket.on('kicked', () => {
  localStorage.removeItem(LAST_ROOM_KEY);
  alert('The host removed you from the lobby.');
  location.href = '/';
});
app.socket.on('replaced', () => {
  // The same player opened the game in another tab; stop this one from taking the seat back.
  app.code = null;
  app.hud && app.hud.toast('🪟 You opened this game in another tab. This tab is no longer connected to the lobby.', 'err');
});
app.socket.on('connect', () => {
  // Socket.IO reconnected — reclaim our seat.
  if (app.code) {
    app.socket.emit('join', joinPayload({ code: app.code }), (res) => {
      if (!res.ok) { app.hud && app.hud.toast(`⚠️ ${esc(res.error)}`, 'err'); return; }
      if (app.voice && app.voice.enabled) app.socket.emit('voice', true);
    });
  }
});
app.socket.on('disconnect', () => app.hud && app.hud.toast('Connection lost — reconnecting…', 'err'));

// ---------- top bar ----------
$('#code-chip').onclick = async () => {
  const link = `${location.origin}/?room=${app.code}`;
  try { await navigator.clipboard.writeText(link); app.hud.toast('📋 Invite link copied'); } catch { app.hud.toast(link); }
};
$('#btn-help').onclick = () => app.hud.showHelp();
$('#btn-leave').onclick = () => app.hud.confirm('Leave the lobby?', app.room && app.room.started ? 'You will be declared bankrupt.' : 'You can join again with the code.', leave);
$('#btn-view').onclick = () => toggleView();
$('#btn-autocam').onclick = () => toggleAutoCam();

function toggleAutoCam() {
  app.world.setAutoCam(!app.world.autoCam);
  renderAutoCam();
  app.hud.toast(app.world.autoCam ? '🎥 Dice cam on: the camera follows every roll' : '🎥 Dice cam off');
}
function renderAutoCam() {
  if (app.world) $('#btn-autocam').classList.toggle('on', app.world.autoCam);
}
$('#btn-voice').onclick = () => toggleVoice();

function toggleView() {
  const on = app.world.toggleBoardView();
  $('#btn-view').classList.toggle('on', on);
}

async function toggleVoice() {
  const v = app.voice;
  if (!v.enabled) {
    try {
      const r = await v.enable();
      if (r.listenOnly) app.hud.toast('🎧 No microphone access — you can listen but not talk.', 'err');
      else app.hud.toast('🎙️ Voice on. Press M to mute.');
    } catch (err) {
      app.hud.toast(`⚠️ Voice failed: ${esc(err.message)}`, 'err');
    }
  } else if (v.stream) v.toggleMute();
  else v.disable();
}

function renderVoiceButton(s) {
  const b = $('#btn-voice');
  b.classList.toggle('on', s.enabled && !s.muted);
  b.classList.toggle('speaking', Boolean(s.speaking));
  b.textContent = !s.enabled ? '🎤 Join voice' : s.listenOnly ? '🎧 Listening' : s.muted ? '🔇 Muted' : '🎙️ Voice on';
  b.title = s.enabled ? 'Click to mute/unmute (M)' : 'Join proximity voice chat';
}

function leave() {
  localStorage.removeItem(LAST_ROOM_KEY);
  app.socket.emit('leave', null, () => { location.href = '/'; });
  setTimeout(() => { location.href = '/'; }, 800);
}

// ---------- character editor (in lobby) ----------
function openCharacterEditor() {
  if (app.room && app.room.started) return;
  app.hud.openModal('character', `
    <h2>🎨 Your character</h2>
    <div class="menu-grid small"><div class="preview-wrap"><canvas id="preview2"></canvas></div><div id="customizer2"></div></div>
    <div class="modal-btns"><button class="btn primary" data-close>Done</button></div>`);
  const pv = new AvatarPreview($('#preview2'));
  pv.set(app.profile.avatar, app.profile.image);
  let lastImage = app.profile.image;
  let timer = null;
  renderCustomizer($('#customizer2'), app.profile, (p) => {
    app.profile = p;
    saveProfile(p);
    pv.set(p.avatar, p.image);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const payload = { name: p.name, avatar: p.avatar };
      if (p.image !== lastImage) { payload.image = p.image; lastImage = p.image; }
      emit('avatar', payload, (res) => !res.ok && app.hud.toast(`⚠️ ${esc(res.error)}`, 'err'));
    }, 250);
  }, { onFocus: (f) => pv.setFocus(f) });
  app.hud.onModalClose = () => pv.stop();
}

// ---------- keyboard ----------
window.addEventListener('keydown', (e) => {
  if (!app.hud) return;
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  if (e.key === 'Escape' && app.hud.modalKind) { app.hud.closeModal(); return; }
  if (typing) return;
  if (e.key === 'Enter') { e.preventDefault(); app.world.unlock(); $('#chat-input').focus(); return; }
  if (e.code === 'KeyM' && app.voice.enabled) { app.voice.toggleMute(); return; }
  if (e.code === 'KeyV' && app.room && app.room.started) { toggleView(); return; }
  if (e.code === 'KeyC' && app.room && app.room.started) { toggleAutoCam(); return; }
  app.hud.hotkey(e.code);
});
document.addEventListener('pointerlockchange', () => {
  $('#crosshair').classList.toggle('hidden', !app.world || !app.world.locked());
  $('#click-hint').classList.toggle('dim', Boolean(app.world && app.world.locked()));
});
window.__app = app; // handy for debugging in the console
