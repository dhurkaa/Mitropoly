import * as sfx from './sfx.js';
import { bestHand } from './pokerEval.js';
import { validateBet, betLabel } from './betInput.js';
import { isMobile, prefs, haptic } from './device.js';
import { openKeypad } from './keypad.js';
import { isImmersive } from './ui.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = document) => root.querySelector(sel);
const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
/** 754000 → "12:34", 4 h → "4:00:00". */
const fmtWait = (ms) => {
  const t = Math.ceil(ms / 1000);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};
const ACTION_MS = 30000;

function cardHtml(code, big) {
  if (!code || code === '??') return `<div class="pcard back ${big ? 'big' : ''}"></div>`;
  const r = code[0] === 'T' ? '10' : code[0];
  const red = code[1] === 'h' || code[1] === 'd';
  return `<div class="pcard ${red ? 'red' : ''} s-${code[1]} ${big ? 'big' : ''}"><span class="r">${r}</span><span class="s">${SUIT[code[1]]}</span></div>`;
}

/** A hole card that flips between its back and its face (peeking). */
const flipCard = (code) => `<div class="flip"><div class="side back-side">${cardHtml('??', true)}</div><div class="side face-side">${cardHtml(code, true)}</div></div>`;

const RANK_WORD = { 2: 'Twos', 3: 'Threes', 4: 'Fours', 5: 'Fives', 6: 'Sixes', 7: 'Sevens', 8: 'Eights', 9: 'Nines', 10: 'Tens', 11: 'Jacks', 12: 'Queens', 13: 'Kings', 14: 'Aces' };
const RANK_ONE = { 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine', 10: 'Ten', 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace' };
const rankNum = (c) => '23456789TJQKA'.indexOf(c[0]) + 2;
const short = (r) => (r <= 10 ? `${r}s` : RANK_WORD[r]);

/** The made hand in plain words: "Pair of 9s", "Two Pair, Kings and 9s", "Ace high", "Flush". */
export function madeHand(hole, board = []) {
  if (!hole || hole.length !== 2 || hole[0] === '??') return '';
  if (board.length < 3) {
    const [a, b] = hole.map(rankNum);
    return a === b ? `Pair of ${short(a)}` : `${RANK_ONE[Math.max(a, b)]} high`;
  }
  const best = bestHand([...hole, ...board]);
  const [cat, r1, r2] = best.score;
  if (cat === 0) return `${RANK_ONE[r1]} high`;
  if (cat === 1) return `Pair of ${short(r1)}`;
  if (cat === 2) return `Two Pair, ${short(r1)} and ${short(r2)}`;
  if (cat === 3) return `Three of a Kind, ${short(r1)}`;
  if (cat === 6) return `Full House, ${short(r1)} full of ${short(r2)}`;
  if (cat === 7) return `Four of a Kind, ${short(r1)}`;
  return best.name;
}

const CORNER_UP_KEY = 'mitropoly.cornerFaceUp';
const CORNER_HINT_KEY = 'mitropoly.cornerHintHands';
const CORNER_HINT_HANDS = 5; // the "Hold SPACE" hint goes away after this many hands
export const cornerFaceUp = () => localStorage.getItem(CORNER_UP_KEY) === 'on';
export const setCornerFaceUp = (on) => localStorage.setItem(CORNER_UP_KEY, on ? 'on' : 'off');

/**
 * Poker table UI: your cards (face down until you hold Space), the bet box and buttons,
 * the seat list with your saved bankroll, and the results banner.
 */
export class PokerHud {
  constructor({ me, currency, emit, toast, onPeek, onVoiceLines, onScoreboard, onTip }) {
    this.me = me;
    this.currency = currency;
    this.emit = emit;
    this.toast = toast;
    this.onPeek = onPeek || (() => {});
    this.onVoiceLines = onVoiceLines || (() => {});
    this.onTip = onTip || (() => {});
    this.onScoreboard = onScoreboard || (() => {});
    this.state = null;
    this.active = false;
    this.peeking = false;
    this.betText = null;
    this.lastLogSeq = 0;
    this.el = { panel: $('#poker-panel'), bar: $('#poker-bar'), banner: $('#poker-banner'), corner: $('#hole-corner') };
    // Your hole cards in the bottom-left corner, in every camera view. Press and hold them to peek.
    this.corner = { key: '', shown: false, hintHand: -1 };
    this.el.corner.addEventListener('pointerdown', (e) => {
      if (!this.peekable()) return;
      e.preventDefault();
      this.touchPeek = true;
      this.onPeek(true);
    });
    setInterval(() => this.tickTimer(), 200);
    // Touch screens: press and hold the cards to peek.
    const release = () => { if (this.touchPeek) { this.touchPeek = false; this.onPeek(false); } };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
  }

