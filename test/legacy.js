'use strict';
/* Players and boards saved before the game had its name: nobody loses a wallet, a stat or a board. */
process.env.LEGACY_KEY_SALT = 'old-name-player:';
process.env.LEGACY_TYCOON_KEY = 'oldgame';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { tempFile, makeStore, silence } = require('./helpers');
const { BoardStore } = require('../server/boardStore');
const BOARDS = require('../server/game/boards');
const LOOKS = require('../server/game/looks');
const B = require('../server/game/board');

silence();
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

(async () => {
  const file = tempFile('legacy');
  const progress = { xp: 900, stat: { 'li.pulls': 4, 'li.games': 7 }, played: ['oldgame', 'poker', 'oldgame'], day: { kinds: ['oldgame'] }, recent: [{ g: 'oldgame', n: 1 }, { g: 'okey', n: 2 }] };
  fs.writeFileSync(file, JSON.stringify({ version: 1, players: [{ id: 'ana_000001', keyHash: sha('old-name-player:anas-key-1'), name: 'Ana', chips: 4321, handsPlayed: 9, handsWon: 3, biggestPot: 50, totalWon: 3321, rebuys: 0, progress }] }));

  // --- the wallet opens with the same key, and only with that one; from then on under the new hash
  let store = await makeStore(file);
  await assert.rejects(store.load('ana_000001', 'another-key-1'), /different key/);
  let rec = await store.load('ana_000001', 'anas-key-1');
  assert.strictEqual(rec.chips, 4321);
  assert.strictEqual(rec.progress.stat['li.cups'], 4, 'what they survived at the liars’ table still counts');
  assert.strictEqual(rec.progress.stat['li.pulls'], undefined);
  assert.deepStrictEqual([rec.progress.played, rec.progress.day.kinds, rec.progress.recent.map((r) => r.g)], [['tycoon', 'poker'], ['tycoon'], ['tycoon', 'okey']]);
  await store.close();
  assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).players[0].keyHash, sha('makpub-player:anas-key-1'));
  store = await makeStore(file);
  rec = await store.load('ana_000001', 'anas-key-1');
  assert.strictEqual(rec.chips, 4321, 'and it opens again the next time');

  // --- a board on the old layout: its streets, prices and colours, on the new one
  const streets = [1, 3, 6, 8, 9, 11, 13, 14, 16, 18, 19, 21, 23, 24, 26, 27, 29, 31, 32, 34, 37, 39];
  const spaces = Array.from({ length: 40 }, (_, i) => ({ name: `Space ${i}` }));
  streets.forEach((i, k) => { spaces[i] = { name: `Old street ${k}`, price: 100 + k, rent: [1, 2, 3, 4, 5, 6].map((n) => n * (k + 1)) }; });
  const old = { v: 1, name: 'Our old board', title: 'OLD', currency: 'Lek', goSalary: 200, groups: { brown: { color: '#123456', houseCost: 50 } }, spaces };
  fs.writeFileSync(path.join(path.dirname(file), 'boards.json'), JSON.stringify({ version: 1, boards: [{ code: 'BRD-ABCD', owner: 'ana_000001', spec: old, updatedAt: '2026-12-01T00:00:00.000Z' }] }));
  const boards = await new BoardStore(store).init();
  const { board, errors } = BOARDS.check((await boards.get('BRD-ABCD')).spec);
  assert.deepStrictEqual(errors, []);
  const now = B.SPACES.map((s, i) => (s.type === 'street' ? i : -1)).filter((i) => i >= 0);
  now.forEach((i, k) => assert.deepStrictEqual([board.spaces[i].name, board.spaces[i].price], [`Old street ${k}`, 100 + k]));
  assert.strictEqual(board.groups.copper.color, '#123456');
  assert.strictEqual(board.spaces[0].name, B.SPACES[0].name, 'the corners are the new ones');
  BOARDS.compile(board);

  // --- characters: what was taken out is replaced by something that exists
  const up = LOOKS.upgradeLook({ hat: 'tophat', token: 'car', top: '#112233' });
  assert(LOOKS.OPTIONS.hat.includes(up.hat) && LOOKS.OPTIONS.token.includes(up.token), JSON.stringify(up));
  assert.strictEqual(up.top, '#112233', 'their colours stay');

  await store.close();
  console.log('OK: old wallets, stats, boards and characters are still there under the new names.');
})().catch((err) => { console.error(err); process.exit(1); });
