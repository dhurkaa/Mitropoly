/*
 * Plays the newer tables from start to finish with scripted friends. Used on a desktop
 * (browser-club.mjs) and on a phone (mobile.mjs), so both are held to the same things.
 *
 * D, the player at the screen: { P, ok, phone, press(selector), peek(what to do meanwhile),
 * screen(name, needs), shot(name) }. P('expression') evaluates in the page.
 */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LOOKS = [{ hat: 'tophat', beard: 'none', mustache: 'handlebar', top: '#1565c0' }, { skin: '#8d5a3b', hat: 'crown', top: '#2e7d32', build: 'chubby' }, { hat: 'cap', nose: 'hook', top: '#6a1b9a' }, { hat: 'none', hair: '#6d4c41', top: '#c62828' }, { hat: 'beanie', top: '#ef6c00' }];
const NAMES = ['Arta', 'Vesa', 'Dren', 'Lira', 'Blin'];

const until = async (D, expr, ms, what) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await D.P(expr)) return true; await sleep(120); }
  throw new Error(`timed out waiting for ${what} (the bar says: ${await D.P(`document.querySelector('#club-bar').innerText.replace(/\\s+/g, ' ')`)})`);
};
const emit = (D, ev, data) => D.P(`new Promise((r) => __app.socket.emit('${ev}', ${JSON.stringify(data)}, r))`);
const must = async (D, ev, data) => { const r = await emit(D, ev, data); if (!r.ok) throw new Error(`${ev}: ${r.error}`); return r; };
const bar = (D) => D.P(`document.querySelector('#club-bar').innerText.replace(/\\s+/g, ' ')`);
const has = (D, sel) => D.P(`Boolean(document.querySelector(${JSON.stringify(sel)}))`);
const view = (D, t, expr) => D.P(`(() => { const v = __app.world.club.tables.${t}.view; return ${expr}; })()`);
const started = async (D, t) => { await until(D, `!['idle', 'over', 'reveal'].includes(__app.world.club.tables.${t}.view.phase)`, 12000, 'the game to start'); await ready(D); };
const ready = (D, ms = 25000) => until(D, '__app.clubHud.table.ready()', ms, 'the table to be ready');

/** Friends at the table, each with their own connection, living inside the player's page. */
async function friends(D, n, table, seats) {
  // What is in the wallet, without what a finished challenge paid: that can happen in any game.
  await D.P(`(() => { if (window.__cash) return; let won = 0; window.__cash = () => __app.wallet.maka - won; __app.socket.on("progress", (m) => { if (m.t === "challenge") won += m.maka; }); })()`);
  await D.P(`(async () => { (window.__b || []).forEach((s) => s.close()); window.__b = []; window.__err = [];
    const looks = ${JSON.stringify(LOOKS)}, names = ${JSON.stringify(NAMES)};
    for (let i = 0; i < ${n}; i++) {
      const s = io({ forceNew: true, transports: ['websocket'] });
      s.id_ = 'bot' + i + Math.random().toString(36).slice(2) + 'xxxxxxxxxx'; s.st = {};
      ['blackjack', 'spy', 'werewolf', 'liars', 'pool'].forEach((t) => s.on(t, (x) => { s.st[t] = x; }));
      await new Promise((r) => s.on('connect', r));
      const r = await new Promise((r) => s.emit('join', { code: __app.code, clientId: s.id_, secret: s.id_ + 's', name: names[i], avatar: looks[i] }, r));
      if (!r.ok) throw new Error(r.error);
      __b.push(s);
    } })()`);
  await must(D, 'sit', { table, seat: seats[0] });
  await D.P(`Promise.all(__b.map((s, i) => new Promise((r, no) => s.emit('sit', { table: '${table}', seat: ${JSON.stringify(seats.slice(1))}[i] }, (x) => (x.ok ? r() : no(new Error(x.error)))))))`);
  await until(D, `__app.clubHud.active === '${table}' && __app.world.club.tables.${table}.view.seats.filter(Boolean).length === ${n + 1}`, 8000, 'everybody to sit down');
}
/** Every friend does something: `st` is what they see, `go(type, data)` acts, `r()` passes. */
const each = (D, table, body) => D.P(`Promise.all(__b.map((s, i) => new Promise((r) => { const st = s.st.${table}; const go = (type, data = {}) => s.emit('club', { table: '${table}', type, data }, (x) => { if (!x.ok) __err.push(type + ': ' + x.error); r(); }); ${body}; })))`);
const noErrors = async (D) => { const e = await D.P('JSON.stringify(__err)'); D.ok(e === '[]', 'the friends could do everything they tried', e); };

export async function blackjack(D) {
  const { P, ok } = D;
  await must(D, 'houseRules', { dealerSpeed: 'fast', bjMin: 10, bjMax: 500 });
  await friends(D, 3, 'blackjack', [3, 1, 5, 6]);
  const maka = () => P('__cash()');
  const before = await maka();
  await D.screen('Blackjack: place your bet', ['#club-bar [data-c="chip:25"]']);
  await D.press('[data-c="chip:25"]');
  await until(D, `__app.world.club.tables.blackjack.view.bets[3] === 25`, 5000, 'her bet');
  await each(D, 'blackjack', `go('bet', { amount: [50, 125, 10][i] })`);
  await D.press('[data-c="deal"]');
  // The settled round is kept as it is shown: it is only on the table for a moment.
  await P(`window.__done = null; (() => { const t = __app.world.club.tables.blackjack; const f = t.onView; t.onView = (v) => { if (v.phase === 'settling' && v.round.hands.every((h) => h.result)) __done = __done || v.round; f(v); }; })()`);
  let cut = false; let saw = false; let hit = 0; let stood = false;
  for (let i = 0; i < 260; i++) {
    const s = await view(D, 'blackjack', `({ p: v.phase, ready: __app.clubHud.table.ready(), cut: v.cut, can: Boolean(v.me && v.me.can), hole: v.round && v.round.dealer.length > 1 ? v.round.dealer[1] : null, up: v.round && v.round.dealerTotal !== null })`);
    if (await P('Boolean(__done)')) break;
    if (s.hole && !s.up) throw new Error('the hole card arrived before it was turned over');
    if (s.ready) {
      if (s.p === 'cut') { cut = true; if (await has(D, '[data-c=cut]')) await D.press('[data-c=cut]'); else await each(D, 'blackjack', `st.seats[st.cut] && st.seats[st.cut].id === s.id_ ? go('cut', { at: 0.5 }) : r()`); } else if (s.p === 'insurance') { if (await has(D, '[data-c="insurance:0"]')) await D.press('[data-c="insurance:0"]'); await each(D, 'blackjack', `st.me && st.me.needInsurance ? go('insurance', { yes: false }) : r()`); } else if (s.can) {
        if (!saw) { saw = true; await D.screen('Blackjack: your turn', ['[data-c=hit]', '[data-c=stand]']); await D.shot('blackjack-turn'); }
        const soft = await view(D, 'blackjack', 'v.round && v.round.turn >= 0 ? v.round.hands[v.round.turn].total : 99');
        if (soft < 12 || !hit) { const n = await view(D, 'blackjack', 'v.round.hands[v.round.turn].cards.length'); hit += 1; await D.press('[data-c=hit]'); await until(D, `(() => { const v = __app.world.club.tables.blackjack.view; const h = v.round && v.round.hands.find((x) => x.id === __app.session.clientId); return h && h.cards.length > ${n}; })()`, 6000, 'the next card'); } else { await D.press('[data-c=stand]'); await sleep(400); if (!(await P(`__app.clubHud.active === 'blackjack'`))) throw new Error('Stand took her off her chair'); stood = true; }
      } else if (s.p === 'playing') await each(D, 'blackjack', `st.me && st.me.can ? go('stand') : r()`);
    }
    await sleep(150);
  }
  ok(cut, 'somebody cuts the cards of a new shoe');
  ok(saw ? hit > 0 : await P(`__done.hands.find((h) => h.id === __app.session.clientId).call === 'Blackjack' || __done.dealerTotal === 21`), saw ? 'Hit brings another card' : 'nobody had to decide: Blackjack');
  // (She doesn't stand in every game: cards are luck. The button itself is checked in any case.)
  ok(stood || await P(`(() => { const h = __app.clubHud; const a = h.act; const u = __app.standUp; const did = []; h.act = (t, type) => did.push(type); __app.standUp = () => did.push('up'); const r = h.table.ready; h.table.ready = () => true; const b = document.createElement('button'); b.dataset.c = 'stand'; h.el.bar.appendChild(b); b.click(); b.remove(); h.act = a; __app.standUp = u; h.table.ready = r; return did.join() === 'stand'; })()`), 'Stand keeps your cards, and your chair');
  ok(true, 'the dealer’s second card stays secret until it is turned over');
  const h = await P('__done.hands.filter((x) => x.id === __app.session.clientId).map((x) => [x.bet, x.pay, x.result])');
  const net = h.reduce((a, [b, p]) => a + p - b, 0);
  ok(await until(D, `__cash() === ${before + net}`, 8000, 'the wallet').catch(() => false), `the round is paid out (${h.map((x) => x[2]).join()}, ${net >= 0 ? '+' : ''}${net} Maka)`, `${before} → ${await maka()}`);
  await D.shot('blackjack-settle');
  await until(D, `Boolean(document.querySelector('[data-c="sub:tip"]'))`, 12000, 'the tip button');
  const t0 = await maka();
  await D.press('[data-c="sub:tip"]'); await until(D, `Boolean(document.querySelector('[data-c="tip:10"]'))`, 3000, 'the tips'); await D.press('[data-c="tip:10"]');
  ok(await until(D, `__cash() === ${t0} - 10 && __app.world.club.tables.blackjack.view.tips === 10`, 5000, 'the tip').catch(() => false), 'a tip of 10 goes from her wallet to the dealer', `${t0} → ${await maka()}`);
  ok(await until(D, `/tips tonight: 10 Maka/.test(__app.world.club.slates.blackjack.key) && /Ana/.test(__app.world.club.slates.blackjack.key)`, 8000, 'the chalkboard').catch(() => false), 'the chalkboard shows tonight’s results and the tips', await P('__app.world.club.slates.blackjack.key'));
  await noErrors(D);
}

