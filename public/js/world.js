import * as THREE from 'three';
import { Avatar, createToken, STAND_EYE, SEAT_HIP, AVATAR_SCALE } from './avatar.js';
import {
  paintBoard, BOARD_SIZE, tokenSpot, houseSpots, ownerSpot, spaceCenter, worldToSpace, spaceRect, TEX, CORNER, CELL,
} from './boardLayout.js';

const TABLE_TOP = 0.78;
const TABLE_HALF = 2.7;
const BOARD_Y = TABLE_TOP + 0.012;
const ROOM_HALF = 11;
const SEAT_DIST = 3.25;
const SEAT_EYE = SEAT_HIP + (1.74 - 0.9) * AVATAR_SCALE + 0.02;
const WALK_SPEED = 4;
const RUN_SPEED = 6.5;
const PLAYER_RADIUS = 0.3;

/** 8 seats, two per table side. Seat 0/1 south, 2/3 west, 4/5 north, 6/7 east. */
export const SEATS = [
  [-1.2, SEAT_DIST], [1.2, SEAT_DIST],
  [-SEAT_DIST, -1.2], [-SEAT_DIST, 1.2],
  [1.2, -SEAT_DIST], [-1.2, -SEAT_DIST],
  [SEAT_DIST, 1.2], [SEAT_DIST, -1.2],
].map(([x, z]) => {
  const dx = Math.abs(x) > Math.abs(z) ? -Math.sign(x) : 0;
  const dz = Math.abs(z) > Math.abs(x) ? -Math.sign(z) : 0;
  return { x, z, yaw: Math.atan2(-dx, -dz) };
});

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

function canvasTexture(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  t.anisotropy = 8;
  return t;
}

function diceFace(n) {
  return canvasTexture(128, 128, (g) => {
    g.fillStyle = '#fafafa'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#c62828';
    const P = { 1: [[64, 64]], 2: [[34, 34], [94, 94]], 3: [[30, 30], [64, 64], [98, 98]], 4: [[34, 34], [94, 34], [34, 94], [94, 94]], 5: [[32, 32], [96, 32], [64, 64], [32, 96], [96, 96]], 6: [[34, 28], [94, 28], [34, 64], [94, 64], [34, 100], [94, 100]] }[n];
    P.forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 13, 0, Math.PI * 2); g.fill(); });
  });
}
// BoxGeometry material order: +x, -x, +y, -y, +z, -z
const DIE_FACES = [3, 4, 1, 6, 2, 5];
const FACE_UP = {
  1: new THREE.Euler(0, 0, 0), 6: new THREE.Euler(Math.PI, 0, 0),
  2: new THREE.Euler(-Math.PI / 2, 0, 0), 5: new THREE.Euler(Math.PI / 2, 0, 0),
  3: new THREE.Euler(0, 0, Math.PI / 2), 4: new THREE.Euler(0, 0, -Math.PI / 2),
};

export class World {
  constructor(canvas, { board, onHover, onLocalMove }) {
    this.canvas = canvas;
    this.board = board;
    this.onHover = onHover || (() => {});
    this.onLocalMove = onLocalMove || (() => {});
    this.localId = null;
    this.mode = 'lobby';
    this.boardView = false;
    this.players = new Map(); // id -> { avatar, target, seat, moving }
    this.tokens = new Map();
    this.propKey = '';
    this.busyUntil = 0;

    // ?lowgfx=1 in the URL turns off shadows/antialiasing for weak PCs.
    const low = new URLSearchParams(location.search).has('lowgfx');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !low, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(low ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !low;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#1a1410');
    this.scene.fog = new THREE.Fog('#1a1410', 18, 32);
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.05, 80);
    this.camera.rotation.order = 'YXZ';

    // Local player state
    this.me = { x: 0, y: 0, z: 7, vy: 0, yaw: 0, pitch: 0, grounded: true };
    this.keys = new Set();
    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2(-9, -9);
    this.mouseClient = { x: 0, y: 0 };
    this.dragging = false;
    this.lastSend = 0;
    this.clock = new THREE.Clock();

    this.buildRoom();
    this.buildTable();
    this.buildDice();
    this.bindInput();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  // ---------------- scene ----------------
  buildRoom() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight('#fff1d6', '#3b2a1c', 0.55));
    s.add(new THREE.AmbientLight('#ffffff', 0.12));

    const lamp = new THREE.SpotLight('#ffe2b0', 60, 14, Math.PI / 3.2, 0.45, 1.4);
    lamp.position.set(0, 4.6, 0);
    lamp.target.position.set(0, 0, 0);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(2048, 2048);
    lamp.shadow.bias = -0.0004;
    s.add(lamp, lamp.target);

