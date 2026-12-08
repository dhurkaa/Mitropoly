'use strict';

/**
 * Okey tiles and hand checking. Shared: the server's Okey engine uses it to decide finishes, and the
 * browser loads the same file (as /shared/okeyRules.js) for the rack buttons and red highlights.
 * No requires: it must run in both places.
 *
 * 106 tiles: 4 colours × 1–13 × 2 copies (ids 0–103) + 2 fake okeys (104, 105).
 * The okey (wild) is the tile one above the face-up indicator, same colour (13 → 1). The two real
 * okey tiles are wild; the fake okeys are not: they count as the okey's colour and number.
 */

const COLORS = ['yellow', 'blue', 'black', 'red'];
const TILE_COUNT = 106;
const FAKE = [104, 105];

function tile(id) {
  if (id === 104 || id === 105) return { id, c: -1, n: 0, fake: true };
  const k = id % 52;
  return { id, c: Math.floor(k / 13), n: (k % 13) + 1, fake: false };
}

/** The okey for this indicator: { c, n }. */
function okeyOf(indicatorId) {
  const t = tile(indicatorId);
  return { c: t.c, n: (t.n % 13) + 1 };
}

const isWild = (id, okey) => { const t = tile(id); return !t.fake && t.c === okey.c && t.n === okey.n; };
/** Colour and number a tile counts as (fake okeys take the okey's). */
function valueOf(id, okey) {
  const t = tile(id);
  return t.fake ? { c: okey.c, n: okey.n } : { c: t.c, n: t.n };
}
const sameFace = (a, b) => { const x = tile(a); const y = tile(b); return x.fake === y.fake && x.c === y.c && x.n === y.n; };

/** 3 or 4 tiles, same number, all different colours (okeys fill in). */
function isSet(ids, okey) {
  if (ids.length < 3 || ids.length > 4) return false;
  const real = ids.filter((id) => !isWild(id, okey)).map((id) => valueOf(id, okey));
  if (!real.length) return true;
  if (real.some((v) => v.n !== real[0].n)) return false;
  return new Set(real.map((v) => v.c)).size === real.length;
}

/**
 * 3+ consecutive numbers in one colour (okeys fill in). 1 may follow 13 (12-13-1) but the run
 * can't go on past it (13-1-2 is not a run): numbers live on positions 1..14, where 14 is "1 after 13".
 */
function isRun(ids, okey) {
  const L = ids.length;
  if (L < 3 || L > 14) return false;
  const real = ids.filter((id) => !isWild(id, okey)).map((id) => valueOf(id, okey));
  if (!real.length) return true;
  if (real.some((v) => v.c !== real[0].c)) return false;
  const ones = real.filter((v) => v.n === 1).length;
  const others = real.filter((v) => v.n !== 1).map((v) => v.n);
  // Each 1 sits at position 1 or 14 (two 1s: one of each).
  const options = ones === 0 ? [[]] : ones === 1 ? [[1], [14]] : ones === 2 ? [[1, 14]] : [];
  return options.some((pos) => {
    const all = [...others, ...pos].sort((a, b) => a - b);
    for (let i = 1; i < all.length; i++) if (all[i] === all[i - 1]) return false;
    const lo = all[0];
    const hi = all[all.length - 1];
    if (hi - lo + 1 > L) return false;
    // A window of L positions inside 1..14 that holds them all.
    const start = Math.max(1, hi - L + 1);
    return start <= lo && start + L - 1 <= 14;
  });
}

/** Two tiles that are the same (colour and number), or an okey with anything. */
function isPair(ids, okey) {
  if (ids.length !== 2) return false;
  if (ids.some((id) => isWild(id, okey))) return true;
  const [a, b] = ids.map((id) => valueOf(id, okey));
  return a.c === b.c && a.n === b.n;
}

const groupKind = (ids, okey) => (isRun(ids, okey) ? 'run' : isSet(ids, okey) ? 'set' : null);

