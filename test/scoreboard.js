'use strict';
/*
 * Session chalkboard: Profit, Rebuys and Total Loss add up across rebuys, side pots, split pots
 * and players leaving mid-session. Expected values are tracked here independently from the
 * stacks on the table, not from the engine's own hand summaries.
 */
const assert = require('assert');
const { RoomManager, fakeIo, tempFile, makeStore, makeRoom, join, silence } = require('./helpers');

silence();

(async () => {
  const store = await makeStore(tempFile('board'));
  const manager = new RoomManager(fakeIo, store);
  const rowOf = (room, id) => room.scoreboard().rows.find((r) => r.id === id);

  // ================= exact: split pot =================
  {
    const clock = { t: 0 };
    const room = makeRoom(manager, { buyIn: 1000 }, clock);
    ['s1_aaaaaaa', 's2_aaaaaaa', 's3_aaaaaaa'].forEach((id) => join(room, id));
    await room.sit('s1_aaaaaaa', 'poker', 0);
    await room.sit('s2_aaaaaaa', 'poker', 1);
    await room.sit('s3_aaaaaaa', 'poker', 2);
    clock.t += 10000; room.poker.tick();
    const hp = (id) => room.poker.hand.players.find((p) => p.id === id);
    // s1 and s2 both play the board (a straight); s3 has nothing better.
    hp('s1_aaaaaaa').hole = ['2c', '3d']; hp('s2_aaaaaaa').hole = ['2h', '3s']; hp('s3_aaaaaaa').hole = ['4c', '4d'];
    room.poker.hand.deck = ['5s', '6s', '7s', 'Ts', 'Jd', 'Qh', 'Kc', 'Ad']; // pops: Ad Kc Qh | Jd | Ts
    let g = 0;
    while (room.poker.phase === 'playing' && g++ < 30) {
      const s = room.poker.snapshot();
      const cur = s.seats[s.hand.toActSeat];
      const want = s.hand.street === 'preflop' ? 200 : 0;
      if (want && s.hand.currentBet < want) assert(room.pokerAct(cur.id, 'raise', { to: want }).ok);
      else assert(room.pokerAct(cur.id, s.hand.currentBet > cur.bet ? 'call' : 'check').ok);
    }
    const res = room.poker.hand.results;
    assert.strictEqual(res.winners.length, 3, 'board plays: three-way split'); // A-high straight on the board
    // Everyone gets their 200 back: no profit, no loss.
    ['s1_aaaaaaa', 's2_aaaaaaa', 's3_aaaaaaa'].forEach((id) => {
      assert.strictEqual(rowOf(room, id).profit, 0);
      assert.strictEqual(rowOf(room, id).lost, 0);
    });
  }
  {
    // Two-way split, third player loses 300: each winner +150.
    const clock = { t: 0 };
    const room = makeRoom(manager, { buyIn: 1000 }, clock);
    ['t1_aaaaaaa', 't2_aaaaaaa', 't3_aaaaaaa'].forEach((id) => join(room, id));
    await room.sit('t1_aaaaaaa', 'poker', 0);
    await room.sit('t2_aaaaaaa', 'poker', 1);
    await room.sit('t3_aaaaaaa', 'poker', 2);
    clock.t += 10000; room.poker.tick();
    const hp = (id) => room.poker.hand.players.find((p) => p.id === id);
    hp('t1_aaaaaaa').hole = ['As', 'Kd']; hp('t2_aaaaaaa').hole = ['Ah', 'Kc']; hp('t3_aaaaaaa').hole = ['7c', '2d'];
    room.poker.hand.deck = ['Qh', '3s', '4h', 'Js', '9c', '8d', 'Ac', '2c']; // board: 2c Ac 8d | 9c | Js
    let g = 0;
    while (room.poker.phase === 'playing' && g++ < 30) {
      const s = room.poker.snapshot();
      const cur = s.seats[s.hand.toActSeat];
      if (s.hand.street === 'preflop' && s.hand.currentBet < 300) assert(room.pokerAct(cur.id, 'raise', { to: 300 }).ok);
      else assert(room.pokerAct(cur.id, s.hand.currentBet > cur.bet ? 'call' : 'check').ok);
    }
    const res = room.poker.hand.results;
    assert.deepStrictEqual(res.winners.map((w) => w.id).sort(), ['t1_aaaaaaa', 't2_aaaaaaa']);
    assert.strictEqual(rowOf(room, 't1_aaaaaaa').profit, 150);
    assert.strictEqual(rowOf(room, 't2_aaaaaaa').profit, 150);
    assert.strictEqual(rowOf(room, 't3_aaaaaaa').profit, -300);
    assert.strictEqual(rowOf(room, 't3_aaaaaaa').lost, 300);
    assert.strictEqual(rowOf(room, 't1_aaaaaaa').lost, 0);
    assert.deepStrictEqual(room.scoreboard().rows.map((r) => r.id).slice(2), ['t3_aaaaaaa'], 'sorted by profit');
  }

  // ================= exact: side pot + rebuy =================
  {
    const clock = { t: 0 };
    const room = makeRoom(manager, { buyIn: 1000 }, clock);
    ['u1_aaaaaaa', 'u2_aaaaaaa', 'u3_aaaaaaa'].forEach((id) => join(room, id));
    store.create('u1_aaaaaaa', 'secret-of-u1_aaaaaaa', 'u1', 100);
    store.create('u2_aaaaaaa', 'secret-of-u2_aaaaaaa', 'u2', 300);
    store.create('u3_aaaaaaa', 'secret-of-u3_aaaaaaa', 'u3', 300);
    await room.sit('u1_aaaaaaa', 'poker', 0);
    await room.sit('u2_aaaaaaa', 'poker', 1);
    await room.sit('u3_aaaaaaa', 'poker', 2);
    clock.t += 10000; room.poker.tick();
    const hp = (id) => room.poker.hand.players.find((p) => p.id === id);
    hp('u1_aaaaaaa').hole = ['As', 'Ad']; hp('u2_aaaaaaa').hole = ['Ks', 'Kd']; hp('u3_aaaaaaa').hole = ['7c', '2h'];
    room.poker.hand.deck = ['Qh', '4c', 'Jc', '8s', '9d', '3h'];
    let g = 0;
    while (room.poker.phase === 'playing' && g++ < 20) { const s = room.poker.snapshot(); room.pokerAct(s.seats[s.hand.toActSeat].id, 'allin'); }
    assert.strictEqual(room.poker.hand.results.pots.length, 2, 'main pot + side pot');
    assert.strictEqual(rowOf(room, 'u1_aaaaaaa').profit, 200);
    assert.strictEqual(rowOf(room, 'u2_aaaaaaa').profit, 100);
    assert.strictEqual(rowOf(room, 'u3_aaaaaaa').profit, -300);
    assert.strictEqual(rowOf(room, 'u3_aaaaaaa').lost, 300);
    // u3 is broke: rebuys. Profit doesn't move (the rebuy is subtracted), Rebuys goes up.
    assert(room.pokerAct('u3_aaaaaaa', 'rebuy').ok);
    assert.strictEqual(room.poker.seatChips('u3_aaaaaaa'), 1000);
    assert.strictEqual(rowOf(room, 'u3_aaaaaaa').profit, -300);
    assert.strictEqual(rowOf(room, 'u3_aaaaaaa').rebuys, 1);
    // Leaves mid-session: stays on the board, greyed out.
    room.stand('u3_aaaaaaa');
    assert.strictEqual(rowOf(room, 'u3_aaaaaaa').seated, false);
    assert.strictEqual(rowOf(room, 'u3_aaaaaaa').profit, -300);
    room.remove('u3_aaaaaaa');
    assert(rowOf(room, 'u3_aaaaaaa'), 'players who left the lobby stay on the board');
  }

  // ================= random session =================
  for (let game = 0; game < 12; game++) {
    const clock = { t: 0 };
    const room = makeRoom(manager, { buyIn: 300 + game * 50, blindsLevel: game % 4, rebuyWaits: [0] }, clock);
    const n = 3 + (game % 5);
    const ids = Array.from({ length: n }, (_, i) => `g${game}p${i}_xxxxx`);
    let seed = 11 + game;
    const rng = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const exp = {}; // independent bookkeeping per player
    // Prizes for challenges land in the same stack, but they are not won at poker.
    // Booked when they are really paid: into the stack, or into the wallet of somebody who has left the table.
    const adjust = room.adjustWallet.bind(room);
    room.adjustWallet = (id, n) => { const e = exp[id]; e.prize += n; if (room.poker.seatOf(id) < 0 && e.left !== null) e.left += n; adjust(id, n); };
    for (const [i, id] of ids.entries()) {
      join(room, id);
      store.create(id, `secret-of-${id}`, id, 100 + Math.floor(rng() * 900)); // they arrive with different saved bankrolls
      await room.sit(id, 'poker', i);
      exp[id] = { start: room.poker.seatChips(id), rebuyChips: 0, rebuys: 0, lost: 0, left: null, prize: 0 };
    }
    const seated = (id) => room.poker.seatChips(id) !== null;
    let before = null;
    let hands = 0;
    let sidePots = 0;
    let splits = 0;
    const check = (label) => {
      const rows = room.scoreboard().rows;
      if (room.poker.phase !== 'playing') assert.strictEqual(rows.reduce((s, r) => s + r.profit, 0), 0, `${label}: profits add up to zero`);
      ids.forEach((id) => {
        const r = rows.find((x) => x.id === id);
        const e = exp[id];
        const now = (seated(id) ? room.poker.seatChips(id) : e.left) + room.poker.inPot(id) - e.prize;
        assert.strictEqual(r.profit, now - e.start - e.rebuyChips, `${label}: profit of ${id}`);
        assert.strictEqual(r.rebuys, e.rebuys, `${label}: rebuys of ${id}`);
        assert.strictEqual(r.lost, e.lost, `${label}: loss of ${id}`);
        assert.strictEqual(r.seated, seated(id));
      });
    };
    for (let step = 0; step < 3000 && hands < 150; step++) {
      clock.t += 1000;
      if (room.poker.phase !== 'playing') {
        if (before) {
          // hand over: each player's net from their stack before and after
          Object.entries(before).forEach(([id, b]) => {
            const after = seated(id) ? room.poker.seatChips(id) : exp[id].left;
            const net = after - exp[id].prize - b;
            if (net < 0) exp[id].lost += -net;
          });
          const r = room.poker.hand && room.poker.hand.results;
          if (r && r.pots && r.pots.length > 1) sidePots++;
          if (r && r.pots && r.pots.some((p) => p.winners.length > 1)) splits++;
          before = null;
          check(`after hand ${hands}`);
        }
        // Between hands: busted players rebuy, someone may leave, someone may come back.
        for (const id of ids) {
          if (seated(id) && room.poker.seatChips(id) < room.poker.bb && rng() < 0.6) {
            assert(room.pokerAct(id, 'rebuy').ok);
            exp[id].rebuys += 1;
            exp[id].rebuyChips += room.poker.buyIn;
          } else if (seated(id) && rng() < 0.01) {
            room.stand(id);
            exp[id].left = store.peek(id).chips;
          } else if (!seated(id) && rng() < 0.05) {
            const free = [...Array(8).keys()].find((k) => !room.seatTaken('poker', k));
            if (free !== undefined) { await room.sit(id, 'poker', free); exp[id].left = null; }
          }
        }
        if (room.poker.tick() && room.poker.phase === 'playing') {
          hands++;
          before = {};
          room.poker.hand.players.forEach((p) => { before[p.id] = room.poker.seatChips(p.id) + room.poker.inPot(p.id) - exp[p.id].prize; });
          check(`start of hand ${hands}`);
        }
        continue;
      }
      const s = room.poker.snapshot();
      const seat = s.seats[s.hand.toActSeat];
      const toCall = s.hand.currentBet - seat.bet;
      const x = rng();
      let res;
      if (x < 0.1) res = room.pokerAct(seat.id, 'fold');
      else if (x < 0.2) res = room.pokerAct(seat.id, 'allin');
      else if (x < 0.35) res = room.pokerAct(seat.id, 'raise', { to: s.hand.currentBet + s.hand.minRaise * (1 + Math.floor(rng() * 3)) });
      else res = room.pokerAct(seat.id, toCall > 0 ? 'call' : 'check');
      if (!res.ok) res = room.pokerAct(seat.id, toCall > 0 ? 'call' : 'check');
      assert(res.ok, res.error);
      // Somebody walks away mid-hand: what they put in stays in the pot (and is lost).
      if (rng() < 0.01) {
        const id = ids.find((k) => seated(k) && rng() < 0.4);
        if (id) { room.stand(id); exp[id].left = store.peek(id).chips; }
      }
      if (room.poker.phase === 'playing') check(`hand ${hands} step ${step}`);
    }
    assert(hands > 20, `only ${hands} hands`);
    console.log(`  session ${game}: ${n} players, ${hands} hands, ${sidePots} with side pots, ${splits} split, ${ids.reduce((s, id) => s + exp[id].rebuys, 0)} rebuys`);
  }

  console.log('OK: scoreboard Profit / Rebuys / Total Loss add up (split pots, side pots, rebuys, leaving mid-hand and mid-session).');
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
