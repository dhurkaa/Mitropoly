'use strict';

/**
 * The licence texts of every package the game runs on, for the Legal pages. A build writes them to
 * THIRD_PARTY_LICENSES (scripts/build-public.js); without that file they are read from node_modules.
 */
const fs = require('fs');
const path = require('path');

const MIT = (who) => `Copyright (c) ${who}

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

const person = (p) => (typeof p === 'string' ? p : p && p.name) || '';

/** Every installed package that isn't only for development: [{ name, version, license, text }]. */
function packages(root) {
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  const out = new Map();
  for (const [where, info] of Object.entries(lock.packages)) {
    if (!where || info.dev) continue;
    const dir = path.join(root, where);
    if (!fs.existsSync(path.join(dir, 'package.json'))) continue; // optional, for another system
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const key = `${pkg.name}@${pkg.version}`;
    if (out.has(key)) continue;
    const license = typeof pkg.license === 'string' ? pkg.license : (pkg.license && pkg.license.type) || (pkg.licenses || []).map((l) => l.type).join(' OR ');
    const files = fs.readdirSync(dir).filter((f) => /^(licen[cs]e|notice|copying)/i.test(f) && fs.statSync(path.join(dir, f)).isFile()).sort();
    let text = files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n').trim()).join('\n\n');
    // Some packages only name their licence.
    if (!text && license === 'MIT') text = MIT(person(pkg.author) || person((pkg.contributors || pkg.maintainers || [])[0]) || `the authors of ${pkg.name}`);
    out.set(key, { name: pkg.name, version: pkg.version, license: license || '', text });
  }
  return [...out.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** One file, with packages that share the same text (Apache-2.0) listed above it once. */
function thirdParty(root) {
  const byText = new Map();
  packages(root).forEach((p) => { const k = p.text || `(${p.license}) The package has no licence file of its own.`; byText.set(k, [...(byText.get(k) || []), p]); });
  const line = '='.repeat(78);
  return `The open-source software this game is made with.\n\n${[...byText].map(([text, list]) => `${line}\n${list.map((p) => `${p.name} ${p.version} (${p.license})`).join('\n')}\n${line}\n\n${text}\n`).join('\n')}`;
}

module.exports = { packages, thirdParty };
