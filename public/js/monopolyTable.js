import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createToken } from './avatar.js';
import * as TX from './textures.js';
import {
  paintBoard, BOARD_SIZE, tokenSpot, houseSpots, ownerSpot, spaceCenter, worldToSpace, spaceRect, TEX, CORNER, CELL,
} from './boardLayout.js';

export const TABLE_TOP = 0.78;
const TABLE_HALF = 2.7;
const SEAT_DIST = 3.25;
const BOARD_LOCAL_Y = TABLE_TOP + 0.012;

// BoxGeometry material order: +x, -x, +y, -y, +z, -z
const DIE_FACES = [3, 4, 1, 6, 2, 5];
const FACE_UP = {
  1: new THREE.Euler(0, 0, 0), 6: new THREE.Euler(Math.PI, 0, 0),
  2: new THREE.Euler(-Math.PI / 2, 0, 0), 5: new THREE.Euler(Math.PI / 2, 0, 0),
  3: new THREE.Euler(0, 0, Math.PI / 2), 4: new THREE.Euler(0, 0, -Math.PI / 2),
};
const easeOut = (t) => 1 - (1 - t) ** 3;

function dieFace(n) {
  return TX.canvasTex(128, 128, (g) => {
    g.fillStyle = '#fafafa'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#c62828';
    const P = { 1: [[64, 64]], 2: [[34, 34], [94, 94]], 3: [[30, 30], [64, 64], [98, 98]], 4: [[34, 34], [94, 34], [34, 94], [94, 94]], 5: [[32, 32], [96, 32], [64, 64], [32, 96], [96, 96]], 6: [[34, 28], [94, 28], [34, 64], [94, 64], [34, 100], [94, 100]] }[n];
    P.forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 13, 0, Math.PI * 2); g.fill(); });
  });
}

