'use strict';

/**
 * Saved Mitro Tycoon boards (server/game/boards.js), kept where the players are kept: PostgreSQL
 * through Prisma when DATABASE_URL is set (table "TycoonBoard"), otherwise a JSON file next to
 * players.json (boards.json).
 *
 * Every board belongs to the player who made it (their player ID) and has a short share code
 * ("BRD-7KQ2"). Only the owner can change or delete it; anyone can play on it or copy it.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const OLD = require('./old');

const MAX_PER_OWNER = 20;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I
const CODE_RE = /^BRD-[A-Z0-9]{4}$/;

class BoardError extends Error {}
const fail = (m) => { throw new BoardError(m); };
const meta = (r) => ({ code: r.code, name: r.spec.name, title: r.spec.title, updatedAt: r.updatedAt });

class FileBoards {
  constructor(file) { this.file = file; this.all = new Map(); this.writing = null; this.again = false; }
  async init() {
    try {
      const raw = JSON.parse(await fs.promises.readFile(this.file, 'utf8'));
      (raw.boards || []).forEach((r) => { if (r && CODE_RE.test(r.code) && r.owner && r.spec) this.all.set(r.code, r); });
    } catch (err) {
      if (err.code === 'ENOENT') return;
      // Never overwrite boards we couldn't read: keep the file aside (same rule as players.json).
      const kept = `${this.file}.unreadable-${Date.now()}`;
      await fs.promises.rename(this.file, kept);
      console.error(`[boards] could not read ${this.file}: ${err.message}. Kept it as ${kept}.`);
    }
  }
  async get(code) { return this.all.get(code) || null; }
  async byOwner(owner) { return [...this.all.values()].filter((r) => r.owner === owner); }
  async put(r) { this.all.set(r.code, r); await this.flush(); }
  async remove(code) { this.all.delete(code); await this.flush(); }
  async flush() {
    if (this.writing) { this.again = true; return this.writing; }
    this.writing = (async () => {
      do {
        this.again = false;
        await fs.promises.mkdir(path.dirname(this.file), { recursive: true });
        const tmp = `${this.file}.${process.pid}.tmp`;
        await fs.promises.writeFile(tmp, JSON.stringify({ version: 1, boards: [...this.all.values()] }));
        await fs.promises.rename(tmp, this.file);
      } while (this.again);
    })().finally(() => { this.writing = null; });
    return this.writing;
  }
  async close() { if (this.writing) await this.writing; }
}

class PrismaBoards {
  constructor(db) { this.db = db; }
  async init() {
    // Same table `prisma db push` makes from prisma/schema.prisma (model TycoonBoard).
    await this.db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "TycoonBoard" (
      "code" TEXT NOT NULL,
      "owner" TEXT NOT NULL,
      "spec" JSONB NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "TycoonBoard_pkey" PRIMARY KEY ("code"))`);
    await this.db.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "TycoonBoard_owner_idx" ON "TycoonBoard"("owner")');
    // Boards from before the table had this name are copied. The old table stays for a server that goes back
    // to an older version, so what is deleted has to go from there too (see remove), or it would come back.
    if (OLD.boardTable) {
      const [was] = await this.db.$queryRawUnsafe('SELECT to_regclass($1)::text AS name', `"${OLD.boardTable}"`);
      this.old = Boolean(was && was.name);
      if (this.old) await this.db.$executeRawUnsafe(`INSERT INTO "TycoonBoard" ("code", "owner", "spec", "createdAt", "updatedAt") SELECT "code", "owner", "spec", "createdAt", "updatedAt" FROM "${OLD.boardTable}" ON CONFLICT ("code") DO NOTHING`);
    }
  }
  row(r) { return r && { code: r.code, owner: r.owner, spec: r.spec, updatedAt: new Date(r.updatedAt).toISOString() }; }
  async get(code) { return this.row(await this.db.tycoonBoard.findUnique({ where: { code } })); }
  async byOwner(owner) { return (await this.db.tycoonBoard.findMany({ where: { owner }, orderBy: { updatedAt: 'desc' } })).map((r) => this.row(r)); }
  async put(r) {
    const data = { owner: r.owner, spec: r.spec, updatedAt: new Date(r.updatedAt) };
    await this.db.tycoonBoard.upsert({ where: { code: r.code }, create: { code: r.code, ...data }, update: data });
  }
  async remove(code) {
    if (this.old) await this.db.$executeRawUnsafe(`DELETE FROM "${OLD.boardTable}" WHERE "code" = $1`, code);
    await this.db.tycoonBoard.delete({ where: { code } }).catch(() => {});
  }
  async close() {}
}

class BoardStore {
  /** @param {import('./store').PlayerStore} players the player store (its database or its folder) */
  constructor(players) {
    this.players = players;
    this.backend = null;
    this.cache = new Map(); // code -> record (boards are read far more often than written)
  }

  async init() {
    const pb = this.players.backend;
    if (pb && pb.kind === 'postgres' && pb.db) {
      this.backend = new PrismaBoards(pb.db);
      try { await this.backend.init(); return this; } catch (err) { console.error(`[boards] database table failed (${err.message.split('\n')[0]}); boards go to a file`); }
    }
    this.backend = new FileBoards(path.join(path.dirname(this.players.file), 'boards.json'));
    await this.backend.init();
    return this;
  }

  newCode() {
    for (;;) {
      const bytes = crypto.randomBytes(4);
      const code = `BRD-${[...bytes].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('')}`;
      if (!this.cache.has(code)) return code;
    }
  }

  async get(code) {
    code = String(code || '').trim().toUpperCase();
    if (!CODE_RE.test(code)) return null;
    if (this.cache.has(code)) return this.cache.get(code);
    const r = await this.backend.get(code);
    if (r) this.cache.set(code, r);
    return r;
  }

  async list(owner) { return (await this.backend.byOwner(owner)).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)).map(meta); }

  /** A new board for `owner` (already validated). Returns its share code. */
  async create(owner, spec) {
    const mine = await this.backend.byOwner(owner);
    if (mine.length >= MAX_PER_OWNER) fail(`You can keep ${MAX_PER_OWNER} boards. Delete one first.`);
    let code = this.newCode();
    while (await this.backend.get(code)) code = this.newCode();
    const r = { code, owner, spec, updatedAt: new Date().toISOString() };
    await this.backend.put(r);
    this.cache.set(code, r);
    return code;
  }

  async update(code, owner, spec) {
    const r = await this.get(code);
    if (!r) fail('No board with that code');
    if (r.owner !== owner) fail('Only the player who made this board can change it');
    const next = { ...r, spec, updatedAt: new Date().toISOString() };
    await this.backend.put(next);
    this.cache.set(r.code, next);
    return next;
  }

  async remove(code, owner) {
    const r = await this.get(code);
    if (!r) fail('No board with that code');
    if (r.owner !== owner) fail('Only the player who made this board can delete it');
    await this.backend.remove(r.code);
    this.cache.delete(r.code);
  }

  /** Without asking who it belongs to: for the creator of the game, after a report or a complaint. */
  async takeDown(code) {
    const r = await this.get(code);
    if (!r) fail('No board with that code');
    await this.backend.remove(r.code);
    this.cache.delete(r.code);
    return r;
  }

  /** Every board of a player who deletes their account. Returns the codes. */
  async removeAll(owner) {
    const mine = await this.backend.byOwner(owner);
    for (const r of mine) { await this.backend.remove(r.code); this.cache.delete(r.code); }
    return mine.map((r) => r.code);
  }

  async close() { if (this.backend) await this.backend.close(); }
}

module.exports = { BoardStore, BoardError, MAX_PER_OWNER, CODE_RE };
