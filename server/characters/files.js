'use strict';

/**
 * Where the finished characters' files live: a folder (data/characters), or S3-compatible object
 * storage (Cloudflare R2, Backblaze B2, AWS S3, MinIO) when CHARACTER_S3_* is set. Files never
 * change once written: every new version gets a new address.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ID_RE = /^[a-z0-9]{16,40}$/;
const NAMES = { 'lod0.glb': 'model/gltf-binary', 'lod1.glb': 'model/gltf-binary', 'lod2.glb': 'model/gltf-binary', 'meta.json': 'application/json', 'thumb.webp': 'image/webp' };
const good = (id, v, name) => ID_RE.test(String(id)) && Number.isInteger(v) && v > 0 && v < 1e6 && Object.hasOwn(NAMES, name);

class FolderFiles {
  constructor(dir) { this.dir = dir; this.kind = 'folder'; }
  at(id, v, name) { return path.join(this.dir, id, String(v), name); }
  async put(id, v, name, buf) {
    const file = this.at(id, v, name);
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmp, buf);
    await fs.promises.rename(tmp, file);
  }
  async get(id, v, name) { try { return await fs.promises.readFile(this.at(id, v, name)); } catch (err) { if (err.code === 'ENOENT') return null; throw err; } }
  async has(id, v) { return fs.promises.access(this.at(id, v, 'meta.json')).then(() => true, () => false); }
  /** Remove a character's files (only a folder with a valid id inside our own directory). */
  async remove(id) { if (ID_RE.test(id)) await fs.promises.rm(path.join(this.dir, id), { recursive: true, force: true }); }
}

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const hmac = (k, s) => crypto.createHmac('sha256', k).update(s).digest();

/** Just enough of the S3 protocol (signature version 4) for put, get and delete. */
class S3Files {
  constructor({ endpoint, bucket, region = 'auto', key, secret, prefix = 'characters', fetch: f = (...a) => fetch(...a) }) {
    Object.assign(this, { bucket, region, key, secret, prefix, fetch: f, kind: 's3' });
    this.base = new URL(endpoint);
  }
  async send(method, name, body = Buffer.alloc(0), type) {
    const p = `${this.base.pathname.replace(/\/$/, '')}/${this.bucket}/${this.prefix}/${name}`.split('/').map(encodeURIComponent).join('/');
    const time = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
    const day = time.slice(0, 8);
    const headers = { host: this.base.host, 'x-amz-content-sha256': sha(body), 'x-amz-date': time };
    const names = Object.keys(headers).sort().join(';');
    const canon = [method, p, '', ...Object.keys(headers).sort().map((h) => `${h}:${headers[h]}`), '', names, headers['x-amz-content-sha256']].join('\n');
    const scope = `${day}/${this.region}/s3/aws4_request`;
    const k = ['s3', 'aws4_request'].reduce(hmac, hmac(hmac(`AWS4${this.secret}`, day), this.region));
    const sign = crypto.createHmac('sha256', k).update(['AWS4-HMAC-SHA256', time, scope, sha(canon)].join('\n')).digest('hex');
    const { host, ...rest } = headers;
    return this.fetch(`${this.base.origin}${p}`, { method, headers: { ...rest, ...(type ? { 'Content-Type': type } : {}), Authorization: `AWS4-HMAC-SHA256 Credential=${this.key}/${scope}, SignedHeaders=${names}, Signature=${sign}` }, body: method === 'PUT' ? body : undefined, signal: AbortSignal.timeout(60000) });
  }
  async put(id, v, name, buf) { const r = await this.send('PUT', `${id}/${v}/${name}`, buf, NAMES[name]); if (!r.ok) throw new Error(`object storage: ${r.status}`); }
  async get(id, v, name) {
    const r = await this.send('GET', `${id}/${v}/${name}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`object storage: ${r.status}`);
    return Buffer.from(await r.arrayBuffer());
  }
  async has(id, v) { return Boolean(await this.get(id, v, 'meta.json')); }
  async remove(id, v) { for (const name of Object.keys(NAMES)) await this.send('DELETE', `${id}/${v}/${name}`); }
}

/** Keeps the last few files in memory: a lobby full of people asks for the same one at once. */
class CachedFiles {
  constructor(inner, max = 48 * 1024 * 1024) { this.inner = inner; this.max = max; this.map = new Map(); this.size = 0; this.asking = new Map(); this.kind = inner.kind; }
  async get(id, v, name) {
    if (!good(id, v, name)) return null;
    const key = `${id}/${v}/${name}`;
    const hit = this.map.get(key);
    if (hit) { this.map.delete(key); this.map.set(key, hit); return hit; }
    if (!this.asking.has(key)) this.asking.set(key, this.inner.get(id, v, name).finally(() => this.asking.delete(key)));
    const buf = await this.asking.get(key);
    if (buf && !this.map.has(key)) {
      this.map.set(key, buf);
      this.size += buf.length;
      for (const [k, b] of this.map) { if (this.size <= this.max) break; this.map.delete(k); this.size -= b.length; }
    }
    return buf;
  }
  async put(id, v, name, buf) { if (!good(id, v, name)) throw new Error('bad file name'); await this.inner.put(id, v, name, buf); this.drop(`${id}/${v}/${name}`); }
  has(id, v) { return this.inner.has(id, v); }
  drop(prefix) { for (const [k, b] of this.map) if (k.startsWith(prefix)) { this.map.delete(k); this.size -= b.length; } }
  async remove(id, v) { this.drop(`${id}/`); await this.inner.remove(id, v); }
}

function fromEnv(dir, env = process.env) {
  const { CHARACTER_S3_ENDPOINT: endpoint, CHARACTER_S3_BUCKET: bucket, CHARACTER_S3_KEY: key, CHARACTER_S3_SECRET: secret, CHARACTER_S3_REGION: region } = env;
  if (endpoint && bucket && key && secret) return new CachedFiles(new S3Files({ endpoint, bucket, key, secret, region: region || 'auto' }));
  return new CachedFiles(new FolderFiles(dir));
}

module.exports = { FolderFiles, S3Files, CachedFiles, fromEnv, NAMES, good };
