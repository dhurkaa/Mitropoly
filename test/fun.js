'use strict';
/*
 * The small things: pictures on the Wall of Fame, bounties at the poker table (no Maka is ever lost or made),
 * tipsy, dozing off, and the weather outside.
 */
const assert = require('assert');
const { RoomManager, tempFile, makeStore, makeRoom, join, silence } = require('./helpers');
const { MAX } = require('../server/fame');
const { HELD } = require('../server/held');
const { oddsOf, OPEN_MS } = require('../server/sidebets');
const { Weather, kindOf } = require('../server/weather');

silence();
async function club(settings = {}, store = null) {
  const sent = [];
  const io = { to: (to) => ({ emit: (ev, m) => sent.push([to, ev, m]), except: () => ({ emit() {} }) }) };
  store = store || await makeStore(tempFile('fun'));
  const clock = { t: 1e9 };
  const manager = new RoomManager(io, store);
  const room = makeRoom(manager, settings, clock);
  for (const id of ['ana', 'bo', 'cy']) { join(room, id); await room.loadWallet(id); }
  const maka = () => ['ana', 'bo', 'cy'].reduce((n, id) => n + (room.players.has(id) ? room.walletOf(id) : store.peek(id).chips) + (room.owed.get(id) || 0), 0) + room.bounties.list.reduce((n, b) => n + b.amount, 0);
  return { room, clock, sent, store, maka, manager };
}
const JPG = `data:image/jpeg;base64,/9j/${'A'.repeat(200)}`;

