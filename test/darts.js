'use strict';
/* Darts: marks for every ring, 301/501 in/out options, Cricket and Cricket-Style 21 (incl. personal bests saved with the profile). */
const assert = require('assert');
const D = require('../server/game/dartsBoard');
const { DartsGame } = require('../server/game/darts');
const { RoomManager, fakeIo, tempFile, makeStore, makeRoom, join, silence } = require('./helpers');

silence();

// rng 0.25 → no random spread, and darts off the board stick in the wall.
const still = () => 0.25;
const at = (seg, ring = 'S') => ({ aim: D.pointOf(seg, ring), power: D.IDEAL_POWER, sway: { x: 0, y: 0 } });
const BULL = at(25, 'D');
const OUTER = at(25, 'S');
const WALL = { aim: { x: 0.6, y: 0 }, power: D.IDEAL_POWER };
const ok = (r) => { assert(r.ok, r.error); return r; };

/** A game with a controllable clock; ids are also names. */
function game(opts, ids, extra = {}) {
  const clock = { t: 0 };
  const g = new DartsGame({ rng: still, now: () => clock.t, ...extra });
  ok(g.act(ids[0], ids[0], 'create', opts));
  ids.slice(1).forEach((id) => ok(g.act(id, id, 'join')));
  ok(g.act(ids[0], ids[0], 'start'));
  const throwAs = (id, input) => ok(g.act(id, id, 'throw', input)).dart;
  /** Lets the darts come out so the next player can throw. */
  const pull = () => { clock.t += 3000; g.tick(); };
  return { g, clock, throwAs, pull, snap: () => g.snapshot().game };
}

