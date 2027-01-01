import * as THREE from 'three';
import { Cyl, Ball, Pill, Ring3, TurnedSmooth, Box, Rounded, seg, withDetail, detailNow } from './geo.js';
import { mergeRig } from './perf.js';
import { enhance } from './materials.js';
import { TABLE_POSES } from './avatarPoses.js';
import PD from '/shared/progressData.js';

/**
 * Caricature character (big droopy nose, bushy beard, floppy hood, skinny limbs, big hands,
 * chunky sneakers) with a procedural animation system:
 *   - every frame a target pose is computed (idle / walk / run / air / sit + emote overlay)
 *   - joints ease toward it (smooth blending between any two states)
 *   - secondary motion: hood/pompom spring chain, blinking, breathing, lip flap while talking.
 * Faces -Z, like an unrotated camera.
 */

export const AVATAR_OPTIONS = {
  skin: ['#ffe0c7', '#f2c09b', '#e8b08f', '#c98b62', '#8d5a3b', '#5a3825'],
  hat: ['hood', 'none', 'cap', 'beanie', 'tophat', 'crown', 'cowboy'],
  nose: ['long', 'round', 'pointy', 'potato', 'hook'],
  beard: ['full', 'none', 'goatee', 'stubble', 'long'],
  mustache: ['classic', 'none', 'handlebar', 'walrus'],
  brows: ['bushy', 'thin', 'angry', 'unibrow'],
  eyes: ['normal', 'sleepy', 'wide', 'crazy'],
  ears: ['normal', 'big', 'pointy'],
  build: ['skinny', 'normal', 'chubby'],
  glasses: ['none', 'round', 'shades', 'nerd'],
  token: ['car', 'hat', 'dog', 'ship', 'boot', 'iron', 'thimble', 'cat'],
};

export const DEFAULT_AVATAR = {
  skin: '#e8b08f', hair: '#9e9e9e', top: '#c62828', pants: '#b71c1c', shoes: '#d32f2f', hatColor: '#c62828',
  hat: 'hood', nose: 'long', beard: 'full', mustache: 'classic', brows: 'bushy', eyes: 'normal', ears: 'normal',
  build: 'skinny', glasses: 'none', token: 'car', noseSize: 1, height: 1,
};

export const EMOTES = {
  wave: { label: '👋 Wave', dur: 2.2 },
  dance: { label: '🕺 Dance', dur: 4.5 },
  laugh: { label: '😂 Laugh', dur: 2.6 },
  facepalm: { label: '🤦 Facepalm', dur: 2.4 },
  cheer: { label: '🙌 Cheer', dur: 2.4 },
  clap: { label: '👏 Clap', dur: 2.4 },
};

export const STAND_EYE = 1.58;
export const SEAT_EYE = 1.18;
const SEAT_HIP = 0.5;

const geoCache = new Map();
let rs = 1;
const srand = (str) => { rs = 7; for (const ch of str) rs = (rs * 31 + ch.charCodeAt(0)) % 2147483647; rs = rs || 1; };
const rnd = () => { rs = (rs * 16807) % 2147483647; return (rs - 1) / 2147483646; };
/** Shapes are shared between characters; each level of detail has its own set. */
const cached = (name, make) => { const key = `${detailNow()}|${name}`; if (!geoCache.has(key)) geoCache.set(key, make()); return geoCache.get(key); };
const mat = (color, rough = 0.8, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra });
const lerp = THREE.MathUtils.lerp;
const clamp = THREE.MathUtils.clamp;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** 0 → 1 between a and b, 1 → 0 between c and d. */
const bump = (x, a, b, c, d) => ss(a, b, x) * (1 - ss(c, d, x));

/** Drink actions and how long they take (seconds). */
export const DRINK_ACTIONS = { receive: 1.1, sip: 1.6, sipSeated: 2.3, toss: 0.8, putdown: 0.9 };
/** Cigarettes, gifts, Okey and darts: action lengths (seconds). */
export const ACTIONS = {
  light: 2.2, puff: 1.9, puffSeated: 2.4, give: 1.2, take: 1.2, lightOther: 2.0, buy: 1.0,
  reach: 0.9, flick: 0.6, slam: 1.1, dartThrow: 0.55, pull: 1.3,
  cigFlick: 1.4, bonk: 1.4, cough: 1.5, crumple: 1.3, grind: 1.2, stub: 1.2,
};
/** When the butt leaves the fingers in 'cigFlick' (fraction of the action). */
export const FLICK_RELEASE = 0.52;

/**
 * Level of detail. 0: everything. 1 (past ~6 m): rounder shapes with fewer facets, no separate
 * fingers, no shadow. 2 (past ~15 m): fewer facets still. Parts marked `userData.lodable` get a
 * lower-poly copy of their geometry (cached per level); `userData.finger` parts are left out.
 */
function lowerGeometry(g, lod) {
  const p = g.parameters;
  if (!p || !lod) return g;
  return cached(`lod${lod}|${g.type}|${JSON.stringify(p)}`, () => {
    const k = lod === 1 ? 0.5 : 0.3;
    const seg = (n, min) => Math.max(min, Math.round(n * k));
    switch (g.type) {
      case 'IcosahedronGeometry': return new THREE.IcosahedronGeometry(p.radius, Math.max(0, p.detail - lod));
      case 'SphereGeometry': return new THREE.SphereGeometry(p.radius, seg(p.widthSegments, 6), seg(p.heightSegments, 4), p.phiStart, p.phiLength, p.thetaStart, p.thetaLength);
      case 'CapsuleGeometry': return new THREE.CapsuleGeometry(p.radius, p.length ?? p.height, seg(p.capSegments, 2), seg(p.radialSegments, 5));
      case 'CylinderGeometry': return new THREE.CylinderGeometry(p.radiusTop, p.radiusBottom, p.height, seg(p.radialSegments, 5), p.heightSegments, p.openEnded, p.thetaStart, p.thetaLength);
      default: return g;
    }
  });
}

/** Capsule limb hanging down (-Y) from its pivot. */
function limb(r, len, material, castShadow = true) {
  const pivot = new THREE.Group();
  const m = new THREE.Mesh(cached(`cap${r}|${len}`, () => Pill(r, len, 6, 12)), material);
  m.userData.lodable = true;
  m.position.y = -len / 2;
  m.castShadow = castShadow;
  pivot.add(m);
  return pivot;
}

/** Lathe-based nose pointing -Z; `bend` droops the tip. */
function noseGeometry(kind, size) {
  return cached(`nose${kind}${size.toFixed(2)}`, () => {
    let geo;
    if (kind === 'round') geo = Ball(0.055 * size, 20, 16);
    else if (kind === 'potato') {
      geo = new THREE.IcosahedronGeometry(0.065 * size, seg(8) > 8 ? 8 : 3);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const v = new THREE.Vector3().fromBufferAttribute(p, i);
        v.multiplyScalar(1 + 0.12 * Math.sin(v.x * 90) * Math.cos(v.y * 70));
        p.setXYZ(i, v.x, v.y, v.z);
      }
      geo.computeVertexNormals();
    } else {
      const L = (kind === 'pointy' ? 0.17 : 0.24) * size;
      const prof = kind === 'pointy'
        ? [[0.001, 0], [0.012, 0.01], [0.02, 0.3], [0.035, 0.7], [0.048, 0.95], [0.001, 1]]
        : [[0.001, 0], [0.03, 0.03], [0.05, 0.14], [0.042, 0.45], [0.04, 0.7], [0.05, 0.88], [0.055, 0.95], [0.001, 1.0]];
      geo = TurnedSmooth(prof.map(([r, t]) => [r * (0.8 + size * 0.2), (1 - t) * L]).reverse(), 24, 30);
      geo.rotateX(-Math.PI / 2); // +Y -> -Z
      const bend = kind === 'hook' ? 0.09 * size : kind === 'long' ? 0.035 * size : 0;
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const t = -p.getZ(i) / L;
        p.setY(i, p.getY(i) - bend * t * t);
      }
      geo.computeVertexNormals();
    }
    return geo;
  });
}

/** Cluster of blobs (beards, brows, pompoms) merged into one bumpy mesh. */
function blobs(points, material) {
  const g = new THREE.Group();
  points.forEach(([x, y, z, r, sx = 1, sy = 1, sz = 1]) => {
    const m = new THREE.Mesh(cached(`blob${r}`, () => new THREE.IcosahedronGeometry(r, seg(8) > 8 && r > 0.04 ? 3 : 2)), material);
    m.userData.lodable = true;
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.castShadow = true;
    g.add(m);
  });
  return g;
}

