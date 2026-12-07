import * as THREE from 'three';

/**
 * Caricatured, customizable character. Faces -Z (same as an unrotated camera).
 * Body units are scaled by AVATAR_SCALE; hips sit at y = 0.9 body units.
 *
 * Rig: hips -> spine -> neck -> head (+ jaw), shoulders -> elbows -> wrists -> fingers,
 * hips -> knees -> sneakers. Arms are posed with a small two-bone IK so gestures
 * (shaking dice, throwing, cheering) can be described as hand targets.
 */
export const AVATAR_SCALE = 0.9;
export const STAND_EYE = 1.6;
export const SEAT_HIP = 0.52; // world height of hips when seated

export const AVATAR_OPTIONS = {
  skin: ['#ffe0c4', '#f6c9a3', '#e8b088', '#c98b5e', '#8d5524', '#5c3a1e'],
  hair: ['none', 'short', 'long', 'mohawk', 'buzz', 'wild'],
  hat: ['hood', 'none', 'cap', 'beanie', 'tophat', 'crown'],
  nose: ['long', 'hook', 'potato', 'pointy', 'button'],
  beard: ['full', 'goatee', 'mustache', 'none'],
  body: ['lanky', 'chubby', 'buff'],
  token: ['car', 'hat', 'dog', 'ship', 'boot', 'iron', 'thimble', 'cat'],
};

export const DEFAULT_AVATAR = {
  skin: '#f6c9a3', shirt: '#c62828', pants: '#8e1b1b', hairColor: '#b0aca6', shoes: '#c62828',
  hair: 'none', hat: 'hood', nose: 'long', beard: 'full', body: 'lanky', glasses: false, token: 'car',
};

const ARM_UPPER = 0.32;
const ARM_LOWER = 0.42; // elbow -> palm centre
const SHOULDER_Y = 0.55; // above the hips, in spine space
const SHOULDER_X = 0.215;

const mat = (color, roughness = 0.8) => new THREE.MeshStandardMaterial({ color, roughness });
const clamp = THREE.MathUtils.clamp;
const smooth = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
const lerp = THREE.MathUtils.lerp;

function mesh(geo, material, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, shadow = true } = {}) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.scale.set(sx, sy, sz);
  m.castShadow = shadow;
  return m;
}

/** Tube along a curve whose radius follows radiusAt(t). */
function taperTube(curve, radiusAt, segments = 40, radial = 14) {
  const frames = curve.computeFrenetFrames(segments, false);
  const pos = [];
  const idx = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const p = curve.getPointAt(t);
    const r = radiusAt(t);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const n = frames.normals[i].clone().multiplyScalar(Math.cos(a)).add(frames.binormals[i].clone().multiplyScalar(Math.sin(a)));
      pos.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
    }
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j, b = a + radial + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Fluffy blob: a sphere with smooth lumpy noise (beards, brows, pom-poms). */
function fluff(radius, jitter = 0.18, detail = 2, seed = 1) {
  const seg = 10 + detail * 6;
  const g = new THREE.SphereGeometry(radius, seg + 4, seg);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  const k = 5 + (seed % 3);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const n = Math.sin(v.x * k + seed) * Math.sin(v.y * (k + 2) + seed * 1.7) * Math.sin(v.z * (k + 1) + seed * 0.6)
      + 0.5 * Math.sin(v.x * k * 2.3 + seed * 3) * Math.sin(v.y * k * 2.1 + seed) * Math.sin(v.z * k * 1.9);
    v.multiplyScalar(radius * (1 + jitter * n));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/** Lathe-built nose pointing to -Z, bent downwards (droop) toward the tip. */
function noseGeometry(kind) {
  const spec = {
    long: { L: 0.34, base: 0.055, mid: 0.045, tip: 0.062, droop: 0.42 },
    hook: { L: 0.24, base: 0.05, mid: 0.042, tip: 0.05, droop: 0.95 },
    potato: { L: 0.13, base: 0.06, mid: 0.075, tip: 0.09, droop: 0.15 },
    pointy: { L: 0.27, base: 0.05, mid: 0.032, tip: 0.016, droop: 0.06 },
    button: { L: 0.07, base: 0.04, mid: 0.045, tip: 0.045, droop: 0 },
  }[kind] || { L: 0.34, base: 0.055, mid: 0.045, tip: 0.062, droop: 0.42 };
  const { L, base, mid, tip, droop } = spec;
  const pts = [
    new THREE.Vector2(0.0001, -0.02),
    new THREE.Vector2(base, 0),
    new THREE.Vector2(mid, L * 0.45),
    new THREE.Vector2((mid + tip) / 2, L * 0.72),
    new THREE.Vector2(tip, L - tip * 0.9),
    new THREE.Vector2(tip * 0.75, L - tip * 0.25),
    new THREE.Vector2(0.0001, L),
  ];
  const g = new THREE.LatheGeometry(new THREE.SplineCurve(pts).getPoints(28), 20);
  g.rotateX(-Math.PI / 2); // +Y -> -Z
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const s = clamp(-p.getZ(i) / L, 0, 1);
    p.setY(i, p.getY(i) - droop * L * s * s);
  }
  g.computeVertexNormals();
  return { geo: g, L, droop, tip };
}

