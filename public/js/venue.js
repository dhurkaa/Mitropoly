import NAMES from '/shared/names.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Cyl, Ball, Ring3, TurnedSmooth, Box, Rounded, Cushion, Leaf, Drape } from './geo.js';
import * as TX from './textures.js';
import { posterTexture, RATIO } from './posters.js';
import { paintLogo, signOn } from './brand.js';
import { mergeStatic } from './perf.js';
import { enhance, surface, upgrade } from './materials.js';
import { checker, planks, slabs, damask, plaster, carpet, whiteTiles, speckle } from './paint.js';
import { look } from './interior.js';
import { sky } from './sky.js';
import { VENUE, ZONES, DOORS, DOOR_H, CLUB_TABLES, pieces, holesOf, wallColliders, visibleFrom, inSight, zoneAt } from './venueLayout.js';

/**
 * The areas built on to the Main Hall (room.js): Games Room, Back Room, Liar's Corner, Entrance,
 * Hallway, Restroom and VIP Lounge. See venueLayout.js for the floor plan.
 *
 * Each area is one group, merged into a few meshes. Only the areas you can see are drawn
 * (update()). Four real lamps follow you from area to area: the number of lights in the scene never
 * changes, because three.js would rebuild every shader when it does. Everything else that glows is
 * painted light: bright shades and soft pools on the floor.
 */
const H = VENUE.height;
const WAIN = 1.15;
const M = (color, rough = 0.7, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra });
const glowMat = (r, g, b) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), toneMapped: false });

/** A wall panel len × (y1−y0) with doorways cut out; UVs as if it were whole. holes: [[from, to]] along it, 0 = left. */
export function wallGeo(len, y0, y1, holes, { uv = null } = {}) {
  const geos = [];
  const part = (a, b, lo, hi) => {
    if (b - a < 1e-3 || hi - lo < 1e-3) return;
    const g = new THREE.PlaneGeometry(b - a, hi - lo);
    g.translate((a + b) / 2 - len / 2, (lo + hi) / 2, 0);
    const p = g.attributes.position, t = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + len / 2, v = p.getY(i) - y0;
      if (uv) t.setXY(i, u / uv[0], v / uv[1]); else t.setXY(i, u / len, v / (y1 - y0));
    }
    geos.push(g);
  };
  pieces(0, len, holes).forEach(([a, b]) => part(a, b, y0, y1));
  holes.forEach(([a, b]) => part(a, b, Math.max(y0, DOOR_H), y1));
  return mergeGeometries(geos);
}

/** A wooden board with gold letters. */
function signTexture(text, sub = '', { bg = '#23140a', ink = '#e8c069' } = {}) {
  return TX.canvasTex(1024, 256, (g, W, HH) => {
    g.fillStyle = bg; g.fillRect(0, 0, W, HH); speckle(g, W, HH, 2600, 0.08);
    g.strokeStyle = ink; g.lineWidth = 8; g.strokeRect(16, 16, W - 32, HH - 32); g.lineWidth = 2; g.strokeRect(30, 30, W - 60, HH - 60);
    g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    let size = 118; do { g.font = `700 ${size}px Georgia, serif`; size -= 6; } while (g.measureText(text).width > W - 120);
    g.fillText(text, W / 2, sub ? HH / 2 - 22 : HH / 2 + 6);
    if (sub) { g.font = '600 40px Georgia, serif'; g.fillText(sub, W / 2, HH / 2 + 66); }
  }, { max: 512 });
}

const SIGNS = { main: ['MAIN HALL', `bar · ${NAMES.tycoon} · poker · Blackjack`], games: ['GAMES ROOM', ''], back: ['THE BACK ROOM', 'spies · werewolves'], liars: ["LIAR'S CORNER", 'nobody here tells the truth'], entrance: ['WAY OUT', 'as if you wanted to leave'], hall: ['HALLWAY', 'VIP lounge · restroom'], rest: ['RESTROOM', ''], vip: ['VIP LOUNGE', '']};

/** How each area looks, and its four lamps: [x, y, z, colour, strength, reach]. */
const STYLE = {
  games: {
    floor: () => planks([92, 62, 40], 2.4), floorRough: 0.5, reflect: true, wall: () => plaster('#3f6f54'), lower: '#2a4d38', trim: '#23150b', ceiling: '#2c1d12',
    lamps: [[-27.5, 2.5, -4.8, '#fff0cf', 11, 11], [-19.2, 2.9, -7.6, '#ffcf96', 12, 10], [-32.6, 2.9, -8.6, '#ffcf96', 10, 9], [-20, 2.9, -0.6, '#ffcf96', 11, 9]],
  },
  back: {
    floor: () => slabs([84, 76, 68], 2.6), floorRough: 0.85, wall: () => damask('#4a1116', 'rgba(214,150,90,.16)'), lower: '#2a1410', trim: '#1a0d08', ceiling: '#1a100b', low: true,
    lamps: [[-29, 2.6, 7.4, '#ff9a4a', 13, 8.5], [-19.4, 2.35, 7.4, '#c8ffb0', 9, 6.5], [-34, 2.6, 7.4, '#8fb0ff', 7, 9], [-24.8, 2.6, 7.4, '#ff8a4a', 4, 7]],
  },
  liars: {
    floor: () => planks([118, 84, 54], 2.2, 1), floorRough: 0.95, wall: () => plaster('#7b5536', 1), lower: '#3d2514', trim: '#23130a', ceiling: '#22150d',
    lamps: [[-28.6, 2.35, 19.2, '#ffb765', 15, 8], [-19.5, 2.5, 18.7, '#ff9a55', 7, 9], [-33, 2.4, 23.4, '#ff8f45', 6, 7], [-22, 2.4, 23.6, '#ff9a55', 5, 7]],
  },
  entrance: {
    floor: () => checker('#d9d4c8', '#23252b', 1.6), floorRough: 0.28, reflect: true, wall: () => plaster('#59646f'), lower: '#262e36', trim: '#15181c', ceiling: '#23282e',
    lamps: [[-9, 3.2, 17.5, '#dfe9ff', 13, 11], [-9, 2.7, 23.6, '#ff6a78', 6, 7], [-13.2, 2.4, 22.2, '#ffd39a', 7, 6], [-6, 3.3, 13.4, '#ffd9ae', 6, 8]],
  },
  hall: {
    floor: () => planks([88, 56, 36], 2.2), floorRough: 0.5, reflect: true, wall: () => damask('#2b3447', 'rgba(220,190,120,.2)'), lower: '#1c1712', trim: '#120d09', ceiling: '#241a12',
    lamps: [[0, 3, 13.4, '#ffd09a', 8, 7], [0, 3, 17.6, '#ffd09a', 8, 7], [0, 2.9, 22.4, '#eaf4ff', 5, 5], [-2, 2.6, 15.4, '#ffd09a', 4, 5]],
  },
  rest: {
    floor: () => checker('#c9ced0', '#5d686e', 0.8), floorRough: 0.35, reflect: true, wall: () => whiteTiles(), lower: '#cfd6d6', trim: '#6d787c', ceiling: '#9aa3a5',
    lamps: [[0, 3, 22.4, '#eaf6ff', 9, 7], [-1.8, 2.4, 24, '#eaf6ff', 5, 4], [0, 3, 17.6, '#ffd09a', 5, 6], [1.8, 2.4, 22, '#eaf6ff', 3, 4]],
  },
  vip: {
    floor: () => carpet('#1b1420', 'rgba(212,168,72,.28)'), floorRough: 0.98, wall: () => damask('#131116', 'rgba(222,178,84,.32)'), lower: '#0c0b0e', trim: '#b88a35', metalTrim: true, ceiling: '#141117',
    lamps: [[9, 3.1, 18, '#ffd58c', 14, 11], [12.8, 2.3, 23, '#ffb347', 7, 7], [5, 2.5, 22.6, '#ff9d5c', 6, 7], [5, 2.6, 13, '#ffd58c', 6, 7]],
  },
};
/** Windows on the east wall of the VIP Lounge (z of their middle): room.js lets the moon in through them too. */
export const VIP_WINDOWS = [14.4, 18.1, 21.8];

export class Venue {
  constructor(scene, { lamps = 4, theme = 'classic' } = {}) {
    this.theme = theme;
    this.shells = {}; // the big surfaces of each area, for the interior themes (interior.js)
    this.scene = scene;
    this.groups = {};
    this.colliders = [];
    this.footprints = [];
    this.animated = [];
    this.colliders.push(...wallColliders());
    this.brass = M('#c9a14a', 0.25, { metalness: 0.9 });
    this.wood = new THREE.MeshStandardMaterial({ map: TX.darkWood([1, 1]), roughness: 0.5 });
    this.iron = M('#23262b', 0.5, { metalness: 0.7 });
    Object.keys(STYLE).forEach((zone) => {
      const g = new THREE.Group();
      g.name = `zone-${zone}`;
      this.groups[zone] = g;
      scene.add(g);
      this.shell(zone, g, STYLE[zone]);
      this[zone](g);
    });
    this.doorways();
    Object.values(this.groups).forEach((g) => {
      upgrade(g);
      g.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
      mergeStatic(g);
    });
    // The lamps that go where you go.
    this.lamps = Array.from({ length: lamps }, () => { const l = new THREE.PointLight('#ffc27a', 0, 8, 1.7); l.position.set(0, 3, 0); l.userData.keep = true; scene.add(l); return { l, want: 0 }; });
    this.lampZone = null;
    this.visible = new Set(['main']);
    this.frustum = new THREE.Frustum();
    this.pv = new THREE.Matrix4();
    this.b3 = new THREE.Box3();
    this.dim = 1; // the power is out: 0
  }

