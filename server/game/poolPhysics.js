'use strict';

/**
 * Pool physics for a 9-foot table. Shared: the server decides every shot with this file, and the
 * shooter's browser runs the same one (as /shared/poolPhysics.js) to see the balls move at once.
 * No requires. Metres, seconds; x along the table (the rack is at +x), z across, y up from a ball
 * lying on the cloth. Spin is a vector: (wx, wy, wz) in radians a second.
 *
 * 480 steps a second. Inside a step the balls fly straight to the next touch, whatever it is, so
 * nothing ever passes through anything, however hard it was hit.
 */

const R = 0.028575;
const HX = 1.27;   // half the playing surface, nose to nose
const HZ = 0.635;
const DT = 1 / 480;
const G = 9.81;
const MU_SLIDE = 0.2;
const MU_ROLL = 0.0105;
const SPIN_DECAY = 11;      // rad/s² a ball turning on the spot loses
const E_BALL = 0.955;
const MAX_SPEED = 11.5;     // a hard break
const MAX_TIP = 0.55;       // how far from the middle the cue may hit, in ball radii
const HEAD = -HX / 2;       // the head string
const FOOT = HX / 2;        // the foot spot
const NOSE = 0.0365;        // height of the cushion's edge over the cloth
const MAX_TIME = 30;

// ---------------- the table ----------------
const CORNER_CUT = 0.0905;  // how much of each rail a corner pocket takes: a mouth of 128 mm
const SIDE_HALF = 0.0605;   // half the mouth of a side pocket: 121 mm, the corners are wider
const C38 = 0.788010754, S38 = 0.615661475; // the corner jaws turn 38° away from the rail
const C76 = 0.241921896, S76 = 0.970295726; // the side jaws 76°

/** Where a ball falls: middle of the hole and its radius. Numbered clockwise from the head's left. */
const POCKETS = [
  { x: -HX - 0.0185, z: -HZ - 0.0185, r: 0.0575, corner: true },
  { x: 0, z: -HZ - 0.05, r: 0.0475, corner: false },
  { x: HX + 0.0185, z: -HZ - 0.0185, r: 0.0575, corner: true },
  { x: HX + 0.0185, z: HZ + 0.0185, r: 0.0575, corner: true },
  { x: 0, z: HZ + 0.05, r: 0.0475, corner: false },
  { x: -HX - 0.0185, z: HZ + 0.0185, r: 0.0575, corner: true },
];

/** Every edge a ball can touch: a line, and the way that leads back to the table. */
const WALLS = [];
/** Their ends: the noses of the jaws. */
const TIPS = [];
(function build() {
  const wall = (ax, az, bx, bz, nx, nz, jaw) => {
    const dx = bx - ax, dz = bz - az;
    const len = Math.sqrt(dx * dx + dz * dz);
    WALLS.push({ ax, az, bx, bz, tx: dx / len, tz: dz / len, len, nx, nz, jaw });
  };
  const J = 0.07;
  [-1, 1].forEach((s) => {
    // Long rails (z = ±HZ), each in two halves with a side pocket between them.
    [-1, 1].forEach((h) => {
      const z = s * HZ;
      const xs = h * SIDE_HALF, xc = h * (HX - CORNER_CUT);
      wall(xs, z, xc, z, 0, -s, false);
      wall(xs, z, xs - h * J * C76, z + s * J * S76, -h * S76, -s * C76, true);
      wall(xc, z, xc + h * J * C38, z + s * J * S38, h * S38, -s * C38, true);
      TIPS.push({ x: xs, z }, { x: xc, z });
    });
    // Short rails.
    const x = s * HX;
    const zc = HZ - CORNER_CUT;
    wall(x, -zc, x, zc, -s, 0, false);
    [-1, 1].forEach((h) => {
      wall(x, h * zc, x + s * J * S38, h * zc + h * J * C38, -s * C38, h * S38, true);
      TIPS.push({ x, z: h * zc });
    });
  });
}());

const ball = (n, x, z) => ({ n, x, y: 0, z, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, in: -1, off: false, rest: true });

// ---------------- the cue ----------------
/**
 * What the tip gives the cue ball. shot: { ax, az } the direction (any length), power 0..1,
 * side / top: where the tip hits (−1..1, right and up), lift: how steep the cue is, 0..1 (to 60°).
 * swerve: a cue is never quite level, so strong side spin bends the path a little.
 */
