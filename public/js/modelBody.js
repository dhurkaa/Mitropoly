import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RigPose } from './rigPose.js';
import { enhance, matte } from './materials.js';

/**
 * A character made from a picture, worn over the caricature.
 *
 * The caricature stays the animated puppet: it moves its joints as always and RigPose carries the
 * movement over to the model. Until the files are here everybody sees the caricature; then the
 * model fades in while the caricature fades out.
 *
 *   wear(avatar, info, { renderer, lite })   info = { id, v, height, tag } or null for the caricature
 */
const FADE = 0.7; // seconds
const FILES = ['lod0.glb', 'lod1.glb', 'lod2.glb'];
const url = (info, file) => `/api/characters/${encodeURIComponent(info.id)}/${Number(info.v) || 1}/${file}`;

let gltf = null;
let ktx = null;
function loader(renderer) {
  if (!gltf) {
    ktx = new KTX2Loader().setTranscoderPath('/vendor/three/addons/libs/basis/').setWorkerLimit(2);
    ktx.detectSupport(renderer);
    gltf = new GLTFLoader().setKTX2Loader(ktx).setMeshoptDecoder(MeshoptDecoder);
  }
  return gltf;
}

/** Same address, same file, forever: the browser keeps it, and two askers share one download. */
const pending = new Map();
function download(address, type) {
  const key = `${type}|${address}`;
  if (!pending.has(key)) {
    const p = fetch(address).then((r) => { if (!r.ok) throw new Error(`character file: ${r.status}`); return type === 'json' ? r.json() : r.arrayBuffer(); });
    pending.set(key, p);
    p.catch(() => {}).then(() => setTimeout(() => pending.delete(key), 3000));
  }
  return pending.get(key);
}

/** The bones as plain matrices: no bone objects to walk through every frame. */
export class PoseSkeleton extends THREE.Skeleton {
  constructor(pose) {
    super(pose.t.map(() => ({ matrixWorld: new THREE.Matrix4() })), pose.t.map(() => new THREE.Matrix4()));
    this.pose = pose;
    this.boneMatrices = pose.matrices;
    this.seen = -1;
  }
  update() {
    if (this.seen === this.pose.version) return;
    this.seen = this.pose.version;
    if (this.boneTexture) {
      if (this.boneMatrices !== this.pose.matrices) this.boneMatrices.set(this.pose.matrices);
      this.boneTexture.needsUpdate = true;
    }
  }
  computeBoneTexture() {
    super.computeBoneTexture(); // (moves the matrices into a larger array)
    this.boneMatrices.set(this.pose.matrices);
    return this;
  }
}

/** Skinned meshes of one downloaded file, moved by `skeleton`. */
export function skinnedMeshes(geoMats, skeleton, sphere) {
  return geoMats.map(({ geometry, material }) => {
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.bindMode = THREE.DetachedBindMode;
    mesh.bind(skeleton, new THREE.Matrix4());
    mesh.boundingSphere = sphere;
    mesh.boundingBox = new THREE.Box3();
    mesh.raycast = () => {};
    mesh.userData.dynamic = true;
    return mesh;
  });
}

const SEGMENTS = [['hips', 'head', 0.15], ['armL', 'foreL', 0.06], ['foreL', 'handL', 0.055], ['armR', 'foreR', 0.06], ['foreR', 'handR', 0.055], ['legL', 'shinL', 0.09], ['legR', 'shinR', 0.09], ['shinL', 'footL', 0.07], ['shinR', 'footR', 0.07]];

