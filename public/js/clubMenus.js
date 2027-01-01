import NAMES from '/shared/names.js';
import { drawPlan } from './venue.js';
import { ZONES, zoneAt } from './venueLayout.js';
import { TABLES, CLUB } from './tableList.js';
import { DEALER_LOOKS } from './dealer.js';
import { clubLine } from './clubHud.js';
import { isMobile } from './device.js';
import { WAIT_SPOT } from './dartsArea.js';
import { sweeten } from './sweets.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const opt = (vals, cur, f = (v) => v) => vals.map((v) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${f(v)}</option>`).join('');

// ---------------- house rules of the newer tables ----------------
/** The fields, for the "Host a lobby" step and for 🏠 House rules. */
export function clubFieldsHtml(s = {}) {
  const sel = (key, label, vals, cur, f) => `<label class="field"><span>${label}</span><select data-club="${key}">${opt(vals, s[key] ?? cur, f)}</select></label>`;
  const maka = (v) => (v ? `${v} Maka` : 'None');
  return `
    <div class="host-card p"><div class="hc-title">🂡 Blackjack &amp; dealer</div>
      ${sel('bjMin', 'Smallest bet', [5, 10, 25, 50, 100], 10, maka)}
      ${sel('bjMax', 'Largest bet', [100, 250, 500, 1000, 5000], 500, maka)}
      ${sel('dealerSpeed', 'Dealer speed', ['relaxed', 'normal', 'fast'], 'normal', (v) => v[0].toUpperCase() + v.slice(1))}
      ${sel('dealerLook', 'Dealer’s clothes', Object.keys(DEALER_LOOKS), 'classic', (v) => DEALER_LOOKS[v].label || v[0].toUpperCase() + v.slice(1))}
      <label class="check-row"><input type="checkbox" data-club="bjSurrender" ${s.bjSurrender === false ? '' : 'checked'}> Players may surrender</label>
      <label class="check-row"><input type="checkbox" data-club="skipShuffle" ${s.skipShuffle ? 'checked' : ''}> Skip the shuffling</label>
    </div>
    <div class="host-card m"><div class="hc-title">🌶️ ${NAMES.liars} · 🕵️ ${NAMES.spy} · 🐺 Werewolf</div>
      ${sel('liarsFee', `${NAMES.liars} buy-in`, [0, 25, 50, 100, 250], 0, maka)}
      ${sel('spyMinutes', `${NAMES.spy}: minutes a round`, [3, 5, 6, 8, 10, 15], 8)}
      ${sel('wolves', 'Werewolves', [0, 1, 2, 3, 4], 0, (v) => v || 'By number of players')}
      ${sel('wolfMinutes', 'Werewolf: minutes to talk', [1, 2, 3, 4, 6, 8], 4)}
      <label class="check-row"><input type="checkbox" data-club="humanNarrator" ${s.humanNarrator ? 'checked' : ''}> The player who starts is the narrator</label>
    </div>
    <div class="host-card p"><div class="hc-title">🎱 Pool</div>
      ${sel('poolFee', 'Stake', [0, 25, 50, 100, 250, 500], 0, maka)}
      ${sel('poolRace', 'Race to', [1, 3, 5], 1, (v) => `${v} frame${v > 1 ? 's' : ''}`)}
      ${sel('poolClock', 'Shot clock', [0, 30, 60], 30, (v) => (v ? `${v} seconds` : 'Off'))}
      ${sel('poolHelp', 'Aiming lines', ['full', 'short', 'off'], 'short', (v) => v[0].toUpperCase() + v.slice(1))}
      ${sel('poolOpening', 'Who breaks first', ['coin', 'lag'], 'coin', (v) => (v === 'lag' ? 'Lag for the break' : 'Coin flip'))}
      ${sel('poolBreaks', 'Next frames', ['alternate', 'winner'], 'alternate', (v) => (v === 'winner' ? 'The winner breaks' : 'Breaks alternate'))}
      ${sel('poolEight', 'The 8 on the break', ['rerack', 'win'], 'rerack', (v) => (v === 'win' ? 'Wins the frame' : 'Rack again'))}
      <label class="check-row"><input type="checkbox" data-club="poolKitchen" ${s.poolKitchen === false ? '' : 'checked'}> After a foul on the break: only behind the line</label>
      <label class="check-row"><input type="checkbox" data-club="poolSwerve" ${s.poolSwerve === false ? '' : 'checked'}> Strong side spin bends the path</label>
      <label class="check-row"><input type="checkbox" data-club="poolLift" ${s.poolLift ? 'checked' : ''}> Jump and massé shots (raise the cue)</label>
    </div>
    <div class="host-card p"><div class="hc-title">📺 Side bets</div>
      ${sel('sideBets', 'Largest bet on a darts or pool match', [0, 50, 100, 250, 500], 100, (v) => (v ? `${v} Maka` : 'No side bets'))}
    </div>
    <div class="host-card m"><div class="hc-title">🚔 Police raids</div>
      ${sel('raids', 'Raids', ['on', 'fake', 'off'], 'on', (v) => ({ on: 'On', fake: 'False alarms only', off: 'Off' }[v]))}
      ${sel('raidReal', 'How many are real', [10, 33, 50, 100], 33, (v) => (v === 33 ? '1 in 3' : v === 50 ? 'Half' : v === 100 ? 'All of them' : '1 in 10'))}
      ${sel('raidLuck', 'Everybody hid: they take one anyway', [0, 20, 50], 20, (v) => (v ? `${v} % of the time` : 'Never'))}
      ${sel('raidMinutes', 'Maka confiscated for', [2, 5, 10, 15], 5, (v) => `${v} minutes`)}
      ${sel('raidFine', 'Fine', [0, 5, 10], 0, (v) => (v ? `${v} %` : 'None'))}
      ${sel('raidGap', 'At least this long between two', [30, 60, 120], 30, (v) => `${v} minutes`)}
    </div>`;
}
export function readClubFields(root) {
  const out = {};
  root.querySelectorAll('[data-club]').forEach((el) => { out[el.dataset.club] = el.type === 'checkbox' ? el.checked : /^\d+$/.test(el.value) ? Number(el.value) : el.value; });
  return out;
}