export async function liars(D) {
  const { P, ok } = D;
  await must(D, 'houseRules', { liarsFee: 50 });
  await friends(D, 2, 'liars', [0, 1, 2]);
  const before = await P('__cash()');
  await D.screen('Gënjeshtari: before the game', ['[data-c="start:deck"]', '[data-c="start:dice"]']);
  await D.press('[data-c="start:deck"]');
  await started(D, 'liars');
  ok(await until(D, `__cash() === ${before - 50}`, 5000, 'the buy-in').catch(() => false), 'the buy-in is taken');
  // The friends find the chili in their first cup, she in her second: the game is over in a minute.
  await must(D, 'test:chiliCups', { hot: { 0: 1, 1: 0, 2: 0 } });
  await P(`window.__steps = []; (() => { const f = __app.world.club.tables.liars.onEvent; __app.world.club.tables.liars.onEvent = (e) => { __steps.push(e.t); f(e); }; })()`);
  await until(D, `Boolean(document.querySelector("#club-bar [data-peek], #club-bar .lc"))`, 8000, 'the deal');
  // (On her own turn her cards lie in the bar instead of behind the peek button; Space works all the time.)
  if (D.phone && await has(D, '.lc')) ok(await P(`document.querySelectorAll("#club-bar .lc").length === 5`), 'her turn: her five cards are in the bar');
  else await D.peek(async () => { await sleep(500); ok(await P(`__app.world.club.held.open && __app.world.club.heldCards('liars', __app.world.club.tables.liars.view).length === 5`), 'looking: her five cards are in her hands'); await D.shot('liars-peek'); });
  let played = false; let drank = 0; let called = 0;
  for (let i = 0; i < 400; i++) {
    const s = await view(D, 'liars', '({ p: v.phase, ready: __app.clubHud.table.ready() })');
    if (s.p === 'over') break;
    if (s.ready && s.p === 'turn') {
      if (await has(D, '[data-c=liar]:not(:disabled)') && (called < 1 || !(await has(D, '.lc:not(:disabled)')))) { called += 1; await D.press('[data-c=liar]'); } else if (await has(D, '.lc:not(:disabled)')) {
        if (!played) await D.screen('Gënjeshtari: your turn', ['.lc:not(:disabled)', '[data-c=playCards]']);
        await D.press('.lc:not(:disabled)'); await until(D, `Boolean(document.querySelector('[data-c=playCards]:not(:disabled)'))`, 3000, 'Play'); if (!played) await D.shot('liars-turn'); await D.press('[data-c=playCards]'); played = true;
      } else await each(D, 'liars', `st.game.turn === st.seats.findIndex((x) => x && x.id === s.id_) ? (st.me.canCall ? go('liar') : go('play', { cards: [st.me.hand[0].c] })) : r()`);
      await sleep(250);
    } else if (s.ready && s.p === 'drink') {
      if (await has(D, '[data-c=drink]')) { if (!drank) { await D.screen('Gënjeshtari: your cup', ['[data-c=drink]']); await D.shot('liars-cup'); } drank += 1; await D.press('[data-c=drink]'); } else await each(D, 'liars', `st.game.drinker === st.seats.findIndex((x) => x && x.id === s.id_) ? go('drink') : r()`);
      await sleep(300);
    }
    await sleep(120);
  }
  ok(await view(D, 'liars', `v.phase === 'over'`), 'the game ends when one is left', await bar(D));
  const seen = await P('__steps.join()');
  ok(/chili,milk/.test(seen), 'somebody found the chili and ran for the milk', seen);
  const winner = await view(D, 'liars', 'v.game.winner === __app.session.clientId');
  ok(await until(D, `__cash() === ${before - 50 + (winner ? 150 : 0)}`, 6000, 'the pot').catch(() => false), winner ? 'the last one sitting takes the pot of 150 Maka' : 'she lost her buy-in, nothing more');
  ok(await P('__app.world.club.dead.size') >= 1, 'whoever is out is a ghost');
  ok(await P(`/,1\\]/.test(__app.world.club.slates.liars.key)`), 'the chalkboard counts the win', await P('__app.world.club.slates.liars.key'));
  await D.shot('liars-over');
  await noErrors(D);
}

