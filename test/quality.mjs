// The graphics-quality manager (public/js/perf.js): presets, the auto stepper, and the rule that
// a throttled (covered / background) window never counts as a slow computer.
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

const { Quality, LEVELS, ORDER, THROTTLED_MS } = await import('../public/js/perf.js');

const make = () => { const applied = []; const q = new Quality({ applyQuality: (Q) => applied.push(Q.label) }); return { q, applied }; };
/** Feed `seconds` of frames that each took `ms`. */
const run = (q, ms, seconds) => { for (let t = 0; t < seconds * 1000; t += ms) { now += ms; q.sample(ms); } };

// --- presets ---
assert.deepEqual(ORDER, ['potato', 'low', 'medium', 'high', 'ultra']);
ORDER.forEach((k, i) => {
  const L = LEVELS[k];
  ['label', 'ratio', 'shadows', 'shadowSize', 'shadowEvery', 'bloom', 'msaa', 'grade', 'dust', 'cones', 'envSize'].forEach((f) => assert.notEqual(L[f], undefined, `${k}.${f}`));
  if (i) assert.ok(L.ratio >= LEVELS[ORDER[i - 1]].ratio && L.dust >= LEVELS[ORDER[i - 1]].dust, `${k} is not below ${ORDER[i - 1]}`);
});

// --- auto starts high on a strong machine, medium on a weak one ---
now = 100000;
assert.equal(make().q.level, 'high');
navigator.hardwareConcurrency = 4;
assert.equal(make().q.level, 'medium');
navigator.hardwareConcurrency = 8;

// --- a slow GPU steps down, one level at a time, all the way to potato ---
{
  const { q, applied } = make();
  run(q, 40, 12); // 25 fps
  assert.equal(applied[0], 'Medium');
  run(q, 40, 60);
  assert.equal(q.level, 'potato');
  assert.deepEqual(applied, ['Medium', 'Low', 'Potato']);
}

// --- regression: a throttled window (1 frame a second) must not lower the quality ---
{
  const { q, applied } = make();
  run(q, 1000, 600);
  assert.equal(q.level, 'high', 'ten minutes behind another window dropped the graphics level');
  assert.equal(applied.length, 0);
  // ...and slow frames before the throttle don't carry over as "slow for 2.5 s" afterwards
  run(q, 40, 4.5);
  run(q, THROTTLED_MS + 1, 30);
  run(q, 40, 1);
  assert.equal(q.level, 'high');
}

// --- auto climbs back after a long smooth stretch, but never into Ultra ---
{
  const { q } = make();
  q.level = 'medium';
  run(q, 8, 200);
  assert.equal(q.level, 'high');
  run(q, 8, 600);
  assert.equal(q.level, 'high', 'auto picked Ultra by itself');
}

// --- a hand-picked level sticks, is saved, and rubbish is ignored ---
{
  const { q, applied } = make();
  q.setMode('ultra');
  assert.equal(q.level, 'ultra');
  run(q, 60, 30);
  assert.equal(q.level, 'ultra');
  assert.equal(store.get('mitropoly.quality'), 'ultra');
  q.setMode('nonsense');
  assert.equal(q.mode, 'ultra');
  assert.equal(make().q.level, 'ultra'); // restored next visit
  store.set('mitropoly.quality', 'bogus');
  assert.equal(make().q.mode, 'auto');
  assert.deepEqual(applied, ['Ultra']);
}

console.log('OK: graphics presets (potato to ultra), auto steps down and back up, throttled windows are ignored, Ultra only by hand.');
