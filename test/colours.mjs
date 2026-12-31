/* "Match my colours" (public/js/matchColours.js): which colours it reads from simple pictures. */
import assert from 'node:assert';
import { coloursOf } from '../public/js/matchColours.js';

/** A figure from coloured boxes: [colour, x, y, w, h]. */
function draw(w, h, back, boxes) {
  const px = new Uint8ClampedArray(w * h * 4);
  const fill = ([r, g, b, a = 255], x, y, bw, bh) => { for (let j = y; j < y + bh; j++) for (let i = x; i < x + bw; i++) px.set([r, g, b, a], (j * w + i) * 4); };
  fill(back, 0, 0, w, h);
  boxes.forEach((b) => fill(...b));
  return px;
}
const HAIR = [60, 36, 20], SKIN = [217, 162, 122], TOP = [46, 111, 183], LEGS = [59, 63, 74], SHOES = [122, 59, 28];
const BODY = [[HAIR, 80, 20, 40, 16], [SKIN, 80, 36, 40, 26], [TOP, 65, 62, 70, 90], [LEGS, 70, 152, 60, 110], [SHOES, 66, 262, 68, 18]];
const hex = (c) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const want = { skin: hex(SKIN), hair: hex(HAIR), top: hex(TOP), pants: hex(LEGS), shoes: hex(SHOES), hatColor: hex(TOP) };

assert.deepStrictEqual(coloursOf(draw(200, 300, [240, 240, 240], BODY), 200, 300), want, 'whole body on a plain background');
assert.deepStrictEqual(coloursOf(draw(200, 300, [0, 0, 0, 0], BODY), 200, 300), want, 'already cut out');
assert.strictEqual(coloursOf(draw(200, 300, [240, 240, 240], []), 200, 300), null, 'an empty picture');
// Head and shoulders: nothing is known about trousers and shoes, so they stay as they were.
const bust = coloursOf(draw(200, 200, [240, 240, 240], [[HAIR, 60, 20, 80, 25], [SKIN, 60, 45, 80, 75], [TOP, 20, 120, 160, 80]]), 200, 200);
assert.deepStrictEqual([bust.skin, bust.top, bust.pants, bust.shoes], [hex(SKIN), hex(TOP), undefined, undefined]);
console.log('OK: match my colours');
