'use strict';
/* Blackjack: totals, every action, insurance, payouts, the cut card, secrets, and Maka conserved over thousands of rounds. */
const assert = require('assert');
const { BlackjackTable, total, isBlackjack, callTotal, hint } = require('../server/game/blackjack');

const ok = (r) => assert(r.ok, r.error);
const no = (r, re) => { assert(!r.ok, 'should be refused'); if (re) assert(re.test(r.error), r.error); };

assert.deepStrictEqual(total(['As', '6d']), { total: 17, soft: true });
assert.deepStrictEqual(total(['As', '6d', 'Th']), { total: 17, soft: false });
assert.deepStrictEqual(total(['As', 'Ad', '9h']), { total: 21, soft: true });
assert(isBlackjack(['As', 'Kd']) && !isBlackjack(['7s', '7d', '7h']));
assert.strictEqual(callTotal(['As', '6d']), 'Soft 17');
assert.strictEqual(callTotal(['Ks', 'Qd']), 'Twenty');
assert.strictEqual(callTotal(['Ks', 'Qd', '5d']), 'Bust!');

/** A table with a bank we can check and a shoe we stack: cards come out in the order given. */
function table({ cards = [], seats = 1, chips = 1000, ...conf } = {}) {
  const clock = { t: 1000 };
  const wallet = {};
  let seed = 7;
  const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const g = new BlackjackTable({
    rng, now: () => clock.t,
    bank: {
      balance: (id) => wallet[id],
      take: (id, n) => { if (wallet[id] < n) throw new Error(`You need ${n} Maka`); wallet[id] -= n; },
      give: (id, n) => { assert(Number.isInteger(n) && n >= 0); wallet[id] += n; },
    },
  });
  g.configure({ skipShuffle: true, ...conf });
  for (let i = 0; i < seats; i++) { wallet[`p${i}`] = chips; g.sit(`p${i}`, `P${i}`, i); }
  g.stack = (list) => { g.shoe = [...Array(200).fill('2c'), ...list.slice().reverse()]; g.cutAt = 20; };
  if (cards.length) g.stack(cards);
  g.wait = () => { clock.t = Math.max(clock.t, g.readyAt); };
  g.go = (id, type, data) => { g.wait(); const r = g.act(id, type, data); g.wait(); return r; };
  g.end = () => { let n = 0; while (g.phase !== 'idle' && n++ < 50) { clock.t = Math.max(g.deadline, g.readyAt); g.tick(); } assert.strictEqual(g.phase, 'idle'); g.wait(); };
  g.open = (bets) => { bets.forEach((b, i) => ok(g.go(`p${i}`, 'bet', { amount: b }))); clock.t = g.deadline; g.tick(); };
  return { g, clock, wallet };
}

