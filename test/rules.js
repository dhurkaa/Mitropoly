'use strict';
/* Targeted rule checks with scripted dice. */
const assert = require('assert');
const { Game } = require('../server/game/engine');

function rigged(diceSeq) {
  // first rng() call picks the starting player (0 -> p0); dice values map to (v-1)/6 + tiny
  const vals = [0, ...diceSeq.map((v) => (v - 1) / 6 + 0.01)];
  let k = 0;
  return () => (k < vals.length ? vals[k++] : 0.5);
}
const mk = (dice, n = 2) => new Game(Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, seat: i })), { rng: rigged(dice) });
const ok = (r) => assert(r.ok, r.error);

// Card shuffles consume rng too — build games with rng that skips shuffle calls.
function game(dice, n = 2) {
  const g = mk([], n);
  const vals = dice.map((v) => (v - 1) / 6 + 0.01);
  let k = 0;
  g.rng = () => (k < vals.length ? vals[k++] : 0.5);
  g.turn = 0;
  return g;
}

// 1. Street rent doubles with a full set, houses use rent table
{
  const g = game([1, 2]); // p0 rolls 3 -> Vaganica (3)
  g.props[1].owner = 'p1';
  g.props[3].owner = 'p1';
  ok(g.act('p0', 'roll'));
  assert.strictEqual(g.player('p0').cash, 1500 - 8, 'double rent 4*2');
  g.props[1].houses = 2; g.props[3].houses = 2; g.housesLeft -= 4;
  assert.strictEqual(g.rentFor(3), 60);
}
// 2. Stations scale with count
{
  const g = game([2, 3]); // -> 5 Friends
  [5, 15, 25].forEach((i) => { g.props[i].owner = 'p1'; });
  ok(g.act('p0', 'roll'));
  assert.strictEqual(g.player('p0').cash, 1500 - 100);
}
// 3. Utility 4x / 10x dice
{
  const g = game([6, 6, 3, 2]); // doubles -> 12 Keku
  g.props[12].owner = 'p1';
  ok(g.act('p0', 'roll'));
  assert.strictEqual(g.player('p0').cash, 1500 - 48);
  g.props[28].owner = 'p1';
  assert.strictEqual(g.rentFor(12, { diceSum: 5 }), 50);
}
// 4. Three doubles -> jail
{
  const g = game([1, 1, 2, 2, 3, 3]);
  g.props.forEach((p) => { if (p) p.owner = 'p0'; }); // avoid buy prompts
  ok(g.act('p0', 'roll'));
  ok(g.act('p0', 'roll'));
  ok(g.act('p0', 'roll'));
  const p = g.player('p0');
  assert(p.inJail && p.pos === 10 && g.phase === 'end');
}
// 5. Jail: 3 failed rolls -> pay 50 and move
{
  const g = game([1, 2, 1, 2, 1, 2]);
  g.props.forEach((p) => { if (p) p.owner = 'p0'; });
  const p = g.player('p0');
  g.sendToJail(p);
  for (let t = 0; t < 3; t++) {
    g.turn = 0; g.phase = 'roll';
    ok(g.act('p0', 'roll'));
  }
  assert(!p.inJail && p.pos === 13 && p.cash === 1450, `jail exit ${p.pos} ${p.cash}`);
}
// 6. Even building + mortgage restrictions
{
  const g = game([]);
  [37, 39].forEach((i) => { g.props[i].owner = 'p0'; });
  ok(g.act('p0', 'build', { space: 37 }));
  assert(!g.act('p0', 'build', { space: 37 }).ok, 'uneven build blocked');
  assert(!g.act('p0', 'mortgage', { space: 39 }).ok, 'mortgage with buildings in set blocked');
  ok(g.act('p0', 'build', { space: 39 }));
  assert(!g.act('p0', 'sell', { space: 37 }).ok === false);
}
// 7. Debt -> bankruptcy transfers to creditor
{
  const g = game([4, 5]); // -> 9 Garazha e Akilit
  g.props[9].owner = 'p1'; g.props[9].houses = 5; g.hotelsLeft -= 1;
  g.player('p0').cash = 100;
  g.props[1].owner = 'p0';
  ok(g.act('p0', 'roll'));
  assert.strictEqual(g.debts.length, 1);
  ok(g.act('p0', 'bankrupt'));
  assert.strictEqual(g.props[1].owner, 'p1');
  assert.strictEqual(g.phase, 'over');
  assert.strictEqual(g.winner, 'p1');
}
console.log('OK: rule checks passed');
