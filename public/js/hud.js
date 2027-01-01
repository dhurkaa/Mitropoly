import NAMES from '/shared/names.js';
import { houseHtml } from './boardArt.js';
import * as sfx from './sfx.js';
import { isMobile, haptic } from './device.js';
import { openKeypad } from './keypad.js';
import { touchHelpHtml } from './touchHelp.js';
import { TABLES, CLUB, whereText } from './tableList.js';
import { clubLine } from './clubHud.js';
import { CLUB_RULES } from './clubRules.js';
import { isImmersive, fade } from './ui.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = document) => root.querySelector(sel);

/**
 * All DOM UI for the room and the game. Re-renders panels from state;
 * anything with text inputs (trade) is built once per open so typing isn't clobbered.
 */
/** The buildings on a property as small pictures. */
const buildings = (n) => (n === 5 ? houseHtml(true) : houseHtml(false).repeat(n || 0));

export class Hud {
  constructor({ board, me, act, emit, onEditCharacter, onLeave, onSitAny, onGift, onDarts, onHouseRules, onChangeBoard, onGoTo, onReport, clubState }) {
    this.onReport = onReport || (() => {});
    this.onGoTo = onGoTo || (() => {});
    this.clubState = clubState || (() => null);
    this.board = board;
    this.me = me;
    this.act = act;
    this.emit = emit;
    this.onEditCharacter = onEditCharacter;
    this.onLeave = onLeave;
    this.onSitAny = onSitAny;
    this.onGift = onGift || (() => {});
    this.onDarts = onDarts || (() => {});
    this.onHouseRules = onHouseRules || (() => {});
    this.onChangeBoard = onChangeBoard || (() => {});
    this.room = null;
    this.game = null;
    this.speaking = new Set();
    this.lastLogSeq = 0;
    this.modalKind = null;
    this.auctionReceived = 0;

    this.el = {
      lobby: $('#lobby-panel'),
      prompt: $('#sit-prompt'),
      players: $('#players-panel'),
      actions: $('#action-bar'),
      auction: $('#auction-panel'),
      trades: $('#trade-offers'),
      feed: $('#feed'),
      chatInput: $('#chat-input'),
      tooltip: $('#tooltip'),
      card: $('#card-pop'),
      toast: $('#toast'),
      modal: $('#modal'),
      modalBox: $('#modal .modal-box'),
      view: $('#btn-view'),
      hint: $('#click-hint'),
      decisions: $('#decision-cards'),
      fanActions: $('#fan-actions'),
      map: $('#own-map'),
    };
    // Ownership minimap: hovering a space shows its card; the header folds it away (remembered).
    this.mapFolded = localStorage.getItem('makpub.mapFolded') === '1';
    this.el.map.addEventListener('mousemove', (e) => {
      const cell = e.target.closest('[data-i]');
      this.mapHover = true;
      if (cell) this.hover(Number(cell.dataset.i), e.clientX, e.clientY);
      else this.hover(-1);
    });
    this.el.map.addEventListener('mouseleave', () => { this.mapHover = false; this.hover(-1); });
    this.el.map.addEventListener('click', (e) => {
      if (e.target.closest('.mm-fold')) {
        this.mapFolded = !this.mapFolded;
        localStorage.setItem('makpub.mapFolded', this.mapFolded ? '1' : '0');
        this.renderMap();
      }
    });
    this.onLine = null;    // (html, kind, src) => void: every feed line (the immersive HUD flashes some)
    this.onCard3D = null;  // (event, name) => void: the Fati and Kasa cards drawn in 3D
    this.onFan = null;     // (cards | null) => void: your property cards fanned out in 3D
    this.fanOpen = false;
    this.fanSel = -1;

    this.el.chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const text = e.target.value.trim();
        if (text) this.emit('chat', text);
        e.target.value = '';
        e.target.blur();
      }
      if (e.key === 'Escape') e.target.blur();
      e.stopPropagation();
    });
    this.el.modal.addEventListener('mousedown', (e) => { if (e.target === this.el.modal) this.closeModal(); });
    setInterval(() => { this.tickAuction(); this.tickRent(); }, 250);
  }

  money(n) { return `${n} ${this.board.currency}`; }
  space(i) { return this.board.spaces[i]; }
  label(i) { return this.space(i).name; }
  /** The name of the corner where you are held ("STACIONI"). */
  jailName() { return this.space(10).name.split('/')[0].trim(); }
  /** What a mortgage pays ('value') or costs to take back ('redeem'); the same sums as the server. */
  mortgage(i, what) { const x = this.space(i).price * this.board.mortgage[what]; return what === 'value' ? Math.floor(x / 100) : Math.ceil(x / 100); }
  groupColor(i) { const s = this.space(i); return s.group ? this.board.groups[s.group].color : '#555'; }
  gp(id) { return this.game && this.game.players.find((p) => p.id === id); }
  nameOf(id) {
    const g = this.gp(id);
    if (g) return g.name;
    const r = this.room && this.room.players.find((p) => p.id === id);
    return r ? r.name : 'Someone';
  }
  dot(id) { const g = this.gp(id); return g ? `<i class="dot" style="background:${g.color}"></i>` : ''; }

  toast(msg, kind = '') {
    if (isMobile()) { this.toastSmall(msg, kind); return; }
    const t = document.createElement('div');
    t.className = `toast-item ${kind}`;
    t.innerHTML = msg;
    this.el.toast.appendChild(t);
    setTimeout(() => t.classList.add('out'), 2800);
    setTimeout(() => t.remove(), 3300);
  }

  /** Phones: small, at the top, one at a time, 2 seconds. An old one makes room when more are waiting. */
  toastSmall(msg, kind) {
    this.toasts = this.toasts || [];
    if (this.toasts.some((t) => t.msg === msg)) return;
    this.toasts.push({ msg, kind });
    if (this.toasts.length > 4) this.toasts.splice(0, this.toasts.length - 4);
    if (this.toasting) return;
    const next = () => {
      const t = this.toasts.shift();
      this.toasting = Boolean(t);
      if (!t) return;
      const el = document.createElement('div');
      el.className = `toast-item ${t.kind}`;
      el.innerHTML = t.msg;
      this.el.toast.replaceChildren(el);
      setTimeout(() => { el.remove(); next(); }, this.toasts.length > 1 ? 1200 : 2000);
    };
    next();
  }

  // ---------------- feed (log + chat) ----------------
  addFeed(html, kind = 'log', src = null) {
    if (this.onLine) this.onLine(html, kind, src);
    const line = document.createElement('div');
    line.className = `feed-line ${kind}`;
    line.innerHTML = html;
    this.el.feed.appendChild(line);
    while (this.el.feed.children.length > 120) this.el.feed.firstChild.remove();
    this.el.feed.scrollTop = this.el.feed.scrollHeight;
  }
  addChat(msg) {
    if (this.onChatLine) this.onChatLine(msg);
    if (msg.sys) { this.addFeed(esc(msg.text), 'chat sys'); return; }
    this.addFeed(`${this.dot(msg.id)}<b>${esc(msg.name)}:</b> ${esc(msg.text)}`, 'chat');
  }

  // ---------------- lobby / room panel ----------------
  myRoomPlayer() { return this.room && this.room.players.find((p) => p.id === this.me); }
  atTycoon() { const p = this.myRoomPlayer(); return Boolean(p && p.table === 'tycoon'); }

  setRoom(room) {
    this.room = room;
    const isHost = room.hostId === this.me;
    const me = this.myRoomPlayer();
    $('#room-code').textContent = room.code;
    $('#room-name').textContent = room.settings.lobbyName;
    const seated = Boolean(me && me.table);
    this.el.hint.classList.toggle('hidden', seated);
    this.el.view.classList.toggle('hidden', !seated);
    $('#btn-stand').classList.toggle('hidden', !seated);
    if (!this.lobbyPinned) this.el.lobby.classList.toggle('hidden', seated);

    const LOC = { tycoon: 'm', poker: 'p', okey: 'o' };
    const where = (p) => `<span class="loc ${LOC[p.table] || (p.table ? 'c' : '')}">${whereText(p.table)}</span>`;
    const go = (t) => `<button class="btn small ghost" data-go="${t}">Go there</button>`;
    const atO = room.players.filter((p) => p.table === 'okey').length;
    const darts = this.dartsState && this.dartsState.game;
    const atM = room.players.filter((p) => p.table === 'tycoon' && p.connected).length;
    const atP = room.players.filter((p) => p.table === 'poker').length;
    const S = room.settings;
    this.el.lobby.innerHTML = `
      <div class="lp-head"><div><h3>${esc(S.lobbyName)}</h3><div class="muted small">${S.public ? '🌍 Public' : '🔒 Private'} · Code <b class="code">${room.code}</b> · ${room.players.length} in the room</div></div>
        ${seated ? '<button class="x" id="lp-close" title="Hide">✕</button>' : ''}</div>
      <ul class="lobby-list">
        ${room.players.map((p) => `
          <li class="${p.connected ? '' : 'off'}">
            <span class="swatch-mini" style="background:${p.avatar.top}"></span>
            <span class="pname">${esc(p.name)}${p.id === this.me ? ' <span class="muted">(you)</span>' : ''}</span>
            ${p.id === room.hostId ? '<span title="Host">👑</span>' : ''}
            ${p.voice ? '<span title="In voice">🎙️</span>' : ''}
            ${p.smoke ? '<span title="Smoking">🚬</span>' : ''}
            ${where(p)}
            ${p.id !== this.me && p.connected ? `<button class="x gift" data-gift="${p.id}" title="Offer ${esc(p.name)} a cigarette or a pack">🤝</button>` : ''}
            ${p.id !== this.me ? `<button class="x gift" data-report="${p.id}" title="Report ${esc(p.name)}" aria-label="Report ${esc(p.name)}">🚩</button>` : ''}
            ${isHost && p.id !== this.me ? `<button class="x" data-kick="${p.id}" title="Remove from lobby">✕</button>` : ''}
          </li>`).join('')}
      </ul>
      <div class="tables">
        <div class="tcard m">
          <div class="tt">🎲 ${NAMES.tycoon} <span class="muted small">${atM}/8 seated</span></div>
          <div class="muted small">${room.tycoonStarted ? 'Game in progress' : `Start money ${this.money(S.startingCash)} · ${esc(this.space(0).name)} +${S.goSalary || this.board.goSalary}`} · board: ${esc(this.board.name || this.board.title)} <button class="linkish" data-board-pick>change</button></div>
          ${me && me.table === 'tycoon'
            ? (room.tycoonStarted ? '' : `<button class="btn small primary" id="lp-start" ${atM < 2 ? 'disabled' : ''}>▶ Start ${NAMES.tycoon}${atM < 2 ? ' (need 2)' : ` (${atM})`}</button>`)
            : (room.tycoonStarted ? '' : `<div class="tc-btns"><button class="btn small" data-sit="tycoon">Take a seat</button>${go('tycoon')}</div>`)}
        </div>
        <div class="tcard p">
          <div class="tt">♠ Texas Hold'em <span class="muted small">${atP}/8 seated</span></div>
          <div class="muted small">Buy-in ${this.money(S.buyIn)} · blinds ${S.smallBlind}/${S.bigBlind}</div>
          ${me && me.table === 'poker' ? '' : `<div class="tc-btns"><button class="btn small" data-sit="poker">Take a seat</button>${go('poker')}</div>`}
        </div>
        <div class="tcard o">
          <div class="tt">🀄 Okey <span class="muted small">${atO}/4 seated</span></div>
          <div class="muted small">${this.okeyLine()}</div>
          ${me && me.table === 'okey' ? '' : `<div class="tc-btns"><button class="btn small" data-sit="okey">Take a seat</button>${go('okey')}</div>`}
        </div>
        <div class="tcard d">
          <div class="tt">🎯 Darts <span class="muted small">${darts && darts.state !== 'over' ? `${darts.players.length} player${darts.players.length === 1 ? '' : 's'}` : 'board free'}</span></div>
          <div class="muted small">${darts && darts.state === 'lobby' ? `${esc(darts.title || 'Darts')} waiting to start${darts.fee ? ` · entry ${darts.fee}` : ''}` : darts && darts.state === 'playing' ? 'Game on' : `East wall${S.dartsFee ? ` · entry ${S.dartsFee}` : ''}`}</div>
          <div class="tc-btns"><button class="btn small" data-darts="1">${darts && darts.state === 'lobby' ? 'Join' : 'Open'}</button>${go('darts')}</div>
        </div>
        ${CLUB.map((t) => `<div class="tcard c">
          <div class="tt">${TABLES[t].icon} ${TABLES[t].name} <span class="muted small">${room.players.filter((p) => p.table === t).length}/${TABLES[t].seats} seated</span></div>
          <div class="muted small"><span data-club-line="${t}">${esc(clubLine(t, this.clubState(t)))}</span> · ${TABLES[t].area}</div>
          ${me && me.table === t ? '' : `<div class="tc-btns"><button class="btn small" data-sit="${t}">Take a seat</button>${go(t)}</div>`}
        </div>`).join('')}
      </div>
      <div class="lp-btns">
        ${seated ? '' : '<button class="btn small ghost" id="btn-edit">🎨 Edit character</button>'}
        ${isHost ? '<button class="btn small ghost" id="btn-rules">🏠 House rules</button>' : ''}
      </div>
      <p class="muted small">${isMobile() ? 'Tap a chair in the room to walk there and sit, or use “Take a seat”.' : 'Walk up to a chair and press <kbd>E</kbd>, or use “Take a seat”.'} Share the code <b>${room.code}</b> to invite friends.</p>`;
    const edit = $('#btn-edit', this.el.lobby);
    if (edit) edit.onclick = () => this.onEditCharacter();
    const close = $('#lp-close', this.el.lobby);
    if (close) close.onclick = () => { this.lobbyPinned = false; this.el.lobby.classList.add('hidden'); };
    const start = $('#lp-start', this.el.lobby);
    if (start) start.onclick = () => this.emit('startTycoon', null, (res) => !res.ok && this.toast(esc(res.error), 'err'));
    this.el.lobby.querySelectorAll('[data-sit]').forEach((b) => { b.onclick = () => this.onSitAny(b.dataset.sit); });
    this.el.lobby.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => this.onGoTo(b.dataset.go); });
    this.el.lobby.querySelectorAll('[data-gift]').forEach((b) => { b.onclick = () => this.onGift(b.dataset.gift); });
    this.el.lobby.querySelectorAll('[data-report]').forEach((b) => { b.onclick = () => this.onReport(b.dataset.report); });
    this.el.lobby.querySelectorAll('[data-darts]').forEach((b) => { b.onclick = () => this.onDarts(); });
    const rules = $('#btn-rules', this.el.lobby);
    if (rules) rules.onclick = () => this.onHouseRules();
    this.el.lobby.querySelectorAll('[data-board-pick]').forEach((b) => { b.onclick = () => this.onChangeBoard(); });
    this.el.lobby.querySelectorAll('[data-kick]').forEach((b) => {
      b.onclick = () => this.confirm(`Remove ${esc(this.nameOf(b.dataset.kick))}?`, 'They will be removed from the lobby.', () => this.emit('kick', { id: b.dataset.kick }, (res) => !res.ok && this.toast(esc(res.error), 'err')));
    });
    this.refreshTycoonVisibility();
  }

  /** What one of the newer tables is doing, in the lobby panel. */
  setClubLine(t) {
    const el = this.el.lobby.querySelector(`[data-club-line="${t}"]`);
    const text = clubLine(t, this.clubState(t));
    if (el && el.textContent !== text) el.textContent = text;
  }

  okeyLine() {
    const o = this.okeyState;
    if (!o || !o.game || o.phase === 'idle') return 'Classic or Okey 101 (for Maka) · 2–4 players';
    if (o.phase === 'over') return 'Game over · start a new one';
    return o.game.mode === 'maka' ? `Okey 101 · ${o.game.bet} Maka a round` : `Classic · round ${o.game.roundNo}`;
  }

  /** The lobby panel lists the Okey table and the darts board too. */
  setSideGames(okey, darts) {
    const changed = JSON.stringify([okey && okey.phase, okey && okey.game && okey.game.roundNo, darts && darts.game && [darts.game.state, darts.game.players.length]]) !== this.sideKey;
    this.okeyState = okey || this.okeyState;
    this.dartsState = darts || this.dartsState;
    if (changed && this.room) { this.sideKey = JSON.stringify([okey && okey.phase, okey && okey.game && okey.game.roundNo, darts && darts.game && [darts.game.state, darts.game.players.length]]); this.setRoom(this.room); }
  }

  toggleLobby() {
    const hidden = this.el.lobby.classList.toggle('hidden');
    this.lobbyPinned = !hidden;
  }

  refreshTycoonVisibility() {
    const show = this.atTycoon();
    this.el.players.classList.toggle('hidden', !show || !this.game);
    this.el.actions.classList.toggle('hidden', !show);
    this.el.auction.classList.toggle('hidden', !show || !this.game || !this.game.auction);
    this.el.trades.classList.toggle('hidden', !show);
    this.el.map.classList.toggle('hidden', !show || !this.game);
    if (show && this.game) this.renderMap();
    if (show) this.renderActions();
    else { if (this.fanOpen) this.toggleFan(false); this.renderDecisions(); }
  }

  setSpeaking(set) {
    this.speaking = set;
    if (this.game && this.atTycoon()) this.renderPlayers();
  }

  // ---------------- game ----------------
  setGame(game, fresh, initial) {
    if (!game) { this.resetGame(); this.refreshTycoonVisibility(); return; }
    this.game = game;
    this.gameReceived = performance.now();
    if (game.auction) this.auctionReceived = performance.now();
    game.log.filter((l) => l.seq > this.lastLogSeq).forEach((l) => this.addFeed(`🎲 ${esc(l.text)}`, 'log', 'tycoon'));
    if (game.log.length) this.lastLogSeq = Math.max(this.lastLogSeq, game.log[game.log.length - 1].seq);
    const here = this.atTycoon();
    if (!initial && here) {
      // Card popups wait until the dice have landed and the token has moved.
      const delay = Math.max(0, (this.animEndsAt || 0) - performance.now());
      fresh.forEach((ev) => (ev.t === 'card' ? setTimeout(() => this.onEvent(ev), Math.min(delay, 4500)) : this.onEvent(ev)));
    }
    this.refreshTycoonVisibility();
    if (!here) return;
    this.renderPlayers();
    this.renderMap();
    this.renderAuction();
    this.renderTrades();
    if (this.modalKind === 'manage') this.renderManage();
    if (this.fanOpen) this.refreshFan();
    if (this.modalKind === 'assets') this.renderAssets(this.assetsOf);
    if (game.phase === 'over' && game.winner) this.showWinner();
  }

  onEvent(ev) {
    const mine = ev.pid === this.me;
    switch (ev.t) {
      // Dice, buying, building and jail are heard in 3D from the table (world.js).
      case 'card':
        sfx.play('card');
        this.showCard(ev);
        break;
      case 'turn':
        if (mine) { sfx.play('turn'); haptic('turn'); this.toast('🎲 Your turn!', 'good'); }
        break;
      case 'pay': if (ev.from === this.me || ev.to === this.me) sfx.play(ev.to === this.me ? 'coin' : 'pay'); break;
      case 'jail': if (mine) this.toast(`⛓️ You were taken to ${esc(this.jailName())}!`, 'err'); break;
      case 'trade': if (ev.to === this.me) { sfx.play('turn'); this.toast(`🤝 ${esc(this.nameOf(ev.from))} sent you a trade offer`); } break;
      case 'win': sfx.play('win'); break;
      case 'rentAsk':
        if (ev.owner === this.me) { sfx.play('turn'); haptic('turn'); this.toast(`💰 ${esc(this.nameOf(ev.pid))} owes you rent: collect or let it slide?`, 'good'); }
        break;
      case 'waive':
        this.toast(ev.auto ? `🤝 ${esc(this.nameOf(ev.owner))} doesn't charge ${esc(this.nameOf(ev.pid))} rent (${this.money(ev.amount)})` : `🤝 ${esc(this.nameOf(ev.owner))} let ${esc(this.nameOf(ev.pid))} off the hook (${this.money(ev.amount)})`, 'good');
        break;
      default: break;
    }
  }

  showCard(ev) {
    if (isImmersive() && this.onCard3D) { this.onCard3D(ev, this.nameOf(ev.pid)); return; }
    const el = this.el.card;
    el.className = `card-pop ${ev.deck === 'fati' ? 'fati' : 'kasa'}`;
    el.innerHTML = `<div class="card-title">${ev.deck === 'fati' ? '🍀' : '🫙'} ${esc((this.board.decks || {})[ev.deck] || '')}</div>
      <div class="card-who">${this.dot(ev.pid)}${esc(this.nameOf(ev.pid))} drew:</div>
      <div class="card-text">${esc(ev.text)}</div>`;
    clearTimeout(this.cardTimer);
    this.cardTimer = setTimeout(() => el.classList.add('hidden'), 4500);
  }

  renderPlayers() {
    const g = this.game;
    if (!g) return;
    const roomP = new Map((this.room ? this.room.players : []).map((p) => [p.id, p]));
    this.el.players.classList.remove('hidden');
    this.el.players.innerHTML = `<h3>Players</h3>${g.players.map((p) => {
      const rp = roomP.get(p.id);
      const props = g.props.filter((x) => x && x.owner === p.id).length;
      const turn = g.current === p.id && g.phase !== 'over';
      const meP = this.gp(this.me);
      const from = g.players.filter((o) => (o.freeRent || []).includes(p.id)).map((o) => o.name);
      const canToggle = meP && !meP.bankrupt && p.id !== this.me && !p.bankrupt && g.phase !== 'over';
      const on = meP && (meP.freeRent || []).includes(p.id);
      return `<div class="prow ${turn ? 'turn' : ''} ${p.bankrupt ? 'out' : ''} ${rp && !rp.connected ? 'off' : ''}" data-assets="${p.id}">
        <i class="dot big" style="background:${p.color}"></i>
        <div class="pinfo">
          <div class="pname">${esc(p.name)}${p.id === this.me ? ' <span class="muted">(you)</span>' : ''}
            ${this.speaking.has(p.id) ? '<span class="speak">🔊</span>' : rp && rp.voice ? '<span class="muted">🎙️</span>' : ''}
            ${rp && !rp.connected ? '<span class="muted" title="Disconnected">📴</span>' : ''}
            ${from.length ? `<span class="badge-free" title="Free rent from ${esc(from.join(', '))}">🤝</span>` : ''}
          </div>
          <div class="pmeta">${p.bankrupt ? 'Bankrupt' : `🏠 ${props}${p.inJail ? ` · ⛓️ ${esc(this.jailName())}` : ''}${p.passes.length ? ` · 🃏${p.passes.length}` : ''}`}</div>
        </div>
        <div class="cash">${p.bankrupt ? '—' : this.money(p.cash)}</div>
        ${canToggle ? `<button class="free-rent ${on ? 'on' : ''}" data-free="${p.id}" title="${on ? `${esc(p.name)} stays on your properties for free. Click to charge rent again.` : `Free rent for ${esc(p.name)}: never charge them (no prompt)`}">🤝</button>` : ''}
        ${turn ? '<span class="turn-tag">🎲</span>' : ''}
      </div>`;
    }).join('')}
    <div class="bank muted small">Bank: ${g.housesLeft} houses · ${g.villasLeft} villas</div>
    ${this.room && this.room.hostId === this.me && g.phase !== 'over' ? '<button class="btn tiny ghost" id="btn-host-tools">Host tools</button>' : ''}`;
    this.el.players.querySelectorAll('[data-assets]').forEach((row) => {
      row.onclick = () => this.openAssets(row.dataset.assets);
    });
    this.el.players.querySelectorAll('[data-free]').forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        const on = !b.classList.contains('on');
        this.act('freeRent', { to: b.dataset.free, on });
        this.toast(on ? `🤝 Free rent for ${esc(this.nameOf(b.dataset.free))}` : `Charging ${esc(this.nameOf(b.dataset.free))} rent again`);
      };
    });
    const tools = $('#btn-host-tools', this.el.players);
    if (tools) tools.onclick = () => this.openHostTools();
  }

  myDebt() { return this.game.debts.find((d) => d.debtor === this.me); }

  renderActions() {
    const g = this.game;
    const bar = this.el.actions;
    const M = isMobile();
    const PROPS = ['manage', M ? '🏠' : '🏠 Properties', M ? 'icon' : ''];
    const TRADE = ['trade', M ? '🤝' : '🤝 Trade', M ? 'icon' : ''];
    if (!g) {
      this.actionsHtml = null;
      const atM = this.room ? this.room.players.filter((p) => p.table === 'tycoon' && p.connected).length : 0;
      bar.innerHTML = `<div class="status">🎲 ${isImmersive() ? '' : `You're at the ${NAMES.tycoon} table. `}${atM < 2 ? 'Waiting for at least one more player to sit down…' : `${atM} players seated.`}</div>
        <div class="btns"><button class="btn primary" data-a="startTycoon" ${atM < 2 ? 'disabled' : ''}>▶ Start ${NAMES.tycoon}</button><button class="btn ghost" data-a="board" title="Change board">🎨 ${esc(this.board.name || 'Board')}</button><button class="btn ghost" data-a="stand">🚶 Stand up <kbd>Q</kbd></button></div>`;
      bar.querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => this.handle(b.dataset.a); });
      bar.classList.remove('idle');
      this.renderDecisions();
      return;
    }
    const meP = this.gp(this.me);
    if (!meP) { this.actionsHtml = null; bar.innerHTML = '<div class="status">Spectating</div>'; bar.classList.add('idle'); this.renderDecisions(); return; }
    const myTurn = g.current === this.me;
    const cur = this.gp(g.current);
    const buttons = [];
    let status = '';

    if (g.phase === 'over') {
      status = `🏆 <b>${esc(this.nameOf(g.winner))}</b> wins!`;
      buttons.push(['restart', '🔁 New game', 'primary']);
    } else if (meP.bankrupt) {
      status = 'You are bankrupt — watching the rest of the game.';
    } else if (this.myDebt()) {
      const d = this.myDebt();
      status = `You owe <b>${this.money(d.amount)}</b> to ${d.creditor ? esc(this.nameOf(d.creditor)) : 'the bank'} (${esc(d.reason)}). Raise money by selling or mortgaging.`;
      buttons.push(['payDebt', `Pay ${this.money(d.amount)}`, 'primary', meP.cash < d.amount]);
      buttons.push(PROPS, TRADE, ['bankrupt', M ? '💀' : '💀 Declare bankruptcy', M ? 'danger icon' : 'danger']);
    } else if (g.debts.length) {
      status = `Waiting for ${g.debts.map((d) => esc(this.nameOf(d.debtor))).join(', ')} to pay their debt…`;
      buttons.push(PROPS, TRADE);
    } else if (g.phase === 'auction') {
      status = 'Auction in progress';
      buttons.push(PROPS);
    } else if (g.phase === 'rent' && g.rent) {
      const r = g.rent;
      const what = `<span class="chip-color" style="background:${this.groupColor(r.space)}"></span><b>${esc(this.label(r.space))}</b>`;
      if (r.owner === this.me) {
        status = `<b>${esc(this.nameOf(r.payer))}</b> landed on ${what} – rent <b>${this.money(r.amount)}</b>`;
        buttons.push(['collectRent', `💰 Collect ${this.money(r.amount)}`, 'primary'], ['waiveRent', '🤝 Let it slide']);
      } else if (r.payer === this.me) {
        status = `You landed on ${esc(this.nameOf(r.owner))}'s ${what}: rent <b>${this.money(r.amount)}</b>. Waiting for them to decide…`;
        buttons.push(PROPS);
      } else {
        status = `${esc(this.nameOf(r.owner))} is deciding on ${esc(this.nameOf(r.payer))}'s rent (${this.money(r.amount)})…`;
        buttons.push(PROPS);
      }
    } else if (myTurn) {
      if (g.phase === 'roll') {
        if (meP.inJail) {
          status = `You're held at ${this.jailName()} (attempt ${meP.jailTurns + 1}/3).`;
          buttons.push(['roll', '🎲 Roll for doubles', 'primary']);
          buttons.push(['payJail', `Pay ${this.money(this.board.jailFine)}`, '', meP.cash < this.board.jailFine]);
          if (meP.passes.length) buttons.push(['useCard', '🃏 Use your way-out card']);
        } else {
          status = g.extraRoll ? 'Doubles! Roll again.' : 'Your turn — roll the dice.';
          buttons.push(['roll', M ? '🎲 Roll' : '🎲 Roll dice', 'primary']);
        }
      } else if (g.phase === 'buy') {
        const s = this.space(g.pendingBuy);
        status = `<span class="chip-color" style="background:${this.groupColor(g.pendingBuy)}"></span><b>${esc(s.name)}</b> is for sale — ${this.money(s.price)}`;
        buttons.push(['buy', M ? `Buy ${this.money(s.price)}` : `Buy for ${this.money(s.price)}`, 'primary', meP.cash < s.price]);
        buttons.push(['auction', '🔨 Auction']);
      } else if (g.phase === 'end') {
        status = 'Done? End your turn.';
        buttons.push(['endTurn', '➡️ End turn', 'primary']);
      }
      buttons.push(PROPS, TRADE);
    } else {
      status = `${this.dot(g.current)}Waiting for <b>${esc(cur ? cur.name : '')}</b>…`;
      buttons.push(PROPS, TRADE);
    }

    // Immersive HUD: a compact pill with only what you can do right now, and only when there's something to do.
    const imm = isImmersive();
    const decision = g.phase === 'over' || (!meP.bankrupt && (Boolean(this.myDebt()) || (myTurn && ['roll', 'buy', 'end'].includes(g.phase) && !g.debts.length)));
    const shown = imm ? buttons.filter(([a]) => !['manage', 'trade'].includes(a) || this.myDebt()) : buttons;
    const KEYS = { roll: 'R', buy: 'B', endTurn: 'E', collectRent: 'Y', waiveRent: 'N', manage: 'P', trade: 'T' };
    const html = `
      <div class="status">${status}</div>
      ${g.phase === 'rent' && g.rent ? '<div class="rent-timer"><div class="bar"></div></div>' : ''}
      <div class="me-cash">${this.dot(this.me)}${this.money(meP.cash)}</div>
      <div class="btns">${shown.map(([a, label, cls = '', disabled]) => `<button class="btn ${cls}" data-a="${a}" ${disabled ? 'disabled' : ''} ${a === 'manage' ? 'aria-label="Properties"' : a === 'trade' ? 'aria-label="Trade"' : ''}>${label}${!M && KEYS[a] ? ` <kbd>${KEYS[a]}</kbd>` : ''}</button>`).join('')}</div>`;
    bar.classList.toggle('idle', imm && !decision);
    this.renderDecisions();
    if (html === this.actionsHtml && bar.firstChild) return; // nothing new: don't swap a button under a finger
    this.actionsHtml = html;
    bar.innerHTML = html;
    bar.querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => this.handle(b.dataset.a); });
  }

  /** Immersive HUD: the rent decision slides in from the right as a small card (Y / N), then leaves. */
  renderDecisions() {
    const el = this.el.decisions;
    const g = this.game;
    const r = g && g.rent;
    const want = Boolean(isImmersive() && this.atTycoon() && g && g.phase === 'rent' && r && r.owner === this.me);
    const key = want ? `${r.space}:${r.payer}:${r.amount}` : null;
    if (key === this.decisionKey) return;
    this.decisionKey = key;
    if (!want) { const c = el.querySelector('.d-card'); if (c) { c.classList.add('out'); setTimeout(() => c.remove(), 350); } return; }
    el.innerHTML = `<div class="d-card">
      <div class="d-head">💰 <b>${esc(this.nameOf(r.payer))}</b> landed on <span class="chip-color" style="background:${this.groupColor(r.space)}"></span><b>${esc(this.label(r.space))}</b></div>
      <div class="d-sub">Rent <b>${this.money(r.amount)}</b> · doing nothing collects</div>
      <div class="d-btns"><button class="btn small primary" data-a="collectRent">Collect <kbd>Y</kbd></button><button class="btn small" data-a="waiveRent">Let it slide <kbd>N</kbd></button></div>
      <div class="rent-timer"><div class="bar"></div></div></div>`;
    el.querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => this.handle(b.dataset.a); });
    this.tickRent();
  }

  handle(a) {
    sfx.play('click');
    switch (a) {
      case 'manage': return isImmersive() ? this.toggleFan() : this.openManage();
      case 'collectRent': return this.act('rent', { collect: true });
      case 'waiveRent': return this.act('rent', { collect: false });
      case 'trade': return this.openTrade();
      case 'restart': return this.emit('resetTycoon', null, (res) => !res.ok && this.toast(esc(res.error), 'err'));
      case 'startTycoon': return this.emit('startTycoon', null, (res) => !res.ok && this.toast(esc(res.error), 'err'));
      case 'board': return this.onChangeBoard();
      case 'stand': return this.emit('stand', null, (res) => !res.ok && this.toast(esc(res.error), 'err'));
      case 'bankrupt':
        return this.confirm('Declare bankruptcy?', 'You will be out of the game and your assets go to your creditor.', () => this.act('bankrupt'));
      default: return this.act(a);
    }
  }

  /** Keyboard shortcuts for the primary action. */
  hotkey(code) {
    if (!this.game || this.modalKind) return false;
    const btn = (name) => this.el.actions.querySelector(`[data-a="${name}"]:not([disabled])`) || this.el.decisions.querySelector(`[data-a="${name}"]:not([disabled])`);
    const map = { KeyR: 'roll', KeyE: 'endTurn', KeyB: 'buy', KeyY: 'collectRent', KeyN: 'waiveRent' };
    const b = map[code] && btn(map[code]);
    if (b) { b.click(); return true; }
    const meP = this.gp(this.me);
    if (code === 'KeyP' && meP) { this.handle('manage'); return true; }
    if (code === 'KeyT' && meP && !meP.bankrupt && this.game.phase !== 'over') { this.handle('trade'); return true; }
    return false;
  }

  // ---------------- property cards in 3D (P) ----------------
  toggleFan(on = !this.fanOpen) {
    if (on && !this.gp(this.me)) return;
    if (on) {
      const owned = this.game.props.some((x) => x && x.owner === this.me);
      if (!owned) { this.toast("🏠 You don't own any properties yet."); return; }
    }
    this.fanOpen = on;
    this.fanSel = -1;
    if (on) this.refreshFan(); else if (this.onFan) this.onFan(null);
    this.renderFanActions();
  }

  refreshFan() {
    const g = this.game;
    if (!g || !this.atTycoon() || !this.gp(this.me)) { this.toggleFan(false); return; }
    const owned = g.props.map((x, i) => (x && x.owner === this.me ? i : -1)).filter((i) => i >= 0);
    if (!owned.length) { this.toggleFan(false); return; }
    const order = Object.keys(this.board.groups);
    owned.sort((a, b) => order.indexOf(this.space(a).group) - order.indexOf(this.space(b).group) || a - b);
    const cards = owned.map((i) => {
      const s = this.space(i);
      const p = g.props[i];
      const rent = this.rentNow(i);
      const info = this.board.groups[s.group] || {};
      const lines = s.type === 'street'
        ? [`House ${this.money(info.houseCost)}`, `Mortgage ${this.money(this.mortgage(i, 'value'))}`]
        : [s.type === 'station' ? 'Station' : 'Utility', `Mortgage ${this.money(this.mortgage(i, 'value'))}`];
      return { space: i, name: s.name, color: this.groupColor(i), group: s.group, kind: s.type === 'street' ? info.label : s.type === 'station' ? 'Station' : 'Utility', rent: typeof rent === 'number' ? this.money(rent) : rent, houses: p.houses, mortgaged: p.mortgaged, lines };
    });
    if (this.onFan) this.onFan(cards);
    this.renderFanActions();
  }

  /** A card was clicked (or -1: clicked beside the cards). */
  fanSelect(i) {
    this.fanSel = i === this.fanSel ? -1 : i;
    sfx.play('card');
    this.renderFanActions();
    return this.fanSel;
  }

  /** What you can do with the picked card: build, sell, mortgage, unmortgage. */
  renderFanActions() {
    const el = this.el.fanActions;
    const g = this.game;
    if (!this.fanOpen || !g) { fade(el, false); return; }
    const i = this.fanSel;
    const meP = this.gp(this.me);
    if (i < 0 || !g.props[i] || g.props[i].owner !== this.me) {
      el.innerHTML = `<div class="fa-hint">Click a card · cash <b>${this.money(meP ? meP.cash : 0)}</b> · <kbd>P</kbd> or <kbd>Esc</kbd> to put them away</div>`;
      fade(el, true);
      return;
    }
    const s = this.space(i);
    const p = g.props[i];
    const info = this.board.groups[s.group] || {};
    const full = this.board.groupMembers[s.group].every((k) => g.props[k].owner === this.me);
    const canBuild = s.type === 'street' && full && !p.mortgaged && p.houses < 5;
    el.innerHTML = `<div class="fa-name"><span class="chip-color" style="background:${this.groupColor(i)}"></span><b>${esc(s.name)}</b> <span class="muted small">cash ${this.money(meP.cash)}</span></div>
      <div class="fa-btns">
        ${s.type === 'street' ? `<button class="btn tiny" data-m="build" ${canBuild ? '' : 'disabled'} title="${full ? '' : 'You need the whole colour set'}">+${p.houses === 4 ? 'Villa' : 'House'} (−${this.money(info.houseCost)})</button>
        <button class="btn tiny ghost" data-m="sell" ${p.houses ? '' : 'disabled'}>Sell (+${this.money(Math.floor(info.houseCost / 2))})</button>` : ''}
        ${p.mortgaged
          ? `<button class="btn tiny" data-m="unmortgage">Unmortgage (−${this.money(this.mortgage(i, 'redeem'))})</button>`
          : `<button class="btn tiny ghost" data-m="mortgage" ${p.houses ? 'disabled' : ''}>Mortgage (+${this.money(this.mortgage(i, 'value'))})</button>`}
      </div>`;
    el.querySelectorAll('[data-m]').forEach((b) => { b.onclick = () => this.act(b.dataset.m, { space: i }); });
    fade(el, true);
  }

  // ---------------- auction ----------------
  renderAuction() {
    const g = this.game;
    const a = g.auction;
    const el = this.el.auction;
    if (!a) { el.classList.add('hidden'); this.auctionSpace = null; return; }
    el.classList.remove('hidden');
    const meP = this.gp(this.me);
    const active = a.active.includes(this.me);
    const s = this.space(a.space);
    // Keep the custom bid input stable while the auction runs.
    if (this.auctionSpace !== a.space) {
      this.auctionSpace = a.space;
      el.innerHTML = `
        <div class="auc-head" style="--c:${this.groupColor(a.space)}">🔨 AUCTION</div>
        <div class="auc-name">${esc(s.name)}</div>
        <div class="muted small">List price ${this.money(s.price)}</div>
        <div class="auc-bid"></div>
        <div class="auc-timer"><div class="bar"></div></div>
        <div class="auc-controls">
          <div class="quick">${[1, 10, 50, 100].map((n) => `<button class="btn small" data-inc="${n}">+${n}</button>`).join('')}</div>
          <div class="custom"><input type="number" min="1" id="auc-input" placeholder="Amount"><button class="btn small primary" id="auc-bid">Bid</button></div>
          <button class="btn small" id="auc-pad">🔢 Amount</button>
          <button class="btn small ghost" id="auc-pass">Pass</button>
        </div>
        <div class="auc-status muted small"></div>`;
      el.querySelectorAll('[data-inc]').forEach((b) => { b.onclick = () => this.act('bid', { amount: this.game.auction.highBid + Number(b.dataset.inc) }); });
      $('#auc-bid', el).onclick = () => {
        const v = Number($('#auc-input', el).value);
        if (v) this.act('bid', { amount: v });
        $('#auc-input', el).value = '';
      };
      $('#auc-input', el).addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') $('#auc-bid', el).click(); });
      $('#auc-pad', el).onclick = () => openKeypad({
        title: `Bid for ${s.name}`, value: this.game.auction.highBid + 10, step: 10,
        chips: [50, 100, 200].map((n) => [`+${n}`, this.game.auction.highBid + n]),
        check: (t) => {
          const now = this.game && this.game.auction;
          const v = Number(t) || 0;
          if (!now) return { ok: false, error: 'The auction is over' };
          if (v <= now.highBid) return { ok: false, error: `More than ${this.money(now.highBid)}`, label: 'Bid' };
          if (v > this.gp(this.me).cash) return { ok: false, error: `You only have ${this.money(this.gp(this.me).cash)}`, label: 'Bid' };
          return { ok: true, label: `Bid ${v}` };
        },
        onOk: (v) => this.act('bid', { amount: v }),
      });
      $('#auc-pass', el).onclick = () => this.act('pass');
    }
    $('.auc-bid', el).innerHTML = a.highBidder
      ? `Highest: <b>${this.money(a.highBid)}</b> by ${this.dot(a.highBidder)}${esc(this.nameOf(a.highBidder))}`
      : 'No bids yet';
    $('.auc-controls', el).classList.toggle('hidden', !active || !meP || meP.bankrupt);
    $('#auc-pass', el).disabled = a.highBidder === this.me;
    $('.auc-status', el).innerHTML = active
      ? `Your cash: ${this.money(meP.cash)}${a.highBidder === this.me ? ' · You are winning!' : ''}`
      : 'You passed. Still bidding: ' + a.active.map((id) => esc(this.nameOf(id))).join(', ');
    this.auctionTotal = this.auctionTotal && this.auctionSpace === a.space ? Math.max(this.auctionTotal, a.remaining) : a.remaining;
    this.auctionRemaining = a.remaining;
  }

  /** The owner's 8 seconds (counted from when the token has landed). */
  tickRent() {
    const g = this.game;
    if (!g || !g.rent) return;
    const left = Math.max(0, g.rent.remaining - (performance.now() - this.gameReceived));
    [$('.rent-timer .bar', this.el.actions), $('.rent-timer .bar', this.el.decisions)].forEach((bar) => {
      if (bar) bar.style.width = `${Math.min(100, (left / (g.rent.total || 8000)) * 100)}%`;
    });
  }

  tickAuction() {
    if (!this.game || !this.game.auction) return;
    const left = Math.max(0, this.auctionRemaining - (performance.now() - this.auctionReceived));
    const bar = $('.auc-timer .bar', this.el.auction);
    if (bar) bar.style.width = `${Math.min(100, (left / 20000) * 100)}%`;
  }

  // ---------------- trades ----------------
  describeSide(side) {
    const parts = [];
    if (side.cash) parts.push(`<b>${this.money(side.cash)}</b>`);
    side.props.forEach((i) => parts.push(`<span class="chip-color" style="background:${this.groupColor(i)}"></span>${esc(this.label(i))}${this.game.props[i].mortgaged ? ' <span class="muted">(mortgaged)</span>' : ''}`));
    if (side.cards) parts.push(`🃏×${side.cards}`);
    return parts.join(', ') || '<span class="muted">nothing</span>';
  }

  renderTrades() {
    const g = this.game;
    const mine = g.trades.filter((t) => t.to === this.me || t.from === this.me);
    this.el.trades.innerHTML = mine.map((t) => {
      const incoming = t.to === this.me;
      return `<div class="trade-offer ${incoming ? 'in' : 'out'}">
        <div class="t-head">${incoming ? `🤝 ${this.dot(t.from)}<b>${esc(this.nameOf(t.from))}</b> offers you a trade` : `⏳ Offer sent to ${this.dot(t.to)}<b>${esc(this.nameOf(t.to))}</b>`}</div>
        <div class="t-row"><span>${incoming ? 'You get' : 'You give'}:</span> ${this.describeSide(t.offer)}</div>
        <div class="t-row"><span>${incoming ? 'You give' : 'You get'}:</span> ${this.describeSide(t.request)}</div>
        <div class="t-btns">${incoming
          ? `<button class="btn small primary" data-accept="${t.id}">Accept</button><button class="btn small ghost" data-reject="${t.id}">Reject</button>`
          : `<button class="btn small ghost" data-reject="${t.id}">Cancel</button>`}</div>
      </div>`;
    }).join('');
    this.el.trades.querySelectorAll('[data-accept]').forEach((b) => { b.onclick = () => this.act('acceptTrade', { id: Number(b.dataset.accept) }); });
    this.el.trades.querySelectorAll('[data-reject]').forEach((b) => { b.onclick = () => this.act('rejectTrade', { id: Number(b.dataset.reject) }); });
  }

  tradable(i) {
    const s = this.space(i);
    if (s.type !== 'street') return true;
    return !this.board.groupMembers[s.group].some((k) => this.game.props[k].houses > 0);
  }

  openTrade(targetId) {
    const g = this.game;
    const others = g.players.filter((p) => p.id !== this.me && !p.bankrupt);
    if (!others.length) return;
    const target = this.gp(targetId) || others[0];
    const meP = this.gp(this.me);
    const side = (p, key) => {
      const owned = g.props.map((x, i) => (x && x.owner === p.id ? i : -1)).filter((i) => i >= 0);
      return `
        <div class="t-col">
          <h4>${key === 'offer' ? 'You give' : `${esc(p.name)} gives`}</h4>
          <label class="field"><span>Cash (has ${this.money(p.cash)})</span><input type="number" min="0" max="${p.cash}" value="0" data-cash="${key}"></label>
          ${p.passes.length ? `<label class="field"><span>Way-out cards (has ${p.passes.length})</span><input type="number" min="0" max="${p.passes.length}" value="0" data-cards="${key}"></label>` : ''}
          <div class="t-props">${owned.length ? owned.map((i) => `
            <label class="t-prop ${this.tradable(i) ? '' : 'dis'}" title="${this.tradable(i) ? '' : 'Sell buildings in this set first'}">
              <input type="checkbox" data-prop="${key}" value="${i}" ${this.tradable(i) ? '' : 'disabled'}>
              <span class="chip-color" style="background:${this.groupColor(i)}"></span>${esc(this.label(i))}${g.props[i].mortgaged ? ' <span class="muted">(M)</span>' : ''}
            </label>`).join('') : '<p class="muted small">No properties</p>'}</div>
        </div>`;
    };
    this.openModal('trade', `
      <h2>🤝 Propose a trade</h2>
      <label class="field"><span>Trade with</span>
        <select id="t-target">${others.map((p) => `<option value="${p.id}" ${p.id === target.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
      </label>
      <div class="t-grid">${side(meP, 'offer')}${side(target, 'request')}</div>
      <p class="muted small">Receiving a mortgaged property costs ${this.board.mortgage.transfer}% of its price. Properties in a set with buildings can't be traded.</p>
      <div class="modal-btns"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="t-send">Send offer</button></div>`);
    const box = this.el.modalBox;
    if (isMobile()) {
      // Amounts are typed on our own number pad: the phone's keyboard would cover everything.
      box.querySelectorAll('[data-cash], [data-cards]').forEach((input) => {
        input.readOnly = true;
        input.inputMode = 'none';
        const max = Number(input.max);
        const cash = Boolean(input.dataset.cash);
        input.onclick = () => {
          input.blur();
          openKeypad({
            title: cash ? 'Cash in the trade' : 'Way-out cards', value: input.value, step: cash ? 10 : 1,
            chips: cash ? [['0', 0], ['50', Math.min(50, max)], ['100', Math.min(100, max)], ['500', Math.min(500, max)]] : [['0', 0], ['All', max]],
            check: (t) => ((Number(t) || 0) > max ? { ok: false, error: `At most ${cash ? this.money(max) : max}`, label: 'OK' } : { ok: true, label: 'OK' }),
            onOk: (v) => { input.value = v; },
          });
        };
      });
    }
    $('#t-target', box).onchange = (e) => this.openTrade(e.target.value);
    $('#t-send', box).onclick = () => {
      const read = (key) => ({
        cash: Number(box.querySelector(`[data-cash="${key}"]`).value) || 0,
        cards: Number((box.querySelector(`[data-cards="${key}"]`) || {}).value) || 0,
        props: [...box.querySelectorAll(`[data-prop="${key}"]:checked`)].map((c) => Number(c.value)),
      });
      this.act('proposeTrade', { to: $('#t-target', box).value, offer: read('offer'), request: read('request') }, () => this.closeModal());
    };
  }

  // ---------------- property management ----------------
  openManage() {
    this.openModal('manage', '');
    this.renderManage();
  }

  rentNow(i) {
    const g = this.game;
    const s = this.space(i);
    const p = g.props[i];
    if (!p.owner || p.mortgaged) return 0;
    if (s.type === 'street') {
      if (p.houses) return s.rent[p.houses];
      const full = this.board.groupMembers[s.group].every((k) => g.props[k].owner === p.owner);
      return full ? s.rent[0] * 2 : s.rent[0];
    }
    const n = this.board.groupMembers[s.group].filter((k) => g.props[k].owner === p.owner).length;
    if (s.type === 'station') return this.board.stationRent[n];
    return `${this.board.utilityMult[n]}× dice`;
  }

  renderManage() {
    const g = this.game;
    const meP = this.gp(this.me);
    const owned = g.props.map((x, i) => (x && x.owner === this.me ? i : -1)).filter((i) => i >= 0);
    const groups = {};
    owned.forEach((i) => { (groups[this.space(i).group] = groups[this.space(i).group] || []).push(i); });
    const body = owned.length ? Object.entries(groups).map(([grp, list]) => {
      const info = this.board.groups[grp];
      const full = this.board.groupMembers[grp].every((k) => g.props[k].owner === this.me);
      return `<div class="m-group">
        <div class="m-ghead"><span class="chip-color" style="background:${info.color}"></span>${info.label}
          <span class="muted small">${list.length}/${this.board.groupMembers[grp].length}${full && info.houseCost ? ` · houses ${this.money(info.houseCost)}` : ''}</span></div>
        ${list.map((i) => {
          const s = this.space(i);
          const p = g.props[i];
          const houses = buildings(p.houses);
          const canBuild = s.type === 'street' && full && !p.mortgaged && p.houses < 5;
          return `<div class="m-row ${p.mortgaged ? 'mort' : ''}" style="--c:${info.color}">
            <div class="m-name">${esc(s.name)} <span class="houses">${houses}</span>${p.mortgaged ? ' <span class="tag">MORTGAGED</span>' : ''}</div>
            <div class="m-rent muted small">Rent: ${typeof this.rentNow(i) === 'number' ? this.money(this.rentNow(i)) : this.rentNow(i)}</div>
            <div class="m-btns">
              ${s.type === 'street' ? `<button class="btn tiny" data-m="build" data-i="${i}" ${canBuild ? '' : 'disabled'}>+${p.houses === 4 ? 'Villa' : 'House'}</button>
              <button class="btn tiny ghost" data-m="sell" data-i="${i}" ${p.houses ? '' : 'disabled'}>Sell (+${this.money(Math.floor(info.houseCost / 2))})</button>` : ''}
              ${p.mortgaged
                ? `<button class="btn tiny" data-m="unmortgage" data-i="${i}">Unmortgage (−${this.money(this.mortgage(i, 'redeem'))})</button>`
                : `<button class="btn tiny ghost" data-m="mortgage" data-i="${i}" ${p.houses ? 'disabled' : ''}>Mortgage (+${this.money(this.mortgage(i, 'value'))})</button>`}
            </div>
          </div>`;
        }).join('')}
      </div>`;
    }).join('') : '<p class="muted">You don\'t own any properties yet.</p>';
    const old = $('.m-list', this.el.modalBox);
    const at = old ? old.scrollLeft : 0;
    this.el.modalBox.innerHTML = `
      <h2>🏠 Your properties <span class="muted small">Cash ${this.money(meP ? meP.cash : 0)}</span></h2>
      <div class="m-list">${body}</div>
      <p class="muted small">Build evenly across a full colour set. A mortgage pays ${this.board.mortgage.value}% of the price; taking it back costs ${this.board.mortgage.redeem}%.</p>
      <div class="modal-btns"><button class="btn" data-close>Close</button></div>`;
    $('.m-list', this.el.modalBox).scrollLeft = at; // stay on the card you were looking at
    this.el.modalBox.querySelectorAll('[data-m]').forEach((b) => { b.onclick = () => this.act(b.dataset.m, { space: Number(b.dataset.i) }); });
    this.bindClose();
  }

  openAssets(id) {
    this.assetsOf = id;
    this.openModal('assets', '');
    this.renderAssets(id);
  }

  renderAssets(id) {
    const g = this.game;
    const p = this.gp(id);
    if (!p) return;
    const owned = g.props.map((x, i) => (x && x.owner === id ? i : -1)).filter((i) => i >= 0);
    this.el.modalBox.innerHTML = `
      <h2>${this.dot(id)}${esc(p.name)} <span class="muted small">${this.money(p.cash)}${p.passes.length ? ` · 🃏×${p.passes.length}` : ''}</span></h2>
      <div class="assets">${owned.length ? owned.map((i) => `<div class="asset ${g.props[i].mortgaged ? 'mort' : ''}">
        <span class="chip-color" style="background:${this.groupColor(i)}"></span>${esc(this.label(i))}
        <span class="houses">${buildings(g.props[i].houses)}</span>
        ${g.props[i].mortgaged ? '<span class="tag">M</span>' : ''}</div>`).join('') : '<p class="muted">No properties.</p>'}</div>
      <div class="modal-btns">
        ${id !== this.me && !p.bankrupt && !this.gp(this.me)?.bankrupt && g.phase !== 'over' ? '<button class="btn" id="a-trade">🤝 Trade with them</button>' : ''}
        <button class="btn" data-close>Close</button></div>`;
    const tb = $('#a-trade', this.el.modalBox);
    if (tb) tb.onclick = () => this.openTrade(id);
    this.bindClose();
  }

  openHostTools() {
    const list = this.game.players.filter((p) => !p.bankrupt && p.id !== this.me);
    this.openModal('host', `
      <h2>Host tools</h2>
      <p class="muted small">Remove a player who left or is stuck. Their properties go back to the bank.</p>
      ${list.map((p) => `<div class="m-row"><div class="m-name">${this.dot(p.id)}${esc(p.name)}</div><button class="btn tiny danger" data-kick="${p.id}">Remove</button></div>`).join('') || '<p class="muted">No one to remove.</p>'}
      <div class="modal-btns"><button class="btn" data-close>Close</button></div>`);
    this.el.modalBox.querySelectorAll('[data-kick]').forEach((b) => {
      b.onclick = () => this.confirm(`Remove ${esc(this.nameOf(b.dataset.kick))}?`, 'They will be declared bankrupt.', () => {
        this.emit('kick', { id: b.dataset.kick }, (res) => !res.ok && this.toast(esc(res.error), 'err'));
      });
    });
  }

  // ---------------- ownership minimap ----------------
  /** Where space i sits on an 11×11 board grid (payday bottom-right, as on the table). */
  static mapCell(i) {
    if (i <= 10) return [10, 10 - i];
    if (i <= 20) return [20 - i, 0];
    if (i <= 30) return [0, i - 20];
    return [i - 30, 10];
  }

  /**
   * The top-right minimap at the Mitro Tycoon table: every space, owned ones filled with the owner's
   * colour, yours outlined in gold with a star, houses as dots, mortgaged ones faded, tokens on top,
   * and how many properties each player holds. The 3D board looks the same from far away for every
   * owner; this is the at-a-glance answer to "which ones are mine?".
   */
  renderMap() {
    const el = this.el.map, g = this.game;
    if (!g || !this.atTycoon()) return;
    const mine = (i) => g.props[i] && g.props[i].owner === this.me;
    const alive = g.players.filter((p) => !p.bankrupt);
    const owned = (id) => g.props.reduce((n, p) => n + (p && p.owner === id ? 1 : 0), 0);
    const head = `<button class="mm-fold" aria-expanded="${!this.mapFolded}" title="${this.mapFolded ? 'Show' : 'Hide'} the ownership map">🗺️ Who owns what <span>${this.mapFolded ? '▸' : '▾'}</span></button>`;
    if (this.mapFolded) { el.innerHTML = head; el.classList.add('folded'); return; }
    el.classList.remove('folded');
    let cells = '';
    for (let i = 0; i < 40; i++) {
      const s = this.space(i), p = g.props[i];
      const [r, c] = Hud.mapCell(i);
      const side = i < 10 ? 'b' : i < 20 ? 'l' : i < 30 ? 't' : 'r';
      const owner = p && p.owner ? this.gp(p.owner) : null;
      const cls = ['mm-c', `s-${side}`, i % 10 === 0 ? 'corner' : '', s.price ? 'buy' : '', owner ? 'owned' : '', mine(i) ? 'mine' : '', p && p.mortgaged ? 'mort' : ''].filter(Boolean).join(' ');
      const band = s.group && this.board.groups[s.group] && s.type === 'street' ? `<i class="mm-band" style="background:${this.board.groups[s.group].color}"></i>` : '';
      const houses = p && p.houses ? `<i class="mm-h">${p.houses === 5 ? 'V' : '•'.repeat(p.houses)}</i>` : '';
      const tokens = alive.filter((x) => x.pos === i).map((x) => `<i class="mm-tok${x.id === this.me ? ' me' : ''}" style="background:${x.color}"></i>`).join('');
      const icon = { payday: 'M', jail: '⛓', cafe: '☕', police: '🚓', fati: '🍀', kasa: '🫙', tax: '%', station: '🚉', utility: '⚡' }[s.type] || '';
      cells += `<div class="${cls}" data-i="${i}" style="grid-row:${r + 1};grid-column:${c + 1};${owner ? `--o:${owner.color}` : ''}" aria-label="${esc(s.name)}${owner ? `, ${esc(owner.name)}` : ''}">${band}${icon && s.type !== 'street' ? `<b class="mm-i">${icon}</b>` : ''}${mine(i) ? '<b class="mm-star">★</b>' : ''}${houses}${tokens ? `<span class="mm-toks">${tokens}</span>` : ''}</div>`;
    }
    const legend = alive.map((x) => `<div class="mm-p${x.id === this.me ? ' me' : ''}"><i class="dot" style="background:${x.color}"></i>${esc(x.id === this.me ? 'You' : x.name)}<b>${owned(x.id)}</b></div>`).join('');
    el.innerHTML = `${head}<div class="mm-board" role="img" aria-label="Board ownership map">${cells}<div class="mm-mid">${legend}<div class="mm-key"><span class="k-mine">★ yours</span> <span class="k-mort">faded = mortgaged</span></div></div></div>`;
  }

  // ---------------- tooltip ----------------
  propertyCard(i) {
    const s = this.space(i);
    const g = this.game;
    const C = (n) => this.money(n);
    const p = g ? g.props[i] : null;
    let body = '';
    if (s.type === 'street') {
      const hc = this.board.groups[s.group].houseCost;
      body = `<table>
        <tr><td>Rent</td><td>${C(s.rent[0])}</td></tr>
        <tr><td>With colour set</td><td>${C(s.rent[0] * 2)}</td></tr>
        ${[1, 2, 3, 4].map((h) => `<tr><td>With ${h} house${h > 1 ? 's' : ''}</td><td>${C(s.rent[h])}</td></tr>`).join('')}
        <tr><td>With a villa</td><td>${C(s.rent[5])}</td></tr>
      </table><div class="pc-foot">Houses ${C(hc)} each · Villa ${C(hc)} + 4 houses<br>Mortgage ${C(this.mortgage(i, 'value'))}</div>`;
    } else if (s.type === 'station') {
      body = `<table>${[1, 2, 3, 4].map((n) => `<tr><td>${n} station${n > 1 ? 's' : ''} owned</td><td>${C(this.board.stationRent[n])}</td></tr>`).join('')}</table><div class="pc-foot">Mortgage ${C(this.mortgage(i, 'value'))}</div>`;
    } else if (s.type === 'utility') {
      body = `<p>One utility owned: rent is ${this.board.utilityMult[1]}× the dice roll.<br>Both owned: ${this.board.utilityMult[2]}× the dice roll.</p><div class="pc-foot">Mortgage ${C(this.mortgage(i, 'value'))}</div>`;
    } else {
      const text = { payday: `Collect ${C((this.room && this.room.settings && this.room.settings.goSalary) || this.board.goSalary)} every time you pass.`, fati: `Draw a card from ${esc((this.board.decks || {}).fati)}.`, kasa: `Draw a card from ${esc((this.board.decks || {}).kasa)}.`, tax: `Pay ${C(s.amount)} to the bank.`, jail: `Visitors just pass by. If you're held here: pay ${C(this.board.jailFine)}, use a card or roll doubles to get out.`, cafe: 'A coffee on the house. Nothing happens here.', police: `They take you straight to ${esc(this.jailName())}, with no salary on the way.` }[s.type];
      body = `<p>${text}</p>`;
    }
    let status = '';
    if (p) {
      if (p.owner) {
        status = `<div class="pc-owner">${this.dot(p.owner)}Owned by <b>${esc(this.nameOf(p.owner))}</b>${p.mortgaged ? ' · <span class="tag">MORTGAGED</span>' : ''}${p.houses ? ` · ${p.houses === 5 ? `${houseHtml(true)} Villa` : `${houseHtml(false)}×${p.houses}`}` : ''}</div>`;
      } else status = '<div class="pc-owner muted">Unowned</div>';
    }
    const here = g ? g.players.filter((x) => !x.bankrupt && x.pos === i) : [];
    return `<div class="pc-head" style="--c:${this.groupColor(i)}"><span>${s.price ? C(s.price) : ''}</span><b>${esc(s.name)}</b></div>
      ${this.board.photos && this.board.photos[i] && /^data:image\/(png|jpeg|webp);base64,/.test(this.board.photos[i]) ? `<img class="pc-photo" src="${this.board.photos[i]}" alt="">` : ''}
      <div class="pc-body">${body}${status}${here.length ? `<div class="pc-here">${here.map((x) => `${this.dot(x.id)}${esc(x.name)}${x.inJail ? ' (held)' : ''}`).join(' ')}</div>` : ''}</div>`;
  }

  /** The 3D board's hover, every frame: the minimap's card wins while the mouse is on the map. */
  hoverBoard(i, x, y) { if (!this.mapHover) this.hover(i, x, y); }

  hover(i, x, y) {
    const tip = this.el.tooltip;
    if (i < 0 || this.modalKind) { tip.classList.add('hidden'); this.hoverIdx = -1; return; }
    if (this.hoverIdx !== i || this.hoverStamp !== this.game?.log.length) {
      tip.innerHTML = this.propertyCard(i);
      this.hoverIdx = i;
      this.hoverStamp = this.game?.log.length;
    }
    tip.classList.remove('hidden');
    const w = tip.offsetWidth, h = tip.offsetHeight;
    if (isMobile()) {
      // Beside the finger, never under it.
      tip.style.left = x > window.innerWidth / 2 ? `${Math.max(10, Math.min(x - w - 50, window.innerWidth / 2 - w / 2))}px` : `${Math.min(window.innerWidth - w - 10, Math.max(x + 50, window.innerWidth / 2 - w / 2))}px`;
      tip.style.top = `${Math.max(8, (window.innerHeight - h) / 2 - 20)}px`;
      return;
    }
    // From the minimap, open to its left so the card doesn't cover the map.
    const left = this.mapHover ? this.el.map.getBoundingClientRect().left - w - 10 : Math.min(window.innerWidth - w - 10, x + 18);
    tip.style.left = `${Math.max(10, left)}px`;
    tip.style.top = `${Math.min(window.innerHeight - h - 10, Math.max(10, y - h / 2))}px`;
  }

  // ---------------- modal ----------------
  openModal(kind, html) {
    this.modalKind = kind;
    this.el.modal.classList.remove('hidden');
    this.el.modalBox.innerHTML = html;
    this.el.tooltip.classList.add('hidden');
    this.bindClose();
    this.onModal && this.onModal(true);
  }
  bindClose() { this.el.modalBox.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => this.closeModal(); }); }
  closeModal() {
    if (this.onModalClose) { const f = this.onModalClose; this.onModalClose = null; f(); }
    this.modalKind = null;
    this.el.modal.classList.add('hidden');
    this.el.modalBox.innerHTML = '';
    this.onModal && this.onModal(false);
  }
  confirm(title, text, yes, { ok = 'Confirm', kind = 'danger' } = {}) {
    this.openModal('confirm', `<h2>${title}</h2><p>${text}</p><div class="modal-btns"><button class="btn ghost" data-close>Cancel</button><button class="btn ${kind}" id="c-yes">${ok}</button></div>`);
    $('#c-yes', this.el.modalBox).onclick = () => { this.closeModal(); yes(); };
  }

  showWinner() {
    if (this.winnerShown) return;
    this.winnerShown = true;
    const w = this.gp(this.game.winner);
    this.openModal('winner', `<div class="winner"><div class="trophy">🏆</div><h2>${esc(w ? w.name : '')} wins!</h2>
      <p class="muted">Final cash ${this.money(w ? w.cash : 0)}</p><div class="modal-btns"><button class="btn primary" data-close>Nice</button></div></div>`);
  }

  resetGame() {
    if (this.fanOpen) this.toggleFan(false);
    this.game = null;
    this.winnerShown = false;
    this.lastLogSeq = 0;
    this.el.players.classList.add('hidden');
    this.el.actions.classList.add('hidden');
    this.el.auction.classList.add('hidden');
    this.el.trades.innerHTML = '';
  }

  showHelp() {
    this.openModal('help', `
      <h2>How to play</h2>
      <div class="help">
        ${touchHelpHtml(isMobile())}
        <h4>Walking around</h4>
        <p>Click the 3D view to look around. <kbd>W A S D</kbd> move · <kbd>Shift</kbd> run · <kbd>Space</kbd> jump · <kbd>Esc</kbd> free the mouse.</p>
        <p>Walk up to a chair and press <kbd>E</kbd> to sit. <kbd>Q</kbd> stands you up again.</p>
        <h4>The screen</h4>
        <p>The HUD stays out of the way: a dot in the middle, a short hint when you look at something you can use (<kbd>E</kbd> – Sit), and buttons only when you have a decision to make. <kbd>Esc</kbd> opens the menu (invite code, voice, settings, stand up, leave); the game keeps running behind it. Hold <kbd>TAB</kbd> for everything: players, your table's scores and money, your wallet and the chat history. <kbd>Enter</kbd> opens the chat line. Prefer the old panels? ⚙️ Settings → Immersive HUD off (and a HUD opacity slider).</p>
        <h4>Emotes</h4>
        <p>Hold <kbd>B</kbd> for the emote wheel: move the mouse to pick, let go to play it. Or <kbd>1</kbd> wave · <kbd>2</kbd> dance · <kbd>3</kbd> laugh · <kbd>4</kbd> facepalm · <kbd>5</kbd> cheer · <kbd>6</kbd> clap. Characters also react by themselves when they buy, pay big rent, get arrested or win a pot.</p>
        <h4>The club</h4>
        <p><kbd>M</kbd> (or 🧭 in the menu) opens the map: you, your friends and every table. <b>Go there</b> walks you to a table by itself. You come in through the Entrance; the Main Hall is on the right, the Games Room, the Back Room (${NAMES.spy}, Werewolf) and Liar's Corner are on the left. Voices and sounds are quieter and duller through walls, and clear through open doorways.</p>
        <p><b>Levels and challenges:</b> every game earns XP. 🏅 Profile (in the menu) has your level, achievements with titles, three daily and three weekly challenges, and the locker with card backs, dice, cues and victory moves. The <b>wheel</b> right of the bar gives one free spin a day; the <b>VIP Lounge</b> opens at Diamond, or as a guest of a Diamond member. The <b>cat</b> likes to be petted (<kbd>E</kbd>).</p>
        <p><b>Police raids:</b> when the siren sounds, press <kbd>H</kbd> and then the key it shows (on a phone: tap HIDE, then swipe). Most are false alarms. Get caught and your Maka is locked in the evidence locker for a few minutes: you keep it, you just can't spend it, and you sit a minute in the cell by the front door. A friend can pay your bail at the locker in the Entrance (10 %). Every game stands still meanwhile.</p>
        <p><b>📸 Photo mode:</b> <kbd>P</kbd> on your feet, or from the menu. Fly the camera, pick a look and a pose, take the picture, then save it or pin it to the <b>Wall of Fame</b> in the hallway. Star the ones you like: the favourite hangs in the frame of honour.</p>
        <p><b>Bounties and bets:</b> look at a friend, press <kbd>F</kbd> and put a bounty on them: whoever takes their last chips at poker collects it. While a darts or pool match starts, everyone watching may bet on who wins; the match is on the TVs above the bar.</p>
        <p>After three drinks you sway a little (coffee helps; switch it off in Settings). Three minutes without touching anything and you fall asleep. The windows show the real time of day and weather in Mitrovica. The host picks the interior and everything else under 🏠 House rules.</p>
        <p><b>Together with others:</b> a lobby is private (only with the code) or public (listed on the start screen), as the host picked. Look at a player and press <kbd>F</kbd> (on a phone, tap them) to mute, block or report them; 🚩 in the lobby list reports too. Three reports hide a character. Under 16 there is no voice with strangers. Who you have blocked, lollipops instead of cigarettes, and the Legal pages are in ⚙️ Settings.</p>
        <p><b>Friends Pack:</b> in a private lobby the host can load a file with your own board and your own names on the posters (🏠 House rules).</p>
        ${CLUB.map((t) => `<details class="rules-fold"><summary>${CLUB_RULES[t].title}: rules</summary>${CLUB_RULES[t].tabs.map((x) => `<h5>${x.label}</h5>${x.html}`).join('')}</details>`).join('')}
        <h4>At a table</h4>
        <p>Hold <kbd>right mouse</kbd> and drag to look around · <kbd>scroll</kbd> to zoom · <kbd>V</kbd> overhead view.</p>
        <p>When anyone rolls the dice, the camera swings over the board so you can watch where the token lands (switch off with 🎥 at the top).</p>
        <p><b>Who owns what</b> (top right at the ${NAMES.tycoon} table): every space in its owner's colour, yours starred in gold, houses as dots, mortgaged ones faded, and how many each player holds. Hover a space for its card; click the header to fold it.</p>
        <p>${NAMES.tycoon}: <kbd>R</kbd> roll · <kbd>B</kbd> buy (a quick tap) · <kbd>E</kbd> end turn · <kbd>P</kbd> your property cards (fanned out in front of you: click one to build, sell or mortgage) · <kbd>T</kbd> trade · <kbd>Y</kbd> / <kbd>N</kbd> collect rent or let it slide. Hover a space to see its card. Everyone's cash sits in front of their seat and on their name tag.</p>
        <p>Poker: <kbd>F</kbd> fold · <kbd>C</kbd> check / call. Type an amount in the box and press <kbd>Enter</kbd> to bet or raise (Min / ½ Pot / Pot / Max fill it in). Your cards sit face down in the bottom-left corner in every view: hold <kbd>Space</kbd> (or press and hold them) to peek; ⚙️ Settings → Poker can keep them face up. Your chips are saved and follow you to any poker table.</p>
        <p>A live dealer plays every hand; your time starts when they are done. 🪙 Tip them from the menu if you like. The host sets their speed under 🏠 House rules.</p>
        <p>The chalkboard next to the poker table keeps score for this lobby (also under 📋 Scoreboard). Record your own “Check / Call / Raise / All-in / Fold / Win” lines under 🎙️ My voice lines or ⚙️.</p>
        <h4>The bar &amp; cigarettes</h4>
        <p>Walk up to the bar and press <kbd>E</kbd> for a drink (free). <kbd>G</kbd> takes a sip, <kbd>X</kbd> puts it down (on the bar) or throws it away. Sit at a table and it waits in front of you.</p>
        <p>👛 Your Maka is your saved poker bankroll (shown bottom left when you're not at a table). Buy a pack of 20 at the cigarette machine left of the bar, or from the bartender (<kbd>E</kbd>). <kbd>C</kbd> lights up, <kbd>C</kbd> again takes a drag; one lasts about 3 minutes and rests in the ashtray when you sit. Every one you light or give away comes out of your pack (🚬 count next to your wallet). When it's finished (or <kbd>C</kbd><kbd>C</kbd> quickly), you have 6 seconds to <b>Put it out</b> or <b>Flick it 😎</b>: the flick lands somewhere funny and the chat tells everyone where. <kbd>F</kbd> offers a cigarette, a pack or a light to the player you're looking at (or use 🤝 next to their name in the Lobby panel). At the poker table <kbd>C</kbd> and <kbd>F</kbd> are still check/call and fold while it's your turn. Don't want to see it? ⚙️ → Show smoking.</p>
        <h4>Darts</h4>
        <p>Walk up to the line in front of the board (east wall) and press <kbd>E</kbd>: create a game or join one; whoever created it starts it. On your turn you step up to the line: aim with the mouse (your hand sways a little; hold <kbd>right mouse</kbd> to steady it for a moment), hold <kbd>left mouse</kbd> to wind up and release to throw. More power lands higher. 3 darts a turn. The host can set an entry fee; the winner takes the pot (a team or a tie shares it). Hold <kbd>TAB</kbd> for the scoreboard; the chalkboard on the cabinet doors shows it too.</p>
        <p><b>Marks</b> (Standard Cricket and 21): single 1, double 2, treble 3, outer bull 1, inner bull 2; anything else, or off the board, is no marks. Each dart shows as it lands, e.g. “T20 – 3 marks”, “D17 – 2 marks”, “Inner bull – 2 marks”, “Miss”, and is chalked on the cabinet doors: / is 1 mark, X is 2, ⊗ is 3.</p>
        <p><b>301 / 501:</b> count down to exactly 0. Straight in, or double in (nothing counts until you hit a double); straight out, or double out (finish on a double or the bull). Going below 0, onto 1 (double out) or finishing without a double is a bust: back to the score at the start of the turn.</p>
        <p><b>Standard Cricket:</b> 1v1, 2v2 teams (partners alternate: A1, B1, A2, B2) or 3–4 free-for-all, 3 darts a turn. Targets are 20, 19, 18, 17, 16, 15 and the bull (21 marks close them all); other numbers don't count. 3 marks close a target, in any order, over as many darts as it takes. Once you've closed it, every extra hit scores its value × the ring (T18 = 54, outer bull 25, inner bull 50), but only while an opponent still has it open; a closing dart's extra marks score right away. When everyone has closed a target it's crossed out. The first to close all seven with at least as many points as every opponent wins; closed everything but behind? Keep scoring until you're level or ahead. Optional round limit (off by default): after the last round most points wins, then most marks.</p>
        <p><b>21 (Twenty One):</b> solo practice or head-to-head (2–8; a coin flip decides who starts). Seven rounds, one per target: 20, 19, 18, 17, 16, 15, then the bull. Every player throws 3 darts at the round's target; other numbers count for nothing. Marks above 3 count too (up to 9 a round). The total is <b>points</b> (each mark × the number, bull marks 25 each) or <b>marks only</b>, picked when the game is set up; highest total wins. 3 marks or more on every target earns a gold <b>21 ✓</b>. Ties: one dart each, <b>closest to the bull</b> wins (distances shown), or <b>first to hit the bull</b>, as set up. Solo practice tracks your total, marks per round, hit rate per target and a personal best, saved with your profile.</p>
        <p><b>Around the Clock:</b> hit 1, 2, 3 … 20 in order, then the bull.</p>
        <h4>Okey</h4>
        <p>The table in the corner by the bookshelves, 2–4 players. Turns go to the right: take the top of the pile or the tile your left neighbour just threw away, then discard one to your right. Finish with 14 tiles in runs (same colour, in a row; 12-13-1 is fine, 13-1-2 isn't) and sets (same number, different colours), or seven identical pairs; the okey (one above the face-up indicator, same colour) is wild, the ★ tiles count as the okey. Drag tiles to sort your rack (gaps split groups), or use <b>Arrange runs</b> / <b>Arrange pairs</b>. Click the pile or drag your left neighbour's tile to draw; drag a tile to <b>Discard</b> to throw it, or onto 🏁 to finish. Holding the indicator's twin? Show it on your first turn. 20 seconds a turn.</p>
        <p><b>Classic:</b> 20 points each; a finish costs the others 2 (okey finish or pairs 4, pairs with the okey 8); first to 0 ends it. <b>Okey 101:</b> every round is played for Maka: the winner takes the bets, special finishes pay ×2 / ×4, showing the indicator earns 25% of the bet from each player.</p>
        <p><b>Your Okey view:</b> just above your rack, angled down at the table; your hands come up at the screen edge when you draw, place or throw. Anything in the way (heads, noses, hoods, arms, glasses, smoke) fades to see-through. <kbd>V</kbd> looks straight down (tiles can still be dragged); hold <kbd>right mouse</kbd> to look around, and the view eases back when you let go.</p>
        <h4>${NAMES.tycoon} boards</h4>
        <p><b>🎨 Board editor</b> (main menu, or <b>🎨 Board</b> at the ${NAMES.tycoon} table before a game): change names, colours, photos, icons, corners, taxes, the payday salary, the currency, card texts and amounts, and (Prices &amp; rents) every price and rent. Click a space on the 3D preview to edit it. Start from ${NAMES.tycoon}, The Village or Blank, or duplicate one of yours. Boards are saved under your player and have a share code (BRD-…): <b>Import by code</b> makes your own copy; <b>Export</b>/<b>Import file</b> use a .json file. At the table the host (or anyone seated, if the host allows it in House rules) picks the board; it's locked once the game starts.</p>
        <h4>Graphics</h4>
        <p><b>⚙️ Settings → Graphics:</b> Auto (picks a level after 10 seconds and lowers the resolution down to 70% when it gets busy), Ultra, High, Medium, Low, Potato; switches for shadows, glow, reflections, smoke particles, character detail and render resolution; an FPS counter. <kbd>F3</kbd> shows fps, frame time, draw calls, triangles, textures, memory and network messages per second.</p>
        <h4>Voice</h4>
        <p>Click <b>Join voice</b> and allow your microphone. Voices are positional: people closer to you are louder. <kbd>K</kbd> mutes. Mouths move when people talk!</p>
        <h4>Rules</h4>
        <p><b>${NAMES.tycoon}</b> is a property-trading game. Go round the board, buy what you land on and charge rent. Passing PAYDAY pays your salary. Doubles roll again (the third in a row takes you to STACIONI), a property nobody buys is auctioned, rent doubles on a full colour set, you build evenly (four houses, then a villa), a mortgage pays ${this.board.mortgage.value}% of the price and costs ${this.board.mortgage.redeem}% to take back.</p>
        <p><b>The spaces:</b> FATI and KASA E LAGJES draw a card, TATIMI and GJOBA cost money, PUSHIM KAFE is a free rest, KONTROLL POLICIE takes you to STACIONI. To get out: pay ${this.money(this.board.jailFine)}, use a way-out card, or roll doubles (three tries).</p>
        <p><b>${NAMES.tycoon} rent:</b> when someone lands on your property you get 8 seconds to <b>Collect</b> or <b>Let it slide</b> (doing nothing collects). 🤝 next to a player in the list means they never pay you rent.</p>
        <p><b>Texas Hold'em:</b> no-limit, blinds rotate, side pots for all-ins, 30 seconds per decision. Run out of chips? Rebuy, but each rebuy makes you wait longer for the next one (5, 15, 30 minutes, then doubling up to 24 h; back to 5 after a day without one).</p>
      </div>
      <div class="modal-btns"><button class="btn primary" data-close>Got it</button></div>`);
  }
}
