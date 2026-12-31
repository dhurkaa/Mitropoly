/*
 * Shared by the phone tests: starts a game server and headless Chrome, and opens pages that behave
 * like a phone, a tablet or a desktop (screen size, notch, real touch events).
 *
 *   CHROME_PATH  where Chrome is, if it isn't in the usual place
 *   ANGLE        graphics backend: swiftshader (default, no graphics card needed) or d3d11 / gl
 *   SHOTS        a folder: save screenshots there
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && existsSync(p));
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 6a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
/** w × h held upright; `notch` = safe-area insets when held sideways. */
export const DEVICES = {
  android: { w: 360, h: 740, dpr: 2, ua: ANDROID, platform: 'Linux armv8l' },
  iphone: { w: 390, h: 844, dpr: 3, ua: IPHONE, platform: 'iPhone', notch: { left: 47, right: 47, bottom: 21 } },
  ipad: { w: 820, h: 1180, dpr: 2, ua: IPAD, platform: 'MacIntel' },
  desktop: null,
};
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function start(title) {
  if (!CHROME) { console.log('SKIP: Chrome not found (set CHROME_PATH).'); process.exit(0); }
  const SHOTS = process.env.SHOTS || '';
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  const tmp = mkdtempSync(join(tmpdir(), 'mitropoly-phone-'));
  const PORT = 7100 + Math.floor(Math.random() * 1800); // (Chrome refuses some ports below 7000)
  const DEBUG_PORT = 10000 + Math.floor(Math.random() * 3000);
  const T = { base: `http://localhost:${PORT}`, problems: [], failed: 0, count: 0, pages: [], shots: Boolean(SHOTS), log: '' };
  T.ok = (cond, what, detail = '') => { T.count += 1; if (cond) console.log(`  ✓ ${what}`); else { T.failed += 1; console.log(`  ✗ ${what} ${detail}`); } return Boolean(cond); };

  const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATA_FILE: join(tmp, 'players.json'), DATABASE_URL: '', MITROPOLY_TEST_HOOKS: '1', IMG3D_PROVIDER: 'mock', CHARACTER_TEST_VISION: join(ROOT, 'test', 'fakeVision.mjs') }, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.on('data', (d) => { T.log += d; });
  server.stderr.on('data', (d) => { T.log += d; });
  for (let i = 0; i < 80 && !T.log.includes('running on'); i++) await sleep(100);
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${join(tmp, 'profile')}`,
    '--mute-audio', `--use-angle=${process.env.ANGLE || 'swiftshader'}`, '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    '--window-size=1280,900', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: 'ignore' });
  let info;
  for (let i = 0; i < 80 && !info; i++) { try { info = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`)).json(); } catch { await sleep(250); } }
  const ws = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let seq = 0;
  const pending = new Map();
  const names = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { const { res, rej } = pending.get(msg.id); pending.delete(msg.id); if (msg.error) rej(new Error(msg.error.message)); else res(msg.result); return; }
    const who = names.get(msg.sessionId) || '?';
    if (msg.method === 'Runtime.exceptionThrown') T.problems.push(`${who} exception: ${msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text}`);
    if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) T.problems.push(`${who} console.${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 1500)}`);
  };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  T.send = send;

  /** Open a page as one of DEVICES. The result is a function: P('expression') evaluates in the page. */
  T.page = async (name, device = 'android', { path = '/', upright = false, before = '' } = {}) => {
    const { browserContextId } = await send('Target.createBrowserContext');
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    names.set(sessionId, name);
    const S = (method, params) => send(method, params, sessionId);
    await S('Runtime.enable'); await S('Page.enable');
    const D = DEVICES[device];
    const P = async (expression) => {
      const r = await S('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(`${name}: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
      return r.result.value;
    };
    Object.assign(P, helpers, { who: name, S, D });
    T.pages.push(P);
    P.turn = async (up) => {
      P.w = up ? D.w : D.h; P.h = up ? D.h : D.w;
      await S('Emulation.setDeviceMetricsOverride', { width: P.w, height: P.h, deviceScaleFactor: D.dpr, mobile: true, screenWidth: P.w, screenHeight: P.h, screenOrientation: up ? { type: 'portraitPrimary', angle: 0 } : { type: 'landscapePrimary', angle: 90 } });
      if (D.notch) await S('Emulation.setSafeAreaInsetsOverride', { insets: up ? { top: 47, bottom: 34 } : D.notch }).catch(() => {});
      await sleep(350);
    };
    if (D) {
      await S('Emulation.setUserAgentOverride', { userAgent: D.ua, platform: D.platform });
      await S('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      await P.turn(upright);
    }
    await S('Page.addScriptToEvaluateOnNewDocument', { source: `window.__buzz = []; navigator.vibrate = (p) => { __buzz.push(p); return true; }; localStorage.setItem('mitropoly.voiceLinesAsked', '1'); ${before}` });
    await S('Page.navigate', { url: T.base + path });
    await P.until(`typeof __app === 'object'`, 30000);
    return P;
  };
  // ---- helpers shared by every page ----
  const helpers = {};
  const add = (k, f) => { helpers[k] = f; };
  add('until', async function until(expr, ms = 15000, label = expr) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (await this(expr)) return true; await sleep(100); }
    throw new Error(`${this.who}: timed out waiting for ${label}`);
  });
  /** `at`: when it happened (ms), for gestures whose speed matters. */
  add('touch', function touch(type, points, at) { return this.S('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y, id = 0]) => ({ x, y, id })), ...(at ? { timestamp: at / 1000 } : {}) }); });
  /** Middle of an element (or [x, y] as is). */
  add('at', async function at(target) {
    if (Array.isArray(target)) return target;
    await this.settled();
    const p = await this(`(() => { const el = document.querySelector(${JSON.stringify(target)}); if (!el) return null; el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); const r = el.getBoundingClientRect(); if (!r.width) return null; const x = r.left + r.width / 2, y = r.top + r.height / 2; const top = document.elementFromPoint(x, y); return [x, y, Boolean(top && (el.contains(top) || top.contains(el))), top && (top.id || top.className)]; })()`);
    if (!p) throw new Error(`${this.who}: ${target} is not on the screen`);
    if (!p[2]) throw new Error(`${this.who}: ${target} is covered by ${p[3]}`);
    return p;
  });
  /** Sheets and popups have finished sliding in (a busy computer can take longer than the animation says). */
  add('settled', async function settled() { await this.until(`document.getAnimations().every((a) => !a.animationName || a.playState !== 'running' || a.effect.getComputedTiming().endTime > 1000)`, 3000, 'sheets to slide in').catch(() => {}); });
  add('tap', async function tap(target, ms = 40) { const [x, y] = await this.at(target); const down = this.touch('touchStart', [[x, y]]); await sleep(ms); await this.touch('touchEnd', []); await down; await sleep(60); }); // the finger lifts on time, even if the page is busy
  add('hold', async function hold(target, ms = 600) { const [x, y] = await this.at(target); await this.touch('touchStart', [[x, y]]); await sleep(ms); return () => this.touch('touchEnd', []); });
  /** Drag along points: [[x, y], …] or selectors; `ms` for the whole way. */
  add('drag', async function drag(from, to, { ms = 260, steps = 10, lift = true } = {}) {
    const a = await this.at(from);
    const b = Array.isArray(to) ? to : await this(`(() => { const r = document.querySelector(${JSON.stringify(to)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    await this.touch('touchStart', [[a[0], a[1]]]);
    for (let i = 1; i <= steps; i++) { await sleep(ms / steps); await this.touch('touchMove', [[a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps]]); }
    if (lift) await this.touch('touchEnd', []);
    await sleep(60);
  });
  add('shot', async function shot(name) {
    if (!SHOTS) return;
    const { data } = await this.S('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
    writeFileSync(join(SHOTS, `${name}.jpg`), Buffer.from(data, 'base64'));
  });
  add('setName', function setName(n) { return this(`(() => { const i = document.querySelector('#cz-name'); i.value = '${n}'; i.dispatchEvent(new Event('input')); })()`); });
  add('emit', function emit(event, data) { return this(`new Promise((r) => __app.socket.emit('${event}', ${JSON.stringify(data)}, (res) => r(res)))`); });

  /** Host or join by hand-free calls (the menus have their own checks), then "Tap to start". */
  T.host = async (P, n = P.who) => { await P.setName(n); await P(`document.querySelector('#btn-create').click()`); await sleep(300); await P(`document.querySelector('#h-go').click()`); await T.enter(P); return P('__app.code'); };
  T.join = async (P, code, n = P.who) => { await P.setName(n); await P(`(() => { document.querySelector('#join-code').value = '${code}'; document.querySelector('#btn-join').click(); })()`); await T.enter(P); };
  T.enter = async (P) => {
    await P.until('Boolean(__app.code && __app.world && __app.room)', 40000);
    if (!P.D) return;
    await P.until(`document.querySelector('#tap-start').classList.contains('ready')`, 40000, 'the room to be ready');
    await P.tap('#tap-start');
  };
  T.done = async () => {
    const real = [...new Set(T.problems)].filter((p) => !/GPU stall|GL Driver Message|fonts\.g/.test(p));
    T.ok(real.length === 0, 'no errors in any browser', `\n    ${real.slice(0, 6).join('\n    ')}`);
    console.log(T.failed ? `\n${T.failed} of ${T.count} checks FAILED (${title}).` : `\nOK: ${title}: ${T.count} checks passed.`);
    ws.close(); chrome.kill(); server.kill();
    process.exit(T.failed ? 1 : 0);
  };
  T.run = async (body) => {
    console.log(`${title}:`);
    try { await body(); } catch (err) { T.failed += 1; console.log(`  ✗ stopped: ${err.stack || err.message}`); console.log(T.log.split('\n').slice(-4).join('\n')); for (const P of T.pages) await P.shot(`fail-${title.split(' ').pop()}-${P.who}`).catch(() => {}); }
    await T.done();
  };
  return T;
}
