import * as THREE from 'three';
import { Avatar, EMOTES } from './avatar.js';
import { createToken } from './pieces.js';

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

    this.avatar = new Avatar(undefined, { showName: false });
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
      this.avatar.update(dt);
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

  stop() { this.running = false; this.renderer.dispose(); }
}
