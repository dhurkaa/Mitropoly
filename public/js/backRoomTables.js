import * as THREE from 'three';
import { Cyl, Rounded, TurnedSmooth } from './geo.js';
import * as TX from './textures.js';
import { ClubTable, Label, Sign, TOP, CARD, chair, roundTable, ring, turnGlow, wood, brass, hide } from './clubKit.js';
import { side } from './avatarPoses.js';

/** The two tables of the Back Room, where nobody deals and everybody lies: Spy and Werewolf. */

// ======================= SPY =======================
const paper = (W, H, g, color = '#d9b778') => { g.fillStyle = color; g.fillRect(0, 0, W, H); for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(80,50,10,${(i % 7) * 0.008})`; g.fillRect((i * 7919) % W, (i * 6151) % H, 3, 3); } };

export class SpyTable extends ClubTable {
  constructor(scene, center) {
    super(scene, 'spy', center, { reach: 2.6 });
    this.radius = 1.09;
    this.drinkAt = 0.84;
    this.seats = ring(center, 8, 1.62);
    this.build();
  }

  build() {
    this.statics.add(roundTable(1.04, { top: new THREE.MeshStandardMaterial({ map: TX.felt('#23402c', '', ''), roughness: 1 }), body: wood('#7d5a40') }));
    const mats = { wood: wood('#8a6446'), soft: hide('#2d3b2b') };
    this.seats.forEach((s) => { const c = chair('wood', mats); c.position.set(s.x - this.center.x, 0, s.z - this.center.z); c.rotation.y = s.yaw; this.statics.add(c); });
    // A folder for every chair: a back, papers, and a cover that opens towards the middle.
    const cover = TX.canvasTex(256, 340, (g, W, H) => {
      paper(W, H, g); g.strokeStyle = 'rgba(90,60,20,.6)'; g.lineWidth = 6; g.strokeRect(3, 3, W - 6, H - 6);
      g.save(); g.translate(W / 2, H / 2); g.rotate(-0.32); g.strokeStyle = g.fillStyle = 'rgba(178,28,28,.88)'; g.lineWidth = 8; g.strokeRect(-104, -40, 208, 80); g.textAlign = 'center'; g.font = '900 38px "Courier New", monospace'; g.fillText('TOP SECRET', 0, 13, 190); g.restore();
    });
    const manila = new THREE.MeshStandardMaterial({ color: '#d0ab69', roughness: 0.9 });
    const stamp = new THREE.MeshStandardMaterial({ map: cover, roughness: 0.9 });
    const sheet = new THREE.MeshStandardMaterial({ color: '#f3efe4', roughness: 0.95 });
    const FW = 0.17, FH = 0.225;
    const lid = new THREE.PlaneGeometry(FW, FH).rotateX(-Math.PI / 2).translate(0, 0.0012, FH / 2);
    const lidUnder = new THREE.PlaneGeometry(FW, FH).rotateX(Math.PI / 2).translate(0, 0, FH / 2);
    this.folders = this.seats.map((s, k) => {
      const g = new THREE.Group();
      const back = new THREE.Mesh(Rounded(FW, 0.003, FH, 1, 0.001), manila);
      const page = new THREE.Mesh(new THREE.PlaneGeometry(FW * 0.88, FH * 0.9).rotateX(-Math.PI / 2), sheet);
      page.position.y = 0.0024;
      const flap = new THREE.Group();
      flap.position.set(0, 0.0045, -FH / 2);
      flap.add(new THREE.Mesh(lid, stamp), new THREE.Mesh(lidUnder, manila));
      g.add(back, page, flap);
      g.position.copy(this.spot(k, 0.74, 0, TOP + 0.003));
      g.rotation.y = s.yaw;
      g.userData.dynamic = true;
      g.visible = false;
      this.root.add(g);
      return { g, flap, open: 0 };
    });
    // The pile of old files in the middle, and the stamp.
    for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(Rounded(FW, 0.006, FH, 1, 0.001), manila); m.position.set(0.02 + (i % 2) * 0.012, TOP + 0.005 + i * 0.0068, -0.02); m.rotation.y = 0.4 + ((i * 37) % 10) * 0.05; m.castShadow = true; this.statics.add(m); }
    const top = new THREE.Mesh(new THREE.PlaneGeometry(FW, FH).rotateX(-Math.PI / 2), stamp); top.position.set(0.02, TOP + 0.036, -0.02); top.rotation.y = 0.5; this.statics.add(top);
    const st = new THREE.Mesh(TurnedSmooth([[0.03, 0], [0.032, 0.02], [0.012, 0.03], [0.012, 0.055], [0.022, 0.075], [0.001, 0.095]], 18), wood('#4a2a1a')); st.position.set(-0.2, TOP, 0.12); this.statics.add(st);
    this.pad = new THREE.Mesh(Rounded(0.1, 0.014, 0.07, 2, 0.005), new THREE.MeshStandardMaterial({ color: '#7a1518', roughness: 0.6 })); this.pad.position.set(-0.24, TOP + 0.007, 0.02); this.pad.rotation.y = 0.5; this.statics.add(this.pad);

    this.glow = turnGlow(0.16);
    this.root.add(this.glow);
    // A cone of light on whoever asks the next question.
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.62, 2.5, 40, 1, true), new THREE.MeshBasicMaterial({ color: '#ffe9a8', transparent: true, opacity: 0.075, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.beam.userData.dynamic = true;
    this.beam.visible = false;
    this.beam.renderOrder = 4;
    this.root.add(this.beam);
    this.marks = this.seats.map((_, k) => { const l = new Label(this.root, 0.12); l.sprite.position.copy(this.spot(k, 1.55, 0, 1.78)); return l; });
  }

  aim(k) {
    const on = k >= 0;
    this.glow.visible = this.beam.visible = on;
    if (!on) return;
    this.glow.position.copy(this.spot(k, 0.74, 0, TOP + 0.002));
    this.beam.position.copy(this.spot(k, 1.6, 0, 1.55));
  }
  /** Seat k points at seat j. */
  accuse(k, j, ms = 1600) { const p = this.person(k); if (p && j >= 0) p.play('accuse', ms / 1000, side(this.seats[k], this.seats[k].yaw, this.seats[j])); }

  play(ev, ms) {
    const at = (k, y = 1.2) => this.world(this.spot(k, 1, 0, y));
    switch (ev.t) {
      case 'folders': {
        this.marks.forEach((m) => m.set(''));
        ev.seats.forEach((k, i) => {
          const f = this.folders[k];
          f.g.visible = true;
          f.g.position.set(0.02, TOP + 0.05, 0);
          this.tween(f.g, { to: this.spot(k, 0.74, 0, TOP + 0.003), dur: 520, delay: 200 + i * Math.min(200, (ms - 900) / ev.seats.length), arc: 0.05 });
          this.onSound('paper', this.world(this.spot(k, 0.5)), { delay: 0.2 + i * 0.18 });
        });
        break;
      }
      case 'asker': { const k = this.seatOfId(ev.id); this.aim(k); if (ev.from) this.accuse(this.seatOfId(ev.from), k, 1200); break; }
      case 'accuse': { const k = this.seatOfId(ev.id); const j = this.seatOfId(ev.target); this.accuse(k, j, 2200); if (j >= 0) this.marks[j].set('Accused', '#ff9a9a'); if (k >= 0) this.onSound('thunk', at(k, TOP), {}); break; }
      case 'voted': { const k = this.seatOfId(ev.id); if (k < 0) break; this.marks[k].set(ev.yes ? '👍 Yes' : '👎 No', ev.yes ? '#9ff5b8' : '#ff9a9a'); const p = this.person(k); if (p) p.play(ev.yes ? 'hit' : 'stay', 0.9); this.onSound('knock', at(k, TOP), { gain: 0.5 }); break; }
      case 'voteFailed': this.fadeMarks(2200); break;
      case 'final': this.marks.forEach((m) => m.set('')); this.aim(-1); this.onSound('ready', at(0, TOP), {}); break;
      case 'suspected': { const k = this.seatOfId(ev.id); if (k >= 0) this.marks[k].set('Voted', '#ffe08a'); break; }
      case 'result': {
        this.aim(-1);
        this.marks.forEach((m) => m.set(''));
        const k = this.seatOfId(ev.spy);
        if (k >= 0) { this.marks[k].set('THE SPY', '#ff9a9a'); this.tellPose(k, ev.how); }
        this.onSound('win', at(Math.max(0, k)), {});
        break;
      }
      default: break;
    }
  }
  tellPose(k, how) {
    if (how === 'void') return;
    const spyWon = ['guessed', 'innocent', 'undecided'].includes(how);
    this.seats.forEach((_, i) => { const p = this.person(i); if (p) p.play((i === k) === spyWon ? 'cheer' : 'facepalm', 2.2); });
  }
  fadeMarks(ms) { clearTimeout(this.markT); this.markT = setTimeout(() => this.marks.forEach((m) => m.set('')), ms); }

  layout(s) {
    const r = s.round;
    const on = new Set(r && s.phase !== 'idle' ? r.players.map((p) => p.seat) : []);
    this.folders.forEach((f, k) => { f.g.visible = on.has(k); if (on.has(k) && !this.moving(f.g)) f.g.position.copy(this.spot(k, 0.74, 0, TOP + 0.003)); });
    this.aim(r && s.phase === 'playing' ? this.seatOfId(r.asker) : -1);
    if (r && s.phase === 'vote' && r.vote) {
      this.marks.forEach((m, k) => { const p = s.seats[k]; if (!p) return; if (p.id === r.vote.target) m.set('Accused', '#ff9a9a'); else if (r.vote.votes[p.id] !== undefined) m.set(r.vote.votes[p.id] ? '👍 Yes' : '👎 No', r.vote.votes[p.id] ? '#9ff5b8' : '#ff9a9a'); else m.set(''); });
    } else if (s.phase === 'idle') this.marks.forEach((m) => m.set(''));
  }

  important(k) { return [this.world(new THREE.Vector3(0, TOP + 0.05, 0)), ...(k >= 0 ? [this.world(this.spot(k, 0.74))] : [])]; }

  update(now, dt) {
    super.update(now, dt);
    this.folders.forEach((f, k) => {
      const want = this.peeks.get(k) || 0;
      if (Math.abs(want - f.open) < 0.001 && !want) return;
      f.open = want;
      f.flap.rotation.x = -want * 2.0; // the cover opens towards the middle: the others see only its back
    });
    if (this.beam.visible) this.beam.material.opacity = 0.065 + Math.sin(now * 0.003) * 0.012;
    if (this.glow.visible) this.glow.material.opacity = 0.5 + Math.sin(now * 0.006) * 0.25;
  }
}

// ======================= WEREWOLF =======================
export const ROLES = {
  wolf: { name: 'Werewolf', icon: '🐺', color: '#ff8a8a', win: 'Win when you are as many as the villagers.', what: 'At night, choose a victim together.' },
  detective: { name: 'Detective', icon: '🔍', color: '#8ac6ff', win: 'Win when every werewolf is gone.', what: 'Each night, find out about one player.' },
  doctor: { name: 'Doctor', icon: '💉', color: '#9ff5b8', win: 'Win when every werewolf is gone.', what: 'Each night, protect one player.' },
  villager: { name: 'Villager', icon: '🌾', color: '#ffe08a', win: 'Win when every werewolf is gone.', what: 'Watch, talk, and vote well.' },
  narrator: { name: 'Narrator', icon: '📖', color: '#d9c2ff', win: 'You run the night. You see everything.', what: 'Say the lines out loud, then go on.' },
};

/** The pictures on the role cards, in the middle of a 180 × 252 card: paper cut-outs under a big moon. */
export const ROLE_ART = {
  scene(g, sky, ground) {
    g.fillStyle = sky; g.fillRect(18, 18, 144, 150);
    g.fillStyle = 'rgba(255,246,214,.9)'; g.beginPath(); g.arc(122, 58, 24, 0, 7); g.fill();
    g.fillStyle = ground; g.beginPath(); g.moveTo(18, 168); g.lineTo(18, 138); g.quadraticCurveTo(60, 116, 100, 134); g.quadraticCurveTo(136, 148, 162, 128); g.lineTo(162, 168); g.fill();
  },
  wolf(g) {
    this.scene(g, '#5b1f2a', '#2a0f16');
    g.fillStyle = '#16090d';
    g.beginPath(); g.moveTo(50, 168); g.quadraticCurveTo(46, 118, 62, 98); g.lineTo(58, 62); g.lineTo(78, 82); g.lineTo(94, 80); g.lineTo(112, 58); g.lineTo(110, 92); g.lineTo(136, 112); g.lineTo(128, 124); g.lineTo(102, 126); g.quadraticCurveTo(108, 150, 118, 168); g.fill();
    g.fillStyle = '#ffd24a'; g.beginPath(); g.moveTo(84, 98); g.lineTo(100, 94); g.lineTo(96, 103); g.fill();
    g.fillStyle = '#f4ead2'; [108, 117, 125].forEach((x) => { g.beginPath(); g.moveTo(x - 3, 124); g.lineTo(x + 3, 123); g.lineTo(x, 131); g.fill(); });
  },
  person(g, coat, skin, hair) {
    g.fillStyle = coat; g.beginPath(); g.moveTo(48, 168); g.quadraticCurveTo(50, 122, 84, 120); g.quadraticCurveTo(118, 122, 120, 168); g.fill();
    g.fillStyle = skin; g.beginPath(); g.ellipse(84, 94, 20, 25, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(87, 101, 7, 9, 0.2, 0, 7); g.fillStyle = '#d99a77'; g.fill();
    g.fillStyle = hair; g.beginPath(); g.ellipse(84, 78, 22, 14, 0, Math.PI, 0); g.fill();
    g.fillStyle = '#1a1210'; [76, 94].forEach((x) => { g.beginPath(); g.arc(x, 90, 2.6, 0, 7); g.fill(); });
  },
  detective(g) {
    this.scene(g, '#274a66', '#152a3c'); this.person(g, '#8a6a43', '#efc3a0', '#3c2a1e');
    g.fillStyle = '#6b4f30'; g.fillRect(58, 72, 52, 7); g.beginPath(); g.roundRect(67, 50, 34, 24, 8); g.fill();
    g.strokeStyle = '#e9c46a'; g.lineWidth = 6; g.beginPath(); g.arc(126, 118, 17, 0, 7); g.stroke(); g.fillStyle = 'rgba(200,235,255,.45)'; g.fill();
    g.beginPath(); g.moveTo(138, 131); g.lineTo(152, 150); g.stroke();
  },
  doctor(g) {
    this.scene(g, '#2d6350', '#173a2e'); this.person(g, '#f3f1ea', '#e7b48f', '#8a8580');
    g.strokeStyle = '#41525c'; g.lineWidth = 3.5; g.beginPath(); g.moveTo(70, 122); g.quadraticCurveTo(72, 150, 86, 150); g.quadraticCurveTo(98, 150, 99, 122); g.stroke(); g.fillStyle = '#41525c'; g.beginPath(); g.arc(86, 153, 6, 0, 7); g.fill();
    g.fillStyle = '#7a4a2a'; g.beginPath(); g.roundRect(116, 130, 38, 28, 5); g.fill(); g.fillStyle = '#7ddb9b'; g.beginPath(); g.moveTo(135, 153); g.bezierCurveTo(116, 140, 128, 130, 135, 139); g.bezierCurveTo(142, 130, 154, 140, 135, 153); g.fill();
  },
  villager(g) {
    this.scene(g, '#a8702c', '#57391a'); this.person(g, '#56733a', '#f0c8a5', '#5d3a20');
    g.fillStyle = '#e3c069'; g.beginPath(); g.ellipse(84, 72, 36, 7, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(84, 66, 19, 13, 0, Math.PI, 0); g.fill();
    g.strokeStyle = '#4a2f18'; g.lineWidth = 5; g.beginPath(); g.moveTo(136, 168); g.lineTo(136, 92); g.stroke(); g.lineWidth = 3.5; [126, 136, 146].forEach((x) => { g.beginPath(); g.moveTo(136, 102); g.lineTo(x, 96); g.lineTo(x, 72); g.stroke(); });
  },
};

// The one who tells the story: an open book under the moon.
ROLE_ART.narrator = (g) => {
  ROLE_ART.scene(g, '#41325f', '#231a38');
  g.fillStyle = '#7a4a2a'; g.fillRect(40, 104, 100, 50);
  for (const s of [-1, 1]) { g.fillStyle = '#f6efdc'; g.beginPath(); g.moveTo(90, 108); g.quadraticCurveTo(90 + s * 24, 90, 90 + s * 46, 102); g.lineTo(90 + s * 46, 146); g.quadraticCurveTo(90 + s * 24, 136, 90, 152); g.fill(); g.strokeStyle = '#b8a98a'; g.lineWidth = 2; for (let y = 114; y < 138; y += 8) { g.beginPath(); g.moveTo(90 + s * 10, y); g.lineTo(90 + s * 38, y - 6); g.stroke(); } }
};

/** Fronts of the role cards and their back, on one picture (five cells). */
function roleSheet() {
  const names = ['wolf', 'detective', 'doctor', 'villager', 'back'];
  const W = 180, H = 252;
  const map = TX.canvasTex(W * 5, H, (g) => names.forEach((n, i) => {
    g.save(); g.translate(i * W, 0);
    const back = n === 'back';
    g.fillStyle = back ? '#1d2140' : '#f4ead2'; g.fillRect(0, 0, W, H);
    g.strokeStyle = back ? '#c9a14a' : '#5a3a1c'; g.lineWidth = 7; g.strokeRect(6, 6, W - 12, H - 12);
    g.textAlign = 'center';
    if (back) { g.fillStyle = '#f5e6b3'; g.beginPath(); g.arc(W / 2, H / 2, 50, 0, 7); g.fill(); g.fillStyle = '#1d2140'; g.beginPath(); g.arc(W / 2 + 20, H / 2 - 9, 43, 0, 7); g.fill(); } else {
      ROLE_ART[n](g);
      g.fillStyle = n === 'wolf' ? '#9c1c1c' : '#2a1c10'; g.font = '700 29px Georgia, serif'; g.fillText(ROLES[n].name, W / 2, 212);
    }
    g.restore();
  }));
  const geo = (name) => {
    const face = (n, down) => { const p = new THREE.PlaneGeometry(CARD.w, CARD.h); const uv = p.attributes.uv; const i = names.indexOf(n); for (let k = 0; k < 4; k++) uv.setX(k, (i + uv.getX(k)) / 5); p.rotateX(down ? Math.PI / 2 : -Math.PI / 2); p.translate(0, down ? -0.001 : 0.001, 0); return p; };
    const a = face(name, false), b = face('back', true);
    const g = new THREE.BufferGeometry();
    ['position', 'normal', 'uv'].forEach((k) => { const x = a.attributes[k], y = b.attributes[k]; const arr = new Float32Array(x.array.length + y.array.length); arr.set(x.array); arr.set(y.array, x.array.length); g.setAttribute(k, new THREE.BufferAttribute(arr, x.itemSize)); });
    g.setIndex([...a.index.array, ...[...b.index.array].map((v) => v + 4)]);
    return g;
  };
  return { material: new THREE.MeshStandardMaterial({ map, roughness: 0.85, envMapIntensity: 0.1 }), geos: Object.fromEntries(names.slice(0, 4).map((n) => [n, geo(n)])) };
}

export class WerewolfTable extends ClubTable {
  constructor(scene, center) {
    super(scene, 'werewolf', center, { reach: 3.4 });
    this.radius = 1.94;
    this.drinkAt = 1.72;
    this.seats = ring(center, 16, 2.42);
    this.night = 0;
    this.build();
  }

  build() {
    const top = TX.canvasTex(1024, 1024, (g, W) => {
      const c = W / 2;
      g.fillStyle = '#3a2417'; g.fillRect(0, 0, W, W);
      for (let i = 0; i < 260; i++) { g.strokeStyle = `rgba(${i % 2 ? '255,200,140' : '0,0,0'},.05)`; g.lineWidth = 1 + (i % 4); g.beginPath(); const y = (i * 397) % W; g.moveTo(0, y); g.bezierCurveTo(W / 3, y + 14, W / 1.5, y - 14, W, y + 5); g.stroke(); }
      g.strokeStyle = 'rgba(214,170,98,.75)'; g.lineWidth = 5;
      [0.9, 0.86, 0.42].forEach((r) => { g.beginPath(); g.arc(c, c, c * r, 0, 7); g.stroke(); });
      g.fillStyle = 'rgba(214,170,98,.8)'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 38px Georgia, serif';
      const text = ' · ONE OF YOU IS NOT WHAT THEY SEEM · THE MOON IS UP · TRUST NOBODY';
      [...text].forEach((ch, i) => { const a = (i / text.length) * Math.PI * 2; g.save(); g.translate(c + Math.cos(a) * c * 0.64, c + Math.sin(a) * c * 0.64); g.rotate(a + Math.PI / 2); g.fillText(ch, 0, 0); g.restore(); });
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; g.beginPath(); g.moveTo(c + Math.cos(a) * c * 0.2, c + Math.sin(a) * c * 0.2); g.lineTo(c + Math.cos(a) * c * 0.4, c + Math.sin(a) * c * 0.4); g.stroke(); }
    });
    this.statics.add(roundTable(1.88, { top: new THREE.MeshStandardMaterial({ map: top, roughness: 0.55 }), body: wood('#6d4a33') }));
    const mats = { wood: wood('#5f3f2b'), soft: hide('#3c1016'), eye: new THREE.MeshBasicMaterial({ color: '#d59a2a' }) };
    this.seats.forEach((s) => { const c = chair('wolf', mats); c.position.set(s.x - this.center.x, 0, s.z - this.center.z); c.rotation.y = s.yaw; this.statics.add(c); });
    // Candles in the middle, burnt down to different heights.
    const wax = new THREE.MeshStandardMaterial({ color: '#efe2bf', roughness: 0.6, emissive: '#6a3c10', emissiveIntensity: 0.5 });
    const plate = brass();
    const at = [[0, 0, 0.17], [0.09, 0.05, 0.12], [-0.08, 0.07, 0.09], [0.02, -0.1, 0.14], [-0.9, 0.45, 0.1], [0.95, 0.35, 0.12], [0.1, -1.02, 0.11], [-0.35, 0.98, 0.09]];
    at.forEach(([x, z, h]) => { const m = new THREE.Mesh(Cyl(0.021, 0.024, h, 14), wax); m.position.set(x, TOP + h / 2 + 0.006, z); m.castShadow = true; this.statics.add(m); });
    [[0, 0, 0.17], [-0.9, 0.45, 0.06], [0.95, 0.35, 0.06], [0.1, -1.02, 0.06], [-0.35, 0.98, 0.06]].forEach(([x, z, r]) => { const m = new THREE.Mesh(TurnedSmooth([[0, 0.001], [r * 0.9, 0.002], [r, 0.012], [r * 0.96, 0.014], [0, 0.006]], 30), plate); m.position.set(x, TOP, z); this.statics.add(m); });
    this.flames = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0085, 10, 8).scale(1, 2.3, 1).translate(0, 0.014, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.6, 0.8), toneMapped: false }), at.length);
    this.flames.userData.dynamic = true;
    this.flames.frustumCulled = false;
    this.flameAt = at.map(([x, z, h]) => new THREE.Vector3(x, TOP + h + 0.008, z));
    this.root.add(this.flames);
    // The narrator's lectern, by the moon window.
    const lec = new THREE.Group();
    const W = wood('#6d4a33');
    const add = (geo, m, x, y, z, rx = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.x = rx; o.castShadow = true; lec.add(o); return o; };
    add(TurnedSmooth([[0.2, 0], [0.19, 0.05], [0.07, 0.1], [0.05, 0.5], [0.08, 0.9], [0.1, 1.0]], 24), W, 0, 0, 0);
    add(Rounded(0.5, 0.035, 0.38, 2, 0.01), W, 0, 1.04, 0, -0.35);
    [-1, 1].forEach((s) => { const o = add(Rounded(0.19, 0.022, 0.27, 2, 0.008), new THREE.MeshStandardMaterial({ color: '#efe6cf', roughness: 0.9 }), s * 0.1, 1.072, 0, -0.35); o.rotation.z = -s * 0.08; });
    lec.position.set(-3.75, 0, 0);
    lec.rotation.y = -Math.PI / 2;
    this.statics.add(lec);
    this.lectern = { minX: this.center.x - 4.0, maxX: this.center.x - 3.5, minZ: this.center.z - 0.28, maxZ: this.center.z + 0.28 };

    this.sheet = roleSheet();
    this.cards = this.seats.map(() => null);
    this.marks = this.seats.map((_, k) => { const l = new Label(this.root, 0.13); l.sprite.position.copy(this.spot(k, 2.36, 0, 1.86)); return l; });
    // Red eyes, seen only by the pack.
    const eye = new THREE.SpriteMaterial({ map: TX.canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 30); r.addColorStop(0, 'rgba(255,220,200,1)'); r.addColorStop(0.18, 'rgba(255,40,20,1)'); r.addColorStop(0.5, 'rgba(255,0,0,.35)'); r.addColorStop(1, 'rgba(255,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.eyes = [];
    for (let i = 0; i < 10; i++) { const s = new THREE.Sprite(eye); s.scale.set(0.085, 0.085, 1); s.visible = false; s.userData.dynamic = true; this.root.add(s); this.eyes.push(s); }
  }

  cardFor(k, on) {
    let c = this.cards[k];
    if (on && !c) { c = this.cards[k] = new THREE.Mesh(this.sheet.geos.villager, this.sheet.material); c.userData.dynamic = true; c.quaternion.copy(this.cardTurn(k, false)); c.position.copy(this.spot(k, 1.5, 0, TOP + 0.003)); this.root.add(c); }
    if (!on && c) { c.removeFromParent(); this.cards[k] = null; }
    return c;
  }
  cardTurn(k, up) { return new THREE.Quaternion().setFromEuler(new THREE.Euler(up ? 0 : Math.PI, this.seats[k].yaw, 0, 'YXZ')); }
  point(k, j, ms) { const p = this.person(k); if (p && j >= 0) p.play('accuse', ms / 1000, side(this.seats[k], this.seats[k].yaw, this.seats[j])); }

  play(ev, ms) {
    const mid = this.world(new THREE.Vector3(0, 1.4, 0));
    switch (ev.t) {
      case 'cards': {
        this.marks.forEach((m) => m.set(''));
        this.seats.forEach((_, k) => this.cardFor(k, false));
        ev.seats.forEach((k, i) => { const c = this.cardFor(k, true); c.position.set(0, TOP + 0.2, 0); this.tween(c, { to: this.spot(k, 1.5, 0, TOP + 0.003), dur: 480, delay: (i * (ms - 800)) / ev.seats.length, arc: 0.12 }); this.onSound('deal', this.world(this.spot(k, 1)), { delay: (i * (ms - 800)) / ev.seats.length / 1000 }); });
        break;
      }
      case 'night': this.marks.forEach((m) => m.set('')); this.wantNight = 1; this.onSound('howl', this.world(new THREE.Vector3(-5.5, 2, 0)), {}); break;
      case 'sunrise': this.wantNight = 0; this.onSound('rooster', this.world(new THREE.Vector3(-5.5, 2, 0)), {}); break;
      case 'out': {
        const k = ev.seat;
        const p = this.person(k);
        if (p) p.play('faint', Math.min(2.4, ms / 1000 - 0.3));
        this.onSound('thud', this.world(this.spot(k, 2.6, 0, 0.3)), {});
        setTimeout(() => { this.onPuff(this.world(this.spot(k, 2.7, 0, 0.55))); this.onSound('whoosh', this.world(this.spot(k, 2.6, 0, 0.6)), {}); }, Math.min(1700, ms * 0.5));
        this.reveal(k, ev.role, ms * 0.3);
        break;
      }
      case 'vote': this.onSound('ready', mid, {}); break;
      case 'discuss': this.wantNight = 0; break;
      case 'over': this.wantNight = 0; this.onSound(ev.winner === 'wolves' ? 'howl' : 'win', mid, {}); break;
      default: break;
    }
  }
  reveal(k, role, delay = 0) {
    const c = this.cardFor(k, true);
    if (!role || !this.sheet.geos[role]) return;
    c.geometry = this.sheet.geos[role];
    if (c.userData.up) return;
    c.userData.up = true;
    this.tween(c, { to: this.spot(k, 1.5, 0, TOP + 0.004), rotTo: this.cardTurn(k, true), dur: 600, delay, arc: 0.14 });
  }

  layout(s) {
    const g = s.game;
    const by = new Map((g ? g.players : []).map((p) => [p.seat, p]));
    this.wantNight = s.night ? 1 : 0;
    this.seats.forEach((_, k) => {
      const p = by.get(k);
      const c = this.cardFor(k, Boolean(p));
      if (c) {
        // Face up for everybody only once it's public; your own you peek at.
        const open = p.role && (!p.alive || s.phase === 'over');
        if (open) this.reveal(k, p.role);
        else if (c.userData.up) { c.userData.up = false; c.quaternion.copy(this.cardTurn(k, false)); }
      }
    });
    // Votes: how many point at each player, and the arms that point.
    const tally = new Map();
    if (g && g.votes) Object.entries(g.votes).forEach(([from, to]) => {
      if (to) tally.set(to, (tally.get(to) || 0) + 1);
      const key = `${from}>${to}`;
      if (this.pointed !== undefined && !this.pointed.has(key) && to) this.point(this.seatOfId(from), this.seatOfId(to), 2600);
    });
    this.pointed = new Set(Object.entries((g && g.votes) || {}).map(([a, b]) => `${a}>${b}`));
    const picks = s.me && s.me.picks ? Object.values(s.me.picks) : [];
    s.seats.forEach((p, k) => {
      if (!p) { this.marks[k].set(''); return; }
      const v = tally.get(p.id);
      const w = picks.filter((x) => x === p.id).length;
      this.marks[k].set(v ? `${v} vote${v > 1 ? 's' : ''}` : w ? '🐺'.repeat(Math.min(3, w)) : '', v ? '#ffe08a' : '#ff9a9a');
    });
    const wolves = g && s.night && s.phase === 'wolves' && s.me && (s.me.role === 'wolf' || s.me.ghost || s.me.role === 'narrator') ? g.players.filter((p) => p.role === 'wolf' && p.alive && p.id !== this.myId) : [];
    this.pack = wolves.map((p) => p.seat);
  }

  onPuff() {}
  ghosts() { const v = this.view; const g = v && v.game; return g && v.phase !== 'idle' ? g.players.filter((p) => !p.alive).map((p) => p.id) : []; }
  colliders() { return [this.collider(), this.lectern]; }
  important(k) { return [this.world(new THREE.Vector3(0, TOP + 0.05, 0)), ...(k >= 0 ? [this.world(this.spot(k, 1.5))] : [])]; }
  tableCamera(yaw) {
    const back = 1.5, up = 3.0;
    return { pos: this.center.clone().add(new THREE.Vector3(Math.sin(yaw) * back, TOP + up - 0.3, Math.cos(yaw) * back)), quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.atan2(up, back), yaw, 0, 'YXZ')) };
  }

  update(now, dt) {
    super.update(now, dt);
    this.night += ((this.wantNight || 0) - this.night) * Math.min(1, dt * 1.4);
    const m = this.tmpM || (this.tmpM = new THREE.Matrix4());
    this.flameAt.forEach((p, i) => { const k = 0.85 + Math.sin(now * 0.011 + i * 2.1) * 0.12 + Math.sin(now * 0.027 + i) * 0.08; m.makeScale(k, k * (1 + Math.sin(now * 0.017 + i * 4) * 0.12), k).setPosition(p.x + Math.sin(now * 0.006 + i) * 0.0012, p.y, p.z); this.flames.setMatrixAt(i, m); });
    this.flames.instanceMatrix.needsUpdate = true;
    const pack = this.pack || [];
    const v = this.tmpV || (this.tmpV = new THREE.Vector3());
    this.eyes.forEach((e, i) => {
      const k = pack[i >> 1];
      const p = k !== undefined ? this.person(k) : null;
      e.visible = Boolean(p);
      if (p) e.position.copy(this.root.worldToLocal(p.j.head.localToWorld(v.set((i & 1 ? 1 : -1) * 0.058, 0.045, -0.17))));
    });
    // A lifted corner when somebody looks at their own card.
    this.peeks.forEach((w, k) => { const c = this.cards[k]; if (c && !c.userData.up && !this.moving(c)) c.quaternion.copy(this.cardTurn(k, false)).multiply(this.tmpQ.setFromAxisAngle(X, w * 0.5)); });
  }
}
const X = new THREE.Vector3(1, 0, 0);
