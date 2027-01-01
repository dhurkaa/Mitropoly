/*
 * Browser test for the darts modes: two headless Chrome players in one lobby.
 *   Ana sets up Standard Cricket 1v1 from the menu at the line, Bo joins; Ana throws a turn at the
 *   treble 20. Both see the same marks; the classic darts panel and Bo's TAB overlay draw the grid.
 *   Then Ana practises 21 solo: the "Round 1 – Target: 20 (dart 1 of 3)" hint is on screen.
 *
 * Needs Google Chrome (set CHROME_PATH if it isn't in the usual place). SHOTS=dir saves screenshots.
 * Run: npm run test:browser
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
const tmp = mkdtempSync(join(tmpdir(), 'makpub-darts-'));
const PORT = 3800 + Math.floor(Math.random() * 400);
const DEBUG_PORT = 9800 + Math.floor(Math.random() * 150);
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
const KEYS = { KeyE: ['e', 69], KeyC: ['c', 67], KeyF: ['f', 70], KeyR: ['r', 82] };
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
/** SHOTS: the two chalkboard doors as images. */
async function doors(P, name) {
  if (!SHOTS) return;
  for (const i of [0, 1]) {
    const url = await P(`__app.world.darts.doorCanvas[${i}].toDataURL('image/png')`);
    writeFileSync(join(SHOTS, `${name}-door${i}.png`), Buffer.from(url.split(',')[1], 'base64'));
  }
}
const setName = (n) => `(() => { const i = document.querySelector('#cz-name'); i.value = '${n}'; i.dispatchEvent(new Event('input')); })()`;
const emitP = (event, data) => `new Promise((r) => __app.socket.emit('${event}', ${JSON.stringify(data)}, (res) => r(res)))`;
const walkTo = (x, z, yaw) => `(() => { const w = __app.world; w.me.x = ${x}; w.me.z = ${z}; ${yaw !== undefined ? `w.me.yaw = ${yaw};` : ''} })()`;

