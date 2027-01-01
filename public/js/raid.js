import NAMES from '/shared/names.js';
import * as THREE from 'three';
import SPOTS from '/shared/roomSpots.js';
import { Avatar } from './avatar.js';
import { liteAvatar } from './lite.js';
import { Ball } from './geo.js';
import { zoneAt } from './venueLayout.js';
import { access } from './a11y.js';
import { announce } from './voiceLines.js';
import { isMobile } from './device.js';
import * as sfx from './sfx.js';
import * as TX from './textures.js';

/**
 * Police raids (server/raid.js decides, this shows it): the siren, the HIDE prompt, the officers who
 * come in with flashlights, the mugshots, the Wall of Jail, the cell and the evidence locker.
 */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DOOR = { x: -9, y: 1.2, z: 24.2 };
const OUT = { x: -9, z: 26 };
const SWIPE = [['ArrowLeft', '⬅️', -1, 0], ['ArrowRight', '➡️', 1, 0], ['ArrowUp', '⬆️', 0, -1], ['ArrowDown', '⬇️', 0, 1]];
const COPS = [
  { skin: '#e8b08f', hair: '#3a2a1c', build: 'chubby', height: 1.08, mustache: 'walrus', nose: 'round', noseSize: 1.3 },
  { skin: '#c98f6b', hair: '#191512', build: 'skinny', height: 1.16, mustache: 'handlebar', nose: 'hook', noseSize: 1.2 },
  { skin: '#f0c3a2', hair: '#a5522a', build: 'normal', height: 0.96, mustache: 'walrus', nose: 'potato', noseSize: 1.5 },
];
const date = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
/** What somebody wears while their Maka is locked away. */
export const inStripes = (p) => (p.cuffed ? { ...p.avatar, prisoner: true } : p.avatar);

// ---------------- mugshots ----------------
/** A picture of a character, front or side, on nothing: drawn by the game's own renderer, off screen. */
function portrait(world, cfg, image, side, W, H) {
  const r = world.renderer;
  const S = world.mugStage || (world.mugStage = (() => {
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight('#ffffff', '#6b6f80', 2.2));
    const k = new THREE.DirectionalLight('#ffffff', 2.4); k.position.set(0.6, 2.4, 3); scene.add(k);
    return { scene, cam: new THREE.PerspectiveCamera(24, 1, 0.1, 12) };
  })());
  const av = new Avatar(cfg, { showName: false });
  if (image) av.setImage(image);
  const h = cfg.height || 1;
  av.group.rotation.y = side ? Math.PI / 2 : Math.PI;
  for (let i = 0; i < 12; i++) av.update(0.1);
  S.scene.add(av.group);
  S.cam.aspect = W / H; S.cam.updateProjectionMatrix();
  S.cam.position.set(0, 1.5 * h, 2.9); S.cam.lookAt(0, 1.38 * h, 0);
  const rt = new THREE.WebGLRenderTarget(W, H, { samples: 4 });
  const old = r.getRenderTarget(); const clear = r.getClearAlpha(); const color = r.getClearColor(new THREE.Color());
  const shadows = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
  r.setRenderTarget(rt); r.setClearColor(0, 0); r.clear(); r.render(S.scene, S.cam);
  const px = new Uint8Array(W * H * 4);
  r.readRenderTargetPixels(rt, 0, 0, W, H, px);
  r.setRenderTarget(old); r.setClearColor(color, clear); r.shadowMap.autoUpdate = shadows;
  rt.dispose(); S.scene.remove(av.group); av.dispose();
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); const d = g.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = ((H - 1 - y) * W + x) * 4, b = (y * W + x) * 4;
    for (let k = 0; k < 3; k++) d.data[b + k] = 255 * (px[a + k] / 255) ** (1 / 2.2); // the target holds linear light
    d.data[b + 3] = px[a + 3];
  }
  g.putImageData(d, 0, 0);
  return c;
}

