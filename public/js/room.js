import NAMES from '/shared/names.js';
import * as THREE from 'three';
import { Cyl, Ball, Pill, Ring3, TurnedSmooth, Box, Rounded, Cushion, Leaf, Drape } from './geo.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as TX from './textures.js';
import { posterTexture, RATIO } from './posters.js';
import { paintLogo, signOn } from './brand.js';
import { mergeStatic } from './perf.js';
import { enhance, surface, upgrade } from './materials.js';
import { wallGeo, VIP_WINDOWS } from './venue.js';
import { sky } from './sky.js';
import { sweets } from './sweets.js';
import { look } from './interior.js';
import { VENUE, holesOf, pieces } from './venueLayout.js';

/**
 * The Main Hall: a cosy club with a bar, fireplace lounge, bookshelves, posters, game tables. The
 * other areas are in venue.js; doorways lead to them through the west and south walls.
 * Returns colliders (XZ boxes) and an update(dt, t) for animated props.
 */
export const ROOM = { halfX: 15, halfZ: 11, height: 4.6 };
export const TABLES = {
  tycoon: { x: -6.2, z: 0.5 },
  poker: { x: 6.2, z: 0.5 },
  okey: { x: -10.6, z: 7.3 }, // south-west corner, by the bookshelves
};

/**
 * Table-room moods the host can pick. Light colours, intensity multipliers and felt colours.
 * The hemisphere light is the room's fill: reflections and bounce light come from a map captured
 * from the room itself (atmosphere.js), which is dim, so the fill is set here by eye.
 */
export const ROOM_THEMES = {
  classic: { label: 'Mitrovica Classic', bg: '#120c08', hemi: ['#ffeedd', '#3a2a20', 0.8], warm: ['#ffc27a', 1], spot: ['#ffe0ad', 1], fire: 1, felt: { tycoon: '#1b5e20', poker: '#1d7a3a' } },
  night: { label: 'Midnight', bg: '#070a14', moon: 1.6, hemi: ['#9db8ff', '#10162a', 0.65], warm: ['#7f9cff', 0.55], spot: ['#dfe8ff', 0.95], fire: 0.6, felt: { tycoon: '#1f3466', poker: '#22407a' } },
  casino: { label: 'High roller', bg: '#12060a', hemi: ['#ffd3a8', '#3a1018', 0.85], warm: ['#ff4f9a', 1.15], spot: ['#fff0c8', 1.1], fire: 0.9, felt: { tycoon: '#8a1626', poker: '#9a1a2c' } },
  speakeasy: { label: 'Speakeasy 1920s', bg: '#0d0906', hemi: ['#ffe6bd', '#2a1c12', 0.72], warm: ['#ffbe66', 1.05], spot: ['#ffdf9e', 1], fire: 0.9, felt: { tycoon: '#12372f', poker: '#14453a' } },
  neon: { label: 'Neon Lounge', bg: '#08070f', moon: 1.3, hemi: ['#c9b8ff', '#181626', 0.72], warm: ['#b05cff', 1.1], spot: ['#e9e2ff', 1], fire: 0.7, felt: { tycoon: '#2a2350', poker: '#1c3a5c' } },
  chalet: { label: 'Winter Chalet', bg: '#100b08', moon: 1.5, hemi: ['#ffead0', '#3a2818', 0.85], warm: ['#ffb765', 1.1], spot: ['#ffe2b4', 1], fire: 1.5, felt: { tycoon: '#1f4d3a', poker: '#1f4d6a' } },
  tavern: { label: 'Balkan Tavern', bg: '#120b07', hemi: ['#ffe4c0', '#3a2416', 0.85], warm: ['#ffb05a', 1.1], spot: ['#ffdca4', 1], fire: 1.2, felt: { tycoon: '#6a1a22', poker: '#1f5a3c' } },
};

const M = (color, rough = 0.7, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra });

/** Windows on the east wall (z of their middle); 2.4 × 1.8 m, middle at y = 2.2. */
export const WINDOWS = [-6.5, 7]; // along the east wall

/**
 * Two directional lights with soft shadows:
 *   fill – the room's own light, straight down from just under the ceiling, so everybody has a
 *          soft shadow at their feet, wherever they stand
 *   moon – moonlight that comes in through the windows and falls across the floor
 */
function directionalLights(scene, low) {
  const { halfX: HX, halfZ: HZ, height: H } = ROOM;
  const shadowBox = (l, w, h, near, far) => {
    const c = l.shadow.camera;
    c.left = -w; c.right = w; c.top = h; c.bottom = -h; c.near = near; c.far = far;
    c.updateProjectionMatrix();
    l.shadow.mapSize.set(2048, 2048);
    l.castShadow = !low;
    scene.add(l, l.target);
  };
  const fill = new THREE.DirectionalLight('#ffe2bd', 1.7);
  fill.position.set(0, H - 0.02, 0);
  fill.target.position.set(0, 0, 0);
  fill.shadow.bias = -0.004;
  fill.userData.soft = 26;
  shadowBox(fill, HX + 0.5, HZ + 0.5, 0, H + 0.2);

  const moon = new THREE.DirectionalLight('#9fb9ff', 1.7);
  moon.target.position.set(-10, 0, 7); // the middle of the whole building
  moon.position.copy(moon.target.position).add(new THREE.Vector3(1, 0.56, 0.1).normalize().multiplyScalar(44));
  moon.shadow.bias = -0.0012;
  moon.shadow.normalBias = 0.02;
  moon.userData.soft = 14;
  shadowBox(moon, 20, 15.5, 1, 80);
  moon.shadow.camera.bottom = -14; moon.shadow.camera.top = 18; // up to the ceiling of the far west wall
  moon.shadow.camera.updateProjectionMatrix();
  // Only its shadow map needs to know where the walls are: the shell of the house, with the windows cut out.
  const shell = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, shadowSide: THREE.FrontSide });
  const block = (w, h, d, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), shell);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.userData.dynamic = true;
    m.userData.shell = true;
    scene.add(m); // not in the hall's group: it's needed even when the hall itself isn't drawn
  };
  const T = 0.3;
  const VW = VENUE.maxX - VENUE.minX + 2, VD = VENUE.maxZ - VENUE.minZ + 2, vx = (VENUE.minX + VENUE.maxX) / 2, vz = (VENUE.minZ + VENUE.maxZ) / 2;
  block(VW, T, VD, vx, H + T / 2 + 0.05, vz);
  [VENUE.minZ - T / 2 - 0.05, VENUE.maxZ + T / 2 + 0.05].forEach((z) => block(VW, H + 1, T, vx, H / 2, z));
  const ex = HX + T / 2 + 0.05;
  block(T, 1.3 + 0.5, VD, ex, 0.4, vz);        // below the windows
  block(T, H - 3.1 + 0.5, VD, ex, (3.1 + H + 0.5) / 2, vz); // above them
  const edges = [-HZ - 1, ...WINDOWS.flatMap((z) => [z - 1.2, z + 1.2]), ...VIP_WINDOWS.flatMap((z) => [z - 1.3, z + 1.3]), VENUE.maxZ + 1];
  for (let i = 0; i < edges.length; i += 2) block(T, 1.8, edges[i + 1] - edges[i], ex, 2.2, (edges[i] + edges[i + 1]) / 2);
  return { fill, moon, moonBase: moon.intensity };
}

