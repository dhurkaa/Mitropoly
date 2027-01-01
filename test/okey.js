'use strict';
/* Okey: the okey from the indicator, hand checking, both scoring modes, private racks, and bot rounds. */
const assert = require('assert');
const R = require('../server/game/okeyRules');
const { OkeyTable, finishValue } = require('../server/game/okey');
const { RoomManager, tempFile, makeStore, makeRoom, join, silence } = require('./helpers');

silence();
const Y = 0, B = 1, K = 2, RED = 3;
/** Tile id: colour, number, copy (0/1). */
const T = (c, n, copy = 0) => copy * 52 + c * 13 + n - 1;
const ok = (r) => assert(r.ok, r.error);

// ---------------- the okey ----------------
assert.deepStrictEqual(R.okeyOf(T(B, 5)), { c: B, n: 6 });
assert.deepStrictEqual(R.okeyOf(T(RED, 13)), { c: RED, n: 1 }, '13 wraps to 1');
assert.deepStrictEqual(R.okeyOf(T(K, 1, 1)), { c: K, n: 2 });
{
  const okey = R.okeyOf(T(Y, 7));
  assert(R.isWild(T(Y, 8), okey) && R.isWild(T(Y, 8, 1), okey), 'both copies are wild');
  assert(!R.isWild(104, okey) && !R.isWild(105, okey), 'fake okeys are not wild');
  assert.deepStrictEqual(R.valueOf(104, okey), { c: Y, n: 8 }, 'a fake okey counts as the okey');
}
// A fake okey drawn as the indicator is put back and another one is flipped.
{
  let calls = 0;
  const g = new OkeyTable({ rng: () => 0.5, now: () => 0 });
  g.sit('a', 'A', 0); g.sit('b', 'B', 1);
  g.shuffle = (list) => { const a = list.filter((x) => x !== 104 && x !== 105); return [104, 105, ...a]; };
  g.rng = () => { calls += 1; return calls <= 1 ? 0 : calls <= 3 ? 0 : 0.5; }; // 1st: starter; next picks hit index 0 (fake) twice
  g.start('a', { mode: 'classic' });
  assert(!R.tile(g.round.indicator).fake, 'indicator is never a fake okey');
  assert.deepStrictEqual(g.round.okey, R.okeyOf(g.round.indicator));
}

