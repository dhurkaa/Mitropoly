/*
 * Shared pieces for the headless-Chrome tests: a game server with the test hooks, Chrome over the
 * DevTools protocol, one isolated page per player, and small helpers (keys, clicks, waiting).
 *
 *   const kit = await startKit('okey-view');
 *   const A = await kit.page('Ana', `${kit.BASE}/`);
 *   ...
 *   kit.finish('Okey view');            // prints the result, stops Chrome and the server, exits
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function startKit(tag) {
  const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && existsSync(p));
  if (!CHROME) { console.log('SKIP: Chrome not found (set CHROME_PATH).'); process.exit(0); }
  const tmp = mkdtempSync(join(tmpdir(), `makpub-${tag}-`));
  const PORT = 4200 + Math.floor(Math.random() * 400);
  const DEBUG_PORT = 9600 + Math.floor(Math.random() * 150);
  const BASE = `http://localhost:${PORT}`;
  const kit = { BASE, problems: [], failed: false, count: 0, tmp };
  kit.ok = (cond, what, detail = '') => {
    kit.count += 1;
    if (cond) console.log(`  ✓ ${what}`); else { kit.failed = true; console.log(`  ✗ ${what} ${detail}`); }
  };

  const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATA_FILE: join(tmp, 'players.json'), DATABASE_URL: '', MAKPUB_TEST_HOOKS: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let serverLog = '';
  server.stdout.on('data', (d) => { serverLog += d; });
  server.stderr.on('data', (d) => { serverLog += d; });
  for (let i = 0; i < 50 && !serverLog.includes('running on'); i++) await sleep(100);

  const chrome = spawn(CHROME, [
    '--headless=new', '--host-resolver-rules=MAP fonts.googleapis.com 127.0.0.1, MAP fonts.gstatic.com 127.0.0.1', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${join(tmp, 'profile')}`,
    '--autoplay-policy=no-user-gesture-required', '--mute-audio', `--use-angle=${process.env.ANGLE || 'swiftshader'}`, '--enable-unsafe-swiftshader',
    '--window-size=1280,800', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank',
  ], { stdio: 'ignore' });
  process.on('exit', () => { chrome.kill(); server.kill(); }); // also when a test stops half way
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
    if (msg.method === 'Runtime.exceptionThrown') kit.problems.push(`${who} exception: ${msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text}`);
    if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) kit.problems.push(`${who} console.${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`);
  };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  kit.send = send;

  /** A player in their own browser context. `setup` runs in the page before the game starts. */
  kit.page = async (name, url, setup = '') => {
    const { browserContextId } = await send('Target.createBrowserContext');
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    sessions.set(sessionId, name);
    await send('Runtime.enable', {}, sessionId);
    await send('Page.enable', {}, sessionId);
    // A grown-up who has been here before; a test of the age question takes the answer away again.
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (!localStorage.getItem('makpub.born')) localStorage.setItem('makpub.born', '1990-01'); ${setup}` }, sessionId);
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
  };
  kit.front = async (P) => { await send('Page.bringToFront', {}, P.session); await sleep(300); };
  kit.until = async (P, expr, ms = 8000, label = expr) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (await P(expr)) return true; await sleep(150); }
    throw new Error(`timed out waiting for ${label}`);
  };
  /** emit(event, data) from inside a page, resolving with the server's answer. */
  kit.emit = async (P, ev, data) => {
    // A slow software-rendered page can miss a heartbeat and reconnect: wait for it and retry.
    for (let k = 0; ; k++) {
      await kit.until(P, '__app.socket.connected && Boolean(__app.code)', 15000, `${P.who} connected`);
      const r = await P(`new Promise((res) => __app.socket.emit(${JSON.stringify(ev)}, ${JSON.stringify(data ?? null)}, res))`);
      if (r.ok || k >= 2 || !/Join a lobby first/.test(r.error || '')) return r;
      await sleep(1500);
    }
  };
  kit.shot = async (P, name) => {
    if (!process.env.SHOTS) return;
    // Screenshots are a debugging aid: a busy software renderer sometimes can't give one in time,
    // and that says nothing about the game.
    try {
      const r = await send('Page.captureScreenshot', { format: 'png' }, P.session);
      writeFileSync(join(process.env.SHOTS, `${name}.png`), Buffer.from(r.data, 'base64'));
    } catch (err) { console.log(`    (no screenshot of ${name}: ${err.message})`); }
  };
  kit.finish = (label) => {
    chrome.kill();
    server.kill();
    if (/Error|exception/i.test(serverLog)) console.log(serverLog.split('\n').filter((l) => /Error|exception/i.test(l)).slice(0, 10).join('\n'));
    console.log(kit.failed ? 'FAILED' : `OK: ${kit.count} checks passed in the browser (${label}).`);
    process.exit(kit.failed ? 1 : 0);
  };
  return kit;
}
