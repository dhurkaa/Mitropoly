import * as THREE from 'three';
import { mix, groupMark, fit, houseIcon } from './boardArt.js';
import { DISPLAY } from './brand.js';

const CARD_W = 0.105;
const CARD_H = 0.15;
const DIST = 0.5;     // in front of the camera
const RADIUS = 0.55;  // the fan is a slice of a circle below the view
const texCache = new Map();

/** The card of a property: a coloured spine with the mark of its group, the name, the rent now, buildings, a stamp when mortgaged. */
function deedTexture(c) {
  const key = JSON.stringify(c);
  if (texCache.has(key)) return texCache.get(key);
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 366;
  const g = cv.getContext('2d');
  const color = c.color || '#5b6577';
  g.beginPath(); g.roundRect(0, 0, 256, 366, 26); g.clip();
  g.fillStyle = mix(color, '#fff8e8', 0.8); g.fillRect(0, 0, 256, 366);
  g.fillStyle = color; g.fillRect(0, 0, 52, 366);
  g.save(); g.translate(26, 34); groupMark(g, c.group, 15); g.restore();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  // Reading up the spine: which set it belongs to.
  g.save(); g.translate(27, 214); g.rotate(-Math.PI / 2); g.fillStyle = 'rgba(255,255,255,.9)'; fit(g, c.kind, 0, 0, 260, 21, 600); g.restore();
  const X = 154;
  g.fillStyle = '#2a2233';
  const lines = [];
  let line = '';
  g.font = `700 27px ${DISPLAY}`;
  c.name.split(' ').forEach((w) => { const n = line ? `${line} ${w}` : w; if (g.measureText(n).width > 180 && line) { lines.push(line); line = w; } else line = n; });
  if (line) lines.push(line);
  const shown = lines.slice(0, 3);
  shown.forEach((l, i) => fit(g, l, X, 62 + (i - (shown.length - 1) / 2) * 29, 186, 27));
  g.fillStyle = '#fffdf6'; g.beginPath(); g.roundRect(68, 118, 172, 78, 16); g.fill();
  g.fillStyle = 'rgba(42,34,51,.65)'; g.font = '500 17px Inter, "Segoe UI", sans-serif'; g.fillText('Rent now', X, 138);
  g.fillStyle = '#2a2233'; fit(g, c.rent, X, 170, 156, 30);
  for (let k = 0; k < (c.houses === 5 ? 1 : c.houses); k++) houseIcon(g, c.houses === 5 ? X : X + (k - (c.houses - 1) / 2) * 38, 228, c.houses === 5);
  g.fillStyle = 'rgba(42,34,51,.75)'; g.font = '500 16px Inter, "Segoe UI", sans-serif';
  c.lines.forEach((l, i) => g.fillText(l, X, 278 + i * 23));
  if (c.mortgaged) {
    g.save();
    g.translate(128, 200);
    g.rotate(-0.45);
    g.strokeStyle = 'rgba(200,30,30,0.85)'; g.lineWidth = 5;
    g.strokeRect(-110, -26, 220, 52);
    g.fillStyle = 'rgba(200,30,30,0.85)';
    g.font = '800 30px Inter, "Segoe UI", sans-serif';
    g.fillText('MORTGAGED', 0, 2);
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
 * Your property cards, fanned out in front of you (P at the Mitro Tycoon table).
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