function makeNameTexture(name, color, speaking) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.font = '700 54px "Fredoka", "Segoe UI", system-ui, sans-serif';
  const w = Math.min(500, g.measureText(name).width + 70);
  g.fillStyle = speaking ? 'rgba(46,160,67,0.92)' : 'rgba(15,18,28,0.78)';
  const x = (512 - w) / 2;
  g.beginPath();
  g.roundRect(x, 20, w, 88, 44);
  g.fill();
  if (color) { g.fillStyle = color; g.beginPath(); g.arc(x + 40, 64, 14, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(name, 256 + (color ? 14 : 0), 66, 420);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Damped spring for secondary motion (hood tip, nose wobble). */
class Spring {
  constructor(k = 60, d = 8) { this.x = 0; this.v = 0; this.k = k; this.d = d; }
  step(target, dt) {
    this.v += ((target - this.x) * this.k - this.v * this.d) * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

export class Avatar {
  constructor(cfg = DEFAULT_AVATAR, { name = '', showName = true } = {}) {
    this.group = new THREE.Group();
    this.body = new THREE.Group();
    this.body.scale.setScalar(AVATAR_SCALE);
    this.group.add(this.body);
    this.cfg = { ...DEFAULT_AVATAR };
    this.name = name;
    this.tagColor = null;
    this.speaking = false;
    this.seated = false;
    this.walkPhase = 0;
    this.walkAmt = 0;
    this.headYaw = 0;
    this.headPitch = 0;
    this.imageTex = null;
    this.time = Math.random() * 100;
    this.nextBlink = 1 + Math.random() * 3;
    this.blink = 0;
    this.gesture = null;
    this.handPose = null; // smoothed arm targets
    this.tailSpring = [new Spring(40, 6), new Spring(40, 6)];
    this.noseSpring = new Spring(140, 7);
    this.prevPos = null;
    this.lastVel = new THREE.Vector3();

    this.mats = {
      skin: mat(this.cfg.skin, 0.65), noseTip: mat(this.cfg.skin, 0.6), shirt: mat(this.cfg.shirt, 0.9),
      cuff: mat(this.cfg.shirt, 1), pants: mat(this.cfg.pants, 0.9), hair: mat(this.cfg.hairColor, 1),
      shoe: mat(this.cfg.shoes, 0.7), sole: mat('#eeeae2', 0.6), dark: mat('#1a1414', 0.4), white: mat('#ffffff', 0.4),
      mouth: mat('#3a1010', 0.8), sock: mat('#f2f2f2', 1), fur: mat('#f4f1ea', 1),
      gold: new THREE.MeshStandardMaterial({ color: '#ffc107', metalness: 0.7, roughness: 0.3 }),
      glass: new THREE.MeshStandardMaterial({ color: '#bfe3ff', transparent: true, opacity: 0.35, roughness: 0.1, metalness: 0.2 }),
      hood: new THREE.MeshStandardMaterial({ color: this.cfg.shirt, roughness: 0.95, side: THREE.DoubleSide }),
    };

    this.buildLegs();
    this.spine = new THREE.Group();
    this.spine.position.y = 0.9;
    this.body.add(this.spine);
    this.torsoGroup = new THREE.Group();
    this.spine.add(this.torsoGroup);

    // Picture printed on the hoodie front.
    this.print = new THREE.Mesh(
      new THREE.PlaneGeometry(0.2, 0.2),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, transparent: true }),
    );
    this.print.rotation.y = Math.PI;
    this.print.visible = false;
    this.spine.add(this.print);

    this.buildArms();
    this.buildHead();

    if (showName) {
      this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: true, transparent: true }));
      this.tag.scale.set(1.0, 0.25, 1);
      this.tag.position.y = 2.3;
      this.group.add(this.tag);
      this.refreshTag();
    }

    this.setConfig(cfg);
  }

  // ---------------- construction ----------------
  buildLegs() {
    this.pelvis = mesh(new THREE.SphereGeometry(0.17, 18, 12), this.mats.pants, { y: 0.9, sy: 0.7, sz: 0.85 });
    this.body.add(this.pelvis);
    this.legs = [-0.095, 0.095].map((x) => {
      const thigh = new THREE.Group();
      thigh.position.set(x, 0.9, 0);
      thigh.add(mesh(new THREE.CapsuleGeometry(0.058, 0.36, 4, 10), this.mats.pants, { y: -0.22 }));
      const shin = new THREE.Group();
      shin.position.y = -0.45;
      shin.add(mesh(new THREE.CapsuleGeometry(0.05, 0.34, 4, 10), this.mats.pants, { y: -0.2 }));
      shin.add(mesh(new THREE.CylinderGeometry(0.047, 0.05, 0.1, 12), this.mats.sock, { y: -0.4 }));
      // Sneaker: rounded upper, chunky sole, two side stripes, laces.
      const shoe = new THREE.Group();
      shoe.position.set(0, -0.47, -0.06);
      shoe.add(mesh(new THREE.CapsuleGeometry(0.068, 0.2, 6, 14), this.mats.shoe, { rx: Math.PI / 2, y: 0.02, sx: 1.05, sz: 0.62 }));
      shoe.add(mesh(new THREE.CapsuleGeometry(0.074, 0.22, 4, 14), this.mats.sole, { rx: Math.PI / 2, y: -0.02, sx: 1.08, sz: 0.25 }));
      [-1, 1].forEach((side) => [0, 1].forEach((k) => {
        shoe.add(mesh(new THREE.BoxGeometry(0.004, 0.06, 0.016), this.mats.sole, { x: side * 0.072, y: 0.025, z: -0.02 + k * 0.045, rx: 0.5, shadow: false }));
      }));
      [0, 1, 2].forEach((k) => shoe.add(mesh(new THREE.BoxGeometry(0.06, 0.008, 0.012), this.mats.sole, { y: 0.062, z: -0.05 - k * 0.03, shadow: false })));
      shin.add(shoe);
      thigh.add(shin);
      this.body.add(thigh);
      return { thigh, shin, shoe };
    });
  }

  buildTorso() {
    const g = this.torsoGroup;
    this.clear(g);
    const body = this.cfg.body;
    const belly = body === 'chubby' ? 1.32 : 1;
    const chest = body === 'buff' ? 1.22 : 1;
    const depth = 0.78 * (body === 'chubby' ? 1.12 : 1);
    const prof = [
      [0.16, -0.06], [0.19, 0.02], [0.21 * belly, 0.16], [0.205 * Math.max(belly * 0.95, chest), 0.32],
      [0.2 * chest, 0.45], [0.17 * chest, 0.55], [0.1, 0.62], [0.06, 0.64],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    g.add(mesh(new THREE.LatheGeometry(new THREE.SplineCurve(prof).getPoints(24), 22), this.mats.shirt, { sz: depth }));
    // Ribbed waistband, kangaroo pocket, drawstrings, collar.
    g.add(mesh(new THREE.TorusGeometry(0.168, 0.022, 8, 24), this.mats.cuff, { rx: Math.PI / 2, y: -0.035, sy: depth }));
    const front = -0.205 * belly * depth;
    g.add(mesh(new THREE.BoxGeometry(0.24, 0.11, 0.02), this.mats.cuff, { y: 0.13, z: front + 0.004, rx: -0.1 }));
    [-0.035, 0.035].forEach((x) => g.add(mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.16, 6), this.mats.sole, { x, y: 0.5, z: -0.125 * chest, rx: -0.35 })));
    g.add(mesh(new THREE.TorusGeometry(0.085, 0.03, 8, 20), this.mats.cuff, { rx: Math.PI / 2, y: 0.62 }));
    this.print.position.set(0, 0.34, -0.205 * Math.max(belly * 0.95, chest) * depth - 0.012);
    this.print.scale.setScalar(body === 'buff' ? 1.15 : 1);
  }

  buildArms() {
    this.arms = [-1, 1].map((side) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * SHOULDER_X, SHOULDER_Y, 0);
      shoulder.add(mesh(new THREE.SphereGeometry(0.068, 14, 10), this.mats.shirt));
      shoulder.add(mesh(new THREE.CapsuleGeometry(0.056, 0.24, 4, 10), this.mats.shirt, { y: -0.16 }));
      const elbow = new THREE.Group();
      elbow.position.y = -ARM_UPPER;
      elbow.add(mesh(new THREE.CapsuleGeometry(0.05, 0.22, 4, 10), this.mats.shirt, { y: -0.13 }));
      elbow.add(mesh(new THREE.CylinderGeometry(0.052, 0.046, 0.05, 12), this.mats.cuff, { y: -0.27 }));
      const wrist = new THREE.Group();
      wrist.position.y = -0.3;
      // Oversized hand: palm + four fingers + thumb. Palm faces the body.
      const hand = new THREE.Group();
      hand.scale.setScalar(1.4);
      hand.add(mesh(new THREE.SphereGeometry(0.05, 14, 10), this.mats.skin, { y: -0.05, sx: 0.55, sy: 1.05, sz: 1 }));
      const fingers = [-0.027, -0.009, 0.009, 0.027].map((z, k) => {
        const f = new THREE.Group();
        f.position.set(0, -0.095, z);
        const len = [0.058, 0.066, 0.062, 0.05][k];
        f.add(mesh(new THREE.CapsuleGeometry(0.0105, len, 3, 8), this.mats.skin, { y: -len / 2 - 0.005 }));
        hand.add(f);
        return f;
      });
      const thumb = new THREE.Group();
      thumb.position.set(-side * 0.012, -0.045, -0.035);
      thumb.rotation.set(0.7, 0, -side * 0.5);
      thumb.add(mesh(new THREE.CapsuleGeometry(0.012, 0.045, 3, 8), this.mats.skin, { y: -0.03 }));
      hand.add(thumb);
      const palm = new THREE.Object3D();
      palm.position.set(-side * 0.03, -0.075, 0);
      hand.add(palm);
      wrist.add(hand);
      elbow.add(wrist);
      shoulder.add(elbow);
      this.spine.add(shoulder);
      return { side, shoulder, elbow, wrist, hand, fingers, thumb, palm, curl: 0 };
    });
  }

  buildHead() {
    this.neck = new THREE.Group();
    this.neck.position.set(0, 0.6, -0.02);
    this.spine.add(this.neck);
    this.neck.add(mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.12, 12), this.mats.skin, { y: 0.04 }));
    this.head = new THREE.Group();
    this.head.position.set(0, 0.2, -0.03);
    this.neck.add(this.head);
    this.head.add(mesh(new THREE.SphereGeometry(0.2, 28, 20), this.mats.skin, { sx: 0.95, sy: 1.1, sz: 1 }));

    // Ears
    [-1, 1].forEach((s) => this.head.add(mesh(new THREE.SphereGeometry(0.055, 12, 10), this.mats.skin, { x: s * 0.19, z: 0.01, sx: 0.45, sz: 0.75, ry: s * 0.3 })));

    // Eyes (with lids that blink) and bushy brows
    this.eyes = [-1, 1].map((s) => {
      const eye = new THREE.Group();
      eye.position.set(s * 0.068, 0.045, -0.165);
      eye.add(mesh(new THREE.SphereGeometry(0.033, 14, 10), this.mats.white, { sz: 0.6, shadow: false }));
      const pupil = mesh(new THREE.SphereGeometry(0.016, 10, 8), this.mats.dark, { z: -0.018, shadow: false });
      eye.add(pupil);
      const lid = mesh(new THREE.SphereGeometry(0.036, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), this.mats.skin, { rx: -1.4, shadow: false });
      eye.add(lid);
      this.head.add(eye);
      return { eye, pupil, lid };
    });
    this.brows = [-1, 1].map((s) => {
      const b = mesh(fluff(0.03, 0.25, 1, s + 3), this.mats.hair, { x: s * 0.07, y: 0.1, z: -0.17, sx: 1.9, sy: 0.7, sz: 0.8, rz: s * -0.18 });
      this.head.add(b);
      return b;
    });

    // Jaw: mouth + lower beard move together when talking.
    this.jaw = new THREE.Group();
    this.jaw.position.set(0, -0.06, -0.06);
    this.head.add(this.jaw);
    this.mouth = mesh(new THREE.SphereGeometry(0.045, 14, 8), this.mats.mouth, { y: -0.04, z: -0.105, sx: 1.2, sy: 0.35, sz: 0.4, shadow: false });
    this.jaw.add(this.mouth);

    this.noseGroup = new THREE.Group();
    this.noseGroup.position.set(0, 0.0, -0.17);
    this.head.add(this.noseGroup);
    this.beardGroup = new THREE.Group();
    this.jaw.add(this.beardGroup);
    this.staticBeard = new THREE.Group();
    this.head.add(this.staticBeard);
    this.hairGroup = new THREE.Group();
    this.hatGroup = new THREE.Group();
    this.glassesGroup = new THREE.Group();
    this.head.add(this.hairGroup, this.hatGroup, this.glassesGroup);
  }

  clear(group) {
    while (group.children.length) {
      const c = group.children.pop();
      c.traverse((o) => o.geometry && o.geometry.dispose());
    }
  }

  buildNose() {
    const g = this.noseGroup;
    this.clear(g);
    const { geo, L, droop, tip } = noseGeometry(this.cfg.nose);
    g.add(mesh(geo, this.mats.skin));
    // Rosy tip
    const tz = -(L - tip * 0.7);
    const ty = -droop * L * ((L - tip * 0.7) / L) ** 2;
    g.add(mesh(new THREE.SphereGeometry(tip * 0.95, 14, 10), this.mats.noseTip, { y: ty, z: tz }));
    // Nostrils
    [-1, 1].forEach((s) => g.add(mesh(new THREE.SphereGeometry(tip * 0.3, 8, 6), this.mats.mouth, { x: s * tip * 0.45, y: ty - tip * 0.62, z: tz + tip * 0.35, shadow: false })));
  }

  buildBeard() {
    this.clear(this.beardGroup);
    this.clear(this.staticBeard);
    const m = this.mats.hair;
    const kind = this.cfg.beard;
    if (kind === 'full') {
      // Cheeks (static) + chin mass + long point (on the jaw so it moves when talking)
      [-1, 1].forEach((s) => {
        this.staticBeard.add(mesh(fluff(0.09, 0.22, 2, s + 10), m, { x: s * 0.13, y: -0.06, z: -0.07, sx: 0.7, sy: 1.1, sz: 0.9 }));
      });
      this.beardGroup.add(mesh(fluff(0.13, 0.2, 2, 4), m, { y: -0.08, z: -0.06, sx: 1.25, sz: 0.85 }));
      this.beardGroup.add(mesh(fluff(0.1, 0.24, 2, 5), m, { y: -0.2, z: -0.06, sy: 1.2, sz: 0.75 }));
      this.beardGroup.add(mesh(fluff(0.06, 0.3, 1, 6), m, { y: -0.31, z: -0.04, sx: 0.9, sy: 1.3, sz: 0.7 }));
      this.addMustache(0.065);
    } else if (kind === 'goatee') {
      this.beardGroup.add(mesh(fluff(0.05, 0.22, 1, 7), m, { y: -0.1, z: -0.1, sx: 0.9, sy: 1.5, sz: 0.7 }));
      this.addMustache(0.045);
    } else if (kind === 'mustache') {
      this.addMustache(0.06);
    }
  }

  addMustache(size) {
    [-1, 1].forEach((s) => {
      const geo = new THREE.CapsuleGeometry(size * 0.38, size * 1.4, 4, 8);
      this.staticBeard.add(mesh(geo, this.mats.hair, { x: s * size * 0.9, y: -0.07, z: -0.175, rz: s * 1.15, sz: 0.7 }));
    });
  }

  buildHair() {
    const g = this.hairGroup;
    this.clear(g);
    const m = this.mats.hair;
    const covered = ['hood', 'beanie', 'tophat'].includes(this.cfg.hat);
    const shell = (r, thetaLen, opts) => mesh(new THREE.SphereGeometry(r, 24, 14, 0, Math.PI * 2, 0, thetaLen), m, opts);
    switch (this.cfg.hair) {
      case 'short':
        if (!covered) g.add(shell(0.205, 1.25, { y: 0.02, sx: 0.97, sy: 1.12, rx: 0.25 }));
        break;
      case 'buzz':
        if (!covered) g.add(shell(0.202, 1.05, { y: 0.02, sx: 0.96, sy: 1.11, rx: 0.2 }));
        break;
      case 'long':
        if (!covered) g.add(shell(0.21, 1.3, { y: 0.02, sx: 0.98, sy: 1.12, rx: 0.3 }));
        g.add(mesh(fluff(0.15, 0.15, 1, 8), m, { y: -0.12, z: 0.12, sx: 1.25, sy: 1.5, sz: 0.6 }));
        break;
      case 'mohawk':
        if (!covered) for (let k = 0; k < 6; k++) g.add(mesh(new THREE.ConeGeometry(0.03, 0.14, 6), m, { y: 0.21 + Math.sin((k / 5) * Math.PI) * 0.03, z: -0.12 + k * 0.05, rx: -0.4 + k * 0.16 }));
        break;
      case 'wild':
        [-1, 1].forEach((s) => {
          for (let k = 0; k < 4; k++) g.add(mesh(fluff(0.06, 0.35, 1, k + s * 7 + 20), m, { x: s * (0.19 + k * 0.012), y: 0.06 - k * 0.05, z: 0.04 + k * 0.02, sx: 1.4 }));
        });
        if (!covered) g.add(mesh(fluff(0.08, 0.4, 1, 99), m, { y: 0.22, z: 0.05, sx: 1.2 }));
        break;
      default: break;
    }
  }

  buildHat() {
    const g = this.hatGroup;
    this.clear(g);
    this.tail = null;
    const hm = this.mats.shirt;
    switch (this.cfg.hat) {
      case 'hood': {
        // Shell around the head with an opening for the face…
        const open = 2.2;
        const shell = new THREE.Mesh(new THREE.SphereGeometry(0.235, 30, 18, Math.PI * 1.5 + open / 2, Math.PI * 2 - open, 0, Math.PI * 0.8), this.mats.hood);
        shell.scale.set(1.02, 1.12, 1.05);
        shell.position.y = 0.015;
        shell.castShadow = true;
        g.add(shell);
        // …and a long tapering tip that flops back and down, with a pom-pom.
        const tail = new THREE.Group();
        tail.position.set(0, 0.2, 0.06);
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, -0.06, -0.02), new THREE.Vector3(0.0, 0.12, 0.1), new THREE.Vector3(0.02, 0.13, 0.28),
          new THREE.Vector3(0.05, -0.04, 0.4), new THREE.Vector3(0.08, -0.3, 0.43), new THREE.Vector3(0.1, -0.62, 0.38),
        ]);
        tail.add(mesh(taperTube(curve, (t) => 0.17 * (1 - t) ** 1.35 + 0.022), hm));
        const end = curve.getPointAt(1);
        tail.add(mesh(fluff(0.075, 0.28, 2, 21), this.mats.fur, { x: end.x, y: end.y - 0.04, z: end.z }));
        g.add(tail);
        this.tail = tail;
        break;
      }
      case 'cap': {
        g.add(mesh(new THREE.SphereGeometry(0.215, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), hm, { y: 0.1, sy: 0.85 }));
        g.add(mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.015, 24, 1, false, Math.PI * 0.5, Math.PI), hm, { y: 0.11, z: -0.16, sz: 1.2, rx: -0.1 }));
        g.add(mesh(new THREE.SphereGeometry(0.018, 8, 6), hm, { y: 0.285 }));
        break;
      }
      case 'beanie': {
        g.add(mesh(new THREE.SphereGeometry(0.222, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), hm, { y: 0.05, sy: 1.05 }));
        g.add(mesh(new THREE.TorusGeometry(0.21, 0.035, 8, 26), hm, { rx: Math.PI / 2, y: 0.06 }));
        g.add(mesh(fluff(0.07, 0.3, 2, 31), this.mats.fur, { y: 0.3 }));
        break;
      }
      case 'tophat': {
        const black = this.mats.dark;
        g.add(mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.025, 28), black, { y: 0.2 }));
        g.add(mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.42, 28), black, { y: 0.42 }));
        g.add(mesh(new THREE.CylinderGeometry(0.192, 0.192, 0.06, 28), mat('#b71c1c'), { y: 0.25 }));
        break;
      }
      case 'crown': {
        g.add(mesh(new THREE.CylinderGeometry(0.2, 0.19, 0.1, 20, 1, true), this.mats.gold, { y: 0.23 }));
        for (let k = 0; k < 7; k++) {
          const a = (k / 7) * Math.PI * 2;
          g.add(mesh(new THREE.ConeGeometry(0.035, 0.11, 6), this.mats.gold, { x: Math.cos(a) * 0.19, y: 0.33, z: Math.sin(a) * 0.19 }));
          g.add(mesh(new THREE.SphereGeometry(0.018, 8, 6), mat(['#e53935', '#1e88e5', '#43a047'][k % 3], 0.2), { x: Math.cos(a) * 0.2, y: 0.24, z: Math.sin(a) * 0.2 }));
        }
        break;
      }
      default: break;
    }
  }

  buildGlasses() {
    const g = this.glassesGroup;
    this.clear(g);
    if (!this.cfg.glasses) return;
    [-1, 1].forEach((s) => {
      g.add(mesh(new THREE.TorusGeometry(0.042, 0.007, 8, 22), this.mats.dark, { x: s * 0.07, y: 0.045, z: -0.2 }));
      g.add(mesh(new THREE.CircleGeometry(0.04, 20), this.mats.glass, { x: s * 0.07, y: 0.045, z: -0.201, ry: Math.PI, shadow: false }));
      g.add(mesh(new THREE.BoxGeometry(0.006, 0.006, 0.16), this.mats.dark, { x: s * 0.175, y: 0.05, z: -0.12 }));
    });
    g.add(mesh(new THREE.TorusGeometry(0.02, 0.006, 6, 10, Math.PI), this.mats.dark, { y: 0.05, z: -0.205 }));
  }

  // ---------------- config ----------------
  setName(name) {
    if (name === this.name) return;
    this.name = name;
    this.refreshTag();
  }
  setTagColor(color) {
    if (color === this.tagColor) return;
    this.tagColor = color;
    this.refreshTag();
  }
  setSpeaking(on) {
    if (on === this.speaking) return;
    this.speaking = on;
    this.refreshTag();
  }
  refreshTag() {
    if (!this.tag) return;
    const old = this.tag.material.map;
    this.tag.material.map = makeNameTexture(this.name || '', this.tagColor, this.speaking);
    this.tag.material.needsUpdate = true;
    if (old) old.dispose();
  }

  /** Returns true if the shape changed (not just colours). */
  setConfig(cfg) {
    const prev = this.cfg;
    this.cfg = { ...DEFAULT_AVATAR, ...cfg };
    const c = this.cfg;
    this.mats.skin.color.set(c.skin);
    this.mats.noseTip.color.set(c.skin).lerp(new THREE.Color('#e0604f'), 0.28);
    this.mats.shirt.color.set(c.shirt);
    this.mats.hood.color.set(c.shirt);
    this.mats.cuff.color.set(c.shirt).multiplyScalar(0.72);
    this.mats.pants.color.set(c.pants);
    this.mats.hair.color.set(c.hairColor);
    this.mats.shoe.color.set(c.shoes);
    const changed = (k) => !this.built || prev[k] !== c[k];
    let shape = false;
    if (changed('body')) { this.buildTorso(); shape = true; }
    if (changed('nose')) { this.buildNose(); shape = true; }
    if (changed('beard')) { this.buildBeard(); shape = true; }
    if (changed('hair') || changed('hat')) { this.buildHair(); shape = true; }
    if (changed('hat')) { this.buildHat(); shape = true; }
    if (changed('glasses')) { this.buildGlasses(); shape = true; }
    this.built = true;
    return shape;
  }

  setImage(dataUrl) {
    if (this.imageTex) { this.imageTex.dispose(); this.imageTex = null; }
    if (!dataUrl) { this.print.visible = false; return; }
    const tex = new THREE.TextureLoader().load(dataUrl);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.imageTex = tex;
    this.print.material.map = tex;
    this.print.material.needsUpdate = true;
    this.print.visible = true;
  }

  setSeated(on) {
    if (on === this.seated) return;
    this.seated = on;
    this.body.position.y = on ? SEAT_HIP - 0.9 * AVATAR_SCALE : 0;
    this.handPose = null;
  }

  // ---------------- gestures ----------------
  /** Shake the dice in cupped hands, blow on them, then throw. onRelease fires at the moment of release. */
  playRoll(onRelease) {
    if (this.gesture && this.gesture.type === 'roll' && !this.gesture.released && this.gesture.onRelease) this.gesture.onRelease();
    this.gesture = { type: 'roll', t: 0, dur: 2.05, release: 1.4, onRelease, released: false };
  }

  /** Short one-shot reactions: 'cheer', 'facepalm', 'rub', 'wave', 'hop'. */
  emote(type) {
    if (this.gesture && this.gesture.type === 'roll') return;
    const dur = { cheer: 1.8, facepalm: 1.6, rub: 1.4, wave: 1.6, hop: 0.7 }[type];
    if (dur) this.gesture = { type, t: 0, dur };
  }

  get rolling() { return Boolean(this.gesture && this.gesture.type === 'roll'); }

  /** World position of the dice while they're held (between the palms). */
  palmWorld(out = new THREE.Vector3()) {
    const a = this.arms[1].palm.getWorldPosition(new THREE.Vector3());
    const b = this.arms[0].palm.getWorldPosition(new THREE.Vector3());
    const lk = this.gesture && this.gesture.type === 'roll' ? 1 - smooth((this.gesture.t - 1.0) / 0.2) : 1;
    return out.copy(a).lerp(b, 0.5 * lk);
  }

  // ---------------- animation ----------------
  /** Two-bone IK: aim the palm at (dx, dy, dz) relative to the shoulder (spine space, body units). */
  solveArm(arm, dx, dy, dz, wristPitch = 0) {
    const D = clamp(Math.hypot(dx, dy, dz), 0.12, ARM_UPPER + ARM_LOWER - 0.002);
    const F = -dz, U = dy;
    const phi = Math.atan2(F, -U); // 0 = hanging straight down, + = forward
    const cosA = clamp((ARM_UPPER ** 2 + D ** 2 - ARM_LOWER ** 2) / (2 * ARM_UPPER * D), -1, 1);
    const cosB = clamp((ARM_UPPER ** 2 + ARM_LOWER ** 2 - D ** 2) / (2 * ARM_UPPER * ARM_LOWER), -1, 1);
    arm.shoulder.rotation.set(phi - Math.acos(cosA), 0, Math.asin(clamp(dx / D, -1, 1)));
    arm.elbow.rotation.set(Math.PI - Math.acos(cosB), 0, 0);
    arm.wrist.rotation.set(wristPitch, 0, 0);
  }

  setCurl(arm, curl) {
    arm.curl = curl;
    arm.fingers.forEach((f, k) => { f.rotation.z = -arm.side * curl * (1.35 + k * 0.05); });
    arm.thumb.rotation.z = -arm.side * (0.5 + curl * 0.6);
  }

  /** Hand targets for the current pose, relative to each shoulder: [dx, dy, dz, wrist, curl]. */
  poseTargets(dt) {
    const g = this.gesture;
    const t = this.time;
    const sx = SHOULDER_X;
    let R, L;
    let lean = 0, headNod = 0, bounce = 0;
    if (this.seated) {
      const drum = Math.sin(t * 0.9) > 0.85 ? 0.35 + Math.sin(t * 24) * 0.3 : 0.35;
      R = [-0.04, -0.22, -0.58, 0.35, drum];
      L = [0.04, -0.22, -0.58, 0.35, 0.35];
    } else {
      const sw = Math.sin(this.walkPhase) * this.walkAmt;
      R = [0.03, -0.7 + Math.sin(t * 1.3) * 0.01, -0.06 - sw * 0.3, 0.1, 0.25];
      L = [-0.03, -0.7 + Math.sin(t * 1.3 + 1) * 0.01, -0.06 + sw * 0.3, 0.1, 0.25];
    }
    if (g) {
      const T = g.t;
      const base = this.seated ? -0.1 : 0.05;
      const fw = this.seated ? -0.46 : -0.38;
      const mix = (arr, target, k) => arr.map((v, i) => (i < target.length ? lerp(v, target[i], k) : v));
      if (g.type === 'roll') {
        // 0–.25 reach & scoop · .2–1.1 shake · .82–1.0 blow · 1.05–1.3 wind back · 1.3–1.45 throw · settle
        const reach = smooth(T / 0.25);
        const shaking = T > 0.2 && T < 1.12 ? smooth((T - 0.2) / 0.15) * (1 - smooth((T - 0.98) / 0.14)) : 0;
        const amp = 0.065 * shaking * (0.75 + 0.25 * Math.sin(T * 7));
        const sh = Math.sin(T * 2 * Math.PI * 7.5) * amp;
        const shz = Math.cos(T * 2 * Math.PI * 7.5) * amp * 0.35;
        const cup = [-sx * 0.75, base + 0.12 + sh, fw + 0.06 + shz];
        const windBack = smooth((T - 1.05) / 0.25) * (1 - smooth((T - 1.3) / 0.12));
        const fling = smooth((T - 1.3) / 0.14);
        const settle = smooth((T - 1.6) / 0.45);
        const throwR = [-sx * 0.55, base + 0.1 + windBack * 0.2 - fling * 0.14, fw + 0.06 + windBack * 0.24 - fling * 0.3];
        const k = Math.min(reach, 1 - settle);
        R = mix(R, T < 1.05 ? cup : throwR, k);
        R[3] = lerp(R[3], T < 1.3 ? 0.6 + sh * 3 : -0.5, k);
        R[4] = lerp(R[4], T < 1.36 ? 0.85 : 0.0, k);
        // Left hand cups over the right while shaking, then drops back.
        const lk = reach * (1 - smooth((T - 1.0) / 0.2));
        L = mix(L, [sx * 0.75 - 0.02, base + 0.16 + sh, fw + 0.06 + shz], lk);
        L[3] = lerp(L[3], 0.7, lk);
        L[4] = lerp(L[4], 0.75, lk);
        headNod = smooth((T - 0.82) / 0.1) * (1 - smooth((T - 1.0) / 0.1)) * 0.35;
        lean = shaking * 0.06 - windBack * 0.08 + fling * (1 - settle) * 0.22 + sh * 0.4;
        bounce = sh * 0.05;
        if (!g.released && T >= g.release) {
          g.released = true;
          if (g.onRelease) g.onRelease();
        }
      } else if (g.type === 'cheer') {
        const k = smooth(T / 0.2) * (1 - smooth((T - g.dur + 0.35) / 0.35));
        const wv = Math.sin(T * 14) * 0.08;
        R = mix(R, [0.12 + wv, 0.62, -0.12], k);
        L = mix(L, [-0.12 - wv, 0.62, -0.12], k);
        R[4] = lerp(R[4], 0.9, k); L[4] = lerp(L[4], 0.9, k);
        bounce = Math.abs(Math.sin(T * 9)) * 0.06 * k;
        lean = -0.12 * k;
      } else if (g.type === 'facepalm') {
        const k = smooth(T / 0.3) * (1 - smooth((T - g.dur + 0.4) / 0.4));
        R = mix(R, [-0.2, 0.24, -0.3], k);
        R[3] = lerp(R[3], 1.2, k); R[4] = lerp(R[4], 0.1, k);
        headNod = 0.35 * k + Math.sin(T * 6) * 0.05 * k;
        lean = 0.1 * k;
      } else if (g.type === 'rub') {
        const k = smooth(T / 0.25) * (1 - smooth((T - g.dur + 0.3) / 0.3));
        const r = Math.sin(T * 16) * 0.05;
        R = mix(R, [-sx + 0.03 + r, base + 0.05, fw + 0.12], k);
        L = mix(L, [sx - 0.03 + r, base + 0.05, fw + 0.12], k);
        R[4] = lerp(R[4], 0.2, k); L[4] = lerp(L[4], 0.2, k);
        lean = 0.05 * k;
      } else if (g.type === 'wave') {
        const k = smooth(T / 0.25) * (1 - smooth((T - g.dur + 0.3) / 0.3));
        R = mix(R, [0.18 + Math.sin(T * 12) * 0.1, 0.5, -0.15], k);
        R[4] = lerp(R[4], 0, k);
        R[3] = lerp(R[3], Math.sin(T * 12) * 0.3, k);
      } else if (g.type === 'hop') {
        bounce = Math.sin(clamp(T / g.dur, 0, 1) * Math.PI) * 0.18;
        const k = Math.sin(clamp(T / g.dur, 0, 1) * Math.PI);
        R = mix(R, [0.2, -0.35, -0.2], k);
        L = mix(L, [-0.2, -0.35, -0.2], k);
      }
      g.t += dt;
      if (g.t >= g.dur) this.gesture = null;
    }
    return { R, L, lean, headNod, bounce };
  }

  /** Head follows look direction, limbs follow walking / sitting / gestures. */
  update(dt, moving) {
    this.time += dt;
    const t = this.time;

    // Legs
    if (this.seated) {
      this.legs.forEach(({ thigh, shin }, k) => {
        thigh.rotation.set(Math.PI / 2, 0, (k ? 1 : -1) * 0.06);
        shin.rotation.x = -Math.PI / 2 + 0.12 + Math.sin(t * 1.7 + k * 2) * 0.03;
      });
      this.walkAmt = 0;
    } else {
      this.walkAmt += ((moving ? 1 : 0) - this.walkAmt) * Math.min(1, dt * 8);
      if (moving) this.walkPhase += dt * 8.5;
      const s = Math.sin(this.walkPhase) * 0.62 * this.walkAmt;
      this.legs[0].thigh.rotation.set(s, 0, 0);
      this.legs[1].thigh.rotation.set(-s, 0, 0);
      this.legs[0].shin.rotation.x = Math.max(0, -Math.sin(this.walkPhase - 0.9)) * this.walkAmt;
      this.legs[1].shin.rotation.x = Math.max(0, Math.sin(this.walkPhase - 0.9)) * this.walkAmt;
    }

    // Arms (IK, smoothed so poses blend)
    const pose = this.poseTargets(dt);
    if (!this.handPose) this.handPose = { R: pose.R.slice(), L: pose.L.slice() };
    const a = this.rolling ? 1 - Math.exp(-dt * 30) : 1 - Math.exp(-dt * 14);
    ['R', 'L'].forEach((k) => { for (let i = 0; i < 5; i++) this.handPose[k][i] += (pose[k][i] - this.handPose[k][i]) * a; });
    const { R, L } = this.handPose;
    this.solveArm(this.arms[1], R[0], R[1], R[2], R[3]);
    this.solveArm(this.arms[0], L[0], L[1], L[2], L[3]);
    this.setCurl(this.arms[1], R[4]);
    this.setCurl(this.arms[0], L[4]);

    // Spine: hunch, breathing, walk bob, gesture lean
    const breathe = Math.sin(t * 1.6) * 0.012;
    const bob = Math.abs(Math.sin(this.walkPhase)) * 0.05 * this.walkAmt;
    this.spine.rotation.x = -(0.14 + pose.lean + this.walkAmt * 0.08);
    this.spine.rotation.y = Math.sin(this.walkPhase) * 0.12 * this.walkAmt;
    this.spine.position.y = 0.9 + bob + pose.bounce;
    this.torsoGroup.scale.set(1 + breathe, 1 + breathe * 0.6, 1 + breathe);

    // Head: look direction + nod + idle drift
    const idleYaw = Math.sin(t * 0.37) * 0.08 + Math.sin(t * 0.91) * 0.04;
    this.neck.rotation.y = clamp(this.headYaw, -1.2, 1.2) + (this.seated ? 0 : idleYaw * 0.5);
    this.neck.rotation.x = clamp(this.headPitch, -0.6, 0.6) * 0.6 + 0.12 - pose.headNod;
    this.head.rotation.x = clamp(this.headPitch, -0.6, 0.6) * 0.4;

    // Blink
    this.nextBlink -= dt;
    if (this.nextBlink <= 0) { this.blink = 0.16; this.nextBlink = 1.5 + Math.random() * 3.5; }
    this.blink = Math.max(0, this.blink - dt);
    const lid = this.blink > 0 ? Math.sin((this.blink / 0.16) * Math.PI) : 0;
    this.eyes.forEach((e) => {
      e.lid.rotation.x = -1.4 + lid * 1.3;
      e.pupil.position.x = Math.sin(t * 0.6) * 0.006;
      e.pupil.position.y = Math.cos(t * 0.45) * 0.004;
    });

    // Talking: jaw flaps, brows bounce
    const talk = this.speaking ? Math.max(0, Math.sin(t * 17) * 0.5 + Math.sin(t * 9.3) * 0.5) : 0;
    this.jaw.rotation.x = talk * 0.22;
    this.mouth.scale.y = 0.35 + talk * 0.9;
    const browUp = (this.gesture && this.gesture.type === 'cheer' ? 0.02 : 0) - (this.gesture && this.gesture.type === 'facepalm' ? 0.012 : 0);
    this.brows.forEach((b) => { b.position.y = 0.1 + talk * 0.012 + browUp; });

    // Secondary motion from body velocity: hood tip lags behind, nose wobbles.
    const wp = this.group.getWorldPosition(new THREE.Vector3());
    if (!this.prevPos) this.prevPos = wp.clone();
    const vel = wp.clone().sub(this.prevPos).divideScalar(Math.max(dt, 1e-3));
    if (vel.length() > 20) vel.set(0, 0, 0); // teleports
    this.prevPos.copy(wp);
    const acc = vel.clone().sub(this.lastVel);
    this.lastVel.copy(vel);
    acc.applyQuaternion(this.group.getWorldQuaternion(new THREE.Quaternion()).invert());
    const jig = bob * 3 + pose.bounce * 4 + (this.rolling ? pose.lean * 0.6 : 0);
    if (this.tail) {
      const tx = this.tailSpring[0].step(clamp(acc.z * 0.02, -0.4, 0.4) + jig + Math.sin(t * 1.1) * 0.03, dt);
      const tz = this.tailSpring[1].step(clamp(-acc.x * 0.02, -0.4, 0.4) + Math.sin(t * 0.8) * 0.03, dt);
      this.tail.rotation.set(tx, 0, tz);
    }
    this.noseGroup.rotation.x = this.noseSpring.step(-(bob + pose.bounce) * 2.5 - talk * 0.04, dt);
  }

  /** World position of the head center (for voice panning). */
  headWorld(target = new THREE.Vector3()) {
    return this.head.getWorldPosition(target);
  }

  dispose() {
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    Object.values(this.mats).forEach((m) => m.dispose());
    if (this.imageTex) this.imageTex.dispose();
    if (this.tag && this.tag.material.map) this.tag.material.map.dispose();
  }
}

