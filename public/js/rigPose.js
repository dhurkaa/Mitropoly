import * as THREE from 'three';

/**
 * Puts the game's own animations on somebody else's skeleton.
 *
 * The caricature (avatar.js) is animated as always; this reads its joints and works out where every
 * bone of a generated character goes: turned from the model's own rest pose, with the model's own
 * proportions, feet on the floor, thighs on the chair, and hands where the caricature's hands are
 * when that matters (on the table, at the mouth).
 *
 * No meshes and no browser in here: the server runs the same code to check a new character.
 * Everything is in the model's own space (1.75 m tall, feet at y = 0, facing −Z); `scale` is the
 * player's height setting.
 */
export const SEAT_TOP = 0.54; // the cushions of all three kinds of chair, with somebody on them

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Q = () => new THREE.Quaternion();
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1), FWD = V(0, 0, -1), DOWN = V(0, -1, 0);
const rot = (axis, a) => Q().setFromAxisAngle(axis, a);
const SIDES = ['L', 'R'];

/** Rotation that takes the frame (a, b) to the frame (c, d); b and d only count sideways of a and c. */
export function frameTo(a, b, c, d) {
  const basis = (u, v) => {
    const x = u.clone().normalize();
    const y = v.clone().addScaledVector(x, -v.dot(x));
    if (y.lengthSq() < 1e-8) y.set(x.y, x.z, x.x).addScaledVector(x, -(x.y * x.x + x.z * x.y + x.x * x.z));
    y.normalize();
    return new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y));
  };
  return Q().setFromRotationMatrix(basis(c, d).multiply(basis(a, b).transpose()));
}

/** Two bones from S that should end at T. Returns { elbow, end } with the elbow on the side of `pole`. */
export function twoBone(S, T, a, b, pole) {
  const n = T.clone().sub(S);
  const d = clamp(n.length(), Math.abs(a - b) + 1e-3, (a + b) * 0.999);
  if (n.lengthSq() < 1e-8) n.copy(DOWN); else n.normalize();
  const c = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const p = pole.clone().sub(S);
  p.addScaledVector(n, -p.dot(n));
  if (p.lengthSq() < 1e-6) p.set(0, -1, 0.3).addScaledVector(n, -(-n.y + 0.3 * n.z));
  p.normalize();
  return { elbow: S.clone().addScaledVector(n, a * c).addScaledVector(p, a * Math.sqrt(1 - c * c)), end: S.clone().addScaledVector(n, d) };
}

/** How the palms turn during an action: 0 thumbs up, 1 palm down, −1 palm up or towards the face. */
const PALMS = {
  wave: { R: -1 }, cheer: { L: -0.5, R: -0.5 }, facepalm: { R: -0.9 }, cough: { R: -0.9 }, clap: { L: 0, R: 0 },
  light: { L: -0.5, R: -0.3 }, puff: { L: -0.5 }, puffSeated: { L: -0.5 }, sip: { R: 0 }, sipSeated: { R: 0 },
  receive: { R: 0 }, give: { R: -0.7 }, take: { R: -0.8 }, buy: { R: -0.6 }, lightOther: { L: 0, R: 0 },
  shake: { R: -0.6 }, dartThrow: { R: 0 }, cigFlick: { L: 0, R: 0.4 }, crumple: { L: 0, R: 0 },
};
/** How far the fingers close during an action (0 flat, 1 fist). */
const GRIPS = {
  wave: { R: 0.05 }, clap: { L: 0.08, R: 0.08 }, facepalm: { R: 0.15 }, cheer: { L: 0.9, R: 0.9 }, slam: { R: 0.95 }, shake: { R: 0.7 },
  throw: { R: 0.1 }, light: { L: 0.45, R: 0.8 }, lightOther: { R: 0.8 }, give: { R: 0.4 }, crumple: { L: 0.8, R: 0.9 }, pull: { R: 0.7 }, dance: { L: 0.5, R: 0.5 },
};

