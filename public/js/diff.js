/** Applies the state patches from server/diff.js. Never changes `base`: unchanged parts are shared. */
export function patch(base, p) {
  if (!p) return base;
  if ('v' in p) return p.v;
  if (p.o) {
    const out = { ...base };
    (p.d || []).forEach((k) => { delete out[k]; });
    Object.keys(p.o).forEach((k) => { out[k] = patch(out[k], p.o[k]); });
    return out;
  }
  if (p.i) {
    const out = base.slice();
    Object.keys(p.i).forEach((k) => { out[k] = patch(out[k], p.i[k]); });
    return out;
  }
  if (p.a) return base.slice(p.q).concat(p.a);
  return base;
}
