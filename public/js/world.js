import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Avatar, STAND_EYE, DRINK_ACTIONS } from './avatar.js';
import { buildRoom, ROOM, TABLES } from './room.js';
import { MonopolyTable, TABLE_TOP as MONO_TOP } from './monopolyTable.js';
import { PokerTable } from './pokerTable.js';
import { createDrink, DRINKS, DRINK_SIPS } from './drinks.js';
import { Chalkboard } from './chalkboard.js';
import * as sfx from './sfx.js';

const WALK = 3.2;
const TABLE_Y = 0.82;
const pickLine = (lines) => lines[Math.floor(Math.random() * lines.length)];
const LINES = {
  buy: ['Mine!', 'I will take it!', 'Sold to me!'],
  jail: ['Oh no!', 'Not again!', 'Let me out!'],
  rent: ['Ouch!', 'That hurts!', 'Are you serious?'],
  winGame: ['I win! Ha ha!', 'Champion!'],
  winPot: ['Ship it!', 'Yes!', 'Come to papa!'],
  allIn: ['All in!'],
  laugh: ['ha ha ha ha!'],
  cheer: ['Woo hoo!'],
};
/** Poker actions -> the player's recorded voice line. */
const LINE_OF = { Check: 'check', Call: 'call', Raise: 'raise', Bet: 'raise', 'All-in': 'allin', Fold: 'fold' };
const BARTENDER = {
  skin: '#f2c09b', hair: '#3b2a20', top: '#f4f4f4', pants: '#1c1c1c', shoes: '#1c1c1c', hatColor: '#1c1c1c',
  hat: 'none', nose: 'potato', beard: 'none', mustache: 'handlebar', brows: 'bushy', eyes: 'normal', ears: 'normal',
  build: 'chubby', glasses: 'none', token: 'car', noseSize: 1.1, height: 1.02,
};
const RUN = 6;
const RADIUS = 0.3;
const SIT_RANGE = 1.4;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class World {
  constructor(canvas, { board, low = false, onHover, onLocalMove, onPrompt }) {
    this.canvas = canvas;
    this.board = board;
    this.low = low;
    this.onHover = onHover || (() => {});
    this.onLocalMove = onLocalMove || (() => {});
    this.onPrompt = onPrompt || (() => {});
    this.localId = null;
    this.players = new Map();
    this.tableView = false;
    this.autoViewUntil = 0;
    this.autoCam = true;
    this.inputBlocked = false;
    this.clock = new THREE.Clock();
    this.lastSend = 0;
    this.keys = new Set();
    this.mouse = new THREE.Vector2(-9, -9);
    this.mouseClient = { x: 0, y: 0 };
    this.raycaster = new THREE.Raycaster();
    this.me = { x: 0, y: 0, z: 6, vy: 0, yaw: Math.PI, pitch: -0.05, grounded: true, speed: 0 };

    // Renderer
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !low, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(low ? 1 : Math.min(window.devicePixelRatio, 1.75));
    this.renderer.shadowMap.enabled = !low;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#120c08');
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.28;
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.03, 80);
    this.camera.rotation.order = 'YXZ';

    this.room = buildRoom(this.scene, { low });
    this.monopoly = new MonopolyTable(this.scene, board, TABLES.monopoly, this.renderer);
    this.poker = new PokerTable(this.scene, TABLES.poker);
    this.colliders = [...this.room.colliders, this.monopoly.collider(), this.poker.collider()];
    this.tables = { monopoly: this.monopoly, poker: this.poker };

    // Sound: table props report their own contacts; the fireplace crackles on its own.
    this.monopoly.onSound = (name, at, opts) => sfx.play(name, { ...opts, at, ref: 1.2 });
    this.fire = sfx.startFire(this.room.sounds.fire);

    // The bar: a bartender behind the counter. Drinks thrown or set down fly here until they land.
    this.bar = this.room.bar;
    this.bartender = new Avatar(BARTENDER, { name: 'Bartender' });
    this.bartender.group.position.copy(this.bar.bartender);
    this.bartender.group.rotation.y = Math.PI; // faces the room
    const bow = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.06, 4), new THREE.MeshStandardMaterial({ color: '#b71c1c', roughness: 0.6 }));
    [-1, 1].forEach((side) => { const b = bow.clone(); b.rotation.z = side * Math.PI / 2; b.position.set(side * 0.03, 0.44, -0.12); this.bartender.j.spine.add(b); });
    this.scene.add(this.bartender.group);
    this.loose = []; // drinks no longer held: { view, pos, vel, mode, t0, ... }

    // The session scoreboard on the east wall.
    this.chalk = new Chalkboard(this.room.chalkboard.material, { onSound: (name) => sfx.play(name, { at: this.room.chalkboard.center, ref: 1.6, strokes: 8 }) });
    this.lines = null; // LinePlayer (voiceLines.js), set by main.js
    this.onAnnounce = null; // (text) => boolean

    if (!low) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.45, 0.4, 0.97);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }

    this.bindInput();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  // ---------------- input ----------------
  bindInput() {
    const c = this.canvas;
    c.addEventListener('click', () => {
      if (!this.mySeat() && !this.locked() && !this.inputBlocked) c.requestPointerLock();
    });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('mousedown', (e) => { if (this.mySeat() && (e.button === 2 || e.button === 1)) this.dragging = true; });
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
      if (!this.mySeat()) return;
      this.camera.fov = THREE.MathUtils.clamp(this.camera.fov + Math.sign(e.deltaY) * 4, 28, 80);
      this.camera.updateProjectionMatrix();
    }, { passive: true });
    window.addEventListener('keydown', (e) => {
      if (this.inputBlocked || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      this.keys.add(e.code);
      if (e.code === 'Space' && !this.mySeat()) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  locked() { return document.pointerLockElement === this.canvas; }
  unlock() { if (this.locked()) document.exitPointerLock(); }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    if (this.composer) { this.composer.setSize(w, h); this.composer.setPixelRatio(this.renderer.getPixelRatio()); }
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------------- players ----------------
  setLocal(id) { this.localId = id; }
  mine() { return this.players.get(this.localId); }
  mySeat() { const m = this.mine(); return m && m.table ? { table: m.table, seat: m.seat } : null; }
  seatPose(table, seat) { return this.tables[table].seats[seat]; }

  setRoomPlayers(list) {
    const ids = new Set(list.map((p) => p.id));
    [...this.players.keys()].forEach((id) => { if (!ids.has(id)) this.removePlayer(id); });
    list.forEach((p) => {
      let e = this.players.get(p.id);
      if (!e) {
        const avatar = new Avatar(p.avatar, { name: p.name });
        this.scene.add(avatar.group);
        this.attachSounds(avatar);
        const a = Math.random() * Math.PI * 2;
        const sp = { x: Math.cos(a) * 2, z: 6.5 + Math.sin(a) * 1.2 };
        avatar.group.position.set(sp.x, 0, sp.z);
        e = { avatar, target: { x: sp.x, y: 0, z: sp.z, ry: 0, rx: 0 }, table: null, seat: null, fresh: true };
        this.players.set(p.id, e);
        if (p.id === this.localId) { this.me.x = sp.x; this.me.z = sp.z; }
      }
      const wasSeated = e.table;
      // Chair creaks when someone sits down or stands up (not for people already seated when we arrive).
      if (!e.fresh && (p.table !== e.table || (p.table && p.seat !== e.seat))) {
        const s = p.table ? this.seatPose(p.table, p.seat) : this.seatPose(e.table, e.seat);
        sfx.play('chair', { at: { x: s.x, y: 0.45, z: s.z }, up: !p.table, ref: 1.4 });
      }
      e.fresh = false;
      if (e.table === 'poker' && (p.table !== 'poker' || p.seat !== e.seat)) { this.poker.setPeek(e.seat, false); e.avatar.peeking = false; }
      e.table = p.table;
      e.seat = p.seat;
      this.syncDrink(e, p.drink);
      e.connected = p.connected;
      e.avatar.setName(p.name);
      e.avatar.setConfig(p.avatar);
      e.avatar.group.visible = p.connected || Boolean(p.table);
      if (p.id === this.localId) {
        if (p.table && !wasSeated) {
          // Just sat down: face the table.
          const s = this.seatPose(p.table, p.seat);
          this.me.yaw = s.yaw;
          this.me.pitch = -0.55;
          this.unlock();
          this.camera.fov = 62;
          this.camera.updateProjectionMatrix();
        } else if (!p.table && wasSeated) {
          // Stood up: step back from the chair.
          const s = this.seatPose(wasSeated, e.lastSeat ?? 0);
          this.me.x = s.x + Math.sin(s.yaw) * 0.9;
          this.me.z = s.z + Math.cos(s.yaw) * 0.9;
          this.me.pitch = 0;
          this.tableView = false;
          this.camera.fov = 70;
          this.camera.updateProjectionMatrix();
        }
        e.lastSeat = p.seat ?? e.lastSeat;
      }
    });
  }

  removePlayer(id) {
    const e = this.players.get(id);
    if (!e) return;
    this.syncDrink(e, null);
    if (e.table === 'poker') this.poker.setPeek(e.seat, false);
    this.scene.remove(e.avatar.group);
    e.avatar.dispose();
    this.players.delete(id);
  }

  setImage(id, image) { const e = this.players.get(id); if (e) e.avatar.setImage(image); }
  applyMove(id, t) {
    const e = this.players.get(id);
    if (!e || id === this.localId) return;
    // First position we hear about: place them there instead of sliding (and stepping) from the spawn guess.
    if (!e.placed) { e.placed = true; if (!e.table) e.avatar.group.position.set(t.x, t.y || 0, t.z); }
    e.target = t;
  }
  setSpeaking(id, on) { const e = this.players.get(id); if (e) e.avatar.setSpeaking(on); }
  playEmote(id, name) {
    const e = this.players.get(id);
    if (!e) return;
    if (LINES[name]) this.say(id, pickLine(LINES[name]));
    e.avatar.play(name);
  }

  // ---------------- sound ----------------
  /** Footsteps on each foot contact of the walk cycle, and a thump on landing. */
  attachSounds(avatar) {
    const v = new THREE.Vector3();
    avatar.onStep = (side, speed) => {
      const at = avatar.footWorld(side, v).clone();
      sfx.play('step', { at, surface: this.surfaceAt(at.x, at.z), run: speed > 4.4, ref: 1.2, model: 'equalpower' });
    };
    avatar.onLand = (air) => {
      const at = avatar.group.position.clone();
      sfx.play('land', { at, air, surface: this.surfaceAt(at.x, at.z), ref: 1.2 });
    };
  }

  surfaceAt(x, z) {
    const soft = this.room.rugs.some((r) => (r.r ? Math.hypot(x - r.x, z - r.z) < r.r : Math.abs(x - r.x) < r.hw && Math.abs(z - r.z) < r.hd));
    return soft ? 'rug' : 'wood';
  }

  /** A voice-over line in this player's character voice, coming from their mouth. */
  say(id, text) {
    const e = this.players.get(id);
    if (!e || e.avatar.isTalking()) return;
    const av = e.avatar;
    const cfg = av.cfg || {};
    let h = 0;
    for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const pitch = (150 / (cfg.height || 1)) * ({ skinny: 1.12, chubby: 0.85 }[cfg.build] || 1) * (0.85 + (h % 100) / 330);
    const dur = sfx.say(text, { pitch, getPos: () => (this.players.has(id) ? av.headWorld(new THREE.Vector3()) : null) });
    if (dur) av.talk(dur);
  }

  // ---------------- drinks ----------------
  /** Match a player's drink to the room data ({ type, sips } or null). */
  syncDrink(e, d) {
    const cur = e.drink;
    if (cur && (!d || d.type !== cur.type)) {
      // Gone without a throw/put-down animation (e.g. they left): just remove it.
      if (!cur.leaving) { this.scene.remove(cur.view.group); cur.view.dispose(); }
      e.drink = null;
    }
    if (d && !e.drink) {
      const view = createDrink(d.type);
      view.setFill(d.sips / DRINK_SIPS, true);
      this.scene.add(view.group);
      e.drink = { type: d.type, sips: d.sips, view, holdFill: 0 };
    } else if (d && e.drink) e.drink.sips = d.sips;
    e.avatar.holding = Boolean(e.drink);
  }

  /** Drink animations everyone sees: { id, op: 'get' | 'sip' | 'drop', type, mode }. */
  drinkFx({ id, op, type, mode }) {
    const e = this.players.get(id);
    if (!e) return;
    const av = e.avatar;
    const now = performance.now();
    if (op === 'get') {
      if (!e.drink || e.drink.type !== type) this.syncDrink(e, { type, sips: DRINK_SIPS });
      e.drink.receiveAt = now;
      av.play('receive', DRINK_ACTIONS.receive);
      this.bartender.play('receive', DRINK_ACTIONS.receive);
      const at = this.bartender.handWorld('R', new THREE.Vector3());
      sfx.play('pour', { at, ref: 1.2 });
      sfx.play('clink', { at, ref: 1.2, delay: 0.75, strength: 0.6 });
    } else if (op === 'sip') {
      if (!e.drink) return;
      const seated = Boolean(e.table);
      const dur = seated ? DRINK_ACTIONS.sipSeated : DRINK_ACTIONS.sip;
      av.play(seated ? 'sipSeated' : 'sip', dur);
      const gulpAt = dur * (seated ? 0.42 : 0.36);
      e.drink.holdFill = now + gulpAt * 1000; // the level drops with the gulp
      sfx.play('gulp', { at: av.headWorld(new THREE.Vector3()), ref: 1, delay: gulpAt, model: 'equalpower' });
      if (seated) sfx.play('clink', { at: this.drinkRest(e) || av.group.position, ref: 1, delay: dur * 0.84, strength: 0.5 });
    } else if (op === 'drop') {
      const d = e.drink;
      if (!d) return;
      e.drink = null;
      av.holding = false;
      d.leaving = true;
      const pos = d.view.group.position.clone();
      const yaw = av.group.rotation.y;
      const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      if (mode === 'bar') {
        av.play('putdown', DRINK_ACTIONS.putdown);
        const to = new THREE.Vector3(THREE.MathUtils.clamp(pos.x, this.bar.zone.minX + 0.3, this.bar.zone.maxX - 0.3), this.bar.counterY, this.bar.counterZ);
        this.loose.push({ view: d.view, mode, from: pos, to, t0: now + 250, yaw });
        sfx.play('clink', { at: to, ref: 1.2, delay: 0.65 });
      } else {
        av.play('toss', DRINK_ACTIONS.toss);
        this.loose.push({ view: d.view, mode, pos, vel: fwd.multiplyScalar(2.6).setY(2.4), t0: now + 330, spin: 6 + Math.random() * 4, yaw });
      }
    }
  }

  /** Where a seated player's drink stands on the table. */
  drinkRest(e) {
    if (e.table === 'poker') return this.poker.drinkSpot(e.seat);
    if (e.table === 'monopoly') {
      const s = this.monopoly.seats[e.seat];
      const f = new THREE.Vector3(-Math.sin(s.yaw), 0, -Math.cos(s.yaw));
      const r = new THREE.Vector3(Math.cos(s.yaw), 0, -Math.sin(s.yaw));
      return new THREE.Vector3(s.x, MONO_TOP + 0.008, s.z).addScaledVector(f, 0.82).addScaledVector(r, 0.4);
    }
    return null;
  }

  updateDrinks(dt, now) {
    const t = this.clock.elapsedTime;
    const hand = new THREE.Vector3();
    const euler = new THREE.Euler(0, 0, 0, 'YXZ');
    this.players.forEach((e, id) => {
      const d = e.drink;
      if (!d) return;
      const av = e.avatar;
      const g = d.view.group;
      if (now >= d.holdFill) d.view.setFill(d.sips / DRINK_SIPS);
      d.view.update(dt, t);
      const st = av.drinkState();
      const yaw = av.group.rotation.y;
      const local = id === this.localId;
      // Your own glass in first person (your body is hidden while walking around).
      if (local && !e.table && !this.isOverview(now)) {
        const cam = this.camera;
        const recv = d.receiveAt ? Math.min(1, (now - d.receiveAt) / 700) : 1;
        const off = new THREE.Vector3(0.17, -0.2 - (1 - recv) * 0.3, -0.42).lerp(new THREE.Vector3(0.01, -0.1, -0.2), st.lift);
        g.position.copy(off.applyQuaternion(cam.quaternion)).add(cam.position);
        g.position.y -= d.view.height * 0.5;
        euler.set(st.tilt * 1.25, this.me.yaw, 0);
        g.quaternion.setFromEuler(euler);
        g.visible = true;
        return;
      }
      g.visible = e.avatar.group.visible || Boolean(e.table);
      av.handWorld('R', hand);
      hand.y -= d.view.height * 0.42;
      hand.addScaledVector(new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), -0.035); // into the palm
      let pos = hand;
      const rest = e.table ? this.drinkRest(e) : null;
      if (rest) pos = rest.lerp(hand, st.hand);
      if (d.receiveAt && now - d.receiveAt < 650) {
        // Handed over the counter by the bartender.
        const k = (now - d.receiveAt) / 650;
        const from = this.bartender.handWorld('R', new THREE.Vector3());
        from.y -= d.view.height * 0.4;
        pos = from.lerp(pos, k * k * (3 - 2 * k));
      }
      g.position.copy(pos);
      euler.set(st.tilt * 1.4, yaw, 0);
      g.quaternion.setFromEuler(euler);
    });
    // Thrown away or set on the bar.
    this.loose = this.loose.filter((L) => {
      const g = L.view.group;
      L.view.update(dt, t);
      g.visible = true;
      if (now < L.t0) return true;
      const age = (now - L.t0) / 1000;
      if (L.mode === 'bar') {
        const k = Math.min(1, age / 0.4);
        g.position.lerpVectors(L.from, L.to, k * k * (3 - 2 * k));
        g.position.y += Math.sin(k * Math.PI) * 0.12;
        g.quaternion.setFromEuler(new THREE.Euler(0, L.yaw, 0));
        if (age > 2.5) g.scale.setScalar(Math.max(0.001, 1 - (age - 2.5) / 0.5));
        if (age > 3) { this.scene.remove(g); L.view.dispose(); return false; }
        return true;
      }
      if (!L.landed) {
        L.vel.y -= 9.8 * dt;
        L.pos.addScaledVector(L.vel, dt);
        g.position.copy(L.pos);
        g.rotation.set(age * L.spin, L.yaw, age * L.spin * 0.6);
        if (L.pos.y <= 0.02) {
          L.landed = now;
          sfx.play('shatter', { at: L.pos, ref: 1.4 });
          g.position.y = 0.02;
          g.rotation.set(Math.PI / 2, L.yaw, 0);
        }
        if (age > 4) { this.scene.remove(g); L.view.dispose(); return false; }
        return true;
      }
      const gone = (now - L.landed) / 1000;
      g.scale.setScalar(Math.max(0.001, 1 - gone / 0.6));
      if (gone > 0.6) { this.scene.remove(g); L.view.dispose(); return false; }
      return true;
    });
  }

  updateBartender(dt) {
    const bt = this.bartender;
    const p = this.bar.bartender;
    let lookYaw = 0;
    const d = Math.hypot(this.me.x - p.x, this.me.z - p.z);
    if (d < 5 && !this.mySeat()) lookYaw = THREE.MathUtils.clamp(wrap(Math.atan2(-(this.me.x - p.x), -(this.me.z - p.z)) - bt.group.rotation.y), -1.1, 1.1);
    bt.lookYaw += (lookYaw - bt.lookYaw) * Math.min(1, dt * 4);
    bt.update(dt);
  }

  inBarZone(x, z) {
    const b = this.bar.zone;
    return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
  }

  // ---------------- peeking ----------------
  /** Someone holds Space to peek at their hole cards: lean in, cup the cards, lift the corners. */
  setPeek(id, on) {
    const e = this.players.get(id);
    if (!e) return;
    e.avatar.peeking = Boolean(on) && e.table === 'poker';
    if (e.table === 'poker') this.poker.setPeek(e.seat, e.avatar.peeking);
  }

  // ---------------- poker voice lines ----------------
  /** A player's recorded line from their character; otherwise the announcer; otherwise their gibberish voice. */
  speakLine(id, line, announcement, fallback) {
    const e = this.players.get(id);
    const buf = this.lines && line ? this.lines.get(id, line) : null;
    if (buf && e) {
      const av = e.avatar;
      const dur = sfx.playClip(buf, { getPos: () => (this.players.has(id) ? av.headWorld(new THREE.Vector3()) : null) });
      if (dur) { av.talk(dur); this.lastLine = { id, line, at: performance.now() }; return 'clip'; }
    }
    if (announcement && this.nearPoker() && this.onAnnounce && this.onAnnounce(announcement)) return 'announcer';
    if (fallback) { this.say(id, fallback); return 'voice'; }
    return null;
  }

  nearPoker() {
    const seat = this.mySeat();
    if (seat) return seat.table === 'poker';
    return Math.hypot(this.me.x - this.poker.center.x, this.me.z - this.poker.center.z) < 9;
  }

  // ---------------- chalkboard ----------------
  setScoreboard(title, rows) { this.chalk.set({ title, rows }); }

  pokerSpot(seat, toCenter = 0.45) {
    const s = this.poker.seats[seat];
    const c = this.poker.center;
    if (!s) return { x: c.x, y: TABLE_Y, z: c.z };
    return { x: s.x + (c.x - s.x) * toCenter, y: TABLE_Y, z: s.z + (c.z - s.z) * toCenter };
  }
  avatarOf(id) { const e = this.players.get(id); return e ? e.avatar : null; }
  getHeadPosition(id, out = new THREE.Vector3()) { const e = this.players.get(id); return e ? e.avatar.headWorld(out) : null; }

  // ---------------- tables ----------------
  syncMonopoly(state, fresh, animate) {
    if (state) state.players.forEach((gp) => { const e = this.players.get(gp.id); if (e) e.avatar.setTagColor(gp.color); });
    const end = this.monopoly.sync(state, fresh, animate, (id) => this.avatarOf(id));
    const seat = this.mySeat();
    if (animate && this.autoCam && seat && seat.table === 'monopoly' && fresh.some((e) => e.t === 'dice')) {
      if (!this.isOverview(performance.now())) sfx.play('swoosh');
      this.autoViewUntil = Math.max(this.autoViewUntil, end + 900);
    }
    // Reactions and table sounds (heard by everyone in the room, from the table).
    if (animate && state) {
      const board = this.monopoly.root.localToWorld(new THREE.Vector3(0, this.monopoly.boardY, 0));
      const afterMove = Math.max(0, end - performance.now()) / 1000; // wait for dice + token
      fresh.forEach((ev) => {
        if (ev.t === 'buy') { this.say(ev.pid, pickLine(LINES.buy)); this.playEmote(ev.pid, 'cheer'); sfx.play('coin', { at: board, ref: 2 }); }
        if (ev.t === 'build') sfx.play('build', { at: board, ref: 2 });
        if (ev.t === 'jail') {
          sfx.play('jail', { at: board, ref: 2, delay: afterMove });
          setTimeout(() => { this.say(ev.pid, pickLine(LINES.jail)); this.playEmote(ev.pid, 'facepalm'); }, afterMove * 1000);
        }
        if (ev.t === 'pay' && ev.from && ev.amount >= 150) { this.say(ev.from, pickLine(LINES.rent)); this.playEmote(ev.from, 'facepalm'); }
        if (ev.t === 'win') { this.say(ev.pid, pickLine(LINES.winGame)); this.playEmote(ev.pid, 'dance'); }
      });
    }
    return end;
  }

  syncPoker(state, fresh) {
    this.poker.sync(state, this.localId, fresh);
    const center = { x: this.poker.center.x, y: TABLE_Y, z: this.poker.center.z };
    const seatOf = (id) => state.seats.find((s) => s && s.id === id);
    fresh.forEach((ev) => {
      if (ev.t === 'deal') {
        // Two rounds of cards, one at a time around the table.
        const n = ev.seats.length;
        for (let r = 0; r < 2; r++) ev.seats.forEach((seat, i) => sfx.play('deal', { at: this.pokerSpot(seat, 0.3), delay: (r * n + i) * 0.08, ref: 1.2 }));
      }
      if (ev.t === 'board') {
        const count = ev.street === 'flop' ? 3 : 1;
        for (let i = 0; i < count; i++) sfx.play('deal', { at: center, delay: i * 0.12, ref: 1.2 });
      }
      if (ev.t === 'chips') sfx.play('chips', { at: this.pokerSpot(ev.seat), count: Math.round(Math.log2(Math.max(4, ev.amount)) - 1), ref: 1.2 });
      if (ev.t === 'act') {
        if (ev.action === 'Check') sfx.play('knock', { at: this.pokerSpot(ev.seat, 0.15), ref: 1.2 });
        if (ev.action === 'Fold') sfx.play('deal', { at: this.pokerSpot(ev.seat, 0.3), ref: 1.2 });
        const s = state.seats[ev.seat];
        if (s) {
          const n = s.name;
          const text = { Check: `${n} checks`, Call: `${n} calls`, Raise: `${n} raises to ${ev.bet}`, Bet: `${n} bets ${ev.bet}`, 'All-in': `${n} is all in!`, Fold: `${n} folds` }[ev.action];
          this.speakLine(s.id, LINE_OF[ev.action], text, ev.action === 'All-in' ? pickLine(LINES.allIn) : null);
        }
      }
      if (ev.t === 'win') {
        sfx.play('chips', { at: center, count: 10, delay: 0.2, ref: 1.4 });
        ev.winners.forEach((w, i) => {
          const s = seatOf(w.id);
          if (s) setTimeout(() => this.speakLine(w.id, 'win', i === 0 ? `${s.name} wins ${w.amount}` : null, pickLine(LINES.winPot)), 400 + i * 900);
          this.playEmote(w.id, ev.showdown ? 'cheer' : 'clap');
        });
      }
    });
  }

  /** Table-room mood picked by the host: 'classic' | 'night' | 'casino'. */
  setTheme(name) {
    if (!name || name === this.theme) return;
    this.theme = name;
    const T = this.room.setTheme(name);
    this.monopoly.setFelt(T.felt.monopoly);
    this.poker.setFelt(T.felt.poker);
  }

  /** True while the dice or a token are still showing the last roll. */
  isBusy() { return this.monopoly.isBusy(); }

  toggleTableView(force) {
    this.tableView = typeof force === 'boolean' ? force : !this.tableView;
    return this.tableView;
  }

  // ---------------- loop ----------------
  start() {
    const loop = () => {
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, this.clock.getDelta());
      this.update(dt);
      if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  update(dt) {
    const now = performance.now();
    const t = this.clock.elapsedTime;
    this.updateLocal(dt);
    this.updateRemotes(dt);
    this.players.forEach((e) => e.avatar.update(dt));
    this.room.update(dt, t);
    this.monopoly.update(now);
    this.poker.update(now, dt);
    this.updateBartender(dt);
    this.updateCamera(dt, now);
    this.updateDrinks(dt, now);
    this.chalk.update(now);
    this.updatePrompt();
    this.updateHover();
    if (this.onFrame) this.onFrame(dt);
  }

  updateLocal(dt) {
    const me = this.me;
    const e = this.mine();
    if (!e) return;
    const av = e.avatar;
    const seat = this.mySeat();
    if (!seat) {
      const k = this.keys;
      const fwd = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
      const str = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
      const target = (fwd || str) ? (k.has('ShiftLeft') || k.has('ShiftRight') ? RUN : WALK) : 0;
      me.speed += (target - me.speed) * Math.min(1, dt * 10);
      if (fwd || str) {
        const len = Math.hypot(fwd, str);
        const sin = Math.sin(me.yaw), cos = Math.cos(me.yaw);
        this.moveDir = { x: (-sin * fwd + cos * str) / len, z: (-cos * fwd - sin * str) / len };
      }
      const ox = me.x, oz = me.z;
      if (me.speed > 0.01 && this.moveDir) this.moveWithCollision(this.moveDir.x * me.speed * dt, this.moveDir.z * me.speed * dt);
      // Animate (and make footsteps) at the speed we actually moved, so pushing into a wall doesn't walk in place.
      const moved = dt > 0 ? Math.hypot(me.x - ox, me.z - oz) / dt : 0;
      if (k.has('Space') && me.grounded) { me.vy = 4.6; me.grounded = false; }
      me.vy -= 13 * dt;
      me.y = Math.max(0, me.y + me.vy * dt);
      if (me.y === 0) { me.vy = 0; me.grounded = true; }
      av.group.position.set(me.x, me.y, me.z);
      // Body turns toward the movement direction smoothly; head follows the camera.
      const bodyYaw = me.speed > 0.3 && this.moveDir ? Math.atan2(-this.moveDir.x, -this.moveDir.z) : me.yaw;
      av.group.rotation.y += wrap(bodyYaw - av.group.rotation.y) * Math.min(1, dt * 10);
      av.seated = false;
      av.speed += (moved - av.speed) * Math.min(1, dt * 12);
      av.grounded = me.grounded;
      av.lookYaw = THREE.MathUtils.clamp(wrap(me.yaw - av.group.rotation.y), -1.2, 1.2);
      av.lookPitch = me.pitch;
    } else {
      const s = this.seatPose(seat.table, seat.seat);
      me.x = s.x; me.z = s.z; me.y = 0; me.speed = 0;
      av.group.position.set(s.x, 0, s.z);
      av.group.rotation.y = s.yaw;
      av.seated = true;
      av.speed = 0;
      av.grounded = true;
      av.lookYaw = THREE.MathUtils.clamp(wrap(me.yaw - s.yaw), -1.3, 1.3);
      av.lookPitch = me.pitch;
    }
    const overview = this.isOverview(performance.now());
    // First person: hide your own head (and everything while walking).
    av.group.visible = overview || Boolean(seat);
    av.j.neck.visible = overview;
    if (av.tag) av.tag.visible = overview;

    const now = performance.now();
    if (now - this.lastSend > 66) {
      this.lastSend = now;
      this.onLocalMove({ x: me.x, y: me.y, z: me.z, ry: me.yaw, rx: me.pitch, m: Math.min(2, me.speed / 3) });
    }
  }

  moveWithCollision(dx, dz) {
    const me = this.me;
    const ok = (nx, nz) => {
      if (Math.abs(nx) > ROOM.halfX - RADIUS || Math.abs(nz) > ROOM.halfZ - RADIUS) return false;
      return !this.colliders.some((c) => nx > c.minX - RADIUS && nx < c.maxX + RADIUS && nz > c.minZ - RADIUS && nz < c.maxZ + RADIUS);
    };
    if (ok(me.x + dx, me.z)) me.x += dx;
    if (ok(me.x, me.z + dz)) me.z += dz;
  }

  updateRemotes(dt) {
    const a = 1 - Math.exp(-dt * 12);
    this.players.forEach((e, id) => {
      if (id === this.localId) return;
      const g = e.avatar.group;
      const av = e.avatar;
      if (e.table) {
        const s = this.seatPose(e.table, e.seat);
        g.position.set(s.x, 0, s.z);
        g.rotation.y = s.yaw;
        av.seated = true;
        av.speed = 0;
        av.grounded = true;
        av.lookYaw += (THREE.MathUtils.clamp(wrap((e.target.ry || 0) - s.yaw), -1.3, 1.3) - av.lookYaw) * a;
        av.lookPitch += ((e.target.rx || 0) - av.lookPitch) * a;
        return;
      }
      av.seated = false;
      const px = g.position.x, pz = g.position.z;
      g.position.x += (e.target.x - g.position.x) * a;
      g.position.y += ((e.target.y || 0) - g.position.y) * a;
      g.position.z += (e.target.z - g.position.z) * a;
      const v = Math.hypot(g.position.x - px, g.position.z - pz) / Math.max(dt, 1e-3);
      av.speed += (v - av.speed) * Math.min(1, dt * 8);
      av.grounded = g.position.y < 0.02;
      const bodyYaw = av.speed > 0.3 ? Math.atan2(-(g.position.x - px), -(g.position.z - pz)) : (e.target.ry || 0);
      g.rotation.y += wrap(bodyYaw - g.rotation.y) * Math.min(1, dt * 8);
      av.lookYaw += (THREE.MathUtils.clamp(wrap((e.target.ry || 0) - g.rotation.y), -1.2, 1.2) - av.lookYaw) * a;
      av.lookPitch += ((e.target.rx || 0) - av.lookPitch) * a;
    });
  }

  isOverview(now) {
    const seat = this.mySeat();
    return Boolean(seat && (this.tableView || now < this.autoViewUntil));
  }

  updateCamera(dt, now) {
    const me = this.me;
    const cam = this.camera;
    const seat = this.mySeat();
    let pos;
    let quat;
    if (this.isOverview(now)) {
      const s = this.seatPose(seat.table, seat.seat);
      ({ pos, quat } = seat.table === 'monopoly' ? this.monopoly.boardCamera(s.yaw) : this.poker.tableCamera(s.yaw));
    } else {
      const e = this.mine();
      if (seat && e) {
        pos = e.avatar.headWorld(new THREE.Vector3()).add(new THREE.Vector3(-Math.sin(me.yaw), 0.02, -Math.cos(me.yaw)).multiplyScalar(0.12));
      } else {
        const bob = Math.sin(performance.now() * 0.011) * 0.025 * Math.min(1, me.speed / 3);
        pos = new THREE.Vector3(me.x, STAND_EYE * (e ? e.avatar.cfg.height : 1) + me.y + bob, me.z);
      }
      quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(me.pitch, me.yaw, 0, 'YXZ'));
      // Peeking: the view tips down to your cards (the head is already leaning in with the body).
      const pw = e && seat && seat.table === 'poker' ? e.avatar.peekW : 0;
      if (pw > 0.001) {
        // Lean right in over the cards (past your own cupped hands) and look down at the lifted faces.
        const cards = this.poker.cardsWorld(seat.seat);
        const s = this.seatPose('poker', seat.seat);
        const toSeat = new THREE.Vector3(s.x - cards.x, 0, s.z - cards.z).normalize();
        const over = cards.clone().addScaledVector(toSeat, 0.34).setY(cards.y + 0.4);
        pos.lerp(over, pw * 0.9);
        // Aim a little short of the cards so they sit in the upper half of the screen, above the poker bar.
        const look = new THREE.Matrix4().lookAt(pos, cards.clone().addScaledVector(toSeat, 0.07).setY(cards.y - 0.03), new THREE.Vector3(0, 1, 0));
        quat.slerp(new THREE.Quaternion().setFromRotationMatrix(look), pw);
      }
    }
    const snap = !seat && !this.wasOverview;
    const k = snap ? 1 : 1 - Math.exp(-dt * (this.isOverview(now) || this.wasOverview ? 4.5 : 14));
    cam.position.lerp(pos, k);
    cam.quaternion.slerp(quat, k);
    // Keep easing back after an overview ends.
    if (this.isOverview(now)) this.wasOverview = true;
    else if (this.wasOverview && cam.position.distanceTo(pos) < 0.02) this.wasOverview = false;
  }

  updatePrompt() {
    if (this.mySeat() || !this.mine()) { this.nearSeat = null; this.nearBar = false; this.setPrompt(null); return; }
    const me = this.me;
    let best = null;
    const occupied = new Set([...this.players.values()].filter((p) => p.table).map((p) => `${p.table}:${p.seat}`));
    Object.entries(this.tables).forEach(([table, tb]) => {
      tb.seats.forEach((s, seat) => {
        const d = Math.hypot(s.x - me.x, s.z - me.z);
        if (d < SIT_RANGE && !occupied.has(`${table}:${seat}`) && (!best || d < best.d)) best = { table, seat, d };
      });
    });
    this.nearSeat = best;
    this.nearBar = !best && this.inBarZone(me.x, me.z);
    if (best) { this.setPrompt(`Press <kbd>E</kbd> to sit at the ${best.table === 'monopoly' ? 'Monopoly' : 'Poker'} table`); return; }
    if (this.nearBar) {
      const d = this.mine() && this.mine().drink;
      this.setPrompt(d ? `🍹 <kbd>G</kbd> sip your ${DRINKS[d.type].name.toLowerCase()} · <kbd>X</kbd> put it down on the bar` : '🍸 Press <kbd>E</kbd> for a drink');
      return;
    }
    this.setPrompt(null);
  }

  setPrompt(html) {
    if (html === this.promptHtml) return;
    this.promptHtml = html;
    this.onPrompt(html);
  }

  updateHover() {
    const seat = this.mySeat();
    if (!seat || seat.table !== 'monopoly' || this.locked() || this.dragging || !this.mouseOverCanvas) {
      this.monopoly.highlight.visible = false;
      this.onHover(-1);
      return;
    }
    this.raycaster.setFromCamera(this.mouse, this.camera);
    const i = this.monopoly.hoverSpace(this.raycaster);
    this.onHover(i, this.mouseClient.x, this.mouseClient.y);
  }

  /** Listener pose for spatial voice. */
  listenerPose() {
    const e = this.mine();
    const head = e ? e.avatar.headWorld(new THREE.Vector3()) : this.camera.position.clone();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.me.pitch, this.me.yaw, 0, 'YXZ'));
    return { pos: head, fwd: new THREE.Vector3(0, 0, -1).applyQuaternion(q), up: new THREE.Vector3(0, 1, 0).applyQuaternion(q) };
  }
}