// Order: p0, dealer up, p0, dealer hole.
{ // a plain win, and the hole card is never sent early
  const { g, wallet } = table({ cards: ['Th', '9c', 'Ts', '8d'] });
  g.open([100]);
  assert.strictEqual(wallet.p0, 900, 'the bet leaves the wallet at once');
  const s = g.snapshot('p0');
  assert.deepStrictEqual(s.round.dealer, ['9c', null], 'hole card hidden');
  assert(!JSON.stringify(s).includes('8d'), 'the hole card is nowhere in the snapshot, events included');
  assert(!('shoe' in s) || typeof s.shoe === 'number', 'the shoe is only a fill level');
  no(g.act('p0', 'stand'), /moment/i); // decisions only once the cards have landed
  ok(g.go('p0', 'stand'));
  g.end();
  assert.strictEqual(wallet.p0, 1100);
}
{ // blackjack pays 3:2, rounded down
  const { g, wallet } = table({ cards: ['Ah', '9c', 'Ks', '8d'] });
  g.open([25]);
  g.end();
  assert.strictEqual(wallet.p0, 1000 + 37);
}
{ // push
  const { g, wallet } = table({ cards: ['Th', '9c', '9s', 'Td'] });
  g.open([50]); ok(g.go('p0', 'stand')); g.end();
  assert.strictEqual(wallet.p0, 1000);
}
{ // the dealer stands on soft 17
  const { g, wallet } = table({ cards: ['Th', '6c', '8s', 'Ad', '5h'] });
  g.open([50]); ok(g.go('p0', 'stand'));
  assert.strictEqual(g.round.dealer.length, 2);
  g.end();
  assert.strictEqual(wallet.p0, 1050);
}
{ // the dealer draws to 16; bust pays
  const { g, wallet } = table({ cards: ['Th', '6c', '2s', 'Td', 'Kh'] });
  g.open([50]); ok(g.go('p0', 'stand')); g.end();
  assert.strictEqual(wallet.p0, 1050);
}
{ // hit and bust: the turn is over at once, and the dealer doesn't draw for nobody
  const { g, wallet } = table({ cards: ['Th', '6c', '6s', 'Td', 'Kh', '9c'] });
  g.open([50]); ok(g.go('p0', 'hit'));
  assert.strictEqual(g.round.dealer.length, 2);
  g.end();
  assert.strictEqual(wallet.p0, 950);
}
{ // double: one card, double the money, both ways
  const { g, wallet } = table({ cards: ['6h', '6c', '5s', 'Td', 'Th', 'Kh'] });
  g.open([100]); ok(g.go('p0', 'double'));
  assert.strictEqual(wallet.p0, 800);
  assert(g.events.some((e) => e.t === 'card' && e.sideways));
  g.end();
  assert.strictEqual(wallet.p0, 1200);
}
{ // can't double what you can't pay
  const { g, wallet } = table({ cards: ['6h', '6c', '5s', 'Td'], chips: 150 });
  g.open([100]);
  no(g.go('p0', 'double'), /need/i);
  assert.strictEqual(wallet.p0, 50);
  assert.strictEqual(g.round.hands[0].bet, 100);
  ok(g.go('p0', 'stand'));
}
{ // split up to four hands, double after split; 21 after a split is not blackjack
  const { g, wallet } = table({ cards: ['8h', '6c', '8s', 'Td', /* split: */ '8d', /* again: */ '8c', /* again: */ '3c'] });
  g.open([100]);
  ok(g.go('p0', 'split')); // 8,8 | 8
  ok(g.go('p0', 'split')); // 8,8 | 8 | 8
  ok(g.go('p0', 'split')); // 8,3 | 8 | 8 | 8
  assert.strictEqual(g.round.hands.length, 4);
  assert.strictEqual(wallet.p0, 600);
  no(g.go('p0', 'surrender'), /can't/); // not after a split
  ok(g.go('p0', 'double'));             // double after split
  assert.strictEqual(wallet.p0, 500);
  const before = g.round.hands[1].cards.length;
  assert.strictEqual(before, 2, 'the next hand gets its second card');
  while (g.phase === 'playing' && g.round.turn >= 0 && !g.round.settled) ok(g.go('p0', 'stand'));
  g.end();
}
{ // a fifth hand is refused
  const { g } = table({ cards: ['8h', '6c', '8s', 'Td', '8d', '8c', '8h'] });
  g.open([10]);
  ok(g.go('p0', 'split')); ok(g.go('p0', 'split')); ok(g.go('p0', 'split'));
  no(g.go('p0', 'split'), /can't/);
}
{ // split aces: one card each, no more splitting, and A+K counts as 21, not blackjack
  const { g, wallet } = table({ cards: ['Ah', '6c', 'As', 'Td', 'Kh', 'Ad', '5h'] });
  g.open([100]);
  ok(g.go('p0', 'split'));
  assert(g.round.hands.every((h) => h.done && h.cards.length === 2), 'both hands are finished');
  assert.strictEqual(g.round.hands[0].result, 'push', '21 against the dealer 21');
  g.end();
  assert.strictEqual(wallet.p0, 1000 - 200 + 100);
}
{ // different ranks of the same value split; different values don't
  const { g } = table({ cards: ['Kh', '6c', 'Ts', 'Td'] });
  g.open([10]); assert(g.snapshot('p0').me.can.split);
  const b = table({ cards: ['Kh', '6c', '9s', 'Td'] }).g;
  b.open([10]); assert(!b.snapshot('p0').me.can.split);
}
{ // insurance pays 2:1 when the dealer has it
  const { g, wallet } = table({ cards: ['Th', 'Ac', '9s', 'Kd'] });
  g.open([100]);
  assert.strictEqual(g.phase, 'insurance');
  assert(!JSON.stringify(g.snapshot('p0')).includes('Kd'), 'still hidden while asking for insurance');
  no(g.go('p0', 'hit'), /turn/);
  ok(g.go('p0', 'insurance', { yes: true }));
  assert.strictEqual(wallet.p0, 850);
  g.end();
  assert.strictEqual(wallet.p0, 1000, 'lost 100, won 100');
}
{ // …and is lost when they don't
  const { g, wallet } = table({ cards: ['Th', 'Ac', '9s', '7d'] });
  g.open([100]); ok(g.go('p0', 'insurance', { yes: true })); ok(g.go('p0', 'stand')); g.end();
  assert.strictEqual(wallet.p0, 1000 - 50 + 100, '19 beats 18, the insurance is gone');
}
{ // a ten showing: the dealer checks, and a blackjack ends it before anyone can double
  const { g, wallet } = table({ cards: ['6h', 'Tc', '5s', 'Ad'] });
  g.open([100]);
  assert(g.round.settled && g.events.some((e) => e.t === 'peek'));
  g.end();
  assert.strictEqual(wallet.p0, 900);
}
{ // blackjack against blackjack is a push
  const { g, wallet } = table({ cards: ['Ah', 'Tc', 'Ks', 'Ad'] });
  g.open([100]); g.end();
  assert.strictEqual(wallet.p0, 1000);
}
{ // late surrender: half back; the host can turn it off
  const { g, wallet } = table({ cards: ['Th', 'Tc', '6s', '9d'] });
  g.open([101]); ok(g.go('p0', 'surrender')); g.end();
  assert.strictEqual(wallet.p0, 1000 - 101 + 50);
  const b = table({ cards: ['Th', 'Tc', '6s', '9d'], surrender: false }).g;
  b.open([100]); no(b.go('p0', 'surrender'), /can't/);
}
{ // limits, late bets, changing and taking back a bet
  const { g, wallet } = table({ min: 20, max: 200, seats: 2 });
  no(g.act('p0', 'bet', { amount: 10 }), /20 to 200/);
  no(g.act('p0', 'bet', { amount: 500 }), /20 to 200/);
  no(g.act('p0', 'bet', { amount: 'x' }));
  ok(g.act('p0', 'bet', { amount: 100 })); ok(g.act('p0', 'bet', { amount: 60 }));
  assert.strictEqual(wallet.p0, 940);
  ok(g.act('p0', 'unbet')); assert.strictEqual(wallet.p0, 1000);
  assert.strictEqual(g.phase, 'idle');
}
{ // timers: they start after the deal has landed; running out means stand
  const { g, clock } = table({ cards: ['5h', '6c', '5s', 'Td'], seats: 1 });
  g.open([10]);
  assert(Math.abs(g.deadline - (g.readyAt + 20000)) < 1, '20 s, counted from the last card');
  clock.t = g.deadline - 1; g.tick(); assert.strictEqual(g.round.turn, 0);
  clock.t = g.deadline; g.tick(); assert(g.round.settled);
}
{ // leaving mid-hand: it stands, and the winnings still arrive
  const { g, wallet } = table({ cards: ['Th', 'Ts', '6c', 'Tc', '9s', 'Td', 'Kc'], seats: 2 });
  g.open([100, 100]);
  g.wait(); g.leave('p0');
  assert.strictEqual(g.round.hands[g.round.turn].id, 'p1');
  ok(g.go('p1', 'stand')); g.end();
  assert.strictEqual(wallet.p0, 1100); assert.strictEqual(wallet.p1, 1100);
}
{ // a shuffle: a player cuts, then the first card is burned
  const { g, clock } = table({ skipShuffle: false });
  g.open([10]);
  assert.strictEqual(g.phase, 'cut');
  const who = g.cut.id;
  ok(g.go(who, 'cut', { at: 0.5 }));
  const order = g.events.map((e) => e.t);
  assert(order.indexOf('shuffle') < order.indexOf('cut') && order.indexOf('cut') < order.indexOf('burn') && order.indexOf('burn') < order.indexOf('card'));
  assert.strictEqual(g.cutAt, 78, 'three quarters are dealt before the next shuffle');
  assert.strictEqual(g.used.length + g.shoe.length + g.round.hands[0].cards.length + g.round.dealer.length, 312);
  clock.t += 1;
}
{ // fast is half the time
  const slow = table({ cards: ['Th', '9c', 'Ts', '8d'] }); slow.g.open([10]);
  const fast = table({ cards: ['Th', '9c', 'Ts', '8d'], speed: 'fast' }); fast.g.open([10]);
  const len = (x) => x.g.events.filter((e) => e.t === 'card' || e.t === 'hole').reduce((n, e) => n + e.dur, 0);
  assert(Math.abs(len(fast) / len(slow) - 0.5) < 0.02);
}
assert.strictEqual(hint({ cards: ['8h', '8s'] }, 'Tc', { split: true, surrender: false, double: true }), 'split');
assert.strictEqual(hint({ cards: ['Th', '6s'] }, 'Tc', { surrender: true }), 'surrender');
assert.strictEqual(hint({ cards: ['6h', '5s'] }, '6c', { double: true }), 'double');
assert.strictEqual(hint({ cards: ['Th', '2s'] }, '5c', {}), 'stand');

// ---------------- thousands of rounds with bots ----------------
{
  const { g, clock, wallet } = table({ seats: 7, chips: 1e7, skipShuffle: false });
  const start = 7e7;
  let seed = 99;
  const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  let house = 0; // what the players lost, counted from the hands themselves
  let shuffles = 0, splits = 0, bj = 0, put = 0;
  const rounds = 12000;
  let edgeHouse = 0; // the second half is played by the book: that shows whether the payouts are right
  g.onSettled = (list) => list.forEach((x) => { house += x.put - x.back; });
  for (let n = 0; n < rounds; n++) {
    const book = n >= rounds / 4;
    if (n === rounds / 4) edgeHouse = house;
    for (let i = 0; i < 7; i++) if (rnd() < 0.8 || i === 0) ok(g.go(`p${i}`, 'bet', { amount: book ? 100 : 10 + Math.floor(rnd() * 491) }));
    clock.t = g.deadline; g.tick();
    let guard = 0;
    while (g.phase !== 'idle') {
      assert(guard++ < 400, 'a round never hangs');
      g.wait();
      if (g.phase === 'cut') { shuffles++; ok(g.act(g.cut.id, 'cut', { at: rnd() })); } else if (g.phase === 'insurance') {
        g.round.hands.forEach((h) => { if (g.phase === 'insurance') g.act(h.id, 'insurance', { yes: !book && rnd() < 0.3 }); });
      } else if (g.phase === 'playing' && g.round.turn >= 0 && !g.round.settled) {
        const h = g.round.hands[g.round.turn];
        const s = g.snapshot(h.id);
        assert(s.me.can && s.round.dealer[1] === null);
        const can = Object.keys(s.me.can).filter((k) => s.me.can[k]);
        const what = book || rnd() < 0.5 ? s.me.hint : can[Math.floor(rnd() * can.length)];
        if (what === 'split') splits++;
        ok(g.act(h.id, what));
      } else { if (g.round && g.round.settled) bj += g.round.hands.filter((h) => h.result === 'blackjack').length; clock.t = Math.max(g.deadline, g.readyAt); g.tick(); }
      const count = g.shoe.length + g.used.length + (g.round && !g.round.paid ? g.round.hands.reduce((a, h) => a + h.cards.length, 0) + g.round.dealer.length : 0);
      if (count) assert.strictEqual(count, 312, 'no card appears or disappears');
    }
    if (book) put += new Set(g.round.hands.map((h) => h.id)).size * 100; // the first bets, as casinos count it
  }
  const sum = Object.values(wallet).reduce((a, b) => a + b, 0);
  assert.strictEqual(sum + house, start, 'every Maka is accounted for');
  const edge = (house - edgeHouse) / put;
  assert(edge > -0.015 && edge < 0.025, `the house edge of basic strategy is about 0.5%, this was ${edge}`);
  assert(shuffles > 100 && splits > 200 && bj > 500);
  console.log(`blackjack: ${rounds} rounds, ${shuffles} shoes, ${splits} splits, ${bj} blackjacks, house edge by the book ${(edge * 100).toFixed(2)}%`);
}
console.log('blackjack OK');
