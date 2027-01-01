'use strict';

const NAMES = require('./names');

/**
 * Fixed spots in the club room the server needs to know about (for cigarette butts): every
 * ashtray, the fireplace, the smoke alarm, the tables a butt can roll under. Shared: the browser
 * loads the same file (as /shared/roomSpots.js) to place the ashtrays, so both always agree.
 * Room coordinates in metres (see public/js/room.js). No requires.
 */

const ASHTRAYS = [
  { x: -5.15, y: 0.781, z: 1.55, where: `the ${NAMES.tycoon} table` },
  { x: -7.25, y: 0.781, z: -0.55, where: `the ${NAMES.tycoon} table` },
  { x: 4.95, y: 0.781, z: -0.05, where: 'the poker table', color: '#a7b9a0' },
  { x: 7.45, y: 0.781, z: 1.05, where: 'the poker table', color: '#a7b9a0' },
  { x: -10.16, y: 0.761, z: 6.86, where: 'the Okey table', color: '#c4a88f' },
  { x: 11.54, y: 1.06, z: -2.33, where: 'the darts table' },
  { x: -2.4, y: 1.11, z: -8.9, where: 'the bar', color: '#9fb3c8' },
  { x: 2.6, y: 1.11, z: -8.9, where: 'the bar', color: '#9fb3c8' },
  { x: -0.45, y: 0.48, z: 8.35, where: 'the coffee table', color: '#c8b28f' },
  { x: 9.56, y: 0.781, z: 6.93, where: 'the Blackjack table', color: '#a7b9a0' },
  { x: -19.09, y: 0.781, z: 8.14, where: `the ${NAMES.spy} table` },
  { x: -28.73, y: 0.781, z: 8.77, where: 'the Werewolf table' },
  { x: -29.27, y: 0.781, z: 6.03, where: 'the Werewolf table' },
  { x: -28.21, y: 0.781, z: 19.76, where: `the ${NAMES.liars}` },
  { x: -12.6, y: 1.11, z: 23.5, where: 'the coat check', color: '#9fb3c8' },
  { x: 10.6, y: 1.115, z: 23.6, where: 'the VIP bar', color: '#c8b28f' },
  { x: -24.4, y: 1.06, z: -10.1, where: 'a high table in the Games Room' },
];

const FIREPLACE = { x: 0, y: 0.45, z: 10.15 };
/** The daily wheel on the north wall, right of the bar. */
const WHEEL = { x: 6.6, y: 1.95, z: -10.9 };
/** The cell by the front door (where you can stand in it), and the barred window where bail is paid. */
const CELL = { x: -4.7, z: 23.2, x0: -6.05, x1: -3.5, z0: 21.95, z1: 24.65 };
const LOCKER = { x: -3.6, z: 12.9 };
/** In front of the Wall of Fame, in the hallway. */
const FAME = { x: 2.1, z: 18.2 };
/** Where the cat goes: on the floor, or up on something (y). On a card table only while nobody sits there. */
const CAT = [
  { x: 1.5, y: 0, z: 8.9, ry: 0.9, pose: 'sleep' },                    // by the fire
  { x: 5.5, y: 0.79, z: 1.0, ry: 2.2, pose: 'sleep', table: 'poker' },
  { x: -10.6, y: 0.76, z: 7.3, ry: -0.6, pose: 'sit', table: 'okey' },
  { x: -4.3, y: 1.1, z: -8.9, ry: 2.9, pose: 'sit' },                  // on the end of the bar
  { x: -2.2, y: 0, z: -2.5, ry: 1.7, pose: 'sit' },                    // in everybody's way
  { x: 10.8, y: 0, z: 3.2, ry: -2, pose: 'sit' },
  { x: -9.6, y: 0, z: 15.5, ry: 0.4, pose: 'sit' },                    // watching who comes in
  { x: -22.5, y: 0, z: -2, ry: 1, pose: 'sleep' },                     // the Games Room
  { x: -27.5, y: 0.87, z: -4.8, ry: 0.5, pose: 'sleep', table: 'pool' },
];
const SMOKE_ALARM = { x: 2, y: 4.57, z: 3 };
const UNDER_TABLES = [
  { x: -6.2, y: 0.01, z: 0.5, name: `the ${NAMES.tycoon} table` },
  { x: 6.2, y: 0.01, z: 0.5, name: 'the poker table' },
  { x: -10.6, y: 0.01, z: 7.3, name: 'the Okey table' },
  { x: 9.3, y: 0.01, z: 7.5, name: 'the Blackjack table' },
  { x: -19.4, y: 0.01, z: 7.4, name: `the ${NAMES.spy} table` },
  { x: -29, y: 0.01, z: 7.4, name: 'the Werewolf table' },
  { x: -28.6, y: 0.01, z: 19.2, name: `the ${NAMES.liars}` },
  { x: -27.5, y: 0.01, z: -4.8, name: 'the pool table' },
];
/** The areas of the club: the same boxes as in public/js/venueLayout.js (test/venue.mjs compares them). */
const AREAS = {
  main: { x0: -15, x1: 15, z0: -11, z1: 11 },
  games: { x0: -35, x1: -15.3, z0: -11, z1: 1.85 },
  back: { x0: -35, x1: -15.3, z0: 2.15, z1: 12.85 },
  liars: { x0: -35, x1: -15.3, z0: 13.15, z1: 25 },
  entrance: { x0: -15, x1: -3.15, z0: 11.3, z1: 25 },
  hall: { x0: -2.85, x1: 2.85, z0: 11.3, z1: 19.85 },
  rest: { x0: -2.85, x1: 2.85, z0: 20.15, z1: 25 },
  vip: { x0: 3.15, x1: 15, z0: 11.3, z1: 25 },
};

/** The area a point is in (in a doorway: the nearer one). */
function areaAt(x, z) {
  let best = 'main';
  let bd = Infinity;
  Object.entries(AREAS).forEach(([k, A]) => {
    const d = Math.max(A.x0 - x, x - A.x1, 0) + Math.max(A.z0 - z, z - A.z1, 0);
    if (d < bd) { bd = d; best = k; }
  });
  return best;
}

/** Index of the nearest ashtray to (x, z) in the same area, and how far it is (horizontal metres). */
function nearestAshtray(x, z) {
  let best = -1;
  let dist = Infinity;
  const area = areaAt(x, z);
  ASHTRAYS.forEach((a, i) => {
    if (areaAt(a.x, a.z) !== area) return;
    const d = Math.hypot(a.x - x, a.z - z);
    if (d < dist) { dist = d; best = i; }
  });
  return { index: best, dist };
}

module.exports = { ASHTRAYS, FIREPLACE, WHEEL, CAT, CELL, LOCKER, FAME, SMOKE_ALARM, UNDER_TABLES, AREAS, areaAt, nearestAshtray };
