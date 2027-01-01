'use strict';
/*
 * Progression: levels, achievements, challenges (Kosovo's midnight and Monday), the daily wheel, cosmetics,
 * rivals, prizes that wait for the end of a poker hand, the VIP Lounge, and every game reporting its results.
 */
const assert = require('assert');
const D = require('../server/game/progressData');
const { Progress, dayKey, weekKey } = require('../server/progress');
const { RoomManager, tempFile, makeStore, makeRoom, join, playOut, silence } = require('./helpers');

silence();
const utc = (s) => Date.parse(`${s}Z`);
function bench(names = ['ana', 'bo', 'cy']) {
  const recs = Object.fromEntries(names.map((n) => [n, { name: n }]));
  const out = []; const all = []; const paid = {};
  const clock = { t: utc('2027-01-04T12:00:00') }; // a Monday
  const pr = new Progress({ record: (id) => recs[id] || null, save: (id, p) => Object.assign(recs[id], p), pay: (id, n) => { paid[id] = (paid[id] || 0) + n; }, tell: (id, m) => out.push([id, m]), cheer: (m) => all.push(m), now: () => clock.t, rng: () => 0.5 });
  return { pr, recs, out, all, paid, clock };
}
const deal = (pr, id, k, ids) => { const p = pr.of(id); p[k].list = ids.map((c) => ({ id: c, from: p.stat[(k === 'day' ? D.DAILY : D.WEEKLY).find((x) => x.id === c).stat] || 0, done: false })); return p; };

// ---- the data makes sense ----
{
  assert(D.ACHIEVEMENTS.length >= 40, 'at least 40 achievements');
  assert(D.DAILY.length + D.WEEKLY.length >= 60, 'at least 60 challenges');
  [D.ACHIEVEMENTS, D.DAILY, D.WEEKLY, D.COSMETICS].forEach((l) => assert.strictEqual(new Set(l.map((x) => x.id)).size, l.length, 'every id once'));
  // Every counter that is asked for is also counted somewhere.
  const fs = require('fs'); const path = require('path');
  const src = ['progress.js', 'progressHooks.js', 'rooms.js', 'clubLife.js', 'raid.js', 'fame.js', 'bounty.js', 'sidebets.js'].map((f) => fs.readFileSync(path.join(__dirname, '..', 'server', f), 'utf8')).join('\n');
  const waiting = new Set();
  [...D.ACHIEVEMENTS, ...D.DAILY, ...D.WEEKLY].forEach((c) => assert(src.includes(`'${c.stat}'`) || src.includes(`.${c.stat}`) || waiting.has(c.stat), `${c.id}: nothing counts ${c.stat}`));
  D.COSMETICS.forEach((c) => { assert(D.SLOTS[c.slot] && D.RARITY[c.rarity]); if (c.how.ach) assert(D.ACHIEVEMENTS.some((a) => a.id === c.how.ach), c.id); });
  Object.entries(D.DEFAULTS).forEach(([slot, id]) => assert.deepStrictEqual([D.cosmetic(id).slot, D.cosmetic(id).how], [slot, {}]));
  for (let n = 1; n <= 50; n++) { assert.strictEqual(D.levelOf(D.xpFor(n)), n); if (n > 1) assert.strictEqual(D.levelOf(D.xpFor(n) - 1), n - 1); }
  assert.strictEqual(D.levelOf(1e9), 50);
  assert.deepStrictEqual([1, 9, 10, 20, 30, 39, 40, 50].map((l) => D.tierOf(l).id), ['bronze', 'bronze', 'silver', 'gold', 'platinum', 'platinum', 'diamond', 'diamond']);
}

