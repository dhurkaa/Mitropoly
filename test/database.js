'use strict';
/*
 * The same promises on PostgreSQL: a database made by the version before the game had its name is upgraded,
 * nobody loses a wallet or a board, and what is deleted stays deleted. Only with an EMPTY database to play with:
 *
 *   TEST_DATABASE_URL=postgresql://… node test/database.js
 */
const assert = require('assert');
const crypto = require('crypto');

const url = process.env.TEST_DATABASE_URL;
if (!url) { console.log('SKIP: no TEST_DATABASE_URL (see the top of the file).'); process.exit(0); }
process.env.LEGACY_KEY_SALT = 'old-name-player:';
process.env.LEGACY_BOARD_TABLE = 'OldBoard';
process.env.LEGACY_TYCOON_KEY = 'oldgame';
const { PrismaClient } = require('@prisma/client');
const { PlayerStore } = require('../server/store');
const { BoardStore } = require('../server/boardStore');
const { Safety } = require('../server/safety');
const BOARDS = require('../server/game/boards');

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

(async () => {
  const db = new PrismaClient({ datasources: { db: { url } } });
  const [{ n }] = await db.$queryRawUnsafe("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public'");
  assert.strictEqual(n, 0, 'this database is not empty: it may be a real one');
  // As the old version left it.
  await db.$executeRawUnsafe('CREATE TABLE "PokerPlayer" ("id" TEXT NOT NULL, "keyHash" TEXT NOT NULL, "name" TEXT NOT NULL, "chips" INTEGER NOT NULL, "handsPlayed" INTEGER NOT NULL DEFAULT 0, "handsWon" INTEGER NOT NULL DEFAULT 0, "biggestPot" INTEGER NOT NULL DEFAULT 0, "totalWon" INTEGER NOT NULL DEFAULT 0, "rebuys" INTEGER NOT NULL DEFAULT 0, "updatedAt" TIMESTAMP(3) NOT NULL, "progress" JSONB, CONSTRAINT "PokerPlayer_pkey" PRIMARY KEY ("id"))');
  await db.$executeRawUnsafe('CREATE TABLE "OldBoard" ("code" TEXT NOT NULL, "owner" TEXT NOT NULL, "spec" JSONB NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "OldBoard_pkey" PRIMARY KEY ("code"))');
  for (const [id, key, chips, progress] of [['ana_000001', 'anas-key-1', 4321, { xp: 900, stat: { 'li.pulls': 4 }, played: ['oldgame'] }], ['ben_000001', 'bens-key-1', 777, { xp: 5, riv: { ana_000001: { n: 'Ana', w: 1, l: 2 } } }]]) await db.$executeRawUnsafe('INSERT INTO "PokerPlayer" ("id", "keyHash", "name", "chips", "updatedAt", "progress") VALUES ($1, $2, $1, $3, now(), $4::jsonb)', id, sha(`old-name-player:${key}`), chips, JSON.stringify(progress));
  for (const [code, owner] of [['BRD-AAAA', 'ana_000001'], ['BRD-CCCC', 'ana_000001'], ['BRD-BBBB', 'ben_000001']]) await db.$executeRawUnsafe('INSERT INTO "OldBoard" ("code", "owner", "spec", "updatedAt") VALUES ($1, $2, $3::jsonb, now())', code, owner, JSON.stringify(BOARDS.tycoon()));

  const open = async () => { const store = new PlayerStore({ databaseUrl: url }); await store.init(); return { store, boards: await new BoardStore(store).init(), safety: await new Safety(store).init() }; };
  const shut = async (o) => { await o.safety.close(); await o.boards.close(); await o.store.close(); };

  let o = await open();
  assert.strictEqual(o.store.backend.constructor.name.includes('Prisma'), true, 'really on PostgreSQL');
  await assert.rejects(o.store.load('ana_000001', 'another-key'), /different key/);
  let ana = await o.store.load('ana_000001', 'anas-key-1');
  assert.deepStrictEqual([ana.chips, ana.progress.xp, ana.progress.stat['li.cups'], ana.progress.played], [4321, 900, 4, ['tycoon']]);
  assert.strictEqual((await o.boards.list('ana_000001')).length, 2, 'the boards came along');
  await o.boards.remove('BRD-AAAA', 'ana_000001');
  for (const by of ['a', 'b', 'c']) await o.safety.report('board', 'BRD-BBBB', by, { name: 'X' });
  await shut(o);

  o = await open();
  assert.strictEqual(await o.boards.get('BRD-AAAA'), null, 'a deleted board stays deleted after a restart');
  assert(await o.boards.get('BRD-CCCC') && o.safety.hiddenBoard('BRD-BBBB'), 'the others and the reports are still there');
  ana = await o.store.load('ana_000001', 'anas-key-1');
  assert.strictEqual(ana.chips, 4321, 'the wallet opens under the new name too');
  // Deleting the account, as index.js does it.
  await o.boards.removeAll('ana_000001'); await o.safety.forget('ana_000001'); await o.store.forget('ana_000001');
  await shut(o);

  o = await open();
  assert.strictEqual((await o.boards.list('ana_000001')).length, 0, 'no board comes back');
  await shut(o);
  for (const t of ['PokerPlayer', 'TycoonBoard', 'OldBoard', 'SafetyRecord']) assert.strictEqual((await db.$queryRawUnsafe(`SELECT * FROM "${t}" x WHERE x::text LIKE '%ana_000001%'`)).length, 0, `nothing of them is left in ${t}`);
  const [ben] = await db.$queryRawUnsafe('SELECT "chips" FROM "PokerPlayer" WHERE "id" = \'ben_000001\'');
  assert.strictEqual(ben.chips, 777, 'and nobody else lost anything');
  await db.$disconnect();
  console.log('OK: PostgreSQL: an old database is upgraded, wallets and boards stay, deleted things stay deleted.');
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