export async function spy(D) {
  const { P, ok } = D;
  await friends(D, 3, 'spy', [0, 2, 4, 6]);
  // The host's own place.
  await D.press('[data-c="ownPlaces"]'); await until(D, `Boolean(document.querySelector('#sp-add'))`, 4000, 'the list of own places');
  const fill = (n, r) => P(`document.querySelector('#sp-name').value = ${JSON.stringify(n)}; document.querySelector('#sp-roles').value = ${JSON.stringify(r)}`);
  await fill("Grandma's kitchen", 'Cook'); await D.press('#sp-add');
  ok(/two roles/.test(await P(`document.querySelector('.sp-msg').innerText`)), 'a place with one role is refused, and it says why');
  await fill("Grandma's kitchen", 'Cook, Guest, Cat'); await D.press('#sp-add');
  ok(await until(D, `/Grandma's kitchen/.test((document.querySelector('.sp-list') || { innerText: '' }).innerText)`, 4000, 'the new place').catch(() => false), 'the host adds a place of their own');
  await D.screen('your own places for Spiuni', ['#sp-name']); await D.shot('spy-own');
  await D.press('#float-panel [data-close]');
  await D.press('[data-c="start"]'); await started(D, 'spy'); await sleep(300);
  await D.screen('Spiuni: a round', ['#club-bar [data-peek]', '[data-c="sub:places"]']); await D.shot('spy-round');
  ok(await view(D, 'spy', `v.me.spy ? !v.me.location && !v.round.location : Boolean(v.me.location && v.me.role) && !v.round.spy`), 'only what she may know is sent to her', await view(D, 'spy', 'JSON.stringify([v.me, v.round.spy, v.round.location])'));
  await D.peek(async () => { await sleep(500); ok(await P('__app.world.club.held.open && __app.world.mine().avatar.peeking === true'), 'looking: her folder is open, and the others see her look'); await D.shot('spy-peek'); });
  ok(await until(D, '!__app.world.club.held.open', 3000, 'the folder to close').catch(() => false), 'letting go closes it');
  await D.press('[data-c="sub:places"]'); await until(D, `document.querySelectorAll('.cb-places button').length > 30`, 3000, 'the places');
  ok(await P(`[...document.querySelectorAll('.cb-places button')].some((b) => b.innerText === "Grandma's kitchen")`), 'the list of places has the host’s own on it');
  await D.press('.cb-places button'); ok(await has(D, '.cb-places button.off'), 'a tap crosses a place out'); await D.screen('Spiuni: the places', ['.cb-places']); await D.shot('spy-places');
  await D.press('[data-c="sub:places"]');
  await D.press('[data-c="sub:accuse"]'); await until(D, `Boolean(document.querySelector('.cb-people .btn'))`, 3000, 'who to accuse'); await D.press('.cb-people .btn');
  await until(D, `__app.world.club.tables.spy.view.phase === 'vote'`, 8000, 'the vote'); await ready(D);
  await each(D, 'spy', `st.round.vote && st.round.vote.target !== s.id_ && st.round.vote.votes[s.id_] === undefined ? go('vote', { yes: true }) : r()`);
  ok(await until(D, `['reveal', 'idle'].includes(__app.world.club.tables.spy.view.phase)`, 12000, 'the folder to be shown').catch(() => false), 'everybody agrees: the accused has to show the folder', await bar(D));
  ok(await P(`(() => { const l = JSON.parse(__app.world.club.slates.back.key).lists[0]; return l.head === 'Spiuni' && l.rows.some(([, n]) => n > 0); })()`), 'the points are on the chalkboard in the Back Room', await P('__app.world.club.slates.back.key'));
  await D.shot('spy-reveal');
  await noErrors(D);
}

export async function werewolf(D) {
  const { P, ok } = D;
  await must(D, 'houseRules', { wolfMinutes: 1, humanNarrator: false, wolves: 1 });
  await friends(D, 5, 'werewolf', [0, 3, 6, 9, 12, 14]);
  await D.screen('Werewolf: before the game', ['[data-c="start"]']);
  await D.press('[data-c="start"]'); await started(D, 'werewolf');
  const role = await view(D, 'werewolf', 'v.me.role');
  ok(await view(D, 'werewolf', `v.game.players.filter((p) => p.role).length === 1`), `she only knows her own role (${role})`);
  await D.peek(async () => { await sleep(450); ok(await P('__app.world.club.held.open'), 'looking: her role card is in her hand'); await D.shot('werewolf-card'); });
  await D.press('[data-c=ready]'); await each(D, 'werewolf', `go('ready')`);
  const wolf = await P(`(() => { const b = __b.find((s) => s.st.werewolf.me.role === 'wolf'); return b ? b.id_ : __app.session.clientId; })()`);
  const me = await P('__app.session.clientId');
  const did = new Set(); let dark = false; let acted = false; let day = false; let voted = false;
  for (let i = 0; i < 420; i++) {
    const s = await view(D, 'werewolf', `({ p: v.phase, night: v.night, ready: __app.clubHud.table.ready(), mine: Boolean(v.me.yourTurn), alive: v.me.alive, n: v.game.n })`);
    if (s.p === 'over') break;
    if (s.night && !s.mine && s.alive && !dark) dark = await P(`document.querySelector('#club-dark').className === 'shut' && /Close your eyes/.test(document.querySelector('#club-dark').innerText)`);
    const key = `${s.p}${s.n}`;
    if (s.ready && !did.has(key)) {
      if (['wolves', 'doctor', 'detective'].includes(s.p)) {
        did.add(key);
        if (s.mine) { acted = true; await D.screen(`Werewolf: the ${role} at night`, ['.cb-people .btn']); await D.shot(`werewolf-${s.p}`); await D.press('.cb-people .btn'); } else await each(D, 'werewolf', `const m = st.me; if (!m || !m.yourTurn) return r(); const T = st.game.players.filter((p) => p.alive && p.id !== s.id_ && p.role !== 'wolf' && p.id !== '${me}' && p.id !== '${wolf}'); go({ wolves: 'wolf', doctor: 'protect', detective: 'investigate' }[st.phase], { target: (st.phase === 'doctor' ? T[T.length - 1] : T[0]).id })`);
      } else if (s.p === 'discuss') {
        did.add(key); if (!day) { day = true; await D.screen('Werewolf: the day', s.alive ? ['[data-c=skipTalk]'] : []); await D.shot('werewolf-day'); }
        if (s.alive) await D.press('[data-c=skipTalk]'); await each(D, 'werewolf', `st.me.alive ? go('skipTalk') : r()`);
      } else if (s.p === 'vote') {
        did.add(key); await D.screen('Werewolf: the vote', s.alive ? ['.cb-people .btn'] : []);
        if (s.alive) await D.press(wolf === me ? '[data-c="target:-"]' : `.cb-people [data-c="target:${wolf}"]`);
        await sleep(400); await D.shot('werewolf-vote'); voted = true;
        await each(D, 'werewolf', `st.me.alive ? go('vote', { target: s.id_ === '${wolf}' ? st.game.players.find((p) => p.alive && p.id !== s.id_).id : '${wolf}' }) : r()`);
      }
    }
    await sleep(120);
  }
  ok(dark, 'at night her screen says “Close your eyes”');
  ok(role === 'villager' ? !acted : acted, role === 'villager' ? 'a villager sleeps through the night' : `the ${role} wakes up and chooses`);
  ok(day && voted, 'then it is day: they talk and vote');
  ok(await view(D, 'werewolf', `v.phase === 'over' && v.game.winner !== 'wolves'`), 'the village votes the werewolf out and wins', await bar(D));
  ok(await P(`(() => { const l = JSON.parse(__app.world.club.slates.back.key).lists[1]; return l.head === 'Werewolf' && l.rows.length >= 4; })()`), 'the winners are on the chalkboard', await P('__app.world.club.slates.back.key'));
  ok(await P(`document.querySelector('#club-dark').className === ''`), 'and it is light again');
  await D.shot('werewolf-over');
  await noErrors(D);
}

