'use strict';

/**
 * Dartboard geometry, scoring and throw physics. Shared: the server decides every throw with
 * these functions, and the browser loads the same file (as /shared/dartsBoard.js) to draw the
 * board, place the oche and show checkout hints. No requires: it must run in both places.
 *
 * Board coordinates are metres from the bull, as seen by the thrower: +x right, +y up.
 * The board on the wall is a little bigger than a real one (×1.33) so it reads in first person.
 */

const K = 1.33;
const R = {
  board: 0.3, // edge of the black surround
  doubleOut: 0.170 * K,
  doubleIn: 0.162 * K,
  trebleOut: 0.107 * K,
  trebleIn: 0.099 * K,
  outerBull: 0.0159 * K,
  bull: 0.00635 * K,
};
/** Clockwise from the top. */
const SEGMENTS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

/** Where things are in the room (room coordinates, metres). The board hangs on the east wall. */
const PLACE = {
  board: { x: 14.93, y: 1.73, z: -0.8 }, // centre of the board face
  ocheX: 14.93 - 2.37, // the throw line, 2.37 m from the board face
  laneHalf: 0.9, // how far sideways from the board's line you may stand
  floorY: 0,
};

/** Score of a point on the board: { seg, mult, score, label, double }. */
function scoreAt(x, y) {
  const r = Math.hypot(x, y);
  if (r <= R.bull) return { seg: 25, mult: 2, score: 50, label: 'BULL', double: true };
  if (r <= R.outerBull) return { seg: 25, mult: 1, score: 25, label: '25', double: false };
  if (r > R.doubleOut) return { seg: 0, mult: 0, score: 0, label: 'MISS', double: false };
  let a = Math.atan2(x, y); // 0 at the top, clockwise positive
  a = (a + Math.PI / 20 + Math.PI * 4) % (Math.PI * 2);
  const seg = SEGMENTS[Math.floor(a / (Math.PI / 10)) % 20];
  let mult = 1;
  if (r >= R.doubleIn) mult = 2;
  else if (r >= R.trebleIn && r <= R.trebleOut) mult = 3;
  return { seg, mult, score: seg * mult, label: `${mult === 2 ? 'D' : mult === 3 ? 'T' : ''}${seg}`, double: mult === 2 };
}

/** The middle of a segment/ring, e.g. for aiming bots and tests: ring 'S' | 'D' | 'T' | 'SO' (outer single). */
function pointOf(seg, ring = 'S') {
  if (seg === 25) return ring === 'D' ? { x: 0, y: 0 } : { x: 0, y: (R.bull + R.outerBull) / 2 };
  const i = SEGMENTS.indexOf(seg);
  const a = i * (Math.PI / 10);
  const r = { S: (R.outerBull + R.trebleIn) / 2, T: (R.trebleIn + R.trebleOut) / 2, D: (R.doubleIn + R.doubleOut) / 2, SO: (R.trebleOut + R.doubleIn) / 2 }[ring];
  return { x: Math.sin(a) * r, y: Math.cos(a) * r };
}

// ---------------- throwing ----------------
/** The power that lands exactly where you aimed. More power: higher. */
const IDEAL_POWER = 0.62;
const POWER_LIFT = 0.85; // metres per unit of power away from the ideal
const SWAY_MAX = 0.07;   // largest sway the server accepts (metres at the board)
const SPREAD = 0.0065;   // standard deviation of the random spread (metres)

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