// ---------------- the host's own places for Spiuni ----------------
const PLACES_KEY = 'makpub.spyPlaces';
export const savedPlaces = () => { try { const l = JSON.parse(localStorage.getItem(PLACES_KEY)); return Array.isArray(l) ? l : []; } catch { return []; } };
/** Kept in the host's browser, and given to each lobby they open. send(list, cb) → { ok, list } */
export function openPlaces(openFloat, send, say) {
  let list = savedPlaces();
  const f = openFloat('places', `
    <div class="fp-head"><h3>🕵️ Your own places for ${NAMES.spy}</h3><button class="x" data-close title="Close (Esc)">✕</button></div>
    <p class="muted small">They join the built-in list from the next round on. Give each one a few roles, separated by commas. Up to 20.</p>
    <div class="sp-list"></div>
    <label class="field"><span>Place</span><input id="sp-name" maxlength="32" placeholder="Grandma's kitchen" autocomplete="off"></label>
    <label class="field"><span>Roles there (2 to 8)</span><input id="sp-roles" maxlength="280" placeholder="Cook, Guest, Neighbour, Cat" autocomplete="off"></label>
    <p class="sp-msg error small"></p>
    <div class="modal-btns"><button class="btn primary" id="sp-add">Add this place</button></div>`);
  const $ = (s) => f.el.querySelector(s);
  const draw = () => {
    $('.sp-list').innerHTML = list.length ? list.map((l, i) => `<div class="sp-row"><div><b>${esc(l.name)}</b><small>${l.roles.map(esc).join(', ')}</small></div><button class="btn small ghost" data-del="${i}" aria-label="Remove ${esc(l.name)}">🗑️</button></div>`).join('') : '<p class="muted small">None yet.</p>';
    f.el.querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => store(list.filter((_, i) => i !== Number(b.dataset.del))); });
  };
  const store = (next, done) => send(next, (r) => {
    if (!r.ok) { $('.sp-msg').textContent = r.error; return; }
    list = r.list.map(({ name, roles }) => ({ name, roles }));
    localStorage.setItem(PLACES_KEY, JSON.stringify(list));
    $('.sp-msg').textContent = '';
    draw();
    if (done) done();
  });
  $('#sp-add').onclick = () => {
    const name = $('#sp-name').value.trim();
    const roles = $('#sp-roles').value.split(',').map((r) => r.trim()).filter(Boolean);
    const wrong = !name ? 'Give the place a name.' : roles.length < 2 ? 'Write at least two roles, separated by commas.' : list.length >= 20 ? 'That is 20 already: remove one first.' : list.some((l) => l.name.toLowerCase() === name.toLowerCase()) ? 'That place is on your list already.' : '';
    if (wrong) { $('.sp-msg').textContent = wrong; return; }
    store([...list, { name, roles }], () => { $('#sp-name').value = ''; $('#sp-roles').value = ''; say(`🕵️ ${esc(name)} is on the list of places.`); });
  };
  draw();
  return f;
}

