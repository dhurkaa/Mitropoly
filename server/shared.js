'use strict';

/**
 * Rule and name files the browser uses as well (dart scoring, Okey hand checks, boards…): the same
 * CommonJS files the server runs, served as one ES module each at /shared/<file>, together with
 * whatever they require. The server and the players can never disagree.
 */
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, 'game');
/** What a browser may ask for. Files these require come along inside them. */
const SHARED = ['names', 'boards', 'dartsBoard', 'okeyRules', 'roomSpots', 'poolPhysics', 'progressData', 'looks'];

/** Every file needed for `name`, itself last. */
function filesOf(name, found = new Set()) {
  if (found.has(name)) return found;
  const src = fs.readFileSync(path.join(DIR, `${name}.js`), 'utf8');
  for (const m of src.matchAll(/require\('\.\/([\w-]+)'\)/g)) filesOf(m[1], found);
  found.add(name);
  return found;
}

const cache = new Map();
/** The ES module for "/shared/boards.js", or null if there is no such file to share. */
function sharedModule(file) {
  const name = String(file).replace(/\.js$/, '');
  if (!SHARED.includes(name) || file !== `${name}.js`) return null;
  if (!cache.has(name)) {
    const defs = [...filesOf(name)].map((f) => `${JSON.stringify(`./${f}`)}: (module, exports, require) => {\n${fs.readFileSync(path.join(DIR, `${f}.js`), 'utf8')}\n}`);
    cache.set(name, `const __defs = {
${defs.join(',\n')}
};
const __mods = {};
function require(name) {
  if (!__mods[name]) { const module = { exports: {} }; __mods[name] = module; __defs[name](module, module.exports, require); }
  return __mods[name].exports;
}
export default require(${JSON.stringify(`./${name}`)});
`);
  }
  return cache.get(name);
}

/** [{ url, file }]: for the service worker's list (a module made of several files counts a change in any of them). */
const sharedFiles = () => SHARED.flatMap((name) => [...filesOf(name)].map((f) => ({ url: `/shared/${name}.js`, file: path.join(DIR, `${f}.js`) })));

module.exports = { SHARED, sharedModule, sharedFiles };
