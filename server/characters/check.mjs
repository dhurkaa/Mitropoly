/**
 * The last test before a new character goes into the game: it walks, sits, waves, dances, drinks
 * and smokes here on the server, with exactly the animation code the browser runs, and we look at
 * what happens to its skin: torn limbs, a head in the wrong place, feet through the floor.
 */
import * as THREE from 'three';
import { Avatar } from '../../public/js/avatar.js';
import { RigPose, SEAT_TOP } from '../../public/js/rigPose.js';

/** [name, setup] – `setup` puts the caricature in the situation; an action plays through. */
export const SCENES = [
  ['idle', {}], ['walk', { speed: 1.9 }], ['run', { speed: 4.6 }], ['jump', { grounded: false }],
  ...['wave', 'dance', 'laugh', 'facepalm', 'cheer', 'clap'].map((a) => [a, { act: a, dur: 2.4 }]),
  ['hold', { holding: true }], ['sip', { holding: true, act: 'sip', dur: 1.6 }], ['smoke', { smoking: true }], ['light', { smoking: true, act: 'light', dur: 2.2 }], ['puff', { smoking: true, act: 'puff', dur: 1.9 }],
  ['cigFlick', { smoking: true, act: 'cigFlick', dur: 1.4 }], ['give', { act: 'give', dur: 1.2 }], ['lightOther', { act: 'lightOther', dur: 2 }],
  ['dartAim', { dartPull: 0.8 }], ['dartThrow', { act: 'dartThrow', dur: 0.55 }], ['toss', { act: 'toss', dur: 0.8 }], ['stub', { act: 'stub', dur: 1.2 }],
  ['sit', { seated: true, kind: 'monopoly' }], ['shake', { seated: true, kind: 'monopoly', act: 'shake', dur: 1 }], ['throw', { seated: true, kind: 'monopoly', act: 'throw', dur: 0.6 }],
  ['sitPoker', { seated: true, kind: 'poker' }], ['peek', { seated: true, kind: 'poker', peeking: true }], ['sipSeated', { seated: true, kind: 'poker', act: 'sipSeated', dur: 2.3 }], ['puffSeated', { seated: true, kind: 'poker', act: 'puffSeated', dur: 2.4 }],
  ['sitOkey', { seated: true, kind: 'okey' }], ['reach', { seated: true, kind: 'okey', act: 'reach', dur: 0.9 }], ['flick', { seated: true, kind: 'okey', act: 'flick', dur: 0.6 }], ['slam', { seated: true, kind: 'okey', act: 'slam', dur: 1.1 }],
];

/** Runs a scene; calls look(pose, avatar, u) at a few moments. */
export function play(meta, [, o], look, scale = 1, moments = 4) {
  const av = new Avatar(undefined, { showName: false });
  const pose = new RigPose(meta, scale);
  Object.assign(av, { speed: o.speed || 0, grounded: o.grounded !== false, seated: Boolean(o.seated), seatKind: o.kind || null, holding: Boolean(o.holding), smoking: Boolean(o.smoking), peeking: Boolean(o.peeking), dartPull: o.dartPull ?? -1, time: 1 });
  const step = 1 / 30;
  const velocity = new THREE.Vector3(0, 0, -(o.speed || 0));
  const run = (n) => { for (let i = 0; i < n; i++) { av.update(step); pose.update(av, step, { velocity }); } };
  run(24);
  if (o.act) av.play(o.act, o.dur);
  const frames = Math.round((o.act ? o.dur * 0.86 : 0.8) * 30);
  for (let m = 1; m <= moments; m++) { run(Math.max(1, Math.round(frames / moments))); look(pose, av, m / moments); }
  av.dispose();
}

/** Returns { ok, problems: [text], worst } for a cleaned character. */
export function check(meta, meshes) {
  const problems = new Set();
  // A sample of edges, with how long they are at rest.
  const edges = [];
  meshes.forEach((m) => {
    const step = Math.max(3, Math.floor(m.idx.length / 3 / 2500) * 3);
    for (let i = 0; i + 2 < m.idx.length; i += step) edges.push([m, m.idx[i], m.idx[i + 1]]);
  });
  const skin = (pose, m, i, out) => {
    out.set(0, 0, 0);
    const [x, y, z] = [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]];
    for (let k = 0; k < 4; k++) {
      const w = m.jw[i * 4 + k];
      if (!w) continue;
      const e = pose.matrices, o = m.ji[i * 4 + k] * 16;
      out.x += w * (e[o] * x + e[o + 4] * y + e[o + 8] * z + e[o + 12]);
      out.y += w * (e[o + 1] * x + e[o + 5] * y + e[o + 9] * z + e[o + 13]);
      out.z += w * (e[o + 2] * x + e[o + 6] * y + e[o + 10] * z + e[o + 14]);
    }
    return out;
  };
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  const rest = edges.map(([m, i, j]) => a.fromArray(m.pos, i * 3).distanceTo(b.fromArray(m.pos, j * 3)));
  const worst = {};
  SCENES.forEach((scene) => {
    const [name, o] = scene;
    play(meta, scene, (pose) => {
      if (!pose.matrices.every(Number.isFinite)) { problems.add(`${name}: broken pose`); return; }
      let torn = 0;
      edges.forEach(([m, i, j], n) => { const d = skin(pose, m, i, a).distanceTo(skin(pose, m, j, b)); if (d > rest[n] * 2.5 + 0.05) torn++; });
      const share = torn / edges.length;
      worst[name] = Math.max(worst[name] || 0, share);
      const y = (n) => pose.p[pose.id[n]].y;
      if (y('head') < y('hips') + 0.1) problems.add(`${name}: head below the hips`);
      ['L', 'R'].forEach((s) => {
        const sole = pose.at(`foot${s}`, new THREE.Vector3(0, meta.sole[s].down, 0)).y;
        if (sole < -0.12) problems.add(`${name}: foot through the floor`);
      });
      if (o.seated) {
        const under = (y('legL') + y('legR')) / 2 - meta.thigh;
        if (Math.abs(under - SEAT_TOP) > 0.03) problems.add(`${name}: not on the chair`);
      }
    });
  });
  Object.entries(worst).filter(([, v]) => v > 0.04).sort((x, y) => y[1] - x[1]).slice(0, 5).forEach(([name, v]) => problems.add(`${name}: skin torn (${(v * 100).toFixed(1)}%)`));
  return { ok: !problems.size, problems: [...problems], worst };
}
