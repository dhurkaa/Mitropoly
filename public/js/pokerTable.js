import NAMES from '/shared/names.js';
import * as THREE from 'three';
import { Cyl, Ball, TurnedSmooth, Rounded, Cushion } from './geo.js';
import * as TX from './textures.js';
import { enhance, surface } from './materials.js';
import { ClubTable, Chips, Label, TOP, CARD, cardQuat, makeCard, setFace } from './clubKit.js';
import { Dealer } from './dealer.js';

const A = 2.05; // half length (x)
const B = 1.22; // half width (z)
const CUT = 1.04; // the dealer's side is straight, this far from the middle (towards −z)
const CARD_W = 0.15;
const CARD_H = 0.21;
const SEATS = 8;
const PEEK_ANGLE = 1.05; // how far the inner edge of a card lifts when peeking (radians)
const UP = new THREE.Vector3(0, 1, 0);

/** Matte material for the button: lamps never make it glow. */
function matte(params) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, envMapIntensity: 0, ...params });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <tonemapping_fragment>', `gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(0.86));
#include <tonemapping_fragment>`);
  };
  m.customProgramCacheKey = () => 'matte-no-bloom';
  return m;
}

/**
 * Where the players sit: evenly around the oval, leaving out the dealer's place in the middle of
 * the far side (angle −90°). Seat 0 is opposite the dealer; seat numbers go round the same way
 * the cards do.
 */
const DEALER_GAP = 2.1; // metres along the chairs
const ANGLES = (() => {
  const at = (a) => [Math.cos(a) * (A + 0.85), Math.sin(a) * (B + 0.85)];
  const N = 1440;
  const along = [0];
  for (let i = 1; i <= N; i++) { const [x0, z0] = at(-Math.PI / 2 + ((i - 1) / N) * Math.PI * 2), [x1, z1] = at(-Math.PI / 2 + (i / N) * Math.PI * 2); along.push(along[i - 1] + Math.hypot(x1 - x0, z1 - z0)); }
  const step = (along[N] - DEALER_GAP) / (SEATS - 1 + 0.25); // a little closer to the dealer's sides than to each other
  const first = (along[N] - step * (SEATS - 1)) / 2;
  return Array.from({ length: SEATS }, (_, k) => {
    const want = first + ((k + SEATS / 2) % SEATS) * step;
    const i = along.findIndex((d) => d >= want);
    return -Math.PI / 2 + (i / N) * Math.PI * 2;
  });
})();

/** Point on the table ellipse for seat k at a fraction of the radius. */
function ellipsePoint(k, scale, offset = 0) {
  const a = ANGLES[k];
  return { x: Math.cos(a) * (A * scale + offset), z: Math.sin(a) * (B * scale + offset), angle: a };
}
/** The oval, straight on the dealer's side. */
const oval = (a, b, cut) => { const s = new THREE.Shape(); const c = Math.asin(cut / b); s.absellipse(0, 0, a, b, Math.PI - c, Math.PI * 2 + c, false, 0); s.closePath(); return s; };
const potAt = (k) => new THREE.Vector3(k ? 0.5 * (k % 2 ? 1 : -1) * Math.ceil(k / 2) : 0, TOP + 0.001, 0.25);

/**
 * The Hold'em table. Its dealer plays every hand live, step by step as the server says
 * (poker.js, ClubTable): shuffle, blinds, deal, sweep the bets, burn and turn, pull in folded
 * hands, turn the cards up and push the pots.
 */
export class PokerTable extends ClubTable {
  constructor(scene, center) {
    super(scene, 'poker', center, { reach: 3 });
    this.cards = new Map(); // h3_0: seat 3's first card; b2: the third board card
    this.handNo = -1;
    this.seats = Array.from({ length: SEATS }, (_, k) => {
      const p = ellipsePoint(k, 1, 0.85);
      return { x: center.x + p.x, z: center.z + p.z, yaw: Math.atan2(p.x, p.z) }; // facing the middle
    });
    this.build();
    this.dealer = new Dealer(scene, { x: center.x, z: center.z - CUT - 0.36, yaw: Math.PI, face: 1 });
  }