// ---------------- the map and "Go to table…" ----------------
const MINI_KEY = 'makpub.miniMap';
/** The small map in the corner (computers only), if you switched it on in the map panel. */
export const miniMapOn = () => localStorage.getItem(MINI_KEY) === 'on';
export function setupMiniMap(app) {
  const c = document.querySelector('#mini-map');
  const g = c.getContext('2d');
  setInterval(() => {
    const w = app.world;
    const on = miniMapOn() && !isMobile() && Boolean(app.code && w && w.ready) && !w.mySeat() && !document.hidden;
    c.classList.toggle('hidden', !on);
    if (!on) return;
    g.clearRect(0, 0, c.width, c.height);
    drawPlan(g, c.width, c.height, { paper: false, names: false, dots: friends(app), tables: Object.fromEntries((c.places = c.places || places(w)).map((p) => [p.key, p])), mark: { x: w.me.x, z: w.me.z, yaw: w.me.yaw } });
  }, 200);
}
/** Everybody else, as dots in the colour of their clothes. */
function friends(app) {
  const dots = [];
  app.world.players.forEach((e, id) => { if (id !== app.world.localId && e.avatar) { const p = e.avatar.root.position; dots.push({ x: p.x, z: p.z, color: (app.room.players.find((q) => q.id === id) || { avatar: {} }).avatar.top || '#fff' }); } });
  return dots;
}
/** Places you can walk to by name: [key, label, x, z]. */
export function places(world) {
  const list = Object.entries(TABLES).map(([k, T]) => {
    const seats = world.tables[k].seats;
    const c = seats.reduce((a, s) => ({ x: a.x + s.x / seats.length, z: a.z + s.z / seats.length }), { x: 0, z: 0 });
    return { key: k, icon: T.icon, name: T.name, area: T.area, x: c.x, z: c.z, table: true };
  });
  const bar = world.bar.zone;
  list.push({ key: 'darts', icon: '🎯', name: 'Darts', area: 'Main Hall', x: WAIT_SPOT.x, z: WAIT_SPOT.z });
  list.push({ key: 'bar', icon: '🍸', name: 'The bar', area: 'Main Hall', x: (bar.minX + bar.maxX) / 2, z: bar.maxZ - 0.5 });
  return list;
}

/** What is going on at a place, in a few words. */
export function placeLine(app, key) {
  const here = app.room.players.filter((p) => p.table === key).length;
  const T = TABLES[key];
  const seats = T ? `${here}/${T.seats}` : '';
  if (CLUB.includes(key)) return `${seats} · ${clubLine(key, app.club[key])}`;
  if (key === 'tycoon') return `${seats}${app.room.tycoonStarted ? ' · playing' : ''}`;
  if (key === 'poker') { const h = app.poker.state && app.poker.state.hand; return `${seats} · blinds ${app.room.settings.smallBlind}/${app.room.settings.bigBlind}${h ? ' · playing' : ''}`; }
  if (key === 'okey') return `${seats}${app.okeyState && app.okeyState.round ? ' · playing' : ''}`;
  if (key === 'darts') { const g = app.darts && app.darts.game; return g && g.state !== 'over' ? `${g.players.length} ${g.state === 'lobby' ? 'waiting' : 'playing'}` : 'board free'; }
  return sweeten('drinks and cigarettes');
}

