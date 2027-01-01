'use strict';
/*
 * What keeps the public game decent, through the front door: public and private lobbies, blocked words,
 * Friends Packs, reports, blocking, the age rule for voices, and deleting everything about a player.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { startServer, connect, sleep } = require('./wire');
const { findBlocked, blockedOnBoard } = require('../server/words');
const { checkPack, serverPacks } = require('../server/friendsPack');
const BOARDS = require('../server/game/boards');
const LOOKS = require('../server/game/looks');
const { Safety } = require('../server/safety');
const { tempFile, makeStore, silence } = require('./helpers');

silence();
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const pack = (extra = {}) => ({ format: 'makpub-friends-pack', v: 1, name: 'Us', board: { ...BOARDS.tycoon(), name: 'Our street' }, posters: { wanted: { name: 'Uncle <b>Bob</b>' }, nobody: { name: 'x' } }, ...extra });

function words() {
  for (const t of ['MONOPOLY', 'm0nopoly', 'Mitropoly', 'Free-Parking', 'free  parking', 'Chance', 'Çhancë', 'Mr Monopoly', "Liar's Bar", 'Golf 8', 'Mercedes C220']) assert(findBlocked(t).length, `"${t}" should be blocked`);
  for (const t of ['Rruga e Bukës', 'Pazari i Shtunës', 'Kek me mjaltë', 'Golfi i vogël', 'Parking', 'Game Night', 'Ben & Ana 4ever', '']) assert.deepStrictEqual(findBlocked(t), [], `"${t}" is fine`);
  assert.deepStrictEqual(findBlocked('You win by chance', { name: false }), [], 'an ordinary word in the text of a card');
  Object.keys(BOARDS.TEMPLATES).forEach((t) => assert.deepStrictEqual(blockedOnBoard(BOARDS.template(t)), [], `the ${t} board is clean`));
  const b = BOARDS.tycoon(); b.kasa[2].text = 'Go to jail'; b.spaces[3].name = 'Boardwalk';
  assert.deepStrictEqual(blockedOnBoard(b).sort(), ['Boardwalk', 'Go to Jail']);
}

function packs() {
  const p = checkPack(pack());
  assert.deepStrictEqual(p.posters, { wanted: { name: 'Uncle Bob' } }, 'known posters only, plain text');
  assert.strictEqual(p.board.name, 'Our street');
  for (const bad of [null, {}, { format: 'x' }, pack({ v: 2 }), { format: 'makpub-friends-pack', v: 1 }, pack({ board: { ...BOARDS.tycoon(), name: '' } })]) assert.throws(() => checkPack(bad));
  const was = process.env.PUBLIC_BUILD;
  delete process.env.PUBLIC_BUILD;
  assert.deepStrictEqual(serverPacks(), [], 'a public build offers none of ours');
  process.env.PUBLIC_BUILD = 'off';
  const dir = path.join(__dirname, '..', 'friends-pack');
  if (fs.existsSync(dir)) serverPacks().forEach(({ id }) => checkPack(JSON.parse(fs.readFileSync(path.join(dir, `${id}.json`), 'utf8'))));
  if (was === undefined) delete process.env.PUBLIC_BUILD; else process.env.PUBLIC_BUILD = was;
}

/** Reports are still there after a restart, and old ones are forgotten. */
async function records() {
  const store = await makeStore(tempFile('reports'));
  let s = await new Safety(store).init();
  for (const by of ['a', 'a', 'b']) await s.report('board', 'BRD-AAAA', by, { name: 'X', reason: '<i>rude</i>' });
  assert.strictEqual(s.count('board', 'BRD-AAAA'), 2, 'the same player counts once');
  await s.report('board', 'BRD-AAAA', 'c');
  await s.ban('mallory', 'creator', 'Mallory');
  await s.close();
  s = await new Safety(store).init();
  assert(s.hiddenBoard('BRD-AAAA') && s.banned('mallory'));
  assert(s.list().find((r) => r.kind === 'board').reasons.includes('irude/i'), 'no tags in a reason');
  s = await new Safety(store, () => Date.now() + 100 * 86400000).init();
  assert(!s.hiddenBoard('BRD-AAAA') && s.banned('mallory'), 'reports are forgotten after a while, bans are not');
  await store.close();
}

