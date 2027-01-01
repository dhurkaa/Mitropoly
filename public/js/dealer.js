import * as THREE from 'three';
import { Avatar } from './avatar.js';
import { side } from './avatarPoses.js';
import { TurnedSmooth, Cyl, Rounded, Ring3 } from './geo.js';

/** The people who work here: same build as the players, so they fit in. The host picks a look (`dealerLook`). */
const FACES = [
  { skin: '#e8b08f', hair: '#2b2320', hat: 'none', nose: 'long', beard: 'none', mustache: 'handlebar', brows: 'bushy', eyes: 'normal', ears: 'normal', build: 'normal', glasses: 'none', noseSize: 1, height: 1.03 },
  { skin: '#c98d63', hair: '#8b8b8b', hat: 'none', nose: 'potato', beard: 'goatee', mustache: 'classic', brows: 'bushy', eyes: 'sleepy', ears: 'normal', build: 'chubby', glasses: 'round', noseSize: 1.05, height: 0.98 },
  { skin: '#f0c4a0', hair: '#a8472a', hat: 'none', nose: 'long', beard: 'none', mustache: 'classic', brows: 'thin', eyes: 'normal', ears: 'normal', build: 'skinny', glasses: 'none', noseSize: 0.9, height: 1.0 },
];
/** What they wear: waistcoat, bow tie. */
export const DEALER_LOOKS = {
  classic: { label: 'Classic black', vest: '#17181d', tie: '#b3162a', trim: '#c9a14a' },
  bordeaux: { label: 'Bordeaux', vest: '#5a1220', tie: '#17181d', trim: '#c9a14a' },
  royal: { label: 'Royal blue', vest: '#16265a', tie: '#c9a14a', trim: '#dfe6f5' },
};

/**
 * A dealer at a table: deals, sweeps, pays and points where the table tells them, and looks busy
 * in between. They never smoke, and their hands stay on their side of the cards.
 */
export class Dealer {
  constructor(scene, { x, z, yaw, face = 0, look = 'classic' }) {
    this.pos = new THREE.Vector3(x, 0, z);
    this.yaw = yaw;
    this.face = face;
    this.avatar = new Avatar({ ...FACES[face % FACES.length], top: '#f3f1ea', pants: '#15161b', shoes: '#101010', hatColor: '#1d5a34', token: 'car' }, { name: 'Dealer' });
    this.group = this.avatar.group;
    this.group.position.copy(this.pos);
    this.group.rotation.y = yaw;
    scene.add(this.group);
    this.setLook(look);
    this.idleAt = performance.now() + 4000;
    this.watching = null; // where they look: whoever is deciding
    this.waitSince = 0;
  }

