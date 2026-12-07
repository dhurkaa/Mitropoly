import * as THREE from 'three';

/**
 * Blocky customizable character. Faces -Z (same as an unrotated camera).
 * Units are meters; the whole rig is scaled to ~1.75m tall.
 */
export const AVATAR_SCALE = 0.9;
export const STAND_EYE = 1.6;
export const SEAT_HIP = 0.52; // world height of hips when seated

export const AVATAR_OPTIONS = {
  skin: ['#ffdbac', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#5c3a1e'],
  hair: ['none', 'short', 'long', 'mohawk', 'buzz'],
  hat: ['none', 'cap', 'beanie', 'tophat', 'crown'],
  token: ['car', 'hat', 'dog', 'ship', 'boot', 'iron', 'thimble', 'cat'],
};

export const DEFAULT_AVATAR = {
  skin: '#e0ac69', shirt: '#1e88e5', pants: '#263238', hairColor: '#3b2314',
  hair: 'short', hat: 'none', glasses: false, token: 'car',
};

const box = (w, h, d, mat) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
const mat = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.75 });

/** Limb hanging down from its pivot. */
function limb(w, h, d, material) {
  const pivot = new THREE.Group();
  const m = box(w, h, d, material);
  m.position.y = -h / 2;
  m.castShadow = true;
  pivot.add(m);
  return pivot;
}

