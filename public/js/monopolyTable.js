import * as THREE from 'three';
import { TurnedSmooth, Box, Rounded, Cushion } from './geo.js';
import { createToken } from './avatar.js';
import { mergeStatic } from './perf.js';
import * as TX from './textures.js';
import PD from '/shared/progressData.js';
import { enhance, surface } from './materials.js';
import { simulateThrow } from './dicePhysics.js';
import {
  paintBoard, loadBoardImages, BOARD_SIZE, tokenSpot, houseSpots, ownerSpot, spaceCenter, worldToSpace, spaceRect, TEX, CORNER, CELL,
} from './boardLayout.js';

export const TABLE_TOP = 0.78;
const TABLE_HALF = 2.7;
const SEAT_DIST = 3.25;
const BOARD_LOCAL_Y = TABLE_TOP + 0.012;
const DIE_SIZE = 0.15;
const DICE_WALL = BOARD_SIZE / 2 - 0.1; // dice bounce off the board's edge

// BoxGeometry material order: +x, -x, +y, -y, +z, -z
const DIE_FACES = [3, 4, 1, 6, 2, 5];
const FACE_UP = {
  1: new THREE.Euler(0, 0, 0), 6: new THREE.Euler(Math.PI, 0, 0),
  2: new THREE.Euler(-Math.PI / 2, 0, 0), 5: new THREE.Euler(Math.PI / 2, 0, 0),
  3: new THREE.Euler(0, 0, Math.PI / 2), 4: new THREE.Euler(0, 0, -Math.PI / 2),
};

/** Bill denominations and colours for the cash piles in front of each seat. */
const BILLS = [[500, '#ffb74d'], [100, '#fff176'], [50, '#90caf9'], [20, '#a5d6a7'], [10, '#f8bbd0'], [5, '#ce93d8'], [1, '#f5f5f5']];

function wrapText(g, text, maxW) {
  const words = String(text || '').split(/\s+/);
  const lines = [];
  let line = '';
  words.forEach((w) => {
    const next = line ? `${line} ${w}` : w;
    if (g.measureText(next).width > maxW && line) { lines.push(line); line = w; } else line = next;
  });
  if (line) lines.push(line);
  return lines;
}

function dieFace(n, a = '#fafafa', b = '#c62828') {
  return TX.canvasTex(128, 128, (g) => {
    g.fillStyle = a; g.fillRect(0, 0, 128, 128);
    g.fillStyle = b;
    const P = { 1: [[64, 64]], 2: [[34, 34], [94, 94]], 3: [[30, 30], [64, 64], [98, 98]], 4: [[34, 34], [94, 34], [34, 94], [94, 94]], 5: [[32, 32], [96, 32], [64, 64], [32, 96], [96, 96]], 6: [[34, 28], [94, 28], [34, 64], [94, 64], [34, 100], [94, 100]] }[n];
    P.forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 13, 0, Math.PI * 2); g.fill(); });
  });
}

export class MonopolyTable {
  /** Board texture size; phones with little memory use 1024 (world.js). */
  static boardPixels = 2048;

  constructor(scene, board, center, renderer) {
    this.board = board;
    this.center = new THREE.Vector3(center.x, 0, center.z);
    this.root = new THREE.Group();
    this.root.position.copy(this.center);
    scene.add(this.root);
    this.boardY = BOARD_LOCAL_Y;
    this.tokens = new Map();
    this.propKey = '';
    this.busyUntil = 0;
    this.animEndsAt = 0;
    this.game = null;
    this.onSound = null; // (name, worldPos, opts) => void

    // Seats (world space): two per side.
    this.seats = [
      [-1.2, SEAT_DIST], [1.2, SEAT_DIST], [-SEAT_DIST, -1.2], [-SEAT_DIST, 1.2],
      [1.2, -SEAT_DIST], [-1.2, -SEAT_DIST], [SEAT_DIST, 1.2], [SEAT_DIST, -1.2],
    ].map(([x, z]) => {
      const dx = Math.abs(x) > Math.abs(z) ? -Math.sign(x) : 0;
      const dz = Math.abs(z) > Math.abs(x) ? -Math.sign(z) : 0;
      return { x: center.x + x, z: center.z + z, yaw: Math.atan2(-dx, -dz) };
    });

    this.buildTable(renderer);
    this.buildChairs();
    this.buildDice();
    this.buildCash();
    this.cards3d = []; // Chance / Community Chest cards drawn in the air
  }

