'use strict';

/**
 * `npm run build:public [-- <folder>]`: a copy of the game that may be given to anybody, in dist/public.
 *
 * It copies only what the game needs to run, writes THIRD_PARTY_LICENSES, and then looks through the
 * copy. It stops with an error, and removes the copy, if it finds
 *   - a word from server/blocked-words.txt (other people's games and brands) or from ALSO below,
 *   - a name of somebody from our group (friends-pack/names.txt), or anything of the Friends Pack,
 *   - a file that isn't program text and isn't listed in ASSETS_LICENSES.md,
 *   - a package without a licence text.
 * What is uploaded afterwards is up to you; this script sends nothing anywhere.
 */
const fs = require('fs');
const path = require('path');
const { packages, thirdParty } = require('../server/licenses');
const { LIST, plain, parse } = require('../server/words');

const ROOT = path.join(__dirname, '..');
/** All there is in a public build. */
const TAKE = ['ASSETS_LICENSES.md', 'README.md', '.env.example', 'package.json', 'package-lock.json', 'prisma', 'public', 'server', 'store'];
/** Ours only: the old names that wallets were saved under (see server/old.js). */
const LEAVE = new Set(['server/legacy.js']);
/** Text, by the end of the name. Everything else is an asset and needs its licence. */
const TEXT = /\.(js|mjs|json|css|html|md|txt|prisma|webmanifest|example)$|^THIRD_PARTY_LICENSES$/;
/** Found inside longer words as well: names of files, variables and keys. */
const ALSO = ['monopol', 'hasbro', 'opoly', 'spyfall', 'liarsbar', 'okeyplus', 'revolver', 'communitychest', 'freeparking', 'gotojail'];
/** Blocked in names of boards and lobbies, but the help has to say which phone it means. */
const DEVICES = new Set(['iPhone']);
/** May hold blocked words: the filter's own list, and licence texts, which must stay word for word. */
const EXEMPT = new Set(['server/blocked-words.txt', 'THIRD_PARTY_LICENSES', 'public/fonts/OFL-Fredoka.txt', 'public/fonts/OFL-GochiHand.txt', 'public/fonts/OFL-Inter.txt']);

function filesIn(dir, base = '') {
  return fs.readdirSync(path.join(dir, base), { withFileTypes: true }).flatMap((e) => {
    const rel = base ? `${base}/${e.name}` : e.name;
    return e.isDirectory() ? filesIn(dir, rel) : [rel];
  });
}

/** Names of our group, if the pack is on this computer (it isn't in Git): whole words only, because some are also parts of ordinary ones. */
function friends(root = ROOT) {
  try { return parse(fs.readFileSync(path.join(root, 'friends-pack', 'names.txt'), 'utf8')); } catch (err) { if (err.code === 'ENOENT') return []; throw err; }
}

/** What is wrong with a build in `dir`, as lines of text. An empty list is a good build. `only`: look inside just these files. */
function check(dir, names = friends(), only = null) {
  const wrong = [];
  const files = filesIn(dir);
  const listed = fs.existsSync(path.join(dir, 'ASSETS_LICENSES.md')) ? new Set([...fs.readFileSync(path.join(dir, 'ASSETS_LICENSES.md'), 'utf8').matchAll(/`([^`\s]+)`/g)].map((m) => m[1])) : null;
  if (!listed) wrong.push('ASSETS_LICENSES.md is missing');
  if (!files.includes('THIRD_PARTY_LICENSES')) wrong.push('THIRD_PARTY_LICENSES is missing');
  const words = (text) => {
    const t = plain(text);
    const close = t.replace(/[^a-z0-9]+/g, '');
    return [...new Set([...[...LIST, ...names].filter((w) => !DEVICES.has(w.word) && w.re.test(t)).map((w) => w.word), ...ALSO.filter((w) => (w.length > 7 ? close : t).includes(w))])];
  };
  for (const f of only || files) {
    if (/(^|\/)friends-pack(\/|$)/.test(f) || LEAVE.has(f)) wrong.push(`${f}: belongs to us and not in a public build`);
    words(f).forEach((w) => wrong.push(`${f}: "${w}" in the name of the file`));
    if (!TEXT.test(f)) { if (listed && !listed.has(f.replace(/^public\//, ''))) wrong.push(`${f}: not in ASSETS_LICENSES.md`); continue; }
    if (EXEMPT.has(f)) continue;
    fs.readFileSync(path.join(dir, f), 'utf8').split('\n').forEach((line, i) => words(line).forEach((w) => wrong.push(`${f}:${i + 1}: "${w}"`)));
  }
  // And the other way round: nothing is credited that isn't there.
  if (listed) for (const a of listed) if (/^(fonts|icons)\//.test(a) && !files.includes(`public/${a}`)) wrong.push(`ASSETS_LICENSES.md: ${a} isn't in the build`);
  return wrong;
}

function build(out) {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  for (const t of TAKE) fs.cpSync(path.join(ROOT, t), path.join(out, t), { recursive: true, filter: (src) => !LEAVE.has(path.relative(ROOT, src).replace(/\\/g, '/')) });
  // The tests and this script stay here, so the commands for them do too.
  const pkg = JSON.parse(fs.readFileSync(path.join(out, 'package.json'), 'utf8'));
  for (const k of Object.keys(pkg.scripts)) if (/^(test|build)/.test(k)) delete pkg.scripts[k];
  fs.writeFileSync(path.join(out, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);
  fs.writeFileSync(path.join(out, 'THIRD_PARTY_LICENSES'), thirdParty(ROOT));
  const bare = packages(ROOT).filter((p) => !p.text).map((p) => `${p.name} ${p.version}: no licence text`);
  return [...check(out), ...bare];
}

module.exports = { build, check, friends, ALSO };

if (require.main === module) {
  const out = path.resolve(process.argv[2] || path.join(ROOT, 'dist', 'public'));
  // Everything in the folder is replaced: never somebody's own files.
  if (fs.existsSync(out) && fs.readdirSync(out).length && !fs.existsSync(path.join(out, 'THIRD_PARTY_LICENSES'))) {
    console.error(`${out} is not an earlier build. Choose an empty folder.`);
    process.exit(1);
  }
  const wrong = build(out);
  if (wrong.length) {
    console.error(`Not fit for the public:\n  ${wrong.slice(0, 60).join('\n  ')}${wrong.length > 60 ? `\n  … and ${wrong.length - 60} more` : ''}`);
    fs.rmSync(out, { recursive: true, force: true });
    process.exit(1);
  }
  console.log(`Ready: ${out} (${filesIn(out).length} files).`);
  if (!friends().length) console.log('There is no friends-pack/names.txt here, so real names were not looked for.');
  if (!process.env.CONTACT_EMAIL) console.log('Remember to set CONTACT_EMAIL on the server: the Terms of Use need an address for complaints.');
}