export class ModelBody {
  constructor(avatar, info, meta, { renderer = null, lite = false, least = 0, compile = null } = {}) {
    this.least = lite ? 1 : least; // the most detailed level allowed (Low graphics: 1; may change)
    this.asked = 0;
    this.av = avatar;
    this.info = info;
    this.meta = meta;
    this.renderer = renderer;
    this.compile = compile;
    this.lite = lite;
    this.pose = new RigPose(meta, info.height || 1);
    this.skeleton = new PoseSkeleton(this.pose);
    this.root = new THREE.Group();
    this.root.name = 'model';
    this.root.userData.dynamic = true;
    this.root.scale.setScalar(this.pose.scale);
    this.levels = [null, null, null]; // meshes per level of detail
    this.loading = [null, null, null];
    this.lod = -1;
    this.want = 0;
    this.sphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.6);
    this.fade = 0;
    this.time = 0;
    this.lastPos = null;
    this.box = new THREE.Box3();
    this.proxy = new THREE.Object3D(); // what a ray hits: a few capsules, not 20,000 triangles
    this.proxy.raycast = (rc, hits) => this.raycast(rc, hits);
    this.root.add(this.proxy);
  }

  /** 0 close, 1 a few metres away (and the closest on phones and Low), 2 far. */
  setLod(lod) {
    this.asked = lod;
    const want = Math.max(this.least, Math.min(2, lod));
    if (want === this.want && this.lod >= 0) return;
    this.want = want;
    this.pick(); // (it may be here already)
    this.load(want).catch(() => {});
  }

  setLeast(n) { this.least = this.lite ? 1 : n; this.setLod(this.asked); }

  load(i) {
    if (!this.loading[i]) {
      this.loading[i] = (async () => {
        const buf = await download(url(this.info, FILES[i]), 'bin');
        if (this.gone) return;
        const res = await loader(this.renderer).parseAsync(buf.slice(0), '');
        const parts = [];
        res.scene.traverse((o) => { if (o.isMesh) parts.push({ geometry: o.geometry, material: this.look(o.material) }); });
        if (this.gone) { this.free(parts); return; }
        const meshes = skinnedMeshes(parts, this.skeleton, this.sphere);
        meshes.forEach((m) => { m.boundingBox = this.box; m.castShadow = i === 0 && !this.lite; m.receiveShadow = !this.lite; m.layers.mask = 1; });
        // Shaders are built in the background, so nobody's picture stops when a character arrives.
        if (this.compile) { const g = new THREE.Group(); g.add(...meshes); this.dither(meshes, this.fade < 1); try { await this.compile(g); } catch { /* they are built on first sight instead */ } }
        if (this.gone) { this.free(parts); return; }
        this.levels[i] = meshes;
        this.pick();
      })();
      this.loading[i].catch(() => { this.loading[i] = null; }); // try again next time it's wanted
    }
    return this.loading[i];
  }

  look(m) {
    m.envMapIntensity = 0.9;
    if (this.lite) matte(m); else enhance(m, { rim: 0.45 });
    return m;
  }

  /** Show the wanted level, or the nearest one that is here. */
  pick() {
    const order = [this.want, this.want + 1, this.want - 1, this.want + 2, this.want - 2];
    const i = order.find((k) => this.levels[k]);
    if (i === undefined || i === this.lod) return;
    if (this.lod >= 0) this.levels[this.lod].forEach((m) => m.removeFromParent());
    this.dither(this.levels[i], this.fade < 1);
    this.root.add(...this.levels[i]);
    this.lod = i;
    if (!this.root.parent) this.av.group.add(this.root);
    if (this.onLod) this.onLod(i);
  }

  dither(meshes, on) { meshes.forEach(({ material: m }) => { if (m.alphaHash !== on) { m.alphaHash = on; m.needsUpdate = true; } m.opacity = on ? this.fade : 1; }); }

  /** Something to look at yet? */
  get ready() { return this.lod >= 0; }

  update(dt) {
    const av = this.av;
    this.time += dt;
    // Speed in the character's own directions, for capes and tails.
    const g = av.group;
    let velocity = null;
    let turn = 0;
    if (this.lastPos && dt > 0) {
      velocity = g.position.clone().sub(this.lastPos).divideScalar(dt).clampLength(0, 8).applyAxisAngle(new THREE.Vector3(0, 1, 0), -g.rotation.y);
      const d = g.rotation.y - this.lastYaw;
      turn = Math.atan2(Math.sin(d), Math.cos(d)) / dt;
    }
    this.lastPos = (this.lastPos || new THREE.Vector3()).copy(g.position);
    this.lastYaw = g.rotation.y;
    const p = this.pose;
    p.hide.neck = !av.j.neck.visible;
    p.hide.armL = !av.j.shL.visible;
    p.hide.armR = !av.j.shR.visible;
    p.update(av, dt, { velocity, turn });
    this.box.setFromPoints(p.p).expandByScalar(0.13);
    if (this.ready && this.fade < 1) this.crossFade(dt);
  }

  crossFade(dt) {
    const av = this.av;
    this.fade = Math.min(1, this.fade + dt / FADE);
    const done = this.fade >= 1;
    this.levels.forEach((l) => l && this.dither(l, !done));
    if (av.body) {
      // Phones: the caricature is one shared mesh; it steps aside halfway through.
      if (this.fade > 0.5) av.showCaricature(false);
      return;
    }
    if (done) { av.showCaricature(false); return; }
    Object.values(av.mats).forEach((m) => { if (!m.alphaHash) { m.alphaHash = true; m.needsUpdate = true; } m.opacity = 1 - this.fade; });
  }

  raycast(rc, hits) {
    const p = this.pose;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), on = new THREE.Vector3();
    for (const [from, to, r] of SEGMENTS) {
      a.copy(p.p[p.id[from]]); b.copy(p.p[p.id[to]]);
      if (to === 'head') b.y += 0.12;
      this.root.localToWorld(a); this.root.localToWorld(b);
      const R = r * p.scale;
      if (rc.ray.distanceSqToSegment(a, b, on) > R * R) continue;
      const distance = rc.ray.origin.distanceTo(on);
      if (distance < rc.near || distance > rc.far) continue;
      hits.push({ distance, point: on.clone(), object: this.proxy });
      return;
    }
  }

  world(v) { this.av.group.updateWorldMatrix(true, false); this.root.updateMatrix(); return v.applyMatrix4(this.root.matrix).applyMatrix4(this.av.group.matrixWorld); }
  handWorld(side, out) { return this.world(this.pose.grip(side, out)); }
  headWorld(out) { return this.world(this.pose.faceAt(out)); }
  mouthWorld(out) { return this.world(this.pose.lips(out)); }
  footWorld(side, out) { return this.world(out.copy(this.pose.p[this.pose.id[`foot${side}`]])); }
  get eyeHeight() { return Math.min(2.05, Math.max(0.9, this.meta.eye * this.pose.scale)); }
  get tagHeight() { return this.meta.top * this.pose.scale + 0.3 + (this.info.tag || 0); }

  /** Height and name tag can change without loading anything again. */
  setInfo(info) {
    this.info = info;
    this.pose.scale = info.height || 1;
    this.root.scale.setScalar(this.pose.scale);
  }

  free(parts) {
    parts.forEach(({ geometry, material }) => {
      geometry.dispose();
      ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'].forEach((k) => { if (material[k]) material[k].dispose(); });
      material.dispose();
    });
  }

  dispose() {
    this.gone = true;
    this.root.removeFromParent();
    this.levels.forEach((l) => l && this.free(l));
    this.levels = [null, null, null];
    this.skeleton.dispose();
  }
}