/** Where the fingers are when something is at the lips, seen from the lips (x: towards that hand's side). */
const AT_LIPS = {
  sip: { R: [0.015, -0.055, -0.075] }, sipSeated: { R: [0.015, -0.055, -0.075] },
  puff: { L: [0.03, -0.015, -0.055] }, puffSeated: { L: [0.03, -0.015, -0.055] },
  light: { L: [0.035, -0.015, -0.055], R: [0.02, -0.06, -0.115] }, cough: { R: [0, 0, -0.04] },
};
const TABLE = 0.8; // hands of seated players stay above the table tops

export class RigPose {
  constructor(meta, scale = 1) {
    this.meta = meta;
    this.scale = scale;
    const J = meta.joints;
    this.n = J.length;
    this.parent = J.map((j) => j.p);
    this.t = J.map((j) => V(...j.t));
    this.p = this.t.map((t) => t.clone());
    this.q = J.map(() => Q());
    this.id = {};
    J.forEach((j, i) => { this.id[j.n] = i; });
    this.matrices = new Float32Array(this.n * 16);
    this.sitW = 0;
    this.first = true;

    const id = this.id;
    const dir = (a, b) => this.t[id[b]].clone().sub(this.t[id[a]]);
    this.spine = J.map((j, i) => (/^spine/.test(j.n) ? i : -1)).filter((i) => i >= 0);
    this.chest = this.spine.length ? this.spine.at(-1) : id.hips;
    this.S = {};
    SIDES.forEach((s) => {
      const side = s === 'R' ? 1 : -1;
      const h = meta.hands[s];
      const upper = dir(`arm${s}`, `fore${s}`), fore = dir(`fore${s}`, `hand${s}`), thigh = dir(`leg${s}`, `shin${s}`), shin = dir(`shin${s}`, `foot${s}`);
      const hd = V(...h.dir), palm = V(...h.palm);
      const fingers = (meta.fingers[s] || []).flatMap((chain) => chain.map((i, k) => {
        // Fingers close around the line across the knuckles; the thumb folds in halfway.
        const d = (k + 1 < chain.length ? this.t[chain[k + 1]].clone().sub(this.t[i]) : k ? this.t[i].clone().sub(this.t[chain[k - 1]]) : hd.clone()).normalize();
        const axis = d.clone().cross(palm);
        if (axis.lengthSq() < 0.01) axis.copy(hd).cross(palm);
        return { i, axis: axis.normalize(), amount: J[i].thumb ? 0.55 : chain.length === 1 ? 1.5 : [0.95, 1.25, 0.8][k] || 0.6 };
      }));
      this.S[s] = {
        side, fingers, grip: V(...h.grip), sole: meta.sole[s],
        a: upper.length(), b: fore.length(), c: thigh.length(), d: shin.length(),
        Carm: frameTo(upper, FWD, DOWN, FWD), Cfore: frameTo(fore, FWD, DOWN, FWD),
        Chand: frameTo(hd, palm, DOWN, V(-side, 0, 0)),
        Cleg: frameTo(thigh, FWD, DOWN, FWD), Cshin: frameTo(shin, FWD, DOWN, FWD),
        palm: 0.2, curl: 0.25,
      };
    });
    // Capes, tails and long hair: a spring per bone. Hanging things stream back, standing ones too.
    this.swing = J.map((j, i) => i).filter((i) => J[i].swing).map((i) => {
      const kid = J.findIndex((j) => j.p === i);
      const d = (kid >= 0 ? this.t[kid].clone().sub(this.t[i]) : this.t[i].clone().sub(this.t[J[i].p])).normalize();
      let depth = 1;
      for (let p = J[i].p; p >= 0 && J[p].swing; p = J[p].p) depth++;
      return { i, up: d.y >= 0 ? 1 : -1, hangs: d.y < -0.5 && depth === 1, depth, x: 0, z: 0, vx: 0, vz: 0 };
    });
    this.velocity = V();
    this.mouth = V(...meta.mouth);
    this.face = V(...meta.face);
    // Bones that go with your own head and arms (hidden in first person).
    const under = (root) => J.map((_, i) => { for (let p = i; p >= 0; p = J[p].p) if (p === root) return true; return false; });
    this.part = { neck: under(id.neck ?? id.head), armL: under(id.armL), armR: under(id.armR) };
    this.hide = { neck: false, armL: false, armR: false };
    this.write();
  }

