/**
 * Finds the human skeleton in a rigged model, whatever the rigging service called its bones:
 * Mixamo ("mixamorig:LeftForeArm"), Unreal ("lowerarm_l"), VRM / Unity ("leftLowerArm"),
 * Blender ("LowerArm.L"), Tripo ("L_Forearm").
 */

/** Our names, parents first. `L`/`R` are the character's own left and right. */
export const REQUIRED = ['hips', 'head', ...['L', 'R'].flatMap((s) => [`arm${s}`, `fore${s}`, `hand${s}`, `leg${s}`, `shin${s}`, `foot${s}`])];
const FINGER = /thumb|index|middle|ring|pinky|little|finger|metacarpal/;
export const HELPER = /twist|roll|_end$|\.end$|end_?site|nub|ik$|pole/i;

/** 'mixamorig:LeftForeArm' → { side: 'L', base: 'forearm' } */
export function read(name) {
  let n = String(name || '').replace(/^.*[:|]/, '').replace(/^mixamorig\d*/i, '');
  let side = null;
  if (/left/i.test(n)) { side = 'L'; n = n.replace(/left/i, ''); } else if (/right/i.test(n)) { side = 'R'; n = n.replace(/right/i, ''); } else {
    const m = /(^|[._\- ])([lr])(?=[._\- ]|\d|$)/i.exec(n);
    if (m) { side = m[2].toUpperCase(); n = n.slice(0, m.index) + n.slice(m.index + m[0].length); }
  }
  return { side, base: n.toLowerCase().replace(/^(cc_base|bip\d*|def|bone|j_bip_c|j_bip_l|j_bip_r)[._\- ]/, '').replace(/[^a-z0-9]/g, '') };
}

const plain = (b) => b.replace(/\d+$/, '');
const RULES = [
  ['hand', /^(hand|wrist|palm)$/], ['fore', /^(forearm|lowerarm|lowarm|elbow)$/], ['arm', /^(upperarm|uparm|arm)$/], ['clav', /^(shoulder|clavicle|collar|collarbone)$/],
  ['foot', /^(foot|ankle)$/], ['toe', /^(toe|toebase|toes|ball)$/], ['shin', /^(lowerleg|lowleg|shin|calf|knee|leg)$/], ['leg', /^(upperleg|upleg|thigh)$/], ['eye', /^eye(ball)?$/],
];

/**
 * bones: [{ name, parent (index or -1) }] → { role → index } plus fingers.
 * Returns { map, fingers: { L: [[i, i, i], …], R: … }, missing: [names] }.
 */
export function findSkeleton(bones) {
  const info = bones.map((b) => read(b.name));
  const map = {};
  const put = (role, i) => { if (map[role] === undefined) map[role] = i; };
  const depth = (i) => { let d = 0; for (let p = bones[i].parent; p >= 0; p = bones[p].parent) d++; return d; };
  const order = bones.map((_, i) => i).sort((a, b) => depth(a) - depth(b));
  const under = (i, top) => { for (let p = i; p >= 0; p = bones[p].parent) if (p === top) return true; return false; };

  order.forEach((i) => {
    const { side, base } = info[i];
    if (HELPER.test(bones[i].name) || FINGER.test(base)) return;
    const b = plain(base);
    if (!side) {
      if (/^(hips?|pelvis)$/.test(b)) put('hips', i);
      else if (/^head$/.test(b)) put('head', i);
      else if (/^neck$/.test(b)) put('neck', i);
      return;
    }
    const rule = RULES.find(([, re]) => re.test(b));
    if (rule) put(`${rule[0]}${side}`, i);
  });

  // The spine is whatever lies between the hips and the neck; a second neck bone belongs to the neck.
  const spine = [];
  const top = map.neck ?? map.head;
  if (map.hips !== undefined && top !== undefined && under(top, map.hips)) {
    for (let p = bones[top].parent; p !== map.hips; p = bones[p].parent) spine.unshift(p);
  }
  const necks = [];
  if (map.neck !== undefined && map.head !== undefined && under(map.head, map.neck)) for (let p = bones[map.head].parent; p !== map.neck; p = bones[p].parent) necks.unshift(p);

  const fingers = { L: [], R: [] };
  ['L', 'R'].forEach((s) => {
    const hand = map[`hand${s}`];
    if (hand === undefined) return;
    // Every chain of finger bones hanging from the hand (up to three joints each).
    order.filter((i) => i !== hand && under(i, hand) && FINGER.test(info[i].base) && !HELPER.test(bones[i].name)).forEach((i) => {
      const chain = fingers[s].find((c) => c.at(-1) === bones[i].parent);
      if (chain) { if (chain.length < 3) chain.push(i); } else if (!fingers[s].some((c) => c.some((k) => under(i, k)))) fingers[s].push([i]);
    });
  });
  return { map, spine, necks, fingers, info, missing: REQUIRED.filter((r) => map[r] === undefined) };
}
