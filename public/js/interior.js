import * as THREE from 'three';
import * as TX from './textures.js';
import * as P from './paint.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Cyl, Ball, Ring3, TurnedSmooth, Box, Rounded } from './geo.js';
import { mergeStatic } from './perf.js';
import { surface, upgrade } from './materials.js';
import { liteMaterials } from './lite.js';
import { VENUE, ZONES, holesOf, pieces } from './venueLayout.js';
import { ROOM } from './room.js';

/**
 * The interior themes: what the walls, floors and ceilings of every area are made of, and the decor
 * that belongs to a theme. Nothing here moves a table, a seat, a door or a collider, and everything
 * hangs on a wall, lies flat on the floor or stands where something already stood.
 *
 * look(theme, zone) → { wall(), floor(), lower, trim, metalTrim, ceiling, tone }: what it says nothing
 * about keeps the area's own look (STYLE in venue.js, the Main Hall in room.js).
 */
const H = VENUE.height;
const GOLD = 'rgba(214,170,84,.5)';
const ALL = ['games', 'back', 'liars', 'entrance', 'hall', 'vip'];
const each = (f) => Object.fromEntries(ALL.map((z) => [z, f(z)]));

const SPEAK = { games: '#12302a', back: '#3a0f18', liars: '#33211a', entrance: '#1c222c', hall: '#1a1c28', vip: '#121015' };
const CONC = { games: '#39423f', back: '#3d343b', liars: '#413a36', entrance: '#3a4047', hall: '#34363f', vip: '#26252e' };
const FOLK = { games: ['#1f5a3c', '#e8d08a'], back: ['#7a1620', '#e3b04b'], liars: ['#8a4a1c', '#e3c27a'], entrance: ['#25456b', '#d9c9a0'], hall: ['#7a1620', '#d9c9a0'], vip: ['#5a1030', '#e3b04b'] };
const LOOKS = {
  classic: { main: { wall: () => P.plaster('#a8906a', 0.5), floor: () => P.herringbone([126, 84, 52]), ceiling: () => P.tin('#6a5440', 'rgba(255,226,180,.3)') } },
  speakeasy: {
    main: { wall: () => P.deco('#15231f', GOLD), floor: () => P.herringbone([84, 54, 36]), ceiling: () => P.tin('#3c3022', 'rgba(232,190,110,.4)') },
    ...each((z) => ({ wall: () => P.deco(SPEAK[z], GOLD), lower: '#100d0c', trim: '#a87f38', metalTrim: true, ceiling: '#1c1612', tone: ['#ffca7a', 0.5] })),
  },
  neon: {
    main: { wall: () => P.concrete('#3b3c44'), floor: () => P.concrete('#47464e'), ceiling: () => P.concrete('#2b2b32') },
    ...each((z) => ({ wall: () => P.concrete(CONC[z]), ...(z === 'vip' || z === 'entrance' ? {} : { floor: () => P.concrete('#4a4950') }), lower: '#17171d', trim: '#22222b', ceiling: '#15151b', tone: [z === 'games' || z === 'entrance' || z === 'vip' ? '#5fd8ff' : '#c98bff', 0.55] })),
  },
  chalet: {
    main: { wall: () => P.logs([138, 92, 56]), floor: () => P.planks([138, 98, 62], 2.4), ceiling: () => P.planks([120, 84, 54], 2) },
    ...each((z) => ({ wall: () => P.logs(z === 'vip' ? [88, 58, 38] : [130, 88, 54]), lower: '#4a2f1c', trim: '#2c1a0e', ceiling: '#4a3220', tone: ['#ffbe78', 0.4] })),
  },
  tavern: {
    main: { wall: () => P.folk('#b9a888', '#7a1620', '#d9a441'), floor: () => P.planks([112, 72, 44], 2.2), ceiling: () => P.planks([78, 50, 32], 2) },
    ...each((z) => ({ wall: () => P.folk(z === 'vip' ? '#4a3a30' : '#a89878', ...FOLK[z]), lower: '#4a2414', trim: '#2a1409', ceiling: '#3a2416', tone: ['#ffb765', 0.45] })),
  },
};
export const look = (theme, zone) => (LOOKS[theme] && LOOKS[theme][zone]) || {};

/** From the middle of December to the day after Orthodox Christmas; pumpkins in the last week of October. Kosovo's date. */
export function season(d = new Date()) {
  const [m, day] = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Belgrade', month: 'numeric', day: 'numeric' }).format(d).split('/').map(Number);
  if ((m === 12 && day >= 15) || (m === 1 && day <= 8)) return 'newyear';
  if (m === 10 && day >= 25) return 'halloween';
  return null;
}
/** The theme the host is offered first. */
export const suggested = (d = new Date()) => ([12, 1, 2].includes(Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Belgrade', month: 'numeric' }).format(d))) ? 'chalet' : null);

/** Small decor is metal, or not: with only these two finishes each area's decor becomes a few meshes. */
const M = (color, rough = 0.7, o = {}) => { const metal = o.metalness > 0.3; return new THREE.MeshStandardMaterial({ color, ...o, roughness: metal ? 0.3 : 0.6, metalness: metal ? 0.9 : 0 }); };
const glow = (r, g, b) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), toneMapped: false });

/** Hang a new picture on a material that is in use (walls and floors share one each). */
function swap(m, map, rough) {
  const relief = Boolean(m.normalMap || m.roughnessMap);
  const old = m.map;
  m.map = map;
  if (m.emissiveMap) m.emissiveMap = map;
  if (rough !== undefined) m.roughness = rough;
  if (relief) { m.normalMap = m.roughnessMap = null; }
  if (!m.userData.lite) surface(m);
  m.needsUpdate = true;
  if (old && old !== map) old.dispose();
}

export class Interior {
  constructor(scene, room, venue, { lite = false, theme = 'classic', fine = true } = {}) {
    Object.assign(this, { scene, room, venue, lite, theme, fine });
    this.brass = M('#c9a14a', 0.25, { metalness: 0.9 });
    this.dark = M('#2a170c', 0.45);
    this.wood = new THREE.MeshStandardMaterial({ map: TX.darkWood([1, 1]), roughness: 0.5 });
    this.seasonNow = season();
    this.always = this.group((g, zone) => { this.fixtures(g, zone); if (this.seasonNow) this.holiday(g, zone); });
    this.decor = null;
    this.dress(theme);
  }

