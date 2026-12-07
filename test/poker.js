'use strict';
/* Poker evaluator checks + random-bot simulation with chip-conservation invariants. */
const assert = require('assert');
const { bestHand, compare } = require('../server/game/pokerEval');
const { PokerGame } = require('../server/game/poker');

// ---- evaluator ----
const H = (s) => bestHand(s.split(' '));
const order = [
  'As Ks Qs Js Ts 2d 3c', // royal
  '9h 8h 7h 6h 5h Ad Kc', // straight flush
  'Qc Qd Qh Qs 2d 3c 4h', // quads
  'Kc Kd Kh 2s 2d 9c 4h', // full house
  'Ah 9h 7h 4h 2h Kd Qc', // flush
  'Ad 2c 3h 4s 5d Kh 9c', // wheel straight
  '7c 7d 7h Ks 2d 9c 4h', // trips
  'Jc Jd 4h 4s 2d 9c Ah', // two pair
  'Tc Td 4h 3s 2d 9c Ah', // pair
  'Ac Kd 9h 7s 4d 3c 2h', // high card
];
const scores = order.map(H);
assert.strictEqual(scores[0].name, 'Royal Flush');
assert.strictEqual(scores[5].name, 'Straight');
assert.deepStrictEqual(scores[5].score, [4, 5]);
for (let i = 0; i < scores.length - 1; i++) assert(compare(scores[i].score, scores[i + 1].score) > 0, `order ${i}`);
assert(compare(H('Ah Ad Kc 7s 4d 3c 2h').score, H('Ah Ad Qc 7s 4d 3c 2h').score) > 0, 'kicker');
assert.strictEqual(compare(H('Ah Kd Qc Js Td 3c 2h').score, H('As Kc Qd Jh Tc 4c 2d').score), 0, 'split straight');

// ---- simulation ----
let seed = 7;
const rng = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
let clock = 0;
const now = () => clock;

let hands = 0;
let showdowns = 0;
let sidePots = 0;
for (let g = 0; g < 60; g++) {
  const game = new PokerGame({ buyIn: 200 + (g % 5) * 150, smallBlind: 5, bigBlind: 10, rng, now });
  const n = 2 + (g % 7);
  let bank = 0;
  for (let i = 0; i < n; i++) { game.sit(`p${i}`, `P${i}`, (i * 3) % 8, 100 + Math.floor(rng() * 900)); }
  bank = game.totalChips();
  let rebought = 0;
  let left = 0;
  for (let step = 0; step < 4000; step++) {
    clock += 1000;
    if (game.phase !== 'playing') {
      // busted players rebuy sometimes
      game.seats.forEach((s) => { if (s && s.chips === 0 && rng() < 0.5) { game.act(s.id, 'rebuy'); rebought += game.buyIn; } });
      if (game.tick() && game.phase === 'playing') hands++;
      continue;
    }
    const s = game.snapshot();
    const seat = s.seats[s.hand.toActSeat];
    const toCall = s.hand.currentBet - seat.bet;
    const r = rng();
    let res;
    if (r < 0.12) res = game.act(seat.id, 'fold');
    else if (r < 0.2) res = game.act(seat.id, 'allin');
    else if (r < 0.35) res = game.act(seat.id, 'raise', { to: s.hand.currentBet + Math.max(s.hand.minRaise, 10) * (1 + Math.floor(rng() * 3)) });
    else res = game.act(seat.id, toCall > 0 ? 'call' : 'check');
    if (!res.ok) res = game.act(seat.id, toCall > 0 ? 'call' : 'check');
    assert(res.ok, res.error);
    // occasional leave + rejoin
    if (rng() < 0.002) {
      const victim = game.seats.find((x) => x && rng() < 0.5);
      if (victim) { const id = victim.id; const seatIdx = game.seatOf(id); left += game.leave(id); const free = game.seats.findIndex((x) => !x); game.sit(id, id, free >= 0 ? free : seatIdx, 300); rebought += 300; }
    }
    const snap = game.snapshot();
    if (snap.hand && snap.hand.results && !snap.hand.results.byFold) { showdowns++; if (snap.hand.results.pots.length > 1) sidePots++; }
    assert.strictEqual(game.totalChips() + left, bank + rebought, 'chip conservation');
    game.seats.forEach((x) => x && assert(x.chips >= 0 && Number.isInteger(x.chips)));
  }
}
assert(hands > 500, `only ${hands} hands`);
console.log(`OK: poker evaluator + ${hands} simulated hands (${showdowns} showdown snapshots, ${sidePots} with side pots), chips conserved.`);

// ---- exact scenarios ----
{
  // Side pots: A(100) has the best hand, B(300) second, C(300) worst. All-in preflop.
  let t = 0;
  const g = new PokerGame({ smallBlind: 5, bigBlind: 10, now: () => t, rng: () => 0.5 });
  g.sit('A', 'A', 0, 100); g.sit('B', 'B', 1, 300); g.sit('C', 'C', 2, 300);
  t = 10000; g.tick();
  const hp = (id) => g.hand.players.find((p) => p.id === id);
  hp('A').hole = ['As', 'Ad']; hp('B').hole = ['Ks', 'Kd']; hp('C').hole = ['7c', '2h'];
  g.hand.deck = ['3h', '9d', '8s', 'Jc', '4c', 'Qh', '5s'].reverse().concat([]); // pops: 5s? -> reversed so pop gives last
  g.hand.deck = ['Qh', '4c', 'Jc', '8s', '9d', '3h']; // pop order: 3h 9d 8s Jc 4c
  let guard = 0;
  while (g.phase === 'playing' && guard++ < 20) { const s = g.snapshot(); g.act(s.seats[s.hand.toActSeat].id, 'allin'); }
  const r = g.hand.results;
  assert.strictEqual(r.pots.length, 2, 'two pots');
  assert.strictEqual(g.seats[0].chips, 300, 'A wins main pot 3x100');
  assert.strictEqual(g.seats[1].chips, 400, 'B wins side pot 2x200');
  assert.strictEqual(g.seats[2].chips, 0);
}
{
  // Heads-up: dealer posts SB and acts first preflop; BB gets the option after a limp.
  let t = 0;
  const g = new PokerGame({ smallBlind: 5, bigBlind: 10, now: () => t, rng: () => 0.3 });
  g.sit('X', 'X', 0, 500); g.sit('Y', 'Y', 4, 500);
  t = 10000; g.tick();
  const s = g.snapshot();
  assert.strictEqual(s.hand.sbSeat, s.dealer, 'dealer is SB heads-up');
  assert.strictEqual(s.hand.toActSeat, s.dealer, 'dealer acts first preflop');
  const sbId = s.seats[s.dealer].id;
  const bbId = sbId === 'X' ? 'Y' : 'X';
  assert(g.act(sbId, 'call').ok);
  assert.strictEqual(g.snapshot().hand.toActSeat, g.seatOf(bbId), 'BB has the option');
  assert(g.act(bbId, 'check').ok);
  assert.strictEqual(g.hand.street, 'flop');
  assert.strictEqual(g.snapshot().hand.toActSeat, g.seatOf(bbId), 'BB acts first post-flop heads-up');
  // Hidden cards: X can't see Y's hole cards.
  const view = g.snapshot('X');
  assert.deepStrictEqual(view.seats[g.seatOf('Y')].hole, ['??', '??']);
  assert.strictEqual(view.seats[g.seatOf('X')].hole.length, 2);
  assert.notStrictEqual(view.seats[g.seatOf('X')].hole[0], '??');
}
console.log('OK: side pots, heads-up order, BB option, hidden cards.');
