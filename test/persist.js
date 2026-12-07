'use strict';
/* Saved poker bankrolls: chips and stats survive standing up, disconnects, new lobbies and restarts. */
const assert = require('assert');
const { RoomManager, fakeIo, tempFile, makeStore, makeRoom, join, playOut, silence } = require('./helpers');

silence();

(async () => {
  const file = tempFile('persist');
  let store = await makeStore(file);
  let manager = new RoomManager(fakeIo, store);
  const clock = { t: 0 };
  const room = makeRoom(manager, { buyIn: 1000 }, clock);
  join(room, 'alice_0001', 'Alice');
  join(room, 'bob_000001', 'Bob');

  // ---- new players get the lobby buy-in
  await room.sit('alice_0001', 'poker', 0);
  await room.sit('bob_000001', 'poker', 4);
  assert.strictEqual(room.poker.seatChips('alice_0001'), 1000);
  assert.strictEqual(store.peek('alice_0001').chips, 1000);
  assert.notStrictEqual(store.peek('alice_0001').keyHash, 'secret-of-alice_0001', 'only a hash of the key is kept');
  assert.strictEqual(store.peek('alice_0001').keyHash.length, 64);

  // ---- a hand starts; Alice raises to 100 and Bob calls, then Alice disconnects mid-hand
  clock.t += 10000; room.poker.tick();
  assert.strictEqual(room.poker.phase, 'playing');
  let guard = 0;
  while (room.poker.hand.street === 'preflop' && guard++ < 10) {
    const s = room.poker.snapshot();
    const cur = s.seats[s.hand.toActSeat];
    if (cur.id === 'alice_0001' && room.poker.inPot('alice_0001') < 100) assert(room.pokerAct(cur.id, 'raise', { to: 100 }).ok);
    else assert(room.pokerAct(cur.id, s.hand.currentBet > cur.bet ? 'call' : 'check').ok);
  }
  assert.strictEqual(room.poker.inPot('alice_0001'), 100);
  room.disconnect('alice_0001');
  clearTimeout(room.players.get('alice_0001').removeTimer);
  assert.strictEqual(store.peek('alice_0001').chips, 900, 'the chips she put in stay in the pot; the rest is saved');
  await store.flush();
  {
    const other = await makeStore(file);
    assert.strictEqual((await other.load('alice_0001', 'secret-of-alice_0001')).chips, 900, 'saved to disk mid-hand');
  }

  // ---- the hand finishes without her (she times out); the result is saved for both
  guard = 0;
  while (room.poker.phase === 'playing' && guard++ < 50) {
    const s = room.poker.snapshot();
    const cur = s.seats[s.hand.toActSeat];
    if (cur.id === 'alice_0001') { clock.t += 9000; room.poker.tick(); } else assert(room.pokerAct(cur.id, s.hand.currentBet > cur.bet ? 'call' : 'check').ok);
  }
  assert.strictEqual(room.poker.phase, 'showdown');
  const a = room.poker.seatChips('alice_0001');
  const b = room.poker.seatChips('bob_000001');
  assert.strictEqual(a + b, 2000, 'chips conserved');
  assert.strictEqual(store.peek('alice_0001').chips, a);
  assert.strictEqual(store.peek('bob_000001').chips, b);
  assert.strictEqual(store.peek('alice_0001').handsPlayed, 1);
  assert.strictEqual(store.peek('bob_000001').handsPlayed, 1);
  const winner = a > b ? 'alice_0001' : 'bob_000001';
  const loser = a > b ? 'bob_000001' : 'alice_0001';
  if (a !== b) {
    assert.strictEqual(store.peek(winner).handsWon, 1);
    assert.strictEqual(store.peek(winner).totalWon, Math.max(a, b) - 1000);
    assert.strictEqual(store.peek(loser).totalWon, Math.min(a, b) - 1000);
    assert(store.peek(winner).biggestPot >= 200);
  }

  // ---- Bob stands up: saved. He sits at a table in another lobby (different buy-in): same chips.
  room.stand('bob_000001');
  const room2 = makeRoom(manager, { buyIn: 5000 }, clock);
  join(room2, 'bob_000001', 'Bob');
  await room2.sit('bob_000001', 'poker', 2);
  assert.strictEqual(room2.poker.seatChips('bob_000001'), b, 'saved balance instead of a fresh buy-in');

  // ---- one poker table at a time
  const room3 = makeRoom(manager, {}, clock);
  join(room3, 'bob_000001', 'Bob');
  await assert.rejects(room3.sit('bob_000001', 'poker', 0), /already playing poker in lobby/);
  room2.stand('bob_000001');
  await room3.sit('bob_000001', 'poker', 0);
  room3.stand('bob_000001');

  // ---- somebody else can't load Alice's bankroll with her ID
  const thief = join(room3, 'alice_0001', 'Mallory');
  thief.secret = 'not-alices-key';
  await assert.rejects(room3.sit('alice_0001', 'poker', 1), /different key/);

  // ---- busted player rebuys; the count is kept
  store.update('bob_000001', { chips: 0 });
  await room2.sit('bob_000001', 'poker', 2);
  assert.strictEqual(room2.poker.seatChips('bob_000001'), 0);
  assert(room2.pokerAct('bob_000001', 'rebuy').ok);
  assert.strictEqual(room2.poker.seatChips('bob_000001'), 5000);
  assert.strictEqual(store.peek('bob_000001').rebuys, 1);
  assert.strictEqual(store.peek('bob_000001').chips, 5000);

  // ---- the view a player gets includes their own stats
  const view = room2.pokerView('bob_000001');
  assert.strictEqual(view.me.bankroll, 5000);
  assert.strictEqual(view.me.rebuys, 1);
  assert.strictEqual(room2.pokerView('nobody_00001').me, undefined);

  // ---- server stops mid-hand: stack + chips in the pot are saved (the hand never finishes)
  join(room2, 'carol_0001', 'Carol');
  await room2.sit('carol_0001', 'poker', 5);
  clock.t += 10000; room2.poker.tick();
  assert.strictEqual(room2.poker.phase, 'playing');
  const before = room2.poker.seatChips('carol_0001') + room2.poker.inPot('carol_0001');
  await manager.saveAll();
  store = await makeStore(file);
  assert.strictEqual((await store.load('carol_0001', 'secret-of-carol_0001')).chips, before);
  assert.strictEqual((await store.load('bob_000001', 'secret-of-bob_000001')).rebuys, 1);
  assert.strictEqual((await store.load('alice_0001', 'secret-of-alice_0001')).handsPlayed, 1);

  // ---- many hands, then a restart: every saved balance matches the table
  manager = new RoomManager(fakeIo, store);
  const r4 = makeRoom(manager, { buyIn: 1000 }, clock);
  const ids = ['dave_00001', 'erin_00001', 'fred_00001'];
  for (const [i, id] of ids.entries()) { join(r4, id); await r4.sit(id, 'poker', i * 2); }
  let rnd = 3;
  const rng = () => { rnd = (rnd * 16807) % 2147483647; return rnd / 2147483647; };
  for (let h = 0; h < 30; h++) {
    clock.t += 10000; r4.poker.tick();
    if (r4.poker.phase !== 'playing') { ids.forEach((id) => { if (r4.poker.seatChips(id) === 0) r4.pokerAct(id, 'rebuy'); }); continue; }
    playOut(r4, clock, (seat, s) => (rng() < 0.25 ? { type: 'raise', data: { to: s.hand.currentBet + s.hand.minRaise } } : rng() < 0.1 ? { type: 'fold' } : null));
  }
  ids.forEach((id) => assert.strictEqual(store.peek(id).chips, r4.poker.seatChips(id), `${id} saved after each hand`));
  await store.flush();
  const reread = await makeStore(file);
  for (const id of ids) assert.strictEqual((await reread.load(id, `secret-of-${id}`)).chips, r4.poker.seatChips(id));

  console.log('OK: bankrolls persist (buy-in for new players, mid-hand disconnect, other lobbies, rebuys, stats, key check, shutdown, restart).');
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