  /** Place bone i where its parent carries it. */
  follow(i) {
    const p = this.parent[i];
    this.p[i].copy(this.t[i]).sub(this.t[p]).applyQuaternion(this.q[p]).add(this.p[p]);
  }
  at(name, offset, out = V()) { const i = this.id[name]; return out.copy(offset).applyQuaternion(this.q[i]).add(this.p[i]); }
  grip(s, out) { return this.at(`hand${s}`, this.S[s].grip, out); }
  lips(out) { return this.at('head', this.mouth, out); }
  faceAt(out) { return this.at('head', this.face, out); }

  /** The caricature's joints (without its height setting), as positions and rotations. */
  read(av, dehunch) {
    const C = {};
    const put = (name, parent, q = av.j[name].quaternion) => {
      const P = parent ? C[parent] : { p: V(), q: Q() };
      C[name] = { p: av.j[name].position.clone().applyQuaternion(P.q).add(P.p), q: P.q.clone().multiply(q) };
    };
    put('body'); put('hips', 'body');
    put('spine', 'hips'); put('neck', 'spine'); put('head', 'neck');
    const real = C.spine.q.clone();
    // The gnome stands hunched. Anyone else stands up straighter; the head keeps looking the same way.
    const r = av.j.spine.rotation;
    C.spine.q = C.hips.q.clone().multiply(Q().setFromEuler(new THREE.Euler(r.x + dehunch, r.y, r.z)));
    C.mouth = V(0, -0.085 * 1.32, -0.135 * 1.32).applyQuaternion(C.head.q).add(C.head.p);
    SIDES.forEach((s) => {
      const straight = C.spine.q;
      C.spine.q = real; put(`sh${s}`, 'spine'); put(`el${s}`, `sh${s}`); put(`hand${s}`, `el${s}`);
      C[`grip${s}`] = V(0, -0.07, -0.02).applyQuaternion(C[`hand${s}`].q).add(C[`hand${s}`].p);
      const reach = C[`grip${s}`].distanceTo(C.mouth); // (measured on the caricature as it really stands)
      const grip = C[`grip${s}`], mouth = C.mouth;
      C[`toMouth${s}`] = { d: reach, v: grip.clone().sub(mouth) };
      C.spine.q = straight; put(`sh${s}`, 'spine'); put(`el${s}`, `sh${s}`); put(`hand${s}`, `el${s}`);
      put(`hip${s}`, 'hips'); put(`knee${s}`, `hip${s}`); put(`foot${s}`, `knee${s}`);
    });
    return C;
  }