/** The map: every table is on it, and a tap walks there through the doorways. */
export async function map(D, open) {
  const { P, ok } = D;
  await open(); await until(D, `document.querySelectorAll('.map-go').length > 0`, 4000, 'the map');
  ok(await P(`document.querySelectorAll('.map-go').length`) === 10, 'the map lists the eight tables, the darts and the bar');
  await D.screen('the map', ['#club-map']); await D.shot('map');
  await P(`window.__most = 0; window.__zt = setInterval(() => { __most = Math.max(__most, __app.world.venue.visible.size); }, 50)`);
  await D.press('.map-go[data-go="liars"]');
  ok(await until(D, `Boolean(__app.world.nearSeat && __app.world.nearSeat.table === 'liars')`, 30000, "Liar's Corner").catch(() => false), "“Go there” walks to Liar's Corner, up to a free chair", await P('JSON.stringify([__app.world.me.x, __app.world.me.z])'));
  ok(await P('clearInterval(__zt), __most < 8'), `never the whole club is drawn (at most ${await P('__most')} of 8 areas)`);
}

/** One hand at the poker table with its dealer, then an all-in with side pots. */
export async function poker(D) {
  const { P, ok } = D;
  const T = '__app.world.poker';
  const pokerUntil = async (expr, ms, what) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await P(expr)) return; await sleep(100); } throw new Error(`timed out waiting for ${what}: ${await P(`JSON.stringify([${T}.view.phase, ${T}.state.hand && ${T}.state.hand.street, ${T}.queue.map((e) => e.t)])`)}`); };
  await must(D, 'houseRules', { dealerSpeed: 'normal' });
  await P(`(async () => { (window.__b || []).forEach((s) => s.close()); window.__b = []; window.__err = []; window.__plan = 'call';
    window.__won = 0; const won = (m) => { if (m.t === 'challenge') __won += m.maka; }; __app.socket.on('progress', won); // a finished challenge pays Maka too
    const looks = ${JSON.stringify(LOOKS)}, names = ${JSON.stringify(NAMES)};
    for (let i = 0; i < 3; i++) {
      const s = io({ forceNew: true, transports: ['websocket'] });
      s.id_ = 'pbot' + i + Math.random().toString(36).slice(2) + 'xxxxxxxxxx';
      let done = '';
      s.on('progress', won);
      s.on('poker', (st) => {
        s.st = st;
        const h = st.hand, me = h && st.seats.find((x) => x && x.id === s.id_);
        if (!me || h.toActSeat !== me.seat) return;
        const key = [st.handNo, h.street, h.pot, h.currentBet].join(); if (done === key) return; done = key;
        setTimeout(() => { const call = h.currentBet > me.bet; s.emit('poker', { type: window.__plan === 'allin' ? 'allin' : call ? 'call' : 'check', data: {} }, (r) => { if (!r.ok) __err.push(r.error); }); }, st.readyIn + 150);
      });
      await new Promise((r) => s.on('connect', r));
      const r = await new Promise((r) => s.emit('join', { code: __app.code, clientId: s.id_, secret: s.id_ + 's', name: names[i], avatar: looks[i] }, r));
      if (!r.ok) throw new Error(r.error);
      __b.push(s);
    }
    window.__seen = []; const t = ${T}; const on = t.onEvent; t.onEvent = (ev) => { __seen.push({ t: ev.t, late: Math.round(t.serverNow() - ev.at), dur: ev.dur, say: ev.say }); on(ev); }; })()`);
  await must(D, 'sit', { table: 'poker', seat: 0 });
  await P(`Promise.all(__b.map((s, i) => new Promise((r, no) => s.emit('sit', { table: 'poker', seat: [2, 4, 6][i] }, (x) => (x.ok ? r() : no(new Error(x.error)))))))`);
  await pokerUntil(`__seen.some((e) => e.t === 'shuffle') && ${T}.state.seats.filter(Boolean).length === 4`, 15000, 'the first hand');
  await sleep(700);
  ok(await P(`Boolean(${T}.riffle) && !document.querySelector('#poker-bar [data-p="fold"]')`), 'the dealer shuffles; nobody can act yet');
  await D.shot('poker-shuffle');
  await pokerUntil(`${T}.state.hand && ${T}.ready()`, 15000, 'the cards to land');
  ok(await P(`[...${T}.cards.keys()].filter((k) => k[0] === 'h').length`) === 8, 'two rounds of cards lie in front of the four players');
  const order = await P(`__seen.map((e) => e.t).join()`);
  ok(/shuffle,blind,blind,deal,turn/.test(order), 'shuffle, both blinds, then the deal', order);
  await D.shot('poker-dealt');
  await pokerUntil(`document.querySelector('#poker-bar [data-p="call"], #poker-bar [data-p="check"]')`, 45000, 'your turn');
  const left = await P(`${T}.view.hand.remaining - (performance.now() - ${T}.viewAt)`);
  ok(left > 26000 && left <= 30000, `your 30 seconds start when the dealer is done (${Math.round(left / 100) / 10} s left)`);
  await D.screen('poker: your turn', ['#poker-bar [data-p="fold"]']);
  // Everybody calls or checks down to the showdown.
  let flop = false;
  for (let i = 0; i < 700 && !(await P(`${T}.view.phase === 'showdown'`)); i++) {
    await P(`(() => { const b = document.querySelector('#poker-bar [data-p="call"], #poker-bar [data-p="check"]'); if (b && ${T}.ready()) b.click(); })()`);
    if (!flop && (await P(`${T}.view.hand && ${T}.view.hand.board.length === 3`))) { flop = true; await D.shot('poker-flop'); }
    if (i % 5 === 0 && (await P(`__seen.some((e) => e.t === 'show') && !window.__shot`))) { await P('window.__shot = true'); await D.shot('poker-show'); }
    await sleep(100);
  }
  const seen = await P('JSON.stringify(__seen)').then(JSON.parse);
  const names = seen.map((e) => e.t);
  ok(names.filter((t) => t === 'burn').length === 3 && names.join().includes('burn,board'), 'a card is burned before the flop, the turn and the river');
  ok(names.filter((t) => t === 'show').length === 4 && names.includes('pot') && names.indexOf('pot') > names.lastIndexOf('show'), 'all hands are shown one by one, then the pot is pushed');
  ok(seen.filter((e) => e.say).every((e) => e.say.length > 4), 'the dealer says what they have', seen.filter((e) => e.say).map((e) => e.say).join(' / '));
  ok(seen.every((e) => e.late < 1500), 'every step was played at its moment', JSON.stringify(seen.filter((e) => e.late >= 1500)));
  await D.shot('poker-won');
  // A tip for the dealer.
  const maka = await P(`${T}.view.seats[0].chips`);
  await must(D, 'tip', { amount: 10 });
  await pokerUntil(`${T}.state.seats[0].chips <= ${maka} - 10 || ${T}.state.handNo > 1`, 5000, 'the tip');
  ok(true, 'you can tip the dealer');
  // All in: with different stacks there are side pots.
  await P(`window.__plan = 'allin'; window.__seen.length = 0`);
  for (let i = 0; i < 600 && !(await P(`__seen.some((e) => e.t === 'win')`)); i++) {
    await P(`(() => { const s = ${T}.state, h = s.hand; if (h && ${T}.ready() && h.toActSeat === 0) __app.socket.emit('poker', { type: 'allin', data: {} }, () => {}); })()`);
    if (await P(`__seen.some((e) => e.t === 'collect') && !window.__shot2`)) { await sleep(900); await P('window.__shot2 = true'); await D.shot('poker-sidepots'); }
    await sleep(100);
  }
  ok(await P(`__seen.filter((e) => e.t === 'board').length`) === 3, 'after an all-in the dealer runs the board out');
  const chips = await P(`${T}.state.seats.reduce((n, s) => n + (s ? s.chips : 0), 0)`);
  // Rewards are paid at once but announced when the dealer gets there, so give the news time to arrive.
  for (let i = 0; i < 80 && chips !== 3990 + (await P('__won')); i++) await sleep(100);
  const won = await P('__won');
  ok(chips === 3990 + won, `no Maka lost: ${chips} on the table after the tip${won ? ` and ${won} in challenge rewards` : ''}`);
  ok((await P('JSON.stringify(__err)')) === '[]', 'the friends could do everything they tried', await P('JSON.stringify(__err)'));
}

