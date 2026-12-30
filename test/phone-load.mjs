/*
 * A phone in a full room (16 players walking, smoking, emoting): frame time, GPU textures, memory
 * growth, data use, and the thermal guard. About a minute; MINUTES=30 for the long session.
 *
 *   node test/phone-load.mjs        ANGLE=d3d11 uses the real graphics card
 */
import { start, sleep } from './phone.mjs';

const T = await start('Phone with 16 players');
const { ok } = T;
const MINUTES = Number(process.env.MINUTES) || 0.5;
const REAL = Boolean(process.env.ANGLE);

await T.run(async () => {
  const t0 = Date.now();
  const A = await T.page('Ana', 'android', { before: 'window.__drawn = 0;' });
  const code = await T.host(A);
  const ready = Date.now() - t0;
  ok(ready < 10000, `from opening the page to standing in the room: ${(ready / 1000).toFixed(1)} s`);
  // On 4G (about 9 Mbit/s): how much has to come down?
  const kb = await A(`Math.round(performance.getEntriesByType('resource').reduce((n, r) => n + (r.encodedBodySize || 0), 0) / 1024)`);
  ok(kb < 1500, `the whole game downloads ${kb} KB (about ${(kb * 8 / 9000 + 0.8).toFixed(1)} s on 4G)`);
  // 15 more players, all from one helper page.
  const B = await T.page('Bots', 'desktop');
  await B(`(async () => {
    window.__bots = [];
    const rnd = () => Array.from({ length: 24 }, () => 'abcdef0123456789'[Math.floor(Math.random() * 16)]).join('');
    for (let i = 0; i < 15; i++) {
      const s = io({ forceNew: true, transports: ['websocket'] });
      await new Promise((r) => s.on('connect', r));
      const b = { s, a: i * 0.42, r: 2 + (i % 5) * 0.9 };
      b.res = await new Promise((r) => s.emit('join', { code: '${code}', clientId: rnd(), secret: rnd(), name: 'Bot ' + (i + 1), avatar: {} }, r));
      __bots.push(b);
    }
    let k = 0;
    setInterval(() => { k++; __bots.forEach((b, i) => { b.a += 0.03; b.s.emit('move', { x: Math.cos(b.a) * b.r, y: 0, z: 3 + Math.sin(b.a) * b.r * 0.6, ry: -b.a, rx: 0, m: 1 }); if ((k + i * 7) % 90 === 0) b.s.emit('emote', ['wave', 'dance', 'laugh', 'cheer', 'clap'][i % 5]); if (k % 300 === i * 9) b.s.emit('chat', 'message ' + k); }); }, 100);
  })()`);
  await A.until('__app.room.players.length === 16', 20000, 'all 16 players');
  ok(await B('__bots.every((b) => b.res.ok)'), '15 more players join and walk around');
  await A(`(() => { const m = __app.world.me; m.x = 0; m.z = 7.4; m.yaw = 0; m.pitch = -0.05; const f = __app.world.renderFrame.bind(__app.world); __app.world.renderFrame = () => { const a = performance.now(); f(); __cpu.push(performance.now() - a); __drawn++; }; window.__cpu = []; const u = __app.world.update.bind(__app.world); window.__upd = []; __app.world.update = (d) => { const a = performance.now(); u(d); __upd.push(performance.now() - a); }; })()`);
  await A.until('__app.world.quality.checked !== undefined', 15000);
  await sleep(1500);
  const stats = () => A(`(() => {
    const w = __app.world, r = w.renderer, seen = new Set(); let bytes = 0;
    w.scene.traverse((o) => [].concat(o.material || []).forEach((m) => Object.values(m).forEach((t) => { if (!t || !t.isTexture || seen.has(t.source)) return; seen.add(t.source); const i = t.image || {}; bytes += (i.width || 0) * (i.height || 0) * 4 * (t.generateMipmaps ? 1.33 : 1); })));
    let big = 0; seen.forEach((s) => { const i = s.data || {}; big = Math.max(big, i.width || 0, i.height || 0); });
    const every = [...w.players.values()];
    return { textures: r.info.memory.textures, geometries: r.info.memory.geometries, mb: bytes / 1048576, big, calls: r.info.render.calls, tris: r.info.render.triangles, heap: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : 0, detailed: every.filter((e) => e.avatar.detailed !== false).length, shadows: r.shadowMap.enabled, level: w.quality.level, scale: w.quality.scale, dom: document.querySelectorAll('*').length, programs: r.info.programs.length };
  })()`);
  const med = (list) => list.slice().sort((a, b) => a - b)[Math.floor(list.length / 2)] || 0;
  const measure = async (ms) => { await A('__drawn = 0; __cpu.length = 0; __upd.length = 0'); const t = Date.now(); await sleep(ms); const n = await A('__drawn'); return { fps: n / ((Date.now() - t) / 1000), draw: med(await A('__cpu')), update: med(await A('__upd')) }; };
  const m = await measure(6000);
  const s0 = await stats();
  console.log(`    ${s0.level}, ${Math.round(s0.scale * 100)}% resolution, ${s0.calls} draw calls, ${Math.round(s0.tris / 1000)}k triangles, ${s0.textures} textures; per frame ${m.update.toFixed(1)} ms game + ${m.draw.toFixed(1)} ms drawing (this computer's processor)`);
  if (REAL) ok(m.fps > 28.5 && m.fps < 31.5, `a steady 30 frames per second (${m.fps.toFixed(1)}), not more: that keeps the phone cool`);
  else console.log(`    ${m.fps.toFixed(1)} frames per second with software graphics (not judged)`);
  ok(s0.mb < 200, `textures take ${s0.mb.toFixed(0)} MB (limit 200)`);
  ok(s0.big <= 2048, `the largest texture is ${s0.big} px`);
  ok(!s0.shadows && s0.detailed <= 8, `no real-time shadows; ${s0.detailed} of 16 characters in full detail`);
  ok(s0.calls < 400, `${s0.calls} draw calls with all 16 in the room`);
  // Data: what arrives in 5 seconds.
  await A.S('Network.enable');
  const net = await A(`new Promise((r) => { let n = 0; const e = __app.socket.io.engine; const f = (p) => { n += typeof p.data === 'string' ? p.data.length : (p.data && p.data.byteLength) || 0; }; e.on('packet', f); setTimeout(() => { e.off('packet', f); r(n / 5); }, 5000); })`);
  ok(net < 25000, `16 moving players: ${(net / 1024).toFixed(1)} KB/s arrive`);
  // Battery saver.
  await A(`import('/js/device.js').then((d) => { d.setPref('saver', true); })`); await sleep(300);
  ok(await A(`Math.abs(__app.world.quality.ratio() / devicePixelRatio - 0.5) < 0.01`), 'battery saver: half resolution'); await A(`import('/js/device.js').then((d) => { d.setPref('saver', false); })`);
  // Thermal guard: the same scene keeps getting slower.
  await A(`(() => { const q = __app.world.quality; q.heat = null; q.heatWindow = 60; window.__said = 0; const f = q.onThermal; q.onThermal = () => { __said++; f(); }; window.__lvl = [q.level, q.ratio()]; const real = q.sample.bind(q); let t = 33; q.sample = () => { t *= 1.004; real(t); }; })()`);
  ok(await A.until('__said > 0', 20000).catch(() => false), 'frames keep getting slower: the thermal guard steps in'); ok(/cool/.test(await A(`[...document.querySelectorAll('.toast-item')].map((x) => x.innerText).join()`)) , 'with the small "keep your phone cool" message');
  ok(await A('__app.world.quality.ratio() <= __lvl[1]'), 'and lowers the graphics');
  // Growth: sit down and stand up at every table, over and over, while the room is busy.
  const gc = async () => { await A.S('HeapProfiler.collectGarbage'); await A.S('HeapProfiler.collectGarbage'); };
  const round = async () => { for (const [table, seat] of [['poker', 1], ['okey', 1], ['monopoly', 1]]) { await A.emit('sit', { table, seat }); await sleep(260); await A.emit('stand', null); await sleep(160); } };
  await round(); await round(); await gc(); const g0 = await stats();
  const end = Date.now() + MINUTES * 60000; let rounds = 0;
  while (Date.now() < end) { await round(); rounds++; }
  await sleep(600); await gc(); const g1 = await stats();
  ok(g1.textures - g0.textures <= 6 && g1.geometries - g0.geometries <= 30, `after ${rounds} more rounds of sitting down and standing up: textures ${g0.textures} → ${g1.textures}, meshes ${g0.geometries} → ${g1.geometries}`);
  ok(g1.heap - g0.heap < Math.max(6, MINUTES * 0.6), `memory ${g0.heap.toFixed(0)} → ${g1.heap.toFixed(0)} MB`);
  const later = await measure(3000);
  if (REAL) ok(later.fps > 28, `still ${later.fps.toFixed(1)} frames per second`);
  await A.shot('load-room');
});