export function buildRoom(scene, { low = false, theme = 'classic' } = {}) {
  const { halfX: HX, halfZ: HZ, height: H } = ROOM;
  const colliders = [];
  const animated = [];
  const root = new THREE.Group();
  scene.add(root);
  const add = (mesh, x, y, z, { cast = false, receive = true, ry = 0, parent = root } = {}) => {
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    parent.add(mesh);
    return mesh;
  };
  const box = (w, h, d, material, x, y, z, opts) => add(new THREE.Mesh(Box(w, h, d), material), x, y, z, opts);
  const rbox = (w, h, d, r, material, x, y, z, opts) => add(new THREE.Mesh(Rounded(w, h, d, 3, r), material), x, y, z, opts);
  const collide = (minX, maxX, minZ, maxZ) => colliders.push({ minX, maxX, minZ, maxZ });

  // ---------- materials ----------
  const woodDark = new THREE.MeshStandardMaterial({ map: TX.darkWood([2, 1]), roughness: 0.45 });
  const woodMid = M('#6d4428', 0.5);
  const trim = M('#2a170c', 0.4);
  const brass = M('#c9a14a', 0.25, { metalness: 0.9 });
  const chrome = M('#e6eaee', 0.24, { metalness: 0.82 });
  const leatherRed = new THREE.MeshStandardMaterial({ map: TX.leather('#7a1d1d'), roughness: 0.45 });
  const leatherBrown = new THREE.MeshStandardMaterial({ map: TX.leather('#5a3420'), roughness: 0.5 });
  const velvet = new THREE.MeshStandardMaterial({ map: TX.fabric('#1f3b5a'), roughness: 0.95 });

  // ---------- shell ----------
  // What the hall is made of when its theme says nothing else (interior.js). Sizes are in metres.
  const metres = (t, x, y = x) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / x, 1 / y); return t; };
  const own = { wall: () => metres(TX.wallpaper(), 3, 1.68), floor: () => metres(TX.plankFloor(), 3.75, 3.67), ceiling: () => metres(TX.darkWood(), 3, 3.14), floorRough: 0.55 };
  const L = look(theme, 'main');
  const perMetre = (geo) => { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * HX * 2, uv.getY(i) * HZ * 2); return geo; };
  const floor = new THREE.Mesh(perMetre(new THREE.PlaneGeometry(HX * 2, HZ * 2)), new THREE.MeshStandardMaterial({ map: (L.floor || own.floor)(), roughness: own.floorRough, color: '#bdb0a4' }));
  enhance(surface(floor.material), { noise: 0.3, scale: 30, reflect: true }); // varnished: postfx.js draws the reflection
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  root.add(floor);

  const wallpaper = new THREE.MeshStandardMaterial({ map: (L.wall || own.wall)(), roughness: 0.92 });
  const panelMat = new THREE.MeshStandardMaterial({ map: TX.darkWood([3, 1]), roughness: 0.55 });
  const walls = [
    { len: HX * 2, x: 0, z: -HZ, ry: 0 }, { len: HX * 2, x: 0, z: HZ, ry: Math.PI },
    { len: HZ * 2, x: -HX, z: 0, ry: Math.PI / 2 }, { len: HZ * 2, x: HX, z: 0, ry: -Math.PI / 2 },
  ];
  const WAIN = 1.25;
  const sides = ['z0', 'z1', 'x0', 'x1'];
  walls.forEach((w, side) => {
    const g = new THREE.Group();
    g.position.set(w.x, 0, w.z);
    g.rotation.y = w.ry;
    root.add(g);
    // Doorways, measured from the left end of the wall as you face it.
    const holes = holesOf('main', sides[side]).map(([a, b]) => (side === 1 || side === 2 ? [w.len / 2 - b, w.len / 2 - a] : [a + w.len / 2, b + w.len / 2]));
    const upper = new THREE.Mesh(wallGeo(w.len, WAIN, H, holes, { uv: [1, 1] }), wallpaper);
    upper.receiveShadow = true;
    g.add(upper);
    const lower = new THREE.Mesh(wallGeo(w.len, 0, WAIN, holes), panelMat);
    lower.position.z = 0.001;
    g.add(lower);
    // Raised panel frames along the wainscot
    const n = Math.floor(w.len / 1.4);
    const frames = [];
    for (let i = 0; i < n; i++) {
      const fx = -w.len / 2 + (i + 0.5) * (w.len / n);
      if (holes.some(([a, b]) => fx + w.len / 2 > a - 0.6 && fx + w.len / 2 < b + 0.6)) continue;
      [[1.0, 0.05, 0.03, 0, 1.0], [1.0, 0.05, 0.03, 0, 0.2], [0.05, 0.85, 0.03, -0.5, 0.6], [0.05, 0.85, 0.03, 0.5, 0.6]].forEach(([bw, bh, bd, ox, oy]) => {
        const geo = Box(bw, bh, bd);
        geo.translate(fx + ox, oy, 0.02);
        frames.push(geo);
      });
    }
    g.add(new THREE.Mesh(mergeGeometries(frames), trim));
    // chair rail, baseboard, crown molding
    [[0.07, 0.06, WAIN], [0.16, 0.04, 0.08], [0.14, 0.12, H - 0.07]].forEach(([h, d, y]) => {
      (y > 3 ? [[0, w.len]] : pieces(0, w.len, holes)).forEach(([a, b]) => {
        const m = new THREE.Mesh(Box(b - a, h, d), trim);
        m.position.set((a + b) / 2 - w.len / 2, y, d / 2);
        g.add(m);
      });
    });
  });
  const ceiling = new THREE.Mesh(perMetre(new THREE.PlaneGeometry(HX * 2, HZ * 2)), (() => {
    // A little glow of its own stands in for the light bouncing up off the floor and tables.
    const map = (L.ceiling || own.ceiling)();
    return new THREE.MeshStandardMaterial({ map, color: '#c9a585', roughness: 0.85, emissive: '#ffcf9e', emissiveMap: map, emissiveIntensity: 0.5 });
  })());
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = H;
  root.add(ceiling);
  // Ceiling beams
  for (let x = -12; x <= 12; x += 4) box(0.3, 0.28, HZ * 2, woodDark, x, H - 0.14, 0);
  for (let z = -8; z <= 8; z += 8) box(HX * 2, 0.22, 0.22, woodDark, 0, H - 0.4, z);

  // ---------- lighting ----------
  const hemi = new THREE.HemisphereLight(...ROOM_THEMES.classic.hemi);
  scene.add(hemi);
  const sun = directionalLights(scene, low);
  const lights = { warm: [[sun.fill, sun.fill.intensity]], spots: [] }; // for themes: [light, base intensity]
  const glows = []; // lights that also glow in the air (postfx.js)
  const warm = (x, y, z, intensity, dist) => {
    const p = new THREE.PointLight('#ffc27a', intensity, dist, 1.8);
    p.position.set(x, y, z);
    root.add(p);
    lights.warm.push([p, intensity]);
    return p;
  };
  // Wall sconces (mesh) + a few real lights
  const sconce = (x, z, ry) => {
    const g = new THREE.Group();
    g.position.set(x, 2.45, z);
    g.rotation.y = ry;
    root.add(g);
    const plate = new THREE.Mesh(Cyl(0.08, 0.08, 0.03, 16), brass);
    plate.rotation.x = Math.PI / 2;
    plate.position.z = 0.02;
    const armM = new THREE.Mesh(Cyl(0.015, 0.015, 0.22, 8), brass);
    armM.rotation.x = Math.PI / 2; armM.position.set(0, 0, 0.12);
    const shade = new THREE.Mesh(Cyl(0.08, 0.13, 0.18, 20, 1, true), new THREE.MeshStandardMaterial({ color: '#f3e0b5', emissive: '#ffb860', emissiveIntensity: 2.6, side: THREE.DoubleSide, roughness: 0.8 }));
    shade.position.set(0, 0.08, 0.24);
    g.add(plate, armM, shade);
  };
  [-11, -3, 3, 11].forEach((x) => { sconce(x, -HZ + 0.02, 0); sconce(x, HZ - 0.02, Math.PI); });
  [-7, 7].forEach((z) => { sconce(-HX + 0.02, z < 0 ? -7.3 : z, Math.PI / 2); sconce(HX - 0.02, z, -Math.PI / 2); }); // (-7.3: beside the way to the Games Room)
  [[-9, -9.5], [9, -9.5], [-9, 9.5], [9, 9.5]].forEach(([x, z]) => glows.push({ light: warm(x, 2.6, z, 6, 9), k: 0.0016 }));

  // Billiard-style lamp over each table (casts the shadows).
  // The poker lamp is softer and wider so the felt is evenly lit and card faces don't glare.
  const lamps = [];
  const tableLamp = (cx, cz, wide) => {
    const spot = wide ? new THREE.SpotLight('#ffe6c0', 11, 12, 1.15, 0.75, 1.5) : new THREE.SpotLight('#ffe0ad', 11, 12, 0.95, 0.9, 1.5);
    spot.position.set(cx, 3.6, cz);
    spot.target.position.set(cx, 0, cz);
    spot.castShadow = !low;
    spot.shadow.mapSize.set(2048, 2048);
    spot.shadow.bias = -0.0003;
    spot.shadow.normalBias = 0.02;
    spot.userData.soft = 46; // lamp size, for the soft shadow edges
    lamps.push(spot);
    root.add(spot, spot.target);
    lights.spots.push([spot, spot.intensity]);
    if (wide) {
      // Soft fill from the whole lamp, no shadows: evens out the edges of the table.
      const fill = new THREE.PointLight('#ffe6c0', 2.2, 5.5, 1.6);
      fill.position.set(cx, 2.7, cz);
      root.add(fill);
      lights.spots.push([fill, fill.intensity]);
    }
    const glass = new THREE.MeshStandardMaterial({ color: '#0f5d2d', roughness: 0.25, metalness: 0.3, side: THREE.DoubleSide });
    glass.userData.plain = true; // enamel: no noise
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe2ae').multiplyScalar(5) }); // brighter than white: blooms
    const n = wide ? 3 : 1;
    for (let i = 0; i < n; i++) {
      const ox = (i - (n - 1) / 2) * 1.1;
      const shade = new THREE.Mesh(Cyl(0.22, 0.5, 0.32, 28, 1, true), glass);
      shade.position.set(cx + ox, 3.15, cz);
      const bulb = new THREE.Mesh(Ball(0.1, 16, 10), glow);
      bulb.position.set(cx + ox, 3.05, cz);
      const cap = new THREE.Mesh(Cyl(0.06, 0.22, 0.06, 20), brass);
      cap.position.set(cx + ox, 3.33, cz);
      root.add(shade, bulb, cap);
    }
    const bar = new THREE.Mesh(Cyl(0.025, 0.025, wide ? 2.6 : 0.5, 10), brass);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(cx, 3.38, cz);
    root.add(bar);
    [-1, 1].forEach((s) => {
      const chain = new THREE.Mesh(Cyl(0.008, 0.008, H - 3.38, 6), brass);
      chain.position.set(cx + s * (wide ? 1.1 : 0.2), (H + 3.38) / 2, cz);
      root.add(chain);
    });
  };
  tableLamp(TABLES.tycoon.x, TABLES.tycoon.z, false);
  tableLamp(TABLES.poker.x, TABLES.poker.z, true);

  // Rugs under the tables
  const rugTex = (c1, c2) => TX.canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = c1; g.fillRect(0, 0, w, h);
    g.strokeStyle = c2; g.lineWidth = 18; g.strokeRect(24, 24, w - 48, h - 48);
    g.lineWidth = 5; g.strokeRect(60, 60, w - 120, h - 120);
    g.fillStyle = c2; g.globalAlpha = 0.35;
    for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) { g.beginPath(); g.moveTo(96 + i * 54, 80 + j * 54); g.lineTo(110 + i * 54, 96 + j * 54); g.lineTo(96 + i * 54, 112 + j * 54); g.lineTo(82 + i * 54, 96 + j * 54); g.fill(); }
  });
  [[TABLES.tycoon, '#6b1a1a', '#d4a24c'], [TABLES.poker, '#14304d', '#c9b37e']].forEach(([t, a, b]) => {
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 7.4), new THREE.MeshStandardMaterial({ map: rugTex(a, b), roughness: 1 }));
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(t.x, 0.006, t.z);
    rug.receiveShadow = true;
    root.add(rug);
  });

  // ---------- bar (north wall) ----------
  const barZ = -HZ + 1.9;
  const bx0 = -4, bx1 = 4;
  // The customers' side faces the room (+z); the bartender works between the counter and the back bar.
  rbox(bx1 - bx0, 1.05, 0.7, 0.03, woodDark, 0, 0.525, barZ, { cast: true });
  for (let x = bx0 + 0.5; x < bx1; x += 1) rbox(0.8, 0.75, 0.04, 0.01, woodMid, x, 0.55, barZ + 0.36);
  rbox(bx1 - bx0 + 0.2, 0.06, 0.85, 0.02, new THREE.MeshPhysicalMaterial({ map: TX.marble(), roughness: 0.15, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.06 }), 0, 1.08, barZ, { cast: true });
  box(bx1 - bx0, 0.05, 0.05, brass, 0, 0.12, barZ + 0.42); // foot rail
  collide(bx0 - 0.1, bx1 + 0.1, -HZ, barZ + 0.38); // counter + everything behind it
  // Stools
  for (let x = bx0 + 0.6; x < bx1; x += 1.2) {
    const s = new THREE.Group();
    s.position.set(x, 0, barZ + 0.95);
    root.add(s);
    const pole = new THREE.Mesh(Cyl(0.035, 0.035, 0.75, 10), chrome); pole.position.y = 0.38;
    const foot = new THREE.Mesh(TurnedSmooth([[0, 0], [0.235, 0], [0.245, 0.008], [0.2, 0.026], [0.09, 0.042], [0.045, 0.075], [0.035, 0.1]], 28), chrome);
    const ring = new THREE.Mesh(Ring3(0.17, 0.015, 8, 24), chrome); ring.rotation.x = Math.PI / 2; ring.position.y = 0.3;
    const seat = new THREE.Mesh(TurnedSmooth([[0, -0.05], [0.17, -0.05], [0.205, -0.035], [0.215, 0], [0.2, 0.04], [0.12, 0.062], [0, 0.068]], 28), leatherRed); seat.position.y = 0.78;
    const band = new THREE.Mesh(Ring3(0.196, 0.009, 8, 32), chrome); band.rotation.x = Math.PI / 2; band.position.y = 0.742;
    [pole, foot, ring, seat, band].forEach((m) => { m.castShadow = true; s.add(m); });
  }
  // Back bar: shelves, mirror, bottles
  const backZ = -HZ + 0.25;
  rbox(bx1 - bx0, 0.95, 0.5, 0.02, woodDark, 0, 0.475, backZ);
  const mirror = new THREE.Mesh(new THREE.PlaneGeometry(bx1 - bx0 - 0.6, 1.4), M('#8fa0ad', 0.32, { metalness: 1 })); // an old smoked mirror: it glows with the room, it doesn't glare
  mirror.position.set(0, 2.0, -HZ + 0.03);
  root.add(mirror);
  [1.35, 1.85, 2.35].forEach((y) => box(bx1 - bx0, 0.04, 0.3, woodDark, 0, y, -HZ + 0.17));
  // Bottles: merged per color group
  const bottleGeos = {};
  const labelGeos = {};
  const bottleColors = ['#2e7d32', '#6d3b12', '#b0bec5', '#8e1c1c', '#c9a227', '#1a237e', '#004d40'];
  [1.37, 1.87, 2.37].forEach((y) => {
    for (let x = bx0 + 0.25; x < bx1 - 0.1; x += 0.22 + TX.rand() * 0.08) {
      const tall = 0.22 + TX.rand() * 0.14;
      // Round-shouldered, square-shouldered or squat, with a lip and a cap.
      const style = Math.floor(TX.rand() * 3);
      const wide = 0.036 + TX.rand() * 0.01;
      const shoulder = tall * [0.55, 0.68, 0.5][style];
      const geo = TurnedSmooth([[0, 0], [wide * 0.92, 0], [wide, 0.006], [wide, shoulder * 0.5], [wide, shoulder], [wide * [0.6, 0.85, 0.7][style], shoulder + tall * 0.08], [0.015, tall * 0.84], [0.0135, tall * 0.94], [0.017, tall * 0.95], [0.017, tall], [0, tall]], 12, 16);
      const label = Cyl(wide + 0.0008, wide + 0.0008, shoulder * 0.42, 14, 1, true, 0, Math.PI * 1.1);
      label.rotateY(-Math.PI * 0.55);
      geo.translate(x, y + 0.02, -HZ + 0.17 + (TX.rand() - 0.5) * 0.1);
      const at = geo.boundingBox || (geo.computeBoundingBox(), geo.boundingBox);
      label.translate((at.min.x + at.max.x) / 2, y + 0.02 + shoulder * 0.45, (at.min.z + at.max.z) / 2);
      const lc = ['#efe6cf', '#d9c08a', '#f4f4f0', '#7a1d1d'][Math.floor(TX.rand() * 4)];
      (labelGeos[lc] = labelGeos[lc] || []).push(label);
      const c = bottleColors[Math.floor(TX.rand() * bottleColors.length)];
      (bottleGeos[c] = bottleGeos[c] || []).push(geo);
    }
  });
  // Coloured glass: see-through in the middle, bright reflections, darker towards the edge.
  Object.entries(bottleGeos).forEach(([c, geos]) => {
    // No `transmission` here: it makes three.js draw the whole room a second time every frame.
    const glass = new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03, transparent: true, opacity: 0.86, emissive: c, emissiveIntensity: 0.14, envMapIntensity: 1.6 });
    root.add(new THREE.Mesh(mergeGeometries(geos), enhance(glass, { sss: c, sssAmount: 1.6, rim: 0.8 })));
  });
  Object.entries(labelGeos).forEach(([c, geos]) => root.add(new THREE.Mesh(mergeGeometries(geos), M(c, 0.85))));
  // Beer taps
  const beer = TX.canvasTex(128, 128, (g, W) => { g.fillStyle = '#f6efd9'; g.fillRect(0, 0, W, W); g.fillStyle = '#1f6f78'; g.fillRect(0, 72, W, 56); g.fillStyle = '#7a4702'; g.textAlign = 'center'; g.font = '700 21px Fredoka, sans-serif'; g.fillText('BIRRA', 64, 38); g.font = '700 32px Fredoka, sans-serif'; g.fillText('IBRI', 64, 66); g.strokeStyle = '#f6efd9'; g.lineWidth = 6; g.beginPath(); g.moveTo(20, 94); g.quadraticCurveTo(42, 78, 64, 94); g.quadraticCurveTo(86, 110, 108, 94); g.stroke(); });
  for (let i = 0; i < 4; i++) {
    const tap = new THREE.Group();
    tap.position.set(-0.6 + i * 0.4, 1.11, barZ + 0.15);
    const base = new THREE.Mesh(Cyl(0.03, 0.03, 0.25, 10), chrome); base.position.y = 0.125;
    const handle = new THREE.Mesh(Rounded(0.05, 0.18, 0.05, 2, 0.015), M(['#c62828', '#f9a825', '#2e7d32', '#1565c0'][i], 0.4)); handle.position.y = 0.33;
    // The badge of our own beer: a wave for the Ibër.
    const badge = new THREE.Mesh(Cyl(0.036, 0.036, 0.012, 24), new THREE.MeshStandardMaterial({ map: beer, roughness: 0.4 })); badge.rotation.set(Math.PI / 2, Math.PI / 2, 0); badge.position.set(0, 0.33, 0.03);
    tap.add(base, handle, badge);
    root.add(tap);
  }
  // Pendants over the counter: the bar is somewhere you can see who you're talking to.
  const pendantShade = new THREE.MeshStandardMaterial({ color: '#7a2a16', roughness: 0.35, metalness: 0.2, side: THREE.DoubleSide });
  const pendantGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.5, 0.8), toneMapped: false });
  [-3.1, 3.1].forEach((x) => { // either side of the neon sign, so the cords and shades never cross it
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.2, 0.2, 20, 1, true), pendantShade);
    shade.position.set(x, 2.5, barZ + 0.1);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), pendantGlow);
    bulb.position.set(x, 2.45, barZ + 0.1);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, H - 2.6, 6), trim);
    cord.position.set(x, (H + 2.6) / 2, barZ + 0.1);
    root.add(shade, bulb, cord);
  });
  [-2.2, 2.2].forEach((x) => warm(x, 2.2, barZ + 1.1, 3.6, 6.5));
  // Neon sign above the bar
  const neonMat = new THREE.MeshBasicMaterial({ map: TX.canvasTex(1024, 400, paintLogo), transparent: true, toneMapped: false, color: new THREE.Color(2, 2, 2) });
  const neon = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 3.9 * 400 / 1024), neonMat);
  neon.position.set(0, 3.5, -HZ + 0.05);
  root.add(neon);
  const neonLight = new THREE.PointLight('#ff3b7a', 5, 7, 2);
  neonLight.position.set(0, 3.3, -HZ + 0.8);
  glows.push({ light: neonLight, k: 0.0035 });
  root.add(neonLight);
  let on = 0; // seconds since you walked in: the tubes need a few tries to light up
  animated.push((dt, t) => {
    on += dt;
    const flick = signOn(on) * ((Math.sin(t * 37) > 0.995 || (t % 11 > 10.85)) ? 0.35 : 1);
    neonMat.color.setScalar(1.15 * flick);
    neonLight.intensity = 5 * flick;
  });

  // ---------- fireplace lounge (south wall) ----------
  const fpZ = HZ - 0.45;
  const brickMat = new THREE.MeshStandardMaterial({ map: TX.brick(), roughness: 0.9 });
  // A chimney with a real opening for the fire. The bricks are laid by position, so they line up
  // from one piece to the next.
  const bricks = (w, h, x, y) => {
    const m = box(w, h, 0.9, brickMat, x, y, fpZ, { cast: true });
    m.geometry = m.geometry.clone();
    const p = m.geometry.attributes.position, n = m.geometry.attributes.normal, uv = m.geometry.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (Math.abs(n.getX(i)) > 0.5 ? p.getZ(i) : p.getX(i) + x) / 3.2, (Math.abs(n.getY(i)) > 0.5 ? p.getZ(i) : p.getY(i) + y) / 2.4);
  };
  bricks(0.8, 2.4, -1.2, 1.2); bricks(0.8, 2.4, 1.2, 1.2); bricks(1.6, 1.3, 0, 1.75);
  box(3.6, 0.12, 1.1, woodDark, 0, 2.45, fpZ - 0.1, { cast: true }); // mantel
  const soot = M('#1a100a', 1);
  box(1.6, 1.1, 0.06, soot, 0, 0.55, fpZ + 0.2); box(0.02, 1.1, 0.64, soot, -0.79, 0.55, fpZ - 0.12); box(0.02, 1.1, 0.64, soot, 0.79, 0.55, fpZ - 0.12); // firebox
  box(3.4, 0.08, 1.4, M('#3a3a3a', 0.6), 0, 0.04, fpZ - 0.4); // hearth
  collide(-1.8, 1.8, fpZ - 1.1, HZ);
  // logs
  [[-0.3, 0.3], [0.25, -0.3], [0, 0]].forEach(([x, r], i) => {
    const log = new THREE.Mesh(Cyl(0.07, 0.08, 0.9, 10), M('#3e2615', 1));
    log.rotation.set(0, r, Math.PI / 2);
    log.position.set(x * 0.3, 0.17 + i * 0.07, fpZ - 0.38);
    root.add(log);
  });
  // flames
  const flames = [];
  // Nine flames drawn as one thing.
  const tongue = new THREE.LatheGeometry([[0.25, -0.5], [0.8, -0.38], [1, -0.2], [0.85, 0], [0.5, 0.2], [0.2, 0.38], [0, 0.5]].map(([x, y]) => new THREE.Vector2(x, y)), 12);
  const fire = new THREE.InstancedMesh(tongue, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), 9);
  fire.position.set(0, 0.42, fpZ - 0.38); fire.userData.dynamic = true; fire.frustumCulled = false;
  for (let i = 0; i < 9; i++) {
    const r = 0.09 + TX.rand() * 0.06, h = 0.4 + TX.rand() * 0.3;
    fire.setColorAt(i, i % 3 ? new THREE.Color(1.5, 0.42, 0.05) : new THREE.Color(1.7, 0.85, 0.16));
    flames.push({ r, h, x: -0.45 + i * 0.11, z: (TX.rand() - 0.5) * 0.15, phase: TX.rand() * 10 });
  }
  root.add(fire);
  const flameAt = new THREE.Object3D();
  let fireScale = 1;
  const fireLight = new THREE.PointLight('#ff8a2a', 9, 9, 1.6);
  fireLight.position.set(0, 0.8, fpZ - 1.0);
  glows.push({ light: fireLight, k: 0.0042 });
  root.add(fireLight);
  animated.push((dt, t) => {
    flames.forEach(({ r, h, x, z, phase }, i) => {
      const s = 0.75 + Math.sin(t * 9 + phase) * 0.15 + Math.sin(t * 23 + phase * 2) * 0.1;
      const wide = r * (1 - (s - 1) * 0.5);
      flameAt.scale.set(wide, s * h, wide);
      flameAt.position.set(x, (s - 1) * 0.15, z);
      flameAt.rotation.y = t * 2 + phase;
      flameAt.updateMatrix();
      fire.setMatrixAt(i, flameAt.matrix);
    });
    fire.instanceMatrix.needsUpdate = true;
    fireLight.intensity = (8 + Math.sin(t * 13) * 1.2 + Math.sin(t * 31) * 0.8) * fireScale;
  });
  // Couch + armchairs facing the fire
  const couch = (x, z, ry, w) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    root.add(g);
    const parts = [
      [w, 0.42, 0.95, 0, 0.3, 0, { r: 0.05, puff: 0.012 }],
      [w, 0.75, 0.25, 0, 0.72, 0.38, { r: 0.1, puff: 0.03, tufts: { face: 'z', sign: -1, cols: Math.max(2, Math.round(w * 2.4)), rows: 2, depth: 0.045 } }],
      [0.24, 0.62, 0.95, -w / 2, 0.5, 0, { r: 0.1, puff: 0.02 }], [0.24, 0.62, 0.95, w / 2, 0.5, 0, { r: 0.1, puff: 0.02 }],
    ];
    parts.forEach(([pw, ph, pd, px, py, pz, soft]) => {
      const geo = Cushion(pw, ph, pd, soft);
      const m = new THREE.Mesh(geo, leatherBrown);
      if (soft.tufts) geo.userData.buttons.forEach(([bx, by, bz]) => { const b = new THREE.Mesh(Ball(0.014, 10, 8), brass); b.position.set(px + bx, py + by, pz + bz); g.add(b); });
      m.position.set(px, py, pz); m.castShadow = true; m.receiveShadow = true;
      g.add(m);
    });
    const cushions = Math.max(1, Math.round(w / 0.9));
    for (let i = 0; i < cushions; i++) {
      const c = new THREE.Mesh(Cushion(w / cushions - 0.06, 0.16, 0.76, { r: 0.06, puff: 0.035 }), leatherBrown);
      c.position.set(-w / 2 + (i + 0.5) * (w / cushions), 0.58, -0.05);
      c.castShadow = true;
      g.add(c);
    }
    [[-w / 2 + 0.1, -0.4], [w / 2 - 0.1, -0.4], [-w / 2 + 0.1, 0.4], [w / 2 - 0.1, 0.4]].forEach(([fx, fz]) => {
      const leg = new THREE.Mesh(Cyl(0.03, 0.02, 0.1, 8), trim);
      leg.position.set(fx, 0.05, fz);
      g.add(leg);
    });
    return g;
  };
  couch(0, HZ - 4.4, Math.PI, 3.2);
  couch(-3.1, HZ - 2.8, Math.PI / 2 + Math.PI, 1.1);
  couch(3.1, HZ - 2.8, -Math.PI / 2 + Math.PI, 1.1);
  collide(-1.8, 1.8, HZ - 4.95, HZ - 3.85);
  collide(-3.7, -2.5, HZ - 3.4, HZ - 2.2);
  collide(2.5, 3.7, HZ - 3.4, HZ - 2.2);
  // Coffee table with props
  rbox(1.6, 0.06, 0.8, 0.02, woodDark, 0, 0.45, HZ - 2.7, { cast: true });
  [[-0.7, -0.33], [0.7, -0.33], [-0.7, 0.33], [0.7, 0.33]].forEach(([x, z]) => box(0.05, 0.42, 0.05, trim, x, 0.21, HZ - 2.7 + z));
  collide(-0.85, 0.85, HZ - 3.15, HZ - 2.25);
  const mug = new THREE.Mesh(Cyl(0.045, 0.04, 0.1, 16), M('#eeeeee', 0.3));
  add(mug, 0.4, 0.53, HZ - 2.6, { cast: true });
  const deck = new THREE.Mesh(Rounded(0.09, 0.04, 0.13, 2, 0.008), M('#b71c1c', 0.4));
  add(deck, -0.3, 0.5, HZ - 2.75, { ry: 0.4, cast: true });
  // Rug in the lounge
  const loungeRug = new THREE.Mesh(new THREE.CircleGeometry(2.6, 48), new THREE.MeshStandardMaterial({ map: TX.fabric('#5b2a1a', [4, 4]), roughness: 1 }));
  loungeRug.rotation.x = -Math.PI / 2;
  loungeRug.position.set(0, 0.007, HZ - 2.8);
  loungeRug.receiveShadow = true;
  root.add(loungeRug);

  // ---------- posters ----------
  /** kind: one of the posters in posters.js. */
  const poster = (kind, x, z, ry, w = 1.35) => {
    const map = posterTexture(kind);
    const h = w * RATIO;
    const g = new THREE.Group();
    g.position.set(x, 2.45, z);
    g.rotation.y = ry;
    root.add(g);
    const frame = new THREE.Mesh(Rounded(w + 0.16, h + 0.16, 0.06, 2, 0.02), M('#1a120b', 0.35));
    frame.position.z = 0.03;
    const art = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map, roughness: 0.6 }));
    art.position.z = 0.065;
    const glassP = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.06, roughness: 0.02, metalness: 0.4 }));
    glassP.position.z = 0.07;
    g.add(frame, art, glassP);
    // little brass picture light
    const lamp = new THREE.Mesh(Cyl(0.03, 0.03, w * 0.6, 12), brass);
    lamp.rotation.z = Math.PI / 2;
    lamp.position.set(0, h / 2 + 0.18, 0.16);
    g.add(lamp);
    return g;
  };
  // Behind the Mitro Tycoon table, on the west wall
  poster('wanted', -HX + 0.02, -3.4, Math.PI / 2, 1.25);
  poster('movie', -HX + 0.02, 0.5, Math.PI / 2, 1.4);
  poster('fight', -HX + 0.02, 4.4, Math.PI / 2, 1.25);
  poster('cards', HX - 0.02, 0.5, -Math.PI / 2, 1.3);
  poster('title', 0, HZ - 0.95, Math.PI, 0.95).position.y = 3.35; // above the mantel
  // Near the bar
  poster('fight2', -9.7, -HZ + 0.02, 0, 1.0);
  poster('wanted2', -7.1, -HZ + 0.02, 0, 1.0);
  poster('movie2', 8.3, -HZ + 0.02, 0, 1.0);

  // ---------- bookshelves (west corners) + plants ----------
  const bookshelf = (x, z, ry) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    root.add(g);
    const sides = [[0.06, 2.6, 0.45, -0.97, 1.3], [0.06, 2.6, 0.45, 0.97, 1.3], [2, 0.06, 0.45, 0, 2.6], [2, 0.06, 0.45, 0, 0.03], [2, 2.6, 0.03, 0, 1.3, -0.21]];
    sides.forEach(([w, h, d, px, py, pz = 0]) => { const m = new THREE.Mesh(Box(w, h, d), woodDark); m.position.set(px, py, pz); m.castShadow = true; g.add(m); });
    const books = {};
    const colors = ['#8e1c1c', '#1b3a5c', '#2e5d32', '#7a5c1e', '#4a235a', '#b5651d', '#263238'];
    for (let r = 0; r < 5; r++) {
      const y = 0.06 + r * 0.51;
      if (r > 0) { const sh = new THREE.Mesh(Box(1.9, 0.04, 0.42), woodDark); sh.position.y = y; g.add(sh); }
      let bxp = -0.9;
      while (bxp < 0.85) {
        const bw = 0.04 + TX.rand() * 0.05;
        const bh = 0.28 + TX.rand() * 0.14;
        const lean = TX.rand() < 0.08 ? 0.25 : 0;
        const geo = Box(bw, bh, 0.28);
        geo.rotateZ(lean);
        geo.translate(bxp + bw / 2, y + 0.02 + bh / 2, 0);
        const c = colors[Math.floor(TX.rand() * colors.length)];
        (books[c] = books[c] || []).push(geo);
        bxp += bw + 0.004 + (lean ? 0.06 : 0);
      }
    }
    Object.entries(books).forEach(([c, geos]) => g.add(new THREE.Mesh(mergeGeometries(geos), M(c, 0.85))));
  };
  bookshelf(-HX + 0.28, -8.6, Math.PI / 2);
  bookshelf(-HX + 0.28, 8.6, Math.PI / 2);
  collide(-HX, -HX + 0.55, -9.7, -7.5);
  collide(-HX, -HX + 0.55, 7.5, 9.7);

  const potMat = M('#7b4a2d', 0.75);
  const leafMats = ['#2c6b2f', '#3b8040'].map((c) => enhance(M(c, 0.5, { side: THREE.DoubleSide }), { noise: 0.5, scale: 30, sss: '#a5d94a', sssAmount: 1.3 }));
  const plant = (x, z) => {
    const pot = new THREE.Mesh(TurnedSmooth([[0, 0], [0.22, 0], [0.24, 0.02], [0.29, 0.3], [0.31, 0.5], [0.345, 0.52], [0.345, 0.58], [0.31, 0.59], [0.29, 0.54], [0, 0.53]], 24), potMat);
    add(pot, x, 0, z, { cast: true });
    for (let i = 0; i < 26; i++) {
      const ring = i / 26;
      const leaf = new THREE.Mesh(Leaf(0.55 + TX.rand() * 0.35, 0.13 + TX.rand() * 0.05, 0.35 + ring * 1.25 + TX.rand() * 0.3), leafMats[i % 2]);
      leaf.position.set(x, 0.53, z);
      leaf.rotation.y = i * 2.399963;
      leaf.translateZ(0.03 + ring * 0.07);
      leaf.castShadow = true;
      leaf.receiveShadow = true;
      root.add(leaf);
    }
    collide(x - 0.4, x + 0.4, z - 0.4, z + 0.4);
  };
  plant(-HX + 0.6, -HZ + 0.6); plant(HX - 0.6, -HZ + 0.6); plant(-HX + 0.6, HZ - 0.6); plant(HX - 0.6, HZ - 0.6);
  plant(-5, -HZ + 0.6); plant(5, -HZ + 0.6);

  // ---------- east wall: windows, dartboard, jukebox, door ----------
  const curtainMat = enhance(surface(new THREE.MeshPhysicalMaterial({ map: TX.fabric('#5c1a1a', [2, 4]), roughness: 0.95, side: THREE.DoubleSide, sheen: 1, sheenRoughness: 0.45, sheenColor: new THREE.Color('#c04a3a') })), { noise: 0.25, scale: 60 }); // velvet
  WINDOWS.forEach((z) => {
    const g = new THREE.Group();
    g.position.set(HX - 0.02, 2.2, z);
    g.rotation.y = -Math.PI / 2;
    root.add(g);
    const view = sky().glass(2.4, 1.8);
    view.position.z = 0.01;
    g.add(view);
    [[2.6, 0.1, 0, 0.95], [2.6, 0.1, 0, -0.95], [0.1, 2, -1.25, 0], [0.1, 2, 1.25, 0], [0.06, 1.8, 0, 0], [2.4, 0.06, 0, 0]].forEach(([w, h, px, py]) => {
      const f = new THREE.Mesh(Box(w, h, 0.08), trim);
      f.position.set(px, py, 0.04);
      f.castShadow = true;
      g.add(f);
    });
    [-1, 1].forEach((s) => {
      const curtain = new THREE.Mesh(Drape(0.6, 2.6), curtainMat);
      curtain.castShadow = curtain.receiveShadow = true;
      curtain.position.set(s * 1.5, -0.1, 0.12);
      g.add(curtain);
    });
    const rod = new THREE.Mesh(Cyl(0.02, 0.02, 3.6, 8), brass);
    rod.rotation.z = Math.PI / 2;
    rod.position.set(0, 1.25, 0.14);
    g.add(rod);
  });
  // The dartboard is darts.js / dartsArea.js (it's playable).
  // Jukebox
  const juke = new THREE.Group();
  juke.position.set(HX - 0.6, 0, -9.6);
  juke.rotation.y = -Math.PI / 4;
  root.add(juke);
  const jb = new THREE.Mesh(Rounded(1.0, 1.6, 0.6, 4, 0.12), M('#5d2a12', 0.35));
  jb.position.y = 0.8; jb.castShadow = true; juke.add(jb);
  const arch = new THREE.Mesh(Ring3(0.42, 0.06, 12, 32, Math.PI), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1, 0.2), toneMapped: false }));
  arch.position.set(0, 1.18, -0.31); arch.rotation.y = Math.PI;
  arch.userData.dynamic = true; // its colour cycles
  juke.add(arch);
  const jscreen = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.35), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.5, 2), toneMapped: false }));
  jscreen.position.set(0, 1.0, -0.305); jscreen.rotation.y = Math.PI;
  jscreen.userData.dynamic = true;
  juke.add(jscreen);
  collide(HX - 1.3, HX, -10.5, -8.8);
  animated.push((dt, t) => {
    arch.material.color.setHSL((t * 0.08) % 1, 1, 0.6).multiplyScalar(2.2);
    jscreen.material.color.setHSL((t * 0.08 + 0.5) % 1, 0.8, 0.6).multiplyScalar(1.6);
  });
  // Door
  const door = new THREE.Group();
  door.position.set(HX - 0.03, 0, 3.3);
  door.rotation.y = -Math.PI / 2;
  root.add(door);
  const dslab = new THREE.Mesh(Box(1.1, 2.3, 0.06), woodDark); dslab.position.y = 1.15; door.add(dslab);
  [[1.3, 0.1, 0, 2.35], [0.1, 2.4, -0.6, 1.2], [0.1, 2.4, 0.6, 1.2]].forEach(([w, h, x, y]) => { const f = new THREE.Mesh(Box(w, h, 0.1), trim); f.position.set(x, y, 0.02); door.add(f); });
  const knob = new THREE.Mesh(Ball(0.04, 12, 10), brass); knob.position.set(0.4, 1.05, 0.06); door.add(knob);
  const exitSign = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.16), new THREE.MeshBasicMaterial({ map: TX.neon('EXIT', '#43a047'), transparent: true, toneMapped: false, color: new THREE.Color(1.6, 1.6, 1.6) }));
  exitSign.position.set(0, 2.6, 0.05); door.add(exitSign);

  // ---------- chalkboard scoreboard (east wall, between the POKER NIGHT poster and the window) ----------
  const CB = { w: 2.9, h: 1.8, z: -2.95, y: 2.25 };
  const cb = new THREE.Group();
  cb.position.set(HX - 0.02, CB.y, CB.z);
  cb.rotation.y = -Math.PI / 2;
  root.add(cb);
  const frameMat = new THREE.MeshStandardMaterial({ map: TX.darkWood([2, 1]), color: '#a0703f', roughness: 0.55 });
  [[CB.w + 0.24, 0.12, 0, CB.h / 2 + 0.06], [CB.w + 0.24, 0.12, 0, -CB.h / 2 - 0.06], [0.12, CB.h, -CB.w / 2 - 0.06, 0], [0.12, CB.h, CB.w / 2 + 0.06, 0]].forEach(([w, h, x, y]) => {
    const f = new THREE.Mesh(Rounded(w, h, 0.07, 2, 0.02), frameMat);
    f.position.set(x, y, 0.035);
    f.castShadow = true;
    cb.add(f);
  });
  const backing = new THREE.Mesh(Box(CB.w, CB.h, 0.02), M('#1e2321', 1));
  backing.position.z = 0.012;
  cb.add(backing);
  // The slate: world.js draws the chalk scoreboard onto this material's texture.
  const slateMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, metalness: 0, envMapIntensity: 0, emissive: '#ffffff', emissiveIntensity: 0.18 });
  const slate = new THREE.Mesh(new THREE.PlaneGeometry(CB.w, CB.h), slateMat);
  slate.position.z = 0.024;
  cb.add(slate);
  // Ledge with chalk sticks and an eraser.
  const ledge = new THREE.Mesh(Rounded(CB.w + 0.1, 0.035, 0.11, 2, 0.012), frameMat);
  ledge.position.set(0, -CB.h / 2 - 0.13, 0.07);
  ledge.castShadow = true;
  cb.add(ledge);
  [['#f4f1e8', -1.0, 0.2], ['#f4f1e8', -0.86, -0.3], ['#ffe27a', 0.55, 0.1], ['#ff9ec4', 0.7, -0.15], ['#9fd9ff', 1.1, 0.35]].forEach(([c, x, r]) => {
    const stick = new THREE.Mesh(Cyl(0.0065, 0.0065, x < 0 ? 0.085 : 0.055, 8), M(c, 1));
    stick.rotation.set(Math.PI / 2, 0, Math.PI / 2 + r);
    stick.position.set(x, -CB.h / 2 - 0.106, 0.08);
    cb.add(stick);
  });
  const eraser = new THREE.Group();
  const eTop = new THREE.Mesh(Rounded(0.16, 0.035, 0.065, 2, 0.01), M('#8d5a32', 0.6));
  const eFelt = new THREE.Mesh(Box(0.155, 0.018, 0.06), M('#3d3d3d', 1));
  eFelt.position.y = -0.026;
  eraser.add(eTop, eFelt);
  eraser.position.set(-0.25, -CB.h / 2 - 0.068, 0.075);
  eraser.rotation.y = 0.12;
  cb.add(eraser);
  // Picture lamp so the board reads from across the room.
  const cbLamp = new THREE.Mesh(Cyl(0.03, 0.03, 1.6, 12), brass);
  cbLamp.rotation.z = Math.PI / 2;
  cbLamp.position.set(0, CB.h / 2 + 0.22, 0.2);
  cb.add(cbLamp);
  const cbLight = new THREE.SpotLight('#fff2dc', 6, 5, 0.9, 0.85, 1.5);
  cbLight.userData.keep = true; // phones keep this one: the chalkboard and the dartboard are read by it
  cbLight.position.set(HX - 0.45, CB.y + CB.h / 2 + 0.2, CB.z);
  cbLight.target.position.set(HX, CB.y - 0.3, CB.z);
  root.add(cbLight, cbLight.target);

  // ---------- cigarette machine (north wall, left of the bar) ----------
  // An old vending machine: wood and chrome, a glowing panel of brands and a row of pull knobs.
  const cm = new THREE.Group();
  cm.position.set(-6.15, 0, -HZ + 0.36);
  root.add(cm);
  const cmBody = new THREE.Mesh(Rounded(0.78, 1.72, 0.52, 3, 0.04), new THREE.MeshStandardMaterial({ map: TX.darkWood([1, 2]), color: '#7a3b1c', roughness: 0.45 }));
  cmBody.position.y = 0.86;
  cmBody.castShadow = true;
  cm.add(cmBody);
  const cmTop = new THREE.Mesh(Rounded(0.82, 0.08, 0.56, 2, 0.02), chrome);
  cmTop.position.y = 1.74;
  cm.add(cmTop);
  const paintPanel = (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#fff4d6'); grad.addColorStop(1, '#ffd98a');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    g.fillStyle = '#7a1d1d'; g.font = '700 30px Georgia, serif'; g.textAlign = 'center'; g.fillText(sweets.on ? 'LOLLIPOPS' : 'CIGARETTES', w / 2, 38);
    const brands = sweets.on ? [['QERSHI', '#c4161c'], ['MOLLË', '#3c8f2b'], ['BOROVNICË', '#3b4fb0'], ['LIMON', '#b98d0c'], ['PJESHKË', '#d9692a'], ['RRUSH', '#7a3a9c']] : [['TREPÇA', '#a87414'], ['MINIERA', '#1b5e20'], ['IBRI BLU', '#0d47a1'], ['MJEGULL', '#5b6577'], ['KATUND', '#9c3d16'], ['NATA', '#212121']];
    brands.forEach(([b, c], i) => {
      const x = 22 + (i % 3) * 74;
      const y = 62 + Math.floor(i / 3) * 120;
      g.fillStyle = '#f6f2e8'; g.fillRect(x, y, 62, 96);
      g.fillStyle = c; g.fillRect(x, y, 62, 40);
      g.fillStyle = '#fff'; g.font = '700 12px Georgia, serif'; g.fillText(b, x + 31, y + 25);
      g.fillStyle = c; g.font = '600 10px Georgia, serif'; g.fillText(i || sweets.on ? '20' : 'GOLD', x + 31, y + 75);
    });
    g.fillStyle = '#7a1d1d'; g.font = '600 18px Georgia, serif'; g.fillText('PULL KNOB', w / 2, h - 16);
  };
  const cmPanelTex = TX.canvasTex(256, 320, paintPanel);
  /** Cigarettes or lollipops: painted again when the setting changes. */
  const paintMachine = () => { const c = cmPanelTex.image; const g = c.getContext('2d'); g.setTransform(c.width / 256, 0, 0, c.height / 320, 0, 0); paintPanel(g, 256, 320); cmPanelTex.needsUpdate = true; };
  const cmPanel = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.75), new THREE.MeshStandardMaterial({ map: cmPanelTex, emissive: '#ffffff', emissiveMap: cmPanelTex, emissiveIntensity: 0.55, roughness: 0.4 }));
  cmPanel.position.set(0, 1.25, 0.265);
  cm.add(cmPanel);
  const cmGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.77), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.05, transparent: true, opacity: 0.12, envMapIntensity: 1 }));
  cmGlass.position.set(0, 1.25, 0.27);
  cm.add(cmGlass);
  const cmKnobs = [];
  for (let i = 0; i < 6; i++) {
    const knob = new THREE.Group();
    const stem = new THREE.Mesh(Cyl(0.012, 0.012, 0.06, 8), chrome);
    stem.rotation.x = Math.PI / 2;
    stem.position.z = 0.03;
    const handle = new THREE.Mesh(Cyl(0.028, 0.028, 0.02, 16), chrome);
    handle.rotation.x = Math.PI / 2;
    handle.position.z = 0.065;
    knob.add(stem, handle);
    knob.position.set(-0.27 + i * 0.108, 0.74, 0.26);
    knob.userData.dynamic = true;
    cm.add(knob);
    cmKnobs.push(knob);
  }
  const tray = new THREE.Mesh(Box(0.4, 0.1, 0.08), chrome);
  tray.position.set(0, 0.42, 0.27);
  cm.add(tray);
  collide(-6.6, -5.7, -HZ, -HZ + 0.66);

  // ---------- smoke alarm (ceiling, between the lounge and the tables) ----------
  const alarm = new THREE.Group();
  alarm.position.set(2, H - 0.025, 3);
  root.add(alarm);
  const alarmBody = new THREE.Mesh(Cyl(0.075, 0.085, 0.04, 24), M('#efefe8', 0.6));
  alarm.add(alarmBody);
  const alarmLed = new THREE.Mesh(Ball(0.008, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 0.05, 0.05), toneMapped: false }));
  alarmLed.position.set(0.04, -0.022, 0);
  alarmLed.userData.dynamic = true;
  alarm.add(alarmLed);

  // ---------- clock (north wall, real time) ----------
  const clock = new THREE.Group();
  clock.position.set(-8.5, 3.55, -HZ + 0.05);
  root.add(clock);
  const face = TX.canvasTex(256, 256, (g, w) => {
    const c = w / 2;
    g.fillStyle = '#f7efdc'; g.beginPath(); g.arc(c, c, 124, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#2a170c'; g.lineWidth = 8; g.stroke();
    g.fillStyle = '#2a170c'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 26px Georgia, serif';
    for (let i = 1; i <= 12; i++) { const a = (i / 12) * Math.PI * 2 - Math.PI / 2; g.fillText(String(i), c + Math.cos(a) * 96, c + Math.sin(a) * 96); }
  });
  const cface = new THREE.Mesh(new THREE.CircleGeometry(0.4, 40), new THREE.MeshStandardMaterial({ map: face, roughness: 0.6 }));
  cface.position.z = 0.03;
  const crim = new THREE.Mesh(Ring3(0.41, 0.035, 10, 40), brass);
  crim.position.z = 0.03;
  clock.add(cface, crim);
  const hand = (len, w) => { const h = new THREE.Mesh(Box(w, len, 0.01), M('#111', 0.5)); h.geometry.translate(0, len / 2, 0); h.position.z = 0.05; h.userData.dynamic = true; clock.add(h); return h; };
  const hh = hand(0.2, 0.03), mh = hand(0.3, 0.02), sh = hand(0.33, 0.008);
  sh.material = M('#c62828', 0.5);
  animated.push(() => {
    const d = new Date();
    const s = d.getSeconds() + d.getMilliseconds() / 1000;
    const m = d.getMinutes() + s / 60;
    const h = (d.getHours() % 12) + m / 60;
    sh.rotation.z = -(s / 60) * Math.PI * 2;
    mh.rotation.z = -(m / 60) * Math.PI * 2;
    hh.rotation.z = -(h / 12) * Math.PI * 2;
  });

  // ---------- ceiling fan (between the tables) ----------
  const fan = new THREE.Group();
  fan.position.set(0, H - 0.55, 0.5);
  root.add(fan);
  const motor = new THREE.Mesh(Cyl(0.18, 0.15, 0.2, 20), brass);
  const rod2 = new THREE.Mesh(Cyl(0.025, 0.025, 0.5, 8), brass); rod2.position.y = 0.3;
  fan.add(motor, rod2);
  const blades = new THREE.Group();
  blades.userData.dynamic = true;
  for (let i = 0; i < 5; i++) {
    const b = new THREE.Mesh(Rounded(0.9, 0.02, 0.2, 2, 0.01), woodDark);
    b.position.x = 0.6;
    const arm = new THREE.Group();
    arm.rotation.y = (i / 5) * Math.PI * 2;
    b.rotation.x = 0.15;
    arm.add(b);
    blades.add(arm);
  }
  blades.position.y = -0.08;
  fan.add(blades);
  animated.push((dt) => { blades.rotation.y += dt * 2.2; });

  // Coat rack near the door
  const rack = new THREE.Group();
  rack.position.set(HX - 0.6, 0, 5.2);
  root.add(rack);
  const pole = new THREE.Mesh(Cyl(0.03, 0.04, 1.9, 10), woodDark); pole.position.y = 0.95;
  const rbase = new THREE.Mesh(Cyl(0.25, 0.28, 0.05, 16), woodDark); rbase.position.y = 0.03;
  rack.add(pole, rbase);
  for (let i = 0; i < 4; i++) { const hook = new THREE.Mesh(Cyl(0.012, 0.012, 0.22, 6), brass); hook.position.set(Math.cos(i * 1.57) * 0.08, 1.8, Math.sin(i * 1.57) * 0.08); hook.rotation.set(Math.sin(i * 1.57) * 0.9, 0, -Math.cos(i * 1.57) * 0.9); rack.add(hook); }
  const hoodie = new THREE.Mesh(Pill(0.15, 0.4, 6, 12), velvet); hoodie.position.set(0.12, 1.45, 0); hoodie.rotation.z = 0.15; hoodie.castShadow = true; rack.add(hoodie);
  collide(HX - 0.9, HX - 0.3, 4.9, 5.5);

  // Normal maps, roughness maps and procedural noise for everything that doesn't have its own yet.
  [leatherRed, leatherBrown].forEach((m) => enhance(surface(m), { noise: 0.35, scale: 24, rim: 0.12 }));
  upgrade(root);
  root.traverse((o) => { if (o.isMesh && !o.userData.shell) o.receiveShadow = true; }); // (and fewer shader variants)

  // Everything that doesn't move becomes one mesh per material: hundreds of draw calls fewer.
  mergeStatic(root);

  // The lights stay in the scene when the hall is hidden (you're in another area): three.js rebuilds
  // every shader when the number of lights changes.
  const moved = [];
  root.traverse((o) => { if (o.isLight) moved.push(o); });
  moved.forEach((l) => { scene.attach(l); if (l.target) scene.attach(l.target); });

  return {
    root,
    floor,
    shell: { wall: wallpaper, floor: floor.material, ceiling: ceiling.material, own }, // for the interior themes
    colliders,
    /** Lights that show in the air and in the shadows' quality (postfx.js, world.js). */
    atmosphere: { lamps, moon: sun.moon, fill: sun.fill, glows },
    /** Soft floor areas (footsteps sound muffled there). */
    rugs: [
      ...[TABLES.tycoon, TABLES.poker].map((t) => ({ x: t.x, z: t.z, hw: 4.3, hd: 3.7 })),
      { x: 0, z: HZ - 2.8, r: 2.6 },
    ],
    /**
     * Where furniture stands on the floor, for the soft contact shadows (atmosphere.js):
     * { x, z, w, d, ry, round, a }. The game tables and their chairs are added by world.js.
     */
    footprints: [
      // the bar and its stools
      { x: 0, z: barZ, w: bx1 - bx0 + 0.9, d: 1.5, a: 0.9 },
      ...Array.from({ length: Math.ceil((bx1 - bx0 - 0.6) / 1.2) }, (_, i) => ({ x: bx0 + 0.6 + i * 1.2, z: barZ + 0.95, w: 0.95, d: 0.95, round: true, a: 0.85 })),
      // lounge: couch, two armchairs, coffee table, hearth
      { x: 0, z: HZ - 4.4, w: 3.9, d: 1.55, a: 0.95 },
      { x: -3.1, z: HZ - 2.8, w: 1.55, d: 1.75, a: 0.95 },
      { x: 3.1, z: HZ - 2.8, w: 1.55, d: 1.75, a: 0.95 },
      { x: 0, z: HZ - 2.7, w: 2.0, d: 1.2, a: 0.6 },
      { x: 0, z: HZ - 0.75, w: 4.2, d: 2.0, a: 0.7 },
      // bookshelves, cigarette machine, jukebox, coat rack, plants
      { x: -HX + 0.3, z: -8.6, w: 1.1, d: 2.5, a: 0.9 },
      { x: -HX + 0.3, z: 8.6, w: 1.1, d: 2.5, a: 0.9 },
      { x: -6.15, z: -HZ + 0.4, w: 1.25, d: 1.2, a: 0.9 },
      { x: HX - 0.6, z: -9.6, w: 1.9, d: 1.9, round: true, a: 0.9 },
      { x: HX - 0.6, z: 5.2, w: 1.0, d: 1.0, round: true, a: 0.7 },
      ...[[-HX + 0.6, -HZ + 0.6], [HX - 0.6, -HZ + 0.6], [-HX + 0.6, HZ - 0.6], [HX - 0.6, HZ - 0.6], [-5, -HZ + 0.6], [5, -HZ + 0.6]]
        .map(([x, z]) => ({ x, z, w: 1.3, d: 1.3, round: true, a: 0.85 })),
      // where the floor meets the walls
      { x: 0, z: -HZ, w: HX * 2 + 2, d: 2.2, a: 0.55 }, { x: 0, z: HZ, w: HX * 2 + 2, d: 2.2, a: 0.55 },
      { x: -HX, z: 0, w: 2.2, d: HZ * 2 + 2, a: 0.55 }, { x: HX, z: 0, w: 2.2, d: HZ * 2 + 2, a: 0.55 },
    ],
    /** The lamps over the game tables: [{ x, z, wide }]. */
    tableLamps: [{ x: TABLES.tycoon.x, z: TABLES.tycoon.z, wide: false }, { x: TABLES.poker.x, z: TABLES.poker.z, wide: true }],
    /** Where ambient sounds come from. */
    sounds: { fire: new THREE.Vector3(0, 0.5, fpZ - 0.4) },
    /** Room lights ([light, base intensity]) — the smoke alarm makes them flicker. */
    lights,
    /** The smoke alarm on the ceiling and its LED. */
    alarm: { pos: alarm.position.clone(), led: alarmLed },
    /** The cigarette machine: walk-up zone, where packs drop out, and its knobs (pulled when you buy). */
    paintMachine,
    cigMachine: { zone: { minX: -7.3, maxX: -5.0, minZ: -HZ + 0.1, maxZ: -HZ + 2.1 }, tray: new THREE.Vector3(-6.15, 0.44, -HZ + 0.66), knobs: cmKnobs },
    /** The bar: where you can order (walk-up zone), where the bartender stands, the counter top. */
    bar: {
      zone: { minX: bx0 - 0.2, maxX: bx1 + 0.2, minZ: barZ + 0.35, maxZ: barZ + 2.0 },
      bartender: new THREE.Vector3(0, 0, barZ - 0.68),
      counterY: 1.11,
      counterZ: barZ + 0.2,
    },
    /** The chalkboard scoreboard: world.js paints its texture. */
    chalkboard: { material: slateMat, width: CB.w, height: CB.h, center: new THREE.Vector3(HX - 0.05, CB.y, CB.z) },
    update(dt, t) { animated.forEach((f) => f(dt, t)); },
    /** The power is out (k = 1): what is left is candlelight, strongest over the tables, so cards stay readable. */
    setDark(k, flicker = 1) {
      const T = this.theme || ROOM_THEMES.classic;
      const less = (x, to) => x * (1 - k + k * to);
      const c = new THREE.Color('#ff9d45');
      hemi.intensity = less(T.hemi[2] * (this.hemiBoost || 1), 0.3);
      lights.warm.forEach(([l, base]) => { l.color.set(T.warm[0]).lerp(c, k * 0.7); l.intensity = less(base * T.warm[1], 0.14 * flicker); });
      lights.spots.forEach(([l, base]) => { l.color.set(T.spot[0]).lerp(c, k * 0.7); l.intensity = less(base * T.spot[1], 0.45 * flicker); });
    },
    /** Re-light the room for a theme (see ROOM_THEMES). */
    setTheme(name) {
      const T = ROOM_THEMES[name] || ROOM_THEMES.classic;
      this.theme = T;
      scene.background = new THREE.Color(T.bg);
      hemi.color.set(T.hemi[0]); hemi.groundColor.set(T.hemi[1]); hemi.intensity = T.hemi[2] * (this.hemiBoost || 1);
      lights.warm.forEach(([l, base]) => { l.color.set(T.warm[0]); l.intensity = base * T.warm[1]; });
      lights.spots.forEach(([l, base]) => { l.color.set(T.spot[0]); l.intensity = base * T.spot[1]; });
      fireScale = T.fire;
      sun.moon.intensity = sun.moonBase * (T.moon || 1);
      return T;
    },
  };
}
