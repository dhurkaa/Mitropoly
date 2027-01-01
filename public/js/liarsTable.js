import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Cyl, Rounded, TurnedSmooth, Ring3 } from './geo.js';
import * as TX from './textures.js';
import { ClubTable, Chips, Label, Sign, TOP, cardQuat, makeCard, setFace, chair, roundTable, ring, turnGlow, wood } from './clubKit.js';

const R = 0.85;
const CODE = { K: 'Ks', Q: 'Qh', A: 'As', J: 'JK' };
export const RANK = { K: 'King', Q: 'Queen', A: 'Ace' };

/** A chunky toy of a revolver, pointing along −z, grip down. It fires a flag. */
function toyRevolver() {
  const steel = [], grip = [], tip = [];
  const put = (list, geo, x, y, z, rx = 0) => { const g = geo.index ? geo.toNonIndexed() : geo; g.rotateX(rx); g.translate(x, y, z); list.push(g); };
  put(steel, Cyl(0.017, 0.019, 0.13, 16), 0, 0.03, -0.1, Math.PI / 2);
  put(steel, Cyl(0.034, 0.034, 0.055, 18), 0, 0.024, -0.012, Math.PI / 2);
  put(steel, Rounded(0.024, 0.05, 0.1, 2, 0.008), 0, 0.016, -0.005);
  put(steel, Rounded(0.012, 0.03, 0.018, 2, 0.004), 0, 0.058, 0.05, 0.5);
  put(steel, Ring3(0.018, 0.0035, 6, 16), 0, -0.014, 0.0, 0);
  put(grip, Rounded(0.03, 0.095, 0.042, 3, 0.012), 0, -0.036, 0.058, -0.35);
  put(tip, Cyl(0.021, 0.021, 0.016, 16), 0, 0.03, -0.162, Math.PI / 2);
  const g = new THREE.Group();
  [[steel, new THREE.MeshStandardMaterial({ color: '#8f97a6', roughness: 0.3, metalness: 0.75 })], [grip, new THREE.MeshStandardMaterial({ color: '#7a3b1d', roughness: 0.55 })], [tip, new THREE.MeshStandardMaterial({ color: '#ff6a00', roughness: 0.5 })]]
    .forEach(([list, m]) => { list.forEach((x) => { Object.keys(x.attributes).forEach((k) => { if (!['position', 'normal', 'uv'].includes(k)) x.deleteAttribute(k); }); }); const o = new THREE.Mesh(mergeGeometries(list), m); o.castShadow = true; g.add(o); });
  g.userData.dynamic = true;
  return g;
}

/** One geometry for every die: six pips on one picture, so all dice are a single draw call. */
function diceMesh(count) {
  const S = 96;
  const map = TX.canvasTex(S * 6, S, (g) => {
    for (let n = 1; n <= 6; n++) {
      const x = (n - 1) * S;
      g.fillStyle = '#f7f1e3'; g.fillRect(x, 0, S, S);
      g.fillStyle = n === 1 ? '#b3202a' : '#1b1b22';
      const at = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] }[n];
      at.forEach(([a, b]) => { g.beginPath(); g.arc(x + S / 2 + a * 25, S / 2 + b * 25, n === 1 ? 14 : 9.5, 0, 7); g.fill(); });
    }
  });
  const geo = new THREE.BoxGeometry(0.034, 0.034, 0.034);
  const face = [1, 6, 2, 5, 3, 4]; // +x −x +y −y +z −z
  const uv = geo.attributes.uv;
  face.forEach((n, f) => { for (let i = 0; i < 4; i++) uv.setX(f * 4 + i, (n - 1 + 0.02 + uv.getX(f * 4 + i) * 0.96) / 6); });
  const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ map, roughness: 0.45, envMapIntensity: 0.3 }), count);
  m.frustumCulled = false;
  m.count = 0;
  m.userData.dynamic = true;
  return m;
}
const UP_OF = { 1: [0, 0, Math.PI / 2], 6: [0, 0, -Math.PI / 2], 2: [0, 0, 0], 5: [Math.PI, 0, 0], 3: [-Math.PI / 2, 0, 0], 4: [Math.PI / 2, 0, 0] };

