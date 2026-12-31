// The graphics-quality manager (public/js/perf.js): presets, Auto's first 10 seconds, dynamic
// resolution, stepping a level down and back up, and the rule that a throttled (covered or
// background) window never counts as a slow computer.
import assert from 'node:assert/strict';

let now = 0;
const store = new Map();
// Node has its own read-only `navigator` and `performance`: replace them for this test.
const define = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
define('localStorage', { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) });
define('navigator', { hardwareConcurrency: 8 });
define('window', { devicePixelRatio: 1 });
define('document', { hidden: false });
define('performance', { now: () => now });

const { Quality, LEVELS, ORDER, THROTTLED_MS, AUTO_PROBE_MS, RES_MIN, levelForFps, loadGfx, GFX_DEFAULTS } = await import('../public/js/perf.js');

const make = (gfx = { resolution: 'auto' }) => {
  const applied = [];
  const world = { gfx, resized: 0, applyQuality: (Q) => applied.push(Q.label), resize() { this.resized += 1; } };
  return { q: new Quality(world), applied, world };
};
/** Feed `seconds` of frames that each took `ms`. */
const run = (q, ms, seconds) => { for (let t = 0; t < seconds * 1000; t += ms) { now += ms; q.sample(ms); } };

// --- presets ---
assert.deepEqual(ORDER, ['potato', 'low', 'medium', 'high', 'ultra']);
ORDER.forEach((k, i) => {
  const L = LEVELS[k];
  ['label', 'ratio', 'shadows', 'shadowSize', 'shadowEvery', 'bloom', 'msaa', 'grade', 'dust', 'post', 'ao', 'shafts', 'mirror', 'envSize'].forEach((f) => assert.notEqual(L[f], undefined, `${k}.${f}`));
  if (i) assert.ok(L.ratio >= LEVELS[ORDER[i - 1]].ratio && L.dust >= LEVELS[ORDER[i - 1]].dust, `${k} is not below ${ORDER[i - 1]}`);
});
assert.equal(LEVELS.low.bloom, false, 'no bloom on Low');
assert.deepEqual(loadGfx(), GFX_DEFAULTS, 'switches default to everything on, resolution auto');
assert.equal(levelForFps(60), 'high');
assert.equal(levelForFps(45), 'medium');
assert.equal(levelForFps(30), 'low');
assert.equal(levelForFps(12), 'potato');

// --- Auto: the first 10 seconds pick the level ---
now = 100000;
{
  const { q, applied } = make();
  assert.equal(q.level, 'high', 'a strong machine starts on High');
  run(q, 22, (AUTO_PROBE_MS + 1500) / 1000); // ~45 fps
  assert.equal(q.level, 'medium', 'after 10 s at ~45 fps Auto picks Medium');
  assert.equal(q.lastPick.level, 'medium');
  assert.ok(applied.includes('Medium'));
}
navigator.hardwareConcurrency = 4;
assert.equal(make().q.level, 'medium', 'a weaker machine starts on Medium');
navigator.hardwareConcurrency = 8;

// --- dynamic resolution first, then a level down ---
{
  const { q, applied, world } = make();
  run(q, 15, 12); // 66 fps: the probe keeps High
  assert.equal(q.level, 'high');
  run(q, 25, 4); // 40 fps: below 60, the resolution comes down a step
  assert.ok(q.scale < 1 && q.scale >= RES_MIN, `render scale went down (${q.scale})`);
  assert.ok(world.resized > 0, 'the renderer was resized');
  assert.equal(q.level, 'high', 'no level change while the resolution can still help');
  run(q, 25, 30);
  assert.equal(q.scale, RES_MIN, 'down to 70% at most');
  run(q, 30, 20);
  assert.ok(ORDER.indexOf(q.level) < ORDER.indexOf('high'), 'then a level down');
  // Lots of room: the resolution climbs back.
  const s = q.scale;
  run(q, 6, 30);
  assert.ok(q.scale > s, 'resolution goes back up when there is room');
  assert.ok(!applied.includes('Ultra'), 'Auto never picks Ultra');
}

// --- a fixed resolution in Settings turns dynamic resolution off ---
{
  const { q } = make({ resolution: '0.8' });
  run(q, 40, 20);
  assert.equal(q.scale, 1, 'fixed resolution: no dynamic steps');
}

// --- regression: a throttled window (1 frame a second) must not lower the quality ---
{
  const { q, applied } = make();
  run(q, 1000, 600);
  assert.equal(q.level, 'high', 'ten minutes behind another window dropped the graphics level');
  assert.equal(q.scale, 1);
  assert.equal(applied.length, 0);
}

// --- a hand-picked level sticks, is saved, and rubbish is ignored ---
{
  const { q, applied } = make();
  q.setMode('ultra');
  assert.equal(q.level, 'ultra');
  run(q, 60, 30);
  assert.equal(q.level, 'ultra', 'a hand-picked level is never changed by Auto');
  assert.equal(store.get('mitropoly.quality'), 'ultra');
  q.setMode('nonsense');
  assert.equal(q.mode, 'ultra');
  assert.equal(make().q.level, 'ultra'); // restored next visit
  store.set('mitropoly.quality', 'bogus');
  assert.equal(make().q.mode, 'auto');
  assert.deepEqual(applied, ['Ultra']);
}

console.log('OK: graphics presets (potato to ultra), Auto picks a level after 10 s, dynamic resolution (70–100%) before a level down, fixed resolution, throttled windows ignored, Ultra only by hand.');
