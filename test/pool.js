'use strict';
/* Pool: the physics (nothing overlaps, nothing escapes, spin does what it should) and the rules of 8-ball. */
const assert = require('assert');
const P = require('../server/game/poolPhysics');
const { PoolTable, groupOf } = require('../server/game/pool');

const ok = (r) => assert(r.ok, r.error);
const no = (r, re) => { assert(!r.ok, 'should be refused'); if (re) assert(re.test(r.error), r.error); };
function random(seed) { let s = seed; return () => { s = (s * 48271) % 2147483647; return s / 2147483647; }; }
const sim = (balls, shot, o) => P.simulate(balls, { side: 0, top: 0, lift: 0, ...shot }, o);
const at = (r, n) => r.balls.find((b) => b.n === n);

// ======================= physics =======================
{ // the rack
  const r = P.rack(random(3));
  assert.strictEqual(r.length, 15);
  assert.strictEqual(r[4].n, 8, 'the 8 in the middle');
  assert.notStrictEqual(groupOf(r[10].n), groupOf(r[14].n), 'a solid and a stripe in the back corners');
  assert.deepStrictEqual(r.map((b) => b.n).sort((a, b) => a - b), Array.from({ length: 15 }, (_, i) => i + 1));
  for (let i = 0; i < 15; i++) for (let j = 0; j < i; j++) assert(Math.hypot(r[i].x - r[j].x, r[i].z - r[j].z) >= 2 * P.R, 'no overlap in the rack');
}
{ // breaks: nothing overlaps or gets out through a rail, at every moment of the shot
  const rng = random(11);
  for (let k = 0; k < 40; k++) {
    const balls = [{ n: 0, x: P.HEAD, z: (rng() - 0.5) * 0.9 }, ...P.rack(rng)].map((b) => P.ball(b.n, b.x, b.z));
    P.strike(balls[0], { ax: P.FOOT - P.HEAD, az: -balls[0].z + (rng() - 0.5) * 0.1, power: 0.5 + rng() / 2, side: rng() - 0.5, top: rng() - 0.5, lift: 0 });
    const s = new P.Sim(balls);
    let steps = 0;
    while (s.moving && steps < 480 * 30) {
      s.step(); steps++;
      const live = balls.filter((b) => b.in < 0 && !b.off);
      for (let i = 0; i < live.length; i++) {
        const a = live[i];
        assert(Number.isFinite(a.x + a.z + a.vx + a.vz + a.wx + a.wy + a.wz), 'a real number');
        if (a.y === 0) assert(Math.abs(a.x) < P.HX + 0.1 && Math.abs(a.z) < P.HZ + 0.1, 'inside the rails or in a pocket mouth');
        for (let j = 0; j < i; j++) assert(Math.hypot(a.x - live[j].x, a.y - live[j].y, a.z - live[j].z) > 2 * P.R - 2e-5, 'balls never overlap');
      }
    }
    assert(!s.moving, 'everything comes to rest');
    assert(!balls.some((b) => b.off), 'a level cue keeps the balls on the table');
  }
}
{ // the same shot is the same shot
  const a = [{ n: 0, x: P.HEAD, z: 0.1 }, ...P.rack(random(5))];
  const shot = { ax: 1, az: -0.07, power: 0.9, side: 0.3, top: 0.2 };
  assert.deepStrictEqual(sim(a, shot), sim(a, shot));
}
{ // energy is only ever lost
  const list = [P.ball(0, -0.5, 0.01), P.ball(1, 0, 0), P.ball(2, 0.3, 0.1)];
  P.strike(list[0], { ax: 1, az: 0, power: 0.8, side: 0.5, top: 0.6, lift: 0 }, { swerve: false });
  const energy = () => list.reduce((e, b) => e + (b.vx ** 2 + b.vz ** 2) / 2 + 0.2 * P.R * P.R * (b.wx ** 2 + b.wy ** 2 + b.wz ** 2), 0);
  const s = new P.Sim(list);
  let e = energy();
  while (s.moving) { s.step(); const n = energy(); assert(n <= e + 1e-9, 'no energy out of nowhere'); e = n; }
}
{ // draw comes back, follow goes on, stun stops; side spin turns the rebound
  const line = (top) => at(sim([{ n: 0, x: -0.3, z: 0 }, { n: 1, x: 0, z: 0 }], { ax: 1, az: 0, power: 0.4, top }), 0).x;
  const contact = -2 * P.R;
  assert(line(-0.9) < contact - 0.15, 'back spin draws the ball back');
  assert(line(0.9) > contact + 0.15, 'top spin follows');
  assert(line(0.9) > line(0) && line(0) > line(-0.9));
  const side = (k) => at(sim([{ n: 0, x: 0.3, z: 0 }], { ax: 0, az: 1, power: 0.35, side: k }, { swerve: false }), 0).x - 0.3;
  assert(Math.abs(side(0)) < 1e-9, 'straight into the rail, straight back');
  assert(Math.abs(side(1)) > 0.15 && Math.abs(side(1) + side(-1)) < 1e-9, 'English turns the rebound, equally to both sides');
  const bend = (swerve) => Math.abs(at(sim([{ n: 0, x: -1, z: 0 }], { ax: 1, az: 0, power: 0.22, side: 1 }, { swerve }), 0).z);
  assert(bend(false) < 1e-9 && bend(true) > 0.003, 'strong side spin swerves a little, unless the host turned it off');
}
{ // a jump clears a ball; a hard steep one can leave the table
  const list = [P.ball(0, -0.6, 0), P.ball(1, -0.2, 0)];
  P.strike(list[0], { ax: 1, az: 0, power: 0.8, side: 0, top: 0, lift: 0.5 });
  const s = new P.Sim(list);
  while (s.t < 0.18) s.step(); // only the flight: later it comes back from the far rail
  assert(list[0].x > 0 && list[1].x === -0.2, 'over the ball');
  assert(sim([{ n: 0, x: 0.9, z: 0 }], { ax: 1, az: 0, power: 1, lift: 0.9 }).off.includes(0), 'over the rail');
}
{ // pockets: the middle of every pocket drops at any speed, the rails between them never do
  P.POCKETS.forEach((p, i) => [0.2, 0.5, 1].forEach((power) => {
    const r = sim([{ n: 0, x: p.corner ? 0 : 0.05, z: 0 }], { ax: p.x * (p.corner ? 0.964 : 0) - (p.corner ? 0 : 0.05), az: p.z * (p.corner ? 0.93 : 1), power: p.corner ? Math.max(0.35, power) : power });
    assert(r.down.length === 1 && r.down[0].pocket === i, `pocket ${i} at ${power}`);
  }));
  // How far off the middle a ball may come, square to the pocket, and still drop.
  const count = (corner) => {
    const p = P.POCKETS[corner ? 3 : 4];
    const ax = corner ? Math.SQRT1_2 : 0, az = corner ? Math.SQRT1_2 : 1;
    let n = 0;
    for (let k = -60; k <= 60; k++) {
      const o = k * 0.0015;
      const r = sim([{ n: 0, x: p.x - ax * 0.6 + az * o, z: p.z - az * 0.6 - ax * o }], { ax, az, power: 0.3 });
      if (r.down.length && !(r.rails[0] > 2)) n++;
    }
    return n;
  };
  assert(count(true) > count(false), 'corner pockets take more than side pockets');
}
{ // the recording: what you see played back is what happened
  const balls = [{ n: 0, x: P.HEAD, z: 0 }, ...P.rack(random(8))];
  const shot = { ax: 1, az: 0.01, power: 1, side: 0.2, top: 0.1, lift: 0 };
  const r = sim(balls, shot);
  const size = Object.values(r.tracks).reduce((n, t) => n + t.length * 2, 0);
  assert(size < 20000, `compact (${size} bytes)`);
  const live = balls.map((b) => P.ball(b.n, b.x, b.z));
  P.strike(live[0], shot);
  const s = new P.Sim(live);
  const o = {};
  let worst = 0;
  while (s.moving) {
    s.step();
    live.forEach((b) => { if (b.in < 0 && r.tracks[b.n]) { P.sample(r.tracks[b.n], s.t * 1000, o); worst = Math.max(worst, Math.hypot(o.x - b.x, o.z - b.z)); } });
  }
  assert(worst < 0.006, `at most 6 mm off at any moment (${worst})`);
  r.balls.forEach((b) => { if (r.tracks[b.n]) { P.sample(r.tracks[b.n], 99999, o); assert(Math.hypot(o.x - b.x, o.z - b.z) < 2e-4, 'ends where the ball is'); } });
}
{ // the aiming line
  const a = P.aim([{ n: 0, x: 0, z: 0 }, { n: 3, x: 0.5, z: 0.02 }], 0, 0, 1, 0);
  assert.strictEqual(a.ball.n, 3);
  assert(Math.abs(Math.hypot(a.x - 0.5, a.z - 0.02) - 2 * P.R) < 1e-9, 'the ghost ball touches it');
  assert(a.ball.dz > 0 && a.cz < 0, 'they part to either side');
  assert.strictEqual(P.aim([], 0, 0, 0, 1).ball, null);
}

