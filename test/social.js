'use strict';
/* Gënjeshtari, Spiuni and Werewolf: the rules, what each player may know, and thousands of bot games. */
const assert = require('assert');
const { LiarsTable, kindOf, honest, CARDS } = require('../server/game/liars');
const { SpyTable, POINTS } = require('../server/game/spy');
const { LOCATIONS } = require('../server/game/spyLocations');
const { WerewolfTable, wolvesFor } = require('../server/game/werewolf');

const ok = (r) => assert(r.ok, r.error);
const no = (r, re) => { assert(!r.ok, 'should be refused'); if (re) assert(re.test(r.error), r.error); };
function random(seed) { let s = seed; return () => { s = (s * 48271) % 2147483647; return s / 2147483647; }; }

function make(Table, n, { seed = 5, chips = 1000 } = {}) {
  const clock = { t: 1000 };
  const wallet = {};
  const g = new Table({
    rng: random(seed), now: () => clock.t,
    bank: { balance: (id) => wallet[id], take: (id, k) => { if (wallet[id] < k) throw new Error(`You need ${k} Maka`); wallet[id] -= k; }, give: (id, k) => { wallet[id] += k; } },
  });
  for (let i = 0; i < n; i++) { wallet[`p${i}`] = chips; g.sit(`p${i}`, `P${i}`, i); }
  g.go = (id, type, data) => { clock.t = Math.max(clock.t, g.readyAt); return g.act(id, type, data); };
  g.expire = () => { clock.t = Math.max(g.deadline, g.readyAt); return g.tick(); };
  return { g, clock, wallet };
}