// ---------------- groups ----------------
{
  const okey = { c: RED, n: 9 }; // red 9s are wild
  const W = T(RED, 9);
  assert(R.isRun([T(B, 3), T(B, 4), T(B, 5)], okey));
  assert(R.isRun([T(B, 3), W, T(B, 5)], okey), 'okey fills a gap');
  assert(R.isRun([W, T(B, 12), T(B, 13)], okey));
  assert(R.isRun([T(K, 12), T(K, 13), T(K, 1)], okey), '12-13-1 is a run');
  assert(!R.isRun([T(K, 13), T(K, 1), T(K, 2)], okey), '13-1-2 is not');
  assert(!R.isRun([T(K, 13), W, T(K, 2)], okey), 'not even with an okey');
  assert(!R.isRun([T(B, 3), T(K, 4), T(B, 5)], okey), 'one colour only');
  assert(!R.isRun([T(B, 3), T(B, 4)], okey), 'at least 3');
  assert(!R.isRun([T(B, 3), T(B, 3, 1), T(B, 4)], okey), 'no repeats');
  assert(R.isSet([T(Y, 7), T(B, 7), T(K, 7)], okey));
  assert(R.isSet([T(Y, 7), T(B, 7), T(K, 7), T(RED, 7)], okey));
  assert(R.isSet([T(Y, 7), W, T(K, 7)], okey), 'okey in a set');
  assert(!R.isSet([T(Y, 7), T(Y, 7, 1), T(K, 7)], okey), 'colours must differ');
  assert(!R.isSet([T(Y, 7), T(B, 7), T(K, 8)], okey));
  assert(!R.isSet([T(Y, 7), T(B, 7), T(K, 7), T(RED, 7), W], okey), 'at most 4');
  // Fake okey counts as red 9.
  assert(R.isRun([T(RED, 8), 104, T(RED, 10)], okey), 'fake okey as its value in a run');
  assert(R.isSet([T(Y, 9), T(B, 9), 105], okey), 'fake okey as its value in a set');
  assert(!R.isRun([T(B, 8), 104, T(B, 10)], okey), 'a fake okey is not wild');
  assert(R.isPair([T(B, 4), T(B, 4, 1)], okey));
  assert(R.isPair([T(B, 4), W], okey), 'okey completes a pair');
  assert(!R.isPair([T(B, 4), T(K, 4)], okey));
  assert(R.isPair([104, 105], okey), 'the two fake okeys are a pair');

  // Whole hands
  const good = [[T(B, 3), T(B, 4), T(B, 5)], [T(Y, 7), T(B, 7), T(K, 7), T(RED, 7)], [T(K, 11), T(K, 12), T(K, 13), T(K, 1)], [W, T(Y, 2), T(Y, 3)]];
  assert.deepStrictEqual(R.checkHand(good, okey), { ok: true, kind: 'normal', bad: [] });
  const bad = [[T(B, 3), T(B, 4), T(B, 6)], [T(Y, 7), T(B, 7), T(K, 7), T(RED, 7)], [T(K, 12), T(K, 13), T(K, 1), T(K, 2)], [W, T(Y, 2), T(Y, 3)]];
  const res = R.checkHand(bad, okey);
  assert(!res.ok);
  assert.deepStrictEqual(res.bad, [0, 2], 'the wrong groups are reported');
  const pairs = [[T(Y, 1), T(Y, 1, 1)], [T(B, 5), T(B, 5, 1)], [T(K, 9), T(K, 9, 1)], [T(RED, 2), W], [T(Y, 12), T(Y, 12, 1)], [104, 105], [T(B, 13), T(B, 13, 1)]];
  assert.deepStrictEqual(R.checkHand(pairs, okey), { ok: true, kind: 'pairs', bad: [] });
  const notPairs = pairs.map((p, i) => (i === 2 ? [T(K, 9), T(K, 8)] : p));
  assert.deepStrictEqual(R.checkHand(notPairs, okey).bad, [2]);
  assert(!R.checkHand(good.slice(0, 3), okey).ok, '14 tiles needed');

  // Auto-arrange finds a winning layout when there is one.
  const flat = good.flat();
  const arr = R.arrangeRuns([...flat, T(RED, 5)], okey);
  assert.strictEqual(arr.groups.flat().length, 14);
  assert.deepStrictEqual(arr.rest, [T(RED, 5)]);
  assert(R.checkHand(arr.groups, okey).ok);
  const ap = R.arrangePairs([...pairs.flat(), T(K, 3)], okey);
  assert.strictEqual(ap.groups.length, 7);
  assert(R.checkHand(ap.groups, okey).ok);
  // Rack layout keeps groups apart.
  const rows = R.layoutRack(arr);
  assert.deepStrictEqual(R.groupsOfRow(rows[0]).concat(R.groupsOfRow(rows[1])).flat().sort(), [...flat, T(RED, 5)].sort());
}

// ---------------- scoring values ----------------
assert.deepStrictEqual(finishValue('normal', false), { points: 2, mult: 1 });
assert.deepStrictEqual(finishValue('normal', true), { points: 4, mult: 2 });
assert.deepStrictEqual(finishValue('pairs', false), { points: 4, mult: 2 });
assert.deepStrictEqual(finishValue('pairs', true), { points: 8, mult: 4 });

