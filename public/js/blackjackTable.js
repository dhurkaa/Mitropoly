import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Cyl, Rounded, TurnedSmooth } from './geo.js';
import * as TX from './textures.js';
import { ClubTable, Chips, Label, Sign, TOP, CARD, CHIPS, cardQuat, makeCard, setFace, chair, wood, brass, hide, turnGlow } from './clubKit.js';
import { Dealer } from './dealer.js';

const R = 1.5;          // the round side of the table
const BACK = 0.16;      // the straight side, past the middle of the arc
const ARC = 0.6;        // the middle of the arc, from the table's own middle (towards the dealer)
const STEP = (25 * Math.PI) / 180;
const SEATS = 7;
const BET_AT = 1.16;
const CARDS_AT = 0.84;

/** Total of the cards lying on the table, for the little signs: { n, soft }. */
export function sum(codes) {
  let n = 0;
  let aces = 0;
  codes.forEach((c) => { const r = c[0]; if (r === 'A') { aces += 1; n += 11; } else n += 'TJQK'.includes(r) ? 10 : Number(r); });
  while (n > 21 && aces) { n -= 10; aces -= 1; }
  return { n, soft: aces > 0 };
}

/**
 * The Blackjack table: a half moon with seven places, and a dealer on the straight side who does
 * everything by hand: shuffle, cut, deal, peek, draw, pay and clear, step by step as the server
 * says (blackjack.js), so everybody sees the same card at the same moment.
 */
export class BlackjackTable extends ClubTable {
  constructor(scene, center, { look } = {}) {
    super(scene, 'blackjack', center, { reach: 3 });
    this.radius = R;
    this.drinkAt = 1.36;
    this.seats = Array.from({ length: SEATS }, (_, k) => {
      const yaw = Math.PI - (k - 3) * STEP; // seat 0 is on the dealer's left: first base
      return { x: center.x + Math.sin(yaw) * 2.05, z: center.z + ARC + Math.cos(yaw) * 2.05, yaw };
    });
    this.hands = [];   // on the felt: { seat, key, cards: [mesh], label, bet }
    this.house = [];   // the dealer's cards
    this.minmax = null;
    this.build();
    this.dealer = new Dealer(scene, { x: center.x, z: center.z + ARC + 0.52, yaw: 0, face: 0, look });
  }

  collider() { return { minX: this.center.x - R - 0.04, maxX: this.center.x + R + 0.04, minZ: this.center.z + ARC - R - 0.04, maxZ: this.center.z + ARC + 0.78 }; }

  spot(k, out, side = 0, y = TOP) {
    const { yaw } = this.seats[k];
    return new THREE.Vector3(Math.sin(yaw) * out + Math.cos(yaw) * side, y, ARC + Math.cos(yaw) * out - Math.sin(yaw) * side);
  }

