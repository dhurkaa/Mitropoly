import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Performance helpers.
 *
 *   mergeStatic(root)        – bake every static mesh under `root` into one mesh per material
 *                              (hundreds of draw calls become a few dozen)
 *   mergeChildren(group)     – the same, one level at a time, for rigs whose joints move
 *                              (each joint keeps its own merged meshes)
 *   Quality                  – picks resolution, shadows and bloom for this machine, and steps
 *                              down by itself when the frame rate drops
 *
 * Mark anything that moves, or is looked up later, with `userData.dynamic = true`.
 */

/** What a material looks like (two separately created but identical materials share a key). */
function look(m) {
  const hex = (c) => (c ? c.getHexString() + (c.r > 1 || c.g > 1 || c.b > 1 ? `${c.r},${c.g},${c.b}` : '') : '');
  const tex = (t) => (t ? t.uuid : '');
  return [m.type, hex(m.color), m.roughness, m.metalness, tex(m.map), hex(m.emissive), m.emissiveIntensity, tex(m.emissiveMap),
    m.envMapIntensity, m.side, m.flatShading, m.vertexColors, m.toneMapped, tex(m.normalMap), tex(m.roughnessMap), m.wireframe,
    m.customProgramCacheKey ? m.customProgramCacheKey() : '', m.userData && m.userData.sss ? 'sss' : ''].join('|');
}
const signature = (g) => `${Object.keys(g.attributes).sort().map((k) => `${k}${g.attributes[k].itemSize}`).join(',')}|${g.index ? 'i' : 'n'}`;
const mergeable = (o) => o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !Array.isArray(o.material)
  && !o.material.transparent && !o.renderOrder && o.geometry && o.geometry.attributes.position
  && !(o.geometry.morphAttributes && Object.keys(o.geometry.morphAttributes).length);

function isDynamic(o, stop) {
  for (let a = o; a && a !== stop; a = a.parent) if (a.userData.dynamic) return true;
  return false;
}

/** Merge a list of { mesh, matrix } that share material and flags into one mesh. */
function build(list, material, cast, receive) {
  const geos = list.map(({ mesh, matrix }) => mesh.geometry.clone().applyMatrix4(matrix));
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  if (!merged) return null;
  merged.computeBoundingSphere();
  const m = new THREE.Mesh(merged, material);
  m.castShadow = cast;
  m.receiveShadow = receive;
  m.userData.merged = list.length;
  return m;
}

/** Merge all static meshes below `root` (in root space). Returns how many meshes were merged away. */
export function mergeStatic(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map();
  root.traverse((o) => {
    if (!mergeable(o) || isDynamic(o, root.parent)) return;
    const key = `${look(o.material)}|${o.castShadow}|${o.receiveShadow}|${signature(o.geometry)}`;
    if (!groups.has(key)) groups.set(key, { material: o.material, cast: o.castShadow, receive: o.receiveShadow, list: [] });
    groups.get(key).list.push({ mesh: o, matrix: new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld) });
  });
  let removed = 0;
  groups.forEach((e) => {
    if (e.list.length < 2) return;
    const m = build(e.list, e.material, e.cast, e.receive);
    if (!m) return;
    e.list.forEach(({ mesh }) => { mesh.parent.remove(mesh); });
    root.add(m);
    removed += e.list.length - 1;
  });
  return removed;
}

/**
 * For moving rigs: in every group, merge its own direct mesh children (in the group's space).
 * Children flagged dynamic (eyelids, pupils, the mouth…) are left alone.
 */
export function mergeChildren(top) {
  const parents = [];
  top.traverse((o) => { if (!o.isMesh) parents.push(o); });
  let removed = 0;
  parents.forEach((p) => {
    const groups = new Map();
    p.children.forEach((c) => {
      if (!mergeable(c) || c.userData.dynamic || c.children.length) return;
      c.updateMatrix();
      const key = `${c.material.uuid}|${c.castShadow}|${c.receiveShadow}|${signature(c.geometry)}`; // per character: same material objects
      if (!groups.has(key)) groups.set(key, { material: c.material, cast: c.castShadow, receive: c.receiveShadow, list: [] });
      groups.get(key).list.push({ mesh: c, matrix: c.matrix.clone() });
    });
    groups.forEach((e) => {
      if (e.list.length < 2) return;
      const m = build(e.list, e.material, e.cast, e.receive);
      if (!m) return;
      e.list.forEach(({ mesh }) => p.remove(mesh));
      p.add(m);
      removed += e.list.length - 1;
    });
  });
  return removed;
}

/** Small things don't need to cast shadows (each caster is drawn again by every shadow lamp). */
export function trimShadowCasters(root, minRadius = 0.07) {
  let n = 0;
  root.traverse((o) => {
    if (!o.isMesh || !o.castShadow || !o.geometry) return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const s = o.getWorldScale(new THREE.Vector3());
    if (o.geometry.boundingSphere.radius * Math.max(s.x, s.y, s.z) < minRadius) { o.castShadow = false; n++; }
  });
  return n;
}