function makeNameTexture(name, color, speaking) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.font = '700 54px "Segoe UI", system-ui, sans-serif';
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
    this.headYaw = 0;
    this.headPitch = 0;
    this.imageTex = null;

    this.mats = {
      skin: mat(this.cfg.skin), shirt: mat(this.cfg.shirt), pants: mat(this.cfg.pants),
      hair: mat(this.cfg.hairColor), dark: mat('#111111'), white: mat('#ffffff'),
      gold: new THREE.MeshStandardMaterial({ color: '#ffc107', metalness: 0.6, roughness: 0.3 }),
    };

    // Legs: thigh pivots at hips, shins at knees.
    this.legs = [-0.12, 0.12].map((x) => {
      const thigh = limb(0.22, 0.45, 0.24, this.mats.pants);
      thigh.position.set(x, 0.9, 0);
      const shin = limb(0.21, 0.45, 0.23, this.mats.pants);
      shin.position.y = -0.45;
      const shoe = box(0.23, 0.08, 0.3, this.mats.dark);
      shoe.position.set(0, -0.41, -0.03);
      shin.add(shoe);
      thigh.add(shin);
      this.body.add(thigh);
      return { thigh, shin };
    });

    this.torso = box(0.56, 0.62, 0.3, this.mats.shirt);
    this.torso.position.y = 1.21;
    this.torso.castShadow = true;
    this.body.add(this.torso);

    // Picture printed on the shirt front.
    this.print = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.42),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, transparent: true }),
    );
    this.print.position.set(0, 1.23, -0.152);
    this.print.rotation.y = Math.PI;
    this.print.visible = false;
    this.body.add(this.print);

    this.arms = [-0.375, 0.375].map((x) => {
      const arm = limb(0.18, 0.6, 0.22, this.mats.shirt);
      arm.position.set(x, 1.5, 0);
      const hand = box(0.17, 0.12, 0.2, this.mats.skin);
      hand.position.y = -0.66;
      arm.add(hand);
      this.body.add(arm);
      return arm;
    });

    this.neck = new THREE.Group();
    this.neck.position.y = 1.52;
    this.body.add(this.neck);
    this.head = box(0.42, 0.42, 0.42, this.mats.skin);
    this.head.position.y = 0.22;
    this.head.castShadow = true;
    this.neck.add(this.head);

    // Face on -Z side.
    [-0.09, 0.09].forEach((x) => {
      const eyeW = box(0.09, 0.08, 0.02, this.mats.white);
      eyeW.position.set(x, 0.04, -0.211);
      const pupil = box(0.045, 0.05, 0.02, this.mats.dark);
      pupil.position.set(0, 0, -0.005);
      eyeW.add(pupil);
      this.head.add(eyeW);
    });
    this.mouth = box(0.14, 0.03, 0.02, this.mats.dark);
    this.mouth.position.set(0, -0.1, -0.211);
    this.head.add(this.mouth);

    this.hairGroup = new THREE.Group();
    this.hatGroup = new THREE.Group();
    this.glassesGroup = new THREE.Group();
    this.head.add(this.hairGroup, this.hatGroup, this.glassesGroup);

    if (showName) {
      this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: true, transparent: true }));
      this.tag.scale.set(1.0, 0.25, 1);
      this.tag.position.y = 2.1;
      this.group.add(this.tag);
      this.refreshTag();
    }

    this.setConfig(cfg);
  }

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

  setConfig(cfg) {
    this.cfg = { ...DEFAULT_AVATAR, ...cfg };
    this.mats.skin.color.set(this.cfg.skin);
    this.mats.shirt.color.set(this.cfg.shirt);
    this.mats.pants.color.set(this.cfg.pants);
    this.mats.hair.color.set(this.cfg.hairColor);
    this.buildHair();
    this.buildHat();
    this.buildGlasses();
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

  clear(group) {
    while (group.children.length) {
      const c = group.children.pop();
      c.traverse((o) => o.geometry && o.geometry.dispose());
    }
  }

  buildHair() {
    const g = this.hairGroup;
    this.clear(g);
    const m = this.mats.hair;
    const add = (w, h, d, x, y, z) => { const b = box(w, h, d, m); b.position.set(x, y, z); g.add(b); return b; };
    switch (this.cfg.hair) {
      case 'short': add(0.45, 0.1, 0.45, 0, 0.23, 0); add(0.45, 0.22, 0.06, 0, 0.12, 0.2); add(0.06, 0.12, 0.3, -0.21, 0.16, 0.06); add(0.06, 0.12, 0.3, 0.21, 0.16, 0.06); break;
      case 'long': add(0.46, 0.1, 0.46, 0, 0.23, 0); add(0.46, 0.55, 0.07, 0, -0.03, 0.21); add(0.07, 0.45, 0.4, -0.22, 0.02, 0.03); add(0.07, 0.45, 0.4, 0.22, 0.02, 0.03); break;
      case 'mohawk': add(0.08, 0.16, 0.44, 0, 0.29, 0); break;
      case 'buzz': add(0.43, 0.04, 0.43, 0, 0.215, 0); break;
      default: break;
    }
  }

  buildHat() {
    const g = this.hatGroup;
    this.clear(g);
    const hm = new THREE.MeshStandardMaterial({ color: this.cfg.shirt, roughness: 0.6 });
    switch (this.cfg.hat) {
      case 'cap': {
        const top = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.24, 0.12, 16), hm);
        top.position.y = 0.26;
        const brim = box(0.42, 0.03, 0.2, hm);
        brim.position.set(0, 0.21, -0.27);
        g.add(top, brim);
        break;
      }
      case 'beanie': {
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), hm);
        b.position.y = 0.16;
        b.scale.y = 0.8;
        const pom = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), this.mats.white);
        pom.position.y = 0.38;
        g.add(b, pom);
        break;
      }
      case 'tophat': {
        const black = this.mats.dark;
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.03, 20), black);
        brim.position.y = 0.23;
        const top = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.38, 20), black);
        top.position.y = 0.43;
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.205, 0.06, 20), new THREE.MeshStandardMaterial({ color: '#b71c1c' }));
        band.position.y = 0.28;
        g.add(brim, top, band);
        break;
      }
      case 'crown': {
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.1, 16, 1, true), this.mats.gold);
        ring.position.y = 0.27;
        g.add(ring);
        for (let k = 0; k < 6; k++) {
          const spike = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.12, 6), this.mats.gold);
          const a = (k / 6) * Math.PI * 2;
          spike.position.set(Math.cos(a) * 0.21, 0.37, Math.sin(a) * 0.21);
          g.add(spike);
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
    const m = this.mats.dark;
    [-0.09, 0.09].forEach((x) => {
      const f = box(0.13, 0.1, 0.02, m);
      f.position.set(x, 0.04, -0.225);
      const lens = box(0.1, 0.07, 0.01, new THREE.MeshStandardMaterial({ color: '#90caf9', transparent: true, opacity: 0.5 }));
      lens.position.z = -0.008;
      f.add(lens);
      g.add(f);
    });
    const bridge = box(0.06, 0.02, 0.02, m);
    bridge.position.set(0, 0.06, -0.225);
    g.add(bridge);
  }

  setSeated(on) {
    this.seated = on;
    this.body.position.y = on ? SEAT_HIP - 0.9 * AVATAR_SCALE : 0;
    this.legs.forEach(({ thigh, shin }) => { thigh.rotation.x = on ? Math.PI / 2 : 0; shin.rotation.x = on ? -Math.PI / 2 : 0; });
    this.arms.forEach((a) => { a.rotation.x = on ? 0.9 : 0; a.rotation.z = 0; });
  }

  /** Head follows look direction (relative to body), limbs swing when walking. */
  update(dt, moving) {
    this.neck.rotation.y = THREE.MathUtils.clamp(this.headYaw, -1.2, 1.2);
    this.neck.rotation.x = THREE.MathUtils.clamp(this.headPitch, -0.6, 0.6);
    if (this.seated) return;
    if (moving) this.walkPhase += dt * 9;
    else this.walkPhase *= 0.85;
    const s = Math.sin(this.walkPhase) * (moving ? 0.6 : 0.6 * Math.min(1, Math.abs(this.walkPhase)));
    this.legs[0].thigh.rotation.x = s;
    this.legs[1].thigh.rotation.x = -s;
    this.legs[0].shin.rotation.x = Math.max(0, -s) * 0.6;
    this.legs[1].shin.rotation.x = Math.max(0, s) * 0.6;
    this.arms[0].rotation.x = -s * 0.8;
    this.arms[1].rotation.x = s * 0.8;
  }

  /** World position of the head center (for voice panning). */
  headWorld(target = new THREE.Vector3()) {
    return this.head.getWorldPosition(target);
  }

  dispose() {
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    if (this.imageTex) this.imageTex.dispose();
    if (this.tag && this.tag.material.map) this.tag.material.map.dispose();
  }
}