/** The whole card: both views in front of the height chart, with the placard. */
function mugshot(world, m, image) {
  const c = document.createElement('canvas'); c.width = 640; c.height = 420;
  const g = c.getContext('2d');
  g.fillStyle = '#c9ccd2'; g.fillRect(0, 0, 640, 420);
  g.font = '700 15px "Segoe UI", sans-serif';
  for (let i = 0; i < 9; i++) { const y = 26 + i * 38; g.fillStyle = i % 2 ? '#8d93a0' : '#5d6472'; g.fillRect(0, y, 640, 2); g.fillText(`${200 - i * 10} cm`, 292, y - 4); }
  g.drawImage(portrait(world, { ...m.avatar, prisoner: true }, image, false, 300, 330), 0, 16);
  g.drawImage(portrait(world, { ...m.avatar, prisoner: true }, image, true, 300, 330), 335, 16);
  g.fillStyle = '#14161c'; g.fillRect(70, 318, 500, 92); g.strokeStyle = '#f2efe4'; g.lineWidth = 3; g.strokeRect(77, 325, 486, 78);
  g.fillStyle = '#f2efe4'; g.textAlign = 'center'; g.font = '700 17px "Courier New", monospace'; g.fillText(`${NAMES.police}  ·  ${date(m.at)}`, 320, 346);
  let size = 27; do { g.font = `700 ${size}px "Courier New", monospace`; size -= 2; } while (g.measureText(m.name.toUpperCase()).width > 460);
  g.fillText(m.name.toUpperCase(), 320, 373);
  g.font = '700 16px "Courier New", monospace'; g.fillText(`CHARGE: ${m.charge.toUpperCase()}`, 320, 395);
  return c;
}

// ---------------- in the room ----------------
/** Bright at the torch, nothing at the far end. */
const fading = () => TX.canvasTex(8, 128, (g, W, H) => { const r = g.createLinearGradient(0, 0, 0, H); r.addColorStop(0, '#fff'); r.addColorStop(0.5, '#3a3a3a'); r.addColorStop(1, '#000'); g.fillStyle = r; g.fillRect(0, 0, W, H); });
class Cop {
  constructor(world, look) {
    this.world = world;
    this.av = new Avatar({ ...look, top: '#1c2a4a', pants: '#141c30', shoes: '#0b0b0d', hatColor: '#16213b', hat: 'cap', beard: 'none', brows: 'angry', eyes: 'normal', ears: 'big', glasses: 'none' }, { name: 'Officer', showName: false });
    if (world.lite) liteAvatar(this.av);
    const g = this.group = this.av.group;
    g.visible = false; g.userData.dynamic = true;
    const beam = new THREE.Mesh(Cop.beam || (Cop.beam = new THREE.CylinderGeometry(0.03, 0.62, 3, 24, 1, true).rotateX(Math.PI / 2).translate(0, 0, -1.5)), Cop.light || (Cop.light = new THREE.MeshBasicMaterial({ map: fading(), color: '#dfeaff', transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })));
    beam.position.set(0.2, 1.05, -0.3); beam.rotation.x = -0.12; g.add(beam);
    this.beam = beam;
    world.scene.add(g);
    this.path = [];
  }
  /** Be there in `ms`, running if it is far. */
  go(x, z, ms, then) {
    const p = this.group.position;
    this.path = (this.world.pathBetween(p.x, p.z, x, z) || [{ x, z }]).slice();
    let len = 0; let at = p;
    this.path.forEach((q) => { len += Math.hypot(q.x - at.x, q.z - at.z); at = q; });
    this.speed = THREE.MathUtils.clamp(len / (ms / 1000), 1.5, 9);
    this.then = then || null;
  }
  update(dt, t) {
    const g = this.group; const p = g.position; const next = this.path[0];
    let v = 0;
    if (next) {
      const dx = next.x - p.x, dz = next.z - p.z, d = Math.hypot(dx, dz), s = Math.min(d, this.speed * dt);
      if (d < 0.12 || s >= d) this.path.shift();
      if (d > 1e-4) { p.x += (dx / d) * s; p.z += (dz / d) * s; const yaw = Math.atan2(-dx, -dz); g.rotation.y += Math.atan2(Math.sin(yaw - g.rotation.y), Math.cos(yaw - g.rotation.y)) * Math.min(1, dt * 9); }
      v = this.speed;
      if (!this.path.length && this.then) { const f = this.then; this.then = null; f(); }
    } else if (this.face) { const yaw = Math.atan2(-(this.face.x - p.x), -(this.face.z - p.z)); g.rotation.y += Math.atan2(Math.sin(yaw - g.rotation.y), Math.cos(yaw - g.rotation.y)) * Math.min(1, dt * 8); }
    this.av.speed += (v - this.av.speed) * Math.min(1, dt * 8);
    this.av.lookYaw = next ? Math.sin(t * 2.1 + this.av.time) * 0.6 : 0;
    this.beam.rotation.y = this.av.lookYaw * 0.8;
    this.av.update(dt);
  }
}

