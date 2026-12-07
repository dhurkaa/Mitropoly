import * as THREE from 'three';
import { wantedPoster, moviePoster, fightPoster, titlePoster } from './posters.js';

/**
 * The game room around the table: panelled walls, parquet, rug, fireplace,
 * posters, furniture and the small animated bits (fire, clock, dust in the lamp light).
 */
export const ROOM_HALF = 8.5;
export const ROOM_H = 3.8;

function canvasTexture(w, h, draw, repeatX, repeatY = repeatX) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeatX) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeatX, repeatY); }
  t.anisotropy = 8;
  return t;
}

const std = (color, roughness = 0.8, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });

function box(w, h, d, material, x = 0, y = 0, z = 0, { cast = true, receive = true } = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}

// ---------------- textures ----------------
function parquetTexture() {
  return canvasTexture(1024, 1024, (g, w, h) => {
    const pw = 64, ph = 256;
    for (let row = -2; row < 10; row++) {
      for (let col = -2; col < 18; col++) {
        const x = col * pw;
        const y = row * ph / 2 + (col % 2) * ph / 4;
        const s = 105 + Math.floor(Math.random() * 40);
        g.save();
        g.translate(x, y);
        g.rotate(col % 2 ? Math.PI / 4 : -Math.PI / 4);
        g.fillStyle = `rgb(${s}, ${Math.floor(s * 0.62)}, ${Math.floor(s * 0.36)})`;
        g.fillRect(0, 0, pw * 1.2, ph * 0.45);
        for (let k = 0; k < 10; k++) {
          g.fillStyle = `rgba(50,25,8,${Math.random() * 0.15})`;
          g.fillRect(0, Math.random() * ph * 0.45, pw * 1.2, 1 + Math.random() * 2);
        }
        g.strokeStyle = 'rgba(20,10,4,.55)';
        g.lineWidth = 2;
        g.strokeRect(0, 0, pw * 1.2, ph * 0.45);
        g.restore();
      }
    }
    const v = g.createRadialGradient(w / 2, h / 2, 50, w / 2, h / 2, 760);
    v.addColorStop(0, 'rgba(255,220,170,.06)'); v.addColorStop(1, 'rgba(0,0,0,.1)');
    g.fillStyle = v; g.fillRect(0, 0, w, h);
  }, 5);
}

function wallpaperTexture() {
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#23443a'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 32) { g.fillStyle = x % 64 ? 'rgba(255,255,255,.025)' : 'rgba(0,0,0,.05)'; g.fillRect(x, 0, 16, h); }
    // Damask motif
    const motif = (cx, cy) => {
      g.save(); g.translate(cx, cy);
      g.fillStyle = 'rgba(214,176,96,.22)';
      g.beginPath(); g.ellipse(0, 0, 14, 30, 0, 0, Math.PI * 2); g.fill();
      [-1, 1].forEach((s) => { g.beginPath(); g.ellipse(s * 20, -6, 8, 18, s * 0.6, 0, Math.PI * 2); g.fill(); });
      g.beginPath(); g.arc(0, -38, 6, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(0, 38, 6, 0, Math.PI * 2); g.fill();
      g.restore();
    };
    motif(64, 64); motif(192, 192); motif(192, 64 - 128 + 256); motif(64, 192);
    for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  }, 10, 2);
}

function woodTexture(base = '#4a2c1a', repeat = 1) {
  return canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 140; i++) {
      g.strokeStyle = `rgba(${20 + Math.random() * 60},${10 + Math.random() * 25},5,${0.15 + Math.random() * 0.25})`;
      g.lineWidth = 1 + Math.random() * 2.5;
      const y = Math.random() * h;
      g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w / 3, y + 12 * Math.random(), (2 * w) / 3, y - 12 * Math.random(), w, y + 4); g.stroke();
    }
  }, repeat);
}

