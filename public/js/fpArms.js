import * as THREE from 'three';
import { RigPose, twoBone } from './rigPose.js';
import { PoseSkeleton, skinnedMeshes } from './modelBody.js';
import { Pill, Ball } from './geo.js';
import { cloneLook } from './materials.js';

/**
 * Your own arms in first person when you play a character made from a picture: the sleeves,
 * gloves or armour of that very model, cut out of it, holding your glass, cigarette or dart.
 * When the arms can't be cut out cleanly (a cape or robe is part of them), plain arms in the
 * model's own colours take their place.
 */
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** How each thing is held, as the right hand sees it (x mirrored for the left): fingers, palm, how closed. */
const HOLD = {
  glass: { dir: V(-0.55, 0.12, -0.8), palm: V(-0.8, 0, 0.55), curl: 0.62 },
  cig: { dir: V(-0.35, 0.6, -0.7), palm: V(-0.75, 0.1, 0.45), curl: 0.42 },
  dart: { dir: V(-0.25, 0.75, -0.55), palm: V(-0.75, -0.1, -0.5), curl: 0.72 },
  flick: { dir: V(-0.3, 0.7, -0.65), palm: V(-0.8, 0.1, 0.2), curl: 0.5 },
  table: { dir: V(-0.2, 0.15, -1), palm: V(-0.15, -1, -0.15), curl: 0.3 },
};

export class FpArms {
  constructor(body) {
    this.body = body;
    this.root = new THREE.Group();
    this.root.userData.dynamic = true;
    this.arms = {};
    this.generic = body.meta.arms !== 'model';
    const scale = body.pose.scale;
    ['L', 'R'].forEach((s) => {
      const g = new THREE.Group();
      g.visible = false;
      this.root.add(g);
      const arm = { g, pose: new RigPose(body.meta, scale), w: 0, side: s === 'R' ? 1 : -1 };
      if (this.generic) this.buildPlain(arm);
      else {
        const parts = this.cut(s);
        // Nothing left to show: plain arms after all.
        if (!parts.length) { this.generic = true; this.buildPlain(arm); } else {
          arm.skeleton = new PoseSkeleton(arm.pose);
          arm.meshes = skinnedMeshes(parts, arm.skeleton, new THREE.Sphere(V(0, 0, 0), 5));
          arm.meshes.forEach((m) => { m.frustumCulled = false; m.layers.set(2); g.add(m); }); // (layer 2: not in the floor's reflection)
        }
      }
      this.arms[s] = arm;
    });
    this.root.scale.setScalar(scale);
  }

