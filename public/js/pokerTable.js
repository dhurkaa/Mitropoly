import * as THREE from 'three';
import { Cyl, Ball, TurnedSmooth, Rounded, Cushion } from './geo.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as TX from './textures.js';
import { enhance, surface } from './materials.js';

const TOP = 0.78;
const A = 2.05; // half length (x)
const B = 1.22; // half width (z)
const CARD_W = 0.15;
const CARD_H = 0.21;
const CHIP_COLORS = [[500, '#6a1b9a'], [100, '#212121'], [25, '#2e7d32'], [5, '#c62828'], [1, '#eeeeee']];
const easeOut = (t) => 1 - (1 - t) ** 3;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

const PEEK_ANGLE = 1.05; // how far the inner edge of a card lifts when peeking (radians)
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Matte, glare-free material for cards and chips: no shine, no environment reflections, and the
 * lit colour is capped just under the bloom threshold so lamps never make them glow.
 */
function matte(params) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, envMapIntensity: 0, ...params });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <tonemapping_fragment>', `gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(0.86));
#include <tonemapping_fragment>`);
  };
  m.customProgramCacheKey = () => 'matte-no-bloom';
  return m;
}

const texCache = new Map();
const cardTex = (code) => { if (!texCache.has(code)) texCache.set(code, TX.cardTexture(code)); return texCache.get(code); };

/** Point on the table ellipse for seat k at a fraction of the radius. */
function ellipsePoint(k, scale, offset = 0) {
  const a = Math.PI / 2 + (k * Math.PI) / 4;
  return { x: Math.cos(a) * (A * scale + offset), z: Math.sin(a) * (B * scale + offset), angle: a };
}

export class PokerTable {
  constructor(scene, center) {
    this.center = new THREE.Vector3(center.x, 0, center.z);
    this.root = new THREE.Group();
    this.root.position.copy(this.center);
    scene.add(this.root);
    this.tweens = [];
    this.state = null;
    this.handNo = -1;
    this.boardCount = 0;
    this.cards = new Map(); // key -> mesh
    this.stackKeys = [];
    this.peekOn = Array(8).fill(false);
    this.peekW = Array(8).fill(0);
    this.seats = Array.from({ length: 8 }, (_, k) => {
      const p = ellipsePoint(k, 1, 0.85);
      const yaw = Math.atan2(p.x, p.z); // face the table center
      return { x: center.x + p.x, z: center.z + p.z, yaw };
    });
    this.build();
  }