// ---------- Board tokens ----------
export function createToken(kind, color) {
  const g = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color, metalness: 0.55, roughness: 0.35 });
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
      add(new THREE.CylinderGeometry(0.075, 0.075, 0.012, 16), 0, 0.006);
      add(new THREE.CylinderGeometry(0.045, 0.05, 0.08, 16), 0, 0.05);
      break;
    case 'dog':
      add(new THREE.BoxGeometry(0.1, 0.045, 0.045), 0, 0.05);
      add(new THREE.BoxGeometry(0.045, 0.045, 0.045), -0.06, 0.085);
      [-0.035, 0.035].forEach((x) => [-0.015, 0.015].forEach((z) => add(new THREE.BoxGeometry(0.015, 0.035, 0.015), x, 0.017, z)));
      add(new THREE.BoxGeometry(0.03, 0.01, 0.01), 0.06, 0.08, 0, 0, 0.6);
      break;
    case 'ship':
      add(new THREE.BoxGeometry(0.13, 0.035, 0.06), 0, 0.02);
      add(new THREE.CylinderGeometry(0.006, 0.006, 0.11, 6), 0, 0.09);
      add(new THREE.ConeGeometry(0.04, 0.08, 3), 0.015, 0.1, 0, 0, -Math.PI / 2);
      break;
    case 'boot':
      add(new THREE.BoxGeometry(0.05, 0.1, 0.05), 0.02, 0.05);
      add(new THREE.BoxGeometry(0.1, 0.035, 0.05), -0.005, 0.018);
      break;
    case 'iron':
      add(new THREE.CylinderGeometry(0.01, 0.06, 0.05, 3), 0, 0.025);
      add(new THREE.TorusGeometry(0.025, 0.007, 6, 12, Math.PI), 0, 0.055, 0);
      break;
    case 'thimble':
      add(new THREE.CylinderGeometry(0.035, 0.045, 0.09, 16), 0, 0.045);
      break;
    case 'cat':
      add(new THREE.SphereGeometry(0.045, 12, 10), 0, 0.045);
      add(new THREE.SphereGeometry(0.032, 12, 10), 0, 0.105);
      add(new THREE.ConeGeometry(0.012, 0.03, 4), -0.018, 0.14);
      add(new THREE.ConeGeometry(0.012, 0.03, 4), 0.018, 0.14);
      break;
    case 'car':
    default:
      add(new THREE.BoxGeometry(0.12, 0.035, 0.065), 0, 0.03);
      add(new THREE.BoxGeometry(0.06, 0.03, 0.055), -0.005, 0.06);
      [-0.04, 0.04].forEach((x) => [-0.035, 0.035].forEach((z) => add(new THREE.CylinderGeometry(0.016, 0.016, 0.012, 10), x, 0.016, z, Math.PI / 2)));
      break;
  }
  return g;
}
