/* State patches for phones: whatever changes, patching the old state gives exactly the new one. */
import { createRequire } from 'node:module';
import assert from 'node:assert';
import { patch } from '../public/js/diff.js';
const { diff } = createRequire(import.meta.url)('../server/diff.js');

const wire = (x) => JSON.parse(JSON.stringify(x));
const check = (a, b) => { const before = JSON.stringify(a); const p = diff(a, b); assert.deepStrictEqual(patch(a, p && wire(p)), b); assert.strictEqual(JSON.stringify(a), before, 'the old state is left alone'); return p; };
check({ a: 1, b: { c: [1, 2] } }, { a: 1, b: { c: [1, 3] } });
check({ a: 1, gone: 2 }, { a: 1, added: null });
check({ list: [1, 2, 3] }, { list: [1, 2] });
check({ x: null }, { x: { y: 1 } });
check({ x: { y: 1 } }, { x: null });
check({ v: { o: 1 } }, { v: { i: 2, q: 3, v: 4 } }); // names used by the patch format itself
assert.strictEqual(diff({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }), null);
const log = (from, to) => Array.from({ length: to - from }, (_, i) => ({ seq: from + i, t: `line ${from + i}` }));
const big = check({ log: log(0, 60) }, { log: log(3, 63) });
assert(JSON.stringify(big).length < 130, 'a log only sends its new lines');
check({ log: [] }, { log: log(0, 3) }); check({ log: log(0, 3) }, { log: [] }); check({ log: log(0, 3) }, { log: log(50, 53) });
// Random states.
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const value = (d) => { const r = rnd(); if (d <= 0 || r < 0.35) return [null, true, 'txt', Math.floor(rnd() * 9), ''][Math.floor(rnd() * 5)]; if (r < 0.6) return Array.from({ length: Math.floor(rnd() * 4) }, () => value(d - 1)); return Object.fromEntries(Array.from({ length: Math.floor(rnd() * 5) }, () => ['abcdoiqv'[Math.floor(rnd() * 8)], value(d - 1)])); };
const change = (x) => { if (x && typeof x === 'object' && rnd() < 0.8) { const y = Array.isArray(x) ? x.slice() : { ...x }; const k = Object.keys(y); if (k.length) { const i = k[Math.floor(rnd() * k.length)]; y[i] = change(y[i]); } return y; } return value(2); };
for (let i = 0; i < 20000; i++) { const a = { s: value(4) }; check(a, { s: change(a.s) }); }
console.log('OK: state patches (20,000 random changes) rebuild the exact state.');