// ---- the owner can make somebody Diamond: only them, and never downwards ----
{
  const recs = { boss: { progress: { xp: 90 } }, bo: {}, top: { progress: { xp: 50000 } } };
  const make = (o) => new Progress({ record: (id) => recs[id] || null, save: (id, p) => Object.assign(recs[id], p), ...o });
  const pr = make({ diamonds: ['boss', 'top', 'stranger'] });
  assert.strictEqual(pr.card('boss').level, 40); assert.strictEqual(D.tierOf(pr.card('boss').level).id, 'diamond');
  assert.strictEqual(recs.boss.progress.xp, D.xpFor(40), 'and it is saved');
  assert.strictEqual(pr.card('bo').level, 1, 'nobody else');
  assert.strictEqual(pr.of('top').xp, 50000, 'whoever has more keeps it');
  assert.strictEqual(pr.card('stranger').level, 1, 'no record (or a wrong key): nothing');
  pr.gain('boss', pr.of('boss'), 100, 'test', 0, false); assert.strictEqual(pr.of('boss').xp, D.xpFor(40) + 100, 'they go on from there');
  const was = process.env.DIAMOND_PLAYERS;
  process.env.DIAMOND_PLAYERS = ' a1 ,b2,, '; assert.deepStrictEqual([...make({}).diamonds], ['a1', 'b2']);
  delete process.env.DIAMOND_PLAYERS; assert.strictEqual(make({}).diamonds.size, 0, 'off unless it is set');
  if (was !== undefined) process.env.DIAMOND_PLAYERS = was;
}

// ---- days and weeks in Kosovo: an hour ahead of UTC in winter, two in summer ----
assert.strictEqual(dayKey(utc('2027-01-04T22:59:00')), '2027-01-04');
assert.strictEqual(dayKey(utc('2027-01-04T23:00:00')), '2027-01-05');
assert.strictEqual(dayKey(utc('2027-07-04T22:00:00')), '2027-07-05');
assert.strictEqual(weekKey(utc('2027-01-10T22:59:00')), '2027-01-04', 'Sunday night is still the old week');
assert.strictEqual(weekKey(utc('2027-01-10T23:00:00')), '2027-01-11');

// ---- XP, levels, the tier is announced to everybody ----
{
  const { pr, out, all, recs } = bench();
  pr.game('okey', [{ id: 'ana', won: true }, { id: 'bo', won: false }]);
  assert.deepStrictEqual([recs.ana.progress.xp, recs.bo.progress.xp], [30, 15]);
  assert(out.some(([id, m]) => id === 'ana' && m.t === 'xp' && m.n === 30 && m.level === 1));
  pr.gain('ana', pr.of('ana'), D.xpFor(10) - 31, 'test');
  assert.strictEqual(pr.card('ana').level, 9); assert.strictEqual(all.length, 0);
  pr.gain('ana', pr.of('ana'), 1, 'test');
  assert.deepStrictEqual(all, [{ t: 'tier', id: 'ana', tier: 'silver', level: 10 }]);
  assert(out.some(([, m]) => m.t === 'level' && m.level === 10 && m.unlocked.includes('tun4')));
  pr.boost = 2; const before = recs.bo.progress.xp;
  pr.game('okey', [{ id: 'bo', won: false }]); assert.strictEqual(recs.bo.progress.xp - before, 30, 'happy hour: twice the XP'); pr.boost = 1;
  assert.strictEqual(pr.of('nobody'), null); pr.add('nobody', 'pk.wins'); pr.game('okey', [{ id: 'nobody', won: true }]); // no record: nothing breaks
  assert.strictEqual(new Progress({ record: () => ({ progress: 'rubbish' }), save() {} }).of('x').xp, 0, 'a broken record starts fresh');
}

// ---- nothing is said before the screens have shown it ----
{
  const { pr, out, clock, recs } = bench();
  pr.add('ana', 'pk.wins', 1, clock.t + 5000);
  assert(recs.ana.progress.ach.pk1, 'saved at once'); assert.strictEqual(out.length, 0, 'but not announced');
  clock.t += 4999; pr.flush(); assert.strictEqual(out.length, 0);
  clock.t += 1; pr.flush(); assert.deepStrictEqual(out.map(([, m]) => m.t), ['ach', 'xp', 'level']);
}

