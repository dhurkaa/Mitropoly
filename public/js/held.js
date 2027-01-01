import * as THREE from 'three';

const DIST = 0.46;
/**
 * What you hold up to your own eyes while you peek (Space, or a finger on a phone): your fan of
 * cards at the Liar's Table, your folder at the Spy table, your role at Werewolf. Two hands hold
 * it. Only you see it; the others see your character looking down.
 */
export class Held {
  constructor(camera, hands) {
    this.group = new THREE.Group();
    this.group.visible = false;
    camera.add(this.group);
    this.cards = [];
    this.k = 0;
    this.open = false;
    this.hands = hands;
    hands.forEach((h, i) => { h.visible = true; h.scale.set(i ? 1.25 : -1.25, 1.25, 1.25); h.traverse((o) => { o.renderOrder = 60; o.castShadow = false; if (o.material) { o.material = o.material.clone(); o.material.depthTest = true; } }); this.group.add(h); });
  }

  /** list: [{ key, w, h, draw(g, W, H) }], left to right. */
  set(list) {
    const key = list.map((c) => c.key).join('|');
    if (key === this.key) return;
    this.key = key;
    this.cards.forEach((c) => { c.mesh.removeFromParent(); c.mesh.geometry.dispose(); c.mesh.material.map.dispose(); c.mesh.material.dispose(); });
    const n = list.length;
    this.cards = list.map((c, i) => {
      const cv = document.createElement('canvas');
      cv.width = Math.round(c.w * 2600); cv.height = Math.round(c.h * 2600);
      c.draw(cv.getContext('2d'), cv.width, cv.height);
      const map = new THREE.CanvasTexture(cv);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(c.w, c.h), new THREE.MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
      mesh.renderOrder = 52 + i;
      this.group.add(mesh);
      return { mesh, a: (i - (n - 1) / 2) * 0.17, x: (i - (n - 1) / 2) * c.w * 0.62, h: c.h };
    });
    this.width = n ? (n - 1) * list[0].w * 0.62 + list[0].w : 0;
  }

  update(dt, portrait) {
    const want = this.open && this.cards.length ? 1 : 0;
    this.k += (want - this.k) * Math.min(1, dt * 11);
    this.group.visible = this.k > 0.01;
    if (!this.group.visible) return;
    const y = -0.045 - (1 - this.k) * 0.36;
    this.group.scale.setScalar(portrait ? 0.62 : 1);
    this.cards.forEach((c) => { c.mesh.position.set(c.x * this.k, y - Math.abs(c.a) * 0.055, -DIST); c.mesh.rotation.z = -c.a * 0.75 * this.k; });
    this.hands.forEach((h, i) => {
      const s = i ? 1 : -1;
      h.position.set(s * (this.width / 2 + 0.004), y - 0.055, -DIST + 0.012);
      h.rotation.set(-0.35, s * 0.5, s * 0.55);
    });
  }
}
