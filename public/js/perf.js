import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Performance helpers.
 *
 *   mergeStatic(root)        – bake every static mesh under `root` into one mesh per material;
 *                              plain surfaces that differ only in colour share one too
 *                              (hundreds of draw calls become a few dozen)
 *   mergeRig(root, joints)   – the same for a character: one mesh per joint and material
 *   Quality                  – picks resolution, shadows and effects for this machine, and steps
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
  && !o.material.transparent && !o.userData.coarse && !o.renderOrder && o.geometry && o.geometry.attributes.position
  && !(o.geometry.morphAttributes && Object.keys(o.geometry.morphAttributes).length);

/** A plain one-colour surface (no pictures, no glow): its colour can be baked into the mesh. */
const plain = (m) => m.type === 'MeshStandardMaterial' && !m.map && !m.normalMap && !m.roughnessMap && !m.emissiveMap && !m.vertexColors
  && !m.emissive.getHex() && !m.userData.keep;
const shine = (m) => Math.round(m.roughness * 5) / 5;
/** What plain surfaces must share to become one mesh: everything but the colour; nearly the same gloss will do. */
const finish = (m) => ['plain', shine(m), Math.round(m.metalness * 5) / 5, m.envMapIntensity, m.side, m.flatShading, m.toneMapped, m.wireframe, m.customProgramCacheKey ? m.customProgramCacheKey() : ''].join('|');

/** One material for many colours: a copy of `m` that takes its colour from the mesh. */
function manyColours(m) {
  const c = m.clone();
  c.color.set('#ffffff');
  c.vertexColors = true;
  c.roughness = shine(m);
  c.onBeforeCompile = m.onBeforeCompile; // clone() leaves these out
  c.customProgramCacheKey = m.customProgramCacheKey;
  return c;
}

function isDynamic(o, stop) {
  for (let a = o; a && a !== stop; a = a.parent) if (a.userData.dynamic) return true;
  return false;
}