/** Dress an avatar in a generated character (or, with null, in its own caricature again). */
export function wear(avatar, info, opts = {}) {
  const now = avatar.wearing || null;
  const same = info && now && now.id === info.id && now.v === info.v;
  if (same) {
    if (avatar.model && opts.least !== undefined) avatar.model.setLeast(opts.least);
    if (now.height !== info.height || now.tag !== info.tag) {
      avatar.wearing = { ...info };
      if (avatar.model) { avatar.model.setInfo(avatar.wearing); avatar.placeTag(); }
    }
    return avatar.wearJob || Promise.resolve(avatar.model);
  }
  if (!info && !now) return Promise.resolve(null);
  if (avatar.model) { avatar.model.dispose(); avatar.model = null; avatar.showCaricature(true, true); avatar.placeTag(); avatar.refreshTag(); }
  avatar.wearing = info ? { ...info } : null;
  avatar.wearJob = null;
  if (!info) return Promise.resolve(null);
  const mine = avatar.wearing;
  avatar.wearJob = (async () => {
    const meta = await download(url(mine, 'meta.json'), 'json');
    if (avatar.wearing !== mine && !(avatar.wearing && avatar.wearing.id === mine.id && avatar.wearing.v === mine.v)) return null;
    if (avatar.disposed) return null;
    const body = new ModelBody(avatar, avatar.wearing, meta, opts);
    body.asked = avatar.lod || 0;
    body.want = Math.max(body.least, body.asked);
    try { await body.load(body.want); } catch (err) { body.dispose(); throw err; }
    if (avatar.disposed || body.gone || avatar.wearing === null || avatar.wearing.id !== mine.id || avatar.wearing.v !== mine.v) { body.dispose(); return null; }
    body.setInfo(avatar.wearing);
    avatar.model = body;
    if (opts.instant) body.fade = 0.999;
    body.pose.update(avatar, 0.001);
    avatar.placeTag();
    avatar.refreshTag();
    return body;
  })();
  avatar.wearJob.catch((err) => { console.warn('[character]', err.message); if (avatar.wearing && avatar.wearing.id === mine.id) avatar.wearing = null; });
  return avatar.wearJob;
}
