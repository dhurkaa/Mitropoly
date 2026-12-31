/*
 * Characters from a picture: the clean-up of generated models, the animation test on bodies of all
 * shapes, and the whole job (queue, limits, moderation, retries, time-outs, deletion) with a
 * pretend 3D service. Nothing here talks to a real one.
 */
import assert from 'node:assert';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { clean, MAX_BYTES } from '../server/characters/clean.mjs';
import { SCENES, play, check } from '../server/characters/check.mjs';
import { SEAT_TOP } from '../public/js/rigPose.js';
import { sampleRig, samplePicture } from './sampleRigs.mjs';

const require = createRequire(import.meta.url);
const sharp = require('sharp');
const { CharacterService } = require('../server/characters');
const { S3Files, CachedFiles } = require('../server/characters/files');
const { mock, ProviderError } = require('./mockProvider');
const { tempFile, makeStore, makeRoom, join: enter } = require('./helpers');
const { RoomManager } = require('../server/rooms');
const HERE = dirname(fileURLToPath(import.meta.url));
const quiet = async (f) => { const { error, warn, log } = console; console.error = console.warn = console.log = () => {}; try { return await f(); } finally { Object.assign(console, { error, warn, log }); } };

// ---------- 1. every body shape, cleaned up and put through every animation ----------
const glbJson = (b) => JSON.parse(Buffer.from(b).toString('utf8', 20, 20 + Buffer.from(b).readUInt32LE(12)));
const RIGS = {
  'fingers, Mixamo names': { fingers: true }, 'no fingers, Unreal names': { fingers: false, names: 'unreal' }, 'long cape, VRM names': { cape: true, names: 'vrm' },
  'big head, short legs': { head: 1.7, legs: 0.6, tall: 1.2 }, 'long arms and legs': { arms: 1.25, legs: 1.15, wide: 1.3, tall: 2.4 }, 'facing backwards': { broken: 'flipped' },
};
for (const [name, opts] of Object.entries(RIGS)) {
  const { files, meta, meshes } = await quiet(async () => clean(await sampleRig(opts)));
  const [l0, l1, l2] = meta.lods;
  assert(l0.tris <= 20500 && l1.tris <= 6300 && l2.tris <= 1800 && l1.tris <= l0.tris && l2.tris <= l1.tris, `${name}: triangle budgets ${meta.lods.map((l) => l.tris)}`);
  for (const f of ['lod0.glb', 'lod1.glb', 'lod2.glb']) {
    assert(files[f].length < MAX_BYTES, `${name}: ${f} is small`);
    const used = glbJson(files[f]).extensionsUsed || [];
    assert(used.includes('KHR_texture_basisu') && used.includes('EXT_meshopt_compression'), `${name}: ${f} is compressed (${used})`);
  }
  // Standing on the floor, 1.75 m, centred, looking along −Z.
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  meshes.forEach((m) => { for (let i = 0; i < m.pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], m.pos[i]); hi[i % 3] = Math.max(hi[i % 3], m.pos[i]); } });
  assert(Math.abs(lo[1]) < 0.02 && Math.abs(hi[1] - 1.75) < 0.03, `${name}: feet on the floor and 1.75 m (${lo[1]} – ${hi[1]})`);
  const at = (n) => meta.joints.find((j) => j.n === n);
  const mouth = at('head').t.map((v, i) => v + meta.mouth[i]);
  assert(mouth[2] < -0.05 && mouth[1] < meta.eye && meta.eye < meta.top && mouth[1] > 1.1, `${name}: the mouth is on the front of the head, below the eyes`);
  assert(meta.hands.L.grip && meta.hands.R.grip && meta.radius > 0.2 && meta.radius < 0.6, `${name}: hands and radius are known`);
  const c = check(meta, meshes);
  assert(c.ok, `${name}: ${c.problems.join('; ')}`);
  // Every chair: the seat of the trousers is on it, hands stay on this side of the table's middle.
  for (const scale of [0.85, 1, 1.2]) {
    for (const scene of SCENES.filter(([, o]) => o.seated && !o.act)) {
      play(meta, scene, (pose) => {
        const under = ((pose.p[pose.id.legL].y + pose.p[pose.id.legR].y) / 2 - meta.thigh) * scale;
        assert(Math.abs(under - SEAT_TOP) < 0.03, `${name} ${scene[0]} ×${scale}: sits at ${under.toFixed(2)}, the chair is ${SEAT_TOP}`);
        for (const s of ['L', 'R']) { const g = pose.grip(s); assert([g.x, g.y, g.z].every(Number.isFinite) && g.z * scale > -0.95, `${name} ${scene[0]} ×${scale}: hand ${s} reaches too far (${g.z})`); }
      }, scale, 2);
    }
  }
  console.log(`  ✓ ${name}: cleaned, ${meta.lods.map((l) => l.tris).join('/')} triangles, ${Math.round(files['lod0.glb'].length / 1024)} KB, ${SCENES.length} animations`);
}
for (const [what, opts, kind] of [['four legs', { quadruped: true }, 'Refused'], ['no head', { broken: 'head' }, 'Refused'], ['inside out', { broken: 'inside' }, 'Broken']]) {
  await assert.rejects(quiet(async () => clean(await sampleRig(opts))), (e) => e.constructor.name === kind, what);
}
await assert.rejects(clean(Buffer.from('not a model at all')));
{ const r = await quiet(async () => clean(await sampleRig({ broken: 'weights' }))); assert(!check(r.meta, r.meshes).ok, 'torn skin is noticed'); }
console.log('  ✓ four legs, no head, inside-out and torn models are turned down');