// ---------------- a table we can rig ----------------
function bank(start) {
  const bal = { ...start };
  return {
    bal,
    balance: (id) => bal[id],
    take: (id, n) => { const t = Math.min(n, bal[id]); bal[id] -= t; return t; },
    give: (id, n) => { bal[id] += n; },
  };
}
/** A round where seat 0 (a) starts and holds `hand` (15 tiles); the indicator is `ind`. */
function rigged({ mode = 'classic', bet = 100, players = ['a', 'b', 'c', 'd'], hand, ind, bk }) {
  let t = 0;
  const g = new OkeyTable({ rng: () => 0, now: () => t, bank: bk });
  players.forEach((id, i) => g.sit(id, id.toUpperCase(), i));
  g.start('a', { mode, bet });
  // Rebuild round 1 with our own tiles.
  const r = g.round;
  const all = Array.from({ length: R.TILE_COUNT }, (_, i) => i).filter((x) => x !== ind && !hand.includes(x));
  r.indicator = ind;
  r.okey = R.okeyOf(ind);
  r.turn = 0;
  r.step = 'discard';
  r.hands = { 0: [...hand] };
  players.slice(1).forEach((_, k) => { r.hands[k + 1] = all.splice(0, 14); });
  r.pile = all;
  g.game.starter = 0;
  return { g, tick: (ms) => { t += ms; return g.tick(); }, setT: (v) => { t = v; } };
}
const okeyRed9 = T(RED, 8); // indicator red 8 → red 9 is wild
const W1 = T(RED, 9);
const HAND = [T(B, 3), T(B, 4), T(B, 5), T(Y, 7), T(B, 7), T(K, 7), T(RED, 7), T(K, 11), T(K, 12), T(K, 13), T(K, 1), T(Y, 1), T(Y, 2), T(Y, 3)];