  money(n) { return `${n} ${this.currency}`; }
  mySeat() { return this.state ? this.state.seats.find((s) => s && s.id === this.me) : null; }

  setActive(on) {
    this.active = on;
    this.el.panel.classList.toggle('hidden', !on);
    this.el.bar.classList.toggle('hidden', !on);
    if (!on) { this.el.banner.classList.add('hidden'); if (this.pad) this.pad.close(); }
    if (on && this.state) this.render();
    if (!on) this.renderCorner();
  }

  /**
   * The corner slot: two cards held like a hand, bottom left. Face down unless you're peeking,
   * they're shown at the showdown, or Settings says always face up. Slides in when the cards are
   * dealt, away to the left when you fold, and out when the hand is over.
   */
  renderCorner() {
    const el = this.el.corner;
    const s = this.state;
    const me = this.active ? this.mySeat() : null;
    const h = s && s.hand;
    const hole = me && me.hole;
    const dealt = Boolean(h && me && me.inHand && hole && hole.length === 2 && hole[0] !== '??');
    const key = dealt ? `${s.handNo}:${hole.join('')}` : '';
    document.body.classList.toggle('hole-corner-on', dealt && !me.folded);
    if (!dealt) {
      if (this.corner.shown) { el.classList.remove('in', 'up'); el.classList.add('out'); this.corner.shown = false; }
      return;
    }
    if (key !== this.corner.key) {
      // A new hand: new cards, and they slide in with the deal.
      this.corner.key = key;
      el.innerHTML = `<div class="hc-cards">${hole.map((c, i) => `<div class="hc-card hc-${i}">${flipCard(c)}</div>`).join('')}</div><div class="hc-label" aria-live="polite"></div>`;
      el.classList.remove('in', 'out', 'folded', 'up');
      void el.offsetWidth; // restart the slide-in
      el.classList.remove('hidden');
      el.classList.add('in');
      this.corner.shown = true;
      if (this.corner.hintHand !== s.handNo) {
        this.corner.hintHand = s.handNo;
        localStorage.setItem(CORNER_HINT_KEY, String(Number(localStorage.getItem(CORNER_HINT_KEY) || 0) + 1));
      }
    }
    if (me.folded) { el.classList.add('folded'); el.classList.remove('up'); document.body.classList.remove('hole-corner-on'); return; }
    const up = this.peeking || this.revealed() || cornerFaceUp();
    el.classList.toggle('up', up);
    const label = $('.hc-label', el);
    const hint = Number(localStorage.getItem(CORNER_HINT_KEY) || 0) <= CORNER_HINT_HANDS;
    const text = up ? `<span class="hc-hand">${esc(madeHand(hole, h.board))}</span>` : hint ? 'Hold <kbd>SPACE</kbd>' : '';
    if (label.innerHTML !== text) label.innerHTML = text;
    el.title = up ? '' : 'Hold SPACE (or press and hold here) to peek';
  }

  act(type, data) {
    sfx.play('click');
    // Immersive HUD: the bet strip slides away as soon as you act.
    if (isImmersive() && type !== 'rebuy') this.el.bar.classList.add('idle');
    if (type !== 'rebuy') { this.acted = true; this.render(); } // until the table has shown it
    this.emit('poker', { type, data }, (res) => { if (!res.ok) { this.acted = false; this.render(); this.toast(`⚠️ ${esc(res.error)}`, 'err'); } });
  }