export async function pool(D) {
  const { P, ok } = D;
  const T = '__app.world.club.tables.pool';
  await must(D, 'houseRules', { poolFee: 50, poolClock: 60, poolHelp: 'short', poolLift: false });
  await friends(D, 1, 'pool', [0, 1]);
  const before = await P('__cash()');
  await D.screen('Pool: before the game', ['[data-c="start:1v1"]']);
  ok(await P(`(() => { const a = __app.world.mine().avatar; return !a.seated; })()`), 'you stand at the pool table, nobody sits');
  await D.press('[data-c="start:1v1"]');
  await until(D, `${T}.view.phase === 'shoot' && ${T}.ready()`, 15000, 'the rack');
  ok(await until(D, `__cash() === ${before - 50}`, 4000, 'the stake').catch(() => false), 'both put in the stake');
  ok(await P(`${T}.balls.filter((b) => b.on).length === 16`), 'sixteen balls are on the table');
  await D.shot('pool-rack');

  const mine = () => P(`${T}.myShot()`);
  const settled = () => until(D, `['shoot', 'choose', 'between', 'over'].includes(${T}.view.phase) && ${T}.ready() && !${T}.shot`, 45000, 'the balls to stop');
  const where = () => P(`JSON.stringify(${T}.balls.filter((b) => b.on).map((b) => [b.n, +b.x.toFixed(4), +b.z.toFixed(4)]))`);
  const server = () => P(`JSON.stringify(${T}.state.game.balls.slice().sort((a, b) => a[0] - b[0]).map(([n, x, z]) => [n, +x.toFixed(4), +z.toFixed(4)]))`);
  const botShot = (power) => each(D, 'pool', `(() => { const g = st.game; const c = g.balls.find((b) => b[0] === 0); const m = g.teams[g.team].group; const b = g.balls.filter((x) => x[0] && (g.onEight ? x[0] === 8 : !m ? x[0] !== 8 : (x[0] < 8 ? 'solid' : x[0] > 8 ? 'stripe' : '') === m))[0]; if (g.onEight && g.called === null) go('call', { pocket: 2 }); go('shoot', { ax: b[1] - c[1], az: b[2] - c[2], power: ${power} }); })()`);
  let shots = 0; let placed = false; let broke = false; let same = true; let moved = false;
  for (let i = 0; i < 16 && shots < 3; i++) {
    await settled();
    const s = await view(D, 'pool', '({ p: v.phase, mine: v.game.turn === 0, hand: v.game.inHand, brk: v.game.isBreak, eight: v.game.onEight && v.game.called === null })');
    if (s.p === 'over') break;
    if (s.p === 'between') { await sleep(800); continue; }
    if (s.p === 'choose') { if (s.mine) await D.press('[data-c="choose:play"]'); else await each(D, 'pool', "go('choose', { what: 'play' })"); await sleep(300); continue; }
    if (!s.mine) { await botShot(s.brk ? 1 : 0.35); await until(D, `Boolean(${T}.shot)`, 6000, 'the shot to be played'); broke = broke || s.brk; await sleep(900); if (!moved) { moved = true; await D.shot('pool-watching'); } continue; }
    if (s.hand && await P(`${T}.placing()`)) {
      await sleep(900);
      if (!placed) { await D.screen('Pool: ball in hand', ['[data-c="putDown"]']); await D.shot('pool-in-hand'); }
      ok(await P('__app.pool.above'), 'the cue ball is put down from above');
      await D.press('[data-c="putDown"]');
      placed = true;
      await until(D, `!${T}.placing()`, 3000, 'the cue ball');
    }
    await sleep(900);
    if (s.eight) await P('__app.pool.callLikely()');
    if (!shots) { await D.screen('Pool: your shot', ['.pl-ball']); await D.shot('pool-aim'); }
    await D.stroke(s.brk ? 1 : 0.5);
    shots += 1;
    await until(D, `Boolean(${T}.shot)`, 3000, 'the balls to move at once');
    await sleep(700); await D.shot(`pool-shot-${shots}`);
    await settled();
    same = same && (await where()) === (await server());
  }
  ok(shots > 0, `she plays (${shots} shots)`);
  ok(same, 'the balls lie exactly where the server says');
  await until(D, `${T}.view.phase !== 'moving'`, 1000, '');
  // The friend walks away: she wins both stakes.
  await settled();
  if (await view(D, 'pool', "v.phase !== 'over'")) await P("new Promise((r) => __b[0].emit('stand', null, r))");
  ok(await until(D, `${T}.view.phase === 'over' && __cash() === ${before + 50}`, 15000, 'the pot').catch(() => false), 'whoever stays takes the pot');
  await D.shot('pool-won');
  // Practice: no rules; the view from above; rack again.
  await until(D, `${T}.ready()`, 15000, 'the end');
  await until(D, "Boolean(document.querySelector('[data-c=\"start:practice\"]'))", 20000, 'the practice button');
  await D.press('[data-c="start:practice"]');
  await until(D, `${T}.myShot()`, 15000, 'practice');
  ok(await P(`${T}.placing() && __app.pool.above`), 'practice starts with the cue ball in her hand, seen from above');
  await D.press('[data-c="putDown"]');
  ok(await until(D, `!${T}.placing() && !__app.pool.above`, 3000, 'the cue ball').catch(() => false), 'she puts it down and bends over the cue');
  await sleep(1200);
  await P(`${T}.mine.yaw = -Math.PI / 2 + 0.02; ${T}.mine.top = -0.8`);
  await D.stroke(0.9);
  await until(D, `Boolean(${T}.shot)`, 3000, 'the practice shot');
  await settled();
  ok(await mine() && await view(D, 'pool', "v.game.inHand === 'any'"), 'practice: it is always your turn, and the cue ball is yours to move');
  await D.press('[data-c="rerack"]');
  ok(await until(D, `${T}.view.game.balls.length === 16 && ${T}.ready()`, 12000, 'a new rack').catch(() => false), 'rack again');
  await must(D, 'stand', null);
  ok(await until(D, '!__app.world.mySeat()', 4000, 'her to leave').catch(() => false), 'and she walks away');
  await noErrors(D);
}

