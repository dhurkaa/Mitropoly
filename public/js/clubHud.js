import * as sfx from './sfx.js';
import { isMobile, haptic } from './device.js';
import { TABLES } from './tableList.js';
import { ROLES } from './backRoomTables.js';
import NAMES from '/shared/names.js';
import { LIAR_CARDS, liarCardUrl } from './liarCards.js';
import { poolBar, poolScore } from './poolHud.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Number(n || 0).toLocaleString('en-US');
const clock = (ms) => { const t = Math.ceil(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const HINT_KEY = 'makpub.bjHint';
const AUTOTIP_KEY = 'makpub.autoTip';
export const bjHint = () => localStorage.getItem(HINT_KEY) === 'on';
export const setBjHint = (on) => localStorage.setItem(HINT_KEY, on ? 'on' : 'off');
export const autoTip = () => localStorage.getItem(AUTOTIP_KEY) === 'on';
export const setAutoTip = (on) => localStorage.setItem(AUTOTIP_KEY, on ? 'on' : 'off');
const K = (key) => (isMobile() ? '' : ` <kbd>${key}</kbd>`);

/** One line about a table for the lists (lobby panel, TAB). */
export function clubLine(name, s) {
  if (!s) return '';
  if (name === 'blackjack') return s.phase === 'idle' ? `Bets ${fmt(s.min)}–${fmt(s.max)} Maka` : s.phase === 'betting' ? 'Placing bets' : 'Playing a hand';
  if (name === 'liars') return s.game && s.phase !== 'idle' ? `${s.game.mode === 'deck' ? 'Cards' : "Liar's Dice"} · round ${s.game.round}` : s.buyIn ? `Buy-in ${fmt(s.buyIn)} Maka` : '2–4 players, no buy-in';
  if (name === 'pool') return s.game && s.phase !== 'idle' ? (s.game.mode === 'practice' ? 'Practice' : `${s.game.mode === '2v2' ? '2 against 2' : '1 against 1'} · ${s.game.teams.map((t) => t.wins).join('–')}`) : s.fee ? `Stake ${fmt(s.fee)} Maka` : '1–4 players';
  if (name === 'spy') return s.round && s.phase !== 'idle' ? `Round ${s.round.no}` : '3–8 players';
  return s.game && s.phase !== 'idle' ? (s.night ? `Night ${s.game.n}` : `Day ${s.game.n}`) : '5–16 players';
}

/**
 * The screens of the four newer tables: one bar at the bottom with only what you can do now, the
 * dealer's or narrator's words, the dark of a Werewolf night, and a side panel (TAB, or a sheet
 * on phones). Everything is drawn from the table's `view`, which never runs ahead of the hands.
 */
export class ClubHud {
  constructor({ app, me, toast, act, tip, rules, onView }) {
    Object.assign(this, { app, me, toast, act, tip, rules, onView });
    this.el = { bar: $('#club-bar'), cap: $('#club-caption'), panel: $('#club-panel'), dark: $('#club-dark') };
    this.active = null;
    this.pick = new Set();       // chosen cards at Gënjeshtari
    this.bid = { count: 1, face: 2 };
    this.crossed = new Set();    // places you have ruled out
    this.logSeq = {};
    this.el.bar.addEventListener('click', (e) => this.click(e));
    this.el.panel.addEventListener('click', (e) => this.click(e));
    // Press and hold the folder / card button to look (touch screens).
    this.el.bar.addEventListener('pointerdown', (e) => { if (e.target.closest('[data-peek]')) { e.preventDefault(); this.touchPeek = true; this.onPeek(true); } });
    const up = () => { if (this.touchPeek) { this.touchPeek = false; this.onPeek(false); } };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    setInterval(() => this.tick(), 120);
  }
  onPeek() {}

  get tables() { return this.app.world.club.tables; }
  get table() { return this.active ? this.tables[this.active] : null; }
  get v() { return this.table ? this.table.view : null; }

  setActive(name) {
    if (name === this.active) return;
    this.active = name;
    this.html = null;
    this.pick.clear();
    this.sub = null;
    this.el.bar.classList.toggle('hidden', !name);
    this.el.panel.classList.toggle('hidden', !name);
    if (!name) { this.el.cap.classList.add('hidden'); this.dark(null); }
    this.render();
  }

  /** The table shows a new state. */
  viewed(name, v) {
    const log = v.log || [];
    const last = log.length ? log[log.length - 1].seq : 0;
    if (this.logSeq[name] !== undefined && name === this.active) log.filter((l) => l.seq > this.logSeq[name]).forEach((l) => this.app.hud.addFeed(esc(l.text), 'log', name));
    this.logSeq[name] = Math.max(last, this.logSeq[name] || 0);
    if (name !== this.active) return;
    const mine = this.myTurn();
    if (mine && !this.wasMine) { sfx.play('turn'); haptic('turn'); }
    this.wasMine = mine;
    if (name === 'liars') { const hand = (v.me && v.me.hand) || []; [...this.pick].forEach((c) => { if (!hand.some((h) => h.c === c)) this.pick.delete(c); }); }
    if (name === 'spy' && v.round && v.round.no !== this.spyRound) { this.spyRound = v.round.no; this.crossed.clear(); this.sub = null; }
    if (name === 'liars' && v.game && v.game.bid !== this.lastBid) { this.lastBid = v.game.bid; const b = v.game.bid; if (b) this.bid = b.face < 6 ? { count: b.count, face: b.face + 1 } : { count: b.count + 1, face: 2 }; else this.bid = { count: 1, face: 2 }; }
    this.render();
  }

  myTurn() {
    const v = this.v;
    if (!v) return false;
    const seat = v.seats.findIndex((s) => s && s.id === this.me);
    if (this.active === 'blackjack') return Boolean(v.me && (v.me.can || v.me.needInsurance || (v.phase === 'cut' && v.cut === seat)));
    if (this.active === 'liars') return Boolean(v.game && ((v.phase === 'turn' && v.game.turn === seat) || (v.phase === 'drink' && v.game.drinker === seat)));
    if (this.active === 'pool') return Boolean(v.game && ['shoot', 'choose'].includes(v.phase) && v.game.turn === seat);
    if (this.active === 'spy') return Boolean(v.round && ((v.phase === 'playing' && v.round.asker === this.me) || (v.phase === 'vote' && v.me && v.round.vote.target !== this.me && v.round.vote.votes[this.me] === undefined) || (v.phase === 'final' && v.me && !v.round.final.includes(this.me))));
    return Boolean(v.me && (v.me.yourTurn || (v.phase === 'vote' && v.me.alive && v.me.role !== 'narrator' && v.game.votes[this.me] === undefined)));
  }

  // ---------------- clicks and keys ----------------
  click(e) {
    const b = e.target.closest('[data-c]');
    if (!b || b.disabled) return;
    const [what, arg] = b.dataset.c.split(':');
    const v = this.v;
    haptic('tap');
    // Buttons wait until the dealer's or narrator's hands are done; looking things up never waits.
    if (!this.table.ready() && !['sub', 'card', 'count', 'face', 'place', 'tip', 'rules', 'getUp', 'ownPlaces', 'follow', 'above'].includes(what)) return;
    const go = (type, data) => this.act(this.active, type, data);
    switch (what) {
      case 'sub': this.sub = this.sub === arg ? null : arg; this.render(); break;
      case 'card': { const c = Number(arg); if (this.pick.has(c)) this.pick.delete(c); else if (this.pick.size < 3) this.pick.add(c); sfx.play('tap'); this.render(); break; }
      case 'playCards': go('play', { cards: [...this.pick] }); this.pick.clear(); break;
      case 'count': this.bid.count = Math.max(1, Math.min(20, this.bid.count + Number(arg))); this.render(); break;
      case 'face': this.bid.face = Number(arg); this.render(); break;
      case 'bidNow': go('bid', { ...this.bid }); break;
      case 'chip': go('bet', { amount: Math.min(v.max, (this.myBet() || 0) + Number(arg)) }); break;
      case 'betTo': go('bet', { amount: Number(arg) }); break;
      case 'cut': go('cut', { at: Number(($('#cut-at') || {}).value || 50) / 100 }); break;
      case 'target': go(this.sub === 'accuse' ? 'accuse' : b.dataset.act, { target: arg === '-' ? null : arg }); this.sub = null; break;
      case 'place': if (this.sub === 'guess') { this.app.hud.confirm('🎯 Name the place?', `You stop the round and say it's <b>${esc(b.dataset.name)}</b>. If you're wrong, the others win.`, () => go('guess', { location: b.dataset.name }), { ok: 'That’s the place', kind: 'primary' }); } else { const n = b.dataset.name; if (this.crossed.has(n)) this.crossed.delete(n); else this.crossed.add(n); b.classList.toggle('off'); } break;
      case 'tip': this.tip(Number(arg)); this.sub = null; this.render(); break;
      case 'rules': this.rules(this.active); break;
      case 'getUp': this.app.standUp(); break; // ('stand' is a move in Blackjack)
      case 'ownPlaces': this.app.openPlaces(); break;
      case 'follow': this.app.pool.setFollow(!this.app.pool.follow); this.render(); break;
      case 'above': this.app.pool.toggleAbove(); break;
      case 'putDown': this.app.pool.putDown(); this.render(); break;
      case 'liftBall': this.app.pool.lift(); break;
      case 'callNow': this.app.pool.callLikely(); break;
      case 'choose': go('choose', { what: arg }); break;
      default: go(what, arg === undefined ? {} : { [what === 'start' ? 'mode' : 'yes']: what === 'start' ? arg : arg === '1' });
    }
  }

  hotkey(code) {
    if (!this.active || !this.table.ready()) return false;
    const keys = { blackjack: { KeyH: 'hit', KeyS: 'stand', KeyD: 'double', KeyP: 'split', KeyU: 'surrender' }, liars: { KeyL: 'liar', KeyP: 'playCards' } }[this.active];
    const b = keys && keys[code] && this.el.bar.querySelector(`[data-c^="${keys[code]}"]`);
    if (!b || b.disabled) return false;
    b.click();
    return true;
  }

  myBet() { const v = this.v; const k = v.seats.findIndex((s) => s && s.id === this.me); return v.bets[k]; }
  name(id) { const v = this.v; const s = v.seats.find((x) => x && x.id === id); const p = (v.game && v.game.players || (v.round && v.round.players) || []).find((x) => x.id === id); return esc((s || p || {}).name || 'Somebody'); }

  // ---------------- words ----------------
  caption(name, text, ev = {}) {
    if (this.active ? this.active !== name : false) return;
    const who = { poker: '🤵 Dealer', blackjack: '🤵 Dealer', werewolf: '📖 Narrator', spy: `🕵️ ${NAMES.spy}`, liars: '🌶️', pool: '🎱' }[name];
    const seat = name === 'liars' && ev.seat !== undefined && this.tables[name].state.seats[ev.seat];
    const speaker = name === 'liars' && seat && ['play', 'bid', 'liar'].includes(ev.t) ? esc(seat.name) : who;
    this.el.cap.innerHTML = `<b>${speaker}</b> ${ev.t === 'liar' ? 'GËNJESHTAR! <span class="muted">(Liar!)</span>' : esc(text)}`;
    this.el.cap.className = ev.big || ev.t === 'liar' ? 'big' : '';
    this.capUntil = performance.now() + Math.max(1700, 1100 + text.length * 45);
  }

  /** Close your eyes. */
  dark(v) {
    const g = v && v.game;
    const alive = v && v.me && v.me.alive && v.me.role !== 'narrator';
    const eyes = Boolean(g && v.night && alive);
    const mine = eyes && v.me.yourTurn;
    this.el.dark.className = eyes ? (mine ? 'mine' : 'shut') : '';
    this.el.dark.innerHTML = eyes && !mine ? '<div><span>🌙</span>Close your eyes…</div>' : '';
  }

  // ---------------- drawing ----------------
  tick() {
    const cap = this.el.cap;
    if (this.capUntil && performance.now() > this.capUntil) { this.capUntil = 0; cap.classList.add('hidden'); }
    if (!this.active || !this.v) return;
    const t = this.table;
    const v = t.view;
    const left = t.left(v.phase === 'vote' && this.active === 'spy' ? v.remaining : v.round && v.round.clock && this.active === 'spy' ? v.round.clock : v.remaining);
    const ready = t.ready();
    this.el.bar.classList.toggle('wait', !ready);
    this.el.bar.classList.toggle('mine', this.wasMine && ready);
    const bar = $('.cb-timer i', this.el.bar);
    if (bar) {
      const key = `${v.phase}|${v.round ? v.round.turn ?? '' : ''}|${v.game ? v.game.turn : ''}`;
      if (key !== this.timeKey || left > this.timeMax) { this.timeKey = key; this.timeMax = Math.max(left, 1); }
      bar.style.width = `${left ? Math.min(100, (left / this.timeMax) * 100) : 0}%`;
      bar.parentElement.classList.toggle('low', left > 0 && left < 6000);
    }
    if (this.active === 'pool') this.el.bar.style.setProperty('--ring', `${left && this.timeMax ? Math.round((left / this.timeMax) * 360) : 0}deg`);
    const txt = $('.cb-clock', this.el.bar);
    if (txt) txt.textContent = left && ready ? clock(left) : '';
    if (ready !== this.wasReady) { this.wasReady = ready; if (ready) this.render(); }
  }

  render() {
    const v = this.v;
    if (!this.active || !v) { this.el.bar.innerHTML = ''; this.html = ''; return; }
    if (this.active === 'werewolf') this.dark(v); else this.dark(null);
    const { status, main = '', extra = '' } = this[this.active](v);
    this.el.bar.classList.toggle('pool', this.active === 'pool');
    const html = `<div class="cb-timer"><i></i></div><div class="cb-status"><span>${status}</span><b class="cb-clock"></b></div>${main ? `<div class="cb-main">${main}</div>` : ''}${extra}`;
    // While a finger holds the "look" button it has to stay where it is.
    if (html !== this.html && !this.touchPeek) { this.html = html; this.el.bar.innerHTML = html; }
    this.renderPanel(v);
    this.tick();
  }

  people(act, list, { none } = {}) {
    return `<div class="cb-people">${list.map((p) => `<button class="btn" data-c="target:${esc(p.id)}" data-act="${act}">${esc(p.name)}${p.note ? ` <span class="muted">${p.note}</span>` : ''}</button>`).join('')}${none ? `<button class="btn ghost" data-c="target:-" data-act="${act}">${none}</button>` : ''}</div>`;
  }

  blackjack(v) {
    const k = v.seats.findIndex((s) => s && s.id === this.me);
    const btn = (c, label, key, cls = '', on = true) => `<button class="btn big ${cls} ${v.me && v.me.hint === c && bjHint() ? 'hinted' : ''}" data-c="${c}" ${on ? '' : 'disabled'}>${label}${key ? K(key) : ''}</button>`;
    const tipping = this.sub === 'tip' ? `<div class="cb-row">Tip the dealer: ${[5, 10, 25].map((n) => `<button class="btn small" data-c="tip:${n}">${n}</button>`).join('')}</div>` : '';
    const tip = '<button class="btn icon" data-c="sub:tip" title="Tip the dealer" aria-label="Tip the dealer">🪙</button>';
    const rules = '<button class="btn icon" data-c="rules" title="Rules" aria-label="Rules">📜</button>';
    if (v.phase === 'idle' || v.phase === 'betting') {
      const bet = v.bets[k] || 0;
      const last = v.me ? v.me.lastBet : 0;
      const chips = [5, 25, 100, 500].filter((n) => bet + n <= v.max && (bet || n >= v.min)).slice(0, 4);
      const first = !bet && !chips.includes(v.min) ? `<button class="btn chip" data-c="betTo:${v.min}">${fmt(v.min)}</button>` : '';
      return {
        status: bet ? `Your bet: <b class="gold">${fmt(bet)} Maka</b>${v.phase === 'betting' ? ' · cards come when time is up' : ''}` : `Place your bet <span class="muted">· ${fmt(v.min)}–${fmt(v.max)} Maka</span>`,
        main: `${first}${chips.map((n) => `<button class="btn chip c${n}" data-c="chip:${n}">+${n}</button>`).join('')}
          ${!bet && last >= v.min && last <= v.max ? `<button class="btn" data-c="betTo:${last}">↺ Repeat ${fmt(last)}</button>` : ''}
          ${bet ? `<button class="btn ghost" data-c="unbet">Take back</button><button class="btn primary" data-c="deal">Deal</button>` : ''}${tip}${rules}`,
        extra: tipping,
      };
    }
    if (v.phase === 'cut') {
      if (v.cut !== k) return { status: `${esc(v.seats[v.cut] ? v.seats[v.cut].name : 'Somebody')} cuts the cards…` };
      return { status: '✂️ Cut the cards: how deep?', main: '<input type="range" id="cut-at" min="5" max="95" value="50" aria-label="How deep to cut"><button class="btn primary big" data-c="cut">Cut here</button>' };
    }
    if (v.me && v.me.needInsurance) {
      const h = v.round.hands.find((x) => x.id === this.me);
      return { status: '🛡️ Insurance? <span class="muted">Pays 2 to 1 if the dealer has Blackjack.</span>', main: `<button class="btn big" data-c="insurance:1">Yes, ${fmt(Math.floor(h.bet / 2))} Maka</button><button class="btn big primary" data-c="insurance:0">No</button>` };
    }
    const r = v.round;
    const mine = r ? r.hands.map((h, i) => ({ ...h, i })).filter((h) => h.id === this.me) : [];
    const res = { win: 'You win', lose: 'You lose', push: 'Push: your bet comes back', blackjack: 'Blackjack!', bust: 'Bust', surrender: 'Surrendered' };
    if (v.me && v.me.can && r.turn >= 0) {
      const h = r.hands[r.turn];
      const c = v.me.can;
      const many = mine.length > 1 ? ` <span class="muted">· hand ${mine.findIndex((x) => x.i === r.turn) + 1} of ${mine.length}</span>` : '';
      return {
        status: `<b class="gold">${esc(h.call)}</b>${many} <span class="muted">· dealer shows ${this.showing(r.dealer[0])}</span>`,
        main: `${btn('hit', '👇 Hit', 'H', 'primary')}${btn('stand', '✋ Stand', 'S')}${c.double ? btn('double', '×2 Double', 'D') : ''}${c.split ? btn('split', '⇆ Split', 'P') : ''}${c.surrender ? btn('surrender', '🏳️', 'U', 'ghost') : ''}`,
      };
    }
    if (v.phase === 'settling' && mine.length) return { status: mine.map((h) => { const net = h.pay - h.bet; return `<b class="${net > 0 ? 'good' : net < 0 ? 'bad' : ''}">${res[h.result] || ''}${net ? ` ${net > 0 ? '+' : '−'}${fmt(Math.abs(net))}` : ''}</b>`; }).join(' · '), main: `${tip}`, extra: tipping };
    const turn = r && r.turn >= 0 ? r.hands[r.turn] : null;
    return { status: `${mine.length ? `<b>${mine.map((h) => esc(h.call)).join(' / ')}</b> · ` : '<span class="muted">You can bet in the next round.</span> '}${turn && turn.id !== this.me && this.table.ready() ? `${esc(turn.name)} is deciding…` : 'The dealer is busy…'}` };
  }
  showing(c) { return !c ? '?' : c[0] === 'T' ? '10' : { A: 'an ace', K: 'a king', Q: 'a queen', J: 'a jack' }[c[0]] || c[0]; }

  liars(v) {
    const n = v.seats.filter(Boolean).length;
    const g = v.game;
    const rules = '<button class="btn icon" data-c="rules" title="Rules" aria-label="Rules">📜</button>';
    if (!g || v.phase === 'idle' || v.phase === 'over') {
      const w = g && v.phase === 'over' ? g.players.find((p) => p.id === g.winner) : null;
      return {
        status: w ? `🏆 <b class="gold">${esc(w.name)}</b> is the last one sitting!` : n < 2 ? 'Waiting for one more player…' : `Ready when you are.${v.buyIn ? ` Everybody puts in <b>${fmt(v.buyIn)} Maka</b>.` : ''}`,
        main: v.phase === 'over' ? '' : `<button class="btn big primary" data-c="start:deck" ${n < 2 ? 'disabled' : ''}>🃏 ${NAMES.liars}</button><button class="btn big" data-c="start:dice" ${n < 2 ? 'disabled' : ''}>🎲 Liar's Dice</button>${rules}`,
      };
    }
    const me = v.me;
    const seat = v.seats.findIndex((s) => s && s.id === this.me);
    const at = (k) => { const p = g.players.find((x) => x.seat === k); return p ? esc(p.name) : '…'; };
    if (v.phase === 'drink') {
      const p = g.players.find((x) => x.seat === g.drinker);
      if (g.drinker !== seat) return { status: `😰 ${at(g.drinker)} has to drink cup ${p.cups + 1} of 6…` };
      return { status: `Cup ${p.cups + 1} of 6. One of the ${6 - p.cups} left is the chili.`, main: '<button class="btn big danger" data-c="drink">🌶️ Drink it</button>' };
    }
    if (!me) return { status: 'A game is running. You can play in the next one.' };
    if (!me.alive) return { status: '🥛 You are out. Sip your milk and watch the others sweat.' };
    const mine = g.turn === seat;
    const claim = g.mode === 'deck' && g.last ? `${at(g.last.seat)} says: ${g.last.count} ${LIAR_CARDS[g.table].name}.` : g.bid ? `${at(g.bid.seat)} says: ${g.bid.count} × ${'⚀⚁⚂⚃⚄⚅'[g.bid.face - 1]}.` : '';
    const liar = me.canCall && mine ? `<button class="btn big danger" data-c="liar">🫵 GËNJESHTAR!${K('L')}</button>` : '';
    if (g.mode === 'deck') {
      // Your cards are in your hands (Space). The bar shows them when you have to choose.
      const cards = !mine && !this.app.peeking ? this.peekButton('🂠 My cards') : `<div class="lc-hand ${mine && !me.mustCall ? '' : 'idle'}">${me.hand.map((c) => `<button class="lc pic ${this.pick.has(c.c) ? 'on' : ''}" style="background-image:url(${liarCardUrl(c.k)})" data-c="card:${c.c}" ${mine && !me.mustCall ? '' : 'disabled'} aria-label="${LIAR_CARDS[c.k].name}" title="${LIAR_CARDS[c.k].name}"></button>`).join('')}</div>`;
      const s = this.pick.size;
      return {
        status: mine ? (me.mustCall ? `${claim} <b>You have to call.</b>` : `${claim} <b>Your turn: ${LIAR_CARDS[g.table].name}.</b>`) : `${claim} <span class="muted">${at(g.turn)} is thinking…</span>`,
        main: `${cards}${mine && !me.mustCall ? `<button class="btn big primary" data-c="playCards" ${s ? '' : 'disabled'}>${s ? `Play ${s} as ${LIAR_CARDS[g.table].name}` : 'Pick 1–3 cards'}${s ? K('P') : ''}</button>` : ''}${liar}`,
      };
    }
    const ok = !g.bid || this.bid.count > g.bid.count || (this.bid.count === g.bid.count && this.bid.face > g.bid.face);
    const total = g.players.reduce((a, p) => a + (p.alive ? p.dice : 0), 0);
    return {
      status: `${claim} ${mine ? '<b>Raise it, or call.</b>' : `<span class="muted">${at(g.turn)} is thinking…</span>`} <span class="muted">${mine || this.app.peeking ? `· yours: ${me.dice.map((d) => '⚀⚁⚂⚃⚄⚅'[d - 1]).join(' ')} ` : ''}· ${total} dice in all</span>`,
      main: mine ? `<div class="bid"><button class="btn icon" data-c="count:-1" aria-label="Fewer">−</button><b>${this.bid.count}</b><button class="btn icon" data-c="count:1" aria-label="More">+</button><span>×</span>${[2, 3, 4, 5, 6].map((f) => `<button class="die ${this.bid.face === f ? 'on' : ''}" data-c="face:${f}" aria-label="${f}">${'⚀⚁⚂⚃⚄⚅'[f - 1]}</button>`).join('')}</div><button class="btn big primary" data-c="bidNow" ${ok && this.bid.count <= total ? '' : 'disabled'}>Bid</button>${liar}` : this.peekButton('🎲 My dice'),
    };
  }

  pool(v) { return poolBar(this, v); }

  peekButton(label) { return `<button class="btn peek" data-peek="1">${label}${isMobile() ? '' : ' <kbd>Space</kbd>'}</button>`; }

  spy(v) {
    const n = v.seats.filter(Boolean).length;
    const r = v.round;
    const rules = '<button class="btn icon" data-c="rules" title="Rules" aria-label="Rules">📜</button>';
    if (!r || v.phase === 'idle' || v.phase === 'reveal') {
      const w = r && r.result;
      const text = { caught: 'The spy was caught!', innocent: 'You convicted an innocent player. The spy wins!', guessed: 'The spy named the place!', wrongGuess: 'The spy named the wrong place!', undecided: 'Nobody was convicted. The spy gets away!', void: 'The round was called off.' };
      return {
        status: w ? `<b class="gold">${text[w.how] || 'The round is over.'}</b> ${this.name(w.spy)} was the spy at <b>${esc(w.location)}</b>${r.en && r.en[w.location] ? ` (${esc(r.en[w.location])})` : ''}.` : n < 3 ? `Waiting for ${3 - n} more player${n === 2 ? '' : 's'}…` : 'Everybody here? One of you will be the spy.',
        main: v.phase === 'idle' ? `<button class="btn big primary" data-c="start" ${n < 3 ? 'disabled' : ''}>🕵️ Start a round</button>${this.app.room.hostId === this.me ? '<button class="btn" data-c="ownPlaces">➕ Own places</button>' : ''}${rules}` : '',
      };
    }
    if (!v.me) return { status: 'A round is running. You can join the next one.' };
    const others = r.players.filter((p) => p.id !== this.me && v.seats.some((s) => s && s.id === p.id));
    const look = this.peekButton('📁 My folder');
    if (v.phase === 'vote') {
      const V = r.vote;
      if (V.target === this.me) return { status: `😳 <b>${this.name(V.by)} accuses you!</b> The others are voting.`, main: look };
      const done = V.votes[this.me] !== undefined;
      return { status: `<b>Is ${this.name(V.target)} the spy?</b> <span class="muted">Everybody has to agree.</span>`, main: done ? '<span class="muted">Waiting for the others…</span>' : `<button class="btn big primary" data-c="vote:1">👍 Yes</button><button class="btn big" data-c="vote:0">👎 No</button>` };
    }
    if (v.phase === 'final') return { status: '⏱️ <b>Time is up. Who is the spy?</b>', main: r.final.includes(this.me) ? '<span class="muted">Waiting for the others…</span>' : this.people('suspect', others) };
    const asking = r.asker === this.me;
    const me = r.players.find((p) => p.id === this.me);
    const list = this.sub === 'places' || this.sub === 'guess' ? `<div class="cb-places ${this.sub}">${this.sub === 'guess' ? '<p>Where are they? Tap the place.</p>' : ''}${r.list.map((l, i) => `<button data-c="place:${i}" data-name="${esc(l)}" class="${this.sub === 'places' && this.crossed.has(l) ? 'off' : ''}">${esc(l)}${r.en && r.en[l] ? `<small>${esc(r.en[l])}</small>` : ''}</button>`).join('')}</div>` : '';
    return {
      status: asking ? '🔦 <b>You ask the next question.</b> Say it out loud, then tap who you asked:' : `🔦 ${this.name(r.asker)} asks the next question.`,
      main: `${this.sub === 'accuse' ? `<span>Who is the spy?</span>${this.people('accuse', others)}<button class="btn ghost" data-c="sub:accuse">Cancel</button>` : `${asking ? this.people('ask', others.filter((p) => p.id !== r.before || others.length === 1)) : ''}
        <div class="cb-tools">${look}<button class="btn ${this.sub === 'places' ? 'on' : ''}" data-c="sub:places">🗺️ Places</button>${me && !me.accused ? '<button class="btn" data-c="sub:accuse">☝️ Accuse</button>' : ''}${v.me.spy ? `<button class="btn danger" data-c="sub:guess">🎯 Name the place</button>` : ''}</div>`}`,
      extra: list,
    };
  }

  werewolf(v) {
    const n = v.seats.filter(Boolean).length;
    const g = v.game;
    const rules = '<button class="btn icon" data-c="rules" title="Rules" aria-label="Rules">📜</button>';
    if (!g || v.phase === 'idle' || v.phase === 'over') {
      const need = v.min + (v.humanNarrator ? 1 : 0);
      return {
        status: g && v.phase === 'over' ? `<b class="gold">${g.winner === 'wolves' ? '🐺 The werewolves win!' : '🌅 The village wins!'}</b> <span class="muted">${g.players.filter((p) => p.role === 'wolf').map((p) => esc(p.name)).join(' and ')} ${g.players.filter((p) => p.role === 'wolf').length > 1 ? 'were the werewolves' : 'was the werewolf'}.</span>` : n < need ? `Waiting for ${need - n} more player${need - n === 1 ? '' : 's'}…` : `${n} at the table.${v.humanNarrator ? ' Whoever starts is the narrator.' : ''}`,
        main: v.phase === 'over' ? '' : `<button class="btn big primary" data-c="start" ${n < need ? 'disabled' : ''}>🐺 Start the game</button>${rules}`,
      };
    }
    const me = v.me;
    if (!me) return { status: `A game is running (${v.night ? 'night' : 'day'} ${g.n}). You can join the next one.` };
    const R = ROLES[me.role] || ROLES.villager;
    const alive = g.players.filter((p) => p.alive);
    if (me.role === 'narrator') return { status: `📖 You're the narrator. <span class="muted">${v.phase === 'discuss' ? 'They are talking.' : 'You see everything.'}</span>`, main: '<button class="btn primary" data-c="next">Go on ▶</button>' };
    if (me.ghost) return { status: '👻 You are a ghost: you see every role, and only other ghosts can hear you.' };
    const look = this.peekButton('🃏 My card');
    if (v.phase === 'roles') return { status: '<b>Look at your card.</b> Nobody else may see it.', main: `${look}<button class="btn primary" data-c="ready">I know who I am</button>` };
    const last = me.findings && me.findings.length ? me.findings[me.findings.length - 1] : null;
    const found = last ? `<div class="cb-find ${last.wolf ? 'wolf' : ''}">🔍 <b>${this.name(last.id)}</b> – ${last.wolf ? 'WEREWOLF' : 'NOT a werewolf'}</div>` : '';
    if (v.night) {
      if (!me.yourTurn) return { status: '🌙 It is night.', main: me.role === 'detective' && v.phase === 'detective' ? found : '' };
      if (v.phase === 'wolves') { const mates = alive.filter((p) => p.role === 'wolf' && p.id !== this.me); return { status: `🐺 <b>Choose a victim.</b> ${mates.length ? `<span class="muted">With ${mates.map((p) => esc(p.name)).join(' and ')}: you all have to agree.</span>` : ''}`, main: this.people('wolf', alive.filter((p) => p.role !== 'wolf').map((p) => ({ ...p, note: Object.values(me.picks || {}).includes(p.id) ? '🐺' : '' }))) }; }
      if (v.phase === 'doctor') return { status: '💉 <b>Who do you protect tonight?</b>', main: this.people('protect', alive.filter((p) => p.id !== me.protectedLast).map((p) => ({ ...p, note: p.id === this.me ? '(you)' : '' }))) };
      const known = new Set((me.findings || []).map((f) => f.id));
      return { status: '🔍 <b>Who do you want to know about?</b>', main: this.people('investigate', alive.filter((p) => p.id !== this.me && !known.has(p.id))) };
    }
    if (v.phase === 'vote') {
      const list = alive.filter((p) => p.id !== this.me && (!g.revote || g.revote.includes(p.id)));
      const mine = g.votes[this.me];
      return { status: `☝️ <b>${g.revote ? 'A tie. Vote again' : 'Point at your suspect'}.</b>${mine ? ` <span class="muted">You point at ${this.name(mine)}.</span>` : ''}`, main: this.people('vote', list, { none: 'Nobody' }) };
    }
    return { status: `☀️ Day ${g.n}. Talk! <span class="muted">${R.icon} You are ${me.role === 'villager' ? 'a' : 'the'} ${R.name.toLowerCase()}.</span>`, main: `<div class="cb-tools">${look}<button class="btn" data-c="skipTalk">⏩ Vote now${g.skips ? ` (${g.skips}/${alive.length})` : ''}</button></div>`, extra: found };
  }

  // ---------------- the side panel, TAB and the phone's sheet ----------------
  scores(name = this.active) {
    const v = this.tables[name].view;
    if (!v) return '';
    const here = v.seats.filter(Boolean);
    if (name === 'pool') {
      if (v.game && v.game.mode !== 'practice') return `<div class="ps col">${poolScore(v.game)}</div>`;
      const won = new Map(v.session.map((s) => [s.name, s.wins]));
      return `<table class="score-table"><thead><tr><th>Player</th><th class="num">Wins</th></tr></thead><tbody>${here.map((p) => `<tr class="${p.id === this.me ? 'me' : ''}"><td>${esc(p.name)}</td><td class="num">${won.get(p.name) || 0}</td></tr>`).join('')}</tbody></table>`;
    }
    if (name === 'blackjack') {
      const net = new Map(v.session.map((s) => [s.name, s.net]));
      return `<table class="score-table"><thead><tr><th>Player</th><th class="num">Bet</th><th class="num">Tonight</th></tr></thead><tbody>${here.map((p) => { const h = v.round && v.round.hands.filter((x) => x.id === p.id); const bet = h && h.length ? h.reduce((a, x) => a + x.bet, 0) : v.bets[p.seat] || 0; const n = net.get(p.name) || 0; return `<tr class="${p.id === this.me ? 'me' : ''}"><td>${esc(p.name)}</td><td class="num">${bet || ''}</td><td class="num">${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(n))}</td></tr>`; }).join('')}</tbody></table><p class="muted small">🪙 Dealer tips tonight: <b>${fmt(v.tips)} Maka</b></p>`;
    }
    if (name === 'spy') return `<table class="score-table"><thead><tr><th>Player</th><th class="num">Points</th></tr></thead><tbody>${here.map((p) => `<tr class="${p.id === this.me ? 'me' : ''}"><td>${esc(p.name)}</td><td class="num">${(v.scores.find((s) => s.id === p.id) || {}).points || 0}</td></tr>`).join('')}</tbody></table>`;
    const wins = new Map(v.session.map((s) => [s.name, s.wins || 0]));
    return `<table class="score-table"><thead><tr><th>Player</th><th></th><th class="num">Wins</th></tr></thead><tbody>${here.map((p) => { const q = v.game && v.phase !== 'idle' ? v.game.players.find((x) => x.id === p.id) : null; const note = !q ? '' : !q.alive ? '👻 out' : name === 'liars' ? `🌶️ ${q.cups}/6` : ''; return `<tr class="${p.id === this.me ? 'me' : ''}"><td>${esc(p.name)}${q && q.role && (!q.alive || q.id === this.me || v.phase === 'over' || (v.me && v.me.ghost)) ? ` ${q.alive && q.id === this.me ? '' : ROLES[q.role].icon}` : ''}</td><td>${note}</td><td class="num">${wins.get(p.name) || 0}</td></tr>`; }).join('')}</tbody></table>`;
  }

  renderPanel(v) {
    const name = this.active;
    const S = v;
    const info = name === 'blackjack' ? `Bets ${fmt(S.min)}–${fmt(S.max)} Maka · Blackjack pays 3 to 2` : name === 'liars' ? (S.buyIn ? `Buy-in ${fmt(S.buyIn)} Maka` : 'No buy-in') : name === 'pool' ? `${S.fee ? `Stake ${fmt(S.fee)} Maka · ` : ''}${S.clock ? `${S.clock} s a shot` : 'No shot clock'}` : name === 'spy' ? `${S.minutes} minutes a round` : `${S.minutes} minutes to talk`;
    const html = `<h3>${TABLES[name].icon} ${TABLES[name].name}</h3><p class="muted small">${info}</p>${this.scores(name)}
      ${name === 'blackjack' ? `<label class="check-row"><input type="checkbox" id="bj-hint" ${bjHint() ? 'checked' : ''}> Show the basic strategy</label><label class="check-row"><input type="checkbox" id="bj-tip" ${autoTip() ? 'checked' : ''}> Tip the dealer on big wins</label>` : ''}
      <div class="lp-btns"><button class="btn small" data-c="rules">📜 Rules</button><button class="btn small ghost" data-c="getUp">🚶 Stand up</button></div>`;
    if (html === this.panelHtml) return;
    this.panelHtml = html;
    this.el.panel.innerHTML = html;
    const h = $('#bj-hint', this.el.panel);
    if (h) { h.onchange = () => { setBjHint(h.checked); this.render(); }; $('#bj-tip', this.el.panel).onchange = (e) => setAutoTip(e.target.checked); }
  }

  /** A big win with "tip automatically" on: 5% of it, as 5, 10 or 25. */
  autoTipFor(v) {
    if (!autoTip() || v.phase !== 'settling' || !v.round || this.tipped === v.round.no) return;
    const net = v.round.hands.filter((h) => h.id === this.me).reduce((a, h) => a + h.pay - h.bet, 0);
    if (net < 100) return;
    this.tipped = v.round.no;
    this.tip(net >= 500 ? 25 : net >= 200 ? 10 : 5, true);
  }
}