// ---- achievements once, titles only when earned, streaks ----
{
  const { pr, out } = bench();
  pr.add('ana', 'pk.wins', 49); assert.throws(() => pr.setTitle('ana', 'pk50'), /earned/);
  pr.add('ana', 'pk.wins', 1); pr.add('ana', 'pk.wins', 1);
  assert.strictEqual(out.filter(([, m]) => m.t === 'ach' && m.id === 'pk50').length, 1);
  pr.setTitle('ana', 'pk50'); assert.strictEqual(pr.card('ana').title, 'Card Shark');
  assert.throws(() => pr.setTitle('ana', 'pk1'), /earned/, 'this one has no title');
  pr.setTitle('ana', null); assert.strictEqual(pr.card('ana').title, null);
  for (let i = 0; i < 19; i++) pr.streak('ana', 'pk.showRow', true);
  pr.streak('ana', 'pk.showRow', false); for (let i = 0; i < 19; i++) pr.streak('ana', 'pk.showRow', true);
  assert(!pr.of('ana').ach.pkshow, '19, a fold, 19: not in a row'); pr.streak('ana', 'pk.showRow', true); assert(pr.of('ana').ach.pkshow);
  pr.best('ana', 'pk.pot', 1999); pr.best('ana', 'pk.pot', 5); assert.strictEqual(pr.of('ana').stat['pk.pot'], 1999);
}

