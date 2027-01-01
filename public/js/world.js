import * as THREE from 'three';
import { Ball, Pill, setDetail } from './geo.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Avatar, STAND_EYE, DRINK_ACTIONS, ACTIONS, FLICK_RELEASE } from './avatar.js';
import SPOTS from '/shared/roomSpots.js';
import { buildRoom, ROOM, TABLES } from './room.js';
import { Venue } from './venue.js';
import { VENUE, ZONES, zoneAt, outside, hearing } from './venueLayout.js';
import * as audio from './audio.js';
import { Atmosphere } from './atmosphere.js';
import { Interior } from './interior.js';
import { TycoonTable, TABLE_TOP as MONO_TOP } from './tycoonTable.js';
import { PokerTable } from './pokerTable.js';
import { createDrink, DRINKS, DRINK_SIPS } from './drinks.js';
import { Chalkboard } from './chalkboard.js';
import { ClubWorld } from './clubWorld.js';
import { ClubLife } from './clubLife.js';
import { RaidShow, inStripes } from './raid.js';
import { Mood } from './mood.js';
import { FameWall } from './photo.js';
import { Tvs } from './tvs.js';
import { sky } from './sky.js';
import { TABLES as LIST } from './tableList.js';
import { OkeyTable } from './okeyTable.js';
import { DartsArea, DARTS, STANCE, WAIT_SPOT, nearOche, worldToBoard, boardToWorld, createDart } from './dartsArea.js';
import { sweets } from './sweets.js';
import { createCigarette, createLighter, createPack, createAshtray, createButt, Smoke, SMOKE_SECONDS } from './smoking.js';
import * as sfx from './sfx.js';
import { Quality, trimShadowCasters, mergeStatic, loadGfx, saveGfx } from './perf.js';
import { PropertyFan } from './propertyFan.js';
import { FX, installSoftShadows, upgrade, setSurfaces, cloneLook } from './materials.js';
import { PostFX } from './postfx.js';
import { setTextureCap } from './textures.js';
import { liteMaterials, liteAvatar, PARTS_LAYER, liteLights, bakeRoom, Blobs, tuneAvatars } from './lite.js';
import { findPath } from './pathfind.js';
import { frameCap, prefs, haptic } from './device.js';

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
const TABLE_NAMES = Object.fromEntries(Object.entries(LIST).map(([k, T]) => [k, T.short || T.name]));
const DART_COLORS = ['#c62828', '#1565c0', '#2e7d32', '#f9a825', '#6a1b9a', '#ef6c00', '#00838f', '#ad1457'];
const GIFT_RANGE = 2.0;
/** Sway of your aim (metres at the board) and how long the steadying breath lasts. */
const SWAY = 0.032;
const STEADY_MS = 1500;
const STEADY_REST_MS = 3500;
const POWER_CYCLE = 1.15; // seconds from empty to full
const BUTT_STAYS_MS = 4 * 60 * 1000; // butts on the floor / in the dartboard, then they fade
const BARTENDER = {
  skin: '#f2c09b', hair: '#3b2a20', top: '#e9e2d0', pants: '#33302d', shoes: '#2a211b', hatColor: '#8e2f3c',
  hat: 'cap', nose: 'potato', beard: 'stubble', mustache: 'none', brows: 'bushy', eyes: 'normal', ears: 'normal',
  build: 'chubby', glasses: 'none', noseSize: 1.1, height: 1.02,
};
const RUN = 6;
const RADIUS = 0.3;
const SPAWN = { x: -9, z: 17.6, rx: 2.4, rz: 1.8 }; // oval players appear on: inside the front door
const SIT_RANGE = 1.4;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Rolling numbers for the debug overlay (F3): fps, frame time, the last frame's draw calls. */
class FrameStats {
  constructor() { this.t0 = performance.now(); this.n = 0; this.ms = 0; this.fps = 0; this.avgMs = 0; this.calls = 0; this.tris = 0; this.net = 0; this.netPerSec = 0; }
  frame(ms, info) {
    this.n += 1;
    this.ms += ms;
    this.calls = info.render.calls;
    this.tris = info.render.triangles;
    const now = performance.now();
    if (now - this.t0 >= 1000) {
      const s = (now - this.t0) / 1000;
      this.fps = Math.round(this.n / s);
      this.avgMs = this.ms / this.n;
      this.netPerSec = Math.round(this.net / s);
      this.t0 = now; this.n = 0; this.ms = 0; this.net = 0;
    }
  }
}
/** Okey seat view: about 55° down, from a little above and behind where your head would be. */
const OKEY_PITCH = -0.96;
const OKEY_EYE = { back: -0.25, up: 1.32 }; // back < 0: in front of the seat, over the near edge
const FADE_TO = 0.25; // what something in the way of the table fades to
/** Avatar actions that bring a first-person hand up at the Okey table: 0 left hand, 1 right. */
const OKEY_GESTURES = { reach: 1, flick: 1, slam: 1, sipSeated: 1, puffSeated: 0, light: 0, give: 1, take: 1, lightOther: 0, stub: 0, grind: 0 };

