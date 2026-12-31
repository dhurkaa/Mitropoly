/**
 * Turns a rigged model from any 3D service into a character the game can use:
 *
 *   - stands 1.75 m tall on the floor, centred, facing −Z, in one plain skeleton (rig.json);
 *   - three versions: ~20k triangles up close, ~6k in the middle distance and on phones, ~1.5k far away;
 *   - KTX2 textures and meshopt compression, at most 5 MB for the largest file;
 *   - where hands grip, lips are, the name tag goes, how high it sits, how wide it is;
 *   - refused (Refused) when it isn't a two-legged character; Broken when the result is damaged.
 */
import { Document, Logger, NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMeshQuantization, KHRTextureBasisu } from '@gltf-transform/extensions';
import { dedup, prune, quantize, reorder, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { encodeToKTX2 } from 'ktx2-encoder';
import * as THREE from 'three';
import sharp from 'sharp';
import { findSkeleton, HELPER } from './bones.mjs';

/** Not something that can walk and sit like a person: the player should try another picture. */
export class Refused extends Error {}
/** The service made something damaged: worth one more try. */
export class Broken extends Error {}

export const HEIGHT = 1.75;
export const MAX_BYTES = 5 * 1024 * 1024;
/** triangles, texture sizes: colour, roughness/metal, normals */
export const LODS = [
  { file: 'lod0.glb', tris: 20000, tex: [2048, 1024, 1024] },
  { file: 'lod1.glb', tris: 6000, tex: [1024, 512, 512] },
  { file: 'lod2.glb', tris: 1500, tex: [512, 0, 0] },
];
const MAX_EXTRAS = 24;

const V = (a) => new THREE.Vector3(...a);
const pct = (list, p) => { const s = [...list].sort((a, b) => a - b); return s[Math.max(0, Math.min(s.length - 1, Math.round(p * (s.length - 1))))]; };
const round = (v) => Math.round(v * 1e5) / 1e5;
const arr = (v) => [round(v.x), round(v.y), round(v.z)];

export async function makeIO() {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
}

// ---------------- reading ----------------
/** All bones and every triangle in world space, as the service posed it. */
function readModel(doc) {
  const root = doc.getRoot();
  const nodes = root.listNodes();
  const joints = new Set(root.listSkins().flatMap((s) => s.listJoints()));
  if (!joints.size) throw new Broken('no skeleton');
  // Joints and everything between them, parents first.
  const parentOf = new Map();
  nodes.forEach((n) => n.listChildren().forEach((c) => parentOf.set(c, n)));
  const world = new Map();
  const worldOf = (n) => {
    if (!world.has(n)) {
      const m = new THREE.Matrix4().fromArray(n.getMatrix());
      const p = parentOf.get(n);
      world.set(n, p ? worldOf(p).clone().multiply(m) : m);
    }
    return world.get(n);
  };
  const list = [];
  const index = new Map();
  const add = (n) => {
    if (index.has(n)) return index.get(n);
    let p = parentOf.get(n);
    while (p && !joints.has(p)) p = parentOf.get(p);
    const parent = p ? add(p) : -1;
    index.set(n, list.length);
    list.push({ name: n.getName(), parent, pos: new THREE.Vector3().setFromMatrixPosition(worldOf(n)) });
    return list.length - 1;
  };
  joints.forEach(add);

  const parts = [];
  nodes.forEach((n) => {
    const mesh = n.getMesh();
    if (!mesh) return;
    const skin = n.getSkin();
    let mats = null, jointIndex = null;
    if (skin) {
      const js = skin.listJoints();
      const ibm = skin.getInverseBindMatrices();
      jointIndex = js.map((j) => index.get(j));
      mats = js.map((j, k) => { const inv = new THREE.Matrix4(); if (ibm) inv.fromArray(ibm.getElement(k, [])); return worldOf(j).clone().multiply(inv); });
    }
    // Something hung on a bone without a skin of its own (a sword, a hat) moves with that bone.
    let holder = 0;
    if (!skin) { let p = parentOf.get(n); while (p && !joints.has(p)) p = parentOf.get(p); if (p) holder = index.get(p); }
    mesh.listPrimitives().forEach((prim) => {
      if (prim.getMode() !== 4) return;
      const P = prim.getAttribute('POSITION');
      if (!P) return;
      const N = prim.getAttribute('NORMAL'), T = prim.getAttribute('TEXCOORD_0'), C = prim.getAttribute('COLOR_0');
      const J = [prim.getAttribute('JOINTS_0'), prim.getAttribute('JOINTS_1')], W = [prim.getAttribute('WEIGHTS_0'), prim.getAttribute('WEIGHTS_1')];
      const n0 = P.getCount();
      const out = { mat: prim.getMaterial(), pos: new Float32Array(n0 * 3), nor: new Float32Array(n0 * 3), uv: T ? new Float32Array(n0 * 2) : null, col: C ? new Float32Array(n0 * 3) : null, skin: [], idx: null };
      const v = new THREE.Vector3(), nn = new THREE.Vector3(), tmp = new THREE.Vector3(), m3 = new THREE.Matrix3();
      const el = [], je = [], we = [];
      const own = worldOf(n);
      for (let i = 0; i < n0; i++) {
        const weights = new Map();
        P.getElement(i, el); const p = V(el);
        const no = N ? V(N.getElement(i, [])) : new THREE.Vector3(0, 1, 0);
        if (mats && J[0]) {
          v.set(0, 0, 0); nn.set(0, 0, 0);
          let total = 0;
          for (let k = 0; k < 2; k++) {
            if (!J[k] || !W[k]) continue;
            J[k].getElement(i, je); W[k].getElement(i, we);
            for (let q = 0; q < 4; q++) {
              if (!(we[q] > 0)) continue;
              const M = mats[je[q]];
              v.addScaledVector(tmp.copy(p).applyMatrix4(M), we[q]);
              nn.addScaledVector(tmp.copy(no).applyMatrix3(m3.setFromMatrix4(M)).normalize(), we[q]);
              weights.set(jointIndex[je[q]], (weights.get(jointIndex[je[q]]) || 0) + we[q]);
              total += we[q];
            }
          }
          if (total > 0) v.divideScalar(total); else { v.copy(p).applyMatrix4(own); nn.copy(no); weights.set(jointIndex[0], 1); total = 1; }
          weights.forEach((w, k) => weights.set(k, w / total));
        } else {
          v.copy(p).applyMatrix4(own);
          nn.copy(no).applyMatrix3(m3.getNormalMatrix(own));
          weights.set(holder, 1);
        }
        if (![v.x, v.y, v.z].every(Number.isFinite)) throw new Broken('broken vertices');
        nn.normalize();
        v.toArray(out.pos, i * 3); nn.toArray(out.nor, i * 3);
        if (T) { T.getElement(i, el); out.uv[i * 2] = el[0]; out.uv[i * 2 + 1] = el[1]; }
        if (C) { C.getElement(i, el); out.col.set(el.slice(0, 3), i * 3); }
        out.skin.push(weights);
      }
      const I = prim.getIndices();
      out.idx = I ? Uint32Array.from(I.getArray()) : Uint32Array.from({ length: n0 }, (_, i) => i);
      parts.push(out);
    });
  });
  if (!parts.length) throw new Broken('no mesh');
  return { bones: list, parts };
}

// ---------------- the game's skeleton ----------------
function buildRig({ bones, parts }) {
  const S = findSkeleton(bones);
  if (S.missing.length) throw new Refused(`no human skeleton (${S.missing.join(', ')})`);
  const at = (role) => bones[S.map[role]].pos;

  // Upright and facing −Z, whatever way the service turned it: the character's right is where its right side is.
  const right = at('armR').clone().sub(at('armL')).add(at('legR').clone().sub(at('legL')).setY(0)).setY(0);
  if (right.length() < 1e-6) throw new Refused('no left and right');
  const fwd = new THREE.Vector3(0, 1, 0).cross(right.normalize());
  const turn = new THREE.Matrix4().makeRotationY(Math.atan2(fwd.x, -fwd.z));
  let lo = Infinity, hi = -Infinity;
  parts.forEach((p) => { for (let i = 1; i < p.pos.length; i += 3) { if (p.pos[i] < lo) lo = p.pos[i]; if (p.pos[i] > hi) hi = p.pos[i]; } });
  if (!(hi - lo > 1e-6)) throw new Broken('flat model');
  const k = HEIGHT / (hi - lo);
  const c = at('hips').clone().applyMatrix4(turn);
  const fit = new THREE.Matrix4().makeTranslation(-c.x * k, -lo * k, -c.z * k).multiply(new THREE.Matrix4().makeScale(k, k, k)).multiply(turn);
  bones.forEach((b) => b.pos.applyMatrix4(fit));
  parts.forEach((p) => {
    const v = new THREE.Vector3();
    for (let i = 0; i < p.pos.length; i += 3) { v.fromArray(p.pos, i).applyMatrix4(fit).toArray(p.pos, i); v.fromArray(p.nor, i).transformDirection(turn).toArray(p.nor, i); }
  });

  // Does it stand like a person? (An animal's spine lies flat; its "arms" reach the floor.)
  const up = at('head').clone().sub(at('hips'));
  if (up.y < 0.12 * HEIGHT || up.y < Math.hypot(up.x, up.z) * 1.2) throw new Refused('not upright');
  if (Math.min(at('legL').y, at('legR').y) < Math.max(at('footL').y, at('footR').y) + 0.1 * HEIGHT) throw new Refused('no standing legs');
  const len = (a, b) => at(a).distanceTo(at(b));
  [['arm', 'fore'], ['fore', 'hand'], ['leg', 'shin'], ['shin', 'foot']].forEach(([a, b]) => {
    const l = len(`${a}L`, `${b}L`), r = len(`${a}R`, `${b}R`);
    if (Math.min(l, r) < 0.03 * HEIGHT) throw new Broken(`${a} has no length`);
    if (Math.max(l, r) / Math.min(l, r) > 1.6) throw new Broken(`left and right ${a} differ`);
  });

  // Our joints, parents first, all unrotated: `t` is where the joint is in the standing model.
  const joints = [];
  const to = new Map(); // old bone → new joint
  const add = (name, old, parent, extra = {}) => { joints.push({ name, parent, t: bones[old].pos.clone(), ...extra }); to.set(old, joints.length - 1); return joints.length - 1; };
  const hips = add('hips', S.map.hips, -1);
  let last = hips;
  S.spine.forEach((b, i) => { last = add(`spine${i}`, b, last); });
  const chest = last;
  let neck = chest;
  if (S.map.neck !== undefined) neck = add('neck', S.map.neck, chest);
  S.necks.forEach((b) => to.set(b, neck));
  const head = add('head', S.map.head, neck);
  const F = {};
  ['L', 'R'].forEach((s) => {
    let p = chest;
    if (S.map[`clav${s}`] !== undefined) p = add(`clav${s}`, S.map[`clav${s}`], chest);
    p = add(`arm${s}`, S.map[`arm${s}`], p);
    p = add(`fore${s}`, S.map[`fore${s}`], p);
    const hand = add(`hand${s}`, S.map[`hand${s}`], p);
    F[s] = S.fingers[s].map((chain) => { let q = hand; return chain.map((b, i) => { q = add(`f${s}${chain.at(0)}_${i}`, b, q, { thumb: /thumb/.test(S.info[chain[0]].base) }); return q; }); });
    p = add(`leg${s}`, S.map[`leg${s}`], hips);
    p = add(`shin${s}`, S.map[`shin${s}`], p);
    p = add(`foot${s}`, S.map[`foot${s}`], p);
    if (S.map[`toe${s}`] !== undefined) add(`toe${s}`, S.map[`toe${s}`], p);
  });
  ['L', 'R'].forEach((s) => { if (S.map[`eye${s}`] !== undefined) add(`eye${s}`, S.map[`eye${s}`], head); });

  // Bones we don't know: capes, tails, hair and coats swing on their own; everything else joins its parent.
  const used = new Map();
  parts.forEach((p) => p.skin.forEach((w) => w.forEach((x, b) => { if (x > 0.2) used.set(b, (used.get(b) || 0) + 1); })));
  const hands = new Set([joints.findIndex((j) => j.name === 'handL'), joints.findIndex((j) => j.name === 'handR')]);
  const feet = new Set(joints.map((j, i) => (/^(foot|toe)/.test(j.name) ? i : -1)));
  let extras = 0;
  bones.forEach((b, i) => { // (the list is parents first)
    if (to.has(i)) return;
    const parent = b.parent >= 0 ? to.get(b.parent) : hips;
    let onHand = false;
    for (let q = parent; q >= 0; q = joints[q].parent) if (hands.has(q)) onHand = true;
    const above = b.parent < 0 || bones.some((_, m) => m === S.map.hips && (() => { for (let q = bones[m].parent; q >= 0; q = bones[q].parent) if (q === i) return true; return false; })());
    const moves = !above && !onHand && !feet.has(parent) && !HELPER.test(b.name) && (used.get(i) || 0) >= 12 && extras < MAX_EXTRAS && b.pos.distanceTo(joints[parent].t) > 0.02;
    if (moves) { add(`x${extras++}`, i, parent, { swing: true }); } else to.set(i, parent);
  });

  // Skin weights on the new joints.
  parts.forEach((p) => { p.skin = p.skin.map((w) => { const m = new Map(); w.forEach((x, b) => { const j = to.get(b); m.set(j, (m.get(j) || 0) + x); }); return m; }); });
  return { joints, fingers: F };
}

// ---------------- where things attach ----------------
const J = (rig, name) => rig.joints.findIndex((j) => j.name === name);

/** All vertices that belong (by more than `min`) to the joints for which pick(name) is true. */
function vertsOf(rig, parts, pick, min = 0.5) {
  const ids = new Set(rig.joints.map((j, i) => (pick(j.name) ? i : -1)).filter((i) => i >= 0));
  const out = [];
  parts.forEach((p, pi) => p.skin.forEach((w, i) => { let s = 0; w.forEach((x, j) => { if (ids.has(j)) s += x; }); if (s > min) out.push({ p, pi, i, v: new THREE.Vector3().fromArray(p.pos, i * 3), w: s }); }));
  return out;
}

function measure(rig, parts) {
  const at = (n) => rig.joints[J(rig, n)].t;
  const meta = {};
  const handish = (s) => (n) => n === `hand${s}` || n.startsWith(`f${s}`);

  meta.hands = {};
  ['L', 'R'].forEach((s) => {
    const side = s === 'R' ? 1 : -1;
    const wrist = at(`hand${s}`);
    const arm = wrist.clone().sub(at(`fore${s}`)).normalize();
    const verts = vertsOf(rig, parts, handish(s));
    const chains = rig.fingers[s];
    const fingers = chains.filter((c) => !rig.joints[c[0]].thumb);
    // Which way the fingers point, and which way the palm faces.
    let dir = arm.clone();
    if (fingers.length) { const m = new THREE.Vector3(); fingers.forEach((c) => m.add(rig.joints[c[0]].t)); m.divideScalar(fingers.length).sub(wrist); if (m.length() > 0.01) dir = m.normalize(); }
    let palm = null;
    const thumb = chains.find((c) => rig.joints[c[0]].thumb);
    if (thumb && fingers.length) {
      const mid = new THREE.Vector3();
      fingers.forEach((c) => mid.add(rig.joints[c[0]].t)); mid.divideScalar(fingers.length);
      // The knuckles run from the little finger to the index finger: that line points to the thumb's side.
      const far = fingers.map((c) => rig.joints[c[0]].t).sort((a, b) => a.distanceTo(rig.joints[thumb[0]].t) - b.distanceTo(rig.joints[thumb[0]].t));
      const across = far.length > 1 ? far[0].clone().sub(far.at(-1)) : rig.joints[thumb[0]].t.clone().sub(mid);
      palm = side > 0 ? across.clone().cross(dir) : dir.clone().cross(across);
      if (palm.length() < 1e-4) palm = null;
    }
    if (!palm) { palm = new THREE.Vector3(-side * 0.35, -1, 0); palm.addScaledVector(dir, -palm.dot(dir)); if (palm.length() < 0.2) palm.set(-side, 0, 0); }
    palm.addScaledVector(dir, -palm.dot(dir)).normalize();
    // Arms out or hanging, a resting palm faces down or towards the body, never up and away.
    if (palm.dot(new THREE.Vector3(-side * 0.5, -1, 0)) < 0) palm.negate();
    const along = verts.map((q) => q.v.clone().sub(wrist).dot(dir)).filter((x) => x > 0);
    const length = along.length ? pct(along, 0.96) : 0.1;

    // No finger bones: one joint across the knuckles, so the hand can still close around things.
    if (!fingers.length && length > 0.05) {
      const id = rig.joints.length;
      rig.joints.push({ name: `f${s}_grip`, parent: J(rig, `hand${s}`), t: wrist.clone().addScaledVector(dir, length * 0.52) });
      rig.fingers[s] = [[id]];
      const h = J(rig, `hand${s}`);
      parts.forEach((p) => p.skin.forEach((w, i) => {
        const x = w.get(h);
        if (!x) return;
        const u = (new THREE.Vector3().fromArray(p.pos, i * 3).sub(wrist).dot(dir) / length - 0.42) / 0.2;
        const g = Math.min(1, Math.max(0, u)) * x;
        if (g > 0.01) { w.set(id, g); if (x - g > 0.01) w.set(h, x - g); else w.delete(h); }
      }));
      meta.hands.simple = true;
    }
    // Where a glass or a dart sits: inside the curled fingers.
    const grip = wrist.clone().addScaledVector(dir, length * 0.5).addScaledVector(palm, Math.min(0.035, length * 0.18));
    meta.hands[s] = { dir: arr(dir), palm: arr(palm), grip: arr(grip.sub(wrist)), length: round(length) };
  });

  // Head: lips, eyes and the top.
  const H = at('head');
  const headV = vertsOf(rig, parts, (n) => n === 'head' || /^eye/.test(n));
  if (headV.length < 20) throw new Broken('missing head');
  const top = pct(headV.map((q) => q.v.y), 0.995);
  if (top - H.y < 0.04 * HEIGHT) throw new Broken('missing head');
  // Horns, ears and hats don't move the face: measure where the head is wide.
  const wide = pct(headV.filter((q) => Math.abs(q.v.x - H.x) > 0.03 && q.v.y > H.y).map((q) => q.v.y).concat(H.y + 0.1), 0.9);
  const face = Math.min(wide - H.y, 0.3);
  const front = (y) => { const near = headV.filter((q) => Math.abs(q.v.x - H.x) < 0.035 && Math.abs(q.v.y - y) < 0.025).map((q) => q.v.z); return near.length ? pct(near, 0.04) : pct(headV.map((q) => q.v.z), 0.1); };
  const mouthY = H.y + face * 0.16;
  meta.mouth = arr(new THREE.Vector3(H.x, mouthY, front(mouthY) - 0.004).sub(H));
  meta.face = arr(new THREE.Vector3(H.x, H.y + face * 0.5, H.z).sub(H));
  meta.eye = round(H.y + face * 0.55);
  meta.top = round(Math.max(...headV.map((q) => q.v.y)));

  // Sitting: how thick the legs are under the hip; feet; how much room it takes.
  const radius = (a, b, s, p) => {
    const A = at(`${a}${s}`), d = at(`${b}${s}`).clone().sub(A);
    const L = d.length(); d.normalize();
    const r = vertsOf(rig, parts, (n) => n === `${a}${s}`, 0.6).map((q) => { const o = q.v.clone().sub(A); const u = o.dot(d); return u > L * 0.15 && u < L * 0.85 ? o.addScaledVector(d, -u).length() : -1; }).filter((x) => x >= 0);
    return r.length ? pct(r, p) : 0.05;
  };
  meta.thigh = round(Math.min(0.14, Math.max(0.04, (radius('leg', 'shin', 'L', 0.7) + radius('leg', 'shin', 'R', 0.7)) / 2)));
  meta.sole = {};
  ['L', 'R'].forEach((s) => {
    const a = at(`foot${s}`);
    const f = vertsOf(rig, parts, (n) => n === `foot${s}` || n === `toe${s}`, 0.4).map((q) => q.v);
    if (f.length < 6) throw new Broken('missing foot');
    meta.sole[s] = { front: round(pct(f.map((v) => v.z), 0.02) - a.z), back: round(pct(f.map((v) => v.z), 0.98) - a.z), down: round(Math.min(...f.map((v) => v.y)) - a.y) };
  });
  const body = vertsOf(rig, parts, (n) => /^(hips|spine|leg|shin)/.test(n), 0.6).map((q) => Math.hypot(q.v.x, q.v.z));
  meta.radius = round(Math.min(0.42, Math.max(0.24, pct(body, 0.95) + 0.06)));

  // First-person arms: can they be cut off cleanly, or are they part of a cape, a wing or a robe?
  meta.arms = 'model';
  ['L', 'R'].forEach((s) => {
    const own = new Set(rig.joints.map((j, i) => (j.name === `fore${s}` || handish(s)(j.name) ? i : -1)).filter((i) => i >= 0));
    let tris = 0;
    parts.forEach((p) => { for (let i = 0; i < p.idx.length; i += 3) if ([0, 1, 2].every((q) => { let t = 0; p.skin[p.idx[i + q]].forEach((x, j) => { if (own.has(j)) t += x; }); return t > 0.5; })) tris++; });
    const a = at(`fore${s}`), d = at(`hand${s}`).clone().sub(a);
    const L = d.length(); d.normalize();
    const r = vertsOf(rig, parts, (n) => n === `fore${s}`, 0.5).map((q) => { const o = q.v.clone().sub(a); return o.addScaledVector(d, -o.dot(d)).length(); });
    if (tris < 60 || !r.length || pct(r, 0.95) > Math.max(0.13, L * 0.55)) meta.arms = 'generic';
  });
  return meta;
}

// ---------------- is it whole? ----------------
function checkMesh(parts) {
  let volume = 0, agree = 0, against = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
  const O = new THREE.Vector3(0, HEIGHT / 2, 0);
  parts.forEach((p) => {
    for (let i = 0; i < p.idx.length; i += 3) {
      const [x, y, z] = [p.idx[i], p.idx[i + 1], p.idx[i + 2]];
      a.fromArray(p.pos, x * 3).sub(O); b.fromArray(p.pos, y * 3).sub(O); c.fromArray(p.pos, z * 3).sub(O);
      volume += a.dot(n.copy(b).cross(c)) / 6;
      n.copy(b).sub(a).cross(e.copy(c).sub(a));
      const area = n.length();
      e.fromArray(p.nor, x * 3);
      if (n.dot(e) >= 0) agree += area; else against += area;
    }
  });
  if (volume < 0) {
    // The whole model is inside out: turn every face around (and the normals, if they point in as well).
    const flip = agree > against;
    parts.forEach((p) => { for (let i = 0; i < p.idx.length; i += 3) { const t = p.idx[i + 1]; p.idx[i + 1] = p.idx[i + 2]; p.idx[i + 2] = t; } if (flip) for (let i = 0; i < p.nor.length; i++) p.nor[i] = -p.nor[i]; });
    if (!flip) [agree, against] = [against, agree];
  }
  if (against > (agree + against) * 0.3) throw new Broken('inside-out faces');
}

// ---------------- the three versions ----------------
function simplify(idx, pos, nor, uv, target) {
  if (idx.length / 3 <= target) return idx;
  const n = pos.length / 3;
  const attrs = new Float32Array(n * 5);
  for (let i = 0; i < n; i++) { attrs.set(nor.subarray(i * 3, i * 3 + 3), i * 5); if (uv) attrs.set(uv.subarray(i * 2, i * 2 + 2), i * 5 + 3); }
  let out = idx;
  for (const [error, flags] of [[0.02, []], [0.1, []], [0.5, ['Permissive']], [1, ['Permissive', 'Prune']]]) {
    [out] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, attrs, 5, [0.4, 0.4, 0.4, 0.8, 0.8], null, target * 3, error, flags);
    if (out.length / 3 <= target * 1.15) return out;
  }
  if (out.length / 3 > target * 1.6) [out] = MeshoptSimplifier.simplifySloppy(idx, pos, 3, null, target * 3, 1);
  return out;
}

