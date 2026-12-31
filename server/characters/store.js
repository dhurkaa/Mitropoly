'use strict';

/**
 * Who owns which generated character, and how many tries each player used in the last 24 hours.
 * Kept where the players are kept: PostgreSQL (tables "GeneratedCharacter" and "CharacterUse") or a
 * JSON file next to players.json. The models themselves are files (files.js).
 */
const fs = require('fs');
const path = require('path');

const DAY = 24 * 3600 * 1000;

class FileBackend {
  constructor(file) { this.file = file; this.all = new Map(); this.uses = new Map(); this.writing = null; this.again = false; }
  async init() {
    try {
      const raw = JSON.parse(await fs.promises.readFile(this.file, 'utf8'));
      (raw.characters || []).forEach((r) => { if (r && r.id && r.owner) this.all.set(r.id, r); });
      (raw.uses || []).forEach((u) => { if (u && u.id) this.uses.set(u.id, u); });
    } catch (err) {
      if (err.code === 'ENOENT') return;
      const kept = `${this.file}.unreadable-${Date.now()}`; // never overwrite what we couldn't read
      await fs.promises.rename(this.file, kept);
      console.error(`[characters] could not read ${this.file}: ${err.message}. Kept it as ${kept}.`);
    }
  }
  async get(id) { return this.all.get(id) || null; }
  async byOwner(owner) { return [...this.all.values()].filter((r) => r.owner === owner); }
  async put(r) { this.all.set(r.id, r); await this.flush(); }
  async remove(id) { this.all.delete(id); await this.flush(); }
  async usesSince(at) { return [...this.uses.values()].filter((u) => u.at > at); }
  async putUse(u) { this.uses.set(u.id, u); await this.flush(); }
  async removeUse(id) { this.uses.delete(id); await this.flush(); }
  async forgetUses(before) { let n = 0; this.uses.forEach((u, id) => { if (u.at < before) { this.uses.delete(id); n++; } }); if (n) await this.flush(); }
  async flush() {
    if (this.writing) { this.again = true; return this.writing; }
    this.writing = (async () => {
      do {
        this.again = false;
        await fs.promises.mkdir(path.dirname(this.file), { recursive: true });
        const tmp = `${this.file}.${process.pid}.tmp`;
        await fs.promises.writeFile(tmp, JSON.stringify({ version: 1, characters: [...this.all.values()], uses: [...this.uses.values()] }));
        await fs.promises.rename(tmp, this.file);
      } while (this.again);
    })().finally(() => { this.writing = null; });
    return this.writing;
  }
  async close() { if (this.writing) await this.writing; }
}

