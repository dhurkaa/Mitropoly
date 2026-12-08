import * as THREE from 'three';

/**
 * Drinks from the bar, all modelled in code. Each glass is built from the radius of its inside
 * at every height, so the liquid can be rebuilt at any fill level and always fits the glass
 * (a half-empty martini is a smaller cone, not a squashed one).
 *
 *   const d = createDrink('beer');   // d.group: origin at the bottom centre of the glass
 *   d.setFill(0.5);                  // eases down to half full
 *   d.update(dt, t);                 // every frame (liquid level, coffee steam)
 */
export const DRINKS = {
  beer: { name: 'Beer', emoji: '🍺', note: 'A cold pint' },
  wine: { name: 'Wine', emoji: '🍷', note: 'House red' },
  cocktail: { name: 'Cocktail', emoji: '🍸', note: 'Martini, olive' },
  rakia: { name: 'Rakia', emoji: '🥃', note: 'Strong. Sip it.' },
  coffee: { name: 'Coffee', emoji: '☕', note: 'Hot espresso' },
  soda: { name: 'Soda', emoji: '🥤', note: 'Cola with ice' },
};
export const DRINK_SIPS = 8;

const SEG = 20;
const glassMat = new THREE.MeshStandardMaterial({ color: '#eaf4ff', transparent: true, opacity: 0.13, roughness: 0.04, metalness: 0, envMapIntensity: 0.45, depthWrite: false });
const ceramicMat = new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.35 });

let steamTex = null;
function steamTexture() {
  if (steamTex) return steamTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,0.7)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  steamTex = new THREE.CanvasTexture(c);
  return steamTex;
}

/** Glass (or cup) wall around a cavity whose radius at height y is r(y), for y in [y0, y1]. */
function vessel(r, y0, y1, wall, base) {
  const pts = [new THREE.Vector2(0, y0 - base)];
  const n = 10;
  pts.push(new THREE.Vector2(r(y0) + wall, y0 - base));
  for (let i = 0; i <= n; i++) { const y = y0 + ((y1 - y0) * i) / n; pts.push(new THREE.Vector2(r(y) + wall, y)); }
  for (let i = n; i >= 0; i--) { const y = y0 + ((y1 - y0) * i) / n; pts.push(new THREE.Vector2(r(y), y)); }
  pts.push(new THREE.Vector2(0, y0));
  return new THREE.LatheGeometry(pts, SEG);
}

/** The liquid: a solid of revolution filling the cavity from y0 up to y. */
function liquidGeo(r, y0, y) {
  const pts = [new THREE.Vector2(0, y0)];
  const n = 8;
  for (let i = 0; i <= n; i++) { const yy = y0 + ((y - y0) * i) / n; pts.push(new THREE.Vector2(r(yy) * 0.97, yy)); }
  pts.push(new THREE.Vector2(0, y));
  return new THREE.LatheGeometry(pts, SEG);
}

function stem(g, height, top, baseR) {
  const base = new THREE.Mesh(new THREE.CylinderGeometry(baseR, baseR * 1.05, 0.004, SEG), glassMat);
  base.position.y = 0.002;
  const s = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0045, height, 8), glassMat);
  s.position.y = 0.004 + height / 2;
  g.add(base, s);
  return top;
}