async function rawTexture(buf, size, colour) {
  const img = sharp(buf);
  const m = await img.metadata();
  // Powers of two, so phones can have mipmaps.
  const p2 = (v) => 2 ** Math.round(Math.log2(Math.max(4, Math.min(size, v))));
  let s = img.resize(p2(m.width), p2(m.height), { fit: 'fill' });
  if (colour) s = s.toColourspace('srgb');
  const { data, info } = await s.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
}
/** kind: 'colour' | 'rough' | 'normal' */
async function ktx2(buf, size, kind) {
  const img = await rawTexture(buf, size, kind === 'colour');
  // The encoder prints a page of statistics for every picture.
  const log = console.log;
  console.log = () => {};
  try { return await encodeToKTX2(new Uint8Array(1), {
    imageDecoder: async () => img, generateMipmap: true, isKTX2File: true,
    // Normals fall apart in the small format; colours and roughness don't.
    ...(kind === 'normal' ? { isUASTC: true, needSupercompression: true, isNormalMap: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false }
      : { isUASTC: false, qualityLevel: 190, compressionLevel: 1, isPerceptual: kind === 'colour', isSetKTX2SRGBTransferFunc: kind === 'colour' }),
  }); } finally { console.log = log; }
}

/** Joins everything with the same material into one mesh. */
function joinParts(parts) {
  const by = new Map();
  parts.forEach((p) => { if (!by.has(p.mat)) by.set(p.mat, []); by.get(p.mat).push(p); });
  return [...by].map(([mat, list]) => {
    const n = list.reduce((s, p) => s + p.pos.length / 3, 0);
    const out = { mat, pos: new Float32Array(n * 3), nor: new Float32Array(n * 3), uv: list.some((p) => p.uv) ? new Float32Array(n * 2) : null, col: list.some((p) => p.col) ? new Float32Array(n * 3).fill(1) : null, ji: new Uint8Array(n * 4), jw: new Float32Array(n * 4), idx: [] };
    let at = 0;
    list.forEach((p) => {
      out.pos.set(p.pos, at * 3); out.nor.set(p.nor, at * 3);
      if (p.uv) out.uv.set(p.uv, at * 2);
      if (p.col) out.col.set(p.col, at * 3);
      p.skin.forEach((w, i) => {
        const four = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4);
        const total = four.reduce((s, x) => s + x[1], 0) || 1;
        four.forEach(([j, x], k) => { out.ji[(at + i) * 4 + k] = j; out.jw[(at + i) * 4 + k] = x / total; });
      });
      p.idx.forEach((i) => out.idx.push(at + i));
      at += p.pos.length / 3;
    });
    out.idx = Uint32Array.from(out.idx);
    return out;
  });
}