  /** `av`: the animated caricature. Call after av has moved its own joints. */
  update(av, dt, { velocity = null, turn = 0 } = {}) {
    const { id, S, p, q } = this;
    const k = this.scale;
    const ease = this.first ? 1 : 1 - Math.exp(-dt * 11);
    this.sitW += ((av.seated ? 1 : 0) - this.sitW) * ease;
    if (Math.abs(this.sitW - (av.seated ? 1 : 0)) < 0.002) this.sitW = av.seated ? 1 : 0;
    const sit = this.sitW;
    const act = av.action ? av.action.name : '';
    const C = this.read(av, clamp(-av.j.spine.rotation.x, 0, 0.26) * (1 - sit));

    // Hips, spine, neck and head.
    p[id.hips].set(C.hips.p.x, 0, C.hips.p.z).divideScalar(k);
    q[id.hips].copy(C.hips.q);
    const bend = C.hips.q.clone().invert().multiply(C.spine.q);
    const part = Q().slerp(bend, 1 / Math.max(1, this.spine.length));
    const upper = () => {
      this.spine.forEach((i) => { this.follow(i); q[i].copy(q[this.parent[i]]).multiply(part); });
      if (id.neck !== undefined) { this.follow(id.neck); q[id.neck].slerpQuaternions(q[this.chest], C.head.q, 0.45); }
      this.follow(id.head);
      q[id.head].copy(C.head.q);
      ['eyeL', 'eyeR'].forEach((e) => { if (id[e] !== undefined) { this.follow(id[e]); q[id[e]].copy(C.head.q).multiply(rot(Y, av.lookYaw * 0.2)); } });
    };

    // Legs first, from hips at height 0: they decide how high the hips are.
    let low = Infinity, cLow = Infinity;
    const corner = V();
    SIDES.forEach((s) => {
      const L = S[s];
      const leg = id[`leg${s}`], shin = id[`shin${s}`], foot = id[`foot${s}`];
      this.follow(leg);
      q[leg].copy(C[`hip${s}`].q).multiply(L.Cleg);
      q[shin].copy(C[`knee${s}`].q).multiply(L.Cshin);
      q[foot].copy(C[`foot${s}`].q);
      if (sit > 0) {
        // On a chair: thighs level, shins down to the floor. Long shins go forward, then the knees up.
        const top = SEAT_TOP / k + this.meta.thigh;
        let pitch = Math.PI / 2 - 0.05;
        const ankle = -L.sole.down;
        const need = top - Math.cos(pitch) * L.c - ankle;
        let out = need < L.d ? Math.acos(clamp(need / L.d, 0, 1)) : 0;
        if (out > 0.6) { out = 0.6; pitch += Math.asin(clamp((L.d * Math.cos(0.6) - need) / L.c, 0, 0.6)); }
        const spread = rot(Z, L.side * 0.07);
        q[leg].slerp(spread.clone().multiply(rot(X, pitch)).multiply(L.Cleg), sit);
        q[shin].slerp(spread.multiply(rot(X, out)).multiply(L.Cshin), sit);
        q[foot].slerp(Q(), sit);
      }
      this.follow(shin); this.follow(foot);
      const toe = id[`toe${s}`];
      if (toe !== undefined) { this.follow(toe); q[toe].copy(q[foot]); }
      const F = C[`foot${s}`];
      [[L.sole.front, -0.165], [L.sole.back, 0.165]].forEach(([z, cz]) => {
        low = Math.min(low, corner.set(0, L.sole.down, z).applyQuaternion(q[foot]).y + p[foot].y);
        cLow = Math.min(cLow, corner.set(0, -0.0625, cz).applyQuaternion(F.q).y + F.p.y);
      });
    });
    const stand = Math.max(0, cLow - 0.012) / k - low;
    const hipJoint = (p[id.legL].y + p[id.legR].y) / 2;
    const seat = SEAT_TOP / k + this.meta.thigh - hipJoint;
    const lift = lerp(stand, seat, sit);
    [id.hips, ...SIDES.flatMap((s) => [`leg${s}`, `shin${s}`, `foot${s}`, `toe${s}`].map((n) => id[n]))].forEach((i) => { if (i !== undefined) p[i].y += lift; });
    upper();

    // Arms.
    const chestInv = q[this.chest].clone().invert();
    const lips = this.lips();
    SIDES.forEach((s) => {
      const A = S[s];
      const clav = id[`clav${s}`], arm = id[`arm${s}`], fore = id[`fore${s}`], hand = id[`hand${s}`];
      if (clav !== undefined) {
        // Shoulders rise and come forward with the arm.
        const d = DOWN.clone().applyQuaternion(C[`sh${s}`].q).applyQuaternion(chestInv);
        this.follow(clav);
        q[clav].copy(q[this.chest]).multiply(rot(Z, A.side * ss(-0.2, 1, d.y) * 0.45)).multiply(rot(Y, A.side * Math.max(0, -d.z) * 0.18));
      }
      this.follow(arm);
      const elQ = C[`el${s}`].q;
      const rightHand = s === 'R';
      const drink = rightHand && (av.holding && !av.seated ? 1 : av.drinkState ? av.drinkState().hand * (act === 'sipSeated' ? 1 : 0) : 0);
      const dart = rightHand && (av.dartPull >= 0 || (act === 'dartThrow' && av.action.t < 0.12));
      const cig = !rightHand && av.smoking && !av.seated;
      // Which way the palm faces: thumbs up around things, palm down on a table, relaxed when hanging.
      const level = ss(-0.8, 0, DOWN.clone().applyQuaternion(elQ).y);
      let palm = PALMS[act] && PALMS[act][s] !== undefined ? PALMS[act][s] : drink || dart || cig ? 0 : lerp(0.15, 1, level);
      if (av.peekW > 0.01) palm = lerp(palm, rightHand ? 0.6 : 0.1, av.peekW);
      let curl = GRIPS[act] && GRIPS[act][s] !== undefined ? GRIPS[act][s] : drink ? 0.62 : dart ? 0.72 : cig || /^puff/.test(act) && !rightHand ? 0.4 : av.speed > 2.5 ? 0.6 : av.seated ? 0.22 : 0.28;
      if (av.peekW > 0.01) curl = lerp(curl, 0.35, av.peekW);
      A.palm += (palm - A.palm) * ease;
      A.curl += (curl - A.curl) * ease;
      const twist = A.side * A.palm * Math.PI / 2;
      q[arm].copy(C[`sh${s}`].q).multiply(A.Carm);
      q[fore].copy(elQ).multiply(rot(Y, twist * 0.5)).multiply(A.Cfore);
      q[hand].copy(C[`hand${s}`].q).multiply(rot(Y, twist)).multiply(A.Chand);
      this.follow(fore); this.follow(hand);

      // Hands that must be somewhere: on the table like the caricature's, or at the character's own mouth.
      const m = C[`toMouth${s}`];
      const near = ss(0.42, 0.2, m.d);
      if (sit > 0 || near > 0) {
        const grip = this.grip(s);
        const table = C[`grip${s}`].clone();
        if (table.z < -0.42) table.y = Math.max(table.y, TABLE);
        const spot = AT_LIPS[act] && AT_LIPS[act][s];
        const v = spot ? V(spot[0] * A.side, spot[1], spot[2]).applyQuaternion(q[id.head]) : m.v.multiplyScalar(0.75);
        const want = grip.clone().lerp(table.divideScalar(k), sit).lerp(v.divideScalar(k).add(lips), near);
        this.reach(s, want);
      }
      this.curlFingers(s, A.curl);
    });

    this.springs(dt, velocity, turn, av.seated);
    this.first = false;
    this.write();
  }

