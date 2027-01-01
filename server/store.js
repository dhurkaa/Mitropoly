'use strict';

/**
 * Saved players, keyed by the player ID the browser keeps in localStorage: the poker bankroll
 * (which is also everyone's Maka wallet), poker stats, the rebuy cooldown, the cigarettes
 * they carry, their darts personal bests (21: highest total in points and in marks) and their
 * progress (levels, achievements, challenges, cosmetics: see progress.js).
 *
 *   - PostgreSQL through Prisma when DATABASE_URL is set (e.g. a Render Postgres database).
 *   - Otherwise a JSON file (data/players.json) for running on your own PC.
 *
 * Records live in memory once loaded; every change is written in the background, so a slow
 * or broken database never holds up a hand. Only a SHA-256 hash of the player's private key is
 * stored: a record can only be loaded again by the browser that holds the key.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const STAT_FIELDS = ['chips', 'handsPlayed', 'handsWon', 'biggestPot', 'totalWon', 'rebuys'];
/** Saved besides the stats. Times are epoch milliseconds (0 = never). */
const EXTRA_FIELDS = ['rebuyStep', 'lastRebuyAt', 'rebuyReadyAt', 'cigarettes', 'packs', 'darts21Best', 'darts21Points', 'darts21Marks'];
const ALL_FIELDS = [...STAT_FIELDS, ...EXTRA_FIELDS];
const SAVE_DELAY_MS = 250;
const OLD = require('./old');

const hashKey = (secret, salt = 'makpub-player:') => crypto.createHash('sha256').update(`${salt}${secret}`).digest('hex');
/** Saved before the game got its name: the same key, hashed with the old one in front of it. */
const oldKey = (rec, secret) => Boolean(OLD.keySalt) && rec.keyHash === hashKey(secret, OLD.keySalt);

function blank(id, keyHash, name, chips) {
  return {
    id, keyHash, name, chips, handsPlayed: 0, handsWon: 0, biggestPot: 0, totalWon: 0, rebuys: 0,
    rebuyStep: 0, lastRebuyAt: 0, rebuyReadyAt: 0, cigarettes: 0, packs: 0, darts21Best: 0, darts21Points: 0, darts21Marks: 0, progress: {}, updatedAt: new Date().toISOString(),
  };
}

/** Things that went by another name in what somebody has played and counted. */
function renameOld(p) {
  // The penalty at the liars' table was something else once; the same number counts for the cups.
  if (p.stat && p.stat['li.pulls'] !== undefined) { p.stat['li.cups'] = Math.max(Number(p.stat['li.cups']) || 0, Number(p.stat['li.pulls']) || 0); delete p.stat['li.pulls']; }
  const was = OLD.tycoonKey;
  if (!was) return;
  const swap = (list) => (Array.isArray(list) && list.includes(was) ? [...new Set(list.map((k) => (k === was ? 'tycoon' : k)))] : list);
  if (p.played) p.played = swap(p.played);
  ['day', 'week'].forEach((k) => { if (p[k] && p[k].kinds) p[k].kinds = swap(p[k].kinds); });
  if (Array.isArray(p.recent)) p.recent.forEach((r) => { if (r && r.g === was) r.g = 'tycoon'; });
}

/** Records saved before a field existed get its default. */
function upgrade(rec) {
  if (!rec) return rec;
  EXTRA_FIELDS.forEach((k) => { if (!Number.isFinite(Number(rec[k]))) rec[k] = 0; else rec[k] = Number(rec[k]); });
  if (!rec.progress || typeof rec.progress !== 'object') rec.progress = {};
  renameOld(rec.progress);
  return rec;
}

/** The part of a record a player may see about themselves. */
function publicStats(rec) {
  if (!rec) return null;
  const out = {};
  STAT_FIELDS.forEach((k) => { out[k] = rec[k]; });
  return out;
}

// ---------------- backends ----------------
class FileBackend {
  constructor(file) {
    this.file = file;
    this.kind = 'file';
    this.all = new Map();
    this.writing = null;
    this.again = false;
  }

  async init() {
    try {
      const raw = JSON.parse(await fs.promises.readFile(this.file, 'utf8'));
      (raw.players || []).forEach((r) => { if (r && r.id && r.keyHash) this.all.set(r.id, r); });
    } catch (err) {
      if (err.code === 'ENOENT') return;
      // Unreadable (a crash mid-write, a bad edit): the next save would overwrite it with an almost
      // empty file and every wallet would be gone. Keep it under another name first.
      const kept = `${this.file}.unreadable-${Date.now()}`;
      try {
        await fs.promises.rename(this.file, kept);
        console.error(`[store] could not read ${this.file}: ${err.message}. It was kept as ${kept}; starting empty.`);
      } catch (moveErr) {
        throw new Error(`[store] ${this.file} is unreadable (${err.message}) and could not be set aside (${moveErr.message}). Not starting, so it isn't overwritten.`);
      }
    }
  }