  // ---------------- cash in front of each seat ----------------
  /** Bill piles on the rim in front of every seat: they grow and shrink with the player's cash. */
  buildCash() {
    const geo = new THREE.BoxGeometry(0.15, 1, 0.075);
    geo.translate(0, 0.5, 0);
    this.billGeo = geo;
    this.billMats = BILLS.map(([, c]) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 }));
    this.cash = this.seats.map((seat) => {
      const g = new THREE.Group();
      const lx = seat.x - this.center.x;
      const lz = seat.z - this.center.z;
      if (Math.abs(lz) > Math.abs(lx)) g.position.set(lx, TABLE_TOP, Math.sign(lz) * 2.43);
      else g.position.set(Math.sign(lx) * 2.43, TABLE_TOP, lz);
      g.rotation.y = seat.yaw;
      const piles = BILLS.map((b, i) => {
        const m = new THREE.Mesh(geo, this.billMats[i]);
        m.position.set((i - (BILLS.length - 1) / 2) * 0.11, 0, (i % 2) * 0.02);
        m.rotation.y = (i % 3 - 1) * 0.06;
        m.scale.y = 0.0001;
        m.visible = false;
        m.castShadow = true;
        g.add(m);
        return { m, h: 0, target: 0 };
      });
      g.visible = false;
      this.root.add(g);
      return { g, piles };
    });
  }

  /** entries: [{ seat, cash }] for seated players in the game (others' piles are cleared). */
  syncCash(entries) {
    const bySeat = new Map(entries.map((e) => [e.seat, e]));
    this.cash.forEach((c, seat) => {
      const e = bySeat.get(seat);
      c.g.visible = Boolean(e);
      let rest = e ? Math.max(0, Math.floor(e.cash)) : 0;
      BILLS.forEach(([v], i) => {
        const n = Math.floor(rest / v);
        rest -= n * v;
        c.piles[i].target = n ? 0.004 + Math.min(40, n) * 0.0021 : 0;
      });
    });
  }

  updateCash(dt) {
    const k = Math.min(1, dt * 5);
    this.cash.forEach((c) => {
      if (!c.g.visible) return;
      c.piles.forEach((p) => {
        p.h += (p.target - p.h) * k;
        if (Math.abs(p.target - p.h) < 0.0002) p.h = p.target;
        p.m.visible = p.h > 0.0008;
        p.m.scale.y = Math.max(0.0001, p.h);
      });
    });
  }

  // ---------------- Chance / Community Chest in 3D ----------------
  /** The card rises from the board, flips over above it facing you, hangs there, then sinks away. */
  showCard3D({ deck, text, who }) {
    const chance = deck === 'chance';
    const W = 0.95, H = 0.6;
    const face = TX.canvasTex(640, 404, (g, w, h) => {
      const grad = g.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, chance ? '#ffd08a' : '#c4ecff');
      grad.addColorStop(1, chance ? '#ff9f1c' : '#4fc3f7');
      g.fillStyle = grad;
      g.beginPath(); g.roundRect(0, 0, w, h, 34); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 6;
      g.beginPath(); g.roundRect(14, 14, w - 28, h - 28, 26); g.stroke();
      g.fillStyle = '#1a1a1a';
      g.textAlign = 'center';
      g.font = '700 44px Fredoka, "Segoe UI", sans-serif';
      g.fillText(chance ? '? CHANCE ?' : 'COMMUNITY CHEST', w / 2, 76);
      g.font = '500 26px Inter, "Segoe UI", sans-serif';
      g.fillStyle = 'rgba(0,0,0,0.6)';
      if (who) g.fillText(`${who} drew:`, w / 2, 120);
      g.fillStyle = '#111';
      g.font = '600 36px Inter, "Segoe UI", sans-serif';
      const lines = wrapText(g, text, w - 90);
      const y0 = 150 + Math.max(0, (h - 190 - lines.length * 46) / 2);
      lines.slice(0, 5).forEach((l, i) => g.fillText(l, w / 2, y0 + 30 + i * 46));
    });
    const back = TX.canvasTex(320, 202, (g, w, h) => {
      g.fillStyle = chance ? '#ff9f1c' : '#29b6f6';
      g.beginPath(); g.roundRect(0, 0, w, h, 18); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.9)';
      g.font = '700 110px Fredoka, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(chance ? '?' : '$', w / 2, h / 2 + 6);
    });
    const group = new THREE.Group();
    const mk = (map, flip) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map, transparent: true, toneMapped: false }));
      if (flip) m.rotation.y = Math.PI;
      group.add(m);
      return m;
    };
    const f = mk(face, false);
    const b = mk(back, true);
    // Lying on the board where the decks are painted (Chance one side, Chest the other).
    const start = new THREE.Vector3(chance ? 0.8 : -0.8, this.boardY + 0.02, chance ? 0.8 : -0.8);
    group.position.copy(start);
    group.scale.setScalar(0.4);
    this.root.add(group);
    this.cards3d.forEach((c) => { c.t0 = Math.min(c.t0, performance.now() - 4400); }); // a new card: the old one leaves
    this.cards3d.push({ group, mats: [f.material, b.material], start, t0: performance.now() });
  }

  updateCards3d(now, camera) {
    if (!this.cards3d.length) return;
    const camWorld = camera ? camera.getWorldPosition(new THREE.Vector3()) : this.root.localToWorld(new THREE.Vector3(0, 3, 3));
    const camLocal = this.root.worldToLocal(camWorld.clone());
    this.cards3d = this.cards3d.filter((c) => {
      const t = (now - c.t0) / 1000;
      const up = Math.min(1, t / 0.6);
      const e = 1 - (1 - up) ** 3;
      const hover = new THREE.Vector3(0, this.boardY + 0.75, 0);
      // Hang a little towards the viewer so it reads well from any seat.
      const toCam = camLocal.clone().sub(hover).setY(0);
      if (toCam.lengthSq() > 0.01) hover.addScaledVector(toCam.normalize(), 0.35);
      const pos = c.start.clone().lerp(hover, e);
      pos.y += Math.sin(t * 1.6) * 0.012 * up;
      const leave = THREE.MathUtils.clamp((t - 4.4) / 0.6, 0, 1);
      pos.y -= leave * 0.5;
      c.group.position.copy(pos);
      c.group.scale.setScalar(0.4 + 0.6 * e);
      c.group.lookAt(camWorld);
      // Face down first, flips to face you between 0.35 s and 0.95 s.
      const flip = THREE.MathUtils.clamp((t - 0.35) / 0.6, 0, 1);
      const ef = flip < 0.5 ? 2 * flip * flip : 1 - (-2 * flip + 2) ** 2 / 2;
      c.group.rotateY(Math.PI * (1 - ef));
      c.mats.forEach((m) => { m.opacity = 1 - leave; });
      if (leave >= 1) {
        this.root.remove(c.group);
        c.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
        return false;
      }
      return true;
    });
  }

  buildTable(renderer) {
    const r = this.root;
    const st = this.statics = new THREE.Group(); // merged by world.js (perf.mergeStatic)
    r.add(st);
    const wood = new THREE.MeshStandardMaterial({ map: TX.darkWood([2, 2]), roughness: 0.35, metalness: 0.05 });
    const top = new THREE.Mesh(Rounded(TABLE_HALF * 2, 0.1, TABLE_HALF * 2, 4, 0.04), wood);
    top.position.y = TABLE_TOP - 0.05;
    top.castShadow = top.receiveShadow = true;
    st.add(top);
    const felt = new THREE.Mesh(Box(TABLE_HALF * 2 - 0.36, 0.012, TABLE_HALF * 2 - 0.36), new THREE.MeshStandardMaterial({ map: TX.fabric('#1b5e20', [6, 6]), roughness: 1 }));
    felt.position.y = TABLE_TOP;
    felt.receiveShadow = true;
    r.add(felt);
    this.feltMat = felt.material;
    // Apron + turned legs
    [[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(([x, z]) => {
      const ap = new THREE.Mesh(Box(x ? 0.06 : TABLE_HALF * 2 - 0.5, 0.16, z ? 0.06 : TABLE_HALF * 2 - 0.5), wood);
      ap.position.set(x * (TABLE_HALF - 0.28), TABLE_TOP - 0.17, z * (TABLE_HALF - 0.28));
      st.add(ap);
    });
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([x, z]) => {
      const pts = [[0.07, 0], [0.09, 0.05], [0.05, 0.12], [0.045, 0.35], [0.075, 0.45], [0.05, 0.55], [0.06, TABLE_TOP - 0.1], [0, TABLE_TOP - 0.1]].map(([a, b]) => new THREE.Vector2(a, b));
      const leg = new THREE.Mesh(TurnedSmooth(pts.map((p) => [p.x, p.y]), 20, 48), wood);
      leg.position.set(x * (TABLE_HALF - 0.3), 0, z * (TABLE_HALF - 0.3));
      leg.castShadow = true;
      st.add(leg);
    });

    this.boardCanvas = document.createElement('canvas');
    const boardTex = new THREE.CanvasTexture(TX.capCanvas(paintBoard(this.boardCanvas, this.board), MonopolyTable.boardPixels));
    boardTex.colorSpace = THREE.SRGBColorSpace;
    boardTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    this.boardMesh = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_SIZE, BOARD_SIZE), new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.75, envMapIntensity: 0.4 }));
    this.boardMesh.rotation.x = -Math.PI / 2;
    this.boardMesh.position.y = this.boardY;
    this.boardMesh.receiveShadow = true;
    r.add(this.boardMesh);
    // Board edge (gives it thickness)
    const edge = new THREE.Mesh(Box(BOARD_SIZE + 0.02, 0.01, BOARD_SIZE + 0.02), new THREE.MeshStandardMaterial({ color: '#1b1b1b' }));
    edge.position.y = this.boardY - 0.006;
    st.add(edge);

    this.objects = new THREE.Group();
    r.add(this.objects);

    this.highlight = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#ffeb3b', transparent: true, opacity: 0.3, depthWrite: false }));
    this.highlight.rotation.x = -Math.PI / 2;
    this.highlight.visible = false;
    r.add(this.highlight);

    // Money trays + card decks on the table rim for flavour
    const bills = ['#f8f8f8', '#f8bbd0', '#fff59d', '#a5d6a7', '#90caf9', '#ffcc80', '#ce93d8'];
    bills.forEach((c, i) => {
      const stack = new THREE.Mesh(Box(0.16, 0.015 + i * 0.002, 0.08), new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }));
      stack.position.set(-0.6 + i * 0.2, TABLE_TOP + 0.01, TABLE_HALF - 0.12);
      st.add(stack);
    });
  }

  buildChairs() {
    const wood = new THREE.MeshStandardMaterial({ map: TX.darkWood([1, 1]), color: new THREE.Color('#ffd9b8').multiplyScalar(1.9), roughness: 0.45 });
    const cushion = enhance(surface(new THREE.MeshStandardMaterial({ map: TX.leather('#7a1d1d'), roughness: 0.55 })), { noise: 0.35, scale: 24, rim: 0.12 });
    this.seats.forEach((seat) => {
      const chair = new THREE.Group();
      const seatMesh = new THREE.Mesh(Rounded(0.62, 0.07, 0.6, 2, 0.02), wood);
      seatMesh.position.y = 0.42;
      const pad = new THREE.Mesh(Cushion(0.56, 0.08, 0.54, { r: 0.035, puff: 0.035 }), cushion);
      pad.position.y = 0.48;
      const back = new THREE.Mesh(Rounded(0.62, 0.9, 0.08, 2, 0.03), wood);
      back.position.set(0, 0.9, 0.3);
      back.rotation.x = 0.08;
      const backPad = new THREE.Mesh(Cushion(0.48, 0.55, 0.05, { r: 0.022, puff: 0.03, tufts: { face: 'z', sign: -1, cols: 3, rows: 3, depth: 0.03 } }), cushion);
      backPad.position.set(0, 0.95, 0.26);
      backPad.rotation.x = 0.08;
      chair.add(seatMesh, pad, back, backPad);
      [[-0.27, -0.26], [0.27, -0.26], [-0.27, 0.26], [0.27, 0.26]].forEach(([x, z]) => {
        const leg = new THREE.Mesh(TurnedSmooth([[0, 0], [0.018, 0], [0.024, 0.03], [0.019, 0.07], [0.021, 0.2], [0.032, 0.3], [0.024, 0.34], [0.034, 0.38], [0.034, 0.42]], 12, 24), wood);
        leg.position.set(x, 0, z);
        chair.add(leg);
      });
      chair.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
      chair.position.set(seat.x - this.center.x, 0, seat.z - this.center.z);
      chair.rotation.y = seat.yaw;
      this.root.add(chair);
      mergeStatic(chair); // one by one, so chairs out of view still aren't drawn
    });
  }

  /** The dice of whoever rolls (the locker); made once for each kind. */
  dieMats(id = PD.DEFAULTS.dice) {
    const made = this.dieSets = this.dieSets || {};
    const c = PD.cosmetic(id) || PD.cosmetic(PD.DEFAULTS.dice);
    if (!made[c.id]) made[c.id] = DIE_FACES.map((n) => new THREE.MeshStandardMaterial({ map: c.id === PD.DEFAULTS.dice ? dieFace(n) : dieFace(n, c.look.a, c.look.b), roughness: 0.3 }));
    return made[c.id];
  }

  buildDice() {
    const mats = this.dieMats();
    this.dice = [0, 1].map((k) => {
      const d = new THREE.Mesh(Rounded(DIE_SIZE, DIE_SIZE, DIE_SIZE, 3, 0.025), mats);
      d.castShadow = true;
      d.position.set(k ? 0.15 : -0.15, this.boardY + 0.075, 0);
      this.root.add(d);
      return d;
    });
  }

  /** Repaint the felt (room themes). */
  setFelt(color) {
    if (color === this.feltColor) return;
    this.feltColor = color;
    const old = this.feltMat.map;
    this.feltMat.map = TX.fabric(color, [6, 6]);
    this.feltMat.needsUpdate = true;
    if (old) old.dispose();
  }

  /** World-space AABB for collisions. */
  /**
   * Put another board on the table (a custom board picked before the game, or the game's own when
   * you join): repaint the board texture, pictures included, once they've loaded.
   */
  async setBoard(board) {
    this.board = board;
    const seq = (this.boardSeq = (this.boardSeq || 0) + 1);
    const images = await loadBoardImages(board);
    if (seq !== this.boardSeq) return; // a newer board arrived meanwhile
    // On phones the picture is scaled down (and the big canvas emptied), so hand the texture the new one.
    this.boardMesh.material.map.image = TX.capCanvas(paintBoard(this.boardCanvas, board, images), MonopolyTable.boardPixels);
    this.boardMesh.material.map.needsUpdate = true;
  }

  collider() {
    return { minX: this.center.x - TABLE_HALF, maxX: this.center.x + TABLE_HALF, minZ: this.center.z - TABLE_HALF, maxZ: this.center.z + TABLE_HALF };
  }

  sound(name, localPos, opts) {
    if (this.onSound) this.onSound(name, this.root.localToWorld(localPos.clone()), opts);
  }

  // ---------------- dice ----------------
  /**
   * The roller shakes the dice in their hand, then throws. The throw is a rigid-body
   * simulation (dicePhysics.js) worked out up front, so we know how long it lasts, and it
   * lands on the values the server rolled. getHand: () => world Vector3 of the roller's hand
   * (or null for a bonus roll). Returns when the dice settle.
   */
  rollDice(values, getHand, avatar) {
    const mats = this.dieMats(avatar && avatar.look && avatar.look.dice);
    this.dice.forEach((d) => { d.material = mats; });
    const now = performance.now();
    const shakeMs = getHand ? 900 : 0;
    if (avatar) avatar.play('shake', shakeMs / 1000 + 0.1);
    const hand = getHand ? () => { const h = getHand(); return h ? this.root.worldToLocal(h.clone()) : null; } : null;
    // Start the simulated throw where the hand is, pulled in over the board.
    const h0 = (hand && hand()) || new THREE.Vector3(0, this.boardY + 1.0, 0);
    const lim = DICE_WALL - 0.25;
    const base = new THREE.Vector3(
      THREE.MathUtils.clamp(h0.x, -lim, lim),
      Math.max(h0.y + 0.15, this.boardY + 0.35),
      THREE.MathUtils.clamp(h0.z, -lim, lim),
    );
    const from = [base.clone().add(new THREE.Vector3(-0.06, 0, 0)), base.clone().add(new THREE.Vector3(0.06, 0.03, 0))];
    const target = new THREE.Vector3((Math.random() - 0.5) * 0.6, this.boardY, (Math.random() - 0.5) * 0.6);
    const sim = simulateThrow({ from, target, values, floor: this.boardY, wall: DICE_WALL, size: DIE_SIZE });
    this.roll = { t0: now, shakeMs, hand, avatar, sim, hitIdx: 0, lastHit: -1, nextRattle: 0, released: null };
    this.busyUntil = Math.max(this.busyUntil, now + shakeMs + sim.duration + 150);
    return this.busyUntil;
  }

  updateDice(now) {
    const r = this.roll;
    if (!r) return;
    const el = now - r.t0;
    if (el < r.shakeMs && r.hand) {
      // In the hand: rattle around the palm.
      const h = r.hand();
      if (h) {
        this.dice.forEach((d, k) => {
          d.position.copy(h).add(new THREE.Vector3((k ? 0.04 : -0.04) + Math.sin(el * 0.05 + k) * 0.02, Math.sin(el * 0.07) * 0.02, Math.cos(el * 0.06) * 0.02));
          d.scale.setScalar(0.7);
          d.rotation.set(el * 0.02, el * 0.017 + k, el * 0.023);
        });
        if (el >= r.nextRattle) {
          this.sound('diceRattle', this.dice[0].position);
          r.nextRattle = el + 90 + Math.random() * 70;
        }
      }
      return;
    }
    const { frames, hits } = r.sim;
    if (!r.released) {
      // Release: the recorded flight starts over the board, so ease each die out of the hand.
      r.released = now;
      r.offsets = this.dice.map((d, k) => (r.hand ? d.position.clone().sub(frames[k][0].p) : new THREE.Vector3()));
      if (r.avatar && r.shakeMs) r.avatar.play('throw', 0.55);
      this.sound('whoosh', this.dice[0].position);
    }
    const t = (now - r.released) / 1000;
    const last = frames[0].length - 1;
    const ft = t * 60;
    const f = Math.min(last, Math.floor(ft));
    const frac = Math.min(1, ft - f);
    const w = Math.max(0, 1 - t / 0.25) ** 2;
    this.dice.forEach((d, k) => {
      const a = frames[k][f];
      const b = frames[k][Math.min(f + 1, last)];
      d.position.lerpVectors(a.p, b.p, frac).addScaledVector(r.offsets[k], w);
      d.quaternion.slerpQuaternions(a.q, b.q, frac);
      d.scale.setScalar(0.7 + 0.3 * Math.min(1, t * 4));
    });
    while (r.hitIdx < hits.length && hits[r.hitIdx].t <= t) {
      const hit = hits[r.hitIdx++];
      if (hit.t - r.lastHit > 0.035) {
        const at = this.dice[0].position.clone().lerp(this.dice[1].position, 0.5);
        this.sound('diceHit', at, { strength: 0.3 + hit.strength * 0.7 });
        r.lastHit = hit.t;
      }
    }
    if (f >= last) {
      this.dice.forEach((d) => d.scale.setScalar(1));
      this.roll = null;
    }
  }

  // ---------------- game sync ----------------
  /** getAvatar(pid) -> Avatar | null. Returns estimated time when all animations finish. */
  sync(state, fresh, animate, getAvatar) {
    this.game = state;
    if (!state) {
      this.tokens.forEach((t) => this.objects.remove(t.obj));
      this.tokens.clear();
      this.syncProperties({ props: [] }, new Map());
      return 0;
    }
    state.players.forEach((gp) => {
      let tok = this.tokens.get(gp.id);
      if (!tok) {
        const av = getAvatar(gp.id);
        const obj = createToken(av ? av.cfg.token : 'car', gp.color);
        obj.scale.setScalar(1.15);
        this.objects.add(obj);
        tok = { obj, queue: [], anim: null };
        this.tokens.set(gp.id, tok);
        this.placeToken(gp.id, tok, gp.pos, gp.inJail);
      }
      tok.obj.visible = !gp.bankrupt;
    });
    const now = performance.now();
    let end = now;
    if (animate) {
      fresh.forEach((ev) => {
        if (ev.t === 'dice') {
          const av = ev.bonus ? null : getAvatar(ev.pid);
          end = Math.max(end, this.rollDice(ev.dice, av ? () => av.handWorld('R') : null, av));
        }
        if (ev.t === 'move') {
          const tok = this.tokens.get(ev.pid);
          if (tok) tok.queue.push(ev);
          const steps = ev.direct ? 1 : ((ev.to - ev.from + 40) % 40);
          end = Math.max(end, this.busyUntil) + (ev.direct ? 700 : steps * 170 + 250);
        }
      });
    }
    state.players.forEach((gp) => {
      const tok = this.tokens.get(gp.id);
      tok.target = { space: gp.pos, jail: gp.inJail };
      if (!tok.anim && !tok.queue.length) this.placeToken(gp.id, tok, gp.pos, gp.inJail);
    });
    if (!animate && state.dice) this.dice.forEach((d, k) => d.quaternion.setFromEuler(FACE_UP[state.dice[k]]));
    this.syncProperties(state, new Map(state.players.map((p) => [p.id, p.color])));
    this.animEndsAt = Math.max(this.animEndsAt, end);
    return end;
  }

  slotFor(pid, space, jail) {
    const same = this.game.players.filter((p) => !p.bankrupt && p.pos === space && p.inJail === jail);
    const k = same.findIndex((p) => p.id === pid);
    return k < 0 ? 7 : k;
  }

  placeToken(pid, tok, space, jail) {
    const spot = tokenSpot(space, this.slotFor(pid, space, jail), jail);
    tok.obj.position.set(spot.x, this.boardY, spot.z);
    tok.obj.rotation.y = -(spaceRect(space).side * Math.PI) / 2;
  }

  syncProperties(state, colorOf) {
    const key = JSON.stringify(state.props);
    if (key === this.propKey) return;
    this.propKey = key;
    const keep = new Set([...this.tokens.values()].map((t) => t.obj));
    [...this.objects.children].forEach((o) => { if (!keep.has(o)) { this.objects.remove(o); o.traverse((c) => c.geometry && c.geometry.dispose()); } });
    const cellW = (CELL / TEX) * BOARD_SIZE;
    const cellH = (CORNER / TEX) * BOARD_SIZE;
    const houseMat = new THREE.MeshStandardMaterial({ color: '#2e7d32', roughness: 0.4 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#1b5e20', roughness: 0.4 });
    const hotelMat = new THREE.MeshStandardMaterial({ color: '#c62828', roughness: 0.4 });
    state.props.forEach((p, i) => {
      if (!p || !p.owner) return;
      const o = ownerSpot(i);
      const col = colorOf.get(p.owner) || '#fff';
      const marker = new THREE.Mesh(Box(cellW * 0.85, 0.012, 0.035), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.4 }));
      marker.position.set(o.x, this.boardY + 0.006, o.z);
      marker.rotation.y = -o.rot;
      this.objects.add(marker);
      if (p.mortgaged) {
        const c = spaceCenter(i);
        const side = spaceRect(i).side;
        const shade = new THREE.Mesh(new THREE.PlaneGeometry(side % 2 ? cellH : cellW, side % 2 ? cellW : cellH), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.45, depthWrite: false }));
        shade.rotation.x = -Math.PI / 2;
        shade.position.set(c.x, this.boardY + 0.002, c.z);
        this.objects.add(shade);
      }
      if (p.houses > 0) {
        houseSpots(i, p.houses).forEach((h) => {
          const g = new THREE.Group();
          if (p.houses === 5) {
            const hotel = new THREE.Mesh(Rounded(0.15, 0.07, 0.07, 2, 0.008), hotelMat);
            hotel.position.y = 0.035;
            g.add(hotel);
          } else {
            const body = new THREE.Mesh(Box(0.055, 0.045, 0.055), houseMat);
            body.position.y = 0.0225;
            const roof = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.035, 4), roofMat);
            roof.position.y = 0.062;
            roof.rotation.y = Math.PI / 4;
            g.add(body, roof);
          }
          g.traverse((c) => { c.castShadow = true; });
          g.position.set(h.x, this.boardY, h.z);
          g.rotation.y = -(spaceRect(i).side * Math.PI) / 2;
          this.objects.add(g);
        });
      }
    });
  }

  updateTokens(now) {
    this.tokens.forEach((tok, pid) => {
      if (!tok.anim && tok.queue.length && now >= this.busyUntil) {
        const ev = tok.queue.shift();
        const steps = [];
        if (ev.direct) steps.push(ev.to);
        else { let s = ev.from; while (s !== ev.to) { s = (s + 1) % 40; steps.push(s); } }
        tok.anim = { steps, idx: 0, t0: now, from: tok.obj.position.clone(), hop: ev.direct ? 650 : 170 };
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
      tok.obj.position.y = this.boardY + Math.sin(t * Math.PI) * (an.hop > 300 ? 0.5 : 0.09);
      if (t >= 1) {
        this.sound('tokenTap', tok.obj.position, { big: an.hop > 300 });
        an.idx += 1;
        an.from = tok.obj.position.clone();
        an.t0 = now;
        if (an.idx >= an.steps.length) {
          tok.anim = null;
          if (!tok.queue.length && tok.target) this.placeToken(pid, tok, tok.target.space, tok.target.jail);
        }
      }
    });
  }

  /** True while dice or tokens are still showing the last roll. */
  isBusy() {
    if (this.roll || performance.now() < this.busyUntil) return true;
    for (const t of this.tokens.values()) if (t.anim || t.queue.length) return true;
    return false;
  }

  update(now, dt = 1 / 60, camera = null) {
    this.updateDice(now);
    this.updateTokens(now);
    this.updateCash(dt);
    this.updateCards3d(now, camera);
  }

  /** Overhead view of the board from the side of a given seat yaw. */
  boardCamera(seatYaw) {
    const fwd = new THREE.Vector3(-Math.sin(seatYaw), 0, -Math.cos(seatYaw));
    // Below the lamp shade, angled so the whole board fits.
    const pos = this.center.clone().setY(this.boardY + 3.0).addScaledVector(fwd, -2.3);
    const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.917, seatYaw, 0, 'YXZ'));
    return { pos, quat };
  }

  hoverSpace(raycaster) {
    const hit = raycaster.intersectObject(this.boardMesh)[0];
    if (!hit) { this.highlight.visible = false; return -1; }
    const local = this.root.worldToLocal(hit.point.clone());
    const i = worldToSpace(local.x, local.z);
    if (i >= 0) {
      const r = spaceRect(i);
      const c = spaceCenter(i);
      this.highlight.scale.set((r.w / TEX) * BOARD_SIZE, (r.h / TEX) * BOARD_SIZE, 1);
      this.highlight.position.set(c.x, this.boardY + 0.004, c.z);
      this.highlight.visible = true;
    } else this.highlight.visible = false;
    return i;
  }
}
