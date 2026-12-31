/*
 * Browser test: nothing covers the Okey table. Four players sit at the Okey table (two holding
 * drinks, one smoking) and a round starts. From every seat, in the seat view and in the top-down
 * view (V), idle and while everyone's hands are busy (reaching for the pile, throwing a tile,
 * slamming one down, sipping, smoking):
 *   - your whole rack, the pile, the indicator and the discard spots are on screen,
 *   - your own body is not drawn, your Okey hands stay at the screen edges,
 *   - anything between your eyes and those spots (heads, noses, hoods, arms, drinks, smoke) has
 *     faded to 25% or less.
 * SHOTS=dir saves a screenshot of every view. Needs Google Chrome. Run: npm run test:browser
 */
import { startKit, sleep } from './browserKit.mjs';

const kit = await startKit('okey-view');
const { ok, until, emit } = kit;
const SETUP = `localStorage.setItem('mitropoly.voiceLinesAsked', '1');
  localStorage.setItem('mitropoly.hud', JSON.stringify({ immersive: true, opacity: 1 }));
  localStorage.setItem('mitropoly.quality', 'low');
  localStorage.setItem('mitropoly.hintsSeen', JSON.stringify(['room', 'okey', 'poker', 'monopoly', 'darts']));`;

/**
 * In the page: every spot that must stay visible, whether it's on screen, and whatever is still
 * in the way after fading (owner kind and its fade level).
 */
const CHECK = `(() => {
  const w = __app.world;
  const T = w.camera.position.constructor;
  const seat = w.mySeat();
  const pts = w.keepVisible(seat);
  const must = w.keepVisible(seat, false);
  const offList = must.map((p) => p.clone().project(w.camera)).map((v, i) => [i, +v.x.toFixed(2), +v.y.toFixed(2)]).filter(([, x, y]) => Math.abs(x) > 1 || Math.abs(y) > 1);
  const off = offList.length;
  const owners = [];
  w.players.forEach((e, id) => { if (id !== w.localId) { owners.push(['avatar', e.avatar.group]); if (e.drink && e.drink.view) owners.push(['drink', e.drink.view.group]); } });
  const puffs = new Map(w.smoke.list.map((p) => [p.s, p]));
  w.smoke.list.forEach((p) => owners.push(['smoke', p.s]));
  const rc = w.raycaster;
  rc.camera = w.camera;
  const blocked = [];
  pts.forEach((p) => {
    const dir = p.clone().sub(w.camera.position);
    const far = dir.length() - 0.04;
    rc.set(w.camera.position, dir.normalize()); rc.far = far;
    owners.forEach(([kind, o]) => {
      if (!o.visible || !rc.intersectObject(o, true).length) return;
      if (o.isSprite) { if (puffs.get(o).faded === false) blocked.push('smoke'); return; }
      const f = w.fades.get(o);
      const k = f ? f.k : 1;
      if (k > 0.3) blocked.push(kind + ':' + k.toFixed(2));
    });
  });
  rc.far = Infinity;
  // Your Okey hands: never over a spot that must stay visible.
  const hands = w.okeyHands.filter((h) => h.visible);
  const handOver = pts.filter((p) => hands.some((h) => { rc.set(w.camera.position, p.clone().sub(w.camera.position).normalize()); rc.far = w.camera.position.distanceTo(p); const hit = rc.intersectObject(h, true).length > 0; rc.far = Infinity; return hit; })).length;
  const me = w.mine();
  return { n: must.length, off, offList, blocked, handOver, body: me.avatar.group.visible && !w.isOverview(performance.now()), view: w.isOverview(performance.now()) ? 'top' : 'seat' };
})()`;

/** Wait until a page has drawn n more frames (software rendering is slow: count frames, not time), and at least
 *  the 50 ms each such frame moves the game on: a fast graphics card draws 40 frames before the camera has settled. */
const frames = async (X, n) => { const t0 = Date.now(); await drawn(X, n); await sleep(Math.max(0, n * 50 - (Date.now() - t0))); };
const drawn = (X, n) => until(X, `(() => { const w = __app.world; if (w.__f0 === undefined || w.__f0 > w.frameNo) w.__f0 = w.frameNo; if (w.frameNo - w.__f0 >= ${n}) { delete w.__f0; return true; } return false; })()`, 120000, `${X.who} ${n} frames`);

/** Type a name into the menu's name box (the customizer keeps it in the saved profile). */
const setName = (n) => `(() => { const i = document.querySelector('#cz-name'); i.value = '${n}'; i.dispatchEvent(new Event('input')); })()`;

