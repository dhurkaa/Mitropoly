import * as THREE from 'three';

const CARD_W = 0.105;
const CARD_H = 0.15;
const DIST = 0.5;     // in front of the camera
const RADIUS = 0.55;  // the fan is a slice of a circle below the view
const texCache = new Map();

/** Title-deed card face: colour band with the name, rent now, buildings, MORTGAGED stamp. */
function deedTexture(c) {
  const key = JSON.stringify(c);
  if (texCache.has(key)) return texCache.get(key);
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 366;
  const g = cv.getContext('2d');
  g.fillStyle = '#fdfcf7';
  g.beginPath(); g.roundRect(0, 0, 256, 366, 18); g.fill();
  g.strokeStyle = '#1a1a1a'; g.lineWidth = 3;
  g.beginPath(); g.roundRect(10, 10, 236, 346, 12); g.stroke();
  g.fillStyle = c.color || '#555';
  g.fillRect(18, 18, 220, 92);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.font = '600 15px Inter, "Segoe UI", sans-serif';
  g.fillText(c.kind, 128, 40);
  g.font = '700 26px Fredoka, "Segoe UI", sans-serif';
  const words = c.name.split(' ');
  const lines = [];
  let line = '';
  words.forEach((w) => { const n = line ? `${line} ${w}` : w; if (g.measureText(n).width > 205 && line) { lines.push(line); line = w; } else line = n; });
  if (line) lines.push(line);
  lines.slice(0, 2).forEach((l, i) => g.fillText(l, 128, (lines.length > 1 ? 66 : 78) + i * 28));
  g.fillStyle = '#1a1a1a';
  g.font = '500 19px Inter, "Segoe UI", sans-serif';
  g.fillText('Rent now', 128, 150);
  g.font = '700 30px Fredoka, "Segoe UI", sans-serif';
  g.fillText(c.rent, 128, 186);
  g.font = '28px "Segoe UI Emoji", sans-serif';
  g.fillText(c.houses === 5 ? '🏨' : '🏠'.repeat(c.houses) || ' ', 128, 236);
  g.font = '500 16px Inter, "Segoe UI", sans-serif';
  g.fillStyle = '#555';
  c.lines.forEach((l, i) => g.fillText(l, 128, 280 + i * 22));
  if (c.mortgaged) {
    g.save();
    g.translate(128, 200);
    g.rotate(-0.45);
    g.strokeStyle = 'rgba(200,30,30,0.85)'; g.lineWidth = 5;
    g.strokeRect(-110, -26, 220, 52);
    g.fillStyle = 'rgba(200,30,30,0.85)';
    g.font = '800 30px Inter, "Segoe UI", sans-serif';
    g.fillText('MORTGAGED', 0, 11);
    g.restore();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (texCache.size > 80) { const first = texCache.keys().next().value; texCache.get(first).dispose(); texCache.delete(first); }
  texCache.set(key, t);
  return t;
}

/**
 * Your property cards, fanned out in front of you (P at the Monopoly table).
 * They're children of the camera, drawn over everything. Click one to pick it; the HUD shows what
 * you can do with it (build, sell, mortgage).
 */
export class PropertyFan {
  constructor(camera) {
    this.camera = camera;
    this.group = new THREE.Group();
    this.group.visible = false;
    camera.add(this.group);
    this.cards = [];   // { mesh, space, a, lift, want }
    this.open = false;
    this.k = 0;        // 0 = folded away, 1 = fanned out
    this.hover = -1;
    this.selected = -1;
    this.geo = new THREE.PlaneGeometry(CARD_W, CARD_H);
    this.raycaster = new THREE.Raycaster();
  }

  /** cards: [{ space, name, color, kind, rent, houses, mortgaged, lines }] (sorted). */
  show(cards) {
    this.open = true;
    this.group.visible = true;
    const keep = new Map(this.cards.map((c) => [c.space, c]));
    const next = cards.map((c) => {
      let e = keep.get(c.space);
      if (!e) {
        const mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
        mesh.renderOrder = 50;
        this.group.add(mesh);
        e = { mesh, space: c.space, lift: 0 };
      }
      keep.delete(c.space);
      e.mesh.material.map = deedTexture(c);
      e.mesh.material.needsUpdate = true;
      e.mesh.userData.space = c.space;
      return e;
    });
    keep.forEach((e) => { this.group.remove(e.mesh); e.mesh.material.dispose(); });
    this.cards = next;
    const n = next.length;
    const step = Math.min(0.13, 1.25 / Math.max(1, n));
    next.forEach((e, i) => { e.a = (i - (n - 1) / 2) * step; });
    if (!next.some((e) => e.space === this.selected)) this.selected = -1;
  }

  hide() {
    this.open = false;
    this.selected = -1;
    this.hover = -1;
  }

  /** Space index of the card under the pointer (NDC), or -1. */
  pick(ndc) {
    if (!this.open || this.k < 0.6) return -1;
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObjects(this.cards.map((c) => c.mesh), false)[0];
    return hit ? hit.object.userData.space : -1;
  }

  update(dt, ndc) {
    this.k += ((this.open ? 1 : 0) - this.k) * Math.min(1, dt * 10);
    if (!this.open && this.k < 0.01) { this.group.visible = false; return; }
    this.hover = this.open && ndc ? this.pick(ndc) : -1;
    const pivot = new THREE.Vector3(0, -0.12 - RADIUS - (1 - this.k) * 0.25, -DIST);
    this.cards.forEach((e, i) => {
      const want = e.space === this.selected ? 0.045 : e.space === this.hover ? 0.025 : 0;
      e.lift += (want - e.lift) * Math.min(1, dt * 14);
      const a = e.a * this.k;
      const r = RADIUS + e.lift;
      e.mesh.position.set(pivot.x + Math.sin(a) * r, pivot.y + Math.cos(a) * r, pivot.z + i * 0.0004);
      e.mesh.rotation.set(0, 0, -a);
      const s = e.space === this.selected ? 1.18 : e.space === this.hover ? 1.08 : 1;
      e.mesh.scale.setScalar(s);
      e.mesh.renderOrder = 50 + i + (e.space === this.selected || e.space === this.hover ? 100 : 0);
      e.mesh.material.opacity = Math.min(1, this.k * 1.4);
    });
  }

  /** Screen position (px) just above the selected card, for the action strip. */
  anchorFor(space) {
    const e = this.cards.find((c) => c.space === space);
    if (!e) return null;
    const v = e.mesh.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, CARD_H * 0.7, 0).applyQuaternion(this.camera.quaternion));
    v.project(this.camera);
    return { x: (v.x + 1) / 2 * window.innerWidth, y: (1 - v.y) / 2 * window.innerHeight };
  }
}
