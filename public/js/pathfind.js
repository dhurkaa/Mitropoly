/**
 * Finds a way across the room (tap to walk). A* over a 25 cm grid; `free(x, z)` says whether a
 * person can stand there. Returns [{ x, z }, …] to the free spot nearest the goal, or null.
 */
const CELL = 0.25;
/** area: { minX, maxX, minZ, maxZ } */
export function findPath(from, to, free, { minX, maxX, minZ, maxZ }) {
  const W = Math.floor((maxX - minX) / CELL);
  const D = Math.floor((maxZ - minZ) / CELL);
  const cx = (x) => Math.max(0, Math.min(W - 1, Math.floor((x - minX) / CELL)));
  const cz = (z) => Math.max(0, Math.min(D - 1, Math.floor((z - minZ) / CELL)));
  const pos = (i) => ({ x: ((i % W) + 0.5) * CELL + minX, z: (Math.floor(i / W) + 0.5) * CELL + minZ });
  const memo = new Map();
  const open = (i) => { if (!memo.has(i)) { const p = pos(i); memo.set(i, free(p.x, p.z)); } return memo.get(i); };
  const nearest = (x, z, max) => {
    const x0 = cx(x), z0 = cz(z);
    let best = -1, bd = Infinity;
    const R = Math.ceil(max / CELL);
    for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
      const X = x0 + dx, Z = z0 + dz;
      if (X < 0 || Z < 0 || X >= W || Z >= D || !open(Z * W + X)) continue;
      const p = pos(Z * W + X);
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bd) { bd = d; best = Z * W + X; }
    }
    return best;
  };
  const start = nearest(from.x, from.z, 1);
  const goal = nearest(to.x, to.z, 1.6);
  if (start < 0 || goal < 0) return null;
  const G = pos(goal);
  const h = (i) => { const p = pos(i); return Math.hypot(p.x - G.x, p.z - G.z); };
  const cost = new Map([[start, 0]]);
  const prev = new Map();
  const heap = [[h(start), start]];
  const push = (f, i) => { let k = heap.push([f, i]) - 1; while (k) { const u = (k - 1) >> 1; if (heap[u][0] <= heap[k][0]) break; [heap[u], heap[k]] = [heap[k], heap[u]]; k = u; } };
  const pop = () => {
    const top = heap[0]; const last = heap.pop();
    if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } }
    return top[1];
  };
  const done = new Set();
  while (heap.length) {
    const i = pop();
    if (i === goal) break;
    if (done.has(i)) continue;
    done.add(i);
    const X = i % W, Z = Math.floor(i / W);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const nx = X + dx, nz = Z + dz;
      if (nx < 0 || nz < 0 || nx >= W || nz >= D) continue;
      const n = nz * W + nx;
      if (!open(n) || (dx && dz && (!open(Z * W + nx) || !open(nz * W + X)))) continue; // no cutting corners
      const c = cost.get(i) + Math.hypot(dx, dz) * CELL;
      if (c < (cost.get(n) ?? Infinity)) { cost.set(n, c); prev.set(n, i); push(c + h(n), n); }
    }
  }
  if (goal !== start && !prev.has(goal)) return null;
  const cells = [];
  for (let i = goal; i !== undefined; i = prev.get(i)) cells.unshift(pos(i));
  // Pull the string tight: skip points while the straight line stays free.
  const clear = (a, b) => { const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.1); for (let k = 0; k <= n; k++) if (!free(a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n)) return false; return true; };
  const out = [];
  let a = { x: from.x, z: from.z };
  for (let k = 0; k < cells.length;) {
    let far = k;
    while (far + 1 < cells.length && clear(a, cells[far + 1])) far += 1;
    out.push(cells[far]);
    a = cells[far];
    k = far + 1;
  }
  return out;
}