export class RaidShow {
  constructor(world) {
    this.world = world;
    this.cops = [];
    this.on = false;
    this.balls = new Map();
    this.mugs = new Map();
    this.wall = [];
    this.board();
  }

  addTo(byArea) { (byArea.entrance = byArea.entrance || []).push(this.boardMesh); }

  // ---- the corkboard ----
  board() {
    const k = this.world.lite ? 1 : 2;
    const c = this.canvas = document.createElement('canvas'); c.width = 800 * k; c.height = 424 * k;
    this.g = c.getContext('2d'); this.g.scale(k, k);
    this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = k * 2;
    const m = this.boardMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.7), new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.95 }));
    m.position.set(-3.18, 1.98, 19.25); m.rotation.y = -Math.PI / 2; m.userData.dynamic = true;
    this.world.scene.add(m);
    this.draw();
  }
  setWall(wall) { this.wall = wall; this.draw(); }
  imageOf(id) { const e = this.world.players.get(id); return e ? e.avatar.image : null; }
  draw() {
    const g = this.g;
    g.fillStyle = '#a87c4c'; g.fillRect(0, 0, 800, 424);
    for (let i = 0; i < 2600; i++) { g.fillStyle = i % 2 ? 'rgba(70,40,16,.22)' : 'rgba(230,190,140,.2)'; g.fillRect((i * 97.3) % 800, (i * 53.7) % 424, 3, 2); }
    g.fillStyle = '#f4ead0'; g.fillRect(170, 10, 460, 46); g.fillStyle = '#8c1420'; g.textAlign = 'center'; g.font = '800 26px Georgia, serif'; g.fillText('MOST WANTED · CAUGHT HERE', 400, 42);
    if (!this.wall.length) { g.fillStyle = '#4a2f16'; g.font = 'italic 22px Georgia, serif'; g.fillText('Nobody yet. Suspicious.', 400, 240); }
    this.wall.forEach((m, i) => {
      const x = 12 + (i % 10) * 78, y = 68 + Math.floor(i / 10) * 117;
      g.save(); g.translate(x + 37, y + 54); g.rotate(((i * 37) % 9 - 4) * 0.012);
      g.fillStyle = '#f6f3ea'; g.fillRect(-36, -54, 72, 108);
      const pic = this.mugs.get(`${m.id}:${m.at}`);
      g.fillStyle = '#b9bdc6'; g.fillRect(-32, -50, 64, 70); if (pic) g.drawImage(pic, -32, -50, 64, 70);
      g.fillStyle = '#14161c'; g.font = '700 10px "Segoe UI", sans-serif'; g.fillText(m.name.slice(0, 12), 0, 32); g.font = '8px "Segoe UI", sans-serif'; g.fillText(date(m.at), 0, 42); g.fillStyle = '#8c1420'; g.fillText(m.charge.slice(0, 17), 0, 51);
      g.fillStyle = '#d02c3c'; g.beginPath(); g.arc(0, -52, 4, 0, 7); g.fill();
      g.restore();
    });
    this.tex.needsUpdate = true;
  }
  /** Draws the missing faces one at a time, while you are near enough to see them. */
  develop(now) {
    if (now < (this.nextMug || 0) || !this.world.venue.visible.has('entrance')) return;
    const m = this.wall.find((x) => !this.mugs.has(`${x.id}:${x.at}`));
    this.nextMug = now + 250;
    if (!m) return;
    this.mugs.set(`${m.id}:${m.at}`, portrait(this.world, { ...m.avatar, prisoner: true }, this.imageOf(m.id), false, 128, 140));
    if (this.mugs.size > 60) this.mugs.delete(this.mugs.keys().next().value);
    this.draw();
  }

  // ---- the raid ----
  hide() {
    this.on = true; this.caught = [];
    if (!this.cops.length) this.cops = COPS.map((c) => new Cop(this.world, c)); // built while the siren comes closer
    const b = this.world.bartender; b.play('wave'); b.talk(1.5);
    sfx.say('Cops! Cops!', { getPos: () => b.headWorld(new THREE.Vector3()), pitch: 130, gain: 1.4 });
  }
  /** Somebody hid: cards under the table, hands behind the back, whistling. */
  hid(id) { const e = this.world.players.get(id); if (e) { e.avatar.play('innocent', 7); if (id !== this.world.localId) sfx.play('whistle', { at: e.avatar.group.position, ref: 1.2 }); } }

  real({ bust, ms, caught }) {
    const w = this.world;
    this.caught = caught;
    sfx.play('thunk', { at: DOOR, ref: 4 });
    const spot = (id) => {
      const e = w.players.get(id); if (!e) return null;
      const p = e.avatar.group.position; const r = e.avatar.group.rotation.y;
      for (let k = 0; k < 12; k++) { const a = r + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.5; const q = { x: p.x + Math.sin(a) * 0.95, z: p.z + Math.cos(a) * 0.95 }; if (w.canStand(q.x, q.z)) return { ...q, face: p }; }
      return { x: p.x, z: p.z, face: p };
    };
    const beat = [{ x: -3, z: -5 }, { x: 4, z: 4 }, { x: -19, z: 17 }];
    this.cops.forEach((c, i) => {
      const s = (caught[i] && spot(caught[i].id)) || beat[i];
      c.group.position.set(DOOR.x + (i - 1) * 0.5, 0, DOOR.z - i * 0.2); c.group.rotation.y = 0; c.group.visible = true; c.face = s.face || null;

      c.go(s.x, s.z, bust - 500, () => { if (!caught[i]) c.av.play('point', 2); });
    });
    this.timers = [
      setTimeout(() => this.bust(), bust),
      setTimeout(() => this.cops.forEach((c) => { c.face = null; c.go(DOOR.x, DOOR.z, Math.max(2500, ms - bust - 2200), () => c.go(OUT.x, OUT.z, 800, () => { c.group.visible = false; })); }), bust + 2200),
      setTimeout(() => this.cops.forEach((c) => { c.group.visible = false; c.path = []; }), ms + 9000),
    ];
  }
  bust() {
    this.caught.forEach(({ id }, i) => {
      const e = this.world.players.get(id); if (!e) return;
      e.avatar.play('cuffed', 5.5);
      if (this.cops[i]) { this.cops[i].av.play('point', 1.4); this.cops[i].av.talk(1.6); }
      sfx.play('cuffs', { at: e.avatar.group.position, ref: 1.8 });
    });
  }
  end() { this.on = false; }

  /** The one who did it, in the cell, or out in front of it. */
  place(id, jailed) {
    const w = this.world; const at = jailed ? SPOTS.CELL : { x: -7.4, z: 22 };
    if (id === w.localId) { w.stopRoute(); Object.assign(w.me, { x: at.x + (jailed ? (Math.random() - 0.5) * 0.9 : 0), z: at.z, y: 0, speed: 0, yaw: Math.PI / 2, pitch: 0 }); }
    const e = w.players.get(id);
    if (e && !e.table) { e.avatar.group.position.set(at.x, 0, at.z); Object.assign(e.target, { x: at.x, z: at.z, y: 0 }); }
  }

  /** A ball and chain for everybody in stripes. */
  chains(dt) {
    this.world.players.forEach((e, id) => {
      const on = Boolean(e.cuffed) && !e.table;
      let b = this.balls.get(id);
      if (!on) { if (b) { this.world.scene.remove(b.g); b.links.dispose(); this.balls.delete(id); } return; }
      const p = e.avatar.group.position;
      if (!b) {
        const iron = RaidShow.iron || (RaidShow.iron = new THREE.MeshStandardMaterial({ color: '#23252b', roughness: 0.35, metalness: 0.7 }));
        const g = new THREE.Group(); g.userData.dynamic = true;
        const ball = new THREE.Mesh(RaidShow.ball || (RaidShow.ball = Ball(0.12, 24, 18)), iron); ball.castShadow = true;
        const links = new THREE.InstancedMesh(RaidShow.link || (RaidShow.link = new THREE.TorusGeometry(0.02, 0.006, 6, 10)), iron, 9); links.frustumCulled = false;
        g.add(ball, links); this.world.scene.add(g);
        b = { g, ball, links, x: p.x + 0.4, z: p.z + 0.3, went: 0 }; this.balls.set(id, b);
      }
      const foot = e.avatar.footWorld('R', new THREE.Vector3());
      const dx = b.x - p.x, dz = b.z - p.z, d = Math.hypot(dx, dz);
      if (d > 3) { b.x = p.x + 0.4; b.z = p.z; } else if (d > 0.62) { const k = 0.62 / d; const ox = b.x, oz = b.z; b.x = p.x + dx * k; b.z = p.z + dz * k; b.went += Math.hypot(b.x - ox, b.z - oz); b.ball.rotation.x -= dt * 4; }
      if (b.went > 0.9) { b.went = 0; sfx.play('chain', { at: p, ref: 1 }); }
      b.ball.position.set(b.x, 0.12, b.z);
      const o = this.o || (this.o = new THREE.Object3D());
      for (let i = 0; i < 9; i++) { const k = (i + 0.5) / 9; o.position.set(foot.x + (b.x - foot.x) * k, Math.max(0.02, foot.y + (0.14 - foot.y) * k - Math.sin(k * Math.PI) * 0.09), foot.z + (b.z - foot.z) * k); o.rotation.set(i % 2 ? Math.PI / 2 : 0, Math.atan2(b.x - foot.x, b.z - foot.z) + Math.PI / 2, 0); o.updateMatrix(); b.links.setMatrixAt(i, o.matrix); }
      b.links.instanceMatrix.needsUpdate = true;
      b.g.visible = e.avatar.group.visible || id === this.world.localId;
    });
    this.balls.forEach((b, id) => { if (!this.world.players.has(id)) { this.world.scene.remove(b.g); b.links.dispose(); this.balls.delete(id); } });
  }

  nearLocker() { const { me } = this.world; return Math.hypot(me.x - SPOTS.LOCKER.x, me.z - SPOTS.LOCKER.z) < 1.9; }

  update(now, dt) {
    this.cops.forEach((c) => { if (!c.group.visible) return; c.update(dt, now / 1000); });
    this.chains(dt);
    this.develop(now);
  }
}