  /** at: when the server sent it (its clocks count from there). */
  setState(state, fresh, feed, at = performance.now()) {
    const prevTurn = this.state && this.state.hand ? this.state.hand.toActSeat : -1;
    const prevHand = this.state ? this.state.handNo : -1;
    this.acted = false;
    this.state = state;
    this.received = at;
    // Rebuy cooldown: the server says how long is left; count down locally.
    if (state.me && Number.isFinite(state.me.rebuyIn)) this.rebuyAt = this.received + state.me.rebuyIn;
    state.log.filter((l) => l.seq > this.lastLogSeq).forEach((l) => feed(`♠ ${esc(l.text)}`));
    if (state.log.length) this.lastLogSeq = Math.max(this.lastLogSeq, state.log[state.log.length - 1].seq);
    if (!this.active) return;
    const me = this.mySeat();
    fresh.forEach((ev) => {
      // Cards and chips are heard in 3D from the table (world.js); these are personal cues.
      if (ev.t === 'win' && ev.winners.some((w) => w.id === this.me)) haptic('win');
      if (ev.t === 'win') { sfx.play(ev.winners.some((w) => w.id === this.me) ? 'win' : 'pay'); this.showResults(); }
    });
    const h = state.hand;
    if (h && me && h.toActSeat === me.seat && prevTurn !== me.seat) { sfx.play('turn'); haptic('turn'); this.betText = null; }
    if (state.handNo !== prevHand) this.betText = null;
    this.render();
  }

  /** True if I have live hole cards that are still face down (so there is something to peek at). */
  peekable() {
    const s = this.state;
    const me = this.mySeat();
    if (!s || !s.hand || !me || !me.inHand || me.folded || !me.hole || me.hole.length !== 2 || me.hole[0] === '??') return false;
    return !this.revealed();
  }

  /** At showdown your cards turn up for everyone, you included. */
  revealed() {
    const h = this.state && this.state.hand;
    return Boolean(this.state.phase === 'showdown' && h && h.results && !h.results.byFold && (h.results.hands || []).some((x) => x.id === this.me));
  }

  /** Flip the cards in the panel without rebuilding it (so the flip animates). */
  setPeek(on) {
    this.peeking = on;
    this.renderCorner();
    const cards = $('.p-cards', this.el.bar);
    if (cards) cards.classList.toggle('peek', on);
    const hint = $('.peek-hint', this.el.bar);
    if (hint) hint.innerHTML = this.peekHint();
  }

  peekHint() {
    if (this.peeking) return `<span class="hn">${esc(this.handName() || 'Your cards')}</span>`;
    return isMobile() ? 'Hold to peek' : 'Hold <kbd>SPACE</kbd> to peek';
  }

  handName() {
    const h = this.state && this.state.hand;
    const me = this.mySeat();
    const hole = me && me.hole;
    if (!hole || hole.length !== 2 || hole[0] === '??') return '';
    if (h && h.board.length >= 3) return bestHand([...hole, ...h.board]).name;
    const rank = (c) => (c[0] === 'T' ? '10' : c[0]);
    return hole[0][0] === hole[1][0] ? 'Pocket pair' : `${rank(hole[0])}-${rank(hole[1])}${hole[0][1] === hole[1][1] ? ' suited' : ''}`;
  }