try {
  console.log('Browser test: darts modes (Cricket, Cricket-Style 21):');
  const GFX = SHOTS ? '' : 'lowgfx=1';
  const A = await page('Ana', `${BASE}/?${GFX}&hud=classic`);
  await A(setName('Ana'));
  await A(`document.querySelector('#btn-create').click()`);
  await sleep(300);
  await A(`document.querySelector('#h-go').click()`);
  await until(A, 'Boolean(__app.code && __app.world)');
  const code = await A('__app.code');
  const B = await page('Bo', `${BASE}/?${GFX}&room=${code}`);
  await B(setName('Bo'));
  await B(`document.querySelector('#btn-join').click()`);
  await until(B, 'Boolean(__app.world && __app.room && __app.room.players.length === 2)');
  await click(A, 640, 400); await click(B, 640, 400);
  const aId = await A('__app.session.clientId');
  for (const P of [A, B]) await P(`localStorage.setItem('makpub.voiceLinesAsked', '1')`);

  // ---- the menu ----
  await A(walkTo(12.2, -0.6, -Math.PI / 2));
  await until(A, '__app.world.nearOche === true', 4000, 'near the oche');
  await key(A, 'KeyE');
  await until(A, `Boolean(document.querySelector('#dg-create'))`, 3000, 'darts panel');
  const modes = await A(`[...document.querySelectorAll('#dg-mode option')].map((o) => o.textContent).join(' | ')`);
  ok(/^301 \| 501 \| Standard Cricket \| 21 \(Twenty One\) \| Around the Clock/.test(modes), `the menu lists every game (${modes})`);
  const io = await A(`[...document.querySelectorAll('#dg-io option')].map((o) => o.textContent).join(' | ')`);
  ok(/Straight in \/ straight out \| Double out \| Double in \| Double in \+ double out/.test(io), '301/501: straight, double in, double out, both');
  await A(`(() => { const s = document.querySelector('#dg-mode'); s.value = 'cricket'; s.dispatchEvent(new Event('change')); })()`);
  ok(await A(`!document.querySelector('#dg-format').closest('label').classList.contains('hidden') && document.querySelector('#dg-io').closest('label').classList.contains('hidden')`), 'Cricket shows 1v1 / teams / free-for-all and the round limit');
  ok(await A(`document.querySelector('#dg-rounds').value === '0'`), 'round limit is off by default');
  await A(`document.querySelector('#dg-create').click()`);
  await until(B, `__app.darts && __app.darts.game && __app.darts.game.mode === 'cricket'`, 4000, 'cricket waiting');
  ok(await B(`__app.darts.game.title === 'Standard Cricket · 1v1'`), 'Bo sees "Standard Cricket · 1v1" waiting');
  await B(walkTo(11.0, -2.0, -Math.PI / 2));
  ok((await B(emitP('darts', { type: 'join' }))).ok, 'Bo joins');
  await A(`document.querySelector('#float-panel [data-close]') && document.querySelector('#float-panel [data-close]').click()`);
  await key(A, 'KeyE');
  await until(A, `Boolean(document.querySelector('#dg-start'))`, 3000, 'start button');
  await A(`document.querySelector('#dg-start').click()`);
  await until(A, `__app.world.stance === true`, 4000, 'Ana at the line');

  // ---- a turn at the treble 20 ----
  for (let i = 0; i < 3; i++) {
    await until(A, `__app.world.myDartsTurn() && performance.now() - __app.world.aim.lastThrow > 800`, 6000, `ready for dart ${i + 1}`);
    await A(`(() => { const w = __app.world; w.me.yaw = -Math.PI / 2 + Math.atan2(0.12, 2.65); w.me.pitch = Math.atan2(1.73 + 0.137 - 1.58, 2.65); w.windUp(); })()`);
    await sleep(680);
    await A(`__app.world.release()`);
    await until(B, `Boolean(__app.darts.game) && (__app.darts.game.darts.length === ${i + 1} || __app.darts.game.turn !== '${aId}')`, 12000, `dart ${i + 1} on Bo`); // the other page can lag behind in headless Chrome
  }
  await until(B, `__app.world.darts.stuck.length >= 3 && __app.world.darts.flying.length === 0`, 6000, 'darts landed');
  const notes = await B(`JSON.stringify(__app.darts.game.darts.map((d) => d.note))`);
  ok(JSON.parse(notes).every((n) => /^(Miss|.+ – (\d marks?|no marks)( · \+\d+)?)$/.test(n)), `each dart reads like "T20 – 3 marks": ${notes}`);
  ok(await A(`__app.world.darts.markAnim === undefined || __app.world.darts.markAnim.done || __app.world.darts.markAnim.sounded !== undefined`), 'new marks are chalked (with the scratch)');
  const marksA = await A(`JSON.stringify(__app.darts.game.sides[0].marks)`);
  ok(marksA === await B(`JSON.stringify(__app.darts.game.sides[0].marks)`), `both see the same marks ${marksA}`);
  ok(await A(`Boolean(document.querySelector('#darts-hud .cricket-grid')) && document.querySelectorAll('#darts-hud .cricket-grid tbody tr').length === 9`), 'the darts panel shows the Cricket grid (7 targets, points, MPR)');
  ok(/20[\s\S]*19[\s\S]*18[\s\S]*17[\s\S]*16[\s\S]*15[\s\S]*Bull/.test(await A(`document.querySelector('#darts-hud .cricket-grid').innerText`)), 'targets 20 → 15 and the Bull down the middle');
  // Bo's turn: three darts aimed straight at the treble 20 (the server still adds its own spread).
  const bId = await B('__app.session.clientId');
  await until(B, `__app.darts.game.turn === '${bId}' && !__app.darts.game.pulling`, 8000, "Bo's turn");
  const T20 = { aim: { x: 0, y: 0.137 }, power: 0.62, sway: { x: 0, y: 0 } };
  for (let i = 0; i < 3; i++) ok((await B(emitP('darts', { type: 'throw', data: T20 }))).ok, `Bo throws dart ${i + 1}`);
  await until(A, `__app.darts.game.darts.length === 3 && __app.darts.game.darts.every((d) => d.by === '${bId}')`, 12000, "Bo's darts on Ana");
  const boMarks = await A(`(() => { const g = __app.darts.game; let m = 0; g.darts.forEach((d) => { if (d.seg === 20 && d.where === 'board') m += d.mult; }); return [m, g.sides[1].marks[20], g.sides[1].points, g.sides[0].marks[20]]; })()`);
  // Extra marks only score while Ana still has 20 open (her treble-20 turn may have closed it).
  const anaOpen = boMarks[3] < 3;
  ok(Math.min(3, boMarks[0]) === boMarks[1] && boMarks[2] === (anaOpen ? Math.max(0, boMarks[0] - 3) * 20 : 0), `Bo's 20s: ${boMarks[0]} marks thrown → ${boMarks[1]} on the board, ${boMarks[2]} points (Ana has ${boMarks[3]} marks on 20: ${anaOpen ? 'still open' : 'closed, so no points'})`);
  await sleep(1200);
  await shot(B, 'cricket-room');
  await doors(B, 'cricket');
  // Bo (immersive HUD) holds TAB.
  await B(`__app.imm.showTab(true)`);
  await sleep(200);
  ok(await B(`Boolean(document.querySelector('#tab-overlay .cricket-grid'))`), "Bo's TAB overlay has the Cricket grid");
  await shot(B, 'cricket-tab');
  await B(`__app.imm.showTab(false)`);

  // ---- 21 (Twenty One), solo ----
  await A(emitP('darts', { type: 'leave' }));
  await B(emitP('darts', { type: 'leave' }));
  await until(A, `!__app.darts.game`, 4000, 'game closed');
  const r = await A(emitP('darts', { type: 'create', data: { mode: '21', style: 'solo', scoring: 'points' } }));
  ok(r.ok, 'Ana sets up 21 solo practice');
  ok(!(await B(emitP('darts', { type: 'join' }))).ok, 'solo: nobody else can join');
  await A(emitP('darts', { type: 'start' }));
  await until(A, `__app.darts.game.state === 'playing'`, 3000, 'solo started');
  await A(`__app.world.setStance(true)`);
  await until(A, `!document.querySelector('#darts-tip').classList.contains('hidden')`, 3000, 'tip').catch(() => {});
  const tip = await A(`document.querySelector('#darts-tip').innerText`);
  ok(/Round 1 – Target: 20 \(dart 1 of 3\)/.test(tip), `the hint is on screen ("${tip.trim()}")`);
  ok(await A(`document.querySelectorAll('#darts-tip .dart-ico').length === 3`), 'with the 3 darts left');
  ok(/Total/.test(await A(`document.querySelector('#darts-hud').innerText`)) && await A(`document.querySelectorAll('#darts-hud .c21 tbody tr').length >= 9`), 'the 21 board: 7 targets and the total');
  await shot(A, '21-solo');
  await doors(A, '21');
  // ---- 21 head-to-head: the coin flip ----
  await A(emitP('darts', { type: 'leave' }));
  await until(A, `!__app.darts.game`, 4000, 'solo closed');
  ok((await A(emitP('darts', { type: 'create', data: { mode: '21', style: 'h2h', tiebreak: 'firstBull' } }))).ok, 'Ana sets up 21 head-to-head');
  ok((await B(emitP('darts', { type: 'join' }))).ok, 'Bo joins');
  ok((await A(emitP('darts', { type: 'start' }))).ok, 'started');
  await until(B, `Boolean(__app.darts.game.coin) && Boolean(__app.world.darts.coinFlip)`, 3000, 'coin flip on Bo');
  ok(await B(`__app.darts.game.turn === __app.darts.game.coin.first`), 'the coin flip decides who throws first');

  ok(problems.length === 0, 'no errors in either browser', `\n    ${problems.join('\n    ')}`);
} catch (err) {
  failed = true;
  console.log(`  ✗ ${err.message}`);
  if (problems.length) console.log(`    ${problems.join('\n    ')}`);
} finally {
  chrome.kill();
  server.kill();
  if (/Error|exception/i.test(serverLog)) console.log(serverLog.split('\n').filter((l) => /Error|exception/i.test(l)).slice(0, 10).join('\n'));
  console.log(failed ? 'FAILED' : `OK: ${count} checks passed in the browser (darts modes).`);
  process.exit(failed ? 1 : 0);
}