/** Merge a list of { mesh, matrix } that share material and flags into one mesh. */
function build(list, material, cast, receive, paint = false) {
  const tints = paint && new Set(list.map(({ mesh }) => mesh.material)).size > 1;
  const geos = list.map(({ mesh, matrix }) => {
    const g = mesh.geometry.clone().applyMatrix4(matrix);
    if (paint) Object.keys(g.attributes).forEach((k) => { if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); }); // no picture: no need for uv
    if (!tints) return g;
    const n = g.attributes.position.count;
    const c = mesh.material.color;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  });
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  if (!merged) return null;
  merged.computeBoundingSphere();
  const m = new THREE.Mesh(merged, tints ? manyColours(material) : material);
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
    const paint = plain(o.material) && Boolean(o.geometry.attributes.normal);
    const key = `${paint ? finish(o.material) : look(o.material)}|${o.castShadow}|${o.receiveShadow}|${paint ? Boolean(o.geometry.index) : signature(o.geometry)}`;
    if (!groups.has(key)) groups.set(key, { paint, material: o.material, cast: o.castShadow, receive: o.receiveShadow, list: [] });
    groups.get(key).list.push({ mesh: o, matrix: new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld) });
  });
  let removed = 0;
  groups.forEach((e) => {
    if (e.list.length < 2) return;
    const m = build(e.list, e.material, e.cast, e.receive, e.paint);
    if (!m) return;
    e.list.forEach(({ mesh }) => { mesh.parent.remove(mesh); });
    root.add(m);
    removed += e.list.length - 1;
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
    const visit = (o, fine) => {
      o.children.forEach((c) => {
        if (isJoint(c) || c.userData.dynamic || !c.visible) return;
        if (mergeable(c) && !c.children.length) {
          const small = fine || Boolean(c.userData.fine); // small parts (fingers…) that phones leave out from a distance
          const key = `${c.material.uuid}|${c.castShadow}|${c.receiveShadow}|${small}|${signature(c.geometry)}`;
          if (!groups.has(key)) groups.set(key, { material: c.material, cast: c.castShadow, receive: c.receiveShadow, fine: small, list: [] });
          groups.get(key).list.push({ mesh: c, matrix: new THREE.Matrix4().multiplyMatrices(inv, c.matrixWorld) });
        }
        visit(c, fine || Boolean(c.userData.fine));
      });
    };
    visit(node, false);
    groups.forEach((e) => {
      if (e.list.length < 2) return;
      const m = build(e.list, e.material, e.cast, e.receive);
      if (!m) return;
      e.list.forEach(({ mesh }) => mesh.parent.remove(mesh));
      if (e.fine) m.userData.fine = true;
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
 * Settings per level.
 *   ratio       resolution (× CSS pixels)          msaa    antialiasing samples
 *   shadows     'soft' (sharp at the contact, softer with distance), 'simple' or none
 *   shadowEvery shadows are redrawn every n-th frame
 *   moon        moonlight through the windows (one more shadow map)
 *   post        ambient occlusion (ao samples) and light in the air (shafts: steps per lamp),
 *               worked out at fxScale × the resolution; bloom: glow around bright lights
 *   mirror      floor reflection, at this fraction of the resolution (0 = off)
 *   noise       procedural surface noise
 *   grade       vignette                            dust    motes floating in the lamp light
 *   envSize     resolution of the reflection map captured from the room (0 = a plain studio one)
 */
export const LEVELS = {
  ultra: { label: 'Ultra', ratio: 2, shadows: 'soft', shadowSize: 4096, shadowEvery: 1, moon: true, post: true, bloom: true, fxScale: 0.75, ao: 20, shafts: 14, mirror: 0.75, noise: 1, msaa: 4, grade: true, dust: 520, envSize: 256 },
  high: { label: 'High', ratio: 1.5, shadows: 'soft', shadowSize: 2048, shadowEvery: 2, moon: true, post: true, bloom: true, fxScale: 0.5, ao: 12, shafts: 8, mirror: 0.5, noise: 1, msaa: 4, grade: true, dust: 320, envSize: 256 },
  medium: { label: 'Medium', ratio: 1.1, shadows: 'simple', shadowSize: 1024, shadowEvery: 3, moon: false, post: true, bloom: true, fxScale: 0.5, ao: 8, shafts: 4, mirror: 0, noise: 1, msaa: 2, grade: true, dust: 160, envSize: 128 },
  low: { label: 'Low', ratio: 0.85, shadows: null, shadowSize: 512, shadowEvery: 4, moon: false, post: false, bloom: false, fxScale: 0.5, ao: 0, shafts: 0, mirror: 0, noise: 0, msaa: 0, grade: false, dust: 0, envSize: 0 },
  potato: { label: 'Potato', ratio: 0.6, shadows: null, shadowSize: 512, shadowEvery: 4, moon: false, post: false, bloom: false, fxScale: 0.5, ao: 0, shafts: 0, mirror: 0, noise: 0, msaa: 0, grade: false, dust: 0, envSize: 0 },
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

/** A first guess from the name of the graphics chip: built-in graphics start lower. */
function guessLevel(renderer) {
  let gpu = '';
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  } catch { /* unknown */ }
  if (/swiftshader|llvmpipe|basic render|software/i.test(gpu)) return 'low';
  if (/intel(?!.*arc)|radeon\(tm\) graphics|radeon graphics|vega \d|mali|adreno|powervr/i.test(gpu)) return 'medium';
  return (navigator.hardwareConcurrency || 4) >= 6 ? 'high' : 'medium';
}

/**
 * Phones and tablets: no real-time shadows, bloom or reflections at any level (lite.js paints
 * shadows instead). `scale` is the render resolution as a share of the screen's own pixels; it
 * moves inside this range by itself to hold the frame rate.
 */
export const MOBILE_LEVELS = Object.fromEntries([
  ['low', 'Low', [0.5, 0.7]], ['medium', 'Medium', [0.6, 0.85]], ['high', 'High', [0.85, 0.85]],
].map(([k, label, scale]) => [k, { ...LEVELS.low, label, scale, ratio: 1, noise: k === 'low' ? 0 : 1 }]));
const MOBILE_START = 'mitropoly.mobileLevel'; // what this phone managed last time

/** Low on phones, Medium on tablets; weak graphics chips and little memory start on Low. */
function guessMobile(tablet) {
  const known = localStorage.getItem(MOBILE_START);
  if (MOBILE_LEVELS[known]) return known;
  return tablet && (navigator.deviceMemory || 4) >= 4 && (navigator.hardwareConcurrency || 4) >= 4 ? 'medium' : 'low';
}

/**
 * Picks a graphics level. Auto (the default) starts from a guess (guessLevel), watches the first 10 seconds and picks a level for
 * this computer, then keeps an eye on it: when frames run slow for a few seconds the render
 * resolution comes down step by step (to 70%), then the level; when there's room it goes back
 * up. Frames over 500 ms are throttling (a covered window), not slowness, and are ignored.
 */
export class Quality {
  /** mobile: null, or { tablet, cap(), saver() } */
  constructor(world, mobile = null) {
    this.world = world;
    this.mobile = mobile;
    this.levels = mobile ? MOBILE_LEVELS : LEVELS;
    const picked = localStorage.getItem(QUALITY_KEY);
    this.mode = picked === 'auto' || this.levels[picked] ? picked : 'auto';
    this.level = this.mode !== 'auto' ? this.mode : mobile ? guessMobile(mobile.tablet) : guessLevel(world.renderer);
    this.maxScale = 1; // phones: the thermal guard and slow spells lower it
    this.checkUntil = 0; // phones: the 5-second speed check at the start
    this.windows = [];
    this.onThermal = null; // () => void: tell the player
    this.samples = [];
    this.slowSince = 0;
    this.fastSince = 0;
    this.frame = 0;
    this.lastChange = performance.now();
    this.ups = 0;
    this.probe = this.mode === 'auto' ? { t0: 0, n: 0, ms: 0 } : null; // the first 10 seconds
    this.scale = mobile ? this.levels[this.level].scale[mobile.tablet ? 1 : 0] : 1; // dynamic resolution (1 = full)
    this.resSlow = 0;
    this.resFast = 0;
    this.onChange = null;    // (level, mode) => void: the settings panel shows what Auto picked
  }

  get Q() { return this.levels[this.level]; }

  /** Frames per second the current level aims for: 60, or 30 on the two lowest levels. */
  target() { return this.level === 'low' || this.level === 'potato' ? 30 : 60; }

  /** Render resolution (× CSS pixels): the level's, times the dynamic (or fixed) scale. */
  ratio() {
    const dpr = window.devicePixelRatio || 1;
    if (!this.mobile) {
      const gfx = this.world.gfx;
      const fixed = gfx && gfx.resolution !== 'auto' ? Number(gfx.resolution) : null;
      return Math.min(dpr, this.Q.ratio) * (fixed || this.scale);
    }
    const [lo, hi] = this.Q.scale;
    const s = this.mobile.saver() ? 0.5 : Math.max(0.5, Math.min(hi, this.maxScale, Math.max(lo, this.scale)));
    return dpr * s;
  }

  setMode(mode) {
    if (mode !== 'auto' && !this.levels[mode]) return;
    this.mode = mode;
    localStorage.setItem(QUALITY_KEY, mode);
    this.samples = [];
    this.slowSince = 0;
    this.fastSince = 0;
    this.probe = null;
    if (mode !== 'auto') this.apply(mode);
    else if (this.level === 'ultra') this.apply('high');
    else if (this.onChange) this.onChange(this.level, this.mode);
  }

  apply(level) {
    this.level = level;
    this.lastChange = performance.now();
    this.samples = [];
    if (this.mobile) this.scale = this.Q.scale[1];
    this.world.applyQuality(this.Q);
    if (this.onChange) this.onChange(this.level, this.mode);
  }

  /** Dynamic resolution: 70-100% on computers; on phones a share of the screen's own pixels. */
  setScale(k) {
    if (this.mobile) {
      this.scale = Math.round(k * 100) / 100;
      this.lastChange = performance.now();
      this.world.applyQuality(this.Q);
      return;
    }
    const v = Math.max(RES_MIN, Math.min(1, Math.round(k * 100) / 100));
    if (v === this.scale) return;
    this.scale = v;
    this.world.resize();
    if (this.onChange) this.onChange(this.level, this.mode);
  }

  /** Called every frame with the frame time (ms). */
  sample(ms) {
    this.frame++;
    if (this.mobile) { this.sampleMobile(ms); return; }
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

  /**
   * Phones: hold the frame rate with the resolution first, the level second; and notice when the
   * phone heats up (frames keep getting slower although nothing changed).
   */
  sampleMobile(ms) {
    if (document.hidden || ms > 1000) { this.samples = []; return; }
    const now = performance.now();
    if (!this.checkUntil) { this.checkUntil = now + 5000; this.checking = []; }
    if (this.checking) {
      this.checking.push(ms);
      if (now < this.checkUntil) return;
      const list = this.checking.sort((a, b) => a - b);
      const typical = list[Math.floor(list.length * 0.6)];
      this.checking = null;
      this.checked = typical;
      if (this.mode === 'auto') {
        // Uncapped for these 5 seconds: 60 fps means there's room for more next time.
        if (typical > 40) { this.scale = this.Q.scale[0]; if (this.level !== 'low') { localStorage.setItem(MOBILE_START, 'low'); this.apply('low'); this.scale = this.Q.scale[0]; } this.world.applyQuality(this.Q); }
        else if (typical < 17.5 && this.level === 'low' && (navigator.deviceMemory || 4) >= 4) localStorage.setItem(MOBILE_START, 'medium');
      }
      return;
    }
    this.samples.push(ms);
    if (this.samples.length < 45) return;
    const avg = this.samples.reduce((a, b) => a + b, 0) / this.samples.length;
    this.samples = [];
    const target = 1000 / (this.mobile.cap() || 60);
    this.thermal(avg, target, now);
    if (now - this.lastChange < 1500) return;
    const [lo, hi] = this.Q.scale;
    const top = Math.min(hi, this.maxScale);
    if (avg > target * 1.15 && this.scale > lo) { this.goodSince = 0; this.setScale(Math.max(lo, this.scale - 0.05)); }
    else if (avg > target * 1.35 && this.mode === 'auto' && this.level !== 'low') { this.goodSince = 0; this.apply(ORDER[ORDER.indexOf(this.level) - 1]); }
    else if (avg < target * 1.04 && this.scale < top - 0.001) {
      this.goodSince = this.goodSince || now;
      if (now - this.goodSince > 9000) { this.goodSince = 0; this.setScale(Math.min(top, this.scale + 0.05)); }
    } else this.goodSince = 0;
  }

  /** Three 10-second stretches in a row, each clearly slower than the phone's best: it's getting hot. */
  thermal(avg, target, now) {
    this.heat = this.heat || { sum: 0, n: 0, t0: now, best: Infinity, rising: 0, last: 0 };
    const H = this.heat;
    H.sum += avg; H.n += 1;
    if (now - H.t0 < (this.heatWindow || 10000)) return;
    const mean = H.sum / H.n;
    H.sum = 0; H.n = 0; H.t0 = now;
    H.rising = mean > Math.max(target * 1.08, H.best * 1.15) && mean >= H.last * 0.97 ? H.rising + 1 : 0;
    H.last = mean;
    H.best = Math.min(H.best, mean);
    if (H.rising < 3) return;
    this.heat = null;
    if (this.level !== 'low') this.apply(ORDER[ORDER.indexOf(this.level) - 1]);
    else { this.maxScale = Math.max(0.5, Math.min(this.maxScale, this.scale) - 0.1); this.setScale(this.maxScale); }
    if (this.onThermal) this.onThermal();
  }

  /** Shadows are redrawn every few frames instead of every frame. */
  shadowFrame() { return this.frame % this.Q.shadowEvery === 0; }
}