/**
 * Check a finished hand laid out in groups (as on the rack: tiles separated by gaps).
 * Returns { ok, kind: 'normal' | 'pairs', bad: [indexes of the wrong groups] }.
 */
function checkHand(groups, okey) {
  const count = groups.reduce((n, g) => n + g.length, 0);
  if (count !== 14) return { ok: false, kind: null, bad: groups.map((_, i) => i), error: `A finished hand has 14 tiles (you laid out ${count})` };
  if (groups.length === 7 && groups.every((g) => g.length === 2)) {
    const bad = groups.map((g, i) => (isPair(g, okey) ? -1 : i)).filter((i) => i >= 0);
    return bad.length ? { ok: false, kind: 'pairs', bad, error: 'Every pair must be two identical tiles' } : { ok: true, kind: 'pairs', bad: [] };
  }
  const bad = groups.map((g, i) => (groupKind(g, okey) ? -1 : i)).filter((i) => i >= 0);
  return bad.length ? { ok: false, kind: 'normal', bad, error: 'Every group must be a run or a set of 3 or more' } : { ok: true, kind: 'normal', bad: [] };
}

/** Split a rack row layout (tile ids and nulls for gaps) into groups. */
function groupsOfRow(row) {
  const out = [];
  let cur = [];
  row.forEach((id) => {
    if (id === null || id === undefined) { if (cur.length) out.push(cur); cur = []; } else cur.push(id);
  });
  if (cur.length) out.push(cur);
  return out;
}

// ---------------- automatic arranging (rack buttons) ----------------
const sortKey = (id, okey) => { const v = valueOf(id, okey); return v.c * 20 + v.n; };

/**
 * Best split of the tiles into runs and sets (most tiles used). Returns { groups, rest }.
 * Small search: a rack has at most 15 tiles and 2 okeys.
 */
function arrangeRuns(ids, okey) {
  const wilds = ids.filter((id) => isWild(id, okey));
  const real = ids.filter((id) => !isWild(id, okey)).sort((a, b) => sortKey(a, okey) - sortKey(b, okey));
  let best = { used: -1, groups: [], rest: [] };
  const memo = new Set();

  function search(left, w, groups, rest) {
    const key = `${left.join(',')}|${w}|${rest.length}`; // decides how many tiles are used so far
    if (memo.has(key)) return;
    memo.add(key);
    const used = groups.reduce((n, g) => n + g.length, 0);
    if (used + left.length + w <= best.used) return; // can't beat the best
    if (!left.length) {
      if (used > best.used) best = { used, groups: groups.map((g) => [...g]), rest: [...rest], wildsLeft: w };
      return;
    }
    const t = left[0];
    const tv = valueOf(t, okey);
    const others = left.slice(1);
    // Runs containing t (t is the lowest of its colour that's left; lower spots are okeys).
    const positions = tv.n === 1 ? [1, 14] : [tv.n];
    positions.forEach((p) => {
      for (let start = p === 14 ? 1 : Math.max(1, p - w); start <= p; start++) {
        let pool = [...others];
        let wl = w;
        const group = [];
        const take = (need) => {
          const idx = pool.findIndex((id) => { const v = valueOf(id, okey); return v.c === tv.c && v.n === need; });
          if (idx >= 0) { group.push(pool[idx]); pool = pool.filter((_, i) => i !== idx); return true; }
          if (wl > 0) { group.push('W'); wl -= 1; return true; }
          return false;
        };
        // Below t: only possible with okeys, or real tiles when t is a 1 played after 13.
        let ok = true;
        for (let k = start; k < p && ok; k++) ok = take(k);
        if (!ok) continue;
        group.push(t);
        if (group.length >= 3 && group[group.length - 1] !== 'W') search(pool, wl, [...groups, [...group]], rest);
        for (let k = p + 1; k <= 14; k++) {
          if (!take(k === 14 ? 1 : k)) break;
          // Stop here (trailing okeys are better kept for later groups).
          if (group.length >= 3 && group[group.length - 1] !== 'W') search(pool, wl, [...groups, [...group]], rest);
        }
        if (group.length >= 3 && group[group.length - 1] === 'W') search(pool, wl, [...groups, [...group]], rest);
      }
    });
    // Sets containing t.
    const sameN = others.filter((id) => { const v = valueOf(id, okey); return v.n === tv.n && v.c !== tv.c; });
    const byColor = new Map();
    sameN.forEach((id) => { const c = valueOf(id, okey).c; if (!byColor.has(c)) byColor.set(c, id); });
    const cands = [...byColor.values()];
    const subsets = [];
    for (let mask = 0; mask < 1 << cands.length; mask++) subsets.push(cands.filter((_, i) => mask & (1 << i)));
    subsets.forEach((sub) => {
      for (let wu = 0; wu <= w; wu++) {
        const size = 1 + sub.length + wu;
        if (size < 3 || size > 4) continue;
        const pool = others.filter((id) => !sub.includes(id));
        search(pool, w - wu, [...groups, [t, ...sub, ...Array(wu).fill('W')]], rest);
      }
    });
    // Or leave t out.
    search(others, w, groups, [...rest, t]);
  }
  search(real, wilds.length, [], []);
  // Put the real okey tiles where the placeholders are.
  const pool = [...wilds];
  const groups = best.groups.map((g) => g.map((x) => (x === 'W' ? pool.shift() : x)));
  return { groups, rest: [...best.rest, ...pool] };
}

