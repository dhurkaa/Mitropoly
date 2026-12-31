'use strict';

/**
 * Upload a picture, play as that character: the queue, the limits and the records.
 *
 *   queued → prepare (check the picture, cut it out) → [body → confirm: a full-body picture for
 *   portraits, shown to the player first] → model → paint → rig → clean → test → done | failed
 *
 * Pictures live in memory only and are gone when the job ends. One job per player at a time.
 */
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Worker } = require('worker_threads');
const { ProviderError, fromEnv: providerFromEnv } = require('./providers');
const { CharacterStore } = require('./store');
const FILES = require('./files');

class CharacterError extends Error {}
const fail = (m) => { throw new CharacterError(m); };
const num = (v, d, min, max) => { const n = Number(v); return v !== undefined && v !== '' && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : d; };
const MB = 1024 * 1024;
const VIEWS = ['front', 'left', 'back', 'right'];
const TIP = 'Tip: one character, whole body visible, plain background.';

/** What the player reads. */
const REFUSED = {
  child: 'This looks like a picture of a child, so it can’t be used. Please pick a different picture.',
  explicit: 'Pictures with nudity can’t be used. Please pick a different picture.',
  violent: 'Violent pictures can’t be used. Please pick a different picture.',
  empty: `We couldn’t find a character in this picture. ${TIP}`,
};
const NOT_HUMAN = 'This one doesn’t have a human shape (two arms, two legs), so it can’t walk, sit or hold cards. Try a different picture.';
const PROVIDER_SAYS = {
  refused: 'The 3D service doesn’t accept this picture. Please try a different one.',
  humanoid: NOT_HUMAN,
  credits: 'The 3D service has no credits left. The person who runs this server needs to top it up.',
  key: 'The 3D service didn’t accept this server’s key. The person who runs this server needs to check it.',
  busy: 'The 3D service is very busy. Please try again in a few minutes.',
  failed: 'The 3D service couldn’t make this one. Please try again.',
};
/** Where each step sits on the bar (%). */
const BANDS = { prepare: [0, 10], body: [2, 9], confirm: [10, 10], model: [10, 50], paint: [50, 70], rig: [70, 85], clean: [85, 96], test: [96, 100] };

/** Looking at a picture takes about 550 MB. Below this the whole server, lobbies included, could be stopped for it. */
const ENOUGH = 900 * 1024 * 1024;
const memory = () => { const c = process.constrainedMemory ? process.constrainedMemory() : 0; return c > 0 ? Math.min(c, os.totalmem()) : os.totalmem(); };

/** One thread for the heavy work; it goes away when nobody has needed it for a while. */
class HeavyWorker {
  constructor({ vision = null, idle = 60000, heap = 1024 } = {}) { this.opts = { vision, idle, heap }; this.jobs = new Map(); this.seq = 0; this.line = Promise.resolve(); }
  start() {
    if (this.w) return this.w;
    const w = new Worker(path.join(__dirname, 'worker.mjs'), { workerData: { vision: this.opts.vision }, resourceLimits: { maxOldGenerationSizeMb: this.opts.heap } });
    this.w = w;
    const end = (err) => { if (this.w === w) this.w = null; [...this.jobs.values()].filter((j) => j.w === w).forEach((j) => j.rej(err)); };
    w.on('message', (m) => {
      const j = this.jobs.get(m.id);
      if (!j) return;
      if (m.step) { j.onStep(m.step, m.p); return; }
      if (m.error) { const e = new Error(m.error.message); e.name = m.error.name; j.rej(e); } else j.res(m.result);
    });
    w.on('error', (err) => end(err));
    w.on('exit', () => end(new Error('the worker stopped')));
    w.unref();
    return w;
  }
  stop() { if (this.w) { const w = this.w; this.w = null; w.terminate(); } }
  /** Jobs run one after the other: two at once would need twice the memory. */
  run(op, data, { signal, onStep = () => {} } = {}) {
    const go = async () => {
      if (signal && signal.aborted) throw signal.reason;
      clearTimeout(this.rest);
      const w = this.start();
      const id = ++this.seq;
      let stop;
      try {
        return await new Promise((res, rej) => {
          this.jobs.set(id, { res, rej, onStep, w });
          stop = () => { rej(signal.reason); this.stop(); };
          if (signal) signal.addEventListener('abort', stop, { once: true });
          w.postMessage({ id, op, data });
        });
      } finally {
        if (signal) signal.removeEventListener('abort', stop);
        this.jobs.delete(id);
        this.rest = setTimeout(() => this.stop(), this.opts.idle);
        this.rest.unref();
      }
    };
    const p = this.line.then(go, go);
    this.line = p.catch(() => {});
    return p;
  }
}

