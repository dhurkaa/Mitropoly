'use strict';
/**
 * `npm test`: every node suite, a few at a time (each has its own temporary files). Prints a suite's
 * output only when it fails; `npm test -- -v` prints everything, `npm test -- okey pool` runs just those.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

/** Needs a browser or a database, or only holds helpers. */
const NOT_HERE = /^(all\.js|database\.js|helpers\.js|wire\.js|browser.*|mobile\.mjs|phone.*\.mjs|clubPlay\.mjs)$/;
const SLOW = ['simulate.js', 'okey.js', 'pool.js', 'venue.mjs', 'poker.js'];
const args = process.argv.slice(2);
const loud = args.includes('-v');
const only = args.filter((a) => a !== '-v');
const suites = fs.readdirSync(__dirname).filter((f) => /\.m?js$/.test(f) && !NOT_HERE.test(f) && (!only.length || only.some((o) => f.startsWith(o))));
/** The long ones come in parts that don't depend on each other: [file, part]. */
const PARTS = { 'simulate.js': require('./simulate').PARTS, 'okey.js': 5 };
const jobs = suites.flatMap((f) => (PARTS[f] ? Array.from({ length: PARTS[f] }, (_, i) => [f, String(i + 1)]) : [[f]]))
  .sort((a, b) => Number(SLOW.includes(b[0])) - Number(SLOW.includes(a[0]))); // the slow ones first
const AT_ONCE = Math.max(1, Math.min(6, Math.floor(os.cpus().length / 2)));

const run = ([file, part]) => new Promise((done) => {
  const t0 = Date.now();
  let out = '';
  const p = spawn(process.execPath, [path.join(__dirname, file), ...(part ? [part] : [])], { cwd: path.join(__dirname, '..') });
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { out += d; });
  p.on('close', (code) => {
    const s = ((Date.now() - t0) / 1000).toFixed(1);
    console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${file}${part ? ` part ${part}` : ''} (${s} s)`);
    if (code !== 0 || loud) console.log(out.trimEnd().replace(/^/gm, '     '));
    done(code === 0 ? null : part ? `${file} ${part}` : file);
  });
});

(async () => {
  const queue = [...jobs];
  const failed = [];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (queue.length) { const bad = await run(queue.shift()); if (bad) failed.push(bad); }
  }));
  console.log(failed.length ? `\n${failed.length} of ${jobs.length} runs failed: ${failed.join(', ')}` : `\nAll ${suites.length} suites passed.`);
  process.exit(failed.length || !suites.length ? 1 : 0);
})();