export class MonopolyTable {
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
  }

  buildTable(renderer) {
    const r = this.root;
    const wood = new THREE.MeshStandardMaterial({ map: TX.darkWood([2, 2]), roughness: 0.35, metalness: 0.05 });
    const top = new THREE.Mesh(new RoundedBoxGeometry(TABLE_HALF * 2, 0.1, TABLE_HALF * 2, 4, 0.04), wood);
    top.position.y = TABLE_TOP - 0.05;
    top.castShadow = top.receiveShadow = true;
    r.add(top);
    const felt = new THREE.Mesh(new THREE.BoxGeometry(TABLE_HALF * 2 - 0.36, 0.012, TABLE_HALF * 2 - 0.36), new THREE.MeshStandardMaterial({ map: TX.fabric('#1b5e20', [6, 6]), roughness: 1 }));
    felt.position.y = TABLE_TOP;
    felt.receiveShadow = true;
    r.add(felt);
    // Apron + turned legs
    [[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(([x, z]) => {
      const ap = new THREE.Mesh(new THREE.BoxGeometry(x ? 0.06 : TABLE_HALF * 2 - 0.5, 0.16, z ? 0.06 : TABLE_HALF * 2 - 0.5), wood);
      ap.position.set(x * (TABLE_HALF - 0.28), TABLE_TOP - 0.17, z * (TABLE_HALF - 0.28));
      r.add(ap);
    });
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([x, z]) => {
      const pts = [[0.07, 0], [0.09, 0.05], [0.05, 0.12], [0.045, 0.35], [0.075, 0.45], [0.05, 0.55], [0.06, TABLE_TOP - 0.1], [0, TABLE_TOP - 0.1]].map(([a, b]) => new THREE.Vector2(a, b));
      const leg = new THREE.Mesh(new THREE.LatheGeometry(pts, 16), wood);
      leg.position.set(x * (TABLE_HALF - 0.3), 0, z * (TABLE_HALF - 0.3));
      leg.castShadow = true;
      r.add(leg);
    });

    const boardTex = new THREE.CanvasTexture(paintBoard(document.createElement('canvas'), this.board));
    boardTex.colorSpace = THREE.SRGBColorSpace;
    boardTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    this.boardMesh = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_SIZE, BOARD_SIZE), new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.75, envMapIntensity: 0.4 }));
    this.boardMesh.rotation.x = -Math.PI / 2;
    this.boardMesh.position.y = this.boardY;
    this.boardMesh.receiveShadow = true;
    r.add(this.boardMesh);
    // Board edge (gives it thickness)
    const edge = new THREE.Mesh(new THREE.BoxGeometry(BOARD_SIZE + 0.02, 0.01, BOARD_SIZE + 0.02), new THREE.MeshStandardMaterial({ color: '#1b1b1b' }));
    edge.position.y = this.boardY - 0.006;
    r.add(edge);

    this.objects = new THREE.Group();
    r.add(this.objects);

    this.highlight = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#ffeb3b', transparent: true, opacity: 0.3, depthWrite: false }));
    this.highlight.rotation.x = -Math.PI / 2;
    this.highlight.visible = false;
    r.add(this.highlight);

    // Money trays + card decks on the table rim for flavour
    const bills = ['#f8f8f8', '#f8bbd0', '#fff59d', '#a5d6a7', '#90caf9', '#ffcc80', '#ce93d8'];
    bills.forEach((c, i) => {
      const stack = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.015 + i * 0.002, 0.08), new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }));
      stack.position.set(-0.6 + i * 0.2, TABLE_TOP + 0.01, TABLE_HALF - 0.12);
      r.add(stack);
    });
  }

  buildChairs() {
    const wood = new THREE.MeshStandardMaterial({ color: '#4e2f1c', roughness: 0.5 });
    const cushion = new THREE.MeshStandardMaterial({ map: TX.leather('#7a1d1d'), roughness: 0.55 });
    this.seats.forEach((seat) => {
      const chair = new THREE.Group();
      const seatMesh = new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.07, 0.6, 2, 0.02), wood);
      seatMesh.position.y = 0.42;
      const pad = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.08, 0.54, 3, 0.035), cushion);
      pad.position.y = 0.48;
      const back = new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.9, 0.08, 2, 0.03), wood);
      back.position.set(0, 0.9, 0.3);
      back.rotation.x = 0.08;
      const backPad = new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.55, 0.05, 3, 0.02), cushion);
      backPad.position.set(0, 0.95, 0.26);
      backPad.rotation.x = 0.08;
      chair.add(seatMesh, pad, back, backPad);
      [[-0.27, -0.26], [0.27, -0.26], [-0.27, 0.26], [0.27, 0.26]].forEach(([x, z]) => {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.022, 0.42, 8), wood);
        leg.position.set(x, 0.21, z);
        chair.add(leg);
      });
      chair.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
      chair.position.set(seat.x - this.center.x, 0, seat.z - this.center.z);
      chair.rotation.y = seat.yaw;
      this.root.add(chair);
    });
  }

  buildDice() {
    const mats = DIE_FACES.map((n) => new THREE.MeshStandardMaterial({ map: dieFace(n), roughness: 0.3 }));
    this.dice = [0, 1].map((k) => {
      const d = new THREE.Mesh(new RoundedBoxGeometry(0.15, 0.15, 0.15, 3, 0.025), mats);
      d.castShadow = true;
      d.position.set(k ? 0.15 : -0.15, this.boardY + 0.075, 0);
      d.userData.anim = null;
      this.root.add(d);
      return d;
    });
  }

  /** World-space AABB for collisions. */
  collider() {
    return { minX: this.center.x - TABLE_HALF, maxX: this.center.x + TABLE_HALF, minZ: this.center.z - TABLE_HALF, maxZ: this.center.z + TABLE_HALF };
  }

  sound(name, localPos, opts) {
    if (this.onSound) this.onSound(name, this.root.localToWorld(localPos.clone()), opts);
  }

  // ---------------- dice ----------------
  /** getHand: () => world Vector3 of the roller's hand (or null). Returns when the dice settle. */
  rollDice(values, getHand, avatar) {
    const now = performance.now();
    const shakeMs = getHand ? 900 : 0;
    if (avatar) avatar.play('shake', shakeMs / 1000 + 0.1);
    const toLocal = (v) => this.root.worldToLocal(v.clone());
    this.dice.forEach((d, k) => {
      const end = new THREE.Vector3((k ? 0.2 : -0.2) + (Math.random() - 0.5) * 0.5, this.boardY + 0.075, (Math.random() - 0.5) * 0.5);
      const finalQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI * 2)
        .multiply(new THREE.Quaternion().setFromEuler(FACE_UP[values[k]]));
      d.userData.anim = {
        t0: now, shakeMs, flyMs: 1100, k, end, finalQ, avatar,
        getHand: getHand ? () => { const h = getHand(); return h ? toLocal(h) : null; } : null,
        spin: new THREE.Vector3(8 + Math.random() * 10, Math.random() * 10, 8 + Math.random() * 10),
        start: null,
        nextRattle: 0,
        hits: [[0.45, 1], [0.75, 0.5], [1, 0.22]], // [time fraction, strength] of each board contact
      };
    });
    this.busyUntil = Math.max(this.busyUntil, now + shakeMs + 1150);
    return this.busyUntil;
  }

  updateDice(now) {
    this.dice.forEach((d) => {
      const an = d.userData.anim;
      if (!an) return;
      const el = now - an.t0;
      if (el < an.shakeMs && an.getHand) {
        // In the hand: rattle around the palm.
        const h = an.getHand();
        if (h) {
          d.position.copy(h).add(new THREE.Vector3((an.k ? 0.04 : -0.04) + Math.sin(el * 0.05 + an.k) * 0.02, Math.sin(el * 0.07) * 0.02, Math.cos(el * 0.06) * 0.02));
          d.scale.setScalar(0.7);
          d.rotation.set(el * 0.02, el * 0.017 + an.k, el * 0.023);
          if (an.k === 0 && el >= an.nextRattle) {
            this.sound('diceRattle', d.position);
            an.nextRattle = el + 90 + Math.random() * 70;
          }
        }
        return;
      }
      if (!an.start) {
        an.start = d.position.clone();
        if (!an.getHand) an.start.set(0, this.boardY + 1.2, 0);
        if (an.avatar && an.shakeMs) an.avatar.play('throw', 0.55);
      }
      const t = Math.min(1, (el - an.shakeMs) / an.flyMs);
      d.scale.setScalar(0.7 + 0.3 * Math.min(1, t * 3));
      // Horizontal: ease out; vertical: thrown arc + two decaying bounces.
      const e = easeOut(t);
      d.position.x = an.start.x + (an.end.x - an.start.x) * e;
      d.position.z = an.start.z + (an.end.z - an.start.z) * e;
      let y;
      if (t < 0.45) { const u = t / 0.45; y = an.start.y + (an.end.y - an.start.y) * u + Math.sin(u * Math.PI) * 0.35; }
      else if (t < 0.75) { const u = (t - 0.45) / 0.3; y = an.end.y + Math.sin(u * Math.PI) * 0.12; }
      else { const u = (t - 0.75) / 0.25; y = an.end.y + Math.sin(u * Math.PI) * 0.035; }
      d.position.y = Math.max(an.end.y, y);
      while (an.hits.length && t >= an.hits[0][0]) {
        const [, strength] = an.hits.shift();
        this.sound('diceHit', d.position, { strength, delay: an.k * 0.025 });
      }
      if (t < 1) {
        const rem = 1 - easeOut(t);
        d.rotation.set(an.spin.x * rem, an.spin.y * rem, an.spin.z * rem);
        d.quaternion.slerp(an.finalQ, easeOut(Math.max(0, (t - 0.55) / 0.45)));
      } else {
        d.quaternion.copy(an.finalQ);
        d.scale.setScalar(1);
        d.userData.anim = null;
      }
    });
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
      const marker = new THREE.Mesh(new THREE.BoxGeometry(cellW * 0.85, 0.012, 0.035), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.4 }));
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
            const hotel = new THREE.Mesh(new RoundedBoxGeometry(0.15, 0.07, 0.07, 2, 0.008), hotelMat);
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

  update(now) {
    this.updateDice(now);
    this.updateTokens(now);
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
