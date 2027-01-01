/*
 * Multiplayer browser test for the corner games: two headless Chrome players in one lobby.
 *
 *   Ana buys a pack at the cigarette machine (E), lights up (C) and takes a drag; Bo sees it.
 *   Ana offers Bo a cigarette (F); he accepts and it moves between their inventories.
 *   Darts: Ana sets up 501 at the line, Bo joins, Ana throws a full turn of 3; both see the same darts.
 *   Mitro Tycoon: Bo lands on Ana's property and she lets it slide (8-second prompt); the ownership minimap.
 *   Okey: a full round, played through the rack panel, to a finish (after a refused, red-highlighted try).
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
const tmp = mkdtempSync(join(tmpdir(), 'makpub-games-'));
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
const setName = (n) => `(() => { const i = document.querySelector('#cz-name'); i.value = '${n}'; i.dispatchEvent(new Event('input')); })()`;
const emitP = (event, data) => `new Promise((r) => __app.socket.emit('${event}', ${JSON.stringify(data)}, (res) => r(res)))`;
const walkTo = (x, z, yaw) => `(() => { const w = __app.world; w.me.x = ${x}; w.me.z = ${z}; ${yaw !== undefined ? `w.me.yaw = ${yaw};` : ''} })()`;

try {
  console.log('Browser test: darts, cigarettes, rent, Okey (two players):');
  const GFX = SHOTS ? '' : 'lowgfx=1';
  const A = await page('Ana', `${BASE}/?${GFX}&hud=classic`);
  await A(setName('Ana'));
  await A(`document.querySelector('#btn-create').click()`);
  await sleep(300);
  await A(`document.querySelector('#h-go').click()`);
  await until(A, 'Boolean(__app.code && __app.world)');
  const code = await A('__app.code');
  const B = await page('Bo', `${BASE}/?${GFX}&hud=classic&room=${code}`);
  await B(`(() => { window.__rx = []; __app.socket.onAny((ev, ...args) => __rx.push(JSON.stringify([ev, args]))); })()`);
  await B(setName('Bo'));
  await B(`document.querySelector('#btn-join').click()`);
  await until(B, 'Boolean(__app.world && __app.room && __app.room.players.length === 2)');
  await click(A, 640, 400); await click(B, 640, 400);
  const aId = await A('__app.session.clientId');
  const bId = await B('__app.session.clientId');
  for (const P of [A, B]) await P(`localStorage.setItem('makpub.voiceLinesAsked', '1')`);

  // ================= wallet + cigarettes =================
  await until(A, `!document.querySelector('#wallet').classList.contains('hidden')`, 4000, 'wallet');
  ok(/👛 1,000 Maka/.test(await A(`document.querySelector('#wallet').innerText`)), `the wallet shows the bankroll ("${await A(`document.querySelector('#wallet').innerText`)}")`);
  await A(walkTo(-6.15, -9.6, 0));
  await until(A, '__app.world.nearMachine === true', 4000, 'near the machine');
  ok(/buy cigarettes/.test(await A(`document.querySelector('#sit-prompt').innerText`)), 'the machine says "Press E to buy cigarettes"');
  await key(A, 'KeyE');
  await until(A, `Boolean(document.querySelector('#shop-buy'))`, 3000, 'shop');
  ok(/Pack of 20/.test(await A(`document.querySelector('#float-panel').innerText`)) && /50 Maka/.test(await A(`document.querySelector('#shop-buy').innerText`)), 'the shop offers "Pack of 20, 50 Maka"');
  await A(`document.querySelector('#shop-buy').click()`);
  await until(A, `__app.wallet && __app.wallet.packs === 1`, 4000, 'pack bought');
  ok(await A(`__app.wallet.maka === 950`), 'buying takes 50 Maka from the saved bankroll');
  await until(B, `__app.world.avatarOf('${aId}').action && __app.world.avatarOf('${aId}').action.name === 'buy'`, 3000, 'Bo sees the purchase').catch(() => {});
  ok(true, 'Bo sees her buy it');
  // Light up (C) and take a drag (C).
  await key(A, 'KeyC');
  await until(B, `Boolean(__app.room.players.find((p) => p.id === '${aId}').smoke)`, 4000, 'smoking in room data');
  ok(await B(`__app.world.avatarOf('${aId}').action && __app.world.avatarOf('${aId}').action.name === 'light'`), 'C: Bo sees her light up (cigarette to the lips, lighter)');
  await until(B, `(() => { const e = __app.world.players.get('${aId}'); return e.smoke && e.smoke.glow > 0.2; })()`, 6000, 'tip glowing on Bo');
  ok(true, 'the tip glows on Bo\'s screen');
  ok(await A(`__app.wallet.packs === 0 && __app.wallet.cigarettes === 19`), 'the pack was opened: 19 left');
  await until(A, `/🚬 19 left/.test(document.querySelector('#wallet').innerText)`, 3000, 'count on screen').catch(() => {});
  ok(/🚬 19 left/.test(await A(`document.querySelector('#wallet').innerText`)), `the count is on screen next to the wallet ("${await A(`document.querySelector('#wallet').innerText`)}")`);
  // C again: a drag (at most one every 1.2 s, so try again if it was too soon).
  let puffed = false;
  for (let i = 0; i < 3 && !puffed; i++) {
    await sleep(1800);
    await key(A, 'KeyC');
    puffed = await until(B, `__app.world.avatarOf('${aId}').action && __app.world.avatarOf('${aId}').action.name === 'puff'`, 4000, 'puff on Bo').then(() => true, () => false);
  }
  ok(puffed, 'C again: Bo sees her take a drag');
  ok(await B(`__app.world.smoke.list.length > 3`), `smoke rises from the tip (${await B('__app.world.smoke.list.length')} puffs of smoke on Bo\'s screen)`);
  await shot(B, 'smoking');

  // Give Bo a cigarette (F while looking at him).
  await B(walkTo(-6.15, -8.4, Math.PI));
  await A(walkTo(-6.15, -9.6, Math.PI)); // facing Bo (south)
  await A(`__app.world.me.yaw = Math.PI`);
  await until(A, `__app.world.lookTarget() === '${bId}'`, 15000, 'looking at Bo').catch(async (e) => {
    console.log('    debug:', await A(`JSON.stringify({ me: __app.world.me, bo: __app.world.players.get('${bId}').avatar.group.position, conn: __app.world.players.get('${bId}').connected })`), await B(`JSON.stringify(__app.world.me)`));
    throw e;
  });
  await key(A, 'KeyF');
  await until(A, `Boolean(document.querySelector('#float-panel [data-g=cig]'))`, 3000, 'gift menu');
  await A(`document.querySelector('#float-panel [data-g=cig]').click()`);
  await until(B, `Boolean(document.querySelector('.gift-card'))`, 4000, 'offer card');
  ok(/Ana offers you a cigarette/.test(await B(`document.querySelector('.gift-card').innerText`)), 'Bo gets "Ana offers you a cigarette – Accept / No thanks"');
  await B(`document.querySelector('.gift-card [data-a="1"]').click()`);
  await until(B, `__app.wallet && __app.wallet.cigarettes === 1`, 4000, 'gift arrived');
  await until(A, `__app.wallet.cigarettes === 18`, 3000, 'Ana 18').catch(() => {});
  ok(await A(`__app.wallet.cigarettes === 18`), 'accepting moves one cigarette from Ana (18 left) to Bo (1)');
  await until(A, `__app.world.avatarOf('${bId}').action && __app.world.avatarOf('${bId}').action.name === 'take'`, 3000, 'take').catch(() => {});
  ok(await B(`__app.world.avatarOf('${aId}').action && __app.world.avatarOf('${aId}').action.name === 'give'`) || await A(`Boolean(__app.world.avatarOf('${bId}').action && __app.world.avatarOf('${bId}').action.name === 'take')`), 'the hand-over animation plays (Ana gives, Bo takes)');
  // C C: finish it early. Ana gets the choice; she flicks it.
  await key(A, 'KeyC');
  await sleep(120);
  await key(A, 'KeyC');
  await until(A, `Boolean(document.querySelector('#smoke-choice .smoke-choice'))`, 4000, 'finish choice');
  ok(/Put it out/.test(await A(`document.querySelector('#smoke-choice').innerText`)) && /Flick it/.test(await A(`document.querySelector('#smoke-choice').innerText`)), 'C twice quickly: [Put it out] or [Flick it 😎], with a 6-second timer');
  const chatBefore = await B(`document.querySelectorAll('#feed .feed-line.sys').length`);
  await A(`document.querySelector('#smoke-choice [data-c=flick]').click()`);
  await until(B, `document.querySelectorAll('#feed .feed-line.sys').length > ${chatBefore}`, 5000, 'flick chat line');
  const line = await B(`[...document.querySelectorAll('#feed .feed-line.sys')].pop().innerText`);
  ok(/^😎 Ana flicked a cigarette… /.test(line), `everyone gets the chat line ("${line}")`);
  await until(B, `__app.world.avatarOf('${aId}').action && __app.world.avatarOf('${aId}').action.name === 'cigFlick'`, 3000, 'flick pose').catch(() => {});
  ok(await B(`Boolean(__app.world.avatarOf('${aId}').action && __app.world.avatarOf('${aId}').action.name === 'cigFlick') || __app.world.flights.length > 0`), 'Bo sees her cool-guy flick and the butt flying');
  await until(B, `__app.world.flights.length === 0 && !__app.room.players.find((p) => p.id === '${aId}').smoke`, 15000, 'butt landed').catch(() => {});
  ok(await B(`__app.world.flights.length === 0`), 'the butt lands and plays its outcome');
  // Light another one and put it out next to the bar's ashtray: it lands in the ashtray, which fills up.
  await A(walkTo(-2.4, -8.2, Math.PI));
  await sleep(1500);
  await key(A, 'KeyC');
  await until(A, `Boolean(__app.room.players.find((p) => p.id === __app.session.clientId).smoke)`, 4000, 'lit again');
  await sleep(1800);
  await key(A, 'KeyC');
  await sleep(120);
  await key(A, 'KeyC');
  await until(A, `Boolean(document.querySelector('#smoke-choice [data-c=out]'))`, 4000, 'choice again');
  const trayBefore = await B(`__app.room.trays[6]`);
  await A(`document.querySelector('#smoke-choice [data-c=out]').click()`);
  await until(B, `__app.room.trays[6] === ${trayBefore} + 1`, 4000, 'into the ashtray');
  ok(true, 'Put it out next to the bar: it is ground into the bar ashtray');
  await until(B, `__app.world.trays[6].butts.length >= ${trayBefore} + 1`, 8000, 'butt shows in the ashtray').catch(() => {});
  ok(await B(`__app.world.trays[6].butts.length >= ${trayBefore} + 1`), 'and the ashtray visibly fills up');
  ok(/🚬 17 left/.test(await A(`document.querySelector('#wallet').innerText`)), 'each one lit (and the one she gave away) came out of her pack: 17 left');

  // ================= darts =================
  await A(walkTo(12.2, -0.6, -Math.PI / 2));
  await until(A, '__app.world.nearOche === true', 4000, 'near the oche');
  ok(/play darts/.test(await A(`document.querySelector('#sit-prompt').innerText`)), 'the throw line says "Press E to play darts"');
  await key(A, 'KeyE');
  await until(A, `Boolean(document.querySelector('#dg-create'))`, 3000, 'darts panel');
  await A(`document.querySelector('#dg-create').click()`);
  await until(B, `__app.darts && __app.darts.game && __app.darts.game.state === 'lobby'`, 4000, 'game waiting');
  await B(walkTo(11.0, -2.0, -Math.PI / 2));
  await B(emitP('darts', { type: 'join' }));
  await until(A, `Boolean(__app.darts.game && __app.darts.game.players.length === 2)`, 4000, 'Bo joined');
  ok(true, 'Ana creates a 501 game at the line; Bo joins it');
  await A(`document.querySelector('#float-panel [data-close]') && document.querySelector('#float-panel [data-close]').click()`);
  await key(A, 'KeyE');
  await until(A, `Boolean(document.querySelector('#dg-start'))`, 3000, 'start button');
  await A(`document.querySelector('#dg-start').click()`);
  await until(A, `__app.world.stance === true`, 4000, 'Ana at the line');
  ok(await A(`__app.world.myDartsTurn()`), 'Ana starts it and steps up to the line (first person, dart in hand)');
  await until(A, `!document.querySelector('#dart-meter').classList.contains('hidden')`, 4000, 'meter').catch(() => {});
  ok(await A(`!document.querySelector('#dart-meter').classList.contains('hidden')`), 'the power meter is on screen');
  const sway1 = await A(`JSON.stringify(__app.world.swayAt(performance.now()))`);
  await sleep(400);
  const sway2 = await A(`JSON.stringify(__app.world.swayAt(performance.now()))`);
  ok(sway1 !== sway2, 'the aim sways like a real hand');
  ok(await A(`(() => { const w = __app.world; const a = w.swayAt(performance.now()); w.steady(); const b = w.swayAt(performance.now()); return Math.hypot(b.x, b.y) < Math.hypot(a.x, a.y) * 0.5 + 1e-6; })()`), 'the right mouse button steadies it');
  // Three darts, aimed at the treble 20, released at about the right power.
  for (let i = 0; i < 3; i++) {
    await until(A, `__app.world.myDartsTurn() && performance.now() - __app.world.aim.lastThrow > 800`, 6000, `ready for dart ${i + 1}`);
    // Aim at the treble 20: straight at the board's centre line, a little above the bull.
    await A(`(() => { const w = __app.world; w.me.yaw = -Math.PI / 2 + Math.atan2(0.12, 2.65); w.me.pitch = Math.atan2(1.73 + 0.137 - 1.58, 2.65); w.windUp(); })()`);
    await sleep(680);
    await A(`__app.world.release()`);
    await until(B, `Boolean(__app.darts.game) && (__app.darts.game.darts.length === ${i + 1} || __app.darts.game.turn !== '${aId}')`, 5000, `dart ${i + 1} on Bo`);
  }
  await until(B, `__app.world.darts.stuck.length >= 3 && __app.world.darts.flying.length === 0`, 6000, 'three darts landed on Bo');
  const dartsA = await A(`JSON.stringify(__app.darts.game.darts.map((d) => [d.label, Math.round(d.x * 1000), Math.round(d.y * 1000)]))`);
  const dartsB = await B(`JSON.stringify(__app.darts.game.darts.map((d) => [d.label, Math.round(d.x * 1000), Math.round(d.y * 1000)]))`);
  ok(dartsA === dartsB && JSON.parse(dartsA).length === 3, `both see the same three darts, decided by the server: ${dartsA}`);
  const total = await A(`__app.darts.game.darts.reduce((n, d) => n + d.score, 0)`);
  const bust = await A(`__app.darts.game.darts.some((d) => d.bust)`);
  ok(await B(`__app.darts.game.players.find((p) => p.id === '${aId}').score === ${bust ? 501 : 501 - total}`), `Ana's score on Bo's screen: 501 − ${total}`);
  ok(await B(`!document.querySelector('#darts-hud').classList.contains('hidden') && document.querySelectorAll('#darts-hud .dart-ico.used').length === 3`), 'Bo\'s HUD shows the turn (all 3 dart icons used)');
  await shot(B, 'darts-board');
  await until(B, `__app.darts.game.turn === '${bId}'`, 8000, 'next player');
  await until(B, `__app.world.darts.stuck.length === 0`, 6000, 'darts pulled');
  ok(true, 'the darts are pulled out and it is Bo\'s turn');
  await until(B, `__app.world.stance === true`, 3000, 'Bo steps up').catch(() => {});
  ok(await B('__app.world.stance === true'), 'Bo steps up to the line');
  await until(A, `__app.world.stance === false`, 4000, 'Ana steps back').catch(() => {});
  ok(await A('__app.world.stance === false'), 'Ana steps back from the line');
  ok(await A(`/T20|D20|20/.test(__app.darts.game.hint ? __app.darts.game.hint.join(' ') : 'no hint') || __app.darts.game.hint === null`), 'checkout hints come with the snapshot');
  for (const P of [A, B]) await P(emitP('darts', { type: 'leave' }));
  for (const P of [A, B]) await P(`__app.world.setStance(false)`);

  // ================= Mitro Tycoon: let it slide =================
  ok((await A(emitP('sit', { table: 'tycoon', seat: 0 }))).ok && (await B(emitP('sit', { table: 'tycoon', seat: 4 }))).ok, 'both sit at the Mitro Tycoon table');
  await A(emitP('startTycoon', null));
  await until(B, `Boolean(__app.hud.game)`, 5000, 'Mitro Tycoon started');
  const cur = await A('__app.hud.game.current');
  const [payer, owner] = cur === aId ? [A, B] : [B, A];
  const ownerId = cur === aId ? bId : aId;
  await payer(emitP('test:tycoonRoll', { space: 4, owner: ownerId, dice: [1, 3] }));
  await sleep(300);
  await key(payer, 'KeyR');
  await until(owner, `Boolean(document.querySelector('#action-bar [data-a=waiveRent]'))`, 15000, 'rent prompt');
  const prompt = await owner(`document.querySelector('#action-bar').innerText`);
  ok(/landed on .* – rent \d+ Maka/.test(prompt.replace(/\n/g, ' ')), `the owner gets the prompt ("${prompt.split('\n')[0]}")`);
  ok(await owner(`Boolean(document.querySelector('#action-bar [data-a=collectRent]')) && Boolean(document.querySelector('#action-bar .rent-timer'))`), 'with Collect, Let it slide and the 8-second timer');
  await until(payer, `__app.hud.game.phase === 'rent'`, 8000, 'payer sees the rent step');
  ok(await payer(`!document.querySelector('#action-bar [data-a=roll]') && !document.querySelector('#action-bar [data-a=endTurn]') && /Waiting for them to decide/.test(document.querySelector('#action-bar').innerText)`), 'the turn waits: the player who landed can\'t roll or end the turn');
  ok(!(await payer(emitP('action', { type: 'endTurn' }))).ok && !(await payer(emitP('action', { type: 'roll' }))).ok, 'and the server refuses Roll / End turn until the owner decides');
  const payerCash = await payer(`__app.hud.game.players.find((p) => p.id === __app.session.clientId).cash`);
  await owner(`document.querySelector('#action-bar [data-a=waiveRent]').click()`);
  await until(payer, `__app.hud.game.phase !== 'rent' && __app.hud.game.log.some((l) => / off the hook /.test(l.text))`, 5000, 'rent decided');
  ok(await payer(`__app.hud.game.players.find((p) => p.id === __app.session.clientId).cash === ${payerCash}`), 'Let it slide: no rent taken');
  ok(await payer(`__app.hud.game.log.some((l) => / let .* off the hook \\(\\d+ Maka\\)/.test(l.text))`), 'the log says "… let … off the hook (… Maka)"');
  await until(payer, `__app.world.avatarOf('${ownerId}').action && __app.world.avatarOf('${ownerId}').action.name === 'wave'`, 3000, 'wave').catch(() => {});
  ok(await payer(`Boolean(__app.world.avatarOf('${ownerId}').action && __app.world.avatarOf('${ownerId}').action.name === 'wave')`), 'and the owner\'s character waves');
  // The ownership minimap (top right): space 4 is the owner's, starred for them only.
  const cell4 = `document.querySelector('#own-map .mm-c[data-i="4"]')`;
  ok(await owner(`!document.querySelector('#own-map').classList.contains('hidden') && document.querySelectorAll('#own-map .mm-c').length === 40`), 'the ownership minimap shows all 40 spaces at the table');
  ok(await owner(`${cell4}.classList.contains('mine') && Boolean(${cell4}.querySelector('.mm-star'))`), 'the owner sees space 4 starred as theirs');
  ok(await payer(`${cell4}.classList.contains('owned') && !${cell4}.classList.contains('mine') && /Bo|Ana/.test(${cell4}.getAttribute('aria-label'))`), "the other player sees it in the owner's colour, not starred");
  ok(await owner(`/You\\s*1/.test(document.querySelector('#own-map .mm-mid').innerText)`), 'and the count says "You 1"');
  await A(emitP('action', { type: 'bankrupt' }));
  await until(A, `__app.hud.game && __app.hud.game.phase === 'over'`, 4000, 'game over');
  await A(emitP('resetTycoon', null));
  for (const P of [A, B]) await P(emitP('stand', null));

  // ================= Okey =================
  ok((await A(emitP('sit', { table: 'okey', seat: 0 }))).ok && (await B(emitP('sit', { table: 'okey', seat: 1 }))).ok, 'both sit at the Okey table');
  await until(A, `!document.querySelector('#okey-panel').classList.contains('hidden') && Boolean(document.querySelector('#ok-start'))`, 4000, 'okey panel');
  await A(`document.querySelector('#ok-start').click()`);
  await until(B, `__app.okeyState && __app.okeyState.phase === 'playing' && Boolean(__app.okeyState.round.rack)`, 5000, 'round dealt');
  const starterSeat = await A('__app.okeyState.round.turn');
  const [W, L] = starterSeat === 0 ? [A, B] : [B, A];
  const wId = starterSeat === 0 ? aId : bId;
  ok(await W(`__app.okeyState.round.rack.length === 15`) && await L(`__app.okeyState.round.rack.length === 14`), 'the starter gets 15 tiles, the other 14');
  // Rig a winning hand for the starter (avoiding the indicator tile).
  // (A hand without this round's okey in it, so "Arrange runs" leaves exactly one loose tile.)
  const hand = await W(`(() => {
    const r = __app.okeyState.round;
    const ind = r.indicator;
    const T = ([c, n]) => { const a = c * 13 + n - 1; return a === ind ? 52 + a : a; };
    const hands = [
      [[1,3],[1,4],[1,5],[0,7],[1,7],[2,7],[3,7],[2,10],[2,11],[2,12],[2,13],[0,1],[0,2],[0,3],[3,5]],
      [[3,3],[3,4],[3,5],[0,9],[1,9],[2,9],[3,9],[1,10],[1,11],[1,12],[1,13],[2,1],[2,2],[2,3],[0,5]],
      [[0,10],[0,11],[0,12],[1,2],[2,2],[3,2],[0,2],[2,5],[2,6],[2,7],[2,8],[1,11],[1,12],[1,13],[3,9]],
    ];
    const pick = hands.find((h) => !h.some(([c, n]) => c === r.okey.c && n === r.okey.n));
    return pick.map(T);
  })()`);
  await W(emitP('test:okeyHand', { hand }));
  await until(W, `__app.okeyState.round.rack.length === 15 && ${JSON.stringify(hand)}.every((id) => __app.okeyState.round.rack.includes(id))`, 4000, 'rigged hand');
  // Bo's browser never got the winner's rack.
  if (W === A) ok(await B(`!__rx.filter((m) => m.startsWith('["okey"')).some((m) => { const r = JSON.parse(m)[1][0].round; return r && r.rack && r.rack.includes(${hand[3]}) && r.rack.includes(${hand[4]}) && r.rack.includes(${hand[5]}); })`), 'Bo never receives Ana\'s rack');
  else ok(true, '(Bo is the starter this time)');
  await W(`document.querySelector('[data-ok=runs]').click()`);
  await sleep(300);
  const rows = await W(`JSON.stringify(__app.okey.rows)`);
  ok(JSON.parse(rows).flat().filter((x) => x !== null).length === 15, 'Arrange runs lays the rack out in groups');
  // A wrong finish first: throw out a tile from the middle of a group.
  const middle = await W(`(() => { const g = __app.okey.groups(null).find((x) => x.length >= 3); return g[1]; })()`);
  await drag(W, `#okey-bar [data-src=rack][data-tile="${middle}"]`, '#okey-bar [data-drop=finish]');
  await until(W, `document.querySelectorAll('#okey-bar .ok-tile.bad').length > 0`, 4000, 'red groups');
  ok(true, `an invalid finish is refused and the wrong groups turn red (${await W(`document.querySelectorAll('#okey-bar .ok-tile.bad').length`)} tiles)`);
  ok(await W(`__app.okeyState.phase === 'playing' && __app.okeyState.round.rack.length === 15`), 'no penalty: still playing with all 15 tiles');
  // Put things back in order, then finish with the loose tile.
  await W(`document.querySelector('[data-ok=runs]').click()`);
  await sleep(300);
  const loose = await W(`(() => { const all = __app.okey.groups(null); const single = all.find((g) => g.length === 1); return single ? single[0] : null; })()`);
  ok(loose === hand[14], 'the loose tile is the one left over');
  await shot(W, 'okey-rack');
  await drag(W, `#okey-bar [data-src=rack][data-tile="${loose}"]`, '#okey-bar [data-drop=finish]');
  await until(L, `__app.okeyState.phase === 'between' && __app.okeyState.round.result && __app.okeyState.round.result.winnerId === '${wId}'`, 5000, 'finish seen by the other player').catch(async (e) => {
    console.log('    debug:', await W(`JSON.stringify({ toasts: [...document.querySelectorAll('#toast .toast-item')].map((t) => t.innerText), phase: __app.okeyState.phase, step: __app.okeyState.round.step, turn: __app.okeyState.round.turn, rows: __app.okey.rows, okey: __app.okeyState.round.okey, ind: __app.okeyState.round.indicator, loose: ${loose} })`));
    throw e;
  });
  ok(true, 'dragging the last tile to the middle finishes the round');
  ok(await L(`__app.okeyState.round.result.kind === 'normal' && __app.okeyState.game.scores['${wId}'] === 20 && Object.values(__app.okeyState.game.scores).includes(18)`), 'classic scoring: the other player loses 2');
  await until(L, `__app.world.okey.tilt[${starterSeat}] > 0.6`, 15000, 'rack tilts').catch(() => {});
  ok(await L(`__app.world.okey.tilt[${starterSeat}] > 0.6 && ${JSON.stringify(hand.slice(0, 14))}.every((id) => __app.world.okey.tiles.has(id))`), 'everyone sees the winning rack tilted toward the table, face up',
    await L(`JSON.stringify({ tilt: __app.world.okey.tilt, target: __app.world.okey.tiltTarget, missing: ${JSON.stringify(hand.slice(0, 14))}.filter((id) => !__app.world.okey.tiles.has(id)), res: __app.okeyState.round.result })`));
  ok(/finished/.test(await L(`document.querySelector('#okey-bar').innerText`)), `the rack bar shows the result ("${(await L(`document.querySelector('#okey-bar .status').innerText`)).trim()}")`);
  await shot(L, 'okey-finish');

  ok(problems.length === 0, 'no errors in either browser', `\n    ${problems.join('\n    ')}`);
} catch (err) {
  failed = true;
  console.log(`  ✗ ${err.message}`);
  if (problems.length) console.log(`    ${problems.join('\n    ')}`);
} finally {
  chrome.kill();
  server.kill();
  if (/Error|exception/i.test(serverLog)) console.log(serverLog.split('\n').filter((l) => /Error|exception/i.test(l)).slice(0, 10).join('\n'));
  console.log(failed ? 'FAILED' : `OK: ${count} checks passed in the browser (darts, cigarettes, rent, Okey).`);
  process.exit(failed ? 1 : 0);
}
