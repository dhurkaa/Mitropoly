import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Avatar, createToken, EMOTES } from './avatar.js';
import { wear } from './modelBody.js';
import { createDrink } from './drinks.js';
import { createCigarette } from './smoking.js';

/** Spotlit turntable stage for the character editor. */
export class AvatarStage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 30);
    this.focusTarget = { pos: new THREE.Vector3(0, 1.1, 5.1), look: new THREE.Vector3(0, 0.98, 0) };
    this.look = this.focusTarget.look.clone();
    this.camera.position.copy(this.focusTarget.pos);

    this.scene.add(new THREE.HemisphereLight('#dfe8ff', '#2a2233', 0.9));
    const key = new THREE.SpotLight('#fff3e0', 60, 12, 0.5, 0.5, 1.5);
    key.position.set(2, 5, 3);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight('#7aa7ff', 1.4);
    rim.position.set(-3, 2, -3);
    this.scene.add(rim);

    const platform = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.9, 0.12, 48), new THREE.MeshStandardMaterial({ color: '#2b2f45', roughness: 0.4, metalness: 0.3 }));
    platform.position.y = -0.06;
    platform.receiveShadow = true;
    this.scene.add(platform);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.015, 8, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.1, 0.3) }));
    ring.rotation.x = Math.PI / 2;
    this.scene.add(ring);

    this.avatar = new Avatar(undefined, { showName: true });
    this.avatar.tag.visible = false;
    this.camera.layers.enable(2); // name tags live there
    this.avatar.group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.scene.add(this.avatar.group);
    this.token = null;
    this.spin = 0.35;
    this.drag = null;
    this.nextEmote = 3;
    canvas.addEventListener('pointerdown', (e) => { this.drag = e.clientX; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => { if (this.drag !== null) { this.spin += (e.clientX - this.drag) * 0.012; this.drag = e.clientX; } });
    canvas.addEventListener('pointerup', () => { this.drag = null; });
    this.clock = new THREE.Clock();
    this.running = true;
    const loop = () => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, this.clock.getDelta());
      this.resize();
      if (this.drag === null) this.spin += dt * 0.25;
      this.avatar.group.rotation.y = this.spin;
      this.nextEmote -= dt;
      if (this.nextEmote <= 0 && !this.avatar.action) {
        const names = Object.keys(EMOTES);
        this.avatar.play(names[Math.floor(Math.random() * names.length)]);
        this.nextEmote = 6 + Math.random() * 4;
      }
      this.perform(dt);
      this.avatar.update(dt);
      this.placeProps();
      if (this.token) this.token.rotation.y += dt;
      this.camera.position.lerp(this.focusTarget.pos, Math.min(1, dt * 5));
      this.look.lerp(this.focusTarget.look, Math.min(1, dt * 5));
      this.camera.lookAt(this.look);
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    if (this.canvas.width !== Math.floor(w * this.renderer.getPixelRatio())) {
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
  }

  set(cfg, image) {
    this.avatar.setConfig(cfg);
    this.avatar.group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.avatar.setImage(image);
    if (this.token) this.scene.remove(this.token);
    this.token = createToken(cfg.token, '#ffc107');
    this.token.scale.setScalar(2.4);
    this.token.position.set(0.62, 0, 0.35);
    this.scene.add(this.token);
  }

  focus(part) {
    const h = this.avatar.cfg.height || 1;
    if (part === 'face') this.focusTarget = { pos: new THREE.Vector3(0, 1.62 * h, 1.7), look: new THREE.Vector3(0, 1.5 * h, 0) };
    else if (part === 'token') this.focusTarget = { pos: new THREE.Vector3(0.9, 0.6, 2.4), look: new THREE.Vector3(0.5, 0.3, 0) };
    else this.focusTarget = { pos: new THREE.Vector3(0, 1.1, 5.1), look: new THREE.Vector3(0, 0.98, 0) };
  }

  play(name) { this.avatar.play(name); this.nextEmote = 8; }

  // ---------- characters made from a picture ----------
  /** Put a generated character on the turntable (null: the caricature). Resolves when it's there. */
  wear(info) {
    if (info && !this.scene.environment) {
      // Painted metal and leather need something to reflect; the caricature doesn't.
      const gen = new THREE.PMREMGenerator(this.renderer);
      this.studio = gen.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environmentIntensity = 0.45;
      gen.dispose();
    }
    this.scene.environment = info ? this.studio : null;
    if (!info) { this.avatar.tag.visible = false; if (this.show) this.act(null); }
    return wear(this.avatar, info ? { id: info.id, v: info.v, height: info.height, tag: info.tag } : null, { renderer: this.renderer, lite: this.lite });
  }

  showTag(name) {
    this.avatar.setName(name);
    this.avatar.tag.visible = true;
    clearTimeout(this.tagTimer);
    this.tagTimer = setTimeout(() => { this.avatar.tag.visible = false; }, 2500);
  }

  /** 'walk' | 'sit' | 'drink' | 'smoke' | an emote: a few seconds of it, to see how it moves. */
  act(name) {
    const av = this.avatar;
    const had = this.show;
    this.show = null;
    Object.assign(av, { speed: 0, seated: false, holding: false, smoking: false });
    if (this.prop) { this.scene.remove(this.prop.group); if (this.prop.dispose) this.prop.dispose(); this.prop = null; }
    if (this.stool) this.stool.visible = false;
    if (!name || (had && had.name === name && name === 'sit')) return;
    this.nextEmote = 9;
    if (!['walk', 'sit', 'drink', 'smoke'].includes(name)) { av.play(name); return; }
    this.show = { name, left: { walk: 4, sit: 7, drink: 4.2, smoke: 5 }[name], begun: false };
    if (name === 'walk') av.speed = 1.9;
    if (name === 'sit') {
      if (!this.stool) {
        const top = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.07, 32), new THREE.MeshStandardMaterial({ color: '#7a1d1d', roughness: 0.6 }));
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.16, 0.48, 20), new THREE.MeshStandardMaterial({ color: '#c9a14a', roughness: 0.3, metalness: 0.8 }));
        top.position.y = 0.515; leg.position.y = 0.24;
        this.stool = new THREE.Group();
        this.stool.add(top, leg);
        this.avatar.group.add(this.stool);
      }
      this.stool.visible = true;
      av.seated = true;
    }
    if (name === 'drink') { av.holding = true; this.prop = createDrink('beer'); this.scene.add(this.prop.group); }
    if (name === 'smoke') { av.smoking = true; this.prop = createCigarette(); this.prop.setGlow(0.4); this.scene.add(this.prop.group); }
  }

  perform(dt) {
    const s = this.show;
    if (!s) return;
    const total = { walk: 4, sit: 7, drink: 4.2, smoke: 5 }[s.name];
    s.left -= dt;
    if (!s.begun && s.left < total - 1) { s.begun = true; if (s.name === 'drink') this.avatar.play('sip', 1.6); if (s.name === 'smoke') this.avatar.play('puff', 1.9); }
    if (s.left <= 0) this.act(null);
  }

  /** The glass and the cigarette go where the hands and the lips are. */
  placeProps() {
    if (!this.prop) return;
    const av = this.avatar, g = this.prop.group;
    av.group.updateMatrixWorld(true);
    if (this.show.name === 'drink') {
      const st = av.drinkState();
      g.position.copy(av.handWorld('R')).y -= this.prop.height * 0.42;
      g.rotation.set(st.tilt * 1.4, av.group.rotation.y, 0, 'YXZ');
    } else {
      const st = av.cigState();
      const fwd = new THREE.Vector3(-Math.sin(av.group.rotation.y), 0, -Math.cos(av.group.rotation.y));
      g.position.copy(av.handWorld('L')).addScaledVector(fwd, 0.02).lerp(av.mouthWorld().addScaledVector(fwd, 0.005), st.mouth);
      g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), fwd.clone().add(new THREE.Vector3(0, 0.3 - st.mouth * 0.6, 0)).normalize());
    }
  }

  /** A small picture of the character for "My characters" (data URL), or null. */
  async snapshot(info) {
    const body = await this.wear(info);
    if (!body || !this.running) return null;
    // Standing still, not in the middle of a dance.
    this.act(null);
    this.avatar.action = null;
    this.nextEmote = 9;
    await new Promise((r) => setTimeout(r, 500));
    const until = performance.now() + 4000;
    while (this.running && this.avatar.model === body && body.fade < 1 && performance.now() < until) await new Promise((r) => requestAnimationFrame(r));
    if (!this.running || this.avatar.model !== body) return null;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return null;
    const cam = new THREE.PerspectiveCamera(30, w / h, 0.1, 30);
    const yaw = this.avatar.group.rotation.y + Math.PI + 0.35;
    cam.position.set(Math.sin(yaw) * 3.8, 1.1, Math.cos(yaw) * 3.8);
    cam.lookAt(0, 0.92, 0);
    const token = this.token && this.token.visible;
    if (this.token) this.token.visible = false;
    this.renderer.render(this.scene, cam);
    const c = document.createElement('canvas');
    c.width = 192; c.height = 256;
    const k = Math.max(192 / w, 256 / h);
    c.getContext('2d').drawImage(this.canvas, (192 - w * k) / 2, (256 - h * k) / 2, w * k, h * k);
    if (this.token) this.token.visible = token;
    const data = c.toDataURL('image/webp', 0.85);
    return /^data:image\/(webp|png)/.test(data) ? data : null;
  }

  stop() { this.running = false; this.avatar.dispose(); this.renderer.dispose(); }
}
