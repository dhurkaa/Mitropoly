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
  const g = game([1, 1]); // p0 rolls 2 -> Ura e Vogël
  g.props[1].owner = 'p1';
  g.props[2].owner = 'p1';
  ok(g.act('p0', 'roll'));
  collect(g);
  assert.strictEqual(g.player('p0').cash, 2000 - 12, 'double rent 6*2');
  g.props[1].houses = 2; g.props[2].houses = 2; g.housesLeft -= 4;
  assert.strictEqual(g.rentFor(2), 80);
}
// 2. Stations scale with count
{
  const g = game([2, 4]); // -> 6, a station
  [6, 16, 24].forEach((i) => { g.props[i].owner = 'p1'; });
  ok(g.act('p0', 'roll'));
  collect(g);
  assert.strictEqual(g.player('p0').cash, 2000 - 135);
}
// 3. Utility 5x / 13x dice
{
  const g = game([5, 6]); // -> 11
  g.player('p0').pos = 2; // -> 13, a utility
  g.props[13].owner = 'p1';
  ok(g.act('p0', 'roll'));
  collect(g);
  assert.strictEqual(g.player('p0').cash, 2000 - 55);
  g.props[27].owner = 'p1';
  assert.strictEqual(g.rentFor(13, { diceSum: 5 }), 65);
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
// 5. Jail: 3 failed rolls -> pay 75 and move
{
  const g = game([1, 2, 1, 2, 1, 2]);
  g.props.forEach((p) => { if (p) p.owner = 'p0'; });
  const p = g.player('p0');
  g.sendToJail(p);
  for (let t = 0; t < 3; t++) {
    g.turn = 0; g.phase = 'roll';
    ok(g.act('p0', 'roll'));
  }
  assert(!p.inJail && p.pos === 13 && p.cash === 1925, `jail exit ${p.pos} ${p.cash}`);
}
// 6. Even building + mortgage restrictions
{
  const g = game([]);
  [38, 39].forEach((i) => { g.props[i].owner = 'p0'; });
  ok(g.act('p0', 'build', { space: 38 }));
  assert(!g.act('p0', 'build', { space: 38 }).ok, 'uneven build blocked');
  assert(!g.act('p0', 'mortgage', { space: 39 }).ok, 'mortgage with buildings in set blocked');
  ok(g.act('p0', 'build', { space: 39 }));
  assert(!g.act('p0', 'sell', { space: 38 }).ok === false);
}
// 7. Debt -> bankruptcy transfers to creditor
{
  const g = game([3, 4]); // -> 7 Parku i Lumit
  g.props[7].owner = 'p1'; g.props[7].houses = 5; g.villasLeft -= 1;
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
  const g = game([1, 3]);
  g.props[4].owner = 'p1';
  ok(g.act('p0', 'roll'));
  assert.strictEqual(g.phase, 'rent');
  assert.strictEqual(g.player('p0').cash, 2000, 'nothing taken before the owner decides');
  assert(!g.act('p0', 'endTurn').ok && !g.act('p0', 'roll').ok, 'the turn waits');
  assert(!g.act('p0', 'rent', { collect: false }).ok, 'only the owner decides');
  ok(g.act('p1', 'rent', { collect: true }));
  assert.strictEqual(g.player('p0').cash, 1992);
  assert.strictEqual(g.player('p1').cash, 2008);
  assert.strictEqual(g.phase, 'end');
}
// 9. Let it slide: no money moves, no debt, a 'waive' event for the toast and the wave
{
  const g = game([3, 4]); // -> 7 with a villa
  g.props[7].owner = 'p1'; g.props[7].houses = 5; g.villasLeft -= 1;
  g.player('p0').cash = 100;
  ok(g.act('p0', 'roll'));
  ok(g.act('p1', 'rent', { collect: false }));
  assert.strictEqual(g.player('p0').cash, 100);
  assert.strictEqual(g.debts.length, 0, 'waived rent never creates a debt');
  const ev = g.events.find((e) => e.t === 'waive');
  assert(ev && ev.owner === 'p1' && ev.pid === 'p0' && ev.amount === 805);
  assert(g.log.some((l) => l.text === 'P1 let P0 off the hook (805 Maka).'));
  assert.strictEqual(g.phase, 'end');
}
// 10. Nobody answers: collected when the 8-second timer runs out
{
  let t = 0;
  const g = game([1, 3]);
  g.now = () => t;
  g.props[4].owner = 'p1';
  ok(g.act('p0', 'roll'));
  t += 7000; assert(!g.tick());
  assert.strictEqual(g.player('p0').cash, 2000);
  t += 2000; assert(g.tick());
  assert.strictEqual(g.player('p0').cash, 1992);
  assert.strictEqual(g.phase, 'end');
}
// 11. Owner disconnected: collected straight away (and if they drop while deciding)
{
  const g = game([1, 3]);
  g.isConnected = (id) => id !== 'p1';
  g.props[4].owner = 'p1';
  ok(g.act('p0', 'roll'));
  assert.strictEqual(g.phase, 'end');
  assert.strictEqual(g.player('p0').cash, 1992);
  const g2 = game([1, 3]);
  g2.props[4].owner = 'p1';
  ok(g2.act('p0', 'roll'));
  assert(g2.playerDisconnected('p1'));
  assert.strictEqual(g2.player('p0').cash, 1992);
}
// 12. "Free rent for…": no prompt, nothing paid; switching it off charges again
{
  const g = game([1, 3, 1, 2]);
  g.props[4].owner = 'p1';
  ok(g.act('p1', 'freeRent', { to: 'p0', on: true }));
  assert.deepStrictEqual(g.player('p1').freeRent, ['p0']);
  ok(g.act('p0', 'roll'));
  assert.strictEqual(g.phase, 'end');
  assert.strictEqual(g.player('p0').cash, 2000);
  assert(g.events.some((e) => e.t === 'waive' && e.auto));
  ok(g.act('p1', 'freeRent', { to: 'p0', on: false }));
  assert.deepStrictEqual(g.player('p1').freeRent, []);
  assert(!g.act('p1', 'freeRent', { to: 'p1', on: true }).ok, 'not for yourself');
}
// 13. Rent from a card: nearest station pays double, and still asks the owner first
{
  const g = game([1, 2]); // -> 3 FATI
  g.decks.fati = [3, ...g.decks.fati.filter((i) => i !== 3)]; // "the last bus is leaving… double"
  g.props[6].owner = 'p1';
  ok(g.act('p0', 'roll'));
  assert.strictEqual(g.player('p0').pos, 6);
  assert.strictEqual(g.phase, 'rent');
  assert.strictEqual(g.rent.amount, 70, '2 × 35');
  ok(g.act('p1', 'rent', { collect: true }));
  assert.strictEqual(g.player('p0').cash, 1930);
  // and waiving it works the same way
  const h = game([1, 2]);
  h.decks.fati = [3, ...h.decks.fati.filter((i) => i !== 3)];
  h.props[6].owner = 'p1';
  ok(h.act('p0', 'roll'));
  ok(h.act('p1', 'rent', { collect: false }));
  assert.strictEqual(h.player('p0').cash, 2000);
}
// 14. Doubles: after the decision you roll again
{
  const k = game([2, 2]); // doubles -> 4
  k.props[4].owner = 'p1';
  ok(k.act('p0', 'roll'));
  ok(k.act('p1', 'rent', { collect: true }));
  assert.strictEqual(k.phase, 'roll', 'doubles: roll again');
}
// 15. Owner goes bankrupt while deciding: the payer just carries on
{
  const g = game([1, 3], 3);
  g.props[4].owner = 'p1';
  ok(g.act('p0', 'roll'));
  ok(g.act('p1', 'bankrupt'));
  assert.strictEqual(g.rent, null);
  assert.strictEqual(g.phase, 'end');
  assert.strictEqual(g.player('p0').cash, 2000);
}
// 16. The cards: each of them does what it says, on any space it can be drawn on
{
  const B = require('../server/game/board');
  const { FATI, KASA } = require('../server/game/cards');
  assert(FATI.length >= 16 && KASA.length >= 16, 'at least 16 in each deck');
  assert.strictEqual(new Set([...FATI, ...KASA].map((c) => c.text)).size, FATI.length + KASA.length, 'no card twice');
  const draw = (deck, k, pos, before = () => {}) => {
    const g = game([2, 3], 3);
    const p = g.player('p0');
    p.pos = pos;
    before(g);
    g.decks[deck] = [k, ...g.decks[deck].filter((i) => i !== k)];
    g.drawCard(p, deck);
    return { g, p };
  };
  const at = (type) => B.SPACES.filter((s) => s.type === type).map((s) => s.index);
  [['fati', FATI], ['kasa', KASA]].forEach(([deck, cards]) => cards.forEach((c, k) => at(deck).forEach((pos) => {
    const { g, p } = draw(deck, k, pos);
    const home = p.pos < pos && ['advance', 'nearest'].includes(c.kind) ? B.GO_SALARY : 0;
    if (c.kind === 'advance') { assert.strictEqual(p.pos, c.to); assert.strictEqual(p.cash, 2000 + home); }
    if (c.kind === 'nearest') { assert.strictEqual(B.SPACES[p.pos].group, c.group); assert.strictEqual(g.phase, 'buy'); assert.strictEqual(p.cash, 2000 + home); }
    if (c.kind === 'collect') assert.strictEqual(p.cash, 2000 + c.amount);
    if (c.kind === 'pay') assert.strictEqual(p.cash, 2000 - c.amount);
    if (c.kind === 'payEach') assert.strictEqual(p.cash, 2000 - 2 * c.amount);
    if (c.kind === 'collectEach') assert.strictEqual(p.cash, 2000 + 2 * c.amount);
    if (c.kind === 'pass') assert.deepStrictEqual(p.passes, [deck]);
    if (c.kind === 'jail') assert(p.inJail && p.pos === B.JAIL_INDEX && p.cash === 2000, 'no pay on the way');
    if (c.kind === 'back') assert.strictEqual(p.pos === B.JAIL_INDEX ? B.JAIL_INDEX : p.pos, (pos - c.n + 40) % 40);
    if (c.kind === 'forward') assert(g.events.some((e) => e.t === 'move' && e.to === (pos + c.n) % 40));
  })));
  // Repairs count the buildings; the colour card pays the ordinary rent.
  const rep = draw('fati', FATI.findIndex((c) => c.kind === 'repairs'), 3, (g) => { [1, 2].forEach((i) => { g.props[i].owner = 'p0'; }); g.props[1].houses = 3; g.props[2].houses = 5; });
  assert.strictEqual(rep.p.cash, 2000 - 3 * 35 - 130);
  const burek = draw('fati', FATI.findIndex((c) => c.group === 'orange'), 3, (g) => { g.props[17].owner = 'p1'; });
  assert.strictEqual(burek.g.rent.amount, 18, 'the ordinary rent');
  const dark = draw('fati', FATI.findIndex((c) => c.group === 'utility'), 3, (g) => { g.props[13].owner = 'p1'; });
  assert.strictEqual(dark.g.rent.amount, 13 * 5, '13 times the throw');
}
// 17. Mortgages by the table: 60% now, 66% to take it back, 6% for whoever receives it
{
  const g = game([]);
  g.props[18].owner = 'p0'; // 245
  ok(g.act('p0', 'mortgage', { space: 18 }));
  assert.strictEqual(g.player('p0').cash, 2147);
  ok(g.act('p0', 'proposeTrade', { to: 'p1', offer: { props: [18] }, request: {} }));
  ok(g.act('p1', 'acceptTrade', { id: g.trades[0].id }));
  assert.strictEqual(g.player('p1').cash, 1985, '6% of 245, rounded up');
  ok(g.act('p1', 'unmortgage', { space: 18 }));
  assert.strictEqual(g.player('p1').cash, 1985 - 162);
}
// 18. Our own layout: nothing stands where it does on the old boards everybody knows
{
  const B = require('../server/game/board');
  const where = (t) => B.SPACES.filter((s) => s.type === t).map((s) => s.index);
  [['fati', [7, 22, 36]], ['kasa', [2, 17, 33]], ['tax', [4, 38]], ['station', [5, 15, 25, 35]], ['utility', [12, 28]]].forEach(([t, old]) => assert(!where(t).some((i) => old.includes(i)), t));
  const n = (t) => where(t).length;
  assert.strictEqual(n('street') + n('station') + n('utility'), 28);
  assert.deepStrictEqual([n('station'), n('utility'), B.SPACES.length], [4, 2, 40]);
  Object.values(B.GROUPS).filter((g) => g.houseCost).forEach((g) => assert(g.houseCost > 0));
  B.SPACES.filter((s) => s.rent).forEach((s) => s.rent.forEach((r, k) => assert(k === 0 || r > s.rent[k - 1], s.name)));
}
console.log('OK: rule checks passed (incl. rent decisions, every card, mortgages, the layout)');
