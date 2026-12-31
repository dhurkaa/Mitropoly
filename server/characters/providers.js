'use strict';

/**
 * The outside services that turn a picture into a rigged 3D model. Swappable: IMG3D_PROVIDER picks
 * one, IMG3D_API_KEY is its key. A provider is an object with:
 *
 *   name            shown to players ("Your picture is sent to …")
 *   fullBody(png, ctx)            → png     a full-body front view from a portrait (optional)
 *   model(views, ctx)             → ref     textured 3D model; views = [{ view: 'front', png }, …]
 *   rig(ref, ctx)                 → Buffer  the GLB with a human skeleton
 *   forget(ctx)                             delete what the service lets us delete
 *
 * ctx = { signal, progress(step, 0..1), used: [] (ids to forget) }. Steps: 'model', 'paint', 'rig'.
 * Failures are ProviderError with a `kind`: 'refused' (their content rules), 'humanoid' (nothing to
 * put a human skeleton in), 'credits', 'key', 'busy', 'failed'.
 */
class ProviderError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}

const MAX_GLB = 80 * 1024 * 1024;
const BODY_PROMPT = 'Full-body front view of exactly the same character, standing upright in a relaxed A-pose: arms straight and slightly away from the body, legs slightly apart, hands empty and open, whole body visible from head to shoes. '
  + 'Keep the same face or mask, hairstyle, outfit, armour, colours, art style and proportions. Complete the parts of the body and outfit that are not visible in a matching style. One character, plain background, even light, no text.';

const wait = (ms, signal) => new Promise((res, rej) => {
  if (signal && signal.aborted) { rej(signal.reason); return; }
  const t = setTimeout(() => { if (signal) signal.removeEventListener('abort', stop); res(); }, ms);
  const stop = () => { clearTimeout(t); rej(signal.reason); };
  if (signal) signal.addEventListener('abort', stop, { once: true });
});
const dataUrl = (png) => `data:image/png;base64,${png.toString('base64')}`;

/** Downloads a result. Only https, and never more than a sane model size. */
async function fetchFile(fetchFn, url, signal, max = MAX_GLB) {
  if (!/^https:\/\//.test(String(url || ''))) throw new ProviderError('failed', 'The service sent no file');
  const res = await fetchFn(url, { signal });
  if (!res.ok) throw new ProviderError('failed', `Downloading the result failed (${res.status})`);
  if (Number(res.headers.get('content-length') || 0) > max) throw new ProviderError('failed', 'The result is too large');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > max) throw new ProviderError('failed', 'The result is too large');
  return buf;
}

/** JSON over HTTPS with a few patient retries when the service is busy. */
async function call(fetchFn, method, url, key, { body, form, signal } = {}) {
  for (let tries = 0; ; tries++) {
    let res;
    try {
      res = await fetchFn(url, { method, signal, headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: form || (body ? JSON.stringify(body) : undefined) });
    } catch (err) {
      if (signal && signal.aborted) throw signal.reason;
      // A create that got no answer may still have been accepted (and paid for): only reads are repeated.
      if (tries < 3 && method === 'GET') { await wait(1500 * 2 ** tries, signal); continue; }
      throw new ProviderError('failed', `The 3D service can't be reached (${err.message})`);
    }
    if ((res.status === 429 || (res.status >= 500 && method === 'GET')) && tries < 4) {
      await wait(Math.min(30, Number(res.headers.get('retry-after')) || 2 ** (tries + 1)) * 1000, signal);
      continue;
    }
    const json = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, json, after: Number(res.headers.get('retry-after')) || 0 };
  }
}
const kindOf = (status) => (status === 401 ? 'key' : status === 402 ? 'credits' : status === 403 ? 'refused' : status === 429 ? 'busy' : 'failed');

