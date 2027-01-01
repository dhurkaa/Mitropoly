import NAMES from '/shared/names.js';
import { scoreTableHtml } from './chalkboard.js';
import { TABLES, CLUB, whereText } from './tableList.js';
import { placeLine } from './clubMenus.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * The full overview: who is in the room and where, and the standings at every table. Desktop:
 * hold TAB. Phones: the 📊 button or a swipe down from the top edge.
 */
export class Overview {
  constructor(app) {
    this.app = app;
    this.el = document.querySelector('#overview');
    this.el.onclick = (e) => { const go = e.target.closest('[data-go]'); if (go) { this.close(); this.app.hud.onGoTo(go.dataset.go); return; } if (e.target === this.el || e.target.closest('[data-close]')) this.close(); };
    setInterval(() => { if (this.open) this.render(); }, 1000);
  }

  show() { this.open = true; this.html = ''; this.render(); this.el.classList.remove('hidden'); }
  close() { this.open = false; this.el.classList.add('hidden'); }
  toggle() { if (this.open) this.close(); else this.show(); }

  render() {
    const { room, board, session } = this.app;
    if (!room) return;
    const me = session.clientId;
    const money = (n) => `${Number(n).toLocaleString('en-US')}`;
    const G = this.app.hud.game;
    const poker = this.app.poker.state;
    const okey = this.app.okeyState;
    const darts = this.app.darts && this.app.darts.game;
    const chips = new Map((poker ? poker.seats : []).filter(Boolean).map((s) => [s.id, s.chips]));
    const cards = [];
    cards.push(`<section><h4>👥 In the room · ${room.players.length}</h4>${room.players.map((p) => `<div class="ov-row ${p.connected ? '' : 'off'} ${p.id === me ? 'me' : ''}">
      <i class="swatch-mini" style="background:${esc(p.avatar.top)}"></i><span>${esc(p.name)}${p.id === room.hostId ? ' 👑' : ''}${p.voice ? ' 🎙️' : ''}</span>
      <b>${p.table ? whereText(p.table) : '🚶'}</b></div>`).join('')}</section>`);
    if (G) {
      cards.push(`<section><h4>🎲 ${NAMES.tycoon}</h4>${G.players.map((p) => {
        const props = G.props.filter((x) => x && x.owner === p.id).length;
        return `<div class="ov-row ${p.bankrupt ? 'off' : ''} ${p.id === me ? 'me' : ''} ${G.current === p.id && G.phase !== 'over' ? 'turn' : ''}"><i class="dot" style="background:${p.color}"></i><span>${esc(p.name)} <small>${p.bankrupt ? 'bankrupt' : `🏠 ${props}${p.inJail ? ' · in jail' : ''}`}</small></span><b>${p.bankrupt ? '—' : `${money(p.cash)} ${esc(board.currency)}`}</b></div>`;
      }).join('')}</section>`);
    }
    const rows = room.scoreboard ? room.scoreboard.rows : [];
    if (rows.length || chips.size) cards.push(`<section class="wide"><h4>♠ Poker night</h4>${rows.length ? scoreTableHtml(rows, { me, esc }) : '<p class="muted small">No hands played yet.</p>'}</section>`);
    if (okey && okey.seats.some(Boolean)) {
      cards.push(`<section><h4>🀄 Okey${okey.game ? ` · ${okey.game.mode === 'maka' ? `${okey.game.bet} Maka a round` : `round ${okey.game.roundNo}`}` : ''}</h4>${okey.seats.filter(Boolean).map((s) => `<div class="ov-row ${s.id === me ? 'me' : ''} ${okey.round && okey.phase === 'playing' && okey.round.turn === s.seat ? 'turn' : ''}"><span>${esc(s.name)}</span><b>${s.score !== null && okey.game && okey.game.mode === 'classic' ? `${s.score} points` : s.playing ? `${s.tiles} tiles` : ''}</b></div>`).join('')}</section>`);
    }
    if (darts) {
      cards.push(`<section><h4>🎯 ${darts.mode === '501' ? '501' : 'Around the Clock'}</h4>${darts.players.map((p) => `<div class="ov-row ${p.id === me ? 'me' : ''} ${darts.turn === p.id && darts.state === 'playing' ? 'turn' : ''}"><span>${esc(p.name)}${darts.winner === p.id ? ' 🏆' : ''}</span><b>${darts.mode === '501' ? p.score : p.target > 20 ? 'Bull' : p.target}</b></div>`).join('')}</section>`);
    }
    CLUB.forEach((t) => {
      const s = this.app.club[t];
      if (s && s.seats.some(Boolean)) cards.push(`<section><h4>${TABLES[t].icon} ${TABLES[t].name}</h4>${this.app.clubHud.scores(t)}</section>`);
    });
    if (this.app.progress) cards.push(this.app.progress.challengesHtml());
    cards.push(`<section><h4>🏠 Tables</h4>${[...Object.entries(TABLES), ['darts', { icon: '🎯', name: 'Darts' }]].map(([k, T]) => `<div class="ov-row"><span>${T.icon} ${T.name} <small>${esc(placeLine(this.app, k))}</small></span><button class="btn small" data-go="${k}">Go there</button></div>`).join('')}</section>`);
    const html = `<div class="ov-box"><header><div><h3>${esc(room.settings.lobbyName)}</h3><span class="muted">Code <b class="code">${room.code}</b></span></div><button class="x" data-close aria-label="Close">✕</button></header><div class="ov-grid">${cards.join('')}</div></div>`;
    if (html !== this.html) { this.html = html; const box = this.el.querySelector('.ov-box'); const top = box ? box.scrollTop : 0; this.el.innerHTML = html; this.el.firstChild.scrollTop = top; }
  }
}