// ======================= Gënjeshtari =======================
{
  const kinds = Array.from({ length: CARDS }, (_, i) => kindOf(i));
  assert.deepStrictEqual([CARDS, ...['B', 'K', 'Q', 'X'].map((k) => kinds.filter((x) => x === k).length)], [24, 7, 7, 7, 3]);
  assert([21, 22, 23].every((c) => ['B', 'K', 'Q'].every((t) => honest(c, t))) && honest(0, 'B') && !honest(7, 'B'), 'the xhoker passes for anything');
}
const setup = (hands, table = 'B', hot = [5, 5, 5, 5]) => {
  const x = make(LiarsTable, hands.length);
  ok(x.g.go('p0', 'start', { mode: 'deck' }));
  x.g.game.table = table;
  x.g.game.players.forEach((p, i) => { p.hand = hands[i].slice(); p.hot = hot[i]; });
  x.g.game.turn = 0;
  return x;
};
{ // an honest play that is called: the caller drinks
  const { g } = setup([[0, 21, 7], [8, 9], [10]]);
  no(g.go('p1', 'play', { cards: [8] }), /turn/);
  no(g.go('p0', 'liar'), /Nobody/);
  no(g.go('p0', 'play', { cards: [] }), /1 to 3/);
  no(g.go('p0', 'play', { cards: [0, 0] }), /1 to 3/);
  no(g.go('p0', 'play', { cards: [1] }), /don't have/);
  ok(g.go('p0', 'play', { cards: [0, 21] }));
  const other = JSON.stringify(g.snapshot('p1'));
  assert(!/"cards":\[/.test(other), 'what was really played is not sent to anyone');
  assert(!other.includes('hot'), 'nor is the cup with the chili');
  assert.strictEqual(g.snapshot('p1').me.hand.length, 2);
  ok(g.go('p1', 'liar'));
  assert.strictEqual(g.game.drinker, 1);
  assert.deepStrictEqual(g.game.reveal.cards, ['B', 'X']);
  no(g.go('p0', 'drink'), /turn/);
  ok(g.go('p1', 'drink'));
  assert.strictEqual(g.game.players[1].cups, 1);
  assert.strictEqual(g.phase, 'turn', 'a new round');
  assert.strictEqual(g.game.turn, 1, 'whoever drank the water starts it');
  assert(g.game.players.every((p) => p.hand.length === 5));
}
{ // a lie that is called: the liar drinks, and the cups stay as they are between rounds
  const { g } = setup([[7, 8], [0, 1]], 'B', [1, 5]);
  ok(g.go('p0', 'play', { cards: [7] })); ok(g.go('p1', 'liar'));
  assert.strictEqual(g.game.drinker, 0);
  ok(g.go('p0', 'drink')); assert(g.game.players[0].alive); assert.deepStrictEqual([g.game.players[0].hot, g.game.players[0].cups], [1, 1], 'the same tray in the next round, one cup emptier');
  g.game.table = 'B'; g.game.players[0].hand = [7, 8]; g.game.turn = 0;
  ok(g.go('p0', 'play', { cards: [8] })); ok(g.go('p1', 'liar')); ok(g.go('p0', 'drink'));
  assert(!g.game.players[0].alive, 'the second cup was the chili');
  assert.strictEqual(g.phase, 'over'); assert.strictEqual(g.game.winner, 'p1');
}
{ // no cards left: skipped, and the last one with nothing has to call
  const { g } = setup([[0], [1], []]);
  ok(g.go('p0', 'play', { cards: [0] })); assert.strictEqual(g.game.turn, 1);
  ok(g.go('p1', 'play', { cards: [1] })); // nobody has cards now
  assert.strictEqual(g.game.turn, 2);
  assert(g.snapshot('p2').me.mustCall);
  no(g.go('p2', 'play', { cards: [1] }));
  g.expire(); assert.strictEqual(g.game.drinker, 2, 'called for them, and they were wrong');
}
{ // dice: ones are wild, bids go up
  const { g } = make(LiarsTable, 2);
  ok(g.go('p0', 'start', { mode: 'dice' }));
  g.game.players[0].dice = [1, 4, 4, 2, 3]; g.game.players[1].dice = [4, 1, 6, 6, 2]; g.game.players.forEach((p) => { p.hot = 5; }); g.game.turn = 0;
  assert(!JSON.stringify(g.snapshot('p0')).includes('[4,1,6,6,2]'), 'the other dice stay under the cup');
  no(g.go('p0', 'bid', { count: 2, face: 1 }), /wild/); no(g.go('p0', 'bid', { count: 11, face: 3 }), /only 10/);
  ok(g.go('p0', 'bid', { count: 4, face: 4 }));
  no(g.go('p1', 'bid', { count: 4, face: 3 }), /higher/); ok(g.go('p1', 'bid', { count: 4, face: 5 }));
  g.game.bid = { seat: 1, count: 5, face: 4 };
  ok(g.go('p0', 'liar')); assert.strictEqual(g.game.reveal.actual, 5); assert.strictEqual(g.game.drinker, 0);
}
{ // the buy-in: all or nobody pays; the winner takes the pot; leaving is losing
  const { g, wallet } = make(LiarsTable, 3); g.buyIn = 100; wallet.p2 = 50;
  no(g.go('p0', 'start', {}), /need/i); assert.deepStrictEqual(wallet, { p0: 1000, p1: 1000, p2: 50 });
  wallet.p2 = 100; ok(g.go('p0', 'start', {})); assert.strictEqual(g.game.pot, 300);
  g.leave('p0'); g.leave('p1'); assert.deepStrictEqual(wallet, { p0: 900, p1: 900, p2: 300 });
}
{ // bots, both modes
  const rnd = random(77); const water = {}; let games = 0;
  for (let n = 0; n < 1500; n++) {
    const k = 2 + (n % 3); const { g, wallet } = make(LiarsTable, k, { seed: n + 1 }); g.buyIn = 10;
    g.onOver = (o) => { games++; o.players.forEach((p) => { water[p.water] = (water[p.water] || 0) + 1; }); };
    ok(g.go('p0', 'start', { mode: n % 2 ? 'dice' : 'deck' }));
    let guard = 0;
    while (g.phase !== 'over') {
      assert(guard++ < 2000, 'a game never hangs');
      if (rnd() < 0.05) { g.expire(); continue; }
      if (g.phase === 'drink') { ok(g.go(g.game.players.find((p) => p.seat === g.game.drinker).id, 'drink')); continue; }
      const p = g.game.players.find((q) => q.seat === g.game.turn); const me = g.snapshot(p.id).me;
      if (me.mustCall || (me.canCall && rnd() < 0.3)) ok(g.go(p.id, 'liar'));
      else if (g.game.mode === 'deck') ok(g.go(p.id, 'play', { cards: p.hand.slice(0, 1 + Math.floor(rnd() * Math.min(3, p.hand.length))) }));
      else { const b = g.game.bid; const most = g.alive().length * 5; if (b && b.count >= most) ok(g.go(p.id, 'liar')); else ok(g.go(p.id, 'bid', { count: b ? b.count + 1 : 1, face: 2 + Math.floor(rnd() * 5) })); }
    }
    assert.strictEqual(Object.values(wallet).reduce((a, b) => a + b, 0), k * 1000);
    assert(g.game.players.every((p) => p.cups <= 6));
  }
  assert.strictEqual(games, 1500);
  assert(water[0] > water[3] && !water[6], `every cup gets drunk, and nobody survives six: ${JSON.stringify(water)}`);
}

{ // nothing of the old penalty is left: no guns anywhere in the game
  const fs = require('fs'); const path = require('path');
  const all = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(path.join(d, e.name)) : [path.join(d, e.name)]));
  const root = path.join(__dirname, '..');
  const word = new RegExp(['revol' + 'ver', 'bul' + 'let\\b', 'gunC', 'trig' + 'ger the', '🔫'].join('|'), 'i');
  ['server', 'public'].flatMap((d) => all(path.join(root, d))).filter((f) => /\.(js|css|html)$/.test(f)).forEach((f) => { const m = word.exec(fs.readFileSync(f, 'utf8')); assert(!m, `${f}: ${m && m[0]}`); });
}