// ---------------- on the screen ----------------
export class RaidHud {
  constructor(app, { toast, openFloat, closeFloat }) {
    Object.assign(this, { app, toast, openFloat, closeFloat });
    this.el = document.createElement('div'); this.el.id = 'raid'; document.body.append(this.el);
    window.addEventListener('keydown', (e) => this.onKey(e), true); // before the tables hear it
  }
  get show() { return this.app.world.raid; }

  message(m) {
    const me = this.app.session.clientId;
    const name = (id) => esc(this.app.hud.nameOf(id));
    const B = this.app.progress;
    switch (m.t) {
      case 'wall': if (this.app.world) this.show.setWall(m.wall); else this.later = m.wall; break;
      case 'hide': this.app.photo.close(); this.show.hide(); this.lights(true); this.siren(true); this.prompt(m); announce('Cops!'); break;
      case 'hid': this.show.hid(m.id); if (m.id === me) this.safe(); break;
      case 'false': this.close(); this.lights(false); this.siren(false); B.banner('😮‍💨 False alarm!', 'They drove past. Everything as it was.', 3000); sfx.play('sigh'); break;
      case 'real': {
        this.close(); this.siren(false);
        this.show.real(m);
        this.paused();
        B.banner('🚔 POLICE!', 'Nobody moves', 2600);
        setTimeout(() => {
          this.lights(false);
          if (!m.caught.length) { B.banner('👮 “Nothing to see here.”', 'They found nobody', 3000); return; }
          B.banner('🚨 BUSTED!', m.caught.map((c) => `${name(c.id)}: ${esc(c.charge)}`).join(' · '), 3600);
          announce('And they are taken away!');
          setTimeout(() => this.photos(m.caught), 1300);
        }, m.bust);
        break;
      }
      case 'end': this.close(); this.lights(false); this.siren(false); this.show.end(); this.toast('▶️ The games go on.'); break;
      case 'free': this.show.place(m.id, false); if (m.id === me) sfx.play('cuffs'); break;
      default: break;
    }
  }
  /** What was going on when you came in, and who sits in the cell. */
  room(players) {
    if (this.later) { this.show.setWall(this.later); this.later = null; }
    const was = this.jailed || new Set(); this.jailed = new Set();
    players.forEach((p) => { if (p.jail > 0) { this.jailed.add(p.id); if (!was.has(p.id)) this.show.place(p.id, true); } });
    const mine = players.find((p) => p.id === this.app.session.clientId);
    if (mine && mine.jail > 0 && !this.cellEnds) { this.cellEnds = performance.now() + mine.jail; this.cell(); }
    if (mine && !mine.jail) this.cellEnds = 0;
  }
  cell() {
    clearInterval(this.cellTimer);
    const d = document.createElement('div'); d.className = 'rd-cell'; this.el.append(d);
    this.cellTimer = setInterval(() => {
      const s = Math.ceil((this.cellEnds - performance.now()) / 1000);
      if (!this.cellEnds || s <= 0) { clearInterval(this.cellTimer); d.remove(); return; }
      d.innerHTML = `⛓️ In the cell: <b>${s} s</b><span>A friend can pay your bail at the evidence locker by the entrance</span>`;
    }, 250);
  }