// Normal finish, classic: everyone else −2.
{
  const { g } = rigged({ hand: [...HAND, T(RED, 5)], ind: okeyRed9 });
  const groups = [HAND.slice(0, 3), HAND.slice(3, 7), HAND.slice(7, 11), HAND.slice(11)];
  const wrong = g.act('a', 'finish', { tile: T(RED, 5), groups: [HAND.slice(0, 2), HAND.slice(2, 7), HAND.slice(7, 11), HAND.slice(11)] });
  assert(!wrong.ok && wrong.bad.includes(0), 'invalid finish refused with the bad groups');
  assert.strictEqual(g.phase, 'playing', 'no penalty: still playing');
  assert(!g.act('a', 'finish', { tile: T(RED, 5), groups: [HAND.slice(0, 3), HAND.slice(3, 7)] }).ok, 'must use all 14');
  ok(g.act('a', 'finish', { tile: T(RED, 5), groups }));
  assert.strictEqual(g.round.result.kind, 'normal');
  assert.strictEqual(g.round.result.okeyFinish, false);
  assert.deepStrictEqual(g.game.scores, { a: 20, b: 18, c: 18, d: 18 });
}
// Okey finish (last tile is an okey): −4.
{
  const { g } = rigged({ hand: [...HAND, W1], ind: okeyRed9 });
  ok(g.act('a', 'finish', { tile: W1, groups: [HAND.slice(0, 3), HAND.slice(3, 7), HAND.slice(7, 11), HAND.slice(11)] }));
  assert.strictEqual(g.round.result.okeyFinish, true);
  assert.deepStrictEqual(g.game.scores, { a: 20, b: 16, c: 16, d: 16 });
}
const PAIRS = [T(Y, 1), T(Y, 1, 1), T(B, 5), T(B, 5, 1), T(K, 9), T(K, 9, 1), T(RED, 2), T(RED, 2, 1), T(Y, 12), T(Y, 12, 1), 104, 105, T(B, 13), T(B, 13, 1)];
const pairGroups = Array.from({ length: 7 }, (_, i) => PAIRS.slice(i * 2, i * 2 + 2));
// Pairs: −4; pairs ending with an okey: −8.
{
  const { g } = rigged({ hand: [...PAIRS, T(K, 3)], ind: okeyRed9 });
  ok(g.act('a', 'finish', { tile: T(K, 3), groups: pairGroups }));
  assert.strictEqual(g.round.result.kind, 'pairs');
  assert.deepStrictEqual(g.game.scores, { a: 20, b: 16, c: 16, d: 16 });
  const h = rigged({ hand: [...PAIRS, W1], ind: okeyRed9 }).g;
  ok(h.act('a', 'finish', { tile: W1, groups: pairGroups }));
  assert.deepStrictEqual(h.game.scores, { a: 20, b: 12, c: 12, d: 12 });
}
// Showing the indicator: first turn only, everyone else −1 (classic) / 25% of the bet (Maka).
{
  const twin = T(RED, 8, 1);
  const hand = [...HAND.slice(0, 14), twin];
  const { g } = rigged({ hand, ind: okeyRed9 });
  assert(g.snapshot('a').round.canShow);
  assert(!g.snapshot('b').round.canShow);
  ok(g.act('a', 'show'));
  assert.deepStrictEqual(g.game.scores, { a: 20, b: 19, c: 19, d: 19 });
  assert(!g.act('a', 'show').ok, 'only once');
  ok(g.act('a', 'discard', { tile: twin }));
  const bk = bank({ a: 1000, b: 1000, c: 1000, d: 1000 });
  const m = rigged({ mode: 'maka', bet: 100, hand, ind: okeyRed9, bk }).g;
  ok(m.act('a', 'show'));
  assert.deepStrictEqual(bk.bal, { a: 900 + 75, b: 875, c: 875, d: 875 }, 'bet in, plus 25 from each');
  ok(m.act('a', 'discard', { tile: T(B, 3) }));
  assert(!m.act('b', 'show').ok);
}
// Okey 101: the winner takes the pot; losers pay extra for special finishes.
{
  const bk = bank({ a: 1000, b: 1000, c: 1000, d: 1000 });
  const { g } = rigged({ mode: 'maka', bet: 100, hand: [...HAND, T(RED, 5)], ind: okeyRed9, bk });
  assert.strictEqual(g.round.pot, 400);
  ok(g.act('a', 'finish', { tile: T(RED, 5), groups: [HAND.slice(0, 3), HAND.slice(3, 7), HAND.slice(7, 11), HAND.slice(11)] }));
  assert.deepStrictEqual(bk.bal, { a: 1300, b: 900, c: 900, d: 900 });
  const bk2 = bank({ a: 1000, b: 1000, c: 1000, d: 1000 });
  const p = rigged({ mode: 'maka', bet: 100, hand: [...PAIRS, W1], ind: okeyRed9, bk: bk2 }).g;
  ok(p.act('a', 'finish', { tile: W1, groups: pairGroups }));
  assert.deepStrictEqual(bk2.bal, { a: 1000 + 1200, b: 600, c: 600, d: 600 }, 'pairs + okey finish: ×4');
  const bk3 = bank({ a: 1000, b: 1000, c: 1000, d: 1000 });
  const o = rigged({ mode: 'maka', bet: 100, hand: [...HAND, W1], ind: okeyRed9, bk: bk3 }).g;
  ok(o.act('a', 'finish', { tile: W1, groups: [HAND.slice(0, 3), HAND.slice(3, 7), HAND.slice(7, 11), HAND.slice(11)] }));
  assert.deepStrictEqual(bk3.bal, { a: 1600, b: 800, c: 800, d: 800 }, 'okey finish: ×2');
}
// Empty pile: no winner, Maka bets come back.
{
  const bk = bank({ a: 500, b: 500 });
  const { g } = rigged({ mode: 'maka', bet: 50, players: ['a', 'b'], hand: [...HAND, T(RED, 5)], ind: okeyRed9, bk });
  g.round.pile = [g.round.pile[0]];
  ok(g.act('a', 'discard', { tile: T(RED, 5) }));
  ok(g.act('b', 'draw', { from: 'pile' }));
  ok(g.act('b', 'discard', { tile: g.round.hands[1][0] }));
  assert.strictEqual(g.phase, 'between');
  assert.strictEqual(g.round.result.winner, null);
  assert.deepStrictEqual(bk.bal, { a: 500, b: 500 });
  const c = rigged({ players: ['a', 'b'], hand: [...HAND, T(RED, 5)], ind: okeyRed9 }).g;
  c.round.pile = [];
  ok(c.act('a', 'discard', { tile: T(RED, 5) }));
  assert.deepStrictEqual(c.game.scores, { a: 20, b: 20 }, 'classic: nobody loses points');
}
// Turn order, taking from the left, the 20-second timer.
{
  const { g, tick } = rigged({ players: ['a', 'b', 'c'], hand: [...HAND, T(RED, 5)], ind: okeyRed9 });
  ok(g.act('a', 'discard', { tile: T(RED, 5) }));
  assert.strictEqual(g.round.turn, 1, 'to the right');
  assert(!g.act('c', 'draw', {}).ok, 'not your turn');
  ok(g.act('b', 'draw', { from: 'left' }));
  assert(g.round.hands[1].includes(T(RED, 5)), "took a's discard");
  assert(!g.act('b', 'draw', {}).ok, 'one draw per turn');
  const before = g.round.hands[1].length;
  tick(21000);
  assert.strictEqual(g.round.hands[1].length, before - 1, 'timer discards for you');
  assert.strictEqual(g.round.turn, 2);
  tick(21000); // c: draws from the pile and discards it
  assert.strictEqual(g.round.hands[2].length, 14);
  assert.strictEqual(g.round.turn, 0);
  ok(g.act('a', 'draw', { from: 'left' })); // c is on a's left
  assert(!g.act('a', 'draw', { from: 'left' }).ok);
}
// Classic game ends when someone is at 0 or below; highest score wins.
{
  const { g } = rigged({ players: ['a', 'b'], hand: [...PAIRS, W1], ind: okeyRed9 });
  g.game.scores.b = 5;
  ok(g.act('a', 'finish', { tile: W1, groups: pairGroups }));
  assert.strictEqual(g.phase, 'over');
  assert.strictEqual(g.winner, 'a');
}