// ======================= Spiuni =======================
assert(LOCATIONS.length >= 30 && LOCATIONS.every((l) => l.en && l.roles.length >= 6 && l.roles.length <= 8 && new Set(l.roles).size === l.roles.length));
['Minierat e Trepçës', 'Tregu i Gjelbër', 'Dasma në Sallë', 'Berberi', 'Kafeneja e Pleqve', 'Pazari i Shtunës'].forEach((n) => assert(LOCATIONS.some((l) => l.name === n), n));
assert.deepStrictEqual(POINTS, { guessed: 3, innocent: 2, undecided: 1, caught: 2, accuser: 1, wrongGuess: 1 });
assert.strictEqual(new Set(LOCATIONS.map((l) => l.name)).size, LOCATIONS.length);
const spyRound = (n, seed) => { const x = make(SpyTable, n, { seed }); ok(x.g.go('p0', 'start')); x.spy = x.g.round.spy; x.rest = x.g.round.players.map((p) => p.id).filter((id) => id !== x.spy); return x; };
{
  const { g } = make(SpyTable, 2); no(g.go('p0', 'start'), /at least 3/);
}
{ // only the spy doesn't know where they are, and nobody is told who the spy is
  for (let seed = 1; seed < 60; seed++) {
    const { g, spy, rest } = spyRound(3 + (seed % 6), seed);
    const s = g.snapshot(spy); assert.deepStrictEqual(s.me, { spy: true });
    const copy = JSON.stringify({ ...s, round: { ...s.round, list: null, en: null } }); assert(!copy.includes(JSON.stringify(g.round.location)), 'the spy is not told the location');
    rest.forEach((id) => { const v = g.snapshot(id); assert.strictEqual(v.me.location, g.round.location); assert(v.me.role); assert(!('spy' in v.round)); assert.strictEqual(v.round.result, null); });
    assert.strictEqual(g.snapshot('watcher').me, null);
  }
}
{ // questions go round, not straight back
  const { g } = spyRound(4, 3); const a = g.round.asker; const [b, c] = g.round.players.map((p) => p.id).filter((x) => x !== a);
  no(g.go(b, 'ask', { target: c }), /not your question/); no(g.go(a, 'ask', { target: a }), /another/);
  ok(g.go(a, 'ask', { target: b })); no(g.go(b, 'ask', { target: a }), /just asked/); ok(g.go(b, 'ask', { target: c })); ok(g.go(c, 'ask', { target: a }));
}
{ // unanimous: caught. The accuser gets the extra point
  const { g, spy, rest } = spyRound(4, 8);
  ok(g.go(rest[0], 'accuse', { target: spy })); no(g.go(spy, 'vote', { yes: false }), /yourself/); no(g.go(spy, 'guess', { location: g.round.location }), /during a vote/);
  ok(g.go(rest[1], 'vote', { yes: true })); assert.strictEqual(g.phase, 'vote'); ok(g.go(rest[2], 'vote', { yes: true }));
  assert.strictEqual(g.round.result.how, 'caught'); assert.deepStrictEqual(g.round.result.gained, { [rest[0]]: 3, [rest[1]]: 2, [rest[2]]: 2 });
}
{ // one no: carry on, the clock had stopped, and you only get one accusation
  const { g, spy, rest, clock } = spyRound(4, 9);
  const left = g.round.endsAt - Math.max(clock.t, g.readyAt);
  ok(g.go(rest[0], 'accuse', { target: spy })); clock.t += 5000; ok(g.act(rest[1], 'vote', { yes: false }));
  assert.strictEqual(g.phase, 'playing'); assert.strictEqual(g.round.endsAt - clock.t, left);
  no(g.go(rest[0], 'accuse', { target: rest[1] }), /already/);
  ok(g.go(spy, 'guess', { location: g.round.location })); assert.strictEqual(g.round.result.gained[spy], 3, 'naming the place is worth 3');
}
{ // an innocent convicted: 2 for the spy. No vote in time counts as no
  const { g, spy, rest } = spyRound(3, 10);
  ok(g.go(rest[0], 'accuse', { target: rest[1] })); ok(g.go(spy, 'vote', { yes: true })); assert.deepStrictEqual(g.round.result.gained, { [spy]: 2 });
  const b = spyRound(4, 11); ok(b.g.go(b.rest[0], 'accuse', { target: b.spy })); b.g.expire(); assert.strictEqual(b.g.phase, 'playing');
}
{ // guesses
  const a = spyRound(3, 12); no(a.g.go(a.rest[0], 'guess', { location: a.g.round.location }), /Only the spy/); ok(a.g.go(a.spy, 'guess', { location: a.g.round.location })); assert.deepStrictEqual(a.g.round.result.gained, { [a.spy]: 3 });
  const b = spyRound(3, 13); ok(b.g.go(b.spy, 'guess', { location: LOCATIONS.find((l) => l.name !== b.g.round.location).name })); assert.strictEqual(b.g.round.result.how, 'wrongGuess'); assert.deepStrictEqual(b.g.round.result.gained, { [b.rest[0]]: 1, [b.rest[1]]: 1 });
}
{ // time up: most votes; a tie lets the spy go; who voted for whom stays private
  const a = spyRound(4, 14); a.g.expire(); assert.strictEqual(a.g.phase, 'final');
  ok(a.g.go(a.rest[0], 'suspect', { target: a.spy })); assert(!('final' in a.g.snapshot(a.rest[1]).round && JSON.stringify(a.g.snapshot(a.rest[1]).round.final).includes(':')));
  ok(a.g.go(a.rest[1], 'suspect', { target: a.spy })); ok(a.g.go(a.rest[2], 'suspect', { target: a.rest[0] })); ok(a.g.go(a.spy, 'suspect', { target: a.rest[0] === undefined ? a.rest[1] : a.rest[2] }));
  assert.strictEqual(a.g.round.result.how, 'caught'); assert.strictEqual(a.g.round.result.gained[a.rest[0]], 2, 'nobody called this vote: no extra point');
  const b = spyRound(4, 15); b.g.expire(); ok(b.g.go(b.rest[0], 'suspect', { target: b.spy })); ok(b.g.go(b.rest[1], 'suspect', { target: b.rest[2] })); b.g.expire(); assert.strictEqual(b.g.round.result.how, 'undecided'); assert.strictEqual(b.g.round.result.gained[b.spy], 1);
}
{ // the spy leaves: no points; custom locations; 60 s before the game moves on without someone
  const a = spyRound(4, 16); a.g.leave(a.spy); assert.strictEqual(a.g.round.result.how, 'void'); assert.deepStrictEqual(a.g.round.result.gained, {});
  const { g } = make(SpyTable, 3); g.configure({ custom: [{ name: '<b>Grandpa\'s Garage</b>', roles: ['Grandpa', 'Goat'] }, { name: '', roles: [] }] }); assert.deepStrictEqual(g.custom.map((l) => l.name), ["bGrandpa's Garage/b"]); assert(g.locations().length === LOCATIONS.length + 1);
  const c = spyRound(4, 17); const who = c.g.round.asker; c.g.setConnected(who, false); c.clock.t += 59000; c.g.tick(); assert.strictEqual(c.g.round.asker, who); c.clock.t += 1500; c.g.tick(); assert.notStrictEqual(c.g.round.asker, who);
}

