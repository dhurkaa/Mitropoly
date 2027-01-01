/**
 * The floor plan of the club: 50 × 36 m, seven areas joined by open doorways. Plain data and a
 * little geometry (no Three.js), so tests can check it.
 *
 * The Main Hall is the original room and keeps its coordinates (x ±15, z ±11); the rest was built
 * on to the west and the south of it.
 *
 *        x -35                -15                          15
 *   z -11 ┌────────────────────┬────────────────────────────┐
 *         │     Games Room     ╎         Main Hall          │
 *       2 ├───────╌╌───────────┤                            │
 *         │     Back Room      │                            │
 *      11 │                    ├────╌╌──────────────────────┤
 *      13 ├───────╌╌───────────┤ Entrance ╎Hall╎ VIP Lounge │
 *         │   Liar's Corner    ╎          ├─╌╌─┤            │
 *      25 └────────────────────┴──────────┴WC──┴────────────┘
 */
export const VENUE = { minX: -35, maxX: 15, minZ: -11, maxZ: 25, height: 4.6 };
export const DOOR_H = 2.75;
const T = 0.15; // half a wall

export const ZONES = {
  main: { name: 'Main Hall', x0: -15, x1: 15, z0: -11, z1: 11, icon: '🎲' },
  games: { name: 'Games Room', x0: -35, x1: -15.3, z0: -11, z1: 1.85, icon: '🎱' },
  back: { name: 'Back Room', x0: -35, x1: -15.3, z0: 2.15, z1: 12.85, icon: '🕵️' },
  liars: { name: "Liar's Corner", x0: -35, x1: -15.3, z0: 13.15, z1: 25, icon: '🌶️' },
  entrance: { name: 'Entrance', x0: -15, x1: -3.15, z0: 11.3, z1: 25, icon: '🚪' },
  hall: { name: 'Hallway', x0: -2.85, x1: 2.85, z0: 11.3, z1: 19.85, icon: '🖼️' },
  rest: { name: 'Restroom', x0: -2.85, x1: 2.85, z0: 20.15, z1: 25, icon: '🚻' },
  vip: { name: 'VIP Lounge', x0: 3.15, x1: 15, z0: 11.3, z1: 25, icon: '💎' },
};

/** Openings. axis 'x': in a wall that stands at x = at, open for z from…to. axis 'z': the other way round. */
export const DOORS = [
  { a: 'main', b: 'games', axis: 'x', at: -15.15, from: -6.8, to: -4.3 },
  { a: 'main', b: 'entrance', axis: 'z', at: 11.15, from: -7.4, to: -4.8 },
  { a: 'games', b: 'back', axis: 'z', at: 2, from: -26.4, to: -23.8 },
  { a: 'back', b: 'liars', axis: 'z', at: 13, from: -26.4, to: -23.8 },
  { a: 'liars', b: 'entrance', axis: 'x', at: -15.15, from: 17.4, to: 20 },
  { a: 'entrance', b: 'hall', axis: 'x', at: -3, from: 14, to: 16.6 },
  { a: 'hall', b: 'rest', axis: 'z', at: 20, from: -0.9, to: 0.9 },
  { a: 'hall', b: 'vip', axis: 'x', at: 3, from: 14, to: 16.6 },
];

const WALLS = [
  { axis: 'x', at: -15.15, from: -11, to: 25 },
  { axis: 'z', at: 11.15, from: -15, to: 15 },
  { axis: 'z', at: 2, from: -35, to: -15 },
  { axis: 'z', at: 13, from: -35, to: -15 },
  { axis: 'x', at: -3, from: 11, to: 25 },
  { axis: 'x', at: 3, from: 11, to: 25 },
  { axis: 'z', at: 20, from: -3, to: 3 },
];

/** Where the newer tables stand. The older three are in room.js (TABLES) and haven't moved. */
export const CLUB_TABLES = {
  blackjack: { x: 9.3, z: 7.5, zone: 'main' },
  spy: { x: -19.4, z: 7.4, zone: 'back' },
  werewolf: { x: -29, z: 7.4, zone: 'back' },
  liars: { x: -28.6, z: 19.2, zone: 'liars' },
  pool: { x: -27.5, z: -4.8, zone: 'games' },
};

/** Pieces of a wall from…to that are left once the openings are cut out: [[from, to], …]. */
export function pieces(from, to, holes) {
  const out = [];
  let at = from;
  holes.slice().sort((p, q) => p[0] - q[0]).forEach(([a, b]) => { if (a > at) out.push([at, Math.min(a, to)]); at = Math.max(at, b); });
  if (at < to) out.push([at, to]);
  return out;
}

/** Openings of one side of an area, along that side. side: 'x0' | 'x1' | 'z0' | 'z1'. */
export function holesOf(zone, side) {
  const Z = ZONES[zone];
  return DOORS.filter((d) => (d.a === zone || d.b === zone) && d.axis === side[0] && Math.abs(d.at - Z[side]) < 0.4).map((d) => [d.from, d.to, d]);
}

/** Boxes nobody can walk through: the walls between the areas. */
export function wallColliders() {
  return WALLS.flatMap((w) => pieces(w.from, w.to, DOORS.filter((d) => d.axis === w.axis && d.at === w.at && d.from >= w.from && d.to <= w.to).map((d) => [d.from, d.to]))
    .map(([a, b]) => (w.axis === 'x' ? { minX: w.at - T, maxX: w.at + T, minZ: a, maxZ: b } : { minX: a, maxX: b, minZ: w.at - T, maxZ: w.at + T })));
}

