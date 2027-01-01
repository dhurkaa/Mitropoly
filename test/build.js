'use strict';
/* The public build: nothing banned in it, every asset listed, no Friends Pack, and it runs on its own. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { build, check, friends } = require('../scripts/build-public');

const ROOT = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'makpub-build-'));
const out = path.join(tmp, 'public-build');

(async () => {
  assert.deepStrictEqual(build(out), [], 'the build is fit for the public');
  for (const f of ['friends-pack', 'test', 'docs', 'scripts', 'data', '.env', 'CLAUDE.md', 'server/legacy.js', 'server/friends-pack']) assert(!fs.existsSync(path.join(out, f)), `${f} stays out`);
  const third = fs.readFileSync(path.join(out, 'THIRD_PARTY_LICENSES'), 'utf8');
  for (const p of ['three', 'socket.io', 'express', '@prisma/client']) assert(new RegExp(`^${p.replace(/[.]/g, '\\.')} \\d`, 'm').test(third), `${p} has its licence in it`);
  // The names are only on the owner's computer: the folder isn't in the repository.
  const names = friends();
  if (fs.existsSync(path.join(ROOT, 'friends-pack'))) assert(names.length > 20, 'the names of the group are looked for');

  // Each kind of mistake is found. (Put together here, so that the words themselves stand nowhere.)
  const bad = (file, text, what) => {
    const f = path.join(out, file);
    const before = fs.existsSync(f) ? fs.readFileSync(f) : null;
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
    const wrong = check(out, undefined, [file]);
    assert(wrong.some((w) => w.startsWith(file)), `${what} is found (${JSON.stringify(wrong)})`);
    if (before) fs.writeFileSync(f, before); else fs.rmSync(f);
  };
  const blocked = require('../server/words').LIST.filter((w) => w.section === 'classic').map((w) => w.word);
  blocked.forEach((w) => bad('store/x.md', `About ${w === 'opoly' ? `mitr${w}` : w}.`, w));
  bad('public/js/x.js', `const ${['mono', 'polyTable'].join('')} = 1;`, 'a word inside a name in the code');
  bad('server/x.js', `// ${['revol', 'ver'].join('')}`, 'a gun');
  if (names.length) bad('public/js/x.js', `say('${names[0].word} wins')`, "a friend's name");
  bad(`public/js/${['mono', 'poly'].join('')}.js`, '', 'the name of a file');
  bad('public/icons/new.png', 'x', 'an asset without a licence');
  bad('friends-pack/x.json', '{}', 'the Friends Pack');
  fs.renameSync(path.join(out, 'public/icons/icon-192.png'), path.join(tmp, 'i.png'));
  assert(check(out).some((w) => w.includes('icon-192.png')), 'a listed asset that is gone is found');
  fs.renameSync(path.join(tmp, 'i.png'), path.join(out, 'public/icons/icon-192.png'));
  assert.deepStrictEqual(check(out), []);

  // It starts from its own folder, with the packages of this one.
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(out, 'node_modules'), 'junction');
  const port = 20000 + (process.pid % 20000);
  const p = spawn(process.execPath, ['server/index.js'], { cwd: out, env: { ...process.env, PORT: String(port), DATA_FILE: path.join(tmp, 'players.json'), DATABASE_URL: '', WEATHER: 'off', PUBLIC_BUILD: '' } });
  let log = '';
  p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; });
  try {
    let home = null;
    for (let i = 0; i < 100 && !home; i++) { await new Promise((r) => setTimeout(r, 100)); home = await fetch(`http://127.0.0.1:${port}/`).then((r) => r.text()).catch(() => null); }
    assert(home, `the public build starts: ${log}`);
    assert(/<title>MakPub/.test(home), 'and says its name');
    for (const u of ['/legal/assets', '/legal/third-party', '/shared/names.js', '/js/main.js', '/vendor/three/three.module.js', '/sw.js']) assert.strictEqual((await fetch(`http://127.0.0.1:${port}${u}`)).status, 200, u);
    // What the browser is really sent, with the names filled in.
    const { findBlocked } = require('../server/words');
    for (const u of ['/', '/manifest.webmanifest', '/shared/names.js', '/shared/boards.js', '/shared/progressData.js', '/shared/looks.js']) assert.deepStrictEqual(findBlocked(await (await fetch(`http://127.0.0.1:${port}${u}`)).text()), [], u);
  } finally {
    p.kill();
    await new Promise((r) => (p.exitCode !== null || p.signalCode ? r() : p.on('exit', r)));
    fs.unlinkSync(path.join(out, 'node_modules')); // the link only, never what it points to
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log('OK: the public build (banned words, names, assets, licences, the Friends Pack stays out, it runs by itself)');
})().catch((e) => { console.error(e); process.exit(1); });
