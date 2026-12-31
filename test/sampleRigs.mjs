/*
 * Builds rigged figures out of tubes, the way a 3D service would send them (standing in an A-pose,
 * facing +Z, in any size), for the character tests and the mock provider.
 *
 *   await sampleRig({ fingers, cape, head, legs, arms, tall, names, quadruped, broken, image })
 */
import { Document, NodeIO } from '@gltf-transform/core';
import * as THREE from 'three';
import sharp from 'sharp';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const NAMES = {
  mixamo: (n) => `mixamorig:${n}`,
  unreal: (n) => ({ Hips: 'pelvis', Spine: 'spine_01', Spine1: 'spine_02', Spine2: 'spine_03', Neck: 'neck_01', Head: 'head' }[n]
    || n.replace(/^(Left|Right)(.*)$/, (_, s, r) => `${({ Shoulder: 'clavicle', Arm: 'upperarm', ForeArm: 'lowerarm', Hand: 'hand', UpLeg: 'thigh', Leg: 'calf', Foot: 'foot', ToeBase: 'ball' }[r]) || r.replace(/^Hand(\w+?)(\d)$/, (__, f, k) => `${f.toLowerCase()}_0${k}`)}_${s[0].toLowerCase()}`)),
  vrm: (n) => ({ Spine1: 'chest', Spine2: 'upperChest' }[n] || n.replace(/^(Left|Right)(.*)$/, (_, s, r) => `${s.toLowerCase()}${({ Arm: 'UpperArm', ForeArm: 'LowerArm', UpLeg: 'UpperLeg', Leg: 'LowerLeg', ToeBase: 'Toes' }[r]) || r}`).replace(/^[A-Z]/, (c) => c.toLowerCase())),
};

/** A front picture of a simple figure, when no picture is given. */
export async function samplePicture({ w = 512, h = 1024, body = '#2e6fb7', skin = '#d9a27a', back = '#f4f4f4' } = {}) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${back}"/>
    <g transform="scale(${w / 512} ${h / 1024})"><rect x="180" y="190" width="152" height="330" rx="40" fill="${body}"/><circle cx="256" cy="110" r="78" fill="${skin}"/><path d="M178 92a78 78 0 0 1 156 0z" fill="#3a2414"/>
    <circle cx="228" cy="116" r="9"/><circle cx="284" cy="116" r="9"/><path d="M228 150q28 18 56 0" stroke="#722" stroke-width="7" fill="none"/>
    <path d="M190 220L90 520M322 220L422 520" stroke="${body}" stroke-width="54" stroke-linecap="round"/><circle cx="84" cy="545" r="28" fill="${skin}"/><circle cx="428" cy="545" r="28" fill="${skin}"/>
    <path d="M222 500L200 940M290 500L312 940" stroke="#3b3f4a" stroke-width="66" stroke-linecap="round"/><rect x="150" y="940" width="90" height="50" rx="20" fill="#7a3b1c"/><rect x="272" y="940" width="90" height="50" rx="20" fill="#7a3b1c"/></g></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

