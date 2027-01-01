import { prefs, isMobile, haptic } from './device.js';

/**
 * Fingers on the 3D view.
 *
 *   walking   left side: a joystick appears under the thumb (push past the ring to run);
 *             right side: drag to look around; a tap uses what's under it (a chair, the bar…)
 *   seated    drag to look, pinch to zoom, double-tap for the overhead view, tap and hold a
 *             Mitro Tycoon space for its card
 *   darts     drag to aim; pull down and flick up to throw (or hold to fill the meter: "Easy aim")
 */
const TAP_MS = 280;
const TAP_PX = 12;
const HOLD_MS = 380;
const DOUBLE_MS = 320;
const RING = 46;         // px: full walking speed
const RUN_AT = 68;       // px: running
const LOOK = 0.0062;     // radians per px at sensitivity 1
const FLICK_MIN = 0.45;  // px/ms upward to count as a throw
/** Flick speed (px/ms) → power 0..1. A relaxed flick (about 1.5) is the ideal power. */
export const flickPower = (v) => Math.max(0.2, Math.min(1, 0.62 + (v - 1.5) * 0.2));

export class TouchControls {
  /**
   * on: { use(hit), far(hit), hold(space, x, y), holdEnd(), doubleTap(), seatedTap(x, y) -> bool, topSwipe(), anyTouch() }
   */
  constructor(world, on) {
    this.world = world;
    this.on = on;
    this.fingers = new Map();
    this.joy = null;
    this.lastTap = { t: 0, x: 0, y: 0 };
    this.el = document.querySelector('#joystick');
    this.knob = this.el.querySelector('i');
    const c = this.canvas = world.canvas;
    world.touchMode = () => isMobile();
    c.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.move(e), { passive: true });
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', (e) => this.up(e, true));
    // No page zoom, pull-to-refresh or text selection in the game view.
    c.addEventListener('touchstart', (e) => { if (isMobile()) e.preventDefault(); }, { passive: false });
    ['gesturestart', 'dblclick'].forEach((n) => document.addEventListener(n, (e) => { if (isMobile() && document.documentElement.classList.contains('in-room')) e.preventDefault(); }, { passive: false }));
    window.addEventListener('blur', () => this.reset());
  }

  reset() {
    this.fingers.clear();
    this.world.looking = false;
    this.endJoy();
    this.endHold();
    if (this.world.aim.pull >= 0) this.world.aim.pull = -1;
    this.world.aim.drawn = 0;
  }

  down(e) {
    if (!isMobile() || this.world.inputBlocked) return;
    this.world.lastInput = performance.now();
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    this.on.anyTouch();
    const now = e.timeStamp || performance.now(); // the finger's own clock: a tap stays a tap when a frame is late
    const f = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t0: now, moved: false, trail: [], kind: 'look' };
    const w = this.world;
    const seated = Boolean(w.mySeat());
    if (this.on.busy && this.on.busy()) f.kind = 'none'; // one hand on the pool cue: another finger on the view does nothing
    else if (e.clientY < 22) f.kind = 'top';
    else if (seated) {
      if ([...this.fingers.values()].some((o) => o.kind === 'look' || o.kind === 'pinch')) this.startPinch(f);
      else if (w.mySeat().table === 'tycoon') f.hold = setTimeout(() => this.startHold(f), HOLD_MS);
    } else if (w.stance) {
      f.kind = 'dart';
      f.yaw = w.me.yaw; f.pitch = w.me.pitch;
      if (prefs.easyAim) f.hold = setTimeout(() => { if (!f.steady && !f.gone) { f.meter = true; w.windUp(); haptic('tap'); } }, 260);
    } else {
      const left = e.clientX < window.innerWidth * 0.42;
      if ((prefs.lefty ? e.clientX > window.innerWidth * 0.58 : left) && !this.joy) { f.kind = 'joy'; this.joy = f; }
    }
    this.fingers.set(e.pointerId, f);
    w.looking = true; // the Okey view only eases back once you let go
  }

  move(e) {
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    const now = performance.now();
    this.world.lastInput = now;
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    f.x = e.clientX; f.y = e.clientY;
    if (!f.moved && Math.hypot(f.x - f.x0, f.y - f.y0) > TAP_PX) { f.moved = true; if (!f.holding && !f.meter) { clearTimeout(f.hold); f.steady = true; } }
    if (f.kind === 'joy') { this.moveJoy(f); return; }
    if (f.kind === 'pinch') { this.movePinch(); return; }
    if (f.kind === 'dart') { this.moveDart(f, dx, dy, e.timeStamp || now); return; } // the finger's own clock: right even when a frame is late
    if (f.kind !== 'look') return;
    if (f.holding) { this.on.hold(this.world.spaceAt(f.x, f.y), f.x, f.y); return; }
    if (f.moved && this.on.drag && this.on.drag(f.x, f.y, dx, dy, f)) return;
    const k = LOOK * prefs.look * (this.world.camera.fov / 70);
    if (f.moved) this.world.look(dx * k, dy * k);
  }

  up(e, cancelled = false) {
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    this.fingers.delete(e.pointerId);
    this.world.looking = this.fingers.size > 0;
    f.gone = true;
    clearTimeout(f.hold);
    if (f.kind === 'none') return;
    if (this.on.dragEnd) this.on.dragEnd(f, cancelled);
    const now = e.timeStamp || performance.now();
    if (f.kind === 'joy') this.endJoy();
    if (f.kind === 'pinch') { this.fingers.forEach((o) => { if (o.kind === 'pinch') { o.kind = 'look'; o.moved = true; } }); return; }
    if (f.kind === 'top') { if (f.y - f.y0 > 50 && !cancelled) this.on.topSwipe(); return; }
    if (f.kind === 'dart') { this.throwDart(f, now, cancelled); return; }
    if (f.holding) { this.endHold(); return; }
    if (cancelled || f.moved || now - f.t0 > TAP_MS) return;
    this.tap(f.x, f.y, now);
  }

  // ---------------- taps ----------------
  tap(x, y, now) {
    const w = this.world;
    const L = this.lastTap;
    const twice = now - L.t < DOUBLE_MS && Math.hypot(x - L.x, y - L.y) < 40;
    this.lastTap = twice ? { t: 0, x: 0, y: 0 } : { t: now, x, y };
    if (w.mySeat()) {
      if (twice) { this.on.doubleTap(); return; }
      if (this.on.seatedTap(x, y)) return;
      const hit = w.pick(x, y);
      if (hit && hit.type === 'player') this.on.use(hit);
      return;
    }
    const hit = w.pick(x, y);
    if (hit) this.on.use(hit);
  }

  startHold(f) {
    if (f.gone || f.moved || f.kind !== 'look') return;
    const space = this.world.spaceAt(f.x, f.y);
    if (space < 0) return;
    f.holding = true;
    this.holding = true;
    haptic('tap');
    this.on.hold(space, f.x, f.y);
  }
  endHold() { if (this.holding) { this.holding = false; this.world.tycoon.highlight.visible = false; this.on.holdEnd(); } }

  // ---------------- joystick ----------------
  moveJoy(f) {
    if (!f.moved) return;
    let dx = f.x - f.x0, dy = f.y - f.y0;
    const d = Math.hypot(dx, dy) || 1;
    const run = d > RUN_AT;
    const k = Math.min(1, d / RING) / d;
    this.world.stick = { x: dx * k, y: dy * k, run };
    const r = Math.min(d, RUN_AT) / d;
    dx *= r; dy *= r;
    this.el.style.left = `${f.x0}px`;
    this.el.style.top = `${f.y0}px`;
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    this.el.classList.add('on');
    this.el.classList.toggle('run', run);
  }
  endJoy() { this.joy = null; this.world.stick = null; this.el.classList.remove('on', 'run'); }

  // ---------------- pinch ----------------
  startPinch(f) {
    f.kind = 'pinch';
    this.fingers.forEach((o) => { clearTimeout(o.hold); if (o.kind === 'look') { o.kind = 'pinch'; o.moved = true; } });
    this.pinch = 0;
  }
  movePinch() {
    const [a, b] = [...this.fingers.values()].filter((o) => o.kind === 'pinch');
    if (!a || !b) return;
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (this.pinch) this.world.zoom(d / this.pinch);
    this.pinch = d;
  }

  // ---------------- darts ----------------
  /**
   * The thumb moves the aim. A quick pull down draws the dart back: the aim jumps back to where
   * it was before the pull, so throwing never spoils it. The flick up lets it go.
   */
  moveDart(f, dx, dy, now) {
    const w = this.world;
    f.trail.push({ t: now, x: f.x, y: f.y, yaw: w.me.yaw, pitch: w.me.pitch });
    while (f.trail.length > 2 && now - f.trail[0].t > 700) f.trail.shift();
    if (f.meter) return; // easy aim: the meter is running, hold still
    if (!f.pull && !prefs.easyAim) {
      const from = f.trail.find((p) => now - p.t < 150) || f.trail[0];
      if (f.y - from.y > 26 && f.y - from.y > Math.abs(f.x - from.x) * 1.4) {
        f.pull = { y: from.y, yaw: from.yaw, pitch: from.pitch };
        w.me.yaw = from.yaw; w.me.pitch = from.pitch;
      }
    }
    if (f.pull) {
      w.aim.drawn = Math.max(0.05, Math.min(1, (f.y - f.pull.y) / 110));
      return;
    }
    const k = LOOK * 0.36 * prefs.look;
    if (f.moved) w.look(dx * k, dy * k);
  }

  throwDart(f, now, cancelled) {
    const w = this.world;
    w.aim.drawn = 0;
    if (f.meter) { if (cancelled) w.aim.pull = -1; else if (w.aim.pull >= 0) { w.release(); haptic('tap'); } return; }
    if (cancelled || prefs.easyAim) return;
    // Speed of the last stretch of the finger's way (upward = positive).
    const recent = f.trail.filter((p) => now - p.t < 90);
    if (recent.length < 2) return;
    const a = recent[0], b = recent[recent.length - 1];
    const v = (a.y - b.y) / Math.max(8, b.t - a.t);
    if (v < FLICK_MIN || a.y - b.y < 14) return; // let go without a flick: keep aiming
    const back = f.pull || (() => {
      // A flick without a clear pull first: aim from before the finger shot up.
      const low = f.trail.reduce((m, p) => (p.y > m.y ? p : m), f.trail[0]);
      return low;
    })();
    w.me.yaw = back.yaw; w.me.pitch = back.pitch;
    const power = flickPower(v);
    this.lastFlick = { power, at: performance.now() };
    w.camera.rotation.set(w.me.pitch, w.me.yaw, 0);
    w.release(power);
    haptic('tap');
  }
}
