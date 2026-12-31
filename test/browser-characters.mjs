/*
 * Characters from a picture, in the real game with a pretend 3D service: the whole player flow
 * (upload → steps → turntable → use it), what others see, first-person arms, the host's switch,
 * "Show as default character", "Match my colours", and the phone's cheaper models.
 */
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { startKit, sleep, ROOT } from './browserKit.mjs';
import { samplePicture } from './sampleRigs.mjs';

const kit = await startKit('characters', { IMG3D_PROVIDER: 'mock', MOCK_DELAY: '120', CHARACTER_TEST_VISION: join(ROOT, 'test', 'fakeVision.mjs') });
const { ok, until, emit, shot, front } = kit;
const picture = `data:image/png;base64,${Buffer.from(await samplePicture({})).toString('base64')}`;
const profile = (name) => `if (!localStorage['mitropoly.profile']) localStorage['mitropoly.profile'] = JSON.stringify({ name: '${name}' });`;

try {
  const key = /PROFILE_KEY = '([^']+)'/.exec(readFileSync(join(ROOT, 'public/js/customizer.js'), 'utf8'))[1];
  const setup = (n) => profile(n).replaceAll('mitropoly.profile', key);
  const A = await kit.page('Ana', `${kit.BASE}/?noauto`, setup('Ana'));
  await front(A);
  console.log('Upload and generate');
  const tab = (P, id) => P(`document.querySelector('.cz-tab[data-tab="${id}"]').click()`);
  const give = (P, sel, data) => P(`(async () => { const b = await (await fetch(${JSON.stringify(data)})).blob(); const t = new DataTransfer(); t.items.add(new File([b], 'me.png', { type: 'image/png' })); const i = document.querySelector('${sel}'); i.files = t.files; i.dispatchEvent(new Event('change')); })()`);
  await tab(A, 'picture');
  await until(A, "Boolean(document.querySelector('.pc-slots'))");
  ok(await A("document.querySelectorAll('.pc-tip').length === 4 && document.querySelector('#pc-go').disabled"), 'tips are shown, and Generate waits for a picture and the rights box');
  await give(A, '[data-pic=front]', picture);
  await until(A, "Boolean(document.querySelector('.pc-slot.has'))");
  ok(await A("document.querySelector('#pc-go').disabled"), 'a picture alone is not enough');
  await A("document.querySelector('#pc-rights').click()");
  await shot(A, 'c1-upload');
  await A("window.__steps = []; __app.socket.on('characterJob', (j) => __steps.push(j.state + ':' + j.step + ':' + j.pct)); document.querySelector('#pc-go').click()");
  await until(A, "Boolean(document.querySelector('.pc-steps li'))");
  await shot(A, 'c2-steps');
  await tab(A, 'body');
  ok(await A("!document.querySelector('#char-chip').classList.contains('hidden')"), 'elsewhere, a small chip shows the progress');
  await tab(A, 'picture');
  await until(A, "Boolean(document.querySelector('.pc-result'))", 60000, 'the result');
  const steps = await A('__steps');
  const pcts = steps.map((s) => Number(s.split(':')[2]));
  ok(['prepare', 'model', 'paint', 'rig', 'test'].every((k) => steps.some((s) => s.includes(`:${k}:`))) && pcts.every((v, i) => !i || v >= pcts[i - 1]), 'every step is reported, and the bar never goes back', steps.join(' '));
  await until(A, '__app.menuStage.avatar.model && __app.menuStage.avatar.model.fade >= 1', 20000, 'the model on the turntable');
  await sleep(600);
  await shot(A, 'c3-result');
  for (const t of ['walk', 'sit', 'drink', 'smoke']) {
    await A(`document.querySelector('[data-test=${t}]').click()`);
    await sleep(t === 'drink' || t === 'smoke' ? 1900 : 900);
    ok(await A(`__app.menuStage.show?.name === '${t}'`), `test button: ${t}`);
    await shot(A, `c4-${t}`);
  }
  await until(A, '__app.pictures.data.characters[0].thumb', 15000, 'the small picture for the list');
  const id = await A('__app.pictures.data.characters[0].id');
  await A("document.querySelector('.pc-result [data-use]').click()");
  await until(A, `__app.profile.character === '${id}'`);
  await A("(() => { const h = document.querySelector('#pc-height'); h.value = 1.1; h.dispatchEvent(new Event('input')); })()");
  await until(A, '__app.menuStage.avatar.model.info.height === 1.1');
  await sleep(700);
  await shot(A, 'c5-mine');

  console.log('In the room');
  const code = await A("new Promise((r) => { document.querySelector('#btn-create').click(); document.querySelector('#h-go').click(); const t = setInterval(() => { if (__app.code) { clearInterval(t); r(__app.code); } }, 100); })");
  const B = await kit.page('Ben', `${kit.BASE}/?room=${code}`, setup('Ben'));
  await B("document.querySelector('#btn-join').click()");
  await until(B, 'Boolean(__app.world && __app.room)', 20000);
  const [a, b] = [await A('__app.session.clientId'), await B('__app.session.clientId')];
  await A(`__app.world.me.x = 0.6; __app.world.me.z = 5.4; __app.world.me.yaw = Math.PI / 2;`);
  await front(B);
  ok(await B(`Boolean(__app.world.players.get('${a}'))`), 'Ana is there while her character still loads');
  await until(B, `__app.world.players.get('${a}').avatar.model?.fade >= 1`, 30000, 'Ben sees the model');
  ok(await B(`(() => { const v = __app.world.players.get('${a}').avatar; return v.model.info.height === 1.1 && !v.body?.visible; })()`), 'Ben sees the same character, at the chosen height, instead of the caricature');
  await B(`(() => { const w = __app.world, t = w.players.get('${a}').avatar.group.position; w.me.x = t.x - 2.2; w.me.z = t.z + 0.4; w.me.yaw = -Math.PI / 2; w.me.pitch = -0.12; })()`);
  await sleep(1500);
  await shot(B, 'c6-seen-by-ben');

  console.log('Your own arms');
  await front(A);
  await until(A, `__app.world.players.get('${a}').avatar.model?.fade >= 1`, 30000);
  await A('__app.world.me.x = 0; __app.world.me.z = -7.2; __app.world.me.yaw = Math.PI; __app.world.me.pitch = -0.25;');
  let drink;
  for (let i = 0; i < 10 && !(drink && drink.ok); i++) { drink = await emit(A, 'drink', { op: 'get', type: 'beer' }); await sleep(200); }
  ok(drink.ok, 'takes a beer', drink.error);
  await until(A, 'Boolean(__app.world.fpArms)', 8000, 'first-person arms');
  await sleep(1200);
  ok(await A("(() => { const f = __app.world.fpArms; return !f.generic && f.arms.R.g.visible && !f.arms.L.g.visible; })()"), 'the arm holding the glass is the character’s own');
  await shot(A, 'c7-fp-drink');
  await emit(A, 'drink', { op: 'sip' });
  await sleep(700);
  await shot(A, 'c7b-fp-sip');
  let pack;
  for (let i = 0; i < 10 && !(pack && pack.ok); i++) { await A('__app.world.me.x = -6.15 + 2.2; __app.world.me.z = -7.2'); await sleep(200); pack = await emit(A, 'cigs'); }
  ok(pack.ok, 'buys cigarettes', pack.error);
  ok((await emit(A, 'smoke', { op: 'light' })).ok, 'lights one');
  await sleep(3500);
  ok(await A('__app.world.fpArms.arms.L.g.visible && __app.world.fpArms.arms.R.g.visible'), 'the other hand holds the cigarette');
  await shot(A, 'c8-fp-smoke');
  await emit(A, 'smoke', { op: 'puff' });
  await sleep(700);
  await shot(A, 'c8b-fp-puff');
  // Arms that can't be cut out of the model cleanly: plain ones in its colours.
  await A("(() => { const w = __app.world; w.fpArms.body.meta.arms = 'generic'; w.fpArms.dispose(); w.fpArms = null; })()");
  await until(A, '__app.world.fpArms && __app.world.fpArms.generic && __app.world.fpArms.arms.R.g.visible', 4000, 'plain arms');
  await sleep(500);
  ok(true, 'plain arms in the model’s colours when its own can’t be cut out');
  await shot(A, 'c9-fp-plain');
  await A("(() => { const w = __app.world; w.fpArms.body.meta.arms = 'model'; w.fpArms.dispose(); w.fpArms = null; })()");
  await emit(A, 'smoke', { op: 'out' }); await emit(A, 'drink', { op: 'drop' });
  await A('Object.assign(__app.world.me, { x: 10.4, z: -0.6, yaw: -Math.PI / 2, pitch: 0 })');
  ok((await emit(A, 'darts', { type: 'create', data: { mode: 'clock' } })).ok && (await emit(A, 'darts', { type: 'start' })).ok, 'a game of darts');
  await A('__app.world.setStance(true)');
  await until(A, '__app.world.handDart.visible && __app.world.fpArms && __app.world.fpArms.arms.R.g.visible', 8000, 'the dart in hand');
  await sleep(500);
  ok(await A("(() => { const w = __app.world, p = w.fpArms.arms.R.pose.grip('R').applyMatrix4(w.fpArms.root.matrixWorld); return p.distanceTo(w.handDart.position) < 0.06; })()"), 'the dart is in the character’s hand');
  await shot(A, 'c10-fp-dart');
  await A('__app.world.setStance(false)'); await emit(A, 'darts', { type: 'leave' });

  console.log('Near and far');
  await A('Object.assign(__app.world.me, { x: 0, z: 5.4, yaw: 0, pitch: 0 })');
  await until(B, `Math.hypot(__app.world.players.get('${a}').avatar.group.position.x, __app.world.players.get('${a}').avatar.group.position.z - 5.4) < 0.3`, 8000, 'Ana by the fire');
  await front(B);
  const lod = `__app.world.players.get('${a}').avatar.model.lod`;
  const from = async (d) => { await B(`Object.assign(__app.world.me, { x: 0, z: ${5.4 - d}, yaw: Math.PI, pitch: 0 })`); await sleep(1300); return B(lod); };
  await B("__app.world.quality.setMode('low')");
  const low = await from(2);
  await B("__app.world.quality.setMode('high')");
  const got = [await from(2), await from(9), await from(14.8), await from(2)];
  ok(low === 1, 'on Low even the closest is the simpler model', String(low));
  ok(got[0] === 0 && got[1] === 1 && got[3] === 0, `simpler models further away (${got.join(', ')})`, await B(`JSON.stringify({ q: __app.world.quality.level, ch: __app.world.gfx.characters, me: __app.world.me, cam: __app.world.camera.position, a: __app.world.players.get('${a}').avatar.group.position, m: (({ want, least, asked, lod, lite }) => ({ want, least, asked, lod, lite }))(__app.world.players.get('${a}').avatar.model), av: __app.world.players.get('${a}').avatar.lod })`));
  const files = await B("performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /api\\/characters\\/.*(glb|json)$/.test(n))");
  ok(files.length === new Set(files).size, 'every file was fetched once', files.join(' '));
  console.log('Switches');
  await front(B);
  await B(`document.querySelector('[data-plain="${a}"]').click()`);
  await until(B, `!__app.world.players.get('${a}').avatar.model`, 5000, 'the caricature is back on Ben’s screen');
  ok(await A(`Boolean(__app.world.players.get('${a}').avatar.model)`), '"Show as default character" only changes Ben’s screen');
  await B(`document.querySelector('[data-plain="${a}"]').click()`);
  await until(B, `Boolean(__app.world.players.get('${a}').avatar.model)`, 5000);
  ok(true, 'and back again');
  ok((await emit(A, 'houseRules', { generated: false })).ok, 'the host turns them off');
  await until(B, `!__app.room.players.find((p) => p.id === '${a}').character && !__app.world.players.get('${a}').avatar.model`);
  ok(true, 'everyone is a caricature again');
  await emit(A, 'houseRules', { generated: true });
  await until(B, `__app.world.players.get('${a}').avatar.model?.ready`);
  void b;
  // "Match my colours": the caricature in the picture's colours.
  await B('__app.hud.onEditCharacter()');
  await B("document.querySelector('#customizer2 .cz-tab[data-tab=picture]').click()");
  await until(B, "Boolean(document.querySelector('#customizer2 .pc-slots'))");
  await give(B, '#customizer2 #pc-match', picture);
  await until(B, "__app.profile.avatar.top === '#2e6fb7'", 10000, 'the colours');
  ok(await B("__app.profile.avatar.hat === 'none' && __app.profile.avatar.pants === '#3b3f4a'"), 'match my colours dresses the caricature like the picture');
  await shot(B, 'c11-colours');
} catch (err) { ok(false, 'the test ran to the end', err.stack); }
kit.problems.forEach((p) => ok(false, 'nothing went wrong in the pages', p));
kit.finish('characters from a picture');
