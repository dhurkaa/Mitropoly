/* The floor plan: areas, doorways, walls, what can be seen and heard from where, and a free way to every table. */
import assert from 'node:assert';
import { VENUE, ZONES, DOORS, CLUB_TABLES, wallColliders, zoneAt, outside, visibleFrom, hearing, doorsBetween } from '../public/js/venueLayout.js';
import { findPath } from '../public/js/pathfind.js';

assert.strictEqual(VENUE.maxX - VENUE.minX, 50);
assert.strictEqual(VENUE.maxZ - VENUE.minZ, 36);
// Areas don't overlap and are where zoneAt says they are.
const zs = Object.entries(ZONES);
zs.forEach(([k, a]) => {
  assert.strictEqual(zoneAt((a.x0 + a.x1) / 2, (a.z0 + a.z1) / 2), k);
  zs.forEach(([j, b]) => { if (j > k) assert(a.x1 <= b.x0 || b.x1 <= a.x0 || a.z1 <= b.z0 || b.z1 <= a.z0, `${k} and ${j} overlap`); });
});
Object.entries(CLUB_TABLES).forEach(([name, t]) => assert.strictEqual(zoneAt(t.x, t.z), t.zone, name));

// Walls block, doorways don't.
const R = 0.3;
const walls = wallColliders();
const hit = (x, z, r = R) => walls.some((c) => x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r);
DOORS.forEach((d) => { assert(!hit(d.mid.x, d.mid.z), `${d.a}–${d.b} is open`); });
assert(hit(-15.15, 0) && hit(5, 11.15) && hit(-30, 2) && hit(3, 22) && hit(2, 20));
assert(outside(-34.9, 0, R) > 0 && outside(0, 24.9, R) > 0 && outside(-20, 20, R) === 0);

// Every area can be reached on foot from the entrance.
const free = (x, z) => !outside(x, z, R) && !hit(x, z);
Object.entries(ZONES).forEach(([k, Z]) => {
  const goal = { x: (Z.x0 + Z.x1) / 2, z: (Z.z0 + Z.z1) / 2 };
  const way = findPath({ x: -8, z: 17 }, goal, free, VENUE);
  assert(way, `no way to ${k}`);
  assert(Math.hypot(way[way.length - 1].x - goal.x, way[way.length - 1].z - goal.z) < 0.4);
  let a = { x: -8, z: 17 };
  way.forEach((b) => { for (let i = 0; i <= 40; i++) assert(!hit(a.x + ((b.x - a.x) * i) / 40, a.z + ((b.z - a.z) * i) / 40, 0.2), `the way to ${k} goes through a wall`); a = b; });
});

// Seeing: never the whole club, always the neighbour you look at through a doorway.
assert(visibleFrom(-12, -5.5).has('games'));
assert(!visibleFrom(8, 8).has('liars'));
assert(!visibleFrom(9, 18).has('games'));
assert.deepStrictEqual([...visibleFrom(9, 18, () => false)], ['vip'], 'nothing behind you is drawn');
// Checked by brute force: wherever a straight line of sight gets, the area must be drawn.
let total = 0, spots = 0;
for (let i = 0; i < 150; i++) {
  const r = (n) => { const s = Math.sin(i * 127.1 + n * 311.7) * 43758.5453; return s - Math.floor(s); };
  const x = VENUE.minX + 0.4 + r(1) * 49.2, z = VENUE.minZ + 0.4 + r(2) * 35.2;
  if (hit(x, z, 0.05)) continue;
  const got = visibleFrom(x, z);
  total += got.size; spots += 1;
  for (let k = 0; k < 480; k++) {
    const a = (k / 480) * Math.PI * 2;
    for (let d = 0.1; d < 60; d += 0.2) {
      const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (outside(px, pz, 0) || hit(px, pz, 0)) break;
      const inside = Object.entries(ZONES).find(([, Z]) => px > Z.x0 && px < Z.x1 && pz > Z.z0 && pz < Z.z1);
      if (inside) assert(got.has(inside[0]), `from ${zoneAt(x, z)} (${x.toFixed(1)}, ${z.toFixed(1)}) you can see ${inside[0]}`);
    }
  }
}
// (Looking all the way round; the screen shows a part of that.)
const avg = total / spots;
assert(avg < 4.5, `${avg.toFixed(1)} of 8 areas drawn on average`);

// The server's copy of the areas (flicked cigarettes, ashtrays) is the same as the floor plan.
const { createRequire } = await import('node:module');
const SPOTS = createRequire(import.meta.url)('../server/game/roomSpots.js');
Object.entries(ZONES).forEach(([k, Z]) => assert.deepStrictEqual(SPOTS.AREAS[k], { x0: Z.x0, x1: Z.x1, z0: Z.z0, z1: Z.z1 }, k));
assert.strictEqual(SPOTS.nearestAshtray(-9, 3).dist < 5, true);
assert.strictEqual(SPOTS.nearestAshtray(0, 22).index, -1, 'no ashtray in the restroom, and none through the wall');

// Hearing: walls dampen, open doorways less.
const main = { x: -12, z: -5.5 };
assert.strictEqual(hearing({ x: 0, z: 0 }, main).gain, 1);
const through = hearing({ x: -18, z: -5.5 }, main);
const beside = hearing({ x: -18, z: -5.5 }, { x: -12, z: 6 });
const far = hearing({ x: 9, z: 18 }, main);
assert(through.gain > 0.8 && through.cutoff > 9000 && beside.gain < 0.5 && beside.cutoff < 4000 && far.gain < beside.gain);
assert.strictEqual(doorsBetween('main', 'vip'), 3);
console.log(`OK: the floor plan (7 doorways + the restroom, every area reachable, ${avg.toFixed(1)} of 8 areas in view on average, all the way round, sound through walls).`);