try {
  console.log('Browser test: nothing covers the Okey table:');
  const names = ['Ana', 'Bo', 'Cem', 'Dua'];
  const A = await kit.page(names[0], `${kit.BASE}/`, SETUP);
  await A(setName('Ana'));
  await A(`document.querySelector('#btn-create').click()`);
  await sleep(300);
  await A(`document.querySelector('#h-go').click()`);
  await until(A, 'Boolean(__app.world && __app.code)', 8000, 'lobby');
  const code = await A('__app.code');
  const P = [A];
  for (const n of names.slice(1)) {
    const X = await kit.page(n, `${kit.BASE}/?room=${code}`, SETUP);
    await X(setName(n));
    await X(`document.querySelector('#btn-join').click()`);
    await until(X, 'Boolean(__app.world && __app.room)', 8000, `${n} in`);
    P.push(X);
  }
  await until(A, '__app.room.players.length === 4', 8000, 'four players');
  for (const Y of P.slice(1)) await Y('__app.world.paused = true');
  // Bo and Cem fetch drinks; Dua buys a pack.
  for (const X of [P[1], P[2]]) {
    await X(`__app.socket.emit('move', { x: 0, y: 0, z: -7.6, ry: 0, rx: 0, m: 0 }), true`);
    await sleep(300);
    const d = await emit(X, 'drink', { op: 'get', type: 'beer' });
    ok(d.ok, `${X.who} gets a beer`, JSON.stringify(d));
  }
  await P[3](`__app.socket.emit('move', { x: -6.15, y: 0, z: -9.6, ry: 0, rx: 0, m: 0 }), true`);
  await sleep(300);
  const c = await emit(P[3], 'cigs');
  ok(c.ok, 'Dua buys a pack', JSON.stringify(c));
  for (let k = 0; k < 4; k++) { const r = await emit(P[k], 'sit', { table: 'okey', seat: k }); ok(r.ok, `${names[k]} sits at Okey seat ${k}`, JSON.stringify(r)); }
  const l = await emit(P[3], 'smoke', { op: 'light' });
  ok(l.ok, 'Dua lights up at the table', JSON.stringify(l));
  ok((await emit(A, 'okey', { type: 'start', data: {} })).ok, 'a round starts');
  await until(A, `__app.okeyState && __app.okeyState.phase === 'playing'`, 6000, 'round');
  await sleep(1500);

  const busyHands = `(() => { const w = __app.world; const acts = ['reach', 'flick', 'slam', 'sipSeated', 'puffSeated']; let i = 0;
    w.players.forEach((e, id) => { if (id !== w.localId) e.avatar.play(acts[i++ % acts.length], 1.2); });
    w.okeyHandGesture(1); w.smoke.emit(w.okey.pileWorld().clone().setY(1.1), { size: 0.12, life: 3, opacity: 0.4 }); })()`;
  const settle = async (X, view) => {
    await X(`__app.world.toggleTableView(${view === 'top'})`);
    // The camera eases into place and the fades need a few frames.
    await frames(X, 40); // the camera eases in, the fades settle
  };
  for (let k = 0; k < 4; k++) {
    const X = P[k];
    // Only the page being looked at renders (four software-rendered pages at once are too slow).
    for (const Y of P) await Y(`__app.world.paused = ${Y !== X}`);
    await kit.front(X);
    for (const view of ['seat', 'top']) {
      await settle(X, view);
      let r = await X(CHECK);
      ok(r.view === view && r.off === 0, `${X.who} (${view}): rack, pile, indicator and discards all on screen (${r.n} spots)`, JSON.stringify(r));
      ok(!r.body, `${X.who} (${view}): your own body isn't drawn in your view`);
      ok(r.blocked.length === 0, `${X.who} (${view}, idle): nothing in the way that hasn't faded`, JSON.stringify(r.blocked));
      await kit.shot(X, `okey-${k}-${view}-idle`);
      await X(busyHands);
      await frames(X, 12); // mid-action: reaching, throwing, sipping, smoking, and the fades caught up
      r = await X(CHECK);
      ok(r.blocked.length === 0 && r.handOver === 0, `${X.who} (${view}, hands busy): arms, drinks and smoke fade; your hands stay at the edges`, JSON.stringify(r));
      await kit.shot(X, `okey-${k}-${view}-busy`);
    }
    await X(`__app.world.toggleTableView(false)`);
  }
  // The fade works on each kind of thing: put a drink and an arm right in front of Ana's rack.
  for (const Y of P) await Y(`__app.world.paused = ${Y !== A}`);
  await kit.front(A);
  await settle(A, 'seat');
  // Bo's glass is put down right on the line from Ana's eyes to her rack (and made big).
  const forced = await A(`(() => { const w = __app.world; const e = [...w.players.entries()].find(([id, x]) => id !== w.localId && x.drink)[1];
    const mid = w.camera.position.clone().lerp(w.okey.rackWorld(w.mySeat().seat), 0.45); mid.y -= 0.1;
    const spot = w.okey.drinkSpot.bind(w.okey); w.okey.drinkSpot = (k) => (k === e.seat ? mid.clone() : spot(k));
    e.drink.view.group.scale.setScalar(3); return true; })()`);
  ok(forced, 'a drink is held right between Ana and her rack');
  await frames(A, 30);
  const r = await A(CHECK);
  ok(r.blocked.length === 0 && [...(await A(`[...__app.world.fades.keys()].map((o) => o.isSprite ? 'smoke' : o.userData.avatar ? 'avatar' : 'drink')`))].includes('drink'), 'the drink fades out of the way', JSON.stringify(r));
  ok(kit.problems.length === 0, 'no errors in any browser', `\n    ${kit.problems.join('\n    ')}`);
} catch (err) {
  kit.failed = true;
  console.log(`  ✗ ${err.message}`);
  if (kit.problems.length) console.log(`    ${kit.problems.join('\n    ')}`);
} finally {
  kit.finish('Okey view');
}