// ---------------- racks are private ----------------
(async () => {
  const store = await makeStore(tempFile('okey'));
  const sent = [];
  const io = { to: (to) => ({ emit: (ev, data) => sent.push({ to, ev, data }) }) };
  const manager = new RoomManager(io, store);
  const clock = { t: 0 };
  const room = makeRoom(manager, {}, clock);
  ['ann_00001', 'bob_00001', 'cat_00001'].forEach((id) => join(room, id));
  await room.sit('ann_00001', 'okey', 0);
  await room.sit('bob_00001', 'okey', 1);
  room.okeyAct('ann_00001', 'start', { mode: 'classic' });
  const okeySent = sent.filter((m) => m.ev === 'okey');
  assert(okeySent.length >= 3);
  okeySent.forEach((m) => {
    const id = m.to.replace('sock-', '');
    const seat = room.okey.seatOf(id);
    const rack = m.data.round && m.data.round.rack;
    if (seat < 0) assert.strictEqual(rack, null, 'spectators get no rack');
    else assert.deepStrictEqual(rack, room.okey.round.hands[seat], 'only your own rack');
    const others = JSON.stringify(m.data).includes(JSON.stringify(room.okey.round.hands[seat === 0 ? 1 : 0]));
    assert(!others, "nobody receives someone else's rack");
  });
  assert(!sent.some((m) => m.to === room.channel && m.ev === 'okey'), 'never broadcast to the whole lobby');

  // ---------------- bots: 3000 rounds, in 5 parts of 600 that don't depend on each other ----------------
  // (`node test/okey.js 2`: only the second part; all.js runs them side by side.)
  const one = Number(process.argv[2]);
  for (const part of one ? [one] : [1, 2, 3, 4, 5]) {
  let seed = 7 * 9973 ** (part - 1) % 2147483647;
  const rng = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  let rounds = 0;
  let wins = 0;
  let empties = 0;
  const kinds = {};
  for (let game = 0; game < 400; game++) {
    let t = 0;
    const n = 2 + (game % 3);
    const ids = Array.from({ length: n }, (_, i) => `p${i}`);
    const maka = game % 2 === 1;
    const bk = bank(Object.fromEntries(ids.map((id) => [id, 2000 + Math.floor(rng() * 3000)])));
    const total = () => Object.values(bk.bal).reduce((a, b) => a + b, 0) + (g.round ? g.round.pot : 0);
    const g = new OkeyTable({ rng, now: () => t, bank: bk });
    ids.forEach((id, i) => g.sit(id, id, i));
    g.start('p0', { mode: maka ? 'maka' : 'classic', bet: [25, 50, 100][game % 3] });
    const money = total();
    let guard = 0;
    while (g.phase !== 'over' && guard++ < 4000 && rounds < 600) {
      if (g.phase === 'between') {
        t += 10000; g.tick();
        if (maka && g.game.roundNo >= 6) break;
        continue;
      }
      if (g.phase !== 'playing') break;
      const r = g.round;
      const all = g.allTiles();
      assert.strictEqual(all.length, R.TILE_COUNT, 'no tile lost');
      assert.strictEqual(new Set(all).size, R.TILE_COUNT, 'no tile duplicated');
      if (maka) assert.strictEqual(total(), money, 'Maka never created or lost');
      const seat = r.turn;
      const id = ids[seat];
      if (r.step === 'draw') {
        const left = r.discards[g.leftOf(seat)];
        const res = g.act(id, 'draw', { from: left.length && rng() < 0.3 ? 'left' : 'pile' });
        if (!res.ok) { t += 30000; g.tick(); continue; }
      }
      if (g.phase !== 'playing') continue;
      if (!r.played.includes(seat) && rng() < 0.5) g.act(id, 'show');
      const hand = r.hands[seat];
      // Smart-ish: finish when the rack arranges into 14 + 1, else throw a loose tile away.
      const arr = rng() < 0.6 ? R.arrangeRuns(hand, r.okey) : R.arrangePairs(hand, r.okey);
      const used = arr.groups.flat().length;
      if (used === 14 && arr.rest.length === 1 && (arr.groups.every((x) => x.length >= 3) || arr.groups.length === 7)) {
        ok(g.act(id, 'finish', { tile: arr.rest[0], groups: arr.groups }));
        rounds += 1; wins += 1;
        kinds[`${r.result.kind}${r.result.okeyFinish ? '+okey' : ''}`] = (kinds[`${r.result.kind}${r.result.okeyFinish ? '+okey' : ''}`] || 0) + 1;
        continue;
      }
      if (rng() < 0.03) { t += 21000; g.tick(); } else {
        const loose = arr.rest.filter((x) => !R.isWild(x, r.okey));
        const pick = loose.length ? loose[Math.floor(rng() * loose.length)] : hand[Math.floor(rng() * hand.length)];
        ok(g.act(id, 'discard', { tile: pick }));
      }
      if (g.phase === 'between' && r.result && r.result.winner === null) { rounds += 1; empties += 1; }
    }
    if (maka) assert.strictEqual(Object.values(bk.bal).reduce((a, b) => a + b, 0) + (g.round ? g.round.pot : 0), money, 'Maka conserved at the end');
    if (rounds >= 600) break;
  }
  assert(rounds >= 600 && wins > 20, `bots should finish sometimes (${wins} of ${rounds})`);
  console.log(`OK: Okey rules, scoring, private racks and ${rounds} bot rounds, part ${part} (${wins} won: ${JSON.stringify(kinds)}, ${empties} ran out of tiles); tiles and Maka conserved.`);
  }
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
