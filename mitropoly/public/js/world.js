import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Avatar, STAND_EYE } from './avatar.js';
import { buildRoom, ROOM, TABLES } from './room.js';
import { MonopolyTable } from './monopolyTable.js';
import { PokerTable } from './pokerTable.js';

const WALK = 3.2;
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
        const a = Math.random() * Math.PI * 2;
        const sp = { x: Math.cos(a) * 2, z: 6.5 + Math.sin(a) * 1.2 };
        avatar.group.position.set(sp.x, 0, sp.z);
        e = { avatar, target: { x: sp.x, y: 0, z: sp.z, ry: 0, rx: 0 }, table: null, seat: null };
        this.players.set(p.id, e);
        if (p.id === this.localId) { this.me.x = sp.x; this.me.z = sp.z; }
      }
      const wasSeated = e.table;
      e.table = p.table;
      e.seat = p.seat;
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
    this.scene.remove(e.avatar.group);
    e.avatar.dispose();
    this.players.delete(id);
  }

  setImage(id, image) { const e = this.players.get(id); if (e) e.avatar.setImage(image); }
  applyMove(id, t) { const e = this.players.get(id); if (e && id !== this.localId) e.target = t; }
  setSpeaking(id, on) { const e = this.players.get(id); if (e) e.avatar.setSpeaking(on); }
  playEmote(id, name) { const e = this.players.get(id); if (e) e.avatar.play(name); }
  avatarOf(id) { const e = this.players.get(id); return e ? e.avatar : null; }
  getHeadPosition(id, out = new THREE.Vector3()) { const e = this.players.get(id); return e ? e.avatar.headWorld(out) : null; }

  // ---------------- tables ----------------
  syncMonopoly(state, fresh, animate) {
    if (state) state.players.forEach((gp) => { const e = this.players.get(gp.id); if (e) e.avatar.setTagColor(gp.color); });
    const end = this.monopoly.sync(state, fresh, animate, (id) => this.avatarOf(id));
    const seat = this.mySeat();
    if (animate && this.autoCam && seat && seat.table === 'monopoly' && fresh.some((e) => e.t === 'dice')) {
      this.autoViewUntil = Math.max(this.autoViewUntil, end + 900);
    }
    // Fun reactions
    if (animate && state) {
      fresh.forEach((ev) => {
        if (ev.t === 'buy') this.playEmote(ev.pid, 'cheer');
        if (ev.t === 'jail') this.playEmote(ev.pid, 'facepalm');
        if (ev.t === 'pay' && ev.from && ev.amount >= 150) this.playEmote(ev.from, 'facepalm');
        if (ev.t === 'win') this.playEmote(ev.pid, 'dance');
      });
    }
    return end;
  }

  syncPoker(state, fresh) {
    this.poker.sync(state, this.localId, fresh);
    fresh.forEach((ev) => {
      if (ev.t === 'win') ev.winners.forEach((w) => this.playEmote(w.id, ev.showdown ? 'cheer' : 'clap'));
    });
  }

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
    this.poker.update(now);
    this.updateCamera(dt, now);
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
      if (me.speed > 0.01 && this.moveDir) this.moveWithCollision(this.moveDir.x * me.speed * dt, this.moveDir.z * me.speed * dt);
      if (k.has('Space') && me.grounded) { me.vy = 4.6; me.grounded = false; }
      me.vy -= 13 * dt;
      me.y = Math.max(0, me.y + me.vy * dt);
      if (me.y === 0) { me.vy = 0; me.grounded = true; }
      av.group.position.set(me.x, me.y, me.z);
      // Body turns toward the movement direction smoothly; head follows the camera.
      const bodyYaw = me.speed > 0.3 && this.moveDir ? Math.atan2(-this.moveDir.x, -this.moveDir.z) : me.yaw;
      av.group.rotation.y += wrap(bodyYaw - av.group.rotation.y) * Math.min(1, dt * 10);
      av.seated = false;
      av.speed = me.speed;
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
    if (this.mySeat() || !this.mine()) { this.setPrompt(null); return; }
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
    this.setPrompt(best ? `Press <kbd>E</kbd> to sit at the ${best.table === 'monopoly' ? 'Monopoly' : 'Poker'} table` : null);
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
