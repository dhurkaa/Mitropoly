'use strict';

/**
 * Reports and bans. Kept where the players are kept: PostgreSQL (table "SafetyRecord") when there is
 * a database, otherwise safety.json next to players.json.
 *
 * A record: { id, kind, target, by, data, at }
 *   kind 'board'      target: a share code.  Three different players: hidden from everybody else.
 *   kind 'character'  target: a player.      Three different players in a public lobby: everybody sees the
 *                     usual character instead, in every lobby, until the creator of the game clears it.
 *   kind 'voice'      target: a player.      For the creator to look at; the host can remove them at once.
 *   kind 'ban'        target: a player.      They get into no lobby.
 *
 * Reports made in a private lobby count there only (see Room.report) and never follow anybody around:
 * friends tease each other. They are still kept for the creator to see.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const KINDS = ['board', 'character', 'voice'];
const HIDE_AT = 3;
const KEEP_MS = 90 * 24 * 60 * 60 * 1000; // a report nobody acted on is forgotten after this long
const MAX_TEXT = 200;

class FileRecords {
  constructor(file) { this.file = file; this.writing = null; this.again = false; }
  async init() {
    try {
      const raw = JSON.parse(await fs.promises.readFile(this.file, 'utf8'));
      return Array.isArray(raw.records) ? raw.records : [];
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      const kept = `${this.file}.unreadable-${Date.now()}`; // never overwrite what couldn't be read
      await fs.promises.rename(this.file, kept);
      console.error(`[safety] could not read ${this.file}: ${err.message}. Kept it as ${kept}.`);
      return [];
    }
  }
  async put(_r, all) { await this.flush(all); }
  async remove(_ids, all) { await this.flush(all); }
  async flush(all) {
    this.all = all;
    if (this.writing) { this.again = true; return this.writing; }
    this.writing = (async () => {
      do {
        this.again = false;
        await fs.promises.mkdir(path.dirname(this.file), { recursive: true });
        const tmp = `${this.file}.${process.pid}.tmp`;
        await fs.promises.writeFile(tmp, JSON.stringify({ version: 1, records: this.all() }, null, 1));
        await fs.promises.rename(tmp, this.file);
      } while (this.again);
    })().finally(() => { this.writing = null; });
    return this.writing;
  }
  async close() { if (this.writing) await this.writing; }
}

/** Plain SQL, so an older generated Prisma client can use it too. */
class SqlRecords {
  constructor(db) { this.db = db; }
  async init() {
    await this.db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "SafetyRecord" (
      "id" TEXT NOT NULL,
      "kind" TEXT NOT NULL,
      "target" TEXT NOT NULL,
      "by" TEXT NOT NULL,
      "data" JSONB NOT NULL,
      "at" BIGINT NOT NULL,
      CONSTRAINT "SafetyRecord_pkey" PRIMARY KEY ("id"))`);
    return (await this.db.$queryRawUnsafe('SELECT * FROM "SafetyRecord"')).map((r) => ({ ...r, at: Number(r.at) }));
  }
  async put(r) { await this.db.$executeRawUnsafe('INSERT INTO "SafetyRecord" ("id", "kind", "target", "by", "data", "at") VALUES ($1, $2, $3, $4, $5::jsonb, $6) ON CONFLICT ("id") DO UPDATE SET "data" = EXCLUDED."data", "at" = EXCLUDED."at"', r.id, r.kind, r.target, r.by, JSON.stringify(r.data), BigInt(r.at)); }
  async remove(ids) { for (const id of ids) await this.db.$executeRawUnsafe('DELETE FROM "SafetyRecord" WHERE "id" = $1', id); }
  async close() {}
}

class Safety {
  /** @param {import('./store').PlayerStore} players the player store (its database or its folder) */
  constructor(players, now = Date.now) { this.players = players; this.now = now; this.all = new Map(); this.backend = null; }

  async init() {
    const pb = this.players.backend;
    let list = null;
    if (pb && pb.kind === 'postgres' && pb.db) {
      this.backend = new SqlRecords(pb.db);
      try { list = await this.backend.init(); } catch (err) { console.error(`[safety] database table failed (${err.message.split('\n')[0]}); reports go to a file`); }
    }
    if (!list) {
      this.backend = new FileRecords(path.join(path.dirname(this.players.file), 'safety.json'));
      list = await this.backend.init();
    }
    list.forEach((r) => { if (r && r.id && r.kind && r.target) this.all.set(r.id, r); });
    const old = [...this.all.values()].filter((r) => r.kind !== 'ban' && this.now() - r.at > KEEP_MS);
    if (old.length) await this.drop(old);
    return this;
  }

  // Kept in memory even if writing fails: a full disk must not switch the reports off.
  async put(r) { this.all.set(r.id, r); if (this.backend) await this.backend.put(r, () => [...this.all.values()]).catch((err) => console.error(`[safety] save failed (${err.message.split('\n')[0]})`)); }
  async drop(list) { list.forEach((r) => this.all.delete(r.id)); if (list.length && this.backend) await this.backend.remove(list.map((r) => r.id), () => [...this.all.values()]); }

  /** One report per player and target; the same again only changes what it says. */
  async report(kind, target, by, data = {}) {
    if (!KINDS.includes(kind)) throw new Error('Unknown report');
    const id = crypto.createHash('sha256').update(`${kind}|${target}|${by}`).digest('hex').slice(0, 24);
    const text = (v) => String(v || '').replace(/[<>]/g, '').replace(/[\s\p{Cc}]+/gu, ' ').trim().slice(0, MAX_TEXT);
    await this.put({ id, kind, target, by, at: this.now(), data: { name: text(data.name), reason: text(data.reason), lobby: text(data.lobby), open: Boolean(data.open) } });
  }

  /** How many different players reported it. open: only from public lobbies. */
  count(kind, target, open = false) { let n = 0; this.all.forEach((r) => { if (r.kind === kind && r.target === target && (!open || r.data.open)) n += 1; }); return n; }
  hiddenBoard(code) { return this.count('board', code) >= HIDE_AT; }
  hiddenCharacter(id) { return this.count('character', id, true) >= HIDE_AT; }
  banned(id) { return this.all.has(`ban-${id}`); }

  // ---------------- for the creator of the game ----------------
  /** Everything that was reported, the most reported first. */
  list() {
    const by = new Map();
    this.all.forEach((r) => {
      const k = `${r.kind}|${r.target}`;
      const o = by.get(k) || { kind: r.kind, target: r.target, name: '', reasons: [], n: 0, at: 0 };
      o.n += 1;
      if (r.at >= o.at) { o.at = r.at; o.name = r.data.name || o.name; }
      if (r.data.reason) o.reasons.push(r.data.reason);
      by.set(k, o);
    });
    return [...by.values()].sort((a, b) => b.n - a.n || b.at - a.at).slice(0, 100);
  }
  clear(kind, target) { return this.drop([...this.all.values()].filter((r) => r.kind === kind && r.target === target)); }
  ban(id, by, name) { return this.put({ id: `ban-${id}`, kind: 'ban', target: id, by, at: this.now(), data: { name: String(name || '').slice(0, 40), reason: '' } }); }

  /** Somebody deletes their account: the reports they made and the ones about them or their boards. */
  forget(id, boards = []) { return this.drop([...this.all.values()].filter((r) => r.by === id || r.target === id || boards.includes(r.target))); }

  async close() { if (this.backend) await this.backend.close(); }
}

module.exports = { Safety, HIDE_AT, KINDS };
