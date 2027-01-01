/**
 * What hands do at the newer tables, for the dealer and for players: chips, cards, pointing, the
 * little cup of chili (or water). avatar.js calls pose(name, …) while such an action runs.
 *
 * u: 0 → 1 through the action; k: seconds; mixW(joint, x, y, z, weight) blends towards a pose;
 * bump(u, a, b, c, d): 0 → 1 between a and b, back to 0 between c and d. dir: −1 (their left) … 1.
 */
const DOWN = Math.PI; // palm to the table (avatar.js turns the hand over)
export const TABLE_POSES = {
  // ---- a police raid ----
  innocent(u, k, mixW, bump) { // hands behind the back, eyes on the ceiling, whistling
    const w = bump(u, 0, 0.06, 0.92, 1);
    mixW('shL', -0.5, 0, -0.12, w); mixW('shR', -0.5, 0, 0.12, w); mixW('elL', 0.55, -0.9, 0, w); mixW('elR', 0.55, 0.9, 0, w);
    mixW('spine', 0.12, Math.sin(k * 1.6) * 0.08, 0, w); mixW('neck', -0.5, Math.sin(k * 0.9) * 0.45, Math.sin(k * 1.6) * 0.07, w);
  },
  cuffed(u, k, mixW, bump) { // wrists together in front, head down
    const w = bump(u, 0, 0.06, 0.94, 1);
    mixW('shL', 0.5, 0, 0.22, w); mixW('shR', 0.5, 0, -0.22, w); mixW('elL', 0.75, 0.25, 0, w); mixW('elR', 0.75, -0.25, 0, w);
    mixW('neck', 0.15, Math.sin(k * 1.1) * 0.2, 0, w);
  },
  startled(u, k, mixW, bump) { // woken up: a jump, hands up
    const w = bump(u, 0, 0.12, 0.45, 1);
    mixW('shL', 1.1, 0, -0.7, w); mixW('shR', 1.1, 0, 0.7, w); mixW('elL', 1.5, 0, 0, w); mixW('elR', 1.5, 0, 0, w);
    mixW('spine', -0.22, 0, 0, w); mixW('neck', -0.25, Math.sin(k * 30) * 0.12, 0, w);
  },
  hiccup(u, k, mixW, bump) { const w = bump(u, 0, 0.15, 0.3, 1); mixW('spine', -0.12, 0, 0, w); mixW('neck', -0.4, 0, 0.1, w); },
  // ---- the dealer (standing) ----
  deal(u, k, mixW, bump, dir) { // a card off the shoe with the left, out with the right
    const w = bump(u, 0, 0.25, 0.7, 1);
    const out = bump(u, 0.2, 0.55, 0.7, 1);
    mixW('shL', 0.8, 0.1, -0.3, w); mixW('elL', 0.85, 0.4, 0, w);
    mixW('shR', 0.75 + out * 0.4, -dir * 0.7 * out - 0.1, 0.12, w); mixW('elR', 1.05 - out * 0.85, 0, 0, w); mixW('handR', 0.5 - out * 0.7, DOWN, 0, w);
    mixW('spine', 0.36, -dir * 0.3 * out, 0, w); mixW('neck', -0.05, -dir * 0.35, 0, w);
  },
  sweep(u, k, mixW, bump, dir) { // both arms across the felt, then in
    const w = bump(u, 0, 0.18, 0.82, 1);
    const s = Math.cos(u * Math.PI) * (dir || 1);
    mixW('spine', 0.5, s * 0.4, 0, w);
    mixW('shL', 1.12, -s * 0.5, -0.12, w); mixW('shR', 1.12, -s * 0.5, 0.12, w);
    mixW('elL', 0.2, 0.2, 0, w); mixW('elR', 0.2, -0.2, 0, w); mixW('handL', 0.5, DOWN, 0, w); mixW('handR', 0.5, DOWN, 0, w);
    mixW('neck', 0.02, 0, 0, w);
  },
  push(u, k, mixW, bump, dir) { // a stack of chips out across the table
    const w = bump(u, 0, 0.2, 0.75, 1);
    const out = bump(u, 0.15, 0.6, 0.75, 1);
    mixW('spine', 0.28 + out * 0.2, -dir * 0.3, 0, w);
    mixW('shR', 0.75 + out * 0.45, -dir * 0.55, 0.1, w); mixW('elR', 1.1 - out * 0.95, -0.1, 0, w); mixW('handR', 0.35, DOWN, 0, w);
    mixW('neck', -0.05, -dir * 0.3, 0, w);
  },
  pull(u, k, mixW, bump, dir) { // reach out and bring something home
    const w = bump(u, 0, 0.2, 0.8, 1);
    const out = bump(u, 0.05, 0.3, 0.42, 0.75);
    mixW('spine', 0.3 + out * 0.2, -dir * 0.35 * out, 0, w);
    mixW('shR', 0.75 + out * 0.45, -dir * 0.6 * out, 0.1, w); mixW('elR', 1.1 - out * 0.95, -0.1, 0, w); mixW('handR', 0.5, DOWN, 0, w);
    mixW('neck', -0.05, -dir * 0.3 * out, 0, w);
  },
  shuffle(u, k, mixW, bump) { // riffle, bridge, riffle…
    const w = bump(u, 0, 0.08, 0.92, 1);
    const beat = Math.sin(k * 5.2);
    const fast = beat > 0 ? Math.sin(k * 46) * 0.06 : 0;
    mixW('spine', 0.4, 0, 0, w); mixW('neck', 0.1, 0, 0, w);
    mixW('shL', 0.72, 0.12, 0.12 - beat * 0.1, w); mixW('shR', 0.72, -0.12, -0.12 + beat * 0.1, w);
    mixW('elL', 0.95 + fast, 0.55, 0, w); mixW('elR', 0.95 - fast, -0.55, 0, w);
    mixW('handL', 0.3 + fast * 2, 0, 0.3, w); mixW('handR', 0.3 - fast * 2, 0, -0.3, w);
  },
  nomore(u, k, mixW, bump) { // a flat hand over the table: no more bets
    const w = bump(u, 0, 0.2, 0.8, 1);
    mixW('shR', 1.15, Math.sin(k * 7) * 0.55, 0.15, w); mixW('elR', 0.25, 0, 0, w); mixW('handR', 0.15, DOWN, 0, w);
    mixW('spine', 0.36, Math.sin(k * 7) * 0.12, 0, w);
  },
  point(u, k, mixW, bump, dir) {
    const w = bump(u, 0, 0.22, 0.75, 1);
    mixW('shR', 1.25, -dir * 0.75, 0.05, w); mixW('elR', 0.12, 0, 0, w); mixW('handR', -0.1, 0, 0, w);
    mixW('neck', -0.12, -dir * 0.5, 0, w); mixW('spine', 0.3, -dir * 0.2, 0, w);
  },
  hole(u, k, mixW, bump) { // lift a corner of the hole card and look
    const w = bump(u, 0, 0.2, 0.8, 1);
    mixW('spine', 0.6, 0, 0, w); mixW('neck', 0.3, 0, 0, w);
    mixW('shL', 0.7, 0.1, 0.1, w); mixW('elL', 0.9, 0.4, 0, w); mixW('shR', 0.7, -0.1, -0.1, w); mixW('elR', 0.95, -0.4, 0, w); mixW('handR', 0.5 - bump(u, 0.3, 0.45, 0.6, 0.75) * 0.8, DOWN, 0, w);
  },
  tap(u, k, mixW, bump) { // knock on the table: push, or thanks for a tip
    const w = bump(u, 0, 0.2, 0.8, 1);
    mixW('shR', 0.95, -0.05, 0.05, w); mixW('elR', 0.75 + Math.abs(Math.sin(k * 13)) * 0.22, 0, 0, w); mixW('handR', 0.7, DOWN, 0, w);
    mixW('neck', -0.05, 0, 0, w);
  },
  tidy(u, k, mixW, bump) { // straightens the deck
    const w = bump(u, 0, 0.2, 0.8, 1);
    mixW('spine', 0.38, 0.25, 0, w); mixW('neck', 0.12, 0.2, 0, w);
    mixW('shL', 0.85, 0.05, -0.2 + Math.sin(k * 6) * 0.05, w); mixW('elL', 0.75, 0.2, 0, w); mixW('shR', 0.85, 0.35, -0.12 - Math.sin(k * 6) * 0.05, w); mixW('elR', 0.75, -0.2, 0, w);
  },
  watch(u, k, mixW, bump) { // how long is this going to take?
    const w = bump(u, 0, 0.25, 0.75, 1);
    mixW('shL', 0.55, 0.5, -0.05, w); mixW('elL', 1.65, 0.6, 0, w); mixW('handL', 0.1, 0.6, 0, w);
    mixW('neck', 0.12, 0.35, 0, w);
  },
  slowclap(u, k, mixW, bump) {
    const w = bump(u, 0, 0.12, 0.88, 1);
    const c = Math.abs(Math.sin(k * 3.2));
    mixW('shL', 0.75, 0, 0.05 - c * 0.22, w); mixW('shR', 0.75, 0, -0.05 + c * 0.22, w); mixW('elL', 1.3, 0.35, 0, w); mixW('elR', 1.3, -0.35, 0, w);
    mixW('neck', -0.4, 0, 0, w);
  },
  // ---- players (seated) ----
  chipsIn(u, k, mixW, bump) { TABLE_POSES.push(u, k, mixW, bump, 0); },
  chipsHome(u, k, mixW, bump) { // both hands round the winnings
    const w = bump(u, 0, 0.3, 0.7, 1);
    const home = bump(u, 0.35, 0.75, 0.9, 1);
    mixW('spine', 0.42 - home * 0.2, 0, 0, w);
    mixW('shL', 1.2 - home * 0.35, 0.1, 0, w); mixW('shR', 1.2 - home * 0.35, -0.1, 0, w); mixW('elL', 0.3 + home * 0.6, 0.35, 0, w); mixW('elR', 0.3 + home * 0.6, -0.35, 0, w);
  },
  hit(u, k, mixW, bump) { // tap the felt
    const w = bump(u, 0, 0.2, 0.8, 1);
    mixW('shR', 1.1, 0, 0.1, w); mixW('elR', 0.42 + Math.abs(Math.sin(k * 12)) * 0.2, 0, 0, w); mixW('handR', 0.35, DOWN, 0, w);
  },
  stay(u, k, mixW, bump) { // a flat hand, waved
    const w = bump(u, 0, 0.2, 0.8, 1);
    mixW('shR', 1.2, Math.sin(k * 11) * 0.3, 0.12, w); mixW('elR', 0.4, 0, 0, w); mixW('handR', 0, DOWN, 0, w);
  },
  accuse(u, k, mixW, bump, dir) { // a finger across the table
    const w = bump(u, 0, 0.12, 0.88, 1);
    mixW('shR', 1.5, -dir * 1.1, 0, w); mixW('elR', 0.05, 0, 0, w); mixW('handR', -0.1, 0, 0, w);
    mixW('spine', 0.25, -dir * 0.35, 0, w); mixW('neck', -0.2, -dir * 0.3, 0, w);
  },
  slamTable(u, k, mixW, bump) { // "LIAR!"
    const up = bump(u, 0, 0.18, 0.26, 0.36);
    const w = bump(u, 0, 0.15, 0.8, 1);
    mixW('shR', 1.05 + up * 1.2, 0, 0.12, w); mixW('elR', 0.5 + up * 0.5, 0, 0, w); mixW('spine', 0.35 - up * 0.3, 0, 0, w); mixW('neck', -0.35, 0, 0, w);
  },
  shakeCup(u, k, mixW, bump) {
    const w = bump(u, 0, 0.12, 0.85, 1);
    mixW('shR', 1.05, Math.sin(k * 24) * 0.16, 0.1, w); mixW('elR', 0.75 + Math.cos(k * 24) * 0.14, 0, 0, w); mixW('handR', 0.5, 0, 0, w);
  },
  holdCup(u, k, mixW) { // a small cup in the fingers, looked at with suspicion
    const w = Math.min(1, k / 0.4);
    mixW('shR', 0.95, 0.05, -0.05, w); mixW('elR', 1.25 + Math.sin(k * 26) * 0.012, -0.25, 0, w); mixW('handR', 0.05, 0, 0, w);
    mixW('neck', 0.18, -0.08, 0, w); mixW('spine', 0.14, 0, 0, w);
  },
  cupUp(u, k, mixW) { // slowly to the lips, then bottoms up
    const up = Math.min(1, Math.max(0, (u - 0.15) / 0.6));
    const tip = Math.min(1, Math.max(0, (u - 0.8) / 0.14));
    const e = up * up * (3 - 2 * up);
    mixW('shR', 0.95 + e * 0.5, 0.05 + e * 0.1, -0.05 - e * 0.23, 1); mixW('elR', 1.25 + e * 0.7 + Math.sin(k * 26) * 0.014, -0.25, 0, 1); mixW('handR', 0.05 + e * 0.15, 0, 0, 1);
    mixW('neck', 0.18 - e * 0.1 - tip * 0.7, 0, 0, 1); mixW('spine', 0.14 - e * 0.1, 0, 0, 1);
  },
  burning(u, k, mixW, bump) { // it was the chili: a frozen moment, then hands flapping at an open mouth
    const w = bump(u, 0, 0.08, 0.95, 1);
    const fire = bump(u, 0.26, 0.34, 0.88, 0.96);
    const flap = Math.sin(k * 30) * 0.28 * fire;
    mixW('shL', 1.0 + fire * 0.35, 0, -0.35, w); mixW('shR', 1.0 + fire * 0.35, 0, 0.35, w); mixW('elL', 1.7 + flap, 0.3, 0, w); mixW('elR', 1.7 - flap, -0.3, 0, w);
    mixW('handL', flap, 0, 0, w); mixW('handR', -flap, 0, 0, w);
    mixW('spine', -0.05 + fire * 0.3, 0, 0, w); mixW('neck', -0.25, Math.sin(k * 9) * 0.35 * fire, 0, w);
  },
  phew(u, k, mixW, bump) { // it was water: the back of a hand across the forehead
    const w = bump(u, 0, 0.2, 0.75, 1);
    mixW('shR', 1.75, 0.2, -0.3 + Math.sin(k * 5) * 0.12, w); mixW('elR', 1.95, -0.3, 0, w); mixW('spine', 0.05, 0, 0, w); mixW('neck', -0.45, 0, 0, w);
  },
};

/** How far to the side something is, from someone at (x, z) looking along yaw: −1 (left) … 1 (right). */
export function side(from, yaw, to) {
  const a = Math.atan2(-(to.x - from.x), -(to.z - from.z)) - yaw;
  return Math.max(-1, Math.min(1, -Math.atan2(Math.sin(a), Math.cos(a)) / 1.1));
}