function strike(b, shot, { swerve = true } = {}) {
  const len = Math.sqrt(shot.ax * shot.ax + shot.az * shot.az) || 1;
  const dx = shot.ax / len, dz = shot.az / len;
  const V = 0.25 + (MAX_SPEED - 0.25) * shot.power * shot.power * (0.55 + 0.45 * shot.power);
  let a = shot.side * MAX_TIP, t = shot.top * MAX_TIP;
  const off = Math.sqrt(a * a + t * t);
  if (off > MAX_TIP) { a *= MAX_TIP / off; t *= MAX_TIP / off; }
  // sin and cos of the cue's slope, without Math.sin: the same number in every browser.
  const lift = Math.max(0, Math.min(1, shot.lift || 0));
  const h = lift * 0.57735; // tan of half of 60° at most
  let s = (2 * h) / (1 + h * h), c = (1 - h * h) / (1 + h * h);
  b.vx = V * c * dx; b.vz = V * c * dz;
  b.vy = s > 0.2 ? V * s * 0.42 : 0; // off the slate: a steep hard shot jumps
  b.y = 0;
  if (s < 0.06) { s = swerve ? 0.06 : 0; c = Math.sqrt(1 - s * s); }
  const k = (2.5 * V) / R;
  // w = k (a·up' − t·right), with up' square to the cue.
  b.wx = k * (a * dx * s + t * dz);
  b.wy = k * a * c;
  b.wz = k * (a * dz * s - t * dx);
  b.rest = false;
}

// ---------------- one step ----------------
/** Cloth: sliding turns into rolling, rolling dies out. */
function cloth(b, dt) {
  if (b.y > 0 || b.vy > 0) { b.vy -= G * dt; return; }
  const ux = b.vx + R * b.wz, uz = b.vz - R * b.wx;
  const u = Math.sqrt(ux * ux + uz * uz);
  const dv = MU_SLIDE * G * dt;
  if (u > 3.5 * dv) {
    const ex = ux / u, ez = uz / u;
    b.vx -= dv * ex; b.vz -= dv * ez;
    const dw = (2.5 * dv) / R;
    b.wx += dw * ez; b.wz -= dw * ex;
  } else {
    b.vx -= (2 / 7) * ux; b.vz -= (2 / 7) * uz;
    const v = Math.sqrt(b.vx * b.vx + b.vz * b.vz);
    const loss = MU_ROLL * G * dt;
    const k = v > loss ? 1 - loss / v : 0;
    b.vx *= k; b.vz *= k;
    b.wx = b.vz / R; b.wz = -b.vx / R;
  }
  const d = SPIN_DECAY * dt;
  b.wy = b.wy > d ? b.wy - d : b.wy < -d ? b.wy + d : 0;
  if (b.vx === 0 && b.vz === 0 && b.wy === 0) b.rest = true;
}

/** Two balls touch: a little energy is lost, and their surfaces rub (throw, and a bit of passed-on spin). */
function hitBalls(a, b) {
  let nx = b.x - a.x, ny = b.y - a.y, nz = b.z - a.z;
  const d = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
  nx /= d; ny /= d; nz /= d;
  const rvx = a.vx - b.vx, rvy = a.vy - b.vy, rvz = a.vz - b.vz;
  const vn = rvx * nx + rvy * ny + rvz * nz;
  if (vn <= 0) return 0;
  const J = ((1 + E_BALL) / 2) * vn;
  // How the surfaces slide over each other where they touch: v_rel + (wa + wb) × n·R
  const sx = (a.wx + b.wx) * R, sy = (a.wy + b.wy) * R, sz = (a.wz + b.wz) * R;
  let tx = rvx - vn * nx + (sy * nz - sz * ny);
  let ty = rvy - vn * ny + (sz * nx - sx * nz);
  let tz = rvz - vn * nz + (sx * ny - sy * nx);
  const t = Math.sqrt(tx * tx + ty * ty + tz * tz);
  let F = 0;
  if (t > 1e-9) { tx /= t; ty /= t; tz /= t; F = Math.min((0.02 + 0.07 / (1 + 1.6 * t)) * J, t / 7); }
  const air = a.y > 0.002 || b.y > 0.002;
  a.vx -= J * nx + F * tx; a.vz -= J * nz + F * tz;
  b.vx += J * nx + F * tx; b.vz += J * nz + F * tz;
  if (air) { a.vy -= J * ny + F * ty; b.vy += J * ny + F * ty; if (a.y <= 0 && a.vy < 0) a.vy = 0; if (b.y <= 0 && b.vy < 0) b.vy = 0; }
  // Both feel the same torque: r × F is the same for the two contact points.
  const k = (2.5 * F) / R;
  const qx = ny * tz - nz * ty, qy = nz * tx - nx * tz, qz = nx * ty - ny * tx;
  a.wx -= k * qx; a.wy -= k * qy; a.wz -= k * qz;
  b.wx -= k * qx; b.wy -= k * qy; b.wz -= k * qz;
  a.rest = false; b.rest = false;
  return vn;
}