/** Identical tiles side by side; okeys complete leftover singles. Returns { groups, rest }. */
function arrangePairs(ids, okey) {
  const wilds = ids.filter((id) => isWild(id, okey));
  const real = ids.filter((id) => !isWild(id, okey)).sort((a, b) => sortKey(a, okey) - sortKey(b, okey));
  const groups = [];
  const singles = [];
  for (let i = 0; i < real.length; i++) {
    const a = valueOf(real[i], okey);
    const b = i + 1 < real.length ? valueOf(real[i + 1], okey) : null;
    if (b && a.c === b.c && a.n === b.n) { groups.push([real[i], real[i + 1]]); i++; } else singles.push(real[i]);
  }
  const pool = [...wilds];
  const rest = [];
  singles.forEach((id) => { if (pool.length) groups.push([id, pool.shift()]); else rest.push(id); });
  if (pool.length === 2) groups.push([pool.shift(), pool.shift()]);
  return { groups, rest: [...rest, ...pool] };
}

/** Lay groups out on a 2-row rack (gaps between groups), leftovers at the end. */
function layoutRack({ groups, rest }, rowLen = 15) {
  const rows = [Array(rowLen).fill(null), Array(rowLen).fill(null)];
  let r = 0;
  let c = 0;
  const place = (list) => {
    if (c + list.length > rowLen && r === 0) { r = 1; c = 0; }
    list.forEach((id) => {
      if (c >= rowLen) { if (r === 0) { r = 1; c = 0; } else return; }
      rows[r][c++] = id;
    });
    c += 1;
  };
  groups.forEach(place);
  if (rest.length) {
    // Leftovers go together, sorted, wherever they fit.
    rest.forEach((id) => {
      if (c >= rowLen && r === 0) { r = 1; c = 0; }
      if (c < rowLen) rows[r][c++] = id;
      else {
        const free = rows[0].indexOf(null) >= 0 ? [0, rows[0].indexOf(null)] : [1, rows[1].indexOf(null)];
        if (free[1] >= 0) rows[free[0]][free[1]] = id;
      }
    });
  }
  return rows;
}

module.exports = {
  COLORS, TILE_COUNT, FAKE, tile, okeyOf, isWild, valueOf, sameFace,
  isSet, isRun, isPair, groupKind, checkHand, groupsOfRow, arrangeRuns, arrangePairs, layoutRack,
};