(async () => {
  words();
  packs();
  await records();

  const server = await startServer({ env: { CREATOR_PASSWORD: 'open-sesame-1', CONTACT_EMAIL: 'contact@example.org', PUBLIC_BUILD: '' } });
  const P = {};
  for (const n of ['ana', 'bo', 'cem', 'dea', 'eda']) P[n] = await connect(server, `${n}_000001`, n);
  const { ana, bo, cem, dea, eda } = P;
  const good = async (p, ev, data) => { const r = await p.emit(ev, data); assert(r.ok, `${p.name} ${ev}: ${r.error}`); return r; };
  const bad = async (p, ev, data, re) => { const r = await p.emit(ev, data); assert(!r.ok && re.test(r.error), `${p.name} ${ev} should fail with ${re}: ${JSON.stringify(r).slice(0, 200)}`); };
  const room = (p) => p.last('room');
  const seen = (p, of) => room(p).players.find((x) => x.id === of.id);

  // ---- a private lobby: not listed, and a Friends Pack is fine
  const priv = await good(ana, 'create', ana.me({ settings: { lobbyName: 'Monopoly night', raids: 'off' } }));
  assert.strictEqual(room(ana).settings.public, false, 'private unless the host says otherwise');
  assert.strictEqual(room(ana).settings.lobbyName, 'Monopoly night', 'friends call it what they like');
  assert.deepStrictEqual((await good(bo, 'openLobbies')).list, []);
  await good(bo, 'join', bo.me({ code: priv.code }));
  await bad(bo, 'friendsPack', { pack: pack() }, /Only the host/);
  await good(ana, 'friendsPack', { pack: pack() });
  await sleep(50);
  assert.strictEqual(bo.last('board').name, 'Our street', 'everybody gets the board');
  assert.deepStrictEqual(room(bo).pack, { name: 'Us', posters: { wanted: { name: 'Uncle Bob' } } }, 'and the posters');
  assert.deepStrictEqual((await good(ana, 'friendsPack', { list: true })).packs, [], 'a public build has no packs of its own');
  await bad(ana, 'friendsPack', { server: 'crew' }, /No such pack/);
  await good(ana, 'friendsPack', { off: true });
  await sleep(50);
  assert.strictEqual(bo.last('board').source, 'template:tycoon');
  assert.strictEqual(room(bo).pack, null);
  await good(ana, 'houseRules', { public: true });
  await sleep(50);
  assert.strictEqual(room(ana).settings.public, false, 'a private lobby never turns public');

  // ---- voices: among friends at any age
  await good(bo, 'voice', true);
  await good(ana, 'voice', true);
  ana.tell('rtc', { to: bo.id, data: { type: 'x' } });
  await sleep(80);
  assert.strictEqual((bo.got.rtc || []).length, 1);
  await good(bo, 'blocks', [ana.id]);
  ana.tell('rtc', { to: bo.id, data: { type: 'x' } });
  bo.tell('rtc', { to: ana.id, data: { type: 'x' } });
  await sleep(80);
  assert.strictEqual(bo.got.rtc.length, 1, 'blocked: no calls from them');
  assert.strictEqual((ana.got.rtc || []).length, 0, 'and none to them');

  // ---- pictures: only after the rules were accepted
  await bad(bo, 'avatar', { image: PNG }, /rules for pictures/);
  await good(bo, 'avatar', { image: PNG, pictureRules: true });
  await sleep(50);
  assert.strictEqual(ana.last('avatarImage').image, PNG);

  // ---- a public lobby: listed, no blocked names, no packs, voices from 16
  const blocked = { ...BOARDS.tycoon(), name: 'Mine' }; blocked.spaces[3].name = 'Park Place';
  const mine = await good(cem, 'boards', cem.me({ op: 'save', spec: blocked }));
  assert.deepStrictEqual(mine.blocked, ['Park Place'], 'the editor is told');
  const clean = await good(cem, 'boards', cem.me({ op: 'save', spec: { ...BOARDS.tycoon(), name: 'Clean' } }));
  const pub = await good(cem, 'create', cem.me({ adult: true, image: PNG, settings: { public: true, lobbyName: 'Hasbro fans', raids: 'off' } }));
  assert.strictEqual(room(cem).settings.lobbyName, 'Game Night');
  assert.deepStrictEqual((await good(ana, 'openLobbies')).list.map((l) => [l.code, l.host, l.players]), [[pub.code, 'cem', 1]]);
  await bad(cem, 'friendsPack', { pack: pack() }, /private lobbies/);
  await bad(cem, 'tableBoard', { code: mine.code }, /Park Place/);
  await good(cem, 'tableBoard', { code: clean.code });
  for (const p of [ana, bo, dea]) await good(p, 'join', p.me({ code: pub.code, adult: p !== ana }));
  assert.deepStrictEqual(dea.last('images'), [], 'a picture sent without accepting the rules is not used');
  await bad(ana, 'voice', true, /16/);
  await good(bo, 'voice', true);
  await bad(ana, 'voiceLine', { line: 'check', data: 'data:audio/webm;base64,AAAA' }, /16/);
  assert(!JSON.stringify(room(dea)).includes('adult'), 'nobody is told how old the others are');

  // ---- boards with blocked names can't be handed around, but may be played in private
  await bad(dea, 'boards', dea.me({ op: 'copy', code: mine.code }), /can't be shared/);
  await good(eda, 'create', eda.me({ settings: { raids: 'off' } }));
  await good(eda, 'tableBoard', { code: mine.code });

  // ---- reports: a board with three is gone for everybody but its maker
  await bad(cem, 'report', cem.me({ kind: 'board', code: clean.code }), /your own/);
  for (const p of [ana, bo, dea]) await good(p, 'report', p.me({ kind: 'board', code: clean.code, reason: 'copied' }));
  await bad(eda, 'tableBoard', { code: clean.code, clientId: cem.id }, /hidden/);
  await bad(eda, 'boards', eda.me({ op: 'get', code: clean.code }), /hidden/);
  await good(cem, 'boards', cem.me({ op: 'get', code: clean.code }));

  // ---- a character with three reports falls back to the usual one
  await good(cem, 'avatar', { avatar: { ...LOOKS.DEFAULT, hat: 'crown' }, image: PNG, pictureRules: true });
  await good(ana, 'report', { kind: 'character', id: cem.id });
  await good(ana, 'report', { kind: 'character', id: cem.id });
  await good(bo, 'report', { kind: 'character', id: cem.id });
  await sleep(50);
  assert.strictEqual(seen(ana, cem).avatar.hat, 'crown', 'two players are not enough');
  await good(dea, 'report', { kind: 'character', id: cem.id, reason: 'a famous mouse' });
  await sleep(50);
  assert.strictEqual(seen(ana, cem).avatar.hat, LOOKS.DEFAULT.hat);
  assert.strictEqual(ana.last('avatarImage').image, null, 'the shirt picture is gone too');
  await good(cem, 'avatar', { avatar: { ...LOOKS.DEFAULT, hat: 'crown' }, image: PNG, pictureRules: true });
  await sleep(50);
  assert.strictEqual(ana.last('avatarImage').image, null, 'another picture stays hidden');
  await bad(dea, 'report', { kind: 'character', id: dea.id }, /you/);

  // ---- the creator looks at the reports
  await bad(eda, 'reports', { op: 'list' }, /Only the creator/);
  await good(eda, 'creator', { password: 'open-sesame-1' });
  const { list } = await good(eda, 'reports', { op: 'list' });
  assert.deepStrictEqual(list.map((r) => [r.kind, r.n]), [['character', 3], ['board', 3]]);
  await good(eda, 'reports', { op: 'clear', kind: 'character', target: cem.id });
  await sleep(50);
  assert.strictEqual(seen(ana, cem).avatar.hat, 'crown', 'cleared: their own character again');
  await good(eda, 'reports', { op: 'board', target: clean.code });
  await bad(cem, 'boards', cem.me({ op: 'get', code: clean.code }), /No board/);

  // ---- the host of a public lobby removes somebody: they stay out; a banned player gets in nowhere
  await good(cem, 'kick', { id: dea.id });
  await bad(dea, 'join', dea.me({ code: pub.code }), /removed you/);
  await good(eda, 'reports', { op: 'ban', target: dea.id, name: 'dea' });
  await bad(dea, 'create', dea.me({}), /can’t play here/);

  // ---- delete my account: nothing about them is left on the server
  const files = () => ['players.json', 'boards.json', 'safety.json'].map((f) => { try { return fs.readFileSync(path.join(path.dirname(server.file), f), 'utf8'); } catch { return ''; } }).join('\n');
  await good(cem, 'chat', 'hello from cem');
  await sleep(400);
  assert(files().includes(cem.id));
  await bad(ana, 'deleteAccount', { clientId: cem.id, secret: ana.secret, sure: 'DELETE' }, /different key/);
  await bad(cem, 'deleteAccount', cem.me({}), /DELETE/);
  await good(cem, 'deleteAccount', cem.me({ sure: 'DELETE' }));
  await sleep(400);
  assert(!files().includes(cem.id), 'their ID is still in the saved files');
  assert(!room(ana).players.some((x) => x.id === cem.id), 'they left the lobby');
  const back = await connect(server, 'late_000001', 'late');
  await good(back, 'join', back.me({ code: pub.code }));
  assert(!back.last('chatHistory').some((m) => m.id === cem.id), 'their chat lines are gone');
  await good(dea, 'deleteAccount', dea.me({ sure: 'DELETE' }));
  assert.strictEqual((await (await fetch(`${server.base}/api/config`)).json()).contact, 'contact@example.org');

  await server.stop();

  // ---- their name also goes from what was saved about other players
  const store = await makeStore(tempFile('forget'));
  for (const [id, other] of [['ana_000001', 'bo_0000001'], ['bo_0000001', 'ana_000001']]) { store.create(id, `k-${id}`, id, 100); store.update(id, { progress: { riv: { [other]: { name: other, w: 1, l: 0 } } } }); }
  await store.flush();
  store.cache.clear(); // as after a restart: the other record is only on the disk
  await store.forget('ana_000001');
  assert.strictEqual(await store.load('ana_000001', 'anything'), null);
  assert.deepStrictEqual((await store.load('bo_0000001', 'k-bo_0000001')).progress.riv, {});
  await store.close();

  console.log('OK: blocked words, Friends Packs, public and private lobbies, reports, blocking, voices from 16, bans, deleting an account.');
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
