'use strict';
/*
 * Police raids: it starts the same whether it is real or not, every timer stands still, who is caught, Maka that is
 * locked (never moved), bail, the cell, and the limits on when one may happen.
 */
const assert = require('assert');
const { RoomManager, tempFile, makeStore, makeRoom, join, silence } = require('./helpers');
const R = require('../server/raid');
const SPOTS = require('../server/game/roomSpots');

silence();
const MIN = 60000;
async function club(settings = {}) {
  const sent = [];
  const io = { to: (to) => ({ emit: (ev, m) => sent.push([to, ev, m]), except: () => ({ emit() {} }) }) };
  const store = await makeStore(tempFile('raid'));
  const clock = { t: 1e9 };
  const room = makeRoom(new RoomManager(io, store), { raids: 'on', raidLuck: 0, ...settings }, clock);
  for (const id of ['ana', 'bo', 'cy']) { join(room, id); await room.loadWallet(id); }
  const raid = room.raid;
  raid.nextAt = Infinity; raid.rng = () => 0;
  const go = (ms) => { for (let t = 0; t < ms; t += 200) { clock.t += 200; room.tickClub(); if (clock.t % 1000 < 200) { room.poker.tick(); room.tick(); } } };
  const key = (id) => [...sent].reverse().find(([to, ev, m]) => to === `sock-${id}` && ev === 'raid' && m.t === 'hide')[2].key;
  const said = (t) => sent.filter(([, ev, m]) => ev === 'raid' && m.t === t).map(([, , m]) => m);
  const pay = (id, n) => store.update(id, { chips: n });
  return { room, raid, clock, go, key, said, sent, store, pay };
}

