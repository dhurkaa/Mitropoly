/*
 * Browser test for the immersive HUD: two headless Chrome players in one lobby.
 *
 *   No panels on screen; a first-time hint; hold TAB for everything; Esc menu; hold B for the emote wheel;
 *   chat lines fade in; Mitro Tycoon action pill only on your turn, money on name tags and in cash piles,
 *   the card decks in 3D, property cards fanned in 3D; poker bet strip only on your turn, pot number, action bubbles;
 *   Okey played on the 3D rack (drag to discard, click the pile, drag to re-sort).
 *
 * Needs Google Chrome (set CHROME_PATH if it isn't in the usual place). Run: npm run test:browser
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && existsSync(p));
if (!CHROME) { console.log('SKIP: Chrome not found (set CHROME_PATH).'); process.exit(0); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = mkdtempSync(join(tmpdir(), 'makpub-immersive-'));
const PORT = 4300 + Math.floor(Math.random() * 400);
const DEBUG_PORT = 9960 + Math.floor(Math.random() * 30);
const BASE = `http://localhost:${PORT}`;
const problems = [];
let failed = false;
let count = 0;
const ok = (cond, what, detail = '') => {
  count += 1;
  if (cond) console.log(`  ✓ ${what}`); else { failed = true; console.log(`  ✗ ${what} ${detail}`); }
};

// ---------- server (with the test hooks) ----------
const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATA_FILE: join(tmp, 'players.json'), DATABASE_URL: '', MAKPUB_TEST_HOOKS: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });
for (let i = 0; i < 50 && !serverLog.includes('running on'); i++) await sleep(100);

// ---------- browser ----------
const chrome = spawn(CHROME, [
  '--headless=new', '--host-resolver-rules=MAP fonts.googleapis.com 127.0.0.1, MAP fonts.gstatic.com 127.0.0.1', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${join(tmp, 'profile')}`,
  '--autoplay-policy=no-user-gesture-required', '--mute-audio', `--use-angle=${process.env.ANGLE || 'swiftshader'}`, '--enable-unsafe-swiftshader',
  '--window-size=1280,800', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank',
], { stdio: 'ignore' });

let info;
for (let i = 0; i < 60 && !info; i++) { try { info = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`)).json(); } catch { await sleep(250); } }
const ws = new WebSocket(info.webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });
let seq = 0;
const pending = new Map();
const sessions = new Map();
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { const { res, rej } = pending.get(msg.id); pending.delete(msg.id); if (msg.error) rej(new Error(msg.error.message)); else res(msg.result); return; }
  const who = sessions.get(msg.sessionId) || '?';
  if (msg.method === 'Runtime.exceptionThrown') problems.push(`${who} exception: ${msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text}`);
  if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) problems.push(`${who} console.${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`);
};
const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params, sessionId })); });

async function page(name, url) {
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  sessions.set(sessionId, name);
  await send('Runtime.enable', {}, sessionId);
  await send('Page.enable', {}, sessionId);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('makpub.born', '1990-01')" }, sessionId); // (no question about the age)
  await send('Page.navigate', { url }, sessionId);
  await sleep(1500);
  for (let i = 0; i < 40; i++) { const r = await send('Runtime.evaluate', { expression: 'typeof __app', returnByValue: true }, sessionId); if (r.result.value === 'object') break; await sleep(250); }
  const P = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (r.exceptionDetails) throw new Error(`${name}: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    return r.result.value;
  };
  P.session = sessionId;
  P.who = name;
  return P;
}
const KEYS = { KeyE: ['e', 69], KeyC: ['c', 67], KeyF: ['f', 70], KeyR: ['r', 82], KeyB: ['b', 66], KeyP: ['p', 80], Tab: ['Tab', 9], Escape: ['Escape', 27], Enter: ['Enter', 13] };
async function key(P, code) {
  const [k, vk] = KEYS[code];
  const base = { code, key: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  await send('Input.dispatchKeyEvent', { type: 'keyDown', ...base }, P.session);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base }, P.session);
}
async function click(P, x = 5, y = 5) {
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }, P.session);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }, P.session);
}
/** Real mouse drag from one element to another (pointer events). */
async function drag(P, fromSel, toSel) {
  const box = async (sel) => P(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const a = await box(fromSel);
  const b = await box(toSel);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x, y: a.y }, P.session);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: a.x, y: a.y, button: 'left', clickCount: 1 }, P.session);
  for (let i = 1; i <= 8; i++) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8, button: 'left', buttons: 1 }, P.session);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: b.x, y: b.y, button: 'left', clickCount: 1 }, P.session);
}
async function until(P, expr, ms = 8000, label = expr) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await P(expr)) return true; await sleep(150); }
  throw new Error(`timed out waiting for ${label}`);
}
const SHOTS = process.env.SHOTS || '';
async function shot(P, name) {
  if (!SHOTS) return;
  const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 75 }, P.session);
  writeFileSync(join(SHOTS, `${name}.jpg`), Buffer.from(data, 'base64'));
}
const setName = (n) => `(() => { const i = document.querySelector('#cz-name'); i.value = '${n}'; i.dispatchEvent(new Event('input')); })()`;
const emitP = (event, data) => `new Promise((r) => __app.socket.emit('${event}', ${JSON.stringify(data)}, (res) => r(res)))`;
const walkTo = (x, z, yaw) => `(() => { const w = __app.world; w.me.x = ${x}; w.me.z = ${z}; ${yaw !== undefined ? `w.me.yaw = ${yaw};` : ''} })()`;


