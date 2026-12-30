import * as THREE from 'three';
import { ROOM } from './room.js';

/**
 * Phone graphics: the same room, drawn much more cheaply.
 *
 *   liteMaterials(root)  – matte lighting instead of the full PBR model
 *   liteLights(room)     – only the lights that matter; the rest is painted on (bakeRoom)
 *   bakeRoom(…)          – shadows under the furniture, light pools and dark corners, painted once
 *   OneBody              – a character's whole body in one draw call
 *   Blobs                – soft round shadows under characters and pieces
 *   tuneAvatars(…)       – full detail within 4 m, simpler further away, few hoods simulated
 */

/**
 * Turns a PBR material into a matte one *in place*, so everything that holds on to it (themes,
 * the chalkboard, highlights) keeps working. Shiny metal keeps the full model.
 */
export function liteMaterials(root) {
  root.traverse((o) => {
    [].concat(o.material || []).forEach((m) => {
      if (!m.isMeshStandardMaterial || m.metalness > 0.45 || m.userData.lite) return;
      m.userData.lite = true;
      m.isMeshStandardMaterial = false;
      m.isMeshLambertMaterial = true;
      m.type = 'MeshLambertMaterial';
      Object.assign(m, { specularMap: null, envMap: null, combine: THREE.MultiplyOperation, reflectivity: 1, refractionRatio: 0.98 });
      m.normalMap = m.roughnessMap = m.metalnessMap = m.bumpMap = null;
      m.needsUpdate = true;
    });
  });
}

/** Keep the table lamps, the overhead light and the fire; the small ones are painted on. */
export function liteLights(scene, keep) {
  scene.traverse((o) => {
    if (!o.isLight || o.isHemisphereLight) return;
    o.castShadow = false;
    if (!keep.includes(o) && !o.userData.keep) o.visible = false;
  });
}

function painted(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Baked light: one transparent picture on the floor for shadows, one for the light pools, and dark wall edges. */
export function bakeRoom(scene, { colliders, seats, pools }) {
  const { halfX: HX, halfZ: HZ, height: H } = ROOM;
  const px = (x, W) => ((x + HX) / (HX * 2)) * W;
  const pz = (z, D) => ((z + HZ) / (HZ * 2)) * D;
  const group = new THREE.Group();
  group.name = 'baked';
  const layer = (map, y, blending) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(HX * 2, HZ * 2), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    m.renderOrder = 1;
    group.add(m);
  };
  const shadows = painted(1024, 752, (g, W, D) => {
    const k = W / (HX * 2);
    g.shadowColor = 'rgba(0,0,0,1)';
    // Draw each shape far off the canvas and keep only its blurred shadow: soft edges for free.
    const soft = (blur, alpha, shape) => { g.save(); g.shadowBlur = blur * k; g.shadowOffsetX = W * 2; g.globalAlpha = alpha; g.fillStyle = '#000'; g.translate(-W * 2, 0); shape(); g.restore(); };
    colliders.forEach((c) => {
      const grow = 0.05;
      const rect = () => g.fillRect(px(c.minX - grow, W), pz(c.minZ - grow, D), (c.maxX - c.minX + grow * 2) * k, (c.maxZ - c.minZ + grow * 2) * k);
      soft(0.9, 0.38, rect);
      soft(0.25, 0.3, rect);
    });
    seats.forEach((s) => soft(0.3, 0.42, () => { g.beginPath(); g.arc(px(s.x, W), pz(s.z, D), 0.27 * k, 0, 7); g.fill(); }));
    // Darker toward the walls.
    [[0, 0, 0, D * 0.12], [0, D, 0, D * 0.88], [0, 0, W * 0.09, 0], [W, 0, W * 0.91, 0]].forEach(([x0, y0, x1, y1]) => {
      const f = g.createLinearGradient(x0, y0, x1, y1);
      f.addColorStop(0, 'rgba(0,0,0,.42)'); f.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = f; g.fillRect(0, 0, W, D);
    });
  });
  layer(shadows, 0.012, THREE.NormalBlending);
  const light = painted(512, 376, (g, W, D) => {
    const k = W / (HX * 2);
    g.fillStyle = '#000'; g.fillRect(0, 0, W, D);
    g.globalCompositeOperation = 'lighter';
    pools.forEach(({ x, z, r, color, a }) => {
      const f = g.createRadialGradient(px(x, W), pz(z, D), 0, px(x, W), pz(z, D), r * k);
      const c = new THREE.Color(color);
      const rgba = (al) => `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${al})`;
      f.addColorStop(0, rgba(a)); f.addColorStop(0.5, rgba(a * 0.4)); f.addColorStop(1, rgba(0));
      g.fillStyle = f; g.fillRect(0, 0, W, D);
    });
  });
  layer(light, 0.014, THREE.AdditiveBlending);
  // Walls: darker at the skirting and under the ceiling.
  const edge = painted(4, 128, (g, w, h) => {
    const f = g.createLinearGradient(0, 0, 0, h);
    f.addColorStop(0, 'rgba(0,0,0,.45)'); f.addColorStop(0.22, 'rgba(0,0,0,0)'); f.addColorStop(0.8, 'rgba(0,0,0,0)'); f.addColorStop(1, 'rgba(0,0,0,.4)');
    g.fillStyle = f; g.fillRect(0, 0, w, h);
  });
  const mat = new THREE.MeshBasicMaterial({ map: edge, transparent: true, depthWrite: false });
  [[0, -HZ + 0.015, 0, HX], [0, HZ - 0.015, Math.PI, HX], [-HX + 0.015, 0, Math.PI / 2, HZ], [HX - 0.015, 0, -Math.PI / 2, HZ]].forEach(([x, z, ry, half]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, H), mat);
    m.position.set(x, H / 2, z);
    m.rotation.y = ry;
    m.renderOrder = 1;
    group.add(m);
  });
  scene.add(group);
  return group;
}