/** A ball meets a cushion; (nx, nz) leads back to the table. */
function hitCushion(b, nx, nz) {
  const vn = -(b.vx * nx + b.vz * nz);
  if (vn <= 0) return 0;
  const e = Math.max(0.62, 0.88 - 0.032 * vn);
  const J = (1 + e) * vn;
  const tx = -nz, tz = nx;
  // Along the rail: the ball's own speed there plus its side spin. This is what English does.
  const slip = b.vx * tx + b.vz * tz - R * b.wy;
  const most = 0.17 * J;
  let F = (2 / 7) * slip;
  F = F > most ? most : F < -most ? -most : F;
  b.vx += J * nx - F * tx; b.vz += J * nz - F * tz;
  b.wy += (2.5 * F) / R;
  // Up and down: a rolling ball rubs against the nose and loses part of its roll.
  const along = b.wx * tx + b.wz * tz;
  const up = R * along;
  let U = (2 / 7) * up;
  const cap = 0.12 * J;
  U = U > cap ? cap : U < -cap ? -cap : U;
  const q = (2.5 * U) / R;
  b.wx -= q * tx; b.wz -= q * tz;
  return vn;
}

// ---------------- when is the next touch? ----------------
function timeToBall(a, b, left) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const vx = b.vx - a.vx, vy = b.vy - a.vy, vz = b.vz - a.vz;
  const B = dx * vx + dy * vy + dz * vz;
  if (B >= 0) return -1;
  const c = dx * dx + dy * dy + dz * dz - 4 * R * R;
  if (c <= 0) return 0;
  const A = vx * vx + vy * vy + vz * vz;
  const D = B * B - A * c;
  if (D < 0) return -1;
  const t = (-B - Math.sqrt(D)) / A;
  return t >= 0 && t <= left ? t : -1;
}
function timeToWall(b, w, left) {
  const vn = b.vx * w.nx + b.vz * w.nz;
  if (vn >= 0) return -1;
  const d = (b.x - w.ax) * w.nx + (b.z - w.az) * w.nz - R;
  if (d < -R) return -1; // already behind it
  const t = d <= 0 ? 0 : -d / vn;
  if (t > left) return -1;
  const s = (b.x + b.vx * t - w.ax) * w.tx + (b.z + b.vz * t - w.az) * w.tz;
  return s >= 0 && s <= w.len ? t : -1;
}
function timeToTip(b, p, left) {
  const dx = b.x - p.x, dz = b.z - p.z;
  const B = dx * b.vx + dz * b.vz;
  if (B >= 0) return -1;
  const c = dx * dx + dz * dz - R * R;
  if (c <= 0) return 0;
  const A = b.vx * b.vx + b.vz * b.vz;
  const D = B * B - A * c;
  if (D < 0) return -1;
  const t = (-B - Math.sqrt(D)) / A;
  return t >= 0 && t <= left ? t : -1;
}
function pocketAt(x, z) {
  for (let i = 0; i < 6; i++) { const p = POCKETS[i]; const dx = x - p.x, dz = z - p.z; if (dx * dx + dz * dz < p.r * p.r) return i; }
  return -1;
}

/** Keeps the balls of a shot and moves them; log(kind, strength, ball, other) tells what happened. */
class Sim {
  constructor(balls, log = () => {}) {
    this.balls = balls;
    this.log = log;
    this.t = 0;
  }
  get moving() { return this.balls.some((b) => !b.rest && b.in < 0 && !b.off); }

