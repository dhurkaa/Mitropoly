/*
 * Multiplayer browser test: two headless Chrome players in one lobby, driven with real key presses.
 *
 *   Ana gets a beer at the bar (E), carries it to the poker table and sits (E): the glass is on the
 *   table in front of her; G sips. She uploads a "raise" voice line through the recorder. Bo sits.
 *   Ana holds Space to peek: Bo sees her lean in and lift the cards, but never receives her cards.
 *   Ana types a raise in the bet box (an invalid amount first), Enter: Bo hears her recorded line.
 *   The hand ends and the chalkboard shows the same new numbers on both screens.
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
const tmp = mkdtempSync(join(tmpdir(), 'makpub-browser-'));
const PORT = 3400 + Math.floor(Math.random() * 400);
const DEBUG_PORT = 9400 + Math.floor(Math.random() * 400);
const BASE = `http://localhost:${PORT}`;
const problems = [];
const passed = [];
let failed = false;
const ok = (cond, what, detail = '') => {
  if (cond) { passed.push(what); console.log(`  ✓ ${what}`); } else { failed = true; console.log(`  ✗ ${what} ${detail}`); }
};

// ---------- server ----------
const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATA_FILE: join(tmp, 'players.json'), DATABASE_URL: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });
for (let i = 0; i < 50 && !serverLog.includes('running on'); i++) await sleep(100);

// ---------- browser ----------
const chrome = spawn(CHROME, [
  '--headless=new', '--host-resolver-rules=MAP fonts.googleapis.com 127.0.0.1, MAP fonts.gstatic.com 127.0.0.1', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${join(tmp, 'profile')}`,
  '--autoplay-policy=no-user-gesture-required', '--mute-audio', `--use-angle=${process.env.ANGLE || 'swiftshader'}`, '--enable-unsafe-swiftshader',
  '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
  '--window-size=900,600', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank',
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
  await send('DOM.enable', {}, sessionId);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('makpub.born', '1990-01')" }, sessionId); // (no question about the age)
  await send('Page.navigate', { url }, sessionId);
  await sleep(2500);
  const P = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (r.exceptionDetails) throw new Error(`${name}: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    return r.result.value;
  };
  P.session = sessionId;
  P.who = name;
  return P;
}
const KEYS = { Space: [' ', 32], KeyE: ['e', 69], KeyG: ['g', 71], KeyX: ['x', 88], Enter: ['Enter', 13] };
async function key(P, code, type = 'press') {
  const [k, vk] = KEYS[code];
  const base = { code, key: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  if (type !== 'up') await send('Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...(code === 'Enter' ? { text: '\r' } : {}) }, P.session);
  if (type !== 'down') await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base }, P.session);
}
const typeText = (P, text) => send('Input.insertText', { text }, P.session);
async function click(P, x = 5, y = 5) {
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }, P.session);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }, P.session);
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

/** A short "raise!" clip: a WAV file with a little two-note blip. */
function wavFile() {
  const rate = 16000;
  const n = Math.floor(rate * 0.7);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const f = i < n / 2 ? 440 : 660;
    buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * f * i) / rate) * 12000 * Math.min(1, (n - i) / 800)), 44 + i * 2);
  }
  const file = join(tmp, 'raise.wav');
  writeFileSync(file, buf);
  return file;
}