  build() {
    const r = this.root;
    // Parts that never move are merged into a few meshes (world.js → perf.mergeStatic).
    this.statics = new THREE.Group();
    r.add(this.statics);
    const st = this.statics;
    // Oval shape helper
    const oval = (a, b) => { const s = new THREE.Shape(); s.absellipse(0, 0, a, b, 0, Math.PI * 2, false, 0); return s; };
    const woodMat = new THREE.MeshStandardMaterial({ map: TX.darkWood([3, 3]), roughness: 0.35 });
    const base = new THREE.Mesh(new THREE.ExtrudeGeometry(oval(A + 0.18, B + 0.18), { depth: 0.1, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3, curveSegments: 64 }), woodMat);
    base.rotation.x = -Math.PI / 2;
    base.position.y = TOP - 0.15;
    base.castShadow = base.receiveShadow = true;
    st.add(base);
    // Felt with printed logo
    const feltTex = TX.felt('#1d7a3a', 'MITROPOLY', "TEXAS HOLD'EM");
    const felt = new THREE.Mesh(new THREE.ShapeGeometry(oval(A - 0.05, B - 0.05), 64), new THREE.MeshStandardMaterial({ map: feltTex, roughness: 1 }));
    // ShapeGeometry UVs are in shape units; remap to 0..1
    const uv = felt.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + A) / (2 * A), (uv.getY(i) + B) / (2 * B));
    felt.rotation.x = -Math.PI / 2;
    felt.position.y = TOP + 0.001;
    felt.receiveShadow = true;
    r.add(felt);
    this.feltMat = felt.material;
    // Padded leather rail
    const railTex = TX.leather('#33200f');
    railTex.repeat.set(30, 1.9); // it's 11 m around
    const pts = [];
    for (let i = 0; i < 96; i++) { const a = (i / 96) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * (A + 0.08), 0, Math.sin(a) * (B + 0.08))); }
    const rail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 160, 0.1, 16, true), enhance(surface(new THREE.MeshPhysicalMaterial({ map: railTex, roughness: 0.4, clearcoat: 0.35, clearcoatRoughness: 0.35 })), { noise: 0.3, scale: 24 }));
    rail.position.y = TOP + 0.03;
    rail.scale.y = 0.75;
    rail.castShadow = true;
    r.add(rail);
    // Brass inlay line
    const inlayPts = [];
    for (let i = 0; i <= 96; i++) { const a = (i / 96) * Math.PI * 2; inlayPts.push(new THREE.Vector3(Math.cos(a) * (A - 0.32), 0, Math.sin(a) * (B - 0.3))); }
    const inlay = new THREE.Line(new THREE.BufferGeometry().setFromPoints(inlayPts), new THREE.LineBasicMaterial({ color: '#d4b45a', transparent: true, opacity: 0.6 }));
    inlay.position.y = TOP + 0.003;
    r.add(inlay);
    // Pedestal
    const ped = new THREE.Mesh(TurnedSmooth([[0.62, 0], [0.6, 0.06], [0.46, 0.12], [0.33, 0.22], [0.3, 0.34], [0.36, 0.44], [0.44, 0.5], [0.5, TOP - 0.15]], 36, 40), woodMat);
    ped.position.y = 0;
    ped.castShadow = true;
    st.add(ped);
    const foot = new THREE.Mesh(Cyl(0.9, 1.0, 0.08, 32), woodMat);
    foot.position.y = 0.04;
    st.add(foot);

    // Chairs: tufted leather club chairs
    const leather = enhance(surface(new THREE.MeshStandardMaterial({ map: TX.leather('#4a2717'), roughness: 0.45 })), { noise: 0.35, scale: 24, rim: 0.12 });
    const brass = new THREE.MeshStandardMaterial({ color: '#c9a14a', roughness: 0.25, metalness: 0.9 });
    this.seats.forEach((s) => {
      const g = new THREE.Group();
      const seat = new THREE.Mesh(Cushion(0.66, 0.16, 0.62, { r: 0.06, puff: 0.03 }), leather); seat.position.y = 0.46;
      const back = new THREE.Mesh(Cushion(0.66, 0.75, 0.14, { r: 0.06, puff: 0.025, tufts: { face: 'z', sign: -1, cols: 3, rows: 3, depth: 0.035 } }), leather); back.position.set(0, 0.88, 0.3); back.rotation.x = 0.1;
      const armL = new THREE.Mesh(Cushion(0.12, 0.22, 0.56, { r: 0.055, puff: 0.01 }), leather); armL.position.set(-0.33, 0.62, 0.02);
      const armR = armL.clone(); armR.position.x = 0.33;
      const stem = new THREE.Mesh(Cyl(0.04, 0.04, 0.36, 10), brass); stem.position.y = 0.2;
      const star = new THREE.Mesh(TurnedSmooth([[0, 0], [0.3, 0], [0.31, 0.012], [0.26, 0.032], [0.12, 0.05], [0.055, 0.09], [0.042, 0.13]], 30), brass); star.position.y = 0.005;
      [seat, back, armL, armR, stem, star].forEach((m) => { m.castShadow = true; m.receiveShadow = true; g.add(m); });
      for (let i = 0; i < 6; i++) { const b = new THREE.Mesh(Ball(0.012, 6, 4), brass); b.position.set(-0.2 + (i % 3) * 0.2, 0.75 + Math.floor(i / 3) * 0.25, 0.225); g.add(b); }
      g.position.set(s.x - this.center.x, 0, s.z - this.center.z);
      g.rotation.y = s.yaw;
      st.add(g);
    });

    // Dealer button
    const dbTex = TX.canvasTex(128, 128, (g) => { g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 64, 62, 0, Math.PI * 2); g.fill(); g.fillStyle = '#111'; g.font = '900 70px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('D', 64, 68); });
    this.dealerBtn = new THREE.Mesh(Cyl(0.06, 0.06, 0.02, 24), [matte({ color: '#ddd', roughness: 0.6 }), matte({ map: dbTex, roughness: 0.6 }), matte({ color: '#ddd', roughness: 0.6 })]);
    this.dealerBtn.position.y = TOP + 0.011;
    this.dealerBtn.visible = false;
    this.dealerBtn.castShadow = true;
    r.add(this.dealerBtn);

    // Turn indicator
    this.turnRing = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.25, 72), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.8, 0.4), transparent: true, opacity: 0.8, toneMapped: false, side: THREE.DoubleSide }));
    this.turnRing.rotation.x = -Math.PI / 2;
    this.turnRing.position.y = TOP + 0.004;
    this.turnRing.visible = false;
    r.add(this.turnRing);

    // Deck position (dealer shoe in the middle-left)
    this.deckPos = new THREE.Vector3(-0.85, TOP + 0.03, -0.35);
    const shoe = new THREE.Mesh(Rounded(0.2, 0.08, 0.26, 2, 0.02), new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.3 }));
    shoe.position.copy(this.deckPos).setY(TOP + 0.04);
    r.add(shoe);

    this.chipGroup = new THREE.Group();
    r.add(this.chipGroup);
    this.chipMats = new Map(CHIP_COLORS.map(([v, c]) => [v, matte({ color: c, roughness: 0.75 })]));
    this.chipGeo = Cyl(0.032, 0.032, 0.009, 18);
  }

  collider() {
    return { minX: this.center.x - A - 0.25, maxX: this.center.x + A + 0.25, minZ: this.center.z - B - 0.25, maxZ: this.center.z + B + 0.25 };
  }

  seatSpot(k, scale, offset = 0) {
    const p = ellipsePoint(k, scale, offset);
    return new THREE.Vector3(p.x, TOP, p.z);
  }

  // ---------------- cards ----------------
  makeCard(code) {
    const edge = () => matte({ color: '#eeeeee' });
    const mats = [
      edge(), edge(),
      matte({ map: cardTex(code) }), // +y face
      matte({ map: cardTex('??') }), // -y face (back)
      edge(), edge(),
    ];
    const m = new THREE.Mesh(this.cardGeo || (this.cardGeo = Rounded(CARD_W, 0.003, CARD_H, 2, 0.0012)), mats);
    m.castShadow = true;
    m.userData.code = code;
    this.root.add(m);
    return m;
  }

  setFace(m, code) {
    if (m.userData.code === code) return false;
    m.userData.code = code;
    m.material[2].map = cardTex(code);
    m.material[2].needsUpdate = true;
    return true;
  }

  tween(obj, { to, rotTo, dur = 450, delay = 0, arc = 0.15 }) {
    const now = performance.now();
    this.tweens = this.tweens.filter((t) => t.obj !== obj);
    this.tweens.push({ obj, from: obj.position.clone(), to, rotFrom: obj.quaternion.clone(), rotTo, t0: now + delay, dur, arc });
  }

  clearCards() {
    this.cards.forEach((m) => { this.root.remove(m); m.material.forEach((x) => x.dispose()); });
    this.cards.clear();
    this.tweens = this.tweens.filter((t) => t.obj.parent === this.root && t.obj.userData.chips);
  }

  /**
   * Card orientation: faceUp = +y face up; yaw aligns with the seat. Face-down cards are turned
   * end over end, so when the near edge is lifted for a peek the face reads the right way up.
   */
  cardQuat(faceUp, yaw, tilt = 0) {
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt + (faceUp ? 0 : Math.PI), yaw, 0, 'YXZ'));
  }

  sync(state, myId, fresh) {
    this.state = state;
    const h = state.hand;
    // New hand: clear and deal
    if (!h || state.handNo !== this.handNo) {
      this.clearCards();
      this.boardCount = 0;
    }
    if (h && state.handNo !== this.handNo) {
      this.handNo = state.handNo;
      const order = state.seats.filter((s) => s && s.inHand).map((s) => s.seat);
      let d = 0;
      for (let round = 0; round < 2; round++) {
        order.forEach((k) => {
          const m = this.makeCard('??');
          m.position.copy(this.deckPos);
          m.quaternion.copy(this.cardQuat(false, 0));
          this.cards.set(`h${k}_${round}`, m);
          d += 1;
          m.userData.dealDelay = d * 110;
        });
      }
    }
    if (!h) { this.handNo = state.handNo; this.dealerBtn.visible = false; this.turnRing.visible = false; this.syncChips(state); return; }

    // Hole cards
    const shownDown = Boolean(state.phase === 'showdown' && h.results && !h.results.byFold && (h.results.hands || []).some((x) => x.id === myId));
    state.seats.forEach((s) => {
      if (!s || !s.inHand) return;
      const k = s.seat;
      const mine = s.id === myId;
      [0, 1].forEach((round) => {
        const m = this.cards.get(`h${k}_${round}`);
        if (!m) return;
        if (s.folded) {
          // Mucked: slide to the middle and fade away.
          if (!m.userData.mucked) {
            m.userData.mucked = true;
            this.tween(m, { to: new THREE.Vector3(-0.5 + round * 0.05, TOP + 0.004, 0.1), rotTo: this.cardQuat(false, 0.3), dur: 400 });
            setTimeout(() => { m.visible = false; }, 450);
          }
          return;
        }
        const code = s.hole && s.hole[round];
        const visible = code && code !== '??';
        if (visible) this.setFace(m, code);
        const spot = this.seatSpot(k, mine ? 0.62 : 0.72).add(new THREE.Vector3(...rotate2(round ? 0.085 : -0.085, 0, ellipsePoint(k, 1).angle)));
        spot.y = TOP + 0.003 + round * 0.002;
        const yaw = this.seats[k].yaw;
        // Your own cards stay face down too (hold Space to peek); everyone's turn up at showdown.
        const faceUp = visible && (mine ? shownDown : true);
        const targetQ = this.cardQuat(faceUp, yaw);
        const key = `${spot.x.toFixed(3)},${faceUp}`;
        m.userData.rest = { pos: spot.clone(), quat: targetQ.clone(), seat: k, up: faceUp };
        if (m.userData.placed !== key) {
          m.userData.placed = key;
          this.tween(m, { to: spot, rotTo: targetQ, dur: 420, delay: m.userData.dealDelay || 0, arc: faceUp && m.userData.dealt ? 0.12 : 0.06 });
          m.userData.dealDelay = 0;
          m.userData.dealt = true;
        }
      });
    });

    // Community cards
    h.board.forEach((code, i) => {
      let m = this.cards.get(`b${i}`);
      if (!m) {
        m = this.makeCard(code);
        m.position.copy(this.deckPos);
        m.quaternion.copy(this.cardQuat(false, 0));
        this.cards.set(`b${i}`, m);
        const delay = (i - this.boardCount) * 160;
        this.tween(m, { to: new THREE.Vector3(-0.44 + i * 0.22, TOP + 0.003, -0.12), rotTo: this.cardQuat(true, 0), dur: 520, delay: Math.max(0, delay), arc: 0.18 });
      }
    });
    this.boardCount = h.board.length;

    // Dealer button + turn ring
    if (state.dealer >= 0) {
      const p = this.seatSpot(state.dealer, 0.55);
      const a = ellipsePoint(state.dealer, 1).angle;
      const off = rotate2(0.32, 0, a);
      this.dealerBtn.visible = true;
      this.tween(this.dealerBtn, { to: new THREE.Vector3(p.x + off[0], TOP + 0.011, p.z + off[2]), dur: 500, arc: 0.05 });
    }
    if (h.toActSeat >= 0) {
      const p = this.seatSpot(h.toActSeat, 0.7);
      this.turnRing.position.set(p.x, TOP + 0.004, p.z);
      this.turnRing.visible = true;
    } else this.turnRing.visible = false;

    this.syncChips(state, fresh);
  }

  /** Stacks per seat (bankroll), bets in front, and the pot in the middle. */
  syncChips(state, fresh = []) {
    const h = state.hand;
    const potTotal = h ? h.pot - state.seats.reduce((s, x) => s + (x ? x.bet : 0), 0) : 0;
    const key = JSON.stringify([state.seats.map((s) => s && [s.chips, s.bet]), potTotal, h && h.results && h.results.winners.map((w) => w.seat)]);
    if (key === this.chipKey) return;
    this.chipKey = key;
    // Win animation: pot flies to the winners.
    const win = fresh.find((e) => e.t === 'win');
    if (win && this.potMesh) {
      const pm = this.potMesh;
      this.potMesh = null;
      const w = win.winners[0];
      const target = this.seatSpot(w.seat, 0.5);
      pm.userData.chips = true;
      this.tween(pm, { to: target, dur: 700, delay: 600, arc: 0.3 });
      setTimeout(() => {
        this.chipGroup.remove(pm);
        pm.children.forEach((m) => m.geometry && m.geometry !== this.chipGeo && m.geometry.dispose());
      }, 1500);
    }
    this.chipGroup.children.filter((c) => c !== this.potMesh && !c.userData.flying).forEach((c) => { this.chipGroup.remove(c); c.children.forEach((m) => m.geometry && m.geometry !== this.chipGeo && m.geometry.dispose()); });
    state.seats.forEach((s) => {
      if (!s) return;
      if (s.chips > 0) this.chipGroup.add(this.stack(s.chips, this.seatSpot(s.seat, 0.78).add(new THREE.Vector3(...rotate2(-0.25, 0, ellipsePoint(s.seat, 1).angle))), 4));
      if (s.bet > 0) this.chipGroup.add(this.stack(s.bet, this.seatSpot(s.seat, 0.5), 2));
    });
    if (this.potMesh) { this.chipGroup.remove(this.potMesh); this.potMesh = null; }
    if (potTotal > 0) {
      this.potMesh = this.stack(potTotal, new THREE.Vector3(0, TOP, 0.3), 5);
      this.chipGroup.add(this.potMesh);
    }
  }

  /** Peeking at hole cards: the inner edges of that seat's cards lift up (eased in update). */
  setPeek(seat, on) { if (seat >= 0 && seat < 8) this.peekOn[seat] = Boolean(on); }

  /** Where a seated player's drink stands: on the felt to their right, inside the rail. */
  drinkSpot(k) {
    const p = this.seatSpot(k, 1, -0.3);
    const off = rotate2(-0.5, 0, ellipsePoint(k, 1).angle);
    return new THREE.Vector3(this.center.x + p.x + off[0], TOP + 0.002, this.center.z + p.z + off[2]);
  }

  /** Middle of a seat's hole cards in world space (where the peeking camera looks). */
  cardsWorld(k) {
    return this.seatSpot(k, 0.62).add(this.center).setY(TOP + 0.01);
  }

  updatePeek(dt) {
    for (let k = 0; k < 8; k++) this.peekW[k] += ((this.peekOn[k] ? 1 : 0) - this.peekW[k]) * Math.min(1, dt * 9);
    const busy = new Set(this.tweens.map((tw) => tw.obj));
    this.cards.forEach((m) => {
      const rest = m.userData.rest;
      if (!rest || m.userData.mucked || busy.has(m) || !m.visible) return;
      const w = rest.up ? 0 : this.peekW[rest.seat];
      if (w < 0.002) {
        if (m.userData.lifted) { m.position.copy(rest.pos); m.quaternion.copy(rest.quat); m.userData.lifted = false; }
        return;
      }
      // Rotate about the far short edge so the near edge (towards the player) comes up.
      const seat = this.seats[rest.seat];
      const n = new THREE.Vector3(seat.x - this.center.x - rest.pos.x, 0, seat.z - this.center.z - rest.pos.z).normalize();
      const pivot = rest.pos.clone().addScaledVector(n, -CARD_H / 2);
      const q = new THREE.Quaternion().setFromAxisAngle(n.clone().cross(UP).normalize(), PEEK_ANGLE * w);
      m.position.copy(rest.pos).sub(pivot).applyQuaternion(q).add(pivot);
      m.position.y += 0.003 * w;
      m.quaternion.copy(q).multiply(rest.quat);
      m.userData.lifted = true;
    });
  }

  /** Repaint the felt (room themes). */
  setFelt(color) {
    if (color === this.feltColor) return;
    this.feltColor = color;
    const old = this.feltMat.map;
    this.feltMat.map = TX.felt(color, 'MITROPOLY', "TEXAS HOLD'EM");
    this.feltMat.needsUpdate = true;
    if (old) old.dispose();
  }

  /** Build a stack (several columns) for an amount, by denomination. */
  stack(amount, pos, columns) {
    const g = new THREE.Group();
    g.position.copy(pos);
    let rest = amount;
    let col = 0;
    let placed = 0;
    CHIP_COLORS.forEach(([v]) => {
      let n = Math.floor(rest / v);
      rest -= n * v;
      n = Math.min(n, 20);
      if (!n) return;
      const geos = [];
      for (let i = 0; i < n; i++) {
        const geo = this.chipGeo.clone();
        geo.translate(((col % columns) - (columns - 1) / 2) * 0.072 + (Math.random() - 0.5) * 0.004, 0.0046 + i * 0.0092, Math.floor(col / columns) * 0.072);
        geos.push(geo);
      }
      const mesh = new THREE.Mesh(mergeGeometries(geos), this.chipMats.get(v));
      mesh.castShadow = true;
      g.add(mesh);
      col += 1;
      placed += n;
    });
    g.userData.placed = placed;
    return g;
  }

  update(now, dt = 1 / 60) {
    this.tweens = this.tweens.filter((tw) => {
      if (now < tw.t0) return true;
      const t = Math.min(1, (now - tw.t0) / tw.dur);
      const e = ease(t);
      tw.obj.position.lerpVectors(tw.from, tw.to, e);
      tw.obj.position.y += Math.sin(t * Math.PI) * tw.arc;
      if (tw.rotTo) tw.obj.quaternion.slerpQuaternions(tw.rotFrom, tw.rotTo, easeOut(t));
      return t < 1;
    });
    this.updatePeek(dt);
    if (this.turnRing.visible) {
      const s = 1 + Math.sin(now * 0.006) * 0.08;
      this.turnRing.scale.set(s, s, s);
      this.turnRing.material.opacity = 0.55 + Math.sin(now * 0.006) * 0.3;
    }
  }

  tableCamera(seatYaw) {
    const fwd = new THREE.Vector3(-Math.sin(seatYaw), 0, -Math.cos(seatYaw));
    const pos = this.center.clone().setY(TOP + 2.6).addScaledVector(fwd, -1.7);
    const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.98, seatYaw, 0, 'YXZ'));
    return { pos, quat };
  }
}

/** Rotate a local (x, z) offset so +x runs along the seat's tangent. */
function rotate2(x, y, angle) {
  const t = angle + Math.PI / 2;
  return [Math.cos(t) * x, y, Math.sin(t) * x];
}