/** Soft round shadows, all drawn in one go. */
export class Blobs {
  constructor(scene, max = 48) {
    const map = painted(64, 64, (g) => {
      const f = g.createRadialGradient(32, 32, 2, 32, 32, 32);
      f.addColorStop(0, 'rgba(0,0,0,.62)'); f.addColorStop(0.55, 'rgba(0,0,0,.3)'); f.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = f; g.fillRect(0, 0, 64, 64);
    });
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }), max);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.count = 0;
    this.max = max;
    this.m = new THREE.Matrix4();
    scene.add(this.mesh);
  }

  begin() { this.n = 0; }
  add(x, y, z, size) {
    if (this.n >= this.max) return;
    this.m.makeScale(size, 1, size).setPosition(x, y, z);
    this.mesh.setMatrixAt(this.n++, this.m);
  }
  end() { this.mesh.count = this.n; this.mesh.instanceMatrix.needsUpdate = true; }
}

const HIDDEN = 31; // a layer no camera looks at
const bodyMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });

/** Every part of the body is a "bone"; a part that is hidden (or in a hidden group) shrinks to nothing. */
class PartSkeleton extends THREE.Skeleton {
  constructor(parts, top) { super(parts, parts.map(() => new THREE.Matrix4())); this.top = top; }
  update() {
    const m = this.boneMatrices;
    this.bones.forEach((o, i) => {
      let on = true;
      for (let p = o; on && p && p !== this.top; p = p.parent) on = p.visible;
      if (on) o.matrixWorld.toArray(m, i * 16); else m.fill(0, i * 16, i * 16 + 16);
    });
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}

/**
 * Draws a character with one call instead of about fifty: all plain-coloured parts become one mesh
 * that follows the original parts, which stay in place (invisible) and keep being animated.
 * Textured, shiny and see-through parts are drawn as before.
 */
export class OneBody {
  constructor(avatar) {
    this.av = avatar;
    const parts = [];
    avatar.rig.traverse((o) => {
      const m = o.material;
      if (!o.isMesh || o === avatar.print || Array.isArray(m) || !m.isMeshLambertMaterial || m.map || m.transparent || !o.geometry.attributes.normal) return;
      if (m.emissive && m.emissive.getHex()) return;
      parts.push(o);
    });
    parts.forEach((o) => o.layers.set(HIDDEN));
    this.skeleton = new PartSkeleton(parts, avatar.group);
    this.meshes = [true, false].map((near) => {
      const mesh = new THREE.SkinnedMesh(this.merge(parts, near), bodyMaterial);
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.5);
      mesh.bind(this.skeleton, new THREE.Matrix4());
      mesh.name = 'body';
      avatar.group.add(mesh);
      return mesh;
    });
    this.show(avatar.detailed !== false);
  }

