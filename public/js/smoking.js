import * as THREE from 'three';
import { Cyl, Ball, Ring3, Turned, Box } from './geo.js';
import { sweets } from './sweets.js';

/**
 * Cigarettes (cosmetic): the cigarette, lighter, pack and ashtray models, and a light smoke
 * particle system (sprites, depth-tested, no lights). Positions are driven by world.js.
 * With sweets.on (sweets.js) the same things are lollipops, their sticks and a bag of them.
 */

export const SMOKE_SECONDS = 180;
// A little bigger than life, to match the characters' big cartoon hands.
const CIG_LEN = 0.12;
const CIG_R = 0.0065;
const FILTER = 0.032;

const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, ...extra });
const paperMat = mat('#f4f1ea', { roughness: 0.9 });
const filterMat = mat('#d9822b', { roughness: 0.85 });
const ashMat = mat('#8b8680', { roughness: 1 });

const SWEET_COLORS = ['#e5484d', '#f2a33a', '#8fce3c', '#4fb4e8', '#c86bdc'];
let sweetSeq = 0;
/** A lollipop on its stick, along +z like the cigarette. set(0..1): eaten; mouth(0..1): the sweet end to the lips. */
function createLollipop() {
  const g = new THREE.Group();
  const turn = new THREE.Group(); // (turns around the middle of the stick)
  turn.position.z = 0.034;
  const stick = new THREE.Mesh(Cyl(0.0028, 0.0028, 0.068, 8), paperMat);
  stick.rotation.x = Math.PI / 2;
  const color = SWEET_COLORS[sweetSeq++ % SWEET_COLORS.length];
  const candy = new THREE.Mesh(Ball(0.019, 18, 12), mat(color, { roughness: 0.15, emissive: color, emissiveIntensity: 0.12 }));
  candy.position.z = 0.04;
  const band = new THREE.Mesh(Ring3(0.0188, 0.0016, 6, 20), mat('#fff6e6', { roughness: 0.3 }));
  band.position.z = 0.04;
  band.rotation.y = 0.5;
  stick.castShadow = candy.castShadow = true;
  turn.add(stick, candy, band);
  g.add(turn);
  return { group: g, set: (f) => { const k = 1 - f * 0.6; candy.scale.setScalar(k); band.scale.setScalar(k); }, mouth: (k) => { turn.rotation.x = Math.PI * THREE.MathUtils.smoothstep(k, 0.25, 0.9); } };
}