/** The name on its pill, with the level on the colour of its tier; the title underneath. */
function nameTexture(name, color, speaking, sub, { level, title, skull } = {}) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = title ? 176 : 128;
  const g = c.getContext('2d');
  // "Eris · 1,240": the money at their table rides along on the name tag.
  if (sub) name = `${name} · ${sub}`;
  if (skull) name = `💀 ${name}`;
  const mark = level ? 62 : 0;
  g.font = `700 ${sub ? 46 : 54}px "Segoe UI", system-ui, sans-serif`;
  const w = Math.min(500, g.measureText(name).width + 76 + mark);
  const x = (512 - w) / 2;
  g.fillStyle = speaking ? 'rgba(46,160,67,0.95)' : 'rgba(15,18,28,0.8)';
  g.beginPath(); g.roundRect(x, 18, w, 90, 45); g.fill();
  if (level) {
    g.fillStyle = PD.tierOf(level).color; g.beginPath(); g.arc(x + 47, 63, 32, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#14161f'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.save(); g.font = '800 36px Fredoka, "Segoe UI", sans-serif'; g.fillText(String(level), x + 47, 66); g.restore();
  }
  if (color) { g.fillStyle = color; g.beginPath(); g.arc(x + 42 + mark, 63, 15, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(name, 256 + (color ? 16 : 0) + mark / 2, 66, 420 - mark);
  if (title) {
    g.font = 'italic 600 38px "Segoe UI", system-ui, sans-serif';
    g.lineWidth = 7; g.lineJoin = 'round'; g.strokeStyle = 'rgba(10,12,20,0.85)'; g.strokeText(title, 256, 146, 490);
    g.fillStyle = '#ffd98a'; g.fillText(title, 256, 146, 490);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Avatar {
  constructor(cfg = DEFAULT_AVATAR, { name = '', showName = true } = {}) {
    this.group = new THREE.Group();
    this.name = name;
    this.tagColor = null;
    this.speaking = false;
    this.showName = showName;
    this.image = null;

    // Animation state (set by the world every frame)
    this.speed = 0;          // horizontal m/s
    this.grounded = true;
    this.seated = false;
    this.lookYaw = 0;        // relative to body
    this.lookPitch = 0;
    this.seatKind = null;    // which table they sit at: 'okey' has its own tidy pose
    this.action = null;      // { name, t, dur }
    this.holding = false;    // a drink in the right hand (standing)
    this.peeking = false;    // peeking at poker hole cards
    this.peekW = 0;          // eased 0..1
    this.smoking = false;    // a lit cigarette (left hand / ashtray)
    this.dartPull = -1;      // aiming a dart: 0..1 wind-up, -1 = not aiming
    this.time = Math.random() * 10;
    this.walkPhase = 0;
    this.blinkAt = 1 + Math.random() * 3;
    this.blink = 0;
    this.pose = {};
    this.velocity = new THREE.Vector3();
    this.lastPos = null;

    if (showName) {
      this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false }));
      this.tag.scale.set(1.0, 0.25, 1);
      this.tag.renderOrder = 10;
      this.tag.layers.set(2); // seen by the camera, not by the floor's reflection
      this.group.add(this.tag);
    }
    this.setConfig(cfg);
  }

  // ---------- building ----------
  /** Switch the level of detail (0 near, 1 mid, 2 far): the rig is rebuilt with simpler shapes. */
  setLod(lod) {
    if (lod === (this.lod || 0)) return false;
    this.lod = lod;
    if (this.rig) { this.group.remove(this.rig); this.disposeRig(); }
    this.build();
    if (this.image) this.setImage(this.image, true);
    return true;
  }

  setConfig(cfg) {
    const next = { ...DEFAULT_AVATAR, ...cfg };
    if (this.cfg && JSON.stringify(next) === JSON.stringify(this.cfg)) return;
    this.cfg = next;
    if (this.rig) { this.group.remove(this.rig); this.disposeRig(); }
    this.build();
    if (this.image) this.setImage(this.image, true);
    this.refreshTag();
  }

  build() {
    // High-poly up close, plain shapes from a few metres away.
    withDetail([Infinity, 1, 0.7][this.lod || 0], () => this.buildRig());
    if (this.onBuilt) this.onBuilt();
    if (this.ghost) this.makeGhost();
  }

  buildRig() {
    const c = this.cfg.prisoner ? { ...this.cfg, top: '#e9e5d8', pants: '#e9e5d8', hatColor: '#e9e5d8' } : this.cfg;
    srand(JSON.stringify(c));
    const build = { skinny: 0.85, normal: 1, chubby: 1.3 }[c.build];
    const limbR = { skinny: 0.85, normal: 1, chubby: 1.2 }[c.build];
    const noseColor = new THREE.Color(c.skin).lerp(new THREE.Color('#ff7f6e'), 0.28);
    const M = this.mats = {
      skin: mat(c.skin, 0.65), nose: mat(noseColor, 0.5), top: mat(c.top, 0.9), pants: mat(c.pants, 0.9),
      shoes: mat(c.shoes, 0.55), sole: mat('#f5f5f5', 0.7), sock: mat('#fafafa', 0.9),
      hair: mat(c.hair, 1), hat: mat(c.hatColor, 0.9), white: mat('#ffffff', 0.3), pupil: mat('#1a1a1a', 0.2),
      dark: mat('#1b1b1b', 0.5), mouth: mat('#4a1c14', 0.6), gold: mat('#ffc107', 0.3, { metalness: 0.7 }),
      lens: mat('#90caf9', 0.05, { transparent: true, opacity: 0.35, metalness: 0.3 }),
    };
    // Skin lets light through (subsurface scattering); cloth and hair get their weave from 3D noise.
    // Everything gets a Fresnel rim, so characters stand out against the dark room.
    [M.skin, M.nose].forEach((m) => enhance(m, { sss: '#ff5533', noise: 0.22, scale: 90, bump: 0.12, rim: 0.55 }));
    [M.top, M.pants, M.hat, M.sock].forEach((m) => enhance(m, { noise: 0.18, scale: 170, bump: 0.18, rim: 0.75 }));
    enhance(M.hair, { noise: 0.4, scale: 130, bump: 0.4, rim: 0.6 });
    [M.shoes, M.sole, M.dark].forEach((m) => enhance(m, { noise: 0.2, scale: 70, bump: 0.05, rim: 0.5 }));
    enhance(M.gold, { noise: 0.3, scale: 60, rim: 0.3 });

    const rig = this.rig = new THREE.Group();
    rig.scale.setScalar(c.height);
    this.group.add(rig);
    const J = this.j = {};
    J.body = new THREE.Group(); rig.add(J.body);
    J.hips = new THREE.Group(); J.hips.position.y = 0.83; J.body.add(J.hips);

    // Pelvis / shorts
    const pelvis = new THREE.Mesh(cached('pelvis', () => Ball(0.13, 18, 12)), M.pants);
    pelvis.scale.set(1.05 * build, 0.75, 0.85 * build);
    pelvis.castShadow = true;
    J.hips.add(pelvis);

    // Legs
    ['L', 'R'].forEach((s, k) => {
      const x = (k ? 1 : -1) * 0.085 * Math.max(1, build * 0.9);
      const thigh = limb(0.048 * limbR, 0.32, M.pants);
      thigh.position.set(x, -0.03, 0);
      J.hips.add(thigh);
      const knee = new THREE.Group(); knee.position.y = -0.36; thigh.add(knee);
      const shin = limb(0.042 * limbR, 0.3, M.pants);
      knee.add(shin);
      const sock = new THREE.Mesh(cached('sock', () => Cyl(0.045, 0.047, 0.07, 12)), M.sock);
      sock.position.y = -0.33; knee.add(sock);
      // Chunky sneaker
      const foot = new THREE.Group(); foot.position.set(0, -0.38, -0.06); knee.add(foot);
      const shoe = new THREE.Mesh(cached('shoe', () => Rounded(0.14, 0.09, 0.32, 3, 0.04)), M.shoes);
      shoe.castShadow = true; foot.add(shoe);
      const sole = new THREE.Mesh(cached('sole', () => Rounded(0.15, 0.035, 0.33, 2, 0.015)), M.sole);
      sole.position.y = -0.045; foot.add(sole);
      for (let i = 0; i < 3; i++) {
        const stripe = new THREE.Mesh(cached('stripe', () => Box(0.005, 0.07, 0.016)), M.white);
        stripe.position.set((k ? 1 : -1) * 0.071, 0.005, -0.02 + i * 0.035);
        stripe.rotation.x = 0.5;
        stripe.userData.fine = true;
        foot.add(stripe);
      }
      J[`hip${s}`] = thigh; J[`knee${s}`] = knee; J[`foot${s}`] = foot;
    });

    // Spine + hoodie torso (pear-shaped lathe)
    J.spine = new THREE.Group(); J.spine.position.y = 0.05; J.hips.add(J.spine);
    const torsoGeo = cached(`torso${c.build}`, () => {
      const belly = c.build === 'chubby' ? 0.05 : 0;
      const g = TurnedSmooth([[0.001, 0], [0.13, 0.0], [0.155 + belly, 0.1], [0.15 + belly, 0.22], [0.135, 0.34], [0.12, 0.43], [0.07, 0.5], [0.001, 0.51]], 28, 32);
      g.scale(build * 1.05, 1, build * 0.82);
      return g;
    });
    const torso = new THREE.Mesh(torsoGeo, M.top);
    torso.castShadow = true;
    J.spine.add(torso);
    // Hoodie pocket + drawstrings
    const pocket = new THREE.Mesh(cached('pocket', () => Rounded(0.2, 0.09, 0.02, 2, 0.008)), M.top);
    pocket.position.set(0, 0.13, -0.13 * build * 0.82 - 0.005);
    J.spine.add(pocket);
    [-0.035, 0.035].forEach((x) => {
      const s = new THREE.Mesh(cached('string', () => Cyl(0.004, 0.004, 0.12, 5)), M.white);
      s.position.set(x, 0.4, -0.115 * build * 0.82 - 0.01);
      s.userData.fine = true;
      J.spine.add(s);
    });
    // Shirt picture
    this.print = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.17), new THREE.MeshStandardMaterial({ roughness: 0.9, transparent: true }));
    this.print.position.set(0, 0.29, -0.14 * build * 0.82 - 0.006);
    this.print.rotation.y = Math.PI;
    this.print.rotation.x = -0.12;
    this.print.visible = false;
    J.spine.add(this.print);

    // Arms with big hands
    ['L', 'R'].forEach((s, k) => {
      const side = k ? 1 : -1;
      const sh = limb(0.038 * limbR, 0.27, M.top);
      sh.position.set(side * 0.15 * build, 0.43, 0);
      J.spine.add(sh);
      const el = new THREE.Group(); el.position.y = -0.31; sh.add(el);
      const fore = limb(0.034 * limbR, 0.25, M.top);
      el.add(fore);
      const cuff = new THREE.Mesh(cached('cuff', () => Cyl(0.042, 0.04, 0.04, 12)), M.top);
      cuff.position.y = -0.27; el.add(cuff);
      const hand = new THREE.Group(); hand.position.y = -0.31; el.add(hand);
      const palm = new THREE.Mesh(cached('palm', () => Ball(0.05, 14, 10)), M.skin);
      palm.scale.set(0.75, 1.15, 0.55); palm.position.y = -0.04; palm.castShadow = true;
      palm.userData.lodable = true;
      hand.add(palm);
      for (let f = 0; f < 4; f++) {
        const finger = new THREE.Mesh(cached('finger', () => Pill(0.013, 0.07, 4, 8)), M.skin);
        finger.position.set(side * 0 + (f - 1.5) * 0.019, -0.11, -0.005);
        finger.rotation.x = 0.15;
        finger.userData.fine = true;
        finger.userData.finger = true;
        hand.add(finger);
      }
      const thumb = new THREE.Mesh(cached('thumb', () => Pill(0.014, 0.05, 4, 8)), M.skin);
      thumb.position.set(-side * 0.035, -0.05, -0.02);
      thumb.rotation.z = -side * 0.7;
      thumb.userData.fine = true;
      hand.add(thumb);
      J[`sh${s}`] = sh; J[`el${s}`] = el; J[`hand${s}`] = hand;
    });

    // A prisoner's stripes: dark bands round the body, the arms and the legs.
    if (c.prisoner) {
      const band = (joint, y, rx, rz, h = 0.034) => { const b = new THREE.Mesh(cached('stripeBand', () => new THREE.CylinderGeometry(1, 1, 1, 22, 1, true)), M.dark); b.scale.set(rx, h, rz); b.position.y = y; joint.add(b); };
      const belly = c.build === 'chubby' ? 0.05 : 0;
      [[0.07, 0.15], [0.16, 0.157], [0.25, 0.149], [0.34, 0.138]].forEach(([y, r]) => band(J.spine, y, (r + belly * (y < 0.3 ? 0.9 : 0.3)) * build * 1.05 + 0.002, (r + belly * (y < 0.3 ? 0.9 : 0.3)) * build * 0.82 + 0.002));
      ['L', 'R'].forEach((s) => { const a = 0.038 * limbR + 0.002, l = 0.048 * limbR + 0.002; [-0.07, -0.16, -0.25].forEach((y) => { band(J[`sh${s}`], y, a, a, 0.03); band(J[`el${s}`], y + 0.02, a - 0.003, a - 0.003, 0.03); band(J[`hip${s}`], y - 0.03, l, l, 0.03); band(J[`knee${s}`], y, l - 0.005, l - 0.005, 0.03); }); });
    }

    // Neck + head
    J.neck = new THREE.Group(); J.neck.position.y = 0.48; J.spine.add(J.neck);
    const neckMesh = new THREE.Mesh(cached('neck', () => Cyl(0.045, 0.055, 0.1, 10)), M.skin);
    neckMesh.position.y = 0.04; J.neck.add(neckMesh);
    J.head = new THREE.Group(); J.head.position.y = 0.2; J.head.scale.setScalar(1.32); J.neck.add(J.head);
    const skull = new THREE.Mesh(cached('skull', () => Ball(0.15, 28, 20)), M.skin);
    skull.scale.set(0.95, 1.08, 1);
    skull.castShadow = true;
    skull.userData.lodable = true;
    J.head.add(skull);
    this.buildFace(J.head);
    this.buildHat(J.head);

    if (this.tag) this.tag.position.y = 2.32 * c.height;
    this.pose = {};
    // Far away: fewer facets, no fingers, no shadow (see lowerGeometry).
    if (this.lod) {
      const drop = [];
      this.rig.traverse((o) => {
        if (!o.isMesh) return;
        if (o.userData.finger) { drop.push(o); return; }
        if (o.userData.lodable) o.geometry = lowerGeometry(o.geometry, this.lod);
        o.castShadow = false;
      });
      drop.forEach((o) => o.parent.remove(o));
    }
    // Fewer draw calls: the static meshes on each joint (fingers, stripes, beard puffs…) become one.
    this.print.userData.dynamic = true;
    const joints = new Set(Object.values(J));
    if (this.hood) this.hood.forEach((seg) => joints.add(seg.joint));
    mergeRig(this.rig, joints);
    this.fineParts = [];
    this.rig.traverse((o) => { if (o.userData.fine || o.userData.coarse) this.fineParts.push(o); });
    if (this.detailed === false) { this.detailed = true; this.setDetailed(false); }
  }

  /** Phones: without fingers, laces and beard strands from a distance (lite.js). */
  setDetailed(on) {
    if (on === (this.detailed !== false)) return;
    this.detailed = on;
    this.fineParts.forEach((o) => { o.visible = o.userData.fine ? on : !on; });
  }

  buildFace(head) {
    const c = this.cfg;
    const M = this.mats;
    // Nose
    const nose = new THREE.Mesh(noseGeometry(c.nose, c.noseSize), M.nose);
    nose.position.set(0, -0.015, -0.135);
    nose.castShadow = true;
    head.add(nose);
    this.noseMesh = nose;

    // Eyes with eyelids
    const eyeScale = { normal: 1, sleepy: 1, wide: 1.3, crazy: 1.15 }[c.eyes];
    this.eyes = [-1, 1].map((side, k) => {
      const g = new THREE.Group();
      const sc = c.eyes === 'crazy' ? (k ? 1.25 : 0.85) : eyeScale;
      g.position.set(side * 0.055, 0.045, -0.118);
      g.scale.setScalar(sc);
      const white = new THREE.Mesh(cached('eyeW', () => Ball(0.034, 16, 12)), M.white);
      white.scale.z = 0.7;
      const pupil = new THREE.Mesh(cached('pupil', () => Ball(0.016, 12, 10)), M.pupil);
      pupil.position.z = -0.022;
      const lid = new THREE.Mesh(cached('lid', () => Ball(0.037, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2)), M.skin);
      lid.scale.z = 0.78;
      pupil.userData.dynamic = true;
      lid.userData.dynamic = true;
      g.add(white, pupil, lid);
      head.add(g);
      return { g, pupil, lid, base: { normal: 0.25, sleepy: 0.6, wide: 0, crazy: 0.12 }[c.eyes] };
    });

    // Brows
    const browMat = M.hair;
    const brows = new THREE.Group();
    const bushy = c.brows === 'bushy';
    [-1, 1].forEach((side) => {
      if (c.brows === 'unibrow' && side > 0) return;
      const w = c.brows === 'unibrow' ? 0.17 : bushy ? 0.075 : 0.06;
      const h = bushy ? 0.03 : c.brows === 'thin' ? 0.009 : 0.018;
      const b = new THREE.Mesh(cached(`brow${w}${h}`, () => Rounded(w, h, 0.025, 2, h / 2.2)), browMat);
      b.position.set(c.brows === 'unibrow' ? 0 : side * 0.058, 0.095, -0.13);
      b.rotation.z = c.brows === 'angry' ? side * 0.35 : side * -0.08;
      b.rotation.x = -0.3;
      brows.add(b);
    });
    head.add(brows);
    this.brows = brows;

    // Ears
    [-1, 1].forEach((side) => {
      let ear;
      if (c.ears === 'pointy') {
        ear = new THREE.Mesh(cached('earP', () => new THREE.ConeGeometry(0.035, 0.12, 8)), M.skin);
        ear.rotation.z = side * -1.1;
        ear.position.set(side * 0.16, 0.04, 0.01);
      } else {
        const s = c.ears === 'big' ? 1.6 : 1;
        ear = new THREE.Mesh(cached('ear', () => Ball(0.04, 12, 10)), M.skin);
        ear.scale.set(0.45 * s, 1 * s, 0.8 * s);
        ear.position.set(side * (0.145 + 0.01 * s), 0.0, 0.01);
      }
      head.add(ear);
    });

    // Mouth (flaps when talking)
    this.mouth = new THREE.Mesh(cached('mouth', () => Ball(0.03, 14, 10)), M.mouth);
    this.mouth.scale.set(1.3, 0.35, 0.5);
    this.mouth.position.set(0, -0.085, -0.135);
    this.mouth.userData.dynamic = true;
    head.add(this.mouth);

    // Beard
    const H = M.hair;
    if (c.beard === 'full' || c.beard === 'long') {
      const pts = [];
      const long = c.beard === 'long';
      for (let i = 0; i < 18; i++) {
        const a = Math.PI * (0.08 + 0.84 * (i / 17));
        pts.push([Math.cos(a) * 0.13, -0.06 - Math.sin(a) * 0.08, -0.02 - Math.sin(a) * 0.09, 0.05]);
      }
      for (let i = 0; i < 12; i++) pts.push([(rnd() - 0.5) * 0.2, -0.16 - rnd() * 0.07, -0.08 - rnd() * 0.05, 0.045 + rnd() * 0.012]);
      if (long) {
        for (let i = 0; i < 16; i++) {
          const t = i / 15;
          pts.push([(rnd() - 0.5) * 0.17 * (1 - t * 0.6), -0.2 - t * 0.2, -0.09 - rnd() * 0.04 + t * 0.02, 0.05 - t * 0.02]);
        }
      }
      [-1, 1].forEach((side) => pts.push([side * 0.13, 0.0, 0.0, 0.04, 0.8, 1.6, 1]));
      const beard = blobs(pts, H);
      beard.userData.fine = true;
      // From a distance: one plain shape instead of the strands.
      const plain = new THREE.Mesh(cached('beardPlain', () => Ball(0.1, 10, 8)), H);
      plain.scale.set(1.25, long ? 1.75 : 1.1, 0.85);
      plain.position.set(0, long ? -0.2 : -0.12, -0.07);
      plain.userData.coarse = true;
      plain.visible = false;
      head.add(beard, plain);
    } else if (c.beard === 'goatee') {
      head.add(blobs([[0, -0.15, -0.1, 0.035], [0, -0.19, -0.1, 0.03], [0.02, -0.12, -0.12, 0.025], [-0.02, -0.12, -0.12, 0.025]], H));
    } else if (c.beard === 'stubble') {
      const s = new THREE.Mesh(cached('stubble', () => Ball(0.153, 24, 16, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.4)), new THREE.MeshStandardMaterial({ color: c.hair, transparent: true, opacity: 0.45, roughness: 1 }));
      s.scale.set(0.96, 1.08, 1.01);
      head.add(s);
    }
    // Mustache
    if (c.mustache !== 'none') {
      const big = c.mustache === 'walrus';
      const pts = [-1, 1].flatMap((side) => (c.mustache === 'handlebar'
        ? [[side * 0.03, -0.06, -0.15, 0.022], [side * 0.06, -0.058, -0.145, 0.018], [side * 0.085, -0.045, -0.14, 0.014], [side * 0.095, -0.025, -0.135, 0.011]]
        : [[side * 0.03, -0.065, -0.15, big ? 0.035 : 0.025], [side * 0.06, -0.075, -0.14, big ? 0.032 : 0.02], ...(big ? [[side * 0.075, -0.1, -0.13, 0.026]] : [])]));
      head.add(blobs(pts, H));
    }
    // Glasses
    if (c.glasses !== 'none') {
      const g = new THREE.Group();
      [-1, 1].forEach((side) => {
        let frame;
        if (c.glasses === 'round') frame = new THREE.Mesh(cached('rim', () => Ring3(0.038, 0.006, 8, 20)), M.gold);
        else frame = new THREE.Mesh(cached(`sq${c.glasses}`, () => Rounded(0.085, c.glasses === 'nerd' ? 0.07 : 0.055, 0.012, 2, 0.006)), c.glasses === 'shades' ? M.pupil : M.dark);
        frame.position.set(side * 0.058, 0.045, -0.17);
        g.add(frame);
        if (c.glasses !== 'shades') {
          const lens = new THREE.Mesh(cached('lens', () => new THREE.CircleGeometry(0.034, 16)), M.lens);
          lens.position.set(side * 0.058, 0.045, -0.172);
          lens.rotation.y = Math.PI;
          g.add(lens);
        }
        const arm = new THREE.Mesh(cached('garm', () => Box(0.006, 0.006, 0.17)), M.dark);
        arm.position.set(side * 0.145, 0.05, -0.09);
        g.add(arm);
      });
      const bridge = new THREE.Mesh(cached('bridge', () => Box(0.03, 0.006, 0.006)), M.dark);
      bridge.position.set(0, 0.055, -0.17);
      g.add(bridge);
      head.add(g);
    }
  }

  buildHat(head) {
    const c = this.cfg;
    const M = this.mats;
    this.hood = null;
    const add = (m, x, y, z) => { m.position.set(x, y, z); m.castShadow = true; head.add(m); return m; };
    switch (c.hat) {
      case 'hood': {
        const shell = new THREE.Mesh(
          cached('hoodShell', () => Ball(0.175, 28, 18, Math.PI * 1.5 + 0.95, Math.PI * 2 - 1.9, 0, Math.PI * 0.66)),
          M.hat,
        );
        shell.material.side = THREE.DoubleSide;
        shell.scale.set(1.02, 1.12, 1.08);
        add(shell, 0, 0.005, 0.01);
        // Floppy tail: chain of tapered segments, simulated with springs in update().
        const chain = [];
        let parent = new THREE.Group();
        parent.position.set(0, 0.15, 0.06);
        head.add(parent);
        const N = 9;
        for (let k = 0; k < N; k++) {
          const joint = k === 0 ? parent : new THREE.Group();
          if (k > 0) { joint.position.y = 0.105; chain[k - 1].joint.add(joint); }
          const r0 = 0.12 * (1 - k / N) + 0.018;
          const r1 = 0.12 * (1 - (k + 1) / N) + 0.018;
          const seg = new THREE.Mesh(cached(`hseg${k}`, () => { const g = Cyl(r1, r0, 0.118, 16); g.translate(0, 0.059, 0); return g; }), M.hat);
          seg.castShadow = true;
          joint.add(seg);
          const rest = k === 0 ? 1.15 : k < 5 ? 0.4 : 0.08;
          joint.rotation.x = rest;
          chain.push({ joint, rest, angle: rest, vel: 0, side: 0, sideVel: 0 });
        }
        const pom = blobs([[0, 0, 0, 0.045], [0.02, 0.02, 0, 0.035], [-0.02, 0.015, 0.01, 0.035], [0, 0.03, -0.02, 0.03]], M.white);
        pom.position.y = 0.12;
        chain[N - 1].joint.add(pom);
        this.hood = chain;
        break;
      }
      case 'cap':
        add(new THREE.Mesh(cached('capTop', () => Ball(0.165, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2)), M.hat), 0, 0.04, 0);
        add(new THREE.Mesh(cached('capBrim', () => Rounded(0.26, 0.02, 0.16, 2, 0.008)), M.hat), 0, 0.05, -0.2).rotation.x = 0.1;
        break;
      case 'beanie': {
        const b = add(new THREE.Mesh(cached('beanie', () => Ball(0.168, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55)), M.hat), 0, 0.03, 0);
        b.scale.y = 1.15;
        add(new THREE.Mesh(cached('beanieRim', () => Ring3(0.155, 0.025, 8, 24)), M.hat), 0, 0.03, 0).rotation.x = Math.PI / 2;
        const pom = blobs([[0, 0, 0, 0.04], [0.015, 0.015, 0, 0.03]], M.white);
        pom.position.set(0, 0.22, 0);
        head.add(pom);
        break;
      }
      case 'tophat':
        add(new THREE.Mesh(cached('thBrim', () => Cyl(0.25, 0.25, 0.015, 24)), M.dark), 0, 0.13, 0);
        add(new THREE.Mesh(cached('thTop', () => Cyl(0.14, 0.15, 0.3, 24)), M.dark), 0, 0.28, 0);
        add(new THREE.Mesh(cached('thBand', () => Cyl(0.152, 0.152, 0.04, 24)), M.hat), 0, 0.16, 0);
        break;
      case 'crown': {
        add(new THREE.Mesh(cached('crownRing', () => Cyl(0.14, 0.14, 0.07, 16, 1, true)), M.gold), 0, 0.15, 0).material.side = THREE.DoubleSide;
        for (let k = 0; k < 7; k++) {
          const a = (k / 7) * Math.PI * 2;
          add(new THREE.Mesh(cached('spike', () => new THREE.ConeGeometry(0.03, 0.09, 6)), M.gold), Math.cos(a) * 0.13, 0.22, Math.sin(a) * 0.13);
          add(new THREE.Mesh(cached('gem', () => Ball(0.012, 8, 6)), mat(['#e53935', '#1e88e5', '#43a047'][k % 3], 0.1)), Math.cos(a) * 0.141, 0.15, Math.sin(a) * 0.141);
        }
        break;
      }
      case 'cowboy': {
        const brim = add(new THREE.Mesh(cached('cbBrim', () => { const g = Cyl(0.3, 0.3, 0.015, 28); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setY(i, p.getY(i) + Math.abs(x) * Math.abs(x) * 0.9); } g.computeVertexNormals(); return g; }), M.hat), 0, 0.12, 0);
        brim.castShadow = true;
        add(new THREE.Mesh(cached('cbTop', () => Cyl(0.12, 0.16, 0.18, 20)), M.hat), 0, 0.22, 0);
        add(new THREE.Mesh(cached('cbBand', () => Cyl(0.155, 0.157, 0.03, 20)), M.dark), 0, 0.15, 0);
        break;
      }
      default: {
        // Bald top with a little hair ring at the sides.
        const pts = [];
        for (let i = 0; i < 12; i++) { const a = Math.PI * (0.15 + 0.7 * (i / 11)); pts.push([Math.cos(a) * 0.15, 0.03, Math.sin(a) * 0.13 + 0.02, 0.035]); }
        head.add(blobs(pts, M.hair));
      }
    }
  }

  disposeRig() {
    // Merged geometries belong to this character (the shared cached ones are left alone).
    this.rig.traverse((o) => { if (o.userData.merged && o.geometry) o.geometry.dispose(); });
    Object.values(this.mats).forEach((m) => m.dispose());
    if (this.print) this.print.material.dispose();
    if (this.ghostMats) { this.ghostMats.forEach((m) => m.dispose()); this.ghostMats = null; }
  }

  // ---------- skins / labels ----------
  setImage(dataUrl, keep) {
    this.image = dataUrl;
    if (this.imageTex && !keep) { this.imageTex.dispose(); this.imageTex = null; }
    if (!dataUrl) { this.print.visible = false; return; }
    if (!this.imageTex || !keep) {
      this.imageTex = new THREE.TextureLoader().load(dataUrl);
      this.imageTex.colorSpace = THREE.SRGBColorSpace;
    }
    this.print.material.map = this.imageTex;
    this.print.material.needsUpdate = true;
    this.print.visible = true;
  }
  setName(name) { if (name !== this.name) { this.name = name; this.refreshTag(); } }
  setTagColor(color) { if (color !== this.tagColor) { this.tagColor = color; this.refreshTag(); } }
  setSpeaking(on) { if (on !== this.speaking) { this.speaking = on; this.refreshTag(); } }
  /** Extra text after the name ("1,240"): money at the table they sit at. */
  setTagSub(text) { const t = text || ''; if (t !== (this.tagSub || '')) { this.tagSub = t; this.refreshTag(); } }
  /** Flap the mouth for `seconds` (a voice-over line is playing). */
  talk(seconds) { this.voUntil = this.time + seconds; }
  isTalking() { return this.time < (this.voUntil || 0); }
  footWorld(side = 'L', out = new THREE.Vector3()) { return this.j[`foot${side}`].getWorldPosition(out); }
  refreshTag() {
    if (!this.tag) return;
    const old = this.tag.material.map;
    this.tag.material.map = nameTexture(this.name || '', this.tagColor, this.speaking, this.tagSub, { ...this.card, skull: this.skull });
    const tall = this.card && this.card.title ? 176 / 512 : 0.25;
    this.tag.scale.y = tall;
    this.tag.center.y = 1 - 0.125 / tall; // the title hangs below, the name stays where it was
    this.tag.material.needsUpdate = true;
    if (old) old.dispose();
  }

  /** Level and title (server/progress.js). */
  setCard(level, title) {
    if (this.card && this.card.level === level && this.card.title === title) return;
    this.card = { level, title };
    this.refreshTag();
  }
  /** Your nemesis, on your screen only. */
  setSkull(on) { if (Boolean(this.skull) !== on) { this.skull = on; this.refreshTag(); } }

  /** Play an action: an emote name, or 'shake' / 'throw' for dice. */
  play(name, dur, dir = 0) {
    const d = dur || (EMOTES[name] ? EMOTES[name].dur : 1);
    this.action = { name, t: 0, dur: d, dir };
  }

  /** Out of the game but still around: see-through and pale, until the game is over. */
  setGhost(on) {
    if (Boolean(this.ghost) === Boolean(on)) return;
    this.ghost = Boolean(on);
    if (on) this.makeGhost();
    else { this.group.remove(this.rig); this.disposeRig(); this.build(); if (this.image) this.setImage(this.image, true); }
    if (this.tag) this.tag.material.opacity = on ? 0.55 : 1;
  }
  makeGhost() {
    const pale = new THREE.Color('#bfe3ff');
    const seen = new Map();
    this.group.traverse((o) => { // the phones' one-piece body too
      if (!o.isMesh || !o.material) return;
      o.castShadow = false;
      const one = (m) => {
        if (!seen.has(m)) { const g = m.clone(); if (g.color) g.color.lerp(pale, 0.7); g.transparent = true; g.opacity = 0.3; g.depthWrite = false; if (g.emissive) { g.emissive.set('#4a86b8'); g.emissiveIntensity = 0.35; } seen.set(m, g); }
        return seen.get(m);
      };
      o.material = Array.isArray(o.material) ? o.material.map(one) : one(o.material);
    });
    this.ghostMats = [...seen.values()];
  }

  handWorld(side = 'R', out = new THREE.Vector3()) {
    return this.j[`hand${side}`].localToWorld(out.set(0, -0.07, -0.02));
  }
  headWorld(out = new THREE.Vector3()) { return this.j.head.getWorldPosition(out); }
  mouthWorld(out = new THREE.Vector3()) { return this.mouth.getWorldPosition(out); }

  // ---------- animation ----------
  targetPose(t) {
    const P = {};
    const set = (j, x = 0, y = 0, z = 0) => { P[j] = [x, y, z]; };
    const sp = this.speed;
    const run = clamp((sp - 2) / 3, 0, 1);
    let bodyY = 0;
    let bodyRot = [0, 0, 0];

    if (this.seated && this.seatKind === 'okey') {
      // Okey: sitting up and leaning back a little, elbows in, hands resting at the edge of their
      // own rack, so nobody's arms, nose or hood hang over the tiles in the middle.
      bodyY = SEAT_HIP - 0.83;
      bodyRot = [-0.2, 0, 0];
      set('hipL', Math.PI / 2 - 0.05, 0, 0.06); set('hipR', Math.PI / 2 - 0.05, 0, -0.06);
      set('kneeL', -Math.PI / 2 + 0.1); set('kneeR', -Math.PI / 2 + 0.1);
      set('footL', 0.05); set('footR', 0.05);
      set('spine', -0.08 + Math.sin(t * 1.6) * 0.012);
      set('shL', 0.5, 0, -0.06); set('shR', 0.5, 0, 0.06);
      set('elL', 1.05, 0.15, 0); set('elR', 1.05, -0.15, 0);
      set('handL', 0.25); set('handR', 0.25);
      P.handR[0] += Math.max(0, Math.sin(t * 2.3)) * 0.12;
    } else if (this.seated) {
      bodyY = SEAT_HIP - 0.83;
      set('hipL', Math.PI / 2 - 0.05, 0, 0.06); set('hipR', Math.PI / 2 - 0.05, 0, -0.06);
      set('kneeL', -Math.PI / 2 + 0.1); set('kneeR', -Math.PI / 2 + 0.1);
      set('footL', 0.05); set('footR', 0.05);
      set('spine', 0.18 + Math.sin(t * 1.6) * 0.015);
      // The palms lie on the table (0.78 m), not in it.
      set('shL', 1.05, 0, -0.18); set('shR', 1.05, 0, 0.18);
      set('elL', 0.77, 0.3, 0); set('elR', 0.77, -0.3, 0);
      set('handL', 0.05, Math.PI); set('handR', 0.05, Math.PI); // turned over: backs up
      // idle fidget: tap fingers
      P.handR[0] += Math.max(0, Math.sin(t * 2.3)) * 0.15;
    } else if (!this.grounded) {
      set('hipL', 0.9); set('hipR', 0.3); set('kneeL', -1.4); set('kneeR', -0.9);
      set('spine', 0.1); set('shL', -0.3, 0, -1.6); set('shR', -0.3, 0, 1.6); set('elL', 0.4); set('elR', 0.4);
    } else if (sp > 0.15) {
      const p = this.walkPhase;
      const amp = lerp(0.55, 0.85, run);
      set('hipL', Math.sin(p) * amp); set('hipR', -Math.sin(p) * amp);
      set('kneeL', -Math.max(0, Math.sin(p - 1.3)) * lerp(0.9, 1.6, run));
      set('kneeR', -Math.max(0, Math.sin(p + Math.PI - 1.3)) * lerp(0.9, 1.6, run));
      set('footL', Math.max(0, -Math.sin(p)) * 0.3); set('footR', Math.max(0, Math.sin(p)) * 0.3);
      set('spine', lerp(0.3, 0.5, run), Math.sin(p) * 0.1);
      set('shL', -Math.sin(p) * lerp(0.6, 1.1, run), 0, -0.12); set('shR', Math.sin(p) * lerp(0.6, 1.1, run), 0, 0.12);
      set('elL', 0.3 + run * 0.9); set('elR', 0.3 + run * 0.9);
      bodyY = Math.abs(Math.cos(p)) * lerp(0.035, 0.08, run) - 0.02;
      bodyRot = [0, 0, Math.sin(p) * 0.04];
    } else {
      // Idle: breathing, gentle weight shift, dangling arms.
      const br = Math.sin(t * 1.7);
      set('hipL', 0.02, 0, -0.03 + Math.sin(t * 0.6) * 0.02); set('hipR', -0.02, 0, 0.03 + Math.sin(t * 0.6) * 0.02);
      set('kneeL', -0.08); set('kneeR', -0.12);
      set('spine', 0.33 + br * 0.025);
      set('shL', 0.15 + br * 0.03, 0, -0.08); set('shR', 0.15 + br * 0.03, 0, 0.08);
      set('elL', 0.25 + Math.sin(t * 0.8) * 0.05); set('elR', 0.25 + Math.sin(t * 0.8 + 1) * 0.05);
      bodyY = br * 0.006;
      bodyRot = [0, 0, Math.sin(t * 0.6) * 0.02];
    }
    // Head counter-rotates the hunch (authored as "positive = lean forward").
    set('neck', -0.28, 0, 0);
    set('head', 0.05, 0, 0);
    const mixW = (j, x, y, z, w) => { const b = P[j] || [0, 0, 0]; P[j] = [lerp(b[0], x, w), lerp(b[1], y, w), lerp(b[2], z, w)]; };

    // Holding a drink while standing: forearm forward, glass upright in front of the chest.
    if (this.holding && !this.seated) {
      set('shR', 0.32, -0.1, 0.14); set('elR', 1.3, -0.2, 0); set('handR', -0.15);
    }
    // A cigarette between the fingers of the left hand, held up by the chest.
    if (this.smoking && !this.seated) {
      set('shL', 0.12, 0, -0.14); set('elL', 1.05, -0.05, 0); set('handL', -0.5, 0, 0);
    }
    // Aiming a dart: forearm up, elbow bending further back as you wind up.
    if (this.dartPull >= 0 && !this.seated) {
      const w = this.dartPull;
      set('shR', 1.55 - w * 0.15, 0.05, 0.12); set('elR', 1.5 + w * 0.75, 0, 0); set('handR', -0.3 - w * 0.4, 0, 0);
      set('spine', 0.3 - w * 0.08);
    }
    // Bent over a pool cue: one arm out along it, the other drawing it back.
    this.cueW = (this.cueW || 0) + ((this.cueing ? 1 : 0) - (this.cueW || 0)) * 0.12;
    if (this.cueW > 0.01 && !this.seated) {
      const w = this.cueW * (1 - Math.min(1, this.speed));
      const k = this.cuePull || 0;
      mixW('spine', 0.95, -0.25, 0, w); mixW('neck', -0.55, 0.15, 0, w);
      mixW('shL', 1.15, 0.2, 0.12, w); mixW('elL', 0.1, 0, 0, w); mixW('handL', -0.3, 0, 0, w);
      mixW('shR', 0.15 - k * 0.55, 0, 0.1, w); mixW('elR', 1.25 + k * 0.2, 0, 0, w); mixW('handR', -0.2, 0, 0, w);
    }
    // Peeking at your cards: lean in, one hand cupped over them, the other lifting the corners.
    if (this.seated && this.peekW > 0.001) {
      const w = this.peekW;
      mixW('spine', 0.48, 0, 0, w);
      mixW('neck', -0.05, 0, 0, w);
      mixW('shL', 1.2, 0.25, 0.32, w); mixW('elL', 0.5, 0.55, 0, w); mixW('handL', 0.7, 0, 0.3, w);
      mixW('shR', 1.12, -0.2, -0.22, w); mixW('elR', 0.45, -0.45, 0, w); mixW('handR', -0.45, 0, 0, w);
    }

    // Action overlay
    const a = this.action;
    if (a) {
      const k = a.t;
      const fade = Math.min(1, k * 4, (a.dur - k) * 4);
      const mix = (j, x, y, z) => { const b = P[j] || [0, 0, 0]; P[j] = [lerp(b[0], x, fade), lerp(b[1], y, fade), lerp(b[2], z, fade)]; };
      switch (a.name) {
        case 'shake': // dice in a cupped hand, shaking
          mix('shR', 1.35, 0.25, 0.25); mix('elR', 1.1, -0.2, Math.sin(k * 42) * 0.35);
          mix('handR', 0.3 + Math.sin(k * 42 + 1) * 0.3, 0, 0);
          mix('spine', 0.25, -0.15, 0);
          mix('neck', -0.1, 0.2, 0);
          break;
        case 'throw': {
          const s = clamp(k / 0.25, 0, 1);
          mix('shR', lerp(1.35, 0.85, s), 0.1, 0.15); mix('elR', lerp(1.1, 0.05, s), 0, 0);
          mix('handR', lerp(0.3, -0.4, s), 0, 0); mix('spine', 0.32, 0.1, 0);
          break;
        }
        case 'no': // a slow shake of the head, arms folded
          mix('neck', 0.05, Math.sin(k * 7) * 0.5, 0); mix('shL', 0.75, 0, 0.5); mix('shR', 0.75, 0, -0.5); mix('elL', 1.7, 0.9, 0); mix('elR', 1.7, -0.9, 0);
          break;
        case 'pet': { // down to the cat
          const u = k / a.dur;
          const w = bump(u, 0, 0.2, 0.75, 1);
          mixW('spine', 0.95, 0, 0, w); mixW('shR', 1.1, 0, 0.1 + Math.sin(k * 7) * 0.2, w); mixW('elR', 0.2, 0, 0, w); mixW('neck', -0.3, 0, 0, w);
          mixW('kneeL', -0.9, 0, 0, w); mixW('kneeR', -0.9, 0, 0, w); mixW('hipL', 0.8, 0, 0, w); mixW('hipR', 0.8, 0, 0, w); bodyY -= 0.2 * w;
          break;
        }
        case 'wave':
          mix('shR', 0.2, 0, 2.7); mix('elR', 0, 0, Math.sin(k * 11) * 0.55 + 0.2); mix('neck', -0.3, -0.2, 0.15);
          break;
        case 'cheer':
          mix('shL', 0, 0, -2.85); mix('shR', 0, 0, 2.85); mix('elL', 0, 0, -0.2); mix('elR', 0, 0, 0.2);
          mix('neck', -0.6, 0, 0);
          if (!this.seated) bodyY += Math.abs(Math.sin(k * 7)) * 0.18;
          break;
        case 'dance': {
          const b = Math.sin(k * 7);
          mix('shL', 0.3, 0, -1.8 - b * 0.6); mix('shR', 0.3, 0, 1.8 - b * 0.6); mix('elL', 0.6 + b * 0.4, 0, 0); mix('elR', 0.6 - b * 0.4, 0, 0);
          mix('neck', -0.3, b * 0.3, b * 0.2);
          mix('spine', 0.15, b * 0.35, b * 0.12);
          if (!this.seated) {
            bodyY += Math.abs(b) * 0.08 - 0.05;
            mix('kneeL', -0.4 - Math.max(0, b) * 0.5, 0, 0); mix('kneeR', -0.4 - Math.max(0, -b) * 0.5, 0, 0);
            mix('hipL', 0.25, 0, -0.1); mix('hipR', 0.25, 0, 0.1);
            bodyRot = [0, Math.sin(k * 3.5) * 0.6, b * 0.1];
          }
          break;
        }
        case 'laugh':
          mix('spine', -0.05 + Math.sin(k * 20) * 0.07, 0, 0); mix('neck', -0.65, 0, Math.sin(k * 10) * 0.1);
          mix('shL', 0.7, 0, 0.2); mix('shR', 0.7, 0, -0.2); mix('elL', 1.5, 0.4, 0); mix('elR', 1.5, -0.4, 0);
          break;
        case 'facepalm':
          mix('shR', 1.7, 0.2, -0.15); mix('elR', 2.1, -0.3, 0); mix('handR', 0.4, 0, 0);
          mix('neck', 0.35, Math.sin(k * 3) * 0.25, 0);
          mix('spine', 0.45, 0, 0);
          break;
        case 'receive': { // reach out for the glass, bring it in
          const u = k / a.dur;
          const w = bump(u, 0, 0.3, 0.55, 0.95);
          mixW('shR', 1.25, 0, 0.12, w); mixW('elR', 0.3, 0, 0, w);
          mixW('neck', -0.15, 0, 0, w);
          break;
        }
        case 'sip': { // glass up to the mouth, head back
          const u = k / a.dur;
          const up = bump(u, 0, 0.25, 0.75, 1);
          mixW('shR', 1.45, 0.15, -0.28, up); mixW('elR', 1.95, -0.25, 0, up); mixW('handR', 0.2, 0, 0, up);
          mixW('neck', -0.6, 0, 0, bump(u, 0.25, 0.4, 0.6, 0.75));
          break;
        }
        case 'sipSeated': { // reach for the glass on the table, drink, put it back
          const u = k / a.dur;
          mixW('shR', 1.12, 0, 0.32, bump(u, 0, 0.17, 0.83, 1)); mixW('elR', 0.32, -0.2, 0, bump(u, 0, 0.17, 0.83, 1));
          const up = bump(u, 0.22, 0.38, 0.62, 0.78);
          mixW('shR', 1.45, 0.15, -0.28, up); mixW('elR', 1.95, -0.25, 0, up); mixW('handR', 0.2, 0, 0, up);
          mixW('neck', -0.55, 0, 0, bump(u, 0.36, 0.44, 0.56, 0.64));
          break;
        }
        case 'toss': { // wind up, fling it away
          const u = k / a.dur;
          const back = bump(u, 0, 0.2, 0.3, 0.45);
          const fwd = bump(u, 0.3, 0.45, 0.7, 1);
          mixW('shR', -0.6, 0, 0.3, back); mixW('elR', 0.6, 0, 0, back);
          mixW('shR', 1.7, 0, 0.1, fwd); mixW('elR', 0.05, 0, 0, fwd);
          mixW('spine', 0.45, -0.2, 0, fwd);
          break;
        }
        case 'putdown': { // lean and set it down
          const u = k / a.dur;
          const w = bump(u, 0, 0.35, 0.6, 1);
          mixW('shR', 0.95, 0, 0.1, w); mixW('elR', 0.25, 0, 0, w); mixW('spine', 0.5, 0, 0, w);
          break;
        }
        // ---- cigarettes ----
        case 'light': { // cigarette to the lips, lighter up in the other hand, flick, draw
          const u = k / a.dur;
          const lips = bump(u, 0, 0.14, 0.86, 1);
          mixW('shL', 1.4, -0.25, 0.34, lips); mixW('elL', 2.05, 0.35, 0, lips); mixW('handL', 0.1, 0, 0, lips);
          const lit = bump(u, 0.22, 0.38, 0.72, 0.88);
          mixW('shR', 1.35, 0.3, -0.38, lit); mixW('elR', 1.95, -0.35, 0, lit); mixW('handR', 0.2, 0, 0, lit);
          mixW('neck', 0.15, 0, 0, bump(u, 0.3, 0.4, 0.7, 0.8));
          break;
        }
        case 'puff': { // to the lips, draw, exhale with the head tipped back
          const u = k / a.dur;
          const lips = bump(u, 0, 0.18, 0.5, 0.68);
          mixW('shL', 1.4, -0.25, 0.34, lips); mixW('elL', 2.05, 0.35, 0, lips); mixW('handL', 0.1, 0, 0, lips);
          mixW('neck', -0.45, 0, 0, bump(u, 0.55, 0.65, 0.85, 1));
          break;
        }
        case 'puffSeated': { // pick it up from the ashtray, draw, put it back
          const u = k / a.dur;
          mixW('shL', 1.1, 0, -0.28, bump(u, 0, 0.14, 0.86, 1)); mixW('elL', 0.4, 0.25, 0, bump(u, 0, 0.14, 0.86, 1));
          const lips = bump(u, 0.18, 0.32, 0.55, 0.7);
          mixW('shL', 1.4, -0.25, 0.34, lips); mixW('elL', 2.05, 0.35, 0, lips); mixW('handL', 0.1, 0, 0, lips);
          mixW('neck', -0.45, 0, 0, bump(u, 0.6, 0.68, 0.82, 0.92));
          break;
        }
        case 'give':
        case 'take':
        case 'buy': { // arm out, hand over (or take), back
          const u = k / a.dur;
          const w = bump(u, 0, 0.3, 0.65, 1);
          mixW('shR', 1.35, 0, 0.06, w); mixW('elR', 0.25, 0, 0, w); mixW('handR', 0.3, 0, 0, w);
          mixW('spine', 0.42, 0, 0, w);
          break;
        }
        case 'lightOther': { // lean in with the lighter held out
          const u = k / a.dur;
          const w = bump(u, 0, 0.25, 0.75, 1);
          mixW('spine', 0.55, 0, 0, w);
          mixW('shR', 1.45, 0.1, 0.1, w); mixW('elR', 0.55, 0, 0, w); mixW('handR', 0.2, 0, 0, w);
          mixW('shL', 0.9, 0, -0.25, w); mixW('elL', 1.0, 0.4, 0, w); // cupping the flame
          break;
        }
        case 'cigFlick': { // cool guy: lean back, butt pinched in front, flick it away
          const u = k / a.dur;
          const pose = bump(u, 0, 0.2, 0.8, 1);
          mixW('spine', 0.12, 0.2, 0, pose); mixW('neck', -0.45, -0.2, 0.08, pose);
          mixW('shR', 0.1, 0, 0.35, pose); mixW('elR', 1.6, 0, 0, pose); // hand on the hip
          const aim = bump(u, 0.05, 0.25, 0.45, 0.55);
          mixW('shL', 1.0, 0.3, -0.1, aim); mixW('elL', 1.4, 0.2, 0, aim); mixW('handL', 0.6, 0, 0, aim);
          const snap = bump(u, 0.45, 0.52, 0.7, 0.95);
          mixW('shL', 1.35, 0.1, -0.35, snap); mixW('elL', 0.35, 0, 0, snap); mixW('handL', -0.7, 0, 0, snap);
          break;
        }
        case 'bonk': { // ouch! flinch, then an angry little shake
          const u = k / a.dur;
          mixW('neck', -0.5, 0, 0.25, bump(u, 0, 0.06, 0.2, 0.3));
          mixW('spine', 0.05, 0, 0, bump(u, 0, 0.06, 0.2, 0.3));
          const shake = bump(u, 0.25, 0.35, 0.85, 1);
          mixW('neck', 0.1, Math.sin(k * 28) * 0.4, 0, shake);
          mixW('shL', 0.6, 0, -0.5, shake); mixW('elL', 1.6, 0, 0, shake);
          mixW('shR', 0.6 + Math.sin(k * 28) * 0.2, 0, 0.5, shake); mixW('elR', 1.6, 0, 0, shake);
          break;
        }
        case 'cough': { // hand to the mouth, doubled over
          const u = k / a.dur;
          const w = bump(u, 0, 0.12, 0.85, 1);
          mixW('shR', 1.45, 0.2, -0.3, w); mixW('elR', 2.05, -0.3, 0, w);
          mixW('spine', 0.55 + Math.max(0, Math.sin(k * 14)) * 0.15, 0, 0, w);
          mixW('neck', 0.2, 0, 0, w);
          break;
        }
        case 'crumple': { // both hands crush the empty pack, then a toss
          const u = k / a.dur;
          const both = bump(u, 0, 0.15, 0.55, 0.65);
          mixW('shL', 0.9, 0.3, 0.1, both); mixW('elL', 1.3, 0.6 + Math.sin(k * 30) * 0.1, 0, both);
          mixW('shR', 0.9, -0.3, -0.1, both); mixW('elR', 1.3, -0.6 - Math.sin(k * 30) * 0.1, 0, both);
          const toss = bump(u, 0.55, 0.7, 0.85, 1);
          mixW('shR', 1.5, 0, 0.2, toss); mixW('elR', 0.2, 0, 0, toss);
          break;
        }
        case 'grind': { // down to the ashtray, twist it out
          const u = k / a.dur;
          const w = bump(u, 0, 0.25, 0.75, 1);
          mixW('shL', 1.0, 0, -0.2, w); mixW('elL', 0.4, 0.2, 0, w); mixW('handL', 0.4, Math.sin(k * 18) * 0.5, 0, w);
          if (!this.seated) mixW('spine', 0.6, 0, 0, w);
          break;
        }
        case 'stub': { // drop it and twist a foot on it
          const u = k / a.dur;
          const w = bump(u, 0.15, 0.3, 0.8, 1);
          mixW('hipR', 0.25, Math.sin(k * 16) * 0.35, 0, w); mixW('kneeR', -0.25, 0, 0, w);
          mixW('neck', 0.35, 0, 0, w); mixW('spine', 0.45, 0, 0, w);
          mixW('shL', 0.6, 0, -0.3, bump(u, 0, 0.1, 0.2, 0.35)); mixW('elL', 0.2, 0, 0, bump(u, 0, 0.1, 0.2, 0.35));
          break;
        }
        // ---- okey ----
        case 'reach': { // reach to the middle of the table and pull the tile in
          const u = k / a.dur;
          const w = bump(u, 0, 0.35, 0.55, 1);
          mixW('shR', 1.3, -0.1, 0.12, w); mixW('elR', 0.15, 0, 0, w); mixW('spine', 0.5, 0, 0, w);
          break;
        }
        case 'flick': { // a quick flick onto the table to the right
          const u = k / a.dur;
          const w = bump(u, 0, 0.3, 0.5, 1);
          mixW('shR', 1.05, -0.4, 0.5, w); mixW('elR', 0.45, 0, 0, w); mixW('handR', -0.5 + u, 0, 0, w);
          break;
        }
        case 'slam': { // up… and down on the table
          const u = k / a.dur;
          mixW('shR', 2.5, 0, 0.25, bump(u, 0, 0.25, 0.35, 0.45));
          mixW('elR', 0.6, 0, 0, bump(u, 0, 0.25, 0.35, 0.45));
          mixW('shR', 1.15, 0, 0.1, bump(u, 0.35, 0.45, 0.7, 1)); mixW('elR', 0.1, 0, 0, bump(u, 0.35, 0.45, 0.7, 1));
          mixW('spine', 0.55, 0, 0, bump(u, 0.35, 0.45, 0.7, 1));
          break;
        }
        // ---- darts ----
        case 'dartThrow': { // the forearm snaps forward and follows through
          const u = k / a.dur;
          const snap = ss(0, 0.25, u);
          mixW('shR', 1.55 + snap * 0.1, 0.05, 0.12, 1 - ss(0.7, 1, u)); mixW('elR', lerp(2.2, 0.05, snap), 0, 0, 1 - ss(0.7, 1, u));
          mixW('handR', lerp(-0.7, 0.6, snap), 0, 0, 1 - ss(0.7, 1, u));
          mixW('spine', 0.38, 0, 0, bump(u, 0.1, 0.25, 0.5, 1));
          break;
        }
        case 'pull': { // reach out and pull the darts back
          const u = k / a.dur;
          mixW('shR', 1.45, 0, 0.08, bump(u, 0, 0.25, 0.75, 1)); mixW('elR', lerp(0.15, 0.9, ss(0.35, 0.7, u)), 0, 0, bump(u, 0, 0.25, 0.75, 1));
          mixW('spine', 0.45, 0, 0, bump(u, 0, 0.25, 0.75, 1));
          break;
        }
        case 'clap': {
          const s = Math.sin(k * 16);
          mix('shL', 1.15, 0, 0.35 + s * 0.22); mix('shR', 1.15, 0, -0.35 - s * 0.22); mix('elL', 0.5, 0.6, 0); mix('elR', 0.5, -0.6, 0);
          mix('neck', -0.35, 0, 0);
          break;
        }
        case 'faint': { // out like a light: chair and all, backwards
          const u = k / a.dur;
          const w = ss(0.02, 0.2, u);
          const fall = ss(0.1, 0.34, u) ** 1.6;
          mixW('shL', 0.4, 0, -1.7, w); mixW('shR', 0.4, 0, 1.7, w); mixW('elL', 0.3, 0, 0, w); mixW('elR', 0.3, 0, 0, w);
          mixW('neck', -0.7, 0, Math.sin(k * 5) * 0.12, w); mixW('spine', -0.1, 0, 0, w);
          bodyRot = [bodyRot[0] + fall * 1.25, 0, 0];
          bodyY += fall * 0.42;
          break;
        }
        default: if (TABLE_POSES[a.name]) TABLE_POSES[a.name](k / a.dur, k, mixW, bump, a.dir || 0); break;
      }
    }
    // Asleep: chin on the chest, shoulders down, breathing slowly.
    const z = this.dozeW || 0;
    if (z > 0.01 && !a) {
      const b = Math.sin(t * 1.3) * 0.05;
      P.spine[0] = lerp(P.spine[0], (this.seatKind === 'okey' ? 0.02 : 0.3) + b, z); P.neck[0] = lerp(P.neck[0], 0.55 + b, z); P.neck[2] = lerp(P.neck[2], 0.28, z); P.head[0] = lerp(P.head[0], 0.3, z);
      if (!this.seated) bodyRot = [lerp(bodyRot[0], -0.06, z), bodyRot[1], Math.sin(t * 0.7) * 0.05 * z];
    }
    // Tipsy: never quite upright.
    if (this.sway && !this.seated) bodyRot = [bodyRot[0] + Math.sin(t * 1.1) * 0.05 * this.sway, bodyRot[1], bodyRot[2] + Math.sin(t * 1.7) * 0.11 * this.sway];
    // Authoring convention: spine/neck/head +x = lean forward. Joints that point up need the opposite sign.
    ['spine', 'neck', 'head'].forEach((n) => { P[n][0] = -P[n][0]; });
    // At Okey heads don't drop toward the table (a long nose would hang over the tiles).
    const pitch = this.seated && this.seatKind === 'okey' ? Math.max(-0.25, this.lookPitch) : this.lookPitch;
    P.neck[0] += pitch * 0.4 * (1 - z); P.neck[1] += this.lookYaw * 0.45 * (1 - z);
    P.head[0] += pitch * 0.6 * (1 - z); P.head[1] += this.lookYaw * 0.55 * (1 - z);
    return { P, bodyY, bodyRot };
  }

  /**
   * Where the drink should be right now: `hand` 1 = in the right hand, 0 = at its resting spot
   * (the table when seated); `tilt` 1 = tipped to the mouth; `lift` 1 = raised to the mouth.
   */
  drinkState() {
    const a = this.action;
    const u = a ? a.t / a.dur : 0;
    if (this.seated) {
      if (a && a.name === 'sipSeated') return { hand: bump(u, 0.14, 0.2, 0.8, 0.86), tilt: bump(u, 0.38, 0.46, 0.56, 0.64), lift: bump(u, 0.22, 0.38, 0.62, 0.78) };
      return { hand: 0, tilt: 0, lift: 0 };
    }
    if (a && a.name === 'sip') return { hand: 1, tilt: bump(u, 0.28, 0.4, 0.6, 0.72), lift: bump(u, 0, 0.25, 0.75, 1) };
    if (a && a.name === 'receive') return { hand: 1, tilt: 0, lift: 0, receive: u };
    return { hand: 1, tilt: 0, lift: 0 };
  }

  /**
   * Where the cigarette is: `mouth` 1 = between the lips; `hand` 1 = in the left hand
   * (seated: 0 = resting in the ashtray). `lighter` = lighter in the right hand, `flame` = lit.
   */
  cigState() {
    const a = this.action;
    const u = a ? a.t / a.dur : 0;
    const name = a ? a.name : '';
    const out = { mouth: 0, hand: this.seated ? 0 : 1, lighter: 0, flame: 0 };
    if (name === 'light') {
      out.mouth = bump(u, 0.1, 0.2, 0.84, 0.96);
      out.hand = 1;
      out.lighter = bump(u, 0.18, 0.3, 0.8, 0.9);
      out.flame = bump(u, 0.42, 0.45, 0.74, 0.77);
    } else if (name === 'puff') out.mouth = bump(u, 0.12, 0.22, 0.48, 0.62);
    else if (name === 'puffSeated') { out.hand = bump(u, 0.08, 0.16, 0.84, 0.92); out.mouth = bump(u, 0.24, 0.34, 0.55, 0.66); }
    else if (name === 'cigFlick' || name === 'grind') out.hand = 1;
    else if (name === 'lightOther') { out.lighter = bump(u, 0.1, 0.25, 0.8, 0.92); out.flame = bump(u, 0.3, 0.33, 0.75, 0.78); }
    return out;
  }

  update(dt) {
    if (!this.j) return;
    this.time += dt;
    const t = this.time;
    this.peekW += ((this.peeking && this.seated ? 1 : 0) - this.peekW) * Math.min(1, dt * 7);
    if (this.action) {
      if (!this.hold || this.action.t < this.action.dur * 0.4) this.action.t += dt; // (held still for a picture: photo.js)
      if (this.action.t >= this.action.dur) this.action = null;
    }
    // Walk cycle frequency scales with speed. A foot touches down each time the
    // phase crosses π/2 + kπ (where the hips are at full stride and the body is lowest).
    if (this.speed > 0.15) {
      const before = Math.floor((this.walkPhase - Math.PI / 2) / Math.PI);
      this.walkPhase += dt * (4.2 + this.speed * 1.6);
      const after = Math.floor((this.walkPhase - Math.PI / 2) / Math.PI);
      if (after > before && this.grounded && !this.seated && this.onStep) this.onStep(after % 2 ? 'R' : 'L', this.speed);
    }
    // Landing after a jump.
    if (this.seated || this.grounded) {
      if (!this.seated && this.airTime > 0.18 && this.onLand) this.onLand(this.airTime);
      this.airTime = 0;
    } else this.airTime = (this.airTime || 0) + dt;

    const { P, bodyY, bodyRot } = this.targetPose(t);
    const k = 1 - Math.exp(-dt * (this.action ? 18 : 11));
    Object.entries(P).forEach(([name, [x, y, z]]) => {
      const j = this.j[name];
      if (!j) return;
      j.rotation.x += (x - j.rotation.x) * k;
      j.rotation.y += (y - j.rotation.y) * k;
      j.rotation.z += (z - j.rotation.z) * k;
    });
    // A hand turned over (y past a quarter turn) keeps its thumb on the inside: mirrored while edge-on.
    this.j.handL.scale.x = Math.cos(this.j.handL.rotation.y) < 0 ? -1 : 1;
    this.j.handR.scale.x = Math.cos(this.j.handR.rotation.y) < 0 ? -1 : 1;
    // Joints not in the pose relax to neutral.
    ['footL', 'footR', 'handL', 'handR'].forEach((n) => { if (!P[n]) { const j = this.j[n]; j.rotation.x *= 1 - k; j.rotation.y *= 1 - k; j.rotation.z *= 1 - k; } });
    const b = this.j.body;
    b.position.y += (bodyY - b.position.y) * k;
    b.rotation.x += (bodyRot[0] - b.rotation.x) * k;
    b.rotation.y += (bodyRot[1] - b.rotation.y) * k;
    b.rotation.z += (bodyRot[2] - b.rotation.z) * k;

    // Blink
    this.blinkAt -= dt;
    if (this.blinkAt <= 0) { this.blink = 0.14; this.blinkAt = 2 + Math.random() * 4; }
    this.blink = Math.max(0, this.blink - dt);
    this.dozeW = (this.dozeW || 0) + ((this.dozing ? 1 : 0) - (this.dozeW || 0)) * Math.min(1, dt * 3);
    const closed = this.blink > 0 || this.dozeW > 0.5 ? 1 : this.dozeW;
    this.eyes.forEach((e) => {
      // 0 = fully open (lid rolled back), 1 = closed (lid over the front of the eye)
      const shut = lerp(e.base, 1, closed);
      e.lid.rotation.x = lerp(0.95, -1.55, shut);
      e.pupil.position.x = clamp(this.lookYaw * -0.012, -0.01, 0.01) + (this.cfg.eyes === 'crazy' ? Math.sin(t * 3 + e.g.position.x * 50) * 0.006 : 0);
      e.pupil.position.y = clamp(this.lookPitch * 0.01, -0.008, 0.008);
    });

    // Lip flap while talking
    const talking = this.speaking || t < (this.voUntil || 0);
    const targetMouth = talking ?0.35 + Math.abs(Math.sin(t * 13) * Math.sin(t * 7.3)) * 1.1 : (this.action && this.action.name === 'laugh' ? 1.2 : 0.35);
    this.mouth.scale.y += (targetMouth - this.mouth.scale.y) * Math.min(1, dt * 20);

    // Hood spring chain: react to body motion and turning.
    if (this.hood && !this.hoodStill) {
      const pos = this.group.getWorldPosition(new THREE.Vector3());
      if (this.lastPos && dt > 0) {
        const v = pos.clone().sub(this.lastPos).divideScalar(dt);
        this.velocity.lerp(v, Math.min(1, dt * 10));
      }
      this.lastPos = pos;
      const yaw = this.group.rotation.y;
      const fwd = -(this.velocity.x * -Math.sin(yaw) + this.velocity.z * -Math.cos(yaw)); // + when moving forward
      const side = this.velocity.x * Math.cos(yaw) - this.velocity.z * Math.sin(yaw);
      const turn = this.lastYaw !== undefined ? wrap(yaw - this.lastYaw) / Math.max(dt, 1e-3) : 0;
      this.lastYaw = yaw;
      const bounce = this.j.body.position.y;
      this.hood.forEach((seg, i) => {
        const f = (i + 1) / this.hood.length;
        // Seated, the hood drapes down the back of the chair instead of flopping forward.
        const drape = this.seated ? 0.45 * f : 0;
        const targetX = seg.rest - clamp(fwd * 0.07, -0.5, 0.5) * (i === 0 ? 0.6 : 1) + bounce * 2 * f - drape;
        const targetZ = clamp(side * 0.09 + turn * 0.05, -0.6, 0.6) * f;
        const stiff = 120 - i * 12;
        const damp = 9;
        const steps = Math.max(1, Math.ceil(dt / 0.02));
        const h = dt / steps;
        for (let k = 0; k < steps; k++) {
          seg.vel += ((targetX - seg.angle) * stiff - seg.vel * damp) * h;
          seg.angle += seg.vel * h;
          seg.sideVel += ((targetZ - seg.side) * stiff - seg.sideVel * damp) * h;
          seg.side += seg.sideVel * h;
        }
        seg.joint.rotation.x = seg.angle;
        seg.joint.rotation.z = seg.side;
      });
    }
  }

  dispose() {
    if (this.body) this.body.dispose(); // phones (lite.js)
    this.disposeRig();
    if (this.imageTex) this.imageTex.dispose();
    if (this.tag && this.tag.material.map) this.tag.material.map.dispose();
    if (this.tag) this.tag.material.dispose();
  }
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ---------- Board tokens ----------
export function createToken(kind, color) {
  const g = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color, metalness: 0.75, roughness: 0.25 });
  const add = (geo, x = 0, y = 0, z = 0, rx = 0, rz = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z); o.rotation.x = rx; o.rotation.z = rz; o.castShadow = true;
    g.add(o); return o;
  };
  switch (kind) {
    case 'hat':
      add(Cyl(0.075, 0.075, 0.012, 20), 0, 0.006);
      add(Cyl(0.045, 0.05, 0.08, 20), 0, 0.05);
      break;
    case 'dog':
      add(Rounded(0.1, 0.045, 0.045, 2, 0.015), 0, 0.05);
      add(Rounded(0.05, 0.045, 0.045, 2, 0.015), -0.06, 0.085);
      [-0.035, 0.035].forEach((x) => [-0.015, 0.015].forEach((z) => add(Cyl(0.008, 0.008, 0.035, 6), x, 0.017, z)));
      add(Cyl(0.005, 0.005, 0.04, 6), 0.065, 0.08, 0, 0, 0.8);
      break;
    case 'ship':
      add(Rounded(0.13, 0.035, 0.06, 2, 0.012), 0, 0.02);
      add(Cyl(0.006, 0.006, 0.11, 6), 0, 0.09);
      add(new THREE.ConeGeometry(0.04, 0.08, 3), 0.015, 0.1, 0, 0, -Math.PI / 2);
      break;
    case 'boot':
      add(Rounded(0.05, 0.1, 0.05, 2, 0.012), 0.02, 0.05);
      add(Rounded(0.1, 0.035, 0.05, 2, 0.012), -0.005, 0.018);
      break;
    case 'iron':
      add(Cyl(0.01, 0.06, 0.05, 3), 0, 0.025);
      add(Ring3(0.025, 0.007, 6, 12, Math.PI), 0, 0.055, 0);
      break;
    case 'thimble':
      add(Cyl(0.035, 0.045, 0.09, 20), 0, 0.045);
      break;
    case 'cat':
      add(Ball(0.045, 14, 10), 0, 0.045);
      add(Ball(0.032, 14, 10), 0, 0.105);
      add(new THREE.ConeGeometry(0.012, 0.03, 4), -0.018, 0.14);
      add(new THREE.ConeGeometry(0.012, 0.03, 4), 0.018, 0.14);
      break;
    case 'car':
    default:
      add(Rounded(0.12, 0.035, 0.065, 2, 0.012), 0, 0.03);
      add(Rounded(0.06, 0.03, 0.055, 2, 0.01), -0.005, 0.06);
      [-0.04, 0.04].forEach((x) => [-0.035, 0.035].forEach((z) => add(Cyl(0.016, 0.016, 0.012, 12), x, 0.016, z, Math.PI / 2)));
      break;
  }
  return g;
}