  root(zone) { return zone === 'main' ? this.room.root : this.venue.groups[zone]; }
  /** One merged group per area, hung under the area, so it is hidden along with it. */
  group(fill) {
    return ['main', ...ALL].map((zone) => {
      const g = new THREE.Group();
      fill(g, zone);
      if (!g.children.length) return null;
      upgrade(g);
      g.traverse((o) => { if (!o.isMesh) return; o.receiveShadow = true; if (o.geometry.index) o.geometry = o.geometry.toNonIndexed(); }); // all alike: they merge into fewer meshes
      this.root(zone).add(g);
      mergeStatic(g);
      if (this.lite) liteMaterials(g);
      return g;
    }).filter(Boolean);
  }
  drop(list) { (list || []).forEach((g) => { g.parent.remove(g); g.traverse((o) => { if (!o.isMesh) return; o.geometry.dispose(); if ([this.brass, this.wood, this.dark, this.bulbMat].includes(o.material)) return; if (o.material.map) o.material.map.dispose(); o.material.dispose(); }); }); }

  add(g, geo, mat, x, y, z, { ry = 0, rx = 0, rz = 0, cast = false } = {}) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = cast; g.add(m); return m; }

  /** Another theme: new paint on the walls and floors, and its own decor. */
  set(theme) {
    if (theme === this.theme) return;
    this.theme = theme;
    Object.entries({ main: this.room.shell, ...this.venue.shells }).forEach(([zone, S]) => {
      const L = look(theme, zone);
      if (zone === 'rest') return;
      swap(S.wall, (L.wall || S.own.wall)(), 0.92);
      swap(S.floor, (L.floor || S.own.floor)(), S.own.floorRough);
      if (zone === 'main') { swap(S.ceiling, (L.ceiling || S.own.ceiling)()); return; }
      S.lower.color.set(L.lower || S.own.lower);
      S.trim.color.set(L.trim || S.own.trim); S.trim.metalness = (L.trim ? L.metalTrim : S.own.metalTrim) ? 0.85 : 0; S.trim.roughness = S.trim.metalness ? 0.3 : 0.45;
      S.ceiling.color.set(L.ceiling || S.own.ceiling); S.ceiling.emissive.set(L.ceiling || S.own.ceiling);
    });
    this.dress(theme);
  }
  dress(theme) {
    this.drop(this.decor);
    this.decor = this[theme] ? this.group((g, zone) => this[theme](g, zone)) : null;
    this.venue.theme = theme;
    this.venue.lampZone = null; // the lamps take the theme's colour
  }

  /** f(x, z, ry, length) for every straight piece of wall of an area. */
  alongWalls(zone, f) {
    const Z = ZONES[zone];
    [['z0', 0], ['z1', Math.PI], ['x0', Math.PI / 2], ['x1', -Math.PI / 2]].forEach(([side, ry]) => {
      const x = side[0] === 'x';
      const [a, b] = x ? [Z.z0, Z.z1] : [Z.x0, Z.x1];
      pieces(a, b, holesOf(zone, side)).forEach(([p, q]) => { if (q - p > 0.4) f(x ? Z[side] : (p + q) / 2, x ? (p + q) / 2 : Z[side], ry, q - p); });
    });
  }

  // ---------------- what every theme has ----------------
  fixtures(g, zone) {
    if (zone === 'main') {
      const c = document.createElement('canvas'); c.width = 1024; c.height = 1024;
      this.sheet = { c, g: c.getContext('2d'), x: 0, y: 0, row: 0, mat: new THREE.MeshStandardMaterial({ map: new THREE.Texture(), roughness: 0.7 }) };
      // Old Mitrovica, either side of the fireplace and by the bar.
      [[TOWN, 4.7, 1], [TREPCA, 7.3, 1], [RIVER, 12.7, -1]].forEach(([draw, x, s]) => this.picture(g, this.art(1.4, 0.9, 768, 512, draw, 0.58), x, 2.35, s * (ROOM.halfZ - 0.02), s > 0 ? Math.PI : 0, 1.5, 1));
      this.bar(g);
      this.mantel(g);
      const map = new THREE.CanvasTexture(TX.capCanvas(c, TX.phoneCap(768))); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
      this.sheet.mat.map = map;
    }
    if (zone === 'games') this.bunting(g);
    if (this.fine && !this.lite) this.wear(g, zone);
  }

  /**
   * A rectangle w × h metres showing a picture W × HH pixels. All small pictures are painted on one
   * sheet with one material, so together they are a single draw. k: how much to shrink it on the sheet.
   */
  art(w, h, W, HH, draw, k = 1) {
    const S = this.sheet, pw = Math.round(W * k), ph = Math.round(HH * k);
    if (S.x + pw > S.c.width) { S.x = 0; S.y += S.row; S.row = 0; }
    if (S.y + ph > S.c.height) throw new Error('the picture sheet is full');
    const c = S.g; c.save(); c.translate(S.x, S.y); c.beginPath(); c.rect(0, 0, pw, ph); c.clip(); c.scale(k, k); draw(c, W, HH); c.restore();
    const geo = new THREE.PlaneGeometry(w, h), uv = geo.attributes.uv, px = 1.5; // (a little inside its edges: neighbours don't bleed in)
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (S.x + px + uv.getX(i) * (pw - px * 2)) / S.c.width, 1 - (S.y + ph - px - uv.getY(i) * (ph - px * 2)) / S.c.height);
    S.x += pw + 2; S.row = Math.max(S.row, ph + 2);
    return geo;
  }

  picture(g, art, x, y, z, ry, w, h, frame = '#5a3c1a') {
    const p = new THREE.Group(); p.position.set(x, y, z); p.rotation.y = ry; g.add(p);
    this.add(p, Rounded(w + 0.18, h + 0.18, 0.06, 2, 0.02), M(frame, 0.4), 0, 0, 0.03);
    this.add(p, new THREE.PlaneGeometry(w + 0.03, h + 0.03), M('#d9cdb4', 0.9), 0, 0, 0.062);
    this.add(p, art, this.sheet.mat, 0, 0, 0.066);
    this.add(p, Cyl(0.02, 0.02, w * 0.5, 10), this.brass, 0, h / 2 + 0.17, 0.14, { rz: Math.PI / 2 });
  }

  /** Coffee machine, till, glass rack and a slate with the prices. */
  bar(g) {
    const steel = M('#c9ced2', 0.25, { metalness: 0.85 }), black = M('#1b1c20', 0.4), y0 = 0.95, z = -ROOM.halfZ + 0.3;
    const c = new THREE.Group(); c.position.set(-2.7, y0, z); g.add(c);
    this.add(c, Rounded(0.62, 0.3, 0.34, 3, 0.03), steel, 0, 0.19, 0); this.add(c, Box(0.56, 0.03, 0.3), black, 0, 0.03, 0.04);
    [-0.15, 0.15].forEach((x) => { this.add(c, Cyl(0.035, 0.03, 0.05, 16), black, x, 0.14, 0.19); this.add(c, Cyl(0.012, 0.012, 0.14, 8), black, x, 0.135, 0.28, { rx: Math.PI / 2 }); this.add(c, TurnedSmooth([[0, 0], [0.02, 0], [0.032, 0.05], [0.028, 0.05], [0, 0.01]], 16), M('#f0ece2', 0.3), x, 0.045, 0.19); });
    this.add(c, Cyl(0.03, 0.03, 0.01, 18), M('#f4f1e6', 0.3), 0, 0.27, 0.172, { rx: Math.PI / 2 }); this.add(c, Cyl(0.008, 0.008, 0.2, 8), steel, 0.27, 0.16, 0.19, { rz: 0.2 });
    const r = new THREE.Group(); r.position.set(2.75, y0, z); g.add(r);
    this.add(r, Rounded(0.44, 0.12, 0.36, 2, 0.02), this.brass, 0, 0.06, 0); this.add(r, Rounded(0.4, 0.18, 0.24, 2, 0.04), this.brass, 0, 0.2, -0.04); this.add(r, this.lit(Box(0.26, 0.07, 0.02), [0.95, 0.8, 0.5]), this.bulbMat, 0, 0.31, -0.04);
    for (let i = 0; i < 12; i++) this.add(r, Cyl(0.016, 0.016, 0.02, 12), i % 5 ? M('#efe7d2', 0.4) : M('#a3242c', 0.4), -0.13 + (i % 4) * 0.087, 0.14 + Math.floor(i / 4) * 0.04, 0.1 - Math.floor(i / 4) * 0.02, { rx: Math.PI / 2 - 0.5 });
    // Glasses hanging upside down over the counter.
    const rack = new THREE.Group(); rack.position.set(0, 2.27, -ROOM.halfZ + 1.75); g.add(rack);
    [-0.16, 0, 0.16].forEach((dz) => this.add(rack, Box(2.6, 0.03, 0.03), this.wood, 0, 0, dz)); [-1.25, 1.25].forEach((x) => { this.add(rack, Box(0.04, 0.04, 0.4), this.wood, x, 0.02, 0); this.add(rack, Cyl(0.01, 0.01, H - 2.29, 6), this.brass, x, (H - 2.29) / 2, 0); });
    const cup = new THREE.LatheGeometry([[0.03, 0], [0.004, -0.004], [0.004, -0.06], [0.03, -0.085], [0.036, -0.12], [0.031, -0.155], [0.029, -0.155], [0.033, -0.12], [0, -0.09]].map(([x, y]) => new THREE.Vector2(x, y)), 8); const glass = M('#dfe9ee', 0.06, { metalness: 0.15 });
    for (let i = 0; i < 12; i++) [-0.08, 0.08].forEach((dz) => this.add(rack, cup, glass, -1.1 + i * 0.2, -0.015, dz));
    const slate = this.art(0.52, 0.73, 384, 512, (c2, W, HH) => {
      c2.fillStyle = '#1d2422'; c2.fillRect(0, 0, W, HH); P.speckle(c2, W, HH, 1600, 0.05); c2.textAlign = 'center'; c2.fillStyle = '#f2e6c8'; c2.font = '700 50px Georgia, serif'; c2.fillText('BAR', W / 2, 66); c2.fillRect(60, 86, W - 120, 2);
      c2.font = '30px Georgia, serif';
      ['Beer, cold', 'Rakia, colder', 'Whiskey', 'Cognac', 'Wine, red', 'Coffee, strong'].forEach((n, i) => { c2.textAlign = 'left'; c2.fillText(n, 46, 142 + i * 52); });
      c2.textAlign = 'center'; c2.font = 'italic 26px Georgia, serif'; c2.fillStyle = '#e0b15a'; c2.fillText('on the house,', W / 2, 458); c2.fillText('ask the bartender', W / 2, 488);
    }, 0.7);
    this.picture(g, slate, -5.15, 2.2, -ROOM.halfZ + 0.02, 0, 0.62, 0.83, '#3a2414');
  }

  /** The radio and the family photos over the fire, newspapers and a backgammon board by the couch. */
  mantel(g) {
    const y = 2.51, z = ROOM.halfZ - 0.62;
    const r = new THREE.Group(); r.position.set(1.05, y, z); r.rotation.y = Math.PI + 0.12; g.add(r);
    this.add(r, Rounded(0.5, 0.28, 0.2, 3, 0.05), this.wood, 0, 0.14, 0); this.add(r, Box(0.24, 0.17, 0.01), M('#b79a62', 0.95), -0.09, 0.15, 0.102); this.add(r, this.lit(Box(0.14, 0.05, 0.012), [1.7, 1.15, 0.5]), this.bulbMat, 0.14, 0.2, 0.101); [0.1, 0.19].forEach((x) => this.add(r, Cyl(0.022, 0.022, 0.03, 16), this.brass, x, 0.09, 0.11, { rx: Math.PI / 2 }));
    [[-0.85, 0.2, '#8a6a4a'], [-1.2, 0.26, '#5a4634'], [-1.5, 0.18, '#a07c4a']].forEach(([x, h, c], i) => { const p = new THREE.Group(); p.position.set(x, y + h / 2 + 0.005, z + 0.02); p.rotation.set(-0.14, Math.PI - 0.2 + i * 0.14, 0, 'YXZ'); g.add(p); this.add(p, Rounded(h * 0.8, h, 0.02, 2, 0.006), this.brass, 0, 0, 0); this.add(p, this.art(h * 0.64, h * 0.82, 128, 160, (c2, W, HH) => FAMILY(c2, W, HH, c, i + 1)), this.sheet.mat, 0, 0, 0.0115); });
    const ty = 0.482, tz = ROOM.halfZ - 2.7;
    this.add(g, Box(0.46, 0.03, 0.34), this.wood, -0.42, ty + 0.013, tz + 0.12, { ry: 0.25 });
    this.add(g, this.art(0.43, 0.31, 256, 192, (c2, W, HH) => { c2.fillStyle = '#d3b17c'; c2.fillRect(0, 0, W, HH); for (let s = 0; s < 2; s++) for (let i = 0; i < 12; i++) { c2.fillStyle = (i + s) % 2 ? '#5b2514' : '#f0e0bd'; const x = 6 + i * 20 + (i > 5 ? 6 : 0); c2.beginPath(); c2.moveTo(x, s ? HH : 0); c2.lineTo(x + 18, s ? HH : 0); c2.lineTo(x + 9, s ? HH - 76 : 76); c2.fill(); } c2.fillStyle = '#2a140a'; c2.fillRect(125, 0, 8, HH); [[12, 12, 1], [12, 30, 1], [12, 48, 1], [72, 178, 0], [72, 160, 0], [210, 12, 0], [210, 30, 0], [150, 180, 1]].forEach(([x, y2, w]) => { c2.fillStyle = w ? '#f5efe0' : '#1c1410'; c2.beginPath(); c2.arc(x + 4, y2, 8, 0, 7); c2.fill(); }); }), this.sheet.mat, -0.42, ty + 0.029, tz + 0.12, { rx: -Math.PI / 2, rz: 0.25 });
    this.add(g, this.art(0.3, 0.4, 192, 256, (c2, W, HH) => { c2.fillStyle = '#d8d2c2'; c2.fillRect(0, 0, W, HH); c2.fillStyle = '#1c1a17'; c2.font = '700 25px Georgia, serif'; c2.textAlign = 'center'; c2.fillText('MITROVICA', W / 2, 30); c2.fillRect(8, 38, W - 16, 2); c2.fillRect(14, 50, 84, 62); c2.fillStyle = 'rgba(20,18,15,.55)'; for (let i = 0; i < 22; i++) { c2.fillRect(106, 50 + i * 9, 76, 3); if (i > 7) c2.fillRect(14, 50 + i * 9, 84, 3); } }), this.sheet.mat, 0.12, ty + 0.006, tz - 0.14, { rx: -Math.PI / 2, rz: -0.5 });
  }

  /** Little flags on a string, from wall to wall. */
  bunting(g, colors = ['#b3202a', '#e8c23c', '#1f5a8a', '#f0ece0', '#1f7a4a'], lines = [[-34.8, -8.4, -15.6, -8.4], [-34.8, -1.2, -15.6, -1.2]], top = H - 0.45) {
    const mats = colors.map((c) => M(c, 0.95, { side: THREE.DoubleSide }));
    const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-0.13, 0, 0, 0.13, 0, 0, 0, -0.3, 0], 3)); tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 0.5, 0], 2)); tri.computeVertexNormals();
    lines.forEach(([x0, z0, x1, z1]) => { const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / 0.42), ry = -Math.atan2(z1 - z0, x1 - x0); const at = (u) => [x0 + (x1 - x0) * u, top - Math.sin(((u * 3) % 1) * Math.PI) * 0.32, z0 + (z1 - z0) * u]; for (let i = 0; i < n; i++) { const [x, y, z] = at((i + 0.5) / n); this.add(g, tri, mats[i % mats.length], x, y, z, { ry, rz: 0 }); } });
  }

  /** Scuffed floors, where people walk and stand. */
  wear(g, zone) {
    const spots = { main: [[0, -7.6, 3.6], [-6.1, 9.2, 2], [-13.6, -5.5, 1.8], [-10.8, 7.3, 2.4]], games: [[-27.5, -2.4, 2.8], [-27.5, -7.2, 2.8], [-25, 1, 1.8]], back: [[-25, 7.4, 2.2]], liars: [[-28.6, 19.2, 3.4], [-22.2, 23.2, 1.5]], hall: [[-2, 15.3, 1.4]] }[zone];
    if (!spots) return;
    if (!this.scuff) this.scuff = new THREE.MeshBasicMaterial({ map: TX.canvasTex(512, 512, (c, W) => { for (let i = 0; i < 150; i++) { const a = TX.rand() * 7, r = Math.sqrt(TX.rand()) * W * 0.44, x = W / 2 + Math.cos(a) * r, y = W / 2 + Math.sin(a) * r, k = 1 - r / (W * 0.5); c.strokeStyle = TX.rand() > 0.35 ? `rgba(16,8,3,${k * TX.rand() * 0.4})` : `rgba(226,190,140,${k * TX.rand() * 0.16})`; c.lineWidth = 1 + TX.rand() * 3; c.beginPath(); c.arc(x, y, 8 + TX.rand() * 34, TX.rand() * 7, TX.rand() * 7); c.stroke(); } }), transparent: true, depthWrite: false });
    const all = mergeGeometries(spots.map(([x, z, r], i) => new THREE.PlaneGeometry(r * 2, r * 2).rotateZ(i * 1.3).rotateX(-Math.PI / 2).translate(x, 0.005, z)));
    this.add(g, all, this.scuff, 0, 0, 0).renderOrder = 1;
  }

  // ---------------- what belongs to one theme ----------------
  /** A brass sunburst on the free walls, and a gold line round every room. */
  speakeasy(g, zone) {
    this.alongWalls(zone, (x, z, ry, len) => { const top = zone === 'back' ? 3.2 : H - 0.45; const p = new THREE.Group(); p.position.set(x, 0, z); p.rotation.y = ry; g.add(p); [0, 0.09].forEach((d) => this.add(p, Box(len, 0.025, 0.02), this.brass, 0, top - d, 0.012)); });
    const suns = { main: [[-3.85, 2.6, ROOM.halfZ - 0.02, Math.PI], [9.9, 2.9, ROOM.halfZ - 0.02, Math.PI]], vip: [[3.17, 2.9, 22.6, Math.PI / 2]], entrance: [[-14.98, 2.9, 17.6, Math.PI / 2]], games: [[-15.32, 2.9, -2.2, -Math.PI / 2]] }[zone] || [];
    suns.forEach(([x, y, z, ry]) => { const p = new THREE.Group(); p.position.set(x, y, z); p.rotation.y = ry; g.add(p); this.add(p, Cyl(0.13, 0.13, 0.03, 28), glow(1.7, 1.25, 0.6), 0, 0, 0.03, { rx: Math.PI / 2 }); this.add(p, Ring3(0.16, 0.014, 8, 36), this.brass, 0, 0, 0.04); for (let k = 0; k < 20; k++) { const a = (k / 20) * Math.PI * 2, r = k % 2 ? 0.46 : 0.34; this.add(p, Box(0.012, r - 0.18, 0.012), this.brass, -Math.sin(a) * (r + 0.18) * 0.5, Math.cos(a) * (r + 0.18) * 0.5, 0.025, { rz: a }); } });
  }
  /** Strips of light under the ceiling and along the panelling. */
  neon(g, zone) {
    const A = glow(2.6, 0.5, 3.6), B = glow(0.4, 2.6, 3.4);
    this.alongWalls(zone, (x, z, ry, len) => { const p = new THREE.Group(); p.position.set(x, 0, z); p.rotation.y = ry; g.add(p); this.add(p, Box(len - 0.1, 0.03, 0.03), A, 0, zone === 'back' ? 3.24 : H - 0.3, 0.1); if (!(ry === -Math.PI / 2 && (zone === 'main' || zone === 'vip'))) this.add(p, Box(len - 0.1, 0.018, 0.02), B, 0, zone === 'main' ? 1.33 : 1.23, 0.045); });
    const art = { main: [[-3.85, 2.5, ROOM.halfZ - 0.03, Math.PI, A], [9.6, 2.9, ROOM.halfZ - 0.03, Math.PI, B]], games: [[-15.33, 2.4, -2.2, -Math.PI / 2, B]], entrance: [[-14.97, 2.4, 17.6, Math.PI / 2, A]], vip: [[3.18, 2.6, 22.6, Math.PI / 2, A]] }[zone] || [];
    art.forEach(([x, y, z, ry, m], i) => { const p = new THREE.Group(); p.position.set(x, y, z); p.rotation.y = ry; g.add(p); if (i % 2) { this.add(p, Ring3(0.36, 0.014, 8, 48), m, 0, 0, 0.03); this.add(p, Ring3(0.24, 0.014, 8, 40), m === A ? B : A, 0, 0, 0.03); } else [[0, 0.3, 0.84, Math.PI / 2], [-0.21, 0.08, 0.61, 0.76], [0.21, 0.08, 0.61, -0.76], [0, -0.35, 0.44, 0], [0, -0.57, 0.34, Math.PI / 2]].forEach(([px, py, w, rz]) => this.add(p, Cyl(0.014, 0.014, w, 8), m, px, py, 0.03, { rz })); }); // rings, or a cocktail glass
  }
  /** String lights, fur rugs, snow on the windows, skis on the wall. */
  chalet(g, zone) {
    this.strings(g, zone);
    if (zone === 'main') {
      const fur = new THREE.MeshStandardMaterial({ map: P.fur('#cfc4b2'), roughness: 1 });
      const hide = (x, z, r, ry) => { const s = new THREE.Shape(); for (let i = 0; i <= 40; i++) { const a = (i / 40) * Math.PI * 2; const q = r * (1 + 0.16 * Math.cos(a * 4 + 0.7) + 0.06 * Math.sin(a * 9)); if (i) s.lineTo(Math.cos(a) * q * 1.25, Math.sin(a) * q); else s.moveTo(q * 1.25, 0); } this.add(g, new THREE.ShapeGeometry(s, 1), fur, x, 0.0095, z, { rx: -Math.PI / 2, rz: ry }); };
      hide(0, 8.3, 1.25, 0.2); hide(0, -6.9, 0.95, -0.15);
      this.skis(g, -3.85, 2.5, ROOM.halfZ - 0.05, Math.PI);
      this.snow(g, ROOM.halfX - 0.03, [-6.5, 7], 2.4, 1.3);
    }
    if (zone === 'vip') this.snow(g, 14.95, [14.4, 18.1, 21.8], 2.6, 1);
    if (zone === 'entrance') this.skis(g, -14.95, 2.5, 17.6, Math.PI / 2);
  }
  skis(g, x, y, z, ry) { const p = new THREE.Group(); p.position.set(x, y, z); p.rotation.y = ry; g.add(p); [[-1, '#a3242c'], [1, '#1f4f7a']].forEach(([s, c]) => { const k = new THREE.Group(); k.rotation.z = s * 0.42; p.add(k); this.add(k, Rounded(0.085, 1.7, 0.02, 2, 0.01), M(c, 0.35), 0, 0, 0.03 + (s > 0 ? 0.025 : 0)); this.add(k, Box(0.07, 0.16, 0.03), this.dark, 0, -0.1, 0.05 + (s > 0 ? 0.025 : 0)); }); }
  /** Snow lying in the corners of the panes. */
  snow(g, x, zs, w, low) {
    const mat = new THREE.MeshStandardMaterial({ color: '#dfe9f5', roughness: 0.95, emissive: '#8fa8c8', emissiveIntensity: 0.25 });
    zs.forEach((z) => { const s = new THREE.Shape(); s.moveTo(-w / 2, 0); for (let i = 0; i <= 24; i++) { const u = i / 24; s.lineTo(-w / 2 + u * w, 0.07 + 0.24 * (Math.abs(u - 0.5) * 2) ** 3 + 0.03 * Math.sin(u * 17 + z)); } s.lineTo(w / 2, 0); this.add(g, new THREE.ShapeGeometry(s), mat, x, low + 0.02, z, { ry: -Math.PI / 2 }); });
  }
  /** A shape that glows in its own colour: all of them share one material (this.bulbMat). */
  lit(geo, c) {
    this.bulbMat = this.bulbMat || new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    const b = geo.index ? geo.toNonIndexed() : geo;
    b.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: b.attributes.position.count }, () => c).flat(), 3));
    return b;
  }
  strings(g, zone, colors = [[3.2, 2.1, 0.9]]) {
    // Every bulb is eight triangles and takes its colour from the mesh, so a whole string is one draw.
    const bulbs = colors.map((c) => this.lit(new THREE.OctahedronGeometry(0.026), c));
    this.alongWalls(zone, (x, z, ry, len) => { const top = zone === 'back' ? 3.15 : H - 0.4; const p = new THREE.Group(); p.position.set(x, 0, z); p.rotation.y = ry; g.add(p); const n = Math.max(2, Math.round(len / (this.lite ? 0.7 : 0.4))); const spans = Math.max(1, Math.round(len / 2.4)); for (let i = 0; i < n; i++) { const u = (i + 0.5) / n; this.add(p, bulbs[i % bulbs.length], this.bulbMat, (u - 0.5) * len, top - Math.sin(((u * spans) % 1) * Math.PI) * 0.22, 0.09); } this.add(p, this.lit(Box(len, 0.008, 0.008), [0.02, 0.012, 0.008]), this.bulbMat, 0, top + 0.01, 0.085); });
  }
  /** Copper pots over the bar, woven runners, paprika and garlic on a string. */
  tavern(g, zone) {
    const copper = M('#b8643a', 0.3, { metalness: 0.85 });
    const pot = (x, y, z, r, ry) => { const p = new THREE.Group(); p.position.set(x, y, z); p.rotation.y = ry; g.add(p); this.add(p, TurnedSmooth([[0, 0], [r, 0], [r * 1.05, 0.02], [r, r], [r * 0.95, r], [0, 0.02]], 24), copper, 0, 0, 0.05, { rx: Math.PI / 2 }); this.add(p, Box(0.02, 0.2, 0.012), this.dark, 0, r + 0.09, 0.05); };
    const braid = (x, y, z, ry, c) => { const p = new THREE.Group(); p.position.set(x, y, z); p.rotation.y = ry; g.add(p); const m = M(c, 0.5); for (let i = 0; i < 12; i++) { const b = this.add(p, Ball(0.035, 10, 8), m, (i % 2 ? 1 : -1) * 0.035, -i * 0.05, 0.05); b.scale.set(0.8, c === '#e9e0cc' ? 1 : 1.7, 0.8); b.rotation.z = (i % 2 ? 1 : -1) * 0.6; } };
    if (zone === 'main') {
      [-4.9, 4.9].forEach((x) => [0, 1, 2].forEach((i) => pot(x + (i - 1) * 0.36, 3.3, -ROOM.halfZ + 0.02, 0.12 + i * 0.025, 0)));
      [[3.45, '#a3241c'], [3.7, '#e9e0cc'], [-3.5, '#a3241c'], [-3.75, '#e9e0cc']].forEach(([x, c]) => braid(x, 2.9, ROOM.halfZ - 0.02, Math.PI, c));
      this.add(g, new THREE.PlaneGeometry(0.5, 0.78), new THREE.MeshStandardMaterial({ map: WOVEN(), roughness: 1 }), 0, 0.4835, ROOM.halfZ - 2.7, { rx: -Math.PI / 2, rz: 0 });
    }
    if (zone === 'back') [[-22.8, 0], [-27.6, 0]].forEach(([x]) => braid(x, 2.9, 2.17, 0, '#a3241c'));
    if (zone === 'liars') [-33.9, -31.4].forEach((x) => [0, 1].forEach((i) => pot(x + i * 0.4, 2.9, 24.98, 0.13 + i * 0.03, Math.PI)));
    if (zone === 'entrance' || zone === 'vip') { const at = zone === 'vip' ? [3.17, 2.45, 22.6, Math.PI / 2] : [-14.98, 2.45, 17.6, Math.PI / 2]; this.add(g, new THREE.PlaneGeometry(1.1, 1.6), new THREE.MeshStandardMaterial({ map: WOVEN(), roughness: 1 }), at[0], at[1], at[2], { ry: at[3] }).translateZ(0.02); this.add(g, Cyl(0.02, 0.02, 1.25, 10), this.brass, at[0] + 0.03, 3.27, at[2], { rx: Math.PI / 2 }); }
  }

  // ---------------- holidays ----------------
  holiday(g, zone) {
    if (this.seasonNow === 'halloween') {
      const orange = M('#d2691e', 0.55, { emissive: '#7a2c00', emissiveIntensity: 0.4 }), face = glow(3.4, 1.7, 0.3), stem = M('#4a5a24', 0.9);
      const pumpkin = (x, y, z, r, ry) => { const p = new THREE.Group(); p.position.set(x, y, z); p.rotation.y = ry; g.add(p); for (let k = 0; k < 8; k++) { const s = this.add(p, Ball(r * 0.62, 12, 10), orange, Math.cos((k * Math.PI) / 4) * r * 0.45, r * 0.72, Math.sin((k * Math.PI) / 4) * r * 0.45); s.scale.set(0.8, 1.15, 0.8); } this.add(p, Cyl(r * 0.07, r * 0.11, r * 0.4, 8), stem, 0, r * 1.5, 0, { rz: 0.2 }); [[-0.3, 0.95], [0.3, 0.95]].forEach(([x2, y2]) => this.add(p, new THREE.CircleGeometry(r * 0.17, 3), face, x2 * r, y2 * r, r * 0.98, { rz: Math.PI / 2 })); this.add(p, new THREE.RingGeometry(r * 0.28, r * 0.42, 14, 1, Math.PI * 1.1, Math.PI * 0.8), face, 0, r * 0.78, r * 0.99); };
      if (zone === 'main') { pumpkin(-0.3, 2.51, ROOM.halfZ - 0.65, 0.16, Math.PI); pumpkin(3.55, 1.11, -ROOM.halfZ + 1.95, 0.15, 0); }
      if (zone === 'entrance') { pumpkin(-12.5, 1.11, 23.8, 0.17, 0.9); pumpkin(-11.6, 0.53, 11.75, 0.15, 0.2); }
      if (zone === 'vip') pumpkin(12.9, 1.11, 23.55, 0.14, Math.PI);
      return;
    }
    // New Year: garlands, and a tree where the plant by the window was (it hides it).
    const mats = [[3.4, 0.5, 0.4], [0.5, 3, 0.8], [3.4, 2.4, 0.6], [0.6, 1.3, 3.6]];
    if (['main', 'hall', 'entrance'].includes(zone)) this.strings(g, zone, mats);
    if (zone !== 'main') return;
    const green = ['#1d4d2b', '#27623a'].map((c) => M(c, 0.85, { side: THREE.DoubleSide }));
    const needle = new THREE.PlaneGeometry(0.035, 0.17); needle.translate(0, 0.07, 0);
    const garland = (x0, x1, y, z, ry, sag) => { const n = Math.round(Math.abs(x1 - x0) / 0.022); for (let i = 0; i < n; i++) { const u = i / n; const yy = y - Math.sin(((u * Math.max(1, Math.round(Math.abs(x1 - x0) / 1.3))) % 1) * Math.PI) * sag; const m = this.add(g, needle, green[i % 2], x0 + (x1 - x0) * u, yy, z); m.rotation.set(i * 1.9, ry + i * 2.4, i * 0.7); if (i % 14 === 7) this.add(g, new THREE.IcosahedronGeometry(0.028, 1), i % 28 > 14 ? M('#b3202a', 0.2, { metalness: 0.4 }) : this.brass, x0 + (x1 - x0) * u, yy - 0.05, z + (ry ? -0.05 : 0.05)); } };
    garland(-1.75, 1.75, 2.46, ROOM.halfZ - 1.13, Math.PI, 0.16);
    garland(-3.9, 3.9, 1.02, -ROOM.halfZ + 2.33, 0, 0.12);
    const t = new THREE.Group(); t.position.set(ROOM.halfX - 0.72, 0, ROOM.halfZ - 0.72); g.add(t);
    this.add(t, Cyl(0.06, 0.08, 0.5, 10), this.dark, 0, 0.25, 0);
    for (let k = 0; k < 6; k++) { const y = 0.45 + k * 0.34, r = 0.66 - k * 0.1; this.add(t, new THREE.ConeGeometry(r, 0.6, 22, 1, true), M(k % 2 ? '#1d4d2b' : '#235a34', 0.9, { side: THREE.DoubleSide }), 0, y + 0.2, 0); for (let i = 0; i < 9 - k; i++) { const a = i * ((Math.PI * 2) / (9 - k)) + k; this.add(t, i % 3 ? new THREE.IcosahedronGeometry(0.035, 1) : this.lit(new THREE.OctahedronGeometry(0.035), mats[(i + k) % 4]), i % 3 ? M(['#b3202a', '#c9a14a', '#2a5a9a'][i % 3], 0.2, { metalness: 0.4 }) : this.bulbMat, Math.cos(a) * r * 0.97, y - 0.06, Math.sin(a) * r * 0.97); } }
    const star = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5 + Math.PI / 2, r = i % 2 ? 0.06 : 0.15; star[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
    [0, Math.PI].forEach((q) => this.add(t, this.lit(new THREE.ShapeGeometry(star), [3.6, 2.7, 0.9]), this.bulbMat, 0, 2.72, 0, { ry: -2.35 + q }));
    [[0.34, 0.5, 0.24, '#a3242c'], [-0.42, 0.3, 0.3, '#2a5a9a'], [0.1, 0.62, 0.18, '#c9a14a']].forEach(([x, z, s, c]) => { this.add(t, Box(s, s * 0.8, s), M(c, 0.5), -x, s * 0.4, -z); this.add(t, Box(s * 1.02, s * 0.82, 0.03), M('#f0ece0', 0.5), -x, s * 0.4, -z); });
  }
}

