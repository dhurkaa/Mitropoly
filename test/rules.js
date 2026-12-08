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
/** Rent waits for the owner: collect it. */
const collect = (g) => { assert.strictEqual(g.phase, 'rent'); ok(g.act(g.rent.owner, 'rent', { collect: true })); };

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
  collect(g);
  assert.strictEqual(g.player('p0').cash, 1500 - 8, 'double rent 4*2');
  g.props[1].houses = 2; g.props[3].houses = 2; g.housesLeft -= 4;
  assert.strictEqual(g.rentFor(3), 60);
}
// 2. Stations scale with count
{
  const g = game([2, 3]); // -> 5 Friends
  [5, 15, 25].forEach((i) => { g.props[i].owner = 'p1'; });
  ok(g.act('p0', 'roll'));
  collect(g);
  assert.strictEqual(g.player('p0').cash, 1500 - 100);
}
// 3. Utility 4x / 10x dice
{
  const g = game([6, 6, 3, 2]); // doubles -> 12 Keku
  g.props[12].owner = 'p1';
  ok(g.act('p0', 'roll'));
  collect(g);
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
  collect(g);
  assert.strictEqual(g.debts.length, 1);
  ok(g.act('p0', 'bankrupt'));
  assert.strictEqual(g.props[1].owner, 'p1');
  assert.strictEqual(g.phase, 'over');
  assert.strictEqual(g.winner, 'p1');
}
// ---------- rent decision: the owner collects or lets it slide ----------
// 8. Collect
{
  const g = game([1, 2]);
  g.props[3].owner = 'p1';
  ok(g.act('p0', 'roll'));
  assert.strictEqual(g.phase, 'rent');
  assert.strictEqual(g.player('p0').cash, 1500, 'nothing taken before the owner decides');
  assert(!g.act('p0', 'endTurn').ok && !g.act('p0', 'roll').ok, 'the turn waits');
  assert(!g.act('p0', 'rent', { collect: false }).ok, 'only the owner decides');
  ok(g.act('p1', 'rent', { collect: true }));
  assert.strictEqual(g.player('p0').cash, 1496);
  assert.strictEqual(g.player('p1').cash, 1504);
  assert.strictEqual(g.phase, 'end');
}
// 9. Let it slide: no money moves, no debt, a 'waive' event for the toast and the wave
{
  const g = game([4, 5]); // -> 9 with a hotel
  g.props[9].owner = 'p1'; g.props[9].houses = 5; g.hotelsLeft -= 1;
  g.player('p0').cash = 100;
  ok(g.act('p0', 'roll'));
  ok(g.act('p1', 'rent', { collect: false }));
  assert.strictEqual(g.player('p0').cash, 100);
  assert.strictEqual(g.debts.length, 0, 'waived rent never creates a debt');
  const ev = g.events.find((e) => e.t === 'waive');
  assert(ev && ev.owner === 'p1' && ev.pid === 'p0' && ev.amount === 600);
  assert(g.log.some((l) => l.text === 'P1 let P0 off the hook (600 Maka).'));
  assert.strictEqual(g.phase, 'end');
}
// 10. Nobody answers: collected when the 8-second timer runs out
{
  let t = 0;
  const g = game([1, 2]);
  g.now = () => t;
  g.props[3].owner = 'p1';
  ok(g.act('p0', 'roll'));
  t += 7000; assert(!g.tick());
  assert.strictEqual(g.player('p0').cash, 1500);
  t += 1500; assert(g.tick());
  assert.strictEqual(g.player('p0').cash, 1496);
  assert.strictEqual(g.phase, 'end');
}
// 11. Owner disconnected: collected straight away (and if they drop while deciding)
{
  const g = game([1, 2]);
  g.isConnected = (id) => id !== 'p1';
  g.props[3].owner = 'p1';
  ok(g.act('p0', 'roll'));
  assert.strictEqual(g.phase, 'end');
  assert.strictEqual(g.player('p0').cash, 1496);
  const g2 = game([1, 2]);
  g2.props[3].owner = 'p1';
  ok(g2.act('p0', 'roll'));
  assert(g2.playerDisconnected('p1'));
  assert.strictEqual(g2.player('p0').cash, 1496);
}
// 12. "Free rent for…": no prompt, nothing paid; switching it off charges again
{
  const g = game([1, 2, 1, 2]);
  g.props[3].owner = 'p1';
  ok(g.act('p1', 'freeRent', { to: 'p0', on: true }));
  assert.deepStrictEqual(g.player('p1').freeRent, ['p0']);
  ok(g.act('p0', 'roll'));
  assert.strictEqual(g.phase, 'end');
  assert.strictEqual(g.player('p0').cash, 1500);
  assert(g.events.some((e) => e.t === 'waive' && e.auto));
  ok(g.act('p1', 'freeRent', { to: 'p0', on: false }));
  assert.deepStrictEqual(g.player('p1').freeRent, []);
  assert(!g.act('p1', 'freeRent', { to: 'p1', on: true }).ok, 'not for yourself');
}
// 13. Rent from a card: nearest station pays double, and still asks the owner first
{
  const g = game([3, 4]); // -> 7 Chance
  g.decks.chance = [4, ...g.decks.chance.filter((i) => i !== 4)]; // "Advance to the nearest Station… twice the rent"
  g.props[15].owner = 'p1';
  ok(g.act('p0', 'roll'));
  assert.strictEqual(g.player('p0').pos, 15);
  assert.strictEqual(g.phase, 'rent');
  assert.strictEqual(g.rent.amount, 50, '2 × 25');
  ok(g.act('p1', 'rent', { collect: true }));
  assert.strictEqual(g.player('p0').cash, 1450);
  // and waiving it works the same way
  const h = game([3, 4]);
  h.decks.chance = [4, ...h.decks.chance.filter((i) => i !== 4)];
  h.props[15].owner = 'p1';
  ok(h.act('p0', 'roll'));
  ok(h.act('p1', 'rent', { collect: false }));
  assert.strictEqual(h.player('p0').cash, 1500);
}
// 14. Doubles: after the decision you roll again
{
  const k = game([3, 3]); // doubles -> 6
  k.props[6].owner = 'p1';
  ok(k.act('p0', 'roll'));
  ok(k.act('p1', 'rent', { collect: true }));
  assert.strictEqual(k.phase, 'roll', 'doubles: roll again');
}
// 15. Owner goes bankrupt while deciding: the payer just carries on
{
  const g = game([1, 2], 3);
  g.props[3].owner = 'p1';
  ok(g.act('p0', 'roll'));
  ok(g.act('p1', 'bankrupt'));
  assert.strictEqual(g.rent, null);
  assert.strictEqual(g.phase, 'end');
  assert.strictEqual(g.player('p0').cash, 1500);
}
console.log('OK: rule checks passed (incl. rent decisions)');