// ---------------- quality ----------------
const QUALITY_KEY = 'mitropoly.quality';
/**
 * Settings per level. shadowEvery: shadows are redrawn every n-th frame. grade: the final vignette /
 * dither pass. dust: how many dust motes float in the lamp light. cones: the soft light cones under
 * the table lamps. envSize: resolution of the reflection map captured from the room itself.
 */
export const LEVELS = {
  ultra: { label: 'Ultra', ratio: 2, shadows: true, shadowSize: 2048, shadowEvery: 1, bloom: true, msaa: 4, grade: true, dust: 520, cones: true, envSize: 256 },
  high: { label: 'High', ratio: 1.5, shadows: true, shadowSize: 2048, shadowEvery: 2, bloom: true, msaa: 4, grade: true, dust: 320, cones: true, envSize: 256 },
  medium: { label: 'Medium', ratio: 1.1, shadows: true, shadowSize: 1024, shadowEvery: 3, bloom: true, msaa: 2, grade: true, dust: 160, cones: true, envSize: 128 },
  low: { label: 'Low', ratio: 0.85, shadows: false, shadowSize: 512, shadowEvery: 4, bloom: false, msaa: 0, grade: false, dust: 0, cones: false, envSize: 128 },
  potato: { label: 'Potato', ratio: 0.6, shadows: false, shadowSize: 512, shadowEvery: 4, bloom: false, msaa: 0, grade: false, dust: 0, cones: false, envSize: 64 },
};
/** Worst to best. 'auto' moves between potato and high; Ultra is only ever picked by hand. */
export const ORDER = ['potato', 'low', 'medium', 'high', 'ultra'];
const AUTO_MAX = ORDER.indexOf('high');
/**
 * A frame this long isn't a slow GPU: the browser is throttling a window that is covered or in the
 * background (Chrome drops to about one frame a second). Those frames say nothing about quality.
 */
export const THROTTLED_MS = 500;

/**
 * Picks a graphics level. In 'auto' it starts at medium (high on strong machines), watches the
 * frame time, steps down after a few slow seconds and back up after a long smooth stretch.
 */
export class Quality {
  constructor(world) {
    this.world = world;
    const saved = localStorage.getItem(QUALITY_KEY);
    this.mode = saved === 'auto' || LEVELS[saved] ? saved : 'auto';
    const strong = (navigator.hardwareConcurrency || 4) >= 8 && window.devicePixelRatio <= 2;
    this.level = this.mode === 'auto' ? (strong ? 'high' : 'medium') : this.mode;
    this.samples = [];
    this.slowSince = 0;
    this.fastSince = 0;
    this.frame = 0;
    this.lastChange = performance.now();
    this.ups = 0;
    this.onChange = null; // (level, mode) => void: the settings panel shows what 'auto' picked
  }

  setMode(mode) {
    if (mode !== 'auto' && !LEVELS[mode]) return;
    this.mode = mode;
    localStorage.setItem(QUALITY_KEY, mode);
    this.samples = [];
    this.slowSince = 0;
    this.fastSince = 0;
    if (mode !== 'auto') this.apply(mode);
    else if (this.onChange) this.onChange(this.level, this.mode);
  }

  apply(level) {
    this.level = level;
    this.lastChange = performance.now();
    this.samples = [];
    this.world.applyQuality(LEVELS[level]);
    if (this.onChange) this.onChange(this.level, this.mode);
  }

  /** Called every frame with the frame time (ms). */
  sample(ms) {
    this.frame++;
    if (this.mode !== 'auto' || document.hidden) return;
    if (ms > THROTTLED_MS) {
      // Throttled (window covered or in the background), not slow: forget this stretch.
      this.samples = [];
      this.slowSince = 0;
      this.fastSince = 0;
      return;
    }
    this.samples.push(ms);
    if (this.samples.length < 60) return;
    const avg = this.samples.reduce((a, b) => a + b, 0) / this.samples.length;
    this.samples = [];
    const now = performance.now();
    if (now - this.lastChange < 4000) return;
    const i = ORDER.indexOf(this.level);
    if (avg > 24 && i > 0) {
      // Below ~40 fps for a while: one step down.
      this.slowSince = this.slowSince || now;
      if (now - this.slowSince > 2500) { this.slowSince = 0; this.apply(ORDER[i - 1]); }
    } else this.slowSince = 0;
    if (avg < 11 && i < AUTO_MAX && this.ups < 2) {
      // Comfortably above 90 fps for a long time: try one step up (at most twice).
      this.fastSince = this.fastSince || now;
      if (now - this.fastSince > 20000) { this.fastSince = 0; this.ups++; this.apply(ORDER[i + 1]); }
    } else this.fastSince = 0;
  }

  /** Shadows are redrawn every few frames instead of every frame. */
  shadowFrame() { return this.frame % LEVELS[this.level].shadowEvery === 0; }
}
