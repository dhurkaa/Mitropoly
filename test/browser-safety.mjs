/*
 * Looking after the players, in a real (headless) browser: the age question, the Legal pages, public lobbies,
 * lollipops, the rules for pictures, reporting and blocking, and deleting an account.
 * SHOTS=<folder> saves screenshots.
 */
import { startKit, sleep } from './browserKit.mjs';

const kit = await startKit('safety');
const { ok, until, emit } = kit;
setTimeout(() => { console.log('  ✗ stopped: too slow'); process.exit(1); }, 150000).unref();
const YEAR = new Date().getFullYear();
/** Somebody who was never here: the question about the age is still open. */
const NEW = `if (!sessionStorage.getItem('seen')) { localStorage.removeItem('makpub.born'); sessionStorage.setItem('seen', '1'); } localStorage.setItem('makpub.quality', 'potato'); localStorage.setItem('makpub.voiceLinesAsked', '1');`;
const press = (P, sel) => P(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) throw new Error('not there: ' + ${JSON.stringify(sel)}); if (b.disabled) throw new Error('switched off: ' + ${JSON.stringify(sel)}); b.click(); })()`);
const name = (P, n) => P(`(() => { const i = document.querySelector('#cz-name'); i.value = '${n}'; i.dispatchEvent(new Event('input')); })()`);
const born = async (P, y) => {
  await until(P, `Boolean(document.querySelector('#age-y'))`, 8000, 'the question');
  await P(`(() => { const m = document.querySelector('#age-m'), y = document.querySelector('#age-y'); m.value = '01'; y.value = '${y}'; y.onchange(); })()`);
  await press(P, '#ask-box [data-answer=go]'); await until(P, `Boolean(document.querySelector('#ask-box [data-answer=yes]'))`, 3000); await press(P, '#ask-box [data-answer=yes]');
};
const text = (P, sel) => P(`document.querySelector(${JSON.stringify(sel)}).innerText`);
const inClub = (P) => until(P, 'Boolean(__app.code && __app.world && __app.world.ready && __app.room)', 60000, 'the room');

try {
  const [A, K, T] = await Promise.all([kit.page('Ana', `${kit.BASE}/`, NEW), kit.page('Kid', `${kit.BASE}/`, NEW), kit.page('Teo', `${kit.BASE}/`, NEW)]);

  // ---- how old ----
  await until(A, `Boolean(document.querySelector('#age-y'))`, 8000); await sleep(500); await kit.shot(A, 'safety-age');
  ok(!/13|16/.test(await text(A, '#ask-box h2')) && !/\b1[36]\b/.test(await text(A, '#ask-box p')), 'the question does not say which answer opens the door');
  await A(`document.querySelector('#ask-box').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  ok(await A(`Boolean(document.querySelector('#age-y'))`), 'and Esc does not get past it');
  await born(K, YEAR - 11); await sleep(300);
  ok(/13 and over/.test(await text(K, '#ask-box')) && await K(`!document.querySelector('#ask-box button')`), 'an eleven-year-old stays outside');
  await K('setTimeout(() => location.reload(), 30)'); await sleep(1500); await until(K, `Boolean(document.querySelector('#ask-box'))`, 8000);
  ok(/13 and over/.test(await text(K, '#ask-box')), 'after a reload too');
  await Promise.all([born(A, 1990), born(T, YEAR - 14)]); await sleep(300);
  ok(await A(`!document.querySelector('#ask-box')`), 'a grown-up comes in');
  await A('window.__sent = []; const em = __app.socket.emit.bind(__app.socket); __app.socket.emit = (...a) => { __sent.push(a); return em(...a); }; 0');

  // ---- small print ----
  ok(/Simulated gambling for fun/.test(await text(A, '.mn-legal')), 'the start screen says that Maka is play money');
  for (const [k, look] of [['terms', /48 hours/], ['privacy', /record/i], ['credits', /Fredoka[\s\S]*Open-Meteo|Open-Meteo[\s\S]*Fredoka/]]) {
    await press(A, `.mn-legal [data-legal=${k}]`); await until(A, `Boolean(document.querySelector('#fullsheet .lg'))`, 4000); await sleep(700);
    ok(look.test(await text(A, '#fullsheet')), `Legal: ${k}`); await kit.shot(A, `safety-${k}`);
    if (k === 'credits') ok(await A(`document.querySelector('[data-doc="/legal/third-party"]').textContent.length > 50000`), 'with the licences of all the software');
    await A(`(document.querySelector('#fullsheet .x, #fullsheet [data-close]') || document.querySelector('#fullsheet button')).click()`); await sleep(300);
  }

  // ---- a picture ----
  await A(`document.querySelector('#tab-character').click()`); await A(`[...document.querySelectorAll('.cz-tab')].find((b) => /outfit/i.test(b.innerText)).click()`); await sleep(300);
  await press(A, '#cz-pick'); await until(A, `Boolean(document.querySelector('#pic-ok'))`, 3000, 'the rules for pictures'); await sleep(200); await kit.shot(A, 'safety-pictures');
  ok(await A(`document.querySelector('#ask-box [data-answer=yes]').disabled`), 'the rules for pictures come first, and have to be ticked');
  await press(A, '#ask-box [data-answer=no]'); ok(await A(`localStorage.getItem('makpub.pictureRules') === null`), 'saying no is no');

  // ---- a public lobby ----
  await A(`document.querySelector('#tab-play').click()`); await name(A, 'Ana'); await press(A, '#btn-create'); await until(A, `Boolean(document.querySelector('#h-go'))`, 5000);
  ok(await A(`document.querySelector('#h-public').value === 'private'`), 'a lobby is private unless you say so'); await kit.shot(A, 'safety-host');
  await A(`document.querySelector('#h-public').value = 'public'`); await press(A, '#h-go'); await inClub(A);
  const join = (await A('JSON.stringify(__sent.find((a) => a[0] === "create")[1])'));
  ok(JSON.parse(join).adult === true && !join.includes('1990'), 'the server hears "old enough", never the birthday');
  const code = await A('__app.code');
  await T(`document.querySelector('#tab-character').click(); document.querySelector('#tab-play').click()`); await name(T, 'Teo');
  await until(T, `Boolean(document.querySelector('#mn-open li'))`, 15000, 'the list of open lobbies').catch(() => {}); await kit.shot(T, 'safety-open');
  ok(await T(`!document.querySelector('#mn-open').classList.contains('hidden') && document.querySelectorAll('#mn-open li').length === 1`), 'it is under Open lobbies for everybody');
  await T(`document.querySelector('#mn-open li button').click()`); await inClub(T);
  ok(await T(`__app.code === '${code}'`), 'one press and you are in');

  // ---- under 16 ----
  ok(await T(`import('/js/sweets.js').then((m) => m.sweets.on)`) && !(await A(`import('/js/sweets.js').then((m) => m.sweets.on)`)), 'lollipops for a fourteen-year-old, cigarettes for a grown-up');
  ok(!(await T('Boolean(__app.voice && __app.voice.enabled)')), 'and no voice among strangers');

  // ---- report, block ----
  const tId = await T('__app.session.clientId');
  await T(`__app.socket.emit('chat', 'hello from Teo'), 0`); ok(await until(A, `document.documentElement.textContent.includes('hello from Teo')`, 5000).then(() => true, () => false), 'you read what somebody writes');
  await A(`__app.hud.onReport('${tId}'), 0`); await until(A, `Boolean(document.querySelector('#rp-why'))`, 4000, 'the report'); await sleep(200); await kit.shot(A, 'safety-report');
  await press(A, '#ask-box [data-answer=send]');
  ok(await until(A, `Boolean(JSON.parse(localStorage.getItem('makpub.blocked') || '{}')['${tId}'])`, 4000).then(() => true, () => false), 'reporting somebody can block them too');
  await T(`__app.socket.emit('chat', 'can you read this'), 0`); await sleep(700);
  ok(!(await A(`document.documentElement.textContent.includes('can you read this')`)), 'and then you no longer read them');
  await emit(A, 'sit', { table: 'blackjack', seat: 0 }); await sleep(1500);
  ok(await A(`!document.querySelector('#fun-note').classList.contains('hidden') && /no real-world value/.test(document.querySelector('#fun-note').innerText)`), 'the note is there at a table for Maka'); await kit.shot(A, 'safety-table');

  // ---- gone ----
  await T(`import('/js/legal.js').then((m) => { window.__legal = m; })`);
  await T('__app.leave ? 0 : 0'); await T('setTimeout(() => { location.href = "/"; }, 30)'); await sleep(1500); await until(T, `typeof __app === 'object' && __app.socket.connected && Boolean(document.querySelector('.mn-legal [data-legal=privacy]'))`, 15000);
  await press(T, '.mn-legal [data-legal=privacy]'); await until(T, `Boolean(document.querySelector('[data-delete-account]'))`, 4000); await press(T, '[data-delete-account]');
  await until(T, `Boolean(document.querySelector('#del-sure'))`, 3000);
  ok(await T(`document.querySelector('#del-go').disabled`), 'deleting an account has to be meant');
  await T(`(() => { const i = document.querySelector('#del-sure'); i.value = 'DELETE'; i.oninput({ target: i }); })()`); await sleep(200); await kit.shot(T, 'safety-delete'); await press(T, '#del-go');
  ok(await until(T, `/Everything is deleted/.test((document.querySelector('#ask-box') || {}).innerText || '')`, 6000).then(() => true, () => false), 'and then everything is deleted', await T(`(document.querySelector('#ask-box') || {}).innerText`));
  ok(!(await T(`Object.values(localStorage).join().includes('${tId}')`)), 'on the device too');
  ok(await until(A, `!__app.room.players.some((p) => p.id === '${tId}' && p.connected)`, 8000).then(() => true, () => false), 'and they are out of the lobby');
} catch (e) { kit.failed = true; console.log(`  ✗ stopped: ${e.message}`); }
const real = [...new Set(kit.problems)].filter((p) => !/GPU stall|GL Driver Message|ERR_CONNECTION_REFUSED|Failed to load resource/.test(p));
ok(real.length === 0, 'no errors in the browser', `\n    ${real.slice(0, 5).join('\n    ').slice(0, 1500)}`);
kit.finish('safety');