/** What the club does besides the tables: the wheel, the cat, the rope, levels and the profile. */
export async function life(D) {
  const { P, ok } = D;
  const go = (x, z, yaw, pitch = 0) => P(`(() => { const m = __app.world.me; m.x = ${x}; m.z = ${z}; m.yaw = ${yaw}; m.pitch = ${pitch}; })()`);
  await until(D, '__app.progress.view', 8000, 'the profile');
  ok(await P('__app.progress.view.level') === 1 && await P('__app.progress.view.day.length') === 3, 'a new player starts at level 1 with three challenges for today');
  const before = await P('__app.wallet.maka');
  await go(6.6, -8.9, 0, 0.12); await sleep(1200);
  ok(await P('__app.world.nearWheel') && /wheel/i.test(await P('__app.world.promptHtml || document.querySelector("#m-use").textContent')) || D.phone, 'at the wheel you can spin it');
  await D.shot('wheel');
  await P('__app.progress.spin()');
  await until(D, '__app.world.life.wheel.spinning', 3000, 'the wheel turning'); await sleep(1500); await D.shot('wheel-turning');
  await until(D, `document.querySelector('.pg-card.spin, .pg-xp:not(.hidden)')`, 12000, 'the prize'); await D.shot('wheel-prize');
  await until(D, '__app.progress.view.spun', 6000, 'the spin in the profile');
  const at = await P(`(() => { const PD = __app.world.life; const a = PD.wheel.angle / (Math.PI * 2) * 12; return ((Math.round(a) % 12) + 12) % 12; })()`);
  ok(await P('__app.progress.view.xp > 0 || __app.wallet.maka > ' + before + ' || __app.progress.view.own.length > 5'), `the prize is paid out (stopped at ${at})`);
  const again = await P(`new Promise((r) => __app.socket.emit('spin', null, r))`);
  ok(!again.ok, 'only one spin a day');
  // The cat
  await P(`__app.world.life.catTo(0, true)`);
  const walks = await P(`(async () => { const L = __app.world.life, p = L.cat.group.position; const out = []; for (let i = 1; i < 9; i++) { L.catTo(0, true); L.catTo(i); out.push(L.cat.path.length); } L.catTo(0, true); L.catTo(4); const x = p.x; await new Promise((r) => setTimeout(r, 1500)); return [out, Math.hypot(p.x - x) > 0.3]; })()`);
  ok(walks[0].every((n) => n > 1) && walks[1], 'the cat walks to each of her spots', JSON.stringify(walks));
  await P(`__app.world.life.catTo(0, true)`);
  await P(`(() => { const c = __app.world.life.cat.group.position, m = __app.world.me; m.x = c.x - 0.7; m.z = c.z - 0.9; m.yaw = Math.atan2(-(c.x - m.x), -(c.z - m.z)); m.pitch = -0.75; })()`); await sleep(1200);
  await D.shot('cat');
  // A friend walks in: their level and title are on the name tag, and the bouncer announces them.
  await friends(D, 1, 'blackjack', [3, 0]);
  ok(await until(D, `/Arta/.test((document.querySelector('.pg-banner') || {}).innerText || '')`, 9000, 'the entrance').catch(() => false), 'the club announces who walks in');
  ok(await P(`[...__app.world.players.values()].every((e) => e.avatar.card && e.avatar.card.level >= 1)`), 'everybody wears their level');
  await P(`[...__app.world.players].forEach(([id, e]) => { if (id !== __app.session.clientId) { e.avatar.setCard(41, 'The Tax Collector'); __app.world.life.victory(id, 'confetti'); } })`);
  await P(`(() => { const w = __app.world; const a = w.mine().avatar.group.position; const b = [...w.players].find(([id]) => id !== w.localId)[1].avatar.group.position; w.me.yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z)); w.me.pitch = -0.05; })()`); await sleep(500); await D.shot('tag');
  await P(`__b.forEach((s) => s.close())`); await must(D, 'stand', null); await sleep(600);
  // The rope
  await go(1.5, 15.3, -Math.PI / 2); await sleep(1500); await D.shot('rope');
  await P(`(() => { const w = __app.world; for (let i = 0; i < 60; i++) { if (w.canStand(w.me.x + 0.06, w.me.z)) w.me.x += 0.06; } })()`);
  ok(await P('__app.world.me.x') < 2.9, 'the rope keeps you out of the VIP Lounge');
  // Victory, a new tier, the power cut
  await go(-2, -1, 2.4); await P(`__app.progress.message({ t: 'tier', id: __app.session.clientId, tier: 'gold', level: 20 })`); await sleep(500); await D.shot('tier');
  await sleep(3500);
  await go(3, 4, -0.75, -0.2); await P(`__app.progress.life({ t: 'dark', ms: 60000 })`); await sleep(1600); await D.shot('dark');
  await P(`__app.progress.life({ t: 'dark', ms: 0 })`); await sleep(1200);
  ok(await P('__app.world.life.darkNow') === 0, 'the lights come back');
  await P(`__app.progress.message({ t: 'ach', id: 'cat100' })`); await P(`__app.progress.message({ t: 'xp', n: 25, why: '♠ Poker', total: 430, level: 4 })`); await sleep(700); await D.shot('toasts');
}