// ---------- Board tokens ----------
export function createToken(kind, color) {
  const g = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color, metalness: 0.75, roughness: 0.28 });
  const add = (geo, x = 0, y = 0, z = 0, rx = 0, rz = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.rotation.x = rx;
    o.rotation.z = rz;
    o.castShadow = true;
    g.add(o);
    return o;
  };
  switch (kind) {
    case 'hat':
      add(new THREE.CylinderGeometry(0.075, 0.075, 0.012, 20), 0, 0.006);
      add(new THREE.CylinderGeometry(0.045, 0.05, 0.08, 20), 0, 0.05);
      add(new THREE.TorusGeometry(0.049, 0.006, 6, 20), 0, 0.02, 0, Math.PI / 2);
      break;
    case 'dog':
      add(new THREE.CapsuleGeometry(0.024, 0.06, 4, 8), 0, 0.05, 0, 0, Math.PI / 2);
      add(new THREE.SphereGeometry(0.03, 12, 10), -0.06, 0.085);
      add(new THREE.CapsuleGeometry(0.012, 0.02, 3, 6), -0.09, 0.078, 0, 0, Math.PI / 2);
      [-0.035, 0.035].forEach((x) => [-0.015, 0.015].forEach((z) => add(new THREE.CylinderGeometry(0.007, 0.007, 0.035, 6), x, 0.017, z)));
      add(new THREE.CapsuleGeometry(0.005, 0.03, 3, 6), 0.06, 0.08, 0, 0, 0.6);
      break;
    case 'ship':
      add(new THREE.CapsuleGeometry(0.028, 0.08, 4, 10), 0, 0.022, 0, 0, Math.PI / 2).scale.set(1, 1, 0.9);
      add(new THREE.CylinderGeometry(0.004, 0.004, 0.11, 6), 0, 0.09);
      add(new THREE.ConeGeometry(0.04, 0.08, 3), 0.015, 0.1, 0, 0, -Math.PI / 2);
      break;
    case 'boot':
      add(new THREE.CylinderGeometry(0.025, 0.028, 0.1, 14), 0.02, 0.05);
      add(new THREE.CapsuleGeometry(0.02, 0.06, 4, 8), -0.01, 0.018, 0, 0, Math.PI / 2);
      break;
    case 'iron':
      add(new THREE.CylinderGeometry(0.01, 0.06, 0.05, 3), 0, 0.025);
      add(new THREE.TorusGeometry(0.025, 0.007, 6, 12, Math.PI), 0, 0.055, 0);
      break;
    case 'thimble':
      add(new THREE.CylinderGeometry(0.035, 0.045, 0.09, 20), 0, 0.045);
      add(new THREE.SphereGeometry(0.035, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.09);
      break;
    case 'cat':
      add(new THREE.SphereGeometry(0.045, 14, 12), 0, 0.045);
      add(new THREE.SphereGeometry(0.032, 14, 12), 0, 0.105);
      add(new THREE.ConeGeometry(0.012, 0.03, 4), -0.018, 0.14);
      add(new THREE.ConeGeometry(0.012, 0.03, 4), 0.018, 0.14);
      add(new THREE.TorusGeometry(0.035, 0.006, 6, 12, Math.PI), 0.035, 0.05, 0, 0, -0.5);
      break;
    case 'car':
    default:
      add(new THREE.BoxGeometry(0.12, 0.035, 0.065), 0, 0.03);
      add(new THREE.CapsuleGeometry(0.026, 0.03, 4, 8), -0.005, 0.055, 0, 0, Math.PI / 2).scale.set(1, 1, 1.05);
      [-0.04, 0.04].forEach((x) => [-0.035, 0.035].forEach((z) => add(new THREE.CylinderGeometry(0.016, 0.016, 0.012, 12), x, 0.016, z, Math.PI / 2)));
      break;
  }
  return g;
}
