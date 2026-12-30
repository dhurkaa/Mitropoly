'use strict';

/**
 * Small state patches for players on mobile data: instead of the whole table after every action,
 * they get only what changed. public/js/diff.js applies them (same format, keep both in step).
 *
 *   { v }            replace the value
 *   { o, d }         object: patches per key, deleted keys
 *   { i }            array of the same length: patches per index
 *   { q, a }         event / log list (items with a growing `seq`): drop q from the front, append a
 *   null             nothing changed
 */
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isLog = (a) => a.length > 0 && a.every((x) => isObj(x) && Number.isFinite(x.seq));

function diff(a, b) {
  if (a === b) return null;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (isLog(b) && (a.length === 0 || isLog(a))) {
      const drop = a.length ? a.findIndex((x) => x.seq === b[0].seq) : 0;
      if (drop < 0) return { v: b };
      const kept = a.length - drop;
      if (kept > b.length || a.slice(drop).some((x, i) => x.seq !== b[i].seq)) return { v: b };
      if (kept === b.length && drop === 0) return null;
      return { q: drop, a: b.slice(kept) };
    }
    if (a.length !== b.length) return { v: b };
    const i = {};
    b.forEach((x, k) => { const p = diff(a[k], x); if (p) i[k] = p; });
    return Object.keys(i).length ? { i } : null;
  }
  if (isObj(a) && isObj(b)) {
    const o = {};
    Object.keys(b).forEach((k) => {
      const p = k in a ? diff(a[k], b[k]) : { v: b[k] };
      if (p) o[k] = p;
    });
    const d = Object.keys(a).filter((k) => !(k in b));
    if (!d.length && !Object.keys(o).length) return null;
    return d.length ? { o, d } : { o };
  }
  return { v: b };
}

/**
 * Send `state` to one socket. Sockets that asked for diffs get a patch against the last state
 * they were sent (Socket.IO delivers in order, and a new connection starts with a full state).
 */
function sendState(socket, name, state) {
  if (!socket.data.diffs) { socket.emit(name, state); return; }
  const base = socket.data.base || (socket.data.base = {});
  const next = JSON.parse(JSON.stringify(state === undefined ? null : state));
  const prev = base[name];
  base[name] = next;
  if (!prev || !next) { socket.emit(name, next); return; }
  const patch = diff(prev, next);
  if (patch) socket.emit(`${name}~`, patch);
}

module.exports = { diff, sendState };
