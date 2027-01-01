import * as THREE from 'three';
import NAMES from '/shared/names.js';
import SPOTS from '/shared/roomSpots.js';
import { CLUB_TABLES, zoneAt } from './venueLayout.js';
import { BlackjackTable } from './blackjackTable.js';
import { LiarsTable } from './liarsTable.js';
import { drawLiarCard } from './liarCards.js';
import { SpyTable, WerewolfTable, ROLES, ROLE_ART } from './backRoomTables.js';
import { PoolTable3D } from './poolTable.js';
import { Held } from './held.js';
import { mergeStatic } from './perf.js';
import { upgrade } from './materials.js';
import * as sfx from './sfx.js';
import { ScoreSlate, fmtProfit } from './chalkboard.js';

/** Where Space shows you something of your own. */
const PEEKS = new Set(['liars', 'spy', 'werewolf']);
const HEAR = 9; // metres: how far a dealer's voice carries
/** The chalkboards: beside the dealer (his head would hide one behind him), in the Back Room (both tables share one), in Liar's Corner. */
const SLATES = {
  blackjack: { x: 12.6, y: 2, z: 10.98, yaw: Math.PI, zone: 'main' },
  back: { x: -18.4, y: 2.05, z: 12.83, yaw: Math.PI, zone: 'back' },
  liars: { x: -30, y: 2.15, z: 13.17, yaw: 0, zone: 'liars' },
  pool: { x: -34.97, y: 2, z: -5.9, yaw: Math.PI / 2, zone: 'games' },
};
/** [name, number] of everybody with a score, best first. */
const ranked = (list, key) => (list || []).filter((s) => s.name).map((s) => [s.name, s[key] || 0]).sort((a, b) => b[1] - a[1]);