/** The area a point is in (in a doorway: the nearer one). */
export function zoneAt(x, z) {
  let best = 'main';
  let bd = Infinity;
  Object.entries(ZONES).forEach(([k, Z]) => {
    const d = Math.max(Z.x0 - x, x - Z.x1, 0) + Math.max(Z.z0 - z, z - Z.z1, 0);
    if (d < bd) { bd = d; best = k; }
  });
  return best;
}

/** How far outside the building a person of this radius would be (0: inside). */
export function outside(x, z, r) {
  return Math.max(0, VENUE.minX + r - x) + Math.max(0, x - VENUE.maxX + r) + Math.max(0, VENUE.minZ + r - z) + Math.max(0, z - VENUE.maxZ + r);
}

const doorBox = (d) => (d.axis === 'x' ? { x0: d.at - T, x1: d.at + T, z0: d.from, z1: d.to } : { x0: d.from, x1: d.to, z0: d.at - T, z1: d.at + T });
DOORS.forEach((d) => { d.box = doorBox(d); d.mid = { x: (d.box.x0 + d.box.x1) / 2, z: (d.box.z0 + d.box.z1) / 2 }; });

/**
 * Areas that can be seen from (x, z): the one you're in, and whatever lies behind the doorways in
 * view, narrowed down doorway by doorway. seesBox(box) says whether a doorway is on the screen.
 */
export function visibleFrom(x, z, seesBox = () => true) {
  const start = zoneAt(x, z);
  const seen = new Set([start]);
  seen.gaps = {}; // area → [[mid, from, to], …]: the directions it can be seen in (none for your own)
  // Directions are angles around the eye; a doorway leaves an interval of them open.
  const span = (d, mid) => {
    const b = d.box;
    const s = [[b.x0, b.z0], [b.x1, b.z0], [b.x0, b.z1], [b.x1, b.z1]].map(([px, pz]) => { let a = Math.atan2(pz - z, px - x) - mid; a = Math.atan2(Math.sin(a), Math.cos(a)); return a; });
    return [Math.min(...s), Math.max(...s)];
  };
  const go = (zone, from, lo, hi, mid, depth) => {
    DOORS.forEach((d) => {
      if (d === from || (d.a !== zone && d.b !== zone) || !seesBox(d.box)) return;
      const next = d.a === zone ? d.b : d.a;
      const near = Math.max(d.box.x0 - x, x - d.box.x1, 0) + Math.max(d.box.z0 - z, z - d.box.z1, 0) < 0.6;
      if (near) { seen.add(next); (seen.gaps[next] = seen.gaps[next] || []).push([0, -Math.PI, Math.PI]); go(next, d, -Math.PI, Math.PI, Math.atan2(d.mid.z - z, d.mid.x - x), depth + 1); return; } // standing in it
      const m = from && hi - lo < Math.PI ? mid : Math.atan2(d.mid.z - z, d.mid.x - x);
      let [a, b] = span(d, m);
      if (b - a > Math.PI) return; // behind the eye
      if (from && hi - lo < Math.PI) { a = Math.max(a, lo); b = Math.min(b, hi); if (a >= b) return; }
      seen.add(next);
      (seen.gaps[next] = seen.gaps[next] || []).push([m, a, b]);
      if (depth < 3) go(next, d, a, b, m, depth + 1);
    });
  };
  go(start, null, -Math.PI, Math.PI, 0, 0);
  return seen;
}

/** Is something round (centre cx, cz, radius r) in area `zone` in sight from (x, z)? seen: from visibleFrom(). */
export function inSight(seen, zone, x, z, cx, cz, r) {
  if (!seen.has(zone)) return false;
  const gaps = seen.gaps[zone];
  const d = Math.hypot(cx - x, cz - z);
  if (!gaps || d <= r) return true;
  const half = Math.asin(r / d);
  return gaps.some(([mid, a, b]) => { let k = Math.atan2(cz - z, cx - x) - mid; k = Math.atan2(Math.sin(k), Math.cos(k)); return k + half > a && k - half < b; });
}

/** Doorways between two areas, fewest first (0: same area). */
const steps = {};
Object.keys(ZONES).forEach((a) => {
  const dist = { [a]: 0 };
  const queue = [a];
  while (queue.length) { const k = queue.shift(); DOORS.forEach((d) => { const n = d.a === k ? d.b : d.b === k ? d.a : null; if (n && dist[n] === undefined) { dist[n] = dist[k] + 1; queue.push(n); } }); }
  steps[a] = dist;
});
export const doorsBetween = (a, b) => steps[a][b];

/**
 * How a sound at `from` reaches your ears at `to`: { gain, cutoff }. Same area: as it is. Through one
 * doorway: quieter, and clearer the closer the two of you are to the straight line through it.
 */
export function hearing(from, to) {
  const a = zoneAt(from.x, from.z);
  const b = zoneAt(to.x, to.z);
  const n = steps[a][b];
  if (!n) return { gain: 1, cutoff: 20000 };
  if (n === 1) {
    const d = DOORS.find((k) => (k.a === a && k.b === b) || (k.a === b && k.b === a));
    // Where the straight line between you crosses the wall: in the opening, or how far beside it?
    const k = d.axis === 'x' ? (d.at - from.x) / ((to.x - from.x) || 1e-6) : (d.at - from.z) / ((to.z - from.z) || 1e-6);
    const cross = d.axis === 'x' ? from.z + (to.z - from.z) * k : from.x + (to.x - from.x) * k;
    const off = Math.max(d.from - cross, cross - d.to, 0);
    const open = Math.max(0, 1 - off / 5);
    return { gain: 0.28 + 0.62 * open, cutoff: 700 + 11000 * open * open };
  }
  return { gain: Math.max(0.05, 0.28 / n), cutoff: 500 };
}