// ---------------- pictures ----------------
const sky = (c, W, HH, a, b) => { const g = c.createLinearGradient(0, 0, 0, HH); g.addColorStop(0, a); g.addColorStop(1, b); c.fillStyle = g; c.fillRect(0, 0, W, HH); };
const hills = (c, W, HH, y, h, color, k) => { c.fillStyle = color; c.beginPath(); c.moveTo(0, HH); for (let x = 0; x <= W; x += 8) c.lineTo(x, y - Math.abs(Math.sin(x * 0.006 + k) * h + Math.sin(x * 0.017 + k * 2) * h * 0.3)); c.lineTo(W, HH); c.fill(); };
const sign = (c, W, HH, text) => { c.fillStyle = 'rgba(0,0,0,.45)'; c.fillRect(0, HH - 54, W, 54); c.fillStyle = '#f3e3bd'; c.font = 'italic 30px Georgia, serif'; c.textAlign = 'center'; c.fillText(text, W / 2, HH - 18); };
/** The old town at night: roofs, a minaret and a clock tower, lit windows. */
function TOWN(c, W, HH) {
  sky(c, W, HH, '#0c1430', '#5a3a5e'); for (let i = 0; i < 120; i++) { c.fillStyle = `rgba(255,250,230,${TX.rand() * 0.8})`; c.fillRect(TX.rand() * W, TX.rand() * HH * 0.5, 2, 2); }
  c.fillStyle = '#f5ecc8'; c.beginPath(); c.arc(W * 0.78, 86, 34, 0, 7); c.fill(); hills(c, W, HH, 300, 90, '#1b1c38', 0.6);
  for (let r = 0; r < 3; r++) for (let i = 0; i < 9; i++) { const w = 70 + TX.rand() * 36, x = i * 90 - 30 + r * 31, y = 300 + r * 52 - TX.rand() * 24, h = HH - y; c.fillStyle = ['#3b2f45', '#33283a', '#251d2b'][r]; c.fillRect(x, y, w, h); c.fillStyle = ['#7a3a33', '#692f2c', '#522422'][r]; c.beginPath(); c.moveTo(x - 9, y); c.lineTo(x + w / 2, y - 34); c.lineTo(x + w + 9, y); c.fill(); for (let k = 0; k < 4; k++) if (TX.rand() > 0.35) { c.fillStyle = '#ffce6b'; c.fillRect(x + 12 + (k % 2) * 30, y + 14 + Math.floor(k / 2) * 32, 12, 17); } }
  c.fillStyle = '#c9bfae'; c.fillRect(226, 150, 17, 190); c.fillRect(219, 214, 31, 9); c.fillStyle = '#5b6a86'; c.beginPath(); c.moveTo(222, 150); c.lineTo(234.5, 96); c.lineTo(247, 150); c.fill();
  c.fillStyle = '#8a7a66'; c.fillRect(520, 176, 46, 170); c.fillStyle = '#5a2a28'; c.beginPath(); c.moveTo(512, 176); c.lineTo(543, 128); c.lineTo(574, 176); c.fill(); c.fillStyle = '#ffe9b0'; c.beginPath(); c.arc(543, 206, 15, 0, 7); c.fill(); c.strokeStyle = '#222'; c.lineWidth = 3; c.beginPath(); c.moveTo(543, 206); c.lineTo(543, 196); c.moveTo(543, 206); c.lineTo(551, 209); c.stroke();
  sign(c, W, HH, 'Mitrovica, after the last bus');
}
/** The miners' monument on its hill, at sunset: two pillars carrying a boat-shaped beam. */
function TREPCA(c, W, HH) {
  sky(c, W, HH, '#41395f', '#e88a4a'); const s = c.createRadialGradient(W * 0.3, 300, 10, W * 0.3, 300, 230); s.addColorStop(0, '#ffe3a0'); s.addColorStop(1, 'rgba(255,190,90,0)'); c.fillStyle = s; c.fillRect(0, 0, W, HH); hills(c, W, HH, 360, 90, '#5d4260', 2.2); hills(c, W, HH, 430, 120, '#2f2738', 0.2);
  c.fillStyle = '#1b1620'; c.beginPath(); c.moveTo(210, HH); c.quadraticCurveTo(384, 250, 560, HH); c.fill();
  c.fillStyle = '#2b2530'; c.fillRect(330, 150, 27, 200); c.fillRect(411, 150, 27, 200); c.beginPath(); c.moveTo(280, 110); c.lineTo(488, 110); c.lineTo(462, 162); c.lineTo(306, 162); c.fill(); c.fillStyle = '#4b3f4c'; c.fillRect(330, 150, 8, 200); c.fillRect(411, 150, 8, 200);
  c.fillStyle = 'rgba(40,30,45,.9)'; c.fillRect(640, 250, 16, 160); c.fillRect(672, 280, 14, 130); c.fillStyle = 'rgba(220,200,200,.25)'; [[650, 232, 20], [668, 206, 27], [694, 176, 36]].forEach(([x, y, r]) => { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); });
  sign(c, W, HH, 'Trepça, where granddad worked');
}
/** The bridge over the Ibar on a clear day. */
function RIVER(c, W, HH) {
  sky(c, W, HH, '#6fa8c9', '#f0dfba'); hills(c, W, HH, 260, 100, '#7d9a86', 1.1); hills(c, W, HH, 310, 60, '#54765c', 3);
  c.fillStyle = '#3f7488'; c.beginPath(); c.moveTo(300, 300); c.lineTo(430, 300); c.lineTo(W, HH); c.lineTo(0, HH); c.fill(); for (let i = 0; i < 70; i++) { const y = 306 + TX.rand() * 200; c.fillStyle = `rgba(230,245,250,${TX.rand() * 0.4})`; c.fillRect(W / 2 - (y - 290) * 1.5 + TX.rand() * (y - 290) * 3, y, 14 + TX.rand() * 34, 2); }
  c.strokeStyle = '#d9d3c5'; c.lineWidth = 11; c.beginPath(); c.moveTo(0, 318); c.lineTo(W, 318); c.stroke(); c.lineWidth = 7; [[190, 190], [390, 190]].forEach(([x, w]) => { c.beginPath(); c.moveTo(x, 314); c.quadraticCurveTo(x + w / 2, 190, x + w, 314); c.stroke(); c.lineWidth = 3; for (let k = 1; k < 9; k++) { const u = k / 9; c.beginPath(); c.moveTo(x + w * u, 314); c.lineTo(x + w * u, 314 - 4 * 62 * u * (1 - u)); c.stroke(); } c.lineWidth = 7; }); c.fillStyle = '#a89f90'; [190, 384, 580].forEach((x) => c.fillRect(x - 9, 318, 18, 62));
  for (let i = 0; i < 16; i++) { const x = i < 8 ? i * 26 - 6 : W - (i - 8) * 26, y = 420 + (i % 3) * 20; c.fillStyle = ['#3d6b3c', '#4b7d45', '#33592f'][i % 3]; c.beginPath(); c.arc(x, y, 30, 0, 7); c.fill(); }
  sign(c, W, HH, 'The Ibar, before the picnic');
}
/** A stiff family photo: n people in their Sunday best. */
function FAMILY(c, W, HH, tone, n) {
  c.fillStyle = '#d8c6a2'; c.fillRect(0, 0, W, HH); c.fillStyle = tone; c.globalAlpha = 0.35; c.fillRect(0, 0, W, HH); c.globalAlpha = 1;
  for (let i = 0; i < n + 1; i++) { const x = W / 2 + (i - n / 2) * 34, h = 62 + (i % 2) * 16; c.fillStyle = ['#3a2c22', '#54412f', '#2b211a'][i % 3]; c.beginPath(); c.ellipse(x, HH - 6, 20, h * 0.75, 0, Math.PI, 0); c.fill(); c.fillStyle = '#b9966c'; c.beginPath(); c.arc(x, HH - h * 0.75 - 14, 13, 0, 7); c.fill(); c.fillStyle = '#2b211a'; c.beginPath(); c.arc(x, HH - h * 0.75 - 19, 13, Math.PI, 0); c.fill(); c.fillRect(x - 8, HH - h * 0.75 - 8, 16, 4); }
}
const WOVEN = () => TX.canvasTex(256, 384, (c, W, HH) => { c.fillStyle = '#7a1620'; c.fillRect(0, 0, W, HH); for (let r = 0; r < 6; r++) { const y = r * 64; c.fillStyle = r % 2 ? '#1c1a1f' : '#9c2430'; c.fillRect(0, y, W, 64); for (let i = 0; i < 4; i++) { const x = 32 + i * 64; c.fillStyle = (i + r) % 2 ? '#e3b04b' : '#f0e6d2'; for (let k = -3; k <= 3; k++) { const w = (4 - Math.abs(k)) * 6; c.fillRect(x - w, y + 32 + k * 7 - 3, w * 2, 7); } } c.fillStyle = '#e3b04b'; c.fillRect(0, y, W, 4); } });