async function down(P, code) { const [k, vk] = KEYS[code]; await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }, P.session); }
async function up(P, code) { const [k, vk] = KEYS[code]; await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }, P.session); }
const move = (P, x, y, buttons = 0) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: buttons ? 'left' : 'none', buttons }, P.session);
/** Screen position of a world point (a JS expression that gives a THREE.Vector3 in the page). */
const screenOf = (P, expr) => P(`(() => { const v = (${expr}).clone().project(__app.world.camera); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight, z: v.z }; })()`);
const V3 = 'new __app.world.camera.position.constructor()';
/** Only the page in front gets animation frames (the 3D view): bring a player's page forward first. */
async function front(P) { await send('Page.bringToFront', {}, P.session); await sleep(400); }
async function dragXY(P, a, b) {
  await move(P, a.x, a.y);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: a.x, y: a.y, button: 'left', clickCount: 1, buttons: 1 }, P.session);
  for (let i = 1; i <= 10; i++) { await move(P, a.x + ((b.x - a.x) * i) / 10, a.y + ((b.y - a.y) * i) / 10, 1); await sleep(16); }
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: b.x, y: b.y, button: 'left', clickCount: 1 }, P.session);
}
const shown = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); return Boolean(e) && !e.classList.contains('hidden') && !e.classList.contains('fx-off') && getComputedStyle(e).display !== 'none'; })()`;

try {
  console.log('Browser test: the immersive HUD (two players):');
  const GFX = SHOTS ? '' : 'lowgfx=1';
  const A = await page('Ana', `${BASE}/?${GFX}`);
  await A(setName('Ana'));
  await A(`document.querySelector('#btn-create').click()`);
  await sleep(300);
  await A(`document.querySelector('#h-go').click()`);
  await until(A, 'Boolean(__app.code && __app.world)');
  const code = await A('__app.code');
  const B = await page('Bo', `${BASE}/?${GFX}&room=${code}`);
  await B(`(() => { window.__rx = []; __app.socket.onAny((ev, ...args) => __rx.push(JSON.stringify([ev, args]))); })()`);
  await B(setName('Bo'));
  await B(`document.querySelector('#btn-join').click()`);
  await until(B, 'Boolean(__app.world && __app.room && __app.room.players.length === 2)');
  for (const P of [A, B]) await P(`localStorage.setItem('makpub.voiceLinesAsked', '1')`);

  // ---------- the screen ----------
  ok(await A(`document.body.classList.contains('immersive')`), 'the immersive HUD is on by default');
  ok(await A(`['#topbar', '#lobby-panel', '#chat #feed', '#emote-bar', '#wallet'].every((s) => getComputedStyle(document.querySelector(s)).display === 'none')`), 'no top bar, lobby panel, chat feed, emote bar or wallet on screen');
  await until(A, shown('#first-hint'), 4000, 'welcome hint');
  ok(/Welcome/.test(await A(`document.querySelector('#first-hint').innerText`)), 'a first-time hint welcomes new players');
  await A(`document.querySelector('#first-hint [data-h=ok]').click()`);
  await sleep(400);
  ok(await A(`JSON.parse(localStorage.getItem('makpub.hintsSeen')).includes('room') && document.querySelector('#first-hint').classList.contains('hidden')`), 'a dismissed hint goes away and is remembered');
  await A(`(() => { const s = __app.world.tycoon.seats[1]; __app.world.me.x = s.x; __app.world.me.z = s.z + 0.5; })()`);
  await until(A, `/E\\s*– Sit/.test(document.querySelector('#sit-prompt').innerText)`, 3000, 'sit prompt').catch(() => {});
  ok(/E\s*– Sit/.test(await A(`document.querySelector('#sit-prompt').innerText`)), `looking at a chair shows a short hint ("${(await A(`document.querySelector('#sit-prompt').innerText`)).trim()}")`);
  await A(walkTo(0, 6));

  // ---------- hold TAB ----------
  await down(A, 'Tab');
  await sleep(350);
  const tab = await A(`document.querySelector('#tab-overlay').innerText`);
  ok(await A(shown('#tab-overlay')) && /Ana/.test(tab) && /Bo/.test(tab) && /Tables/.test(tab) && /Cigarettes left/.test(tab), 'holding TAB shows the players, the tables and your wallet', await A(`JSON.stringify({ cls: document.querySelector('#tab-overlay').className, held: __app.imm.tabHeld, ae: document.activeElement && document.activeElement.tagName, problems: ${JSON.stringify('x')} })`) + ' ' + tab.slice(0, 200) + ' ' + problems.join(' | '));
  await up(A, 'Tab');
  await sleep(400);
  ok(await A(`document.querySelector('#tab-overlay').classList.contains('hidden')`), 'releasing TAB hides it again');

  // ---------- Esc menu ----------
  await key(A, 'Escape');
  await sleep(300);
  const menu = await A(`document.querySelector('#esc-menu').innerText`);
  ok(await A(shown('#esc-menu')) && menu.includes(code) && /Leave lobby/.test(menu) && /Settings/.test(menu), 'Esc opens the menu with the lobby code, settings and leave');
  await A(`document.querySelector('#esc-menu [data-m=resume]').click()`);
  await sleep(400);
  ok(await A(`document.querySelector('#esc-menu').classList.contains('hidden')`), 'Resume closes it');

  // ---------- emote wheel ----------
  await move(A, 640, 400);
  await down(A, 'KeyB');
  await sleep(450);
  ok(await A(shown('#emote-wheel')), 'holding B opens the emote wheel');
  await move(A, 640, 290);
  await sleep(100);
  await up(A, 'KeyB');
  await until(B, `__rx.some((x) => x.startsWith('["emote"') && x.includes('wave'))`, 3000, 'wave arrives').catch(() => {});
  ok(await B(`__rx.some((x) => x.startsWith('["emote"') && x.includes('wave'))`), 'moving up and letting go of B plays the wave (the other player sees it)');
  await sleep(400);
  ok(await A(`['hidden', 'fx-off'].some((c) => document.querySelector('#emote-wheel').classList.contains(c)) && !__app.imm.wheel`), 'the wheel closes');

  // ---------- chat ----------
  await B(`void __app.socket.emit('chat', 'hello from Bo')`);
  await until(A, `[...document.querySelectorAll('#chat-lines .cl-line')].some((l) => /hello from Bo/.test(l.innerText))`, 3000, 'chat line');
  ok(true, 'a new chat message shows as a faint line');
  await front(A);
  await A(`void (document.querySelector('#chat-input').style.transition = 'none')`); // a busy software renderer may not run the fade
  await key(A, 'Enter');
  await sleep(450);
  ok(await A(`document.activeElement.id === 'chat-input' && document.body.classList.contains('typing') && Number(getComputedStyle(document.querySelector('#chat-input')).opacity) > 0.5`), 'Enter opens the chat line', await A(`getComputedStyle(document.querySelector('#chat-input')).opacity`), await A(`JSON.stringify({ ae: document.activeElement && (document.activeElement.id || document.activeElement.tagName), body: document.body.className, modal: __app.hud.modalKind, float: __app.float && __app.float.kind, table: __app.room.players.find((p) => p.id === __app.session.clientId).table, phase: __app.hud.game && __app.hud.game.phase, dice: __app.hud.game && __app.hud.game.dice, fan: __app.hud.fanOpen, wfan: [__app.world.fan.open, __app.world.fan.cards.length, __app.world.fan.k], toasts: [...document.querySelectorAll('#toast .toast-item')].map((t) => t.innerText) })`));
  await A(`(() => { const i = document.querySelector('#chat-input'); i.blur(); i.style.transition = ''; })()`);

  // ---------- Mitro Tycoon ----------
  ok((await A(emitP('sit', { table: 'tycoon', seat: 0 }))).ok && (await B(emitP('sit', { table: 'tycoon', seat: 4 }))).ok, 'both sit at Mitro Tycoon');
  await until(A, shown('#first-hint'), 3000, 'tycoon hint');
  ok(/Mitro Tycoon/.test(await A(`document.querySelector('#first-hint').innerText`)), 'first time at the table: a Mitro Tycoon hint');
  await until(A, `!document.querySelector('#action-bar').classList.contains('idle') && /Start Mitro Tycoon/.test(document.querySelector('#action-bar').innerText)`, 3000, 'start pill');
  ok(true, 'before the game, the pill offers Start');
  const started = await A(emitP('startTycoon', null));
  ok(started.ok, 'Start Mitro Tycoon', JSON.stringify(started));
  await until(B, `Boolean(__app.hud.game)`, 10000, 'game (Bo)');
  await until(A, `Boolean(__app.hud.game)`, 10000, 'game (Ana)');
  const curId = await A(`__app.hud.game.current`);
  const aId = await A('__app.session.clientId');
  const [T, O] = curId === aId ? [A, B] : [B, A];
  await sleep(500);
  ok(await T(`!document.querySelector('#action-bar').classList.contains('idle') && /Roll/.test(document.querySelector('#action-bar').innerText) && Boolean(document.querySelector('#action-bar kbd'))`), 'your turn: the action pill shows Roll with its hotkey');
  ok(await O(`document.querySelector('#action-bar').classList.contains('idle')`), 'not your turn: no pill');
  ok(await A(`[...__app.world.players.values()].filter((e) => e.table === 'tycoon').every((e) => e.avatar.tagSub === '2,000')`), 'name tags read "name · 2,000"');
  ok(await A(`__app.world.tycoon.cash.filter((c) => c.g.visible).length === 2`), 'cash piles sit in front of both seats');
  await key(T, 'KeyR');
  await until(T, `Boolean(__app.world.tycoon.game.dice)`, 6000, 'rolled').catch(() => {});
  ok(await T(`Boolean(__app.world.tycoon.game.dice)`), 'R rolls the dice', await T(`JSON.stringify({ ae: document.activeElement && (document.activeElement.id || document.activeElement.tagName), body: document.body.className, modal: __app.hud.modalKind, float: __app.float && __app.float.kind, table: __app.room.players.find((p) => p.id === __app.session.clientId).table, phase: __app.hud.game && __app.hud.game.phase, dice: __app.hud.game && __app.hud.game.dice, fan: __app.hud.fanOpen, wfan: [__app.world.fan.open, __app.world.fan.cards.length, __app.world.fan.k], toasts: [...document.querySelectorAll('#toast .toast-item')].map((t) => t.innerText) })`));
  await until(T, `!__app.world.isBusy() && !__app.hudQueue`, 15000, 'dice settle').catch(() => {});
  await T(`__app.hud.showCard({ deck: 'fati', text: 'Go to PAYDAY', pid: __app.session.clientId })`);
  ok(await T(`__app.world.tycoon.cards3d.length >= 1 && getComputedStyle(document.querySelector('#card-pop')).display === 'none'`), 'a FATI card is drawn in 3D above the board, not as a popup');
  // Property cards in 3D: give the other player a street in their copy of the state
  // (once their screen has caught up with the roll, so the real update doesn't replace it).
  await front(O);
  await until(O, `!__app.world.isBusy() && !__app.hudQueue && __app.hud.game.phase === __app.world.tycoon.game.phase`, 20000, 'other screen caught up').catch(() => {});
  await O(`(() => { const g = JSON.parse(JSON.stringify(__app.hud.game)); g.props[1] = { ...(g.props[1] || {}), owner: __app.session.clientId, houses: 0, mortgaged: false }; __app.hud.setGame(g, [], false); })()`);
  await key(O, 'KeyP');
  await until(O, `__app.world.fan.open && __app.world.fan.cards.length === 1 && __app.world.fan.k > 0.9`, 15000, 'fan').catch(async (e) => { console.log('    debug:', await O(`JSON.stringify({ ae: document.activeElement && (document.activeElement.id || document.activeElement.tagName), body: document.body.className, modal: __app.hud.modalKind, float: __app.float && __app.float.kind, table: __app.room.players.find((p) => p.id === __app.session.clientId).table, phase: __app.hud.game && __app.hud.game.phase, dice: __app.hud.game && __app.hud.game.dice, fan: __app.hud.fanOpen, wfan: [__app.world.fan.open, __app.world.fan.cards.length, __app.world.fan.k], toasts: [...document.querySelectorAll('#toast .toast-item')].map((t) => t.innerText) })`)); throw e; });
  ok(true, 'P fans your property cards out in 3D');
  const card = await screenOf(O, `__app.world.fan.cards[0].mesh.getWorldPosition(${V3})`);
  await click(O, card.x, card.y);
  await sleep(200);
  ok(await O(`__app.hud.fanSel === 1 && /Mortgage/.test(document.querySelector('#fan-actions').innerText)`), 'clicking a card offers build / sell / mortgage', await O(`JSON.stringify({ sel: __app.hud.fanSel, card: ${JSON.stringify(card)}, txt: document.querySelector('#fan-actions').innerText })`));
  await key(O, 'Escape');
  await sleep(200);
  ok(await O(`!__app.world.fan.open && !__app.hud.fanOpen`), 'Esc puts the cards away');
  await A(emitP('action', { type: 'bankrupt' }));
  await until(A, `__app.hud.game && __app.hud.game.phase === 'over'`, 4000, 'game over');
  await A(emitP('resetTycoon', null));
  for (const P of [A, B]) await P(emitP('stand', null));
  await sleep(300);
  for (const P of [A, B]) await P(`__app.hud.closeModal()`);

  // ---------- Poker ----------
  ok((await A(emitP('sit', { table: 'poker', seat: 0 }))).ok && (await B(emitP('sit', { table: 'poker', seat: 4 }))).ok, 'both sit at poker');
  await until(A, `__app.poker.state && __app.poker.state.hand && __app.poker.state.hand.toActSeat >= 0`, 20000, 'hand dealt');
  await sleep(600);
  const actId = await A(`__app.poker.state.seats[__app.poker.state.hand.toActSeat].id`);
  const [PT, PO] = actId === aId ? [A, B] : [B, A];
  ok(await PT(`!document.querySelector('#poker-bar').classList.contains('idle') && /Fold/.test(document.querySelector('#poker-bar').innerText) && Boolean(document.querySelector('#poker-bar .strip-timer rect'))`), 'your turn: a slim bet strip with a timer around it');
  ok(await PO(`document.querySelector('#poker-bar').classList.contains('idle')`), 'not your turn: no strip');
  await until(PO, `[...document.querySelectorAll('#anchors .pot')].some((p) => /Pot \\d/.test(p.innerText))`, 3000, 'pot label').catch(() => {});
  ok(await PO(`[...document.querySelectorAll('#anchors .pot')].some((p) => /Pot \\d/.test(p.innerText))`), 'the pot has a small floating number');
  ok(await PO(`[...__app.world.players.values()].filter((e) => e.table === 'poker').every((e) => /\\d/.test(e.avatar.tagSub))`), 'name tags show the chips');
  await key(PT, 'KeyF');
  await sleep(100);
  ok(await PT(`document.querySelector('#poker-bar').classList.contains('idle')`), 'the strip slides away as soon as you act');
  await until(PO, `[...document.querySelectorAll('#anchors .bubble')].some((b) => /Fold/.test(b.innerText))`, 3000, 'fold bubble').catch(() => {});
  ok(await PO(`[...document.querySelectorAll('#anchors .bubble')].some((b) => /Fold/.test(b.innerText))`), 'the other player sees a "Fold" bubble over their head');
  ok(await PO(`getComputedStyle(document.querySelector('#poker-banner')).display === 'none'`), 'no results banner');
  for (const P of [A, B]) await P(emitP('stand', null));
  await sleep(300);

  // ---------- Okey in 3D ----------
  ok((await A(emitP('sit', { table: 'okey', seat: 0 }))).ok && (await B(emitP('sit', { table: 'okey', seat: 1 }))).ok, 'both sit at Okey');
  await until(A, `document.querySelector('#okey-panel').classList.contains('setup-mode') && getComputedStyle(document.querySelector('#okey-panel')).display !== 'none'`, 3000, 'setup card');
  ok(await A(`getComputedStyle(document.querySelector('#okey-bar')).display === 'none'`), 'no rack panel: only a small setup card');
  await A(`document.querySelector('#ok-start').click()`);
  await until(B, `__app.okeyState && __app.okeyState.phase === 'playing' && Boolean(__app.okeyState.round.rack)`, 5000, 'round dealt');
  await sleep(1500);
  const starter = await A('__app.okeyState.round.turn');
  const [W, L] = starter === 0 ? [A, B] : [B, A];
  ok(await W(shown('#okey-tools')) && /Throw a tile/.test(await W(`document.querySelector('#okey-tools').innerText`)), 'the icon row says what to do');
  ok(await W(`__app.world.okey.timerLine.visible && __app.world.okey.glow.visible`), 'your turn timer glows along the rack; the indicator glows');
  await front(W);
  await sleep(1200);
  const tid = await W(`__app.okey.rows.flat().find((x) => x !== null)`);
  const from = await screenOf(W, `__app.world.okey.tiles.get(${tid}).getWorldPosition(${V3})`);
  const to = await screenOf(W, `__app.world.okey.root.localToWorld(__app.world.okey.discardSpot(__app.world.okey.mySeat))`);
  await dragXY(W, from, to);
  await until(L, `__app.okeyState.round.turn !== ${starter}`, 4000, 'discarded').catch(() => {});
  await until(W, `__app.okeyState.round.rack.length === 14`, 4000, 'the thrower sees it too').catch(() => {});
  ok(await W(`__app.okeyState.round.rack.length === 14 && !__app.okeyState.round.rack.includes(${tid})`), 'dragging a tile from the 3D rack to the discard spot throws it', await W(`JSON.stringify({ from: ${JSON.stringify(from)}, to: ${JSON.stringify(to)}, toasts: [...document.querySelectorAll('#toast .toast-item')].map((t) => t.innerText) })`));
  await front(L);
  await sleep(1200);
  const pile = await screenOf(L, `__app.world.okey.root.localToWorld(__app.world.okey.pileSpot(0))`);
  await click(L, pile.x, pile.y);
  await until(L, `__app.okeyState.round.rack.length === 15`, 4000, 'drew').catch(() => {});
  ok(await L(`__app.okeyState.round.rack.length === 15`), 'clicking the pile in 3D draws a tile', JSON.stringify(pile));
  await sleep(600);
  const before = await L(`JSON.stringify(__app.okey.rows)`);
  const mv = await L(`(() => { const rows = __app.okey.rows; for (let c = 0; c < 15; c++) if (rows[0][c] !== null) { for (let e = 14; e >= 0; e--) if (rows[0][e] === null) return { id: rows[0][c], col: e }; } return null; })()`);
  const mFrom = await screenOf(L, `__app.world.okey.tiles.get(${mv.id}).getWorldPosition(${V3})`);
  const slotLocal = await L(`(() => { const s = __app.world.okey.tileOnRack(__app.world.okey.mySeat, 0, ${mv.col}, true); const v = s.parent.localToWorld(s.pos.clone()); return { x: v.x, y: v.y, z: v.z }; })()`);
  const mTo = await screenOf(L, `new __app.world.camera.position.constructor(${slotLocal.x}, ${slotLocal.y}, ${slotLocal.z})`);
  await dragXY(L, mFrom, mTo);
  await sleep(300);
  ok(await L(`__app.okey.rows[0][${mv.col}] === ${mv.id}`), 'dragging a tile along the 3D rack re-sorts it', `${before} -> ${await L(`JSON.stringify(__app.okey.rows)`)}`);
  for (const P of [A, B]) await P(emitP('stand', null));
  await sleep(300);

  // ---------- classic switch ----------
  await A(`__app.imm.setEnabled(false)`);
  ok(await A(`!document.body.classList.contains('immersive') && getComputedStyle(document.querySelector('#topbar')).display !== 'none'`), 'Settings → Immersive HUD off brings the classic panels back');
  await A(`__app.imm.setEnabled(true)`);

  ok(problems.length === 0, 'no errors in either browser', `\n    ${problems.join('\n    ')}`);
} catch (err) {
  failed = true;
  console.log(`  ✗ ${err.message}`);
  if (problems.length) console.log(`    ${problems.join('\n    ')}`);
} finally {
  chrome.kill();
  server.kill();
  if (/Error|exception/i.test(serverLog)) console.log(serverLog.split('\n').filter((l) => /Error|exception/i.test(l)).slice(0, 10).join('\n'));
  console.log(failed ? 'FAILED' : `OK: ${count} checks passed in the browser (immersive HUD).`);
  process.exit(failed ? 1 : 0);
}