// ======================= rules =======================
function make(n, o = {}, chips = 1000) {
  const clock = { t: 1000 };
  const wallet = {};
  const g = new PoolTable({
    rng: random(o.seed || 5), now: () => clock.t,
    bank: { balance: (id) => wallet[id], take: (id, k) => { if (wallet[id] < k) throw new Error(`You need ${k} Maka`); wallet[id] -= k; }, give: (id, k) => { wallet[id] += k; } },
  });
  g.configure(o);
  for (let i = 0; i < n; i++) { wallet[`p${i}`] = chips; g.sit(`p${i}`, `P${i}`, i); }
  g.go = (id, type, d) => { clock.t = Math.max(clock.t, g.readyAt); return g.act(id, type, d); };
  g.expire = () => { clock.t = Math.max(g.deadline, g.readyAt); return g.tick(); };
  g.who = () => `p${g.game.turn}`;
  return { g, clock, wallet };
}
/** A frame after the break, with these balls. { n: [x, z] } */
function lay(x, balls, { group = null, team = 0 } = {}) {
  const { g } = x;
  const G = g.game;
  G.isBreak = false;
  G.balls = Object.entries(balls).map(([n, [a, b]]) => ({ n: Number(n), x: a, z: b }));
  G.teams[0].group = group;
  G.teams[1].group = group && (group === 'solid' ? 'stripe' : 'solid');
  x.clock.t = Math.max(x.clock.t, g.readyAt);
  g.giveTurn(team, null);
  return g;
}
const started = (n = 2, o = {}, mode = '1v1') => { const x = make(n, o); ok(x.g.go('p0', 'start', { mode })); return x; };
/** Straight at ball n from the cue ball. */
const hit = (g, n, o = {}) => { const c = g.game.balls.find((b) => b.n === 0), b = g.game.balls.find((k) => k.n === n); return g.go(g.who(), 'shoot', { ax: b.x - c.x, az: b.z - c.z, power: 0.5, ...o }); };
/** Cue ball, ball and the top right corner pocket in one line: a certain pot. */
const CORNER = { x: 1.225, z: -0.59 };
const potLine = (d1 = 0.4, d2 = 0.7) => { const k = Math.SQRT1_2; return { ball: [CORNER.x - k * d1, CORNER.z + k * d1], cue: [CORNER.x - k * d2, CORNER.z + k * d2] }; };