    [[-8, -8], [8, -8], [-8, 8], [8, 8]].forEach(([x, z]) => {
      const p = new THREE.PointLight('#ffcf8a', 10, 12, 1.6);
      p.position.set(x, 3.1, z);
      s.add(p);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), new THREE.MeshBasicMaterial({ color: '#ffe8bf' }));
      bulb.position.copy(p.position);
      s.add(bulb);
    });

    // Pendant lamp shade
    const shade = new THREE.Mesh(
      new THREE.ConeGeometry(0.7, 0.5, 32, 1, true),
      new THREE.MeshStandardMaterial({ color: '#2e7d32', side: THREE.DoubleSide, roughness: 0.5, metalness: 0.3 }),
    );
    shade.position.set(0, 4.35, 0);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1, 6), new THREE.MeshBasicMaterial({ color: '#111' }));
    cord.position.set(0, 5.1, 0);
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), new THREE.MeshBasicMaterial({ color: '#fff3d0' }));
    glow.position.set(0, 4.2, 0);
    s.add(shade, cord, glow);

    // Floor — wooden planks
    const wood = canvasTexture(512, 512, (g, w, h) => {
      for (let i = 0; i < 8; i++) {
        const shade2 = 120 + Math.floor(Math.random() * 30);
        g.fillStyle = `rgb(${shade2}, ${Math.floor(shade2 * 0.68)}, ${Math.floor(shade2 * 0.42)})`;
        g.fillRect(0, (i * h) / 8, w, h / 8);
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(0, (i * h) / 8, w, 3);
        g.fillRect(((i * 137) % w), (i * h) / 8, 3, h / 8);
        for (let k = 0; k < 20; k++) {
          g.fillStyle = `rgba(60,30,10,${Math.random() * 0.12})`;
          g.fillRect(Math.random() * w, (i * h) / 8 + Math.random() * (h / 8), 40 + Math.random() * 120, 2);
        }
      }
    }, 6);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_HALF * 2, ROOM_HALF * 2), new THREE.MeshStandardMaterial({ map: wood, roughness: 0.8 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    s.add(floor);

    // Rug
    const rug = canvasTexture(512, 512, (g, w, h) => {
      g.fillStyle = '#7b1f1f'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#d4a24c'; g.lineWidth = 14; g.strokeRect(24, 24, w - 48, h - 48);
      g.lineWidth = 4; g.strokeRect(56, 56, w - 112, h - 112);
      g.fillStyle = 'rgba(212,162,76,0.35)';
      for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) { g.beginPath(); g.arc(96 + i * 64, 96 + j * 64, 10, 0, Math.PI * 2); g.fill(); }
    });
    const rugMesh = new THREE.Mesh(new THREE.PlaneGeometry(9.5, 9.5), new THREE.MeshStandardMaterial({ map: rug, roughness: 1 }));
    rugMesh.rotation.x = -Math.PI / 2;
    rugMesh.position.y = 0.005;
    rugMesh.receiveShadow = true;
    s.add(rugMesh);

    // Walls + ceiling
    const wallTex = canvasTexture(256, 256, (g, w, h) => {
      g.fillStyle = '#c9b79c'; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(255,255,255,0.05)';
      for (let x = 0; x < w; x += 32) g.fillRect(x, 0, 14, h);
    }, 4);
    const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95 });
    const H = 4.2;
    [[0, -ROOM_HALF, 0], [0, ROOM_HALF, Math.PI], [-ROOM_HALF, 0, Math.PI / 2], [ROOM_HALF, 0, -Math.PI / 2]].forEach(([x, z, r]) => {
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_HALF * 2, H), wallMat);
      wall.position.set(x, H / 2, z);
      wall.rotation.y = r;
      wall.receiveShadow = true;
      s.add(wall);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(ROOM_HALF * 2, 0.18, 0.05), new THREE.MeshStandardMaterial({ color: '#4e342e' }));
      trim.position.set(x, 0.09, z);
      trim.rotation.y = r;
      trim.translateZ(0.03);
      s.add(trim);
    });
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_HALF * 2, ROOM_HALF * 2), new THREE.MeshStandardMaterial({ color: '#2b2420' }));
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = H;
    s.add(ceiling);

    this.colliders = [{ minX: -TABLE_HALF, maxX: TABLE_HALF, minZ: -TABLE_HALF, maxZ: TABLE_HALF }];
    this.buildDecor(H);
  }

  buildDecor(H) {
    const s = this.scene;
    const m = (c, r = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: r });

    // Couch on the north wall
    const couch = new THREE.Group();
    const fabric = m('#37474f');
    const base = new THREE.Mesh(new THREE.BoxGeometry(4, 0.45, 1.1), fabric);
    base.position.y = 0.32;
    const back = new THREE.Mesh(new THREE.BoxGeometry(4, 0.8, 0.25), fabric);
    back.position.set(0, 0.8, -0.45);
    const armL = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.65, 1.1), fabric);
    armL.position.set(-2, 0.5, 0);
    const armR = armL.clone(); armR.position.x = 2;
    couch.add(base, back, armL, armR);
    couch.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
    couch.position.set(0, 0, -ROOM_HALF + 0.7);
    s.add(couch);
    this.colliders.push({ minX: -2.2, maxX: 2.2, minZ: -ROOM_HALF, maxZ: -ROOM_HALF + 1.3 });

    // Bookshelf on the west wall
    const shelf = new THREE.Group();
    const woodM = m('#5d4037');
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2.4, 2.4), woodM);
    frame.position.y = 1.2;
    shelf.add(frame);
    const colors = ['#c62828', '#1565c0', '#2e7d32', '#f9a825', '#6a1b9a', '#ef6c00'];
    for (let row = 0; row < 4; row++) {
      for (let k = 0; k < 9; k++) {
        const book = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.38 + Math.random() * 0.1, 0.16), m(colors[(row * 9 + k) % colors.length]));
        book.position.set(0.12, 0.35 + row * 0.55, -1 + k * 0.24);
        shelf.add(book);
      }
    }
    shelf.position.set(-ROOM_HALF + 0.25, 0, 3);
    s.add(shelf);
    this.colliders.push({ minX: -ROOM_HALF, maxX: -ROOM_HALF + 0.5, minZ: 1.8, maxZ: 4.2 });

    // Plants in corners
    [[-9.8, -9.8], [9.8, -9.8], [9.8, 9.8]].forEach(([x, z]) => {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.28, 0.6, 16), m('#8d6e63'));
      pot.position.set(x, 0.3, z);
      const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(0.7, 1), m('#2e7d32', 0.9));
      leaves.position.set(x, 1.2, z);
      leaves.scale.y = 1.3;
      pot.castShadow = leaves.castShadow = true;
      s.add(pot, leaves);
      this.colliders.push({ minX: x - 0.5, maxX: x + 0.5, minZ: z - 0.5, maxZ: z + 0.5 });
    });

    // Window with night view on the east wall
    const night = canvasTexture(512, 320, (g, w, h) => {
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#0b1026'); grad.addColorStop(1, '#2b2350');
      g.fillStyle = grad; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 80; i++) { g.fillStyle = `rgba(255,255,255,${Math.random()})`; g.fillRect(Math.random() * w, Math.random() * h * 0.6, 2, 2); }
      for (let b = 0; b < 14; b++) {
        const bw = 25 + Math.random() * 40, bh = 60 + Math.random() * 140, bx = b * 38;
        g.fillStyle = '#0d0d14'; g.fillRect(bx, h - bh, bw, bh);
        g.fillStyle = '#ffd54f';
        for (let k = 0; k < 10; k++) if (Math.random() > 0.5) g.fillRect(bx + 4 + Math.random() * (bw - 10), h - bh + 8 + Math.random() * (bh - 16), 4, 5);
      }
    });
    const win = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.2), new THREE.MeshBasicMaterial({ map: night }));
    win.position.set(ROOM_HALF - 0.02, 2.2, -3);
    win.rotation.y = -Math.PI / 2;
    const winFrame = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 3.8), m('#3e2723'));
    winFrame.position.set(ROOM_HALF - 0.01, 2.2, -3);
    s.add(winFrame, win);

    // Poster on the south wall
    const poster = canvasTexture(512, 700, (g, w, h) => {
      g.fillStyle = '#c62828'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff'; g.fillRect(20, 20, w - 40, h - 40);
      g.fillStyle = '#c62828'; g.fillRect(40, 40, w - 80, h - 80);
      g.fillStyle = '#fff';
      g.textAlign = 'center';
      g.font = '900 70px "Segoe UI", system-ui, sans-serif';
      g.fillText(this.board.title, w / 2, h / 2 - 20, w - 100);
      g.font = '600 30px "Segoe UI", system-ui, sans-serif';
      g.fillText('MITROVICA EDITION', w / 2, h / 2 + 40);
      g.font = '100px "Segoe UI Emoji", sans-serif';
      g.fillText('🎩', w / 2, h / 2 + 180);
    });
    const posterMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.2), new THREE.MeshStandardMaterial({ map: poster }));
    posterMesh.position.set(-4, 2.3, ROOM_HALF - 0.03);
    posterMesh.rotation.y = Math.PI;
    s.add(posterMesh);
  }

  buildTable() {
    const s = this.scene;
    const woodTex = canvasTexture(512, 512, (g, w, h) => {
      g.fillStyle = '#4a2c1a'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 120; i++) {
        g.strokeStyle = `rgba(${90 + Math.random() * 40},${50 + Math.random() * 20},25,0.35)`;
        g.lineWidth = 1 + Math.random() * 2;
        const y = Math.random() * h;
        g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w / 3, y + 10, (2 * w) / 3, y - 10, w, y + 4); g.stroke();
      }
    }, 2);
    const woodMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.5 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(TABLE_HALF * 2, 0.08, TABLE_HALF * 2), woodMat);
    top.position.y = TABLE_TOP - 0.04;
    top.castShadow = true;
    top.receiveShadow = true;
    s.add(top);
    const felt = new THREE.Mesh(new THREE.BoxGeometry(TABLE_HALF * 2 - 0.3, 0.01, TABLE_HALF * 2 - 0.3), new THREE.MeshStandardMaterial({ color: '#1b5e20', roughness: 1 }));
    felt.position.y = TABLE_TOP;
    felt.receiveShadow = true;
    s.add(felt);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([x, z]) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, TABLE_TOP - 0.08, 0.16), woodMat);
      leg.position.set(x * (TABLE_HALF - 0.25), (TABLE_TOP - 0.08) / 2, z * (TABLE_HALF - 0.25));
      leg.castShadow = true;
      s.add(leg);
    });

    // Board
    const boardCanvas = paintBoard(document.createElement('canvas'), this.board);
    const boardTex = new THREE.CanvasTexture(boardCanvas);
    boardTex.colorSpace = THREE.SRGBColorSpace;
    boardTex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.boardMesh = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_SIZE, BOARD_SIZE), new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.65 }));
    this.boardMesh.rotation.x = -Math.PI / 2;
    this.boardMesh.position.y = BOARD_Y;
    this.boardMesh.receiveShadow = true;
    s.add(this.boardMesh);
    this.boardObjects = new THREE.Group();
    s.add(this.boardObjects);

    // Hover highlight
    this.highlight = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#ffeb3b', transparent: true, opacity: 0.28, depthWrite: false }));
    this.highlight.rotation.x = -Math.PI / 2;
    this.highlight.visible = false;
    s.add(this.highlight);

    // Chairs
    const chairMat = new THREE.MeshStandardMaterial({ color: '#6d4c41', roughness: 0.6 });
    const cushion = new THREE.MeshStandardMaterial({ color: '#8e1b1b', roughness: 0.9 });
    SEATS.forEach((seat) => {
      const chair = new THREE.Group();
      const seatMesh = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.07, 0.6), chairMat);
      seatMesh.position.y = 0.44;
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.05, 0.54), cushion);
      pad.position.y = 0.5;
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.85, 0.07), chairMat);
      back.position.set(0, 0.88, 0.3);
      chair.add(seatMesh, pad, back);
      [[-0.27, -0.26], [0.27, -0.26], [-0.27, 0.26], [0.27, 0.26]].forEach(([x, z]) => {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.44, 0.05), chairMat);
        leg.position.set(x, 0.22, z);
        chair.add(leg);
      });
      chair.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
      chair.position.set(seat.x, 0, seat.z);
      chair.rotation.y = seat.yaw;
      s.add(chair);
    });
  }

  buildDice() {
    const mats = DIE_FACES.map((n) => new THREE.MeshStandardMaterial({ map: diceFace(n), roughness: 0.35 }));
    this.dice = [0, 1].map((k) => {
      const d = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), mats);
      d.castShadow = true;
      d.position.set(k ? 0.15 : -0.15, BOARD_Y + 0.08, 0);
      d.userData.anim = null;
      this.scene.add(d);
      return d;
    });
  }

  rollDice(values) {
    const now = performance.now();
    this.dice.forEach((d, k) => {
      const start = new THREE.Vector3((Math.random() - 0.5) * 1.4, BOARD_Y + 0.08, (Math.random() - 0.5) * 1.4);
      const end = new THREE.Vector3(k ? 0.17 : -0.17, BOARD_Y + 0.08, (Math.random() - 0.5) * 0.2);
      const finalQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI * 2)
        .multiply(new THREE.Quaternion().setFromEuler(FACE_UP[values[k]]));
      const spin = new THREE.Vector3(Math.random() * 20 - 10, Math.random() * 20 - 10, Math.random() * 20 - 10);
      d.userData.anim = { t0: now, dur: 900, start, end, finalQ, spin };
    });
    this.busyUntil = Math.max(this.busyUntil, now + 900);
  }

  // ---------------- input ----------------
  bindInput() {
    const c = this.canvas;
    c.addEventListener('click', () => {
      if (this.mode === 'lobby' && !this.locked() && !this.inputBlocked) c.requestPointerLock();
    });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('mousedown', (e) => {
      if (this.mode === 'game' && (e.button === 2 || e.button === 1)) this.dragging = true;
    });
    window.addEventListener('mouseup', () => { this.dragging = false; });
    window.addEventListener('mousemove', (e) => {
      if (this.locked() || this.dragging) {
        const k = this.locked() ? 0.0022 : 0.004;
        this.me.yaw -= e.movementX * k;
        this.me.pitch = THREE.MathUtils.clamp(this.me.pitch - e.movementY * k, -1.45, 1.45);
      }
      const r = c.getBoundingClientRect();
      this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      this.mouseClient = { x: e.clientX, y: e.clientY };
      this.mouseOverCanvas = e.target === c;
    });
    c.addEventListener('wheel', (e) => {
      if (this.mode !== 'game') return;
      this.camera.fov = THREE.MathUtils.clamp(this.camera.fov + Math.sign(e.deltaY) * 4, 28, 80);
      this.camera.updateProjectionMatrix();
    }, { passive: true });
    window.addEventListener('keydown', (e) => {
      if (this.inputBlocked || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      this.keys.add(e.code);
      if (e.code === 'Space' && this.mode === 'lobby') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  locked() { return document.pointerLockElement === this.canvas; }
  unlock() { if (this.locked()) document.exitPointerLock(); }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------------- players ----------------
  setLocal(id) { this.localId = id; }

  upsertPlayer(p) {
    let entry = this.players.get(p.id);
    if (!entry) {
      const avatar = new Avatar(p.avatar, { name: p.name });
      this.scene.add(avatar.group);
      const spawn = SEATS[p.seat] || SEATS[0];
      const sp = new THREE.Vector3(spawn.x * 2, 0, spawn.z * 2);
      avatar.group.position.copy(sp);
      entry = { avatar, target: { x: sp.x, y: 0, z: sp.z, ry: 0, rx: 0 }, seat: p.seat, moving: false, imageVersion: 0 };
      this.players.set(p.id, entry);
      if (p.id === this.localId) {
        this.me.x = sp.x; this.me.z = sp.z;
        this.me.yaw = Math.atan2(sp.x, sp.z);
      }
    }
    entry.seat = p.seat;
    entry.connected = p.connected;
    entry.avatar.setName(p.name);
    entry.avatar.setConfig(p.avatar);
    entry.avatar.group.traverse((o) => {
      if (o.material && o.material.opacity !== undefined && o !== entry.avatar.tag) {
        o.material.transparent = o.material.transparent || !p.connected;
        if (!o.material.map || o === entry.avatar.print) o.material.opacity = p.connected ? 1 : 0.35;
      }
    });
    return entry;
  }

  removePlayer(id) {
    const e = this.players.get(id);
    if (!e) return;
    this.scene.remove(e.avatar.group);
    e.avatar.dispose();
    this.players.delete(id);
    const t = this.tokens.get(id);
    if (t) { this.boardObjects.remove(t.obj); this.tokens.delete(id); }
  }

  setImage(id, image) {
    const e = this.players.get(id);
    if (e) e.avatar.setImage(image);
  }

  applyMove(id, t) {
    const e = this.players.get(id);
    if (!e || id === this.localId) return;
    e.target = t;
    e.moving = t.m;
  }

  setSpeaking(id, on) {
    const e = this.players.get(id);
    if (e) e.avatar.setSpeaking(on);
  }

  getHeadPosition(id, out = new THREE.Vector3()) {
    const e = this.players.get(id);
    return e ? e.avatar.headWorld(out) : null;
  }

  // ---------------- game sync ----------------
  setMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.unlock();
    if (mode === 'game') {
      const mine = this.players.get(this.localId);
      const seat = SEATS[mine ? mine.seat : 0];
      this.me.yaw = seat.yaw;
      this.me.pitch = -0.72;
      this.camera.fov = 65;
      this.camera.updateProjectionMatrix();
    }
  }

  toggleBoardView(force) {
    this.boardView = typeof force === 'boolean' ? force : !this.boardView;
    return this.boardView;
  }

  /** Called with every game snapshot; `fresh` are events not yet seen by this client. */
  syncGame(state, fresh, animate) {
    this.game = state;
    const colorOf = new Map(state.players.map((p) => [p.id, p.color]));
    state.players.forEach((gp) => {
      const e = this.players.get(gp.id);
      if (e) e.avatar.setTagColor(gp.color);
      let tok = this.tokens.get(gp.id);
      if (!tok) {
        const kind = e ? e.avatar.cfg.token : 'car';
        const obj = createToken(kind, gp.color);
        obj.scale.setScalar(1.15);
        this.boardObjects.add(obj);
        tok = { obj, queue: [], anim: null, space: gp.pos, jail: gp.inJail };
        this.tokens.set(gp.id, tok);
        this.placeToken(gp.id, tok, gp.pos, gp.inJail);
      }
      tok.obj.visible = !gp.bankrupt;
    });

    if (animate) {
      fresh.forEach((ev) => {
        if (ev.t === 'dice') this.rollDice(ev.dice);
        if (ev.t === 'move') {
          const tok = this.tokens.get(ev.pid);
          if (tok) tok.queue.push(ev);
        }
      });
    }
    // Snap anything not animating.
    state.players.forEach((gp) => {
      const tok = this.tokens.get(gp.id);
      tok.target = { space: gp.pos, jail: gp.inJail };
      if (!tok.anim && !tok.queue.length) this.placeToken(gp.id, tok, gp.pos, gp.inJail);
    });
    if (!animate && state.dice) this.dice.forEach((d, k) => d.quaternion.setFromEuler(FACE_UP[state.dice[k]]));

    this.syncProperties(state, colorOf);
  }

  slotFor(pid, space, jail) {
    const same = this.game.players.filter((p) => !p.bankrupt && p.pos === space && p.inJail === jail);
    const k = same.findIndex((p) => p.id === pid);
    return k < 0 ? 7 : k;
  }

  placeToken(pid, tok, space, jail) {
    const spot = tokenSpot(space, this.slotFor(pid, space, jail), jail);
    tok.obj.position.set(spot.x, BOARD_Y, spot.z);
    tok.obj.rotation.y = (spaceRect(space).side * Math.PI) / 2;
    tok.space = space;
  }

  syncProperties(state, colorOf) {
    const key = JSON.stringify(state.props);
    if (key === this.propKey) return;
    this.propKey = key;
    // Remove all but tokens, then rebuild markers/houses.
    const keep = new Set([...this.tokens.values()].map((t) => t.obj));
    [...this.boardObjects.children].forEach((o) => {
      if (!keep.has(o)) { this.boardObjects.remove(o); o.traverse((c) => c.geometry && c.geometry.dispose()); }
    });
    const cellW = (CELL / TEX) * BOARD_SIZE;
    const cellH = (CORNER / TEX) * BOARD_SIZE;
    const houseMat = new THREE.MeshStandardMaterial({ color: '#2e7d32', roughness: 0.5 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#1b5e20', roughness: 0.5 });
    const hotelMat = new THREE.MeshStandardMaterial({ color: '#c62828', roughness: 0.5 });

    state.props.forEach((p, i) => {
      if (!p || !p.owner) return;
      const o = ownerSpot(i);
      const marker = new THREE.Mesh(new THREE.BoxGeometry(cellW * 0.85, 0.012, 0.035), new THREE.MeshStandardMaterial({ color: colorOf.get(p.owner) || '#fff', emissive: colorOf.get(p.owner) || '#000', emissiveIntensity: 0.35 }));
      marker.position.set(o.x, BOARD_Y + 0.006, o.z);
      marker.rotation.y = -o.rot;
      this.boardObjects.add(marker);

      if (p.mortgaged) {
        const c = spaceCenter(i);
        const side = spaceRect(i).side;
        const shade = new THREE.Mesh(new THREE.PlaneGeometry(side % 2 ? cellH : cellW, side % 2 ? cellW : cellH), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.45, depthWrite: false }));
        shade.rotation.x = -Math.PI / 2;
        shade.position.set(c.x, BOARD_Y + 0.002, c.z);
        this.boardObjects.add(shade);
      }

      if (p.houses > 0) {
        houseSpots(i, p.houses).forEach((h) => {
          const g = new THREE.Group();
          if (p.houses === 5) {
            const hotel = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.07, 0.07), hotelMat);
            hotel.position.y = 0.035;
            g.add(hotel);
          } else {
            const body = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.045, 0.055), houseMat);
            body.position.y = 0.0225;
            const roof = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.035, 4), roofMat);
            roof.position.y = 0.062;
            roof.rotation.y = Math.PI / 4;
            g.add(body, roof);
          }
          g.traverse((c) => { c.castShadow = true; });
          g.position.set(h.x, BOARD_Y, h.z);
          g.rotation.y = -(spaceRect(i).side * Math.PI) / 2;
          this.boardObjects.add(g);
        });
      }
    });
  }

  // ---------------- loop ----------------
  start() {
    const loop = () => {
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, this.clock.getDelta());
      this.update(dt);
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  update(dt) {
    const now = performance.now();
    this.updateLocal(dt);
    this.updateRemotes(dt);
    this.updateDice(now);
    this.updateTokens(now);
    this.updateCamera(dt);
    this.updateHover();
    if (this.onFrame) this.onFrame(dt);
  }

  updateLocal(dt) {
    const me = this.me;
    const local = this.players.get(this.localId);
    if (this.mode === 'lobby') {
      const k = this.keys;
      const fwd = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
      const str = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
      const speed = k.has('ShiftLeft') || k.has('ShiftRight') ? RUN_SPEED : WALK_SPEED;
      let dx = 0, dz = 0;
      if (fwd || str) {
        const len = Math.hypot(fwd, str);
        const sin = Math.sin(me.yaw), cos = Math.cos(me.yaw);
        dx = ((-sin * fwd + cos * str) / len) * speed * dt;
        dz = ((-cos * fwd - sin * str) / len) * speed * dt;
      }
      this.moveWithCollision(dx, dz);
      if (k.has('Space') && me.grounded) { me.vy = 5; me.grounded = false; }
      me.vy -= 14 * dt;
      me.y = Math.max(0, me.y + me.vy * dt);
      if (me.y === 0) { me.vy = 0; me.grounded = true; }
      me.moving = Boolean(fwd || str);
      if (local) {
        local.avatar.group.position.set(me.x, me.y, me.z);
        local.avatar.group.rotation.y = me.yaw;
        local.avatar.setSeated(false);
        local.avatar.group.visible = false;
      }
    } else if (local) {
      const seat = SEATS[local.seat];
      me.x = seat.x; me.z = seat.z; me.y = 0; me.moving = false;
      local.avatar.group.position.set(seat.x, 0, seat.z);
      local.avatar.group.rotation.y = seat.yaw;
      local.avatar.headYaw = wrapAngle(me.yaw - seat.yaw);
      local.avatar.headPitch = me.pitch;
      local.avatar.setSeated(true);
      local.avatar.group.visible = this.boardView;
      local.avatar.update(dt, false);
    }

    const t = performance.now();
    if (t - this.lastSend > 66) {
      this.lastSend = t;
      this.onLocalMove({ x: me.x, y: me.y, z: me.z, ry: me.yaw, rx: me.pitch, m: Boolean(me.moving) });
    }
  }

  moveWithCollision(dx, dz) {
    const me = this.me;
    const tryAxis = (nx, nz) => {
      const lim = ROOM_HALF - PLAYER_RADIUS;
      if (Math.abs(nx) > lim || Math.abs(nz) > lim) return false;
      return !this.colliders.some((c) => nx > c.minX - PLAYER_RADIUS && nx < c.maxX + PLAYER_RADIUS && nz > c.minZ - PLAYER_RADIUS && nz < c.maxZ + PLAYER_RADIUS);
    };
    if (tryAxis(me.x + dx, me.z)) me.x += dx;
    if (tryAxis(me.x, me.z + dz)) me.z += dz;
  }

  updateRemotes(dt) {
    const a = 1 - Math.exp(-dt * 12);
    this.players.forEach((e, id) => {
      if (id === this.localId) return;
      const g = e.avatar.group;
      if (this.mode === 'game' && e.seat !== undefined && SEATS[e.seat] && this.isInGame(id)) {
        const seat = SEATS[e.seat];
        g.position.set(seat.x, 0, seat.z);
        g.rotation.y = seat.yaw;
        e.avatar.setSeated(true);
        e.avatar.headYaw += (wrapAngle((e.target.ry || 0) - seat.yaw) - e.avatar.headYaw) * a;
        e.avatar.headPitch += ((e.target.rx || 0) - e.avatar.headPitch) * a;
        e.avatar.update(dt, false);
        return;
      }
      e.avatar.setSeated(false);
      g.position.x += (e.target.x - g.position.x) * a;
      g.position.y += ((e.target.y || 0) - g.position.y) * a;
      g.position.z += (e.target.z - g.position.z) * a;
      g.rotation.y += wrapAngle((e.target.ry || 0) - g.rotation.y) * a;
      e.avatar.headYaw = 0;
      e.avatar.headPitch += ((e.target.rx || 0) - e.avatar.headPitch) * a;
      e.avatar.update(dt, e.moving);
    });
  }

  isInGame(id) {
    return Boolean(this.game && this.game.players.some((p) => p.id === id));
  }

  updateDice(now) {
    this.dice.forEach((d) => {
      const an = d.userData.anim;
      if (!an) return;
      const t = Math.min(1, (now - an.t0) / an.dur);
      const e = easeInOut(t);
      d.position.lerpVectors(an.start, an.end, e);
      d.position.y = BOARD_Y + 0.08 + Math.abs(Math.sin(t * Math.PI * 3)) * (1 - t) * 0.45;
      if (t < 1) {
        d.rotation.set(an.spin.x * (1 - e), an.spin.y * (1 - e), an.spin.z * (1 - e));
        d.quaternion.slerp(an.finalQ, e * e);
      } else {
        d.quaternion.copy(an.finalQ);
        d.userData.anim = null;
      }
    });
  }

  updateTokens(now) {
    this.tokens.forEach((tok, pid) => {
      if (!tok.anim && tok.queue.length && now >= this.busyUntil) {
        const ev = tok.queue.shift();
        const steps = [];
        if (ev.direct) steps.push(ev.to);
        else {
          let s = ev.from;
          while (s !== ev.to) { s = (s + 1) % 40; steps.push(s); }
        }
        tok.anim = { steps, idx: 0, t0: now, from: tok.obj.position.clone(), hop: ev.direct ? 650 : 170, jailEnd: ev.direct && ev.to === 10 };
      }
      const an = tok.anim;
      if (!an) return;
      const t = Math.min(1, (now - an.t0) / an.hop);
      const space = an.steps[an.idx];
      const last = an.idx === an.steps.length - 1;
      const jail = last && tok.target && tok.target.space === space ? tok.target.jail : false;
      const spot = last ? tokenSpot(space, this.slotFor(pid, space, jail), jail) : tokenSpot(space, 7, false);
      tok.obj.position.x = an.from.x + (spot.x - an.from.x) * t;
      tok.obj.position.z = an.from.z + (spot.z - an.from.z) * t;
      tok.obj.position.y = BOARD_Y + Math.sin(t * Math.PI) * (an.hop > 300 ? 0.5 : 0.09);
      if (t >= 1) {
        an.idx += 1;
        an.from = tok.obj.position.clone();
        an.t0 = now;
        if (an.idx >= an.steps.length) {
          tok.anim = null;
          tok.space = space;
          tok.obj.rotation.y = (spaceRect(space).side * Math.PI) / 2;
          if (!tok.queue.length && tok.target) this.placeToken(pid, tok, tok.target.space, tok.target.jail);
        }
      }
    });
  }

  updateCamera(dt) {
    const me = this.me;
    const cam = this.camera;
    let pos, quat;
    if (this.mode === 'game' && this.boardView) {
      const local = this.players.get(this.localId);
      const seat = SEATS[local ? local.seat : 0];
      const fwd = new THREE.Vector3(-Math.sin(seat.yaw), 0, -Math.cos(seat.yaw));
      // Below the pendant lamp, tilted toward the board from your side.
      pos = new THREE.Vector3(0, BOARD_Y + 3.35, 0).addScaledVector(fwd, -1.9);
      quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.055, seat.yaw, 0, 'YXZ'));
    } else {
      const eye = this.mode === 'game' ? SEAT_EYE : STAND_EYE + me.y;
      pos = new THREE.Vector3(me.x, eye, me.z);
      if (this.mode === 'game') pos.add(new THREE.Vector3(-Math.sin(me.yaw), 0, -Math.cos(me.yaw)).multiplyScalar(0.12));
      quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(me.pitch, me.yaw, 0, 'YXZ'));
    }
    const a = this.mode === 'lobby' ? 1 : 1 - Math.exp(-dt * 10);
    cam.position.lerp(pos, a);
    cam.quaternion.slerp(quat, a);
  }

  updateHover() {
    if (this.mode !== 'game' || this.locked() || this.dragging || !this.mouseOverCanvas) {
      this.highlight.visible = false;
      this.onHover(-1);
      return;
    }
    this.raycaster.setFromCamera(this.mouse, this.camera);
    const hit = this.raycaster.intersectObject(this.boardMesh)[0];
    const i = hit ? worldToSpace(hit.point.x, hit.point.z) : -1;
    if (i >= 0) {
      const r = spaceRect(i);
      const c = spaceCenter(i);
      this.highlight.scale.set((r.w / TEX) * BOARD_SIZE, (r.h / TEX) * BOARD_SIZE, 1);
      this.highlight.position.set(c.x, BOARD_Y + 0.004, c.z);
      this.highlight.visible = true;
    } else this.highlight.visible = false;
    this.onHover(i, this.mouseClient.x, this.mouseClient.y);
  }

  /** Listener pose for spatial voice. */
  listenerPose() {
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    // In board view, voices still come from your seat, not the camera.
    const pos = this.boardView ? new THREE.Vector3(this.me.x, SEAT_EYE, this.me.z) : this.camera.position.clone();
    return { pos, fwd, up };
  }
}