export class World {
  constructor(canvas, { board, theme = 'classic', low = false, mobile = null, onHover, onLocalMove, onPrompt }) {
    this.canvas = canvas;
    this.board = board;
    this.low = low;
    this.mobile = mobile; // null, or { tablet } (phone graphics; the controls are in touch.js)
    this.stick = null;    // joystick: { x, y, run }
    this.route = null;    // tap to walk: { points, onArrive, … }
    this.lastInput = performance.now();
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
    this.me = { x: SPAWN.x, y: 0, z: SPAWN.z, vy: 0, yaw: -0.45, pitch: -0.05, grounded: true, speed: 0 };

    // Renderer
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: Boolean(mobile), powerPreference: 'high-performance', stencil: false });
    // Per-feature switches from Settings → Graphics, on top of the level (perf.js).
    this.gfx = loadGfx();
    // The debug overlay (F3) counts every pass of a frame, so the counters are reset by hand.
    this.renderer.info.autoReset = false;
    this.quality = new Quality(this, mobile && { tablet: mobile.tablet, cap: frameCap, saver: () => prefs.saver });
    if (low) { this.quality.mode = 'low'; this.quality.level = 'low'; }
    const Q = this.quality.Q;
    this.lite = Boolean(mobile) && this.quality.level !== 'high';
    this.renderer.setPixelRatio(this.quality.ratio());
    installSoftShadows();
    setSurfaces(mobile ? !this.lite : !['potato', 'low'].includes(this.quality.level));
    setDetail(mobile ? { low: 0.8, medium: 1 }[this.quality.level] || 1.4 : { potato: 0.8, low: 1, medium: 1.2, high: 1.4 }[this.quality.level] || 1.8);
    setTextureCap(mobile ? 1024 : Infinity);
    TycoonTable.boardPixels = mobile && this.quality.level === 'low' && (navigator.deviceMemory || 4) < 4 ? 1024 : 2048;
    this.renderer.shadowMap.enabled = Boolean(Q.shadows);
    this.renderer.shadowMap.type = Q.shadows === 'soft' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    // Shadows are redrawn every few frames (see update), not every frame.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.2;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#120c08');
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.studio = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.studio;
    this.scene.environmentIntensity = 0.28;
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.03, 80);
    this.camera.rotation.order = 'YXZ';
    this.camera.layers.enable(2); // name tags (left out of the floor's reflection)
    this.scene.add(this.camera); // things held in front of you (the property fan) hang off the camera
    this.fan = new PropertyFan(this.camera);
    this.onFanPick = null;      // (space | -1) => void
    this.onOkeyAction = null;   // ({ type: 'draw'|'move'|'discard'|'finish', ... }) => void
    this.onActBubble = null;    // (playerId, text, kind) => void: a short line above someone's head
    this.onDartLand = null;     // (event, dart, worldPos) => void
    this.compactPrompts = false;  // immersive HUD: "E – Sit" instead of a sentence
    this.okeyLookDown = false;    // immersive HUD: seated at Okey, look down at your rack
    this.lookBlocked = false;     // the emote wheel is open: the mouse picks instead of looking
    this.tagMoney = { tycoon: new Map(), poker: new Map() };
    this.okeyDrag = null;

    this.room = buildRoom(this.scene, { low, theme });
    this.venue = new Venue(this.scene, { lamps: this.lite ? 2 : 4, theme });
    this.interior = new Interior(this.scene, this.room, this.venue, { lite: this.lite, theme, fine: !low });
    this.tycoon = new TycoonTable(this.scene, board, TABLES.tycoon, this.renderer);
    this.poker = new PokerTable(this.scene, TABLES.poker);
    this.okey = new OkeyTable(this.scene, TABLES.okey);
    this.darts = new DartsArea(this.scene);
    this.smoke = new Smoke(this.scene);
    this.club = new ClubWorld(this); // Blackjack, Spy, Werewolf, Liar's Table
    this.setupPoker();
    this.life = new ClubLife(this); // the wheel, the bouncer, the cat, victory moves
    this.raid = new RaidShow(this); // the police
    this.fame = new FameWall(this); // pictures in the hallway
    this.tvs = new Tvs(this);       // above the bar
    this.mood = new Mood(this);     // tipsy, asleep, wanted
    this.sky = sky();               // what the windows look out on
    this.free = null;               // photo mode: { pos, yaw, pitch, roll, fov }
    this.colliders = [...this.room.colliders, ...this.venue.colliders, this.tycoon.collider(), this.poker.collider(), this.okey.collider(), ...this.club.colliders(), ...this.darts.colliders, this.ropeBox, this.life.postBox];
    this.tables = { tycoon: this.tycoon, poker: this.poker, okey: this.okey, ...this.club.tables };
    // What people wear at their seat: card backs, cues (the locker).
    Object.entries(this.tables).forEach(([name, tb]) => { tb.look = (k) => { for (const e of this.players.values()) if (e.table === name && e.seat === k) return e.avatar.look || {}; return {}; }; });
    this.room.rugs.push({ x: TABLES.okey.x, z: TABLES.okey.z, hw: 2.1, hd: 2.1 });
    this.darts.onClatter = (at) => sfx.play('clatter', { at, ref: 1.2 });
    // New marks are chalked on the cabinet doors with a scratch; the coin flip clinks.
    this.darts.onChalk = (strokes) => sfx.play('chalk', { at: new THREE.Vector3(DARTS.PLACE.board.x - 0.2, DARTS.PLACE.board.y, DARTS.PLACE.board.z), ref: 1.6, strokes: Math.min(6, strokes + 1) });
    this.darts.onCoin = (what, at) => sfx.play(what === 'flip' ? 'clink' : 'coin', { at, ref: 1.4 });
    this.dartsState = null;
    this.stance = false;     // standing at the oche, aiming
    this.aim = { pull: -1, t0: 0, steadyUntil: 0, steadyReady: 0, lastThrow: 0 };
    this.onDartThrow = null; // (throwData) => void, set by main.js
    this.onDartsTurn = null; // (mine) => void
    this.handDart = createDart('#c62828');
    this.handDart.visible = false;
    this.scene.add(this.handDart);

    // Cigarettes: smoke particles, ashtrays on every table, the bar and the coffee table.
    this.machine = this.room.cigMachine;
    this.props = []; // things flying from hand to hand (packs, cigarettes)
    // Ashtrays on every table, the bar and the coffee table (same list as the server: roomSpots.js).
    // They fill up with butts during the night.
    this.trays = SPOTS.ASHTRAYS.map((a) => {
      const g = createAshtray({ color: a.color });
      g.position.set(a.x, a.y, a.z);
      this.scene.add(g);
      const butts = new THREE.Group();
      g.add(butts);
      return { mesh: g, group: butts, butts: [], pending: 0 };
    });
    this.trayCounts = SPOTS.ASHTRAYS.map(() => 0);
    this.butts = [];    // butts lying around (floor, dartboard)
    this.flights = [];  // flicked butts in the air
    this.onBouncer = () => {};  // (text) => void
    this.onFlickNote = null; // (text) => void: "BULLSEYE?!"
    this.fpHand = this.buildFpHand();
    // At the Okey table your own arms are hidden; these two hands rest just below the screen and
    // come up at the sides for a moment when you draw, place or throw a tile, drink or smoke.
    this.okeyHands = [this.buildFpHand(), this.buildFpHand()];
    this.okeyHands.forEach((h, i) => { h.scale.x = i === 0 ? -1 : 1; h.renderOrder = 0; });
    this.okeyGesture = null; // { t0, side: 0 left | 1 right }
    // Things between your eyes and the table (heads, hoods, arms, drinks, smoke) fade out of the way.
    this.fades = new Map(); // owner Object3D -> { k, mats: [[mesh, original, faded]] }
    this.fadeFrame = 0;

    // Sound: table props report their own contacts; the fireplace crackles on its own.
    this.tycoon.onSound = (name, at, opts) => {
      sfx.play(name, { ...opts, at, ref: 1.2 });
      const now = performance.now();
      if (name === 'diceHit' && this.mySeat() && this.mySeat().table === 'tycoon' && now - (this.diceBuzz || -9999) > 1500) { this.diceBuzz = now; haptic('dice'); }
    };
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

    // Surfaces: normal and roughness maps plus procedural noise on everything that has none yet.
    [this.tycoon.root, this.poker.root, this.okey.root, this.darts.root].forEach((g) => { if (g) upgrade(g); });

    // The air: reflections captured from the room itself, contact shadows and dust (atmosphere.js).
    const foot = (c, a) => ({ x: (c.minX + c.maxX) / 2, z: (c.minZ + c.maxZ) / 2, w: (c.maxX - c.minX) * 1.3, d: (c.maxZ - c.minZ) * 1.3, a });
    const contacts = [...this.room.footprints, ...this.venue.footprints];
    Object.values(this.tables).forEach((tb) => {
      contacts.push({ ...foot(tb.collider(), 0.8), round: tb !== this.okey && tb !== this.tycoon });
      tb.seats.forEach((s) => contacts.push({ x: s.x, z: s.z, w: 1.15, d: 1.15, round: true, a: 0.8 }));
    });
    this.atmo = new Atmosphere(this.scene, this.renderer, {
      room: ROOM,
      contacts,
      lamps: [
        ...this.room.tableLamps.map((l) => ({ x: l.x, z: l.z, r: l.wide ? 3.4 : 2.8, glow: 1 })),
        { x: 0, z: ROOM.halfZ - 2.6, r: 3.2, glow: 0.8 },   // the fire
        { x: 0, z: -ROOM.halfZ + 2.4, r: 3.6, glow: 0.7 },  // the bar and its neon
        { x: TABLES.okey.x, z: TABLES.okey.z, r: 2.4, glow: 0.45 },
      ],
    });

    // Fewer draw calls: small props don't cast shadows; the tables' static parts are merged.
    [this.tycoon.statics, this.okey.statics, this.poker.statics, this.darts.root].forEach((g) => { if (g) mergeStatic(g); });
    trimShadowCasters(this.scene);
    this.shadowLights = [];
    this.scene.traverse((o) => { if (o.isLight && o.castShadow) this.shadowLights.push(o); });

    // Ambient occlusion, light in the air, floor reflection, bloom and tone mapping (postfx.js).
    const air = this.room.atmosphere;
    this.post = new PostFX(this.renderer, this.scene, this.camera, {
      lamps: [...air.lamps, this.okey.lights[0][0]],
      moon: air.moon,
      glows: air.glows,
      hideInMirror: [this.room.floor, ...this.venue.floors, this.poker.chipGroup, this.tycoon.objects, this.fan.group],
    });
    this.applyQuality(Q);

    // What belongs to an area besides its own walls and furniture: drawn only when the area is in view.
    this.byArea = { main: [this.room.root, this.tycoon.root, this.poker.root, this.okey.root, this.darts.root, this.bartender.group] };
    [[this.tycoon, 3.9], [this.poker, 3], [this.okey, 2.3]].forEach(([tb, r]) => { tb.root.userData.reach = r; });
    this.bartender.group.userData.reach = 0.8;
    this.club.addTo(this.byArea);
    this.life.addTo(this.byArea);
    this.raid.addTo(this.byArea);
    this.fame.addTo(this.byArea);
    this.tvs.addTo(this.byArea);
    this.poker.dealer.group.userData.reach = 1;
    this.byArea.main.push(this.poker.dealer.group);
    this.trays.forEach((t) => { const p = t.mesh.position; (this.byArea[zoneAt(p.x, p.z)] = this.byArea[zoneAt(p.x, p.z)] || []).push(t.mesh); });
    audio.setHearing(hearing); // walls muffle what's on the other side

    if (this.lite) this.makeLite();

    this.bindInput();
    window.addEventListener('resize', () => this.resize());
  }

  /**
   * Draw only the areas in view, and bring the light along: the lamps of the area you're in, and
   * the overhead light with the shadow at everybody's feet.
   */
  updateVenue(dt, t) {
    const changed = this.venue.update(this.camera, dt, t, this.byArea);
    const p = this.camera.position;
    const zone = zoneAt(p.x, p.z);
    if (zone !== this.zone) {
      this.zone = zone;
      const Z = ZONES[zone];
      const fill = this.room.atmosphere.fill;
      const x = (Z.x0 + Z.x1) / 2, z = (Z.z0 + Z.z1) / 2;
      fill.position.set(x, fill.position.y, z);
      fill.target.position.set(x, 0, z);
      fill.updateMatrixWorld(); fill.target.updateMatrixWorld();
      this.renderer.shadowMap.needsUpdate = true;
      if (this.onZone) this.onZone(zone, Z);
    } else if (changed) this.renderer.shadowMap.needsUpdate = true;
  }

  /** Phone graphics (lite.js): matte materials, few lights, painted shadows, blob shadows. */
  makeLite() {
    const air = this.room.atmosphere;
    const fire = air.glows[air.glows.length - 1].light;
    this.smoke.max = 160;
    this.smoke.thin = true;
    liteLights(this.scene, [...air.lamps, this.okey.lights[0][0], fire, this.shadowLights.find((l) => l.isDirectionalLight && l !== air.moon)].filter(Boolean));
    liteMaterials(this.scene);
    liteAvatar(this.bartender);
    liteAvatar(this.life.bouncer.avatar);
    [this.poker, ...Object.values(this.club.tables)].forEach((t) => { if (t.dealer) liteAvatar(t.dealer.avatar); });
    this.room.hemiBoost = 2.3;
    const T = TABLES;
    const warm = (x, z, r, a, color = '#ffb566') => ({ x, z, r, a, color });
    this.baked = bakeRoom(this.scene, {
      colliders: this.colliders,
      seats: Object.values(this.tables).flatMap((t) => t.seats),
      pools: [warm(T.tycoon.x, T.tycoon.z, 4.4, 0.16), warm(T.poker.x, T.poker.z, 4.8, 0.17), warm(T.okey.x, T.okey.z, 2.8, 0.13), warm(0, 9, 4.2, 0.2, '#ff7a28'),
        warm(-9, -9.5, 4, 0.12), warm(9, -9.5, 4, 0.12), warm(9, 9.5, 4, 0.12), warm(0, -8, 5.5, 0.09, '#ff4f8a')],
    });
    this.blobs = new Blobs(this.scene);
    this.shadowLights = [];
    this.atmo.contact.visible = false; // painted by bakeRoom
  }

  /** Shadows under characters and tokens, and the props of far tables left out. */
  updateLite(now) {
    if (!this.blobs) return;
    const B = this.blobs;
    B.begin();
    const body = (g, seated) => B.add(g.position.x, 0.02, g.position.z, (seated ? 0.95 : 0.8) * Math.max(0.35, 1 - g.position.y * 0.5));
    this.players.forEach((e) => body(e.avatar.group, Boolean(e.table)));
    body(this.bartender.group, false);
    const v = this.tmpV || (this.tmpV = new THREE.Vector3());
    if (this.tycoon.objects.visible) this.tycoon.tokens.forEach((t) => { t.obj.getWorldPosition(v); B.add(v.x, MONO_TOP + 0.045, v.z, 0.17); });
    B.end();
    if (now < (this.propsAt || 0)) return;
    this.propsAt = now + 400;
    const seat = this.mySeat();
    const near = (name) => (seat && seat.table === name) || Math.hypot(this.tables[name].center.x - this.camera.position.x, this.tables[name].center.z - this.camera.position.z) < 5.5;
    this.tycoon.objects.visible = near('tycoon');
    this.poker.chipGroup.visible = near('poker');
    const okey = near('okey');
    this.okey.racks.forEach((r) => { r.holder.visible = okey; });
  }

  // ---------------- input ----------------
  bindInput() {
    const c = this.canvas;
    c.addEventListener('click', () => {
      if (this.touchMode && this.touchMode()) return; // fingers: touch.js
      if (!this.mySeat() && !this.locked() && !this.inputBlocked) c.requestPointerLock();
    });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('mousedown', (e) => { const s = this.mySeat(); if (s && (e.button === 2 || e.button === 1) && !(s.table === 'pool' && e.button === 2)) this.dragging = true; }); // at the pool table: the view from above
    // Darts at the oche: hold left to wind up, release to throw; right steadies your hand.
    c.addEventListener('mousedown', (e) => {
      if (!this.stance || !this.locked() || this.inputBlocked) return;
      if (e.button === 0) this.windUp();
      if (e.button === 2 && this.steady() && this.onSteady) this.onSteady();
    });
    window.addEventListener('mouseup', (e) => {
      this.dragging = false;
      if (e.button === 0 && this.aim.pull >= 0) this.release();
    });
    const point = (e) => {
      const r = c.getBoundingClientRect();
      this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      this.mouseClient = { x: e.clientX, y: e.clientY };
      this.mouseOverCanvas = e.target === c;
    };
    window.addEventListener('mousemove', (e) => {
      if ((this.locked() || this.dragging) && !this.lookBlocked) {
        const k = this.locked() ? 0.0022 : 0.004;
        this.me.yaw -= e.movementX * k;
        this.me.pitch = THREE.MathUtils.clamp(this.me.pitch - e.movementY * k, -1.45, 1.45);
      }
      point(e);
    });
    // Seated: click your property cards (Mitro Tycoon) or grab your Okey tiles straight off the 3D rack.
    c.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.locked() || this.inputBlocked) return;
      const seat = this.mySeat();
      if (!seat) return;
      if (seat.table === 'tycoon' && this.fan.open) {
        point(e); // a click without a move first (touchpads, touch screens)
        if (this.onFanPick) this.onFanPick(this.fan.pick(this.mouse));
        return;
      }
      if (seat.table === 'okey' && this.okeyLookDown) this.okeyDown(e);
    });
    window.addEventListener('pointermove', (e) => { if (this.okeyDrag || (this.okeyLookDown && this.mySeat()?.table === 'okey')) this.okeyMove(e); });
    window.addEventListener('pointerup', (e) => { if (this.okeyDrag) this.okeyUp(e); });
    c.addEventListener('wheel', (e) => {
      if (!this.mySeat()) return;
      this.camera.fov = THREE.MathUtils.clamp(this.camera.fov + Math.sign(e.deltaY) * 4, 28, 80);
      this.camera.updateProjectionMatrix();
    }, { passive: true });
    window.addEventListener('keydown', (e) => {
      this.lastInput = performance.now();
      if (this.inputBlocked || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      this.keys.add(e.code);
      if (e.code === 'Space' && !this.mySeat()) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  locked() { return document.pointerLockElement === this.canvas; }
  unlock() { if (this.locked()) { this.selfUnlock = true; document.exitPointerLock(); } }

  /** Graphics level from the Quality manager (perf.js). */
  applyQuality(Q) {
    // The Settings → Graphics switches on top of the level.
    const G = this.gfx;
    Q = this.Q = { ...Q, shadows: G.shadows ? Q.shadows : null, moon: Q.moon && G.shadows, bloom: Q.bloom && G.bloom, mirror: G.reflections ? Q.mirror : 0, envSize: G.reflections ? Q.envSize : 0 };
    this.applyShadows(Q);
    this.post.configure(Q);
    this.atmo.applyQuality(Q);
    this.applyReflections();
    this.smoke.particles = G.smoke;
    this.resize();
  }

  /**
   * What shiny things reflect: the room as it is lit right now (atmosphere.js), which also lights
   * the shadows with the colours of the room. Players are left out, so nobody is frozen into the
   * brass. Low graphics, phones and "Reflections" off use a plain studio light instead.
   */
  applyReflections(again = false) {
    if (!this.stats) return; // not running yet: warmUp() does it
    const size = this.low || this.mobile ? 0 : this.Q.envSize;
    if (!size) { this.scene.environment = this.studio; this.scene.environmentIntensity = 0.28; return; }
    if (again || this.atmo.envSize !== size) {
      const people = [...this.players.values()].map((e) => e.avatar.group);
      if (this.bartender) people.push(this.bartender.group);
      this.atmo.captureEnvironment(size, people);
    }
    this.scene.environment = this.atmo.env;
    this.scene.environmentIntensity = 1.3;
  }

  /** Shadow type, resolution and softness, and whether the moon shines. */
  applyShadows(Q) {
    const map = this.renderer.shadowMap;
    const type = Q.shadows === 'soft' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    if (map.enabled !== Boolean(Q.shadows) || map.type !== type) {
      map.enabled = Boolean(Q.shadows);
      map.type = type;
      // Materials pick the change up once (a short hitch, only when the level changes).
      this.scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => { m.needsUpdate = true; }); });
    }
    FX.uNoiseOn.value = Q.noise;
    this.room.atmosphere.moon.visible = Q.moon; // without its shadow map it would shine through the walls
    this.shadowLights.forEach((l) => {
      l.shadow.radius = Q.shadows === 'soft' ? l.userData.soft || 30 : 2;
      if (l.shadow.mapSize.x === Q.shadowSize) return;
      l.shadow.mapSize.set(Q.shadowSize, Q.shadowSize);
      if (l.shadow.map) { l.shadow.map.dispose(); l.shadow.map = null; }
    });
    map.needsUpdate = true;
  }

  /** Change one graphics switch (Settings → Graphics) and apply it. */
  setGfx(key, value) {
    this.gfx[key] = value;
    saveGfx(this.gfx);
    if (key === 'resolution') this.quality.setScale(value === 'auto' ? this.quality.scale : Number(value));
    this.applyQuality(this.quality.Q);
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(this.quality.ratio()); // the level's resolution × the dynamic (or fixed) scale
    this.renderer.setSize(w, h, false);
    const px = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.post.setSize(px.x, px.y);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Draw one frame. */
  renderFrame() {
    if (!this.ready) return; // shaders are still compiling (warmUp)
    if (this.post.level.post) this.post.render(this.clock.elapsedTime);
    else this.renderer.render(this.scene, this.camera);
  }

  // ---------------- players ----------------
  setLocal(id) { this.localId = id; }
  mine() { return this.players.get(this.localId); }
  mySeat() { const m = this.mine(); return m && m.table ? { table: m.table, seat: m.seat } : null; }
  /** Where somebody at a table is. At the pool table they walk around it. */
  seatPose(table, seat) { const t = this.tables[table]; return t.pose ? t.pose(seat) : t.seats[seat]; }

  setRoomPlayers(list) {
    const ids = new Set(list.map((p) => p.id));
    [...this.players.keys()].forEach((id) => { if (!ids.has(id)) this.removePlayer(id); });
    list.forEach((p) => {
      let e = this.players.get(p.id);
      if (!e) {
        const avatar = new Avatar(p.avatar, { name: p.name });
        if (this.lite) liteAvatar(avatar);
        if (p.id === this.localId) {
          // Your Okey hands come up at the side of the screen when your character uses a hand.
          const play = avatar.play.bind(avatar);
          avatar.play = (name, dur) => { play(name, dur); if (OKEY_GESTURES[name] !== undefined) this.okeyHandGesture(OKEY_GESTURES[name]); };
        }
        this.scene.add(avatar.group);
        this.attachSounds(avatar);
        const sp = this.spawnPoint();
        avatar.group.position.set(sp.x, 0, sp.z);
        e = { avatar, target: { x: sp.x, y: 0, z: sp.z, ry: 0, rx: 0 }, table: null, seat: null, fresh: true };
        this.players.set(p.id, e);
        if (p.id === this.localId) { this.me.x = sp.x; this.me.z = sp.z; }
      }
      const wasSeated = e.table;
      // Chair creaks when someone sits down or stands up (not for people already seated when we arrive).
      if (!e.fresh && p.table !== 'pool' && e.table !== 'pool' && (p.table !== e.table || (p.table && p.seat !== e.seat))) {
        const s = p.table ? this.seatPose(p.table, p.seat) : this.seatPose(e.table, e.seat);
        sfx.play('chair', { at: { x: s.x, y: 0.45, z: s.z }, up: !p.table, ref: 1.4 });
      }
      e.fresh = false;
      if (this.club.tables[e.table] && (p.table !== e.table || p.seat !== e.seat)) this.club.setPeek(p.id, false);
      if (e.table === 'poker' && (p.table !== 'poker' || p.seat !== e.seat)) { this.poker.setPeek(e.seat, false); e.avatar.peeking = false; }
      e.table = p.table;
      e.seat = p.seat;
      this.syncDrink(e, p.drink);
      this.syncSmoke(e, p.smoke);
      e.connected = p.connected;
      e.avatar.setName(p.name);
      e.avatar.setConfig(inStripes(p));
      e.cuffed = Boolean(p.cuffed);
      if (p.level) { e.avatar.setCard(p.level, p.title || null); e.avatar.look = p.look; e.vip = Boolean(p.vip); }
      e.avatar.seatKind = p.table || null;
      e.avatar.group.visible = p.connected || Boolean(p.table);
      if (p.id === this.localId) {
        if (p.table && p.table !== wasSeated) {
          // Just sat down: face the table.
          const s = this.seatPose(p.table, p.seat);
          this.me.yaw = s.yaw;
          this.me.pitch = p.table === 'okey' ? OKEY_PITCH : this.tables[p.table].lookDown || -0.55;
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
    this.mood.sync(list);
    this.applyTagMoney();
  }

  /** Name tags read "Eris · 1,240" at the Mitro Tycoon and poker tables; cash piles sit in front of Mitro Tycoon seats. */
  applyTagMoney() {
    const fmt = (n) => Number(n).toLocaleString('en-US');
    this.players.forEach((e, id) => {
      const m = e.table && this.tagMoney[e.table];
      e.avatar.setTagSub(m && m.has(id) ? fmt(m.get(id)) : '');
    });
    const g = this.tycoon.game;
    const entries = [];
    if (g) {
      g.players.forEach((gp) => {
        const e = this.players.get(gp.id);
        if (e && e.table === 'tycoon' && !gp.bankrupt) entries.push({ seat: e.seat, cash: gp.cash });
      });
    }
    this.tycoon.syncCash(entries);
  }

  // ---------------- Okey in 3D (immersive HUD) ----------------
  okeyRay(e) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.ray;
  }

  okeyLeftSeat() {
    const s = this.okey.state;
    const r = s && s.round;
    const me = this.okey.mySeat;
    if (!r || me < 0) return -1;
    const list = r.active && r.active.length ? r.active : [0, 1, 2, 3];
    for (let k = 1; k <= 4; k++) { const seat = (me - k + 8) % 4; if (list.includes(seat)) return seat; }
    return -1;
  }

  okeyDown(e) {
    const ray = this.okeyRay(e);
    const hit = this.raycaster.intersectObjects(this.okey.myTileMeshes(), false)[0];
    const local = this.okey.pointOnTable(ray);
    let src = null;
    if (hit) src = { kind: 'rack', id: hit.object.userData.id };
    else {
      const zone = this.okey.zoneAt(local, this.okeyLeftSeat());
      if (zone === 'middle') src = { kind: 'pile' };
      else if (zone === 'left') src = { kind: 'left' };
    }
    if (!src) return;
    e.preventDefault();
    this.okeyDrag = { ...src, x0: e.clientX, y0: e.clientY, moved: false };
  }

  okeyMove(e) {
    const d = this.okeyDrag;
    const ray = this.okeyRay(e);
    if (!d) {
      // Hovering: a hand cursor over things you can pick up.
      const over = this.raycaster.intersectObjects(this.okey.myTileMeshes(), false).length > 0
        || ['middle', 'left'].includes(this.okey.zoneAt(this.okey.pointOnTable(ray), this.okeyLeftSeat()));
      this.canvas.style.cursor = over ? 'grab' : '';
      return;
    }
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 5) return;
    d.moved = true;
    this.canvas.style.cursor = 'grabbing';
    const local = this.okey.pointOnTable(ray);
    if (d.kind === 'rack') {
      if (this.okey.draggingId !== d.id) this.okey.liftTile(d.id, true);
      this.okey.draggingId = d.id;
      this.okey.dragTile(d.id, local);
    }
    this.okey.markSlot(this.okey.slotAt(local));
  }

  okeyUp(e) {
    const d = this.okeyDrag;
    this.okeyDrag = null;
    this.canvas.style.cursor = '';
    this.okey.markSlot(null);
    const local = this.okey.pointOnTable(this.okeyRay(e));
    const slot = this.okey.slotAt(local);
    const act = (a) => { if (this.onOkeyAction) this.onOkeyAction(a); };
    if (d.kind === 'rack') {
      if (this.okey.draggingId !== null) this.okey.liftTile(this.okey.draggingId, false);
      this.okey.draggingId = null;
      if (d.moved) {
        const zone = this.okey.zoneAt(local, this.okeyLeftSeat());
        if (slot) { act({ type: 'move', id: d.id, slot }); this.okeyHandGesture(1); }
        else if (zone === 'middle') act({ type: 'finish', id: d.id });
        else if (zone === 'discard' || (local && Math.hypot(local.x, local.z) < 0.4)) act({ type: 'discard', id: d.id });
      }
      this.okey.render(false); // back onto the rack (or wherever the server puts it)
      return;
    }
    // From the pile or your left: a click draws; a drag onto your rack draws into that slot.
    act({ type: 'draw', from: d.kind, slot: d.moved ? slot : null });
  }

  removePlayer(id) {
    const e = this.players.get(id);
    if (!e) return;
    this.syncDrink(e, null);
    this.syncSmoke(e, null);
    if (e.table === 'poker') this.poker.setPeek(e.seat, false);
    this.scene.remove(e.avatar.group);
    // A faded copy of their materials (things in the way at a table) goes with them.
    const f = this.fades.get(e.avatar.group);
    if (f && f.mats) f.mats.forEach(([, , faded]) => [].concat(faded).forEach((x) => x.dispose()));
    this.fades.delete(e.avatar.group);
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
    if (d && e.drink && d.cloudy) e.drink.view.setCloudy(true);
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
    if (e.table === 'tycoon') {
      const s = this.tycoon.seats[e.seat];
      const f = new THREE.Vector3(-Math.sin(s.yaw), 0, -Math.cos(s.yaw));
      const r = new THREE.Vector3(Math.cos(s.yaw), 0, -Math.sin(s.yaw));
      return new THREE.Vector3(s.x, MONO_TOP + 0.008, s.z).addScaledVector(f, 0.82).addScaledVector(r, 0.4);
    }
    if (e.table === 'okey') return this.okey.drinkSpot(e.seat);
    if (this.club.tables[e.table]) return this.club.drinkSpot(e);
    return null;
  }

  /** A seated smoker's own ashtray: across from their drink (Okey: the table's ashtray). */
  ashtrayRest(e) {
    if (e.table === 'okey') return this.okey.ashtraySpot();
    if (this.club.tables[e.table]) return this.club.ashtraySpot(e);
    const d = this.drinkRest(e);
    if (!d) return null;
    const s = this.seatPose(e.table, e.seat);
    const r = new THREE.Vector3(Math.cos(s.yaw), 0, -Math.sin(s.yaw));
    const v = d.clone().sub(new THREE.Vector3(s.x, d.y, s.z));
    return d.clone().addScaledVector(r, -2 * v.dot(r));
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

  // ---------------- cigarettes ----------------
  /** Match a player's cigarette to the room data ({ age, puffs } or null). */
  syncSmoke(e, sm) {
    if (sm && !e.smoke) this.startSmoke(e, performance.now() - sm.age, false);
    else if (!sm && e.smoke && !e.smoke.leaving) this.endSmoke(e, true);
    e.avatar.smoking = Boolean(e.smoke && !e.smoke.leaving);
  }

  startSmoke(e, since, animate) {
    if (e.smoke) return e.smoke;
    const cig = createCigarette();
    this.scene.add(cig.group);
    const tray = createAshtray({ color: '#b8c4cc' });
    tray.visible = false;
    this.scene.add(tray);
    e.smoke = { cig, tray, since, litAt: animate ? performance.now() + 1050 : 1, puffAt: 0, trailAt: 0, ashAt: since, ash: 0, leaving: false };
    e.avatar.smoking = true;
    return e.smoke;
  }

  endSmoke(e, instant) {
    const sm = e.smoke;
    if (!sm) return;
    e.smoke = null;
    e.avatar.smoking = false;
    const cleanup = () => { this.scene.remove(sm.cig.group); this.scene.remove(sm.tray); sm.cig.dispose(); };
    if (instant) { cleanup(); return; }
    // Stubbed out: into the ashtray (seated) or dropped on the floor, then gone.
    sm.leaving = true;
    const from = sm.cig.group.position.clone();
    this.props.push({ kind: 'stub', m: sm.cig.group, cig: sm.cig, t0: performance.now(), from, to: sm.rest && e.table ? sm.rest.clone() : from.clone().setY(0.005), done: cleanup });
  }

  ensureLighter(e) {
    if (!e.lighter) { e.lighter = createLighter(); e.lighter.group.visible = false; this.scene.add(e.lighter.group); }
    return e.lighter;
  }

  /** Cigarette moments everyone sees: { id, op: 'light' | 'puff' | 'out' | 'done', by }. */
  smokeFx(fx) {
    const { id, op, by } = fx;
    const e = this.players.get(id);
    if (!e) return;
    const av = e.avatar;
    const now = performance.now();
    if (op === 'light') {
      const sm = this.startSmoke(e, now, true);
      sm.since = now;
      sm.ashAt = now;
      sm.litAt = now + (by ? 1300 : 1050);
      av.play('light', ACTIONS.light);
      if (by) {
        // Someone else holds the lighter: they lean in.
        const g = this.players.get(by);
        if (g) g.avatar.play('lightOther', ACTIONS.lightOther);
      }
      if (!sweets.on) sfx.play('lighter', { at: av.mouthWorld(new THREE.Vector3()), ref: 0.8, delay: by ? 0.75 : 0.95 });
      sfx.play('puff', { at: av.mouthWorld(new THREE.Vector3()), ref: 0.8, delay: 1.25 });
      sm.exhaleAt = now + 2050;
    } else if (op === 'puff') {
      const sm = e.smoke;
      if (!sm) return;
      const seated = Boolean(e.table);
      const dur = seated ? ACTIONS.puffSeated : ACTIONS.puff;
      av.play(seated ? 'puffSeated' : 'puff', dur);
      sm.puffAt = now + dur * (seated ? 0.34 : 0.22) * 1000;
      sm.exhaleAt = now + dur * (seated ? 0.7 : 0.62) * 1000;
      sfx.play('puff', { at: av.mouthWorld(new THREE.Vector3()), ref: 0.8, delay: dur * (seated ? 0.3 : 0.18) });
    } else if (op === 'finish') {
      if (e.smoke) e.smoke.finishing = true;
    } else if (op === 'out' || op === 'done') {
      if (fx.tray !== undefined) this.putOutFx(e, fx);
      else this.endSmoke(e, false);
    }
  }

  /** Something handed over: { from, to, kind: 'cig' | 'pack' | 'light' }. */
  giftFx({ from, to, kind }) {
    const a = this.players.get(from);
    const b = this.players.get(to);
    if (!a || !b || kind === 'light') return;
    a.avatar.play('give', ACTIONS.give);
    setTimeout(() => b.avatar.play('take', ACTIONS.take), 250);
    const m = kind === 'pack' ? createPack() : createCigarette().group;
    this.scene.add(m);
    this.props.push({ kind: 'handover', m, t0: performance.now() + 350, dur: 700, fromAv: a.avatar, toAv: b.avatar });
    sfx.play('handover', { at: b.avatar.handWorld('R', new THREE.Vector3()), ref: 1, delay: 0.9 });
  }

  /** Bought a pack: { id, at: 'machine' | 'bar' }. */
  shopFx({ id, at }) {
    const e = this.players.get(id);
    if (!e) return;
    e.avatar.play('buy', ACTIONS.buy);
    const m = createPack();
    this.scene.add(m);
    if (at === 'machine') {
      const knob = this.machine.knobs[Math.floor(Math.random() * this.machine.knobs.length)];
      this.props.push({ kind: 'knob', m: knob, t0: performance.now(), base: knob.position.z });
      sfx.play('machine', { at: this.machine.tray, ref: 1.2, delay: 0.15 });
      this.props.push({ kind: 'handover', m, t0: performance.now() + 500, dur: 650, fromPos: this.machine.tray.clone(), toAv: e.avatar });
    } else {
      this.bartender.play('receive', DRINK_ACTIONS.receive);
      this.props.push({ kind: 'handover', m, t0: performance.now() + 300, dur: 650, fromAv: this.bartender, toAv: e.avatar });
    }
  }

  /** Cigarettes or lollipops (sweets.js) has just changed: what lies in the bowls and around the room. */
  sweetsChanged() {
    this.trays.forEach((t, i) => { t.mesh.userData.smoky.visible = !sweets.on; t.group.clear(); t.butts = []; this.renderTray(i); });
    this.butts.forEach((b) => this.scene.remove(b.m));
    this.butts = [];
    this.room.paintMachine();
  }

  updateSmoking(dt, now) {
    const smoky = !sweets.on; // no lighter and no smoke with a lollipop
    const hand = new THREE.Vector3();
    const mouth = new THREE.Vector3();
    const Z = new THREE.Vector3(0, 0, 1);
    const t = this.clock.elapsedTime;
    this.players.forEach((e, id) => {
      const sm = e.smoke;
      const av = e.avatar;
      const st = av.cigState();
      // Lighter (also when lighting someone else's).
      const lighterOut = st.lighter > 0.05;
      if (lighterOut || e.lighter) {
        const L = this.ensureLighter(e);
        L.group.visible = smoky && lighterOut && (av.group.visible || Boolean(e.table));
        if (L.group.visible) {
          av.handWorld('R', L.group.position);
          L.group.position.y -= 0.01;
          L.group.rotation.set(0, av.group.rotation.y, 0);
          L.setFlame(st.flame, t);
          if (st.flame > 0.5 && Math.random() < 0.3) this.smoke.emit(L.flameWorld(new THREE.Vector3()), { size: 0.006, life: 0.8, opacity: 0.12, grow: 0.02 });
        } else L.setFlame(0, t);
      }
      if (!sm || sm.leaving) return;
      const g = sm.cig.group;
      const yaw = av.group.rotation.y;
      const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      const local = id === this.localId && !e.table && !this.isOverview(now);
      const lit = now > sm.litAt;
      // How burnt and how hot.
      const age = (now - sm.since) / 1000;
      const burn = Math.min(1, age / SMOKE_SECONDS);
      if (lit && now - sm.ashAt > 22000) {
        sm.ashAt = now;
        if (smoky) this.smoke.ash(sm.cig.tipWorld(new THREE.Vector3()));
      }
      sm.cig.setBurn(burn, lit ? Math.min(0.016, ((now - sm.ashAt) / 22000) * 0.016) : 0);
      let glow = lit ? 0.32 + Math.sin(t * 2.3 + id.length) * 0.04 : 0;
      if (lit && st.mouth > 0.6) glow = 0.6 + st.mouth * 0.4;
      if (sm.puffAt && now > sm.puffAt && now < sm.puffAt + 700) glow = 1;
      sm.glow = (sm.glow || 0) + (glow - (sm.glow || 0)) * Math.min(1, dt * 8);
      sm.cig.setGlow(sm.glow);
      sm.cig.setMouth(st.mouth);
      // Where it is: hand, lips, or the ashtray.
      let pos;
      let dir;
      if (local && this.fpHandTip) {
        pos = this.fpHandTip.clone();
        dir = new THREE.Vector3(0.5, 0.3, -1).applyQuaternion(this.camera.quaternion).normalize();
        sm.tray.visible = false;
      } else if (local) {
        const cam = this.camera;
        const off = new THREE.Vector3(-0.15, -0.17, -0.36).lerp(new THREE.Vector3(-0.015, -0.075, -0.13), st.mouth);
        pos = off.applyQuaternion(cam.quaternion).add(cam.position);
        dir = new THREE.Vector3(0.35, 0.25 - st.mouth * 0.5, -1).applyQuaternion(cam.quaternion).normalize();
        sm.tray.visible = false;
      } else {
        av.handWorld('L', hand);
        const inHand = hand.clone().addScaledVector(fwd, 0.02).add(new THREE.Vector3(0, 0.02, 0));
        const handDir = fwd.clone().multiplyScalar(0.7).addScaledVector(right, -0.5).add(new THREE.Vector3(0, 0.35, 0)).normalize();
        av.mouthWorld(mouth);
        const atLips = mouth.clone().addScaledVector(fwd, 0.005);
        const lipDir = fwd.clone().add(new THREE.Vector3(0, -0.3, 0)).normalize();
        pos = inHand;
        dir = handDir;
        sm.tray.visible = false;
        if (e.table) {
          const rest = this.ashtrayRest(e);
          if (rest) {
            sm.rest = rest.clone().add(new THREE.Vector3(0, 0.022, 0));
            const restDir = fwd.clone().negate().addScaledVector(right, 0.4).normalize();
            pos = sm.rest.clone().addScaledVector(restDir, -0.03).lerp(inHand, st.hand);
            dir = restDir.lerp(handDir, st.hand).normalize();
            sm.tray.visible = e.table !== 'okey';
            sm.tray.position.copy(rest);
          }
        }
        pos.lerp(atLips, st.mouth);
        dir.lerp(lipDir, st.mouth).normalize();
      }
      g.position.copy(pos);
      g.quaternion.setFromUnitVectors(Z, dir);
      if (!smoky) return;
      // A thin trail from the tip; a cloud when they breathe out.
      if (lit && now > sm.trailAt) {
        sm.trailAt = now + 90;
        this.smoke.emit(sm.cig.tipWorld(new THREE.Vector3()), { vel: new THREE.Vector3((Math.random() - 0.5) * 0.02, 0.07 + Math.random() * 0.04, (Math.random() - 0.5) * 0.02), size: 0.01, life: 3.2, opacity: 0.16, grow: 0.07 });
      }
      if (sm.exhaleAt && now > sm.exhaleAt) {
        sm.exhaleAt = 0;
        const camFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
        const from = local ? this.camera.position.clone().addScaledVector(camFwd, 0.25).add(new THREE.Vector3(0, -0.06, 0)) : av.mouthWorld(new THREE.Vector3());
        const out = local ? camFwd : fwd.clone().add(new THREE.Vector3(0, 0.15, 0));
        for (let i = 0; i < 12; i++) {
          setTimeout(() => this.smoke.emit(from.clone(), { vel: out.clone().multiplyScalar(0.25 + Math.random() * 0.2).add(new THREE.Vector3((Math.random() - 0.5) * 0.08, 0.04, (Math.random() - 0.5) * 0.08)), size: 0.03, life: 2.6, opacity: 0.28, grow: 0.22 }), i * 45);
        }
      }
    });
    // Hand-overs, the machine knob, stubbed-out cigarettes.
    this.props = this.props.filter((P) => {
      if (P.kind === 'knob') {
        const k = Math.min(1, (now - P.t0) / 600);
        P.m.position.z = P.base + Math.sin(k * Math.PI) * 0.07;
        return k < 1;
      }
      if (P.kind === 'stubOut') {
        // Down into the ashtray (or the floor), ground out.
        const k = Math.min(1, (now - P.t0) / 650);
        P.m.position.lerpVectors(P.from, P.to, k * k * (3 - 2 * k));
        P.cig.setGlow(Math.max(0, 0.35 * (1 - k)));
        P.cig.setBurn(1);
        if (k >= 1) { P.done(); return false; }
        return true;
      }
      if (P.kind === 'crumple') {
        const u = (now - P.t0) / (ACTIONS.crumple * 1000);
        const hand = P.av.handWorld('R', new THREE.Vector3());
        if (u < 0.62) {
          P.m.position.copy(hand);
          const sq = Math.max(0.35, 1 - u * 1.4);
          P.m.scale.set(sq, Math.max(0.45, 1 - u), sq);
          P.m.rotation.set(u * 9, u * 7, u * 5);
          return true;
        }
        if (!P.from) { P.from = P.m.position.clone(); P.dest = P.to || P.from.clone().add(new THREE.Vector3(0.6, -P.from.y + 0.02, 0.6)); }
        const k = Math.min(1, (u - 0.62) / 0.5);
        P.m.position.lerpVectors(P.from, P.dest, k);
        P.m.position.y += Math.sin(k * Math.PI) * 0.5;
        if (k >= 1) { sfx.play('tap', { at: P.dest, ref: 1 }); this.scene.remove(P.m); return false; }
        return true;
      }
      if (P.kind === 'stub') {
        const k = Math.min(1, (now - P.t0) / 700);
        P.m.position.lerpVectors(P.from, P.to, k);
        P.cig.setGlow(Math.max(0, 0.3 * (1 - k * 2)));
        if (k >= 1) P.m.scale.setScalar(Math.max(0.001, 1 - (now - P.t0 - 700) / 800));
        if (now - P.t0 > 1500) { P.done(); return false; }
        return true;
      }
      // handover
      P.m.visible = now >= P.t0;
      if (now < P.t0) return true;
      const k = Math.min(1, (now - P.t0) / P.dur);
      const a = P.fromPos ? P.fromPos.clone() : P.fromAv.handWorld('R', new THREE.Vector3());
      const b = P.toAv.handWorld('R', new THREE.Vector3());
      P.m.position.lerpVectors(a, b, k * k * (3 - 2 * k));
      P.m.position.y += Math.sin(k * Math.PI) * 0.08;
      P.m.rotation.y = P.toAv.group.rotation.y;
      if (k >= 1) { setTimeout(() => this.scene.remove(P.m), 600); return false; }
      return true;
    });
    this.smoke.update(dt);
  }

  /** The player you're looking at, within reach (for F: offer a cigarette). */
  lookTarget(range = GIFT_RANGE) {
    const me = this.me;
    const dir = new THREE.Vector3(-Math.sin(me.yaw), 0, -Math.cos(me.yaw));
    const seat = this.mySeat();
    let best = null;
    this.players.forEach((e, id) => {
      if (id === this.localId || !e.connected) return;
      const p = e.avatar.group.position;
      const v = new THREE.Vector3(p.x - me.x, 0, p.z - me.z);
      const d = v.length();
      if (d > range + (seat ? 0.6 : 0) || d < 0.05) return;
      const ang = v.normalize().dot(dir);
      if (ang < 0.55) return;
      const score = d - ang;
      if (!best || score < best.score) best = { id, score };
    });
    return best ? best.id : null;
  }

  inZone(z, x, y) { return x >= z.minX && x <= z.maxX && y >= z.minZ && y <= z.maxZ; }

  // ---------------- cigarette butts, flicks, the empty pack ----------------
  /** How many butts are in each ashtray (room data). They fill up and stay until the lobby closes. */
  setTrays(counts) {
    if (!Array.isArray(counts)) return;
    this.trayCounts = counts.slice();
    this.trays.forEach((_, i) => this.renderTray(i));
  }

  renderTray(i) {
    const t = this.trays[i];
    if (!t) return;
    const n = Math.max(0, (this.trayCounts[i] || 0) - (t.pending || 0));
    const shown = Math.min(n, 16);
    while (t.butts.length < shown) {
      const k = t.butts.length;
      const b = createButt({ bent: 0.4 + ((k * 37) % 10) / 10 });
      const a = k * 2.4 + i;
      const r = 0.012 + ((k * 13) % 7) * 0.0045;
      b.position.set(Math.cos(a) * r, 0.016 + Math.floor(k / 8) * 0.008, Math.sin(a) * r);
      b.rotation.set(-0.15, a * 1.7, 0.2 * Math.sin(k));
      t.group.add(b);
      t.butts.push(b);
    }
    while (t.butts.length > shown) t.group.remove(t.butts.pop());
  }

  /** A butt left lying somewhere (floor, dartboard) for a few minutes. */
  addButt(pos, quat) {
    const m = createButt({ bent: 0.6 });
    m.position.copy(pos);
    if (quat) m.quaternion.copy(quat); else m.rotation.set(0, Math.random() * Math.PI * 2, 0);
    this.scene.add(m);
    this.butts.push({ m, until: performance.now() + BUTT_STAYS_MS });
  }

  /**
   * Put out ({ tray, pos } from the server): ground into an ashtray, or stubbed out underfoot.
   */
  putOutFx(e, { tray, pos }) {
    const sm = e.smoke;
    if (!sm) return;
    e.smoke = null;
    e.avatar.smoking = false;
    sm.leaving = true;
    const g = sm.cig.group;
    const from = g.position.clone();
    const into = tray >= 0 && this.trays[tray];
    if (into) this.trays[tray].pending = (this.trays[tray].pending || 0) + 1;
    const to = into ? new THREE.Vector3(SPOTS.ASHTRAYS[tray].x, SPOTS.ASHTRAYS[tray].y + 0.02, SPOTS.ASHTRAYS[tray].z) : new THREE.Vector3(pos ? pos.x : from.x, 0.006, pos ? pos.z : from.z);
    e.avatar.play(into ? 'grind' : 'stub', into ? ACTIONS.grind : ACTIONS.stub);
    this.props.push({
      kind: 'stubOut', m: g, cig: sm.cig, t0: performance.now(), from, to, into,
      done: () => {
        this.scene.remove(g); this.scene.remove(sm.tray); sm.cig.dispose();
        if (into) { this.trays[tray].pending -= 1; this.renderTray(tray); sfx.play('grind', { at: to, ref: 1 }); } else { this.addButt(to); sfx.play('tap', { at: to, ref: 1 }); }
      },
    });
  }

  /** The comedy flick: { id, outcome, target, tray, board, bull, via, end } decided by the server. */
  flickFx(fx) {
    const e = this.players.get(fx.id);
    if (!e) return;
    const av = e.avatar;
    if (fx.tray >= 0 && this.trays[fx.tray]) this.trays[fx.tray].pending = (this.trays[fx.tray].pending || 0) + 1;
    if (e.smoke) e.smoke.leaving = true;
    av.play('cigFlick', ACTIONS.cigFlick);
    const local = fx.id === this.localId && !e.table;
    if (local) { this.fpFlick = { t0: performance.now() }; this.fpHand.userData.skin.color.set(av.cfg.skin || '#e8b08f'); }
    setTimeout(() => {
      const sm = e.smoke;
      const from = sm ? sm.cig.tipWorld(new THREE.Vector3()) : av.handWorld('L', new THREE.Vector3());
      if (sm) { this.scene.remove(sm.cig.group); this.scene.remove(sm.tray); sm.cig.dispose(); e.smoke = null; e.avatar.smoking = false; }
      sfx.play('tsk', { at: from, ref: 1 });
      this.launchButt(fx, from);
    }, ACTIONS.cigFlick * FLICK_RELEASE * 1000);
  }

  /** Where a flicked butt is heading (resolved here, from what this screen shows). */
  flickTarget(fx) {
    const o = fx.target && this.players.get(fx.target);
    switch (fx.outcome) {
      case 'head': return o ? o.avatar.headWorld(new THREE.Vector3()).add(new THREE.Vector3(0, 0.16, 0)) : null;
      case 'drink': return o && o.drink ? o.drink.view.group.position.clone().add(new THREE.Vector3(0, o.drink.view.height * 0.75, 0)) : null;
      case 'ashtray': { const a = SPOTS.ASHTRAYS[fx.tray]; return new THREE.Vector3(a.x, a.y + 0.02, a.z); }
      case 'dartboard': return boardToWorld(fx.board.x, fx.board.y, DARTS.PLACE.board.x - 0.01);
      case 'wall': return new THREE.Vector3(fx.via.x, fx.via.y, fx.via.z);
      case 'alarm': return this.room.alarm.pos.clone().add(new THREE.Vector3(0, -0.06, 0));
      default: return new THREE.Vector3(SPOTS.FIREPLACE.x, SPOTS.FIREPLACE.y, SPOTS.FIREPLACE.z);
    }
  }

  launchButt(fx, from) {
    const to = this.flickTarget(fx) || from.clone().add(new THREE.Vector3(0, -from.y + 0.01, 1));
    const m = createButt({ bent: 0.3 });
    m.position.copy(from);
    this.scene.add(m);
    const dist = from.distanceTo(to);
    this.flights.push({ fx, m, from, to, t0: performance.now(), dur: 1200 + Math.min(1400, dist * 160), h: 0.35 + dist * 0.12, sparkAt: 0 });
  }

  /** The butt arrived: play the outcome everyone sees. */
  landButt(F) {
    const { fx, m, to } = F;
    const o = fx.target && this.players.get(fx.target);
    const keep = (pos, quat) => { this.scene.remove(m); this.addButt(pos, quat); };
    const drop = (pos, vel) => this.flights.push({ fx: { outcome: 'fall' }, m, from: pos.clone(), vel, falling: true, t0: performance.now() });
    switch (fx.outcome) {
      case 'head': {
        sfx.play('bonk', { at: to, ref: 1.4 });
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          this.smoke.emit(to.clone(), { vel: new THREE.Vector3(Math.cos(a) * 0.35, 0.15 + Math.random() * 0.2, Math.sin(a) * 0.35), size: 0.05, grow: 0.02, life: 0.9, opacity: 1, color: '#ffe066', star: true });
        }
        if (o) o.avatar.play('bonk', ACTIONS.bonk);
        drop(to, new THREE.Vector3((Math.random() - 0.5) * 1.2, 1.2, (Math.random() - 0.5) * 1.2));
        break;
      }
      case 'drink': {
        sfx.play('splash', { at: to, ref: 1.2 });
        for (let i = 0; i < 8; i++) this.smoke.emit(to.clone(), { vel: new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.4 + Math.random() * 0.3, (Math.random() - 0.5) * 0.4), size: 0.012, grow: 0.01, life: 0.6, opacity: 0.8, color: '#cfe8ff', spark: true });
        this.smoke.emit(to.clone(), { vel: new THREE.Vector3(0, 0.1, 0), size: 0.02, life: 1.6, opacity: 0.25, grow: 0.08 });
        if (o) { if (o.drink) o.drink.view.setCloudy(true); setTimeout(() => this.playEmote(fx.target, 'facepalm'), 350); }
        this.scene.remove(m);
        break;
      }
      case 'ashtray': {
        sfx.play('tap', { at: to, ref: 1 });
        sfx.play('cheer', { at: to, ref: 4 });
        this.scene.remove(m);
        const t = this.trays[fx.tray];
        if (t) { t.pending -= 1; this.renderTray(fx.tray); }
        break;
      }
      case 'dartboard': {
        sfx.play('thunk', { at: to, ref: 1.4 });
        // Burnt end in the board, filter sticking out into the room.
        const dir = new THREE.Vector3(1, 0.45, (Math.random() < 0.5 ? -1 : 1) * 0.35).normalize(); // droops like a dart
        keep(to.clone().addScaledVector(dir, -0.04), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir));
        if (fx.bull && this.onFlickNote) this.onFlickNote('🎯 BULLSEYE?!');
        break;
      }
      case 'wall': {
        sfx.play('tap', { at: to, ref: 1.2 });
        // Bounce, then roll along the floor under the table.
        const end = new THREE.Vector3(fx.end.x, 0.008, fx.end.z);
        this.flights.push({ fx: { outcome: 'roll' }, m, from: to.clone(), to: end, t0: performance.now(), dur: 1500, h: 0.3, rolling: true });
        break;
      }
      case 'alarm': {
        sfx.play('chirp', { at: this.room.alarm.pos, ref: 4 });
        for (let i = 0; i < 10; i++) this.smoke.emit(this.room.alarm.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.2, -0.05, (Math.random() - 0.5) * 0.2)), { vel: new THREE.Vector3((Math.random() - 0.5) * 0.1, -0.05, (Math.random() - 0.5) * 0.1), size: 0.08, life: 3, opacity: 0.35, grow: 0.3 });
        this.alarmUntil = performance.now() + 1400;
        this.flickerUntil = performance.now() + 1100;
        // Everyone coughs.
        let k = 0;
        this.players.forEach((p, id) => {
          if (k++ > 9) return;
          const delay = 400 + Math.random() * 900;
          setTimeout(() => {
            if (!this.players.has(id)) return;
            p.avatar.play('cough', ACTIONS.cough);
            sfx.play('cough', { at: p.avatar.headWorld(new THREE.Vector3()), ref: 1, pitch: 0.8 + Math.random() * 0.5, model: 'equalpower' });
          }, delay);
        });
        drop(to, new THREE.Vector3((Math.random() - 0.5) * 0.4, 0, (Math.random() - 0.5) * 0.4));
        break;
      }
      case 'fireplace': {
        sfx.play('flare', { at: to, ref: 2 });
        for (let i = 0; i < 26; i++) this.smoke.emit(to.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0, 0)), { vel: new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.8 + Math.random() * 1.2, (Math.random() - 0.5) * 0.3), size: 0.015, grow: 0, life: 1.2, opacity: 1, color: '#ffae42', spark: true });
        this.scene.remove(m);
        break;
      }
      case 'fall':
      case 'roll':
        keep(m.position.clone().setY(0.008));
        sfx.play('tap', { at: m.position, ref: 1 });
        break;
      default: this.scene.remove(m);
    }
  }

  /** The empty pack: crumpled in the hand with a crunch and tossed into the nearest ashtray. */
  packFx({ id, tray }) {
    const e = this.players.get(id);
    if (!e) return;
    const av = e.avatar;
    av.play('crumple', ACTIONS.crumple);
    const m = createPack();
    this.scene.add(m);
    sfx.play('crunch', { at: av.handWorld('R', new THREE.Vector3()), ref: 1, delay: 0.25 });
    const to = tray >= 0 ? new THREE.Vector3(SPOTS.ASHTRAYS[tray].x, SPOTS.ASHTRAYS[tray].y + 0.03, SPOTS.ASHTRAYS[tray].z) : null;
    this.props.push({ kind: 'crumple', m, av, t0: performance.now(), to });
  }

  updateButts(dt, now) {
    // Flicked butts in the air: a slow-motion arc with sparks from the ember.
    this.flights = this.flights.filter((F) => {
      if (F.falling) {
        F.vel.y -= 9.8 * dt;
        F.from.addScaledVector(F.vel, dt);
        F.m.position.copy(F.from);
        F.m.rotation.x += dt * 9;
        if (F.from.y <= 0.008) { this.landButt(F); return false; }
        return true;
      }
      const k = Math.min(1, (now - F.t0) / F.dur);
      const p = F.from.clone().lerp(F.to, F.rolling ? 1 - (1 - k) ** 2 : k);
      p.y += F.rolling ? Math.max(0, Math.sin(Math.min(1, k * 2.5) * Math.PI)) * F.h * (1 - k) : Math.sin(k * Math.PI) * F.h;
      F.m.position.copy(p);
      F.m.rotation.set(k * 14, k * 5, 0);
      if (!F.rolling && !sweets.on && now > F.sparkAt) {
        F.sparkAt = now + 40;
        this.smoke.emit(p.clone(), { vel: new THREE.Vector3((Math.random() - 0.5) * 0.15, 0.05, (Math.random() - 0.5) * 0.15), size: 0.01, grow: 0, life: 0.5, opacity: 1, color: '#ff9a3c', spark: true });
      }
      if (k < 1) return true;
      this.landButt(F);
      return false;
    });
    // Butts lying around fade out after a few minutes.
    this.butts = this.butts.filter((b) => {
      const left = b.until - now;
      if (left < 1000) b.m.scale.setScalar(Math.max(0.001, left / 1000));
      if (left > 0) return true;
      this.scene.remove(b.m);
      return false;
    });
    // The smoke alarm: the LED blinks; the lights flicker for a second.
    const led = this.room.alarm.led.material.color;
    if (this.alarmUntil && now < this.alarmUntil) led.setRGB(Math.sin(now * 0.03) > 0 ? 3 : 0.4, 0.1, 0.1); else led.setRGB(0.4, 0.05, 0.05);
    const L = [...this.room.lights.warm, ...this.room.lights.spots];
    if (this.flickerUntil && now < this.flickerUntil) {
      if (!this.flickerSaved) this.flickerSaved = L.map(([l]) => l.intensity);
      const f = Math.random() < 0.35 ? 0.15 : 0.6 + Math.random() * 0.4;
      L.forEach(([l], i) => { l.intensity = this.flickerSaved[i] * f; });
    } else if (this.flickerSaved) {
      L.forEach(([l], i) => { l.intensity = this.flickerSaved[i]; });
      this.flickerSaved = null;
    }
    // Your own hand doing the flick (first person).
    const hand = this.fpHand;
    const fp = this.fpFlick;
    if (fp && !this.mySeat() && !this.isOverview(now)) {
      if (!hand.parent) this.scene.add(hand);
      const u = (now - fp.t0) / (ACTIONS.cigFlick * 1000);
      const cam = this.camera;
      const rest = new THREE.Vector3(-0.2, -0.3, -0.42);
      const pinch = new THREE.Vector3(-0.07, -0.13, -0.3);
      const out = new THREE.Vector3(0.05, -0.02, -0.5);
      const pos = u < FLICK_RELEASE ? rest.clone().lerp(pinch, Math.min(1, u / 0.3)) : pinch.clone().lerp(out, Math.min(1, (u - FLICK_RELEASE) / 0.12)).lerp(rest, Math.max(0, (u - 0.75) / 0.25));
      hand.position.copy(pos.applyQuaternion(cam.quaternion)).add(cam.position);
      hand.quaternion.copy(cam.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 0.3, u > FLICK_RELEASE && u < 0.7 ? -0.9 : 0.2)));
      // The middle finger snaps out at the release.
      hand.userData.middle.rotation.x = u > FLICK_RELEASE && u < 0.68 ? -0.5 : 1.1;
      hand.visible = true;
      this.fpHandTip = hand.localToWorld(new THREE.Vector3(0, 0.06, -0.02));
      if (u >= 1) { this.fpFlick = null; hand.visible = false; this.fpHandTip = null; }
    } else if (hand.visible) { hand.visible = false; this.fpHandTip = null; }
  }

  /** A simple first-person hand for the flick (your body is hidden when walking around). */
  buildFpHand() {
    const skin = new THREE.MeshStandardMaterial({ color: '#e8b08f', roughness: 0.65 });
    const g = new THREE.Group();
    const palm = new THREE.Mesh(Ball(0.035, 14, 10), skin);
    palm.scale.set(1, 1.2, 0.55);
    g.add(palm);
    const finger = (x, len) => {
      const f = new THREE.Group();
      f.position.set(x, 0.035, 0);
      const m = new THREE.Mesh(Pill(0.009, len, 4, 8), skin);
      m.position.y = len / 2 + 0.008;
      f.add(m);
      f.rotation.x = 1.1;
      g.add(f);
      return f;
    };
    finger(-0.022, 0.035);
    const middle = finger(-0.007, 0.042);
    finger(0.008, 0.04);
    finger(0.022, 0.032);
    const thumb = new THREE.Mesh(Pill(0.01, 0.03, 4, 8), skin);
    thumb.position.set(-0.03, 0.02, -0.015);
    thumb.rotation.set(0.9, 0, 0.9);
    g.add(thumb);
    g.userData.middle = middle;
    g.userData.skin = skin;
    g.visible = false;
    return g;
  }

  // ---------------- darts ----------------
  syncDarts(state, fresh = []) {
    const prev = this.dartsState;
    this.dartsState = state;
    // Marks are chalked when the dart that made them lands.
    const flying = fresh.filter((ev) => ev.t === 'dart').map((ev) => (ev.dart.flight || 0.4) * 1000);
    this.darts.sync(state, flying.length ? Math.max(...flying) + 120 : 0);
    const g = state.game;
    const colorOf = (id) => { const i = g ? g.players.findIndex((p) => p.id === id) : 0; return DART_COLORS[Math.max(0, i) % DART_COLORS.length]; };
    const center = new THREE.Vector3(DARTS.PLACE.board.x - 0.5, DARTS.PLACE.board.y, DARTS.PLACE.board.z);
    fresh.forEach((ev) => {
      const e = this.players.get(ev.id);
      if (ev.t === 'dart') {
        const d = ev.dart;
        if (e) e.avatar.play('dartThrow', ACTIONS.dartThrow);
        sfx.play('whoosh', { at: d.from || center, ref: 1.2, gain: 0.7 });
        this.darts.throwDart(d, d.from, (dart, at) => {
          if (this.onDartLand) this.onDartLand(ev, dart, at);
          if (dart.where === 'board') sfx.play('thunk', { at, ref: 1.5 });
          else if (dart.where === 'wall') sfx.play('thunk', { at, ref: 1.5, surface: 'wall' });
        }, colorOf(ev.id));
        this.lastFlight = (d.flight || 0.4) * 1000;
      }
      const after = (this.lastFlight || 400) + 150;
      if (ev.t === 'oneEighty') setTimeout(() => { sfx.play('cheer', { at: center, ref: 3, big: true }); this.playEmote(ev.id, 'cheer'); this.say(ev.id, 'All three! Somebody call the fire brigade!'); }, after);
      if (ev.t === 'bull') setTimeout(() => { sfx.play('cheer', { at: center, ref: 3 }); this.say(ev.id, ev.double ? 'Bullseye!' : 'Bull!'); }, after);
      if (ev.t === 'bust') setTimeout(() => { sfx.play('groan', { at: center, ref: 3 }); this.playEmote(ev.id, 'facepalm'); }, after);
      if (ev.t === 'win') setTimeout(() => { sfx.play('cheer', { at: center, ref: 3, big: true }); (ev.ids || [ev.id]).forEach((id) => this.playEmote(id, 'dance')); }, after);
      if (ev.t === 'pull') {
        setTimeout(() => {
          this.darts.pullOut();
          sfx.play('pull', { at: center.clone().setX(DARTS.PLACE.board.x - 0.05), ref: 1.2 });
          if (e) e.avatar.play('pull', ACTIONS.pull);
        }, after + 700);
        // Your three darts are thrown: step back from the line while they're pulled out.
        if (ev.id === this.localId && this.stance) this.stepBackAt = performance.now() + after + 900;
      }
      if ((ev.t === 'start' || ev.t === 'closed') && this.darts.stuck.length) this.darts.pullOut();
      // 21 head-to-head: a coin flip decides who throws first.
      if (ev.t === 'coin') this.darts.flipCoin(ev.heads, () => { if (this.onActBubble) this.onActBubble(ev.id, '🪙 throws first', 'info'); });
      if (ev.t === 'tiebreak') setTimeout(() => ev.ids.forEach((id) => { if (this.onActBubble) this.onActBubble(id, 'Tiebreak!', 'info'); }), after);
      if (ev.t === 'full21') setTimeout(() => { sfx.play('cheer', { at: center, ref: 3 }); this.playEmote(ev.id, 'cheer'); }, after);
    });
    // Your turn: step up to the line (if you're near it). Not your turn any more: step back.
    const mine = Boolean(g && g.state === 'playing' && g.turn === this.localId);
    const wasMine = Boolean(prev && prev.game && prev.game.state === 'playing' && prev.game.turn === this.localId);
    if (mine && !wasMine) {
      if (!this.mySeat() && Math.hypot(this.me.x - DARTS.PLACE.ocheX, this.me.z - DARTS.PLACE.board.z) < 4.5) this.setStance(true);
      if (this.onDartsTurn) this.onDartsTurn(true);
    }
    if (!mine && this.stance && (wasMine || !g)) this.stepBackAt = performance.now() + (this.lastFlight || 400) + 1200;
    if (!g || g.state !== 'playing') this.aim.pull = -1;
  }

  myDartsTurn() {
    const g = this.dartsState && this.dartsState.game;
    return Boolean(g && g.state === 'playing' && g.turn === this.localId && !g.pulling);
  }

  /** Step up to the oche (aiming) or back to the waiting spot. */
  setStance(on) {
    if (on === this.stance) return;
    this.stance = on;
    this.aim.pull = -1;
    const me = this.me;
    if (on) {
      me.x = STANCE.x; me.z = STANCE.z; me.yaw = STANCE.yaw; me.pitch = 0.05;
      this.camera.fov = 52;
    } else {
      me.x = WAIT_SPOT.x; me.z = WAIT_SPOT.z; me.yaw = -Math.PI / 2; me.pitch = 0;
      this.camera.fov = 70;
      this.handDart.visible = false;
    }
    this.camera.updateProjectionMatrix();
  }

  /** Current sway (metres at the board). The right mouse button steadies it for a moment. */
  swayAt(now) {
    const t = now / 1000;
    const steady = now < this.aim.steadyUntil ? 0.35 : 1;
    const breathe = 1 + Math.sin(t * 0.7) * 0.2;
    return {
      x: SWAY * steady * breathe * (Math.sin(t * 1.27) * 0.62 + Math.sin(t * 2.91 + 1.3) * 0.38),
      y: SWAY * steady * breathe * (Math.sin(t * 1.71 + 2.1) * 0.6 + Math.sin(t * 3.67 + 0.4) * 0.3 + 0.1 * Math.sin(t * 7.3)),
    };
  }

  powerAt(now) {
    if (this.aim.drawn) return this.aim.drawn; // a finger pulling the dart back
    if (this.aim.pull < 0) return 0;
    const k = ((now - this.aim.t0) / 1000) / POWER_CYCLE;
    const m = k % 2;
    return m <= 1 ? m : 2 - m; // fills up, then back down
  }

  steady() {
    const now = performance.now();
    if (!this.stance || now < this.aim.steadyReady) return false;
    this.aim.steadyUntil = now + STEADY_MS;
    this.aim.steadyReady = now + STEADY_MS + STEADY_REST_MS;
    return true;
  }

  windUp() {
    if (!this.stance || !this.myDartsTurn() || this.aim.pull >= 0) return;
    if (performance.now() - this.aim.lastThrow < 700) return;
    this.aim.pull = 0;
    this.aim.t0 = performance.now();
  }

  /** Let go of the dart. `flick`: power 0..1 from a finger flick instead of the meter. */
  release(flick = null) {
    if (this.aim.pull < 0 && flick === null) return;
    const now = performance.now();
    if (flick !== null && (!this.stance || !this.myDartsTurn() || now - this.aim.lastThrow < 700)) return;
    const power = flick === null ? this.powerAt(now) : flick;
    this.aim.pull = -1;
    this.aim.lastThrow = now;
    const eye = this.camera.position.clone();
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(this.me.pitch, this.me.yaw, 0, 'YXZ')));
    if (dir.x <= 0.05) return;
    const k = (DARTS.PLACE.board.x - eye.x) / dir.x;
    const aim = worldToBoard(eye.clone().addScaledVector(dir, k));
    const sway = this.swayAt(now);
    const from = this.handDart.position.clone();
    this.handDart.visible = false;
    if (this.onDartThrow) this.onDartThrow({ aim, power, sway, from: { x: from.x, y: from.y, z: from.z } });
  }

  updateDarts(dt, now) {
    this.darts.update(dt, now);
    const g = this.dartsState && this.dartsState.game;
    // Whoever is throwing holds a dart up; the local thrower's arm follows the wind-up.
    this.players.forEach((e, id) => {
      const p = e.avatar.group.position;
      const throwing = g && g.state === 'playing' && g.turn === id && !e.table && nearOche(p.x, p.z, 1.8);
      e.avatar.dartPull = throwing ? (id === this.localId ? Math.max(0.15, this.powerAt(now)) : 0.2) : -1;
    });
    if (this.stepBackAt && now > this.stepBackAt) { this.stepBackAt = 0; if (!this.myDartsTurn()) this.setStance(false); }
    // The dart in your hand (first person).
    const show = this.stance && this.myDartsTurn() && now - this.aim.lastThrow > 650 && (!g || g.darts.length < 3);
    this.handDart.visible = show;
    if (show) {
      const cam = this.camera;
      const p = this.powerAt(now);
      const off = new THREE.Vector3(0.1, -0.085, -0.3).lerp(new THREE.Vector3(0.12, -0.03, -0.14), p);
      this.handDart.position.copy(off.applyQuaternion(cam.quaternion)).add(cam.position);
      this.handDart.quaternion.copy(cam.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, -0.12 - p * 0.25)));
    }
  }

  // ---------------- okey ----------------
  syncOkey(state, fresh = []) {
    this.okey.sync(state, this.localId, fresh);
    const at = (seat) => (seat >= 0 ? this.okey.racks[seat].g.getWorldPosition(new THREE.Vector3()) : this.okey.center.clone().setY(0.8));
    const idAt = (seat) => (state.seats[seat] ? state.seats[seat].id : null);
    const middle = this.okey.center.clone().setY(0.8);
    fresh.forEach((ev) => {
      if (ev.t === 'deal') {
        sfx.play('shuffle', { at: middle, ref: 1.4 });
        ev.seats.forEach((seat, i) => {
          if (idAt(seat) !== this.localId) for (let k = 0; k < 4; k++) this.okey.ghost(this.okey.pileWorld(), at(seat), { delay: 1400 + (i * 4 + k) * 70 });
        });
        sfx.play('clack', { at: middle, ref: 1.4, count: 10, delay: 1.4 });
      }
      if (ev.t === 'draw') {
        const id = idAt(ev.seat);
        const av = id && this.avatarOf(id);
        if (av) av.play('reach', ACTIONS.reach);
        if (id !== this.localId) this.okey.ghost(ev.from === 'left' ? at((ev.seat + 3) % 4) : this.okey.pileWorld(), at(ev.seat), { delay: 250 });
        sfx.play('clack', { at: at(ev.seat), ref: 1.2, delay: 0.5 });
      }
      if (ev.t === 'discard') {
        const id = idAt(ev.seat);
        const av = id && this.avatarOf(id);
        if (av) av.play('flick', ACTIONS.flick);
        sfx.play('knock', { at: at(ev.seat), ref: 1.1, delay: 0.3, gain: 0.5 });
      }
      if (ev.t === 'show') { sfx.play('clack', { at: at(ev.seat), ref: 1.2 }); const id = idAt(ev.seat); if (id) this.say(id, 'Indicator!'); }
      if (ev.t === 'end' && ev.result && ev.result.winner !== null && ev.result.winner !== undefined) {
        const res = ev.result;
        const wid = res.winnerId;
        const w = this.players.get(wid);
        if (w && res.kind !== 'walkover') {
          w.avatar.play('slam', ACTIONS.slam);
          sfx.play('knock', { at: middle, ref: 2, delay: 0.45 });
          setTimeout(() => { this.speakLine(wid, 'okey', null, res.okeyFinish ? 'Okey!' : 'Bitti!'); this.playEmote(wid, 'cheer'); }, 1100);
        }
        Object.keys(res.deltas || {}).forEach((id) => { if (id !== wid && (res.deltas[id] || 0) < 0) setTimeout(() => this.playEmote(id, 'facepalm'), 1300); });
      }
      if (ev.t === 'gameOver' && ev.winner) setTimeout(() => this.playEmote(ev.winner, 'dance'), 2500);
    });
  }

  // ---------------- peeking ----------------
  /** Someone holds Space to peek at their hole cards: lean in, cup the cards, lift the corners. */
  setPeek(id, on) {
    const e = this.players.get(id);
    if (!e || this.club.setPeek(id, on)) return;
    e.avatar.peeking = Boolean(on) && e.table === 'poker';
    if (e.table === 'poker') this.poker.setPeek(e.seat, e.avatar.peeking);
  }

  // ---------------- poker voice lines ----------------
  /** A player's recorded line from their character; otherwise the announcer; otherwise their gibberish voice. */
  speakLine(id, line, announcement, fallback, near = this.nearPoker()) {
    const e = this.players.get(id);
    const buf = this.lines && line ? this.lines.get(id, line) : null;
    if (buf && e) {
      const av = e.avatar;
      const dur = sfx.playClip(buf, { getPos: () => (this.players.has(id) ? av.headWorld(new THREE.Vector3()) : null) });
      if (dur) { av.talk(dur); this.lastLine = { id, line, at: performance.now() }; return 'clip'; }
    }
    if (announcement && near && this.onAnnounce && this.onAnnounce(announcement)) return 'announcer';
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
  syncTycoon(state, fresh, animate) {
    if (state) state.players.forEach((gp) => { const e = this.players.get(gp.id); if (e) e.avatar.setTagColor(gp.color); });
    const end = this.tycoon.sync(state, fresh, animate, (id) => this.avatarOf(id));
    this.tagMoney.tycoon = new Map(state ? state.players.filter((gp) => !gp.bankrupt).map((gp) => [gp.id, gp.cash]) : []);
    this.applyTagMoney();
    const seat = this.mySeat();
    if (animate && this.autoCam && seat && seat.table === 'tycoon' && fresh.some((e) => e.t === 'dice')) {
      if (!this.isOverview(performance.now())) sfx.play('swoosh');
      this.autoViewUntil = Math.max(this.autoViewUntil, end + 900);
    }
    // Reactions and table sounds (heard by everyone in the room, from the table).
    if (animate && state) {
      const board = this.tycoon.root.localToWorld(new THREE.Vector3(0, this.tycoon.boardY, 0));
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
        // Rent waived: the owner waves them through.
        if (ev.t === 'waive' && !ev.auto) setTimeout(() => this.playEmote(ev.owner, 'wave'), 200);
      });
    }
    return end;
  }

  /** The poker table plays the dealer's steps on the server's clock; this is what the rest of the room makes of them. */
  setupPoker() {
    const P = this.poker;
    P.person = (k) => { const s = P.state && P.state.seats[k]; const e = s && this.players.get(s.id); return e && e.table === 'poker' ? e.avatar : null; };
    P.onSound = (snd, pos, o) => { if (this.venue.visible.has('main')) sfx.play(snd, { ref: 1.3, ...o, at: pos }); };
    P.onSay = (text, ev) => {
      if (!this.nearPoker()) return;
      this.club.onCaption('poker', text, ev);
      if (this.onAnnounce) this.onAnnounce(text);
    };
    P.onEvent = (ev) => this.pokerEvent(ev);
  }

  /** What the screens show of the poker table: never ahead of the cards on it. */
  onPokerView(state) {
    this.tagMoney.poker = new Map(state.seats.filter(Boolean).map((s) => [s.id, s.chips]));
    this.applyTagMoney();
  }

  pokerEvent(ev) {
      const state = this.poker.state;
      const seatOf = (id) => state.seats.find((s) => s && s.id === id);
      if (ev.t === 'act') {
        const s = state.seats[ev.seat];
        if (s) {
          const n = s.name;
          const text = { Check: `${n} checks`, Call: `${n} calls`, Raise: `${n} raises to ${ev.bet}`, Bet: `${n} bets ${ev.bet}`, 'All-in': `${n} is all in!`, Fold: `${n} folds` }[ev.action];
          const how = this.speakLine(s.id, LINE_OF[ev.action], text, ev.action === 'All-in' ? pickLine(LINES.allIn) : null);
          // Their own recording speaks for them: then the dealer only nods.
          if (how !== 'clip' && this.nearPoker()) { this.poker.dealer.talk(text); this.club.onCaption('poker', text, {}); }
          const amount = ['Raise', 'Bet', 'Call', 'All-in'].includes(ev.action) && ev.bet ? ` ${ev.bet}` : '';
          if (this.onActBubble) this.onActBubble(s.id, `${ev.action}${amount}`, ev.action === 'Fold' ? 'fold' : '');
        }
      }
      if (ev.t === 'win') {
        ev.winners.forEach((w, i) => {
          const s = seatOf(w.id);
          if (s) setTimeout(() => this.speakLine(w.id, 'win', null, pickLine(LINES.winPot)), 300 + i * 900); // the dealer has said who won
          if (this.onActBubble) setTimeout(() => this.onActBubble(w.id, `🏆 ${w.hand ? `${w.hand} · ` : ''}+${w.amount}`, 'win'), 100 + i * 300);
          this.playEmote(w.id, ev.showdown ? 'cheer' : 'clap');
        });
      }
  }

  /** The interior theme picked by the host (ROOM_THEMES in room.js, interior.js). */
  setTheme(name) {
    if (!name || name === this.theme) return;
    this.theme = name;
    const T = this.room.setTheme(name);
    this.interior.set(name);
    this.tycoon.setFelt(T.felt.tycoon);
    this.poker.setFelt(T.felt.poker);
    this.atmo.setTint(T.spot[0]);
    this.applyReflections(true);
  }

  /** True while the dice or a token are still showing the last roll. */
  isBusy() { return this.tycoon.isBusy(); }

  toggleTableView(force) {
    this.tableView = typeof force === 'boolean' ? force : !this.tableView;
    return this.tableView;
  }


  // ---------------- keeping the table in view ----------------
  /** Your Okey hands come up at one side for a moment (draw, place, throw, drink, smoke). */
  okeyHandGesture(side = 1) {
    const seat = this.mySeat();
    if (!seat || seat.table !== 'okey') return;
    this.okeyGesture = { t0: performance.now(), side };
  }

  updateOkeyHands(now) {
    const seat = this.mySeat();
    const on = seat && seat.table === 'okey' && !this.isOverview(now) && !(this.touchMode && this.touchMode()); // phones: your rack is there
    const g = this.okeyGesture;
    const dur = 420;
    const u = g ? (now - g.t0) / dur : 1;
    if (g && u >= 1) this.okeyGesture = null;
    const cam = this.camera;
    const skin = (this.mine() && this.mine().avatar.cfg.skin) || '#e8b08f';
    this.okeyHands.forEach((h, i) => {
      // Up and down again in ~0.4 s; only the gesturing hand comes up, at the screen edge.
      const lift = on && g && g.side === i ? Math.sin(Math.min(1, u) * Math.PI) : 0;
      h.visible = Boolean(on && lift > 0.01);
      if (!h.visible) return;
      if (!h.parent) this.scene.add(h);
      h.userData.skin.color.set(skin);
      const sx = i === 0 ? -1 : 1;
      const rest = new THREE.Vector3(sx * 0.34, -0.4, -0.45);
      const up = new THREE.Vector3(sx * 0.31, -0.19, -0.45);
      h.position.copy(rest.lerp(up, lift).applyQuaternion(cam.quaternion)).add(cam.position);
      h.quaternion.copy(cam.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.5, -sx * 0.35, sx * (0.25 + lift * 0.3))));
      h.userData.middle.rotation.x = 1.1 - lift * 0.5; // a little grab
    });
  }

  /**
   * Points of the table that must stay visible from your seat, in world space. `grid`: in the Okey
   * top-down view, also points all over the table top (nothing may lean over any of it).
   */
  keepVisible(seat, grid = true) {
    const pts = [];
    if (seat.table === 'okey') {
      const o = this.okey;
      const k = seat.seat;
      const rack = o.rackWorld(k);
      const right = o.right(k);
      [-0.36, 0, 0.36].forEach((a) => pts.push(rack.clone().addScaledVector(right, a)));
      pts.push(o.pileWorld());
      const r = o.state && o.state.round;
      const ind = r && o.tiles.get(r.indicator);
      if (ind) pts.push(ind.getWorldPosition(new THREE.Vector3()));
      pts.push(o.root.localToWorld(o.discardSpot(k)));
      const left = this.okeyLeftSeat();
      if (left >= 0 && left !== k) pts.push(o.root.localToWorld(o.discardSpot(left)));
      if (grid && this.isOverview(performance.now())) {
        // Top-down: the table top stays clear of drinks and smoke too (heads: see updateFades).
        for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) pts.push(o.root.localToWorld(new THREE.Vector3(i * 0.31, 0.8, j * 0.31)));
      }
    } else if (seat.table === 'poker') {
      pts.push(this.poker.cardsWorld(seat.seat), new THREE.Vector3(TABLES.poker.x, TABLE_Y + 0.05, TABLES.poker.z));
    } else if (seat.table === 'tycoon') {
      const c = new THREE.Vector3(TABLES.tycoon.x, MONO_TOP + 0.05, TABLES.tycoon.z);
      pts.push(c, c.clone().add(new THREE.Vector3(0.8, 0, 0)), c.clone().add(new THREE.Vector3(-0.8, 0, 0)), c.clone().add(new THREE.Vector3(0, 0, 0.8)), c.clone().add(new THREE.Vector3(0, 0, -0.8)));
    } else if (this.club.tables[seat.table]) pts.push(...this.club.tables[seat.table].important(seat.seat));
    return pts;
  }

  /**
   * Seated: anything between your eyes and the important parts of the table (another player's
   * head, nose, hood or arms, a drink, smoke) fades to 25% while it's in the way, then back.
   * A few rays every other frame; only on your screen.
   */
  updateFades(dt) {
    const seat = this.mySeat();
    const hits = new Set();
    // Every 3rd frame is plenty for a fade that takes a few frames anyway.
    if (seat && (this.fadeFrame++ % 3) === 0) {
      const owners = [];
      this.players.forEach((e, id) => {
        if (id === this.localId || !e.avatar.group.visible) return;
        if (e.avatar.group.position.distanceToSquared(this.camera.position) > 16) return;
        e.avatar.group.userData.avatar = true;
        owners.push(e.avatar.group);
        if (e.drink && e.drink.view && e.drink.view.group) owners.push(e.drink.view.group);
      });
      const mine = this.mine();
      if (mine && mine.drink && mine.drink.view && mine.drink.view.group) owners.push(mine.drink.view.group);
      const eye = this.camera.position;
      // Cheap first test: only rays that pass through an owner's bounding sphere look closer.
      const boxes = owners.map((o) => new THREE.Box3().setFromObject(o));
      const spheres = boxes.map((b) => b.getBoundingSphere(new THREE.Sphere()));
      if (seat.table === 'okey' && this.isOverview(performance.now())) {
        // Looking straight down, a neighbour's head, nose or hood over any part of the table is in
        // the way: compare their outline on screen with the table's.
        const rect = (pts) => { const r = { x0: 1, y0: 1, x1: -1, y1: -1 }; pts.forEach((p) => { const v = p.clone().project(this.camera); r.x0 = Math.min(r.x0, v.x); r.x1 = Math.max(r.x1, v.x); r.y0 = Math.min(r.y0, v.y); r.y1 = Math.max(r.y1, v.y); }); return r; };
        const o = this.okey;
        const table = rect([[-0.6, -0.6], [0.6, -0.6], [0.6, 0.6], [-0.6, 0.6]].map(([x, z]) => o.root.localToWorld(new THREE.Vector3(x, 0.8, z))));
        owners.forEach((ow, i) => {
          if (!this.players.has(ow.userData.playerId) && !ow.userData.avatar) return;
          const b = boxes[i];
          const r = rect([0, 1, 2, 3, 4, 5, 6, 7].map((k) => new THREE.Vector3(k & 1 ? b.max.x : b.min.x, k & 2 ? b.max.y : b.min.y, k & 4 ? b.max.z : b.min.z)));
          if (r.x1 > table.x0 + 0.02 && r.x0 < table.x1 - 0.02 && r.y1 > table.y0 + 0.02 && r.y0 < table.y1 - 0.02) hits.add(ow);
        });
      }
      this.raycaster.camera = this.camera;
      if (this.lite) this.raycaster.layers.enable(PARTS_LAYER); // phones: test the simple body parts
      this.keepVisible(seat).forEach((pt) => {
        const dir = pt.clone().sub(eye);
        const far = dir.length() - 0.04;
        if (far <= 0) return;
        this.raycaster.set(eye, dir.normalize());
        this.raycaster.far = far;
        const ray = this.raycaster.ray;
        owners.forEach((o, i) => {
          if (hits.has(o) || !ray.intersectsSphere(spheres[i])) return;
          if (this.raycaster.intersectObject(o, true).length) hits.add(o);
        });
      });
      this.raycaster.far = Infinity;
      this.raycaster.layers.set(0);
      this.fadeHits = hits;
    }
    const want = this.fadeHits || new Set();
    if (!seat) this.fadeHits = null;
    this.fadeSmoke(seat);
    want.forEach((o) => { if (!this.fades.has(o)) this.fades.set(o, { k: 1, mats: null }); });
    this.fades.forEach((f, o) => {
      const target = seat && want.has(o) ? FADE_TO : 1;
      f.k += (target - f.k) * Math.min(1, dt * 8);
      if (Math.abs(f.k - target) < 0.01) f.k = target;
      if (!f.mats) {
        // Swap in see-through copies of the materials (the originals may be shared).
        f.mats = [];
        o.traverse((m) => {
          if (!m.isMesh || m.layers.isEnabled(PARTS_LAYER)) return; // (phones: the parts aren't drawn themselves)
          const orig = m.material;
          const faded = [].concat(orig).map((x) => { const c = cloneLook(x); c.transparent = true; c.depthWrite = false; return c; });
          f.mats.push([m, orig, Array.isArray(orig) ? faded : faded[0]]);
          m.material = Array.isArray(orig) ? faded : faded[0];
        });
      }
      f.mats.forEach(([, orig, faded]) => [].concat(faded).forEach((x, i) => { x.opacity = [].concat(orig)[i].opacity * f.k; }));
      if (f.k === 1) {
        f.mats.forEach(([m, orig, faded]) => { m.material = orig; [].concat(faded).forEach((x) => x.dispose()); });
        this.fades.delete(o);
      }
    });
  }

  /**
   * Smoke puffs come and go every frame, so they're checked every frame: a puff over a spot that
   * must stay visible (or, looking down at the Okey table, over the table) is drawn at 25%.
   */
  fadeSmoke(seat) {
    const list = this.smoke.list;
    if (!seat || !list.length) return;
    const cam = this.camera;
    const pts = this.keepVisible(seat, false).map((p) => ({ v: p.clone().project(cam), d: p.distanceTo(cam.position) }));
    let rect = null;
    if (seat.table === 'okey' && this.isOverview(performance.now())) {
      rect = { x0: 1, y0: 1, x1: -1, y1: -1 };
      [[-0.68, -0.68], [0.68, -0.68], [0.68, 0.68], [-0.68, 0.68]].forEach(([x, z]) => {
        const v = this.okey.root.localToWorld(new THREE.Vector3(x, 0.8, z)).project(cam);
        rect.x0 = Math.min(rect.x0, v.x); rect.x1 = Math.max(rect.x1, v.x); rect.y0 = Math.min(rect.y0, v.y); rect.y1 = Math.max(rect.y1, v.y);
      });
    }
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    list.forEach((p) => {
      const pos = p.s.position;
      const d = pos.distanceTo(cam.position);
      const v = pos.clone().project(cam);
      if (v.z > 1) { p.faded = false; return; }
      const r = (p.s.scale.x / 2) / (d * tanHalf); // its radius on screen (NDC, vertical)
      const over = (rect && v.x > rect.x0 - r && v.x < rect.x1 + r && v.y > rect.y0 - r && v.y < rect.y1 + r)
        || pts.some((q) => q.d > d && Math.abs(q.v.x - v.x) < r / cam.aspect * 1.2 + 0.02 && Math.abs(q.v.y - v.y) < r * 1.2 + 0.02);
      p.faded = over;
      if (over) p.s.material.opacity *= FADE_TO;
    });
  }

  // ---------------- loop ----------------
  /**
   * Compile every shader and upload every texture up front, so looking around (or the first
   * Okey round, dart, or cigarette) doesn't stutter while the GPU catches up.
   */
  warmUp() {
    const r = this.renderer;
    // Twice: the room's own reflections take the place of the studio light, and with them every shiny
    // material needs another program. Compiled at the first frame instead, they froze the page for so
    // long (17 s on a first visit) that the server took the player for gone.
    let again = true;
    const done = () => {
      if (this.ready) return;
      if (again) {
        again = false;
        const before = this.scene.environment;
        this.applyReflections();
        if (this.scene.environment !== before) { compile(); return; }
      }
      const seen = new Set();
      this.scene.traverse((o) => {
        [].concat(o.material || []).forEach((m) => {
          Object.values(m).forEach((v) => { if (v && v.isTexture && !seen.has(v)) { seen.add(v); try { r.initTexture(v); } catch { /* skip */ } } });
        });
      });
      this.ready = true;
    };
    const compile = () => {
      // Shaders depend on where they draw to: compile them for the HDR target the frames use.
      if (this.post.level.post) r.setRenderTarget(this.post.sceneRT);
      try {
        // On the driver's own threads where possible. Nothing is drawn until they're done (or 15 s have passed).
        const waiting = r.compile(this.scene, this.camera);
        if (r.extensions.has('KHR_parallel_shader_compile')) {
          // (Not compileAsync: it breaks when something it waits for is removed meanwhile, like a character
          // being rebuilt with simpler shapes.)
          const giveUp = performance.now() + 15000;
          const check = () => {
            waiting.forEach((m) => { const p = r.properties.get(m).currentProgram; if (!p || p.isReady()) waiting.delete(m); });
            if (!waiting.size || performance.now() > giveUp) done(); else setTimeout(check, 10);
          };
          setTimeout(check, 10);
        } else done();
      } catch { done(); }
      r.setRenderTarget(null);
    };
    compile();
  }

  start() {
    this.stats = new FrameStats();
    this.warmUp();
    let last = performance.now();
    const loop = () => {
      requestAnimationFrame(loop);
      // Tests with several players in one machine pause the pages they aren't looking at.
      if (this.paused) { this.clock.getDelta(); return; }
      this.frameNo = (this.frameNo || 0) + 1;
      const t0 = performance.now();
      // Phones: a steady 30 (or 60) frames; less when saving battery and nobody touches the screen.
      let cap = this.mobile && this.quality.checked !== undefined ? frameCap() : 0;
      if (cap && prefs.saver && t0 - this.lastInput > 8000 && !this.isBusy()) cap = 20;
      if (cap) {
        if (t0 < this.nextFrame - 2) return;
        this.nextFrame = Math.max((this.nextFrame || t0) + 1000 / cap, t0); // even pacing on any screen (60, 90, 120 Hz)
      }
      // Animation never takes a long step; walking gets the real time (in sub-steps), so a slow
      // device shows fewer frames but you still cross the room at the same speed.
      const real = Math.min(0.25, this.clock.getDelta());
      this.update(Math.min(this.mobile ? 0.1 : 0.05, real), real);
      if (this.renderer.shadowMap.enabled && this.quality.shadowFrame()) this.renderer.shadowMap.needsUpdate = true;
      this.renderer.info.reset();
      this.renderFrame();
      this.stats.frame(t0 - last, this.renderer.info);
      if (this.ready) this.quality.sample(t0 - last); // frames while the shaders compile say nothing
      last = t0;
    };
    loop();
  }

  update(dt, real = dt) {
    const now = performance.now();
    const t = this.clock.elapsedTime;
    const steps = Math.max(1, Math.ceil(real / 0.05 - 1e-6));
    for (let i = 0; i < steps; i++) this.updateLocal(real / steps);
    this.updateRemotes(dt);
    this.updateAvatars(dt);
    this.room.update(dt, t);
    this.atmo.update(t);
    this.tycoon.update(now, dt, this.camera);
    this.poker.update(now, dt);
    this.club.update(now, dt);
    this.life.update(now, dt);
    this.raid.update(now, dt);
    this.fame.update(now);
    this.tvs.update(now);
    this.mood.update(now);
    this.sky.update(now, this.venue.visible.has('main') || this.venue.visible.has('vip'), this.lite);
    this.updateBartender(dt);
    this.updateCamera(dt, now);
    this.updateVenue(dt, t);
    this.updateDrinks(dt, now);
    this.okey.update(now, dt);
    this.updateDarts(dt, now);
    this.updateSmoking(dt, now);
    this.updateButts(dt, now);
    this.chalk.update(now);
    this.updateOkeyHands(now);
    this.updateFades(dt);
    this.fan.update(dt, this.mouseOverCanvas && !this.locked() ? this.mouse : null);
    this.updatePrompt();
    this.updateHover();
    this.updateLite(now);
    if (this.onFrame) this.onFrame(dt);
  }

  /**
   * Characters: level of detail by distance (full within 6 m, simpler to 15 m, simplest beyond;
   * one rebuild a frame at most, with a little slack so nobody flickers between two levels), and
   * animation at full rate nearby, every other frame past 8 m, not at all off screen.
   * Settings → character detail "low" moves everyone one level down.
   */
  updateAvatars(dt) {
    const cam = this.camera;
    if (!this.frustum) { this.frustum = new THREE.Frustum(); this.projScreen = new THREE.Matrix4(); this.avSphere = new THREE.Sphere(new THREE.Vector3(), 1.3); }
    this.projScreen.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreen);
    this.avFrame = (this.avFrame || 0) + 1;
    if (this.lite) {
      if (this.avFrame % 10 === 1 || !this.avEvery) this.avEvery = tuneAvatars(this.players, this.localId, cam);
      let i = 0;
      this.players.forEach((e, id) => {
        const av = e.avatar;
        i++;
        this.avSphere.center.copy(av.group.position).setY(av.group.position.y + 1);
        const seen = id === this.localId || av.action || this.frustum.intersectsSphere(this.avSphere);
        const every = seen ? this.avEvery.get(id) || 1 : 4;
        av.skipDt = (av.skipDt || 0) + dt;
        if (every > 1 && this.avFrame % every !== i % every) return;
        av.update(Math.min(0.15, av.skipDt));
        av.skipDt = 0;
      });
      return;
    }
    const lowDetail = this.gfx && this.gfx.characters === 'low';
    let rebuilt = false;
    this.players.forEach((e, id) => {
      const av = e.avatar;
      av.skipDt = (av.skipDt || 0) + dt;
      this.avSphere.center.copy(av.group.position).setY(av.group.position.y + 1);
      const d = Math.sqrt(this.avSphere.center.distanceToSquared(cam.position));
      const seen = this.frustum.intersectsSphere(this.avSphere);
      if (id !== this.localId && !rebuilt) {
        const cur = av.lod || 0;
        const near = lowDetail ? 3 : 6;
        const far = lowDetail ? 9 : 15;
        // Half a metre of slack each way, so standing on a boundary doesn't flip back and forth.
        let want = cur;
        if (cur === 0 && d > near + 0.5) want = d > far + 0.5 ? 2 : 1;
        else if (cur === 1 && d < near - 0.5) want = 0;
        else if (cur === 1 && d > far + 0.5) want = 2;
        else if (cur === 2 && d < far - 0.5) want = d < near - 0.5 ? 0 : 1;
        if (lowDetail) want = Math.max(1, want);
        if (want !== cur && av.setLod(want)) { rebuilt = true; this.renderer.shadowMap.needsUpdate = true; }
      }
      let run = true;
      if (id !== this.localId && !av.action) {
        if (!seen) run = false;                          // off screen: frozen
        else if (d > 8) run = (this.avFrame + e.avatar.group.id) % 2 === 0; // far: half rate
      }
      if (!run) { av.skipDt = Math.min(av.skipDt, 0.25); return; }
      av.update(Math.min(0.12, av.skipDt));
      av.skipDt = 0;
    });
  }

  /** In a chair, or (pool) on your feet: walking, or bent over the cue. */
  posture(av, table, s) {
    const stands = Boolean(this.tables[table].stands);
    av.seated = !stands;
    av.speed = stands ? s.speed : 0;
    av.cueing = stands && s.cueing ? 1 : 0;
    av.cuePull = stands ? s.pull || 0 : 0;
  }

  updateLocal(dt) {
    const me = this.me;
    const e = this.mine();
    if (!e) return;
    const av = e.avatar;
    const seat = this.mySeat();
    if (!seat && this.stance) {
      // At the oche: feet planted; any movement key steps away from the line.
      const k = this.keys;
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some((c) => k.has(c)) && this.aim.pull < 0) {
        this.stance = false;
        this.camera.fov = 70;
        this.camera.updateProjectionMatrix();
        this.handDart.visible = false;
      } else {
        me.x = STANCE.x; me.z = STANCE.z; me.y = 0; me.speed = 0;
        av.group.position.set(me.x, 0, me.z);
        av.group.rotation.y = STANCE.yaw;
        av.seated = false; av.speed = 0; av.grounded = true;
        av.lookYaw = THREE.MathUtils.clamp(wrap(me.yaw - STANCE.yaw), -1.2, 1.2);
        av.lookPitch = me.pitch;
      }
    }
    if (!seat && !this.stance) {
      const k = this.keys;
      let fwd = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
      let str = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
      let target = (fwd || str) ? (k.has('ShiftLeft') || k.has('ShiftRight') ? RUN : WALK) : 0;
      if (this.stick) {
        // Joystick: a little push walks slowly, pushing past the ring runs.
        fwd = -this.stick.y; str = this.stick.x;
        const push = Math.min(1, Math.hypot(fwd, str));
        target = push < 0.08 ? 0 : this.stick.run ? RUN : WALK * Math.max(0.35, push);
      }
      if (fwd || str) this.stopRoute();
      const step = this.route && this.followRoute(dt);
      if (step) { fwd = 0; str = 0; target = step; }
      me.speed += (target - me.speed) * Math.min(1, dt * 10);
      if (fwd || str) {
        const len = Math.hypot(fwd, str);
        const off = Math.sin(performance.now() / 900) * 0.28 * this.mood.sway(); // tipsy: not quite where you meant to go
        const sin = Math.sin(me.yaw + off), cos = Math.cos(me.yaw + off);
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
      // Not your throw: don't crowd the line.
      const g = this.dartsState && this.dartsState.game;
      if (g && g.state === 'playing' && g.turn !== this.localId && Math.abs(me.z - DARTS.PLACE.board.z) < DARTS.PLACE.laneHalf && me.x > DARTS.PLACE.ocheX - 0.7 && me.x < 14.6) {
        me.x += (DARTS.PLACE.ocheX - 0.75 - me.x) * Math.min(1, dt * 3);
      }
    } else if (seat) {
      const s = this.seatPose(seat.table, seat.seat);
      if (seat.table === 'okey' && !this.dragging && !this.locked() && !this.looking) {
        // Let go of the right mouse button: the view eases back to the seat view.
        const k = Math.min(1, dt * 5);
        me.yaw += wrap(s.yaw - me.yaw) * k;
        me.pitch += (OKEY_PITCH - me.pitch) * k;
      }
      me.x = s.x; me.z = s.z; me.y = 0; me.speed = 0;
      av.group.position.set(s.x, 0, s.z);
      av.group.rotation.y = s.yaw;
      this.posture(av, seat.table, s);
      av.grounded = true;
      av.lookYaw = THREE.MathUtils.clamp(wrap(me.yaw - s.yaw), -1.3, 1.3);
      av.lookPitch = me.pitch;
    }
    const overview = this.isOverview(performance.now());
    // First person: hide your own head (and everything while walking).
    // At the Okey seat view the camera sits over your rack, so your own body is left out entirely.
    av.group.visible = (overview && !(seat && this.tables[seat.table].stands)) || (Boolean(seat) && seat.table !== 'okey' && !this.tables[seat.table].stands);
    av.j.neck.visible = overview && (!seat || Boolean(this.tables[seat.table].stands));
    const okeyArms = !(seat && seat.table === 'okey');
    av.j.shL.visible = okeyArms;
    av.j.shR.visible = okeyArms;
    if (av.tag) av.tag.visible = overview;

    const now = performance.now();
    if (now - this.lastSend > (this.mobile ? 98 : 66)) { // phones: 10 a second
      const t = { x: +me.x.toFixed(3), y: +me.y.toFixed(3), z: +me.z.toFixed(3), ry: +me.yaw.toFixed(3), rx: +me.pitch.toFixed(3), m: +Math.min(2, me.speed / 3).toFixed(2) };
      const L = this.lastMove;
      const moved = !L || Math.abs(t.x - L.x) > 0.004 || Math.abs(t.z - L.z) > 0.004 || Math.abs(t.y - L.y) > 0.004
        || Math.abs(t.ry - L.ry) > 0.01 || Math.abs(t.rx - L.rx) > 0.01 || t.m !== L.m;
      // Nothing changed: stay quiet (a heartbeat every 2 s keeps late joiners in sync).
      if (moved || now - this.lastSend > 2000) {
        this.lastSend = now;
        this.lastMove = t;
        this.onLocalMove(t);
      }
    }
  }

  // ---------------- tap to walk ----------------
  /** Walk to (x, z) around the furniture, then call onArrive. Shows the way as dots on the floor. */
  walkTo(x, z, onArrive, { reach = 0.15 } = {}) {
    this.stopRoute();
    const points = findPath(this.me, { x, z }, (px, pz) => this.canStand(px, pz), VENUE);
    if (!points) return false;
    this.route = { points, onArrive, reach, goal: { x, z }, stuck: 0 };
    this.drawRoute(points);
    return true;
  }

  /** A way through the club for somebody else (the cat): [{ x, z }, …], or null. */
  pathBetween(x0, z0, x1, z1) { return findPath({ x: x0, z: z0 }, { x: x1, z: z1 }, (x, z) => this.canStand(x, z), VENUE); }

  stopRoute() {
    if (this.routeDots) this.routeDots.count = 0;
    this.route = null;
  }

  drawRoute(points) {
    if (!this.routeDots) {
      this.routeDots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.045, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffd35e', transparent: true, opacity: 0.8, depthWrite: false }), 80);
      this.routeDots.frustumCulled = false;
      this.routeDots.renderOrder = 3;
      this.scene.add(this.routeDots);
    }
    const m = new THREE.Matrix4();
    let n = 0;
    let a = this.me;
    let left = 0.35;
    points.forEach((b) => {
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      for (let d = left; d < len && n < 79; d += 0.3) { m.makeTranslation(a.x + ((b.x - a.x) * d) / len, 0.024, a.z + ((b.z - a.z) * d) / len); this.routeDots.setMatrixAt(n++, m); left = 0.3 - (len - d); }
      a = b;
    });
    m.makeScale(2.6, 1, 2.6).setPosition(a.x, 0.024, a.z);
    this.routeDots.setMatrixAt(n++, m);
    this.routeDots.count = n;
    this.routeDots.instanceMatrix.needsUpdate = true;
  }

  /** One frame along the route. Returns the walking speed (moveDir is set), or 0 when it's over. */
  followRoute(dt) {
    const R = this.route;
    const me = this.me;
    while (R.points.length && Math.hypot(R.points[0].x - me.x, R.points[0].z - me.z) < (R.points.length === 1 ? R.reach : 0.2)) R.points.shift();
    const moved = R.last ? Math.hypot(me.x - R.last.x, me.z - R.last.z) : 1;
    R.last = { x: me.x, z: me.z };
    R.stuck = moved < 0.2 * dt ? R.stuck + dt : 0;
    if (!R.points.length || R.stuck > 0.8) {
      const arrive = R.points.length ? null : R.onArrive;
      this.stopRoute();
      if (arrive) arrive();
      return 0;
    }
    const p = R.points[0];
    const dx = p.x - me.x, dz = p.z - me.z;
    const len = Math.hypot(dx, dz) || 1;
    this.moveDir = { x: dx / len, z: dz / len };
    // Look where you're going.
    me.yaw += wrap(Math.atan2(-dx, -dz) - me.yaw) * Math.min(1, dt * 4);
    me.pitch += (-0.08 - me.pitch) * Math.min(1, dt * 2);
    return WALK * 1.15;
  }

  /**
   * What is under this point of the screen that you can use? The nearest of: free chairs, the bar,
   * the cigarette machine, the darts line, other players.
   * → { type, dist, x, z, … } (dist: metres from you along the floor) or null
   */
  pick(clientX, clientY) {
    const ray = this.rayAt(clientX, clientY);
    const me = this.me;
    const out = [];
    const hit = (type, t, x, z, extra) => { if (t !== null) out.push({ type, t, x, z, dist: Math.hypot(x - me.x, z - me.z), ...extra }); };
    const at = new THREE.Vector3();
    const ball = (x, y, z, r) => { const p = ray.intersectSphere(new THREE.Sphere(new THREE.Vector3(x, y, z), r), at); return p ? p.distanceTo(ray.origin) : null; };
    const box = (a, b) => { const p = ray.intersectBox(new THREE.Box3(new THREE.Vector3(...a), new THREE.Vector3(...b)), at); return p ? p.distanceTo(ray.origin) : null; };
    this.players.forEach((e, id) => {
      if (id === this.localId || !e.connected) return;
      const p = e.avatar.group.position;
      const ts = (e.table ? [0.7, 1.15] : [0.5, 1.0, 1.55]).map((y) => ball(p.x, y, p.z, 0.3)).filter((t) => t !== null);
      hit('player', ts.length ? Math.min(...ts) : null, p.x, p.z, { id });
    });
    if (!this.mySeat()) {
      const taken = new Set([...this.players.values()].filter((p) => p.table).map((p) => `${p.table}:${p.seat}`));
      Object.entries(this.tables).forEach(([table, tb]) => tb.seats.forEach((s, seat) => {
        if (!taken.has(`${table}:${seat}`)) hit('seat', ball(s.x, 0.6, s.z, 0.42), s.x, s.z, { table, seat });
      }));
      const inside = (z, x, y) => [THREE.MathUtils.clamp(x, z.minX + 0.3, z.maxX - 0.3), THREE.MathUtils.clamp(y, z.minZ + 0.3, z.maxZ - 0.3)];
      const bz = this.bar.zone;
      hit('bar', box([bz.minX, 0, bz.minZ - 2.4], [bz.maxX, 2.6, bz.minZ + 0.1]), ...inside(bz, me.x, me.z));
      const mz = this.machine.zone;
      hit('machine', box([mz.minX, 0, mz.minZ - 0.1], [mz.maxX, 2.1, mz.minZ + 0.9]), (mz.minX + mz.maxX) / 2, mz.maxZ - 0.5);
      const P = DARTS.PLACE;
      const board = box([P.board.x - 0.3, P.board.y - 0.8, P.board.z - 0.8], [P.board.x + 0.3, P.board.y + 0.8, P.board.z + 0.8]);
      const line = box([P.ocheX - 0.35, 0, P.board.z - P.laneHalf], [P.ocheX + 0.35, 0.06, P.board.z + P.laneHalf]);
      hit('darts', board ?? line, WAIT_SPOT.x, WAIT_SPOT.z);
    }
    return out.sort((a, b) => a.t - b.t)[0] || null;
  }

  rayAt(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), this.camera);
    return this.raycaster.ray;
  }

  /** The Mitro Tycoon space under this point of the screen, or -1. */
  spaceAt(clientX, clientY) { this.rayAt(clientX, clientY); return this.tycoon.hoverSpace(this.raycaster); }

  /** Where a point in the room is on the screen: { x, y } in CSS pixels, or null (behind you). */
  onScreen(v) {
    const p = v.clone().project(this.camera);
    if (p.z > 1) return null;
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  }

  look(dx, dy) {
    this.me.yaw -= dx;
    this.me.pitch = THREE.MathUtils.clamp(this.me.pitch - dy, -1.45, 1.45);
  }
  zoom(k) {
    this.camera.fov = THREE.MathUtils.clamp(this.camera.fov / k, 24, 80);
    this.camera.updateProjectionMatrix();
  }
  jump() { if (this.me.grounded && !this.mySeat() && !this.stance) { this.me.vy = 4.6; this.me.grounded = false; } }

  /** Can a player stand here without touching a wall or furniture? */
  canStand(x, z) { return this.overlap(x, z) === 0; }

  /** How deep a player at (x, z) is stuck in walls and furniture (0 = free). */
  overlap(x, z) {
    let d = outside(x, z, RADIUS);
    this.colliders.forEach((c) => {
      const pen = Math.min(x - (c.minX - RADIUS), c.maxX + RADIUS - x, z - (c.minZ - RADIUS), c.maxZ + RADIUS - z);
      if (pen > 0) d += pen;
    });
    return d;
  }

  /** Where you appear when you walk in: open floor inside the front door, never in furniture. */
  spawnPoint() {
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2;
      const p = { x: SPAWN.x + Math.cos(a) * SPAWN.rx, z: SPAWN.z + Math.sin(a) * SPAWN.rz };
      if (this.canStand(p.x, p.z)) return p;
    }
    // Crowded or the furniture moved: search outward from there for any free spot.
    for (let r = 0; r < 10; r += 0.25) {
      for (let k = 0; k < 16; k++) {
        const p = { x: SPAWN.x + Math.cos((k / 16) * Math.PI * 2) * r, z: SPAWN.z + Math.sin((k / 16) * Math.PI * 2) * r };
        if (this.canStand(p.x, p.z)) return p;
      }
    }
    return { x: SPAWN.x, z: SPAWN.z };
  }

  moveWithCollision(dx, dz) {
    const me = this.me;
    // A step is fine if it lands on free floor, or (if you are already caught in something) gets you less stuck,
    // so a bad spawn or standing up into a chair never freezes you in place.
    const ok = (nx, nz) => this.canStand(nx, nz) || this.overlap(nx, nz) < this.overlap(me.x, me.z);
    if (ok(me.x + dx, me.z)) me.x += dx;
    if (ok(me.x, me.z + dz)) me.z += dz;
  }

  /** Out of the chair for a moment (to the milk, with a burning mouth). False once they are back. */
  runErrand(e, g, av, dt) {
    const E = e.errand;
    const now = performance.now();
    if (now > E.until) { e.errand = null; return false; }
    const p = E.at(now);
    const dx = p.x - g.position.x, dz = p.z - g.position.z;
    if (Math.hypot(dx, dz) > 0.003) g.rotation.y += wrap(Math.atan2(-dx, -dz) - g.rotation.y) * Math.min(1, dt * 14);
    g.position.set(p.x, 0, p.z);
    av.seated = false; av.grounded = true; av.speed = p.speed;
    if (!E.there && now > E.arrives) { E.there = true; E.arrived(); }
    return true;
  }

  updateRemotes(dt) {
    const a = 1 - Math.exp(-dt * 12);
    this.players.forEach((e, id) => {
      if (id === this.localId) return;
      const g = e.avatar.group;
      const av = e.avatar;
      if (e.table) {
        const s = this.seatPose(e.table, e.seat);
        if (e.errand && this.runErrand(e, g, av, dt)) return;
        g.position.set(s.x, 0, s.z);
        g.rotation.y = s.yaw;
        this.posture(av, e.table, s);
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
    if (this.free) return true; // you are in your own pictures
    const seat = this.mySeat();
    return Boolean(seat && (this.tableView || now < this.autoViewUntil));
  }

  updateCamera(dt, now) {
    const me = this.me;
    const cam = this.camera;
    const seat = this.mySeat();
    let pos;
    let quat;
    let special = null;
    let quick = false; // the cue follows the hand closely
    if (this.free) {
      const F = this.free;
      cam.position.copy(F.pos); cam.quaternion.setFromEuler(new THREE.Euler(F.pitch, F.yaw, F.roll, 'YXZ'));
      if (cam.fov !== F.fov) { cam.fov = F.fov; cam.updateProjectionMatrix(); }
      return;
    }
    if (this.isOverview(now)) {
      const s = this.seatPose(seat.table, seat.seat);
      ({ pos, quat } = seat.table === 'tycoon' ? this.tycoon.boardCamera(s.yaw) : this.tables[seat.table].tableCamera(seat.table === 'pool' ? this.tables.pool.seats[seat.seat].yaw : s.yaw, this.camera));
    } else if (seat && seat.table === 'pool' && (special = this.club.tables.pool.shotCamera(me, this.poolFollow))) {
      ({ pos, quat } = special);
      quick = true;
      if (!this.club.tables.pool.myShot()) { // look around from here once it lets go of you
        const e3 = new THREE.Euler().setFromQuaternion(quat, 'YXZ');
        me.yaw = e3.y; me.pitch = e3.x;
      }
    } else {
      const e = this.mine();
      if (seat && seat.table === 'okey') {
        // Above and a little behind your seat: the whole rack at the bottom of the screen, the
        // pile, the indicator and both neighbours' discards above it.
        const s = this.seatPose('okey', seat.seat);
        pos = new THREE.Vector3(s.x + Math.sin(s.yaw) * OKEY_EYE.back, OKEY_EYE.up, s.z + Math.cos(s.yaw) * OKEY_EYE.back);
      } else if (seat && e) {
        pos = e.avatar.headWorld(new THREE.Vector3()).add(new THREE.Vector3(-Math.sin(me.yaw), 0.02, -Math.cos(me.yaw)).multiplyScalar(0.12));
      } else {
        const bob = Math.sin(performance.now() * 0.011) * 0.025 * Math.min(1, me.speed / 3);
        pos = new THREE.Vector3(me.x, STAND_EYE * (e ? e.avatar.cfg.height : 1) + me.y + bob, me.z);
      }
      quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(me.pitch, me.yaw, 0, 'YXZ'));
      const tipsy = this.mood.sway();
      if (tipsy) {
        const s = now / 1000, hic = Math.max(0, 1 - (now - (this.mood.hic || -1e9)) / 350);
        quat.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler((Math.sin(s * 0.9) * 0.018 + hic * 0.05) * tipsy, Math.sin(s * 0.63) * 0.03 * tipsy, Math.sin(s * 1.1) * 0.05 * tipsy, 'YXZ')));
      }
      if (this.stance && !seat) {
        // Your hand isn't perfectly still: the view (and so the aim) sways a little.
        const sw = this.swayAt(now);
        const dist = DARTS.PLACE.board.x - pos.x;
        quat.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(sw.y / dist, -sw.x / dist, 0, 'YXZ')));
      }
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
    const k = snap ? 1 : 1 - Math.exp(-dt * (this.isOverview(now) || this.wasOverview ? 4.5 : quick ? 20 : 14));
    cam.position.lerp(pos, k);
    cam.quaternion.slerp(quat, k);
    // Keep easing back after an overview ends.
    if (this.isOverview(now)) this.wasOverview = true;
    else if (this.wasOverview && cam.position.distanceTo(pos) < 0.02) this.wasOverview = false;
  }

  updatePrompt() {
    if (this.mySeat() || !this.mine() || this.free) { this.nearFame = false; this.nearSeat = null; this.nearBar = false; this.nearCat = false; this.nearWheel = false; this.nearLocker = false; this.nearOche = false; this.nearMachine = false; this.setPrompt(null); return; }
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
    const C = this.compactPrompts;
    if (best) { this.setPrompt(C ? `<kbd>E</kbd> – ${best.table === 'pool' ? 'Play' : 'Sit'} <span class="ph">${TABLE_NAMES[best.table]}</span>` : best.table === 'pool' ? 'Press <kbd>E</kbd> to take a cue' : `Press <kbd>E</kbd> to sit at the ${TABLE_NAMES[best.table]} table`); return; }
    this.nearMachine = false;
    this.nearCat = !this.stance && !this.nearBar && this.life.nearCat();
    this.nearWheel = !this.stance && !this.nearCat && !this.nearBar && this.life.nearWheel();
    this.nearLocker = !this.nearCat && this.raid.nearLocker();
    this.nearFame = !this.nearCat && !this.nearLocker && this.fame.near();
    if (this.nearFame) { this.nearOche = false; this.setPrompt(C ? '<kbd>E</kbd> – Wall of Fame' : '🖼️ Press <kbd>E</kbd> to look at the Wall of Fame'); return; }
    if (this.nearLocker) { this.nearOche = false; this.setPrompt(C ? '<kbd>E</kbd> – Evidence locker' : '🔒 Press <kbd>E</kbd>: the evidence locker (pay a friend’s bail)'); return; }
    if (this.nearCat) { this.nearOche = false; this.setPrompt(C ? '<kbd>E</kbd> – Pet the cat' : '🐈 Press <kbd>E</kbd> to pet the cat'); return; }
    if (this.nearWheel) { this.nearOche = false; this.setPrompt(C ? '<kbd>E</kbd> – Spin the wheel' : '🎡 Press <kbd>E</kbd> to spin the wheel: free, once a day'); return; }
    this.nearOche = !this.stance && nearOche(me.x, me.z, 2.2);
    if (this.stance) {
      if (C) this.setPrompt(this.myDartsTurn() ? '<kbd>LMB</kbd> hold – Throw · <kbd>RMB</kbd> – Steady' : '<span class="ph">Waiting…</span> <kbd>WASD</kbd> – Step back');
      else this.setPrompt(this.myDartsTurn() ? '🎯 Hold <kbd>left mouse</kbd> to wind up, release to throw · hold <kbd>right mouse</kbd> to steady · <kbd>WASD</kbd> steps back' : '🎯 Waiting… <kbd>WASD</kbd> steps back from the line');
      return;
    }
    if (this.nearOche) {
      const g = this.dartsState && this.dartsState.game;
      if (C) this.setPrompt(g && g.state === 'playing' && g.turn === this.localId ? '<kbd>E</kbd> – Throw <span class="ph">your turn</span>' : '<kbd>E</kbd> – Darts');
      else this.setPrompt(g && g.state === 'playing' && g.turn === this.localId ? '🎯 Your throw! Press <kbd>E</kbd> to step up to the line' : '🎯 Press <kbd>E</kbd> to play darts');
      return;
    }
    this.nearMachine = this.inZone(this.machine.zone, me.x, me.z);
    if (this.nearMachine) { this.setPrompt(C ? '<kbd>E</kbd> – Cigarettes' : '🚬 Press <kbd>E</kbd> to buy cigarettes'); return; }
    if (this.nearBar) {
      const d = this.mine() && this.mine().drink;
      if (C) this.setPrompt(d ? '<kbd>G</kbd> – Sip · <kbd>X</kbd> – Put down' : '<kbd>E</kbd> – Drink');
      else this.setPrompt(d ? `🍹 <kbd>G</kbd> sip your ${DRINKS[d.type].name.toLowerCase()} · <kbd>X</kbd> put it down on the bar` : '🍸 Press <kbd>E</kbd> for a drink');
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
    if (this.touchMode && this.touchMode()) return; // fingers: touch.js shows the card on a long press
    const seat = this.mySeat();
    if (!seat || seat.table !== 'tycoon' || this.locked() || this.dragging || !this.mouseOverCanvas || this.fan.open) {
      this.tycoon.highlight.visible = false;
      this.onHover(-1);
      return;
    }
    this.raycaster.setFromCamera(this.mouse, this.camera);
    const i = this.tycoon.hoverSpace(this.raycaster);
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