/** Walk there by itself, around the furniture and through the doorways. */
export function walkToPlace(app, key, { say, stand }) {
  const w = app.world;
  const go = () => {
    const p = places(w).find((x) => x.key === key);
    const taken = new Set(app.room.players.filter((q) => q.table === key).map((q) => q.seat));
    // The free chair nearest to you, so you can sit down as soon as you're there.
    const free = p.table ? w.tables[key].seats.filter((s, i) => !taken.has(i)) : [];
    const to = free.length ? free.reduce((a, s) => (Math.hypot(s.x - w.me.x, s.z - w.me.z) < Math.hypot(a.x - w.me.x, a.z - w.me.z) ? s : a)) : p;
    if (!w.walkTo(to.x, to.z, null, { reach: 0.35 })) say('You can’t get there from here.');
  };
  if (!w.mySeat()) { go(); return; }
  stand(() => { let n = 0; const wait = setInterval(() => { if (!w.mySeat() || ++n > 30) { clearInterval(wait); if (!w.mySeat()) setTimeout(go, 200); } }, 100); });
}

/** The map panel: you, your friends, and every table with a button that walks you there. */
export function openMap(app, openFloat, goThere) {
  const w = app.world;
  const list = places(w);
  const f = openFloat('map', `
    <div class="fp-head"><h3>🗺️ The club</h3><button class="x" data-close title="Close (Esc)">✕</button></div>
    <div class="map-wrap"><canvas id="club-map" width="900" height="650" aria-label="Map of the club"></canvas>
    <div class="map-list">${list.map((p) => `<button class="map-go" data-go="${p.key}"><span>${p.icon}</span><b>${esc(p.name)}</b><small data-line="${p.key}"></small><i>${isMobile() ? 'Go' : 'Go there'}</i></button>`).join('')}${isMobile() ? '' : `<label class="check-row"><input type="checkbox" id="mini-on" ${miniMapOn() ? 'checked' : ''}> Keep a small map on the screen</label>`}<small class="muted">At the windows: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Weather data by Open-Meteo.com</a></small></div></div>`, { wide: true });
  const mini = f.el.querySelector('#mini-on');
  if (mini) mini.onchange = () => localStorage.setItem(MINI_KEY, mini.checked ? 'on' : 'off');
  const canvas = f.el.querySelector('#club-map');
  const g = canvas.getContext('2d');
  const tick = () => {
    if (app.float !== f) { clearInterval(timer); return; }
    g.clearRect(0, 0, canvas.width, canvas.height);
    drawPlan(g, canvas.width, canvas.height, { paper: false, dots: friends(app), tables: Object.fromEntries(list.map((p) => [p.key, p])), mark: { x: w.me.x, z: w.me.z, yaw: w.me.yaw } });
    list.forEach((p) => { const el = f.el.querySelector(`[data-line="${p.key}"]`); const t = placeLine(app, p.key); if (el.textContent !== t) el.textContent = t; });
  };
  const timer = setInterval(tick, 200);
  tick();
  f.el.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => goThere(b.dataset.go); });
  // Tap the map itself: the nearest place to the tap.
  canvas.onclick = (e) => {
    const r = canvas.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * canvas.width, py = ((e.clientY - r.top) / r.height) * canvas.height;
    const pad = canvas.width * 0.045;
    const k = Math.min((canvas.width - pad * 2) / 50, (canvas.height - pad * 2) / 36);
    const x = (px - pad) / k - 35, z = (py - (canvas.height - 36 * k) / 2) / k - 11;
    const best = list.reduce((a, p) => (Math.hypot(p.x - x, p.z - z) < Math.hypot(a.x - x, a.z - z) ? p : a));
    if (Math.hypot(best.x - x, best.z - z) < 3) goThere(best.key);
  };
  return f;
}
export const areaName = (x, z) => ZONES[zoneAt(x, z)].name;