async function writeLod(io, rig, meshes, share, spec, shrink) {
  const doc = new Document().setLogger(new Logger(Logger.Verbosity.WARN));
  const buffer = doc.createBuffer();
  const scene = doc.createScene();
  const nodes = rig.joints.map((j) => doc.createNode(j.name));
  const ibm = new Float32Array(rig.joints.length * 16);
  rig.joints.forEach((j, i) => {
    const o = j.parent >= 0 ? j.t.clone().sub(rig.joints[j.parent].t) : j.t;
    nodes[i].setTranslation(o.toArray());
    if (j.parent >= 0) nodes[j.parent].addChild(nodes[i]); else scene.addChild(nodes[i]);
    new THREE.Matrix4().makeTranslation(-j.t.x, -j.t.y, -j.t.z).toArray(ibm, i * 16);
  });
  const skin = doc.createSkin('skin').setSkeleton(nodes[0]).setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(ibm).setBuffer(buffer));
  nodes.forEach((n) => skin.addJoint(n));
  const mesh = doc.createMesh('character');
  let tris = 0;
  let basis = false;
  for (let k = 0; k < meshes.length; k++) {
    const m = meshes[k];
    const target = Math.max(60, Math.round(spec.tris * share[k]));
    const idx = simplify(m.idx, m.pos, m.nor, m.uv, target);
    if (!idx.length) continue;
    tris += idx.length / 3;
    const acc = (type, a, norm = false) => doc.createAccessor().setType(type).setArray(a).setNormalized(norm).setBuffer(buffer);
    const prim = doc.createPrimitive().setIndices(acc('SCALAR', Uint32Array.from(idx)))
      .setAttribute('POSITION', acc('VEC3', m.pos)).setAttribute('NORMAL', acc('VEC3', m.nor)).setAttribute('JOINTS_0', acc('VEC4', m.ji)).setAttribute('WEIGHTS_0', acc('VEC4', m.jw));
    if (m.uv) prim.setAttribute('TEXCOORD_0', acc('VEC2', m.uv));
    if (m.col) prim.setAttribute('COLOR_0', acc('VEC3', m.col));
    const from = m.mat;
    const mat = doc.createMaterial(`m${k}`).setDoubleSided(Boolean(from && from.getDoubleSided()));
    prim.setMaterial(mat);
    if (from) {
      mat.setBaseColorFactor(from.getBaseColorFactor()).setMetallicFactor(from.getMetallicFactor()).setRoughnessFactor(from.getRoughnessFactor())
        .setAlphaMode(from.getAlphaMode() === 'BLEND' ? 'MASK' : from.getAlphaMode()).setEmissiveFactor(from.getEmissiveTexture() ? [0, 0, 0] : from.getEmissiveFactor());
      const tex = async (t, size, kind) => {
        if (!t || !t.getImage() || !size) return null;
        const key = `${kind}${size}`;
        t.cache = t.cache || {};
        if (!t.cache[key]) t.cache[key] = await ktx2(t.getImage(), size, kind);
        basis = true;
        return doc.createTexture(`${kind}${k}`).setImage(t.cache[key]).setMimeType('image/ktx2');
      };
      const [c, r, n] = spec.tex.map((s) => (s ? Math.max(256, s >> shrink) : 0));
      mat.setBaseColorTexture(await tex(from.getBaseColorTexture(), c, 'colour'));
      const mr = await tex(from.getMetallicRoughnessTexture(), r, 'rough');
      mat.setMetallicRoughnessTexture(mr);
      if (from.getMetallicRoughnessTexture() && !mr) mat.setMetallicFactor(0).setRoughnessFactor(0.85);
      mat.setNormalTexture(await tex(from.getNormalTexture(), n, 'normal'));
    } else mat.setMetallicFactor(0).setRoughnessFactor(0.85);
    mesh.addPrimitive(prim);
  }
  scene.addChild(doc.createNode('character').setMesh(mesh).setSkin(skin));
  if (basis) doc.createExtension(KHRTextureBasisu).setRequired(true);
  await doc.transform(dedup(), weld(), prune({ keepLeaves: true, keepAttributes: true }), reorder({ encoder: MeshoptEncoder }), quantize({ pattern: /^(NORMAL|WEIGHTS)/ }));
  doc.createExtension(KHRMeshQuantization).setRequired(true);
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  return { buf: Buffer.from(await io.writeBinary(doc)), tris: Math.round(tris) };
}

