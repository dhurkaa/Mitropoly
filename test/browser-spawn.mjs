/*
 * Browser test for the spawn: a brand-new player walks into the room and can move straight away.
 *
 *   Every spawn point is on free floor (not inside the couch or the coffee table), WASD moves you from
 *   where you appear, and someone already caught in furniture can walk back out instead of freezing.
 *
 * Needs Google Chrome (set CHROME_PATH if it isn't in the usual place). Run: npm run test:browser
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && existsSync(p));
if (!CHROME) { console.log('SKIP: Chrome not found (set CHROME_PATH).'); process.exit(0); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = mkdtempSync(join(tmpdir(), 'makpub-spawn-'));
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
async function click(P, x = 5, y = 5) {
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }, P.session);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }, P.session);
}
async function until(P, expr, ms = 8000, label = expr) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await P(expr)) return true; await sleep(150); }
  throw new Error(`timed out waiting for ${label}`);
}
const WASD = { KeyW: ['w', 87], KeyA: ['a', 65], KeyS: ['s', 83], KeyD: ['d', 68] };
async function hold(P, code, ms) {
  const [k, vk] = WASD[code];
  const base = { code, key: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  await send('Input.dispatchKeyEvent', { type: 'keyDown', ...base }, P.session);
  await sleep(ms);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base }, P.session);
  await sleep(150);
}
const pos = (P) => P('({ x: __app.world.me.x, z: __app.world.me.z })');
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

try {
  console.log('Browser test: spawning into the room:');
  const A = await page('Ana', `${BASE}/?lowgfx=1`);
  await A(`(() => { const i = document.querySelector('#cz-name'); i.value = 'Ana'; i.dispatchEvent(new Event('input')); })()`);
  await A(`document.querySelector('#btn-create').click()`);
  await sleep(300);
  await A(`document.querySelector('#h-go').click()`);
  await until(A, 'Boolean(__app.code && __app.world && __app.world.mine())');
  await sleep(800);

  const start = await pos(A);
  ok(await A('__app.world.canStand(__app.world.me.x, __app.world.me.z)'), 'you appear on free floor, not inside furniture', JSON.stringify(start));
  const bad = await A(`(() => { const w = __app.world; const out = []; for (let i = 0; i < 500; i++) { const p = w.spawnPoint(); if (!w.canStand(p.x, p.z)) out.push(p); } return out; })()`);
  ok(bad.length === 0, '500 spawn points in a row are all on free floor', JSON.stringify(bad.slice(0, 3)));

  // Walk with WASD from where we appeared (no pointer lock needed for the keys).
  await click(A, 640, 400);
  await sleep(200);
  for (const code of ['KeyS', 'KeyA', 'KeyD', 'KeyW']) {
    const a = await pos(A);
    await hold(A, code, 700);
    const b = await pos(A);
    ok(dist(a, b) > 0.3, `holding ${code.slice(3)} right after spawning moves you`, `${JSON.stringify(a)} -> ${JSON.stringify(b)}`);
  }

  // Caught in the couch (the old spawn ring sat right on it): any direction that gets you out works.
  await A('(() => { const w = __app.world; w.me.x = 0.3; w.me.z = 6.5; w.me.yaw = Math.PI; })()');
  ok(!(await A('__app.world.canStand(0.3, 6.5)')), 'the couch blocks (0.3, 6.5)');
  await hold(A, 'KeyS', 1200);
  const out = await pos(A);
  ok(out.z < 6.0 && await A('__app.world.canStand(__app.world.me.x, __app.world.me.z)'), 'a player stuck inside the couch can walk back out', JSON.stringify(out));
  const free = await pos(A);
  await hold(A, 'KeyW', 1200);
  const after = await pos(A);
  ok(await A('__app.world.canStand(__app.world.me.x, __app.world.me.z)') && after.z < 5.8, 'once free, the couch blocks you again', `${JSON.stringify(free)} -> ${JSON.stringify(after)}`);

  ok(problems.length === 0, 'no errors in the browser', `\n    ${problems.join('\n    ')}`);
} catch (err) {
  failed = true;
  console.log(`  ✗ ${err.message}`);
  if (problems.length) console.log(`    ${problems.join('\n    ')}`);
} finally {
  chrome.kill();
  server.kill();
  console.log(failed ? 'FAILED' : `OK: ${count} checks passed in the browser (spawn).`);
  process.exit(failed ? 1 : 0);
}