  build() {
    const st = this.statics;
    const W = wood('#8a6a55');
    const gold = brass();
    const half = (r, back) => {
      const s = new THREE.Shape();
      const a = Math.asin(back / r);
      s.absarc(0, -ARC, r, -a, Math.PI + a, false);
      s.closePath();
      return s;
    };
    const add = (geo, m, x, y, z, rx = 0, ry = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, 0); o.castShadow = o.receiveShadow = true; st.add(o); return o; };
    add(new THREE.ExtrudeGeometry(half(R + 0.03, BACK + 0.03), { depth: 0.07, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 3, curveSegments: 56 }), W, 0, TOP - 0.091, 0, -Math.PI / 2);
    // The felt, with the rules printed on it.
    const geo = new THREE.ShapeGeometry(half(R - 0.05, BACK), 64);
    const p = geo.attributes.position;
    const uv = geo.attributes.uv;
    // Read from the players' side: their left is +x, and the dealer is up.
    for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 - p.getX(i) / (2 * R), (-(p.getY(i) + ARC) + R) / (R + BACK + 0.02));
    const felt = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: this.feltTexture(), roughness: 1, envMapIntensity: 0.1 }));
    felt.rotation.x = -Math.PI / 2;
    felt.position.y = TOP + 0.0006;
    felt.receiveShadow = true;
    this.root.add(felt);
    // Padded rail round the players' side.
    const pts = [];
    const a0 = Math.asin(BACK / R);
    for (let i = 0; i <= 60; i++) { const a = -a0 + (i / 60) * (Math.PI + a0 * 2); pts.push(new THREE.Vector3(Math.cos(a) * (R + 0.015), 0, ARC - Math.sin(a) * (R + 0.015))); }
    const rail = add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.062, 12), hide('#2a1512'), 0, TOP + 0.008, 0);
    rail.scale.y = 0.8;
    // Legs: two turned columns.
    [-0.75, 0.75].forEach((x) => { add(TurnedSmooth([[0.2, 0], [0.19, 0.05], [0.1, 0.12], [0.085, 0.3], [0.12, 0.5], [0.16, TOP - 0.09]], 24, 26), W, x, 0, 0.1); add(Cyl(0.27, 0.29, 0.05, 28), W, x, 0.025, 0.1); });
    add(Rounded(1.5, 0.08, 0.1, 2, 0.02), W, 0, 0.24, 0.1);

    // The house's side: chip tray, shoe, discard holder, tip box.
    this.tray = new THREE.Vector3(0, TOP, ARC + 0.03);
    add(Rounded(0.72, 0.035, 0.16, 2, 0.012), new THREE.MeshStandardMaterial({ color: '#15161b', roughness: 0.4 }), 0, TOP + 0.012, ARC + 0.03);
    const row = Cyl(0.024, 0.024, 0.0066, 14);
    row.rotateX(Math.PI / 2);
    const byColor = new Map();
    for (let i = 0; i < 12; i++) {
      const c = CHIPS[[0, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 0][i]][1];
      for (let j = 0; j < 17; j++) { const g = row.clone(); g.translate(-0.33 + i * 0.06, TOP + 0.034, ARC - 0.03 + j * 0.0072); if (!byColor.has(c)) byColor.set(c, []); byColor.get(c).push(g); }
    }
    byColor.forEach((list, c) => add(mergeGeometries(list), new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 }), 0, 0, 0).castShadow = false);
    this.shoe = new THREE.Vector3(0.68, TOP + 0.075, ARC - 0.16); // on the dealer's right hand side
    const dark = new THREE.MeshStandardMaterial({ color: '#101116', roughness: 0.3 });
    const s = add(Rounded(0.15, 0.11, 0.3, 3, 0.02), dark, 0.72, TOP + 0.056, ARC - 0.03, 0, 0.5);
    s.scale.z = 1;
    add(Rounded(0.118, 0.012, 0.05, 2, 0.004), new THREE.MeshStandardMaterial({ color: '#f4f2ea', roughness: 0.8 }), 0.645, TOP + 0.03, ARC - 0.165, 0.5, 0.5);
    this.discard = new THREE.Vector3(-0.72, TOP + 0.02, ARC - 0.03);
    [-1, 1].forEach((k) => add(Rounded(0.012, 0.1, 0.18, 2, 0.004), new THREE.MeshStandardMaterial({ color: '#c33', roughness: 0.2, transparent: true, opacity: 0.55 }), -0.72 + k * 0.068, TOP + 0.05, ARC - 0.03));
    add(Rounded(0.148, 0.01, 0.19, 2, 0.004), dark, -0.72, TOP + 0.006, ARC - 0.03);
    this.usedPile = new THREE.Mesh(Rounded(CARD.w, 0.1, CARD.h, 1, 0.002), new THREE.MeshStandardMaterial({ color: '#efe9e0', roughness: 0.85 }));
    this.usedPile.userData.dynamic = true;
    this.usedPile.visible = false;
    this.root.add(this.usedPile);
    this.tipBox = new THREE.Vector3(-0.98, TOP + 0.1, ARC + 0.03);
    add(Rounded(0.13, 0.1, 0.1, 2, 0.012), W, -0.98, TOP + 0.05, ARC + 0.03);
    add(Rounded(0.055, 0.004, 0.012, 1, 0.001), dark, -0.98, TOP + 0.1015, ARC + 0.03);
    add(Rounded(0.1, 0.03, 0.004, 1, 0.001), gold, -0.98, TOP + 0.05, ARC - 0.022);

    // The table's limits on a small stand.
    this.limits = new Sign(0.24, 0.15, { px: 384, glow: 0.8 });
    this.limits.mesh.position.set(1.06, TOP + 0.105, ARC - 0.06);
    this.limits.mesh.rotation.set(-0.12, Math.PI + 0.45, 0, 'YXZ');
    this.root.add(this.limits.mesh);
    add(Rounded(0.25, 0.018, 0.07, 2, 0.006), gold, 1.06, TOP + 0.012, ARC - 0.055, 0, 0.45);

    const mats = { soft: hide('#4a1b20'), metal: gold };
    this.seats.forEach((seat) => { const c = chair('club', mats); c.position.set(seat.x - this.center.x, 0, seat.z - this.center.z); c.rotation.y = seat.yaw; st.add(c); });

    // Two half decks for the shuffle, and the yellow cut card.
    const paper = new THREE.MeshStandardMaterial({ color: '#f1ece2', roughness: 0.85 });
    this.halves = [-1, 1].map((k) => { const m = new THREE.Mesh(Rounded(CARD.w, 0.085, CARD.h, 1, 0.002), paper); m.userData.dynamic = true; m.visible = false; m.userData.k = k; this.root.add(m); return m; });
    this.cutCard = new THREE.Mesh(Rounded(CARD.w * 1.06, 0.002, CARD.h * 1.04, 1, 0.001), new THREE.MeshStandardMaterial({ color: '#f5c518', roughness: 0.6 }));
    this.cutCard.visible = false;
    this.cutCard.userData.dynamic = true;
    this.root.add(this.cutCard);

    this.glow = turnGlow(0.15);
    this.root.add(this.glow);
    this.chips = new Chips(this.root, 360);
    this.houseLabel = new Label(this.root, 0.085);
  }

  feltTexture() {
    return TX.canvasTex(1536, 860, (g, W, H) => {
      const k = W / (2 * R); // pixels per metre
      const cx = W / 2;
      const cy = (BACK + 0.02) * k * (H / ((R + BACK + 0.02) * k)); // the middle of the arc
      const ky = H / (R + BACK + 0.02);
      g.fillStyle = '#17663a'; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 26000; i++) { g.fillStyle = `rgba(${i % 2 ? '255,255,255' : '0,0,0'},.028)`; g.fillRect((i * 7919) % W, (i * 104729) % H, 2, 2); }
      const arcText = (text, r, size, color, weight = 700) => {
        g.font = `${weight} ${size}px Georgia, "Times New Roman", serif`;
        g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
        const w = [...text].map((c) => g.measureText(c).width + size * 0.07);
        const total = w.reduce((a, b) => a + b, 0);
        let a = total / 2 / (r * k); // from the left to the right, below the middle
        [...text].forEach((c, i) => {
          const mid = a - w[i] / 2 / (r * k);
          g.save(); g.translate(cx - Math.sin(mid) * r * k, cy + Math.cos(mid) * r * ky); g.rotate(mid); g.fillText(c, 0, 0); g.restore();
          a -= w[i] / (r * k);
        });
      };
      const arc = (r, color, lw) => { g.strokeStyle = color; g.lineWidth = lw; g.beginPath(); g.ellipse(cx, cy, r * k, r * ky, 0, 0.06, Math.PI - 0.06); g.stroke(); };
      arcText('BLACKJACK PAYS 3 TO 2', 0.5, 46, '#f3cf6a');
      arcText('Dealer stands on all 17s', 0.4, 27, 'rgba(255,255,255,.75)', 500);
      arc(0.585, 'rgba(243,207,106,.7)', 3); arc(0.665, 'rgba(243,207,106,.7)', 3);
      arcText('INSURANCE PAYS 2 TO 1', 0.625, 26, '#f3cf6a');
      for (let i = 0; i < SEATS; i++) {
        const a = (i - 3) * STEP;
        const x = cx + Math.sin(a) * BET_AT * k, y = cy + Math.cos(a) * BET_AT * ky;
        g.strokeStyle = '#f3cf6a'; g.lineWidth = 5; g.beginPath(); g.arc(x, y, 0.1 * k, 0, 7); g.stroke();
        g.strokeStyle = 'rgba(243,207,106,.35)'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 0.083 * k, 0, 7); g.stroke();
        g.save(); g.translate(x, y); g.rotate(-a); g.fillStyle = 'rgba(243,207,106,.35)'; g.font = '700 30px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('M', 0, 2); g.restore();
      }
    });
  }

  // ---------------- where things lie ----------------
  /** Where hand v's n-th card goes. Split hands lie side by side. */
  cardSpot(v, n) {
    const mine = this.hands.filter((h) => h.seat === v.seat);
    const i = mine.indexOf(v);
    const shift = (i - (mine.length - 1) / 2) * (mine.length > 2 ? 0.115 : 0.15);
    return this.spot(v.seat, CARDS_AT - n * 0.022, shift + (n - 0.5) * 0.026, TOP + 0.003 + n * 0.0026);
  }
  betSpot(v) {
    const mine = this.hands.filter((h) => h.seat === v.seat);
    const shift = (mine.indexOf(v) - (mine.length - 1) / 2) * 0.115;
    return this.spot(v.seat, BET_AT, shift, TOP + 0.001);
  }
  houseSpot(n) { return new THREE.Vector3(0.09 - n * 0.075, TOP + 0.003 + (n === 1 ? 0 : 0.003 + n * 0.0015), ARC - 0.24); }
  handEdge(k) { return this.spot(k, 1.46, 0.05, TOP + 0.02); }

  // ---------------- one step ----------------
  play(ev, ms) {
    const D = this.dealer;
    const seatAt = (k) => new THREE.Vector3(this.seats[k].x, 0, this.seats[k].z);
    const who = ev.seat !== undefined ? this.person(ev.seat) : null;
    if (ev.say) D.talk(ev.say);
    const snd = (name, at, o = {}) => this.onSound(name, this.world(at), o);
    switch (ev.t) {
      case 'bet': {
        const v = { seat: ev.seat };
        this.hands = this.hands.filter((h) => h.cards.length || h.seat !== ev.seat);
        if (ev.amount) this.hands.push({ ...v, key: `s${ev.seat}`, cards: [] });
        const at = this.spot(ev.seat, BET_AT, 0, TOP + 0.001);
        if (ev.amount) { this.chips.set(`s${ev.seat}`, ev.amount, at, { from: this.handEdge(ev.seat), dur: 380 }); if (who) who.play('chipsIn', 0.9); } else this.chips.move(`s${ev.seat}`, this.handEdge(ev.seat), 300, true);
        snd('chips', at, { count: 3 });
        break;
      }
      case 'closed': D.do('nomore', ms); this.glow.visible = false; break;
      case 'shuffle': D.do('shuffle', ms); this.shuffleT = { t0: performance.now(), ms }; [0, 0.3, 0.55, 0.8].forEach((f) => snd('shuffle', this.halves[0].position, { delay: (ms * f) / 1000 })); break;
      case 'askCut': {
        D.do('point', 900, seatAt(ev.seat));
        this.cutCard.visible = true;
        this.cutCard.position.copy(this.spot(ev.seat, 0.95, 0, TOP + 0.006));
        this.cutCard.quaternion.copy(cardQuat(true, this.seats[ev.seat].yaw));
        break;
      }
      case 'cut': {
        this.cutCard.visible = true;
        this.tween(this.cutCard, { to: new THREE.Vector3(0, TOP + 0.02 + 0.06 * ev.pos, ARC - 0.3), rotTo: cardQuat(true, 0), dur: ms * 0.6, done: () => { this.cutCard.visible = false; } });
        if (who) who.play('chipsIn', 0.9);
        snd('deal', this.cutCard.position);
        this.endShuffle(performance.now() + ms * 0.8);
        break;
      }
      case 'burn': {
        this.endShuffle(0);
        const m = this.fresh('??');
        D.do('sweep', ms);
        this.tween(m, { to: this.discard, rotTo: cardQuat(false, 0.1), dur: ms * 0.8, done: () => { m.removeFromParent(); this.showUsed(0.06); } });
        snd('deal', this.shoe);
        break;
      }
      case 'card': {
        const v = this.hands[ev.hand] || this.addHand(ev.hand, ev.seat);
        const m = this.fresh(ev.card);
        v.cards.push(m);
        D.do('deal', Math.max(450, ms), seatAt(ev.seat));
        this.tween(m, { to: this.cardSpot(v, v.cards.length - 1), rotTo: cardQuat(true, this.seats[ev.seat].yaw, ev.sideways ? Math.PI / 2 : 0), dur: Math.min(560, ms * 0.95), arc: 0.035, spin: 1.6, done: () => this.total(v) });
        m.userData.side = Boolean(ev.sideways);
        snd('deal', this.shoe);
        break;
      }
      case 'hole': case 'dealerCard': {
        const m = this.fresh(ev.t === 'hole' ? '??' : ev.card);
        this.house.push(m);
        D.do('deal', Math.max(450, ms));
        this.tween(m, { to: this.houseSpot(this.house.length - 1), rotTo: cardQuat(ev.t !== 'hole', Math.PI), dur: Math.min(520, ms * 0.95), arc: 0.03, done: () => this.houseTotal() });
        snd('deal', this.shoe);
        break;
      }
      case 'askInsurance': D.do('nomore', 1100); break;
      case 'insurance': if (ev.amount) { this.chips.set(`i${ev.seat}`, ev.amount, this.spot(ev.seat, 0.6, 0, TOP + 0.001), { from: this.handEdge(ev.seat), dur: 380 }); if (who) who.play('chipsIn', 0.9); snd('chips', this.spot(ev.seat, 0.6), { count: 3 }); } break;
      case 'peek': D.do('hole', ms); if (this.house[1]) this.peekT = { t0: performance.now(), ms }; break;
      case 'insurancePaid': this.chips.set(`i${ev.seat}`, ev.amount, this.handEdge(ev.seat), { dur: ms, gone: true }); D.do('push', ms, seatAt(ev.seat)); snd('chips', this.spot(ev.seat, 0.6), { count: 5 }); break;
      case 'insuranceLost': ev.seats.forEach((k) => this.chips.move(`i${k}`, this.tray, ms * 0.8, true)); D.do('sweep', ms); snd('chips', this.tray, { count: 4 }); break;
      case 'turn': {
        D.do('point', Math.max(700, ms), seatAt(ev.seat));
        D.watch(seatAt(ev.seat));
        const v = this.hands[ev.hand];
        if (v) { this.glow.visible = true; this.glow.position.copy(this.betSpot(v)).setY(TOP + 0.003); }
        break;
      }
      case 'gesture': if (who) who.play(ev.g === 'hit' ? 'hit' : 'stay', 0.8); if (ev.g === 'hit') snd('knock', this.spot(ev.seat, 1.3), { gain: 0.5 }); D.watch(seatAt(ev.seat)); break;
      case 'say': if (ev.clap) { D.do('slowclap', Math.max(1600, ms)); snd('cheer', this.tray, { gain: 0.5 }); } break;
      case 'double': {
        const v = this.hands[ev.hand];
        if (v) this.chips.set(`${v.key}x`, ev.bet / 2, this.betSpot(v).add(this.spot(v.seat, 0.05).sub(this.spot(v.seat, 0))), { from: this.handEdge(ev.seat), dur: ms * 0.8 });
        if (who) who.play('chipsIn', 0.9);
        snd('chips', this.spot(ev.seat, BET_AT), { count: 4 });
        break;
      }
      case 'split': {
        const v = this.hands[ev.hand];
        if (!v || v.cards.length < 2) break;
        const w = { seat: v.seat, key: `${v.key}.${ev.seq}`, cards: [v.cards.pop()], label: new Label(this.root, 0.085) };
        this.hands.splice(ev.hand + 1, 0, w);
        const bet = (this.chips.stacks.get(v.key) || { amount: 1 }).amount;
        this.chips.set(w.key, bet, this.betSpot(w), { from: this.handEdge(ev.seat), dur: ms * 0.8 });
        this.straighten(v.seat, ms * 0.8);
        if (who) who.play('chipsIn', 0.9);
        D.do('sweep', ms, seatAt(ev.seat));
        snd('chips', this.spot(ev.seat, BET_AT), { count: 4 });
        break;
      }
      case 'bust': case 'surrender': {
        const v = this.hands[ev.hand];
        if (!v) break;
        D.do('pull', Math.max(700, ms), seatAt(ev.seat));
        if (ev.t === 'surrender') {
          const n = (this.chips.stacks.get(v.key) || { amount: 0 }).amount;
          this.chips.set(`${v.key}h`, Math.floor(n / 2), this.handEdge(ev.seat), { from: this.betSpot(v), dur: ms * 0.8, gone: true });
          this.chips.set(v.key, n - Math.floor(n / 2), this.betSpot(v));
        } else { this.onSound('groan', this.world(this.spot(ev.seat, 1.6, 0, 1.2)), { gain: 0.5 }); if (who) who.play('facepalm', 1.6); }
        [v.key, `${v.key}x`].forEach((k) => this.chips.move(k, this.tray, ms * 0.7, true, ms * 0.25));
        this.away(v, ms * 0.6, ms * 0.35);
        v.label && v.label.set(ev.t === 'bust' ? 'Bust' : 'Surrender', '#ff9a9a');
        v.gone = true;
        snd('chips', this.tray, { count: 5, delay: ms / 2000 });
        break;
      }
      case 'reveal': {
        this.glow.visible = false;
        D.watch(null);
        D.do('hole', ms);
        this.peekT = null;
        const m = this.house[1];
        if (m) { setFace(m, ev.card); this.tween(m, { to: this.houseSpot(1).setY(TOP + 0.007), rotTo: cardQuat(true, Math.PI), dur: ms * 0.7, arc: 0.12, done: () => this.houseTotal() }); }
        snd('deal', this.houseSpot(1));
        break;
      }
      case 'pay': {
        const v = this.hands[ev.hand];
        if (!v) break;
        const at = this.betSpot(v);
        const won = ev.pay - ev.bet;
        if (ev.result === 'lose') { D.do('pull', Math.max(600, ms), seatAt(ev.seat)); [v.key, `${v.key}x`].forEach((k) => this.chips.move(k, this.tray, ms * 0.8, true)); snd('chips', at, { count: 4 }); } else if (won > 0) {
          D.do('push', Math.max(600, ms), seatAt(ev.seat));
          this.chips.set(`${v.key}w`, won, at.clone().add(this.spot(v.seat, 0, -0.07).sub(this.spot(v.seat, 0))), { from: this.tray, dur: ms * 0.6 });
          [v.key, `${v.key}x`, `${v.key}w`].forEach((k) => setTimeout(() => this.chips.move(k, this.handEdge(v.seat), 420, true), ms * 0.6 + 250));
          if (who) { setTimeout(() => who.play(ev.result === 'blackjack' ? 'cheer' : 'chipsHome', 1.4), ms * 0.6 + 150); }
          snd('chips', at, { count: 6 });
        } else { D.do('tap', Math.max(600, ms)); [v.key, `${v.key}x`].forEach((k) => setTimeout(() => this.chips.move(k, this.handEdge(v.seat), 380, true), ms * 0.5)); snd('knock', at, { gain: 0.6 }); }
        if (v.label) v.label.set(ev.result === 'lose' ? 'Lost' : won > 0 ? `+${won}` : 'Push', ev.result === 'lose' ? '#ff9a9a' : won > 0 ? '#9ff5b8' : '#ffe08a');
        break;
      }
      case 'clear': {
        D.do('sweep', ms);
        this.hands.forEach((v, i) => { this.away(v, ms * 0.6, i * 40); });
        this.house.forEach((m) => this.toss(m, ms * 0.6, 120));
        this.house = [];
        this.houseLabel.set('');
        snd('shuffle', this.discard, { gain: 0.5 });
        setTimeout(() => this.showUsed((this.usedH || 0.02) + 0.012), ms * 0.7);
        break;
      }
      case 'open': this.reset(); D.do('nomore', 1000); D.watch(null); break;
      default: break;
    }
  }

  fresh(code) {
    const m = makeCard(code);
    m.position.copy(this.shoe);
    m.quaternion.copy(cardQuat(false, -0.5));
    this.root.add(m);
    return m;
  }
  addHand(i, seat) {
    const old = this.hands.findIndex((h, j) => h.seat === seat && !h.cards.length && j >= i);
    const v = old >= 0 ? this.hands.splice(old, 1)[0] : { seat, key: `s${seat}`, cards: [] };
    this.hands.splice(i, 0, v);
    return v;
  }
  straighten(seat, dur) {
    this.hands.filter((h) => h.seat === seat).forEach((v) => {
      v.cards.forEach((m, n) => this.tween(m, { to: this.cardSpot(v, n), rotTo: cardQuat(true, this.seats[seat].yaw, m.userData.side ? Math.PI / 2 : 0), dur, arc: 0.01 }));
      const at = this.betSpot(v);
      if (this.chips.has(v.key) && dur) this.chips.move(v.key, at, dur);
      this.total(v);
    });
  }
  total(v) {
    if (!v.label) v.label = new Label(this.root, 0.085);
    if (!v.cards.length || v.gone) { if (!v.gone) v.label.set(''); return; }
    const t = sum(v.cards.map((m) => m.userData.code));
    const bj = t.n === 21 && v.cards.length === 2 && this.hands.filter((h) => h.seat === v.seat).length === 1;
    v.label.set(bj ? 'Blackjack' : `${t.soft && t.n < 21 ? 'Soft ' : ''}${t.n}`, bj ? '#ffd86b' : '#ffffff');
    // Your own hand is the nearest: a smaller label, further down, or it would lie over your cards.
    const own = v.seat === this.mySeat();
    v.label.sprite.scale.multiplyScalar((own ? 0.055 : 0.085) / v.label.sprite.scale.y);
    v.label.sprite.position.copy(this.cardSpot(v, 0)).add(this.spot(v.seat, own ? 0.128 : 0.115).sub(this.spot(v.seat, 0))).setY(TOP + (own ? 0.004 : 0.03)); // on the player's side: the dealer's cards stay in view
  }
  houseTotal() {
    const up = this.house.filter((m) => m.userData.code !== '??').map((m) => m.userData.code);
    if (!up.length) { this.houseLabel.set(''); return; }
    const t = sum(up);
    this.houseLabel.set(`${t.soft && t.n < 21 && this.house.length === up.length ? 'Soft ' : ''}${t.n}`, t.n > 21 ? '#ff9a9a' : '#ffe08a');
    this.houseLabel.sprite.position.set(-0.24 - Math.max(0, this.house.length - 2) * 0.075, TOP + 0.07, ARC - 0.24);
  }
  toss(m, dur, delay = 0) { this.tween(m, { to: this.discard.clone().setY(TOP + 0.05), rotTo: cardQuat(false, 0.1), dur, delay, arc: 0.03, done: () => m.removeFromParent() }); }
  away(v, dur, delay = 0) { v.cards.forEach((m) => this.toss(m, dur, delay)); v.cards = []; }
  showUsed(h) { this.usedH = Math.min(0.13, h); this.usedPile.visible = true; this.usedPile.scale.y = this.usedH / 0.1; this.usedPile.position.set(this.discard.x, TOP + 0.012 + this.usedH / 2, this.discard.z); }
  endShuffle(at) { if (!at) { this.shuffleT = null; this.halves.forEach((m) => { m.visible = false; }); this.usedPile.visible = false; this.usedH = 0; } else if (this.shuffleT) this.shuffleT.end = at; }

  reset() {
    this.hands.forEach((v) => { v.cards.forEach((m) => m.removeFromParent()); if (v.label) { v.label.sprite.removeFromParent(); v.label.sprite.material.dispose(); } });
    this.house.forEach((m) => m.removeFromParent());
    this.hands = [];
    this.house = [];
    this.houseLabel.set('');
    this.glow.visible = false;
    this.peekT = null;
    this.chips.clear();
  }

  // ---------------- as it is now ----------------
  layout(s, instant) {
    this.limits.set(`${s.min}-${s.max}`, (g, W, H) => {
      g.fillStyle = '#14161d'; g.fillRect(0, 0, W, H); g.strokeStyle = '#c9a14a'; g.lineWidth = 8; g.strokeRect(6, 6, W - 12, H - 12);
      g.fillStyle = '#f3cf6a'; g.textAlign = 'center'; g.font = '700 48px Georgia, serif'; g.fillText('BLACKJACK', W / 2, 76);
      g.fillStyle = '#fff'; g.font = '700 58px Inter, "Segoe UI", sans-serif'; g.fillText(`${s.min} – ${s.max}`, W / 2, 152); g.font = '500 30px Inter, "Segoe UI", sans-serif'; g.fillStyle = '#b9c0d0'; g.fillText('Maka', W / 2, 200);
    });
    const r = s.phase === 'settling' ? null : s.round;
    const same = r && this.hands.length === r.hands.length && r.hands.every((h, i) => this.hands[i].seat === h.seat && (h.result || this.hands[i].cards.length === h.cards.length)) && this.house.length === r.dealer.length;
    if (instant || (r && !same)) {
      this.reset();
      if (r) {
        r.hands.forEach((h, i) => {
          const v = { seat: h.seat, key: `s${h.seat}${i && r.hands[i - 1].seat === h.seat ? `.${i}` : ''}`, cards: [] };
          this.hands.push(v);
          if (h.result === 'bust' || h.result === 'surrender') { v.gone = true; return; }
          h.cards.forEach((c, n) => { const m = this.fresh(c); m.userData.side = h.doubled && n === 2; v.cards.push(m); });
        });
        this.hands.forEach((v, i) => { if (!v.gone) { v.cards.forEach((m, n) => { m.position.copy(this.cardSpot(v, n)); m.quaternion.copy(cardQuat(true, this.seats[v.seat].yaw, m.userData.side ? Math.PI / 2 : 0)); }); this.chips.set(v.key, r.hands[i].bet, this.betSpot(v)); } this.total(v); });
        r.dealer.forEach((c, n) => { const m = this.fresh(c || '??'); m.position.copy(this.houseSpot(n)); m.quaternion.copy(cardQuat(Boolean(c), Math.PI)); this.house.push(m); });
        this.houseTotal();
        Object.entries(r.insurance || {}).forEach(([k, n]) => { if (n) this.chips.set(`i${k}`, n, this.spot(Number(k), 0.6, 0, TOP + 0.001)); });
      }
      if (this.house.length || s.shoe < 0.95) this.showUsed((1 - s.shoe) * 0.13);
    }
    if (!r && (s.phase === 'idle' || s.phase === 'betting')) {
      Object.entries(s.bets).forEach(([k, n]) => { const old = this.chips.stacks.get(`s${k}`); if (!old || old.amount !== n) this.chips.set(`s${k}`, n, this.spot(Number(k), BET_AT, 0, TOP + 0.001)); });
      [...this.chips.stacks.keys()].forEach((key) => { if (/^s\d+$/.test(key) && !s.bets[key.slice(1)] && !this.chips.stacks.get(key).dur) this.chips.remove(key); });
    }
    const turn = r && r.turn >= 0 && s.phase === 'playing' ? this.hands[r.turn] : null;
    this.glow.visible = Boolean(turn);
    if (turn) { this.glow.position.copy(this.betSpot(turn)).setY(TOP + 0.003); this.dealer.watch(new THREE.Vector3(this.seats[turn.seat].x, 0, this.seats[turn.seat].z)); }
    if (s.phase !== 'cut') this.cutCard.visible = this.moving(this.cutCard);
  }

  /** A tip: the chip goes from the player's hand to the box, and the dealer knocks on the table. */
  tip(seat, amount) {
    const key = `tip${performance.now()}`;
    this.chips.set(key, amount, this.tipBox, { from: this.handEdge(seat), dur: 900, gone: true });
    const who = this.person(seat);
    if (who) who.play('chipsIn', 0.9);
    setTimeout(() => { this.dealer.do('tap', 900); this.dealer.talk('Thank you!'); this.onSound('knock', this.world(this.tipBox), {}); this.onSay('Thank you!', { small: true }); }, 850);
  }

  setLook(name) { this.dealer.setLook(name); }

  important(k) {
    const pts = [this.world(new THREE.Vector3(0, TOP + 0.02, ARC - 0.24))];
    if (k >= 0) pts.push(this.world(this.spot(k, CARDS_AT)), this.world(this.spot(k, BET_AT)));
    return pts;
  }
  tableCamera(yaw) {
    const back = 0.95;
    const mid = new THREE.Vector3(0, TOP, ARC - 0.55).add(this.center);
    const pos = mid.clone().add(new THREE.Vector3(Math.sin(yaw) * back, 1.75, Math.cos(yaw) * back));
    return { pos, quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.atan2(1.75, back), yaw, 0, 'YXZ')) };
  }

  update(now, dt) {
    super.update(now, dt);
    if (this.shuffleT) {
      const t = (now - this.shuffleT.t0) / 1000;
      const beat = Math.sin(t * 5.2);
      this.halves.forEach((m) => {
        m.visible = true;
        const apart = Math.max(0, beat) * 0.075 + 0.004;
        m.position.set(m.userData.k * apart, TOP + 0.046 + Math.max(0, -beat) * 0.02, ARC - 0.3);
        m.rotation.set(0, m.userData.k * Math.max(0, beat) * 0.35, m.userData.k * Math.max(0, beat) * 0.22);
      });
      if ((this.shuffleT.end && now > this.shuffleT.end)) this.endShuffle(0);
    }
    if (this.peekT && this.house[1] && !this.moving(this.house[1])) {
      const u = (now - this.peekT.t0) / this.peekT.ms;
      const w = Math.max(0, Math.sin(Math.min(1, Math.max(0, u)) * Math.PI));
      const m = this.house[1];
      m.position.copy(this.houseSpot(1)).y += w * 0.02;
      m.quaternion.setFromEuler(new THREE.Euler(Math.PI - w * 0.32, Math.PI, 0, 'YXZ'));
      if (u >= 1) this.peekT = null;
    }
    if (this.glow.visible) { const k = 1 + Math.sin(now * 0.006) * 0.06; this.glow.scale.set(k, 1, k); this.glow.material.opacity = 0.5 + Math.sin(now * 0.006) * 0.25; }
    this.dealer.update(dt, now, this.queue.length > 0);
  }
}