  build() {
    const r = this.root;
    const st = this.statics;
    const woodMat = new THREE.MeshStandardMaterial({ map: TX.darkWood([3, 3]), roughness: 0.35 });
    const base = new THREE.Mesh(new THREE.ExtrudeGeometry(oval(A + 0.18, B + 0.18, CUT + 0.06), { depth: 0.1, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3, curveSegments: 64 }), woodMat);
    base.rotation.x = -Math.PI / 2;
    base.position.y = TOP - 0.15;
    base.castShadow = base.receiveShadow = true;
    st.add(base);
    // Felt with printed logo
    const feltTex = TX.felt('#1d7a3a', NAMES.game, "TEXAS HOLD'EM");
    const felt = new THREE.Mesh(new THREE.ShapeGeometry(oval(A - 0.05, B - 0.05, CUT), 64), new THREE.MeshStandardMaterial({ map: feltTex, roughness: 1 }));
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
    const open = Math.asin(CUT / (B + 0.08)); // open where the dealer stands
    for (let i = 0; i <= 96; i++) { const a = -open + (i / 96) * (Math.PI + open * 2); pts.push(new THREE.Vector3(Math.cos(a) * (A + 0.08), 0, Math.sin(a) * (B + 0.08))); }
    const rail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, 0.1, 16), enhance(surface(new THREE.MeshPhysicalMaterial({ map: railTex, roughness: 0.4, clearcoat: 0.35, clearcoatRoughness: 0.35 })), { noise: 0.3, scale: 24 }));
    rail.position.y = TOP + 0.03;
    rail.scale.y = 0.75;
    rail.castShadow = true;
    r.add(rail);
    [pts[0], pts[96]].forEach((p) => { const e = new THREE.Mesh(Ball(0.1, 18, 12), rail.material); e.position.copy(p).setY(TOP + 0.03); e.scale.y = 0.75; e.castShadow = true; st.add(e); });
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

    // The house's side: chip rack, deck, muck and tip box.
    const dark = new THREE.MeshStandardMaterial({ color: '#15161b', roughness: 0.4 });
    const put = (geo, m, x, y, z, cast = true) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = cast; o.receiveShadow = true; st.add(o); return o; };
    this.rack = new THREE.Vector3(0, TOP, -CUT + 0.11);
    put(Rounded(0.62, 0.035, 0.17, 2, 0.012), dark, 0, TOP + 0.012, -CUT + 0.11);
    [['#6a1b9a', 1], ['#23262d', 2], ['#2e7d32', 3], ['#c62828', 3], ['#e8e8e8', 1]].reduce((x, [c, rows]) => {
      const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 });
      for (let i = 0; i < rows; i++) { const q = put(Cyl(0.024, 0.024, 0.14, 14), m, x + i * 0.056, TOP + 0.034, -CUT + 0.11, false); q.rotation.x = Math.PI / 2; }
      return x + rows * 0.056;
    }, -0.252);
    this.deckPos = new THREE.Vector3(-0.44, TOP + 0.02, -CUT + 0.24); // at his right hand
    this.muck = new THREE.Vector3(0.46, TOP + 0.014, -CUT + 0.2);
    [-1, 1].forEach((k) => put(Rounded(0.012, 0.07, 0.23, 2, 0.004), dark, this.muck.x + k * 0.088, TOP + 0.035, this.muck.z));
    put(Rounded(0.17, 0.01, 0.23, 2, 0.004), dark, this.muck.x, TOP + 0.005, this.muck.z);
    this.tipBox = new THREE.Vector3(0.74, TOP + 0.1, -CUT + 0.14);
    put(Rounded(0.13, 0.1, 0.1, 2, 0.012), woodMat, 0.74, TOP + 0.05, -CUT + 0.14);
    put(Rounded(0.055, 0.004, 0.012, 1, 0.001), dark, 0.74, TOP + 0.1015, -CUT + 0.14);
    put(Rounded(0.1, 0.03, 0.004, 1, 0.001), brass, 0.74, TOP + 0.05, -CUT + 0.192);

    // The deck, as two halves for the riffle, and the muck's pile.
    const paper = new THREE.MeshStandardMaterial({ color: '#f1ece2', roughness: 0.85 });
    const pile = (h) => { const m = new THREE.Mesh(Rounded(CARD_W, h, CARD_H, 1, 0.002), paper); m.userData.dynamic = true; m.castShadow = true; r.add(m); return m; };
    this.halves = [-1, 1].map((k) => { const m = pile(0.018); m.userData.k = k; return m; });
    this.used = pile(0.02);
    this.used.visible = false;
    this.restDeck();

    this.chipGroup = new THREE.Group();
    r.add(this.chipGroup);
    this.chips = new Chips(this.chipGroup, 640, 1.33);
    this.potLabels = Array.from({ length: 4 }, () => new Label(this.root, 0.062));
  }

  get lookDown() { return -0.4; }

  collider() {
    return { minX: this.center.x - A - 0.25, maxX: this.center.x + A + 0.25, minZ: this.center.z - B - 0.42, maxZ: this.center.z + B + 0.25 };
  }

  seatSpot(k, scale, offset = 0) {
    const p = ellipsePoint(k, scale, offset);
    return new THREE.Vector3(p.x, TOP, p.z);
  }
  beside(k, scale, side, y = TOP) { return this.seatSpot(k, scale).add(new THREE.Vector3(...rotate2(side, 0, ANGLES[k]))).setY(y); }
  stackSpot(k) { return this.beside(k, 0.8, -0.27, TOP + 0.001); }
  betSpot(k) { return this.seatSpot(k, 0.47).setY(TOP + 0.001); }
  chair(k) { return new THREE.Vector3(this.seats[k].x, 0, this.seats[k].z); }

  // ---------------- cards ----------------
  fresh(key, code, pos = this.deckPos) {
    const hole = key && /^h(\d+)_/.exec(key);
    const m = makeCard(code, hole && this.look ? this.look(Number(hole[1])).back : undefined);
    m.scale.set(CARD_W / CARD.w, 1, CARD_H / CARD.h);
    m.position.copy(pos);
    m.quaternion.copy(cardQuat(false, 0));
    this.root.add(m);
    if (key) this.cards.set(key, m);
    return m;
  }
  clearCards() { this.cards.forEach((m) => m.removeFromParent()); this.cards.clear(); }
  holeSpot(k, n) {
    const mine = k === this.mySeat();
    return this.beside(k, mine ? 0.62 : 0.7, n ? 0.085 : -0.085, TOP + 0.003 + n * 0.002);
  }
  boardSpot(i) { return new THREE.Vector3(-0.44 + i * 0.22, TOP + 0.003, -0.12); }
  /** A hole card at its place. It can be lifted from there (peeking). */
  rest(k, n, up) { const m = this.cards.get(`h${k}_${n}`); if (m) m.userData.rest = { pos: this.holeSpot(k, n), quat: cardQuat(up, this.seats[k].yaw), seat: k, up }; return m; }
  toMuck(m, dur, delay = 0) {
    m.userData.rest = null;
    this.tween(m, { to: this.muck.clone().setY(TOP + 0.05), rotTo: cardQuat(false, 0.1), dur, delay, arc: 0.03, spin: 0.8, done: () => { m.removeFromParent(); this.showUsed(this.usedN + 1); } });
  }
  showUsed(n) { this.usedN = n; this.used.visible = n > 0; const h = Math.min(0.06, n * 0.0016); this.used.scale.y = Math.max(0.05, h / 0.02); this.used.position.set(this.muck.x, TOP + 0.011 + h / 2, this.muck.z); }
  restDeck() { this.riffle = null; this.halves.forEach((m, i) => { m.visible = true; m.position.copy(this.deckPos).setY(TOP + 0.0095 + i * 0.018); m.rotation.set(0, 0, 0); }); }

  // ---------------- one step ----------------
  play(ev, ms) {
    const D = this.dealer;
    const snd = (name, at, o = {}) => this.onSound(name, this.world(at), o);
    const who = ev.seat !== undefined ? this.person(ev.seat) : null;
    if (ev.say) D.talk(ev.say);
    switch (ev.t) {
      case 'shuffle': {
        this.handNo = ev.hand;
        this.sweepTable(Math.min(500, ms));
        this.turnRing.visible = false;
        this.moveButton(ev.dealer, 500);
        D.watch(null);
        D.do('shuffle', ms);
        this.riffle = { t0: performance.now(), ms };
        (ev.quick ? [0] : [0, 0.35, 0.65]).forEach((f) => snd('shuffle', this.deckPos, { delay: (ms * f) / 1000 }));
        // The screens let go of the last hand.
        if (this.state) this.onView({ ...this.state, phase: 'dealing', hand: null, seats: this.state.seats.map((s) => s && { ...s, inHand: false, hole: null, bet: 0, last: null }) });
        break;
      }
      case 'blind':
        D.do('point', Math.max(450, ms), this.chair(ev.seat));
        this.bet(ev, ms, who);
        snd('chips', this.betSpot(ev.seat), { count: 3 });
        break;
      case 'deal': {
        const n = ev.seats.length * 2;
        const gap = Math.max(20, (ms - 300) / n);
        for (let i = 0; i < n; i++) {
          const k = ev.seats[i % ev.seats.length];
          const round = Math.floor(i / ev.seats.length);
          this.fresh(`h${k}_${round}`, '??');
          const m = this.rest(k, round, false);
          this.tween(m, { to: m.userData.rest.pos, rotTo: m.userData.rest.quat, dur: Math.min(380, gap * 3 + 120), delay: i * gap, arc: 0.05, spin: 1.8 });
          snd('deal', this.seatSpot(k, 0.7), { delay: (i * gap) / 1000 });
          if (i % 2 === 0) setTimeout(() => D.do('deal', Math.max(260, gap * 2), this.chair(k)), i * gap);
        }
        break;
      }
      case 'turn':
        this.ring(ev.seat);
        D.watch(this.chair(ev.seat));
        break;
      case 'chips':
        this.bet(ev, 380, who);
        snd('chips', this.betSpot(ev.seat), { count: Math.round(Math.log2(Math.max(4, ev.amount)) - 1) });
        break;
      case 'act': {
        this.turnRing.visible = false;
        D.watch(this.chair(ev.seat));
        if (ev.action === 'Check') { snd('knock', this.seatSpot(ev.seat, 0.85)); if (who) who.play('hit', 0.8); }
        if (ev.action === 'Fold') {
          D.do('pull', Math.max(600, ms), this.chair(ev.seat));
          [0, 1].forEach((n) => { const key = `h${ev.seat}_${n}`; const m = this.cards.get(key); if (m) { this.cards.delete(key); this.toMuck(m, Math.max(300, ms * 0.8), n * 50); } });
          snd('deal', this.seatSpot(ev.seat, 0.7));
        }
        break;
      }
      case 'collect':
        D.do('sweep', ms);
        for (let k = 0; k < SEATS; k++) this.chips.move(`b${k}`, potAt(0), ms * 0.7, true, (k % 4) * 30);
        setTimeout(() => this.showPots(ev.pots), ms * 0.72);
        snd('chips', potAt(0), { count: 7, delay: ms / 3000 });
        break;
      case 'burn': {
        this.turnRing.visible = false;
        D.do('sweep', Math.max(450, ms));
        this.toMuck(this.fresh(null, '??'), ms * 0.85);
        snd('deal', this.deckPos);
        break;
      }
      case 'board': {
        const from = ev.board.length === 3 ? 0 : ev.board.length - 1;
        D.do('deal', Math.max(500, ms));
        ev.board.slice(from).forEach((code, n) => {
          const i = from + n;
          const m = this.fresh(`b${i}`, code);
          // The flop lands as one pile and is spread with one sweep.
          this.tween(m, { to: this.boardSpot(from), rotTo: cardQuat(true, 0), dur: ms * 0.5, delay: n * 40, arc: 0.14, done: i > from ? () => this.tween(m, { to: this.boardSpot(i), dur: ms * 0.35, arc: 0.004 }) : null });
          snd('deal', this.boardSpot(i), { delay: n * 0.1 });
        });
        if (from === 0) setTimeout(() => D.do('sweep', ms * 0.5), ms * 0.5);
        break;
      }
      case 'show':
        D.do('point', Math.max(600, ms * 0.8), this.chair(ev.seat));
        this.turnUp(ev.seat, ev.cards, ms * 0.5);
        snd('deal', this.seatSpot(ev.seat, 0.7));
        break;
      case 'pot': {
        D.do('push', Math.max(700, ms * 0.7), this.chair(ev.to[0].seat));
        this.raise(ev.cards || []);
        this.potLabels[Math.min(3, ev.k)].set('');
        this.chips.remove(`p${ev.k}`);
        ev.to.forEach((w, i) => {
          this.chips.set(`w${ev.k}_${w.seat}`, w.amount, this.beside(w.seat, 0.66, -0.3, TOP + 0.001), { from: potAt(ev.k), dur: ms * 0.55, columns: 4, delay: i * 120 });
          const p = this.person(w.seat);
          if (p) setTimeout(() => p.play('chipsHome', 1.2), ms * 0.55);
          setTimeout(() => this.chips.move(`w${ev.k}_${w.seat}`, this.stackSpot(w.seat), 320, true), ms * 0.72);
        });
        snd('chips', potAt(ev.k), { count: 10 });
        if (ev.clap) { setTimeout(() => D.do('slowclap', 1900), ms * 0.75); snd('cheer', this.rack, { gain: 0.5 }); }
        break;
      }
      default: break;
    }
  }

  /** Chips from somebody's stack to the line in front of them. */
  bet({ seat, bet, amount, stack }, ms, who) {
    this.chips.set(`b${seat}`, bet || amount, this.betSpot(seat), { from: this.stackSpot(seat), dur: Math.min(420, ms), columns: 2 });
    this.chips.set(`s${seat}`, stack, this.stackSpot(seat), { columns: 4 });
    if (who) who.play('chipsIn', 0.9);
  }
  ring(k) { const p = this.seatSpot(k, 0.7); this.turnRing.position.set(p.x, TOP + 0.004, p.z); this.turnRing.visible = true; }
  moveButton(k, dur) {
    if (k < 0) return;
    const to = this.beside(k, 0.55, 0.32, TOP + 0.011);
    if (!this.dealerBtn.visible) { this.dealerBtn.visible = true; dur = 0; }
    if (to.distanceToSquared(this.dealerBtn.position) > 1e-5) this.tween(this.dealerBtn, { to, dur, arc: 0.05 });
  }
  /** Everything from the last hand goes away. */
  sweepTable(dur) {
    this.cards.forEach((m) => this.tween(m, { to: this.deckPos, rotTo: cardQuat(false, 0), dur, arc: 0.03, done: () => m.removeFromParent() }));
    this.cards.clear();
    this.showUsed(0);
    for (let k = 0; k < SEATS; k++) this.chips.remove(`b${k}`);
    this.showPots([]);
  }
  showPots(pots) {
    for (let i = 0; i < SEATS; i++) { if (pots[i]) { const old = this.chips.stacks.get(`p${i}`); if (!old || old.amount !== pots[i]) this.chips.set(`p${i}`, pots[i], potAt(i), { columns: 4 }); } else this.chips.remove(`p${i}`); }
    this.potLabels.forEach((l, i) => {
      l.set(pots[i] && pots.length > 1 ? `${i ? (pots.length > 2 ? `Side pot ${i}` : 'Side pot') : 'Main pot'} ${pots[i]}` : '', i ? '#9fd4ff' : '#ffe08a');
      l.sprite.position.copy(potAt(i)).add(new THREE.Vector3(0, 0.015, 0.11));
    });
  }
  turnUp(k, codes, dur) {
    codes.forEach((code, n) => {
      if (!this.cards.has(`h${k}_${n}`)) this.fresh(`h${k}_${n}`, code, this.holeSpot(k, n));
      const m = this.rest(k, n, true);
      setFace(m, code);
      this.tween(m, { to: m.userData.rest.pos, rotTo: m.userData.rest.quat, dur, delay: n * 60, arc: 0.12 });
    });
  }
  /** The board cards that make the winning hand move up a little. */
  raise(codes) { for (let i = 0; i < 5; i++) { const m = this.cards.get(`b${i}`); if (m) this.tween(m, { to: this.boardSpot(i).add(new THREE.Vector3(0, 0, codes.includes(m.userData.code) ? 0.045 : 0)), dur: 260, arc: 0 }); } }

  // ---------------- as it is now ----------------
  layout(s, instant) {
    const h = s.hand;
    if (instant) { this.clearCards(); this.tweens = []; this.restDeck(); this.showUsed(0); this.chips.clear(); }
    this.handNo = s.handNo;
    s.seats.forEach((p, k) => {
      const keys = [0, 1].map((n) => `h${k}_${n}`);
      if (!h || !p || !p.inHand || p.folded) { keys.forEach((key) => { const m = this.cards.get(key); if (m && !this.moving(m)) { m.removeFromParent(); this.cards.delete(key); } }); return; }
      const shown = s.phase === 'showdown' && !h.results.byFold;
      keys.forEach((key, n) => {
        const code = p.hole && p.hole[n];
        if (!this.cards.has(key)) this.fresh(key, '??', this.holeSpot(k, n));
        const m = this.rest(k, n, shown); // your own stay face down too: hold Space to peek
        if (code) setFace(m, code);
        if (!this.moving(m)) { m.position.copy(m.userData.rest.pos); m.quaternion.copy(m.userData.rest.quat); }
      });
    });
    const board = h ? h.board : [];
    for (let i = 0; i < 5; i++) {
      const m = this.cards.get(`b${i}`);
      if (!board[i]) { if (m) { m.removeFromParent(); this.cards.delete(`b${i}`); } } else {
        const q = m || this.fresh(`b${i}`, board[i], this.boardSpot(i));
        if (!m) q.quaternion.copy(cardQuat(true, 0));
        else if (!this.moving(q) && s.phase === 'playing') q.position.copy(this.boardSpot(i));
      }
    }
    this.moveButton(h ? s.dealer : -1, 400);
    if (!h) this.dealerBtn.visible = false;
    if (h && h.toActSeat >= 0) { this.ring(h.toActSeat); this.dealer.watch(this.chair(h.toActSeat)); } else this.turnRing.visible = false;
    s.seats.forEach((p, k) => {
      const set = (key, n, at, columns) => { const old = this.chips.stacks.get(key); if (!n) this.chips.remove(key); else if (!old || (old.amount !== n && !old.dur)) this.chips.set(key, n, at, { columns }); };
      set(`s${k}`, p ? p.chips : 0, this.stackSpot(k), 4);
      set(`b${k}`, p ? p.bet : 0, this.betSpot(k), 2);
    });
    this.showPots(h && s.phase === 'playing' ? h.pots || [] : []);
  }

  /** A tip: the chip goes from the player's stack to the box, and the dealer knocks on the table. */
  tip(seat, amount) {
    this.chips.set(`tip${performance.now()}`, amount, this.tipBox, { from: this.stackSpot(seat), dur: 900, gone: true });
    const who = this.person(seat);
    if (who) who.play('chipsIn', 0.9);
    setTimeout(() => { this.dealer.do('tap', 900); this.dealer.talk('Thank you!'); this.onSound('knock', this.world(this.tipBox), {}); this.onSay('Thank you!', { small: true }); }, 850);
  }
  setLook(name) { this.dealer.setLook(name); }

  /** Where a seated player's drink stands: on the felt to their right, inside the rail. */
  drinkSpot(k) {
    const p = this.seatSpot(k, 1, -0.3);
    const off = rotate2(-0.5, 0, ANGLES[k]);
    return new THREE.Vector3(this.center.x + p.x + off[0], TOP + 0.002, this.center.z + p.z + off[2]);
  }

  /** Middle of a seat's hole cards in world space (where the peeking camera looks). */
  cardsWorld(k) {
    return this.seatSpot(k, 0.62).add(this.center).setY(TOP + 0.01);
  }

  /** Peeking at hole cards: the inner edges of that seat's cards lift up. */
  updatePeek() {
    this.cards.forEach((m) => {
      const rest = m.userData.rest;
      if (!rest || this.moving(m)) return;
      const w = rest.up ? 0 : this.peeks.get(rest.seat) || 0;
      if (w < 0.003) {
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
    this.feltMat.map = TX.felt(color, NAMES.game, "TEXAS HOLD'EM");
    this.feltMat.needsUpdate = true;
    if (old) old.dispose();
  }

  update(now, dt = 1 / 60) {
    super.update(now, dt);
    this.updatePeek();
    if (this.riffle) {
      const t = (now - this.riffle.t0) / 1000;
      const beat = Math.sin(t * 7);
      const mid = this.rack.z + 0.26;
      this.halves.forEach((m) => {
        const apart = Math.max(0, beat) * 0.09 + 0.004;
        m.position.set(m.userData.k * apart, TOP + 0.014 + Math.max(0, -beat) * 0.02, mid);
        m.rotation.set(0, m.userData.k * Math.max(0, beat) * 0.35, m.userData.k * Math.max(0, beat) * 0.22);
      });
      if (now > this.riffle.t0 + this.riffle.ms * 0.94) this.restDeck();
    }
    if (this.turnRing.visible) {
      const s = 1 + Math.sin(now * 0.006) * 0.08;
      this.turnRing.scale.set(s, s, s);
      this.turnRing.material.opacity = 0.55 + Math.sin(now * 0.006) * 0.3;
    }
    this.dealer.update(dt, now, this.queue.length > 0);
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
