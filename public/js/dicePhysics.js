import * as THREE from 'three';

/**
 * Small rigid-body simulation for a pair of dice.
 *
 * The throw is simulated up front, recorded at 60 frames per second, and then
 * played back. Once a die has settled we know which face ended on top; we then
 * rotate the die's *body frame* by one of the cube's 24 symmetries so the face
 * the server rolled is the one on top. The cube looks identical under that
 * rotation, so the motion stays fully physical while landing on the right number.
 */

// BoxGeometry material order: +x, -x, +y, -y, +z, -z
export const DIE_FACES = [3, 4, 1, 6, 2, 5];
const AXES = [
  new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0),
  new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0),
  new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1),
];
const axisOf = (value) => AXES[DIE_FACES.indexOf(value)];

const CORNERS = [];
for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) CORNERS.push(new THREE.Vector3(x, y, z));

const G = 9.81;
const STEP = 1 / 240;
const SUB = 4; // physics steps per recorded frame (60 fps)

/** Local axis that currently points up for a die with orientation q. */
export function upAxis(q) {
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q.clone().invert());
  let best = 0, bestDot = -Infinity;
  AXES.forEach((a, i) => { const d = a.dot(up); if (d > bestDot) { bestDot = d; best = i; } });
  return AXES[best];
}

/** The face value showing on top for orientation q. */
export function topFace(q) { return DIE_FACES[AXES.indexOf(upAxis(q))]; }

/**
 * @param {object} o
 * @param {THREE.Vector3[]} o.from  launch point per die (world)
 * @param {THREE.Vector3} o.target  where the throw is aimed (on the table)
 * @param {number[]} o.values       wanted top faces
 * @param {number} o.floor          y of the playing surface
 * @param {number} o.wall           half-size of the walled area (square, centred at 0)
 * @param {number} [o.size]         die edge length
 * @returns {{ frames: {p:THREE.Vector3,q:THREE.Quaternion}[][], hits: {t:number,strength:number}[], duration:number }}
 */