/** The average colour of some vertices, from the colour texture (for first-person hands). */
async function colourOf(verts) {
  const by = new Map();
  verts.forEach((q) => { if (!by.has(q.p.mat)) by.set(q.p.mat, []); by.get(q.p.mat).push(q); });
  const sum = [0, 0, 0];
  let n = 0;
  for (const [mat, list] of by) {
    const f = mat ? mat.getBaseColorFactor() : [0.6, 0.6, 0.6, 1];
    const t = mat && mat.getBaseColorTexture() && mat.getBaseColorTexture().getImage();
    const img = t ? await sharp(t).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true }) : null;
    list.forEach(({ p, i }) => {
      let c = [255, 255, 255];
      if (img && p.uv) {
        const x = Math.floor((((p.uv[i * 2] % 1) + 1) % 1) * (img.info.width - 1)), y = Math.floor((((p.uv[i * 2 + 1] % 1) + 1) % 1) * (img.info.height - 1));
        const o = (y * img.info.width + x) * 3;
        c = [img.data[o], img.data[o + 1], img.data[o + 2]];
      }
      c.forEach((v, k) => { sum[k] += v * Math.pow(f[k], 1 / 2.2); });
      n++;
    });
  }
  return n ? `#${sum.map((v) => Math.round(Math.min(255, v / n)).toString(16).padStart(2, '0')).join('')}` : '#999999';
}

