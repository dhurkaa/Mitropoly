/*
 * The whole game with touch only, on emulated phones and an iPad, with a desktop player in the same
 * lobby. Every group is independent (its own server and browser), so they can run side by side:
 *
 *   node test/mobile.mjs menus | walk | tycoon | poker | okey | darts | tablet | blackjack | liars | spy | werewolf | pool | cue | map | life | raid | fun | creator
 *
 * Without a group, all of them run, two at a time. SHOTS=<folder> saves screenshots.
 */
import { powerOf, TOUCH_FULL } from '../public/js/poolStroke.js';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { start, sleep } from './phone.mjs';
import * as play from './clubPlay.mjs';

const GROUPS = ['menus', 'walk', 'tycoon', 'poker', 'okey', 'darts', 'tablet', 'blackjack', 'liars', 'spy', 'werewolf', 'pool', 'cue', 'map', 'life', 'raid', 'fun', 'creator'];
const group = process.argv[2];
if (!group) {
  const left = GROUPS.slice();
  let bad = 0;
  const lane = async () => {
    for (let g = left.shift(); g; g = left.shift()) {
      const p = spawn(process.execPath, [fileURLToPath(import.meta.url), g], { stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
      const code = await new Promise((r) => { p.on('close', r); });
      if (code) bad += 1;
      console.log(out);
    }
  };
  await Promise.all([lane(), lane()]);
  process.exit(bad ? 1 : 0);
}

if (!GROUPS.includes(group)) throw new Error(`no such group: ${group}`);
const PASSWORD = 'mpk test 42';
/** The spaces of Mitro Tycoon that nobody can own: corners, cards and taxes. */
const NOT_SOLD = [0, 3, 8, 9, 10, 15, 20, 25, 30, 32, 35, 37];
if (group === 'creator') process.env.CREATOR_PASSWORD = PASSWORD; // (the server gets it from here)
const T = await start(`Phone test, ${group}`);
const { ok } = T;

/**
 * Looks at everything on the screen: nothing important covered or cut off, buttons at least 44 px,
 * text at least 14 px, and the middle of the picture left free. `free`: points that must show the 3D view.
 */
async function screenCheck(P, what, { needs = [], free = [[0.5, 0.36]], top = null } = {}) {
  await sleep(320); // sheets slide in
  await P.settled();
  const bad = await P(`(() => {
    const out = []; const W = innerWidth, H = innerHeight;
    const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && Number(s.opacity) > 0.05 && el.offsetParent !== undefined && r.right > 0 && r.left < W && r.bottom > 0 && r.top < H; };
    const name = (el) => el.id || el.className || el.tagName;
    const seen = (el) => { const r = el.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; if (x < 0 || y < 0 || x > W || y > H) return null; const t = document.elementFromPoint(x, y); return Boolean(t && (el.contains(t) || t.contains(el))); };
    const root = ${top ? `document.querySelector('${top}')` : 'document.body'};
    root.querySelectorAll('button, select, input:not([type=checkbox]):not([type=color]), .ok-rack .ok-slot').forEach((el) => {
      if (!vis(el) || !seen(el)) return;
      const r = el.getBoundingClientRect();
      const tile = el.classList.contains('ok-slot');
      if (tile ? r.width < 38.5 : (r.width < 43.5 || (r.height < 43.5 && el.type !== 'range'))) out.push('small: ' + name(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    });
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement; if (!n.data.trim() || !el || !vis(el) || !seen(el)) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 13.9 && !el.closest('.ok-tile, .pcard, .flip, .ptag, .m-btn i')) out.push('tiny text: "' + n.data.trim().slice(0, 24) + '" ' + fs + 'px');
    }
    ${JSON.stringify(needs)}.forEach((sel) => {
      const el = document.querySelector(sel);
      if (!el || !vis(el)) { out.push('missing: ' + sel); return; }
      const r = el.getBoundingClientRect();
      const css = getComputedStyle(document.documentElement); void css;
      if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) out.push('cut off: ' + sel);
      if (seen(el) === false) { const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); out.push('covered: ' + sel + ' by ' + name(t)); }
    });
    ${JSON.stringify(free)}.forEach(([x, y]) => { const t = document.elementFromPoint(W * x, H * y); if (t && t.id !== 'scene') out.push('the view is covered at ' + x + ',' + y + ' by ' + name(t)); });
    return [...new Set(out)];
  })()`);
  ok(bad.length === 0, `screen: ${what}`, `\n      ${bad.slice(0, 8).join('\n      ')}`);
}
const id = (P) => P('__app.session.clientId');
const text = (P, sel) => P(`(document.querySelector(${JSON.stringify(sel)}) || { innerText: '' }).innerText.replace(/\\s+/g, ' ').trim()`);
const shown = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); return Boolean(e && e.getBoundingClientRect().width); })()`;
const stand = async (P, x, z, yaw = 0, pitch = 0) => { await P(`(() => { const m = __app.world.me; m.x = ${x}; m.z = ${z}; m.yaw = ${yaw}; m.pitch = ${pitch}; __app.world.stopRoute(); })()`); await P.until(`(() => { const w = __app.world, c = w.camera; return w.ready && Math.hypot(c.position.x - w.me.x, c.position.z - w.me.z) < 0.4 && Math.abs(c.rotation.y - w.me.yaw) % (Math.PI * 2) < 0.05; })()`, 15000, 'the camera to catch up'); await sleep(250); };
/** Tap a point of the 3D room. */
const tapWorld = async (P, vec) => { const p = await P(`(async () => { const T = await import('three'); const p = __app.world.onScreen(${vec.startsWith('(') ? vec : `new T.Vector3(${vec})`}); return p && [p.x, p.y]; })()`); if (!p) throw new Error(`${vec} is not in view`); await P.tap(p); return p; };
/** A menu entry behind ☰. */
const menu = async (P, item) => { await P.tap('#m-menu'); await P.until(shown(`.mm-item[data-m="${item}"]`), 4000); await sleep(260); await P.tap(`.mm-item[data-m="${item}"]`); await sleep(120); };
const say = (P) => P(`[...document.querySelectorAll('.toast-item')].map((x) => x.innerText).join(' | ')`);

/** The cue with real touches: the slider, the cloth behind the cue ball, and ✕. ways: held upright? (a phone is always held sideways) */
async function cue(A, ways) {
  const P = '__app.world.club.tables.pool';
  await A.emit('sit', { table: 'pool', seat: 0 }); await sleep(600);
  await A.emit('club', { table: 'pool', type: 'start', data: { mode: 'practice' } }); await A.until(`${P}.placing()`, 15000, 'practice');
  await A('__app.pool.putDown()'); await A.until(`${P}.myShot() && !${P}.placing() && !__app.pool.above`, 5000); await sleep(1500);
  await A(`(() => { const p = __app.pool; window.__shots = []; p.shoot = (k) => { __shots.push(k); p.t.mine.pull = 0; }; })()`);
  const aim = () => A(`JSON.stringify([${P}.mine.yaw, __app.world.me.pitch])`);
  const frames = () => A('new Promise((r) => { let n = 4; const f = () => (n-- ? requestAnimationFrame(f) : r()); f(); })');
  const meter = () => A(`document.querySelector('.pl-power').innerText.trim()`);
  const go = async ([x, y], [bx, by], d, n, end) => {
    const was = await aim(); const to = (k) => [x + bx * d * k, y + by * d * k];
    await A.touch('touchStart', [[x, y]]); for (let i = 1; i <= n; i++) { await sleep(16); await A.touch('touchMove', [to(i / n)]); }
    await sleep(250); await frames(); const r = { shown: await meter(), held: was === await aim() };
    if (end) await end(to); else await A.touch('touchEnd', []);
    await frames(); r.shots = JSON.parse(await A('JSON.stringify(__shots.splice(0))')); return r;
  };
  const knob = () => A(`(() => { const r = document.querySelector('.pl-slide i').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  /** A point of the cloth behind the cue ball, and the way back on the screen. */
  const behind = (m) => A(`(() => { const t = ${P}; const at = (k) => { const v = t.ballAt(t.mine.x + Math.sin(t.mine.yaw) * k, t.mine.z + Math.cos(t.mine.yaw) * k).project(__app.world.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; }; const a = at(0), b = at(0.3); const d = Math.hypot(b[0] - a[0], b[1] - a[1]); const w = __app.pool.above ? [(b[0] - a[0]) / d, (b[1] - a[1]) / d] : [0, 1]; return [[a[0] + w[0] * ${m}, a[1] + w[1] * ${m}], w]; })()`);
  const good = (r) => r.shots.length === 1 && `${Math.round(r.shots[0] * 100)}%` === r.shown && r.held;
  const seen = [];
  for (const up of ways) {
    await A.turn(up); await sleep(900); const way = up ? 'upright' : 'sideways';
    await screenCheck(A, `Pool: the cue, ${way}`, { needs: ['.pl-slide', '.pl-fine', '.pl-ball'], free: [] });
    const a = await go(await knob(), [0, 1], 75, 3); const b = await go(await knob(), [0, 1], 75, 15);
    ok(good(a) && good(b), `${way}: drag the slider back, lift the finger: one shot at the strength shown (${a.shown}), the aim stands still`, JSON.stringify([a, b]));
    const [at, w] = await behind(30); const c = await go(at, w, 75, 6);
    ok(good(c), `${way}: the same on the table behind the cue ball (${c.shown})`, JSON.stringify([c, at]));
    seen.push(a.shots[0], b.shots[0], c.shots[0]);
    const full = await go(await knob(), [0, 1], 150, 8); ok(full.shots[0] === 1, `${way}: the whole slider is 100%`, JSON.stringify(full));
    const zero = await go(await knob(), [0, 1], 90, 5, async (to) => { await A.touch('touchMove', [to(0)]); await frames(); ok(await meter() === '0%', 'back at the start the meter shows 0%'); await A.touch('touchEnd', []); });
    ok(!zero.shots.length, `${way}: back to 0%: no shot`);
    const x = await go(await knob(), [0, 1], 90, 5, async (to) => { const [cx, cy] = await A.at('.pl-x'); await A.shot(`club-pool-cue-${way}`); await A.touch('touchStart', [[...to(1), 0], [cx, cy, 1]]); await sleep(60); await A.touch('touchEnd', [[...to(1), 0]]); await A.touch('touchEnd', []); });
    ok(!x.shots.length && !(await A(shown('.pl-x'))), `${way}: ✕ with the other thumb: no shot`, JSON.stringify(x));
  }
  ok(seen.every((p) => p === powerOf(75, TOUCH_FULL)), 'the same distance is the same power: slider or table, fast or slow, on this screen and every other', JSON.stringify(seen));
  await A.turn(false); await sleep(700);
  const side = await aim(); await A.drag([A.w * 0.62, A.h * 0.5], [A.w * 0.72, A.h * 0.5]); ok(await aim() !== side && await A('__shots.length === 0'), 'dragging sideways still aims');
  await A('__app.pool.toggleAbove(true)'); await sleep(900);
  const [at, w] = await behind(24); const top = await go(at, w, 75, 6); ok(good(top) && top.shots[0] === seen[0], `from above: back along the cue (${top.shown})`, JSON.stringify([top, at, w]));
}

await T.run(async () => {
  // ======================================================================
  if (group === 'menus') {
    const A = await T.page('Ana', 'android', { upright: true });
    await sleep(600);
    ok(await A(`document.documentElement.classList.contains('mobile') && document.documentElement.classList.contains('phone')`), 'a touch phone gets Mobile mode by itself');
    await screenCheck(A, 'start screen, upright 360×740', { needs: ['#preview', '#cz-name', '#btn-create', '#join-code', '#btn-join'], free: [] });
    ok(await A(`(() => { const r = document.querySelector('.stage-wrap').getBoundingClientRect(); return r.top + r.height / 2 < innerHeight / 2 && r.width > innerWidth * 0.8; })()`), 'the 3D character fills the top half, the tabs are below');
    await A.shot('menus-start');
    for (const k of ['boards', 'profile', 'settings', 'news', 'play']) { await A.tap(`#tab-${k}`); await sleep(500); await screenCheck(A, `start screen, ${k}`, { free: [] }); await A.shot(`menus-tab-${k}`); }
    await A.turn(false); await sleep(600); await screenCheck(A, 'start screen, sideways', { needs: ['#preview', '#cz-name', '#btn-create'], free: [] }); await A.shot('menus-sideways'); await A.turn(true); await sleep(400);
    ok(await A(`(() => { const i = document.querySelector('#join-code'); i.value = 'ab3'; i.dispatchEvent(new Event('input')); return i.autocapitalize === 'characters' && i.value === 'AB3'; })()`), 'the code field asks for capitals');
    await A(`document.querySelector('#join-code').value = ''`);
    await A.tap('#tab-character'); await sleep(200);
    const tabs = await A(`document.querySelectorAll('.cz-tab').length`);
    for (let i = 0; i < Math.min(4, tabs); i++) { await A(`document.querySelectorAll('.cz-tab')[${i}].scrollIntoView({ inline: 'center' })`); await A.tap(`.cz-tab:nth-child(${i + 1})`); await screenCheck(A, `character editor, tab ${i + 1}`, { free: [] }); }
    await A.shot('menus-editor');
    // "Match my colours": a picture of a figure, then a file that isn't a picture.
    const match = (make) => A(`(async () => { const b = await (${make})(); const t = new DataTransfer(); t.items.add(new File([b], 'me.png', { type: 'image/png' })); const i = document.querySelector('#cz-match'); i.files = t.files; i.dispatchEvent(new Event('change')); })()`);
    await A(`document.querySelector('.cz-tab[data-tab=outfit]').click()`);
    await match(`() => new Promise((r) => { const c = document.createElement('canvas'); c.width = 200; c.height = 300; const g = c.getContext('2d'); [['#f0f0f0', 0, 0, 200, 300], ['#3c2414', 80, 20, 40, 16], ['#d9a27a', 80, 36, 40, 26], ['#2e6fb7', 65, 62, 70, 90], ['#3b3f4a', 70, 152, 60, 110], ['#7a3b1c', 66, 262, 68, 18]].forEach(([f, ...b]) => { g.fillStyle = f; g.fillRect(...b); }); c.toBlob(r); })`);
    await A.until(`/Done/.test(document.querySelector('#cz-match-msg').innerText)`, 5000);
    ok(await A(`__app.profile.avatar.top === '#2e6fb7' && __app.profile.avatar.pants === '#3b3f4a'`), 'match my colours dresses the character like the picture');
    await A.shot('menus-colours');
    await match(`async () => new Blob(['hello'])`);
    await A.until(`document.querySelector('#cz-match-msg.error')?.innerText.length > 10`, 5000);
    ok(true, 'a file that can’t be opened gets a visible answer');
    await A.tap('#tab-play'); await sleep(200);
    await A.setName('Ana');
    await A.tap('#btn-create'); await sleep(350);
    await screenCheck(A, 'host a lobby, upright', { needs: ['#h-go'], free: [] });
    await A.shot('menus-host');
    await A.tap('#h-go');
    await A.until('Boolean(__app.code && __app.world && __app.room)', 40000);
    ok(await A(shown('#rotate')), 'entering the room upright asks to turn the phone');
    await A.shot('menus-rotate');
    await A.turn(false);
    ok(!(await A(shown('#rotate'))), 'turned sideways: the message goes away');
    await A.until(`document.querySelector('#tap-start').classList.contains('ready')`, 40000);
    ok(/Tap to start/.test(await text(A, '#tap-start')), '"Tap to start" unlocks sound');
    await A.tap('#tap-start');
    await A.until(`!(${shown('#tap-start')})`, 4000);
    await screenCheck(A, 'the room, sideways', { needs: ['#m-menu', '#m-mic', '#m-jump'], free: [[0.5, 0.5], [0.3, 0.6], [0.7, 0.4]] });
    await A.tap('#m-menu'); await sleep(300);
    await screenCheck(A, '☰ menu', { needs: ['.mm-item[data-m=settings]', '[data-m=invite]'], free: [] });
    await A.shot('menus-sheet');
    // Swipe the sheet down.
    await A.drag([370, 150], [370, 330]); await sleep(150);
    ok(!(await A(shown('.mm-grid'))), 'swiping down closes the sheet');
    for (const [item, sel] of [['settings', '#modal .modal-box, #float-panel'], ['help', '#modal .modal-box'], ['panel-lobby', '#lobby-panel'], ['panel-log', '#chat']]) {
      await menu(A, item); await sleep(300);
      await screenCheck(A, `${item} sheet`, { needs: [sel], free: [] });
      await A.shot(`menus-${item}`);
      if (item === 'settings') {
        ok(/Button size/.test(await text(A, sel)) && /Left-handed/.test(await text(A, sel)) && /Battery saver/.test(await text(A, sel)), 'settings: button size, opacity, left-handed, frame rate, battery saver');
        await A(`(() => { const s = document.querySelector('[data-pref=lefty]'); s.checked = true; s.dispatchEvent(new Event('change', { bubbles: true })); const z = document.querySelector('[data-pref=hudSize]'); z.value = 'large'; z.dispatchEvent(new Event('change', { bubbles: true })); })()`);
        await sleep(100);
        ok(await A(`document.querySelector('#m-menu').getBoundingClientRect().left > innerWidth / 2 && document.querySelector('#m-acts').getBoundingClientRect().left < innerWidth / 2 && document.querySelector('#m-menu').getBoundingClientRect().width > 52`), 'left-handed swaps the sides; Large makes the buttons bigger');
        await A(`(() => { const s = document.querySelector('[data-pref=lefty]'); s.checked = false; s.dispatchEvent(new Event('change', { bubbles: true })); const z = document.querySelector('[data-pref=hudSize]'); z.value = 'normal'; z.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      }
      if (item === 'help') ok(await A(`document.querySelectorAll('.th-grid svg').length >= 6`), 'help has the "Touch controls" page with drawings');
      await A(`__app.hud.closeModal()`); await A.tap([370, 60]); await sleep(120);
    }
    // iPhone: notch, and the install hint with Safari's steps.
    const I = await T.page('Ivo', 'iphone', { upright: true });
    await sleep(500);
    await I.until(shown('#install-hint'), 5000).catch(() => {});
    ok(/Share/.test(await text(I, '#install-hint')) && /Add to Home Screen/.test(await text(I, '#install-hint')), 'iPhone: the "Add to Home Screen" hint explains Safari\'s steps');
    await I.shot('menus-iphone');
    await I.tap('#install-hint [data-i=no]');
    await I(`(() => { const f = document.querySelector('#preview'); void f; })()`);
    await T.join(I, await A('__app.code')).catch(async (e) => { if (!/covered by rot|covered/.test(e.message)) throw e; });
    await I.turn(false); await I.until(`document.querySelector('#tap-start').classList.contains('ready')`, 40000);
    if (await I(shown('#tap-start'))) await I.tap('#tap-start');
    await sleep(400);
    const side = await I(`[document.querySelector('#m-menu').getBoundingClientRect().left, innerWidth - document.querySelector('#m-mic').getBoundingClientRect().right, innerHeight - document.querySelector('#m-jump').getBoundingClientRect().bottom]`);
    ok(side[0] >= 47 && side[1] >= 47 && side[2] >= 21, 'iPhone sideways: buttons stay clear of the notch and the home bar', JSON.stringify(side));
    await I.shot('menus-iphone-room');
    // Offline: the service worker answers with the "No connection" page.
    const swOk = await A(`navigator.serviceWorker.ready.then((r) => Boolean(r.active))`);
    ok(swOk, 'the service worker is installed');
    const cached = await A(`caches.keys().then(async (k) => { const c = await caches.open(k.find((x) => !/fonts/.test(x))); return (await c.keys()).map((r) => new URL(r.url).pathname); })`);
    ok(cached.includes('/js/main.js') && cached.includes('/vendor/three/three.module.min.js') && cached.includes('/offline.html'), `it keeps the app and Three.js (${cached.length} files)`);
  }

  // ======================================================================
  if (group === 'walk') {
    const A = await T.page('Ana', 'android');
    const code = await T.host(A);
    const B = await T.page('Bo', 'desktop');
    await T.join(B, code);
    await A.until('__app.room.players.length === 2');
    const aId = await id(A), bId = await id(B);
    ok(!(await B(`document.documentElement.classList.contains('mobile')`)) && await B(`getComputedStyle(document.querySelector('#m-left')).display === 'none' && (document.body.classList.contains('immersive') || ${shown('#topbar')})`), 'the desktop player keeps the desktop screen');
    await sleep(500); await A.shot('walk-room');
    // Joystick.
    await stand(A, 0, 3, 0);
    const z0 = await A('__app.world.me.z');
    await A.touch('touchStart', [[120, 250]]);
    await A.touch('touchMove', [[120, 215]]); await A.touch('touchMove', [[120, 200]]);
    await sleep(700);
    ok(await A(`document.querySelector('#joystick').classList.contains('on')`), 'the joystick appears under the left thumb');
    await A.shot('walk-joystick');
    const slow = await A('__app.world.me.speed');
    await A.touch('touchMove', [[120, 160]]); await sleep(450);
    const fast = await A('__app.world.me.speed');
    await A.touch('touchEnd', []); await sleep(100);
    ok(await A('__app.world.me.z') < z0 - 0.8, 'pushing it up walks forward', `${z0} → ${await A('__app.world.me.z')}`);
    ok(fast > slow * 1.3, `pushing it further runs (${slow.toFixed(1)} → ${fast.toFixed(1)} m/s)`);
    ok(!(await A(`document.querySelector('#joystick').classList.contains('on')`)), 'it disappears when the thumb lifts');
    await B.until(`Math.abs(__app.world.players.get('${aId}').avatar.group.position.z - (${await A('__app.world.me.z')})) < 0.6`, 5000, 'Bo sees her there');
    ok(true, 'the desktop player sees her walk');
    // Look, jump.
    const yaw = await A('__app.world.me.yaw');
    await A.drag([600, 180], [480, 180]);
    ok(Math.abs(await A('__app.world.me.yaw') - yaw) > 0.3, 'dragging on the right looks around');
    await A.tap('#m-jump');
    ok(await A.until('__app.world.me.y > 0.05', 1500).catch(() => false), 'the jump button jumps');
    // Emote wheel: drag and let go.
    await B(`(() => { window.__emotes = []; const f = __app.world.playEmote.bind(__app.world); __app.world.playEmote = (id, n) => { __emotes.push(id + ':' + n); return f(id, n); }; })()`);
    const e = await A.at('#m-emote');
    await A.touch('touchStart', [[e[0], e[1]]]); await sleep(60);
    const pick = await A(`(() => { const r = document.querySelector('#wheel [data-e=dance]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    await A.touch('touchMove', [[(e[0] + pick[0]) / 2, (e[1] + pick[1]) / 2]]); await A.touch('touchMove', [[...pick]]); await sleep(80);
    await A.shot('walk-wheel');
    ok(/dance/i.test(await text(A, '#wheel .wh-mid')), 'the emote wheel opens and shows the picked emote');
    await A.touch('touchEnd', []);
    ok(await B.until(`window.__emotes && __emotes.includes('${aId}:dance')`, 4000).catch(() => false), 'letting go plays it for everyone');
    // Bar: tap it from 3–4 m away.
    await stand(A, -1, -5.2, 0, -0.15);
    await sleep(300);
    const barAt = await A(`(() => { const z = __app.world.bar.zone; return [(z.minX + z.maxX) / 2, 1.0, z.minZ]; })()`);
    await tapWorld(A, barAt.join(','));
    ok(await A('Boolean(__app.world.route) && __app.world.routeDots.count > 0') || await A(shown('.drink-grid')), 'tapping the bar draws the way there');
    await A.shot('walk-route');
    await A.until(shown('.drink-grid'), 6000, 'drink menu');
    await screenCheck(A, 'drink menu', { free: [] }); await A.shot('walk-drinks');
    await A.tap('.drink-grid button');
    await A.until(shown('#m-drink'), 6000, 'drink button');
    ok(true, 'she walks to the bar, picks a drink, and gets one round button for it');
    await sleep(2200);
    await A.tap('#m-drink');
    ok(await B.until(`(__app.world.avatarOf('${aId}').action || {}).name === 'sip' || /sip|drink/.test((__app.world.avatarOf('${aId}').action || {}).name || '')`, 4000).catch(() => false), 'a tap takes a sip', await B(`JSON.stringify((__app.world.avatarOf('${aId}').action||{}).name)`));
    (await A.hold('#m-drink', 620))(); await sleep(250);
    ok(await A(shown('#m-pop button')), 'a long press shows more');
    await screenCheck(A, 'long-press menu', { needs: ['#m-pop button'], free: [] });
    await A.tap('#m-pop button');
    await A.until(`!(${shown('#m-drink')})`, 5000, 'drink put down'); ok(true, 'and puts the drink away');
    // Cigarettes.
    const mz = await A(`(() => { const z = __app.world.machine.zone; return [(z.minX + z.maxX) / 2, z.maxZ]; })()`);
    await stand(A, mz[0], mz[1] + 1.2, 0, -0.05); await sleep(300);
    await tapWorld(A, `${mz[0]}, 1.1, ${await A('__app.world.machine.zone.minZ')} + 0.4`);
    await A.until(shown('#shop-buy'), 6000, 'the cigarette machine'); await screenCheck(A, 'cigarette machine', { needs: ['#shop-buy'], free: [] }); await A.shot('walk-shop');
    await A.tap('#shop-buy'); await A.until('__app.wallet.packs === 1', 5000); ok(true, 'tapping the cigarette machine walks there; Buy works');
    await A.tap([370, 60]); await menu(A, 'light');
    await A.until(shown('#m-smoke'), 6000, 'cigarette button'); ok(true, 'lighting up shows the round 🚬 button');
    await B(`(() => { window.__plays = []; const av = __app.world.avatarOf('${aId}'); const f = av.play.bind(av); av.play = (n, ...r) => { __plays.push(n); return f(n, ...r); }; })()`); // noted when it starts: a busy computer can look too late for a 2 s animation
    await sleep(3200); await A.tap('#m-smoke');
    ok(await B.until(`__plays.includes('puff')`, 12000).catch(() => false), 'a tap takes a drag', await B('JSON.stringify(__plays)'));
    // Give Bo one: tap him.
    await B(`(() => { const m = __app.world.me; m.x = 0; m.z = 1.2; m.yaw = 0; })()`);
    await stand(A, 0, 3.1, 0, -0.05); await A.until(`Math.abs(__app.world.players.get('${bId}').avatar.group.position.z - 1.2) < 0.15`, 6000, 'Bo in place');
    await tapWorld(A, '0, 1.0, 1.2');
    await A.until(shown('#float-panel [data-g]'), 5000, 'gift popup');
    ok(/cigarette/i.test(await text(A, '#float-panel')), 'tapping a player offers a cigarette, a pack or a light'); await screenCheck(A, 'gift popup', { free: [] }); await A.shot('walk-gift');
    await A.tap('#float-panel [data-g=cig]');
    await B.until(shown('.gift-card'), 5000); await B(`document.querySelector('.gift-card [data-a="1"]').click()`);
    await B.until('__app.wallet.cigarettes === 1', 5000); ok(true, 'Bo accepts it on the desktop');
    // Bo gives one back: the phone buzzes and shows the offer.
    await A(`__buzz.length = 0`); await sleep(2500);
    await B.emit('gift', { to: aId, kind: 'cig' });
    await A.until(shown('.gift-card [data-a="1"]'), 5000, 'offer on the phone'); await screenCheck(A, 'an offer', { needs: ['.gift-card [data-a="1"]', '#m-menu'], free: [] }); await A.shot('walk-offer');
    ok(await A('__buzz.length > 0'), 'receiving an offer buzzes'); await A.tap('.gift-card [data-a="1"]');
    // Finish: flick.
    (await A.hold('#m-smoke', 620))(); await sleep(250); await A.tap('#m-pop button');
    await A.until(shown('#smoke-choice [data-c=flick]'), 5000, 'flick choice'); await screenCheck(A, 'put out or flick', { needs: ['#smoke-choice [data-c=flick]'], free: [] });
    await A.tap('#smoke-choice [data-c=flick]');
    await A.until(`!(${shown('#m-smoke')})`, 12000, 'cigarette gone'); ok(true, 'long-press → finish → flick');
    // Chat.
    await A(`__app.mobile.toggleChat(false)`);
    await B.emit('chat', 'Hello phone!');
    ok(await A.until(shown('#m-chat-btn i'), 4000).catch(() => false), '💬 shows an unread badge');
    await A.tap('#m-chat-btn'); await sleep(150); ok(/Hello phone!/.test(await text(A, '.mc-lines')), 'the last messages show above the input');
    await screenCheck(A, 'chat', { needs: ['#m-chat input', '.mc-chips button', '#m-menu', '#m-mic'], free: [[0.5, 0.65]] }); await A.shot('walk-chat');
    await A.tap('.mc-chips button'); ok(await B.until(`/GG/.test(document.querySelector('#feed').innerText)`, 4000).catch(() => false), 'a quick-chat chip sends it');
    // Overview: swipe down from the top edge.
    await A.drag([400, 6], [400, 160]); await sleep(200);
    ok(await A(shown('#overview .ov-box')), 'swiping down from the top edge shows players and scores'); await screenCheck(A, 'overview', { free: [], top: '#overview' }); await A.shot('walk-overview');
    await A.tap('#overview .x'); await A.until(`!(${shown('#overview .ov-box')})`, 3000);
    await A.until(`!document.querySelector('.toast-item')`, 12000).catch(() => {});
    // Tap a chair from about 3 m away.
    const s = await A(`(() => { const s = __app.world.tables.poker.seats[0]; const c = __app.world.tables.poker.center; const dx = s.x - c.x, dz = s.z - c.z, l = Math.hypot(dx, dz); return [s.x + dx / l * 2.2, s.z + dz / l * 2.2, Math.atan2(dx, dz), s.x, s.z]; })()`);
    if (await A(`__app.world.canStand(${s[0]}, ${s[1]})`)) await stand(A, s[0], s[1], s[2], -0.3); else { await stand(A, 2.6, 2.8, -1.2, -0.25); }
    await sleep(300);
    await tapWorld(A, `${s[3]}, 0.6, ${s[4]}`);
    await A.until(`(__app.world.mySeat() || {}).table === 'poker'`, 8000, 'sitting down');
    ok(true, 'tapping a chair from a few metres away walks there and sits down');
    await menu(A, 'stand'); await A.until('!__app.world.mySeat()', 5000); ok(true, '☰ → Stand up');
    // Background and back: the seat is kept, nothing is lost.
    await A(`(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); })()`); await sleep(500);
    await A(`(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); })()`); await sleep(500);
    ok(await A('__app.socket.connected'), 'back from the background: still connected');
  }

  // ======================================================================
  if (group === 'tycoon') {
    const A = await T.page('Ana', 'android');
    const code = await T.host(A);
    const B = await T.page('Bo', 'desktop');
    await T.join(B, code);
    const aId = await id(A), bId = await id(B);
    await A.emit('sit', { table: 'tycoon', seat: 0 }); await B.emit('sit', { table: 'tycoon', seat: 4 });
    await A.until(`${shown('#action-bar button')}`, 6000, 'the start button'); await screenCheck(A, 'before the game', { needs: ['#action-bar button', '#m-menu', '#m-mic'] }); await A.shot('mono-before');
    await A.tap('#action-bar .btn.primary'); await A.until('Boolean(__app.hud.game)', 6000); ok(true, 'the host starts the game from the pill');
    const act = (a) => `#action-bar [data-a=${a}]`;
    /** Whatever is needed until it's Ana's roll. */
    const bosTurn = async () => {
      for (let i = 0; i < 90 && await A(`__app.hud.game.current !== '${aId}' || __app.hud.game.phase !== 'roll'`); i++) {
        for (const t of ['roll', 'auction', 'pass', 'endTurn']) { await B.emit('action', { type: t }); if (t === 'pass') await A.emit('action', { type: 'pass' }); }
        await sleep(250); // (what you see waits for the dice and the token to land)
      }
    };
    await bosTurn();
    const myRoll = async (space, owner, dice) => { await A.emit('test:tycoonRoll', { space, owner, dice }); await A.until(shown(act('roll')), 9000, 'Roll'); await A.tap(act('roll')); };
    await A.until(shown(act('roll')), 9000); await screenCheck(A, 'your turn', { needs: [act('roll'), '#m-menu', '#m-mic'] }); await A.shot('mono-roll');
    ok(await A(`document.querySelector('${act('roll')}').getBoundingClientRect().height >= 48 && document.querySelector('#action-bar').getBoundingClientRect().top > innerHeight * 0.6`), 'one pill with big buttons at the bottom');
    await A(`__buzz.length = 0`);
    await A.emit('test:tycoonRoll', { space: 1, owner: null, dice: [1, 3] });
    const from = await A(`__app.hud.game.players.find((p) => p.id === '${aId}').position ?? __app.hud.game.players.find((p) => p.id === '${aId}').pos`);
    await A.tap(act('roll'));
    ok(await A.until('__buzz.length > 0', 9000).catch(() => false), 'the phone buzzes when the dice land');
    if (from === 0) {
      await A.until(shown(act('buy')), 15000, 'Buy'); await sleep(400); await screenCheck(A, 'buy or auction', { needs: [act('buy')], free: [] }); await A.shot('mono-buy');
      ok(/Buy.*\d+/.test(await text(A, act('buy'))), `the pill says what it costs ("${await text(A, act('buy'))}")`);
      await A.tap(act('buy')); await A.until(`__app.hud.game.props[4].owner === '${aId}'`, 6000); ok(true, 'Buy works');
    }
    for (const [space, owner] of [[5, aId], [7, aId], [6, bId], [13, bId]]) await A.emit('test:tycoonRoll', { space, owner, dice: [1, 3] }); // (Ana has all of teal)
    await A.until(shown(act('endTurn')), 12000, 'End turn');
    // Hold a space for its card; double-tap for the view from above.
    await A.until('performance.now() > __app.world.autoViewUntil', 12000); await sleep(900);
    await A.touch('touchStart', [[370, 170]]); await sleep(60); await A.touch('touchEnd', []); await sleep(90); await A.touch('touchStart', [[370, 170]]); await sleep(60); await A.touch('touchEnd', []); await sleep(1500);
    ok(await A('__app.world.tableView === true'), 'double-tap: view from above'); await A.shot('mono-above');
    const sp = await A(`(async () => { const T = await import('three'); for (let y = 60; y < innerHeight - 90; y += 12) for (let x = 180; x < innerWidth - 150; x += 12) { const i = __app.world.spaceAt(x, y); if (i >= 0 && __app.hud.space(i).price && document.elementFromPoint(x, y).id === 'scene') return [x, y, i]; } return null; })()`);
    const lift = await A.hold([sp[0], sp[1]], 650); await A.shot('mono-hold');
    ok(await A(shown('#tooltip')) && (await text(A, '#tooltip')).includes(await A(`__app.hud.label(${sp[2]})`)), 'holding a space shows its property card'); await lift(); await sleep(150);
    ok(!(await A(shown('#tooltip'))), 'letting go hides it');
    await A.touch('touchStart', [[370, 170]]); await sleep(60); await A.touch('touchEnd', []); await sleep(90); await A.touch('touchStart', [[370, 170]]); await sleep(60); await A.touch('touchEnd', []); await sleep(1300);
    ok(await A('__app.world.tableView === false'), 'double-tap again goes back');
    const fov = await A('__app.world.camera.fov');
    await A.touch('touchStart', [[330, 170, 0], [410, 170, 1]]); for (let i = 1; i <= 5; i++) await A.touch('touchMove', [[330 - i * 12, 170, 0], [410 + i * 12, 170, 1]]); await A.touch('touchEnd', []);
    ok(await A('__app.world.camera.fov') < fov * 0.75, 'pinching zooms in'); await A('__app.world.zoom(0.3); __app.world.zoom(1.14)');
    // Properties: build.
    await A.tap(act('manage')); await A.until(shown('.m-row'), 5000); await screenCheck(A, 'your properties', { needs: ['.m-row', act('endTurn')], free: [[0.5, 0.25]] }); await A.shot('mono-manage');
    ok(await A(`document.querySelector('#modal .modal-box').getBoundingClientRect().height <= innerHeight * 0.51`), 'the sheet takes at most half the screen');
    await A.tap('.m-row [data-m=build]:not([disabled]), .m-row button:not([disabled])'); ok(await A.until(`[4, 5, 7].reduce((n, i) => n + __app.hud.game.props[i].houses, 0) === 1`, 5000).catch(() => false), 'building a house from the card');
    await A(`__app.hud.closeModal()`); await sleep(300);
    // Trade: cards and the number pad.
    await A.tap(act('trade')); await A.until(shown('.t-grid, .t-pick, #modal .btn'), 5000); await sleep(300);
    if (!(await A(shown('.t-grid')))) { await A.shot('mono-trade0'); await A.tap('#modal .modal-box .btn'); await A.until(shown('.t-grid'), 5000); }
    await screenCheck(A, 'trade', { free: [] }); await A.shot('mono-trade');
    const props = await A(`[...document.querySelectorAll('.t-prop')].map((e, i) => { e.dataset.n = i; return e.innerText.trim(); })`);
    await A.tap(`.t-prop[data-n="${props.length - 1}"]`); ok(await A(`document.querySelector('.t-prop[data-n="${props.length - 1}"] input').checked`), 'tapping a property card adds it to the trade');
    await A.tap('.t-col .field input'); await A.until(shown('#keypad'), 4000, 'number pad'); await screenCheck(A, 'cash number pad', { needs: ['#keypad [data-k=ok]'], free: [], top: '#keypad' }); await A.shot('mono-cash');
    for (const d of ['1', '2', '0']) await A.tap(`#keypad [data-d="${d}"]`); await A.tap('#keypad [data-k=ok]'); await sleep(150);
    ok(await A(`document.querySelector('.t-col .field input').value === '120'`), 'cash is typed on the number pad', await A(`document.querySelector('.t-col .field input').value`));
    await A.tap('#modal .modal-btns .btn.primary'); await B.until(shown('#trade-offers button'), 6000, 'offer on the desktop'); ok(true, 'the desktop player gets the offer');
    await B(`[...document.querySelectorAll('#trade-offers button')].find((b) => /accept/i.test(b.innerText)).click()`); ok(await A.until(`__app.hud.game.props[13].owner === '${aId}' || __app.hud.game.props[6].owner === '${aId}'`, 6000).catch(() => false), 'and accepts it');
    // Bo offers one: the phone shows it at the top.
    await B.emit('action', { type: 'proposeTrade', data: { to: aId, offer: { cash: 10, props: [], cards: 0 }, request: { cash: 5, props: [], cards: 0 } } }); await sleep(500);
    if (await A(shown('#trade-offers button'))) { await screenCheck(A, 'a trade offer', { needs: ['#trade-offers button', act('endTurn')], free: [] }); await A.shot('mono-offer'); }
    else ok(false, 'the trade offer shows on the phone');
    await A(`[...document.querySelectorAll('#trade-offers button')].forEach((b) => /reject|decline/i.test(b.innerText) && b.click())`);
    // Auction with Bo, on the phone.
    await A.tap(act('endTurn')); await sleep(300);
    const bp = await A(`(() => { const p = __app.hud.game.players.find((p) => p.id === '${bId}'); return p.position ?? p.pos; })()`);
    if (await A(`__app.hud.game.current === '${bId}'`)) {
      let target = [[1, 2], [2, 3], [1, 3], [2, 4], [1, 4], [3, 4], [4, 5], [5, 6], [3, 5]].find(([a, b]) => { const i = (bp + a + b) % 40; return !NOT_SOLD.includes(i) && ![4, 5, 6, 7, 13].includes(i); });
      target = target || [1, 2]; await B.emit('test:tycoonRoll', { space: (bp + target[0] + target[1]) % 40, owner: null, dice: target }); await B.emit('action', { type: 'roll' });
      await B.until(`__app.hud.game.phase === 'buy'`, 9000, 'Bo lands on it'); await B.emit('action', { type: 'auction' });
      await A.until(shown('#auction-panel button'), 9000, 'auction'); await sleep(500); await screenCheck(A, 'auction', { needs: ['#auction-panel button', '#auc-pad'], free: [[0.5, 0.3]] }); await A.shot('mono-auction');
      await A.tap('#auc-pad'); await A.until(shown('#keypad'), 3000); for (const d of ['9', '0']) await A.tap(`#keypad [data-d="${d}"]`); await A.shot('mono-auction-pad'); await A.tap('#keypad [data-k=ok]');
      ok(await A.until(`(__app.hud.game.auction || {}).bidder === '${aId}' || JSON.stringify(__app.hud.game.auction || '').includes('"${aId}"')`, 5000).catch(() => false), 'bidding with the number pad');
      await B.emit('action', { type: 'pass' }); await A.until(`__app.hud.game.phase !== 'auction'`, 25000, 'auction over');
      // Rent decision on the phone: Bo lands on Ana's property.
      for (let i = 0; i < 90 && await A(`__app.hud.game.current !== '${bId}' || __app.hud.game.phase !== 'roll'`); i++) {
        await B.emit('action', { type: 'endTurn' });
        for (const t of ['roll', 'auction', 'pass', 'endTurn']) { await A.emit('action', { type: t }); if (t === 'pass') await B.emit('action', { type: 'pass' }); }
        await sleep(250);
      }
      const bq = await A(`(() => { const p = __app.hud.game.players.find((p) => p.id === '${bId}'); return p.position ?? p.pos; })()`); const to = [[1, 2], [2, 3], [1, 3], [2, 4], [3, 4], [1, 5], [4, 5]].find(([a, b]) => !NOT_SOLD.includes((bq + a + b) % 40));
      await B.emit('test:tycoonRoll', { space: (bq + to[0] + to[1]) % 40, owner: aId, dice: to }); await B.emit('action', { type: 'roll' });
      await A.until(shown(act('waiveRent')), 15000, 'rent decision'); await sleep(300); await screenCheck(A, 'rent decision', { needs: [act('collectRent'), act('waiveRent')], free: [] }); await A.shot('mono-rent');
      await A.tap(act('collectRent')); ok(await A.until(`__app.hud.game.phase !== 'rent'`, 5000).catch(() => false), 'collecting rent with one tap');
    }
  }

  // ======================================================================
  if (group === 'poker') {
    const A = await T.page('Ana', 'android');
    const code = await T.host(A);
    const B = await T.page('Bo', 'desktop');
    await T.join(B, code);
    const aId = await id(A);
    await A.emit('sit', { table: 'poker', seat: 0 }); await B.emit('sit', { table: 'poker', seat: 4 });
    const mine = `Boolean(__app.poker.isMyTurn())`;
    const p = (a) => `.p-strip [data-p=${a}]`;
    const bo = `(() => { const s = __app.poker.state, h = s && s.hand, me = s && s.seats.find((x) => x && x.id === __app.session.clientId); return Boolean(h && me && s.phase === 'playing' && h.toActSeat === me.seat); })()`;
    /** Bo checks or calls until it's Ana's turn. */
    const toMe = async () => { for (let i = 0; i < 120 && !(await A(mine)); i++) { if (await B(bo)) { const r = await B.emit('poker', { type: 'check' }); if (!r.ok) await B.emit('poker', { type: 'call' }); } await sleep(200); } await A.until(mine, 3000, 'her turn'); await A.until(shown(p('fold')), 3000); };
    await toMe(); await sleep(700);
    await screenCheck(A, 'your turn at poker', { needs: [p('fold'), p('pad'), '.p-cards', '#m-menu', '#m-mic'] }); await A.shot('poker-turn');
    ok(await A(`(() => { const c = document.querySelector('.p-cards').getBoundingClientRect(); return c.left < innerWidth * 0.2 && c.bottom > innerHeight * 0.8; })()`), 'your cards are bottom left');
    ok(await A(`(() => { const t = document.querySelector('.p-strip .p-timer').getBoundingClientRect(), b = document.querySelector('.p-strip .btn').getBoundingClientRect(); return t.height <= 6 && t.width > 100 && t.bottom <= b.top; })()`), 'the timer is a thin bar on top of the strip');
    const lift = await A.hold('.p-cards', 700); ok(await A('__app.poker.peeking === true') && (await text(A, '.p-cards')).length > 2, `holding the cards peeks ("${await text(A, '.peek-hint')}")`); await sleep(500); await A.shot('poker-peek'); await lift(); await sleep(150); ok(await A('!__app.poker.peeking'), 'letting go hides them');
    // Raise with the pad.
    await A.tap(p('pad')); await A.until(shown('#keypad'), 3000); await screenCheck(A, 'raise pad', { needs: ['#keypad [data-k=ok]', p('fold')], free: [[0.5, 0.2]] }); await A.shot('poker-pad');
    await A.tap('#keypad [data-d="1"]'); ok((await text(A, '.kp-error')).length > 4 && await A(`document.querySelector('#keypad [data-k=ok]').disabled`), `a wrong amount is explained in red ("${await text(A, '.kp-error')}")`); await A.shot('poker-pad-bad');
    await A(`[...document.querySelectorAll('.kp-chips .btn')].find((b) => b.innerText === 'Max').click()`); ok(/all-in/i.test(await text(A, '#keypad [data-k=ok]')), 'at the maximum the button says All-in');
    await A(`[...document.querySelectorAll('.kp-chips .btn')].find((b) => b.innerText === 'Min').click()`); const lo = Number(await text(A, '.kp-text output')); await A.tap('#keypad [data-k=plus]'); ok(Number(await text(A, '.kp-text output')) === lo + 10, '+ adds one big blind');
    await A.tap('#keypad [data-k=ok]'); ok(await B.until(`__app.poker.state.hand && __app.poker.state.hand.currentBet === ${lo + 10}`, 5000).catch(() => false), `she raises to ${lo + 10}, Bo sees it`);
    await toMe(); const checkOrCall = await A(shown(p('check'))) ? 'check' : 'call'; await A.tap(p(checkOrCall)); ok(await A.until(`!(${shown(p('fold'))})`, 4000).catch(() => false), `${checkOrCall} works, and the strip goes away`); await sleep(300);
    await A.shot('poker-wait'); await screenCheck(A, 'waiting for others', { needs: ['.p-cards'], free: [[0.5, 0.4]] });
    // Always face up.
    await A(`import('/js/device.js').then((d) => d.setPref('faceUp', true))`); await toMe(); ok(!/Hold to peek/.test(await text(A, '.p-cards')) && await A(`document.querySelectorAll('.p-cards .pcard.big').length === 2`), '"Always face up" shows them without holding');
    await A.shot('poker-faceup'); await A(`__buzz.length = 0`); await A.tap(p('fold')); await A.until(`__app.poker.state.phase === 'showdown' || __app.poker.state.seats.find((x) => x && x.id === '${aId}').folded || __app.poker.state.phase === 'waiting'`, 5000); ok(true, 'fold works');
    await toMe(); ok(await A('__buzz.length > 0'), 'your turn buzzes');
    // Leave and come back in the middle of a hand: same seat, same cards.
    const cards = await A(`JSON.stringify(__app.poker.state.seats.find((x) => x && x.id === '${aId}').hole)`);
    await A(`void __app.socket.io.engine.close()`); await sleep(300); await A.until(`__app.socket.connected && ${mine}`, 15000, 'reconnected'); ok(await A(`JSON.stringify(__app.poker.state.seats.find((x) => x && x.id === '${aId}').hole)`) === cards && await A(`__app.world.mySeat().table === 'poker'`), 'after a dropped connection: same seat, same cards');
    for (const item of ['panel-poker']) { await menu(A, item); await screenCheck(A, 'poker table sheet', { needs: ['#poker-panel', p('fold')], free: [[0.5, 0.2]] }); await A.shot('poker-sheet'); await A.tap([370, 60]); }
  }

  // ======================================================================
  if (group === 'okey') {
    const A = await T.page('Ana', 'android');
    const code = await T.host(A);
    const B = await T.page('Bo', 'desktop');
    await T.join(B, code);
    await A.emit('sit', { table: 'okey', seat: 0 }); await B.emit('sit', { table: 'okey', seat: 1 });
    await A.until(shown('#okey-bar [data-ok=setup]'), 5000); await screenCheck(A, 'before a round', { needs: ['#okey-bar [data-ok=setup]'] }); await A.shot('okey-before');
    await A.tap('#okey-bar [data-ok=setup]'); await A.until(shown('#ok-start'), 5000, 'setup sheet'); await sleep(250); await A.shot('okey-setup'); await A.tap('#ok-start');
    await A.until(`__app.okeyState && __app.okeyState.phase === 'playing' && Boolean(__app.okeyState.round.rack)`, 6000); await A(`__app.mobile.closePanel()`); await sleep(700);
    const turn = (P) => P(`__app.okey.myTurn() ? __app.okeyState.round.step : ''`);
    /** Bo draws and throws away until it's Ana's turn. */
    const toMe = async () => { for (let i = 0; i < 60 && !(await turn(A)); i++) { const st = await turn(B); if (st === 'draw') await B.emit('okey', { type: 'draw', data: { from: 'pile' } }); else if (st === 'discard') await B.emit('okey', { type: 'discard', data: { tile: await B('__app.okeyState.round.rack[0]') } }); await sleep(200); } };
    await toMe(); await sleep(500);
    await screenCheck(A, 'the rack', { needs: ['.ok-rack .ok-tile', '[data-ok=runs]', '[data-ok=pairs]', '[data-ok=rules]', '[data-ok=scores]', '.ok-zone.pile', '.ok-zone.discard', '.ok-zone.finish', '#m-menu', '#m-mic'], free: [[0.5, 0.3]] }); await A.shot('okey-rack');
    const g = await A(`(() => { const r = document.querySelector('.ok-rack').getBoundingClientRect(), t = document.querySelector('.ok-rack .ok-tile').getBoundingClientRect(); return [r.height / innerHeight, t.width, r.right - r.left]; })()`); ok(g[1] >= 38 && g[0] < 0.36, `tiles are ${g[1].toFixed(0)} px wide; the rack takes ${(g[0] * 100).toFixed(0)}% of the height`);
    const count = () => A('__app.okeyState.round.rack.length');
    const full = (r) => A(`(() => { const c = __app.okey.rows[${r}].findIndex((x) => x !== null); return c; })()`);
    const slot = (r, c) => `.ok-slot[data-row="${r}"][data-col="${c}"]`;
    // Drag: the tile lifts, others slide aside.
    const c0 = await full(0); const idAt = (r, c) => A(`__app.okey.rows[${r}][${c}]`); const t0 = await idAt(0, c0), t2 = await idAt(0, c0 + 2);
    await A.drag(slot(0, c0), slot(0, c0 + 2), { lift: false }); ok(await A(`Boolean(document.querySelector('.ok-tile.lifted')) && [...document.querySelectorAll('.ok-rack .ok-tile')].some((e) => /translate/.test(e.style.transform))`), 'dragging lifts the tile and the others slide aside'); await A.shot('okey-drag'); await A.touch('touchEnd', []); await sleep(200); ok(await idAt(0, c0 + 2) === t0 && await idAt(0, c0 + 1) === t2, 'and it lands where you let go');
    // Tap, tap.
    await A.tap(slot(0, c0 + 2)); ok(await A(`Boolean(document.querySelector('.ok-tile.picked'))`), 'a tap picks a tile up'); await A.shot('okey-picked'); const empty = await A(`__app.okey.rows[1].lastIndexOf(null)`); await A.tap(slot(1, empty)); await sleep(150); ok(await idAt(1, empty) === t0, 'a tap on a gap puts it there');
    for (const k of ['runs', 'pairs']) {
      // Mixed up first: a hand without runs or pairs is laid out the same by both buttons.
      const before = await A('(() => { const O = __app.okey; O.rows = O.rows.map((r) => [...r].reverse()); O.saveRack(); O.render(); return JSON.stringify(O.rows); })()');
      await A.tap(`[data-ok=${k}]`); await sleep(150);
      const after = await A('JSON.stringify(__app.okey.rows)');
      const tiles = (j) => JSON.parse(j).flat().filter((t) => t !== null).sort().join();
      ok(after !== before && tiles(after) === tiles(before), `Arrange ${k} works`);
    }
    // Swipe up to discard.
    if (await turn(A) === 'draw') { await A.tap('.ok-zone.pile .ok-tile'); await A.until(`__app.okeyState.round.step === 'discard'`, 4000); }
    const n0 = await count(); const sc = await full(0); const sPos = await A.at(slot(0, sc)); await A.drag([sPos[0], sPos[1]], [sPos[0] + 6, sPos[1] - 70], { ms: 90, steps: 5 }); ok(await A.until(`__app.okeyState.round.rack.length === ${n0 - 1}`, 5000).catch(() => false), 'swiping a tile up discards it');
    await toMe(); await sleep(300); const left = await A(`Boolean(document.querySelector('.ok-zone.left .ok-tile'))`); await A.tap(left ? '.ok-zone.left .ok-tile' : '.ok-zone.pile .ok-tile'); ok(await A.until(`__app.okeyState.round.step === 'discard' && __app.okeyState.round.rack.length === ${n0}`, 5000).catch(() => false), left ? "tapping the left player's discard takes it" : 'tapping the pile draws');
    const c1 = await full(0); await A.tap(slot(0, c1)); await A.tap('.ok-zone.discard'); ok(await A.until(`__app.okeyState.round.rack.length === ${n0 - 1}`, 5000).catch(() => false), 'tile, then the discard spot: discards');
    await toMe(); await A.tap('.ok-zone.pile .ok-tile'); ok(await A.until(`__app.okeyState.round.step === 'discard' && __app.okey.myTurn()`, 5000).catch(() => false), 'tapping the pile draws');
    // Rules and scores.
    for (const k of ['rules', 'scores']) { await A.tap(`[data-ok=${k}]`); await sleep(250); await screenCheck(A, `Okey ${k}`, { needs: ['#fullsheet .x'], free: [], top: '#fullsheet' }); await A.shot(`okey-${k}`); await A.tap('#fullsheet [data-t="1"]'); await sleep(700); ok(await A(`document.querySelector('.fs-pages').scrollLeft > innerWidth * 0.8`), `${k}: full screen, with swipeable tabs`); await A.tap('#fullsheet .x'); }
    await A.tap('#m-chat-btn'); await sleep(150); ok(/tile/i.test(await text(A, '.mc-chips')), 'quick chat has Okey phrases'); await screenCheck(A, 'chat over the rack', { needs: ['#m-chat input', '.ok-rack .ok-tile'], free: [] }); await A.shot('okey-chat'); await A.tap('#m-chat-btn');
    // Finish with a winning hand.
    const hand = await A(`(() => { const r = __app.okeyState.round, ind = r.indicator; const gone = new Set([ind, ...r.discards.flat()]); const T = ([c, n]) => { const a = c * 13 + n - 1; return gone.has(a) ? 52 + a : a; };
      // Two runs of 4, a run of 3 and a set of 3, plus one loose tile: any that are still free.
      const any = (n) => Math.floor(Math.random() * n);
      const run = (len) => { const c = any(4), a = 1 + any(14 - len); return Array.from({ length: len }, (_, i) => [c, a + i]); };
      for (let k = 0; k < 5000; k++) {
        const n = 1 + any(13);
        const h = [...run(4), ...run(4), ...run(3), [0, n], [1, n], [2, n], [any(4), 1 + any(13)]];
        const ids = h.map(T);
        if (new Set(ids).size === 15 && !h.some(([c, m]) => c === r.okey.c && m === r.okey.n) && !ids.some((x) => gone.has(x))) return ids;
      }
      throw new Error('no free hand'); })()`);
    const loose = hand[14]; const rig = await A.emit('test:okeyHand', { hand }); if (!rig.ok) throw new Error(`rig: ${rig.error}`); await sleep(300); await A.tap('[data-ok=runs]'); await sleep(300);
    const at = await A(`__app.okey.find(${loose})`); await A.drag(slot(at[0], at[1]), '.ok-zone.finish'); await A.until(shown('.ok-win'), 5000, 'the confirm popup'); ok(await A(`document.querySelectorAll('.ok-win > div').length >= 4`), 'dragging the last tile to the middle asks first and shows the winning groups'); await screenCheck(A, 'finish?', { needs: ['#c-yes'], free: [], top: '#modal' }); await A.shot('okey-finish');
    await sleep(500); // (a tap at the very moment the popup opens, right after the drag, makes no click in Chrome)
    await A.tap('#c-yes'); ok(await B.until(`__app.okeyState.round.result && __app.okeyState.round.result.winner !== null`, 6000).catch(() => false), 'and finishes the round', await A(`JSON.stringify([__app.okeyState.round.result, __app.okeyState.round.turn, __app.okeyState.round.phase, (document.querySelector('#toasts, #toast')||{}).innerText, Boolean(document.querySelector('#c-yes'))])`)); await sleep(500); await A.shot('okey-result');
  }

  // ======================================================================
  if (group === 'darts') {
    const A = await T.page('Ana', 'android');
    const code = await T.host(A);
    const B = await T.page('Bo', 'desktop');
    await T.join(B, code);
    const aId = await id(A);
    const D = await A(`import('/js/dartsArea.js').then((m) => { const b = m.boardToWorld(0, 0); return [m.WAIT_SPOT.x, m.WAIT_SPOT.z, b.x, b.y, b.z]; })`);
    await stand(A, D[0] - 1.6, D[4], -Math.PI / 2, -0.02); await sleep(300);
    await tapWorld(A, `${D[2]}, ${D[3]}, ${D[4]}`);
    await A.until(shown('#dg-create'), 7000, 'darts panel'); ok(true, 'tapping the dartboard walks to the line and opens the game'); await screenCheck(A, 'darts setup', { needs: ['#dg-create'], free: [] }); await A.shot('darts-setup');
    await A.tap('#dg-create'); await B.until(`__app.darts && __app.darts.game`, 5000); await B(`(() => { __app.world.me.x = 11; __app.world.me.z = -2; })()`); await sleep(400); await B.emit('darts', { type: 'join' });
    await A.until('__app.darts.game.players.length === 2', 5000); if (!(await A(shown('#dg-start')))) { await A.tap('#m-use'); await A.until(shown('#dg-start'), 5000); } await A.tap('#dg-start'); await A.until('__app.world.stance === true', 6000, 'at the line');
    if (await A(shown('#float-panel'))) await A.tap([370, 60]); await sleep(500);
    await screenCheck(A, 'at the line', { needs: ['#darts-hud', '#m-menu', '#m-mic'], free: [[0.5, 0.5], [0.4, 0.4], [0.6, 0.65]] }); await A.shot('darts-aim');
    ok(/501/.test(await text(A, '#darts-hud')) && await A(`document.querySelector('#darts-hud').getBoundingClientRect().height < 60`), `the score chip: "${await text(A, '#darts-hud')}"`);
    await A.tap('#darts-hud'); await sleep(200); ok(await A(`document.querySelector('#darts-hud').getBoundingClientRect().height > 90`), 'a tap opens the full board'); await A.shot('darts-full'); await A.tap('#darts-hud');
    const yaw = await A('__app.world.me.yaw'); await A.drag([500, 220], [440, 200], { ms: 400 }); ok(await A('__app.world.me.yaw') !== yaw && await A('__app.darts.game.darts.length === 0'), 'dragging the thumb aims, without throwing');
    // Pull down, flick up.
    const thrown = () => A('__app.darts.game.darts.length');
    const flick = async () => { await A(`(() => { __app.world.me.yaw = -Math.PI / 2; __app.world.me.pitch = 0.05; })()`); await sleep(150); let t = Date.now(); await A.touch('touchStart', [[500, 180]], t); for (let i = 1; i <= 6; i++) await A.touch('touchMove', [[500, 180 + i * 14]], t += 16); await sleep(60); const drawn = await A('__app.world.aim.drawn'); await A.shot('darts-pull'); t += 200; for (let i = 0; i <= 6; i++) await A.touch('touchMove', [[500, 264 - i * 24]], t += 16); await A.touch('touchEnd', [], t + 4); await sleep(60); return drawn; };
    const drawn = await flick(); ok(drawn > 0.3, 'pulling down draws the dart back (power arc)', String(drawn)); ok(await B.until(`__app.darts.game.darts.length === 1`, 6000).catch(() => false), `flicking up throws (power ${await A('__app.touch.lastFlick && __app.touch.lastFlick.power.toFixed(2)')}, ${await A('(__app.darts.game.darts[0] || {}).label')})`); await sleep(900); await A.shot('darts-thrown');
    // Easy aim.
    await A(`import('/js/device.js').then((d) => d.setPref('easyAim', true))`); await sleep(400); await A(`(() => { __app.world.me.yaw = -Math.PI / 2; __app.world.me.pitch = 0.05; })()`); await A.touch('touchStart', [[500, 220]]); await sleep(700); ok(await A('__app.world.aim.pull >= 0') && await A(shown('#dart-meter')), 'Easy aim: holding fills the power meter'); await A.shot('darts-easy'); await A.touch('touchEnd', []); ok(await B.until(`__app.darts.game.darts.length === 2 || __app.darts.game.turn !== '${aId}'`, 6000).catch(() => false), 'letting go throws'); void thrown;
    await sleep(900); await A.touch('touchStart', [[500, 220]]); await sleep(600); await A.touch('touchEnd', []); ok(await B.until(`__app.darts.game.turn !== '${aId}'`, 12000).catch(() => false), 'after three darts it is the next player\'s turn'); await A.until('__app.world.stance === false', 6000); ok(await A(shown('#m-jump')), 'and she can walk again');
  }

  // ======================================================================
  if (['blackjack', 'liars', 'spy', 'werewolf', 'pool', 'map', 'life', 'raid', 'fun'].includes(group)) {
    const A = await T.page('Ana', 'android');
    await T.host(A);
    const D = {
      P: A, ok, phone: true,
      press: async (sel) => { await A.tap(sel); },
      peek: async (meanwhile) => { const lift = await A.hold('#club-bar [data-peek]', 150); await meanwhile(); await lift(); await sleep(150); },
      screen: (what, needs) => screenCheck(A, what, { needs, free: [] }),
      // The cue with a thumb: pull the slider down, let go.
      stroke: (power) => A(`(async () => { const s = document.querySelector('.pl-slide'); const r = s.getBoundingClientRect(); const wait = (ms) => new Promise((k) => setTimeout(k, ms)); s.setPointerCapture = () => {}; const ev = (t, y) => s.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 7, pointerType: 'touch', clientX: r.left + r.width / 2, clientY: y }));
        if (!r.width) throw new Error('no slider'); const h = r.height - 58; ev('pointerdown', r.top + 20); for (let i = 1; i <= 8; i++) { ev('pointermove', r.top + 20 + (h * ${power} * i) / 8); await wait(25); } ev('pointerup', r.top + 20 + h * ${power}); })()`),
      shot: (name) => A.shot(`club-${name}`),
    };
    if (group === 'map') await play.map(D, () => menu(A, 'map')); else await play[group](D);
    if (group === 'life') {
      for (const t of ['me', 'ach', 'locker', 'record']) {
        await menu(A, 'profile'); await A.until(`document.querySelector('.pf-tabs')`, 5000, 'the profile'); await A.tap(`[data-pf="${t}"]`); await sleep(200);
        await D.screen(`profile: ${t}`, ['.pf-tabs']); await D.shot(`profile-${t}`);
      }
    }
  }

  // ======================================================================
  if (group === 'cue') { const A = await T.page('Ana', 'android'); await T.host(A); await cue(A, [false]); const B = await T.page('Bo', 'ipad'); await T.host(B); await cue(B, [false, true]); }

  // ======================================================================
  // The creator's password in Settings: by touch on a phone, by keyboard on a computer.
  if (group === 'creator') {
    const A = await T.page('Ana', 'android'); const code = await T.host(A);
    const B = await T.page('Bo', 'desktop'); await T.join(B, code);
    await A.until('__app.wallet && __app.wallet.maka > 0'); await B.until('__app.wallet && __app.wallet.maka > 0');
    const maka = (P) => P('__app.wallet.maka'); const start = await maka(A);
    const type = (P, words) => P.S('Input.insertText', { text: words });
    await menu(A, 'settings'); await A.until(shown('#set-creator input'), 5000, 'the password box');
    await A.tap('#set-creator input'); await type(A, 'wrong one'); await A.tap('#set-creator form .btn'); await A.until(`/Wrong password/.test(document.querySelector('#toast, .toast-item')?.parentElement.innerText || '')`, 5000, 'the refusal');
    ok(await A(`!__app.wallet.refill && document.querySelector('#set-creator input').value === 'wrong one'`), 'a wrong password is refused, and what was typed stays');
    await A(`document.querySelector('#set-creator').scrollIntoView({ block: 'center' })`); await screenCheck(A, 'the password box', { needs: ['#set-creator input', '#set-creator form .btn'], free: [], top: '#set-creator' }); await A.shot('creator-phone-off');
    await A(`document.querySelector('#set-creator input').value = ''`); await A.tap('#set-creator input'); await type(A, PASSWORD); await A.tap('#set-creator form .btn');
    await A.until(shown('#set-creator-off'), 5000, 'unlocked'); ok(await A('__app.room.players.find((p) => p.id === __app.session.clientId).level >= 40'), 'the right one: a Diamond member at once');
    await A(`document.querySelector('#set-creator').scrollIntoView({ block: 'center' })`); await screenCheck(A, 'unlocked', { needs: ['#set-creator-off'], free: [], top: '#set-creator' }); await A.shot('creator-phone-on');
    await A.tap('#float-panel [data-close]'); await menu(A, 'refill'); await A.until(`__app.wallet.maka === ${start + 10000}`, 5000, 'the refill'); ok(true, 'and 👑 Refill in the menu works');
    const no = await B.emit('refill', null); ok(!no.ok && !(await B('__app.wallet.refill')), 'a friend in the lobby still gets nothing');
    await A('location.reload()'); await sleep(1500); await A.until(`typeof __app === 'object' && Boolean(__app.code && __app.room)`, 40000).catch(() => {});
    if (!(await A('Boolean(__app.code)'))) await T.join(A, code); else await T.enter(A);
    await A.until('__app.wallet && __app.wallet.refill === 10000', 10000, 'still the creator'); ok(true, 'after a reload it is still on');
    // What was reported, and saying that nothing is wrong.
    const sent = await B.emit('report', { kind: 'voice', id: await id(A), reason: 'sings too loud' }); ok(sent.ok, 'a friend reports somebody', sent.error);
    ok(!(await B.emit('reports', { op: 'list' })).ok, 'only the creator sees what was reported');
    await menu(A, 'settings'); await A.until(shown('#set-reports'), 5000, 'the button'); await A.tap('#set-reports'); await A.until(shown('.report-row'), 5000, 'the list');
    ok(/sings too loud/.test(await text(A, '#reports-list')), 'the creator reads it'); await screenCheck(A, 'reports', { needs: ['.report-row [data-do=ban]', '.report-row [data-do=clear]'], free: [], top: '#float-panel' }); await A.shot('creator-reports');
    await A.tap('.report-row [data-do=clear]'); ok(await A.until(`/Nobody has reported/.test(document.querySelector('#reports-list').innerText)`, 5000).then(() => true, () => false), '"Nothing wrong" clears it'); await A.tap('#float-panel [data-close]');
    // A computer: typing m, p and k must not open the map, the camera or the microphone. Enter sends it.
    await B(`document.querySelector('#btn-settings').click()`); await B.until(shown('#set-creator input'), 5000); await B(`document.querySelector('#set-creator input').focus()`);
    for (const ch of PASSWORD) await B.S('Input.dispatchKeyEvent', { type: 'keyDown', text: ch, key: ch, code: /[a-z]/.test(ch) ? `Key${ch.toUpperCase()}` : '' }).then(() => B.S('Input.dispatchKeyEvent', { type: 'keyUp', key: ch }));
    ok(await B(`document.querySelector('#set-creator input').value === ${JSON.stringify(PASSWORD)} && __app.float.kind === 'settings'`), 'on a computer the letters go into the box only');
    await B(`document.querySelector('#set-creator').scrollIntoView({ block: 'center' })`); await B.shot('creator-desktop-off');
    await B.S('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' }); await B.until(shown('#set-creator-off'), 5000, 'unlocked with Enter'); ok(true, 'Enter unlocks');
    await B.shot('creator-desktop-on'); await B(`document.querySelector('#set-creator-off').click()`); await B.until(shown('#set-creator input'), 5000); ok(!(await B('__app.wallet.refill')), 'and it can be switched off on this device'); await B.until('__app.room.players.length === 2', 5000);
  }

  // ======================================================================
  if (group === 'tablet') {
    const A = await T.page('Ana', 'ipad');
    ok(await A(`document.documentElement.classList.contains('tablet')`), 'an iPad gets Mobile mode, tablet size');
    await screenCheck(A, 'iPad: start screen', { needs: ['#btn-create', '#join-code'], free: [] }); await A.shot('ipad-menu');
    const code = await T.host(A); const aId = await id(A);
    ok(await A(`document.querySelector('#m-menu').getBoundingClientRect().width > 48`), 'slightly larger buttons'); await sleep(600); await A.shot('ipad-room');
    ok(await A(`__app.world.quality.level !== 'low'`), `graphics start on ${await A('__app.world.quality.level')}`);
    await screenCheck(A, 'iPad: the room', { needs: ['#m-menu', '#m-mic', '#m-jump'], free: [[0.5, 0.5], [0.3, 0.6]] });
    const B = await T.page('Bo', 'desktop'); await T.join(B, code);
    await A.emit('sit', { table: 'poker', seat: 0 }); await B.emit('sit', { table: 'poker', seat: 4 }); await A.until(`Boolean(__app.poker.state && __app.poker.state.hand)`, 15000); for (let i = 0; i < 60 && !(await A(shown('.p-strip [data-p=fold]'))); i++) { const r = await B.emit('poker', { type: 'check' }); if (!r.ok) await B.emit('poker', { type: 'call' }); await sleep(250); }
    await sleep(500); await screenCheck(A, 'iPad: poker', { needs: ['.p-strip [data-p=fold]', '.p-cards'] }); await A.shot('ipad-poker'); await A.tap('.p-strip [data-p=pad]'); await sleep(300); await screenCheck(A, 'iPad: raise pad', { needs: ['#keypad [data-k=ok]', '.p-strip [data-p=fold]'] }); await A.shot('ipad-pad');
    for (const P of [A, B]) await P.emit('stand', null); await sleep(300); await A.emit('sit', { table: 'okey', seat: 0 }); await B.emit('sit', { table: 'okey', seat: 1 }); await A.emit('okey', { type: 'start', data: { mode: 'classic', bet: 25 } }); await A.until(shown('.ok-rack'), 6000); await sleep(600); await screenCheck(A, 'iPad: Okey', { needs: ['.ok-rack .ok-tile', '.ok-zone.pile', '[data-ok=runs]'], free: [[0.5, 0.35]] }); await A.shot('ipad-okey');
    for (const P of [A, B]) await P.emit('stand', null); await sleep(300); await A.emit('sit', { table: 'tycoon', seat: 0 }); await B.emit('sit', { table: 'tycoon', seat: 4 }); await A.emit('startTycoon', null); await A.until('Boolean(__app.hud.game)', 6000); await sleep(900); await screenCheck(A, 'iPad: Mitro Tycoon', { needs: ['#action-bar', '#m-menu'] }); await A.shot('ipad-mono'); void aId;
    await A.turn(true); await sleep(400); ok(!(await A(shown('#rotate'))), 'a tablet may also be held upright'); await A.shot('ipad-upright');
  }
});