  // ---------------- building blocks ----------------
  add(g, geo, mat, x, y, z, { ry = 0, rx = 0, rz = 0, cast = false, dynamic = false } = {}) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = cast;
    if (dynamic) m.userData.dynamic = true;
    g.add(m);
    return m;
  }

  collide(x, z, w, d) { this.colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 }); this.footprints.push({ x, z, w: w + 0.6, d: d + 0.6, a: 0.85 }); }

  /** Floor, walls with doorways, panelling, ceiling. */
  shell(zone, g, S) {
    const Z = ZONES[zone];
    const own = { ...S };
    S = { ...S, ...look(this.theme, zone) };
    const w = Z.x1 - Z.x0, d = Z.z1 - Z.z0, cx = (Z.x0 + Z.x1) / 2, cz = (Z.z0 + Z.z1) / 2;
    const metres = (geo, a, b) => { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * a, uv.getY(i) * b); return geo; };
    const floorMat = new THREE.MeshStandardMaterial({ map: S.floor(), roughness: S.floorRough });
    enhance(surface(floorMat), { noise: 0.25, scale: 30, reflect: Boolean(S.reflect) });
    const floor = this.add(g, metres(new THREE.PlaneGeometry(w + 0.32, d + 0.32), w, d), floorMat, cx, 0, cz, { rx: -Math.PI / 2 });
    floor.userData.dynamic = true; // stays its own mesh: the mirror pass leaves it out
    (this.floors = this.floors || []).push(floor);
    const top = S.low ? 3.5 : H;
    const ceiling = M(S.ceiling, 0.9, { emissive: S.ceiling, emissiveIntensity: 0.35 });
    this.add(g, metres(new THREE.PlaneGeometry(w, d), w / 2, d / 2), ceiling, cx, top, cz, { rx: Math.PI / 2 });
    const upper = new THREE.MeshStandardMaterial({ map: S.wall(), roughness: 0.92 });
    const lower = zone === 'rest' ? upper : M(S.lower, 0.55);
    const trim = S.metalTrim ? M(S.trim, 0.3, { metalness: 0.85 }) : M(S.trim, 0.45);
    lower.userData.keep = trim.userData.keep = true; // a theme recolours them: not to be baked into another mesh
    this.shells[zone] = { wall: upper, floor: floorMat, lower, trim, ceiling, own };
    [['z0', w, 0, cx, Z.z0], ['z1', w, Math.PI, cx, Z.z1], ['x0', d, Math.PI / 2, Z.x0, cz], ['x1', d, -Math.PI / 2, Z.x1, cz]].forEach(([side, len, ry, x, z]) => {
      const s = new THREE.Group();
      s.position.set(x, 0, z);
      s.rotation.y = ry;
      g.add(s);
      // Doorways along this wall, measured from its left end as you face it.
      const start = side[0] === 'x' ? Z.z0 : Z.x0;
      const flip = side === 'z1' || side === 'x0';
      const holes = holesOf(zone, side).map(([a, b]) => (flip ? [len - (b - start), len - (a - start)] : [a - start, b - start]));
      s.add(new THREE.Mesh(wallGeo(len, WAIN, top, holes, { uv: [1, 1] }), upper));
      s.add(new THREE.Mesh(wallGeo(len, 0, WAIN, holes, { uv: [1, 1] }), lower));
      pieces(0, len, holes).forEach(([a, b]) => {
        const mid = (a + b) / 2 - len / 2;
        [[0.07, 0.06, WAIN], [0.15, 0.04, 0.075]].forEach(([h, t, y]) => { const m = new THREE.Mesh(Box(b - a, h, t), trim); m.position.set(mid, y, t / 2); s.add(m); });
        if (zone === 'rest') return;
        const n = Math.max(1, Math.round((b - a) / 1.3));
        const frames = [];
        for (let i = 0; i < n; i++) {
          const pw = (b - a) / n - 0.3;
          if (pw < 0.3) continue;
          const fx = a + ((i + 0.5) * (b - a)) / n - len / 2;
          [[pw, 0.04, 0, 0.98], [pw, 0.04, 0, 0.22], [0.04, 0.8, -pw / 2, 0.6], [0.04, 0.8, pw / 2, 0.6]].forEach(([bw, bh, ox, y]) => { const q = Box(bw, bh, 0.025); q.translate(fx + ox, y, 0.012); frames.push(q); });
        }
        if (frames.length) s.add(new THREE.Mesh(mergeGeometries(frames), trim));
      });
      const crown = new THREE.Mesh(Box(len, 0.14, 0.12), trim);
      crown.position.set(0, top - 0.07, 0.06);
      s.add(crown);
    });
    // Beams
    if (!['rest', 'vip', 'entrance'].includes(zone)) for (let x = Z.x0 + 2.4; x < Z.x1 - 1; x += 3.4) this.add(g, Box(0.24, 0.24, d), this.wood, x, top - 0.12, cz);
    this.top = top;
  }

  /** Thick frames around every doorway and a sign over it on both sides, saying where it goes. */
  doorways() {
    const signs = {};
    DOORS.forEach((d) => {
      const g = new THREE.Group();
      g.position.set(d.mid.x, 0, d.mid.z);
      g.rotation.y = d.axis === 'x' ? Math.PI / 2 : 0;
      const w = d.to - d.from;
      const depth = 0.42;
      [-1, 1].forEach((s) => { const p = new THREE.Mesh(Box(0.14, DOOR_H + 0.07, depth), this.wood); p.position.set(s * (w / 2 + 0.03), DOOR_H / 2, 0); g.add(p); });
      const lintel = new THREE.Mesh(Box(w + 0.34, 0.2, depth + 0.06), this.wood); lintel.position.y = DOOR_H + 0.06; g.add(lintel);
      const sill = new THREE.Mesh(Box(w, 0.012, 0.34, 0), this.wood); sill.position.y = 0.004; g.add(sill);
      const key = lintel.clone(); key.scale.set(0.09, 1.5, 1.1); key.position.y = DOOR_H + 0.09; g.add(key);
      // axis x: local +z is world +x; axis z: +z.
      [[1, d.axis === 'x' ? (d.mid.x < ZONES[d.b].x0 ? d.a : d.b) : (d.mid.z < ZONES[d.b].z0 ? d.a : d.b)]].forEach(([, onMinus]) => {
        const onPlus = onMinus === d.a ? d.b : d.a;
        // Standing on the plus side you read where the minus side is, and the other way round.
        [[1, onMinus], [-1, onPlus]].forEach(([s, to]) => {
          const [text, sub] = SIGNS[to];
          const sw = Math.min(w + 0.3, 2.3);
          const map = signs[to] = signs[to] || signTexture(text, sub); // the same area is signed from several doorways
          const board = new THREE.Mesh(new THREE.PlaneGeometry(sw, sw / 4), new THREE.MeshStandardMaterial({ map, roughness: 0.6, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.55 }));
          board.position.set(0, DOOR_H + 0.17 + sw / 8, s * (depth / 2 + 0.03));
          if (s < 0) board.rotation.y = Math.PI;
          const back = new THREE.Mesh(Box(sw + 0.06, sw / 4 + 0.06, 0.03), this.wood);
          back.position.copy(board.position).setZ(s * (depth / 2 + 0.01));
          g.add(board, back);
        });
      });
      // Belongs to the area it leads out of; drawn whenever either side is (see update).
      const holder = new THREE.Group();
      holder.name = `door-${d.a}-${d.b}`;
      holder.add(g);
      this.scene.add(holder);
      holder.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
      mergeStatic(holder);
      d.group = holder;
    });
  }

  /** A soft pool of light painted on the floor. */
  pool(g, x, z, r, color, a = 0.5) {
    const m = new THREE.Mesh(this.poolGeo || (this.poolGeo = new THREE.PlaneGeometry(2, 2)), this.poolMat(color, a));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.011, z);
    m.scale.setScalar(r);
    m.renderOrder = 1;
    m.userData.dynamic = true;
    g.add(m);
  }

  poolMat(color, a) {
    this.poolTex = this.poolTex || TX.canvasTex(128, 128, (g) => { const f = g.createRadialGradient(64, 64, 0, 64, 64, 64); f.addColorStop(0, 'rgba(255,255,255,1)'); f.addColorStop(0.5, 'rgba(255,255,255,.35)'); f.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = f; g.fillRect(0, 0, 128, 128); });
    const key = `${color}|${a}`;
    this.poolMats = this.poolMats || new Map();
    if (!this.poolMats.has(key)) this.poolMats.set(key, new THREE.MeshBasicMaterial({ map: this.poolTex, color, transparent: true, opacity: a * 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
    return this.poolMats.get(key);
  }

  /** A hanging lamp: cord, shade, bright bulb, painted pool below. */
  pendant(g, x, y, z, { shade = '#0f5d2d', r = 0.34, glow = [5, 3.9, 2.4], pool = 2.6, color = '#ffcf8a', top = H, swing = false } = {}) {
    const p = new THREE.Group();
    p.position.set(x, top, z);
    g.add(p);
    const drop = top - y;
    const cord = new THREE.Mesh(Cyl(0.008, 0.008, drop, 6), this.iron); cord.position.y = -drop / 2;
    const s = new THREE.Mesh(Cyl(0.07, r, r * 0.75, 28, 1, true), M(shade, 0.35, { side: THREE.DoubleSide, metalness: 0.25 })); s.position.y = -drop;
    const bulb = new THREE.Mesh(Ball(0.075, 14, 10), glowMat(...glow)); bulb.position.y = -drop - 0.06;
    p.add(cord, s, bulb);
    if (pool) this.pool(g, x, z, pool, color, 0.9);
    if (swing) { p.userData.dynamic = true; this.animated.push([zoneAt(x, z), (t) => { p.rotation.z = Math.sin(t * 1.1) * 0.05; p.rotation.x = Math.cos(t * 0.8) * 0.03; }]); }
    return bulb;
  }

  picture(g, map, x, y, z, ry, w, h, { frame = '#1a120b', lit = true } = {}) {
    const p = new THREE.Group();
    p.position.set(x, y, z);
    p.rotation.y = ry;
    g.add(p);
    const f = new THREE.Mesh(Rounded(w + 0.12, h + 0.12, 0.05, 2, 0.015), M(frame, 0.4)); f.position.z = 0.025;
    const art = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map, roughness: 0.65, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: lit ? 0.22 : 0.08 })); art.position.z = 0.055;
    p.add(f, art);
    if (lit) { const l = new THREE.Mesh(Cyl(0.022, 0.022, w * 0.6, 10), this.brass); l.rotation.z = Math.PI / 2; l.position.set(0, h / 2 + 0.14, 0.13); p.add(l); }
  }

  poster(g, kind, x, y, z, ry, w) { this.picture(g, posterTexture(kind), x, y, z, ry, w, w * RATIO); }

  stool(g, x, z, h = 0.78, seat = '#5a1a1a') {
    const b = new THREE.Mesh(TurnedSmooth([[0, 0], [0.22, 0], [0.23, 0.012], [0.1, 0.04], [0.035, 0.08], [0.03, h * 0.5], [0.035, h - 0.06], [0.1, h - 0.04]], 24), this.iron); b.position.set(x, 0, z); b.castShadow = true;
    const s = new THREE.Mesh(TurnedSmooth([[0, -0.04], [0.17, -0.04], [0.2, -0.01], [0.19, 0.03], [0, 0.05]], 24), M(seat, 0.5)); s.position.set(x, h, z); s.castShadow = true;
    g.add(b, s);
    this.colliders.push({ minX: x - 0.16, maxX: x + 0.16, minZ: z - 0.16, maxZ: z + 0.16 });
  }

  barrel(g, x, z, { lying = false, ry = 0 } = {}) {
    const b = new THREE.Group();
    b.position.set(x, lying ? 0.34 : 0, z);
    b.rotation.set(lying ? Math.PI / 2 : 0, ry, 0, 'YXZ');
    const body = new THREE.Mesh(TurnedSmooth([[0, 0], [0.27, 0], [0.32, 0.2], [0.35, 0.44], [0.32, 0.68], [0.27, 0.88], [0.25, 0.88], [0.25, 0.85], [0, 0.85]], 26, 30), this.wood);
    if (lying) body.position.y = -0.44;
    b.add(body);
    [0.1, 0.27, 0.61, 0.78].forEach((y) => { const r = new THREE.Mesh(Ring3([0.1, 0.78].includes(y) ? 0.3 : 0.338, 0.011, 6, 30), this.iron); r.rotation.x = Math.PI / 2; r.position.y = y - (lying ? 0.44 : 0); b.add(r); });
    b.traverse((o) => { o.castShadow = o.isMesh; });
    g.add(b);
    if (lying) this.collide(x, z, 0.8, 0.8); else this.collide(x, z, 0.62, 0.62);
  }

  plant(g, x, z) {
    this.add(g, TurnedSmooth([[0, 0], [0.2, 0], [0.27, 0.42], [0.31, 0.44], [0.31, 0.5], [0.26, 0.5], [0, 0.46]], 24), M('#2b2f36', 0.5), x, 0, z, { cast: true });
    const mats = this.leaves || (this.leaves = ['#2c6b2f', '#3b8040'].map((c) => enhance(M(c, 0.5, { side: THREE.DoubleSide }), { noise: 0.5, scale: 30, sss: '#a5d94a', sssAmount: 1.3 })));
    for (let i = 0; i < 20; i++) { const l = this.add(g, Leaf(0.5 + TX.rand() * 0.4, 0.13, 0.35 + (i / 20) * 1.3), mats[i % 2], x, 0.46, z, { ry: i * 2.4 }); l.translateZ(0.05); }
    this.collide(x, z, 0.6, 0.6);
  }

  /** Night over the city, with rain on the glass or without. */
  window(g, x, y, z, ry, w, h) {
    const p = new THREE.Group(); p.position.set(x, y, z); p.rotation.y = ry; g.add(p);
    const v = sky().glass(w, h); v.position.z = 0.012; p.add(v);
    [[w + 0.2, 0.1, 0, h / 2], [w + 0.2, 0.1, 0, -h / 2], [0.1, h, -w / 2, 0], [0.1, h, w / 2, 0], [0.05, h, 0, 0]].forEach(([bw, bh, px, py]) => { const f = new THREE.Mesh(Box(bw, bh, 0.09), this.wood); f.position.set(px, py, 0.045); p.add(f); });
    return p;
  }

  curtain(p, w, h, color) {
    const m = this.add(p, Drape(0.7, h + 0.7), this[`cur${color}`] || (this[`cur${color}`] = new THREE.MeshStandardMaterial({ map: TX.fabric(color, [2, 4]), roughness: 0.95, side: THREE.DoubleSide })), 0, 0, 0.13);
    m.position.x = -w / 2 - 0.2; const n = m.clone(); n.position.x = w / 2 + 0.2; p.add(n);
    const rod = new THREE.Mesh(Cyl(0.02, 0.02, w + 1.5, 8), this.brass); rod.rotation.z = Math.PI / 2; rod.position.set(0, h / 2 + 0.36, 0.14); p.add(rod);
  }

  candles(g, x, z, base = 0) {
    [[0, 0, 0.9], [0.13, 0.05, 0.7], [-0.11, 0.09, 0.78]].forEach(([dx, dz, h]) => {
      const y = base ? h * 0.18 : h;
      if (!base) this.add(g, TurnedSmooth([[0, 0], [0.09, 0], [0.09, 0.02], [0.02, 0.05], [0.015, y - 0.05], [0.05, y - 0.02], [0.05, y]], 14), this.iron, x + dx, 0, z + dz);
      this.add(g, Cyl(0.024, 0.027, 0.16, 12), M('#efe3c4', 0.6, { emissive: '#ffb45e', emissiveIntensity: 0.25 }), x + dx, base + (base ? 0.05 : y) + 0.08, z + dz);
      const f = this.add(g, new THREE.ConeGeometry(0.014, 0.06, 8), glowMat(6, 3.2, 0.9), x + dx, base + (base ? 0.05 : y) + 0.2, z + dz, { dynamic: true });
      const k = TX.rand() * 9;
      this.animated.push([zoneAt(x, z), (t) => { const s = 0.85 + Math.sin(t * 11 + k) * 0.1 + Math.sin(t * 23 + k * 2) * 0.08; f.scale.set(1, s, 1); }]);
    });
  }

  // ---------------- the areas ----------------
  games(g) {
    // High tables with stools along the wall, for spectators.
    [-31.6, -24.4, -19.2].forEach((x) => {
      this.add(g, TurnedSmooth([[0, 0], [0.26, 0], [0.27, 0.02], [0.06, 0.06], [0.04, 0.5], [0.05, 0.98], [0.12, 1.02]], 24), this.iron, x, 0, -10.1, { cast: true });
      this.add(g, Cyl(0.36, 0.36, 0.04, 32), this.wood, x, 1.04, -10.1, { cast: true });
      this.collide(x, -10.1, 0.6, 0.6);
      this.stool(g, x - 0.62, -10.05); this.stool(g, x + 0.62, -10.05);
      this.pendant(g, x, 2.5, -10.1, { shade: '#7a2a16', r: 0.2, pool: 1.5 });
    });
    // Football scarves and club pennants (made up, all of them).
    const scarf = (a, b, text) => TX.canvasTex(768, 128, (c, W, HH) => { c.fillStyle = a; c.fillRect(0, 0, W, HH); c.fillStyle = b; for (let i = 0; i < 4; i++) { c.fillRect(24 + i * 26, 0, 13, HH); c.fillRect(W - 37 - i * 26, 0, 13, HH); } c.font = '900 66px "Segoe UI", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, W / 2, HH / 2 + 4); });
    [['#0b2f66', '#f2f2f2', 'FC QEBAPA', -34.98, 3.1, -7.8, Math.PI / 2], ['#101010', '#e8c23c', 'SK BUREK 1999', -34.98, 3.1, -1.6, Math.PI / 2], ['#8a1020', '#f4f4f4', `${NAMES.game} ULTRAS`, -29.4, 3.1, 1.83, Math.PI]].forEach(([a, b, t, x, y, z, ry]) => {
      const m = this.add(g, new THREE.PlaneGeometry(2.4, 0.4), new THREE.MeshStandardMaterial({ map: scarf(a, b, t), roughness: 0.95 }), x, y, z, { ry }); m.translateZ(0.02);
    });
    this.poster(g, 'fight', -34.98, 2.1, -9.9, Math.PI / 2, 0.8);
    this.poster(g, 'movie2', -18, 2.2, 1.83, Math.PI, 0.9);
    this.poster(g, 'wanted2', -32.6, 2.1, 1.83, Math.PI, 0.8);
    this.plant(g, -34.4, 1.2); this.plant(g, -15.9, -10.4);
    // A long bench by the wall.
    this.add(g, Cushion(3, 0.14, 0.5, { r: 0.05, puff: 0.02 }), new THREE.MeshStandardMaterial({ map: TX.leather('#1f4a30'), roughness: 0.5 }), -20.2, 0.45, 1.45, { cast: true });
    this.add(g, Box(3, 0.38, 0.44), this.wood, -20.2, 0.19, 1.45); this.collide(-20.2, 1.45, 3, 0.55);
  }

  back(g) {
    const T = CLUB_TABLES;
    this.pendant(g, T.spy.x, 2.15, T.spy.z, { shade: '#14532b', r: 0.42, glow: [2.6, 5, 2.4], pool: 2.6, color: '#a8ffb0', top: 3.5, swing: true });
    this.pendant(g, T.werewolf.x, 2.45, T.werewolf.z, { shade: '#3a1a10', r: 0.5, glow: [5, 2.8, 1.2], pool: 4, color: '#ff9a4a', top: 3.5, swing: true });
    // The big round moon window behind the Werewolf table.
    const moon = TX.canvasTex(512, 512, (c, W) => {
      const sky = c.createRadialGradient(W * 0.55, W * 0.42, 40, W / 2, W / 2, W * 0.7); sky.addColorStop(0, '#5a6ea8'); sky.addColorStop(0.35, '#1c2850'); sky.addColorStop(1, '#060a1a'); c.fillStyle = sky; c.fillRect(0, 0, W, W);
      c.fillStyle = '#f3f0d8'; c.beginPath(); c.arc(W * 0.55, W * 0.42, 92, 0, 7); c.fill();
      [[-30, -20, 18], [24, 12, 24], [-10, 38, 14], [38, -34, 10]].forEach(([dx, dy, r]) => { c.fillStyle = 'rgba(170,166,140,.45)'; c.beginPath(); c.arc(W * 0.55 + dx, W * 0.42 + dy, r, 0, 7); c.fill(); });
      c.fillStyle = '#04060f'; c.beginPath(); c.moveTo(0, W); for (let x = 0; x <= W; x += 14) c.lineTo(x, W * 0.78 - Math.abs(Math.sin(x * 0.05)) * 50 - (x % 28 ? 34 : 0)); c.lineTo(W, W); c.fill();
    });
    this.add(g, new THREE.CircleGeometry(1.05, 48), new THREE.MeshBasicMaterial({ map: moon, color: new THREE.Color(1.5, 1.5, 1.5) }), -34.96, 2.05, T.werewolf.z, { ry: Math.PI / 2 });
    this.add(g, Ring3(1.08, 0.09, 10, 48), this.wood, -34.94, 2.05, T.werewolf.z, { ry: Math.PI / 2 });
    [0, Math.PI / 2].forEach((r) => this.add(g, Box(0.05, 2.1, 0.05), this.wood, -34.93, 2.05, T.werewolf.z, { rx: r }));
    this.pool(g, -33, T.werewolf.z, 2.4, '#8fb0ff', 0.9);
    [[-33.9, 4.3], [-33.9, 10.6], [-24.2, 12.1], [-17, 3]].forEach(([x, z]) => { this.candles(g, x, z); this.colliders.push({ minX: x - 0.2, maxX: x + 0.2, minZ: z - 0.15, maxZ: z + 0.2 }); });
    // Filing cabinets full of secrets.
    const steel = M('#3f4a45', 0.5, { metalness: 0.5 });
    [11.6, 10.9].forEach((z, i) => {
      this.add(g, Rounded(0.62, 1.3 - i * 0.12, 0.6, 2, 0.02), steel, -15.72, 0.65 - i * 0.06, z, { cast: true });
      for (let k = 0; k < 4; k++) { this.add(g, Box(0.02, 0.27, 0.52), M('#4b5751', 0.5, { metalness: 0.4 }), -16.04, 0.2 + k * 0.29, z); this.add(g, Box(0.03, 0.02, 0.14), this.brass, -16.06, 0.24 + k * 0.29, z); }
    });
    this.collide(-15.72, 11.25, 0.7, 1.4);
    const stamp = TX.canvasTex(256, 192, (c, W, HH) => { c.fillStyle = '#c9a36a'; c.fillRect(0, 0, W, HH); speckle(c, W, HH, 900, 0.1); c.save(); c.translate(W / 2, HH / 2); c.rotate(-0.16); c.strokeStyle = '#b3202a'; c.lineWidth = 6; c.strokeRect(-104, -34, 208, 68); c.fillStyle = '#b3202a'; c.font = '900 38px "Courier New", monospace'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('TOP SECRET', 0, 2); c.restore(); });
    [0, 1, 2].forEach((k) => this.add(g, Box(0.32, 0.02, 0.24), new THREE.MeshStandardMaterial({ map: stamp, roughness: 0.9 }), -15.74, 1.32 + k * 0.022, 11.6, { ry: 1.4 + k * 0.2 }));
    this.poster(g, 'wanted', -15.32, 2, 4.2, -Math.PI / 2, 0.8);
    this.poster(g, 'movie', -21.5, 2, 12.83, Math.PI, 0.8);
    this.poster(g, 'fight2', -30.5, 2, 2.17, 0, 0.8);
    // Worn rugs over the stone.
    [[T.spy, 2.5, '#22402a', '#7a8f5a'], [T.werewolf, 3.7, '#3a1520', '#a0693a']].forEach(([t, r, a, b]) => this.add(g, new THREE.CircleGeometry(r, 56), new THREE.MeshStandardMaterial({ map: TX.canvasTex(512, 512, (c, W) => { c.fillStyle = a; c.fillRect(0, 0, W, W); c.strokeStyle = b; [240, 226, 150, 70].forEach((q, i) => { c.lineWidth = i ? 4 : 9; c.beginPath(); c.arc(256, 256, q, 0, 7); c.stroke(); }); for (let k = 0; k < 16; k++) { c.save(); c.translate(256, 256); c.rotate((k * Math.PI) / 8); c.beginPath(); c.moveTo(0, -165); c.lineTo(17, -190); c.lineTo(0, -214); c.lineTo(-17, -190); c.closePath(); c.stroke(); c.restore(); } speckle(c, W, W, 9000, 0.12); }), roughness: 1 }), t.x, 0.008, t.z, { rx: -Math.PI / 2 }));
  }

  liars(g) {
    const T = CLUB_TABLES.liars;
    const bulb = this.pendant(g, T.x, 2.25, T.z, { shade: '#3b2a1c', r: 0.24, glow: [6, 4, 1.8], pool: 3.2, color: '#ffb765', swing: true });
    bulb.material = bulb.material.clone();
    this.animated.push(['liars', (t) => { const off = Math.sin(t * 41) > 0.985 || (t % 13 > 12.8 && Math.sin(t * 90) > 0); this.flicker = off ? 0.45 : 1; bulb.material.color.setRGB(6 * this.flicker, 4 * this.flicker, 1.8 * this.flicker); }]);
    [[-34.3, 14.2], [-33.6, 14], [-34.4, 15], [-34.2, 24.2], [-16.1, 24.2], [-16.8, 24.4]].forEach(([x, z]) => this.barrel(g, x, z));
    this.barrel(g, -33.1, 24.3, { lying: true, ry: 0.4 });
    // The dusty piano.
    const p = new THREE.Group(); p.position.set(-22.2, 0, 24.5); p.rotation.y = Math.PI; g.add(p);
    const old = new THREE.MeshStandardMaterial({ map: TX.darkWood([2, 1]), color: '#a07a5c', roughness: 0.75 });
    [[1.5, 1.2, 0.36, 0, 0.6, -0.1], [1.5, 0.08, 0.36, 0, 0.72, 0.24], [1.6, 0.05, 0.46, 0, 1.22, -0.08], [0.08, 0.7, 0.1, -0.68, 0.35, 0.36], [0.08, 0.7, 0.1, 0.68, 0.35, 0.36]].forEach(([w, h, d, x, y, z]) => { const m = new THREE.Mesh(Rounded(w, h, d, 2, 0.015), old); m.position.set(x, y, z); m.castShadow = true; p.add(m); });
    this.add(p, new THREE.PlaneGeometry(1.32, 0.15), new THREE.MeshStandardMaterial({ map: TX.canvasTex(832, 96, (c, W, HH) => { c.fillStyle = '#e6dcc0'; c.fillRect(0, 0, W, HH); for (let i = 0; i < 36; i++) { c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect((i * W) / 36, 0, 2, HH); if (![2, 6].includes(i % 7)) { c.fillStyle = '#16120e'; c.fillRect(((i + 0.68) * W) / 36, 0, 14, HH * 0.62); } } }), roughness: 0.45 }), 0, 0.765, 0.32, { rx: -Math.PI / 2 });
    this.collide(-22.2, 24.45, 1.6, 0.9); this.stool(g, -22.2, 23.55, 0.5, '#3a2417');
    this.pianoAt = new THREE.Vector3(-22.2, 1, 24.3);
    // Faded posters, a cracked mirror, a deer that has seen things.
    this.poster(g, 'wanted', -34.98, 2, 17, Math.PI / 2, 0.75);
    this.poster(g, 'wanted2', -34.98, 2.05, 18.3, Math.PI / 2, 0.75);
    this.poster(g, 'cards', -34.98, 1.95, 21.4, Math.PI / 2, 0.75);
    const mirror = TX.canvasTex(256, 256, (c, W) => { const f = c.createLinearGradient(0, 0, W, W); f.addColorStop(0, '#8a8172'); f.addColorStop(1, '#4c463c'); c.fillStyle = f; c.fillRect(0, 0, W, W); c.strokeStyle = 'rgba(255,255,255,.6)'; for (let k = 0; k < 13; k++) { let x = 150, y = 90; const a = k * 0.5 + 0.2; c.lineWidth = 1.4; c.beginPath(); c.moveTo(x, y); for (let j = 0; j < 7; j++) { x += Math.cos(a + (TX.rand() - 0.5) * 0.7) * 26; y += Math.sin(a + (TX.rand() - 0.5) * 0.7) * 26; c.lineTo(x, y); } c.stroke(); } });
    this.picture(g, mirror, -19, 1.95, 13.17, 0, 1, 1.2, { lit: false, frame: '#4a3318' });
    // The milk counter, for whoever finds the chili (liarsTable.js MILK: straight ahead of the table).
    const mx = T.x, mz = T.z + 4.95;
    this.add(g, Rounded(1.7, 1.0, 0.5, 2, 0.02), old, mx, 0.5, mz, { cast: true });
    this.add(g, Rounded(1.84, 0.05, 0.6, 2, 0.015), this.wood, mx, 1.025, mz);
    const churn = M('#d5dbe0', 0.3, { metalness: 0.6 }), milk = M('#fdfdf8', 0.35);
    this.add(g, TurnedSmooth([[0.0001, 0], [0.15, 0], [0.16, 0.03], [0.16, 0.34], [0.09, 0.45], [0.085, 0.5], [0.12, 0.52], [0.12, 0.55], [0.0001, 0.56]], 32, 30), churn, mx - 0.55, 1.05, mz);
    [0.05, 0.19, 0.33, 0.47].forEach((x, k) => { this.add(g, Cyl(0.036, 0.03, 0.12, 20), milk, mx + x, 1.11, mz - 0.06 + (k % 2) * 0.14); });
    this.collide(mx, mz, 1.84, 0.6);
    const sign = TX.canvasTex(512, 192, (c, W, H) => { c.fillStyle = '#2b4a5e'; c.fillRect(0, 0, W, H); c.strokeStyle = '#f4efe0'; c.lineWidth = 7; c.strokeRect(12, 12, W - 24, H - 24); c.fillStyle = '#f4efe0'; c.textAlign = 'center'; c.font = '700 78px Fredoka, "Segoe UI", sans-serif'; c.fillText('QUMËSHT', W / 2, 98); c.font = '600 32px Fredoka, "Segoe UI", sans-serif'; c.fillText('milk · first aid for chili', W / 2, 150); });
    this.add(g, new THREE.PlaneGeometry(1.2, 0.45), new THREE.MeshStandardMaterial({ map: sign, roughness: 0.8 }), mx, 0.58, mz - 0.256, { ry: Math.PI });
    const deer = new THREE.Group(); deer.position.set(-28.6, 2.75, 24.97); deer.rotation.y = Math.PI; g.add(deer);
    const fur = M('#7d5634', 0.95), bone = M('#cdbb98', 0.7);
    this.add(deer, Rounded(0.6, 0.72, 0.06, 2, 0.03), this.wood, 0, 0, 0.03);
    this.add(deer, Ball(0.2, 20, 14), fur, 0, -0.04, 0.2).scale.set(0.9, 1.1, 1.4); this.add(deer, Ball(0.155, 18, 12), fur, 0, 0.05, 0.5).scale.set(1, 1, 1.35); this.add(deer, Ball(0.07, 12, 9), M('#1b1310', 0.35), 0, 0.02, 0.71);
    [-1, 1].forEach((s) => { this.add(deer, Ball(0.045, 14, 10), M('#f6f2e6', 0.25), s * 0.095, 0.13, 0.57); this.add(deer, Ball(0.02, 8, 6), M('#111', 0.2), s * 0.1 - 0.01, 0.13, 0.612); const e = this.add(deer, Ball(0.06, 10, 8), fur, s * 0.2, 0.16, 0.42, { rz: s * -0.7 }); e.scale.set(1.5, 0.55, 0.5); [[0, 0.42, 0.55], [0.16, 0.6, 0.95], [0.26, 0.42, 1.2]].forEach(([x, l, r]) => this.add(deer, Cyl(0.008, 0.02, l, 7), bone, s * (0.09 + x), 0.34 + x * 0.3, 0.42, { rz: s * -r })); });
    // Cobwebs in the corners.
    const web = TX.canvasTex(256, 256, (c, W) => { c.clearRect(0, 0, W, W); c.strokeStyle = 'rgba(230,230,230,.5)'; c.lineWidth = 1.3; for (let k = 0; k <= 6; k++) { const a = (k / 6) * (Math.PI / 2); c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a) * 250, Math.sin(a) * 250); c.stroke(); } for (let r = 34; r < 240; r += 30) { c.beginPath(); for (let k = 0; k <= 6; k++) { const a = (k / 6) * (Math.PI / 2); const q = r * (k % 2 ? 0.9 : 1); c[k ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q); } c.stroke(); } });
    const webMat = new THREE.MeshBasicMaterial({ map: web, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.6 });
    [[-34.97, H - 0.75, 13.95, Math.PI / 2, 1], [-34.2, H - 0.75, 24.97, Math.PI, -1], [-15.9, H - 0.75, 13.18, 0, -1]].forEach(([x, y, z, ry, s]) => { const m = this.add(g, new THREE.PlaneGeometry(1.4, 1.4), webMat, x, y, z, { ry }); m.scale.x = s; });
  }

  entrance(g) {
    // The front door, with a barred peephole, and the neon facing the street.
    const door = new THREE.Group(); door.position.set(-9, 0, 24.98); door.rotation.y = Math.PI; g.add(door);
    [-0.62, 0.62].forEach((x) => { this.add(door, Rounded(1.2, 2.5, 0.09, 2, 0.015), this.wood, x, 1.25, 0.05); [0.55, 1.25, 1.95].forEach((y) => this.add(door, Box(1.1, 0.06, 0.03), this.iron, x, y, 0.11)); this.add(door, Ball(0.045, 14, 10), this.brass, x > 0 ? 0.13 : -0.13, 1.05, 0.14); });
    [[2.74, 0.2, 0, 2.6], [0.16, 2.7, -1.3, 1.35], [0.16, 2.7, 1.3, 1.35]].forEach(([w, h, x, y]) => this.add(door, Box(w, h, 0.16), this.wood, x, y, 0.05));
    this.add(door, Box(0.36, 0.22, 0.02), M('#05070b', 0.4), 0.62, 1.68, 0.1); [-0.1, 0, 0.1].forEach((x) => this.add(door, Cyl(0.01, 0.01, 0.22, 6), this.iron, 0.62 + x, 1.68, 0.12));
    const open = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.42), new THREE.MeshBasicMaterial({ map: TX.neon('OPEN', '#ff2d4f'), transparent: true, toneMapped: false, color: new THREE.Color(2.2, 2.2, 2.2) })); open.position.set(-9, 2.86, 24.95); open.rotation.y = Math.PI; g.add(open);
    // The sign of the house over the door; it lights up with the one above the bar.
    const signMat = new THREE.MeshBasicMaterial({ map: TX.canvasTex(1024, 400, paintLogo), transparent: true, toneMapped: false, color: new THREE.Color(2, 2, 2) });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 3.1 * 400 / 1024), signMat); sign.position.set(-9, 3.72, 24.94); sign.rotation.y = Math.PI; sign.userData.dynamic = true; g.add(sign);
    let t0 = null; this.animated.push(['entrance', (t) => { if (t0 === null) t0 = t; signMat.color.setScalar(1.15 * signOn(t - t0 - 0.5)); }]);
    this.pool(g, -9, 23.4, 2.6, '#ff5a6e', 0.9);
    this.add(g, Box(2.2, 0.015, 1.1, 0), M('#2b1c14', 1), -9, 0.008, 23.9);
    // Coat check
    this.add(g, Rounded(0.62, 1.05, 3.2, 2, 0.02), this.wood, -12.6, 0.52, 22.6, { cast: true }); this.add(g, Rounded(0.78, 0.06, 3.35, 2, 0.02), M('#20262c', 0.2, { metalness: 0.3 }), -12.6, 1.08, 22.6, { cast: true });
    this.collide(-13.7, 22.65, 2.6, 3.5);
    this.add(g, Cyl(0.02, 0.02, 3, 8), this.brass, -14.5, 1.75, 22.7, { rx: Math.PI / 2 });
    ['#3b2f2a', '#5b1f22', '#23364a', '#6b5a3c', '#1f1f22', '#40543c', '#77684f'].forEach((c, i) => { const z = 21.5 + i * 0.38; const m = this.add(g, Cushion(0.16, 0.95, 0.42, { r: 0.07, puff: 0.03 }), M(c, 0.95), -14.5, 1.2, z); m.rotation.y = (i % 3) * 0.12; this.add(g, Ring3(0.03, 0.006, 6, 12), this.brass, -14.5, 1.73, z); });
    this.picture(g, signTexture('COATS', 'and secrets', { bg: '#1a2027' }), -14.98, 2.6, 22.7, Math.PI / 2, 1.3, 0.32);
    this.add(g, TurnedSmooth([[0, 0], [0.06, 0], [0.07, 0.03], [0.05, 0.07], [0.012, 0.085], [0, 0.085]], 18), this.brass, -12.5, 1.11, 21.4);
    // The bouncer's stool.
    this.stool(g, -7.3, 24.3, 0.8, '#17191d');
    this.cell(g);
    // The plan of the club, painted from the real floor plan.
    this.picture(g, floorPlan(), -11.5, 2.1, 11.32, 0, 2.1, 1.52, { frame: '#6b4a1e' });
    // A bench, plants, posters.
    this.add(g, Cushion(2.4, 0.14, 0.52, { r: 0.05, puff: 0.02 }), new THREE.MeshStandardMaterial({ map: TX.leather('#16202b'), roughness: 0.45 }), -11.6, 0.46, 11.75, { cast: true }); this.add(g, Box(2.3, 0.38, 0.42), this.wood, -11.6, 0.19, 11.75); this.collide(-11.6, 11.72, 2.4, 0.6);
    this.plant(g, -14.4, 11.9); this.plant(g, -3.7, 11.9);
    [['movie', 13.2], ['wanted', 14.6], ['fight', 16]].forEach(([p, z]) => this.poster(g, p, -14.98, 2.1, z, Math.PI / 2, 0.9));
    // A big ring lamp.
    this.add(g, Ring3(0.95, 0.04, 10, 60), glowMat(3.4, 3.7, 4.4), -9, 3.7, 17.5, { rx: Math.PI / 2 }); this.add(g, Ring3(1.0, 0.03, 8, 60), this.iron, -9, 3.74, 17.5, { rx: Math.PI / 2 }); [0, 2.1, 4.2].forEach((a) => this.add(g, Cyl(0.006, 0.006, H - 3.72, 5), this.iron, -9 + Math.cos(a) * 0.97, (H + 3.72) / 2, 17.5 + Math.sin(a) * 0.97));
    this.pool(g, -9, 17.5, 4.6, '#cfdcff', 0.8);
  }

  /** The holding cell in the corner by the door, the evidence locker, and the frame of the Wall of Jail. */
  cell(g) {
    const X = -6.4, Z = 21.6, H2 = 2.5, steel = M('#454b54', 0.4, { metalness: 0.75 });
    const bars = [];
    for (let z = Z; z < 24.98; z += 0.15) bars.push([X, z]);
    for (let x = X + 0.15; x < -3.2; x += 0.15) bars.push([x, Z]);
    bars.forEach(([x, z]) => this.add(g, Cyl(0.016, 0.016, H2, 8), steel, x, H2 / 2, z));
    [0.06, 1.15, H2].forEach((y) => { this.add(g, Box(0.06, 0.06, 3.4), steel, X, y, Z + 1.7); this.add(g, Box(3.25, 0.06, 0.06), steel, X + 1.62, y, Z); });
    [22.3, 23.35].forEach((z) => this.add(g, Box(0.08, H2, 0.07), steel, X, H2 / 2, z)); this.add(g, Box(0.1, 0.24, 0.16), this.brass, X, 1.15, 23.25); this.add(g, Box(0.12, 0.05, 0.02), this.iron, X - 0.01, 1.13, 23.25); // the door and its lock
    this.collide(X, Z + 1.7, 0.1, 3.4); this.collide(X + 1.62, Z, 3.25, 0.1);
    this.add(g, Box(0.5, 0.05, 2.4), this.wood, -3.42, 0.46, 23.5, { cast: true }); [22.5, 24.5].forEach((z) => this.add(g, Box(0.4, 0.44, 0.06), this.iron, -3.42, 0.22, z)); // the bench
    this.add(g, TurnedSmooth([[0, 0], [0.035, 0], [0.04, 0.09], [0.036, 0.09], [0.032, 0.008], [0, 0.008]], 18), steel, -3.42, 0.49, 22.7); // a tin cup
    this.add(g, TurnedSmooth([[0, 0], [0.12, 0], [0.16, 0.26], [0.15, 0.26], [0.11, 0.015], [0, 0.015]], 22), steel, -6.05, 0, 24.7);
    for (let i = 0; i < 14; i++) this.add(g, Box(0.008, i % 5 === 4 ? 0.02 : 0.13, 0.012), M('#cfd3da', 1), -3.168, 1.3 + Math.floor(i / 10) * 0.25, 23 + (i % 10) * 0.07, { rx: i % 5 === 4 ? 1.1 : 0 }); // days, scratched into the wall
    this.picture(g, signTexture('HOLDING CELL', 'no tipping the guard', { bg: '#1b2129', ink: '#e6ebf2' }), X + 1.6, 2.72, Z - 0.02, Math.PI, 1.3, 0.32);
    // The evidence locker: a barred window in the wall.
    const p = new THREE.Group(); p.position.set(-3.155, 1.45, 12.9); p.rotation.y = -Math.PI / 2; g.add(p);
    this.add(p, new THREE.PlaneGeometry(1.1, 0.9), new THREE.MeshStandardMaterial({ map: TX.canvasTex(512, 420, (c, W, HH) => {
      c.fillStyle = '#0b0c10'; c.fillRect(0, 0, W, HH);
      [140, 280, 419].forEach((y) => { c.fillStyle = '#3a3f48'; c.fillRect(0, y - 8, W, 10); });
      const bag = (x, y, s) => { c.fillStyle = '#b79a62'; c.beginPath(); c.ellipse(x, y - 30 * s, 36 * s, 32 * s, 0, 0, 7); c.fill(); c.fillRect(x - 12 * s, y - 74 * s, 24 * s, 22 * s); c.fillStyle = '#3f2f12'; c.font = `800 ${34 * s}px Georgia, serif`; c.textAlign = 'center'; c.fillText('M', x, y - 18 * s); };
      bag(80, 132, 1); bag(170, 132, 0.8); bag(390, 132, 1.1); bag(300, 272, 1); bag(90, 272, 0.9);
      [[220, 112], [420, 250], [60, 390], [180, 390], [330, 386], [440, 392]].forEach(([x, y], i) => { c.fillStyle = ['#8a6a45', '#77583a', '#9b7a50'][i % 3]; c.fillRect(x - 34, y - 46, 68, 64); c.fillStyle = '#e8e2cf'; c.fillRect(x - 20, y - 22, 40, 18); });
    }), roughness: 0.9 }), 0, 0, 0.004);
    [-0.4, -0.2, 0, 0.2, 0.4].forEach((x) => this.add(p, Cyl(0.014, 0.014, 0.92, 8), steel, x, 0, 0.05));
    [[1.24, 0.08, 0, 0.48], [1.24, 0.08, 0, -0.48], [0.08, 1.02, -0.59, 0], [0.08, 1.02, 0.59, 0]].forEach(([w, h, x, y]) => this.add(p, Box(w, h, 0.1), steel, x, y, 0.03)); this.add(p, Rounded(1.3, 0.05, 0.24, 2, 0.01), this.wood, 0, -0.53, 0.1);
    this.picture(g, signTexture('EVIDENCE', 'bail is paid here', { bg: '#1b2129', ink: '#e6ebf2' }), -3.165, 2.25, 12.9, -Math.PI / 2, 1, 0.25);
    // The Wall of Jail: what is pinned on it comes from raid.js.
    const f = new THREE.Group(); f.position.set(-3.16, 1.98, 19.25); f.rotation.y = -Math.PI / 2; g.add(f);
    [[3.36, 0.08, 0, 0.89], [3.36, 0.08, 0, -0.89], [0.08, 1.7, -1.64, 0], [0.08, 1.7, 1.64, 0]].forEach(([w, h, x, y]) => this.add(f, Box(w, h, 0.05), this.wood, x, y, 0.02));
  }

  hall(g) {
    this.add(g, new THREE.PlaneGeometry(1.7, 7.8), new THREE.MeshStandardMaterial({ map: TX.canvasTex(256, 1024, (c, W, HH) => { c.fillStyle = '#5a1c22'; c.fillRect(0, 0, W, HH); c.strokeStyle = '#c79a4c'; c.lineWidth = 7; c.strokeRect(14, 14, W - 28, HH - 28); c.lineWidth = 3; c.strokeRect(30, 30, W - 60, HH - 60); for (let y = 90; y < HH - 60; y += 86) { c.beginPath(); c.moveTo(W / 2, y - 30); c.lineTo(W / 2 + 34, y); c.lineTo(W / 2, y + 30); c.lineTo(W / 2 - 34, y); c.closePath(); c.stroke(); } speckle(c, W, HH, 6000, 0.14); }), roughness: 1 }), 0, 0.008, 15.6, { rx: -Math.PI / 2 });
    // (At z 18.2, on both sides: the Wall of Fame, photo.js.)
    ['fight2', 'movie2'].forEach((p, i) => { const right = i % 2; this.poster(g, p, right ? 2.83 : -2.83, 2.05, 12.7, right ? -Math.PI / 2 : Math.PI / 2, 0.82); });
    [13.4, 17.6].forEach((z) => this.pendant(g, 0, 3.2, z, { shade: '#6d5426', r: 0.24, pool: 2.2 }));
    this.add(g, Box(1.1, 0.06, 0.4), this.wood, 0, 0.78, 11.55, { cast: true }); [-0.45, 0.45].forEach((x) => this.add(g, Cyl(0.025, 0.018, 0.76, 10), this.wood, x, 0.38, 11.6)); this.candles(g, 0, 11.52, 0.8); this.collide(0, 11.5, 1.1, 0.45);
  }

  rest(g) {
    const white = M('#f0f2f0', 0.18), steel = M('#c6ccd0', 0.25, { metalness: 0.9 });
    [-1.9, -0.6].forEach((x) => { this.add(g, Rounded(0.62, 0.16, 0.44, 3, 0.05), white, x, 0.86, 24.74, { cast: true }); this.add(g, Cyl(0.17, 0.12, 0.02, 24), M('#c9cfcf', 0.2), x, 0.945, 24.72); this.add(g, Cyl(0.05, 0.05, 0.75, 12), white, x, 0.42, 24.8); this.add(g, Cyl(0.014, 0.014, 0.2, 8), steel, x, 1.04, 24.88); this.add(g, Cyl(0.012, 0.012, 0.14, 8), steel, x, 1.13, 24.82, { rx: Math.PI / 2 }); });
    this.collide(-1.25, 24.75, 2.1, 0.5);
    this.add(g, new THREE.PlaneGeometry(2.3, 0.95), M('#a9b7bd', 0.12, { metalness: 1 }), -1.25, 1.72, 24.97, { ry: Math.PI });
    this.add(g, Box(2.36, 0.05, 0.06), glowMat(3, 3.4, 3.6), -1.25, 2.26, 24.94);
    this.add(g, Rounded(0.34, 0.3, 0.2, 3, 0.04), white, -2.75, 1.35, 23.5, { ry: Math.PI / 2 });
    // Two stalls (somebody is always in one of them).
    [0.62, 1.95].forEach((x, i) => { this.add(g, Box(1.16, 1.75, 0.05), M('#33505c', 0.5), x + 0.2, 1.08, 23.6); this.add(g, Cyl(0.03, 0.03, 0.03, 14), M(i ? '#2e9e57' : '#c53030', 0.4), x + 0.62, 1.05, 23.565, { rx: Math.PI / 2 }); this.add(g, Box(0.05, 1.95, 1.4), M('#2b4450', 0.5), x - 0.42, 1.02, 24.3); });
    this.collide(1.5, 24.3, 2.7, 1.45);
    [-0.07, 0.07].forEach((dx) => { const s = this.add(g, Ball(0.07, 12, 8), M('#5a2f16', 0.4), 0.82 + dx * 1.6, 0.05, 23.95); s.scale.set(0.8, 0.7, 1.7); });
    // Wet floor!
    const wet = TX.canvasTex(256, 384, (c, W, HH) => { c.fillStyle = '#f5c518'; c.fillRect(0, 0, W, HH); c.fillStyle = '#111'; c.font = '900 50px "Segoe UI", sans-serif'; c.textAlign = 'center'; c.fillText('WET', W / 2, 74); c.fillText('FLOOR', W / 2, 126); c.lineWidth = 15; c.lineCap = 'round'; c.beginPath(); c.arc(150, 190, 17, 0, 7); c.fill(); c.beginPath(); c.moveTo(140, 220); c.lineTo(104, 268); c.lineTo(156, 300); c.moveTo(104, 268); c.lineTo(66, 316); c.moveTo(134, 232); c.lineTo(196, 214); c.moveTo(130, 236); c.lineTo(84, 214); c.stroke(); });
    [-1, 1].forEach((s) => { const m = this.add(g, Box(0.32, 0.5, 0.014, 0), new THREE.MeshStandardMaterial({ map: wet, roughness: 0.5 }), -1.7, 0.24, 21.5 + s * 0.08, { ry: s < 0 ? Math.PI : 0 }); m.rotation.x = -0.28; }); this.collide(-1.7, 21.5, 0.34, 0.36);
    this.add(g, Box(1.2, 0.05, 0.16), glowMat(3.2, 3.6, 3.8), 0, H - 0.05, 22.4); this.pool(g, 0, 22.3, 2.6, '#dff0ff', 0.9);
  }

  vip(g) {
    const gold = M('#d9ab4a', 0.22, { metalness: 0.95 });
    const velvet = new THREE.MeshPhysicalMaterial({ map: TX.fabric('#4a1030', [3, 3]), roughness: 0.9, sheen: 1, sheenRoughness: 0.4, sheenColor: new THREE.Color('#d0508a') });
    VIP_WINDOWS.forEach((z) => { const p = this.window(g, 14.98, 2.15, z, -Math.PI / 2, 2.6, 2.3); this.curtain(p, 2.6, 2.3, '#3a0f26'); });
    // Booths in the two far corners.
    const booth = (x, z, ry) => {
      const b = new THREE.Group(); b.position.set(x, 0, z); b.rotation.y = ry; g.add(b);
      [[2.6, 0, -0.78, 0], [1.5, -1.15, 0, Math.PI / 2], [1.5, 1.15, 0, Math.PI / 2]].forEach(([w, px, pz, r]) => {
        const q = new THREE.Group(); q.position.set(px, 0, pz); q.rotation.y = r; b.add(q);
        this.add(q, Cushion(w, 0.2, 0.6, { r: 0.07, puff: 0.03 }), velvet, 0, 0.42, 0, { cast: true }); this.add(q, Box(w, 0.32, 0.54), M('#0d0b10', 0.3), 0, 0.16, 0);
        const back = this.add(q, Cushion(w, 0.75, 0.16, { r: 0.07, puff: 0.03, tufts: { face: 'z', sign: 1, cols: Math.round(w * 2.4), rows: 2, depth: 0.04 } }), velvet, 0, 0.85, r ? 0 : -0.26, { cast: true });
        if (r) back.position.z = px > 0 ? 0.26 : -0.26; if (px > 0) back.rotation.y = Math.PI;
      });
      this.add(b, Cyl(0.46, 0.46, 0.035, 40), M('#0f0d12', 0.08, { metalness: 0.4 }), 0, 0.7, 0.05, { cast: true }); this.add(b, Ring3(0.46, 0.015, 8, 48), gold, 0, 0.7, 0.05, { rx: Math.PI / 2 }); this.add(b, Cyl(0.04, 0.2, 0.68, 20), gold, 0, 0.35, 0.05);
      this.add(b, Cyl(0.07, 0.12, 0.16, 20, 1, true), glowMat(4, 2.6, 1.1), 0, 0.88, 0.05); this.add(b, Cyl(0.015, 0.05, 0.14, 12), gold, 0, 0.78, 0.05);
      const c = Math.abs(Math.sin(ry)) > 0.5; this.collide(x, z, c ? 2.2 : 3, c ? 3 : 2.2); this.pool(g, x, z, 2.4, '#ffb765', 0.8);
    };
    booth(12.7, 12.6, 0); booth(5.1, 23.5, Math.PI);
    // The private bar: black lacquer with a lit onyx front.
    const onyx = TX.canvasTex(512, 160, (c, W, HH) => { const f = c.createLinearGradient(0, 0, W, HH); f.addColorStop(0, '#e08a2c'); f.addColorStop(0.5, '#ffc766'); f.addColorStop(1, '#c4641c'); c.fillStyle = f; c.fillRect(0, 0, W, HH); for (let i = 0; i < 26; i++) { c.strokeStyle = `rgba(${i % 2 ? '90,40,8' : '255,236,190'},${0.15 + TX.rand() * 0.4})`; c.lineWidth = 1 + TX.rand() * 6; c.beginPath(); c.moveTo(0, TX.rand() * HH); c.bezierCurveTo(W * 0.3, TX.rand() * HH, W * 0.6, TX.rand() * HH, W, TX.rand() * HH); c.stroke(); } });
    this.add(g, Rounded(3.4, 1.06, 0.6, 3, 0.03), M('#0b090d', 0.15), 11.6, 0.53, 23.6, { cast: true }); this.add(g, new THREE.PlaneGeometry(3.1, 0.72), new THREE.MeshBasicMaterial({ map: onyx, color: new THREE.Color(1.5, 1.4, 1.3) }), 11.6, 0.52, 23.295, { ry: Math.PI }); this.add(g, Rounded(3.6, 0.05, 0.76, 2, 0.02), M('#15121a', 0.06, { metalness: 0.5 }), 11.6, 1.09, 23.58, { cast: true }); this.add(g, Box(3.6, 0.02, 0.02), gold, 11.6, 1.07, 23.2);
    this.collide(11.6, 24.2, 3.8, 1.8); [10.4, 11.6, 12.8].forEach((x) => this.stool(g, x, 22.75, 0.78, '#2a0d1c'));
    [1.5, 2, 2.5].forEach((y) => { this.add(g, Box(3.2, 0.03, 0.26), gold, 11.6, y, 24.84); for (let x = 10.2; x < 13.1; x += 0.24) { const h = 0.24 + TX.rand() * 0.12; this.add(g, TurnedSmooth([[0, 0], [0.038, 0], [0.04, h * 0.55], [0.014, h * 0.78], [0.015, h], [0, h]], 12, 12), [this.b1 || (this.b1 = M('#6d3b12', 0.08, { emissive: '#6d3b12', emissiveIntensity: 0.5 })), this.b2 || (this.b2 = M('#c9a227', 0.08, { emissive: '#7a5a10', emissiveIntensity: 0.5 })), this.b3 || (this.b3 = M('#1f4a3a', 0.08, { emissive: '#12382a', emissiveIntensity: 0.6 }))][Math.floor(TX.rand() * 3)], x, y + 0.015, 24.84); } });
    this.pool(g, 11.6, 22.6, 2.4, '#ffab4a', 1);
    // Chandelier
    const ch = new THREE.Group(); ch.position.set(9, 3.35, 18); g.add(ch);
    this.add(ch, Cyl(0.012, 0.012, H - 3.35, 8), gold, 0, (H - 3.35) / 2, 0); this.add(ch, Ring3(0.62, 0.022, 10, 60), gold, 0, 0, 0, { rx: Math.PI / 2 }); this.add(ch, Ring3(0.32, 0.018, 10, 44), gold, 0, 0.24, 0, { rx: Math.PI / 2 });
    for (let k = 0; k < 18; k++) { const o = k < 12; const a = (k / (o ? 12 : 6)) * Math.PI * 2; const r = o ? 0.62 : 0.32; const y = o ? 0 : 0.24; this.add(ch, Ball(0.032, 12, 9), glowMat(6, 4.6, 2.6), Math.cos(a) * r, y + 0.06, Math.sin(a) * r); this.add(ch, new THREE.OctahedronGeometry(0.028), M('#fff3d8', 0.05, { metalness: 0.2, emissive: '#ffdf9e', emissiveIntensity: 0.5 }), Math.cos(a) * r, y - 0.09, Math.sin(a) * r); }
    this.pool(g, 9, 18, 4.6, '#ffd58c', 0.9);
    // A small stage in the corner, with a microphone waiting.
    this.add(g, Cyl(1.25, 1.25, 0.16, 48), M('#0c0a0f', 0.35), 4.7, 0.08, 19.4, { cast: true }); this.add(g, Ring3(1.25, 0.02, 8, 64), gold, 4.7, 0.16, 19.4, { rx: Math.PI / 2 }); this.collide(4.7, 19.4, 2.3, 2.3);
    this.add(g, Cyl(0.16, 0.18, 0.03, 24), this.iron, 4.7, 0.175, 19.4); this.add(g, Cyl(0.012, 0.012, 1.35, 8), this.iron, 4.7, 0.85, 19.4); this.add(g, Ball(0.045, 16, 12), M('#a9afb6', 0.3, { metalness: 0.9 }), 4.7, 1.56, 19.4); this.pool(g, 4.7, 19.4, 1.9, '#ff86c0', 1.2);
    [[3.2, 12, Math.PI / 2], [3.2, 21, Math.PI / 2]].forEach(([x, z, ry]) => this.picture(g, TX.canvasTex(256, 256, (c, W) => { c.fillStyle = '#17131b'; c.fillRect(0, 0, W, W); [100, 88, 76, 64, 52].forEach((r, i) => { c.fillStyle = i % 2 ? '#c99a35' : '#f0c75e'; c.beginPath(); c.arc(128, 118, r, 0, 7); c.fill(); }); c.fillStyle = '#7a1230'; c.beginPath(); c.arc(128, 118, 34, 0, 7); c.fill(); c.fillStyle = '#17131b'; c.beginPath(); c.arc(128, 118, 5, 0, 7); c.fill(); c.fillStyle = '#e8c069'; c.font = '600 17px Georgia, serif'; c.textAlign = 'center'; c.fillText('ONE MILLION MAKA', 128, 242); }), x, 2.1, z, ry, 0.8, 0.8, { frame: '#8c6a28' }));
  }

  // ---------------- every frame ----------------
  /**
   * Draw only the areas in view, and bring the lamps along. extra: { zone: [Object3D, …] } things
   * outside the area groups that belong to an area (tables, the Main Hall itself). An object with
   * userData.reach (metres) is left out when it can't be seen through the doorway, or stands
   * behind you: every shadow lamp and the floor mirror would draw it again for nothing.
   */
  update(camera, dt, t, extra) {
    camera.updateMatrixWorld();
    this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pv);
    const p = camera.position;
    const seen = visibleFrom(p.x, p.z, (b) => { this.b3.min.set(b.x0 - 0.1, 0, b.z0 - 0.1); this.b3.max.set(b.x1 + 0.1, DOOR_H, b.z1 + 0.1); return this.frustum.intersectsBox(this.b3); });
    const changed = seen.size !== this.visible.size || [...seen].some((z) => !this.visible.has(z));
    this.visible = seen;
    if (changed || !this.shown) {
      this.shown = true;
      Object.entries(this.groups).forEach(([k, g]) => { g.visible = seen.has(k); });
      DOORS.forEach((d) => { d.group.visible = seen.has(d.a) || seen.has(d.b); });
    }
    let props = '';
    const wide = this.sideView(camera);
    Object.entries(extra).forEach(([k, list]) => list.forEach((o) => {
      const on = o.userData.reach ? inSight(seen, k, p.x, p.z, o.position.x, o.position.z, o.userData.reach) && !this.aside(wide, p, o) : seen.has(k);
      o.visible = on;
      props += on ? 1 : 0;
    }));
    const moved = props !== this.props;
    this.props = props;
    this.animated.forEach(([zone, f]) => { if (seen.has(zone)) f(t); });
    // Which area gets the lamps: yours; from the Main Hall, the one you look into.
    let zone = zoneAt(p.x, p.z);
    if (zone === 'main') {
      const near = DOORS.filter((d) => d.a === 'main' && seen.has(d.b)).sort((a, b) => Math.hypot(a.mid.x - p.x, a.mid.z - p.z) - Math.hypot(b.mid.x - p.x, b.mid.z - p.z))[0];
      zone = near ? near.b : this.lampZone || 'entrance';
    }
    const S = STYLE[zone];
    const moving = zone !== this.lampZone;
    if (moving && (this.fade = Math.max(0, (this.fade ?? 0) - dt * 9)) === 0) {
      this.lampZone = zone;
      this.lamps.forEach(({ l }, i) => { const [x, y, z, c, , reach] = S.lamps[i]; const { tone } = look(this.theme, zone); l.position.set(x, y, z); l.color.set(c); if (tone) l.color.lerp(new THREE.Color(tone[0]), tone[1]); l.distance = reach; });
    }
    if (!moving) this.fade = Math.min(1, (this.fade ?? 0) + dt * 5);
    const now = STYLE[this.lampZone || zone];
    this.lamps.forEach(({ l }, i) => { l.intensity = now.lamps[i][4] * this.fade * this.dim * (1 - (this.dark || 0) * 0.82) * ((this.zoneDim && this.zoneDim[this.lampZone]) ?? 1) * (this.lampZone === 'liars' && i === 0 ? this.flicker ?? 1 : 1); });
    return changed || moved;
  }

  /** How far to each side the camera sees, seen from above: { yaw, half } in radians, or null (looking too far up or down to say). */
  sideView(camera) {
    const f = camera.getWorldDirection(this.look || (this.look = new THREE.Vector3()));
    const flat = Math.hypot(f.x, f.z);
    const ty = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / camera.zoom;
    const ahead = flat - ty * Math.abs(f.y); // the corners of the picture spread the widest
    return ahead < 0.2 ? null : { yaw: Math.atan2(f.z, f.x), half: Math.atan2(ty * camera.aspect, ahead) };
  }

  /** Is this thing entirely outside the picture, with room to spare for its shadow? */
  aside(wide, p, o) {
    const dx = o.position.x - p.x, dz = o.position.z - p.z, d = Math.hypot(dx, dz), r = o.userData.reach + 0.8;
    if (!wide || d <= r) return false;
    let a = Math.atan2(dz, dx) - wide.yaw;
    a = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
    return a - Math.asin(r / d) > wide.half;
  }
}


