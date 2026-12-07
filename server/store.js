'use strict';

/**
 * Saved poker bankrolls, keyed by the player ID the browser keeps in localStorage.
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
const SAVE_DELAY_MS = 250;

function hashKey(secret) {
  return crypto.createHash('sha256').update(`mitropoly-player:${secret}`).digest('hex');
}

function blank(id, keyHash, name, chips) {
  return { id, keyHash, name, chips, handsPlayed: 0, handsWon: 0, biggestPot: 0, totalWon: 0, rebuys: 0, updatedAt: new Date().toISOString() };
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
      if (err.code !== 'ENOENT') console.warn(`[store] could not read ${this.file}: ${err.message}. Starting empty.`);
    }
  }

  async get(id) { return this.all.get(id) || null; }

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
  }

  async get(id) {
    const r = await this.db.pokerPlayer.findUnique({ where: { id } });
    return r ? { ...r, updatedAt: r.updatedAt.toISOString() } : null;
  }

  async save(records) {
    await Promise.all(records.map((r) => {
      const data = { keyHash: r.keyHash, name: r.name, chips: r.chips, handsPlayed: r.handsPlayed, handsWon: r.handsWon, biggestPot: r.biggestPot, totalWon: r.totalWon, rebuys: r.rebuys };
      return this.db.pokerPlayer.upsert({ where: { id: r.id }, create: { id: r.id, ...data }, update: data });
    }));
  }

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
    this.backend = null;
  }

  get kind() { return this.backend ? this.backend.kind : 'none'; }

  async init() {
    if (this.databaseUrl) {
      const db = new PrismaBackend(this.databaseUrl);
      try {
        await db.init();
        this.backend = db;
        console.log('[store] poker bankrolls are saved in PostgreSQL');
        return this;
      } catch (err) {
        console.error(`[store] could not use the database (${err.message.split('\n')[0]}). Falling back to ${this.file}`);
        db.close().catch(() => {});
      }
    }
    const file = new FileBackend(this.file);
    await file.init();
    this.backend = file;
    console.log(`[store] poker bankrolls are saved in ${path.relative(process.cwd(), this.file) || this.file}`);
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
    if (rec.keyHash !== hashKey(secret)) throw new Error('That player ID is saved with a different key');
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
    const records = ids.map((id) => this.cache.get(id)).filter(Boolean).map((r) => ({ ...r }));
    this.flushing = this.backend.save(records)
      .catch((err) => {
        console.error(`[store] save failed (${err.message.split('\n')[0]}); will retry`);
        ids.forEach((id) => this.dirty.add(id));
        if (!this.timer) this.timer = setTimeout(() => { this.timer = null; this.flush().catch(() => {}); }, 5000);
      })
      .finally(() => { this.flushing = null; });
    await this.flushing;
  }

  // ---- one poker table at a time, across lobbies ----
  activeLobby(id) { return this.active.get(id) || null; }
  setActive(id, code) { if (code) this.active.set(id, code); else this.active.delete(id); }

  async close() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    await this.flush();
    if (this.backend) await this.backend.close();
  }
}

module.exports = { PlayerStore, hashKey, publicStats };