// ---------- 2. the job ----------
const body = await samplePicture({});
const flat = async (color, w = 300, h = 600) => sharp({ create: { width: w, height: h, channels: 3, background: color } }).png().toBuffer();
const url = (b) => `data:image/png;base64,${Buffer.from(b).toString('base64')}`;
const DAY = 86400e3;
async function service(opts = {}, mockOpts = {}, file = tempFile('characters')) {
  const provider = opts.provider === undefined ? mock({ delay: 5, ...mockOpts }) : opts.provider;
  const events = [];
  const clock = { t: Date.now() };
  const s = new CharacterService(await makeStore(file), { env: {}, provider, vision: join(HERE, 'fakeVision.mjs'), notify: (owner, j) => events.push({ owner, ...j }), changed: (id, info) => events.push({ changed: id, info }), now: () => clock.t, limits: opts.limits });
  await quiet(() => s.init());
  const end = async (owner, states = ['done', 'failed']) => { for (let i = 0; i < 3000; i++) { const j = s.jobs.get(owner); if (j && states.includes(j.state)) return s.jobView(j); await new Promise((r) => setTimeout(r, 10)); } throw new Error('the job never ended'); };
  const go = async (owner, img = body, more = []) => { await s.start(owner, { images: [{ view: 'front', data: url(img) }, ...more], rights: true, name: 'Zed' }); return quiet(() => end(owner)); };
  return { s, provider, events, clock, go, end, file };
}