/** Normal random number from a uniform rng. */
function gauss(rng) {
  let u = 0;
  while (u === 0) u = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/**
 * Where a dart lands. input: { aim: {x,y}, power: 0..1, sway: {x,y} } from the moment of release.
 * Returns { x, y, where: 'board' | 'wall' | 'floor', ...score, flight } in board coordinates.
 */
function resolveThrow(input, rng = Math.random) {
  const aim = input && input.aim ? input.aim : {};
  const sway = input && input.sway ? input.sway : {};
  const power = clamp(num(input && input.power, IDEAL_POWER), 0, 1);
  const ax = clamp(num(aim.x), -1, 1);
  const ay = clamp(num(aim.y), -1, 1);
  const sx = clamp(num(sway.x), -SWAY_MAX, SWAY_MAX);
  const sy = clamp(num(sway.y), -SWAY_MAX, SWAY_MAX);
  // A badly judged throw wobbles more.
  const sd = SPREAD * (1 + Math.abs(power - IDEAL_POWER) * 3);
  const x = ax + sx + gauss(rng) * sd;
  const y = ay + sy + (power - IDEAL_POWER) * POWER_LIFT + gauss(rng) * sd;
  const flight = 0.32 + (1 - power) * 0.28; // seconds in the air
  if (power < 0.12 || y < -(PLACE.board.y - PLACE.floorY) + 0.05) {
    // Never reaches the wall: drops to the floor somewhere in front of the board.
    return { x, y, where: 'floor', seg: 0, mult: 0, score: 0, label: 'MISS', double: false, flight, short: power < 0.12 ? 0.6 + power * 4 : 0 };
  }
  const r = Math.hypot(x, y);
  if (r <= R.board) {
    const s = scoreAt(x, y);
    return { x, y, where: 'board', ...s, flight };
  }
  // Off the board: sticks in the wall, or bounces off and drops.
  const sticks = rng() < 0.55;
  return { x, y, where: sticks ? 'wall' : 'floor', seg: 0, mult: 0, score: 0, label: 'MISS', double: false, flight, bounce: !sticks };
}

// ---------------- checkouts (501) ----------------
const DARTS = [];
for (let n = 20; n >= 1; n--) DARTS.push({ label: `T${n}`, score: n * 3, double: false });
for (let n = 20; n >= 1; n--) DARTS.push({ label: `${n}`, score: n, double: false });
DARTS.push({ label: '25', score: 25, double: false });
const DOUBLES = [];
for (let n = 20; n >= 1; n--) DOUBLES.push({ label: `D${n}`, score: n * 2, double: true });
DOUBLES.push({ label: 'BULL', score: 50, double: true });
// Doubles people like to finish on, best first.
const DOUBLE_PREF = ['D20', 'D16', 'D18', 'D10', 'D8', 'D12', 'D4', 'D6', 'D14', 'D2', 'BULL'];
const doubleRank = (d) => { const i = DOUBLE_PREF.indexOf(d.label); return i < 0 ? 20 : i; };
const SORTED_DOUBLES = [...DOUBLES].sort((a, b) => doubleRank(a) - doubleRank(b));
const ANY = [...DARTS, ...DOUBLES];

/**
 * A way to finish `score` with at most `darts` darts, e.g. ['T20', 'T20', 'BULL'], or null.
 * doubleOut: the last dart must be a double (or the bull).
 */
function checkout(score, darts = 3, doubleOut = true) {
  if (!(score > 0) || darts < 1) return null;
  const last = doubleOut ? SORTED_DOUBLES : [...SORTED_DOUBLES, ...DARTS];
  const one = (v) => ANY.find((x) => x.score === v);
  for (let n = 1; n <= darts; n++) {
    // The finishing dart first (favourite doubles), then the set-up darts (biggest first).
    for (const d of last) {
      const rest = score - d.score;
      if (n === 1 && rest === 0) return [d.label];
      if (n === 2 && rest > 0) { const a = one(rest); if (a) return [a.label, d.label]; }
      if (n === 3 && rest > 0) {
        for (const a of ANY) {
          if (a.score >= rest) continue;
          const b = one(rest - a.score);
          if (b) return [a.label, b.label, d.label];
        }
      }
    }
  }
  return null;
}

// ---------------- marks (Standard Cricket, 21) ----------------
/** The Cricket targets, in scoreboard order. 25 is the bull. */
const CRICKET = [20, 19, 18, 17, 16, 15, 25];

/** Marks a dart is worth where it landed: single 1, double 2, treble 3, outer bull 1, inner bull 2, miss 0. */
function marksOf(d) {
  if (!d || !(d.seg > 0) || (d.where && d.where !== 'board')) return 0;
  return d.mult || 0;
}

/** "T20", "D17", "Inner bull", "Outer bull", "20", or "Miss". */
function hitName(d) {
  if (!marksOf(d)) return 'Miss';
  if (d.seg === 25) return d.mult === 2 ? 'Inner bull' : 'Outer bull';
  return d.label;
}

/** How a dart reads on the board in a marks game: "T20 – 3 marks", "Inner bull – 2 marks", "5 – no marks", "Miss". */
function markNote(d, counts = true) {
  const m = marksOf(d);
  if (!m) return 'Miss';
  if (!counts) return `${hitName(d)} – no marks`;
  return `${hitName(d)} – ${m} mark${m === 1 ? '' : 's'}`;
}

/** Points per extra mark on a Cricket target: the number, or 25 for the bull. */
const markValue = (t) => (t === 25 ? 25 : t);

module.exports = { R, SEGMENTS, PLACE, scoreAt, pointOf, resolveThrow, checkout, IDEAL_POWER, POWER_LIFT, SWAY_MAX, SPREAD, CRICKET, marksOf, hitName, markNote, markValue };