  async get(id) { return upgrade(this.all.get(id) || null); }

  async remove(id) { if (this.all.delete(id)) await this.save([]); }
  /** Players whose saved rivals include this one. */
  async whoMet(id) { return [...this.all.values()].filter((r) => r.progress && r.progress.riv && r.progress.riv[id]).map((r) => r.id); }

  /** Writes the whole file (tiny) via a temp file + rename, one write at a time. */
  async save(records) {
    records.forEach((r) => this.all.set(r.id, r));
    if (this.writing) { this.again = true; return this.writing; }
    this.writing = (async () => {
      do {
        this.again = false;
        const body = JSON.stringify({ version: 1, players: [...this.all.values()] }, null, 1);
        await fs.promises.mkdir(path.dirname(this.file), { recursive: true });
        const tmp = `${this.file}.${process.pid}.tmp`;
        await fs.promises.writeFile(tmp, body);
        await fs.promises.rename(tmp, this.file);
      } while (this.again);
    })().finally(() => { this.writing = null; });
    return this.writing;
  }

  async close() { if (this.writing) await this.writing; }
}

class PrismaBackend {
  constructor(url) {
    this.url = url;
    this.kind = 'postgres';
  }

  async init() {
    // Loaded only when a database is configured, so the game runs without Prisma installed.
    const { PrismaClient } = require('@prisma/client');
    this.db = new PrismaClient({ datasourceUrl: this.url });
    await this.db.$connect();
    // Same table `prisma db push` creates from prisma/schema.prisma, so no migration step is needed.
    await this.db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PokerPlayer" (
      "id" TEXT NOT NULL,
      "keyHash" TEXT NOT NULL,
      "name" TEXT NOT NULL,
      "chips" INTEGER NOT NULL,
      "handsPlayed" INTEGER NOT NULL DEFAULT 0,
      "handsWon" INTEGER NOT NULL DEFAULT 0,
      "biggestPot" INTEGER NOT NULL DEFAULT 0,
      "totalWon" INTEGER NOT NULL DEFAULT 0,
      "rebuys" INTEGER NOT NULL DEFAULT 0,
      "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "PokerPlayer_pkey" PRIMARY KEY ("id"))`);
    // Columns added later (rebuy cooldown, cigarettes, darts personal best): add them to tables made by older versions.
    for (const col of ['"rebuyStep" INTEGER NOT NULL DEFAULT 0', '"lastRebuyAt" BIGINT NOT NULL DEFAULT 0', '"rebuyReadyAt" BIGINT NOT NULL DEFAULT 0', '"cigarettes" INTEGER NOT NULL DEFAULT 0', '"packs" INTEGER NOT NULL DEFAULT 0', '"darts21Best" INTEGER NOT NULL DEFAULT 0', '"darts21Points" INTEGER NOT NULL DEFAULT 0', '"darts21Marks" INTEGER NOT NULL DEFAULT 0']) {
      await this.db.$executeRawUnsafe(`ALTER TABLE "PokerPlayer" ADD COLUMN IF NOT EXISTS ${col}`);
    }
    await this.db.$executeRawUnsafe('ALTER TABLE "PokerPlayer" ADD COLUMN IF NOT EXISTS "progress" JSONB');
  }

  async get(id) {
    const r = await this.db.pokerPlayer.findUnique({ where: { id } });
    return r ? upgrade({ ...r, lastRebuyAt: Number(r.lastRebuyAt), rebuyReadyAt: Number(r.rebuyReadyAt), updatedAt: r.updatedAt.toISOString() }) : null;
  }

  async save(records) {
    await Promise.all(records.map((r) => {
      const data = { keyHash: r.keyHash, name: r.name };
      ALL_FIELDS.forEach((k) => { data[k] = k === 'lastRebuyAt' || k === 'rebuyReadyAt' ? BigInt(Math.round(r[k] || 0)) : r[k]; });
      data.progress = r.progress || {};
      return this.db.pokerPlayer.upsert({ where: { id: r.id }, create: { id: r.id, ...data }, update: data });
    }));
  }

  async remove(id) { await this.db.pokerPlayer.deleteMany({ where: { id } }); }
  async whoMet(id) { return (await this.db.$queryRawUnsafe('SELECT "id" FROM "PokerPlayer" WHERE jsonb_exists("progress"->\'riv\', $1)', id)).map((r) => r.id); }

  async close() { if (this.db) await this.db.$disconnect(); }
}

// ---------------- store ----------------
class PlayerStore {
  /**
   * @param {object} opts
   * @param {string} [opts.databaseUrl]  use Postgres (Prisma) when set
   * @param {string} [opts.file]         JSON file otherwise
   */
  constructor({ databaseUrl, file } = {}) {
    this.databaseUrl = databaseUrl || '';
    this.file = file || path.join(__dirname, '..', 'data', 'players.json');
    this.cache = new Map();   // id -> record
    this.loading = new Map(); // id -> Promise<record|null>
    this.dirty = new Set();
    this.timer = null;
    this.flushing = null;
    this.active = new Map();  // id -> lobby code where they're seated at a poker table
    this.gone = new Set();    // being deleted right now
    this.backend = null;
  }

