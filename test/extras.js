'use strict';
/* Rebuy cooldown, darts scoring and server-side throws, cigarettes (buying, giving, smoking), Okey 101 wallets. */
const assert = require('assert');
const D = require('../server/game/dartsBoard');
const { DartsGame } = require('../server/game/darts');
const fs = require('fs');
const { Creator } = require('../server/creator');
const { RoomManager, fakeIo, tempFile, makeStore, makeRoom, join, silence } = require('./helpers');
const { rebuyWaitMs, CIG_ZONE } = require('../server/rooms');

silence();
const MIN = 60 * 1000;
const HOUR = 60 * MIN;

(async () => {
  // ======================= the creator of the game =======================
  {
    const PASSWORD = 'correct horse 42';
    const was = process.env.CREATOR_PASSWORD;
    process.env.CREATOR_PASSWORD = PASSWORD;
    const file = tempFile('creator');
    const st = await makeStore(file);
    const sent = {};
    const all = []; // everything that was sent to anybody
    const io = { to: (who) => ({ emit: (ev, d) => { all.push(d); if (ev === 'wallet') sent[who] = d; } }) };
    const mg = new RoomManager(io, st);
    const ck = { t: 1e12 };
    const r = makeRoom(mg, { buyIn: 1000 }, ck);
    join(r, 'boss_00001', 'Boss'); join(r, 'guest_0001', 'Guest');
    await r.loadWallet('boss_00001'); await r.loadWallet('guest_0001');
    assert(!r.isVip('boss_00001') && sent['sock-boss_00001'].creator && !sent['sock-boss_00001'].refill, 'nobody is the creator before the password');
    await assert.rejects(r.unlockCreator('guest_0001', 'correct horse 43'), /Wrong password/);
    for (const bad of ['', '   ', undefined, null, {}, ['correct horse 42'], 42]) await assert.rejects(r.unlockCreator('guest_0001', bad), /Type the password/);
    await assert.rejects(r.unlockCreator('guest_0001', 'x'.repeat(1e5)), /Wrong password/);
    await r.unlockCreator('boss_00001', ` ${PASSWORD} `); // (phones like to add a space)
    assert(r.isVip('boss_00001') && !r.isVip('guest_0001'), 'the VIP Lounge is open to the creator');
    assert.strictEqual(sent['sock-boss_00001'].refill, 10000); assert(sent['sock-guest_0001'].maka === 1000 && !('refill' in sent['sock-guest_0001']), 'only their own wallet has the button');
    for (let i = 1; i <= 30; i++) assert.strictEqual(r.refill('boss_00001'), 1000 + i * 10000, 'as often as they like');
    assert.strictEqual(st.peek('boss_00001').chips, 301000, 'and it is saved');
    assert.throws(() => r.refill('guest_0001'), /Only the creator/);
    assert.strictEqual(r.walletOf('guest_0001'), 1000);
    // At the poker table: no waits between rebuys, a refill between hands but never during one.
    await r.sit('boss_00001', 'poker', 0);
    const seat = () => r.poker.seats[r.poker.seatOf('boss_00001')];
    for (let i = 0; i < 4; i++) { seat().chips = 0; assert(r.pokerAct('boss_00001', 'rebuy').ok, 'no wait'); }
    assert.strictEqual(r.pokerView('boss_00001').me.rebuyIn, 0);
    const board = () => r.scoreboard().rows.find((x) => x.id === 'boss_00001').profit;
    const profit = board();
    assert.strictEqual(r.refill('boss_00001'), 11000); assert.strictEqual(seat().chips, 11000);
    assert.strictEqual(board(), profit, 'a refill is not a poker win');
    await r.sit('guest_0001', 'poker', 1);
    for (let i = 0; i < 20 && r.poker.phase !== 'playing'; i++) { ck.t += 1000; r.poker.tick(); }
    assert.strictEqual(r.poker.phase, 'playing');
    assert.throws(() => r.refill('boss_00001'), /poker hand is over/);
    st.peek('guest_0001').chips = 0;
    // Somebody who only knows the ID gets nothing.
    const thief = makeRoom(mg, { buyIn: 1000 }, ck);
    join(thief, 'boss_00001', 'Fake').secret = 'not-the-key';
    await thief.loadWallet('boss_00001');
    assert(!thief.isCreator('boss_00001') && !thief.isVip('boss_00001')); assert.throws(() => thief.refill('boss_00001'), /Only the creator/);
    st.peek('boss_00001').chips = 999999999; r.poker.phase = 'waiting'; seat().chips = 999999999;
    assert.throws(() => r.refill('boss_00001'), /full/);
    const mark = st.peek('boss_00001').progress.creator;
    assert(mark && !JSON.stringify([all, r.progress.view('boss_00001'), r.progress.card('boss_00001'), r.pokerView('guest_0001')]).includes(mark), 'the mark never leaves the server');
    await st.flush();
    assert(!fs.readFileSync(file, 'utf8').includes(PASSWORD) && !JSON.stringify(all).includes(PASSWORD), 'nor is the password saved or sent');
    // Somebody else's mark is worth nothing.
    r.progress.of('guest_0001').creator = mark; assert(!r.isCreator('guest_0001')); delete r.progress.of('guest_0001').creator;
    // The server starts again: still the creator. With another password: no longer, but the level stays.
    await st.flush(); await st.close();
    const st2 = await makeStore(file);
    const back = async (password) => {
      if (password === undefined) delete process.env.CREATOR_PASSWORD; else process.env.CREATOR_PASSWORD = password;
      const x = makeRoom(new RoomManager(io, st2), { buyIn: 1000 }, ck); join(x, 'boss_00001', 'Boss'); await x.loadWallet('boss_00001'); return x;
    };
    assert((await back(PASSWORD)).isCreator('boss_00001'), 'typed once is enough');
    const changed = await back('another password'); assert(!changed.isCreator('boss_00001') && changed.isVip('boss_00001'));
    const warn = console.warn; const warned = []; console.warn = (...a) => warned.push(a.join(' '));
    const short = await back('1234567'); console.warn = warn;
    assert(!short.creator.on && warned.length === 1 && !warned[0].includes('1234567'), 'too short: off, and the log says so without the password');
    const none = await back(undefined); assert(!none.isCreator('boss_00001') && sent['sock-boss_00001'].creator === false, 'off unless it is set');
    await assert.rejects(none.unlockCreator('boss_00001', PASSWORD), /no creator password/);
    // Switched off on this device.
    const last = await back(PASSWORD); last.lockCreator('boss_00001');
    assert(!last.isCreator('boss_00001') && last.isVip('boss_00001') && !('refill' in sent['sock-boss_00001'])); assert.throws(() => last.refill('boss_00001'), /Only the creator/);
    await st2.close();
    if (was === undefined) delete process.env.CREATOR_PASSWORD; else process.env.CREATOR_PASSWORD = was;
    // Guessing: ten wrong ones for everybody together, then one a minute. Right ones don't count.
    const t = { t: 0 }; const c = new Creator(PASSWORD, () => t.t);
    for (let i = 0; i < 15; i++) await c.check(PASSWORD);
    const tries = await Promise.allSettled(Array.from({ length: 14 }, (_, i) => c.check(`guess number ${i}`)));
    assert.deepStrictEqual(tries.map((x) => /Wrong/.test(x.reason.message)), Array.from({ length: 14 }, (_, i) => i < 10), 'also when they come all at once');
    await assert.rejects(c.check(PASSWORD), /Too many/); t.t += 61000; await c.check(PASSWORD);
  }

  // ======================= rebuy cooldown =======================
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => rebuyWaitMs(n) / MIN), [5, 15, 30, 60, 120, 240, 480, 960, 1440, 1440], '5, 15, 30, then doubling, at most 24 h');
  assert.deepStrictEqual([1, 2, 3].map((n) => rebuyWaitMs(n, [1, 2]) / MIN), [1, 2, 4], "the host's list, then doubling");

  const file = tempFile('extras');
  let store = await makeStore(file);
  let manager = new RoomManager(fakeIo, store);
  const clock = { t: 1e12 };
  const room = makeRoom(manager, { buyIn: 1000 }, clock);
  join(room, 'rita_00001', 'Rita');
  join(room, 'sam_000001', 'Sam');
  await room.sit('rita_00001', 'poker', 0);
  const bust = (r = room) => { r.poker.seats[r.poker.seatOf('rita_00001')].chips = 0; };
  bust();
  assert(room.pokerAct('rita_00001', 'rebuy').ok, 'first rebuy is free to take');
  assert.strictEqual(room.poker.seatChips('rita_00001'), 1000);
  bust();
  let res = room.pokerAct('rita_00001', 'rebuy');
  assert(!res.ok && res.error === 'You can rebuy in 5:00', res.error);
  assert.strictEqual(room.pokerView('rita_00001').me.rebuyIn, 5 * MIN, 'the countdown is sent to the player');
  assert.strictEqual(room.pokerView('rita_00001').me.nextRebuyWait, 15 * MIN);
  clock.t += 4 * MIN + 30000;
  assert(/rebuy in 0:30/.test(room.pokerAct('rita_00001', 'rebuy').error), 'refused until the wait is over');
  clock.t += 30000;
  assert(room.pokerAct('rita_00001', 'rebuy').ok, 'after 5 minutes');
  // Leaving, refreshing and another lobby don't reset it: it belongs to the player.
  bust();
  room.stand('rita_00001');
  room.disconnect('rita_00001');
  clearTimeout(room.players.get('rita_00001').removeTimer);
  const other = makeRoom(manager, { buyIn: 5000 }, clock);
  join(other, 'rita_00001', 'Rita');
  await other.sit('rita_00001', 'poker', 3);
  assert.strictEqual(other.poker.seatChips('rita_00001'), 0);
  assert(/rebuy in 15:00/.test(other.pokerAct('rita_00001', 'rebuy').error), '2nd rebuy → 15 minutes, in any lobby');
  // A server restart doesn't reset it either.
  await store.flush();
  store = await makeStore(file);
  manager = new RoomManager(fakeIo, store);
  const after = makeRoom(manager, { buyIn: 1000 }, clock);
  join(after, 'rita_00001', 'Rita');
  await after.sit('rita_00001', 'poker', 0);
  clock.t += 10 * MIN;
  assert(/rebuy in 5:00/.test(after.pokerAct('rita_00001', 'rebuy').error), 'restart: still waiting');
  clock.t += 5 * MIN;
  assert(after.pokerAct('rita_00001', 'rebuy').ok);
  const waits = [];
  for (let k = 0; k < 4; k++) {
    bust(after);
    const msg = after.pokerAct('rita_00001', 'rebuy').error;
    waits.push(msg);
    clock.t += store.peek('rita_00001').rebuyReadyAt - clock.t;
    assert(after.pokerAct('rita_00001', 'rebuy').ok);
  }
  assert.deepStrictEqual(waits, ['You can rebuy in 30:00', 'You can rebuy in 1:00:00', 'You can rebuy in 2:00:00', 'You can rebuy in 4:00:00'], '30, 60, 120, 240 minutes');
  // 24 hours without a rebuy: back to 5 minutes.
  bust(after);
  clock.t += 24 * HOUR;
  assert(after.pokerAct('rita_00001', 'rebuy').ok);
  assert.strictEqual(store.peek('rita_00001').rebuyStep, 1);
  bust(after);
  assert.strictEqual(after.pokerAct('rita_00001', 'rebuy').error, 'You can rebuy in 5:00', 'steps reset after 24 h');
  assert.strictEqual(store.peek('rita_00001').rebuys, 8, 'every rebuy is still counted');

  // ======================= darts: scoring =======================
  D.SEGMENTS.forEach((seg) => {
    [['S', 1], ['SO', 1], ['T', 3], ['D', 2]].forEach(([ring, mult]) => {
      const p = D.pointOf(seg, ring);
      const s = D.scoreAt(p.x, p.y);
      assert.strictEqual(s.seg, seg, `${ring}${seg} segment`);
      assert.strictEqual(s.mult, mult, `${ring}${seg} ring`);
      assert.strictEqual(s.score, seg * mult);
      assert.strictEqual(s.double, mult === 2);
    });
  });
  assert.deepStrictEqual(D.scoreAt(0, 0), { seg: 25, mult: 2, score: 50, label: 'BULL', double: true });
  assert.strictEqual(D.scoreAt(0, D.R.outerBull - 0.001).score, 25);
  assert.strictEqual(D.scoreAt(0, D.R.doubleOut + 0.002).score, 0, 'outside the double ring scores nothing');
  assert.strictEqual(D.scoreAt(0.001, 0.22).label, 'D20', 'top is 20');
  assert.strictEqual(D.scoreAt(0.2, 0).label.replace(/\D/g, ''), '6', 'right is 6');
  assert.strictEqual(D.scoreAt(0, -0.2).label.replace(/\D/g, ''), '3', 'bottom is 3');
  assert.strictEqual(D.scoreAt(-0.2, 0).label.replace(/\D/g, ''), '11', 'left is 11');
  assert.deepStrictEqual(D.checkout(170), ['T20', 'T20', 'BULL']);
  assert.deepStrictEqual(D.checkout(100), ['T20', 'D20']);
  assert.strictEqual(D.checkout(169), null, 'no 3-dart finish');
  assert.strictEqual(D.checkout(1), null);

  // ======================= darts: games =======================
  // rng 0.25 → no random spread, and darts off the board stick in the wall.
  const still = () => 0.25;
  const at = (seg, ring) => ({ aim: D.pointOf(seg, ring), power: D.IDEAL_POWER, sway: { x: 0, y: 0 } });
  const bulls = { aim: { x: 0, y: 0 }, power: D.IDEAL_POWER, sway: { x: 0, y: 0 } };
  const fees = { bal: { x: 100, y: 100, z: 5 } };
  const bank = { charge: (id, n) => { if (fees.bal[id] < n) throw new Error(`need ${n}`); fees.bal[id] -= n; }, give: (id, n) => { fees.bal[id] += n; } };
  {
    let t = 0;
    const g = new DartsGame({ rng: still, now: () => t, bank });
    const ok = (r) => { assert(r.ok, r.error); return r; };
    ok(g.act('x', 'X', 'create', { mode: '501', doubleOut: true, fee: 10 }));
    ok(g.act('y', 'Y', 'join'));
    assert(!g.act('z', 'Z', 'join').ok, "can't join without the entry fee");
    assert.strictEqual(g.game.pot, 20);
    assert(!g.act('y', 'Y', 'start').ok, 'the creator starts it');
    ok(g.act('x', 'X', 'start'));
    assert(!g.act('y', 'Y', 'throw', at(20, 'T')).ok, 'not your turn');
    // x: T20 T20 T20 = 180
    for (let i = 0; i < 3; i++) ok(g.act('x', 'X', 'throw', at(20, 'T')));
    assert.strictEqual(g.game.players[0].score, 321);
    assert(g.events.some((e) => e.t === 'oneEighty'));
    assert(!g.act('x', 'X', 'throw', at(20, 'T')).ok, 'three darts per turn');
    assert(!g.act('y', 'Y', 'throw', at(20, 'T')).ok, 'wait while the darts come out');
    t += 3000; g.tick();
    // y: a bust on the first dart puts nothing on the board
    g.game.players[1].score = 40;
    g.game.turnStart = 40;
    ok(g.act('y', 'Y', 'throw', at(20, 'S'))); // 20 left
    ok(g.act('y', 'Y', 'throw', at(19, 'S'))); // 1 left: bust with double-out
    assert.strictEqual(g.game.players[1].score, 40, 'bust: back to the start of the turn');
    assert(g.events.some((e) => e.t === 'bust'));
    t += 3000; g.tick();
    // x: going below zero is a bust
    g.game.players[0].score = 30;
    g.game.turnStart = 30;
    ok(g.act('x', 'X', 'throw', at(20, 'D')));
    assert.strictEqual(g.game.players[0].score, 30);
    t += 3000; g.tick();
    // y: finishing on a single is a bust with double-out; on a double it wins
    ok(g.act('y', 'Y', 'throw', at(20, 'S'))); // 20 left
    ok(g.act('y', 'Y', 'throw', at(20, 'S'))); // 0 without a double: bust
    assert.strictEqual(g.game.players[1].score, 40);
    t += 3000; g.tick();
    ok(g.act('x', 'X', 'throw', at(5, 'S'))); // 25 left
    ok(g.act('x', 'X', 'throw', at(25, 'S'))); // 0 with the outer bull (25): not a double → bust
    assert.strictEqual(g.game.players[0].score, 30);
    t += 3000; g.tick();
    ok(g.act('y', 'Y', 'throw', at(20, 'D'))); // 40 → 0 on D20
    assert.strictEqual(g.game.state, 'over');
    assert.strictEqual(g.game.winner, 'y');
    assert.deepStrictEqual(fees.bal, { x: 90, y: 110, z: 5 }, 'the pot goes to the winner');
  }
  {
    // Double-out off: finishing on a single is fine. Leaving before the start refunds the fee.
    const g = new DartsGame({ rng: still, now: () => 0, bank });
    g.act('x', 'X', 'create', { mode: '501', doubleOut: false, fee: 5 });
    g.act('y', 'Y', 'join');
    g.act('y', 'Y', 'leave');
    assert.strictEqual(fees.bal.y, 110, 'refunded');
    g.act('x', 'X', 'start');
    g.game.players[0].score = 3;
    g.game.turnStart = 3;
    assert(g.act('x', 'X', 'throw', at(3, 'S')).ok);
    assert.strictEqual(g.game.winner, 'x');
  }
  {
    // Around the Clock: only hitting the current target moves you on.
    let t = 0;
    const g = new DartsGame({ rng: still, now: () => t });
    g.act('x', 'X', 'create', { mode: 'clock' });
    g.act('x', 'X', 'start');
    const p = g.game.players[0];
    g.act('x', 'X', 'throw', at(1, 'T'));
    assert.strictEqual(p.target, 2, 'treble 1 counts as 1');
    g.act('x', 'X', 'throw', at(3, 'S'));
    assert.strictEqual(p.target, 2, '3 is not the target');
    g.act('x', 'X', 'throw', at(2, 'D'));
    assert.strictEqual(p.target, 3);
    t += 3000; g.tick();
    p.target = 20;
    g.act('x', 'X', 'throw', at(20, 'S'));
    assert.strictEqual(p.target, 21, 'then the bull');
    g.act('x', 'X', 'throw', at(20, 'S'));
    assert.strictEqual(g.game.state, 'playing');
    g.act('x', 'X', 'throw', bulls);
    assert.strictEqual(g.game.winner, 'x');
  }
  {
    // The server decides where the dart lands: same release, different luck → different spot.
    const input = { ...at(20, 'T'), score: 180, x: 0, y: 0, label: 'BULL' }; // extra fields are ignored
    const a = D.resolveThrow(input, (() => { let k = 0; return () => [0.9, 0.1, 0.3, 0.7][k++ % 4]; })());
    const b = D.resolveThrow(input, (() => { let k = 0; return () => [0.2, 0.6, 0.8, 0.4][k++ % 4]; })());
    assert(a.x !== b.x && a.y !== b.y, 'random spread on the server');
    assert.strictEqual(a.score, D.scoreAt(a.x, a.y).score, 'scored from the exact landing point');
    // Power moves the dart up or down; sway is limited.
    assert(D.resolveThrow({ ...at(20, 'T'), power: 0.9 }, still).y > D.resolveThrow({ ...at(20, 'T'), power: 0.4 }, still).y);
    const wild = D.resolveThrow({ aim: { x: 0, y: 0 }, power: D.IDEAL_POWER, sway: { x: 5, y: -5 } }, still);
    assert(Math.abs(wild.x) <= D.SWAY_MAX + 1e-9, 'sway is capped');
    assert.strictEqual(D.resolveThrow({ ...bulls, power: 0.05 }, still).where, 'floor', 'too soft: drops short');
    assert.strictEqual(D.resolveThrow({ aim: { x: 0.6, y: 0 }, power: D.IDEAL_POWER }, still).where, 'wall', 'off the board: in the wall');
    assert.strictEqual(D.resolveThrow({ aim: { x: 0.6, y: 0 }, power: D.IDEAL_POWER }, () => 0.75).where, 'floor', '…or it bounces off and drops');
  }

  // ======================= cigarettes =======================
  {
    const c = { t: 5e12 };
    const lobby = makeRoom(manager, { buyIn: 1000, cigPrice: 50 }, c);
    const ann = join(lobby, 'ann_000001', 'Ann');
    const ben = join(lobby, 'ben_000001', 'Ben');
    await lobby.loadWallet('ann_000001');
    await lobby.loadWallet('ben_000001');
    const machine = { x: (CIG_ZONE.minX + CIG_ZONE.maxX) / 2, y: 0, z: (CIG_ZONE.minZ + CIG_ZONE.maxZ) / 2 };
    ann.transform = { x: 0, y: 0, z: 5 };
    await assert.rejects(lobby.buyCigarettes('ann_000001'), /Walk up/);
    ann.transform = { ...machine };
    await lobby.buyCigarettes('ann_000001');
    assert.strictEqual(lobby.walletOf('ann_000001'), 950, 'a pack costs 50 Maka');
    assert.strictEqual(store.peek('ann_000001').packs, 1);
    // Too poor
    store.update('ben_000001', { chips: 30 });
    ben.transform = { ...machine };
    await assert.rejects(lobby.buyCigarettes('ben_000001'), /need 50 Maka for a pack \(you have 30\)/);
    assert.strictEqual(store.peek('ben_000001').chips, 30);
    // Chips in a poker hand: not now
    store.update('ben_000001', { chips: 1000 });
    await lobby.sit('ann_000001', 'poker', 0);
    await lobby.sit('ben_000001', 'poker', 1);
    c.t += 10000; lobby.poker.now = () => c.t; lobby.poker.tick();
    assert.strictEqual(lobby.poker.phase, 'playing');
    ann.table = null; // walking to the machine with chips still in the hand isn't possible, but check the rule anyway
    await assert.rejects(lobby.buyCigarettes('ann_000001'), /poker hand is over/);
    ann.table = 'poker';
    lobby.stand('ann_000001'); // (her small blind stays in the pot)
    lobby.stand('ben_000001');
    const annMaka = lobby.walletOf('ann_000001');
    // Smoking: C lights one (opens the pack), puffs, out.
    lobby.smoke('ann_000001', 'light');
    assert(ann.smoke);
    assert.deepStrictEqual([store.peek('ann_000001').packs, store.peek('ann_000001').cigarettes], [0, 19]);
    assert(lobby.publicPlayers().find((p) => p.id === 'ann_000001').smoke, 'everyone sees who is smoking');
    lobby.smoke('ann_000001', 'puff');
    c.t += 2000;
    lobby.smoke('ann_000001', 'puff');
    assert.strictEqual(ann.smoke.puffs, 1, 'puffs are rate limited');
    c.t += 3 * MIN; lobby.tick();
    assert(ann.smoke && ann.smoke.finishAt, 'burnt down to the filter after 3 minutes: put it out or flick it?');
    c.t += 6000; lobby.tick();
    assert.strictEqual(ann.smoke, null, 'nothing chosen in 6 seconds: put out');
    // Giving: within reach, accept → the cigarette moves.
    ann.transform = { x: 0, y: 0, z: 0 };
    ben.transform = { x: 1.5, y: 0, z: 0 };
    const offer = lobby.offerGift('ann_000001', { to: 'ben_000001', kind: 'cig' }).offer;
    assert.throws(() => lobby.offerGift('ann_000001', { to: 'ben_000001', kind: 'cig' }), /Wait a few seconds/);
    lobby.answerGift('ben_000001', { offer, accept: true });
    assert.strictEqual(store.peek('ann_000001').cigarettes, 18);
    assert.strictEqual(store.peek('ben_000001').cigarettes, 1);
    c.t += 5000;
    const no = lobby.offerGift('ann_000001', { to: 'ben_000001', kind: 'cig' }).offer;
    lobby.answerGift('ben_000001', { offer: no, accept: false });
    assert.strictEqual(store.peek('ben_000001').cigarettes, 1, 'no thanks: nothing moves');
    c.t += 5000;
    assert.throws(() => lobby.offerGift('ann_000001', { to: 'ben_000001', kind: 'pack' }), /unopened pack/, "can't give what you don't have");
    assert.throws(() => lobby.offerGift('ben_000001', { to: 'ann_000001', kind: 'pack' }), /unopened pack/);
    ben.transform = { x: 6, y: 0, z: 0 };
    c.t += 5000;
    assert.throws(() => lobby.offerGift('ann_000001', { to: 'ben_000001', kind: 'cig' }), /Walk up/, 'about 2 m');
    const viaLobby = lobby.offerGift('ann_000001', { to: 'ben_000001', kind: 'cig', viaLobby: true }).offer;
    lobby.answerGift('ben_000001', { offer: viaLobby, accept: true });
    assert.strictEqual(store.peek('ben_000001').cigarettes, 2, 'or from the Lobby panel');
    // A light: Ben lights up from Ann's lighter.
    ben.transform = { x: 1, y: 0, z: 0 };
    c.t += 5000;
    const light = lobby.offerGift('ann_000001', { to: 'ben_000001', kind: 'light' }).offer;
    lobby.answerGift('ben_000001', { offer: light, accept: true });
    assert(ben.smoke, 'lit');
    assert.strictEqual(store.peek('ben_000001').cigarettes, 1);
    // Inventories survive a reconnect and a restart.
    lobby.disconnect('ben_000001');
    clearTimeout(ben.removeTimer);
    lobby.addPlayer({ clientId: 'ben_000001', name: 'Ben' }, { id: 'sock-ben-2' });
    await lobby.loadWallet('ben_000001');
    assert.strictEqual(store.peek('ben_000001').cigarettes, 1);
    await store.flush();
    const again = await makeStore(file);
    assert.strictEqual((await again.load('ann_000001', 'secret-of-ann_000001')).cigarettes, 17);
    assert.strictEqual((await again.load('ben_000001', 'secret-of-ben_000001')).cigarettes, 1);
    assert.strictEqual((await again.load('ann_000001', 'secret-of-ann_000001')).chips, annMaka);
  }

  // ======================= finishing a cigarette: put it out, flick it, the empty pack =======================
  {
    const sent = [];
    const io = { to: (to) => ({ emit: (ev, data) => sent.push({ to, ev, data }) }) };
    const mgr = new RoomManager(io, store);
    const c = { t: 9e12 };
    const lobby = makeRoom(mgr, { cigPrice: 50 }, c);
    const besnik = join(lobby, 'besnik00001', 'Besnik');
    const arta = join(lobby, 'arta_000001', 'Arta');
    await lobby.loadWallet(besnik.id);
    await lobby.loadWallet(arta.id);
    store.update(besnik.id, { chips: 1000, packs: 1, cigarettes: 0 });
    store.update(arta.id, { cigarettes: 0, packs: 0 });
    const left = () => lobby.cigarettesOf(besnik.id);
    assert.strictEqual(left(), 20, 'a pack holds 20');
    // Out of cigarettes: the message points at the machine.
    assert.throws(() => lobby.smoke(arta.id, 'light'), /^Error: Out of cigarettes – buy a pack at the machine \(50 Maka\)$/);
    // Each one lit comes out of your own pack: 20 → 19 → …
    besnik.transform = { x: 0, y: 0, z: 3 };
    lobby.smoke(besnik.id, 'light');
    assert.strictEqual(left(), 19);
    // Giving one: out of the giver's pack, into the receiver's.
    arta.transform = { x: 1, y: 0, z: 3 };
    c.t += 5000;
    const offer = lobby.offerGift(besnik.id, { to: arta.id, kind: 'cig' }).offer;
    lobby.answerGift(arta.id, { offer, accept: true });
    assert.deepStrictEqual([left(), lobby.cigarettesOf(arta.id)], [18, 1], 'the gift comes out of the giver\'s pack');
    // C C: the choice. Standing away from any ashtray, "put it out" stubs it underfoot.
    lobby.smoke(besnik.id, 'finish');
    const fin = sent.filter((m) => m.ev === 'smokeFx' && m.data.op === 'finish').pop();
    assert(fin && fin.data.id === besnik.id && fin.data.seconds === 6, 'everyone hears about the 6-second choice');
    lobby.smoke(besnik.id, 'puff');
    assert(!sent.some((m) => m.ev === 'smokeFx' && m.data.op === 'puff' && m.data.id === besnik.id), 'no more drags while choosing');
    lobby.smoke(besnik.id, 'out');
    const out = sent.filter((m) => m.ev === 'smokeFx' && m.data.op === 'out').pop();
    assert(out.data.tray === -1 && out.data.pos, 'not near an ashtray: stubbed out underfoot');
    // Next to the bar's ashtray: ground into it, and the ashtray fills up.
    const bar = require('../server/game/roomSpots').ASHTRAYS[6];
    besnik.transform = { x: bar.x + 0.5, y: 0, z: bar.z + 0.6 };
    c.t += 2000;
    lobby.smoke(besnik.id, 'light');
    lobby.smoke(besnik.id, 'finish');
    lobby.smoke(besnik.id, 'out');
    assert.strictEqual(sent.filter((m) => m.ev === 'smokeFx' && m.data.op === 'out').pop().data.tray, 6, 'next to an ashtray: into it');
    assert.strictEqual(lobby.trays[6], 1);
    // Seated: always the table's ashtray.
    await lobby.sit(besnik.id, 'poker', 0);
    besnik.transform = { x: 6.2, y: 0, z: 0.5 + 2.05 };
    lobby.smoke(besnik.id, 'light');
    lobby.smoke(besnik.id, 'finish');
    lobby.smoke(besnik.id, 'out');
    const seatedOut = sent.filter((m) => m.ev === 'smokeFx' && m.data.op === 'out').pop().data;
    assert([2, 3].includes(seatedOut.tray), 'seated at poker: into the poker table\'s ashtray');
    lobby.stand(besnik.id);
    // Flick: the server picks the outcome; a chat line announces it; there's a cooldown.
    besnik.transform = { x: 0, y: 0, z: 3 };
    arta.transform = { x: 1.5, y: 0, z: 3 };
    arta.drink = { type: 'beer', sips: 8 };
    const seen = new Set();
    for (let i = 0; i < 80 && seen.size < 7; i++) {
      c.t += 21000;
      if (left() < 2) store.update(besnik.id, { packs: 1 });
      lobby.smoke(besnik.id, 'light');
      lobby.smoke(besnik.id, 'finish');
      const res = lobby.smoke(besnik.id, 'flick');
      seen.add(res.outcome);
      const fx = sent.filter((m) => m.ev === 'flickFx').pop().data;
      assert.strictEqual(fx.outcome, res.outcome);
      const line = sent.filter((m) => m.ev === 'chat').pop().data;
      assert(line.sys && line.text.startsWith('😎 Besnik flicked a cigarette…'), line.text);
      if (fx.outcome === 'head') assert(fx.target === arta.id && /bounced off Arta's head!/.test(line.text));
      if (fx.outcome === 'drink') { assert(/Arta's beer!/.test(line.text)); assert(lobby.publicPlayers().find((p) => p.id === arta.id).drink.cloudy, 'their drink goes cloudy'); }
      if (fx.outcome === 'ashtray') assert(Number.isInteger(fx.tray) && /Nothing but net!/.test(line.text));
      if (fx.outcome === 'dartboard') assert(Math.hypot(fx.board.x, fx.board.y) <= 0.3 && (fx.bull ? /BULLSEYE\?!/ : /dartboard/).test(line.text));
      if (fx.outcome === 'wall') assert(fx.via && fx.end && fx.end.y < 0.05);
    }
    assert.strictEqual(seen.size, 7, `every outcome comes up (${[...seen].join(', ')})`);
    lobby.smoke(besnik.id, 'light');
    lobby.smoke(besnik.id, 'finish');
    assert.throws(() => lobby.smoke(besnik.id, 'flick'), /flick again in \d+ s/, 'a short cooldown between flicks');
    lobby.smoke(besnik.id, 'out');
    assert(!lobby.darts.game, 'a butt in the dartboard never counts in a darts game');
    // The last one out of a pack: the empty pack is crumpled and thrown away.
    store.update(besnik.id, { cigarettes: 1, packs: 0 });
    const before = sent.filter((m) => m.ev === 'packFx').length;
    c.t += 2000;
    lobby.smoke(besnik.id, 'light');
    assert.strictEqual(left(), 0);
    assert.strictEqual(sent.filter((m) => m.ev === 'packFx').length, before + 1, 'empty pack: crumpled and tossed');
    lobby.smoke(besnik.id, 'finish');
    lobby.smoke(besnik.id, 'out');
    assert.throws(() => lobby.smoke(besnik.id, 'light'), /Out of cigarettes/, '0 left: buy a new pack');
    // Ashtray counts go out with the room data (late joiners see full ashtrays).
    const roomMsg = sent.filter((m) => m.ev === 'room').pop().data;
    assert.deepStrictEqual(roomMsg.trays, lobby.trays);
    assert(roomMsg.trays.reduce((a, b) => a + b, 0) >= 3);
    // The count is saved with the player.
    await store.flush();
    const reread = await makeStore(file);
    assert.strictEqual((await reread.load(arta.id, 'secret-of-arta_000001')).cigarettes, 1);
  }

  // ======================= darts entry fees through the wallet =======================
  {
    const c = { t: 6e12 };
    const lobby = makeRoom(manager, { dartsFee: 100 }, c);
    const a = join(lobby, 'dart_a_0001', 'A');
    const b = join(lobby, 'dart_b_0001', 'B');
    await lobby.loadWallet(a.id);
    await lobby.loadWallet(b.id);
    store.update(b.id, { chips: 50 });
    const before = lobby.walletOf(a.id);
    await lobby.dartsAct(a.id, 'create', { mode: '501' });
    assert.strictEqual(lobby.walletOf(a.id), before - 100, 'entry fee taken from the wallet');
    await assert.rejects(lobby.dartsAct(b.id, 'join'), /need 100 Maka/);
    a.transform = { x: 0, y: 0, z: 0 };
    await lobby.dartsAct(a.id, 'start');
    await assert.rejects(lobby.dartsAct(a.id, 'throw', at(20, 'T')), /Step up to the throw line/);
    a.transform = { x: D.PLACE.ocheX - 0.2, y: 0, z: D.PLACE.board.z };
    const r = await lobby.dartsAct(a.id, 'throw', at(20, 'T'));
    assert(r.dart && Number.isFinite(r.dart.x) && r.dart.where, 'the server answers with where it landed');
  }

  // ======================= Okey 101 uses the wallet =======================
  {
    const c = { t: 7e12 };
    const lobby = makeRoom(manager, {}, c);
    const ids = ['ok_a_00001', 'ok_b_00001', 'ok_c_00001'];
    for (const id of ids) { join(lobby, id); await lobby.loadWallet(id); store.update(id, { chips: 1000 }); }
    await lobby.sit(ids[0], 'okey', 0);
    await lobby.sit(ids[1], 'okey', 1);
    lobby.okeyAct(ids[0], 'start', { mode: 'maka', bet: 100 });
    assert.strictEqual(lobby.walletOf(ids[0]), 900, 'the bet comes out of the bankroll');
    assert.strictEqual(lobby.okey.round.pot, 200);
    store.update(ids[2], { chips: 300 });
    await assert.rejects(lobby.sit(ids[2], 'okey', 2), /need at least 400 Maka/, "can't join a Maka table you can't cover (4× the bet)");
    // Can't spend what's riding on the round.
    lobby.players.get(ids[0]).transform = { x: (CIG_ZONE.minX + CIG_ZONE.maxX) / 2, y: 0, z: (CIG_ZONE.minZ + CIG_ZONE.maxZ) / 2 };
    lobby.players.get(ids[0]).table = null;
    await assert.rejects(lobby.buyCigarettes(ids[0]), /Okey round is over/);
    lobby.players.get(ids[0]).table = 'okey';
    // Leaving mid-round: the other player takes the pot.
    lobby.stand(ids[1]);
    assert.strictEqual(lobby.walletOf(ids[0]), 1100);
    assert.strictEqual(lobby.walletOf(ids[1]), 900);
  }

  // ======================= shutting down refunds open pots =======================
  {
    const c = { t: 8e12 };
    const lobby = makeRoom(manager, { dartsFee: 50 }, c);
    const ids = ['sd_a_00001', 'sd_b_00001'];
    for (const id of ids) { join(lobby, id); await lobby.loadWallet(id); store.update(id, { chips: 1000 }); }
    await lobby.sit(ids[0], 'okey', 0);
    await lobby.sit(ids[1], 'okey', 1);
    lobby.okeyAct(ids[0], 'start', { mode: 'maka', bet: 100 });
    assert.strictEqual(lobby.walletOf(ids[0]), 900);
    const d = join(lobby, 'sd_c_00001');
    await lobby.loadWallet(d.id);
    await lobby.dartsAct(d.id, 'create', { mode: '501' });
    const dBefore = lobby.walletOf(d.id);
    await manager.saveAll();
    assert.deepStrictEqual(ids.map((id) => lobby.walletOf(id)), [1000, 1000], 'Okey 101 bets come back if the server stops mid-round');
    assert.strictEqual(lobby.walletOf(d.id), dBefore + 50, 'so does a darts entry fee');
  }

  console.log('OK: rebuy cooldown (5/15/30/doubling, survives lobbies + restart, resets after 24 h), darts scoring + games + server throws, cigarettes (buy, give, light, smoke, put out, flick, empty pack, persist), Okey Plus wallets, pots refunded on shutdown.');
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