  step(dt = DT) {
    const live = this.balls.filter((b) => b.in < 0 && !b.off);
    for (const b of live) if (!b.rest) cloth(b, dt);
    let left = dt;
    // Each turn of this loop is one touch. A break has dozens in one step; the cap is only a safety net.
    for (let guard = 0; guard < 400 && left > 0; guard++) {
      let best = left, kind = 0, p = null, q = null;
      for (let i = 0; i < live.length; i++) {
        const a = live[i];
        if (a.in >= 0 || a.off) continue;
        if (!a.rest) {
          const near = Math.abs(a.x) > HX - 0.1 || Math.abs(a.z) > HZ - 0.1;
          if (near && a.y < NOSE) {
            for (const w of WALLS) { const t = timeToWall(a, w, best); if (t >= 0 && (t < best || !kind)) { best = t; kind = 2; p = a; q = w; } }
            for (const c of TIPS) { const t = timeToTip(a, c, best); if (t >= 0 && (t < best || !kind)) { best = t; kind = 3; p = a; q = c; } }
          }
        }
        for (let j = i + 1; j < live.length; j++) {
          const b = live[j];
          if ((a.rest && b.rest) || b.in >= 0 || b.off) continue;
          const dx = b.x - a.x, dz = b.z - a.z;
          if (dx * dx + dz * dz > 0.0121) continue; // 11 cm apart: nothing covers that in one step
          const t = timeToBall(a, b, best);
          if (t >= 0 && (t < best || !kind)) { best = t; kind = 1; p = a; q = b; }
        }
      }
      for (const b of live) if (!b.rest) { b.x += b.vx * best; b.z += b.vz * best; b.y += b.vy * best; }
      left -= best;
      this.at = this.t + dt - left;
      if (kind === 1) this.log('ball', hitBalls(p, q), p, q);
      else if (kind === 2) this.log('rail', hitCushion(p, q.nx, q.nz), p, q);
      else if (kind === 3) {
        const dx = p.x - q.x, dz = p.z - q.z;
        const d = Math.sqrt(dx * dx + dz * dz) || 1;
        this.log('rail', hitCushion(p, dx / d, dz / d), p, q);
      } else break;
    }
    this.t += dt;
    this.at = this.t;
    for (const b of live) {
      if (b.rest) continue;
      if (b.y <= 0 && b.vy < 0) { // back on the cloth
        const v = -b.vy;
        b.y = 0;
        b.vy = v > 0.25 ? v * 0.45 : 0;
        if (v > 0.25) this.log('land', v, b);
      }
      const out = Math.abs(b.x) > HX || Math.abs(b.z) > HZ;
      if (!out && Math.abs(b.x) < HX - 0.05 && Math.abs(b.z) < HZ - 0.02) continue;
      if (b.y < 0.03) {
        const k = pocketAt(b.x, b.z);
        if (k >= 0) { b.in = k; b.rest = true; this.log('pocket', Math.sqrt(b.vx * b.vx + b.vz * b.vz), b, k); continue; }
      }
      // Over the rail and away: on the floor.
      if (Math.abs(b.x) > HX + 0.09 || Math.abs(b.z) > HZ + 0.1 || (out && b.y <= 0 && !nearPocket(b))) { b.off = true; b.rest = true; this.log('off', 1, b); }
    }
  }
}
const nearPocket = (b) => POCKETS.some((p) => { const dx = b.x - p.x, dz = b.z - p.z; return dx * dx + dz * dz < 0.0169; });

// ---------------- a whole shot ----------------
const KEY_MS = 32;
/** One ball at one moment: t, x, y, z (1/10 mm), wx, wy, wz (1/40 rad/s). */
const FIELDS = 7;
const key = (t, b) => [Math.round(t * 1000), Math.round(b.x * 1e4), Math.round(b.y * 1e4), Math.round(b.z * 1e4), ...[b.wx, b.wy, b.wz].map((w) => Math.max(-32000, Math.min(32000, Math.round(w * 40))))];

/**
 * Play a shot to the end. balls: [{ n, x, z }] on the table, the cue ball is n = 0.
 * Returns { ms, balls (where they are now), first (the first ball the cue ball hit, or -1), down:
 * [{ n, pocket, t }], off: [n], rails: { n: times }, railAfter: did anything reach a cushion after
 * the first contact, sounds: [[ms, kind, strength, x, z]], tracks: { n: [numbers…] } }.
 */