  // ---- hiding ----
  prompt({ ms, key }) {
    this.close();
    this.key = key; this.step = 0; this.until = performance.now() + ms; this.wait = 0;
    this.dir = SWIPE[key.charCodeAt(0) % 4];
    const d = this.box = document.createElement('div'); d.className = 'rd-hide'; d.setAttribute('role', 'alertdialog');
    d.innerHTML = `<h2>🚨 COPS! HIDE!</h2><button class="rd-go"></button><div class="rd-time"><i style="animation-duration:${ms}ms"></i></div><p>⏸️ Every timer is paused · the restroom is safe too</p>`;
    this.go = d.querySelector('.rd-go');
    this.go.onclick = () => this.press(this.step ? this.key : 'H');
    let from = null;
    d.addEventListener('pointerdown', (e) => { from = { x: e.clientX, y: e.clientY }; });
    d.addEventListener('pointerup', (e) => { if (!from || !this.step || !isMobile()) return; const dx = e.clientX - from.x, dy = e.clientY - from.y; from = null; if (Math.hypot(dx, dy) < 30) return; const hit = Math.abs(dx) > Math.abs(dy) ? Math.sign(dx) === this.dir[2] && this.dir[2] !== 0 : Math.sign(dy) === this.dir[3] && this.dir[3] !== 0; this.press(hit ? this.key : '?'); });
    this.el.append(d); this.label();
    this.boxTimer = setTimeout(() => { if (this.box && this.step < 2) { this.box.classList.add('late'); this.go.textContent = 'Too late… look innocent'; this.step = 3; } }, ms + 300);
  }
  label() { this.go.innerHTML = this.step === 0 ? (isMobile() ? '🫣 HIDE!' : 'Press <kbd>H</kbd>') : isMobile() ? `Swipe ${this.dir[1]}` : `Now press <kbd>${esc(this.key)}</kbd>`; }
  onKey(e) {
    if (!this.box || this.step > 1 || e.repeat || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    const k = /^Key([A-Z])$/.exec(e.code); if (!k) return;
    // Running for the restroom stays possible.
    if (['W', 'A', 'S', 'D'].includes(k[1])) return;
    e.preventDefault(); e.stopImmediatePropagation();
    this.press(k[1]);
  }
  press(k) {
    if (performance.now() < this.wait || this.step > 1) return;
    if (this.step === 0) { if (k === 'H') { this.step = 1; this.label(); sfx.play('click'); } return; }
    if (k === this.key) { this.step = 2; this.app.socket.emit('hide', { key: k }, (r) => { if (!r.ok && this.box) { this.step = 3; this.go.textContent = r.error; } }); return; }
    this.wait = performance.now() + 700; this.box.classList.remove('wrong'); void this.box.offsetWidth; this.box.classList.add('wrong'); sfx.play('tsk');
  }
  safe() { if (this.box) { this.box.classList.add('ok'); this.go.textContent = '😇 Hidden. Act natural.'; sfx.play('whistle'); } }
  close() { clearTimeout(this.boxTimer); if (this.box) this.box.remove(); this.box = null; this.el.querySelectorAll('.rd-note').forEach((x) => x.remove()); }
  paused() { const d = document.createElement('div'); d.className = 'rd-note'; d.textContent = '⏸️ All timers are paused'; this.el.append(d); }

  lights(on) { const old = this.el.querySelector('.rd-lights'); if (old) old.remove(); if (on) { const d = document.createElement('div'); d.className = `rd-lights${access.calm ? ' calm' : ''}`; this.el.prepend(d); } }
  siren(on) { clearInterval(this.sirenTimer); if (!on) return; let g = 0.25; const play = () => { sfx.play('siren', { gain: g }); g = Math.min(1, g + 0.3); }; play(); this.sirenTimer = setInterval(play, 1700); }

  // ---- mugshots ----
  photos(caught) {
    caught.slice(0, 3).forEach((c, i) => setTimeout(() => {
      const p = this.app.room && this.app.room.players.find((x) => x.id === c.id);
      if (!p) return;
      const mine = c.id === this.app.session.clientId;
      const shot = mugshot(this.app.world, { ...c, name: p.name, avatar: p.avatar, at: Date.now() }, this.show.imageOf(c.id));
      sfx.play('shutter');
      const d = document.createElement('div'); d.className = `rd-mug${mine ? ' mine' : ''}`; d.append(shot);
      if (mine) {
        const b = document.createElement('button'); b.className = 'btn small'; b.textContent = '💾 Save the picture';
        b.onclick = () => { const a = document.createElement('a'); a.href = shot.toDataURL('image/png'); a.download = `mugshot-${p.name.replace(/[^\w-]+/g, '_')}.png`; a.click(); };
        d.append(b);
      }
      this.el.append(d);
      setTimeout(() => d.remove(), mine ? 8000 : 3300);
    }, i * 1500));
  }

  // ---- bail ----
  openLocker() {
    const list = this.app.room.players.filter((p) => p.cuffed);
    const me = this.app.session.clientId;
    const f = this.openFloat('locker', `<div class="fp-head"><h3>🔒 Evidence locker</h3><button class="x" data-close title="Close (Esc)" aria-label="Close">✕</button></div>${list.length ? '<p class="muted">Bail is a tenth of what is in there. The Maka is released at once, and so is your friend.</p>' : '<p>Empty. Everybody has been good.</p>'}<div class="rd-list">${list.map((p) => `<div><b>${esc(p.name)}</b>${p.id === me ? '<span class="muted">That is you: a friend has to pay</span>' : `<button class="btn small" data-bail="${esc(p.id)}">Pay the bail</button>`}</div>`).join('')}</div>`);
    f.el.querySelectorAll('[data-bail]').forEach((b) => { b.onclick = () => this.app.socket.emit('bail', { id: b.dataset.bail }, (r) => { if (r.ok) { this.toast(`🔓 Bail paid: ${r.price} Maka`, 'good'); this.closeFloat(); } else this.toast(`⚠️ ${esc(r.error)}`, 'err'); }); });
  }
}
export const lockerZone = () => zoneAt(SPOTS.LOCKER.x, SPOTS.LOCKER.z);
