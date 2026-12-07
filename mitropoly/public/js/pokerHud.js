import * as sfx from './sfx.js';
import { bestHand } from './pokerEval.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = document) => root.querySelector(sel);
const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };

function cardHtml(code, big) {
  if (!code || code === '??') return `<div class="pcard back ${big ? 'big' : ''}"></div>`;
  const r = code[0] === 'T' ? '10' : code[0];
  const red = code[1] === 'h' || code[1] === 'd';
  return `<div class="pcard ${red ? 'red' : ''} ${big ? 'big' : ''}"><span class="r">${r}</span><span class="s">${SUIT[code[1]]}</span></div>`;
}

/** Poker table UI: your cards, betting controls, seat list, results. */
export class PokerHud {
  constructor({ me, currency, emit, toast }) {
    this.me = me;
    this.currency = currency;
    this.emit = emit;
    this.toast = toast;
    this.state = null;
    this.active = false;
    this.raiseTo = 0;
    this.lastLogSeq = 0;
    this.el = { panel: $('#poker-panel'), bar: $('#poker-bar'), banner: $('#poker-banner') };
    setInterval(() => this.tickTimer(), 200);
  }

  money(n) { return `${n} ${this.currency}`; }
  mySeat() { return this.state ? this.state.seats.find((s) => s && s.id === this.me) : null; }

  setActive(on) {
    this.active = on;
    this.el.panel.classList.toggle('hidden', !on);
    this.el.bar.classList.toggle('hidden', !on);
    if (!on) this.el.banner.classList.add('hidden');
    if (on && this.state) this.render();
  }

  act(type, data) {
    sfx.play('click');
    this.emit('poker', { type, data }, (res) => { if (!res.ok) this.toast(`⚠️ ${esc(res.error)}`, 'err'); });
  }

  setState(state, fresh, feed) {
    const prevTurn = this.state && this.state.hand ? this.state.hand.toActSeat : -1;
    this.state = state;
    this.received = performance.now();
    state.log.filter((l) => l.seq > this.lastLogSeq).forEach((l) => feed(`♠ ${esc(l.text)}`));
    if (state.log.length) this.lastLogSeq = Math.max(this.lastLogSeq, state.log[state.log.length - 1].seq);
    if (!this.active) return;
    const me = this.mySeat();
    fresh.forEach((ev) => {
      if (ev.t === 'deal') sfx.play('card');
      if (ev.t === 'chips') sfx.play('coin');
      if (ev.t === 'board') sfx.play('card');
      if (ev.t === 'win') { sfx.play(ev.winners.some((w) => w.id === this.me) ? 'win' : 'pay'); this.showResults(); }
    });
    const h = state.hand;
    if (h && me && h.toActSeat === me.seat && prevTurn !== me.seat) { sfx.play('turn'); this.raiseTo = 0; }
    this.render();
  }