/**
 * Liar's Table: four chairs under a bare bulb, five cards each, and a toy revolver in front of
 * everyone. Our own game pieces: the revolver has an orange tip and shoots a flag that says BANG!
 */
export class LiarsTable extends ClubTable {
  constructor(scene, center) {
    super(scene, 'liars', center, { reach: 2.3 });
    this.radius = R + 0.05;
    this.drinkAt = 0.68;
    this.seats = ring(center, 4, 1.42);
    this.rows = Array.from({ length: 4 }, () => []); // cards lying in front of each seat
    this.pile = [];  // the last play, in the middle
    this.under = 0;
    this.build();
  }

  build() {
    const old = wood('#8d6a4a', [2, 2]);
    const cloth = new THREE.MeshStandardMaterial({ map: TX.felt('#4d2b1c', '', ''), roughness: 1 });
    this.statics.add(roundTable(R, { top: cloth, body: old }));
    const mats = { wood: wood('#a57b52'), soft: null };
    this.seats.forEach((s) => { const c = chair('saloon', mats); c.position.set(s.x - this.center.x, 0, s.z - this.center.z); c.rotation.y = s.yaw; this.statics.add(c); });

    this.guns = this.seats.map((s, k) => { const g = toyRevolver(); g.userData.seat = k; this.root.add(g); this.restGun(g, k); return g; });
    this.pulls = this.seats.map((s, k) => { const l = new Label(this.root, 0.062); l.sprite.position.copy(this.spot(k, 0.56, -0.3, TOP + 0.075)); return l; });

    // The flag, and what comes out with it.
    this.flag = new Sign(0.24, 0.15, { px: 384, side: THREE.DoubleSide });
    this.flag.set('bang', (g, W, H) => {
      g.fillStyle = '#fff3d0'; g.fillRect(0, 0, W, H); g.strokeStyle = '#c4161c'; g.lineWidth = 16; g.strokeRect(8, 8, W - 16, H - 16);
      g.fillStyle = '#c4161c'; g.textAlign = 'center'; g.font = '900 104px Impact, "Arial Black", sans-serif'; g.save(); g.translate(W / 2, H / 2); g.rotate(-0.06); g.fillText('BANG!', 0, 38); g.restore();
    });
    this.flag.mesh.visible = false;
    this.root.add(this.flag.mesh);
    this.confetti = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.018, 0.028), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), 90);
    this.confetti.userData.dynamic = true;
    this.confetti.frustumCulled = false;
    const c = new THREE.Color();
    for (let i = 0; i < 90; i++) this.confetti.setColorAt(i, c.setHSL((i * 0.618) % 1, 0.85, 0.55));
    this.confetti.count = 0;
    this.root.add(this.confetti);
    this.bits = [];

    // Which card everybody claims to play: four boards under the bulb, one for each side.
    this.board = new Sign(0.34, 0.25, { px: 384, glow: 0.95 });
    const box = new THREE.Group();
    [0, 1, 2, 3].forEach((i) => { const m = i ? this.board.mesh.clone() : this.board.mesh; m.position.set(Math.sin(i * Math.PI / 2) * 0.176, 0, Math.cos(i * Math.PI / 2) * 0.176); m.rotation.y = i * Math.PI / 2; box.add(m); });
    [0.13, -0.13].forEach((y) => { const f = new THREE.Mesh(Rounded(0.37, 0.018, 0.37, 1, 0.004), wood('#8d6a4a')); f.position.y = y; box.add(f); });
    box.position.set(0, 1.86, 0);
    box.userData.dynamic = true;
    this.root.add(box);

    // Dice and leather cups, for Liar's Dice.
    this.dice = diceMesh(20);
    this.root.add(this.dice);
    const leather = new THREE.MeshStandardMaterial({ map: TX.leather('#5b3418'), roughness: 0.6, side: THREE.DoubleSide });
    const cup = TurnedSmooth([[0.078, 0], [0.08, 0.012], [0.072, 0.02], [0.064, 0.11], [0.06, 0.125], [0.001, 0.127]], 28, 24);
    this.cups = this.seats.map((s, k) => { const m = new THREE.Mesh(cup, leather); m.castShadow = true; m.userData.dynamic = true; m.visible = false; m.position.copy(this.spot(k, 0.5)); this.root.add(m); return m; });
    this.cupUp = [0, 0, 0, 0];

    this.glow = turnGlow(0.15);
    this.root.add(this.glow);
    this.chips = new Chips(this.root, 90);
    this.bidLabel = new Label(this.root, 0.11);
    this.bidLabel.sprite.position.set(0, TOP + 0.3, 0);
  }

  restGun(g, k) { g.position.copy(this.spot(k, 0.56, -0.3, TOP + 0.02)); g.rotation.set(0, this.seats[k].yaw + 0.5, Math.PI / 2, 'YXZ'); g.userData.held = false; }
  /** The n-th of `of` cards in front of a seat. */
  rowSpot(k, n, of) { return this.spot(k, 0.6, (n - (of - 1) / 2) * 0.062 + 0.02, TOP + 0.003 + n * 0.0018); }
  pileSpot(n) { return new THREE.Vector3((n - 1) * 0.05, TOP + 0.004 + this.under * 0.0016 + n * 0.002, (n % 2) * 0.012); }

  deal(k, n) { // n cards, face down
    const row = this.rows[k];
    while (row.length > n) row.pop().removeFromParent();
    while (row.length < n) { const m = makeCard('??', this.look && this.look(k).back); m.quaternion.copy(cardQuat(false, this.seats[k].yaw)); m.position.set(0, TOP + 0.06, 0); this.root.add(m); row.push(m); }
    return row;
  }
  sweepPile() { this.pile.forEach((m) => this.tween(m, { to: new THREE.Vector3(0.06, TOP + 0.003, 0.05), dur: 200, done: () => m.removeFromParent() })); this.pile = []; this.under = 0; if (this.old) { this.old.forEach((m) => m.removeFromParent()); this.old = []; } }

  play(ev, ms) {
    const who = ev.seat !== undefined ? this.person(ev.seat) : null;
    const snd = (name, at, o = {}) => this.onSound(name, this.world(at), o);
    const mid = new THREE.Vector3(0, TOP + 0.05, 0);
    switch (ev.t) {
      case 'deal': {
        this.sweepPile();
        this.board.key = null;
        this.setBoard(null);
        this.showDice(null);
        this.rows.forEach((r) => { r.forEach((m) => m.removeFromParent()); r.length = 0; });
        snd('shuffle', mid);
        let i = 0;
        const gap = Math.min(80, (ms * 0.65) / (ev.seats.length * 5));
        for (let n = 0; n < 5; n++) {
          ev.seats.forEach((k) => {
            const m = makeCard('??', this.look && this.look(k).back);
            m.position.set(0, TOP + 0.05, 0);
            m.quaternion.copy(cardQuat(false, 0));
            this.root.add(m);
            this.rows[k].push(m);
            const delay = 300 + i * gap;
            this.tween(m, { to: this.rowSpot(k, n, 5), rotTo: cardQuat(false, this.seats[k].yaw), dur: 260, delay, arc: 0.03, spin: 1.2 });
            if (i % 2 === 0) snd('deal', mid, { delay: delay / 1000, gain: 0.7 });
            i += 1;
          });
        }
        break;
      }
      case 'tableCard': this.setBoard(ev.card); this.boardPop = performance.now(); snd('ready', new THREE.Vector3(0, 1.8, 0)); break;
      case 'shake': this.sweepPile(); this.setBoard(null, "LIAR'S DICE"); this.shakeT = { seats: ev.seats, until: performance.now() + ms * 0.85 }; ev.seats.forEach((k) => { const p = this.person(k); if (p) p.play('shakeCup', ms / 1000); this.cups[k].visible = true; }); this.hideDice = true; [0, 0.4, 0.8, 1.2].forEach((d) => snd('diceRattle', mid, { delay: d })); break;
      case 'turn': this.glow.visible = true; this.glow.position.copy(this.spot(ev.seat, 0.6, 0, TOP + 0.002)); break;
      case 'play': {
        if (this.pile.length) { this.under += this.pile.length; (this.old = this.old || []).push(...this.pile); this.pile = []; }
        if (who) who.play('chipsIn', 0.9);
        for (let n = 0; n < ev.count; n++) {
          const m = this.rows[ev.seat].pop() || this.deal(ev.seat, 1).pop();
          this.pile.push(m);
          this.tween(m, { to: this.pileSpot(n), rotTo: cardQuat(false, this.seats[ev.seat].yaw + (n - 1) * 0.12), dur: 420, delay: n * 70, arc: 0.05, spin: 0.7 });
        }
        this.settleRow(ev.seat);
        snd('deal', this.spot(ev.seat, 0.5));
        break;
      }
      case 'bid': if (who) who.play('hit', 0.8); this.bidLabel.set(`${ev.count} × ${'⚀⚁⚂⚃⚄⚅'[ev.face - 1]} ${ev.face}`, '#ffe08a'); snd('knock', this.spot(ev.seat, 0.6), { gain: 0.6 }); break;
      case 'liar': this.glow.visible = false; if (who) who.play('slamTable', 1.1); setTimeout(() => snd('thunk', this.spot(ev.seat, 0.6), {}), 320); break;
      case 'reveal': {
        ev.cards.forEach((k, n) => {
          const m = this.pile[n];
          if (!m) return;
          const delay = n * Math.min(420, ms / 5);
          setTimeout(() => setFace(m, CODE[k]), delay + 60);
          this.tween(m, { to: new THREE.Vector3((n - (ev.cards.length - 1) / 2) * 0.14, TOP + 0.03, 0), rotTo: cardQuat(true, this.viewYaw()), dur: 420, delay, arc: 0.12 });
          snd('deal', mid, { delay: delay / 1000 });
        });
        setTimeout(() => { this.bidLabel.set(ev.lied ? 'A lie!' : 'The truth!', ev.lied ? '#ff9a9a' : '#9ff5b8'); snd(ev.lied ? 'groan' : 'cheer', mid, { gain: 0.6 }); }, ms * 0.62);
        break;
      }
      case 'revealDice': this.showDice(ev.dice, true); snd('clatter', mid); setTimeout(() => { this.bidLabel.set(`${ev.actual} on the table: ${ev.lied ? 'a lie!' : 'the truth!'}`, ev.lied ? '#ff9a9a' : '#9ff5b8'); snd(ev.lied ? 'groan' : 'cheer', mid, { gain: 0.6 }); }, ms * 0.45); break;
      case 'lift': this.bidLabel.set(''); this.glow.visible = false; this.hold(ev.seat, 60000); snd('gunCock', this.spot(ev.seat, 0.8, 0, 1.2)); break;
      case 'heartbeat': this.hold(ev.seat, 60000); for (let i = 0; i < Math.floor(ms / 760); i++) snd('heartbeat', this.spot(ev.seat, 1, 0, 1.1), { delay: i * 0.76 * (1 - i * 0.04), gain: 0.7 + i * 0.12 }); this.tense = { t0: performance.now(), ms }; break;
      case 'click': {
        this.pulls[ev.seat].set(`${ev.pulls}/6`, ev.pulls > 3 ? '#ff9a9a' : '#ffe08a');
        snd('gunClick', this.spot(ev.seat, 1, 0, 1.4));
        this.letGo(ev.seat, 500);
        if (who) setTimeout(() => { who.play('phew', 1.3); }, 350);
        setTimeout(() => snd('cheer', mid, { gain: 0.35 }), 500);
        break;
      }
      case 'bang': {
        const g = this.guns[ev.seat];
        g.updateWorldMatrix(true, false);
        const muzzle = this.root.worldToLocal(g.localToWorld(new THREE.Vector3(0, 0.03, -0.18)));
        this.flagT = { t0: performance.now(), ms, at: muzzle };
        this.flag.mesh.visible = true;
        this.burst(muzzle);
        snd('bang', muzzle);
        this.letGo(ev.seat, 1100);
        setTimeout(() => { if (who) who.play('faint', (ms - 350) / 1000); snd('thud', this.spot(ev.seat, 1.7, 0, 0.2)); }, 320);
        setTimeout(() => this.onPuff(this.world(this.spot(ev.seat, 1.9, 0, 0.5))), ms * 0.72);
        this.rows[ev.seat].forEach((m) => m.removeFromParent()); this.rows[ev.seat] = [];
        this.pulls[ev.seat].set('Out', '#ff9a9a');
        break;
      }
      case 'win': if (who) who.play('cheer', 2.4); this.glow.visible = false; this.burst(this.spot(ev.seat, 1.1, 0, 1.5)); this.chips.move('pot', this.spot(ev.seat, 0.75), 900, true); snd('win', this.spot(ev.seat, 1, 0, 1.2)); if (ev.pot) snd('chips', mid, { count: 8 }); break;
      default: break;
    }
  }

  viewYaw() { const k = this.mySeat(); return k >= 0 ? this.seats[k].yaw : 0; }
  settleRow(k) { this.rows[k].forEach((m, n) => { if (!this.moving(m)) this.tween(m, { to: this.rowSpot(k, n, this.rows[k].length), rotTo: cardQuat(false, this.seats[k].yaw), dur: 260, arc: 0 }); }); }
  hold(k, ms) { const g = this.guns[k]; g.userData.held = true; g.userData.until = performance.now() + ms; const p = this.person(k); if (p && (!p.action || p.action.name !== 'revolver')) p.play('revolver', 40); }
  letGo(k, ms) { this.guns[k].userData.until = performance.now() + ms; const p = this.person(k); if (p && p.action && p.action.name === 'revolver') p.action.t = p.action.dur - ms / 1000; }

  setBoard(card, text) {
    this.board.set(`${card}|${text}`, (g, W, H) => {
      g.fillStyle = '#1a120c'; g.fillRect(0, 0, W, H); g.strokeStyle = '#b9853f'; g.lineWidth = 10; g.strokeRect(8, 8, W - 16, H - 16);
      g.textAlign = 'center';
      if (card) { g.fillStyle = '#f7d774'; g.font = '700 34px Georgia, serif'; g.fillText('EVERYBODY PLAYS', W / 2, 60, W - 60); g.fillStyle = card === 'Q' ? '#ff6b6b' : '#fff'; g.font = '900 122px Georgia, serif'; g.fillText(card, W / 2 - 82, 200); g.font = '700 60px Georgia, serif'; g.fillStyle = '#fff'; g.fillText(`${RANK[card]}s`, W / 2 + 60, 184); } else { g.fillStyle = '#f7d774'; g.font = '700 50px Georgia, serif'; (text || "LIAR'S TABLE").split(' ').forEach((w, i, a) => g.fillText(w, W / 2, H / 2 + 18 + (i - (a.length - 1) / 2) * 62)); }
    });
  }

  /** dice: { seat: [5 numbers] } or null. up: the cups come off. */
  showDice(dice, up = false) {
    this.shown = dice;
    this.hideDice = false;
    this.cupsOff = up;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    let n = 0;
    if (dice) Object.entries(dice).forEach(([k, list]) => list.forEach((d, i) => {
      const at = this.spot(Number(k), 0.5 + [0, 0.032, -0.032, 0.03, -0.034][i], [0, -0.034, -0.03, 0.034, 0.03][i], TOP + 0.018);
      q.setFromEuler(new THREE.Euler(...UP_OF[d])).premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), i * 1.1 + Number(k)));
      this.dice.setMatrixAt(n++, m.compose(at, q, ONE));
    }));
    this.dice.count = n;
    this.dice.instanceMatrix.needsUpdate = true;
  }

  burst(at) {
    for (let i = 0; i < 45; i++) this.bits.push({ p: at.clone(), v: new THREE.Vector3((Math.random() - 0.5) * 2.2, 1.4 + Math.random() * 1.7, (Math.random() - 0.5) * 2.2), r: Math.random() * 6, s: 4 + Math.random() * 9, t: 0 });
    if (this.bits.length > 90) this.bits.splice(0, this.bits.length - 90);
  }

  layout(s) {
    const g = s.game;
    const by = new Map((g ? g.players : []).map((p) => [p.seat, p]));
    this.seats.forEach((_, k) => {
      const p = by.get(k);
      const n = p && g.mode === 'deck' && p.alive && s.phase !== 'over' ? p.cards : 0;
      const row = this.deal(k, n);
      row.forEach((m, i) => { const to = this.rowSpot(k, i, n); if (m.position.distanceTo(to) > 0.004 && !this.moving(m)) this.tween(m, { to, rotTo: cardQuat(false, this.seats[k].yaw), dur: 260, arc: 0 }); });
      this.pulls[k].set(p ? (p.alive ? `${p.pulls}/6` : 'Out') : '', p && (!p.alive || p.pulls > 3) ? '#ff9a9a' : '#ffe08a');
      const dice = p && g.mode === 'dice' && p.alive && s.phase !== 'over';
      this.cups[k].visible = Boolean(dice);
      if (!(s.phase === 'roulette' && g && g.shooter === k) && !this.guns[k].userData.held) this.restGun(this.guns[k], k);
      this.guns[k].visible = !p || p.alive;
    });
    if (g && s.phase !== 'over') this.setBoard(g.mode === 'deck' ? g.table : null, g.mode === 'deck' ? null : "LIAR'S DICE"); else this.setBoard(null);
    // Your own dice, under your own cup.
    const k = this.mySeat();
    if (g && g.mode === 'dice' && s.phase === 'turn' && s.me && s.me.dice.length && k >= 0) this.showDice({ [k]: s.me.dice });
    else if (!(g && g.mode === 'dice' && s.phase === 'roulette')) this.showDice(null);
    if (g && g.mode === 'dice' && s.phase === 'turn' && g.bid) this.bidLabel.set(`${g.bid.count} × ${'⚀⚁⚂⚃⚄⚅'[g.bid.face - 1]} ${g.bid.face}`, '#ffe08a'); else if (s.phase === 'turn' || s.phase === 'idle') this.bidLabel.set('');
    const last = g && g.mode === 'deck' && s.phase === 'turn' && g.last;
    if (last && !this.pile.length) for (let n = 0; n < last.count; n++) { const m = makeCard('??'); m.position.copy(this.pileSpot(n)); m.quaternion.copy(cardQuat(false, this.seats[last.seat].yaw + (n - 1) * 0.12)); this.root.add(m); this.pile.push(m); }
    if (!last && s.phase === 'turn' || s.phase === 'idle') this.sweepPile();
    this.glow.visible = Boolean(g && s.phase === 'turn' && g.turn >= 0);
    if (this.glow.visible) this.glow.position.copy(this.spot(g.turn, 0.6, 0, TOP + 0.002));
    if (s.phase === 'roulette' && g) this.hold(g.shooter, 60000);
    if (g && g.pot && !this.chips.has('pot')) this.chips.set('pot', g.pot, new THREE.Vector3(-0.3, TOP, -0.3), { columns: 2 });
    if (!g || !g.pot) if (!this.chips.stacks.get('pot')?.gone) this.chips.remove('pot');
  }

  onPuff() {}
  ghosts() { const v = this.view; const g = v && v.game; return g && v.phase !== 'idle' ? g.players.filter((p) => !p.alive).map((p) => p.id) : []; }
  important(k) { return [this.world(new THREE.Vector3(0, TOP + 0.03, 0)), ...(k >= 0 ? [this.world(this.spot(k, 0.6))] : [])]; }

  update(now, dt) {
    super.update(now, dt);
    // The revolver goes where the hand goes.
    this.guns.forEach((g, k) => {
      if (!g.userData.held) return;
      const p = this.person(k);
      if (!p || now > g.userData.until) { this.restGun(g, k); return; }
      const hand = this.root.worldToLocal(p.handWorld('R'));
      g.position.lerp(hand, 1 - Math.exp(-dt * 16));
      const tremble = this.tense && now - this.tense.t0 < this.tense.ms ? Math.sin(now * 0.05) * 0.03 : 0;
      g.rotation.set(Math.PI / 2 - 0.12 + tremble, this.seats[k].yaw, tremble, 'YXZ');
    });
    if (this.flagT) {
      const t = (now - this.flagT.t0) / this.flagT.ms;
      const pop = Math.min(1, t * 9);
      const k = pop * (1 + Math.sin(Math.min(1, t * 5) * Math.PI) * 0.35);
      this.flag.mesh.scale.setScalar(Math.max(0.001, k));
      this.flag.mesh.position.copy(this.flagT.at).add(new THREE.Vector3(0, 0.12 * pop, 0));
      this.flag.mesh.rotation.y = this.viewYaw() + Math.sin(now * 0.004) * 0.25;
      if (t > 0.8) { this.flag.mesh.visible = false; this.flagT = null; }
    }
    if (this.bits.length || this.confetti.count) {
      const m = this.tmpM || (this.tmpM = new THREE.Matrix4());
      const q = this.tmpQ2 || (this.tmpQ2 = new THREE.Quaternion());
      const e = this.tmpE || (this.tmpE = new THREE.Euler());
      this.bits = this.bits.filter((b) => { b.t += dt; b.v.y -= 3.4 * dt; b.v.multiplyScalar(1 - dt * 1.4); b.p.addScaledVector(b.v, dt); if (b.p.y < 0.01) { b.p.y = 0.01; b.v.set(0, 0, 0); b.s = 0; } return b.t < 4; });
      this.bits.forEach((b, i) => this.confetti.setMatrixAt(i, m.compose(b.p, q.setFromEuler(e.set(b.r + b.t * b.s, b.r, b.t * b.s)), ONE)));
      this.confetti.count = this.bits.length;
      this.confetti.instanceMatrix.needsUpdate = true;
    }
    this.cups.forEach((c, k) => {
      if (!c.visible) return;
      const shaking = this.shakeT && now < this.shakeT.until && this.shakeT.seats.includes(k);
      const mine = k === this.mySeat() ? this.peeks.get(k) || 0 : (this.peeks.get(k) || 0) * 0.35;
      const want = this.cupsOff ? 1 : mine;
      this.cupUp[k] += (want - this.cupUp[k]) * Math.min(1, dt * 8);
      const u = this.cupUp[k];
      c.position.copy(this.spot(k, 0.5 - u * 0.02, u * (this.cupsOff ? 0.17 : 0), TOP + (shaking ? 0.05 + Math.abs(Math.sin(now * 0.02)) * 0.05 : u * (this.cupsOff ? 0 : 0.1))));
      c.rotation.set(shaking ? Math.sin(now * 0.05) * 0.3 : -u * (this.cupsOff ? 0 : 1.1), this.seats[k].yaw, this.cupsOff ? u * 1.4 : shaking ? Math.cos(now * 0.043) * 0.25 : 0, 'YXZ');
    });
    this.dice.visible = !this.hideDice;
    if (this.glow.visible) { this.glow.material.opacity = 0.5 + Math.sin(now * 0.006) * 0.25; }
  }
}
const ONE = new THREE.Vector3(1, 1, 1);