(async () => {
  // ---- a challenge finished during a poker hand: paid when the hand is over, exactly what was announced ----
  {
    const { room, sent } = await club();
    await room.sit('ana', 'poker', 0); await room.sit('bo', 'poker', 1);
    if (room.poker.phase === 'waiting') room.poker.startHand();
    const chips = () => room.poker.seats.reduce((n, s) => n + (s ? s.chips : 0), 0);
    assert.strictEqual(room.poker.phase, 'playing', 'a hand is on');
    const p = room.progress.of('ana'); p.day.list = []; p.week.list = [{ id: 'w3', from: 0, done: false }];
    const before = chips(); const all = room.walletOf('ana') + room.walletOf('bo') + room.poker.hand.players.reduce((n, x) => n + x.total, 0); sent.length = 0;
    room.progress.add('ana', 'pk.72');
    const said = sent.filter(([, ev, m]) => ev === 'progress' && m.t === 'challenge').reduce((n, [, , m]) => n + m.maka, 0);
    assert.strictEqual(said, 250, 'the reward is announced');
    assert.strictEqual(chips(), before, 'nobody gets new chips in the middle of a hand');
    assert.strictEqual(room.owed.get('ana'), said);
    const turn = room.poker.hand.players[room.poker.hand.toAct].id;
    assert.strictEqual(room.pokerAct(turn, 'fold', {}).ok, true);
    room.tick(); room.tick();
    assert.strictEqual(room.owed.size, 0);
    assert.strictEqual(chips(), all + said, 'when the hand is over the table holds exactly that much more, once');
  }

  // ---- the Wall of Fame ----
  {
    const { room, clock, sent } = await club();
    ['data:image/png;base64,AAAA', 'data:image/jpeg;base64,AAAA', 'https://x.example/a.jpg', `data:image/jpeg;base64,/9j/${'A'.repeat(300000)}`, null, {}].forEach((image) => assert.throws(() => room.fame.pin('ana', { image }), /pinned/));
    room.fame.pin('ana', { image: JPG, caption: '  <Best\nnight> ever, the best night of all of them ' });
    assert.strictEqual(room.fame.list[0].caption, 'Best night ever, the best night of all o');
    assert.throws(() => room.fame.pin('ana', { image: JPG }), /One picture/);
    const seen = sent.filter(([, ev]) => ev === 'fame').pop()[2];
    assert(!JSON.stringify(seen).includes('base64'), 'the list carries no pictures');
    room.fame.star('bo', 1); room.fame.star('cy', 1); room.fame.star('cy', 1);
    assert.deepStrictEqual(room.fame.view()[0].stars, ['bo'], 'a second star takes the first back');
    assert.throws(() => room.fame.remove('cy', 1), /Only the host/);
    for (let i = 0; i < MAX + 4; i++) { clock.t += 10000; room.fame.pin('bo', { image: JPG }); }
    assert.strictEqual(room.fame.list.length, MAX, 'the wall is full');
    assert(room.fame.list.some((f) => f.id === 1), 'the starred one stays');
    room.fame.remove('ana', 1); assert.throws(() => room.fame.find(1), /gone/);
  }

  // ---- bounties ----
  {
    const { room, clock, maka, store } = await club();
    const start = maka();
    const ana = room.walletOf('ana');
    assert.throws(() => room.bounties.put('ana', 'ana', 50), /another/);
    [9, 5001, 12.5, 'x', -50].forEach((n) => assert.throws(() => room.bounties.put('ana', 'bo', n), /10 to 5000/));
    room.bounties.put('ana', 'bo', 50);
    assert.throws(() => room.bounties.put('ana', 'bo', 50), /already/);
    room.bounties.put('cy', 'bo', 30);
    assert.strictEqual(room.walletOf('ana'), ana - 50);
    assert.strictEqual(room.publicPlayers().find((p) => p.id === 'bo').bounty, 80);
    assert.strictEqual(maka(), start);
    // Cy knocks Bo out; it is paid once the cards have been shown.
    const at = clock.t + 3000;
    room.bounties.claim('cy', 'bo', at);
    assert.strictEqual(room.bounties.on('bo'), 80, 'not before the cards are turned over');
    clock.t += 3100; room.bounties.tick();
    assert.strictEqual(room.bounties.on('bo'), 0);
    assert.strictEqual(room.walletOf('cy'), ana + 50, 'Cy collects both');
    assert.strictEqual(maka(), start, 'nothing lost, nothing made');
    assert.strictEqual(HELD.size, 0);

    // The one with the bounty goes home: it comes back.
    room.bounties.put('ana', 'bo', 100);
    room.remove('bo');
    assert.strictEqual(room.walletOf('ana'), ana - 50, 'the bounty came back');
    assert.strictEqual(maka(), start);

    // A crash: the held Maka is given back the next time the wallet is loaded, and only once.
    room.bounties.put('ana', 'cy', 200);
    assert.strictEqual(room.progress.held('ana'), 200);
    const before = room.walletOf('ana');
    await room.loadWallet('ana');
    assert.strictEqual(room.walletOf('ana'), before, 'still held: nothing comes back');
    HELD.clear(); room.bounties.list = []; // (the server is a new one)
    const next = await club({}, store);
    assert.strictEqual(next.room.walletOf('ana'), before + 200);
    await next.room.loadWallet('ana');
    assert.strictEqual(next.room.walletOf('ana'), before + 200);
  }
  // A real hand: all in, and the loser's head was worth something.
  {
    const { room, clock, maka } = await club({ buyIn: 200 });
    const paid = []; room.progress.pay = (id, n) => paid.push(n); // (a daily challenge may pay out on the way: not what is counted here)
    const start = maka();
    room.bounties.put('cy', 'ana', 40); room.bounties.put('cy', 'bo', 40);
    await room.sit('ana', 'poker', 0); await room.sit('bo', 'poker', 1);
    for (let i = 0; i < 4000 && room.bounties.list.length === 2; i++) {
      clock.t += 250; if (i % 4 === 0) { room.poker.tick(); room.tick(); }
      ['ana', 'bo'].forEach((id) => { const r = room.pokerAct(id, 'allin'); if (!r.ok) room.pokerAct(id, 'call'); });
    }
    assert.strictEqual(room.bounties.list.length, 1, 'one of them was knocked out and the bounty was paid');
    for (let i = 0; i < 80; i++) { clock.t += 250; if (i % 4 === 0) { room.poker.tick(); room.tick(); } if (room.owed.size === 0 && room.poker.phase !== 'playing') break; }
    assert.strictEqual(maka(), start, 'every Maka is accounted for'); assert(paid.every((n) => n > 0));
  }

  // ---- side bets ----
  {
    const near = (list) => list.map(([a, b]) => `${a}/${b}`).join(' ');
    assert.strictEqual(near(oddsOf([{ wins: 9, games: 10 }, { wins: 0, games: 2 }])), '1/1 1/1', 'somebody new: even money');
    assert.strictEqual(near(oddsOf([{ wins: 0, games: 0 }, { wins: 0, games: 0 }, { wins: 0, games: 0 }])), '2/1 2/1 2/1');
    assert.strictEqual(near(oddsOf([{ wins: 18, games: 20 }, { wins: 2, games: 20 }])), '1/5 5/1');
    HELD.clear(); // (the lobbies above are gone)
    const { room, clock, sent, store, maka } = await club();
    join(room, 'dan'); await room.loadWallet('dan');
    const total = () => maka() + (room.players.has('dan') ? room.walletOf('dan') : store.peek('dan').chips) + room.progress.held('cy') + room.progress.held('dan');
    const start = total();
    const B = room.sideBets;
    assert.throws(() => B.put('cy', 'darts', 0, 50), /no match/);
    await room.dartsAct('ana', 'create', { mode: '301' }); await room.dartsAct('bo', 'join'); await room.dartsAct('ana', 'start');
    assert.deepStrictEqual(B.view().darts.sides.map((s) => s.ids[0]), room.darts.game.players.map((p) => p.id));
    assert.throws(() => B.put('ana', 'darts', 0, 50), /in this match/);
    [4, 101, 7.5, NaN].forEach((n) => assert.throws(() => B.put('cy', 'darts', 0, n), /5 to 100/));
    assert.throws(() => B.put('cy', 'darts', 5, 50), /Pick who/);
    B.put('cy', 'darts', 0, 50); assert.throws(() => B.put('cy', 'darts', 1, 50), /One bet/);
    B.put('dan', 'darts', 1, 40);
    assert.strictEqual(total(), start, 'the stakes are held');
    B.first('darts'); assert(B.view().darts.open, 'open for 25 seconds at least');
    clock.t += OPEN_MS + 100; B.tick(); assert(!B.view().darts.open); assert.throws(() => B.put('dan', 'darts', 1, 5), /closed/);
    // Dan goes home; the first one wins: even money for Cy.
    room.remove('dan'); assert.strictEqual(room.progress.held('dan'), 40, 'the bet stays on');
    const cy = room.walletOf('cy');
    room.darts.win([room.darts.game.players[0]], 'finish');
    assert.strictEqual(room.walletOf('cy'), cy, 'not before the dart has landed'); clock.t += 1600; B.tick();
    assert.strictEqual(room.walletOf('cy'), cy + 100); assert.strictEqual(room.progress.held('dan'), 0); assert.strictEqual(HELD.size, 0);
    assert(sent.some(([to, ev, m]) => to === 'sock-cy' && ev === 'notice' && /won: 100/.test(m.text)));

    // Somebody leaves the match: every stake comes back.
    const was = room.walletOf('cy');
    await room.dartsAct('ana', 'create', { mode: '301' }); await room.dartsAct('bo', 'join'); await room.dartsAct('ana', 'start');
    B.put('cy', 'darts', 1, 60); room.darts.leave(room.darts.game.players[1].id); B.tick(); clock.t += 2000; B.tick();
    assert.strictEqual(room.walletOf('cy'), was); assert.strictEqual(Object.keys(B.view()).length, 0);
    // Somebody who won and had already gone home finds it in their wallet the next time.
    await room.loadWallet('cy');
    join(room, 'dan'); await room.loadWallet('dan'); const dan = room.walletOf('dan');
    if (room.darts.game) ['ana', 'bo'].forEach((id) => room.darts.leave(id));
    await room.dartsAct('ana', 'create', { mode: '301' }); await room.dartsAct('bo', 'join'); await room.dartsAct('ana', 'start');
    B.put('dan', 'darts', 0, 30); room.remove('dan'); room.darts.win([room.darts.game.players[0]], 'finish'); clock.t += 2000; B.tick();
    join(room, 'dan'); await room.loadWallet('dan'); assert.strictEqual(room.walletOf('dan'), dan + 30, 'paid on the way back in'); assert.strictEqual(room.progress.held('dan'), 0);
    // Pool, both ways, through the real table.
    await room.sit('ana', 'pool', 0); await room.sit('bo', 'pool', 1);
    room.clubAct('ana', 'pool', 'start', { mode: '1v1' }); assert(B.view().pool.open);
    B.put('dan', 'pool', 1, 20); const d0 = room.walletOf('dan');
    room.club.pool.winMatch(1); assert.strictEqual(room.walletOf('dan'), d0); clock.t += 60000; B.tick(); assert.strictEqual(room.walletOf('dan'), d0 + 40);
    room.settings.sideBets = 0; B.open('darts', () => true, [{ name: 'a', ids: ['ana'] }, { name: 'b', ids: ['bo'] }], 'da'); assert(!B.view().darts, 'switched off by the host');
  }

  // ---- tipsy: a look, nothing else ----
  {
    const { room } = await club();
    const p = room.players.get('ana');
    const real = Date.now; let t = real(); Date.now = () => t;
    const have = (type) => { p.drink = { type, sips: 8 }; for (let i = 0; i < 3; i++) { t += 5000; room.drink('ana', { op: 'sip' }); } p.drink = null; };
    have('beer'); have('wine'); assert.strictEqual(room.tipsy(p), 0, 'two glasses are nothing');
    have('beer'); assert(room.tipsy(p) > 0, 'the third one does it');
    assert(room.publicPlayers().find((o) => o.id === 'ana').tipsy > 0);
    room.settings.tipsy = false; assert.strictEqual(room.tipsy(p), 0, 'off for the whole lobby'); room.settings.tipsy = true;
    have('coffee'); assert.strictEqual(room.tipsy(p), 0, 'coffee helps');
    have('rakia'); have('rakia'); assert(room.tipsy(p) > 0); t += 20 * 60000; assert.strictEqual(room.tipsy(p), 0, 'and so does time');
    Date.now = real;
    room.doze('ana', true); assert(room.publicPlayers()[0].asleep); room.doze('ana', false); assert(!room.publicPlayers()[0].asleep);
  }

  // ---- the weather ----
  {
    assert.deepStrictEqual([0, 3, 45, 61, 80, 73, 86, 95, undefined].map(kindOf), ['clear', 'cloudy', 'fog', 'rain', 'rain', 'snow', 'snow', 'storm', 'clear']);
    let t = 0, asked = 0, code = 73, here = false; const told = [];
    const w = new Weather({ get: async () => { asked++; if (code === 'down') throw new Error('offline'); return { ok: true, json: async () => ({ current: { weather_code: code } }) }; }, anybody: () => here, tell: (k) => told.push(k), now: () => t });
    await w.tick(); assert.strictEqual(asked, 0, 'nobody there: nothing is asked');
    here = true; await w.tick(); await w.tick(); assert.strictEqual(asked, 1); assert.deepStrictEqual(told, ['snow']);
    t += 15 * 60000; code = 'down'; await w.tick(); assert.strictEqual(w.kind, 'snow', 'the last answer stays');
  }
  process.stdout.write('fun: all ok\n');
  process.exit(0);
})().catch((e) => { process.stdout.write(`${e.stack}\n`); process.exit(1); });
