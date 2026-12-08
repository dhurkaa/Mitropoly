'use strict';

/**
 * Fixed spots in the club room the server needs to know about (for cigarette butts): every
 * ashtray, the fireplace, the smoke alarm, the tables a butt can roll under. Shared: the browser
 * loads the same file (as /shared/roomSpots.js) to place the ashtrays, so both always agree.
 * Room coordinates in metres (see public/js/room.js). No requires.
 */

const ASHTRAYS = [
  { x: -5.15, y: 0.781, z: 1.55, where: 'the Monopoly table' },
  { x: -7.25, y: 0.781, z: -0.55, where: 'the Monopoly table' },
  { x: 4.95, y: 0.781, z: -0.05, where: 'the poker table', color: '#a7b9a0' },
  { x: 7.45, y: 0.781, z: 1.05, where: 'the poker table', color: '#a7b9a0' },
  { x: -10.16, y: 0.761, z: 6.86, where: 'the Okey table', color: '#c4a88f' },
  { x: 11.54, y: 1.06, z: -2.33, where: 'the darts table' },
  { x: -2.4, y: 1.11, z: -8.9, where: 'the bar', color: '#9fb3c8' },
  { x: 2.6, y: 1.11, z: -8.9, where: 'the bar', color: '#9fb3c8' },
  { x: -0.45, y: 0.48, z: 8.35, where: 'the coffee table', color: '#c8b28f' },
];

const FIREPLACE = { x: 0, y: 0.45, z: 10.15 };
const SMOKE_ALARM = { x: 2, y: 4.57, z: 3 };
const UNDER_TABLES = [
  { x: -6.2, y: 0.01, z: 0.5, name: 'the Monopoly table' },
  { x: 6.2, y: 0.01, z: 0.5, name: 'the poker table' },
  { x: -10.6, y: 0.01, z: 7.3, name: 'the Okey table' },
];
const ROOM = { halfX: 15, halfZ: 11 };

/** Index of the nearest ashtray to (x, z), and how far it is (horizontal metres). */
function nearestAshtray(x, z) {
  let best = -1;
  let dist = Infinity;
  ASHTRAYS.forEach((a, i) => {
    const d = Math.hypot(a.x - x, a.z - z);
    if (d < dist) { dist = d; best = i; }
  });
  return { index: best, dist };
}

module.exports = { ASHTRAYS, FIREPLACE, SMOKE_ALARM, UNDER_TABLES, ROOM, nearestAshtray };
