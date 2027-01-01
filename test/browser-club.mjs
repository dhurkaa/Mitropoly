/*
 * The newer tables and the map in a real (headless) browser on a desktop: poker and Blackjack with their dealers,
 * Liar's Table, Spy, Werewolf. Each group has its own server and browser, so they run side by side:
 *
 *   node test/browser-club.mjs poker | blackjack | liars | spy | werewolf | pool | map | life | menu
 *
 * Without a group, all of them run. SHOTS=<folder> saves screenshots, LEVEL=low|medium|high|ultra.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startKit, sleep } from './browserKit.mjs';
import * as play from './clubPlay.mjs';

const GROUPS = ['werewolf', 'poker', 'liars', 'blackjack', 'pool', 'spy', 'map', 'life', 'menu'];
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
  // The cue with the mouse: hold, pull back, push forward.
  stroke: (power) => A(`(async () => { const c = __app.world.canvas; const ev = (t, o) => (t === 'mousedown' ? c : window).dispatchEvent(new MouseEvent(t, { bubbles: true, button: 0, ...o })); const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    __app.pool.lockedOnce = true; c.requestPointerLock = () => {}; ev('mousedown'); for (let i = 0; i < 12; i++) { c.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, movementX: 0, movementY: 20 * ${power} })); await wait(16); }
    for (let i = 0; i < 9; i++) { c.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, movementX: 0, movementY: -34 })); await wait(8); } ev('mouseup'); })()`),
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
  } else if (group === 'map') {
    await play.map(D, () => key('keydown', 'KeyM', 'm'));
    await key('keydown', 'KeyM', 'm'); await kit.until(A, `Boolean(document.querySelector('#mini-on'))`, 4000);
    await A(`(() => { const c = document.querySelector('#mini-on'); c.checked = true; c.onchange(); })()`); await key('keydown', 'KeyM', 'm');
    kit.ok(await kit.until(A, `document.querySelector('#mini-map').getBoundingClientRect().width > 100`, 3000).catch(() => false), 'the small map stays on the screen');
    await sleep(300); await D.shot('mini-map');
    await kit.emit(A, 'sit', { table: 'liars', seat: 0 });
    kit.ok(await kit.until(A, `document.querySelector('#mini-map').getBoundingClientRect().width === 0`, 4000).catch(() => false), 'and steps aside while you sit at a table');
  } else await (group === 'menu' ? comeBack : play[group])(D);
} catch (e) { kit.failed = true; console.log(`  ✗ stopped: ${e.message}`); await D.shot(`fail-${group}`); }
const real = [...new Set(kit.problems)].filter((p) => !/GPU stall|GL Driver Message|fonts\.g|ERR_CONNECTION_REFUSED|Failed to load resource/.test(p));
kit.ok(real.length === 0, 'no errors in the browser', `\n    ${real.slice(0, 5).join('\n    ').slice(0, 1500)}`);
kit.finish(group);
