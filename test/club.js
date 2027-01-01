'use strict';
/* The newer tables inside a lobby: seats, wallets (also across lobbies), who is sent what, ghosts, refunds. */
const assert = require('assert');
const { RoomManager, tempFile, makeStore, makeRoom, join, silence } = require('./helpers');

silence();
(async () => {
  const store = await makeStore(tempFile('club'));
  const sent = []; // [socket, event, state]
  const io = { to: (to) => ({ emit: (ev, data) => sent.push([to, ev, data]), except: () => ({ emit() {} }) }) };
  const manager = new RoomManager(io, store);
  const clock = { t: 1e6 };
  const room = makeRoom(manager, { buyIn: 1000, bjMin: 20, bjMax: 300, skipShuffle: true, liarsFee: 50 }, clock);
  const other = makeRoom(manager, { buyIn: 1000 }, clock);
  const ids = ['ana', 'bo', 'cy', 'di', 'ed'];
  for (const id of ids) { join(room, id); await room.loadWallet(id); }
  const maka = (id) => room.walletOf(id);
  const wait = () => { clock.t = Math.max(clock.t, ...Object.values(room.club).map((g) => g.readyAt)); };
  const act = (id, table, type, data) => { wait(); room.clubAct(id, table, type, data); };
  const finish = () => { let n = 0; const g = room.club.blackjack; while (g.phase !== 'idle' && n++ < 60) { clock.t = Math.max(g.deadline, g.readyAt); room.tickClub(); } assert.strictEqual(g.phase, 'idle'); };

  // ---- sitting ----
  await assert.rejects(room.sit('ana', 'blackjack', 7), /Unknown seat/);
  await room.sit('ana', 'blackjack', 0);
  await assert.rejects(room.sit('bo', 'blackjack', 0), /already sitting/);
  await room.sit('bo', 'blackjack', 6);
  assert.throws(() => act('cy', 'blackjack', 'bet', { amount: 50 }), /Sit at Blackjack/);
  assert.throws(() => act('ana', 'nope', 'bet', {}), /Unknown table/);
  assert.throws(() => act('ana', 'blackjack', 'constructor', {}), /Unknown action/);

  // ---- a bet is Maka from the wallet, and this lobby holds the wallet while it's on the table ----
  assert.throws(() => act('ana', 'blackjack', 'bet', { amount: 10 }), /20 to 300/);
  act('ana', 'blackjack', 'bet', { amount: 100 });
  assert.strictEqual(maka('ana'), 900);
  assert.strictEqual(store.activeLobby('ana'), room.code);
  join(other, 'ana');
  await assert.rejects(other.sit('ana', 'poker', 0), /Blackjack/, "can't take the same Maka to a poker table elsewhere");
  act('ana', 'blackjack', 'unbet');
  assert.strictEqual(maka('ana'), 1000);
  assert.strictEqual(store.activeLobby('ana'), null, 'free again');
  other.remove('ana');

  // ---- standing up mid-hand: it is played out, the money comes back to wherever they are ----
  act('ana', 'blackjack', 'bet', { amount: 100 });
  const g = room.club.blackjack;
  g.shoe = [...Array(200).fill('2c'), ...['Th', '6c', 'Ts', 'Td', 'Kc'].reverse()];
  g.cutAt = 10;
  clock.t = g.deadline; room.tickClub();
  assert.strictEqual(g.phase, 'playing');
  // Nobody is sent the hole card.
  sent.length = 0; room.broadcastClub('blackjack');
  assert(sent.length >= 5 && !JSON.stringify(sent).includes('"Td"'), 'the hole card stays on the server');
  wait(); room.stand('ana');
  assert.strictEqual(store.activeLobby('ana'), room.code, 'still playing for Maka here');
  await room.sit('ana', 'poker', 0); // straight to the poker table with the 900 that are left
  finish();
  assert.strictEqual(maka('ana'), 1100, 'the winnings arrive in the stack at the poker table');
  assert.strictEqual(room.poker.seatChips('ana'), 1100);
  assert.strictEqual(store.activeLobby('ana'), room.code, 'poker still holds the wallet');
  room.tipDealer('ana', 25);
  assert.strictEqual(maka('ana'), 1075); assert.strictEqual(room.tips.poker, 25);
  assert.throws(() => room.tipDealer('ana', 7), /5, 10 or 25/); assert.throws(() => room.tipDealer('cy', 5), /dealer/);
  room.stand('ana');
  assert.strictEqual(store.activeLobby('ana'), null);

  // ---- the server stops mid-round: bets and buy-ins go back ----
  act('bo', 'blackjack', 'bet', { amount: 200 });
  room.stand('ana'); await room.sit('cy', 'liars', 0); await room.sit('di', 'liars', 1);
  act('cy', 'liars', 'start', { mode: 'deck' });
  assert.strictEqual(maka('cy'), 950);
  room.refundPots();
  assert.deepStrictEqual(['bo', 'cy', 'di'].map(maka), [1000, 1000, 1000]);
  room.refundPots();
  assert.strictEqual(maka('bo'), 1000, 'only once');

  // ---- being removed from the lobby in the middle of a game ----
  room.remove('di');
  assert.strictEqual(room.club.liars.phase, 'over');
  assert.strictEqual(room.club.liars.seatOf('di'), -1);
  ['bo', 'cy'].forEach((id) => room.stand(id));

  // ---- Werewolf: a ghost walks around and stays a ghost; roles only reach who may know ----
  join(room, 'di'); join(room, 'fi');
  const w = ['ana', 'bo', 'cy', 'di', 'ed', 'fi'];
  for (let i = 0; i < 6; i++) await room.sit(w[i], 'werewolf', i);
  act('ana', 'werewolf', 'start');
  sent.length = 0; room.broadcastClub('werewolf');
  w.forEach((id) => {
    const mine = sent.filter(([to, ev]) => to === `sock-${id}` && ev === 'werewolf').pop()[2];
    assert.deepStrictEqual(mine.game.players.filter((p) => p.role).map((p) => p.id), [id]);
  });
  const W = room.club.werewolf;
  const victim = W.game.players.find((p) => p.role === 'villager').id;
  while (W.phase !== 'wolves') { clock.t = Math.max(W.deadline, W.readyAt); room.tickClub(); }
  act(W.game.players.find((p) => p.role === 'wolf').id, 'werewolf', 'wolf', { target: victim });
  while (W.phase !== 'discuss') { clock.t = Math.max(W.deadline, W.readyAt); room.tickClub(); }
  assert(W.isGhost(victim));
  room.stand(victim);
  assert(W.isGhost(victim)); assert.strictEqual(room.players.get(victim).table, null);
  assert.deepStrictEqual(W.chatFor(victim), [victim]);
  assert.strictEqual(room.clubView('werewolf', victim).me.outside, false, "ghosts can't tell passers-by either");

  // ---- house rules ----
  assert.throws(() => room.setHouseRules('bo', { bjMin: 5 }), /host/);
  room.setHouseRules(room.hostId, { bjMin: 50, bjMax: 20, dealerSpeed: 'fast', wolves: 2, spyMinutes: 99 });
  assert.deepStrictEqual([g.min, g.max, g.pace, W.wolfCount, room.club.spy.minutes], [50, 50, 0.5, 2, 20]);
  assert.strictEqual(room.settings.liarsFee, 50, 'the rest stays');
  await store.close();
  console.log('club tables OK');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
