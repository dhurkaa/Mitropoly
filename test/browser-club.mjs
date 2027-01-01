/*
 * The newer tables and the map in a real (headless) browser on a desktop: poker and Blackjack with their dealers,
 * Liar's Table, Spy, Werewolf. Each group has its own server and browser, so they run side by side:
 *
 *   node test/browser-club.mjs poker | blackjack | liars | spy | werewolf | pool | map
 *
 * Without a group, all of them run. SHOTS=<folder> saves screenshots, LEVEL=low|medium|high|ultra.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startKit, sleep } from './browserKit.mjs';
import * as play from './clubPlay.mjs';

const GROUPS = ['werewolf', 'poker', 'liars', 'blackjack', 'pool', 'spy', 'map', 'life'];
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
try {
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
  } else await play[group](D);
} catch (e) { kit.failed = true; console.log(`  ✗ stopped: ${e.message}`); await D.shot(`fail-${group}`); }
const real = [...new Set(kit.problems)].filter((p) => !/GPU stall|GL Driver Message|fonts\.g|ERR_CONNECTION_REFUSED|Failed to load resource/.test(p));
kit.ok(real.length === 0, 'no errors in the browser', `\n    ${real.slice(0, 5).join('\n    ').slice(0, 1500)}`);
kit.finish(group);