/** A false alarm, then a real raid: hide with the keys (or a swipe), get caught, the cell, bail by a friend, the Wall of Jail. */
export async function raid(D) {
  const { P, ok } = D;
  const go = (x, z, yaw, pitch = 0) => P(`(() => { const m = __app.world.me; m.x = ${x}; m.z = ${z}; m.yaw = ${yaw}; m.pitch = ${pitch}; })()`);
  const banner = () => P(`(document.querySelector('.pg-banner') || {}).innerText || ''`);
  const code = (k) => `Key${k}`;
  const press = (k) => P(`window.dispatchEvent(new KeyboardEvent('keydown', { code: '${code(k)}', key: '${k}', bubbles: true, cancelable: true }))`);
  const hide = async () => {
    await until(D, `Boolean(document.querySelector('.rd-hide'))`, 4000, 'the HIDE prompt');
    await D.shot('raid-hide'); await D.screen('the HIDE prompt', ['.rd-go']);
    if (!D.phone) { await press('H'); await press(await P('__app.raid.key') === 'F' ? 'G' : 'F'); ok(await P('__app.raid.step') === 1, 'a wrong key does not hide you'); await sleep(800); await press(await P('__app.raid.key')); return; }
    await D.press('.rd-go'); await sleep(150);
    await P(`(() => { const d = document.querySelector('.rd-hide'), r = d.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + 20, [, , dx, dy] = __app.raid.dir; const ev = (t, a, b) => d.dispatchEvent(new PointerEvent(t, { clientX: a, clientY: b, pointerType: 'touch' })); ev('pointerdown', x, y); ev('pointerup', x + dx * 80, y + dy * 80); })()`);
  };
  await must(D, 'houseRules', { raidLuck: 0, raidMinutes: 2 });
  await friends(D, 1, 'blackjack', [3, 0]); await P(`void __b[0].emit('stand', null)`);
  // Ana sits at the poker table: that is gambling.
  await must(D, 'sit', { table: 'poker', seat: 0 }); await sleep(900);
  await must(D, 'test:raid', { real: false }); await hide();
  ok(await until(D, `document.querySelector('.rd-hide.ok')`, 3000, 'hidden').catch(() => false), 'the right key in time: hidden');
  const blocked = await emit(D, 'poker', { type: 'start' }); ok(!blocked.ok && /police/.test(blocked.error), 'nobody plays during a raid', blocked.error);
  ok(await until(D, `/False alarm/.test((document.querySelector('.pg-banner') || {}).innerText || '')`, 9000, 'the false alarm').catch(() => false), 'a false alarm'); await D.shot('raid-false');
  await until(D, '!__app.world.raid.on', 9000, 'the end of it'); ok(await P(`!document.querySelector('.rd-hide, .rd-note, .rd-lights') && !__app.world.mine().cuffed`), 'everything is as it was');
  await must(D, 'stand', null);
  // The real one: Ana smokes in the middle of the hall and does nothing.
  await go(-6.1, -9.4, 0); await sleep(700); await must(D, 'cigs', null); await must(D, 'smoke', { op: 'light' });
  await go(-9.5, 15, 2.6, -0.02); await sleep(900);
  await must(D, 'test:raid', { real: true });
  ok(await until(D, `/POLICE/.test((document.querySelector('.pg-banner') || {}).innerText || '')`, 12000, 'the police').catch(() => false), 'this one is real', await banner());
  await sleep(1300); ok(await P(`__app.world.raid.cops.filter((c) => c.group.visible).length`) === 3, 'three officers come in'); await D.shot('raid-police'); await sleep(2200); await D.shot('raid-near');
  ok(await until(D, `/BUSTED/.test((document.querySelector('.pg-banner') || {}).innerText || '')`, 9000, 'busted').catch(() => false), 'busted', await banner());
  await until(D, `Boolean(document.querySelector('.rd-mug.mine canvas'))`, 5000, 'the mugshot'); await sleep(500); await D.shot('raid-mugshot');
  ok(await P(`(() => { const c = document.querySelector('.rd-mug canvas'); const g = c.getContext('2d'); const d = g.getImageData(60, 60, 180, 240).data; const s = new Set(); for (let i = 0; i < d.length; i += 40) s.add(d[i] >> 3); return s.size > 8; })()`), 'there is a face on the mugshot');
  await until(D, `(__app.room.players.find((p) => p.id === __app.session.clientId) || {}).jail > 0 && __app.raid.cellEnds`, 12000, 'the cell');
  await sleep(1500); await P(`document.querySelectorAll('.rd-mug').forEach((x) => x.remove())`);
  const inside = () => P(`(() => { const m = __app.world.me; return m.x > -6.3 && m.z > 21.7; })()`);
  ok(await inside(), 'she sits in the cell'); await D.shot('raid-cell');
  await P(`(() => { const w = __app.world; for (let i = 0; i < 90; i++) w.moveWithCollision(-0.06, -0.06); })()`); ok(await inside(), 'there is no way out');
  ok(await P(`/confiscated/.test(document.querySelector('#wallet').innerText) && __app.world.mine().avatar.cfg.prisoner === true`), 'her Maka is confiscated and she wears stripes', await P(`document.querySelector('#wallet').innerText`));
  const no = await emit(D, 'sit', { table: 'poker', seat: 0 }); ok(!no.ok, 'and she cannot sit at a table', no.error);
  ok(await until(D, '__app.world.raid.wall.length === 1 && __app.world.raid.mugs.size === 1', 8000, 'the wall').catch(() => false), 'her picture hangs on the Wall of Jail');
  // Bail.
  const r = await P(`new Promise((r) => { const b = __b[0]; b.emit('move', { x: -4.4, y: 0, z: 12.9, ry: 0, rx: 0, m: 0 }); setTimeout(() => b.emit('bail', { id: __app.session.clientId }, r), 300); })`);
  ok(r.ok && r.price >= 10, `a friend pays the bail (${r.price} Maka)`, r.error); await sleep(700);
  ok(!(await inside()) && !(await P('__app.wallet.locked')), 'free, and the Maka is back');
  await go(-6.4, 18.6, -1.75, 0.02); await sleep(1500); await D.shot('raid-wall');
  await go(-4.6, 13, -1.57, 0); await sleep(900); ok(await P('__app.world.nearLocker'), 'at the evidence locker'); await P('__app.raid.openLocker()'); await sleep(300); await D.shot('raid-locker'); await D.screen('the evidence locker', ['#float-panel [data-close]']);
}