// ---------------- character preview (menu) ----------------
export class AvatarPreview {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 20);
    this.camera.position.set(0, 1.25, 3.6);
    this.camera.lookAt(0, 0.95, 0);
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#445', 1.3));
    const key = new THREE.DirectionalLight('#ffffff', 1.6);
    key.position.set(2, 3, 3);
    this.scene.add(key);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.8, 40), new THREE.MeshStandardMaterial({ color: '#2a3350' }));
    disc.rotation.x = -Math.PI / 2;
    this.scene.add(disc);
    this.avatar = new Avatar(undefined, { showName: false });
    this.scene.add(this.avatar.group);
    this.token = null;
    this.spin = Math.PI;
    this.drag = null;
    canvas.addEventListener('pointerdown', (e) => { this.drag = e.clientX; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => { if (this.drag !== null) { this.spin += (e.clientX - this.drag) * 0.01; this.drag = e.clientX; } });
    canvas.addEventListener('pointerup', () => { this.drag = null; });
    this.canvas = canvas;
    this.running = true;
    const loop = () => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      this.resize();
      if (this.drag === null) this.spin += 0.006;
      this.avatar.group.rotation.y = this.spin;
      if (this.token) this.token.rotation.y -= 0.02;
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.floor(w * this.renderer.getPixelRatio())) {
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
  }

  set(cfg, image) {
    this.avatar.setConfig(cfg);
    this.avatar.setImage(image);
    if (this.token) this.scene.remove(this.token);
    this.token = createToken(cfg.token, '#ffc107');
    this.token.scale.setScalar(3);
    this.token.position.set(0.75, 0, 0.3);
    this.scene.add(this.token);
  }

  stop() { this.running = false; this.renderer.dispose(); }
}