/** The newer tables in the 3D room: what world.js and main.js need to know about them. */
export class ClubWorld {
  constructor(world) {
    this.world = world;
    const at = (n) => CLUB_TABLES[n];
    this.tables = {
      blackjack: new BlackjackTable(world.scene, at('blackjack')),
      spy: new SpyTable(world.scene, at('spy')),
      werewolf: new WerewolfTable(world.scene, at('werewolf')),
      liars: new LiarsTable(world.scene, at('liars')),
      pool: new PoolTable3D(world.scene, at('pool')),
    };
    this.tables.pool.setHands([world.buildFpHand(), world.buildFpHand()]);
    this.onCaption = () => {};  // (table, text, ev) for the screens
    this.onView = () => {};     // (table, view)
    this.onEvent = () => {};
    this.slates = {};
    Object.entries(SLATES).forEach(([k, p]) => {
      const at3 = new THREE.Vector3(p.x, p.y, p.z);
      const s = this.slates[k] = new ScoreSlate({ onSound: (n) => { if (zoneAt(world.me.x, world.me.z) === p.zone) sfx.play(n, { at: at3, ref: 1.4, strokes: 5 }); } });
      s.group.position.copy(at3);
      s.group.rotation.y = p.yaw;
      world.scene.add(s.group);
    });
    this.held = new Held(world.camera, [world.buildFpHand(), world.buildFpHand()]);
    Object.entries(this.tables).forEach(([name, tb]) => {
      tb.person = (k) => { const s = tb.state && tb.state.seats[k]; const e = s && world.players.get(s.id); return e && e.table === name ? e.avatar : null; };
      tb.onSound = (snd, pos, o) => { if (world.venue.visible.has(CLUB_TABLES[name].zone) || this.hears(tb)) sfx.play(snd, { ref: 1.3, ...o, at: pos }); };
      tb.onSay = (text, ev) => this.say(name, text, ev);
      tb.onView = (v) => { this.ghosts(); this.hold(); this.chalk(); this.onView(name, v); };
      tb.onEvent = (ev) => this.onEvent(name, ev);
      tb.onPuff = (pos) => { for (let i = 0; i < 26; i++) world.smoke.emit(pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, Math.random() * 0.7, (Math.random() - 0.5) * 0.5)), { vel: new THREE.Vector3((Math.random() - 0.5) * 0.7, 0.25 + Math.random() * 0.5, (Math.random() - 0.5) * 0.7), size: 0.13, life: 1.5 + Math.random() * 0.8, opacity: 0.5, grow: 0.28, color: '#e6e2da' }); };
      tb.onErrand = (k, err) => { const s = tb.state && tb.state.seats[k]; const e = s && world.players.get(s.id); if (e) e.errand = err; };
      tb.onHeat = (av, kind) => this.heat(av, kind);
      upgrade(tb.root);
      mergeStatic(tb.statics);
    });
  }

  /** Steam from the ears, a flame from the mouth, smoke when it's over. In your own face it stays below your eyes. */
  heat(av, kind) {
    const w = this.world;
    const yaw = av.group.rotation.y;
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const r = (n) => (Math.random() - 0.5) * n;
    if (kind === 'steam') {
      const side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(Math.random() < 0.5 ? 1 : -1);
      w.smoke.emit(av.headWorld().addScaledVector(side, 0.17), { vel: side.clone().multiplyScalar(0.9).add(new THREE.Vector3(r(0.1), 0.35, r(0.1))), size: 0.045, life: 0.8, opacity: 0.6, grow: 0.16, color: '#ffffff' });
      return;
    }
    const mouth = av.mouthWorld().addScaledVector(fwd, 0.05);
    const c = kind === 'fire' ? ['#ffd23c', '#ff8a1c', '#ff4a10'][Math.floor(Math.random() * 3)] : '#9a948c';
    w.smoke.emit(mouth, { vel: fwd.clone().multiplyScalar(kind === 'fire' ? 2.3 + Math.random() : 0.4).add(new THREE.Vector3(r(0.5), 0.1 + r(0.4), r(0.5))), size: 0.05, life: kind === 'fire' ? 0.45 : 1.1, opacity: 0.85, grow: kind === 'fire' ? 0.3 : 0.14, color: c, spark: kind === 'fire', force: kind === 'fire' });
  }

  /** Tonight's scores on the chalkboards. Drawn from what has been shown, so they never run ahead of the cards. */
  chalk() {
    const v = (n) => this.tables[n].view || {};
    const bj = v('blackjack');
    this.slates.blackjack.set({
      title: 'Blackjack tonight',
      lists: [{ head: 'Player', unit: 'Maka', rows: ranked(bj.session, 'net').map(([n, x]) => [n, fmtProfit(x)]) }],
      foot: `Dealer tips tonight: ${bj.tips || 0} Maka`,
    });
    this.slates.back.set({ title: 'The Back Room', lists: [{ head: NAMES.spy, unit: 'points', rows: ranked(v('spy').scores, 'points') }, { head: 'Werewolf', unit: 'wins', rows: ranked(v('werewolf').session, 'wins') }] });
    this.slates.liars.set({ title: 'Last one sitting', lists: [{ head: 'Liar', unit: 'wins', rows: ranked(v('liars').session, 'wins') }] });
    const g = v('pool').game;
    const side = (i) => g.teams[i].players.map((p) => p.name).join(' & ');
    this.slates.pool.set({
      title: g && g.mode !== 'practice' ? `Frame ${g.frame}, race to ${g.raceTo}` : '8-ball',
      lists: [...(g && g.mode !== 'practice' ? [{ head: 'Playing now', unit: 'frames', rows: [0, 1].map((i) => [side(i), g.teams[i].wins]) }] : []), { head: 'Matches', unit: 'wins', rows: ranked(v('pool').session, 'wins') }],
    });
  }

  colliders() { return [...Object.values(this.tables).map((t) => t.collider()), this.tables.werewolf.lectern]; }

  /** What each area draws besides its walls. */
  addTo(byArea) {
    Object.entries(this.tables).forEach(([name, tb]) => {
      const list = byArea[CLUB_TABLES[name].zone] = byArea[CLUB_TABLES[name].zone] || [];
      list.push(tb.root);
      if (tb.dealer) { tb.dealer.group.userData.reach = 1; list.push(tb.dealer.group); }
    });
    Object.entries(SLATES).forEach(([k, p]) => { const g = this.slates[k].group; g.userData.reach = 1.3; (byArea[p.zone] = byArea[p.zone] || []).push(g); });
  }

  sync(name, state, myId) { this.tables[name].sync(state, myId); this.hold(); }

  /** Can you hear what is said at this table? */
  hears(tb) {
    const w = this.world;
    const seat = w.mySeat();
    if (seat) return this.tables[seat.table] === tb;
    return zoneAt(w.me.x, w.me.z) === CLUB_TABLES[tb.name].zone && Math.hypot(w.me.x - tb.center.x, w.me.z - tb.center.z) < HEAR;
  }

  say(name, text, ev) {
    const tb = this.tables[name];
    if (!this.hears(tb)) return;
    this.onCaption(name, text, ev);
    const w = this.world;
    // Players say their own lines at Gënjeshtari: their recording, or the announcer.
    const own = name === 'liars' && ['play', 'bid', 'liar'].includes(ev.t) ? tb.state.seats[ev.seat] : null;
    if (own) {
      if (w.onActBubble) w.onActBubble(own.id, ev.t === 'liar' ? 'GËNJESHTAR!' : text, ev.t === 'liar' ? 'fold' : '');
      w.speakLine(own.id, ev.t === 'liar' ? 'liar' : null, ev.t === 'liar' ? 'LIAR!' : text, ev.t === 'liar' ? 'GËNJESHTAR!' : text, true);
      return;
    }
    if (ev.t === 'chili') return; // the flames speak for themselves
    if (w.onAnnounce) w.onAnnounce(text);
  }

  // ---------------- peeking ----------------
  canPeek(name) {
    if (!PEEKS.has(name)) return false;
    const v = this.tables[name].view;
    if (!v || !v.me) return false;
    if (name === 'liars') return Boolean(v.me.alive && (v.me.hand.length || v.me.dice.length));
    if (name === 'spy') return ['playing', 'vote', 'final'].includes(v.phase);
    return v.me.role !== undefined && v.me.role !== 'narrator';
  }

  setPeek(id, on) {
    const e = this.world.players.get(id);
    if (!e || !this.tables[e.table] || !PEEKS.has(e.table)) return false;
    const was = e.avatar.peeking;
    e.avatar.peeking = Boolean(on);
    this.tables[e.table].setPeek(e.seat, on);
    if (on && !was) sfx.play(e.table === 'liars' ? 'deal' : 'paper', { at: e.avatar.headWorld(new THREE.Vector3()), ref: 1.2, gain: 0.5 });
    if (id === this.world.localId) { this.peeking = Boolean(on); this.hold(); }
    return true;
  }

  /** The thing in your hands while you peek. */
  hold() {
    const seat = this.world.mySeat();
    const name = seat && seat.table;
    const v = this.tables[name] && this.tables[name].view;
    const list = this.peeking && v && this.canPeek(name) ? this.heldCards(name, v) : [];
    if (list.length) this.held.set(list);
    this.held.open = list.length > 0;
  }

  heldCards(name, v) {
    const frame = (g, W, H, bg = '#fbf8ef', line = '#b9ad94') => { g.fillStyle = bg; g.beginPath(); g.roundRect(3, 3, W - 6, H - 6, 18); g.fill(); g.strokeStyle = line; g.lineWidth = 4; g.stroke(); g.textAlign = 'center'; };
    if (name === 'liars') {
      if (!v.me.hand.length) return []; // dice: you look under your own cup
      return v.me.hand.map((c, i) => ({
        key: `${c.c}`, w: 0.088, h: 0.124,
        draw: (g, W, H) => {
          const joker = c.k === 'X';
          const good = joker || (v.game && c.k === v.game.table);
          drawLiarCard(g, W, H, c.k);
          // A green or red corner: would this one be true?
          g.fillStyle = good ? '#1f8a4c' : '#a8323a'; g.beginPath(); g.arc(W - 30, 30, 17, 0, 7); g.fill(); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '700 22px Inter, "Segoe UI", sans-serif'; g.fillText(joker ? '★' : good ? '✓' : '✕', W - 30, 38);
        },
      }));
    }
    if (name === 'spy') {
      const spy = v.me.spy;
      return [{
        key: spy ? 'spy' : `${v.me.location}|${v.me.role}`, w: 0.2, h: 0.235,
        draw: (g, W, H) => {
          frame(g, W, H, '#e3c287', '#8a6630');
          g.fillStyle = '#fbf8ef'; g.fillRect(26, 34, W - 52, H - 66);
          g.fillStyle = '#7a1518'; g.font = '900 30px "Courier New", monospace'; g.fillText('TOP SECRET', W / 2, 80);
          g.font = '110px "Segoe UI Emoji", sans-serif'; g.fillStyle = '#222'; g.fillText(spy ? '🕵️' : '📍', W / 2, 212);
          const fit = (t, y, size, color, weight = 800) => { let s = size; do { g.font = `${weight} ${s}px Inter, "Segoe UI", sans-serif`; s -= 2; } while (g.measureText(t).width > W - 76 && s > 16); g.fillStyle = color; g.fillText(t, W / 2, y); };
          if (spy) { fit('You are the SPY', 292, 50, '#a4161a'); fit('Find out where they are.', 348, 29, '#333', 500); fit('Nobody may notice.', 388, 29, '#333', 500); } else { fit(v.me.location, 280, 48, '#16181f'); const en = v.round && v.round.en && v.round.en[v.me.location]; if (en) fit(en, 312, 24, '#666', 500); fit('You are', 350, 26, '#777', 500); fit(v.me.role, 392, 42, '#1c5a86'); }
        },
      }];
    }
    const R = ROLES[v.me.role] || ROLES.villager;
    return [{
      key: v.me.role, w: 0.165, h: 0.235,
      draw: (g, W, H) => {
        frame(g, W, H, '#f4ead2', '#5a3a1c');
        g.save(); g.translate(W / 2 - 135, 6); g.scale(1.5, 1.5); g.beginPath(); g.roundRect(18, 18, 144, 150, 10); g.clip(); (ROLE_ART[v.me.role] ? ROLE_ART[v.me.role](g) : ROLE_ART.villager(g)); g.restore();
        g.font = '800 50px Georgia, serif'; g.fillStyle = v.me.role === 'wolf' ? '#9c1c1c' : '#2a1c10'; g.fillText(R.name, W / 2, 312);
        g.font = '600 24px Inter, "Segoe UI", sans-serif'; g.fillStyle = '#4a3826';
        const wrap = (t, y) => { const words = t.split(' '); let line = ''; words.forEach((w) => { if (g.measureText(`${line}${w}`).width > W - 56) { g.fillText(line.trim(), W / 2, y); y += 31; line = ''; } line += `${w} `; }); g.fillText(line.trim(), W / 2, y); return y + 40; };
        wrap(R.win, wrap(R.what, 372));
      },
    }];
  }

  // ---------------- ghosts ----------------
  ghosts() {
    const dead = new Set([...this.tables.liars.ghosts(), ...this.tables.werewolf.ghosts()]);
    this.dead = dead;
    this.world.players.forEach((e, id) => e.avatar.setGhost(dead.has(id)));
  }

  // ---------------- drinks, ashtrays, heads in the way ----------------
  drinkSpot(e) { return this.tables[e.table].drinkSpot(e.seat); }
  ashtraySpot(e) {
    const tb = this.tables[e.table];
    const s = tb.seats[e.seat];
    const r = tb.radius + 0.1;
    const list = SPOTS.ASHTRAYS.filter((a) => Math.hypot(a.x - tb.center.x, a.z - tb.center.z) < r);
    if (!list.length) return null;
    const a = list.reduce((m, x) => (Math.hypot(x.x - s.x, x.z - s.z) < Math.hypot(m.x - s.x, m.z - s.z) ? x : m));
    return new THREE.Vector3(a.x, a.y, a.z);
  }

  tip({ id, table, amount, total }) {
    const tb = table === 'poker' ? this.world.poker : this.tables[table];
    if (!tb || !tb.tip) return;
    const k = tb.seatOfId(id);
    if (k >= 0) tb.tip(k, amount);
    if (tb.state) tb.state.tips = total;
    if (tb.view) tb.view.tips = total;
    this.chalk();
  }

  setLook(name) { [this.world.poker, ...Object.values(this.tables)].forEach((t) => { if (t.setLook) t.setLook(name); }); }

  update(now, dt) {
    const w = this.world;
    Object.values(this.tables).forEach((t) => { if (w.active !== false) t.update(now, dt); });
    this.held.update(dt, w.camera.aspect < 1);
    // Night in the Back Room.
    w.venue.zoneDim = w.venue.zoneDim || {};
    w.venue.zoneDim.back = 1 - this.tables.werewolf.night * 0.78;
  }
}