  setLook(name) {
    const L = DEALER_LOOKS[name] || DEALER_LOOKS.classic;
    if (this.lookName === name) return;
    this.lookName = name;
    if (this.clothes) this.clothes.forEach((m) => { m.parent.remove(m); m.geometry.dispose(); });
    const J = this.avatar.j;
    const build = { skinny: 0.85, normal: 1, chubby: 1.3 }[this.avatar.cfg.build];
    const cloth = new THREE.MeshStandardMaterial({ color: L.vest, roughness: 0.75, side: THREE.DoubleSide });
    const trim = new THREE.MeshStandardMaterial({ color: L.trim, roughness: 0.35, metalness: 0.7 });
    const tie = new THREE.MeshStandardMaterial({ color: L.tie, roughness: 0.6 });
    const green = new THREE.MeshStandardMaterial({ color: '#1f8a4c', roughness: 0.25, transparent: true, opacity: 0.78, side: THREE.DoubleSide });
    this.clothes = [];
    const put = (joint, geo, m, p, r = [0, 0, 0]) => { const o = new THREE.Mesh(geo, m); o.position.set(...p); o.rotation.set(...r); o.castShadow = true; o.userData.dynamic = true; joint.add(o); this.clothes.push(o); return o; };
    // The waistcoat: a shell round the shirt, open in a V at the front (−z).
    const belly = this.avatar.cfg.build === 'chubby' ? 0.05 : 0;
    const v = TurnedSmooth([[0.139, 0.0], [0.163 + belly, 0.1], [0.158 + belly, 0.22], [0.143, 0.34], [0.128, 0.42]], 40, 26);
    v.scale(build * 1.05, 1, build * 0.86);
    const at = v.attributes.position;
    const ix = v.index.array;
    const keep = [];
    for (let i = 0; i < ix.length; i += 3) {
      const mid = [0, 1, 2].reduce((s, k) => [s[0] + at.getX(ix[i + k]) / 3, s[1] + at.getY(ix[i + k]) / 3, s[2] + at.getZ(ix[i + k]) / 3], [0, 0, 0]);
      if (!(mid[2] < 0 && Math.abs(mid[0]) < Math.max(0, mid[1] - 0.17) * 0.36)) keep.push(ix[i], ix[i + 1], ix[i + 2]);
    }
    v.setIndex(keep);
    put(J.spine, v, cloth, [0, 0, 0]);
    [0.05, 0.1, 0.15].forEach((y) => put(J.spine, Cyl(0.008, 0.008, 0.006, 10), trim, [0, y, -(0.15 + belly + y * 0.08) * build * 0.86], [Math.PI / 2, 0, 0]));
    // Bow tie.
    [-1, 1].forEach((s) => put(J.spine, new THREE.ConeGeometry(0.03, 0.058, 4), tie, [s * 0.03, 0.445, -0.105 * build], [0, 0, (s * Math.PI) / 2]));
    put(J.spine, Rounded(0.02, 0.024, 0.02, 2, 0.006), tie, [0, 0.445, -0.112 * build]);
    // Sleeve garters.
    ['shL', 'shR'].forEach((k) => put(J[k], Ring3(0.047 * (build > 1 ? 1.15 : 1), 0.009, 8, 20), trim, [0, -0.17, 0], [Math.PI / 2, 0, 0]));
    // Green visor: a band round the head and a see-through peak.
    put(J.head, new THREE.CylinderGeometry(0.152, 0.152, 0.03, 32, 1, true), new THREE.MeshStandardMaterial({ color: '#14532f', roughness: 0.6, side: THREE.DoubleSide }), [0, 0.085, 0.004], [-0.12, 0, 0]);
    const peak = new THREE.RingGeometry(0.145, 0.245, 32, 1, Math.PI + 0.35, Math.PI - 0.7);
    put(J.head, peak, green, [0, 0.082, -0.006], [Math.PI / 2 + 0.3, 0, 0]).castShadow = false;
  }

  /** dir: which way (a world point), dur in ms. */
  do(name, ms, at = null) {
    const dir = at ? side(this.pos, this.yaw, at) : 0;
    this.avatar.play(name, Math.max(0.35, ms / 1000), dir);
    this.idleAt = performance.now() + ms + 3500;
    if (at) this.watching = at;
  }
  talk(text) { this.avatar.talk(Math.min(3, 0.35 + text.length * 0.055)); }
  /** Whoever has to decide: looked at, and after a while the watch comes out. */
  watch(at) { if (!at || !this.watching || at.distanceToSquared(this.watching) > 0.01) this.waitSince = performance.now(); this.watching = at; }

  update(dt, now, busy) {
    const av = this.avatar;
    if (!busy && !av.action && now > this.idleAt) {
      const long = this.watching && now - this.waitSince > 9000;
      const pick = long ? 'watch' : ['tidy', 'tap', 'tidy', 'watch'][Math.floor(Math.random() * (this.watching ? 3 : 4))];
      av.play(pick, pick === 'tap' ? 0.9 : 2.2, 0);
      if (long) this.waitSince = now - 2000;
      this.idleAt = now + 6000 + Math.random() * 7000;
    }
    let yaw = 0;
    let pitch = -0.28;
    if (this.watching) {
      const d = this.watching;
      yaw = Math.atan2(-(d.x - this.pos.x), -(d.z - this.pos.z)) - this.yaw;
      yaw = Math.max(-1.15, Math.min(1.15, Math.atan2(Math.sin(yaw), Math.cos(yaw))));
      pitch = -0.12;
    }
    const k = Math.min(1, dt * 5);
    av.lookYaw += (yaw - av.lookYaw) * k;
    av.lookPitch += (pitch - av.lookPitch) * k;
    av.speed = 0;
    av.grounded = true;
    av.update(dt);
  }
}