// ---------------- Meshy (docs.meshy.ai, API v2) ----------------
function meshy({ key, fetch: f, poll = 3000, base = 'https://api.meshy.ai/openapi/v2' }) {
  const fail = (r) => new ProviderError(/moderat|sensitive|nsfw/i.test(`${r.json.code} ${r.json.message}`) ? 'refused' : kindOf(r.status), String(r.json.message || `HTTP ${r.status}`));
  async function run(path, body, { signal, used }, onProgress = () => {}) {
    const r = await call(f, 'POST', `${base}${path}`, key, { body, signal });
    if (!r.ok) throw fail(r);
    let t = r.json;
    if (!t.id) throw new ProviderError('failed', 'The service gave no task number');
    used.push(t.id);
    while (!['SUCCEEDED', 'FAILED', 'CANCELED'].includes(t.status)) {
      onProgress((Number(t.progress) || 0) / 100);
      await wait(poll, signal);
      const q = await call(f, 'GET', `${base}/tasks/${encodeURIComponent(t.id)}`, key, { signal });
      if (!q.ok) throw fail(q);
      t = { ...q.json, id: t.id };
    }
    if (t.status === 'SUCCEEDED') return t;
    const e = t.task_error || {};
    const text = `${e.code || ''} ${e.type || ''} ${e.message || ''}`;
    if (/not_riggable|not riggable/i.test(text)) throw new ProviderError('humanoid', e.message || 'Not a human shape');
    throw new ProviderError(/moderat|sensitive|nsfw/i.test(text) ? 'refused' : 'failed', e.message || 'The 3D service failed');
  }
  return {
    name: 'Meshy',
    async fullBody(png, ctx) {
      const t = await run('/image-to-image', { ai_model: 'nano-banana-2-1', prompt: BODY_PROMPT, reference_image_urls: [dataUrl(png)], aspect_ratio: '9:16' }, ctx, (p) => ctx.progress('body', p));
      return fetchFile(f, (t.output.image_urls || [])[0], ctx.signal, 25 * 1024 * 1024);
    },
    async model(views, ctx) {
      const step = (p) => (p < 0.6 ? ctx.progress('model', p / 0.6) : ctx.progress('paint', (p - 0.6) / 0.4));
      const common = { texture_model: 'meshy-7', enable_pbr: true, pose_mode: 'a-pose', moderation: true };
      const t = views.length > 1
        ? await run('/multi-image-to-3d', { ...common, image_urls: views.map((v) => dataUrl(v.png)), ai_model: 'meshy-7.5', should_remesh: true, target_polycount: 20000 }, ctx, step)
        : await run('/image-to-3d', { ...common, image_url: dataUrl(views[0].png), ai_model: 'meshy-t2.5', target_polycount: 20000 }, ctx, step);
      return { task: t.id };
    },
    async rig(ref, ctx) {
      const check = await run('/rigging/check', { input_task_id: ref.task }, ctx, (p) => ctx.progress('rig', p * 0.2));
      if (!check.output || check.output.riggable === false || (check.output.animation_type && check.output.animation_type !== 'biped')) throw new ProviderError('humanoid', 'Not a two-legged character');
      const body = { input_task_id: ref.task, animation_type: 'biped', height_meters: 1.75, skeleton_template: 'mixamo' };
      const step = (p) => ctx.progress('rig', 0.2 + p * 0.8);
      let t;
      // Mittens, paws and robot claws have no fingers to find: then without.
      try { t = await run('/rigging', { ...body, include_fingers: true }, ctx, step); } catch (err) {
        if (!(err instanceof ProviderError) || err.kind !== 'failed') throw err;
        t = await run('/rigging', { ...body, include_fingers: false }, ctx, step);
      }
      return fetchFile(f, t.output.rigged_character_glb_url, ctx.signal);
    },
    async forget({ used }) {
      for (const id of used.splice(0)) await call(f, 'DELETE', `${base}/tasks/${encodeURIComponent(id)}`, key, { signal: AbortSignal.timeout(20000) }).catch(() => {});
    },
  };
}