/** Each drink: the inside radius r(y), where the liquid starts and how high it is poured. */
const SPECS = {
  beer: {
    color: '#b45f00', opacity: 0.94, y0: 0.01, y1: 0.145, pour: 0.125,
    r: (y) => 0.027 + ((y - 0.01) / 0.135) * 0.011,
    build(g, spec) {
      g.add(new THREE.Mesh(vessel(spec.r, spec.y0, spec.y1, 0.0025, 0.008), glassMat));
      // Foam head riding on the beer.
      const foam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.014, SEG), new THREE.MeshStandardMaterial({ color: '#fff8e7', roughness: 0.9 }));
      g.add(foam);
      return { foam };
    },
    onLevel(parts, spec, y, f) {
      const r = spec.r(y) * 0.96;
      parts.foam.visible = f > 0.04;
      parts.foam.scale.set(r, Math.min(1, f * 4), r);
      parts.foam.position.y = y + 0.006 * Math.min(1, f * 4);
    },
  },
  wine: {
    color: '#5e0b1b', opacity: 0.9, y0: 0.078, y1: 0.16, pour: 0.118,
    r: (y) => { const u = (y - 0.078) / 0.082; return 0.006 + 0.033 * Math.sin(Math.PI * (0.1 + 0.62 * u)); },
    build(g, spec) { stem(g, 0.072, spec.y0, 0.032); g.add(new THREE.Mesh(vessel(spec.r, spec.y0, spec.y1, 0.0018, 0.003), glassMat)); return {}; },
  },
  cocktail: {
    color: '#dfeccb', opacity: 0.6, y0: 0.08, y1: 0.14, pour: 0.132,
    r: (y) => 0.002 + ((y - 0.08) / 0.06) * 0.052,
    build(g, spec) {
      stem(g, 0.074, spec.y0, 0.034);
      g.add(new THREE.Mesh(vessel(spec.r, spec.y0, spec.y1, 0.0018, 0.003), glassMat));
      // Olive on a pick, leaning on the rim.
      const pick = new THREE.Group();
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.085, 5), new THREE.MeshStandardMaterial({ color: '#c9a36a', roughness: 0.7 }));
      stick.position.y = 0.0425;
      const olive = new THREE.Mesh(new THREE.SphereGeometry(0.0095, 12, 10), new THREE.MeshStandardMaterial({ color: '#6b8e23', roughness: 0.45 }));
      olive.scale.set(1, 1.25, 1);
      olive.position.y = 0.022;
      const pimento = new THREE.Mesh(new THREE.SphereGeometry(0.004, 8, 6), new THREE.MeshStandardMaterial({ color: '#d32f2f', roughness: 0.5 }));
      pimento.position.set(0, 0.034, 0);
      pick.add(stick, olive, pimento);
      pick.position.set(-0.01, 0.084, 0);
      pick.rotation.z = -0.55;
      g.add(pick);
      return {};
    },
  },
  rakia: {
    color: '#f3e7b3', opacity: 0.45, y0: 0.008, y1: 0.08, pour: 0.062,
    r: (y) => { const u = (y - 0.008) / 0.072; return 0.014 + 0.007 * Math.sin(Math.PI * u * 0.85) - 0.002 * u; },
    build(g, spec) { g.add(new THREE.Mesh(vessel(spec.r, spec.y0, spec.y1, 0.0022, 0.007), glassMat)); return {}; },
  },
  coffee: {
    color: '#3a2314', opacity: 1, y0: 0.017, y1: 0.075, pour: 0.068,
    r: (y) => 0.03 + ((y - 0.017) / 0.058) * 0.006,
    build(g, spec) {
      const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.045, 0.007, 28), ceramicMat);
      saucer.position.y = 0.0035;
      g.add(saucer);
      g.add(new THREE.Mesh(vessel(spec.r, spec.y0, spec.y1, 0.004, 0.009), ceramicMat));
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.004, 8, 16, Math.PI * 1.3), ceramicMat);
      handle.position.set(0.04, 0.047, 0);
      handle.rotation.z = -Math.PI * 0.65;
      g.add(handle);
      // Crema on top.
      const crema = new THREE.Mesh(new THREE.CircleGeometry(1, SEG), new THREE.MeshStandardMaterial({ color: '#b07a45', roughness: 0.6 }));
      crema.rotation.x = -Math.PI / 2;
      g.add(crema);
      // Steam curling up.
      const steam = [];
      for (let i = 0; i < 5; i++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: steamTexture(), transparent: true, depthWrite: false, opacity: 0 }));
        s.userData.phase = i / 5;
        g.add(s);
        steam.push(s);
      }
      return { crema, steam };
    },
    onLevel(parts, spec, y, f) {
      const r = spec.r(y) * 0.95;
      parts.crema.visible = f > 0.03;
      parts.crema.scale.set(r, r, 1);
      parts.crema.position.y = y + 0.0008;
      parts.top = y;
    },
    animate(parts, dt, t, f) {
      parts.steam.forEach((s) => {
        const k = (t * 0.45 + s.userData.phase) % 1;
        s.position.set(Math.sin(t * 1.7 + s.userData.phase * 9) * 0.008 * (1 + k * 2), (parts.top || 0.07) + 0.01 + k * 0.13, Math.cos(t * 1.3 + s.userData.phase * 7) * 0.006 * k);
        const size = 0.025 + k * 0.05;
        s.scale.set(size, size, 1);
        s.material.opacity = f > 0.03 ? Math.sin(k * Math.PI) * 0.32 : 0;
      });
    },
  },
  soda: {
    color: '#3b1709', opacity: 0.9, y0: 0.01, y1: 0.165, pour: 0.14,
    r: (y) => 0.028 + ((y - 0.01) / 0.155) * 0.004,
    build(g, spec) {
      g.add(new THREE.Mesh(vessel(spec.r, spec.y0, spec.y1, 0.0022, 0.008), glassMat));
      const ice = [];
      const iceMat = new THREE.MeshStandardMaterial({ color: '#f2fbff', transparent: true, opacity: 0.55, roughness: 0.1 });
      for (let i = 0; i < 3; i++) {
        const cube = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.018, 0.018), iceMat);
        cube.rotation.set(i, i * 2, i * 0.5);
        cube.userData.off = [Math.cos(i * 2.1) * 0.012, Math.sin(i * 2.1) * 0.012];
        g.add(cube);
        ice.push(cube);
      }
      // Striped straw.
      const straw = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.22, 8), new THREE.MeshStandardMaterial({ color: '#e53935', roughness: 0.4 }));
      straw.position.set(0.008, 0.12, 0);
      straw.rotation.z = -0.22;
      g.add(straw);
      return { ice };
    },
    onLevel(parts, spec, y, f) {
      parts.ice.forEach((c, i) => {
        c.visible = f > 0.08;
        c.position.set(c.userData.off[0], Math.max(spec.y0 + 0.012, y - 0.006 - i * 0.004), c.userData.off[1]);
      });
    },
  },
};

