'use strict';
/*
 * A pretend image-to-3D service: answers after a moment with a simple figure painted with the
 * uploaded picture. `plan(call, n)` lets a test decide what happens: return an Error to throw, or
 * options for sampleRig.
 */
const { ProviderError, wait } = require('../server/characters/providers');

function mock({ plan = () => ({}), delay = Number(process.env.MOCK_DELAY) || 40, fullBody = true } = {}) {
  const log = [];
  const count = {};
  const step = async (name, ctx, detail) => {
    count[name] = (count[name] || 0) + 1;
    log.push({ name, ...detail });
    const p = plan(name, count[name]) || {};
    for (let i = 1; i <= 4; i++) { await wait(delay, ctx.signal); if (name === 'model') ctx.progress(i < 3 ? 'model' : 'paint', i < 3 ? i / 2 : (i - 2) / 2); else ctx.progress(name === 'fullBody' ? 'body' : 'rig', i / 4); }
    if (p instanceof Error) throw p;
    if (p.hang) await wait(1e8, ctx.signal);
    return p;
  };
  const api = {
    name: 'Mock 3D', log, count,
    async model(views, ctx) { const p = await step('model', ctx, { views: views.map((v) => v.view), png: views[0].png.length }); ctx.used.push(`t${count.model}`); return { image: views[0].png, p }; },
    async rig(ref, ctx) {
      const p = { ...ref.p, ...(await step('rig', ctx)) };
      if (p.glb) return p.glb;
      const { sampleRig } = await import('./sampleRigs.mjs');
      return sampleRig({ image: ref.image, ...p });
    },
    async forget({ used }) { log.push({ name: 'forget', ids: used.splice(0) }); },
  };
  if (fullBody) api.fullBody = async (png, ctx) => { await step('fullBody', ctx); const { samplePicture } = await import('./sampleRigs.mjs'); return samplePicture({}); };
  return api;
}
module.exports = { mock, ProviderError };