function simulate(balls, shot, { swerve = true, record = true } = {}) {
  const list = balls.map((b) => ball(b.n, b.x, b.z));
  const cue = list.find((b) => b.n === 0);
  const out = { ms: 0, balls: [], first: -1, down: [], off: [], rails: {}, railAfter: false, sounds: [], tracks: {} };
  const tracks = new Map();
  const mark = (b, t) => {
    if (!record) return;
    let k = tracks.get(b);
    if (!k) { k = []; tracks.set(b, k); if (t > 0) k.push(key(Math.max(0, t - 0.001), { ...b, x: b.sx, y: 0, z: b.sz, wx: 0, wy: 0, wz: 0 })); }
    const row = key(t, b);
    if (k.length && k[k.length - 1][0] === row[0]) k[k.length - 1] = row; else k.push(row);
  };
  list.forEach((b) => { b.sx = b.x; b.sz = b.z; });
  const sim = new Sim(list, (kind, v, b, other) => {
    const t = sim.at;
    if (kind === 'ball') {
      if (v <= 0) return;
      if (out.first < 0 && (b === cue || other === cue)) out.first = b === cue ? other.n : b.n;
      mark(b, t); mark(other, t);
    } else if (kind === 'rail') {
      if (v <= 0) return;
      out.rails[b.n] = (out.rails[b.n] || 0) + 1;
      if (out.first >= 0) out.railAfter = true;
      // The lag: which rails the ball touched, by side.
      if (b === cue) (out.cueRails = out.cueRails || []).push(Math.abs(b.x) > HX - R * 1.6 ? (b.x > 0 ? 'foot' : 'head') : 'side');
      mark(b, t);
    } else if (kind === 'pocket') { out.down.push({ n: b.n, pocket: other, t: Math.round(t * 1000) }); mark(b, t); } else if (kind === 'off') { out.off.push(b.n); mark(b, t); } else mark(b, t);
    if (v > 0.04 && out.sounds.length < 90) out.sounds.push([Math.round(t * 1000), kind, Math.round(v * 100) / 100, Math.round(b.x * 100) / 100, Math.round(b.z * 100) / 100]);
  });
  strike(cue, shot, { swerve });
  mark(cue, 0);
  let next = KEY_MS / 1000;
  const was = new Set();
  while (sim.moving && sim.t < MAX_TIME) {
    sim.step();
    const due = sim.t >= next;
    if (due) next += KEY_MS / 1000;
    for (const b of list) {
      if (b.in >= 0 || b.off) continue;
      if (!b.rest) { was.add(b); if (due) mark(b, sim.t); } else if (was.delete(b)) mark(b, sim.t);
    }
  }
  out.ms = Math.round(sim.t * 1000);
  out.balls = list.filter((b) => b.in < 0 && !b.off).map((b) => ({ n: b.n, x: b.x, z: b.z }));
  if (record) tracks.forEach((rows, b) => { out.tracks[b.n] = thin(rows).flat(); });
  return out;
}

/** Leave out what a straight line between its neighbours already says (within 0.3 mm). */
function thin(rows) {
  const out = [rows[0]];
  let from = 0;
  for (let i = 1; i < rows.length - 1; i++) {
    const a = rows[from], c = rows[i + 1];
    let ok = c[0] - a[0] < 260;
    for (let j = from + 1; ok && j <= i; j++) {
      const k = (rows[j][0] - a[0]) / (c[0] - a[0]);
      for (let f = 1; f < FIELDS; f++) if (Math.abs(a[f] + (c[f] - a[f]) * k - rows[j][f]) > (f < 4 ? 3 : 60)) { ok = false; break; }
    }
    if (!ok) { out.push(rows[i]); from = i; }
  }
  if (rows.length > 1) out.push(rows[rows.length - 1]);
  return out;
}

/** Where a ball of a recording is at `ms`: writes x, y, z, wx, wy, wz into `out`. Returns the row, to start from next time. */
function sample(track, ms, out, hint = 0) {
  const n = track.length / FIELDS;
  let i = hint;
  if (i >= n || track[i * FIELDS] > ms) i = 0;
  while (i + 1 < n && track[(i + 1) * FIELDS] <= ms) i++;
  const a = i * FIELDS;
  const last = i + 1 >= n;
  const b = last ? a : a + FIELDS;
  const k = last || ms <= track[a] ? 0 : (ms - track[a]) / (track[b] - track[a]);
  const mix = (f) => track[a + f] + (track[b + f] - track[a + f]) * k;
  out.x = mix(1) / 1e4; out.y = mix(2) / 1e4; out.z = mix(3) / 1e4;
  out.wx = last ? 0 : mix(4) / 40; out.wy = last ? 0 : mix(5) / 40; out.wz = last ? 0 : mix(6) / 40;
  return i;
}