(async () => {
  // ======================= marks for every ring =======================
  const mk = (input) => D.marksOf(D.resolveThrow(input, still));
  assert.strictEqual(mk(at(20, 'S')), 1, 'inner single = 1 mark');
  assert.strictEqual(mk(at(20, 'SO')), 1, 'outer single = 1 mark');
  assert.strictEqual(mk(at(20, 'D')), 2, 'double = 2 marks');
  assert.strictEqual(mk(at(20, 'T')), 3, 'treble = 3 marks');
  assert.strictEqual(mk(OUTER), 1, 'outer bull = 1 mark');
  assert.strictEqual(mk(BULL), 2, 'inner bull = 2 marks');
  assert.strictEqual(mk(WALL), 0, 'off the board = no marks');
  assert.strictEqual(D.marksOf({ ...D.scoreAt(0, D.R.doubleOut + 0.01), where: 'board' }), 0, 'outside the double ring = no marks');
  assert.strictEqual(D.marksOf({ ...D.scoreAt(0, 0.1), where: 'floor' }), 0, 'on the floor = no marks');
  assert.strictEqual(D.markNote(D.resolveThrow(at(20, 'T'), still)), 'T20 – 3 marks');
  assert.strictEqual(D.markNote(D.resolveThrow(at(17, 'D'), still)), 'D17 – 2 marks');
  assert.strictEqual(D.markNote(D.resolveThrow(BULL, still)), 'Bull – 2 marks');
  assert.strictEqual(D.markNote(D.resolveThrow(OUTER, still)), 'Outer bull – 1 mark');
  assert.strictEqual(D.markNote(D.resolveThrow(WALL, still)), 'Miss');
  assert.strictEqual(D.markNote(D.resolveThrow(at(5), still), false), '5 – no marks');
  // Points value: number × multiplier; bulls 25 / 50.
  assert.strictEqual(D.resolveThrow(at(20, 'T'), still).score, 60);
  assert.strictEqual(D.resolveThrow(at(18, 'D'), still).score, 36);
  assert.strictEqual(D.resolveThrow(OUTER, still).score, 25);
  assert.strictEqual(D.resolveThrow(BULL, still).score, 50);

  // ======================= 301 / 501: in and out options =======================
  {
    const { g, throwAs, pull } = game({ mode: '301', doubleIn: true, doubleOut: true }, ['x']);
    const p = g.game.players[0];
    assert.strictEqual(p.score, 301);
    throwAs('x', at(20, 'T'));
    assert.strictEqual(p.score, 301, 'double in: nothing counts before a double');
    assert.strictEqual(g.snapshot().game.hint, null, 'no checkout hint before the double');
    throwAs('x', at(10, 'D'));
    assert.strictEqual(p.score, 281, 'the opening double counts');
    throwAs('x', at(20, 'T'));
    assert.strictEqual(p.score, 221);
    pull();
    // A bust on the turn the player opened puts them back to "not in" too.
    p.score = 301; p.opened = false; g.game.turnStart = 301; g.game.turnOpened = false;
    throwAs('x', at(20, 'D'));
    assert(p.opened);
    p.score = 10; // pretend: then the next dart busts
    throwAs('x', at(20, 'T'));
    assert.strictEqual(p.score, 301);
    assert.strictEqual(p.opened, false, 'bust: back to not opened');
  }
  {
    const { g, throwAs } = game({ mode: '501', doubleIn: false, doubleOut: false }, ['x']);
    assert.strictEqual(g.snapshot().game.title, '501 · straight in/out');
    g.game.players[0].score = 1; g.game.turnStart = 1;
    throwAs('x', at(1));
    assert.strictEqual(g.game.winner, 'x', 'straight out: a single finishes');
  }

  // ======================= Cricket =======================
  {
    const { g, throwAs, pull, snap } = game({ mode: 'cricket', format: '1v1' }, ['a', 'b']);
    const A = g.game.sides[0];
    const B = g.game.sides[1];
    assert.strictEqual(snap().roundLimit, 20, 'default round limit: 20');
    // Closing with mixed darts: S20 + D20 = 3 marks, no points.
    let d = throwAs('a', at(20, 'S'));
    assert.strictEqual(d.note, '20 – 1 mark');
    assert.strictEqual(A.marks[20], 1);
    d = throwAs('a', at(20, 'D'));
    assert.strictEqual(A.marks[20], 3);
    assert.strictEqual(d.closed, 20);
    assert.strictEqual(A.points, 0, 'closing marks score nothing');
    // Points while the opponent is still open: T20 = 60.
    d = throwAs('a', at(20, 'T'));
    assert.strictEqual(A.points, 60);
    assert.strictEqual(d.note, 'T20 – 3 marks · +60');
    pull();
    // Non-targets count for nothing.
    d = throwAs('b', at(5, 'T'));
    assert.strictEqual(d.marks, 0);
    assert.strictEqual(d.note, 'T5 – no marks');
    // Overflow on the closing dart: with 1 mark on 19, T19 closes it and scores 19 for the extra mark.
    B.marks[19] = 1;
    d = throwAs('b', at(19, 'T'));
    assert.strictEqual(B.marks[19], 3);
    assert.strictEqual(B.points, 19, 'the closing dart scores its extra mark right away');
    // B closes 20 too: 20 is dead.
    d = throwAs('b', at(20, 'T'));
    assert.strictEqual(B.points, 19, 'closing scores nothing');
    assert.deepStrictEqual(snap().dead, [20], 'everyone closed 20: dead');
    pull();
    throwAs('a', at(20, 'T'));
    assert.strictEqual(A.points, 60, 'no points on a dead target');
    // Bull: outer 1, inner 2.
    throwAs('a', OUTER);
    throwAs('a', BULL);
    assert.strictEqual(A.marks[25], 3);
    pull();
    B.marks[25] = 3;
    throwAs('b', BULL);
    assert.strictEqual(B.points, 19, 'dead bull: nothing');
    // MPR: a threw 6 darts, counted marks 3 (20) + 3 (60 pts) + 3 (bull) = 9 → 4.5.
    const sa = snap().players.find((p) => p.id === 'a');
    assert.strictEqual(sa.mpr, 4.5);
  }
  {
    // Winning: everything closed AND points level or ahead.
    const { g, throwAs } = game({ mode: 'cricket', format: '1v1' }, ['a', 'b']);
    const [A, B] = g.game.sides;
    [20, 19, 18, 17, 16, 15].forEach((t) => { A.marks[t] = 3; });
    A.marks[25] = 2;
    B.points = 50;
    throwAs('a', OUTER);
    assert.strictEqual(A.marks[25], 3);
    assert.strictEqual(g.game.state, 'playing', 'closed everything but behind: no win yet');
    throwAs('a', at(19, 'T'));
    assert.strictEqual(A.points, 57);
    assert.strictEqual(g.game.winner, 'a', 'all closed and ahead: wins straight away');
    assert.deepStrictEqual(g.game.winners, ['a']);
  }
  {
    const { g, throwAs } = game({ mode: 'cricket', format: '1v1' }, ['a', 'b']);
    const [A, B] = g.game.sides;
    TARGETS().forEach((t) => { A.marks[t] = 3; });
    A.marks[15] = 2;
    A.points = 40; B.points = 40;
    throwAs('a', at(15));
    assert.strictEqual(g.game.winner, 'a', 'level on points is enough');
  }
  {
    // Round limit: after the last round, most points wins; level → most closed targets.
    const { g, throwAs, pull } = game({ mode: 'cricket', format: '1v1', rounds: 2 }, ['a', 'b']);
    const [A, B] = g.game.sides;
    for (let r = 0; r < 2; r++) {
      ['a', 'b'].forEach((id) => { for (let k = 0; k < 3; k++) throwAs(id, WALL); if (g.game.state === 'playing') pull(); });
      if (r === 0) { A.points = 30; B.points = 30; A.marks[20] = 3; }
    }
    assert.strictEqual(g.game.state, 'over', 'game over after the last round');
    assert.strictEqual(g.game.winner, 'a', 'level on points: more closed targets wins');
  }
  {
    const { g, throwAs, pull } = game({ mode: 'cricket', format: 'ffa', rounds: 1 }, ['a', 'b', 'c']);
    g.game.sides[1].points = 15;
    ['a', 'b'].forEach((id) => { for (let k = 0; k < 3; k++) throwAs(id, WALL); pull(); });
    assert.strictEqual(g.game.state, 'playing', 'the round is not over until the last player has thrown');
    for (let k = 0; k < 3; k++) throwAs('c', WALL);
    assert.strictEqual(g.game.winner, 'b', 'most points after the limit');
  }
  {
    // Free-for-all: points while ANY opponent is still open.
    const { g, throwAs } = game({ mode: 'cricket', format: 'ffa' }, ['a', 'b', 'c']);
    const [A, B] = g.game.sides;
    A.marks[18] = 3; B.marks[18] = 3;
    throwAs('a', at(18, 'D'));
    assert.strictEqual(A.points, 36, 'c still has 18 open');
    g.game.sides[2].marks[18] = 3;
    throwAs('a', at(18, 'D'));
    assert.strictEqual(A.points, 36, 'now it is dead');
    assert(!g.act('d', 'd', 'join').ok, 'started games take no one');
  }
  {
    // 2v2 teams: turns go A1, B1, A2, B2; partners share marks and points.
    const fees = { a: 100, b: 100, c: 100, d: 100 };
    const bank = { charge: (id, n) => { fees[id] -= n; }, give: (id, n) => { fees[id] += n; } };
    const clock = { t: 0 };
    const g = new DartsGame({ rng: still, now: () => clock.t, bank });
    ok(g.act('a', 'a', 'create', { mode: 'cricket', format: 'teams', fee: 10 }));
    ok(g.act('b', 'b', 'join'));
    ok(g.act('c', 'c', 'join'));
    assert(!g.act('a', 'a', 'start').ok, '2v2 needs 4 players');
    ok(g.act('d', 'd', 'join'));
    assert(!g.act('e', 'e', 'join').ok, 'full at 4');
    ok(g.act('a', 'a', 'start'));
    const s = g.snapshot().game;
    assert.deepStrictEqual(s.sides.map((x) => x.members), [['a', 'c'], ['b', 'd']]);
    const order = [];
    for (let k = 0; k < 5; k++) {
      const id = g.snapshot().game.turn;
      order.push(id);
      for (let n = 0; n < 3; n++) ok(g.act(id, id, 'throw', id === 'c' ? at(20, 'T') : WALL));
      clock.t += 3000; g.tick();
    }
    assert.deepStrictEqual(order, ['a', 'b', 'c', 'd', 'a'], 'A1, B1, A2, B2');
    assert.strictEqual(g.game.sides[0].marks[20], 3, "c's marks go to team A");
    assert.strictEqual(g.game.sides[0].points, 120);
    // Team A wins: both partners share the pot.
    TARGETS().forEach((t) => { g.game.sides[0].marks[t] = 3; });
    g.game.sides[0].marks[25] = 2;
    const id = g.snapshot().game.turn;
    assert.strictEqual(id, 'b');
    for (let n = 0; n < 3; n++) ok(g.act('b', 'b', 'throw', WALL));
    clock.t += 3000; g.tick();
    ok(g.act('c', 'c', 'throw', OUTER));
    assert.deepStrictEqual(g.game.winners, ['a', 'c']);
    assert.deepStrictEqual(fees, { a: 110, b: 90, c: 110, d: 90 }, 'the winning team splits the pot');
  }
  {
    const clock = { t: 0 };
    const h = new DartsGame({ rng: still, now: () => clock.t });
    ok(h.act('a', 'a', 'create', { mode: 'cricket', format: '1v1' }));
    assert(!h.act('a', 'a', 'start').ok, '1v1 needs 2 players');
  }

  // ======================= Cricket-Style 21 =======================
  {
    const { g, throwAs, pull, snap } = game({ mode: 'c21', style: 'solo' }, ['s']);
    const p = g.game.players[0];
    assert(!g.act('t', 't', 'join').ok, 'solo practice is one player');
    assert.strictEqual(snap().tip, 'Target: 20 (3 marks left)');
    // Only the current target counts; hits on later targets are ignored.
    let d = throwAs('s', at(19, 'T'));
    assert.strictEqual(d.marks, 0);
    assert.strictEqual(d.note, 'T19 – no marks');
    assert.strictEqual(p.left, 21);
    d = throwAs('s', at(20, 'D'));
    assert.strictEqual(p.left, 19);
    assert.strictEqual(snap().tip, 'Target: 20 (1 mark left)');
    // Extra marks don't carry over: T20 with 1 needed only completes 20.
    d = throwAs('s', at(20, 'T'));
    assert.strictEqual(d.marks, 1);
    assert.strictEqual(d.completed, 20);
    assert.deepStrictEqual(p.c21, [3, 0, 0, 0, 0, 0, 0]);
    assert.strictEqual(p.left, 18);
    pull();
    // The next target starts with the very next dart (here a new turn; same turn below).
    p.c21 = [3, 2, 0, 0, 0, 0, 0]; p.left = 16;
    throwAs('s', at(19, 'S'));
    throwAs('s', at(18, 'T'));
    assert.deepStrictEqual(p.c21, [3, 3, 3, 0, 0, 0, 0], '19 done, then 18 in the same turn');
    assert.strictEqual(p.left, 12);
    assert.strictEqual(snap().tip, 'Target: 17 (3 marks left)');
    throwAs('s', WALL);
    pull();
    // The countdown only reaches 0 after the bull.
    p.c21 = [3, 3, 3, 3, 3, 2, 0]; p.left = 4;
    throwAs('s', at(15, 'T'));
    assert.strictEqual(p.left, 3);
    assert.strictEqual(g.game.state, 'playing');
    throwAs('s', at(20, 'T'));
    assert.strictEqual(p.left, 3, '20 again is not the bull');
    throwAs('s', BULL);
    assert.strictEqual(p.left, 1, 'inner bull = 2 marks');
    assert.strictEqual(g.game.state, 'playing');
    pull();
    throwAs('s', OUTER);
    assert.strictEqual(p.left, 0);
    assert.strictEqual(g.game.state, 'over');
    assert.strictEqual(g.game.winner, 's');
    assert.strictEqual(g.snapshot().game.players[0].best, 10, 'personal best: fewest darts');
    assert.strictEqual(g.snapshot().game.players[0].hits[20].darts, 3);
    assert.strictEqual(g.snapshot().game.players[0].hits[20].hits, 2);
  }
  {
    // Race: players who finish in the same round all finish it; fewest darts wins.
    const { g, throwAs, pull } = game({ mode: 'c21', style: 'race' }, ['x', 'y', 'z']);
    const [x, y] = g.game.players;
    [x, y].forEach((p) => { p.c21 = [3, 3, 3, 3, 3, 3, 1]; p.left = 2; });
    x.thrown = 30; y.thrown = 27;
    throwAs('x', BULL);
    assert.strictEqual(x.finished, 31);
    assert.strictEqual(g.game.state, 'playing', 'the round is played out');
    assert(g.game.pullUntil, 'a finish ends the turn');
    pull();
    throwAs('y', WALL);
    throwAs('y', BULL);
    assert.strictEqual(y.finished, 29);
    pull();
    for (let k = 0; k < 3; k++) throwAs('z', at(20));
    assert.strictEqual(g.game.state, 'over');
    assert.strictEqual(g.game.winner, 'y', 'fewest darts wins');
  }
  {
    const { g, throwAs, pull } = game({ mode: 'c21', style: 'race' }, ['x', 'y']);
    const [x, y] = g.game.players;
    [x, y].forEach((p) => { p.c21 = [3, 3, 3, 3, 3, 3, 1]; p.left = 2; p.thrown = 9; });
    throwAs('x', BULL);
    pull();
    throwAs('y', BULL);
    assert.deepStrictEqual(g.game.winners, ['x', 'y'], 'same darts: a shared win');
    assert(/shared/.test(g.game.result));
  }
  {
    const h = new DartsGame({ rng: still });
    ok(h.act('x', 'x', 'create', { mode: 'c21', style: 'race' }));
    assert(!h.act('x', 'x', 'start').ok, 'a race needs 2 players');
  }

  // ======================= personal bests saved with the profile =======================
  {
    const file = tempFile('darts');
    let store = await makeStore(file);
    let manager = new RoomManager(fakeIo, store);
    const clock = { t: 1e12 };
    let room = makeRoom(manager, {}, clock);
    join(room, 'solo_00001', 'Solo');
    const playSolo = async (r, best) => {
      r.darts.rng = still;
      await r.dartsAct('solo_00001', 'create', { mode: 'c21', style: 'solo' });
      await r.dartsAct('solo_00001', 'start');
      const p = r.darts.game.players[0];
      p.c21 = [3, 3, 3, 3, 3, 3, 1]; p.left = 2; p.thrown = best - 1;
      await r.dartsAct('solo_00001', 'throw', BULL);
      assert.strictEqual(r.darts.game.state, 'over');
    };
    await playSolo(room, 40);
    assert.strictEqual(store.peek('solo_00001').darts21Best, 40);
    await playSolo(room, 45);
    assert.strictEqual(store.peek('solo_00001').darts21Best, 40, 'a worse run keeps the best');
    await playSolo(room, 33);
    assert.strictEqual(store.peek('solo_00001').darts21Best, 33);
    await store.flush();
    // Restart: the best is still there.
    store = await makeStore(file);
    manager = new RoomManager(fakeIo, store);
    room = makeRoom(manager, {}, clock);
    join(room, 'solo_00001', 'Solo');
    await room.loadWallet('solo_00001');
    await room.dartsAct('solo_00001', 'create', { mode: 'c21', style: 'solo' });
    assert.strictEqual(room.darts.snapshot().game.players[0].best, 33, 'reloaded with the profile');
  }

  console.log('OK: darts marks (every ring), 301/501 in/out, Cricket (closing, points, overflow, dead targets, winning, round limit, 2v2 order, FFA), Cricket-Style 21 (order, no carry-over, countdown, race tiebreaks, personal bests saved + reloaded).');
})().catch((e) => { console.error(e); process.exit(1); });

function TARGETS() { return D.CRICKET; }
