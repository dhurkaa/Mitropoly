'use strict';
/*
 * Custom Mitro Tycoon boards: validation, saving / editing / copying / deleting (owner only), share
 * codes, a JSON round trip, a game played on a custom board, and a board locked into a running game.
 */
const assert = require('assert');
const path = require('path');
const BOARDS = require('../server/game/boards');
const { Game } = require('../server/game/engine');
const { BoardStore, MAX_PER_OWNER, CODE_RE } = require('../server/boardStore');
const { RoomManager, fakeIo, tempFile, makeStore, makeRoom, join, silence } = require('./helpers');

silence();
const errorsOf = (spec) => BOARDS.check(spec).errors;
const has = (errs, path, re) => errs.some((e) => e.path === path && (!re || re.test(e.msg)));
const png = (bytes) => `data:image/png;base64,${Buffer.alloc(bytes, 7).toString('base64')}`;

(async () => {
  // ======================= templates =======================
  ['tycoon', 'village', 'blank'].forEach((t) => assert.deepStrictEqual(errorsOf(BOARDS.template(t)), [], `${t} is valid`));
  assert.strictEqual(BOARDS.template('tycoon').spaces[39].name, 'Kulla e Sahatit');
  assert.strictEqual(BOARDS.template('blank').spaces[1].name, 'Street 1');

  // ======================= validation =======================
  {
    const b = BOARDS.blank();
    b.spaces[1].name = '   ';
    b.spaces[2].name = 'Street 3'; // duplicate of space 4 ("Street 3")
    b.spaces[4].rent = [10, 50, 40, 300, 400, 500]; // falls after 1 house
    b.spaces[5].price = -5;
    b.spaces[7].price = 12.5;
    b.groups.lime.houseCost = 100000;
    b.spaces[8].amount = 'lots';
    b.fati[7].amount = -1;
    const e = errorsOf(b);
    assert(has(e, 'spaces.1.name', /empty/), 'empty name refused');
    assert(has(e, 'spaces.4.name', /twice/) || has(e, 'spaces.2.name', /twice/), 'duplicate property names refused');
    assert(has(e, 'spaces.4.rent', /go up/), 'falling rents refused');
    assert(has(e, 'spaces.5.price', /negative|less than/), 'negative prices refused');
    assert(has(e, 'spaces.7.price', /whole number/), 'non-integer values refused');
    assert(has(e, 'groups.lime.houseCost', /more than 99,999/), 'values over 99,999 refused');
    assert(has(e, 'spaces.8.amount', /whole number/), 'a tax must be a number');
    assert(has(e, 'fati.7.amount', /negative/), 'card amounts too');
  }
  {
    const b = BOARDS.blank();
    b.spaces[1].name = 'A very long street name that goes on and on';
    b.title = '<b>Hi</b><script>x</script>';
    const { board, errors } = BOARDS.check(b);
    assert(has(errors, 'spaces.1.name', /too long/), '24 characters at most');
    assert(!/[<>]/.test(board.title), 'names are cleaned of HTML');
  }
  {
    const b = BOARDS.blank();
    b.logo = png(210 * 1024);
    assert(has(errorsOf(b), 'logo', /200 KB/), 'a picture over 200 KB is refused');
    b.logo = 'data:image/gif;base64,AAAA';
    assert(has(errorsOf(b), 'logo', /JPG, PNG or WebP/), 'only JPG / PNG / WebP');
    b.logo = png(150 * 1024);
    BOARDS.STREETS.slice(0, 13).forEach((i) => { b.spaces[i].photo = png(150 * 1024); });
    assert(has(errorsOf(b), 'logo', /2 MB/), 'more than 2 MB of pictures for a board is refused');
    BOARDS.STREETS.slice(0, 13).forEach((i) => { b.spaces[i].photo = null; });
    b.spaces[1].photo = png(100 * 1024);
    assert.deepStrictEqual(errorsOf(b), [], 'pictures within the limits are fine');
  }

  // ======================= boards from before the layout changed =======================
  {
    const old = { v: 1, name: 'Old', title: 'OLD', currency: 'Lek', groups: { brown: { color: '#123456', houseCost: 51 }, darkblue: { color: '#654321', houseCost: 201 } }, spaces: Array.from({ length: 40 }, (_, i) => ({ name: `Old ${i}` })) };
    Object.assign(old.spaces[1], { price: 61, rent: [2, 10, 30, 90, 160, 250], photo: png(1000) }); Object.assign(old.spaces[39], { price: 401 }); old.spaces[38].amount = 77; old.spaces[5].price = 201;
    const { board, errors } = BOARDS.check(old);
    assert.deepStrictEqual(errors, [], 'an old board still loads');
    assert.deepStrictEqual([board.v, board.spaces[1].name, board.spaces[1].price, board.spaces[1].rent[5], board.spaces[1].photo === old.spaces[1].photo], [2, 'Old 1', 61, 250, true], 'the first street stays the first street');
    assert.deepStrictEqual([board.spaces[2].name, board.spaces[39].price, board.spaces[35].amount, board.spaces[6].name, board.spaces[6].price], ['Old 3', 401, 77, 'Old 5', 201], 'streets, stations and taxes move to their new places');
    assert.deepStrictEqual([board.groups.copper.color, board.groups.night.houseCost, board.spaces[0].name], ['#123456', 201, 'PAYDAY'], 'colours are kept, the corners are the new ones');
  }

  // ======================= a game on a custom board =======================
  {
    const b = BOARDS.blank();
    b.currency = 'Lek';
    b.goSalary = 333;
    b.spaces[1] = { ...b.spaces[1], name: 'Rruga e Kalasë', price: 77, rent: [9, 45, 135, 400, 625, 900] };
    b.spaces[8].name = 'Tatimi';
    b.spaces[8].amount = 123;
    b.spaces[0].name = 'START';
    b.fati[1].text = 'Shko te {payday} dhe merr {salary}.';
    b.kasa[1].amount = 444; // the fund was counted twice
    const board = BOARDS.compile(BOARDS.check(b).board);
    assert.strictEqual(board.FATI[1].text, 'Shko te START dhe merr 333 Lek.', 'card placeholders use the board');
    assert(/Collect 444 Lek\.$/.test(board.KASA[1].text), board.KASA[1].text);
    let roll = [];
    const g = new Game([{ id: 'a', name: 'A', seat: 0 }, { id: 'b', name: 'B', seat: 1 }], { board, rng: () => (roll.length ? roll.shift() : 0.5) });
    g.turn = 0;
    // A rolls 1 + 0... use the dice: rng → value; force a move to space 1.
    const a = g.player('a');
    const b2 = g.player('b');
    g.moveTo(a, 1);
    g.landOn(a);
    assert.strictEqual(g.phase, 'buy');
    assert(g.act('a', 'buy').ok);
    assert.strictEqual(a.cash, 2000 - 77, 'the price comes from the board');
    assert(/Rruga e Kalasë for 77 Lek/.test(g.log.map((l) => l.text).join('\n')), 'names and currency in the log');
    // B lands on it: base rent 9.
    g.phase = 'roll'; g.turn = 1;
    g.moveTo(b2, 1);
    g.landOn(b2);
    assert.strictEqual(g.rent.amount, 9, 'rent from the board');
    g.settleRent(false);
    assert.strictEqual(b2.cash, 2000 - 9);
    // The tax space charges the board's amount.
    g.phase = 'roll';
    g.moveTo(b2, 8);
    g.landOn(b2);
    assert.strictEqual(b2.cash, 2000 - 9 - 123, 'tax from the board');
    // Passing payday pays the board's salary.
    g.moveTo(b2, 39);
    g.moveBy(b2, 2);
    assert.strictEqual(b2.cash, 2000 - 9 - 123 + 333, 'the salary from the board');
    // Cards: the board's amounts.
    const deck = g.decks.kasa;
    deck.unshift(deck.splice(deck.indexOf(1), 1)[0]);
    const before = b2.cash;
    g.drawCard(b2, 'kasa');
    assert.strictEqual(b2.cash, before + 444, 'card amounts from the board');
    assert.strictEqual(g.money(5), '5 Lek');
  }

  // ======================= saving, sharing, owners =======================
  const file = tempFile('boards');
  const store = await makeStore(file);
  const bs = await new BoardStore(store).init();
  const mine = BOARDS.check(BOARDS.blank()).board;
  const code = await bs.create('owner_0001', mine);
  assert(CODE_RE.test(code), `share code ${code}`);
  assert.deepStrictEqual((await bs.list('owner_0001')).map((x) => x.code), [code]);
  const edited = { ...mine, name: 'Edited' };
  await bs.update(code, 'owner_0001', edited);
  assert.strictEqual((await bs.get(code)).spec.name, 'Edited', 'the owner can edit');
  await assert.rejects(bs.update(code, 'someone_01', mine), /Only the player who made/, 'only the creator can edit');
  await assert.rejects(bs.remove(code, 'someone_01'), /Only the player who made/, 'only the creator can delete');
  // Import by code: a copy for someone else, which is theirs to change.
  const copy = await bs.create('someone_01', BOARDS.clone((await bs.get(code)).spec));
  assert.notStrictEqual(copy, code);
  await bs.update(copy, 'someone_01', { ...mine, name: 'Mine now' });
  assert.strictEqual((await bs.get(code)).spec.name, 'Edited', "the original isn't touched by the copy");
  // JSON export / import: the file round-trips through the same checks.
  const json = JSON.stringify((await bs.get(code)).spec);
  assert.deepStrictEqual(BOARDS.check(JSON.parse(json)).errors, [], 'an exported board imports cleanly');
  assert.deepStrictEqual(BOARDS.check(JSON.parse(json)).board, (await bs.get(code)).spec);
  // At most 20 per player.
  for (let k = 1; k < MAX_PER_OWNER; k++) await bs.create('owner_0001', mine);
  await assert.rejects(bs.create('owner_0001', mine), /keep 20 boards/, '20 boards per player');
  await bs.remove(code, 'owner_0001');
  assert.strictEqual(await bs.get(code), null, 'deleted');
  // Restart: the boards are still there (boards.json next to players.json).
  await bs.close();
  const again = await new BoardStore(store).init();
  assert.strictEqual((await again.get(copy)).spec.name, 'Mine now', 'saved to disk');
  assert.strictEqual(path.basename(again.backend.file), 'boards.json');

  // ======================= the table's board, and a running game keeps its copy =======================
  {
    const manager = new RoomManager(fakeIo, store);
    const room = makeRoom(manager, { boardPicker: 'host' });
    join(room, 'host_00001', 'Host');
    join(room, 'guest_0001', 'Guest');
    await room.sit('host_00001', 'tycoon', 0);
    await room.sit('guest_0001', 'tycoon', 1);
    const spec = BOARDS.clone((await again.get(copy)).spec);
    assert.throws(() => room.setTableBoard('guest_0001', copy, spec), /Only the host/, 'host only');
    room.setTableBoard('host_00001', copy, spec);
    assert.strictEqual(room.boardView().name, 'Mine now', 'the table shows the chosen board');
    room.settings.boardPicker = 'seated';
    room.setTableBoard('guest_0001', 'template:village', BOARDS.village());
    assert.strictEqual(room.boardView().by, 'Guest', 'anyone seated may change it; the last change wins');
    assert.strictEqual(room.boardView().spaces[1].name, 'Pebble Lane');
    room.startTycoon('host_00001');
    assert.strictEqual(room.tycoon.B.SPACES[1].name, 'Pebble Lane', 'the game plays on the chosen board');
    assert.throws(() => room.setTableBoard('guest_0001', copy, spec), /locked/, 'locked while the game runs');
    // Editing the board in the store changes nothing in the running game.
    room.board.spec.spaces[1].name = 'Changed later';
    assert.strictEqual(room.tycoon.B.SPACES[1].name, 'Pebble Lane');
    assert.strictEqual(room.boardView().spaces[1].name, 'Pebble Lane', 'reconnecting players get the game\'s board');
    assert.strictEqual(room.boardView().locked, true);
    // An invalid board can't start a game.
    room.tycoon = null;
    room.board.spec.spaces[1].name = '';
    assert.throws(() => room.startTycoon('host_00001'), /can't be played/, 'checked again at the start');
  }
  await again.close();
  await store.close();
  console.log('OK: custom boards (templates, validation: names, duplicates, rents, values, pictures; a game uses the board\'s names, prices, rents, taxes, salary, cards and currency; old boards on the new layout; save, edit, copy, delete, owner only, 20 per player, share codes, JSON round trip; table board: host / seated, locked into a running game).');
})().catch((e) => { console.error(e); process.exit(1); });