{
  const T = await service();
  const { s, provider, events, clock } = T;
  await assert.rejects(s.start('ana', { images: [{ data: url(body) }], rights: false }), /right to use/);
  await assert.rejects(s.start('ana', { images: [{ data: 'data:text/html;base64,AAAA' }], rights: true }), /JPG, PNG or WebP/);
  const j = await T.go('ana', body, [{ view: 'back', data: url(body) }]);
  assert.strictEqual(j.state, 'done', j.error);
  assert.deepStrictEqual(provider.log.find((l) => l.name === 'model').views, ['front', 'back'], 'the extra angle is used');
  const mine = events.filter((e) => e.owner === 'ana' && e.state === 'running');
  assert(mine.every((e, i) => !i || e.pct >= mine[i - 1].pct), 'the bar only goes forward');
  assert.deepStrictEqual([...new Set(mine.map((e) => e.step))], ['prepare', 'model', 'paint', 'rig', 'test'], 'all five steps, in order');
  const id = j.character.id;
  const dir = join(dirname(T.file), 'characters', id, '1');
  assert(['lod0.glb', 'lod1.glb', 'lod2.glb', 'meta.json'].every((f) => existsSync(join(dir, f))), 'the models are kept');
  // The pictures are gone, here and at the service.
  assert(!JSON.stringify([...s.jobs.values()].map((x) => ({ v: x.views, p: x.preview }))).includes('data') && provider.log.some((l) => l.name === 'forget' && l.ids.length === 1), 'the pictures are deleted');
  assert(!readFileSync(join(dirname(T.file), 'characters.json'), 'utf8').includes('base64'));
  // Whose it is.
  assert(await s.wearable('ana', id)); assert.strictEqual(await s.wearable('ben', id), null);
  await assert.rejects(s.update('ben', id, { height: 1.1 }), /isn’t yours/); await assert.rejects(s.remove('ben', id), /isn’t yours/);
  const u = await s.update('ana', id, { height: 9, tag: -9, name: '<b>Zed</b>' });
  assert.deepStrictEqual([u.height, u.tag, u.name], [1.2, -0.3, 'bZed/b']);
  await s.setThumb('ana', id, url(body));
  assert((await s.list('ana')).characters[0].thumb);
  // Five a day, then it waits; the server has its own ceiling.
  assert.strictEqual((await s.list('ana')).limits.left, 4);
  await s.store.use('x1', 'ana', clock.t); await s.store.use('x2', 'ana', clock.t); await s.store.use('x3', 'ana', clock.t); await s.store.use('x4', 'ana', clock.t);
  await assert.rejects(s.start('ana', { images: [{ data: url(body) }], rights: true }), /5 tries for today/);
  clock.t += DAY + 1000;
  assert.strictEqual((await s.list('ana')).limits.left, 5, 'they come back a day later');
  // Five saved ones.
  for (let i = 0; i < 4; i++) await s.store.put({ ...(await s.store.get(id)), id: `${i}`.repeat(24) });
  await assert.rejects(s.start('ana', { images: [{ data: url(body) }], rights: true }), /Delete one first/);
  assert.strictEqual((await s.list('ana')).characters.filter((c) => c.lost).length, 4, 'characters whose files are gone are marked');
  await s.remove('ana', id);
  assert(!existsSync(dir) && events.some((e) => e.changed === id && e.info === null), 'deleting removes the files and tells the lobbies');
  await s.close();
  console.log('  ✓ the whole job: five steps, extra angles, files, ownership, limits, pictures deleted');
}
{
  const T = await service();
  for (const [colour, says] of [['#ff0000', /child/], ['#ff00ff', /nudity/], ['#000000', /Violent/], ['#00ff00', /couldn’t find/], ['#0000ff', /human shape/], ['#00ffff', /couldn’t check/]]) {
    const j = await T.go('ana', await flat(colour));
    assert(j.state === 'failed' && says.test(j.error) && j.refunded, `${colour}: ${j.error}`);
  }
  // Also when only an extra angle is not allowed.
  const j = await T.go('ana', body, [{ view: 'back', data: url(await flat('#ff0000')) }]);
  assert(/child/.test(j.error));
  assert(!T.provider.log.some((l) => l.name !== 'forget'), 'none of them was sent anywhere');
  assert.strictEqual((await T.s.list('ana')).limits.left, 5, 'and no try was used');
  // A portrait: the rest is drawn, and the player decides.
  const face = await flat('#888888', 500, 500);
  await T.s.start('ben', { images: [{ data: url(face) }], rights: true });
  const c = await T.end('ben', ['confirm', 'failed']);
  assert(c.state === 'confirm' && /^data:image\/png/.test(c.preview) && !T.provider.log.some((l) => l.name === 'model'), 'shown before the 3D model is made');
  T.s.answer('ben', c.id, true);
  assert.strictEqual((await quiet(() => T.end('ben'))).state, 'done');
  await T.s.start('cem', { images: [{ data: url(face) }], rights: true });
  T.s.answer('cem', (await T.end('cem', ['confirm'])).id, false);
  const no = await T.end('cem');
  assert(/Stopped/.test(no.error) && no.refunded);
  await T.s.close();
  console.log('  ✓ moderation comes before sending; portraits are drawn in full and confirmed');
}
{
  // Damaged once: made again. Damaged twice: given up, and the try comes back.
  let T = await service({}, { plan: (n, k) => (n === 'rig' && k === 1 ? { broken: 'weights' } : {}) });
  assert.strictEqual((await T.go('ana')).state, 'done'); assert.strictEqual(T.provider.count.model, 2, 'one automatic retry');
  await T.s.close();
  T = await service({}, { plan: (n) => (n === 'rig' ? { broken: 'inside' } : {}) });
  let j = await T.go('ana');
  assert(j.state === 'failed' && /damaged twice/.test(j.error) && j.refunded && T.provider.count.model === 2);
  await T.s.close();
  // Four legs: no retry, and that try counts (the model was paid for).
  T = await service({}, { plan: (n) => (n === 'rig' ? { quadruped: true } : {}) });
  j = await T.go('ana');
  assert(/human shape/.test(j.error) && !j.refunded && T.provider.count.model === 1);
  await T.s.close();
  T = await service({}, { plan: (n) => (n === 'model' ? new ProviderError('credits', 'no') : {}) });
  j = await T.go('ana');
  assert(/no credits/.test(j.error) && j.refunded);
  await T.s.close();
  // Hanging: stopped, given back; the queue goes on. One job per player, `atOnce` for the server.
  T = await service({ limits: { timeout: 1500, atOnce: 1 } }, { plan: (n, k) => ({ hang: n === 'model' && k === 1 }) });
  await T.s.start('ana', { images: [{ data: url(body) }], rights: true });
  await assert.rejects(T.s.start('ana', { images: [{ data: url(body) }], rights: true }), /still being worked on/);
  await T.s.start('ben', { images: [{ data: url(body) }], rights: true });
  assert.strictEqual(T.s.jobs.get('ben').state, 'queued');
  j = await quiet(() => T.end('ana'));
  assert(/too long/.test(j.error) && j.refunded && (await T.s.list('ana')).limits.left === 5);
  T.s.limits.timeout = 60000;
  await T.end('ben');
  await T.s.close();
  // The server stopped in the middle: the unfinished try comes back at the next start.
  T = await service({}, { plan: () => ({ hang: true }) });
  await T.s.start('ana', { images: [{ data: url(body) }], rights: true });
  await new Promise((r) => setTimeout(r, 200));
  assert.strictEqual((await T.s.list('ana')).limits.left, 4);
  T.s.jobs.get('ana').abort = null; T.s.worker.stop(); // (as if the power went out)
  await T.s.store.close();
  const again = await service({}, {}, T.file);
  assert.strictEqual((await again.s.list('ana')).limits.left, 5);
  await again.s.close();
  console.log('  ✓ retry, refusals, time-outs, refunds, the queue and a restart');
}
{
  // No service set up: the tab explains, and "Match my colours" still works.
  const T = await service({ provider: null });
  assert.strictEqual((await T.s.list('ana')).enabled, false);
  await assert.rejects(T.s.start('ana', { images: [{ data: url(body) }], rights: true }), /aren’t set up/);
  assert(/^#/.test((await T.s.colours(url(body))).top));
  await T.s.close();
  // A small server never loads the picture models (they would take the lobbies down with it): real check, no pretend one.
  const { colours } = await import('../server/characters/vision.mjs');
  const c = await colours(body, true);
  const near = (hex, rgb) => rgb.every((v, i) => Math.abs(parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) - v) < 30);
  assert(near(c.top, [0x2e, 0x6f, 0xb7]) && near(c.pants, [0x3b, 0x3f, 0x4a]) && c.hat === undefined, JSON.stringify(c));
  const small = await service({ limits: { memory: 512 * 1024 * 1024 } });
  assert.deepStrictEqual([(await small.s.list('ana')).enabled, (await small.s.list('ana')).small], [false, true]);
  await assert.rejects(small.s.start('ana', { images: [{ data: url(body) }], rights: true }), /aren’t set up/);
  await small.s.close();
  // Object storage: signed, and asked once.
  const box = new Map(); let asked = 0;
  const server = createServer((q, r) => {
    const b = []; q.on('data', (d) => b.push(d)); q.on('end', () => {
      if (!/^AWS4-HMAC-SHA256 Credential=key\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/.test(q.headers.authorization || '')) { r.writeHead(403); r.end(); return; }
      if (q.method === 'PUT') { box.set(q.url, Buffer.concat(b)); r.end(); } else if (q.method === 'DELETE') { box.delete(q.url); r.writeHead(204); r.end(); } else { asked++; if (box.has(q.url)) r.end(box.get(q.url)); else { r.writeHead(404); r.end(); } }
    });
  });
  await new Promise((r) => server.listen(0, r));
  const files = new CachedFiles(new S3Files({ endpoint: `http://localhost:${server.address().port}`, bucket: 'pub', key: 'key', secret: 's' }));
  const id = 'a'.repeat(24);
  await files.put(id, 1, 'lod0.glb', Buffer.from('model'));
  assert.deepStrictEqual([...box.keys()], [`/pub/characters/${id}/1/lod0.glb`]);
  await files.get(id, 1, 'lod0.glb'); assert.strictEqual((await files.get(id, 1, 'lod0.glb')).toString(), 'model');
  assert.strictEqual(asked, 1, 'cached');
  await assert.rejects(files.put('../../etc', 1, 'lod0.glb', Buffer.from('x')));
  await files.remove(id, 1); assert.strictEqual(box.size, 0);
  server.closeAllConnections(); server.close();
  console.log('  ✓ no service configured, match my colours, object storage');
}
{
  // The two real services, played by a stand-in that answers the way their documentation says.
  const { MAKERS } = require('../server/characters/providers');
  const asked = [];
  const reply = (json, status = 200) => new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } });
  const ctx = () => ({ signal: new AbortController().signal, used: [], progress() {} });
  const kind = (k) => (e) => e.name === 'ProviderError' || e instanceof ProviderError ? e.kind === k : false;
  let n = 0;
  const meshy = MAKERS.meshy({ key: 'secret', poll: 1, fetch: async (u, o = {}) => {
    const p = new URL(u).pathname.replace('/openapi/v2', '');
    if (o.method === 'POST') { const b = JSON.parse(o.body); asked.push([p, b]); return reply({ id: `t${++n}${p === '/rigging' ? (b.include_fingers ? 'F' : 'N') : ''}`, status: 'PENDING' }); }
    if (o.method === 'DELETE') { asked.push(['delete', p]); return reply({}); }
    if (/\.glb$/.test(p)) return new Response('glTF-model');
    if (/F$/.test(p)) return reply({ status: 'FAILED', task_error: { message: 'no fingers found' } });
    return reply({ status: 'SUCCEEDED', output: { riggable: true, animation_type: 'biped', rigged_character_glb_url: 'https://assets.meshy.ai/x.glb' } });
  } });
  const c = ctx();
  const ref = await meshy.model([{ view: 'front', png: body }, { view: 'back', png: body }], c);
  assert.strictEqual((await meshy.rig(ref, c)).toString(), 'glTF-model');
  assert.deepStrictEqual(asked.map(([p]) => p), ['/multi-image-to-3d', '/rigging/check', '/rigging', '/rigging'], 'a rig without fingers when there are none');
  assert(asked[0][1].image_urls.length === 2 && asked[0][1].pose_mode === 'a-pose' && asked[0][1].enable_pbr);
  await meshy.forget(c);
  assert.strictEqual(asked.filter(([p]) => p === 'delete').length, 4, 'everything is deleted at the service');
  const broke = MAKERS.meshy({ key: 'secret', poll: 1, fetch: async () => reply({ message: 'no credits' }, 402) });
  await assert.rejects(broke.model([{ view: 'front', png: body }], ctx()), kind('credits'));
  const tripo = MAKERS.tripo({ key: 'secret', poll: 1, fetch: async (u, o = {}) => {
    const p = new URL(u).pathname.replace('/v3', '');
    if (p === '/files') return reply({ code: 0, data: { file_token: 'f1' } });
    if (o.method === 'POST') return reply({ code: 0, data: { task_id: p.split('/').pop() } });
    return reply({ code: 0, data: { status: 'success', output: p.endsWith('rig-check') ? { riggable: true, rig_type: 'quadruped' } : {} } });
  } });
  await assert.rejects(tripo.rig(await tripo.model([{ view: 'front', png: body }], ctx()), ctx()), kind('humanoid'));
  console.log('  ✓ Meshy and Tripo: the right calls, no fingers, no credits, four legs, clean-up');
}
{
  // In a lobby: everyone gets the same description; the host can turn it off.
  const store = await makeStore(tempFile('characters-room'));
  const room = makeRoom(new RoomManager({ to: () => ({ emit() {} }) }, store), {});
  const a = enter(room, 'ana_00001', 'Ana'); enter(room, 'ben_00001', 'Ben');
  a.character = { id: 'c'.repeat(24), v: 1, height: 1.1, tag: 0 };
  const seen = () => room.publicPlayers().find((p) => p.id === 'ana_00001').character;
  assert.deepStrictEqual(seen(), a.character);
  assert.throws(() => room.setHouseRules('ben_00001', { generated: false }));
  room.setHouseRules('ana_00001', { generated: false });
  assert.strictEqual(seen(), null, 'turned off for the lobby');
  room.setHouseRules('ana_00001', { generated: true });
  room.characterChanged(a.character.id, { ...a.character, height: 0.9 });
  assert.strictEqual(seen().height, 0.9);
  room.characterChanged(a.character.id, null);
  assert.strictEqual(seen(), null, 'deleted: back to the caricature');
  console.log('  ✓ lobbies: shared look, host switch, changes and deletion');
}
console.log('OK: characters from a picture');
process.exit(0);