function rugTexture() {
  return canvasTexture(1024, 1024, (g, w, h) => {
    g.fillStyle = '#6e1414'; g.fillRect(0, 0, w, h);
    const bands = [[0, '#2b1a3a'], [30, '#d4a24c'], [42, '#1d2f55'], [96, '#d4a24c'], [104, '#7a1717']];
    bands.forEach(([o, c]) => { g.fillStyle = c; g.fillRect(o, o, w - o * 2, h - o * 2); });
    // Border vines
    g.strokeStyle = '#e8c27a'; g.lineWidth = 4;
    for (let k = 0; k < 4; k++) {
      g.save(); g.translate(w / 2, h / 2); g.rotate((k * Math.PI) / 2); g.translate(-w / 2, -h / 2);
      g.beginPath();
      for (let x = 60; x < w - 60; x += 2) g.lineTo(x, 69 + Math.sin(x / 18) * 12);
      g.stroke();
      for (let x = 70; x < w - 60; x += 36) { g.fillStyle = '#b8333a'; g.beginPath(); g.arc(x, 69 + Math.sin(x / 18) * 12, 6, 0, Math.PI * 2); g.fill(); }
      g.restore();
    }
    // Field lattice
    g.strokeStyle = 'rgba(232,194,122,.28)'; g.lineWidth = 2;
    for (let i = 130; i < w - 130; i += 48) { g.beginPath(); g.moveTo(i, 130); g.lineTo(i, h - 130); g.stroke(); g.beginPath(); g.moveTo(130, i); g.lineTo(w - 130, i); g.stroke(); }
    for (let i = 154; i < w - 130; i += 48) for (let j = 154; j < h - 130; j += 48) {
      g.fillStyle = (i + j) % 96 ? 'rgba(29,47,85,.6)' : 'rgba(212,162,76,.5)';
      g.beginPath(); g.moveTo(i, j - 10); g.lineTo(i + 10, j); g.lineTo(i, j + 10); g.lineTo(i - 10, j); g.fill();
    }
    // Medallion
    const cx = w / 2, cy = h / 2;
    [[250, '#1d2f55'], [230, '#d4a24c'], [215, '#8f1d1d'], [150, '#1d2f55'], [130, '#e8c27a'], [70, '#8f1d1d'], [30, '#e8c27a']].forEach(([r, c]) => {
      g.fillStyle = c; g.beginPath();
      for (let a = 0; a <= Math.PI * 2 + 0.01; a += Math.PI / 32) {
        const rr = r * (1 + 0.08 * Math.sin(a * 8));
        g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      g.fill();
    });
    // Wear
    for (let i = 0; i < 25000; i++) { g.fillStyle = `rgba(${Math.random() > 0.5 ? '255,240,220' : '0,0,0'},${Math.random() * 0.06})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  });
}

function brickTexture() {
  return canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = '#5b4a42'; g.fillRect(0, 0, w, h);
    const bh = 32, bw = 96;
    for (let r = 0; r < h / bh; r++) {
      for (let c = -1; c < w / bw + 1; c++) {
        const x = c * bw + (r % 2 ? bw / 2 : 0);
        const s = 120 + Math.random() * 50;
        g.fillStyle = `rgb(${s}, ${s * 0.45}, ${s * 0.32})`;
        g.fillRect(x + 3, r * bh + 3, bw - 6, bh - 6);
        g.fillStyle = 'rgba(0,0,0,.12)';
        g.fillRect(x + 3, r * bh + bh - 9, bw - 6, 6);
      }
    }
  }, 1);
}

function cityNightTexture() {
  return canvasTexture(1024, 640, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#060a1f'); grad.addColorStop(0.7, '#2b2350'); grad.addColorStop(1, '#4a2b45');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 200; i++) { g.fillStyle = `rgba(255,255,255,${Math.random()})`; g.fillRect(Math.random() * w, Math.random() * h * 0.5, 2, 2); }
    g.fillStyle = '#fff6d8'; g.beginPath(); g.arc(w * 0.78, h * 0.2, 46, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#0b1026'; g.beginPath(); g.arc(w * 0.78 + 18, h * 0.2 - 10, 42, 0, Math.PI * 2); g.fill();
    // Distant hills, bridge, buildings with lit windows
    g.fillStyle = '#131532';
    g.beginPath(); g.moveTo(0, h * 0.62);
    for (let x = 0; x <= w; x += 20) g.lineTo(x, h * 0.62 - Math.sin(x / 140) * 30 - 20);
    g.lineTo(w, h); g.lineTo(0, h); g.fill();
    for (let b = 0; b < 26; b++) {
      const bw = 30 + Math.random() * 50, bh = 80 + Math.random() * 220, bx = b * 42 - 10;
      g.fillStyle = '#0d0d1a'; g.fillRect(bx, h - bh, bw, bh);
      for (let k = 0; k < 18; k++) if (Math.random() > 0.55) {
        g.fillStyle = Math.random() > 0.2 ? '#ffd27a' : '#9ad1ff';
        g.fillRect(bx + 4 + Math.floor(Math.random() * (bw - 10) / 8) * 8, h - bh + 8 + Math.floor(Math.random() * (bh - 16) / 12) * 12, 5, 7);
      }
    }
    g.strokeStyle = '#e6b35a'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(w * 0.15, h * 0.8); g.quadraticCurveTo(w * 0.35, h * 0.68, w * 0.55, h * 0.8); g.stroke();
  });
}

function dartboardTexture() {
  return canvasTexture(512, 512, (g, w) => {
    const c = w / 2;
    g.fillStyle = '#111'; g.beginPath(); g.arc(c, c, 250, 0, Math.PI * 2); g.fill();
    for (let k = 0; k < 20; k++) {
      const a0 = (k / 20) * Math.PI * 2 - Math.PI / 20, a1 = a0 + Math.PI / 10;
      [[200, k % 2 ? '#e8dcc0' : '#151515'], [190, k % 2 ? '#1d7a3a' : '#b3191f'], [180, k % 2 ? '#e8dcc0' : '#151515'], [120, k % 2 ? '#1d7a3a' : '#b3191f'], [110, k % 2 ? '#e8dcc0' : '#151515']].forEach(([r, col]) => {
        g.fillStyle = col; g.beginPath(); g.moveTo(c, c); g.arc(c, c, r, a0, a1); g.fill();
      });
    }
    g.fillStyle = '#1d7a3a'; g.beginPath(); g.arc(c, c, 22, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#b3191f'; g.beginPath(); g.arc(c, c, 10, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ddd'; g.font = '700 22px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5].forEach((n, k) => {
      const a = (k / 20) * Math.PI * 2 - Math.PI / 2;
      g.fillText(n, c + Math.cos(a) * 225, c + Math.sin(a) * 225);
    });
  });
}

function clockFaceTexture() {
  return canvasTexture(256, 256, (g, w) => {
    const c = w / 2;
    g.fillStyle = '#f6efdc'; g.beginPath(); g.arc(c, c, 124, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#222'; g.font = '700 26px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((n, k) => {
      const a = (k / 12) * Math.PI * 2 - Math.PI / 2;
      g.fillText(n, c + Math.cos(a) * 96, c + Math.sin(a) * 96);
    });
    g.font = 'italic 600 14px Georgia, serif';
    g.fillText('MITROVICA', c, c + 44);
  });
}

// ---------------- builders ----------------
function makePlant(material) {
  const g = new THREE.Group();
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.24, 0.55, 20), std('#a0583a', 0.7));
  pot.position.y = 0.275; pot.castShadow = true;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.03, 8, 24), std('#8a4a30', 0.7));
  rim.rotation.x = Math.PI / 2; rim.position.y = 0.55;
  const soil = new THREE.Mesh(new THREE.CircleGeometry(0.3, 20), std('#2b1d14', 1));
  soil.rotation.x = -Math.PI / 2; soil.position.y = 0.53;
  g.add(pot, rim, soil);
  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, 0); leafShape.quadraticCurveTo(0.12, 0.15, 0, 0.36); leafShape.quadraticCurveTo(-0.12, 0.15, 0, 0);
  const leafGeo = new THREE.ShapeGeometry(leafShape, 6);
  const stems = 7;
  for (let s = 0; s < stems; s++) {
    const a = (s / stems) * Math.PI * 2 + Math.random() * 0.4;
    const hgt = 0.9 + Math.random() * 0.8;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, hgt, 5), std('#4e5d2a', 0.9));
    stem.position.set(Math.cos(a) * 0.08, 0.53 + hgt / 2, Math.sin(a) * 0.08);
    stem.rotation.set(Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25);
    g.add(stem);
    for (let l = 0; l < 4; l++) {
      const leaf = new THREE.Mesh(leafGeo, material);
      const t = 0.45 + l * 0.18;
      leaf.position.set(Math.cos(a) * (0.08 + t * 0.25), 0.53 + hgt * t, Math.sin(a) * (0.08 + t * 0.25));
      leaf.rotation.set(-0.6 - Math.random() * 0.6, a + Math.random() - 0.5, Math.random() - 0.5);
      leaf.scale.setScalar(0.9 + Math.random() * 0.8);
      leaf.castShadow = true;
      g.add(leaf);
    }
  }
  return g;
}

function makeBookshelf(woodMat) {
  const g = new THREE.Group();
  const W = 1.6, H = 2.4, D = 0.38;
  g.add(box(W, H, 0.04, woodMat, 0, H / 2, -D / 2 + 0.02));
  g.add(box(0.05, H, D, woodMat, -W / 2, H / 2, 0), box(0.05, H, D, woodMat, W / 2, H / 2, 0));
  g.add(box(W + 0.08, 0.06, D + 0.04, woodMat, 0, H, 0));
  const colors = ['#7a1f1f', '#1d3b6e', '#2e5e3a', '#b38b2d', '#4a2b5c', '#8a4a1a', '#2b2b2b', '#c9b48a'];
  const bookMats = colors.map((c) => std(c, 0.75));
  for (let r = 0; r < 5; r++) {
    const y = 0.08 + r * 0.47;
    g.add(box(W, 0.035, D, woodMat, 0, y, 0));
    let x = -W / 2 + 0.06;
    while (x < W / 2 - 0.1) {
      if (Math.random() < 0.08) { x += 0.12; continue; }
      const bw = 0.03 + Math.random() * 0.04, bh = 0.26 + Math.random() * 0.12;
      const b = box(bw, bh, 0.22 + Math.random() * 0.06, bookMats[Math.floor(Math.random() * bookMats.length)], x + bw / 2, y + 0.02 + bh / 2, 0.02, { cast: false });
      if (Math.random() < 0.08) { b.rotation.z = 0.25; b.position.x += 0.03; }
      g.add(b);
      x += bw + 0.004;
    }
  }
  return g;
}

function makeCouch() {
  const g = new THREE.Group();
  const fabric = std('#5a2330', 0.95);
  const wood = std('#3a2416', 0.5);
  g.add(box(3.0, 0.32, 1.0, fabric, 0, 0.3, 0));
  g.add(box(3.0, 0.7, 0.26, fabric, 0, 0.75, -0.42));
  [-1, 1].forEach((s) => {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.7, 6, 12), fabric);
    arm.rotation.x = Math.PI / 2; arm.position.set(s * 1.5, 0.58, 0.02); arm.castShadow = true;
    g.add(arm);
  });
  // Seat + back cushions with a little sag
  [-0.98, 0, 0.98].forEach((x) => {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.16, 0.8, 4, 1, 4), fabric);
    const p = c.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setY(i, p.getY(i) - 0.03 * Math.cos(p.getX(i) * 3) * Math.cos(p.getZ(i) * 3));
    c.geometry.computeVertexNormals();
    c.position.set(x, 0.53, 0.06); c.castShadow = true;
    const back = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.62, 4, 10), fabric);
    back.rotation.z = Math.PI / 2; back.position.set(x, 0.86, -0.22); back.castShadow = true;
    g.add(c, back);
  });
  [[-1.4, -0.4], [1.4, -0.4], [-1.4, 0.4], [1.4, 0.4]].forEach(([x, z]) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.02, 0.14, 8), wood);
    leg.position.set(x, 0.07, z); g.add(leg);
  });
  // Throw pillow with a M logo
  const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.14, 3, 3, 1), std('#d4a24c', 0.95));
  pillow.position.set(1.1, 0.78, -0.12); pillow.rotation.set(-0.2, 0.2, 0.15); pillow.castShadow = true;
  g.add(pillow);
  return g;
}

function makeFloorLamp() {
  const g = new THREE.Group();
  const brass = std('#b08d57', 0.35, { metalness: 0.8 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.04, 24), brass); base.position.y = 0.02;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.6, 8), brass); pole.position.y = 0.82;
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 0.32, 24, 1, true), std('#f3e2c2', 0.9, { side: THREE.DoubleSide, emissive: '#ffcf8a', emissiveIntensity: 0.45 }));
  shade.position.y = 1.62;
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), new THREE.MeshBasicMaterial({ color: '#fff1cf' }));
  bulb.position.y = 1.56;
  g.add(base, pole, shade, bulb);
  g.traverse((o) => { o.castShadow = o.isMesh && o !== bulb; });
  return g;
}

function makeBarCart() {
  const g = new THREE.Group();
  const brass = std('#b08d57', 0.3, { metalness: 0.85 });
  const glassTop = std('#203030', 0.1, { metalness: 0.2 });
  [0.35, 0.8].forEach((y) => g.add(box(0.9, 0.025, 0.5, glassTop, 0, y, 0)));
  [[-0.43, -0.23], [0.43, -0.23], [-0.43, 0.23], [0.43, 0.23]].forEach(([x, z]) => {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.95, 6), brass); p.position.set(x, 0.475, z); g.add(p);
  });
  [-1, 1].forEach((s) => {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.015, 6, 20), brass);
    wheel.position.set(s * 0.43, 0.1, 0.25); g.add(wheel);
  });
  const bottleColors = ['#1f5d2a', '#6b3510', '#a33', '#d7c46a', '#3a5f8a'];
  bottleColors.forEach((c, k) => {
    const prof = [[0.0, 0], [0.055, 0], [0.055, 0.2], [0.05, 0.23], [0.02, 0.27], [0.018, 0.34], [0.0, 0.34]].map(([r, y]) => new THREE.Vector2(r, y));
    const b = new THREE.Mesh(new THREE.LatheGeometry(prof, 14), new THREE.MeshStandardMaterial({ color: c, roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.85 }));
    b.position.set(-0.32 + k * 0.16, 0.82, -0.08 + (k % 2) * 0.12); b.castShadow = true; g.add(b);
  });
  [0, 1, 2].forEach((k) => {
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.09, 12, 1, true), new THREE.MeshStandardMaterial({ color: '#dff', transparent: true, opacity: 0.35, roughness: 0.05 }));
    glass.position.set(-0.2 + k * 0.12, 0.41, 0.05); g.add(glass);
  });
  return g;
}

function framed(mapCanvas, w, h, frameMat, { emissive = 0.22 } = {}) {
  const g = new THREE.Group();
  const tex = new THREE.CanvasTexture(mapCanvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const art = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: emissive }));
  art.position.z = 0.035;
  const t = 0.09;
  const back = box(w + t * 2, h + t * 2, 0.05, frameMat, 0, 0, 0.0);
  const edges = [
    box(w + t * 2, t, 0.08, frameMat, 0, h / 2 + t / 2, 0.02), box(w + t * 2, t, 0.08, frameMat, 0, -h / 2 - t / 2, 0.02),
    box(t, h, 0.08, frameMat, -w / 2 - t / 2, 0, 0.02), box(t, h, 0.08, frameMat, w / 2 + t / 2, 0, 0.02),
  ];
  // Brass picture light above the frame
  const brass = std('#b08d57', 0.3, { metalness: 0.85 });
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 6), brass);
  arm.rotation.x = Math.PI / 2; arm.position.set(0, h / 2 + t + 0.06, 0.12);
  const lampBar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, w * 0.5, 12), brass);
  lampBar.rotation.z = Math.PI / 2; lampBar.position.set(0, h / 2 + t + 0.06, 0.23);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.48, 0.03), new THREE.MeshBasicMaterial({ color: '#fff0c8' }));
  glow.rotation.x = Math.PI / 2 + 0.6; glow.position.set(0, h / 2 + t + 0.03, 0.235);
  // Soft light pool on the poster
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.3, h * 0.7), new THREE.MeshBasicMaterial({
    map: radialGlow(), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  pool.position.set(0, h * 0.25, 0.04);
  g.add(back, ...edges, art, arm, lampBar, glow, pool);
  return g;
}

let glowTex = null;
function radialGlow() {
  if (glowTex) return glowTex;
  glowTex = canvasTexture(128, 128, (g, w, h) => {
    const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    r.addColorStop(0, 'rgba(255,230,180,.8)'); r.addColorStop(1, 'rgba(255,230,180,0)');
    g.fillStyle = r; g.fillRect(0, 0, w, h);
  });
  return glowTex;
}

function makeSconce() {
  const g = new THREE.Group();
  const brass = std('#b08d57', 0.3, { metalness: 0.85 });
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 16), brass);
  plate.rotation.x = Math.PI / 2;
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.2, 6), brass);
  arm.rotation.x = Math.PI / 2; arm.position.z = 0.1;
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 0.14, 16, 1, true), std('#f6e3bf', 0.9, { side: THREE.DoubleSide, emissive: '#ffc977', emissiveIntensity: 0.9 }));
  shade.position.set(0, 0.06, 0.2);
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ map: radialGlow(), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.position.set(0, 0.05, 0.01);
  g.add(plate, arm, shade, halo);
  return g;
}

/**
 * Build everything. Returns colliders (axis-aligned boxes for the lobby walk) and an update(dt) for animated bits.
 */
export function buildRoom(scene, { board, tableHalf, low = false }) {
  const R = ROOM_HALF, H = ROOM_H;
  const s = scene;
  const colliders = [{ minX: -tableHalf, maxX: tableHalf, minZ: -tableHalf, maxZ: tableHalf }];
  const animated = [];

  // ---- light ----
  const hemi = new THREE.HemisphereLight('#ffe9cc', '#2a1d14', 0.5);
  s.add(hemi, new THREE.AmbientLight('#ffffff', 0.08));
  const points = [];
  const lamp = new THREE.SpotLight('#ffe2b0', 70, 12, Math.PI / 3.3, 0.5, 1.3);
  lamp.position.set(0, H - 0.5, 0);
  lamp.target.position.set(0, 0, 0);
  lamp.castShadow = !low;
  lamp.shadow.mapSize.set(2048, 2048);
  lamp.shadow.bias = -0.0003;
  lamp.shadow.radius = 4;
  s.add(lamp, lamp.target);
  [[-R + 2.5, -R + 2.5], [R - 2.5, R - 2.5]].forEach(([x, z]) => {
    const p = new THREE.PointLight('#ffc98a', 9, 11, 1.6);
    p.position.set(x, H - 0.6, z);
    s.add(p);
    points.push(p);
  });

  // ---- floor, rug, ceiling ----
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(R * 2, R * 2), new THREE.MeshStandardMaterial({ map: parquetTexture(), roughness: 0.55, metalness: 0.05 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  s.add(floor);
  const RUG = 8.4;
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(RUG, RUG), new THREE.MeshStandardMaterial({ map: rugTexture(), roughness: 1 }));
  rug.rotation.x = -Math.PI / 2;
  rug.position.y = 0.006;
  rug.receiveShadow = true;
  s.add(rug);
  const fringeMat = std('#efe2c4', 1);
  [-1, 1].forEach((sgn) => {
    for (let k = 0; k < 70; k++) {
      const f = box(0.02, 0.004, 0.14, fringeMat, -RUG / 2 + 0.06 + k * (RUG - 0.12) / 69, 0.008, sgn * (RUG / 2 + 0.07), { cast: false });
      f.rotation.y = (Math.random() - 0.5) * 0.3;
      s.add(f);
    }
  });

  const ceilWood = new THREE.MeshStandardMaterial({ map: woodTexture('#2e2016', 3), roughness: 0.7 });
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(R * 2, R * 2), std('#3a2c22', 0.9));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = H;
  s.add(ceiling);
  for (let k = -2; k <= 2; k++) {
    s.add(box(R * 2, 0.22, 0.24, ceilWood, 0, H - 0.11, k * 3.4, { cast: false }));
    s.add(box(0.24, 0.22, R * 2, ceilWood, k * 3.4, H - 0.11, 0, { cast: false }));
  }

  // ---- walls ----
  const paper = new THREE.MeshStandardMaterial({ map: wallpaperTexture(), roughness: 0.9 });
  const panelWood = new THREE.MeshStandardMaterial({ map: woodTexture('#3b2414', 2), roughness: 0.55 });
  const trimWood = std('#2c1a0e', 0.45);
  const frameMat = std('#2a1b10', 0.4);
  const goldFrame = std('#b8913f', 0.3, { metalness: 0.75 });
  const WAINS = 1.05;
  const walls = {};
  [['north', 0, -R, 0], ['south', 0, R, Math.PI], ['west', -R, 0, Math.PI / 2], ['east', R, 0, -Math.PI / 2]].forEach(([name, x, z, rot]) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rot;
    const L = R * 2;
    const upper = new THREE.Mesh(new THREE.PlaneGeometry(L, H - WAINS), paper);
    upper.position.y = WAINS + (H - WAINS) / 2;
    upper.receiveShadow = true;
    const lower = new THREE.Mesh(new THREE.PlaneGeometry(L, WAINS), panelWood);
    lower.position.y = WAINS / 2;
    lower.receiveShadow = true;
    g.add(upper, lower);
    // Raised panels, chair rail, baseboard, crown moulding
    for (let px = -L / 2 + 0.9; px < L / 2 - 0.5; px += 1.3) g.add(box(1.0, 0.62, 0.025, panelWood, px + 0.2, 0.52, 0.012, { cast: false }));
    g.add(box(L, 0.07, 0.06, trimWood, 0, WAINS, 0.03, { cast: false }));
    g.add(box(L, 0.16, 0.04, trimWood, 0, 0.08, 0.02, { cast: false }));
    g.add(box(L, 0.14, 0.12, trimWood, 0, H - 0.07, 0.06, { cast: false }));
    g.add(box(L, 0.05, 0.16, trimWood, 0, H - 0.17, 0.08, { cast: false }));
    s.add(g);
    walls[name] = g;
  });

  // ---- posters (the seats face these walls) ----
  const PW = 1.5, PH = PW * (1088 / 768);
  const wanted = framed(wantedPoster('Hama Makin'), PW, PH, frameMat);
  wanted.position.set(0, 2.2, 0.02);
  walls.north.add(wanted);
  const movie = framed(moviePoster('Pallm Dekqimi'), PW, PH, goldFrame);
  movie.position.set(0, 2.2, 0.02);
  walls.east.add(movie);
  const fight = framed(fightPoster('Dhurim Pacovi'), PW * 0.92, PH * 0.92, frameMat);
  fight.position.set(0, 2.55, 0.32);
  walls.west.add(fight);
  const title = framed(titlePoster(board.title), 1.1, 1.1 * (1088 / 768), goldFrame);
  title.position.set(-4.6, 2.15, 0.02);
  walls.south.add(title);
  [[walls.north, 0], [walls.east, 0]].forEach(([w, x]) => {
    [-1, 1].forEach((sgn) => { const sc = makeSconce(); sc.position.set(x + sgn * 1.25, 2.3, 0.02); w.add(sc); });
  });

  // ---- west wall: fireplace (the fight poster hangs above it) ----
  const brick = new THREE.MeshStandardMaterial({ map: brickTexture(), roughness: 0.95 });
  const fp = new THREE.Group();
  fp.add(box(2.4, 1.45, 0.5, brick, 0, 0.725, 0.25));
  fp.add(box(1.2, 0.85, 0.06, std('#0b0705', 1), 0, 0.48, 0.48, { cast: false }));
  fp.add(box(2.9, 0.12, 0.62, panelWood, 0, 1.5, 0.3));
  fp.add(box(3.0, 0.05, 0.66, trimWood, 0, 1.57, 0.31));
  fp.add(box(2.6, 0.06, 0.4, std('#3a3330', 0.9), 0, 0.03, 0.75));
  // Logs + flames + embers
  const logMat = std('#3b2516', 0.9);
  [[-0.2, 0.3], [0.2, -0.3], [0, 0.05]].forEach(([x, r], k) => {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.8, 10), logMat);
    log.rotation.set(0, r, Math.PI / 2); log.position.set(x * 0.2, 0.12 + (k === 2 ? 0.1 : 0), 0.38 + x * 0.3); fp.add(log);
  });
  const ember = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.3), new THREE.MeshBasicMaterial({ map: radialGlow(), color: '#ff6a1a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  ember.rotation.x = -Math.PI / 2; ember.position.set(0, 0.1, 0.4);
  fp.add(ember);
  const flameMats = ['#ff4d0d', '#ff8a1a', '#ffd25a'].map((c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }));
  const flames = [];
  for (let k = 0; k < 9; k++) {
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.07 + Math.random() * 0.05, 0.35 + Math.random() * 0.2, 8, 1, true), flameMats[k % 3]);
    f.position.set(-0.3 + (k / 8) * 0.6, 0.32, 0.38 + (Math.random() - 0.5) * 0.1);
    f.userData = { phase: Math.random() * 10, base: f.position.clone(), s: 0.7 + Math.random() * 0.6 };
    fp.add(f);
    flames.push(f);
  }
  const fireLight = new THREE.PointLight('#ff8a3a', 6, 7, 1.8);
  fireLight.position.set(0, 0.5, 0.9);
  fp.add(fireLight);
  // Mantel items: candles, a little trophy, a clock
  const candleMat = std('#f3ead8', 0.8);
  const flameMat = new THREE.MeshBasicMaterial({ color: '#ffcf6a' });
  const candleFlames = [];
  [-1.15, -0.95, 1.0].forEach((x, k) => {
    const hgt = [0.28, 0.2, 0.24][k];
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, hgt, 12), candleMat);
    c.position.set(x, 1.595 + hgt / 2, 0.35); fp.add(c);
    const fl = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), flameMat);
    fl.scale.y = 2; fl.position.set(x, 1.595 + hgt + 0.03, 0.35); fp.add(fl); candleFlames.push(fl);
  });
  const trophy = new THREE.Group();
  const gold = std('#e0b23a', 0.25, { metalness: 0.9 });
  const tBase = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.06, 16), std('#222', 0.5)); tBase.position.y = 0.03;
  const tStem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.12, 8), gold); tStem.position.y = 0.12;
  const tCup = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), gold); tCup.position.y = 0.27;
  trophy.add(tBase, tStem, tCup);
  trophy.position.set(0.55, 1.595, 0.35);
  fp.add(trophy);
  walls.west.add(fp);
  colliders.push({ minX: -R, maxX: -R + 1.1, minZ: -1.5, maxZ: 1.5 });

  // ---- north wall: couch under the WANTED poster, dartboard, clock ----
  const couch = makeCouch();
  couch.position.set(0, 0, 0.65);
  walls.north.add(couch);
  colliders.push({ minX: -1.8, maxX: 1.8, minZ: -R, maxZ: -R + 1.3 });
  const coffee = new THREE.Group();
  coffee.add(box(1.4, 0.05, 0.7, panelWood, 0, 0.42, 0));
  [[-0.62, -0.28], [0.62, -0.28], [-0.62, 0.28], [0.62, 0.28]].forEach(([x, z]) => coffee.add(box(0.05, 0.4, 0.05, trimWood, x, 0.2, z)));
  const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), std('#d9d2c2', 0.3));
  bowl.position.set(0.2, 0.6, 0); coffee.add(bowl);
  for (let k = 0; k < 10; k++) {
    const chip = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 4), std('#e0a83a', 0.7));
    chip.scale.y = 0.3; chip.position.set(0.2 + (Math.random() - 0.5) * 0.18, 0.5 + Math.random() * 0.05, (Math.random() - 0.5) * 0.18); coffee.add(chip);
  }
  coffee.position.set(0, 0, 2.0);
  walls.north.add(coffee);
  colliders.push({ minX: -0.8, maxX: 0.8, minZ: -R + 1.55, maxZ: -R + 2.4 });
  const dart = new THREE.Mesh(new THREE.CircleGeometry(0.28, 40), new THREE.MeshStandardMaterial({ map: dartboardTexture(), roughness: 0.9 }));
  dart.position.set(-4, 1.75, 0.06);
  const dartBack = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.05, 40), std('#1a120c', 0.6));
  dartBack.rotation.x = Math.PI / 2; dartBack.position.set(-4, 1.75, 0.03);
  walls.north.add(dartBack, dart);
  [[0.05, 0.08], [-0.1, -0.04], [0.12, -0.12]].forEach(([dx, dy]) => {
    const d = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.006, 0.14, 6), std('#c0392b', 0.4));
    d.rotation.x = Math.PI / 2 + 0.15; d.position.set(-4 + dx, 1.75 + dy, 0.13); walls.north.add(d);
  });
  const clock = new THREE.Group();
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.32, 48), new THREE.MeshStandardMaterial({ map: clockFaceTexture(), roughness: 0.6 }));
  face.position.z = 0.05;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.035, 10, 48), goldFrame);
  rim.position.z = 0.05;
  const handMat = std('#111', 0.4);
  const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.17, 0.01), handMat); hourHand.geometry.translate(0, 0.07, 0);
  const minHand = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.26, 0.01), handMat); minHand.geometry.translate(0, 0.11, 0);
  const secHand = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.28, 0.01), std('#b3191f', 0.4)); secHand.geometry.translate(0, 0.1, 0);
  hourHand.position.z = 0.06; minHand.position.z = 0.065; secHand.position.z = 0.07;
  clock.add(face, rim, hourHand, minHand, secHand);
  clock.position.set(4, 2.6, 0);
  walls.north.add(clock);
  const lampL = makeFloorLamp();
  lampL.position.set(2.1, 0, 0.5);
  walls.north.add(lampL);

  // ---- east wall: bookshelves either side of the movie poster, bar cart ----
  const shelfWood = new THREE.MeshStandardMaterial({ map: woodTexture('#3a2212', 1), roughness: 0.6 });
  [-2.4, 2.4].forEach((x) => {
    const sh = makeBookshelf(shelfWood);
    sh.position.set(x, 0, 0.22);
    walls.east.add(sh);
    colliders.push({ minX: R - 0.5, maxX: R, minZ: x - 0.85, maxZ: x + 0.85 });
  });
  const cart = makeBarCart();
  cart.position.set(5.6, 0, 0.5);
  walls.east.add(cart);
  colliders.push({ minX: R - 0.85, maxX: R, minZ: 5.1, maxZ: 6.1 });

  // ---- south wall: window with curtains, radiator, title poster, door ----
  const win = new THREE.Group();
  const view = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.8), new THREE.MeshBasicMaterial({ map: cityNightTexture() }));
  view.position.z = 0.01;
  win.add(view);
  [[2.8, 0.1, 0, 0.95], [2.8, 0.1, 0, -0.95], [0.1, 1.9, -1.35, 0], [0.1, 1.9, 1.35, 0]].forEach(([w, h, x, y]) => win.add(box(w, h, 0.12, trimWood, x, y, 0.05)));
  win.add(box(0.05, 1.8, 0.06, trimWood, 0, 0, 0.04), box(2.6, 0.05, 0.06, trimWood, 0, 0.2, 0.04));
  win.add(box(3.0, 0.06, 0.3, trimWood, 0, -1.0, 0.12));
  const curtainMat = new THREE.MeshStandardMaterial({ color: '#6b1b22', roughness: 0.95, side: THREE.DoubleSide });
  [-1, 1].forEach((sgn) => {
    const geo = new THREE.PlaneGeometry(0.9, 2.6, 24, 1);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 22) * 0.05 + 0.05);
    geo.computeVertexNormals();
    const c = new THREE.Mesh(geo, curtainMat);
    c.position.set(sgn * 1.65, -0.1, 0.12);
    c.castShadow = true;
    win.add(c);
  });
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 4.2, 8), goldFrame);
  rod.rotation.z = Math.PI / 2; rod.position.set(0, 1.25, 0.16);
  win.add(rod);
  win.position.set(0, 2.05, 0);
  walls.south.add(win);
  const rad = new THREE.Group();
  const radMat = std('#e8e2d6', 0.5, { metalness: 0.3 });
  for (let k = 0; k < 14; k++) rad.add(box(0.08, 0.6, 0.12, radMat, -0.65 + k * 0.1, 0.42, 0.1));
  rad.add(box(1.45, 0.04, 0.06, radMat, 0, 0.12, 0.1), box(1.45, 0.04, 0.06, radMat, 0, 0.72, 0.1));
  walls.south.add(rad);
  // Door
  const door = new THREE.Group();
  door.add(box(1.1, 2.2, 0.06, std('#4a2a17', 0.5), 0, 1.1, 0.03));
  [[0, 1.6], [0, 0.6]].forEach(([x, y]) => door.add(box(0.8, 0.7, 0.03, std('#5a3420', 0.5), x, y, 0.07)));
  door.add(box(1.3, 0.12, 0.1, trimWood, 0, 2.25, 0.05), box(0.1, 2.3, 0.1, trimWood, -0.6, 1.15, 0.05), box(0.1, 2.3, 0.1, trimWood, 0.6, 1.15, 0.05));
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 8), goldFrame);
  knob.position.set(0.42, 1.05, 0.12);
  door.add(knob);
  door.position.set(5.2, 0, 0);
  walls.south.add(door);
  const pic = framed(cityNightTexture().image, 1.2, 0.75, goldFrame, { emissive: 0.1 });
  pic.position.set(-2.4, 2.4, 0.02);
  pic.scale.setScalar(0.8);
  walls.south.add(pic);

  // ---- plants in corners ----
  const leafMat = new THREE.MeshStandardMaterial({ color: '#2f6b35', roughness: 0.7, side: THREE.DoubleSide });
  [[-R + 0.7, -R + 0.7], [R - 0.7, -R + 0.7], [-R + 0.7, R - 0.7], [R - 0.7, R - 0.7]].forEach(([x, z]) => {
    const p = makePlant(leafMat);
    p.position.set(x, 0, z);
    p.rotation.y = Math.random() * 6;
    s.add(p);
    colliders.push({ minX: x - 0.45, maxX: x + 0.45, minZ: z - 0.45, maxZ: z + 0.45 });
  });

  // ---- dust in the lamp light ----
  const N = low ? 0 : 260;
  const dustGeo = new THREE.BufferGeometry();
  const dp = new Float32Array(N * 3);
  const seeds = [];
  for (let i = 0; i < N; i++) {
    const r = Math.sqrt(Math.random()) * 2.4, a = Math.random() * Math.PI * 2;
    dp[i * 3] = Math.cos(a) * r; dp[i * 3 + 1] = 0.9 + Math.random() * 2.3; dp[i * 3 + 2] = Math.sin(a) * r;
    seeds.push(Math.random() * 100);
  }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dp, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: '#ffe8c0', size: 0.01, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }));
  s.add(dust);

  // ---- animation ----
  const update = (dt, time) => {
    flames.forEach((f) => {
      const u = f.userData;
      const k = 0.75 + 0.35 * Math.sin(time * 9 + u.phase) * Math.sin(time * 5.3 + u.phase * 2);
      f.scale.set(u.s * (0.9 + 0.1 * Math.sin(time * 13 + u.phase)), u.s * k, u.s);
      f.position.y = u.base.y + (k - 0.75) * 0.08;
      f.position.x = u.base.x + Math.sin(time * 3 + u.phase) * 0.02;
    });
    fireLight.intensity = (result.fireBase ?? 6) - 1 + Math.sin(time * 11) * 0.8 + Math.sin(time * 23.7) * 0.6 + Math.random() * 0.4;
    ember.material.opacity = 0.7 + Math.sin(time * 4) * 0.15;
    candleFlames.forEach((c, k) => { c.scale.set(1 + Math.sin(time * 17 + k) * 0.1, 2 + Math.sin(time * 13 + k * 2) * 0.3, 1); });
    const d = new Date();
    const sec = d.getSeconds() + d.getMilliseconds() / 1000;
    const min = d.getMinutes() + sec / 60;
    const hr = (d.getHours() % 12) + min / 60;
    secHand.rotation.z = -(sec / 60) * Math.PI * 2;
    minHand.rotation.z = -(min / 60) * Math.PI * 2;
    hourHand.rotation.z = -(hr / 12) * Math.PI * 2;
    if (N) {
      const p = dustGeo.attributes.position;
      for (let i = 0; i < N; i++) {
        let y = p.getY(i) + dt * 0.03 * Math.sin(seeds[i]);
        if (y > H - 0.6) y = 0.9; if (y < 0.85) y = H - 0.7;
        p.setXYZ(i, p.getX(i) + Math.sin(time * 0.3 + seeds[i]) * dt * 0.02, y, p.getZ(i) + Math.cos(time * 0.27 + seeds[i]) * dt * 0.02);
      }
      p.needsUpdate = true;
    }
  };
  animated.push(update);

  const result = { colliders, update: (dt, time) => animated.forEach((f) => f(dt, time)), lamp, hemi, points, fireLight, fireBase: 6 };
  return result;
}