/** 'data:image/jpeg;base64,…' → Buffer, if it really is a JPG, PNG or WebP of a sane size. */
function picture(data, max = 2 * MB) {
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(typeof data === 'string' ? data : '');
  if (!m || m[2].length > max * 1.37) return null;
  const b = Buffer.from(m[2], 'base64');
  const ok = b.length > 100 && ((b[0] === 0x89 && b[1] === 0x50) || (b[0] === 0xff && b[1] === 0xd8) || (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'));
  return ok ? b : null;
}
const cleanName = (s, d = 'My character') => String(s || '').replace(/[<>\p{C}]/gu, '').trim().slice(0, 24) || d;

class CharacterService {
  /**
   * @param players  PlayerStore
   * @param notify   (owner, event) → tells that player's open tabs
   * @param changed  (id, info | null) → a character was changed or deleted (rooms update)
   */
  constructor(players, { env = process.env, notify = () => {}, changed = () => {}, provider, files, vision = null, now = Date.now, limits = {} } = {}) {
    this.store = new CharacterStore(players);
    this.env = env; this.notify = notify; this.changed = changed; this.now = now;
    this.provider = provider === undefined ? providerFromEnv(env) : provider;
    this.files = files || null;
    this.worker = new HeavyWorker({ vision: vision || (env.MITROPOLY_TEST_HOOKS === '1' && env.NODE_ENV !== 'production' && env.CHARACTER_TEST_VISION) || null });
    this.jobs = new Map(); // owner → job (the last one stays until the player has seen how it ended)
    this.limits = {
      daily: num(env.IMG3D_DAILY_LIMIT, 5, 0, 1000), saved: num(env.IMG3D_SAVED_LIMIT, 5, 1, 100), total: num(env.IMG3D_DAILY_TOTAL, 50, 0, 100000),
      atOnce: num(env.IMG3D_CONCURRENCY, 2, 1, 20), timeout: 10 * 60 * 1000, confirm: 15 * 60 * 1000, ...limits,
    };
    this.small = (limits.memory || memory()) < ENOUGH;
    this.running = 0;
    this.queue = [];
  }

  async init() {
    await this.store.init(this.now());
    this.files = this.files || FILES.fromEnv(path.join(this.store.folder, 'characters'), this.env);
    if (this.provider && this.small) console.warn('[characters] this server has too little memory to make characters from pictures (it needs 1 GB, better 2 GB), so that is off');
    else if (this.provider) console.log(`[characters] pictures become characters through ${this.provider.name}; files in ${this.files.kind === 's3' ? 'object storage' : 'the data folder'}`);
    return this;
  }

  get enabled() { return Boolean(this.provider) && !this.small; }

  // ---------- what others see ----------
  info(r) { return { id: r.id, v: r.version, height: r.height, tag: r.tag }; }
  /** The public description of a character for a lobby, if it is `owner`'s. */
  async wearable(owner, id) {
    const r = await this.store.get(id);
    return r && r.owner === owner ? this.info(r) : null;
  }
  view(r) { return { ...this.info(r), name: r.name, createdAt: r.createdAt, thumb: Boolean(r.thumb) }; }

  async list(owner) {
    const [mine, used] = [await this.store.list(owner), await this.store.used(owner, this.now())];
    const characters = await Promise.all(mine.map(async (r) => ({ ...this.view(r), lost: !(await this.files.has(r.id, r.version).catch(() => true)) })));
    const job = this.jobs.get(owner);
    return {
      enabled: this.enabled, small: Boolean(this.provider) && this.small, provider: this.provider ? { name: this.provider.name, keeps: this.provider.keeps || null } : null, characters, job: job ? this.jobView(job) : null,
      limits: { daily: this.limits.daily, saved: this.limits.saved, left: Math.max(0, Math.min(this.limits.daily - used.mine, this.limits.total - used.all)), next: used.next },
    };
  }

  jobView(j) { return { id: j.id, state: j.state, step: j.step, pct: j.pct, preview: j.state === 'confirm' ? j.preview : undefined, error: j.error, character: j.character, refunded: j.refunded }; }
  tell(j) { this.notify(j.owner, this.jobView(j)); }
  progress(j, step, p) {
    if (j.state !== 'running') return;
    const [a, b] = BANDS[step];
    const pct = Math.max(j.pct, Math.round(a + (b - a) * Math.min(1, Math.max(0, Number(p) || 0))));
    const shown = step === 'body' ? 'prepare' : step === 'clean' ? 'test' : step;
    if (pct === j.pct && shown === j.step) return;
    j.pct = pct; j.step = shown;
    this.tell(j);
  }

  // ---------- making one ----------
  async start(owner, { images, rights, name } = {}) {
    if (!this.enabled) fail('Characters from pictures aren’t set up on this server');
    if (rights !== true) fail('Please confirm that this is you, or that you have the right to use this picture');
    if (!Array.isArray(images) || !images.length || images.length > 4) fail('Pick 1 to 4 pictures');
    const views = images.map((i, k) => ({ view: k ? String(i && i.view) : 'front', img: picture(i && i.data) }));
    if (views.some((v) => !v.img)) fail('Pictures must be JPG, PNG or WebP');
    if (new Set(views.map((v) => v.view)).size !== views.length || views.some((v) => !VIEWS.includes(v.view))) fail('Give each extra picture its own side');
    const busy = this.jobs.get(owner);
    if (busy && !['done', 'failed'].includes(busy.state)) fail('Your last picture is still being worked on');
    // Claimed before the first await, so two clicks can't start two jobs.
    const job = { id: crypto.randomBytes(8).toString('hex'), owner, name: cleanName(name), state: 'queued', step: 'prepare', pct: 0, views, at: this.now(), abort: new AbortController(), used: [] };
    this.jobs.set(owner, job);
    try {
      const mine = await this.store.list(owner);
      if (mine.length >= this.limits.saved) fail(`You can keep ${this.limits.saved} characters. Delete one first.`);
      const used = await this.store.used(owner, this.now());
      if (used.mine >= this.limits.daily) fail(`You’ve used your ${this.limits.daily} tries for today. The next one comes back ${this.when(used.next)}.`);
      if (used.all >= this.limits.total) fail('This server has made all the characters it can for today. Try again tomorrow.');
      await this.store.use(job.id, owner, job.at);
    } catch (err) {
      if (this.jobs.get(owner) === job) { if (busy) this.jobs.set(owner, busy); else this.jobs.delete(owner); }
      throw err;
    }
    this.queue.push(job);
    this.next();
    return this.jobView(job);
  }
  when(at) { const m = Math.max(1, Math.ceil((at - this.now()) / 60000)); return m > 90 ? `in ${Math.round(m / 60)} hours` : `in ${m} minute${m === 1 ? '' : 's'}`; }

  next() {
    while (this.running < this.limits.atOnce && this.queue.length) {
      const job = this.queue.shift();
      if (job.state !== 'queued') continue;
      this.running++;
      this.run(job).finally(() => { this.running--; this.next(); });
    }
  }

  /** The clock runs while we work, not while the player looks at the full-body picture. */
  clock(job, on) {
    clearTimeout(job.timer);
    if (on) {
      job.since = Date.now();
      job.timer = setTimeout(() => job.abort.abort(Object.assign(new Error('timeout'), { timeout: true })), Math.max(1, this.limits.timeout - (job.spent || 0)));
    } else job.spent = (job.spent || 0) + (Date.now() - (job.since || Date.now()));
  }

  async run(job) {
    const { signal } = job.abort;
    const ctx = { signal, used: job.used, progress: (step, p) => this.progress(job, step, p) };
    job.state = 'running';
    this.tell(job);
    this.clock(job, true);
    try {
      // 1. Look at every picture here, before anything leaves this server.
      const seen = [];
      for (const [i, v] of job.views.entries()) {
        const r = await this.look(v.img, signal);
        if (i === 0 && !r.humanoid) fail(NOT_HUMAN);
        seen.push({ view: v.view, png: Buffer.from(r.png), fullBody: r.fullBody });
        this.progress(job, 'prepare', ((i + 1) / job.views.length) * (seen[0].fullBody ? 1 : 0.2));
      }
      job.views = null;
      // A portrait or bust: draw the rest first, and let the player decide.
      if (!seen[0].fullBody) {
        if (!this.provider.fullBody) fail(`The whole body needs to be in the picture. ${TIP}`);
        const drawn = await this.provider.fullBody(seen[0].png, ctx);
        const r = await this.look(drawn, signal);
        seen[0] = { view: 'front', png: Buffer.from(r.png), fullBody: true };
        await this.confirm(job, seen[0].png);
        seen.length = 1; // the other angles don't show this body
      }
      // 2–5. Build, paint, rig, clean up and test. A damaged result gets one more try.
      let made = null;
      job.paid = true;
      for (let round = 0; !made; round++) {
        try {
          const ref = await this.provider.model(seen, ctx);
          const glb = await this.provider.rig(ref, ctx);
          const out = await this.worker.run('clean', glb, { signal, onStep: (s, p) => this.progress(job, s, p) });
          if (!out.ok) { const e = new Error(out.problems.join('; ')); e.name = 'Broken'; throw e; }
          made = out;
        } catch (err) {
          if (err.name !== 'Broken' || round > 0) throw err;
          console.warn(`[characters] first try was damaged (${err.message}); trying once more`);
          job.pct = BANDS.model[0];
        }
      }
      if (signal.aborted) throw signal.reason;
      // 6. Keep it.
      const id = crypto.randomBytes(12).toString('hex');
      const version = 1;
      for (const [name, buf] of Object.entries(made.files)) await this.files.put(id, version, name, Buffer.from(buf));
      await this.files.put(id, version, 'meta.json', Buffer.from(JSON.stringify(made.meta)));
      const r = { id, owner: job.owner, name: job.name, version, height: 1, tag: 0, thumb: false, createdAt: this.now() };
      await this.store.put(r);
      await this.store.settle(job.id, job.owner, job.at);
      job.pct = 100; job.state = 'done'; job.character = this.view(r);
    } catch (err) {
      job.state = 'failed';
      job.error = this.explain(err, signal);
      // The try comes back, unless a model was paid for and simply isn't human-shaped.
      const theirs = job.paid && ((err instanceof ProviderError && err.kind === 'humanoid') || err.name === 'Refused');
      job.refunded = !theirs;
      await (theirs ? this.store.settle(job.id, job.owner, job.at) : this.store.refund(job.id)).catch((e) => console.error('[characters]', e.message));
    } finally {
      this.clock(job, false);
      // The pictures are gone from here, and from the service as far as it lets us.
      job.views = null; job.preview = undefined; job.abort = null; job.answer = null;
      this.tell(job);
      if (this.provider.forget) this.provider.forget({ used: job.used }).catch(() => {});
    }
  }

  async look(img, signal) {
    let r;
    try { r = await this.worker.run('inspect', img, { signal }); } catch (err) {
      if (signal.aborted) throw signal.reason;
      console.error('[characters] picture check failed:', err.message);
      // Nobody could look at it, so it goes nowhere.
      throw new CharacterError(/unsupported image|corrupt|Input (buffer|image)/i.test(err.message) ? 'We couldn’t read this picture. Please try another one.' : 'We couldn’t check your picture just now. Please try again in a minute.');
    }
    if (r.refuse) fail(REFUSED[r.refuse] || REFUSED.empty);
    return r;
  }

  async confirm(job, png) {
    this.clock(job, false);
    job.state = 'confirm'; job.step = 'confirm'; job.pct = 10;
    job.preview = `data:image/png;base64,${png.toString('base64')}`;
    this.tell(job);
    const yes = await new Promise((res, rej) => {
      job.answer = res;
      job.waiting = setTimeout(() => res(null), this.limits.confirm);
      job.abort.signal.addEventListener('abort', () => rej(job.abort.signal.reason), { once: true });
    }).finally(() => clearTimeout(job.waiting));
    job.answer = null; job.preview = undefined;
    if (yes === null) fail('The full-body picture wasn’t confirmed in time.');
    if (!yes) fail('Stopped. Nothing was made.');
    job.state = 'running'; job.step = 'model';
    this.clock(job, true);
    this.tell(job);
  }

  explain(err, signal) {
    if (signal && signal.aborted && signal.reason && signal.reason.timeout) return 'This took too long, so we stopped it. Your try has been given back.';
    if (err instanceof CharacterError) return err.message;
    if (err instanceof ProviderError) { if (!['humanoid', 'refused'].includes(err.kind)) console.error(`[characters] ${this.provider.name}: ${err.kind}: ${err.message}`); return PROVIDER_SAYS[err.kind] || PROVIDER_SAYS.failed; }
    if (err.name === 'Refused') return NOT_HUMAN;
    console.error('[characters]', err.message);
    if (err.name === 'Broken') return `The 3D model came out damaged twice. Please try a different picture. ${TIP}`;
    return 'Something went wrong while making your character. Please try again.';
  }

  answer(owner, id, yes) {
    const j = this.jobs.get(owner);
    if (!j || j.id !== id || j.state !== 'confirm' || !j.answer) fail('There’s nothing to confirm any more');
    j.answer(Boolean(yes));
  }
  /** The player has seen how it ended; or stops one that is still waiting or running. */
  async dismiss(owner, id) {
    const j = this.jobs.get(owner);
    if (!j || j.id !== id) return;
    if (['done', 'failed'].includes(j.state)) { this.jobs.delete(owner); return; }
    if (j.state === 'queued') { j.state = 'failed'; j.error = 'Stopped.'; j.views = null; j.refunded = true; await this.store.refund(j.id); this.tell(j); return; }
    if (j.state === 'confirm') { j.answer(false); return; }
    fail('It’s already being made. You can keep playing meanwhile.');
  }

  // ---------- my characters ----------
  async mine(owner, id) {
    const r = await this.store.get(id);
    if (!r || r.owner !== owner) fail('That character isn’t yours');
    return r;
  }
  async update(owner, id, { height, tag, name } = {}) {
    const r = { ...(await this.mine(owner, id)) };
    if (Number.isFinite(height)) r.height = Math.round(Math.min(1.2, Math.max(0.85, height)) * 100) / 100;
    if (Number.isFinite(tag)) r.tag = Math.round(Math.min(0.6, Math.max(-0.3, tag)) * 100) / 100;
    if (name !== undefined) r.name = cleanName(name, r.name);
    await this.store.put(r);
    this.changed(id, this.info(r));
    return this.view(r);
  }
  async remove(owner, id) {
    const r = await this.mine(owner, id);
    await this.store.remove(id);
    this.changed(id, null);
    await this.files.remove(id, r.version).catch((err) => console.error('[characters] could not delete files:', err.message));
  }
  /** A small picture of the 3D model, taken by the player's own screen. */
  async setThumb(owner, id, data) {
    const r = await this.mine(owner, id);
    const b = picture(data, 0.2 * MB);
    if (!b) fail('Bad picture');
    const sharp = require('sharp');
    const out = await sharp(b, { limitInputPixels: 4e6 }).resize(192, 256, { fit: 'cover' }).webp({ quality: 80 }).toBuffer().catch(() => fail('Bad picture'));
    await this.files.put(id, r.version, 'thumb.webp', out);
    await this.store.put({ ...r, thumb: true });
  }
  /** "Match my colours": the picture never leaves this server. */
  async colours(data) {
    const b = picture(data);
    if (!b) fail('Pictures must be JPG, PNG or WebP');
    let c;
    try { c = await this.worker.run(this.small ? 'coloursLight' : 'colours', b, { signal: AbortSignal.timeout(this.limits.timeout) }); } catch (err) { console.error('[characters] colours:', err.message); fail('We couldn’t read this picture just now. Please try again.'); }
    if (!c) fail(REFUSED.empty);
    return c;
  }

  /** GET /api/characters/:id/:v/:file. The address is a random id: whoever is in the lobby has it. */
  route() {
    return async (req, res) => {
      const { id, v, file } = req.params;
      let buf = null;
      try { buf = FILES.good(id, Number(v), file) ? await this.files.get(id, Number(v), file) : null; } catch (err) { console.error('[characters]', err.message); res.status(502).end(); return; }
      if (!buf) { res.status(404).end(); return; }
      res.set({ 'Content-Type': FILES.NAMES[file], 'Cache-Control': file === 'thumb.webp' ? 'private, max-age=300' : 'private, max-age=31536000, immutable' });
      res.send(buf);
    };
  }

  async close() {
    this.jobs.forEach((j) => { if (j.abort) j.abort.abort(new Error('server stopping')); });
    this.worker.stop();
    await this.store.close();
  }
}

module.exports = { CharacterService, CharacterError, HeavyWorker, REFUSED, NOT_HUMAN, picture };