/** A cigarette lying along +z (filter at z = 0, tip towards +z). setBurn(0..1), setGlow(0..1). */
export function createCigarette() {
  const g = new THREE.Group();
  const filter = new THREE.Mesh(Cyl(CIG_R, CIG_R, FILTER, 10), filterMat);
  filter.rotation.x = Math.PI / 2;
  filter.position.z = FILTER / 2;
  const paperGeo = Cyl(CIG_R, CIG_R, 1, 10);
  paperGeo.translate(0, 0.5, 0);
  paperGeo.rotateX(Math.PI / 2); // grows along +z from its origin
  const paper = new THREE.Mesh(paperGeo, paperMat);
  paper.position.z = FILTER;
  const ash = new THREE.Mesh(Cyl(CIG_R * 0.95, CIG_R * 0.85, 1, 8), ashMat);
  ash.geometry.translate(0, 0.5, 0);
  ash.geometry.rotateX(Math.PI / 2);
  const emberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.35, 0.05), toneMapped: false });
  const ember = new THREE.Mesh(Ball(CIG_R * 1.02, 10, 6), emberMat);
  ember.scale.z = 0.5;
  const glowMat = new THREE.SpriteMaterial({ map: glowTexture(), color: '#ff7a2a', transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const glow = new THREE.Sprite(glowMat);
  glow.scale.setScalar(0.03);
  const smoky = new THREE.Group();
  smoky.add(filter, paper, ash, ember, glow);
  const lolly = createLollipop();
  g.add(smoky, lolly.group);
  [filter, paper].forEach((m) => { m.castShadow = true; });
  const tip = new THREE.Vector3();
  let burnt = 0;
  let ashLen = 0;
  const api = {
    group: g,
    /** 0 = fresh, 1 = burnt down to the filter. */
    setBurn(f, ashGrow = 0) {
      burnt = THREE.MathUtils.clamp(f, 0, 1);
      smoky.visible = !sweets.on;
      lolly.group.visible = sweets.on;
      lolly.set(burnt);
      ashLen = Math.min(0.022, ashGrow);
      const len = (CIG_LEN - FILTER) * (1 - burnt * 0.92);
      paper.scale.z = Math.max(0.001, len - ashLen);
      ash.position.z = FILTER + len - ashLen;
      ash.scale.z = Math.max(0.0005, ashLen);
      ash.visible = ashLen > 0.0006;
      ember.position.z = FILTER + len;
      glow.position.z = FILTER + len + 0.002;
    },
    /** 1: at the lips. */
    setMouth(k) { lolly.mouth(k); },
    /** How hot the tip is: 0 = unlit, 0.3 = smouldering, 1 = during a drag. */
    setGlow(v) {
      ember.visible = v > 0.01;
      glow.visible = v > 0.01;
      emberMat.color.setRGB(0.6 + v * 2.4, 0.12 + v * 0.5, 0.02 + v * 0.08);
      glowMat.opacity = 0.15 + v * 0.75;
      glow.scale.setScalar(0.018 + v * 0.03);
    },
    /** World position of the burning end. */
    tipWorld(out = tip) { return ember.getWorldPosition(out); },
    get burnt() { return burnt; },
    dispose() { paperGeo.dispose(); ash.geometry.dispose(); emberMat.dispose(); glowMat.dispose(); },
  };
  api.setBurn(0);
  api.setGlow(0);
  return api;
}

/** A cigarette butt: the filter and a short, bent, burnt stub. Or the stick of a lollipop. */
export function createButt({ bent = 0.5 } = {}) {
  const g = new THREE.Group();
  if (sweets.on) {
    const stick = new THREE.Mesh(Cyl(0.0028, 0.0028, 0.055, 8), paperMat);
    stick.rotation.x = Math.PI / 2;
    stick.position.z = 0.0275;
    stick.castShadow = true;
    g.add(stick);
    return g;
  }
  const filter = new THREE.Mesh(Cyl(CIG_R, CIG_R, FILTER, 8), filterMat);
  filter.rotation.x = Math.PI / 2;
  filter.position.z = FILTER / 2;
  const stub = new THREE.Group();
  stub.position.z = FILTER;
  stub.rotation.x = bent;
  const paper = new THREE.Mesh(Cyl(CIG_R * 0.95, CIG_R * 0.8, 0.014, 8), paperMat);
  paper.rotation.x = Math.PI / 2;
  paper.position.z = 0.007;
  const burnt = new THREE.Mesh(Ball(CIG_R * 0.85, 8, 6), mat('#2b2622', { roughness: 1 }));
  burnt.position.z = 0.014;
  burnt.scale.z = 0.5;
  stub.add(paper, burnt);
  g.add(filter, stub);
  g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  return g;
}

/** A disposable lighter with a flame sprite on top (setFlame 0..1). */
export function createLighter() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(Box(0.022, 0.06, 0.011), mat('#c62828', { roughness: 0.35 }));
  const top = new THREE.Mesh(Box(0.02, 0.012, 0.01), mat('#c0c0c0', { roughness: 0.3, metalness: 0.8 }));
  top.position.y = 0.036;
  const flameMat = new THREE.SpriteMaterial({ map: flameTexture(), color: '#ffd28a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const flame = new THREE.Sprite(flameMat);
  flame.center.set(0.5, 0);
  flame.position.y = 0.043;
  flame.scale.set(0.016, 0.04, 1);
  g.add(body, top, flame);
  return {
    group: g,
    setFlame(v, t = 0) {
      flame.visible = v > 0.02;
      const f = 0.85 + Math.sin(t * 40) * 0.1 + Math.sin(t * 67) * 0.06;
      flame.scale.set(0.016 * v, 0.042 * v * f, 1);
    },
    flameWorld(out = new THREE.Vector3()) { return flame.getWorldPosition(out).add(new THREE.Vector3(0, 0.03, 0)); },
  };
}

/** Pack of 20 (for the hand-over animation and the machine). */
export function createPack() {
  const tex = (() => {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 96;
    const g = c.getContext('2d');
    g.fillStyle = '#f6f2e8'; g.fillRect(0, 0, 64, 96);
    g.fillStyle = '#b71c1c'; g.fillRect(0, 0, 64, 40);
    g.fillStyle = '#fff'; g.font = '700 15px Georgia, serif'; g.textAlign = 'center'; g.fillText('MAKA', 32, 26);
    g.fillStyle = '#b71c1c'; g.font = '600 9px Georgia, serif'; g.fillText(sweets.on ? 'LOLLIES' : 'FILTERS', 32, 62); g.fillText('20', 32, 78);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const m = new THREE.Mesh(Box(0.055, 0.085, 0.022), [mat('#eee'), mat('#eee'), mat('#b71c1c'), mat('#eee'), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 })]);
  m.castShadow = true;
  return m;
}

/** A heavy glass ashtray with a couple of cigarette rests. */
export function createAshtray({ color = '#8fb3c4' } = {}) {
  const g = new THREE.Group();
  const pts = [[0.001, 0], [0.065, 0], [0.072, 0.004], [0.07, 0.026], [0.06, 0.028], [0.05, 0.012], [0.001, 0.012]].map(([x, y]) => new THREE.Vector2(x, y));
  const glass = new THREE.Mesh(Turned(pts, 28), new THREE.MeshStandardMaterial({ color, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.75, envMapIntensity: 0.5 }));
  glass.castShadow = true;
  glass.receiveShadow = true;
  const ash = new THREE.Mesh(new THREE.CircleGeometry(0.045, 16), mat('#6d6964', { roughness: 1 }));
  ash.rotation.x = -Math.PI / 2;
  ash.position.y = 0.0135;
  const smoky = new THREE.Group(); // ash and a couple of old butts: not with lollipops
  smoky.visible = !sweets.on;
  g.userData.smoky = smoky;
  smoky.add(ash);
  g.add(glass, smoky);
  for (let i = 0; i < 2; i++) {
    const b = new THREE.Mesh(Cyl(CIG_R, CIG_R, 0.026, 8), filterMat);
    b.rotation.set(Math.PI / 2, 0, 0.4 + i * 2.1);
    b.position.set(Math.cos(i * 2.4) * 0.025, 0.017, Math.sin(i * 2.4) * 0.025);
    smoky.add(b);
  }
  return g;
}

let glowTex = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.3, 'rgba(255,200,120,0.6)'); grad.addColorStop(1, 'rgba(255,120,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}
let flameTex = null;
function flameTexture() {
  if (flameTex) return flameTex;
  const c = document.createElement('canvas');
  c.width = 32; c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(16, 46, 1, 16, 40, 30);
  grad.addColorStop(0, 'rgba(140,190,255,1)'); grad.addColorStop(0.25, 'rgba(255,230,160,1)'); grad.addColorStop(0.6, 'rgba(255,140,40,0.7)'); grad.addColorStop(1, 'rgba(255,80,0,0)');
  g.fillStyle = grad;
  g.beginPath(); g.ellipse(16, 40, 10, 24, 0, 0, Math.PI * 2); g.fill();
  flameTex = new THREE.CanvasTexture(c);
  return flameTex;
}
let starTex = null;
function starTexture() {
  if (starTex) return starTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.beginPath();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? 12 : 30; const a = -Math.PI / 2 + (i * Math.PI) / 5; g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); }
  g.closePath();
  g.fill();
  starTex = new THREE.CanvasTexture(c);
  return starTex;
}
let puffTex = null;
function puffTexture() {
  if (puffTex) return puffTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  for (let i = 0; i < 6; i++) {
    const x = 20 + Math.random() * 24;
    const y = 20 + Math.random() * 24;
    const grad = g.createRadialGradient(x, y, 0, x, y, 22);
    grad.addColorStop(0, 'rgba(255,255,255,0.35)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  }
  puffTex = new THREE.CanvasTexture(c);
  return puffTex;
}

/**
 * Smoke: a pool of soft grey sprites that rise, drift, grow and fade.
 * emit(pos, { vel, size, life, opacity, grow, color })
 */
export class Smoke {
  constructor(scene, max = 420) {
    this.scene = scene;
    this.list = [];
    this.pool = [];
    this.max = max;
    this.visible = true;
    this.wind = new THREE.Vector3(0.025, 0, 0.012);
    this.particles = true;
  }

  emit(pos, { vel = new THREE.Vector3(0, 0.12, 0), size = 0.02, life = 3, opacity = 0.35, grow = 0.09, color = '#d8d8d8', ash = false, spark = false, star = false, force = false } = {}) {
    if ((!this.visible && !force) || this.list.length >= this.max) return;
    // Settings → Graphics → smoke particles off: puffs of smoke aren't drawn (sparks and stars are).
    if (this.particles === false && !spark && !star && !ash) return;
    if (this.thin && !force && !star && (this.skip = !this.skip)) return; // phones: half the puffs
    let s = this.pool.pop();
    if (!s) {
      s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTexture(), transparent: true, depthWrite: false }));
      s.renderOrder = 5;
    }
    // Sparks and cartoon stars glow; smoke doesn't.
    const glow = spark || star;
    s.material.map = star ? starTexture() : spark ? glowTexture() : puffTexture();
    s.material.blending = glow ? THREE.AdditiveBlending : THREE.NormalBlending;
    s.material.toneMapped = !glow;
    s.material.needsUpdate = true;
    s.material.color.set(color);
    s.material.opacity = opacity;
    s.material.rotation = Math.random() * Math.PI * 2;
    s.position.copy(pos);
    s.scale.setScalar(size);
    s.visible = true;
    this.scene.add(s);
    this.list.push({ s, vel: vel.clone(), age: 0, life, size, grow, opacity, ash: ash || spark, spin: (Math.random() - 0.5) * 0.8, fall: spark });
  }

  /** A falling flake of ash. */
  ash(pos) { this.emit(pos, { vel: new THREE.Vector3((Math.random() - 0.5) * 0.05, -0.35, (Math.random() - 0.5) * 0.05), size: 0.006, life: 1.4, opacity: 0.9, grow: 0, color: '#77736e', ash: true }); }

  update(dt) {
    this.list = this.list.filter((p) => {
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1 || (p.ash && p.s.position.y < 0.005)) {
        this.scene.remove(p.s);
        this.pool.push(p.s);
        return false;
      }
      if (p.fall) p.vel.y -= 2.5 * dt;
      if (!p.ash) {
        p.vel.multiplyScalar(1 - dt * 0.9);
        p.vel.y += dt * 0.05; // warm smoke keeps rising
        p.s.position.addScaledVector(this.wind, dt * k);
      }
      p.s.position.addScaledVector(p.vel, dt);
      p.s.scale.setScalar(p.size + p.grow * k);
      p.s.material.rotation += p.spin * dt;
      p.s.material.opacity = p.opacity * (1 - k) * Math.min(1, p.age * 6);
      return true;
    });
  }

  setVisible(on) {
    this.visible = on;
    if (!on) this.list.forEach((p) => { p.s.visible = false; });
  }
}