export function simulateThrow({ from, target, values, floor, wall, size = 0.17, rng = Math.random }) {
  const h = size / 2;
  const invI = 6 / (size * size); // solid cube, mass 1
  const rand = (a, b) => a + rng() * (b - a);

  const dice = from.map((p0, k) => {
    // First impact a little past half-way; the dice tumble the rest of the way.
    const aim = p0.clone().lerp(target, 0.5).add(new THREE.Vector3(rand(-0.12, 0.12) + (k ? 0.1 : -0.1), 0, rand(-0.12, 0.12)));
    const T = rand(0.36, 0.44); // time of flight to first impact
    const v = new THREE.Vector3((aim.x - p0.x) / T, 0, (aim.z - p0.z) / T);
    v.y = (floor + h - p0.y + 0.5 * G * T * T) / T;
    return {
      p: p0.clone(),
      v,
      q: new THREE.Quaternion().setFromEuler(new THREE.Euler(rand(0, 6.3), rand(0, 6.3), rand(0, 6.3))),
      w: new THREE.Vector3(rand(-22, 22), rand(-14, 14), rand(-22, 22)),
      rest: 0,
      done: false,
    };
  });

  const frames = dice.map(() => []);
  const hits = [];
  const maxFrames = 60 * 4;
  const tmp = new THREE.Vector3();
  const r = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const rxn = new THREE.Vector3();

  function impulse(d, contact, n, e, mu) {
    r.subVectors(contact, d.p);
    vc.crossVectors(d.w, r).add(d.v);
    const vn = vc.dot(n);
    if (vn >= 0) return 0;
    rxn.crossVectors(r, n);
    const j = (-(1 + e) * vn) / (1 + rxn.lengthSq() * invI);
    d.v.addScaledVector(n, j);
    d.w.addScaledVector(rxn, j * invI);
    // Coulomb friction
    vc.crossVectors(d.w, r).add(d.v);
    const vt = vc.clone().addScaledVector(n, -vc.dot(n));
    const vtl = vt.length();
    if (vtl > 1e-5) {
      const t = vt.multiplyScalar(-1 / vtl);
      const rxt = new THREE.Vector3().crossVectors(r, t);
      const jt = Math.min(vtl / (1 + rxt.lengthSq() * invI), mu * j);
      d.v.addScaledVector(t, jt);
      d.w.addScaledVector(rxt, jt * invI);
    }
    return j;
  }

  let frame = 0;
  for (; frame < maxFrames; frame++) {
    for (let s = 0; s < SUB; s++) {
      const time = (frame * SUB + s) * STEP;
      dice.forEach((d) => {
        if (d.done) return;
        d.v.y -= G * STEP;
        d.p.addScaledVector(d.v, STEP);
        const wl = d.w.length();
        if (wl > 1e-6) {
          const dq = new THREE.Quaternion().setFromAxisAngle(tmp.copy(d.w).divideScalar(wl), wl * STEP);
          d.q.premultiply(dq).normalize();
        }
        // Corner contacts with the floor and the rails
        let deepest = 0;
        let grounded = false;
        let strongest = 0;
        CORNERS.forEach((c) => {
          const wc = c.clone().multiplyScalar(h).applyQuaternion(d.q).add(d.p);
          if (wc.y < floor) {
            deepest = Math.max(deepest, floor - wc.y);
            grounded = true;
            strongest = Math.max(strongest, impulse(d, wc, new THREE.Vector3(0, 1, 0), 0.32, 0.45));
          }
          [['x', 1], ['x', -1], ['z', 1], ['z', -1]].forEach(([ax, sgn]) => {
            if (wc[ax] * sgn > wall) {
              const n = new THREE.Vector3(); n[ax] = -sgn;
              strongest = Math.max(strongest, impulse(d, wc, n, 0.45, 0.2));
              d.p[ax] -= (wc[ax] * sgn - wall) * sgn;
            }
          });
        });
        if (deepest > 0) d.p.y += deepest;
        if (strongest > 0.25) hits.push({ t: time, strength: Math.min(1, strongest / 2.5) });
        if (grounded) {
          // Rolling resistance + air drag once on the felt
          d.v.multiplyScalar(1 - 2.2 * STEP);
          d.w.multiplyScalar(1 - 3.5 * STEP);
        }
        d.grounded = grounded;
      });
      // Die vs die (treated as spheres — good enough at this scale)
      const [a, b] = dice;
      if (b && !a.done && !b.done) {
        tmp.subVectors(b.p, a.p);
        const dist = tmp.length();
        const min = size * 1.05;
        if (dist < min && dist > 1e-6) {
          const n = tmp.divideScalar(dist);
          const push = (min - dist) / 2;
          a.p.addScaledVector(n, -push);
          b.p.addScaledVector(n, push);
          const rel = b.v.clone().sub(a.v).dot(n);
          if (rel < 0) {
            const j = -(1 + 0.5) * rel / 2;
            a.v.addScaledVector(n, -j);
            b.v.addScaledVector(n, j);
            a.w.add(new THREE.Vector3(rand(-4, 4), rand(-4, 4), rand(-4, 4)));
            b.w.add(new THREE.Vector3(rand(-4, 4), rand(-4, 4), rand(-4, 4)));
            if (j > 0.2) hits.push({ t: time, strength: Math.min(1, j / 2) });
          }
        }
      }
    }
    // Record + settle detection
    dice.forEach((d, k) => {
      if (!d.done && d.grounded && d.v.length() < 0.06 && d.w.length() < 0.8) d.rest += 1;
      else if (!d.done) d.rest = 0;
      if (d.rest > 8) d.done = true;
      frames[k].push({ p: d.p.clone(), q: d.q.clone() });
    });
    if (dice.every((d) => d.done)) break;
  }

  // Ease the last few frames into a perfectly flat resting pose.
  frames.forEach((fr) => {
    const last = fr[fr.length - 1];
    const up = upAxis(last.q);
    const worldUp = up.clone().applyQuaternion(last.q);
    const flatten = new THREE.Quaternion().setFromUnitVectors(worldUp, new THREE.Vector3(0, 1, 0));
    const flatQ = flatten.multiply(last.q.clone());
    const restP = last.p.clone(); restP.y = floor + h;
    const n = Math.min(14, fr.length);
    for (let i = 0; i < n; i++) {
      const f = fr[fr.length - n + i];
      const t = (i + 1) / n;
      const e = t * t * (3 - 2 * t);
      f.q.slerp(flatQ, e);
      f.p.lerp(restP, e);
    }
  });

  // Rotate each die's body frame so the wanted value ends up on top.
  frames.forEach((fr, k) => {
    const have = upAxis(fr[fr.length - 1].q);
    const want = axisOf(values[k]);
    const C = new THREE.Quaternion().setFromUnitVectors(want, have);
    fr.forEach((f) => f.q.multiply(C));
  });

  // Keep each die's last frame for the full length so both finish together.
  const len = Math.max(...frames.map((f) => f.length));
  frames.forEach((fr) => { while (fr.length < len) fr.push(fr[fr.length - 1]); });

  return { frames, hits, duration: (len / 60) * 1000 };
}