  merge(parts, near) {
    const list = parts.map((o, i) => ({ o, i })).filter(({ o }) => !(near ? o.userData.coarse : o.userData.fine));
    const count = list.reduce((n, { o }) => n + o.geometry.attributes.position.count, 0);
    const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 3);
    const skin = new Uint16Array(count * 4), weight = new Float32Array(count * 4);
    const index = [];
    let at = 0;
    list.forEach(({ o, i }) => {
      const g = o.geometry, n = g.attributes.position.count, c = o.material.color, vc = o.material.vertexColors && g.attributes.color;
      for (let k = 0; k < n; k++) {
        const v = at + k;
        pos.set([g.attributes.position.getX(k), g.attributes.position.getY(k), g.attributes.position.getZ(k)], v * 3);
        nor.set([g.attributes.normal.getX(k), g.attributes.normal.getY(k), g.attributes.normal.getZ(k)], v * 3);
        col.set(vc ? [c.r * vc.getX(k), c.g * vc.getY(k), c.b * vc.getZ(k)] : [c.r, c.g, c.b], v * 3);
        skin[v * 4] = i; weight[v * 4] = 1;
      }
      if (g.index) for (let k = 0; k < g.index.count; k++) index.push(at + g.index.getX(k)); else for (let k = 0; k < n; k++) index.push(at + k);
      at += n;
    });
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.setAttribute('skinIndex', new THREE.BufferAttribute(skin, 4));
    out.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
    out.setIndex(index);
    return out;
  }

  show(near) { this.meshes[0].visible = near; this.meshes[1].visible = !near; }

  dispose() {
    this.meshes.forEach((m) => { m.removeFromParent(); m.geometry.dispose(); });
    this.skeleton.dispose();
  }
}

/** Phone version of a character; done again whenever its look changes. */
export function liteAvatar(avatar) {
  const make = () => {
    if (avatar.body) avatar.body.dispose();
    liteMaterials(avatar.group);
    avatar.body = new OneBody(avatar);
  };
  avatar.onBuilt = make;
  make();
}

const NEAR = 4;       // full detail within this many metres
const FULL = 8;       // characters animated every frame
const HOODS = 4;      // hoods with physics

/** Detail and animation rate per character. Returns Map(id -> how often it animates: every n-th frame). */
export function tuneAvatars(players, localId, camera) {
  const list = [];
  players.forEach((e, id) => { list.push({ id, av: e.avatar, d: e.avatar.group.position.distanceTo(camera.position) }); });
  list.sort((a, b) => a.d - b.d);
  const every = new Map();
  let hoods = 0;
  list.forEach(({ id, av, d }, i) => {
    // A little slack, so somebody standing at exactly 4 m doesn't flicker.
    const near = d < (av.detailed === false ? NEAR - 0.3 : NEAR + 0.3) || id === localId;
    av.setDetailed(near);
    if (av.body) av.body.show(av.detailed !== false);
    av.hoodStill = !(near && hoods < HOODS);
    if (!av.hoodStill) hoods += 1;
    every.set(id, i < FULL ? 1 : 3);
  });
  return every;
}