  /** Bend the arm so the grip point is at `want`; the hand keeps its direction. */
  reach(s, want, pole = null) {
    const { p, q, id } = this;
    const A = this.S[s];
    const arm = id[`arm${s}`], fore = id[`fore${s}`], hand = id[`hand${s}`];
    const wrist = want.clone().sub(A.grip.clone().applyQuaternion(q[hand]));
    const { elbow, end } = twoBone(p[arm], wrist, A.a, A.b, pole || p[fore]);
    const turn = (i, from, a, b) => q[i].premultiply(Q().setFromUnitVectors(from, b.clone().sub(a).normalize()));
    turn(arm, p[fore].clone().sub(p[arm]).normalize(), p[arm], elbow);
    turn(fore, p[hand].clone().sub(p[fore]).normalize(), elbow, end);
    p[fore].copy(elbow);
    p[hand].copy(end);
  }

  /**
   * One arm on its own, for your own view: shoulder at S, the grip at `want`, the hand pointing along
   * `dir` with the palm facing `palm` (all in this pose's space).
   */
  freeArm(s, S, want, dir, palm, curl, pole) {
    const { p, q, id, t } = this;
    const A = this.S[s];
    const arm = id[`arm${s}`], fore = id[`fore${s}`], hand = id[`hand${s}`];
    const h = this.meta.hands[s];
    q[hand].copy(frameTo(V(...h.dir), V(...h.palm), dir, palm));
    const wrist = want.clone().sub(A.grip.clone().applyQuaternion(q[hand]));
    const far = wrist.clone().sub(S);
    const reach = (A.a + A.b) * 0.97;
    const from = far.length() > reach ? wrist.clone().addScaledVector(far.normalize(), -reach) : S;
    const { elbow, end } = twoBone(from, wrist, A.a, A.b, pole);
    const up = elbow.clone().sub(from), low = end.clone().sub(elbow);
    const upRest = t[fore].clone().sub(t[arm]), lowRest = t[hand].clone().sub(t[fore]);
    q[arm].copy(frameTo(upRest, FWD, up, low));
    q[fore].copy(frameTo(lowRest, FWD, low, up.clone().negate())).slerp(frameTo(lowRest, V(...h.palm), low, palm), 0.6);
    p[arm].copy(from); p[fore].copy(elbow); p[hand].copy(end);
    this.curlFingers(s, curl);
    this.write();
    // Skin that is partly on the shoulder or chest goes with the arm.
    const M = this.matrices;
    for (let i = 0; i < this.n; i++) if (!this.part[`arm${s}`][i]) M.copyWithin(i * 16, arm * 16, arm * 16 + 16);
  }

