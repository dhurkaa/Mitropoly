/*
 * The newer tables and the map in a real (headless) browser on a desktop: poker and Blackjack with their dealers,
 * Liar's Table, Spy, Werewolf. Each group has its own server and browser, so they run side by side:
 *
 *   node test/browser-club.mjs poker | blackjack | liars | spy | werewolf | pool | cue | map | life | raid | fun | menu | themes | sound
 *
 * Without a group, all of them run. SHOTS=<folder> saves screenshots, LEVEL=low|medium|high|ultra.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startKit, sleep } from './browserKit.mjs';
import * as play from './clubPlay.mjs';

const GROUPS = ['werewolf', 'poker', 'liars', 'blackjack', 'pool', 'cue', 'spy', 'map', 'life', 'raid', 'fun', 'menu', 'themes', 'sound'];
const group = process.argv[2];
if (!group) {
  const left = GROUPS.slice();
  let bad = 0;
  const lane = async () => {
    for (let g = left.shift(); g; g = left.shift()) {
      const p = spawn(process.execPath, [fileURLToPath(import.meta.url), g], { stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
      if (await new Promise((r) => { p.on('close', r); })) bad += 1;
      console.log(`${g}:\n${out}`);
    }
  };
  // Software graphics use the processor for every picture: fewer at once.
  await Promise.all(Array.from({ length: process.env.ANGLE ? 3 : 2 }, lane));
  process.exit(bad ? 1 : 0);
}

const kit = await startKit(`club-${group}`);
const A = await kit.page('Ana', `${kit.BASE}/`, `localStorage.setItem('mitropoly.quality', '${process.env.LEVEL || 'low'}'); localStorage.setItem('mitropoly.voiceLinesAsked', '1');`);
const key = (type, code, k) => A(`window.dispatchEvent(new KeyboardEvent('${type}', { code: '${code}', key: '${k}' }))`);
const D = {
  P: A,
  ok: kit.ok,
  phone: false,
  press: (sel) => A(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) throw new Error('not there: ' + ${JSON.stringify(sel)}); if (b.disabled) throw new Error('switched off: ' + ${JSON.stringify(sel)}); b.click(); })()`),
  peek: async (meanwhile) => { await key('keydown', 'Space', ' '); await meanwhile(); await key('keyup', 'Space', ' '); },
  screen: async () => {},
  // The cue with the mouse: hold, drag back, let go.
  stroke: (power) => A(`(async () => { const c = __app.world.canvas; const ev = (t, o) => (t === 'mousedown' ? c : window).dispatchEvent(new MouseEvent(t, { bubbles: true, button: 0, ...o })); const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    __app.pool.lockedOnce = true; c.requestPointerLock = () => {}; ev('mousedown'); for (let i = 0; i < 12; i++) { c.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, movementX: 0, movementY: 20 * ${power} })); await wait(16); } ev('mouseup'); })()`),
  shot: (name) => kit.shot(A, `club-${name}`),
};
/** In the club the menu is gone; after a reload the lobby is offered again. */
async function comeBack() {
  const code = await A('__app.code');
  kit.ok(await A(`document.querySelector('#menu').classList.contains('hidden') && !__app.menu.stage.running`), 'in the club the menu and its picture are gone');
  await kit.until(A, `document.querySelector('#loading').classList.contains('hidden')`, 5000, 'the loading screen to go');
  await A('setTimeout(() => location.reload(), 50)'); await sleep(1500);
  await kit.until(A, `typeof __app === 'object' && Boolean(document.querySelector('#btn-rejoin')?.getBoundingClientRect().width)`, 15000, 'the rejoin card');
  await sleep(600); await D.shot('menu-rejoin');
  await A(`document.querySelector('#btn-rejoin').click()`);
  kit.ok(await kit.until(A, `Boolean(__app.code === '${code}' && __app.world && __app.world.ready)`, 60000).catch(() => false), 'one press and you are back in your lobby');
}
/** The cue in the hand, with Chrome's own mouse events: what shoots, how hard, and what doesn't. */
async function cueTest() {
  const { ok, until, emit } = kit; const T = '__app.world.club.tables.pool';
  const mouse = (type, x, y, o = {}) => kit.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...o }, A.session);
  await emit(A, 'sit', { table: 'pool', seat: 0 }); await until(A, `__app.pool.active() && !document.querySelector('.pl-power.on')`, 8000); await sleep(600);
  ok(await A(`/Drag back to set power, release to shoot/.test(document.querySelector('#first-hint').innerText)`), 'the first time, a card says how');
  await A(`__app.imm.dismissHint()`);
  await emit(A, 'club', { table: 'pool', type: 'start', data: { mode: 'practice' } }); await until(A, `${T}.placing()`, 15000, 'practice');
  await A('__app.pool.putDown()'); await until(A, `${T}.myShot() && !${T}.placing() && !__app.pool.above`, 5000); await sleep(1500);
  // Free mouse (no pointer lock here), and every shot and sound written down instead of played.
  await A(`(() => { const p = __app.pool; p.lockedOnce = true; __app.world.canvas.requestPointerLock = () => {}; window.__shots = []; p.__shoot = p.shoot; p.shoot = (k) => { __shots.push(k); p.t.mine.pull = 0; }; })()`);
  const X = 640, Y = 300;
  const aim = () => A(`JSON.stringify([${T}.mine.yaw, __app.world.me.pitch])`);
  const frames = () => A('new Promise((r) => { let n = 4; const f = () => (n-- ? requestAnimationFrame(f) : r()); f(); })');
  const meter = () => A(`(() => { const b = document.querySelector('.pl-power'); return b.classList.contains('on') ? b.innerText.trim() : 'off'; })()`);
  /** Press, drag `down` px in `n` events (sideways too), then `end`. */
  const drag = async (down, n, end, side = 0) => {
    await mouse('mouseMoved', X, Y, { buttons: 0, button: 'none' }); await sleep(60);
    const before = await aim();
    await mouse('mousePressed', X, Y);
    for (let i = 1; i <= n; i++) await mouse('mouseMoved', X + Math.round((side * i) / n), Y + Math.round((down * i) / n));
    await frames();
    const r = { shown: await meter(), held: before === await aim() };
    await end(X + side, Y + down); await frames();
    r.shots = await A('JSON.stringify(__shots.splice(0))'); r.after = await meter();
    return r;
  };
  const up = (x, y) => mouse('mouseReleased', x, y);
  let once = true; let still = true; let said = []; const at = {};
  for (const [d, n, side] of [[12, 3, 0], [60, 4, 90], [120, 1, 0], [120, 30, -200], [180, 9, 60], [240, 12, 0], [330, 5, 0]]) {
    const r = await drag(d, n, up, side);
    const s = JSON.parse(r.shots);
    once = once && s.length === 1 && `${Math.round(s[0] * 100)}%` === r.shown && r.after === 'off';
    still = still && r.held; said.push(`${d}px ${r.shown}`); (at[d] = at[d] || []).push(s[0]);
  }
  ok(once, `letting go shoots once, at the strength on the meter (${said.join(', ')})`, JSON.stringify(at));
  ok(still, 'the aim and the view stand still while you drag, sideways too');
  ok(at[120][0] === at[120][1] && at[330][0] === 1, 'one big move or thirty small ones: the same power; further than all the way is 100%');
  await kit.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 620, deviceScaleFactor: 2, mobile: false }, A.session); await sleep(500);
  const big = await drag(120, 8, up);
  ok(JSON.parse(big.shots)[0] === at[120][0], 'the same distance on another screen: the same power', `${big.shots} ${at[120]}`);
  await kit.send('Emulation.clearDeviceMetricsOverride', {}, A.session); await sleep(400);
  const none = async (what, r) => ok(r.shots === '[]' && r.after === 'off', what, JSON.stringify(r));
  await none('a click does nothing', await drag(0, 1, up));
  await none('back to 0% and let go: no shot', await drag(150, 5, async (x) => { for (const y of [Y + 80, Y, Y - 20]) await mouse('mouseMoved', x, y); ok(await A(`document.querySelector('.pl-power').innerText.trim()`) === '0%', 'forward again, the meter goes back to 0%'); await up(x, Y); }));
  await none('the right button: no shot', await drag(150, 5, async (x, y) => { await mouse('mousePressed', x, y, { button: 'right', buttons: 3 }); await mouse('mouseReleased', x, y, { button: 'right', buttons: 1 }); await up(x, y); }));
  ok(!(await A('__app.pool.above')), 'and the view stays where it was');
  await none('Esc: no shot', await drag(150, 5, async (x, y) => { await key('keydown', 'Escape', 'Escape'); await up(x, y); }));
  ok(await until(A, `${T}.mine.pull === 0`, 3000).catch(() => false) && await A(`document.querySelector('#esc-menu').classList.contains('hidden')`), 'no menu opens, and the cue is back at the ball');
  await none('Esc while the mouse is captured (the browser keeps the key and only lets the mouse go): no shot', await drag(150, 5, async (x, y) => { await A(`document.dispatchEvent(new Event('pointerlockchange'))`); await up(x, y); }));
  ok(await A(`document.querySelector('#esc-menu').classList.contains('hidden')`), 'and no menu either');
  const keys = await drag(100, 4, async (x, y) => { const a = await aim(); await key('keydown', 'KeyA', 'a'); await sleep(300); await key('keyup', 'KeyA', 'a'); ok(a === await aim(), 'A and D do nothing while you hold'); await up(x, y); });
  ok(JSON.parse(keys.shots).length === 1, 'then it shoots');
  // And a real one: what the server gets, and the cue that comes forward by itself.
  await A(`(() => { const p = __app.pool; p.shoot = p.__shoot; window.__sent = []; const act = p.act; p.act = (t, d, f) => { if (t === 'shoot') __sent.push(d); act(t, d, f); }; })()`);
  await mouse('mouseMoved', X, Y, { buttons: 0, button: 'none' }); await mouse('mousePressed', X, Y); await mouse('mouseMoved', X, Y + 120); await sleep(150); await mouse('mouseReleased', X, Y + 120);
  ok(await until(A, `Boolean(${T}.shot)`, 3000).then(() => true, () => false) && await A(`__sent.length === 1 && __sent[0].power === ${at[120][0]} && ['ax', 'az', 'power', 'side', 'top', 'lift'].join() === Object.keys(__sent[0]).join()`), 'the server gets the same shot as ever', await A('JSON.stringify(__sent)'));
  await until(A, `${T}.myShot()`, 30000, 'the balls to stop');
  const ms = await A(`[0.05, 0.5, 1].map((p) => { ${T}.swing(0, { yaw: 0, power: p, lift: 0, side: 0, top: 0 }, 0, 260, 0.5); const s = ${T}.strokes[0]; delete ${T}.strokes[0]; return s.ms; })`);
  ok(ms[0] > ms[1] && ms[1] > ms[2] && ms[0] <= 260, `the harder the shot, the faster the cue (${ms.map(Math.round).join(', ')} ms)`);
  ok(!(await A(`import('/js/device.js').then((d) => 'poolBar' in d.prefs)`)), 'the old power-bar setting is gone');
}