// ---------------- Tripo (developers.tripo3d.com, API v3) ----------------
function tripo({ key, fetch: f, poll = 3000, base = 'https://openapi.tripo3d.com/v3' }) {
  const data = (r) => {
    if (r.ok && (r.json.code === 0 || r.json.code === undefined)) return r.json.data || {};
    const text = String(r.json.message || `HTTP ${r.status}`);
    throw new ProviderError(/credit|balance/i.test(text) ? 'credits' : /polic|banned|sensitive|moderat/i.test(text) ? 'refused' : kindOf(r.status), text);
  };
  async function upload(png, signal) {
    const form = new FormData();
    form.append('file', new Blob([png], { type: 'image/png' }), 'picture.png');
    return data(await call(f, 'POST', `${base}/files`, key, { form, signal })).file_token;
  }
  async function run(path, body, { signal }, onProgress = () => {}) {
    const id = data(await call(f, 'POST', `${base}${path}`, key, { body, signal })).task_id;
    if (!id) throw new ProviderError('failed', 'The service gave no task number');
    for (;;) {
      const t = data(await call(f, 'GET', `${base}/tasks/${encodeURIComponent(id)}`, key, { signal }));
      if (t.status === 'success') return { id, output: t.output || {} };
      if (['failed', 'cancelled', 'banned', 'expired'].includes(t.status)) {
        const text = String(t.error_message || 'The 3D service failed');
        throw new ProviderError(t.status === 'banned' || t.error_code === 20081 || /copyright|polic|sensitive|moderat/i.test(text) ? 'refused' : 'failed', text);
      }
      onProgress((Number(t.progress) || 0) / 100);
      await wait(poll, signal);
    }
  }
  return {
    name: 'Tripo',
    async fullBody(png, ctx) {
      const t = await run('/generation/image-to-image', { model: 'banana2', input: await upload(png, ctx.signal), prompt: BODY_PROMPT }, ctx, (p) => ctx.progress('body', p));
      const o = t.output;
      return fetchFile(f, o.image_url || o.generated_image_url || (o.image_urls || [])[0], ctx.signal, 25 * 1024 * 1024);
    },
    async model(views, ctx) {
      const step = (p) => (p < 0.6 ? ctx.progress('model', p / 0.6) : ctx.progress('paint', (p - 0.6) / 0.4));
      const common = { model: 'P2-20260801', face_limit: 20000, texture: true, pbr: true };
      const tokens = [];
      for (const v of views) tokens.push({ [v.view]: await upload(v.png, ctx.signal) });
      const t = tokens.length > 1 ? await run('/generation/multiview-to-model', { ...common, inputs: tokens }, ctx, step) : await run('/generation/image-to-model', { ...common, input: tokens[0].front }, ctx, step);
      return { task: t.id };
    },
    async rig(ref, ctx) {
      const { output } = await run('/animations/rig-check', { input: ref.task }, ctx, (p) => ctx.progress('rig', p * 0.2));
      if (output.riggable === false || (output.rig_type && output.rig_type !== 'biped')) throw new ProviderError('humanoid', 'Not a two-legged character');
      const t = await run('/animations/rig', { input: ref.task, model: 'v3.0-20260909', rig_type: 'biped', spec: 'mixamo', out_format: 'glb' }, ctx, (p) => ctx.progress('rig', 0.2 + p * 0.8));
      return fetchFile(f, t.output.model_url, ctx.signal);
    },
    async forget() { /* Tripo has no delete: it removes results itself after 7 days (the editor says so) */ },
    keeps: 'Tripo deletes it after 7 days',
  };
}

const MAKERS = { meshy, tripo };

/** The provider from the environment, or null when the feature isn't set up. */
function fromEnv(env = process.env, extra = {}) {
  const name = String(env.IMG3D_PROVIDER || (env.IMG3D_API_KEY ? 'meshy' : '')).toLowerCase();
  if (!name) return null;
  if (name === 'mock') {
    // A pretend service for the tests: a simple figure painted with the picture. Never on a real server.
    if (env.MITROPOLY_TEST_HOOKS !== '1' || env.NODE_ENV === 'production') return null;
    return require('../../test/mockProvider').mock(extra);
  }
  if (!MAKERS[name]) { console.error(`[characters] unknown IMG3D_PROVIDER "${name}" (use: ${Object.keys(MAKERS).join(', ')})`); return null; }
  if (!env.IMG3D_API_KEY) { console.error('[characters] IMG3D_PROVIDER is set but IMG3D_API_KEY is missing'); return null; }
  return MAKERS[name]({ key: env.IMG3D_API_KEY, fetch: (...a) => fetch(...a), ...extra });
}

module.exports = { ProviderError, MAKERS, fromEnv, wait };