export async function sampleRig({ fingers = true, cape = false, head = 1, legs = 1, arms = 1, wide = 1, tall = 1.8, names = 'mixamo', quadruped = false, broken = null, image = null, detail = 22 } = {}) {
  // Everything in metres at first, facing +Z (the character's left is +X, like Mixamo).
  const J = [];
  const id = {};
  const joint = (name, parent, p) => { id[name] = J.length; J.push({ name, parent: parent === null ? -1 : id[parent], p }); };
  const hip = 0.95 * legs;
  if (quadruped) {
    joint('Hips', null, V(0, 0.6, -0.4)); joint('Spine', 'Hips', V(0, 0.62, 0)); joint('Neck', 'Spine', V(0, 0.68, 0.35)); joint('Head', 'Neck', V(0, 0.8, 0.55));
    [['Left', 1], ['Right', -1]].forEach(([s, k]) => {
      joint(`${s}Arm`, 'Spine', V(k * 0.12, 0.55, 0.3)); joint(`${s}ForeArm`, `${s}Arm`, V(k * 0.12, 0.3, 0.3)); joint(`${s}Hand`, `${s}ForeArm`, V(k * 0.12, 0.06, 0.32));
      joint(`${s}UpLeg`, 'Hips', V(k * 0.12, 0.55, -0.4)); joint(`${s}Leg`, `${s}UpLeg`, V(k * 0.12, 0.3, -0.42)); joint(`${s}Foot`, `${s}Leg`, V(k * 0.12, 0.06, -0.38));
    });
  } else {
    joint('Hips', null, V(0, hip, 0)); joint('Spine', 'Hips', V(0, hip + 0.12, 0)); joint('Spine1', 'Spine', V(0, hip + 0.25, 0)); joint('Spine2', 'Spine1', V(0, hip + 0.38, 0));
    joint('Neck', 'Spine2', V(0, hip + 0.56, 0)); if (broken !== 'head') joint('Head', 'Neck', V(0, hip + 0.64, 0));
    [['Left', 1], ['Right', -1]].forEach(([s, k]) => {
      const sh = V(k * 0.17 * wide, hip + 0.5, 0);
      const dir = V(k * 0.6, -0.8, 0).normalize();
      joint(`${s}Shoulder`, 'Spine2', V(k * 0.04, hip + 0.5, 0)); joint(`${s}Arm`, `${s}Shoulder`, sh);
      const el = sh.clone().addScaledVector(dir, 0.28 * arms), wr = el.clone().addScaledVector(dir, 0.26 * arms);
      joint(`${s}ForeArm`, `${s}Arm`, el); joint(`${s}Hand`, `${s}ForeArm`, wr);
      if (fingers) {
        [['Index', 0.03], ['Middle', 0.01], ['Ring', -0.01], ['Pinky', -0.03]].forEach(([f, z]) => [1, 2, 3].forEach((n) => joint(`${s}Hand${f}${n}`, n === 1 ? `${s}Hand` : `${s}Hand${f}${n - 1}`, wr.clone().addScaledVector(dir, 0.08 + (n - 1) * 0.028).add(V(0, 0, z)))));
        [1, 2].forEach((n) => joint(`${s}HandThumb${n}`, n === 1 ? `${s}Hand` : `${s}HandThumb1`, wr.clone().addScaledVector(dir, 0.02 + n * 0.025).add(V(0, 0, 0.03 + n * 0.018))));
      }
      joint(`${s}UpLeg`, 'Hips', V(k * 0.1 * wide, hip - 0.05, 0)); joint(`${s}Leg`, `${s}UpLeg`, V(k * 0.11 * wide, hip * 0.52, 0.01)); joint(`${s}Foot`, `${s}Leg`, V(k * 0.115 * wide, 0.09, -0.02)); joint(`${s}ToeBase`, `${s}Foot`, V(k * 0.12 * wide, 0.03, 0.11));
    });
    if (cape) [0, 1, 2, 3].forEach((n) => joint(`Cape${n + 1}`, n ? `Cape${n}` : 'Spine2', V(0, hip + 0.45 - n * 0.3, -0.13 - n * 0.015)));
  }

  const pos = [], nor = [], uv = [], jnt = [], wgt = [], idx = [];
  const H = quadruped ? 1 : hip + 0.64 + 0.27 * head;
  const vert = (p, n, js) => { pos.push(...p.toArray()); nor.push(...n.toArray()); uv.push(Math.min(1, Math.max(0, 0.5 + p.x / (H * 0.5))), Math.min(1, Math.max(0, 1 - p.y / H))); const four = [...js, [0, 0], [0, 0], [0, 0]].slice(0, 4); jnt.push(...four.map((x) => x[0])); wgt.push(...four.map((x) => x[1])); return pos.length / 3 - 1; };
  /** A rounded tube from a to b; skin near each end shares the neighbouring bone. */
  const tube = (a, b, r0, r1, j, before = j, after = j, flat = 1) => {
    const d = b.clone().sub(a); const L = d.length(); d.normalize();
    const x = Math.abs(d.z) > 0.9 ? V(1, 0, 0) : V(0, 0, 1).cross(d).normalize(); const y = d.clone().cross(x).normalize();
    const rings = detail, segs = detail;
    const first = pos.length / 3;
    for (let i = 0; i <= rings; i++) {
      const t = i / rings, cap = Math.sqrt(Math.max(0.0001, 1 - Math.pow(Math.abs(t * 2 - 1), 8)));
      const r = (r0 + (r1 - r0) * t) * cap;
      const k = t < 0.2 ? [[j, 0.5 + t * 2.5], [before, 0.5 - t * 2.5]] : t > 0.8 ? [[j, 0.5 + (1 - t) * 2.5], [after, 0.5 - (1 - t) * 2.5]] : [[j, 1]];
      for (let s = 0; s <= segs; s++) {
        const an = (s / segs) * Math.PI * 2;
        const n = x.clone().multiplyScalar(Math.cos(an) * flat).addScaledVector(y, Math.sin(an));
        vert(a.clone().addScaledVector(d, L * t).addScaledVector(n, r), n.clone().addScaledVector(d, (t - 0.5) * 2 * (1 - cap)).normalize(), k[1] && k[1][0] === j ? [[j, 1]] : k);
      }
    }
    for (let i = 0; i < rings; i++) for (let s = 0; s < segs; s++) { const p = first + i * (segs + 1) + s, q = p + segs + 1; idx.push(p, p + 1, q, p + 1, q + 1, q); }
  };
  const P = (n) => J[id[n]].p;
  const limb = (a, b, r0, r1, before, after, flat) => tube(P(a), P(b), r0, r1, id[a], id[before || a], id[after || a], flat);
  if (quadruped) {
    tube(P('Hips').clone().add(V(0, 0, -0.1)), P('Neck'), 0.17, 0.17, id.Spine, id.Hips); tube(P('Neck'), P('Head').clone().add(V(0, 0.05, 0.15)), 0.1, 0.1, id.Head, id.Neck);
    ['Left', 'Right'].forEach((s) => { limb(`${s}Arm`, `${s}ForeArm`, 0.05, 0.04); limb(`${s}ForeArm`, `${s}Hand`, 0.04, 0.03); tube(P(`${s}Hand`), P(`${s}Hand`).clone().add(V(0, -0.05, 0.05)), 0.04, 0.04, id[`${s}Hand`]); limb(`${s}UpLeg`, `${s}Leg`, 0.06, 0.04); limb(`${s}Leg`, `${s}Foot`, 0.04, 0.03); tube(P(`${s}Foot`), P(`${s}Foot`).clone().add(V(0, -0.05, 0.05)), 0.04, 0.04, id[`${s}Foot`]); });
  } else {
    tube(V(0, hip - 0.1, 0), P('Spine1'), 0.14 * wide, 0.13 * wide, id.Hips, id.Hips, id.Spine1, 1); tube(P('Spine'), V(0, hip + 0.56, 0), 0.13 * wide, 0.12 * wide, id.Spine2, id.Spine1, id.Spine2, 1);
    if (broken !== 'head') { tube(P('Neck').clone().add(V(0, -0.04, 0)), P('Head').clone().add(V(0, 0.04, 0)), 0.05, 0.05, id.Neck, id.Spine2, id.Head); tube(P('Head'), P('Head').clone().add(V(0, 0.27 * head, 0)), 0.11 * head, 0.11 * head, id.Head); }
    ['Left', 'Right'].forEach((s) => {
      limb(`${s}Arm`, `${s}ForeArm`, 0.05, 0.042, `${s}Shoulder`, `${s}ForeArm`); limb(`${s}ForeArm`, `${s}Hand`, 0.042, 0.033, `${s}Arm`, `${s}Hand`);
      const d = P(`${s}Hand`).clone().sub(P(`${s}ForeArm`)).normalize();
      tube(P(`${s}Hand`), P(`${s}Hand`).clone().addScaledVector(d, fingers ? 0.09 : 0.16), 0.035, 0.03, id[`${s}Hand`], id[`${s}ForeArm`]);
      if (fingers) {
        ['Index', 'Middle', 'Ring', 'Pinky'].forEach((f) => [1, 2, 3].forEach((n) => { const a = P(`${s}Hand${f}${n}`); tube(a, n < 3 ? P(`${s}Hand${f}${n + 1}`) : a.clone().addScaledVector(d, 0.022), 0.009, 0.008, id[`${s}Hand${f}${n}`]); }));
        tube(P(`${s}HandThumb1`), P(`${s}HandThumb2`), 0.011, 0.01, id[`${s}HandThumb1`]); tube(P(`${s}HandThumb2`), P(`${s}HandThumb2`).clone().addScaledVector(d, 0.03), 0.01, 0.009, id[`${s}HandThumb2`]);
      }
      limb(`${s}UpLeg`, `${s}Leg`, 0.085 * wide, 0.06, 'Hips', `${s}Leg`); limb(`${s}Leg`, `${s}Foot`, 0.06, 0.045, `${s}UpLeg`, `${s}Foot`);
      tube(P(`${s}Foot`).clone().add(V(0, -0.045, -0.06)), P(`${s}ToeBase`).clone().add(V(0, 0.015, 0.07)), 0.045, 0.045, id[`${s}Foot`], id[`${s}Foot`], id[`${s}ToeBase`]);
    });
    if (cape) {
      // A cloth sheet down the back.
      const first = pos.length / 3, C = 24;
      for (let i = 0; i <= C; i++) for (let k = 0; k <= C; k++) {
        const t = i / C, u = (k / C - 0.5) * 2, w = 0.2 + t * 0.2;
        const b = Math.min(3, t * 4), n = Math.floor(Math.min(2.999, b));
        vert(V(u * w, hip + 0.48 - t * (hip + 0.3), -0.14 - 0.03 * t - 0.02 * Math.cos(u * 6)), V(0, 0, -1), [[id[`Cape${n + 1}`], 1 - (b - n)], [id[`Cape${n + 2}`], b - n]]);
      }
      for (let i = 0; i < C; i++) for (let k = 0; k < C; k++) { const p = first + i * (C + 1) + k; idx.push(p, p + 1, p + C + 1, p + 1, p + C + 2, p + C + 1); }
    }
  }
  if (broken === 'inside') for (let i = 0; i < idx.length; i += 6) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]]; // every other face turned
  if (broken === 'flipped') for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
  if (broken === 'weights') for (let i = 0; i < jnt.length; i += 16) { jnt[i] = (i * 7) % J.length; wgt[i] = 1; wgt[i + 1] = 0; } // skin tied to random bones

  // Written like the services do: another size, and nested, unrotated bones.
  const k = tall / H;
  const doc = new Document();
  const buf = doc.createBuffer();
  const acc = (type, a) => doc.createAccessor().setType(type).setArray(a).setBuffer(buf);
  const nodes = J.map((j) => doc.createNode((NAMES[names] || NAMES.mixamo)(j.name)).setTranslation((j.parent >= 0 ? j.p.clone().sub(J[j.parent].p) : j.p.clone()).multiplyScalar(k).toArray()));
  J.forEach((j, i) => { if (j.parent >= 0) nodes[j.parent].addChild(nodes[i]); });
  const ibm = new Float32Array(J.length * 16);
  J.forEach((j, i) => new THREE.Matrix4().makeTranslation(-j.p.x * k, -j.p.y * k, -j.p.z * k).toArray(ibm, i * 16));
  const skin = doc.createSkin().setInverseBindMatrices(acc('MAT4', ibm));
  nodes.forEach((n) => skin.addJoint(n));
  const front = image || await samplePicture();
  const normal = await sharp({ create: { width: 256, height: 256, channels: 3, background: { r: 128, g: 128, b: 255 } } }).png().toBuffer();
  const mr = await sharp({ create: { width: 256, height: 256, channels: 3, background: { r: 255, g: 200, b: 0 } } }).png().toBuffer();
  const tex = (b) => doc.createTexture().setImage(new Uint8Array(b)).setMimeType('image/png');
  const mat = doc.createMaterial('skin').setDoubleSided(cape).setBaseColorTexture(tex(await sharp(front).flatten({ background: '#777777' }).png().toBuffer())).setNormalTexture(tex(normal)).setMetallicRoughnessTexture(tex(mr)).setMetallicFactor(1).setRoughnessFactor(1);
  const prim = doc.createPrimitive().setMaterial(mat).setIndices(acc('SCALAR', new Uint32Array(idx)))
    .setAttribute('POSITION', acc('VEC3', new Float32Array(pos.map((v) => v * k)))).setAttribute('NORMAL', acc('VEC3', new Float32Array(nor))).setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(uv)))
    .setAttribute('JOINTS_0', acc('VEC4', new Uint16Array(jnt))).setAttribute('WEIGHTS_0', acc('VEC4', new Float32Array(wgt)));
  const scene = doc.createScene().addChild(nodes[0]).addChild(doc.createNode('Body').setMesh(doc.createMesh().addPrimitive(prim)).setSkin(skin));
  doc.getRoot().setDefaultScene(scene);
  return Buffer.from(await new NodeIO().writeBinary(doc));
}