// ---- challenges: 3 + 3, paid once, new ones at midnight and on Monday, one swap a day ----
{
  const { pr, out, paid, clock } = bench();
  const first = pr.view('ana');
  assert.strictEqual(first.day.length, 3); assert.strictEqual(first.week.length, 3);
  assert.strictEqual(new Set(first.day.map((c) => c.id)).size, 3);
  assert.notDeepStrictEqual(first.day.map((c) => c.id), pr.view('bo').day.map((c) => c.id), 'not the same for everybody');
  deal(pr, 'ana', 'day', ['d2', 'd15', 'd23']); deal(pr, 'ana', 'week', ['w1', 'w6', 'w14']);
  pr.add('ana', 'pk.wins', 2); assert.deepStrictEqual(pr.view('ana').day[0].n, 2); assert(!paid.ana);
  pr.add('ana', 'pk.wins', 2); assert.strictEqual(paid.ana, D.REWARD.daily.maka); pr.add('ana', 'pk.wins', 3); assert.strictEqual(paid.ana, D.REWARD.daily.maka, 'paid once');
  assert.throws(() => pr.reroll('ana', 'd2'), /can't be swapped/, 'not a finished one');
  pr.reroll('ana', 'd15'); assert(!pr.view('ana').day.some((c) => c.id === 'd15')); assert.throws(() => pr.reroll('ana', 'd23'), /One swap a day/);
  pr.add('ana', 'pk.wins', 20); const won = out.find(([, m]) => m.t === 'challenge' && m.week);
  assert(won && D.cosmetic(won[1].gift).how.week && pr.view('ana').own.includes(won[1].gift), 'a weekly one brings a cosmetic');
  const week = pr.view('ana').week.map((c) => c.id);
  clock.t = utc('2027-01-04T23:00:00'); const next = pr.view('ana');
  assert(next.day.every((c) => !c.done && c.n === 0) && next.reroll, 'new at midnight'); assert.deepStrictEqual(next.week.map((c) => c.id), week);
  clock.t = utc('2027-01-10T23:00:00'); assert(pr.view('ana').week.every((c) => !c.done), 'new on Monday');
}

// ---- the wheel: once a day, the prize is really given ----
{
  for (let i = 0; i < D.WHEEL.length; i++) {
    const { pr, paid, recs, out, clock } = bench();
    const sum = D.WHEEL.reduce((n, x) => n + x.w, 0);
    const upTo = D.WHEEL.slice(0, i).reduce((n, x) => n + x.w, 0);
    pr.rng = () => (upTo + 0.5) / sum;
    assert.strictEqual(pr.spin('ana'), i); const prize = D.WHEEL[i];
    clock.t += 10000; pr.flush();
    if (prize.kind === 'maka') assert.strictEqual(paid.ana, prize.n);
    if (prize.kind === 'xp') assert(recs.ana.progress.xp >= prize.n);
    if (prize.kind === 'cosmetic') assert(recs.ana.progress.own.length === 1);
    assert(out.some(([, m]) => m.t === 'spun' && m.kind === prize.kind));
    assert.throws(() => pr.spin('ana'), /Come back tomorrow/); assert(pr.view('ana').spun);
    clock.t += 24 * 3600e3; pr.spin('ana');
  }
}

// ---- cosmetics: level, achievement, price; what you wear is what the others are sent ----
{
  const { pr } = bench(); let cash = 300; const charge = (n) => { if (cash < n) throw new Error('too little'); cash -= n; };
  assert.throws(() => pr.wear('ana', 'back2'), /don't have/); assert.throws(() => pr.buy('ana', 'back2', charge), /for sale/);
  pr.buy('ana', 'back1', charge); assert.strictEqual(cash, 0); assert.strictEqual(pr.card('ana').look.back, 'back1'); assert.throws(() => pr.buy('ana', 'back1', charge), /already/);
  assert.throws(() => pr.buy('ana', 'dice1', charge), /too little/); assert(!pr.view('ana').own.includes('dice1'));
  pr.gain('ana', pr.of('ana'), D.xpFor(5), 'test'); pr.wear('ana', 'back2'); assert.strictEqual(pr.card('ana').look.back, 'back2');
  pr.wear('ana', 'back0'); assert.strictEqual(pr.card('ana').look.back, 'back0'); assert.throws(() => pr.wear('ana', '__proto__'), /don't have/);
}

// ---- rivals ----
{
  const { pr, clock } = bench();
  for (let i = 0; i < 3; i++) pr.game('liars', [{ id: 'ana', won: false }, { id: 'bo', won: true }, { id: 'cy', won: false }]);
  pr.game('darts', [{ id: 'ana', won: true }, { id: 'bo', won: false }]);
  const v = pr.view('ana'); assert.deepStrictEqual(v.rivals.map((r) => [r.id, r.w, r.l]), [['bo', 1, 3]]); assert.strictEqual(v.nemesis.id, 'bo');
  assert.deepStrictEqual(pr.view('bo').rivals.map((r) => [r.id, r.w, r.l]).sort(), [['ana', 3, 1], ['cy', 3, 0]]);
  clock.t = utc('2027-02-01T12:00:00'); assert.strictEqual(pr.view('ana').nemesis, null, 'a new month, a clean slate');
  assert.deepStrictEqual(v.recent.map((r) => [r.g, r.w]), [['darts', 1], ['liars', 0], ['liars', 0], ['liars', 0]]);
}

// ---- in a lobby ----
(async () => {
  const store = await makeStore(tempFile('progress'));
  const sent = [];
  const io = { to: (to) => ({ emit: (ev, data) => sent.push([to, ev, data]) }) };
  const manager = new RoomManager(io, store);
  const clock = { t: utc('2027-01-04T12:00:00') };
  const room = makeRoom(manager, { happyHour: false, outages: false, buyIn: 1000, skipShuffle: true, liarsFee: 0 }, clock);
  const ids = ['ana_xxxx', 'bo_xxxxx', 'cy_xxxxx', 'di_xxxxx', 'ed_xxxxx'];
  for (const id of ids) { join(room, id); await room.loadWallet(id); }
  const stat = (id, k) => room.progress.of(id).stat[k] || 0;
  const xp = (id) => room.progress.of(id).xp;
  // No challenge may pay out by chance below.
  ids.forEach((id) => { const p = room.progress.of(id); p.day.list = []; p.week.list = []; });

  // Newcomers are announced one by one, 5 seconds apart.
  sent.length = 0; for (let i = 0; i < 12; i++) { room.tick(); clock.t += 1000; }
  assert.deepStrictEqual(sent.filter((s) => s[1] === 'entrance').map((s) => s[2].id), ids.slice(0, 3));
  room.entrances.length = 0;

  // Poker: a whole hand. Chips aren't touched by a prize until the hand is over.
  await room.sit(ids[0], 'poker', 0); await room.sit(ids[1], 'poker', 1);
  clock.t += 60000; room.poker.tick(); assert.strictEqual(room.poker.phase, 'playing');
  const stack = room.poker.seatChips(ids[0]);
  room.credit(ids[0], 77); assert.strictEqual(room.poker.seatChips(ids[0]), stack, 'not in the middle of a hand');
  playOut(room, clock); const total = () => ids.slice(0, 2).reduce((n, id) => n + room.poker.seatChips(id), 0);
  assert.strictEqual(total(), 2000); room.tick(); assert.strictEqual(total(), 2077, 'and after it, it is there');
  assert.strictEqual(stat(ids[0], 'pk.hands'), 1); assert.strictEqual(stat(ids[0], 'pk.show'), 1); assert.strictEqual(stat(ids[0], 'pk.wins') + stat(ids[1], 'pk.wins') > 0, true);
  // What only the server may know stays there.
  assert(!sent.some((s) => JSON.stringify(s[2] || '').includes('"hole":[[') || (s[1] === 'progress' && JSON.stringify(s[2]).includes('hole'))));
  room.stand(ids[0]); room.stand(ids[1]);

  // Okey, darts, Monopoly, Blackjack, Liar's, Spy, Werewolf, pool: each reports who played and who won.
  const played = (id) => room.progress.of(id).played;
  const before = xp(ids[0]);
  room.okey.round = { ids: { 0: ids[0], 1: ids[1] } }; room.okey.onRoundEnd({ mode: 'classic', deltas: {}, result: { winnerId: ids[0], kind: 'pairs', okeyFinish: true } }); room.okey.round = null;
  assert.strictEqual(xp(ids[0]) - before, 30 + 50 + 200); assert.deepStrictEqual(['wins', 'pairs', 'okey'].map((k) => stat(ids[0], `ok.${k}`)), [1, 1, 1]); assert.strictEqual(stat(ids[1], 'ok.rounds'), 1);

  const da = room.darts;
  assert(da.act(ids[0], 'Ana', 'create', { mode: '301', doubleOut: false }).ok); assert(da.act(ids[1], 'Bo', 'join').ok); assert(da.act(ids[0], 'Ana', 'start').ok);
  da.emit({ t: 'dart', id: ids[0], dart: { where: 'board', score: 60, mult: 3, seg: 20 } }); da.emit({ t: 'bull', id: ids[0] }); da.game.darts = [{ score: 60 }, { score: 40 }]; da.win([da.game.players[0]], 'finish');
  assert.deepStrictEqual(['points', 'treble', 'bull', 'wins', 'checkout'].map((k) => stat(ids[0], `da.${k}`)), [60, 1, 1, 1, 100]); assert.strictEqual(stat(ids[1], 'da.games'), 1);

  await room.sit(ids[0], 'monopoly', 0); await room.sit(ids[1], 'monopoly', 1); room.startMonopoly(ids[0]);
  const m = room.monopoly; const [a, b] = [m.player(ids[0]), m.player(ids[1])];
  m.pay(a, b, 40, 'rent for Somewhere'); m.pay(a, null, 10, 'Tax'); m.moveTo(a, 20); m.props[1].houses = 5; m.emit({ t: 'build', pid: ids[0], space: 1 });
  assert.deepStrictEqual([stat(ids[1], 'mo.rent'), stat(ids[0], 'mo.parking'), stat(ids[0], 'mo.hotel')], [40, 1, 1]);
  m.declareBankrupt(a); assert.strictEqual(stat(ids[1], 'mo.wins'), 1); assert(room.progress.of(ids[1]).ach.mo1);
  room.resetMonopoly(ids[1]); ids.slice(0, 2).forEach((id) => room.stand(id));

  const wait = () => { clock.t = Math.max(clock.t, ...Object.values(room.club).map((g) => g.readyAt)) + 1; };
  for (let i = 0; i < 2; i++) await room.sit(ids[i], 'liars', i);
  room.clubAct(ids[0], 'liars', 'start', { mode: 'dice' }); const L = room.club.liars; const G = L.game;
  G.players.forEach((p) => { p.bullet = p.id === ids[0] ? 5 : 0; p.dice = [2, 3, 4, 5, 6]; });
  wait(); const t = G.players.find((p) => p.seat === G.turn).id; room.clubAct(t, 'liars', 'bid', { count: 10, face: 6 }); wait();
  const caller = ids.find((x) => x !== t && ids.indexOf(x) < 2); room.clubAct(caller, 'liars', 'liar'); assert.strictEqual(stat(caller, 'li.caught'), 1);
  for (let i = 0; i < 400 && L.phase !== 'over'; i++) { wait(); clock.t += 31000; room.tickClub(); }
  assert.strictEqual(stat(ids[0], 'li.wins'), 1); assert.strictEqual(stat(ids[1], 'li.games'), 1);
  ids.slice(0, 2).forEach((id) => room.stand(id));

  room.club.blackjack.onSettled([{ id: ids[0], back: 200, put: 100, hands: 1, won: 1, blackjack: true, doubled: true }]);
  assert.deepStrictEqual(['rounds', 'wins', 'natural', 'double', 'row'].map((k) => stat(ids[0], `bj.${k}`)), [1, 1, 1, 1, 1]);
  room.club.spy.onOver({ how: 'caught', spy: ids[0], spyWins: false, players: ids.slice(0, 3) });
  assert.deepStrictEqual([stat(ids[0], 'sp.wins'), stat(ids[1], 'sp.caught'), stat(ids[1], 'sp.spy')], [0, 1, 0]);
  room.club.werewolf.onOver({ winner: 'wolves', players: [{ id: ids[0], role: 'wolf', won: true }, { id: ids[1], role: 'doctor', won: false }, { id: ids[2], role: 'narrator', won: false }] });
  assert.deepStrictEqual([stat(ids[0], 'we.wolf'), stat(ids[1], 'we.games'), stat(ids[2], 'we.games')], [1, 1, 0]);

  for (let i = 0; i < 2; i++) await room.sit(ids[i], 'pool', i);
  room.clubAct(ids[0], 'pool', 'start', { mode: '1v1' }); const P = room.club.pool; wait();
  const shooter = P.seats[P.game.turn >= 0 ? P.game.turn : 0].id; P.game.turn = P.seatOf(shooter);
  P.potted(2); P.potted(1); assert.deepStrictEqual([stat(shooter, 'po.balls'), stat(shooter, 'po.run'), stat(shooter, 'po.three')], [3, 3, 1]);
  P.winFrame(P.game.teams.findIndex((x) => x.players.some((p) => p.id === shooter)), 'test'); assert.strictEqual(stat(shooter, 'po.wins'), 1); assert.strictEqual(stat(shooter, 'po.frames'), 1);
  ids.slice(0, 2).forEach((id) => room.stand(id));
  assert.strictEqual(new Set(played(ids[0])).size, 9, `all nine games report (${played(ids[0])})`); assert(room.progress.of(ids[0]).ach.all9);

  // The cat: she keeps off a table people sit at, and only who is near may pet her.
  const life = room.life; const S = require('../server/game/roomSpots');
  const on = (t) => S.CAT.findIndex((c) => c.table === t); life.cat = on('poker'); await room.sit(ids[0], 'poker', 0); sent.length = 0; room.tick();
  assert(S.CAT[life.cat].table !== 'poker' && sent.some((s) => s[1] === 'life' && s[2].t === 'cat' && s[2].spot === life.cat), 'she makes room');
  for (let i = 0; i < 40; i++) { clock.t += 151000; life.tick(); assert.notStrictEqual(S.CAT[life.cat].table, 'poker'); }
  assert.throws(() => life.pet(ids[0]), /Stand up/); room.stand(ids[0]); const c = S.CAT[life.cat]; const p0 = room.players.get(ids[0]);
  clock.t += 61000; p0.transform = { x: c.x + 9, y: 0, z: c.z }; assert.throws(() => life.pet(ids[0]), /too far/);
  p0.transform = { x: c.x + 1, y: 0, z: c.z }; life.pet(ids[0]); life.pet(ids[0]); assert.strictEqual(stat(ids[0], 'so.cat'), 1, 'not twice in the same moment');
  clock.t += 2000; life.pet(ids[0]); assert.strictEqual(stat(ids[0], 'so.cat'), 2);

  // Happy hour: double XP for ten minutes, when the host allows it.
  const gained = () => { const x = xp(ids[4]); room.progress.game('pool', [{ id: ids[4], won: false }]); return xp(ids[4]) - x; };
  room.progress.game('pool', [{ id: ids[4], won: false }]); // (the first time there are achievements on top)
  clock.t += 80 * 60000; life.tick(); assert.strictEqual(life.state().happy, 0, 'switched off'); assert.strictEqual(gained(), D.XP.pool[0]);
  room.setHouseRules(room.hostId, { happyHour: true, outages: true }); life.darkAt = clock.t; clock.t += 80 * 60000; life.tick();
  assert(life.state().happy > 0 && life.state().dark === 60000); assert.strictEqual(gained(), D.XP.pool[0] * 2);
  clock.t += 10 * 60000; life.tick(); assert.deepStrictEqual([life.state().happy, life.state().dark], [0, 0]); assert.strictEqual(gained(), D.XP.pool[0]);

  // The bar, the wheel, the VIP Lounge.
  room.players.get(ids[2]).transform = { x: 0, y: 0, z: -8 }; room.drink(ids[2], { op: 'get', type: 'rakia' }); assert.deepStrictEqual([stat(ids[2], 'so.drinks'), stat(ids[2], 'so.rakia')], [1, 1]);
  assert.throws(() => room.spinWheel(ids[2]), /Walk up/); room.players.get(ids[2]).transform = { x: 6.5, y: 0, z: -9.5 };
  const had = room.walletOf(ids[2]); const { stop } = room.spinWheel(ids[2]); assert(stop >= 0 && stop < D.WHEEL.length); assert(sent.some((s) => s[1] === 'wheel' && s[2].stop === stop));
  if (D.WHEEL[stop].kind === 'maka') assert(room.walletOf(ids[2]) - had >= D.WHEEL[stop].n);
  clock.t += 20000; assert.throws(() => room.spinWheel(ids[2]), /tomorrow/);
  assert.throws(() => room.bringGuest(ids[3], ids[4]), /Diamond/); assert(!room.isVip(ids[3]));
  const dp = room.progress.of(ids[3]); dp.xp = D.xpFor(40); assert(room.isVip(ids[3]));
  room.bringGuest(ids[3], ids[4]); assert(room.isVip(ids[4])); room.bringGuest(ids[3], ids[2]); assert(!room.isVip(ids[4]) && room.isVip(ids[2]), 'one guest at a time');
  room.remove(ids[3]); assert(!room.isVip(ids[2]), 'and the guest goes with their host');

  // Saved and read again.
  await store.flush(); await store.close();
  const again = await makeStore(store.file); const rec = await again.load(ids[0], `secret-of-${ids[0]}`);
  assert.strictEqual(rec.progress.stat['ok.wins'], 1); assert(rec.progress.ach.all9); await again.close();
  console.log('OK: progression (levels, achievements, challenges, wheel, cosmetics, rivals, every game)');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