/** Photo mode, the Wall of Fame, a bounty, tipsy, falling asleep, and the sky in the windows. */
export async function fun(D) {
  const { P, ok } = D;
  const go = (x, z, yaw, pitch = 0) => P(`(() => { const m = __app.world.me; m.x = ${x}; m.z = ${z}; m.yaw = ${yaw}; m.pitch = ${pitch}; })()`);
  const key = (code, k, type = 'keydown') => P(`(document.activeElement || document.body).dispatchEvent(new KeyboardEvent('${type}', { code: '${code}', key: '${k}', bubbles: true, cancelable: true }))`);
  await friends(D, 2, 'blackjack', [3, 0, 1]); await P(`(() => { __b.forEach((b) => b.emit('stand', null)); __app.socket.emit('stand', null); })()`); await sleep(900);
  await P(`__b.forEach((b, i) => b.emit('move', { x: -1.4 + i * 1.6, y: 0, z: 2.6, ry: Math.PI, rx: 0, m: 0 }))`);

  // ---- photo mode ----
  await go(-0.4, 5.4, 0.1, -0.03); await sleep(1200);
  if (D.phone) await P('__app.photo.open()'); else await key('KeyP', 'p');
  ok(await until(D, '__app.photo.on && __app.world.free', 3000, 'photo mode').catch(() => false), 'photo mode is open'); await sleep(700);
  ok(await P(`getComputedStyle(document.querySelector('#hud')).visibility === 'hidden' && __app.world.mine().avatar.group.visible && __app.world.mine().avatar.j.neck.visible`), 'the screen is clear and you are in the picture');
  await D.shot('photo-mode'); await D.screen('photo mode', ['.ph-shot', '[data-p=close]', '[data-look=mono]']);
  const at = () => P('[__app.world.free.pos.x, __app.world.free.pos.z, __app.world.me.x, __app.world.me.z]');
  const a = await at();
  if (!D.phone) {
    await key('KeyW', 'w'); await sleep(700); await key('KeyW', 'w', 'keyup'); const b = await at();
    ok(Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.5 && Math.hypot(b[2] - a[2], b[3] - a[3]) < 0.01, 'the keys fly the camera, not you');
  }
  await P('(() => { const p = __app.photo; for (let i = 0; i < 400; i++) p.move(0.3, 0.2, 0.3); })()'); const c = await at();
  ok(Math.hypot(c[0] - a[0], c[1] - a[1]) < 9 && await P(`__app.world.canStand !== undefined && __app.world.free.pos.y <= 3.1`), 'it stays near you, in the room');
  await P(`(() => { const F = __app.world.free; F.pos.set(-1, 1.7, 0.2); F.yaw = Math.PI; F.pitch = -0.08; const s = document.querySelector('#photo select'); s.value = 'cheer'; s.dispatchEvent(new Event('change')); })()`);
  await D.press('[data-look=film]'); await D.press('#photo [data-p=soft]'); await sleep(1300); await D.shot('photo-film');
  ok(await P(`__app.world.mine().avatar.action && __app.world.mine().avatar.action.name === 'cheer'`), 'you hold your pose');
  await D.press('.ph-shot'); await sleep(700);
  const spread = (sel) => P(`(() => { const c = document.querySelector('${sel}'); const g = c.getContext('2d'); const d = g.getImageData(0, 0, c.width, c.height).data; const s = new Set(); for (let i = 0; i < d.length; i += 404) s.add(d[i] >> 3); return s.size; })()`);
  ok(await spread('#photo .ph-pic') > 10, 'there is something on the picture'); await D.shot('photo-card'); await D.screen('the picture', ['[data-p=pin]', '[data-p=save]', '[data-p=again]']);
  await P(`document.querySelector('.ph-card input').value = 'The best night'`); await D.press('#photo [data-p=pin]');
  ok(await until(D, '__app.world.fame.list.length === 1', 6000, 'the pin').catch(() => false), 'pinned to the Wall of Fame', await P(`document.querySelector('#toast').innerText`));
  await sleep(300); await key('Escape', 'Escape'); await sleep(300);
  ok(await P(`!__app.photo.on && !__app.world.free && Math.abs(__app.world.camera.fov - 70) < 0.1 && !__app.world.mine().avatar.hold`), 'and back in your own head');

  // ---- the wall ----
  const r = await P(`new Promise((r) => __b[0].emit('photo', { op: 'star', id: 1 }, r))`); ok(r.ok, 'a friend gives it a star', r.error);
  await go(0.2, 18.2, -Math.PI / 2, 0.02); ok(await until(D, `[...__app.world.fame.pics.values()].some((i) => i.width > 300)`, 9000, 'the picture on the wall').catch(() => false), 'the picture hangs in the hallway'); await sleep(500); await D.shot('fame-wall');
  await go(0.4, 18.2, Math.PI / 2, 0.02); await sleep(700); await D.shot('fame-honour');
  await go(1.9, 18.2, -Math.PI / 2); await sleep(700); ok(await P('__app.world.nearFame'), 'close enough to look');
  if (D.phone) await D.press('#m-use'); else await key('KeyE', 'e');
  await until(D, `Boolean(document.querySelector('.fame-pic img'))`, 4000, 'the gallery'); await sleep(300); await D.shot('fame-gallery'); await D.screen('the gallery', ['[data-f=star]', '#float-panel [data-close]']);
  await D.press('#float-panel [data-close]');

  // ---- a bounty ----
  await go(0, 4.6, 0.1, 0); await sleep(600);
  const before = await P('__cash()');
  const put = await emit(D, 'bounty', { id: await P('__b[0].id_'), amount: 50 }); ok(put.ok, 'a bounty on a friend', put.error); await sleep(700);
  ok(await P('__cash()') === before - 50 && await P('__app.world.mood.tags.size') === 1, 'paid, and it hangs over their head'); await D.shot('bounty');
  await P('void __b[0].emit("leave", null)'); ok(await until(D, '__cash() === ' + before, 6000, 'the refund').catch(() => false), 'they go home: the Maka comes back');

  // ---- side bets and the televisions ----
  await friends(D, 2, 'blackjack', [3, 0, 1]); await P(`(() => { __b.forEach((b) => b.emit('stand', null)); __app.socket.emit('stand', null); })()`); await sleep(700);
  await go(-1.7, -5.6, 0, 0.32); await sleep(1500); await D.shot('tv-ads');
  await P(`new Promise((r) => { __b.forEach((b, i) => b.emit('sit', { table: 'pool', seat: i }, () => {})); setTimeout(() => __b[0].emit('club', { table: 'pool', type: 'start', data: { mode: '1v1' } }, r), 600); })`);
  ok(await until(D, `Boolean(document.querySelector('.bet-card'))`, 5000, 'the offer').catch(() => false), 'a match begins: you may bet on it'); await sleep(900); await D.shot('tv-bet'); await D.screen('the bet card', ['.bet-sides [data-s="0"]', '.bet-card .x']);
  const cash = await P('__cash()'); await D.press('.bet-card [data-s="1"]');
  ok(await until(D, `__cash() === ${cash - 10} && !document.querySelector('.bet-card') && (__app.world.tvs.books.pool || { bets: [] }).bets.length === 1`, 5000, 'the bet').catch(() => false), 'ten Maka on one of them'); ok(await until(D, `!/^ad/.test(__app.world.tvs.list[1].key) && JSON.parse(__app.world.tvs.list[1].key)[0].length > 10`, 12000, 'the picture').catch(() => false), 'the table is on the television'); await sleep(600); await go(1.9, -7.4, -0.3, 0.42); await sleep(700); await D.shot('tv-live');
  await P(`(() => { const T = __app.world.tvs; T.list[0].darts({ title: '301', mode: '301', state: 'playing', turn: 'a', players: [{ id: 'a', name: 'Arta', score: 141 }, { id: 'b', name: 'Vesa', score: 86 }], darts: [{ x: 0.01, y: 0.166 }, { x: -0.02, y: 0.1 }] }, null); T.list[0].tex.needsUpdate = true; })()`); await go(-1.9, -7.4, 0.3, 0.42); await sleep(500); await D.shot('tv-darts');
  await P('void __b[0].emit("leave", null)'); ok(await until(D, `__cash() === ${cash}`, 12000, 'the stake').catch(() => false), 'they walk out: the stake comes back');

  // ---- asleep, tipsy ----
  await friends(D, 2, 'blackjack', [3, 0, 1]); await P(`(() => { __b.forEach((b) => b.emit('stand', null)); __app.socket.emit('stand', null); })()`); await sleep(700);
  await P(`__b.forEach((b, i) => b.emit('move', { x: -1.4 + i * 1.6, y: 0, z: 2.6, ry: Math.PI, rx: 0, m: 0 }))`);
  const id = await P('__b[1].id_');
  await P(`void __b[1].emit('asleep', { on: true })`); await until(D, `__app.world.players.get('${id}').asleep`, 4000, 'somebody asleep'); await go(0.2, 4.3, 0, -0.06); await sleep(2600);
  ok(await P(`__app.world.players.get('${id}').avatar.dozeW > 0.9`), 'asleep on their feet'); await D.shot('asleep');
  await P(`void __b[1].emit('asleep', { on: false })`); ok(await until(D, `!__app.world.players.get('${id}').asleep`, 4000, 'awake').catch(() => false), 'and awake again');
  await P('(() => { __app.world.lastInput = performance.now() - 200000; __app.world.mood.check(); })()');
  ok(await until(D, `(__app.room.players.find((p) => p.id === __app.session.clientId) || {}).asleep`, 4000, 'dozing off').catch(() => false), 'three minutes without a touch: you doze off');
  await P(`window.dispatchEvent(new MouseEvent('mousemove'))`); ok(await until(D, `!(__app.room.players.find((p) => p.id === __app.session.clientId) || {}).asleep`, 4000, 'waking up').catch(() => false), 'the first touch wakes you');
  const drunk = '(() => { __app.world.mine().tipsyUntil = performance.now() + 300000; return __app.world.mood.sway(); })()';
  // (Windows with animations switched off asks for less movement: then nothing sways.)
  await P(`import('/js/a11y.js').then((m) => m.setAccess('calm', true))`); ok(await P(drunk) === 0, 'less movement: no swaying');
  await P(`import('/js/a11y.js').then((m) => m.setAccess('calm', false))`); const sway = await P(drunk); ok(sway > 0.5, 'tipsy: the view sways', String(sway));
  await must(D, 'sit', { table: 'poker', seat: 0 }); await sleep(900);
  ok(await P(drunk) === 0, 'but never at a table'); await must(D, 'stand', null);

  // ---- the sky ----
  await go(11, 7, -Math.PI / 2, 0.03);
  for (const [n, h, kind] of [['day', 12, 'clear'], ['sunset', 16.3, 'cloudy'], ['snow', 9, 'snow'], ['night', 23, 'clear'], ['rain', 15, 'rain']]) { await P(`__app.world.sky.pretend({ month: 1, day: 12, h: ${h} }, '${kind}')`); await sleep(900); await D.shot(`sky-${n}`); }
  const light = await P(`(() => { const S = __app.world.sky; S.pretend({ month: 1, day: 12, h: 12 }, 'clear'); const d = S.light; S.pretend({ month: 1, day: 12, h: 23 }, 'clear'); const n = S.light; S.pretend(null); return [d, n]; })()`);
  ok(light[0] > 0.9 && light[1] === 0, 'day is light and night is dark', light);
}