(async () => {
  // ---- a false alarm: everything goes on exactly where it was ----
  {
    const { room, raid, go, key, said, clock } = await club();
    await room.sit('ana', 'poker', 0); await room.sit('bo', 'poker', 1);
    go(20000);
    assert.strictEqual(room.poker.phase, 'playing', 'a hand is going on');
    const before = JSON.stringify([room.poker.snapshot('ana').hand, room.gameNow()]);
    raid.start(false);
    assert(!JSON.stringify(said('hide')).includes('real'), 'nobody is told whether it is real');
    assert.throws(() => room.clubAct('ana', 'blackjack', 'bet', {}), /police/);
    assert(!room.pokerAct('ana', 'call').ok);
    go(5000);
    assert.strictEqual(JSON.stringify([room.poker.snapshot('ana').hand, room.gameNow()]), before, 'the clock stands still');
    assert.throws(() => raid.hide('ana', 'X'), /Wrong key/);
    raid.hide('ana', key('ana')); assert.strictEqual(room.progress.of('ana').stat['so.hides'], 1);
    go(2000); assert.strictEqual(said('false').length, 1); assert.throws(() => raid.hide('bo', key('bo')), /Too late/);
    const t = clock.t; go(R.FALSE_MS + 400);
    assert.strictEqual(raid.now, null); assert(!room.frozenAt && clock.t > t);
    assert(Math.abs(room.lag - (R.HIDE_MS + R.LATE_MS + R.FALSE_MS)) <= 2000, 'the games were set back by exactly the raid');
    assert.strictEqual(room.progress.of('bo').stat['so.arrests'], undefined, 'nobody is arrested in a false alarm');
    assert(room.poker.phase === 'playing');
  }

  // ---- the real thing: who is caught and who isn't ----
  {
    const { room, raid, go, key, said, store, pay } = await club({ raidMinutes: 2, raidFine: 10, cigPrice: 0 });
    pay('ana', 1000); pay('bo', 500); pay('cy', 300);
    // Ana smokes by the bar, Bo smokes in the restroom, Cy just stands there.
    store.update('ana', { cigarettes: 5 }); store.update('bo', { cigarettes: 5 });
    room.players.get('ana').transform = { x: 0, y: 0, z: -7, ry: 0, rx: 0, m: 0 };
    room.players.get('bo').transform = { x: 0, y: 0, z: 22, ry: 0, rx: 0, m: 0 };
    room.players.get('cy').transform = { x: 3, y: 0, z: 3, ry: 0, rx: 0, m: 0 };
    room.smoke('ana', 'light'); room.smoke('bo', 'light');
    raid.start(true); go(R.HIDE_MS + R.LATE_MS + 300);
    assert.deepStrictEqual(said('real')[0].caught, [{ id: 'ana', charge: 'Smoking Indoors' }]);
    go(R.BUST_MS + 400);
    assert.strictEqual(raid.wall[0].name, 'ana'); assert.strictEqual(raid.wall[0].charge, 'Smoking Indoors');
    assert(!room.players.get('ana').smoke, 'they took the cigarette too');
    assert.strictEqual(room.walletOf('ana'), 900, 'the fine; the rest is still hers');
    assert.throws(() => room.spend('ana', 10), /evidence locker/);
    go(R.REAL_MS - R.BUST_MS);
    // The cell.
    const ana = room.players.get('ana');
    assert(ana.jail > 0); assert(!room.players.get('bo').jail && !room.players.get('cy').jail);
    await assert.rejects(room.sit('ana', 'monopoly', 0), /in jail/);
    const out = raid.hold(ana, { x: 9, y: 0, z: 0, ry: 0, rx: 0, m: 0 }); assert(out.x <= SPOTS.CELL.x1 && out.z >= SPOTS.CELL.z0, 'no way through the bars');
    assert.strictEqual(raid.hold(room.players.get('bo'), { x: 9, z: 0 }).x, 9);
    // Bail: somebody else, at the window, 10 % of what is in there.
    assert.throws(() => raid.bail('ana', 'ana'), /evidence locker|Somebody/);
    assert.throws(() => raid.bail('bo', 'ana'), /Walk up/);
    room.players.get('bo').transform = { x: SPOTS.LOCKER.x - 1, y: 0, z: SPOTS.LOCKER.z, ry: 0, rx: 0, m: 0 };
    assert.throws(() => raid.bail('bo', 'cy'), /nothing in there/);
    assert.strictEqual(raid.bail('bo', 'ana').price, 90);
    assert.strictEqual(room.walletOf('bo'), 410); assert.strictEqual(room.walletOf('ana'), 900);
    assert(!ana.jail); room.spend('ana', 10); assert.strictEqual(room.walletOf('ana'), 890);
    assert.strictEqual(room.progress.of('bo').stat['so.bail'], 1); assert(room.progress.of('ana').ach.ra1, 'First Offence');
  }

  // ---- at a table: chips stay where they are, no cell, and the money comes back by itself ----
  {
    const { room, raid, go, store, pay, clock } = await club({ raidMinutes: 2 });
    pay('ana', 1000); pay('bo', 1000);
    await room.sit('ana', 'poker', 0); await room.sit('bo', 'poker', 1);
    raid.start(true); raid.hide('bo', raid.now.keys.bo);
    go(R.HIDE_MS + R.LATE_MS + R.REAL_MS + 1200);
    assert.strictEqual(raid.now, null);
    assert.strictEqual(room.players.get('ana').table, 'poker'); assert(!room.players.get('ana').jail);
    assert(room.poker.seatChips('ana') > 0, 'her chips are still on the table');
    assert(!room.progress.locked('bo'), 'hidden in time');
    assert(!room.pokerAct('ana', 'rebuy').ok); assert.throws(() => room.tipDealer('ana', 5), /evidence locker/);
    room.stand('ana'); const chips = store.peek('ana').chips;
    await assert.rejects(room.sit('ana', 'poker', 0), /evidence locker/);
    clock.t += 2 * MIN; go(1200);
    assert(!room.progress.locked('ana')); assert.strictEqual(store.peek('ana').chips, chips, 'not one Maka lost');
    await room.sit('ana', 'poker', 0);
  }

  // ---- locked Maka stays locked in the next lobby and after a restart, and never longer ----
  {
    const { room, store, clock } = await club();
    room.progress.lock('ana', { until: clock.t + 5 * MIN, amount: 100, charge: 'x' });
    const other = makeRoom(new RoomManager({ to: () => ({ emit() {} }) }, store), {}, clock); join(other, 'ana'); await other.loadWallet('ana');
    assert.throws(() => other.spend('ana', 1), /evidence locker/); clock.t += 5 * MIN; other.spend('ana', 1);
  }

  // ---- bad luck: everybody hid, and they take the richest player at a table ----
  {
    const { room, raid, go, said, pay } = await club({ raidLuck: 100 });
    pay('ana', 400); pay('bo', 900); pay('cy', 5000);
    await room.sit('ana', 'poker', 0); await room.sit('bo', 'poker', 1);
    raid.start(true); ['ana', 'bo', 'cy'].forEach((id) => raid.hide(id, raid.now.keys[id]));
    go(R.HIDE_MS + R.LATE_MS + 400);
    assert.deepStrictEqual(said('real')[0].caught.map((c) => c.id), ['bo'], 'Cy has more, but is not gambling');
  }

  // ---- when one may happen ----
  {
    const { room, raid, clock, go } = await club();
    assert(new R.Raid(room).nextAt >= clock.t + R.QUIET_MS, 'never in the first ten minutes');
    raid.rng = Math.random;
    raid.nextAt = clock.t; go(1200); assert(raid.now, 'it is time'); assert(raid.nextAt >= clock.t + 30 * MIN - 2000, 'half an hour between two');
    go(30000); assert.strictEqual(raid.now, null);
    room.settings.raids = 'off'; raid.nextAt = clock.t; go(1200); assert.strictEqual(raid.now, null, 'the host said no');
    room.settings.raids = 'fake'; for (let i = 0; i < 6; i++) { raid.nextAt = clock.t; go(1200); assert.strictEqual(raid.now.real, false); go(30000); }
    room.settings.raids = 'on'; room.club.werewolf.phase = 'night'; raid.nextAt = clock.t; go(1200); assert.strictEqual(raid.now, null, 'not while the village sleeps');
  }
  console.log('OK: police raids.');
})().catch((e) => { console.error(e); process.exit(1); });