export function createDrink(type) {
  const spec = SPECS[type] || SPECS.beer;
  const group = new THREE.Group();
  const parts = spec.build(group, spec) || {};
  const liquidMat = new THREE.MeshStandardMaterial({ color: spec.color, emissive: spec.color, emissiveIntensity: 0.22, roughness: 0.15, transparent: spec.opacity < 1, opacity: spec.opacity });
  const liquid = new THREE.Mesh(new THREE.BufferGeometry(), liquidMat);
  liquid.renderOrder = 1;
  group.add(liquid);
  group.children.forEach((m) => { if (m.material === glassMat) m.renderOrder = 2; });
  group.traverse((m) => { if (m.isMesh) m.castShadow = true; });

  let fill = 1;
  let shown = -1;
  let target = 1;
  const setLevel = (f) => {
    shown = f;
    const y = spec.y0 + (spec.pour - spec.y0) * f;
    liquid.geometry.dispose();
    liquid.visible = f > 0.01;
    liquid.geometry = f > 0.01 ? liquidGeo(spec.r, spec.y0, y) : new THREE.BufferGeometry();
    if (spec.onLevel) spec.onLevel(parts, spec, y, f);
  };
  setLevel(1);

  return {
    type,
    group,
    height: spec.y1,
    /** A cigarette butt landed in it: murky, greyish and opaque. */
    setCloudy(on) {
      if (on === Boolean(this.cloudy)) return;
      this.cloudy = on;
      if (on) {
        liquidMat.color.lerp(new THREE.Color('#9a958a'), 0.6);
        liquidMat.emissive.copy(liquidMat.color).multiplyScalar(0.5);
        liquidMat.transparent = true;
        liquidMat.opacity = 0.97;
        liquidMat.roughness = 0.9;
        liquidMat.needsUpdate = true;
      }
    },
    /** 0 = empty, 1 = full. Eases there over a moment. */
    setFill(f, instant) { target = Math.max(0, Math.min(1, f)); if (instant) { fill = target; setLevel(fill); } },
    update(dt, t) {
      if (Math.abs(fill - target) > 0.001) {
        fill += (target - fill) * Math.min(1, dt * 5);
        if (Math.abs(fill - target) < 0.002) fill = target;
        if (Math.abs(fill - shown) > 0.004 || fill === target) setLevel(fill);
      }
      if (spec.animate) spec.animate(parts, dt, t, fill);
    },
    dispose() {
      group.traverse((m) => {
        if (!m.isMesh && !m.isSprite) return;
        if (m.isMesh && m.geometry) m.geometry.dispose(); // sprites share one geometry: leave it
        if (m.material && m.material !== glassMat && m.material !== ceramicMat) m.material.dispose();
      });
    },
  };
}