/** The club's plan for the wall at the entrance and the map (M). mark: { x, z, yaw } shows where you are. */
export function drawPlan(g, W, HH, { mark = null, tables = {}, dots = [], paper = true, names = true } = {}) {
  const pad = W * 0.045;
  const k = Math.min((W - pad * 2) / 50, (HH - pad * 2) / 36);
  const X = (x) => pad + (x - VENUE.minX) * k, Y = (z) => (HH - 36 * k) / 2 + (z - VENUE.minZ) * k;
  if (paper) { g.fillStyle = '#ead9b0'; g.fillRect(0, 0, W, HH); speckle(g, W, HH, 2500, 0.05); }
  const tint = { main: '#c9a24e', games: '#5f9a6d', back: '#a04a4a', liars: '#b0703c', entrance: '#8697a8', hall: '#8b7a9c', rest: '#9fb7bd', vip: '#3c3346' };
  Object.entries(ZONES).forEach(([id, Z]) => {
    g.fillStyle = tint[id]; g.globalAlpha = paper ? 0.75 : 0.5; g.fillRect(X(Z.x0), Y(Z.z0), (Z.x1 - Z.x0) * k, (Z.z1 - Z.z0) * k); g.globalAlpha = 1;
  });
  g.strokeStyle = paper ? '#3a2412' : 'rgba(255,255,255,.75)'; g.lineWidth = Math.max(1.5, k * 0.28);
  g.strokeRect(X(VENUE.minX), Y(VENUE.minZ), 50 * k, 36 * k);
  wallColliders().forEach((c) => { g.beginPath(); const v = c.maxX - c.minX < c.maxZ - c.minZ; g.moveTo(X(v ? (c.minX + c.maxX) / 2 : c.minX), Y(v ? c.minZ : (c.minZ + c.maxZ) / 2)); g.lineTo(X(v ? (c.minX + c.maxX) / 2 : c.maxX), Y(v ? c.maxZ : (c.minZ + c.maxZ) / 2)); g.stroke(); });
  g.textAlign = 'center'; g.textBaseline = 'middle';
  Object.values(tables).forEach((t) => { g.fillStyle = paper ? 'rgba(60,35,15,.8)' : 'rgba(0,0,0,.55)'; g.beginPath(); g.arc(X(t.x), Y(t.z), k * 1.15, 0, 7); g.fill(); if (t.icon) { g.font = `${k * 1.5}px "Segoe UI Emoji", sans-serif`; g.fillStyle = '#fff'; g.fillText(t.icon, X(t.x), Y(t.z) + k * 0.1); } });
  Object.entries(ZONES).forEach(([id, Z]) => {
    if (!names || (id === 'hall' && !paper)) return;
    g.fillStyle = paper ? (id === 'vip' ? '#e8c069' : '#2a180a') : '#fff'; g.font = `700 ${Math.min(k * 1.5, ((Z.x1 - Z.x0) * k) / 5.2)}px Georgia, serif`;
    g.fillText(Z.name, X((Z.x0 + Z.x1) / 2), Y(Z.z0) + k * 1.35);
  });
  dots.forEach((d) => { g.fillStyle = d.color; g.strokeStyle = '#000'; g.lineWidth = 1; g.beginPath(); g.arc(X(d.x), Y(d.z), Math.max(3, k * 0.42), 0, 7); g.fill(); g.stroke(); });
  if (mark) { g.save(); g.translate(X(mark.x), Y(mark.z)); g.rotate(-mark.yaw); g.fillStyle = '#ffd35e'; g.strokeStyle = '#1d1600'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, -k * 1.3); g.lineTo(k * 0.8, k * 0.9); g.lineTo(0, k * 0.45); g.lineTo(-k * 0.8, k * 0.9); g.closePath(); g.fill(); g.stroke(); g.restore(); }
}
const floorPlan = () => TX.canvasTex(1024, 740, (g, W, HH) => {
  drawPlan(g, W, HH, { tables: { ...CLUB_TABLES, m: { x: -6.2, z: 0.5 }, p: { x: 6.2, z: 0.5 }, o: { x: -10.6, z: 7.3 } } });
});