try {
  console.log('Browser test (two players):');
  const GFX = SHOTS ? '' : 'lowgfx=1';
  const A = await page('Ana', `${BASE}/?${GFX}&hud=classic`);
  await A(setName('Ana'));
  await A(`document.querySelector('#btn-create').click()`);
  await sleep(300);
  await A(`document.querySelector('#h-go').click()`);
  await until(A, 'Boolean(__app.code && __app.world)');
  const code = await A('__app.code');
  const B = await page('Bo', `${BASE}/?${GFX}&hud=classic&room=${code}`);
  // Everything Bo's browser receives from the server, to check Ana's cards never arrive.
  await B(`(() => { window.__rx = []; __app.socket.onAny((ev, ...args) => __rx.push(JSON.stringify([ev, args]))); })()`);
  await B(setName('Bo'));
  await B(`document.querySelector('#btn-join').click()`);
  await until(B, 'Boolean(__app.world && __app.room && __app.room.players.length === 2)');
  await click(A, 450, 300); await click(B, 450, 300); // a user gesture starts the audio
  const aId = await A('__app.session.clientId');
  const bId = await B('__app.session.clientId');
  for (const P of [A, B]) await P(`localStorage.setItem('makpub.voiceLinesAsked', '1')`); // skip the first-time card in the test

  // ---- drink at the bar
  await A(`(() => { const w = __app.world; w.me.x = 0.5; w.me.z = -7.8; w.me.yaw = 0; })()`);
  await until(A, '__app.world.nearBar === true', 4000, 'Ana near the bar');
  ok(/for a drink/.test(await A(`document.querySelector('#sit-prompt').innerText`)), 'walking up to the bar shows "Press E for a drink"');
  await sleep(400);
  await key(A, 'KeyE');
  await until(A, `Boolean(document.querySelector('[data-drink=beer]'))`, 3000, 'drink menu');
  ok((await A(`document.querySelectorAll('[data-drink]').length`)) === 6, 'the bartender menu lists 6 drinks');
  await A(`document.querySelector('[data-drink=beer]').click()`);
  await until(B, `Boolean(__app.room.players.find((p) => p.id === '${aId}').drink)`, 4000, 'Bo sees the drink in the room data');
  await until(B, `Boolean(__app.world.players.get('${aId}').drink)`, 2000);
  ok(await B(`__app.world.players.get('${aId}').drink.type === 'beer'`), 'Bo sees Ana holding a beer');
  ok(await B(`__app.world.avatarOf('${aId}').action && __app.world.avatarOf('${aId}').action.name === 'receive'`), 'Bo sees the "receive" animation');

  // ---- carry it to the poker table and sit with E
  const seat0 = await A(`(() => { const s = __app.world.poker.seats[0]; return { x: s.x, z: s.z }; })()`);
  await A(`(() => { const w = __app.world; w.me.x = ${seat0.x}; w.me.z = ${seat0.z + 0.5}; })()`);
  await until(A, '__app.world.nearSeat && __app.world.nearSeat.table === "poker"', 4000, 'Ana near a poker seat');
  await key(A, 'KeyE');
  await until(A, `__app.world.mySeat() && __app.world.mySeat().table === 'poker'`, 5000, 'Ana seated at poker');
  const aSeat = await A('__app.world.mySeat().seat');
  await sleep(800);
  const onTable = await B(`(() => { const e = __app.world.players.get('${aId}'); return e.drink.view.group.position.distanceTo(__app.world.poker.drinkSpot(${aSeat})); })()`);
  ok(onTable < 0.03, 'her beer stands on the table in front of her seat (as seen by Bo)', `(${onTable.toFixed(3)} m away)`);
  await key(A, 'KeyG');
  await until(B, `__app.world.avatarOf('${aId}').action && __app.world.avatarOf('${aId}').action.name === 'sipSeated'`, 3000, 'sip animation on Bo');
  ok(true, 'G at the table: Bo sees her reach for the glass and sip');
  await until(B, `__app.room.players.find((p) => p.id === '${aId}').drink.sips === 7`, 3000, 'sips 7');
  ok(true, 'the sip is synced (8 → 7 sips left)');

  // ---- record (upload) a "raise" voice line through the recorder panel
  await A(`document.querySelector('#poker-panel [data-p=lines]').click()`);
  await until(A, `Boolean(document.querySelector('#float-panel [data-line=raise] [data-a=up]'))`, 3000, 'recorder panel');
  const { root } = await send('DOM.getDocument', { depth: -1 }, A.session);
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#float-panel input[type=file]' }, A.session);
  await A(`document.querySelector('#float-panel [data-line=raise] [data-a=up]').click()`);
  await send('DOM.setFileInputFiles', { nodeId, files: [wavFile()] }, A.session);
  await until(A, `document.querySelector('#float-panel [data-line=raise]').classList.contains('has')`, 5000, 'line saved');
  ok(await A(`document.querySelector('#float-panel .vl-msg').innerText.startsWith('Saved')`), 'the recorder saves the uploaded "Raise / Bet" line');
  ok(await A(`!document.querySelector('#poker-bar').classList.contains('hidden') && __app.world.mySeat() !== null`), 'the recorder opens over the table: still seated, poker bar still there');
  // Record one with the (fake) microphone: countdown, then it stops by itself at 4 seconds.
  await A(`document.querySelector('#float-panel [data-line=fold] [data-a=rec]').click()`);
  await until(A, `document.querySelector('#float-panel [data-line=fold]').classList.contains('rec')`, 4000, 'recording started');
  ok(/recording… \d+s/.test(await A(`document.querySelector('#float-panel [data-line=fold] .vl-state').innerText`)), `Record shows a countdown ("${await A(`document.querySelector('#float-panel [data-line=fold] .vl-state').innerText`)}")`);
  await until(A, `document.querySelector('#float-panel [data-line=fold]').classList.contains('has')`, 9000, 'recording saved');
  ok(true, 'the recording stops by itself after 4 seconds and is saved');
  await until(B, `Boolean(__app.lines.get('${aId}', 'raise'))`, 6000, 'Bo has decoded Ana\'s clip');
  ok(true, 'Bo downloaded and decoded her voice line');
  await A(`document.querySelector('#float-panel [data-close]').click()`);

  // ---- Bo sits, a hand is dealt
  ok((await B(emitP('sit', { table: 'poker', seat: (aSeat + 4) % 8 }))).ok, 'Bo sits at the poker table');
  await until(A, `__app.poker.state && __app.poker.state.phase === 'playing'`, 20000, 'hand dealt');
  const hole = await A(`__app.poker.mySeat().hole`);
  ok(Array.isArray(hole) && hole.length === 2 && hole[0] !== '??', `Ana is dealt ${hole.join(' ')}`);
  ok(await A(`document.querySelectorAll('#poker-bar .p-cards.peekable .flip').length === 2 && !document.querySelector('#poker-bar .p-cards').classList.contains('peek')`), 'her cards are face down in the panel ("Hold SPACE to peek")');
  ok(await A(`[0, 1].every((r) => { const m = __app.world.poker.cards.get('h${aSeat}_' + r); return m && m.userData.rest && !m.userData.rest.up; })`), 'and face down on the table in 3D');

  // ---- peek with Space
  await key(A, 'Space', 'down');
  await until(B, `__app.world.avatarOf('${aId}').peekW > 0.8`, SHOTS ? 20000 : 12000, 'peek animation').catch(() => {});
  if (SHOTS) await sleep(3000);
  console.log('    peek weights:', await A(`JSON.stringify({ avatar: __app.world.mine().avatar.peekW.toFixed(2), cards: (__app.world.poker.peeks.get(${aSeat}) || 0).toFixed(2), peeking: __app.peeking })`), '| on Bo:', await B(`JSON.stringify({ avatar: __app.world.avatarOf('${aId}').peekW.toFixed(2), cards: (__app.world.poker.peeks.get(${aSeat}) || 0).toFixed(2) })`));
  ok(await A(`document.querySelector('#poker-bar .p-cards').classList.contains('peek')`), 'holding Space flips the cards up in the panel');
  ok((await A(`document.querySelector('#poker-bar .peek-hint').innerText`)).length > 0, `and shows the hand name ("${await A(`document.querySelector('#poker-bar .peek-hint').innerText`)}")`);
  await until(A, `__app.world.mine().avatar.peekW > 0.8 && (__app.world.poker.peeks.get(${aSeat}) || 0) > 0.8`, 12000, 'peek on Ana').catch(() => {});
  ok(await A(`__app.world.mine().avatar.peekW > 0.8 && (__app.world.poker.peeks.get(${aSeat}) || 0) > 0.8`), 'her character leans in and the 3D cards lift');
  ok(await A(`__app.world.me.y === 0 && __app.world.mySeat() !== null`), 'Space did not make her jump or stand');
  ok(await B(`__app.world.avatarOf('${aId}').peeking && __app.world.avatarOf('${aId}').peekW > 0.5`), 'Bo sees her peeking (hands cupped over the cards)');
  ok(await B(`__app.world.poker.peekOn.has(${aSeat}) && (__app.world.poker.peeks.get(${aSeat}) || 0) > 0.5`), 'Bo sees the corners of her cards lift');
  ok(await B(`[0, 1].every((r) => __app.world.poker.cards.get('h${aSeat}_' + r).userData.code === '??')`), 'Bo only ever has the card backs');
  if (SHOTS) { await B('__app.world.me.pitch = -0.22'); await sleep(2500); }
  await shot(B, 'peek-bo');
  await shot(A, 'peek-ana');
  await key(A, 'Space', 'up');
  await until(B, `__app.world.avatarOf('${aId}').peekW < 0.2`, SHOTS ? 20000 : 12000, 'peek release').catch(() => {});
  await sleep(300);
  ok(await A(`!document.querySelector('#poker-bar .p-cards').classList.contains('peek') && __app.world.mine().avatar.peekW < 0.2`), 'releasing Space puts the cards back face down');
  ok(await B(`__app.world.avatarOf('${aId}').peekW < 0.2`), 'and Bo sees her sit back');

  // ---- Ana types a raise
  for (let i = 0; i < 12; i++) {
    const turn = await A(`(() => { const s = __app.poker.state; return s.phase === 'playing' && s.hand.toActSeat === __app.poker.mySeat().seat; })()`);
    if (turn) break;
    await B(`(() => { const s = __app.poker.state; const me = __app.poker.mySeat(); if (s.phase === 'playing' && s.hand.toActSeat === me.seat) __app.socket.emit('poker', { type: s.hand.currentBet > me.bet ? 'call' : 'check' }); })()`);
    await sleep(500);
  }
  await until(A, `Boolean(document.querySelector('#p-bet'))`, 4000, 'bet box');
  ok(await A(`!document.querySelector('#p-raise') && document.querySelector('#p-bet').type === 'text'`), 'a typed bet box replaces the slider');
  const minTo = await A(`__app.poker.betCtx.minTo`);
  await A(`(() => { const i = document.querySelector('#p-bet'); i.focus(); i.select(); })()`);
  await typeText(A, '12.5');
  ok(await A(`document.querySelector('.bet-err').innerText === 'Whole numbers only' && document.querySelector('[data-p=raise]').disabled`), 'typing "12.5" shows "Whole numbers only" and disables the button');
  await A(`document.querySelector('#p-bet').select()`);
  await typeText(A, String(minTo - 1));
  ok(await A(`document.querySelector('.bet-err').innerText.startsWith('Minimum')`), `typing ${minTo - 1} shows "${await A(`document.querySelector('.bet-err').innerText`)}"`);
  await A(`document.querySelector('#p-bet').select()`);
  await typeText(A, 'abc');
  ok(await A(`/Type a number/.test(document.querySelector('.bet-err').innerText)`), 'typing letters is rejected');
  const maxTo = await A(`__app.poker.betCtx.maxTo`);
  await A(`document.querySelector('#p-bet').select()`);
  await typeText(A, String(maxTo));
  ok(await A(`document.querySelector('[data-p=raise]').innerText === 'All-in'`), 'typing her whole stack turns the button into "All-in"');
  const amount = minTo + 10;
  await A(`document.querySelector('#p-bet').select()`);
  await typeText(A, String(amount));
  ok(await A(`document.querySelector('[data-p=raise]').innerText.endsWith('${amount}') && !document.querySelector('[data-p=raise]').disabled`), `typing ${amount} enables "${await A(`document.querySelector('[data-p=raise]').innerText`)}"`);
  const rxBefore = await B('__rx.length');
  await key(A, 'Enter');
  await until(B, `__app.world.lastLine && __app.world.lastLine.id === '${aId}' && __app.world.lastLine.line === 'raise'`, 5000, 'Bo hears the raise line');
  ok(true, 'Enter submits the raise, and Bo hears her recorded line from her character');
  ok(await B(`__app.world.avatarOf('${aId}').isTalking()`), 'her mouth moves while it plays');
  // Bo can hear it a moment before Ana's own table state arrives, so wait for the line itself.
  await until(A, `__app.poker.state.log.some((l) => /^Ana (raises to|bets) ${amount} /.test(l.text))`, 5000, 'the raise in the log').catch(() => {});
  ok(await A(`__app.poker.state.log.some((l) => /^Ana (raises to|bets) ${amount} /.test(l.text))`), `the server took the raise to ${amount}`, await A(`JSON.stringify(__app.poker.state.log.slice(-5).map((l) => l.text))`));

  // Bo never received her hole cards (before the showdown, where cards are shown to everyone).
  const leaked = await B(`(() => { const all = __rx.join('\\n'); return ${JSON.stringify(hole)}.filter((c) => all.includes('"' + c + '"') && !JSON.stringify(__app.poker.state.hand.board).includes('"' + c + '"')); })()`);
  ok(leaked.length === 0, 'Bo\'s browser never received Ana\'s card faces', JSON.stringify(leaked));
  ok(await B(`__rx.filter((m) => m.startsWith('["peek"')).every((m) => { const p = JSON.parse(m)[1][0]; return Object.keys(p).sort().join() === 'id,on'; })`), 'peek messages carry only "peeking on/off"');
  ok(rxBefore > 0, `(${rxBefore} messages checked)`);

  // ---- play the hand out; the chalkboard updates for everyone
  for (let i = 0; i < 40; i++) {
    const phase = await A('__app.poker.state.phase');
    if (phase !== 'playing') break;
    for (const P of [A, B]) await P(`(() => { const s = __app.poker.state; const me = __app.poker.mySeat(); if (s.phase === 'playing' && s.hand.toActSeat === me.seat) __app.socket.emit('poker', { type: s.hand.currentBet > me.bet ? 'call' : 'check' }); })()`);
    await sleep(400);
  }
  await until(B, `__app.poker.state.phase !== 'playing'`, 20000, 'hand over');
  await sleep(600);
  const boardA = await A('JSON.stringify(__app.room.scoreboard.rows)');
  const boardB = await B('JSON.stringify(__app.room.scoreboard.rows)');
  ok(boardA === boardB, `both players get the same scoreboard ${boardB}`);
  const rows = JSON.parse(boardB);
  ok(rows.reduce((s, r) => s + r.profit, 0) === 0 && rows.every((r) => r.rebuys === 0), 'profits add up to zero');
  ok(rows[0].profit >= rows[1].profit && rows[1].lost === Math.max(0, -rows[1].profit), 'sorted by profit; the loser\'s Total Loss matches');
  for (const P of [A, B]) {
    const chalk = await P(`JSON.stringify(__app.world.chalk.slots.map((s) => [s.row.id, s.row.profit, s.row.crown, s.row.skull]))`);
    ok(chalk === JSON.stringify(rows.map((r, i) => [r.id, r.profit, i === 0 && r.profit > 0, i === rows.length - 1 && r.profit < 0])), `${P.who}'s chalkboard shows it (crown on the leader, skull on the loser)`);
  }
  await until(B, `__app.world.chalk.anims.size === 0`, SHOTS ? 20000 : 6000, 'chalk animation').catch(() => {});
  ok(await B(`__app.world.chalk.anims.size === 0`), 'the erase-and-rewrite animation finished');
  if (SHOTS) {
    await B(`(() => { document.querySelector('#hud').style.visibility = 'hidden'; const w = __app.world; w.me.yaw = -Math.PI / 2 + 0.3; w.me.pitch = 0.12; })()`);
    await sleep(2500);
    await shot(B, 'chalk-from-seat');
    await B(`document.querySelector('#hud').style.visibility = ''`);
  }

  // ---- put the drink down: X
  await key(A, 'KeyX');
  await until(B, `!__app.room.players.find((p) => p.id === '${aId}').drink`, 3000, 'drink gone');
  ok(true, 'X throws the drink away (synced)');
  ok(await A(`__app.poker.state.me && __app.poker.state.me.handsPlayed >= 1`), 'Ana\'s saved stats count the hand');
} catch (err) {
  failed = true;
  problems.push(`DRIVER: ${err.stack || err.message}`);
} finally {
  const real = problems.filter((p) => !/AudioContext was not allowed|favicon|Failed to load resource.*404/.test(p));
  if (real.length) { failed = true; console.log('\nProblems:'); real.forEach((p) => console.log(`  ${p}`)); }
  console.log(failed ? `\nFAILED (${passed.length} checks passed)` : `\nOK: browser test, ${passed.length} checks passed.`);
  chrome.kill();
  server.kill('SIGTERM');
  await sleep(300);
  process.exit(failed ? 1 : 0);
}