  get kind() { return this.backend ? this.backend.kind : 'none'; }

  async init() {
    if (this.databaseUrl) {
      const db = new PrismaBackend(this.databaseUrl);
      try {
        await db.init();
        this.backend = db;
        console.log('[store] poker bankrolls (Maka wallets) are saved in PostgreSQL');
        return this;
      } catch (err) {
        console.error(`[store] could not use the database (${err.message.split('\n')[0]}). Falling back to ${this.file}`);
        db.close().catch(() => {});
      }
    }
    const file = new FileBackend(this.file);
    await file.init();
    this.backend = file;
    console.log(`[store] poker bankrolls (Maka wallets) are saved in ${path.relative(process.cwd(), this.file) || this.file}`);
    return this;
  }

  /**
   * The saved record for this player, or null for a new player.
   * Throws if the ID is saved under a different private key.
   */
  async load(id, secret) {
    let rec = this.cache.get(id);
    if (!rec) {
      if (!this.loading.has(id)) {
        this.loading.set(id, this.backend.get(id).finally(() => this.loading.delete(id)));
      }
      const found = await this.loading.get(id);
      rec = this.cache.get(id) || found; // someone may have created it meanwhile
      if (rec) this.cache.set(id, rec);
    }
    if (!rec) return null;
    if (oldKey(rec, secret)) { rec.keyHash = hashKey(secret); this.markDirty(id); }
    if (rec.keyHash !== hashKey(secret)) {
      const err = new Error('That player ID is saved with a different key');
      err.code = 'KEY_MISMATCH';
      throw err;
    }
    return rec;
  }

  /** Cached record (no I/O). */
  peek(id) { return this.cache.get(id) || null; }

  create(id, secret, name, chips) {
    const rec = blank(id, hashKey(secret), name, chips);
    this.cache.set(id, rec);
    this.markDirty(id);
    return rec;
  }

  /** Change a record and save it in the background. */
  update(id, patch) {
    const rec = this.cache.get(id);
    if (!rec) return null;
    Object.assign(rec, patch, { updatedAt: new Date().toISOString() });
    this.markDirty(id);
    return rec;
  }

  markDirty(id) {
    this.dirty.add(id);
    if (!this.timer) this.timer = setTimeout(() => { this.timer = null; this.flush().catch(() => {}); }, SAVE_DELAY_MS);
    if (this.timer.unref) this.timer.unref();
  }

  /** Write every changed record now. Never throws: a failed save is retried on the next change. */
  async flush() {
    while (this.flushing) await this.flushing;
    if (!this.dirty.size || !this.backend) return;
    const ids = [...this.dirty];
    this.dirty.clear();
    const records = ids.filter((id) => !this.gone.has(id)).map((id) => this.cache.get(id)).filter(Boolean).map((r) => ({ ...r }));
    this.flushing = this.backend.save(records)
      .catch((err) => {
        console.error(`[store] save failed (${err.message.split('\n')[0]}); will retry`);
        ids.forEach((id) => this.dirty.add(id));
        if (!this.timer) this.timer = setTimeout(() => { this.timer = null; this.flush().catch(() => {}); }, 5000);
      })
      .finally(() => { this.flushing = null; });
    await this.flushing;
  }

  /** Load the record, or create one with `chips` for a new player. Throws on a key mismatch. */
  async ensure(id, secret, name, chips) {
    const rec = await this.load(id, secret);
    if (rec) return rec;
    return this.cache.get(id) || this.create(id, secret, name, chips);
  }

  /**
   * Delete a player for good: their record, and their name in what was saved about other players'
   * games against them. Whoever calls this has checked the key and taken them out of every lobby.
   */
  async forget(id) {
    this.gone.add(id); // (a save that is under way must not bring them back)
    await this.flush();
    const met = new Set(await this.backend.whoMet(id));
    this.cache.forEach((r) => { if (r.progress && r.progress.riv && r.progress.riv[id]) met.add(r.id); });
    for (const other of met) {
      const rec = this.cache.get(other) || await this.backend.get(other);
      if (!rec || !rec.progress || !rec.progress.riv) continue;
      delete rec.progress.riv[id];
      if (this.cache.has(other)) this.markDirty(other); else await this.backend.save([rec]);
    }
    this.cache.delete(id);
    this.dirty.delete(id);
    this.active.delete(id);
    await this.backend.remove(id);
    await this.flush();
    this.gone.delete(id);
  }

  // ---- one money table at a time, across lobbies (poker, or Okey played for Maka) ----
  activeLobby(id) { return this.active.get(id) || null; }
  setActive(id, code) { if (code) this.active.set(id, code); else this.active.delete(id); }

  async close() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    await this.flush();
    if (this.backend) await this.backend.close();
  }
}

module.exports = { PlayerStore, hashKey, publicStats };