{ // starting, turns, and who may do what
  const { g } = make(1);
  no(g.go('p0', 'start', { mode: '1v1' }), /needs 2/);
  no(g.go('zz', 'start', {}), /Join/);
  g.sit('p1', 'P1', 1);
  no(g.go('p0', 'start', { mode: '2v2' }), /needs 4/);
  ok(g.go('p0', 'start', { mode: '1v1' }));
  no(g.act(g.who(), 'shoot', { ax: 1, az: 0, power: 1 }), /moment/);
  no(g.go(g.game.turn ? 'p0' : 'p1', 'shoot', { ax: 1, az: 0, power: 1 }), /turn/);
  no(g.go(g.who(), 'shoot', { ax: 0, az: 0, power: 1 }), /Aim/);
  no(g.go(g.who(), 'place', { x: 0.2, z: 0 }), /head string/);
  no(g.go(g.who(), 'place', { x: 'a', z: 0 }), /head string/);
  ok(g.go(g.who(), 'place', { x: -0.9, z: 0.3 }));
  no(g.go(g.who(), 'call', { pocket: 1 }), /8/);
}
{ // the break: legal, not legal, scratch, and the 8
  let legal = 0;
  for (let s = 1; s < 30; s++) {
    const { g } = started(2, { seed: s * 77 });
    const breaker = g.game.turn;
    ok(g.go(g.who(), 'shoot', { ax: 1, az: (s % 7) * 0.004, power: 1 }));
    if (g.phase !== 'choose') legal++;
    if (g.phase === 'shoot' && !g.game.isBreak) assert.deepStrictEqual(g.game.teams.map((t) => t.group), [null, null], 'the table is open after the break');
    if (g.game.foul) assert.notStrictEqual(g.game.turn, breaker);
  }
  assert(legal > 24, `a hard break is nearly always legal (${legal}/29)`);
  const { g } = started();
  const breaker = g.game.turn;
  ok(g.go(g.who(), 'shoot', { ax: 1, az: 0, power: 0.2 })); // rolls softly into the rack
  assert.strictEqual(g.phase, 'choose');
  assert.strictEqual(g.game.turn, 1 - breaker, 'the opponent chooses');
  no(g.go(`p${breaker}`, 'choose', { what: 'play' }), /choose/);
  ok(g.go(g.who(), 'choose', { what: 'rerack' }));
  assert(g.game.isBreak && g.game.turn === 1 - breaker && g.game.balls.length === 16, 'they break themselves');
  const x = started();
  ok(x.g.go(x.g.who(), 'shoot', { ax: -1, az: 0.001, power: 0.1 })); // hits nothing
  assert.strictEqual(x.g.game.foul, 'Nothing hit');
  ok(x.g.go(x.g.who(), 'choose', { what: 'play' }));
  assert.strictEqual(x.g.game.inHand, 'kitchen', 'a foul on the break: behind the head string');
  // The 8 on the break.
  const eight = (o) => { const y = started(2, o); y.g.clock = 0; const r = { first: 1, down: [{ n: 8, pocket: 2 }], off: [], rails: {}, balls: y.g.game.balls.filter((b) => b.n !== 8) }; const t = y.g.game.turn; y.g.afterBreak(r); return [y.g, t]; };
  const [a, t1] = eight({});
  assert(a.game.isBreak && a.game.turn === t1 && a.game.balls.length === 16, 'rack again, same player');
  const [b, t2] = eight({ eight: 'win' });
  assert(b.phase === 'over' && b.game.winner === t2, 'or it wins, if the host says so');
}
{ // groups: the first legal pot decides; you go on while you pot your own
  const L = potLine();
  const g = lay(started(), { 0: L.cue, 9: L.ball, 1: [-0.5, 0.2], 2: [-0.7, -0.3], 8: [0, 0.4], 10: [0.2, 0.3] });
  const shooter = g.game.turn;
  ok(hit(g, 9));
  assert.deepStrictEqual(g.game.down, [9]);
  assert.strictEqual(g.game.teams[0].group, 'stripe');
  assert.strictEqual(g.game.teams[1].group, 'solid');
  assert.strictEqual(g.game.turn, shooter, 'keep shooting');
}
{ // potting one of theirs ends your turn, without a foul if yours was hit first
  const L = potLine();
  const g = lay(started(), { 0: L.cue, 9: L.ball, 1: [-0.5, 0.2], 8: [0, 0.4] }, { group: 'solid' });
  ok(hit(g, 9));
  assert.strictEqual(g.game.foul, 'Wrong ball first');
  assert.strictEqual(g.game.inHand, 'any');
  assert.strictEqual(g.game.team, 1);
  no(g.go(g.who(), 'place', { x: -0.5, z: 0.21 }), /Not there/);
  ok(g.go(g.who(), 'place', { x: 1, z: 0 }), 'anywhere');
}
{ // the fouls
  const foul = (balls, group, shot, name) => {
    const g = lay(started(), balls, { group });
    ok(g.go(g.who(), 'shoot', shot));
    assert.strictEqual(g.game.foul, name);
    assert.strictEqual(g.game.team, 1);
    assert.strictEqual(g.game.inHand, 'any');
    assert(g.game.balls.some((b) => b.n === 0), 'the cue ball is back');
  };
  foul({ 0: [0, 0], 1: [0.5, 0.5], 8: [1, 0] }, null, { ax: -1, az: 0, power: 0.3 }, 'Nothing hit');
  foul({ 0: [0, 0], 1: [0.5, 0.5], 9: [-0.5, 0.4], 8: [0.3, 0] }, null, { ax: 1, az: 0, power: 0.4 }, 'The 8 was hit first');
  foul({ 0: [0, 0], 1: [0.3, 0], 9: [-0.5, 0.4], 8: [1, 0.3] }, 'solid', { ax: 1, az: 0, power: 0.1 }, 'No ball reached a rail');
  foul({ 0: [0, 0], 1: [-0.4, 0.4], 9: [-0.5, 0.4], 8: [1, 0.3] }, 'solid', { ax: 0, az: -1, power: 0.5 }, 'Scratch');
}
{ // the 8: call it, then pot it there
  const L = potLine();
  const table = (extra = {}) => lay(started(), { 0: L.cue, 8: L.ball, 9: [-0.9, 0.3], ...extra }, { group: 'solid' });
  let g = table();
  assert(g.snapshot().game.onEight);
  no(hit(g, 8), /Call a pocket/);
  no(g.go(g.who(), 'call', { pocket: 9 }), /Pick/);
  ok(g.go(g.who(), 'call', { pocket: 2 }));
  ok(hit(g, 8, { top: -0.5 }));
  assert.strictEqual(g.game.winner, 0);
  g = table();
  ok(g.go(g.who(), 'call', { pocket: 0 }));
  ok(hit(g, 8, { top: -0.5 }));
  assert.strictEqual(g.game.winner, 1, 'the wrong pocket loses');
  g = table({ 1: [-0.9, -0.3] });
  ok(hit(g, 8, { top: -0.5 }));
  assert.strictEqual(g.game.winner, 1, 'too early loses');
  g = table();
  ok(g.go(g.who(), 'call', { pocket: 2 }));
  const r = { first: 8, down: [{ n: 8, pocket: 2 }, { n: 0, pocket: 5 }], off: [], rails: {}, balls: [] };
  g.afterShot(r, true);
  assert.strictEqual(g.game.winner, 1, 'a scratch with it loses');
}
{ // the stake, and leaving
  const x = started(2, { fee: 100 });
  assert.deepStrictEqual(x.wallet, { p0: 900, p1: 900 });
  assert.strictEqual(x.g.atStake('p0'), 100);
  x.g.leave('p1');
  assert.deepStrictEqual(x.wallet, { p0: 1100, p1: 900 }, 'leaving gives up the match');
  const poor = make(2, { fee: 100 });
  poor.wallet.p1 = 50;
  no(poor.g.go('p0', 'start', {}), /need/);
  assert.deepStrictEqual(poor.wallet, { p0: 1000, p1: 50 }, 'nobody has paid');
  const r = started(4, { fee: 30 }, '2v2');
  r.g.refund();
  assert.deepStrictEqual(Object.values(r.wallet), [1000, 1000, 1000, 1000]);
}
{ // 2 against 2: partners take turns; one leaves, the other goes on alone
  const x = started(4, {}, '2v2');
  const g = lay(x, { 0: [0, 0], 1: [0.5, 0.5], 9: [-0.6, 0.2], 8: [1, 0] });
  const seen = [g.game.turn];
  for (let i = 0; i < 4; i++) { g.expire(); seen.push(g.game.turn); }
  assert.strictEqual(seen[0] % 2, 0);
  assert.strictEqual(seen[1] % 2, 1);
  assert.notStrictEqual(seen[0], seen[2], 'the partner');
  assert.strictEqual(seen[0], seen[4]);
  g.leave(`p${seen[4]}`);
  assert.strictEqual(g.game.turn, seen[2]);
  assert(g.running());
}
{ // the clock, race to 3 with alternating breaks, and the lag
  const x = started(2, { race: 3 });
  const { g } = x;
  const first = g.game.breaker;
  const t = g.game.turn;
  g.expire();
  assert.strictEqual(g.game.foul, 'Out of time');
  assert.notStrictEqual(g.game.turn, t);
  g.game.breaker = first;
  g.winFrame(0, 'test');
  assert.strictEqual(g.phase, 'between');
  g.expire();
  assert.strictEqual(g.game.breaker, 1 - first, 'breaks alternate');
  g.winFrame(0, 'test'); g.expire();
  g.winFrame(0, 'test');
  assert.strictEqual(g.phase, 'over');
  assert.strictEqual(g.snapshot().session[0].wins, 1);
  g.expire();
  assert.strictEqual(g.phase, 'idle');
  const w = started(2, { race: 3, nextBreak: 'winner' }).g;
  w.winFrame(1, 'test'); w.expire();
  assert.strictEqual(w.game.breaker, 1, 'or the winner breaks');

  const l = started(2, { opening: 'lag' }).g;
  assert.strictEqual(l.game.lag.i, 0);
  ok(l.go('p0', 'shoot', { ax: 1, az: 0, power: 0.5 }));
  assert.strictEqual(l.game.turn, 1);
  ok(l.go('p1', 'shoot', { ax: 1, az: 0, power: 0.2 })); // never gets there
  assert.strictEqual(l.game.breaker, 0, 'the good lag breaks');
  assert(l.game.isBreak);
}
{ // no clock, and a player who is gone: the others don't wait for ever
  const x = started(2, { clock: 0 });
  const { g, clock } = x;
  clock.t = g.readyAt + 3600000;
  assert(!g.tick(), 'no clock');
  const t = g.game.turn;
  g.setConnected(`p${t}`, false);
  clock.t += 61000;
  g.tick();
  clock.t += 7000;
  g.tick();
  assert.notStrictEqual(g.game.turn, t);
}
{ // practice: no rules, any ball, rack again, hand over the cue
  const x = make(2, { fee: 100 });
  const { g, wallet } = x;
  ok(g.go('p1', 'start', { mode: 'practice' }));
  assert.strictEqual(wallet.p1, 1000, 'practice is free');
  ok(g.go('p1', 'shoot', { ax: -1, az: 0, power: 0.2 }));
  assert.strictEqual(g.game.turn, 1);
  assert.strictEqual(g.game.inHand, 'any');
  ok(g.go('p1', 'rerack'));
  ok(g.go('p0', 'take'));
  assert.strictEqual(g.game.turn, 0);
  ok(g.go('p0', 'stop'));
  assert.strictEqual(g.phase, 'idle');
}
{ // whole matches by players who aim at something and hope
  let fouls = 0, shots = 0, longest = 0;
  for (let k = 0; k < 25; k++) {
    const four = k % 3 === 0;
    const { g, wallet } = started(four ? 4 : 2, { seed: 100 + k * 13, fee: 50, race: k % 5 ? 1 : 3, opening: k % 2 ? 'lag' : 'coin', lift: true }, four ? '2v2' : '1v1');
    const rng = random(900 + k);
    let n = 0;
    while (g.phase !== 'over' && n++ < 1200) {
      if (g.phase === 'between') { g.expire(); continue; }
      const id = g.who();
      if (g.phase === 'choose') { ok(g.go(id, 'choose', { what: rng() < 0.5 ? 'play' : 'rerack' })); continue; }
      const G = g.game;
      if (g.onEight() && G.called === null) ok(g.go(id, 'call', { pocket: Math.floor(rng() * 6) }));
      if (G.inHand) g.go(id, 'place', { x: (rng() - 0.5) * 2, z: rng() - 0.5 }); // may be refused
      const mine = G.teams[G.team].group;
      const c = G.balls.find((b) => b.n === 0);
      // Try to pot: the easiest of a few ghost-ball shots.
      const pick = G.balls.filter((b) => b.n && (G.lag || !mine || g.onEight() ? (g.onEight() ? b.n === 8 : b.n !== 8) : groupOf(b.n) === mine));
      let best = null;
      pick.forEach((b) => P.POCKETS.forEach((p) => {
        const px = p.x - b.x, pz = p.z - b.z, d = Math.hypot(px, pz);
        const gx = b.x - (px / d) * 2 * P.R - c.x, gz = b.z - (pz / d) * 2 * P.R - c.z;
        const cut = (gx * px + gz * pz) / (Math.hypot(gx, gz) * d);
        if (cut > 0.3 && (!best || cut / d > best.v)) best = { v: cut / d, ax: gx, az: gz };
      }));
      const a = best || { ax: 1, az: (rng() - 0.5) * 0.02 };
      const len = Math.hypot(a.ax, a.az);
      ok(g.go(id, 'shoot', { ax: a.ax / len, az: a.az / len, power: G.isBreak ? 1 : G.lag ? 0.5 : 0.35 + rng() * 0.3, side: rng() - 0.5, top: rng() - 0.5, lift: rng() < 0.03 ? rng() : 0 }));
      shots++;
      if (g.game.foul) fouls++;
      const ns = [...g.game.balls.map((b) => b.n), ...(g.game.lag ? [] : g.game.down)];
      if (!g.game.lag && !['over', 'between'].includes(g.phase)) assert.strictEqual(new Set(ns).size, 16, 'every ball is on the table or down, once');
      if (!g.game.lag && !['over', 'between'].includes(g.phase)) assert.strictEqual(ns.length, 16);
    }
    longest = Math.max(longest, n);
    assert.strictEqual(g.phase, 'over', 'the match ends');
    assert.strictEqual(Object.values(wallet).reduce((s, v) => s + v, 0), 1000 * (four ? 4 : 2), 'no Maka made or lost');
  }
  console.log(`pool: 25 matches, ${shots} shots, ${fouls} fouls, longest ${longest} turns`);
}
console.log('pool tests passed');