  showResults() {
    const h = this.state.hand;
    if (!h || !h.results) return;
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
    const h = s.hand;
    const me = this.mySeat();
    // ---- seat list ----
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
      <button class="btn tiny ghost" data-p="stand">🚶 Stand up</button>`;
    this.el.panel.querySelectorAll('[data-p=stand]').forEach((b) => { b.onclick = () => this.emit('stand', null, (r) => !r.ok && this.toast(`⚠️ ${esc(r.error)}`, 'err')); });

    // ---- action bar ----
    const bar = this.el.bar;
    if (!me) { bar.innerHTML = '<div class="status">Spectating</div>'; return; }
    const myTurn = h && h.toActSeat === me.seat;
    let status = '';
    let controls = '';
    const holeCards = me.hole && me.hole.length ? me.hole : [];
    let handName = '';
    if (h && holeCards.length === 2 && holeCards[0] !== '??' && h.board.length >= 3) handName = bestHand([...holeCards, ...h.board]).name;
    else if (holeCards.length === 2 && holeCards[0] !== '??' && holeCards[0][0] === holeCards[1][0]) handName = 'Pocket pair';

    if (me.chips === 0 && (!me.inHand || me.folded || s.phase !== 'playing')) {
      status = 'You are out of chips.';
      controls = `<button class="btn primary" data-p="rebuy">💰 Rebuy ${this.money(s.buyIn)}</button>`;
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
      const minTo = Math.min(maxTo, h.currentBet + h.minRaise);
      if (!this.raiseTo || this.raiseTo < minTo || this.raiseTo > maxTo) this.raiseTo = minTo;
      const pot = h.pot;
      const isBet = h.currentBet === 0;
      status = toCall > 0 ? `Your turn: <b>${this.money(toCall)}</b> to call` : 'Your turn';
      controls = `
        <button class="btn danger" data-p="fold">Fold <kbd>F</kbd></button>
        ${toCall > 0
          ? `<button class="btn" data-p="call">${toCall >= me.chips ? 'Call all-in' : `Call ${toCall}`} <kbd>C</kbd></button>`
          : '<button class="btn" data-p="check">Check <kbd>C</kbd></button>'}
        ${maxTo > h.currentBet ? `
        <div class="raise">
          <div class="quick">
            <button class="btn tiny ghost" data-q="${minTo}">Min</button>
            <button class="btn tiny ghost" data-q="${Math.min(maxTo, Math.max(minTo, h.currentBet + Math.round(pot / 2)))}">½ Pot</button>
            <button class="btn tiny ghost" data-q="${Math.min(maxTo, Math.max(minTo, h.currentBet + pot))}">Pot</button>
            <button class="btn tiny ghost" data-q="${maxTo}">Max</button>
          </div>
          <input type="range" id="p-raise" min="${minTo}" max="${maxTo}" step="1" value="${this.raiseTo}">
          <button class="btn primary" data-p="raise">${this.raiseTo >= maxTo ? 'All-in' : isBet ? 'Bet' : 'Raise to'} <b id="p-raise-val">${this.raiseTo}</b></button>
        </div>` : ''}`;
    } else {
      const cur = s.seats[h.toActSeat];
      status = cur ? `Waiting for <b>${esc(cur.name)}</b>…` : '';
    }

    bar.innerHTML = `
      <div class="p-cards">${holeCards.length ? holeCards.map((c) => cardHtml(c, true)).join('') : '<div class="muted small">No cards</div>'}
        ${handName ? `<div class="hand-name">${esc(handName)}</div>` : ''}</div>
      <div class="p-mid">
        <div class="p-board">${h ? [0, 1, 2, 3, 4].map((i) => (h.board[i] ? cardHtml(h.board[i]) : '<div class="pcard empty"></div>')).join('') : ''}</div>
        <div class="p-pot">${h ? `Pot <b>${this.money(h.pot)}</b>` : ''}</div>
        <div class="status">${status}</div>
        <div class="p-timer ${myTurn ? 'mine' : ''}"><div class="bar"></div></div>
      </div>
      <div class="p-controls">${controls}<div class="me-cash">${this.money(me.chips)}</div></div>`;

    bar.querySelectorAll('[data-p]').forEach((b) => {
      b.onclick = () => {
        const a = b.dataset.p;
        if (a === 'raise') this.act(this.raiseTo >= me.bet + me.chips ? 'allin' : 'raise', { to: this.raiseTo });
        else this.act(a);
      };
    });
    bar.querySelectorAll('[data-q]').forEach((b) => { b.onclick = () => { this.raiseTo = Number(b.dataset.q); this.render(); }; });
    const slider = $('#p-raise', bar);
    if (slider) {
      slider.oninput = () => {
        this.raiseTo = Number(slider.value);
        const maxTo = me.bet + me.chips;
        $('#p-raise-val', bar).textContent = this.raiseTo;
        bar.querySelector('[data-p=raise]').firstChild.textContent = `${this.raiseTo >= maxTo ? 'All-in' : h.currentBet === 0 ? 'Bet' : 'Raise to'} `;
      };
    }
  }

  tickTimer() {
    if (!this.active || !this.state || !this.state.hand) return;
    const h = this.state.hand;
    const bar = $('.p-timer .bar', this.el.bar);
    if (!bar) return;
    const left = Math.max(0, h.remaining - (performance.now() - this.received));
    bar.style.width = h.toActSeat >= 0 ? `${(left / 30000) * 100}%` : '0%';
  }

  hotkey(code) {
    if (!this.active) return false;
    const map = { KeyF: 'fold', KeyC: this.el.bar.querySelector('[data-p=call]') ? 'call' : 'check' };
    const b = map[code] && this.el.bar.querySelector(`[data-p=${map[code]}]`);
    if (b) { b.click(); return true; }
    return false;
  }
}
