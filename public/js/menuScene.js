import * as THREE from 'three';
import { Avatar, EMOTES } from './avatar.js';
import { createToken } from './pieces.js';
import { Ball, Box, Cyl, Rounded, TurnedSmooth } from './geo.js';
import * as TX from './textures.js';
import { Cat } from './clubLife.js';
import { isMobile, isPhone } from './device.js';

const M = (color, roughness = 0.7, o = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...o });
const V = (x, y, z) => new THREE.Vector3(x, y, z);
/** What the camera frames: where it stands, what it looks at, how many metres fit in the stage's height. */
const SHOTS = {
  body: { pos: V(0, 1.12, 5.2), look: V(0, 0.98, 0), span: 2.5 },
  face: { pos: V(0.25, 1.62, 2.7), look: V(0, 1.5, 0), span: 1.0 },
  token: { pos: V(1.0, 0.75, 2.7), look: V(0.45, 0.35, 0), span: 1.35 },
};

/**
 * The start screen: a corner of the club built for the menu (a few lights, no shadows, no effects), with
 * your character in front of it. Draws into the canvas and puts the character in the middle of `.stage-wrap`,
 * so the panels never cover them. Same functions as preview.js's AvatarStage.
 */
export class MenuScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.wrap = canvas.closest('.stage-wrap');
    this.lite = isMobile();
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.lite, powerPreference: 'low-power' });
    r.setPixelRatio(Math.min(window.devicePixelRatio, this.lite ? 1.5 : 1.6));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.15;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0a0709');
    this.scene.fog = new THREE.Fog('#0a0709', 7, 17);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 40);
    this.shot = SHOTS.body;
    this.pos = this.shot.pos.clone(); this.look = this.shot.look.clone(); this.span = this.shot.span;
    this.camera.position.copy(this.pos);

    // Light on the person first; the room stays behind them.
    this.scene.add(new THREE.HemisphereLight('#ffe9d2', '#1d1218', 0.75));
    const key = new THREE.SpotLight('#fff0d8', 75, 12, 0.42, 0.7, 1.6); key.position.set(1.6, 4.6, 3.4); key.target.position.set(0, 0.9, 0); this.scene.add(key, key.target);
    const rim = new THREE.DirectionalLight('#8fb0ff', 1.1); rim.position.set(-3, 2.4, -3); this.scene.add(rim);

    this.anim = [];
    this.avatar = new Avatar(undefined, { showName: false });
    this.scene.add(this.avatar.group);
    this.build();

    this.spin = 0.2; this.drag = null; this.nextEmote = 4; this.token = null;
    const down = (e) => { this.drag = e.clientX; canvas.setPointerCapture(e.pointerId); };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', (e) => { if (this.drag !== null) { this.spin += (e.clientX - this.drag) * 0.012; this.drag = e.clientX; this.turned = performance.now(); } });
    ['pointerup', 'pointercancel'].forEach((ev) => canvas.addEventListener(ev, () => { this.drag = null; }));

    this.clock = new THREE.Clock();
    this.t = 0;
    this.running = true;
    this.every = isPhone() ? 2 : 1; // phones: every other picture
    let n = 0;
    const loop = () => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      n += 1;
      if (document.hidden || n % this.every) return;
      this.frame(Math.min(0.06, this.clock.getDelta()));
    };
    loop();
  }

  build() {
    const S = this.scene;
    const put = (geo, m, x, y, z, o = {}) => { const k = new THREE.Mesh(geo, m); k.position.set(x, y, z); if (o.ry) k.rotation.y = o.ry; if (o.rx) k.rotation.x = o.rx; (o.in || S).add(k); return k; };
    const boards = TX.woodFloor(); boards.wrapS = boards.wrapT = THREE.RepeatWrapping; boards.repeat.set(7, 5);
    put(new THREE.PlaneGeometry(26, 20), M('#ffffff', 0.45, { map: boards }), 0, 0, -2, { rx: -Math.PI / 2 });
    const wall = M('#1f3327', 0.95); const dark = M('#2b150b', 0.55); const brass = M('#c99a3c', 0.3, { metalness: 0.9 });
    put(new THREE.PlaneGeometry(26, 6), wall, 0, 3, -6.4);
    put(Box(26, 1.15, 0.1), dark, 0, 0.57, -6.35); put(Box(26, 0.07, 0.16), brass, 0, 1.18, -6.33);
    // The bar, its shelves and bottles.
    put(Rounded(7.4, 1.05, 0.7, 3, 0.03), dark, 1.6, 0.52, -4.1); put(Rounded(7.7, 0.07, 0.86, 3, 0.03), M('#4a2210', 0.25), 1.6, 1.09, -4.1);
    for (let i = 0; i < 6; i++) put(Rounded(0.95, 0.7, 0.03, 2, 0.01), M('#3a1c0e', 0.5), -1.45 + i * 1.22, 0.55, -3.74);
    put(Cyl(0.02, 0.02, 7.4, 10), brass, 1.6, 0.18, -3.62).rotation.z = Math.PI / 2;
    const glowBoard = put(new THREE.PlaneGeometry(6.6, 1.9), new THREE.MeshBasicMaterial({ map: TX.canvasTex(256, 64, (g, W, H) => { const k = g.createLinearGradient(0, H, 0, 0); k.addColorStop(0, '#b8642a'); k.addColorStop(1, '#3a1710'); g.fillStyle = k; g.fillRect(0, 0, W, H); }), color: '#8a7a70' }), 1.6, 2.2, -6.28); void glowBoard;
    [1.45, 2.05, 2.65].forEach((y) => put(Box(6.6, 0.05, 0.34), dark, 1.6, y, -6.1));
    const bottle = TurnedSmooth([[0.001, 0], [0.045, 0.005], [0.047, 0.16], [0.02, 0.23], [0.016, 0.31], [0.001, 0.315]], 14, 24);
    const N = this.lite ? 42 : 66;
    const row = new THREE.InstancedMesh(bottle, M('#ffffff', 0.15, { metalness: 0.1 }), N);
    const m4 = new THREE.Matrix4(); const C = ['#2f6b3a', '#7a2b1c', '#c98b2b', '#d7e4e8', '#3b5fa3', '#8a1f3a', '#e0b15a'];
    for (let i = 0; i < N; i++) { const s = i % 3; m4.makeScale(1, 0.85 + ((i * 37) % 10) / 26, 1).setPosition(1.6 - 3.1 + ((i - s) / N) * 6.25 + 0.05, 1.475 + s * 0.6, -6.08); row.setMatrixAt(i, m4); row.setColorAt(i, new THREE.Color(C[(i * 5) % 7])); }
    S.add(row);
    for (let i = 0; i < 4; i++) { const x = -0.9 + i * 1.5; put(Cyl(0.2, 0.19, 0.08, 24), M('#8f1420', 0.5), x, 0.74, -3.2); put(Cyl(0.025, 0.025, 0.7, 10), brass, x, 0.36, -3.2); put(Cyl(0.18, 0.2, 0.03, 20), brass, x, 0.015, -3.2); }

    // The glow of a neon sign out of view: flickers on when the page opens, like the name in the corner.
    const pink = new THREE.PointLight('#ff4f96', 0, 9, 1.6); pink.position.set(1.6, 3.2, -5.2); S.add(pink);
    const back = new THREE.PointLight('#ffb25a', 14, 7, 1.7); back.position.set(1.6, 2.5, -4.9); S.add(back);
    this.anim.push((t) => { const on = t < 0.5 ? 0.06 : t < 1.7 ? (Math.sin(t * 61) * Math.sin(t * 23) > 0.1 ? 1 : 0.12) : Math.sin(t * 0.7) > 0.995 ? 0.5 : 1; pink.intensity = on * 16; });

    // A lamp over a pool table, with one ball that won't lie still.
    const pool = new THREE.Group(); pool.position.set(-3.9, 0, -3.1); pool.rotation.y = 0.5; S.add(pool);
    put(Rounded(2.5, 0.16, 1.35, 3, 0.04), dark, 0, 0.8, 0, { in: pool }); put(Box(2.2, 0.02, 1.05), M('#14693f', 0.95), 0, 0.885, 0, { in: pool });
    [[-1, -0.5], [1, -0.5], [-1, 0.5], [1, 0.5]].forEach(([x, z]) => put(Cyl(0.07, 0.05, 0.75, 14), dark, x, 0.37, z, { in: pool }));
    ['#d9a520', '#b0162c', '#1c4fa0', '#2b2b30', '#6a1b9a'].forEach((c, i) => put(Ball(0.034, 18, 14), M(c, 0.12), 0.5 + (i % 3) * 0.075, 0.93, (i - 2) * 0.11, { in: pool }));
    const ball = put(Ball(0.034, 18, 14), M('#f6f1e2', 0.12), -0.6, 0.93, 0, { in: pool });
    this.anim.push((t) => { const u = (t * 0.11) % 2; const k = u < 1 ? u : 2 - u; ball.position.x = -0.95 + k * 1.15; ball.position.z = Math.sin(k * 5.1) * 0.36; ball.rotation.z = -k * 30; });
    const lamp = (x, z, c) => {
      put(new THREE.ConeGeometry(0.34, 0.26, 28, 1, true), M(c, 0.4, { side: THREE.DoubleSide, emissive: c, emissiveIntensity: 0.25 }), x, 2.62, z); put(Ball(0.06, 12, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.7, 1.35, 0.85), toneMapped: false }), x, 2.55, z); put(Cyl(0.006, 0.006, 1.6, 6), dark, x, 3.5, z);
      const beam = put(new THREE.CylinderGeometry(0.3, 1.15, 1.7, 30, 1, true), new THREE.MeshBasicMaterial({ color: '#ffcf85', transparent: true, opacity: 0.045, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }), x, 1.72, z); void beam;
    };
    lamp(-3.9, -3.1, '#1d6a43');
    const poolLight = new THREE.SpotLight('#ffd79a', 22, 6, 0.75, 0.7, 1.6); poolLight.position.set(-3.9, 2.6, -3.1); poolLight.target.position.set(-3.9, 0, -3.1); S.add(poolLight, poolLight.target);

    // The dartboard with a dart in it, and the fire's glow from the side.
    const dart = new THREE.Group(); dart.position.set(5.6, 1.85, -4.6); dart.rotation.y = -0.75; S.add(dart);
    put(Cyl(0.3, 0.3, 0.05, 40), M('#ffffff', 0.8, { map: TX.canvasTex(256, 256, (g) => { for (let i = 0; i < 20; i++) { [[126, i % 2 ? '#123d22' : '#8a1620'], [116, i % 2 ? '#1a1a1a' : '#e5d9b8'], [76, i % 2 ? '#123d22' : '#8a1620'], [68, i % 2 ? '#1a1a1a' : '#e5d9b8']].forEach(([r, c]) => { g.fillStyle = c; g.beginPath(); g.moveTo(128, 128); g.arc(128, 128, r, (i * Math.PI) / 10, ((i + 1) * Math.PI) / 10); g.fill(); }); } g.fillStyle = '#123d22'; g.beginPath(); g.arc(128, 128, 12, 0, 7); g.fill(); g.fillStyle = '#b0162c'; g.beginPath(); g.arc(128, 128, 6, 0, 7); g.fill(); }) }), 0, 0, 0, { rx: Math.PI / 2, in: dart });
    put(Cyl(0.008, 0.005, 0.15, 8), brass, 0.02, 0.03, 0.1, { rx: Math.PI / 2, in: dart });
    const fire = new THREE.PointLight('#ff7a30', 16, 9, 1.7); fire.position.set(-6.4, 0.7, 0.6); S.add(fire);
    this.anim.push((t) => { fire.intensity = 15 + Math.sin(t * 11) * 2.4 + Math.sin(t * 27) * 1.6; });

    // The cat on the end of the bar, asleep or washing.
    this.cat = new Cat(S);
    this.cat.go({ x: 3.5, y: 1.125, z: -4.0, ry: 2.5, pose: 'sit' }, null, true);
    this.cat.nap = 14;

    // Smoke in the lamplight.
    const puff = TX.canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 2, 32, 32, 32); r.addColorStop(0, 'rgba(255,235,210,.5)'); r.addColorStop(1, 'rgba(255,235,210,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
    for (let i = 0; i < (this.lite ? 5 : 11); i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, transparent: true, opacity: 0.05, depthWrite: false }));
      const x = -4.6 + i * 0.95, z = -2.2 - (i % 3) * 0.9; S.add(s);
      this.anim.push((t) => { const u = (t * 0.03 + i * 0.37) % 1; s.position.set(x + Math.sin(t * 0.13 + i) * 0.5, 0.9 + u * 2.2, z); s.scale.setScalar(1.1 + u * 1.9); s.material.opacity = 0.075 * Math.sin(u * Math.PI); });
    }

    // What the character stands on.
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 0.825, 72), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.1, 0.4), toneMapped: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.012; S.add(ring);
    const shade = new THREE.Mesh(new THREE.CircleGeometry(0.55, 32), new THREE.MeshBasicMaterial({ map: TX.canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 4, 32, 32, 32); r.addColorStop(0, 'rgba(0,0,0,.75)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }), transparent: true, depthWrite: false })); shade.rotation.x = -Math.PI / 2; shade.position.y = 0.008; S.add(shade);
  }

  frame(dt) {
    this.t += dt;
    const t = this.t;
    this.fit();
    this.anim.forEach((f) => f(t));
    this.cat.nap -= dt;
    if (this.cat.nap < 0) { this.cat.to.pose = this.cat.to.pose === 'sit' ? 'sleep' : 'sit'; this.cat.nap = 12 + Math.random() * 14; }
    this.cat.update(dt, performance.now(), this);
    const av = this.avatar;
    if (this.drag === null && performance.now() - (this.turned || 0) > 4000) this.spin += Math.atan2(Math.sin(0.25 + Math.sin(t * 0.25) * 0.35 - this.spin), Math.cos(0.25 + Math.sin(t * 0.25) * 0.35 - this.spin)) * Math.min(1, dt * 1.5);
    av.group.rotation.y = Math.PI + this.spin + (this.back || 0);
    this.nextEmote -= dt;
    if (this.nextEmote <= 0 && !av.action) { const names = Object.keys(EMOTES); av.play(names[Math.floor(Math.random() * names.length)]); this.nextEmote = 7 + Math.random() * 6; }
    av.lookYaw = Math.sin(t * 0.4) * 0.25;
    av.update(dt);
    if (this.token) this.token.rotation.y += dt;
    const k = Math.min(1, dt * 4.5);
    const h = av.cfg.height || 1;
    const calm = document.documentElement.classList.contains('calm') ? 0 : 1;
    const want = this.shot.pos.clone(); const look = this.shot.look.clone();
    if (this.shot === SHOTS.face) { want.y *= h; look.y *= h; }
    want.x += Math.sin(t * 0.16) * 0.3 * calm * (this.shot === SHOTS.body ? 1 : 0.15); want.y += Math.sin(t * 0.23) * 0.07 * calm;
    this.pos.lerp(want, k); this.look.lerp(look, k); this.span += (this.shot.span - this.span) * k;
    this.camera.position.copy(this.pos); this.camera.lookAt(this.look);
    this.renderer.render(this.scene, this.camera);
  }
  near() { return false; } // (the cat asks: nobody is close enough to hear her)

  /** The whole canvas shows the club, and the middle of the stage shows the character. */
  fit() {
    const c = this.canvas.getBoundingClientRect();
    const s = this.wrap.getBoundingClientRect();
    if (!c.width || !c.height || !s.height) return;
    const key = `${c.width}|${c.height}|${s.left}|${s.top}|${s.width}|${s.height}`;
    if (key !== this.key) {
      this.key = key;
      this.renderer.setSize(c.width, c.height, false);
      this.camera.aspect = c.width / c.height;
      this.camera.setViewOffset(c.width, c.height, c.left + c.width / 2 - (s.left + s.width / 2), c.top + c.height / 2 - (s.top + s.height / 2), c.width, c.height);
      this.part = Math.min(s.height, s.width * 1.45) / c.height;
    }
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(this.span / this.part / 2 / this.pos.distanceTo(this.look)));
    this.camera.updateProjectionMatrix();
  }

  set(cfg, image) {
    this.avatar.setConfig(cfg);
    this.avatar.setImage(image);
    if (this.token) this.scene.remove(this.token);
    this.token = createToken(cfg.token, '#ffc107');
    this.token.scale.setScalar(2.4);
    this.token.position.set(0.62, 0, 0.35);
    this.token.visible = this.shot === SHOTS.token;
    this.scene.add(this.token);
  }
  focus(part) { this.shot = SHOTS[part] || SHOTS.body; if (this.token) this.token.visible = part === 'token'; }
  play(name) { this.avatar.play(name); this.nextEmote = 9; }
  stop() {
    this.running = false;
    this.scene.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
    this.renderer.dispose();
    this.renderer.forceContextLoss(); // phones allow only a few at a time
  }
}