// ======================= Werewolf =======================
assert.deepStrictEqual([5, 7, 8, 11, 12, 16].map(wolvesFor), [1, 1, 2, 2, 3, 3]);
const village = (n, seed = 4, conf = {}) => {
  const x = make(WerewolfTable, n, { seed }); x.g.configure(conf); ok(x.g.go('p0', 'start'));
  x.by = (role) => x.g.game.players.filter((p) => p.role === role); x.wolf = x.by('wolf'); x.doc = x.by('doctor')[0]; x.det = x.by('detective')[0]; x.vil = x.by('villager');
  x.night = () => { while (x.g.phase !== 'wolves') x.g.expire(); }; return x;
};
{ no(make(WerewolfTable, 4).g.go('p0', 'start'), /at least 5/); }
for (let n = 5; n <= 16; n++) { const x = village(n, n); assert.strictEqual(x.wolf.length, wolvesFor(n)); assert(x.doc && x.det && x.vil.length === n - wolvesFor(n) - 2); }
{ // who knows what
  const x = village(12); const { g } = x;
  const roles = (id) => g.snapshot(id).game.players.filter((p) => p.role).map((p) => p.id).sort();
  assert.deepStrictEqual(roles(x.vil[0].id), [x.vil[0].id]); assert.deepStrictEqual(roles(x.det.id), [x.det.id]);
  assert.deepStrictEqual(roles(x.wolf[0].id), x.wolf.map((w) => w.id).sort()); assert.deepStrictEqual(roles('passer-by'), []);
  x.night();
  assert.strictEqual(g.snapshot(x.vil[0].id).me.picks, null); no(g.go(x.vil[0].id, 'wolf', { target: x.doc.id }), /turn/); no(g.go(x.wolf[0].id, 'wolf', { target: x.wolf[1].id }), /own/);
  ok(g.go(x.wolf[0].id, 'wolf', { target: x.vil[0].id }));
  assert(!JSON.stringify({ ...g.snapshot(x.vil[1].id) }).includes('"picks":{'), 'the choice of the wolves is not sent to the village');
  // voices at night: only wolves, among themselves
  assert.deepStrictEqual(g.voiceFor(x.wolf[0].id).sort(), x.wolf.slice(1).map((w) => w.id).sort()); assert.deepStrictEqual(g.voiceFor(x.vil[0].id), []); assert.strictEqual(g.chatFor(x.vil[0].id), null); assert.strictEqual(g.voiceFor('passer-by'), null);
  ok(g.go(x.wolf[1].id, 'wolf', { target: x.vil[1].id })); assert.strictEqual(g.phase, 'wolves', 'they have to agree');
  ok(g.go(x.wolf[1].id, 'wolf', { target: x.vil[0].id })); ok(g.go(x.wolf[2].id, 'wolf', { target: x.vil[0].id })); assert.strictEqual(g.phase, 'doctor');
  assert.deepStrictEqual(g.voiceFor(x.wolf[0].id), [], 'and now they are quiet again');
  ok(g.go(x.doc.id, 'protect', { target: x.doc.id })); // themself is allowed
  no(g.go(x.det.id, 'investigate', { target: x.det.id }), /who you are/); ok(g.go(x.det.id, 'investigate', { target: x.wolf[0].id }));
  assert.deepStrictEqual(g.snapshot(x.det.id).me.findings.map((f) => f.wolf), [true]); assert.deepStrictEqual(g.snapshot(x.vil[1].id).me.findings, []); assert.deepStrictEqual(g.snapshot(x.wolf[0].id).me.findings, []);
  assert.strictEqual(g.phase, 'discuss'); const dead = x.vil[0]; assert(!dead.alive);
  assert.strictEqual(g.snapshot(x.vil[1].id).game.players.find((p) => p.id === dead.id).role, 'villager', 'the role of the dead is public');
  // ghosts see everything and reach nobody who is alive
  assert.strictEqual(roles(dead.id).length, 12); assert.deepStrictEqual(g.voiceFor(dead.id), []); assert.deepStrictEqual(g.chatFor(dead.id), [dead.id]); assert(!g.voiceFor(x.vil[1].id).includes(dead.id)); no(g.go(dead.id, 'vote', { target: x.wolf[0].id }), /Ghosts/);
  g.leave(dead.id); assert(g.isGhost(dead.id), 'a ghost can get up and walk around');
  // the vote: a tie, a second vote between the tied, then nobody
  g.expire(); assert.strictEqual(g.phase, 'vote'); const live = g.alive(); const [a, b] = [x.wolf[0], x.vil[1]];
  live.forEach((p, i) => { if (p !== a && p !== b) ok(g.go(p.id, 'vote', { target: i % 2 ? a.id : b.id })); });
  const votes = Object.values(g.game.votes); const na = votes.filter((v) => v === a.id).length, nb = votes.length - na; if (na > nb) ok(g.go(a.id, 'vote', { target: b.id })); else if (nb > na) ok(g.go(b.id, 'vote', { target: a.id }));
  g.expire(); assert.strictEqual(g.phase, 'vote'); assert.deepStrictEqual(g.game.revote.sort(), [a.id, b.id].sort()); no(g.go(x.doc.id, 'vote', { target: x.det.id }), /tied/);
  g.expire(); assert(a.alive && b.alive, 'nobody goes after a second tie'); assert.strictEqual(g.phase, 'wolves'); assert.strictEqual(g.game.night, 2);
  // the doctor saves someone, but not the same person twice in a row
  x.wolf.forEach((w) => ok(g.go(w.id, 'wolf', { target: x.vil[1].id }))); no(g.go(x.doc.id, 'protect', { target: x.doc.id }), /last night/); ok(g.go(x.doc.id, 'protect', { target: x.vil[1].id })); g.expire();
  assert(x.vil[1].alive, 'saved'); assert.strictEqual(g.game.died, null); assert.strictEqual(g.phase, 'discuss');
}
{ // village wins; roles are all shown
  const x = village(5); x.night(); ok(x.g.go(x.wolf[0].id, 'wolf', { target: x.vil[0].id })); ok(x.g.go(x.doc.id, 'protect', { target: x.vil[0].id })); x.g.expire(); x.g.expire();
  x.g.alive().forEach((p) => ok(x.g.go(p.id, 'vote', { target: p === x.wolf[0] ? x.doc.id : x.wolf[0].id }))); x.g.expire(); assert.strictEqual(x.g.game.winner, 'village'); assert.strictEqual(x.g.voiceFor(x.doc.id), null, 'everybody can talk again'); assert(x.g.snapshot('p0').game.players.every((p) => p.role));
}
{ // a human narrator doesn't play, sees everything, and can move things on
  const x = village(6, 4, { human: true }); assert.strictEqual(x.g.game.players.length, 5); assert(!x.g.player('p0')); const s = x.g.snapshot('p0'); assert(s.game.players.every((p) => p.role)); assert.strictEqual(s.me.role, 'narrator'); ok(x.g.go('p0', 'next')); assert.strictEqual(x.g.phase, 'wolves'); no(x.g.go('p1', 'next'), /narrator/); assert.strictEqual(x.g.snapshot('p1').game.players.filter((p) => p.role).length <= 1, true);
}
{ // the last wolf leaves: the village wins. A doctor leaving during their turn doesn't block the night
  const x = village(5); x.g.leave(x.wolf[0].id); assert.strictEqual(x.g.game.winner, 'village');
  const y = village(8); y.night(); y.wolf.forEach((w) => ok(y.g.go(w.id, 'wolf', { target: y.vil[0].id }))); assert.strictEqual(y.g.phase, 'doctor'); y.g.leave(y.doc.id); assert.strictEqual(y.g.phase, 'detective');
}
{ // bots
  const rnd = random(31); const wins = { wolves: 0, village: 0 };
  for (let n = 0; n < 1200; n++) {
    const x = village(5 + (n % 12), n + 1); const { g } = x; let guard = 0;
    while (g.phase !== 'over') {
      assert(guard++ < 500, 'a game never hangs');
      const live = g.alive(); const some = (not) => { const l = live.filter((p) => !not(p)); return l[Math.floor(rnd() * l.length)].id; };
      if (rnd() < 0.5) {
        if (g.phase === 'wolves') { const t = some((p) => p.role === 'wolf'); g.alive('wolf').forEach((w) => { if (g.phase === 'wolves') g.go(w.id, 'wolf', { target: t }); }); continue; }
        if (g.phase === 'doctor') { g.go(x.doc.id, 'protect', { target: some(() => false) }); if (g.phase !== 'doctor') continue; }
        if (g.phase === 'detective') { g.go(x.det.id, 'investigate', { target: some((p) => p === x.det) }); continue; }
        if (g.phase === 'vote') live.forEach((p) => { if (!g.game.revote) ok(g.go(p.id, 'vote', { target: some((q) => q === p) })); });
      }
      if (rnd() < 0.02) { g.leave(live[0].id); continue; }
      g.expire();
    }
    wins[g.game.winner] += 1; const w = g.alive('wolf').length; assert(g.game.winner === 'wolves' ? w >= g.alive().length - w && w > 0 : w === 0);
  }
  assert(wins.wolves > 100 && wins.village > 100); console.log(`werewolf: 1200 games, wolves won ${wins.wolves}, the village ${wins.village}`);
}
console.log('social tables OK');
