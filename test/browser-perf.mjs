/*
 * Browser benchmark: 16 players in the room (15 bots: 8 at poker, 4 at Okey, 2 at Monopoly, 1
 * walking), every table populated. From the usual views, on each graphics level:
 *   - draw calls and triangles of a whole frame (shadow and bloom passes included),
 *   - the budget: under 600k triangles everywhere, under 300 draw calls in the typical views
 *     (overview, bar, Okey, darts, lounge) on Medium and Low; the two crowded views (room centre,
 *     standing over the full poker table) are measured and printed, not held to it (see PERFORMANCE.md).
 *   - characters get simpler with distance,
 *   - no GPU resources leak: 8 rounds of 15 players joining and leaving, and graphics levels
 *     switching, leave the geometry and texture counts where they started.
 * Timings from software rendering (SwiftShader) mean nothing and are not checked.
 * Needs Google Chrome. Run: npm run test:browser
 */
import { startKit } from './browserKit.mjs';

const kit = await startKit('perf');
const { ok, until } = kit;
const SETUP = `localStorage.setItem('mitropoly.voiceLinesAsked', '1');
  localStorage.setItem('mitropoly.hud', JSON.stringify({ immersive: true, opacity: 1 }));
  localStorage.setItem('mitropoly.hintsSeen', JSON.stringify(['room', 'okey', 'poker', 'monopoly', 'darts']));`;
const setName = (n) => `(() => { const i = document.querySelector('#cz-name'); i.value = '${n}'; i.dispatchEvent(new Event('input')); })()`;

const BOTS = `(async () => {
  const { randomAvatar } = await import('/js/customizer.js');
  // The same 15 looks every round: character shapes are cached by their measurements (bounded:
  // they're rounded to 0.01), so new random looks would grow that cache, which isn't a leak.
  const looks = window.__looks || (window.__looks = Array.from({ length: 15 }, () => randomAvatar()));
  const fake = []; let k = 0;
  for (const [t, n] of [['poker', 8], ['okey', 4], ['monopoly', 2]]) for (let s = 0; s < n; s++) fake.push({ id: 'bot' + k, name: 'Bot ' + (k + 1), avatar: looks[k++], table: t, seat: s, connected: true });
  fake.push({ id: 'bot' + k, name: 'Walker', avatar: looks[k++], table: null, seat: null, connected: true });
  window.__bots = fake;
  __app.world.setRoomPlayers([...__app.room.players, ...fake]);
  return __app.world.players.size;
})()`;

const MEASURE = (level) => `(async () => {
  const w = __app.world; const r = w.renderer;
  w.quality.setMode(${JSON.stringify(level)});
  const me = w.mine(); me.table = null; me.seat = null; // a free camera
  const spots = { overview: [-13.5, 9.5, 2.2, -0.12], bar: [0, -5.2, 0, 0], okey: [-8.2, 5.2, 0.85, -0.4], darts: [10.5, 2.5, -1.4, 0], lounge: [0, 3.2, Math.PI, -0.1], centre: [0, 0, Math.PI / 2, -0.1], poker: [6.2, 4.4, 0, -0.4] };
  const out = {};
  for (const [name, [x, z, yaw, pitch]] of Object.entries(spots)) {
    Object.assign(w.me, { x, z, yaw, pitch });
    const frame = () => { w.update(1 / 60); r.shadowMap.needsUpdate = r.shadowMap.enabled && w.quality.shadowFrame(); w.quality.frame++; r.info.reset(); if (w.useBloom) w.composer.render(); else r.render(w.scene, w.camera); return [r.info.render.calls, r.info.render.triangles]; };
    for (let i = 0; i < 30; i++) frame();
    let calls = 0, tris = 0, sum = 0;
    for (let i = 0; i < 6; i++) { const [c, t] = frame(); sum += c; calls = Math.max(calls, c); tris = Math.max(tris, t); }
    out[name] = { avg: Math.round(sum / 6), max: calls, tris };
  }
  out.lods = [...w.players.values()].map((e) => e.avatar.lod || 0);
  return out;
})()`;

try {
  console.log('Browser benchmark: 16 players, every table running:');
  const A = await kit.page('Ana', `${kit.BASE}/`, SETUP);
  await A(setName('Ana'));
  await A(`document.querySelector('#btn-create').click()`);
  await new Promise((r) => setTimeout(r, 300));
  await A(`document.querySelector('#h-go').click()`);
  await until(A, 'Boolean(__app.world && __app.code)', 10000, 'lobby');
  await A('__app.world.paused = true'); // the benchmark drives the frames itself
  ok((await A(BOTS)) === 16, '16 players in the room');
  const typical = ['overview', 'bar', 'okey', 'darts', 'lounge'];
  for (const level of ['high', 'medium', 'low']) {
    const m = await A(MEASURE(level));
    const line = Object.entries(m).filter(([k]) => k !== 'lods').map(([k, v]) => `${k} ${v.avg}/${v.max} calls ${Math.round(v.tris / 1000)}k`).join(' · ');
    console.log(`    ${level}: ${line}`);
    ok(Object.entries(m).filter(([k]) => k !== 'lods').every(([, v]) => v.tris < 600000), `${level}: under 600k triangles in every view`);
    if (level !== 'high') ok(typical.every((k) => m[k].avg < 300), `${level}: under 300 draw calls in the typical views`, JSON.stringify(typical.map((k) => [k, m[k].avg])));
    if (level === 'high') ok(m.lods.some((l) => l > 0) && m.lods.some((l) => l === 0), `characters get simpler with distance (levels ${m.lods.join('')})`);
  }
  // Leaks: players joining and leaving, levels switching.
  const before = await A('(() => { const m = __app.world.renderer.info.memory; return [m.geometries, m.textures]; })()');
  for (let round = 0; round < 8; round++) {
    await A(`(() => { const w = __app.world; w.setRoomPlayers(__app.room.players); })()`); // the bots leave
    await A(BOTS);
    await A(`(() => { const w = __app.world; w.quality.setMode(${JSON.stringify(['high', 'low', 'medium'][round % 3])}); for (let i = 0; i < 4; i++) { w.update(1 / 60); w.renderer.render(w.scene, w.camera); } })()`);
  }
  await A(`(() => { const w = __app.world; w.quality.setMode('high'); for (let i = 0; i < 30; i++) { w.update(1 / 60); w.renderer.render(w.scene, w.camera); } })()`);
  const after = await A('(() => { const m = __app.world.renderer.info.memory; return [m.geometries, m.textures]; })()');
  ok(after[0] <= before[0] + 40 && after[1] <= before[1] + 4, `no GPU resources pile up after 8 rounds of 15 players coming and going (geometries ${before[0]} → ${after[0]}, textures ${before[1]} → ${after[1]})`);
  ok(kit.problems.length === 0, 'no errors in the browser', `\n    ${kit.problems.join('\n    ')}`);
} catch (err) {
  kit.failed = true;
  console.log(`  ✗ ${err.message}`);
  if (kit.problems.length) console.log(`    ${kit.problems.join('\n    ')}`);
} finally {
  kit.finish('performance');
}