  showResults() {
    const h = this.state.hand;
    if (!h || !h.results) return;
    // Immersive HUD: no banner; the hands are on the table and the winner's hand floats over their head.
    if (isImmersive()) return;
    const byId = new Map(this.state.seats.filter(Boolean).map((s) => [s.id, s]));
    const lines = h.results.winners.map((w) => `<b>${esc(byId.get(w.id)?.name || 'Player')}</b> wins ${this.money(w.amount)}${w.hand ? ` with <b>${esc(w.hand)}</b>` : ''}`);
    this.el.banner.innerHTML = `<div class="pb-title">${h.results.byFold ? 'Everyone folded' : 'Showdown'}</div>${lines.join('<br>')}`;
    this.el.banner.classList.remove('hidden');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => this.el.banner.classList.add('hidden'), 5500);
  }

  render() {
    const s = this.state;
    if (!s) return;
    this.renderCorner();
    const h = s.hand;
    const me = this.mySeat();
    const stats = s.me;
    // ---- seat list + your bankroll ----
    this.el.panel.innerHTML = `
      <h3>Poker <span class="muted small">Blinds ${s.blinds[0]}/${s.blinds[1]}${s.handNo ? ` · Hand #${s.handNo}` : ''}</span></h3>
      ${s.seats.map((x) => {
        if (!x) return '';
        const turn = h && h.toActSeat === x.seat;
        const tags = [
          s.dealer === x.seat ? '<span class="ptag d">D</span>' : '',
          h && h.sbSeat === x.seat ? '<span class="ptag">SB</span>' : '',
          h && h.bbSeat === x.seat ? '<span class="ptag">BB</span>' : '',
        ].join('');
        return `<div class="prow ${turn ? 'turn' : ''} ${x.folded ? 'out' : ''} ${x.connected ? '' : 'off'}">
          <div class="pinfo"><div class="pname">${esc(x.name)}${x.id === this.me ? ' <span class="muted">(you)</span>' : ''} ${tags}</div>
          <div class="pmeta">${x.folded ? 'Folded' : x.allIn ? '<b class="allin">ALL-IN</b>' : x.last ? esc(x.last) : x.inHand ? '' : 'Waiting'}${x.bet ? ` · bet ${x.bet}` : ''}</div></div>
          <div class="cash">${x.chips}</div>
        </div>`;
      }).join('')}
      ${stats ? `<div class="p-stats">
        <div class="ps"><span>Your bankroll</span><b>${this.money(stats.bankroll)}</b></div>
        <div class="ps"><span>Biggest pot</span><b>${this.money(stats.biggestPot)}</b></div>
        <div class="muted small">Won ${stats.handsWon} of ${stats.handsPlayed} hands · all-time ${signed(stats.totalWon)} · ${stats.rebuys} rebuy${stats.rebuys === 1 ? '' : 's'}</div>
      </div>` : ''}
      <div class="p-btns">
        <button class="btn tiny" data-p="lines">🎙️ My voice lines</button>
        <button class="btn tiny" data-p="board">📋 Scoreboard</button>
        ${me ? '<button class="btn tiny" data-p="tip">🎩 Tip the dealer</button>' : ''}
      </div>
      <button class="btn tiny ghost" data-p="stand">🚶 Stand up</button>`;
    this.el.panel.querySelectorAll('[data-p]').forEach((b) => {
      b.onclick = () => {
        if (b.dataset.p === 'stand') this.emit('stand', null, (r) => !r.ok && this.toast(`⚠️ ${esc(r.error)}`, 'err'));
        if (b.dataset.p === 'lines') this.onVoiceLines();
        if (b.dataset.p === 'tip') this.onTip();
        if (b.dataset.p === 'board') this.onScoreboard();
      };
    });

    // ---- action bar ----
    const bar = this.el.bar;
    if (!me) { if (this.pad) this.pad.close(); bar.innerHTML = '<div class="status">Spectating</div>'; return; }
    // Keep typing in the bet box across re-renders (other players act while you type).
    const focused = document.activeElement && document.activeElement.id === 'p-bet' ? document.activeElement : null;
    const sel = focused ? [focused.selectionStart, focused.selectionEnd] : null;

    const myTurn = h && h.toActSeat === me.seat && !this.acted;
    let status = '';
    let controls = '';
    const hole = me.hole && me.hole.length ? me.hole : [];
    const peekable = this.peekable() && !prefs.faceUp;
    this.betCtx = null;
    const M = isMobile();

    if (me.chips === 0 && (!me.inHand || me.folded || s.phase !== 'playing')) {
      const wait = Math.max(0, (this.rebuyAt || 0) - performance.now());
      this.rebuyWaiting = wait > 0;
      const next = stats && stats.nextRebuyWait ? ` The wait after this one: ${fmtWait(stats.nextRebuyWait)}.` : '';
      status = wait > 0 ? 'You are out of chips. Watch, or stand up and come back later.' : `You are out of chips.${next}`;
      controls = wait > 0
        ? `<button class="btn" data-p="rebuy" disabled title="Rebuys have a cooldown that grows each time (resets after 24 h without one)">⏳ Rebuy in <span class="rb-count">${fmtWait(wait)}</span></button>`
        : `<button class="btn primary" data-p="rebuy">💰 Rebuy ${this.money(s.buyIn)}</button>`;
    } else if (s.phase === 'waiting' || !h) {
      status = s.seats.filter((x) => x && x.chips > 0).length < 2 ? 'Waiting for another player to sit down…' : 'Next hand starting…';
    } else if (s.phase === 'showdown') {
      status = 'Next hand in a moment…';
    } else if (!me.inHand) {
      status = 'You will be dealt in next hand.';
    } else if (me.folded) {
      status = 'You folded this hand.';
    } else if (me.allIn) {
      status = 'You are all-in. Good luck! 🤞';
    } else if (myTurn) {
      const toCall = Math.max(0, h.currentBet - me.bet);
      const maxTo = me.bet + me.chips;
      const minTo = h.currentBet + h.minRaise;
      const pot = h.pot;
      const isBet = h.currentBet === 0;
      status = toCall > 0 ? `Your turn: <b>${this.money(toCall)}</b> to call` : 'Your turn';
      if (maxTo > h.currentBet) {
        this.betCtx = { minTo, maxTo, isBet, currency: this.currency };
        if (this.betText === null) this.betText = String(Math.min(minTo, maxTo));
      }
      const q = (v) => Math.min(maxTo, Math.max(Math.min(minTo, maxTo), v));
      controls = `
        <button class="btn danger" data-p="fold">Fold <kbd>F</kbd></button>
        ${toCall > 0
          ? `<button class="btn" data-p="call">${toCall >= me.chips ? 'Call all-in' : `Call ${toCall}`} <kbd>C</kbd></button>`
          : '<button class="btn" data-p="check">Check <kbd>C</kbd></button>'}
        ${this.betCtx && M ? `<button class="btn primary" data-p="pad">${isBet ? 'Bet' : 'Raise'}</button>` : ''}
        ${this.betCtx && !M ? `
        <div class="raise">
          <div class="quick">
            <button class="btn tiny ghost" data-q="${q(minTo)}">Min</button>
            <button class="btn tiny ghost" data-q="${q(h.currentBet + Math.round(pot / 2))}">½ Pot</button>
            <button class="btn tiny ghost" data-q="${q(h.currentBet + pot)}">Pot</button>
            <button class="btn tiny ghost" data-q="${maxTo}">Max</button>
          </div>
          <div class="bet-row">
            <input id="p-bet" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" maxlength="12" value="${esc(this.betText)}" aria-label="${isBet ? 'Bet' : 'Raise to'} amount" placeholder="${Math.min(minTo, maxTo)}">
            <button class="btn primary" data-p="raise">${isBet ? 'Bet' : 'Raise to'}</button>
          </div>
          <div class="bet-err" aria-live="polite"></div>
        </div>` : ''}`;
    } else {
      const cur = this.acted ? null : s.seats[h.toActSeat];
      status = cur ? `Waiting for <b>${esc(cur.name)}</b>…` : '';
    }

    let cardsHtml;
    if (!hole.length || hole[0] === '??') cardsHtml = '<div class="muted small">No cards</div>';
    else if (peekable) cardsHtml = `${hole.map(flipCard).join('')}<div class="peek-hint">${this.peekHint()}</div>`;
    else cardsHtml = `${hole.map((c) => cardHtml(c, true)).join('')}${this.handName() && !me.folded ? `<div class="hand-name">${esc(this.handName())}</div>` : ''}`;

    if (this.pad) {
      // The raise pad is open while others act or my turn ends: keep it honest.
      if (!this.betCtx) this.pad.close(); else this.pad.refresh({ check: this.padCheck() });
    }
    if (M) { this.renderMobile({ me, h, myTurn, status, controls, cardsHtml, peekable }); return; }
    bar.innerHTML = `
      <div class="p-cards ${peekable ? 'peekable' : ''} ${peekable && this.peeking ? 'peek' : ''}" ${peekable ? 'title="Hold SPACE (or press and hold here) to peek"' : ''}>${cardsHtml}</div>
      <div class="p-mid">
        <div class="p-board">${h ? [0, 1, 2, 3, 4].map((i) => (h.board[i] ? cardHtml(h.board[i]) : '<div class="pcard empty"></div>')).join('') : ''}</div>
        <div class="p-pot">${h ? `Pot <b>${this.money(h.pot)}</b>` : ''}</div>
        <div class="status">${status}</div>
        <div class="p-timer ${myTurn ? 'mine' : ''}"><div class="bar"></div></div>
      </div>
      <div class="p-controls">${controls}<div class="me-cash">${this.money(me.chips)}</div></div>
      <svg class="strip-timer" aria-hidden="true"><rect pathLength="100"></rect></svg>`;
    // Immersive HUD: the strip is only there while you have something to decide.
    bar.classList.toggle('idle', isImmersive() && !controls);
    bar.classList.toggle('mine', Boolean(myTurn));

    const cards = $('.p-cards.peekable', bar);
    if (cards) cards.onpointerdown = (e) => { e.preventDefault(); this.touchPeek = true; this.onPeek(true); };
    bar.querySelectorAll('[data-p]').forEach((b) => {
      b.onclick = () => {
        const a = b.dataset.p;
        if (a === 'raise') this.submitBet();
        else this.act(a);
      };
    });
    bar.querySelectorAll('[data-q]').forEach((b) => {
      b.onclick = () => {
        this.betText = b.dataset.q;
        const input = $('#p-bet', bar);
        if (input) { input.value = this.betText; input.focus(); input.select(); }
        this.refreshBet();
      };
    });
    const input = $('#p-bet', bar);
    if (input) {
      input.oninput = () => { this.betText = input.value; this.refreshBet(); };
      input.onkeydown = (e) => {
        // Handled here: don't let Enter fall through to "Enter opens the chat".
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this.submitBet(); }
        if (e.key === 'Escape') { e.stopPropagation(); input.blur(); }
      };
      if (focused) { input.focus(); if (sel) input.setSelectionRange(sel[0], sel[1]); }
      this.refreshBet();
    }
    this.tickTimer();
  }

  /** Phones: the cards in the corner; the bet strip only when there is something to decide. */
  renderMobile({ me, h, myTurn, status, controls, cardsHtml, peekable }) {
    const bar = this.el.bar;
    const html = `
      <div class="p-cards ${peekable ? 'peekable' : ''} ${me.folded ? 'folded' : ''}">${cardsHtml}</div>
      <div class="p-strip ${controls ? 'on' : ''} ${myTurn ? 'mine' : ''}">
        <div class="p-timer ${myTurn ? 'mine' : ''}"><div class="bar"></div></div>
        <div class="status">${status}${h ? ` <span class="p-pot">Pot <b>${this.money(h.pot)}</b></span>` : ''} <span class="me-cash">${this.money(me.chips)}</span></div>
        ${controls ? `<div class="p-controls">${controls.replace(/ <kbd>\w<\/kbd>/g, '')}</div>` : ''}
      </div>`;
    if (html !== this.mobileHtml || !bar.firstElementChild || !bar.querySelector('.p-strip')) {
      this.mobileHtml = html;
      bar.innerHTML = html;
      const cards = $('.p-cards.peekable', bar);
      if (cards) cards.onpointerdown = (e) => { e.preventDefault(); this.touchPeek = true; this.onPeek(true); };
      bar.querySelectorAll('[data-p]').forEach((b) => { b.onclick = () => (b.dataset.p === 'pad' ? this.openPad() : this.act(b.dataset.p)); });
    }
    const cards = $('.p-cards', bar);
    cards.classList.toggle('peek', Boolean(peekable && this.peeking));
    this.tickTimer();
  }

  padCheck() {
    const ctx = this.betCtx;
    return (text) => { const r = validateBet(text, ctx); return { ...r, label: betLabel(r, ctx.isBet) }; };
  }

  /** Raise on a phone: our own number pad with Min / ½ Pot / Pot / Max and ± one big blind. */
  openPad() {
    const h = this.state.hand;
    const { minTo, maxTo, isBet } = this.betCtx;
    const lo = Math.min(minTo, maxTo);
    const q = (v) => Math.min(maxTo, Math.max(lo, v));
    this.pad = openKeypad({
      title: isBet ? 'Bet' : 'Raise to', value: lo, step: this.state.blinds[1],
      chips: [['Min', lo], ['½ Pot', q(h.currentBet + Math.round(h.pot / 2))], ['Pot', q(h.currentBet + h.pot)], ['Max', maxTo]],
      check: this.padCheck(),
      onOk: (v, r) => this.act(r.allIn ? 'allin' : 'raise', { to: v }),
      onClose: () => { this.pad = null; },
    });
  }

  /** Check the typed amount: red message, button label, disabled until valid. */
  refreshBet() {
    const bar = this.el.bar;
    const btn = $('[data-p=raise]', bar);
    const err = $('.bet-err', bar);
    const input = $('#p-bet', bar);
    if (!btn || !this.betCtx) return null;
    const check = validateBet(this.betText, this.betCtx);
    btn.disabled = !check.ok;
    btn.textContent = betLabel(check, this.betCtx.isBet);
    if (err) err.textContent = check.error;
    if (input) input.classList.toggle('bad', Boolean(check.error));
    return check;
  }

  submitBet() {
    const check = this.refreshBet();
    const input = $('#p-bet', this.el.bar);
    if (!check || !check.ok) { if (input) input.focus(); return; }
    if (input) input.blur();
    this.act(check.allIn ? 'allin' : 'raise', { to: check.value });
  }

  /** { mine, left } for the decision being made right now (ms left), or null. */
  turnInfo() {
    const h = this.state && this.state.hand;
    if (!h || h.toActSeat < 0 || this.state.phase !== 'playing') return null;
    const me = this.mySeat();
    return { mine: Boolean(me && h.toActSeat === me.seat && !this.acted), left: Math.max(0, h.remaining - (performance.now() - this.received)) };
  }

  /** True while you have a decision to make (C and F are check/call and fold then). */
  isMyTurn() {
    const info = this.turnInfo();
    return Boolean(this.active && info && info.mine);
  }

  tickTimer() {
    // Rebuy countdown, and the button lighting up when it's over.
    if (this.active && this.rebuyWaiting) {
      const wait = Math.max(0, (this.rebuyAt || 0) - performance.now());
      const el = this.el.bar.querySelector('.rb-count');
      if (el) el.textContent = fmtWait(wait);
      if (wait <= 0) { this.rebuyWaiting = false; sfx.play('ready'); this.render(); const b = this.el.bar.querySelector('[data-p=rebuy]'); if (b) b.classList.add('lit'); }
    }
    if (!this.active || !this.state || !this.state.hand) return;
    const bar = $('.p-timer .bar', this.el.bar);
    if (!bar) return;
    const info = this.turnInfo();
    bar.style.width = info ? `${(info.left / ACTION_MS) * 100}%` : '0%';
    // Immersive: the clock is a thin line running around the bet strip.
    const rect = $('.strip-timer rect', this.el.bar);
    if (rect && isImmersive()) {
      const w = this.el.bar.offsetWidth, hgt = this.el.bar.offsetHeight;
      if (w && rect.dataset.size !== `${w}x${hgt}`) {
        rect.dataset.size = `${w}x${hgt}`;
        rect.setAttribute('x', 1); rect.setAttribute('y', 1);
        rect.setAttribute('width', Math.max(0, w - 2)); rect.setAttribute('height', Math.max(0, hgt - 2));
        rect.setAttribute('rx', Math.min(16, hgt / 2));
      }
      const frac = info && info.mine ? info.left / ACTION_MS : 0;
      rect.style.strokeDashoffset = String(100 - frac * 100);
      rect.classList.toggle('low', frac > 0 && frac < 0.25);
    }
  }

  hotkey(code) {
    if (!this.active) return false;
    const map = { KeyF: 'fold', KeyC: this.el.bar.querySelector('[data-p=call]') ? 'call' : 'check' };
    const b = map[code] && this.el.bar.querySelector(`[data-p=${map[code]}]`);
    if (b) { b.click(); return true; }
    return false;
  }
}