/**
 * The lines of the aiming help: from (x, z) along (dx, dz) to the first thing the cue ball meets.
 * { x, z (the ghost ball), ball: { n, x, z, dx, dz } | null, cx, cz (the cue ball's way on), cut }
 */
function aim(balls, x, z, ax, az) {
  const len = Math.sqrt(ax * ax + az * az) || 1;
  const me = { x, y: 0, z, vx: ax / len, vy: 0, vz: az / len };
  let best = 9;
  let hit = null;
  balls.forEach((b) => {
    if (b.n === 0) return;
    const t = timeToBall(me, { x: b.x, y: 0, z: b.z, vx: 0, vy: 0, vz: 0 }, best);
    if (t >= 0) { best = t; hit = b; }
  });
  let n = null;
  WALLS.forEach((w) => { const t = timeToWall(me, w, best); if (t >= 0 && t < best) { best = t; hit = null; n = [w.nx, w.nz]; } });
  TIPS.forEach((c) => { const t = timeToTip(me, c, best); if (t >= 0 && t < best) { best = t; hit = null; const px = x + me.vx * t - c.x, pz = z + me.vz * t - c.z; const d = Math.sqrt(px * px + pz * pz); n = [px / d, pz / d]; } });
  const gx = x + me.vx * best, gz = z + me.vz * best;
  if (hit) {
    const ox = (hit.x - gx) / (2 * R), oz = (hit.z - gz) / (2 * R);
    const cos = me.vx * ox + me.vz * oz;
    return { x: gx, z: gz, ball: { n: hit.n, x: hit.x, z: hit.z, dx: ox, dz: oz }, cx: me.vx - cos * ox, cz: me.vz - cos * oz, cut: cos };
  }
  if (!n) return { x: gx, z: gz, ball: null, cx: 0, cz: 0, cut: 1 };
  const d = me.vx * n[0] + me.vz * n[1];
  return { x: gx, z: gz, ball: null, cx: me.vx - 2 * d * n[0], cz: me.vz - 2 * d * n[1], cut: 1 };
}

/** May a ball lie here? kitchen: only behind the head string. */
function canPlace(balls, x, z, kitchen = false) {
  if (!(Math.abs(x) <= HX - R && Math.abs(z) <= HZ - R)) return false;
  if (kitchen && x > HEAD) return false;
  return balls.every((b) => b.n === 0 || (b.x - x) * (b.x - x) + (b.z - z) * (b.z - z) >= 4 * R * R + 1e-7);
}

/** The free place nearest to the foot spot, on the line to the foot rail (then towards the head). */
function spotFor(balls, from = FOOT) {
  for (let i = 0; i < 400; i++) {
    const d = i * 0.003;
    if (from + d <= HX - R && canPlace(balls, from + d, 0)) return { x: from + d, z: 0 };
  }
  for (let i = 0; i < 800; i++) { const x = from - i * 0.003; if (canPlace(balls, x, 0)) return { x, z: 0 }; }
  return { x: 0, z: 0 };
}

/** A fresh rack: the 8 in the middle, a solid and a stripe in the back corners, the rest by chance. */
function rack(rng) {
  const mix = (list) => { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const solids = mix([1, 2, 3, 4, 5, 6, 7]), stripes = mix([9, 10, 11, 12, 13, 14, 15]);
  const corners = mix([solids.pop(), stripes.pop()]);
  const rest = mix([...solids, ...stripes]);
  const out = [];
  let i = 0;
  const gap = 2 * R + 0.00006;
  for (let row = 0; row < 5; row++) {
    for (let k = 0; k <= row; k++, i++) {
      const n = i === 4 ? 8 : i === 10 ? corners[0] : i === 14 ? corners[1] : rest.pop();
      // No rack is perfect: a hair of space here and there makes every break different.
      const j = () => (rng() - 0.5) * 0.00005;
      out.push({ n, x: FOOT + row * gap * 0.8660254 + j(), z: (k - row / 2) * gap + j() });
    }
  }
  return out;
}

module.exports = {
  R, HX, HZ, DT, HEAD, FOOT, MAX_SPEED, MAX_TIP, FIELDS, POCKETS, WALLS, TIPS,
  Sim, ball, strike, simulate, sample, aim, canPlace, spotFor, rack, pocketAt,
};
