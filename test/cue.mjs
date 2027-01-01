/* The pool cue: drag back, let go. The same distance is the same power, however it arrives. */
import assert from 'node:assert';
import { Stroke, powerOf, MOUSE_FULL, TOUCH_FULL, DEAD } from '../public/js/poolStroke.js';

for (const full of [MOUSE_FULL, TOUCH_FULL]) {
  // A click, or a hand that trembles, is 0%; the longest drag is 100% and no drag is more.
  for (const px of [-50, 0, 1, DEAD - 0.01, NaN]) assert.strictEqual(powerOf(px, full), 0, `${px} px`);
  assert.strictEqual(powerOf(DEAD, full), 0.02, 'the softest shot');
  assert.strictEqual(powerOf(full, full), 1);
  assert.strictEqual(powerOf(full * 5, full), 1);

  // Further back is never softer, always whole per cent, and there is more room for the soft shots.
  let last = 0;
  for (let px = 0; px <= full; px += 0.5) {
    const p = powerOf(px, full);
    assert(p >= last && Math.abs(p * 100 - Math.round(p * 100)) < 1e-9, `${px} px → ${p}`);
    last = p;
  }
  assert(powerOf(full / 2, full) < 0.42, 'half the way is clearly less than half the power');

  // One event or a hundred (fast or slow frames): the same.
  for (const d of [3, 20, 61.5, full * 0.5, full * 0.9, full, full * 2]) {
    const powers = [1, 2, 7, 60, 240].map((n) => { const s = new Stroke('mouse', full); for (let i = 0; i < n; i++) s.move(d / n); return s.power; });
    assert(powers.every((p) => p === powers[0]), `${d} px: ${powers}`);
    assert.strictEqual(powers[0], powerOf(d, full));
  }

  // Forward again takes power off, at once even after dragging too far; back at the start it is 0%.
  const s = new Stroke('slide', full);
  s.move(full * 3); assert.strictEqual(s.power, 1); assert.strictEqual(s.drawn, 1);
  s.move(-full / 2); assert.strictEqual(s.power, powerOf(full / 2, full));
  s.move(-full); assert.strictEqual(s.power, 0); assert.strictEqual(s.drawn, 0);
  s.move(20); assert.strictEqual(s.power, powerOf(20, full));

  // A tick at 25, 50, 75 and 100%, and on the way back; a tremble on the line ticks once.
  const t = new Stroke('table', full);
  let ticks = 0;
  for (let i = 0; i < full; i++) if (t.move(1)) ticks += 1;
  assert.strictEqual(ticks, 4);
  for (let i = 0; i < full; i++) if (t.move(-1)) ticks += 1;
  assert.strictEqual(ticks, 8);
  while (t.power < 0.25) t.move(0.5);
  ticks = 0;
  for (let i = 0; i < 20; i++) if (t.move(i % 2 ? 0.5 : -0.5)) ticks += 1;
  assert.strictEqual(ticks, 0);
}
console.log('OK: the pool cue (dead zone, curve, distance only, ticks).');