class PostgresBackend {
  constructor(db) { this.db = db; }
  async init() {
    // The same tables `prisma db push` makes from prisma/schema.prisma.
    await this.db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "GeneratedCharacter" (
      "id" TEXT NOT NULL, "owner" TEXT NOT NULL, "name" TEXT NOT NULL, "version" INTEGER NOT NULL DEFAULT 1,
      "height" DOUBLE PRECISION NOT NULL DEFAULT 1, "tag" DOUBLE PRECISION NOT NULL DEFAULT 0, "thumb" BOOLEAN NOT NULL DEFAULT false,
      "createdAt" BIGINT NOT NULL, CONSTRAINT "GeneratedCharacter_pkey" PRIMARY KEY ("id"))`);
    await this.db.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "GeneratedCharacter_owner_idx" ON "GeneratedCharacter"("owner")');
    await this.db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "CharacterUse" (
      "id" TEXT NOT NULL, "owner" TEXT NOT NULL, "at" BIGINT NOT NULL, "open" BOOLEAN NOT NULL DEFAULT true, CONSTRAINT "CharacterUse_pkey" PRIMARY KEY ("id"))`);
    await this.db.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "CharacterUse_at_idx" ON "CharacterUse"("at")');
  }
  row(r) { return r ? { ...r, createdAt: Number(r.createdAt) } : null; }
  async get(id) { return this.row((await this.db.$queryRawUnsafe('SELECT * FROM "GeneratedCharacter" WHERE "id" = $1', id))[0]); }
  async byOwner(owner) { return (await this.db.$queryRawUnsafe('SELECT * FROM "GeneratedCharacter" WHERE "owner" = $1', owner)).map((r) => this.row(r)); }
  async put(r) {
    await this.db.$executeRawUnsafe(`INSERT INTO "GeneratedCharacter" ("id","owner","name","version","height","tag","thumb","createdAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT ("id") DO UPDATE SET "name"=$3,"version"=$4,"height"=$5,"tag"=$6,"thumb"=$7`, r.id, r.owner, r.name, r.version, r.height, r.tag, Boolean(r.thumb), BigInt(r.createdAt));
  }
  async remove(id) { await this.db.$executeRawUnsafe('DELETE FROM "GeneratedCharacter" WHERE "id" = $1', id); }
  async usesSince(at) { return (await this.db.$queryRawUnsafe('SELECT * FROM "CharacterUse" WHERE "at" > $1', BigInt(at))).map((u) => ({ ...u, at: Number(u.at) })); }
  async putUse(u) { await this.db.$executeRawUnsafe('INSERT INTO "CharacterUse" ("id","owner","at","open") VALUES ($1,$2,$3,$4) ON CONFLICT ("id") DO UPDATE SET "open"=$4', u.id, u.owner, BigInt(u.at), Boolean(u.open)); }
  async removeUse(id) { await this.db.$executeRawUnsafe('DELETE FROM "CharacterUse" WHERE "id" = $1', id); }
  async forgetUses(before) { await this.db.$executeRawUnsafe('DELETE FROM "CharacterUse" WHERE "at" < $1', BigInt(before)); }
  async close() {}
}

class CharacterStore {
  /** @param players the PlayerStore (its database, or the folder of its file) */
  constructor(players) { this.players = players; this.cache = new Map(); }
  get folder() { return path.dirname(this.players.file); }
  async init(now = Date.now()) {
    const pb = this.players.backend;
    this.backend = null;
    if (pb && pb.kind === 'postgres' && pb.db) {
      const b = new PostgresBackend(pb.db);
      try { await b.init(); this.backend = b; } catch (err) { console.error(`[characters] database tables failed (${err.message.split('\n')[0]}); they go to a file`); }
    }
    if (!this.backend) { this.backend = new FileBackend(path.join(this.folder, 'characters.json')); await this.backend.init(); }
    await this.backend.forgetUses(now - DAY);
    // Whatever was being made when the server stopped never got finished: those tries come back.
    for (const u of await this.backend.usesSince(0)) if (u.open) await this.backend.removeUse(u.id);
    return this;
  }
  async get(id) {
    if (typeof id !== 'string' || !/^[a-z0-9]{16,40}$/.test(id)) return null;
    if (!this.cache.has(id)) { const r = await this.backend.get(id); if (!r) return null; this.cache.set(id, r); }
    return this.cache.get(id);
  }
  async list(owner) { return (await this.backend.byOwner(owner)).sort((a, b) => b.createdAt - a.createdAt); }
  async put(r) { this.cache.set(r.id, r); await this.backend.put(r); }
  async remove(id) { this.cache.delete(id); await this.backend.remove(id); }
  /** Tries in the last 24 hours: { mine, all, next: when the oldest of mine stops counting }. */
  async used(owner, now = Date.now()) {
    const uses = await this.backend.usesSince(now - DAY);
    const mine = uses.filter((u) => u.owner === owner);
    return { mine: mine.length, all: uses.length, next: mine.length ? Math.min(...mine.map((u) => u.at)) + DAY : 0 };
  }
  async use(id, owner, at) { await this.backend.putUse({ id, owner, at, open: true }); }
  async settle(id, owner, at) { await this.backend.putUse({ id, owner, at, open: false }); }
  async refund(id) { await this.backend.removeUse(id); }
  async close() { await this.backend.close(); }
}

module.exports = { CharacterStore };