/**
 * Clean one rigged GLB. Returns { files: { 'lod0.glb': Buffer, … }, meta, mesh } where `mesh` is
 * the full skinned mesh in plain arrays (for check.mjs).
 */
export async function clean(glb, onStep = () => {}) {
  const io = await makeIO();
  let doc;
  try { doc = await io.readBinary(new Uint8Array(glb)); } catch (err) { throw new Broken(`unreadable model (${err.message})`); }
  doc.getRoot().listAnimations().forEach((a) => a.dispose());
  const bounds = getBounds(doc.getRoot().getDefaultScene() || doc.getRoot().listScenes()[0]);
  if (!Number.isFinite(bounds.max[1])) throw new Broken('empty model');
  const model = readModel(doc);
  const rig = buildRig(model);
  checkMesh(model.parts);
  const meta = measure(rig, model.parts);
  meta.armColor = await colourOf(vertsOf(rig, model.parts, (n) => /^fore/.test(n)));
  meta.handColor = await colourOf(vertsOf(rig, model.parts, (n) => /^(hand|f[LR])/.test(n)));
  onStep(0.2);

  const meshes = joinParts(model.parts);
  const total = meshes.reduce((s, m) => s + m.idx.length, 0);
  const share = meshes.map((m) => m.idx.length / total);
  meta.joints = rig.joints.map((j) => ({ n: j.name, p: j.parent, t: arr(j.t), ...(j.swing ? { swing: 1 } : {}), ...(j.thumb ? { thumb: 1 } : {}) }));
  meta.fingers = rig.fingers;
  meta.height = HEIGHT;
  meta.lods = [];
  const files = {};
  for (let i = 0; i < LODS.length; i++) {
    const spec = LODS[i];
    let out;
    // Too heavy: half the texture size, then again.
    for (let shrink = 0; shrink < 3; shrink++) { out = await writeLod(io, rig, meshes, share, spec, shrink); if (out.buf.length <= MAX_BYTES) break; }
    if (out.buf.length > MAX_BYTES) throw new Broken(`too large (${Math.round(out.buf.length / 1024)} KB)`);
    files[spec.file] = out.buf;
    meta.lods.push({ file: spec.file, tris: out.tris, bytes: out.buf.length });
    onStep(0.2 + 0.8 * ((i + 1) / LODS.length));
  }
  return { files, meta, meshes };
}
