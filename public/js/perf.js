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

/**
 * For a rig: every animated joint (`keep`) gets ONE mesh per material for everything that hangs
 * off it and doesn't move by itself (plain groups included, other joints and `dynamic` parts
 * excluded). A character goes from ~50 draw calls to about half that, and moves exactly the same.
 */
export function mergeRig(root, keep) {
  root.updateMatrixWorld(true);
  const isJoint = (o) => o === root || keep.has(o);
  const nodes = [root, ...keep].filter(Boolean);
  let removed = 0;
  nodes.forEach((node) => {
    const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
    const groups = new Map();
    const visit = (o) => {
      o.children.forEach((c) => {
        if (isJoint(c) || c.userData.dynamic || !c.visible) return;
        if (mergeable(c) && !c.children.length) {
          const key = `${c.material.uuid}|${c.castShadow}|${c.receiveShadow}|${signature(c.geometry)}`;
          if (!groups.has(key)) groups.set(key, { material: c.material, cast: c.castShadow, receive: c.receiveShadow, list: [] });
          groups.get(key).list.push({ mesh: c, matrix: new THREE.Matrix4().multiplyMatrices(inv, c.matrixWorld) });
        }
        visit(c);
      });
    };
    visit(node);
    groups.forEach((e) => {
      if (e.list.length < 2) return;
      const m = build(e.list, e.material, e.cast, e.receive);
      if (!m) return;
      e.list.forEach(({ mesh }) => mesh.parent.remove(mesh));
      node.add(m);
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

/** One graphics switch per feature, on top of the level (Settings → Graphics). */
const GFX_KEY = 'mitropoly.gfx';
export const GFX_DEFAULTS = { shadows: true, bloom: true, reflections: true, smoke: true, characters: 'high', resolution: 'auto', fps: false };
export function loadGfx() {
  try { return { ...GFX_DEFAULTS, ...JSON.parse(localStorage.getItem(GFX_KEY) || '{}') }; } catch { return { ...GFX_DEFAULTS }; }
}
export const saveGfx = (g) => localStorage.setItem(GFX_KEY, JSON.stringify(g));

/** How many seconds Auto watches before it picks a level, and what it picks for an average fps. */
export const AUTO_PROBE_MS = 10000;
export function levelForFps(fps) { return fps >= 55 ? 'high' : fps >= 40 ? 'medium' : fps >= 25 ? 'low' : 'potato'; }
/** Dynamic resolution: render-scale steps and the bottom of the range. */
export const RES_MIN = 0.7;
const RES_STEP_DOWN = 0.1;
const RES_STEP_UP = 0.05;

/**
 * Picks a graphics level. Auto (the default) watches the first 10 seconds and picks a level for
 * this computer, then keeps an eye on it: when frames run slow for a few seconds the render
 * resolution comes down step by step (to 70%), then the level; when there's room it goes back
 * up. Frames over 500 ms are throttling (a covered window), not slowness, and are ignored.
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
    this.probe = this.mode === 'auto' ? { t0: 0, n: 0, ms: 0 } : null; // the first 10 seconds
    this.scale = 1;          // dynamic resolution (1 = full)
    this.resSlow = 0;
    this.resFast = 0;
    this.onChange = null;    // (level, mode) => void: the settings panel shows what Auto picked
  }

  /** Frames per second the current level aims for: 60, or 30 on the two lowest levels. */
  target() { return this.level === 'low' || this.level === 'potato' ? 30 : 60; }

  setMode(mode) {
    if (mode !== 'auto' && !LEVELS[mode]) return;
    this.mode = mode;
    localStorage.setItem(QUALITY_KEY, mode);
    this.samples = [];
    this.slowSince = 0;
    this.fastSince = 0;
    this.probe = null;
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

  setScale(k) {
    const v = Math.max(RES_MIN, Math.min(1, Math.round(k * 100) / 100));
    if (v === this.scale) return;
    this.scale = v;
    this.world.resize();
    if (this.onChange) this.onChange(this.level, this.mode);
  }

  /** Called every frame with the frame time (ms). */
  sample(ms) {
    this.frame++;
    if (document.hidden) return;
    if (ms > THROTTLED_MS) {
      // Throttled (window covered or in the background), not slow: forget this stretch.
      this.samples = [];
      this.slowSince = 0;
      this.fastSince = 0;
      this.resSlow = 0;
      this.resFast = 0;
      return;
    }
    const now = performance.now();
    if (this.probe && this.mode === 'auto') {
      // Auto's first 10 seconds (after a second to settle): average the frame rate, pick a level.
      const p = this.probe;
      if (!p.t0) p.t0 = now + 1000;
      else if (now > p.t0) { p.n += 1; p.ms += ms; }
      if (now - p.t0 >= AUTO_PROBE_MS && p.n > 20) {
        const fps = 1000 / (p.ms / p.n);
        this.probe = null;
        const pick = levelForFps(fps);
        this.lastPick = { fps: Math.round(fps), level: pick };
        if (pick !== this.level) this.apply(pick);
      }
    }
    this.samples.push(ms);
    if (this.samples.length < 30) return;
    const avg = this.samples.reduce((a, b) => a + b, 0) / this.samples.length;
    this.samples = [];
    // Dynamic resolution: a few slow seconds take 10% off the render size, room to spare adds 5%.
    const budget = 1000 / this.target();
    const dyn = this.world.gfx ? this.world.gfx.resolution === 'auto' : true;
    if (dyn) {
      if (avg > budget * 1.12) { this.resFast = 0; this.resSlow = this.resSlow || now; if (now - this.resSlow > 2500 && this.scale > RES_MIN) { this.resSlow = now; this.setScale(this.scale - RES_STEP_DOWN); } }
      else if (avg < budget * 0.75) { this.resSlow = 0; this.resFast = this.resFast || now; if (now - this.resFast > 5000 && this.scale < 1) { this.resFast = now; this.setScale(this.scale + RES_STEP_UP); } }
      else { this.resSlow = 0; this.resFast = 0; }
    }
    if (this.mode !== 'auto' || this.probe || now - this.lastChange < 4000) return;
    const i = ORDER.indexOf(this.level);
    // A level down only once the resolution can't help any more.
    if (avg > budget * 1.4 && i > 0 && (!dyn || this.scale <= RES_MIN)) {
      this.slowSince = this.slowSince || now;
      if (now - this.slowSince > 2500) { this.slowSince = 0; this.apply(ORDER[i - 1]); }
    } else this.slowSince = 0;
    if (avg < 11 && this.scale >= 1 && i < AUTO_MAX && this.ups < 2) {
      // Comfortably above 90 fps for a long time: try one step up (at most twice).
      this.fastSince = this.fastSince || now;
      if (now - this.fastSince > 20000) { this.fastSince = 0; this.ups++; this.apply(ORDER[i + 1]); }
    } else this.fastSince = 0;
  }

  /** Shadows are redrawn every few frames instead of every frame. */
  shadowFrame() { return this.frame % LEVELS[this.level].shadowEvery === 0; }
}