  /** The triangles of one arm. The points and pictures are shared with the character itself. */
  cut(s) {
    const { body } = this;
    const mine = body.pose.part[`arm${s}`];
    const parts = [];
    body.levels[body.lod].forEach((mesh) => {
      const g = mesh.geometry, J = g.attributes.skinIndex, W = g.attributes.skinWeight, idx = g.index;
      const on = new Uint8Array(J.count);
      for (let i = 0; i < J.count; i++) {
        let w = 0;
        for (let k = 0; k < 4; k++) if (mine[J.getComponent(i, k)]) w += W.getComponent(i, k);
        on[i] = w > 0.5 ? 1 : 0;
      }
      const keep = [];
      for (let i = 0; i < idx.count; i += 3) { const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2); if (on[a] && on[b] && on[c]) keep.push(a, b, c); }
      if (keep.length < 90) return;
      const out = new THREE.BufferGeometry();
      Object.entries(g.attributes).forEach(([n, a]) => out.setAttribute(n, a));
      out.setIndex(keep);
      const material = cloneLook(mesh.material);
      material.alphaHash = false; material.opacity = 1;
      material.side = THREE.DoubleSide; // the cut ends are open
      parts.push({ geometry: out, material });
    });
    return parts;
  }

  buildPlain(arm) {
    const M = this.body.meta;
    const Mat = this.body.lite ? THREE.MeshLambertMaterial : THREE.MeshStandardMaterial;
    const sleeve = new Mat({ color: M.armColor }), skin = new Mat({ color: M.handColor });
    const A = arm.pose.S[arm.side > 0 ? 'R' : 'L'];
    const add = (geo, m) => { const o = new THREE.Mesh(geo, m); o.layers.set(2); arm.g.add(o); return o; };
    arm.plain = { upper: add(Pill(0.045, A.a, 6, 14), sleeve), lower: add(Pill(0.038, A.b, 6, 14), sleeve), hand: new THREE.Group() };
    const palm = add(Ball(0.042, 16, 12), skin); palm.scale.set(0.6, 0.95, 1.05); palm.position.z = -0.045;
    arm.plain.hand.add(palm);
    for (let i = 0; i < 4; i++) { const f = add(Pill(0.0105, 0.045, 4, 8), skin); f.position.set(-0.03, (i - 1.5) * 0.021, -0.095); f.rotation.set(Math.PI / 2, 0.9, 0, 'YXZ'); arm.plain.hand.add(f); }
    const thumb = add(Pill(0.012, 0.04, 4, 8), skin); thumb.position.set(-0.025, 0.045, -0.05); thumb.rotation.set(1.2, 0.6, 0); arm.plain.hand.add(thumb);
    arm.plain.hand.scale.x = arm.side;
    arm.plain.hand.traverse((o) => o.layers.set(2));
    arm.g.add(arm.plain.hand);
    arm.mats = [sleeve, skin];
  }

  /** want: { L: { at: world position, how, snap } | null, R: … }. Call after the camera has moved. */
  update(want, camera, dt) {
    const k = this.root.scale.x;
    this.root.position.copy(camera.position);
    this.root.quaternion.copy(camera.quaternion);
    const inv = camera.quaternion.clone().invert();
    Object.entries(this.arms).forEach(([s, arm]) => {
      const w = want[s];
      arm.g.visible = Boolean(w);
      if (!w) { arm.last = null; return; }
      const H = HOLD[w.how];
      const at = w.at.clone().sub(camera.position).applyQuaternion(inv).divideScalar(k);
      const flip = (v) => V(v.x * arm.side, v.y, v.z);
      const shoulder = V(0.2 * arm.side, -0.34, 0.06).divideScalar(k);
      const pole = V(0.5 * arm.side, -0.75, 0.05).divideScalar(k);
      // Moving from one hold to another isn't a jump.
      const e = arm.last ? 1 - Math.exp(-dt * 16) : 1;
      arm.last = arm.last || { dir: flip(H.dir), palm: flip(H.palm), curl: H.curl };
      arm.last.dir.lerp(flip(H.dir), e); arm.last.palm.lerp(flip(H.palm), e);
      arm.last.curl += ((w.curl ?? H.curl) - arm.last.curl) * e;
      if (arm.plain) this.placePlain(arm, shoulder, at, arm.last, pole);
      else arm.pose.freeArm(s, shoulder, at, arm.last.dir, arm.last.palm, arm.last.curl, pole);
    });
  }

  placePlain(arm, S, at, { dir, palm }, pole) {
    const A = arm.pose.S[arm.side > 0 ? 'R' : 'L'];
    const wrist = at.clone().addScaledVector(dir.clone().normalize(), -0.08).addScaledVector(palm.clone().normalize(), -0.035);
    const far = wrist.clone().sub(S);
    const from = far.length() > (A.a + A.b) * 0.97 ? wrist.clone().addScaledVector(far.normalize(), -(A.a + A.b) * 0.97) : S;
    const { elbow, end } = twoBone(from, wrist, A.a, A.b, pole);
    const place = (o, a, b) => { o.position.copy(a).lerp(b, 0.5); o.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()); };
    place(arm.plain.upper, from, elbow); place(arm.plain.lower, elbow, end);
    // The plain hand points along −Z with its palm to −X (mirrored for the left).
    const z = dir.clone().normalize().negate(), x = palm.clone().multiplyScalar(-arm.side).addScaledVector(z, palm.dot(z) * arm.side).normalize();
    arm.plain.hand.position.copy(end);
    arm.plain.hand.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z));
  }

  dispose() {
    this.root.removeFromParent();
    Object.values(this.arms).forEach((arm) => {
      if (arm.skeleton) arm.skeleton.dispose();
      // (The index is ours; the points belong to the character. Its pictures too.)
      (arm.meshes || []).forEach((m) => { m.geometry.setIndex(null); Object.keys(m.geometry.attributes).forEach((n) => m.geometry.deleteAttribute(n)); m.geometry.dispose(); m.material.dispose(); });
      if (arm.plain) { arm.g.traverse((o) => o.geometry && o.geometry.dispose()); arm.mats.forEach((m) => m.dispose()); }
    });
  }
}