/** Counts what plays and how loud it is, from before the game starts. */
const EARS = `(() => {
  const live = window.__live = new Map(); const S = AudioScheduledSourceNode.prototype; let id = 0;
  for (const C of [AudioBufferSourceNode.prototype, S]) { if (!Object.prototype.hasOwnProperty.call(C, 'start')) continue; const start = C.start; C.start = function (...a) { const k = ++id; live.set(k, { node: this, /* held, or Chrome may throw it away before it says it ended */ loop: Boolean(this.loop), since: this.context.currentTime }); this.addEventListener('ended', () => live.delete(k)); return start.apply(this, a); }; }
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (to, ...a) { if (to instanceof AudioDestinationNode) { const an = window.__an = this.context.createAnalyser(); an.fftSize = 512; connect.call(this, an); } return connect.call(this, to, ...a); };
  /** ms of listening → { median, loud: share of moments above a whisper, max: most sources at once, first, last: what is still playing in the quietest moment of the first and the last third, old: seconds the oldest one has played } */
  window.__listen = async (ms) => {
    const buf = new Float32Array(512); const rms = [], n = []; let old = 0; const end = performance.now() + ms;
    while (performance.now() < end) {
      __an.getFloatTimeDomainData(buf); let s = 0; for (const v of buf) s += v * v; rms.push(Math.sqrt(s / 512)); n.push(live.size);
      live.forEach((x) => { old = Math.max(old, __an.context.currentTime - x.since); }); await new Promise((r) => setTimeout(r, 40));
    }
    const third = Math.floor(n.length / 3); const least = (a) => Math.min(...a); const sorted = rms.slice().sort((a, b) => a - b);
    return { median: sorted[Math.floor(rms.length / 2)], loud: rms.filter((v) => v > 0.0005).length / rms.length, max: Math.max(...n), first: least(n.slice(0, third)), last: least(n.slice(-third)), old, moments: n.length };
  };
})();`;
/** Standing still in every area: silence between the crackles, and nothing that plays for ever. QUIET: seconds in each (60). */
async function soundTest() {
  const ms = (Number(process.env.QUIET) || 60) * 1000;
  const SPOTS = { main: [0, 1.5], fire: [0, 9], window: [13.2, 7], games: [-24, -8], back: [-24, 5], liars: [-22, 17], entrance: [-9, 20], hall: [0, 17], rest: [0, 22.5], vip: [13, 18.1] };
  const left = Object.entries(SPOTS); const LANES = 6; // the last one is for the rain
  const lane = async (k) => {
    const P = await kit.page(`Ana${k}`, `${kit.BASE}/`, `${EARS} localStorage.setItem('mitropoly.quality', 'potato'); localStorage.setItem('mitropoly.voiceLinesAsked', '1'); localStorage.setItem('mitropoly.menuMusic', '${k ? 'off' : 'on'}');`);
    await P(`(() => { const i = document.querySelector('#cz-name'); i.value = 'Ana'; i.dispatchEvent(new Event('input')); document.querySelector('#btn-create').click(); })()`);
    await kit.until(P, `Boolean(document.querySelector('#h-go'))`, 8000);
    if (!k) { await P(`import('/js/audio.js').then((a) => a.unlock())`); kit.ok(await kit.until(P, '__live.size > 2', 8000).catch(() => false), 'the menu plays its music'); }
    await P(`document.querySelector('#h-go').click()`);
    await kit.until(P, 'Boolean(__app.world && __app.world.ready && __app.ambience)', 90000, 'the room');
    await P(`import('/js/audio.js').then((a) => a.unlock())`); await kit.until(P, 'window.__an && __an.context.state === "running"', 8000, 'the sound');
    await P(`(async () => { const { sky } = await import('/js/sky.js'); window.__sky = sky(); __sky.pretend({ month: 5, day: 3, h: 13 }, 'clear'); __app.socket.off('weather'); })()`);
    await sleep(6000); // the last notes of the menu, and the chair and banners of walking in
    if (!k) kit.ok(await P('[...__live.values()].every((x) => __an.context.currentTime - x.since < 3)'), 'nothing of the menu still plays in the club');
    for (let s = k < LANES - 1 && left.shift(); s; s = left.shift()) {
      const [name, [x, z]] = s;
      await P(`(() => { const w = __app.world; Object.assign(w.me, { x: ${x}, z: ${z} }); w.lastInput = performance.now(); })()`); await sleep(3500);
      const r = await P(`__listen(${ms})`);
      const what = `${name}: ${(20 * Math.log10(r.median || 1e-9)).toFixed(0)} dB in the middle, sounds ${(r.loud * 100).toFixed(0)}% of the time, at most ${r.max} at once`;
      kit.ok(r.moments > ms / 400 && r.median < 0.0002 && r.old < 12, what, JSON.stringify(r));
      kit.ok(r.first === 0 && r.last === 0 && r.max < 90 && (name !== 'fire' || r.loud > 0.01), `${name}: nothing piles up (left over at the start ${r.first}, at the end ${r.last})`, JSON.stringify(r));
    }
    if (k < LANES - 1) return;
    // Rain: on the windows, near them, while it rains. One loop, and it goes away.
    const loops = () => P('[...__live.values()].filter((v) => v.loop && __an.context.currentTime - v.since > 1.5).length');
    const go = (x, z, sky) => P(`(() => { Object.assign(__app.world.me, { x: ${x}, z: ${z} }); __sky.pretend({ month: 5, day: 3, h: 13 }, '${sky}'); })()`);
    await go(13, 18.1, 'rain'); await sleep(4000);
    const wet = await P('__listen(5000)'); const one = await loops();
    kit.ok(one === 1 && wet.median > 0.0005 && wet.median < 0.02, `rain on the VIP Lounge's windows, softly (${(20 * Math.log10(wet.median)).toFixed(0)} dB)`, JSON.stringify([one, wet]));
    for (let i = 0; i < 6; i++) { await go(13, 14.4 + (i % 3) * 3.7, 'rain'); await sleep(700); } await sleep(2500);
    kit.ok(await loops() === 1, 'walking along the windows: still one', String(await loops()));
    await go(-9, 20, 'rain'); await sleep(3500); const far = await P('__listen(3000)');
    kit.ok(await loops() === 0 && far.median < 0.0002, 'away from the windows: silence, and the loop is gone', JSON.stringify(far));
    await go(13.2, 7, 'storm'); await sleep(3500); kit.ok(await loops() === 1, 'a thunderstorm rains too');
    for (const kind of ['cloudy', 'snow', 'fog', 'clear']) { await go(13.2, 7, kind); await sleep(3000); const r = await P('__listen(1500)'); kit.ok(await loops() === 0 && r.median < 0.0002, `${kind}: no sound at the window`, JSON.stringify(r)); }
  };
  await Promise.all(Array.from({ length: LANES }, (_, k) => lane(k)));
}
/** The start screen: tabs, language, music, the code boxes, and coming back to a lobby. */
async function menuTest() {
  const { ok, until } = kit; const text = (s) => A(`document.querySelector('${s}').innerText`);
  ok(await A(`document.querySelectorAll('.mn-tabs [role=tab]').length === 6 && Boolean(document.querySelector('.mn-first'))`), 'six tabs, and three first steps for somebody new');
  await sleep(2500); await D.shot('menu-play');
  for (const [k, look] of [['character', '.cz-tab'], ['boards', '.mn-list li'], ['profile', '.lv-row'], ['settings', '[data-lang]'], ['news', '.mn-news']]) {
    await A(`document.querySelector('#tab-${k}').click()`);
    await until(A, `Boolean(document.querySelector('#pane-${k} ${look}'))`, 6000, `the tab ${k}`);
    ok(await A(`document.querySelectorAll('.mn-pane:not(.hidden)').length === 1 && document.querySelector('#tab-${k}').getAttribute('aria-selected') === 'true'`), `the tab ${k}`);
    await sleep(900); await D.shot(`menu-${k}`);
  }
  await A(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  ok(await A(`document.querySelector('#menu').dataset.tab === 'play'`), 'Esc goes back to Play');
  await A(`document.querySelector('#tab-play').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))`);
  ok(await A(`document.activeElement.id === 'tab-character'`), 'the arrow keys walk through the tabs');
  await A(`document.querySelector('#tab-play').click()`);
  await A(`(() => { const i = document.querySelector('#join-code'); const d = new DataTransfer(); d.setData('text', 'https://example.test/?room=ab3xz'); i.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`);
  ok(await A(`document.querySelector('#join-code').value === 'AB3XZ' && [...document.querySelectorAll('.code-boxes i')].map((i) => i.textContent).join('') === 'AB3XZ'`), 'an invite link pasted in fills the five boxes');
  await A(`document.querySelector('#btn-join').click()`);
  ok(/name/.test(await text('#menu-error')), 'joining without a name asks for one');
  await A(`(() => { const i = document.querySelector('#cz-name'); i.value = 'Ana'; i.dispatchEvent(new Event('input')); document.querySelector('#btn-join').click(); })()`);
  await until(A, `document.querySelector('#menu-error').innerText.length > 5 && !/name/.test(document.querySelector('#menu-error').innerText)`, 6000);
  ok(true, 'a code nobody uses gets an answer');
  await A(`document.querySelector('#mn-music').click()`);
  ok(await A(`localStorage.getItem('mitropoly.menuMusic') === 'off' && document.querySelector('#mn-music').getAttribute('aria-pressed') === 'false'`), 'the music can be switched off');
  await A(`document.querySelector('#tab-settings').click()`); await A(`document.querySelector('[data-access=four]').click()`);
  ok(await A(`document.documentElement.classList.contains('four-suits')`), 'four suit colours');
  await A(`document.querySelector('[data-lang=sq]').click()`); await sleep(1500);
  await until(A, `typeof __app === 'object' && __app.socket.connected && Boolean(document.querySelector('#tab-play'))`, 15000);
  ok(/Luaj/.test(await text('#tab-play')), 'the menu in Albanian', await text('#tab-play')); await D.shot('menu-albanian');
  await A(`document.querySelector('#tab-settings').click()`); await A(`document.querySelector('[data-lang=en]').click()`); await sleep(1500);
  await until(A, `typeof __app === 'object' && __app.socket.connected && Boolean(document.querySelector('#tab-play'))`, 15000); await A(`document.querySelector('#tab-play').click()`);
}
try {
  if (group === 'menu') await menuTest();
  if (group === 'sound') { await soundTest(); end(); }
  await A(`(() => { const i = document.querySelector('#cz-name'); i.value = 'Ana'; i.dispatchEvent(new Event('input')); document.querySelector('#btn-create').click(); })()`);
  await kit.until(A, `Boolean(document.querySelector('#h-go'))`, 5000);
  await A(`document.querySelector('#h-go').click()`);
  await kit.until(A, 'Boolean(__app.code && __app.world && __app.world.ready && __app.room && __app.socket.connected)', 60000, 'the room');
  if (group === 'life') {
    await play.life(D);
    for (const t of ['me', 'ach', 'locker', 'record']) {
      await A('__app.imm.onMenuAction("profile")'); await kit.until(A, `document.querySelector('.pf-tabs')`, 5000, 'the profile');
      await A(`document.querySelector('[data-pf="${t}"]').click()`); await sleep(200); await D.shot(`profile-${t}`);
    }
  } else if (group === 'themes') {
    // Every interior theme: paint and decor change, nothing you can sit on, bump into or look at does.
    const where = () => A(`(() => { const w = __app.world; return JSON.stringify([w.colliders, Object.entries(w.tables).map(([k, t]) => [k, t.seats.map((s) => [s.x, s.z, s.ry])]), w.room.bar.zone, w.room.cigMachine.zone, w.club.spots || null]); })()`);
    const first = await where(); const looks = new Map(); let tex = 0;
    for (const t of ['classic', 'speakeasy', 'neon', 'chalet', 'tavern', 'night', 'casino', 'classic']) {
      const r = await A(`new Promise((r) => __app.socket.emit('houseRules', { theme: '${t}' }, r))`);
      if (!r.ok) throw new Error(r.error);
      await kit.until(A, `__app.world.interior.theme === '${t}'`, 8000, `the theme ${t}`); await sleep(500);
      looks.set(t, await A(`(() => { const c = document.createElement('canvas'); c.width = c.height = 8; const g = c.getContext('2d'); g.drawImage(__app.world.room.shell.wall.map.image, 0, 0, 8, 8); return [...g.getImageData(0, 0, 8, 8).data].join(); })()`));
      const bad = await A(`(async () => { const T = await import('three'); const w = __app.world; const I = w.interior; const decor = [...I.always, ...(I.decor || [])]; decor.forEach((g) => g.updateMatrixWorld(true)); const out = [];
        Object.entries(w.tables).forEach(([k, t]) => t.seats.forEach((s, i) => { const c = t.collider(); const eye = new T.Vector3(s.x, 1.35, s.z); const to = new T.Vector3((c.minX + c.maxX) / 2, 0.85, (c.minZ + c.maxZ) / 2); const ray = new T.Raycaster(eye, to.clone().sub(eye).normalize(), 0.05, eye.distanceTo(to)); ray.camera = w.camera; if (ray.intersectObjects(decor, true).length) out.push(k + ' seat ' + i); })); return out.join(); })()`);
      kit.ok(!bad && (await where()) === first, `${t}: seats, walls and tables stay put, and no decor stands between a seat and its table`, bad);
      if (t === 'classic') { const n = await A('__app.world.renderer.info.memory.textures'); if (tex) kit.ok(n <= tex + 3, `back where it began: textures ${tex} → ${n}`); tex = n; }
    }
    const n = new Set([...looks].map(([t, v]) => (['night', 'casino'].includes(t) ? 'old' : v))).size;
    kit.ok(n === 6, `the walls look different in every theme (${n}; the two older moods share theirs)`);
  } else if (group === 'map') {
    await play.map(D, () => key('keydown', 'KeyM', 'm'));
    await key('keydown', 'KeyM', 'm'); await kit.until(A, `Boolean(document.querySelector('#mini-on'))`, 4000);
    await A(`(() => { const c = document.querySelector('#mini-on'); c.checked = true; c.onchange(); })()`); await key('keydown', 'KeyM', 'm');
    kit.ok(await kit.until(A, `document.querySelector('#mini-map').getBoundingClientRect().width > 100`, 3000).catch(() => false), 'the small map stays on the screen');
    await sleep(300); await D.shot('mini-map');
    await kit.emit(A, 'sit', { table: 'liars', seat: 0 });
    kit.ok(await kit.until(A, `document.querySelector('#mini-map').getBoundingClientRect().width === 0`, 4000).catch(() => false), 'and steps aside while you sit at a table');
  } else if (group === 'cue') await cueTest();
  else await (group === 'menu' ? comeBack : play[group])(D);
} catch (e) { kit.failed = true; console.log(`  ✗ stopped: ${e.message}`); await D.shot(`fail-${group}`); }
end();
function end() {
  const real = [...new Set(kit.problems)].filter((p) => !/GPU stall|GL Driver Message|fonts\.g|ERR_CONNECTION_REFUSED|Failed to load resource/.test(p));
  kit.ok(real.length === 0, 'no errors in the browser', `\n    ${real.slice(0, 5).join('\n    ').slice(0, 1500)}`);
  kit.finish(group);
}