  curlFingers(s, amount) {
    this.S[s].fingers.forEach((f) => {
      this.follow(f.i);
      this.q[f.i].copy(this.q[this.parent[f.i]]).multiply(rot(f.axis, f.amount * amount));
    });
  }

  springs(dt, velocity, turn, seated) {
    if (!this.swing.length) return;
    if (velocity) this.velocity.lerp(velocity, Math.min(1, dt * 10));
    const back = clamp(-this.velocity.z * 0.16, -0.9, 0.9); // + when moving forward
    const side = clamp(this.velocity.x * 0.12 + turn * 0.05, -0.6, 0.6);
    const { q } = this;
    this.swing.forEach((w) => {
      const share = 1 / (0.6 + w.depth * 0.4);
      const tx = w.up * back * share * (seated ? 0.2 : 1), tz = w.up * side * share;
      const steps = Math.max(1, Math.ceil(dt / 0.02)), h = dt / steps;
      const stiff = 90 / (0.7 + w.depth * 0.3);
      for (let n = 0; n < steps; n++) {
        w.vx += ((tx - w.x) * stiff - w.vx * 8) * h; w.x += w.vx * h;
        w.vz += ((tz - w.z) * stiff - w.vz * 8) * h; w.z += w.vz * h;
      }
      this.follow(w.i);
      const P = q[this.parent[w.i]];
      q[w.i].copy(P);
      // Cloth hangs down even when its owner leans over.
      if (w.hangs) q[w.i].slerp(Q(), 0.45);
      q[w.i].multiply(rot(X, w.x)).multiply(rot(Z, w.z));
    });
  }

  /** Bone matrices for the skin: turn and move, relative to the rest pose. */
  write() {
    const m = new THREE.Matrix4();
    const v = V();
    const N = this.id.neck ?? this.id.head;
    for (let i = 0; i < this.n; i++) {
      // Your own head and arms in first person: everything on them shrinks into the joint.
      const gone = this.hide.neck && this.part.neck[i] ? N : this.hide.armL && this.part.armL[i] ? this.id.armL : this.hide.armR && this.part.armR[i] ? this.id.armR : -1;
      if (gone >= 0) { m.makeScale(0, 0, 0).setPosition(this.p[gone]); } else {
        m.makeRotationFromQuaternion(this.q[i]);
        m.setPosition(v.copy(this.t[i]).applyQuaternion(this.q[i]).negate().add(this.p[i]));
      }
      m.toArray(this.matrices, i * 16);
    }
    this.version = (this.version || 0) + 1;
  }
}
