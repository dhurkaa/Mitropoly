import * as sfx from './sfx.js';
import { renderSettingsForm, settingsSummary, DEFAULT_SETTINGS } from './lobbySettings.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = document) => root.querySelector(sel);

/**
 * All DOM UI for the room and the game. Re-renders panels from state;
 * anything with text inputs (trade) is built once per open so typing isn't clobbered.
 */
export class Hud {
  constructor({ board, me, act, emit, onEditCharacter, onLeave }) {
    this.board = board;
    this.me = me;
    this.act = act;
    this.emit = emit;
    this.onEditCharacter = onEditCharacter;
    this.onLeave = onLeave;
    this.room = null;
    this.game = null;
    this.speaking = new Set();
    this.lastLogSeq = 0;
    this.modalKind = null;
    this.auctionReceived = 0;

    this.el = {
      lobby: $('#lobby-panel'),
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
    };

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
    setInterval(() => this.tickAuction(), 250);
  }

  money(n) { return `${n} ${this.board.currency}`; }
  space(i) { return this.board.spaces[i]; }
  label(i) { return this.space(i).name; }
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
    const t = document.createElement('div');
    t.className = `toast-item ${kind}`;
    t.innerHTML = msg;
    this.el.toast.appendChild(t);
    setTimeout(() => t.classList.add('out'), 2800);
    setTimeout(() => t.remove(), 3300);
  }

  // ---------------- feed (log + chat) ----------------
  addFeed(html, kind = 'log') {
    const line = document.createElement('div');
    line.className = `feed-line ${kind}`;
    line.innerHTML = html;
    this.el.feed.appendChild(line);
    while (this.el.feed.children.length > 120) this.el.feed.firstChild.remove();
    this.el.feed.scrollTop = this.el.feed.scrollHeight;
  }
  addChat(msg) {
    this.addFeed(`${this.dot(msg.id)}<b>${esc(msg.name)}:</b> ${esc(msg.text)}`, 'chat');
  }

  // ---------------- lobby ----------------
  setRoom(room) {
    const prev = this.room;
    this.room = room;
    const isHost = room.hostId === this.me;
    const settings = { ...DEFAULT_SETTINGS, ...(room.settings || {}) };
    $('#room-code').textContent = room.code;
    this.el.lobby.classList.toggle('hidden', room.started);
    this.el.hint.classList.toggle('hidden', room.started);
    this.el.view.classList.toggle('hidden', !room.started);
    if (room.started) { this.renderPlayers(); return; }

    const known = new Set(prev && !prev.started ? prev.players.map((p) => p.id) : []);
    const connected = room.players.filter((p) => p.connected);
    const others = connected.filter((p) => p.id !== room.hostId);
    const readyCount = others.filter((p) => p.ready).length;
    const me = room.players.find((p) => p.id === this.me);
    const slots = Math.max(0, settings.maxPlayers - room.players.length);
    const canStart = connected.length >= 2;
    const allReady = readyCount === others.length;
    this.el.lobby.innerHTML = `
      <div class="lp-head">
        <div>
          <div class="lp-kicker">Lobby</div>
          <h3 class="lp-title">${esc(settings.lobbyName)}</h3>
        </div>
        <button class="lp-code" id="lp-code" title="Copy invite link">${esc(room.code)}<small>copy link</small></button>
      </div>
      <div class="lp-chips">${settingsSummary(settings, this.board.currency).map((c) => `<span class="lp-chip">${esc(c)}</span>`).join('')}
        ${isHost ? '<button class="lp-chip edit" id="lp-settings">⚙️ Edit</button>' : ''}</div>
      <ul class="lobby-list">
        ${room.players.slice().sort((a, b) => a.seat - b.seat).map((p, i) => `
          <li class="${p.connected ? '' : 'off'} ${known.has(p.id) ? '' : 'enter'} ${p.id === this.me ? 'me' : ''}" style="--i:${i}">
            <span class="lp-avatar" style="--c:${p.avatar.shirt}">${{ hood: '🎅', cap: '🧢', beanie: '🧶', tophat: '🎩', crown: '👑' }[p.avatar.hat] || '🙂'}</span>
            <span class="pinfo">
              <span class="pname">${esc(p.name)}${p.id === this.me ? ' <span class="muted">(you)</span>' : ''}</span>
              <span class="pmeta">${p.id === room.hostId ? 'Host' : p.connected ? (p.ready ? 'Ready' : 'Getting ready…') : 'Reconnecting…'}${p.voice ? ' · 🎙️' : ''}</span>
            </span>
            ${p.id === room.hostId ? '<span class="badge host" title="Host">👑</span>' : `<span class="badge ${p.ready ? 'ready' : 'wait'}">${p.ready ? '✓' : '…'}</span>`}
            ${isHost && p.id !== this.me ? `<button class="x" data-kick="${p.id}" title="Remove from lobby">✕</button>` : ''}
          </li>`).join('')}
        ${Array.from({ length: Math.min(slots, 3) }, () => '<li class="slot"><span class="lp-avatar empty">+</span><span class="muted">Waiting for a friend…</span></li>').join('')}
      </ul>
      <div class="lp-actions">
        <button class="btn small ghost" id="btn-edit">🎨 Character</button>
        ${isHost
          ? `<button class="btn primary ${canStart && allReady ? 'shine' : ''}" id="btn-start" ${canStart ? '' : 'disabled'}>▶ Start game</button>`
          : `<button class="btn ${me && me.ready ? 'ready-on' : 'primary'}" id="btn-ready">${me && me.ready ? '✓ Ready' : 'I\'m ready'}</button>`}
      </div>
      <p class="muted small lp-foot">${isHost
        ? (canStart ? (allReady ? 'Everyone is ready. Start whenever you like.' : `${readyCount}/${others.length} ready. You can start anyway.`) : 'Waiting for at least 2 players…')
        : 'The host starts the game when everyone is ready.'}</p>`;
    $('#btn-edit', this.el.lobby).onclick = () => this.onEditCharacter();
    $('#lp-code', this.el.lobby).onclick = () => $('#code-chip').click();
    const start = $('#btn-start', this.el.lobby);
    if (start) start.onclick = () => {
      if (!allReady) {
        this.confirm('Start without everyone ready?', `${others.length - readyCount} player(s) haven't pressed ready yet.`, () => this.emit('start', null, (res) => !res.ok && this.toast(esc(res.error), 'err')));
      } else this.emit('start', null, (res) => !res.ok && this.toast(esc(res.error), 'err'));
    };
    const ready = $('#btn-ready', this.el.lobby);
    if (ready) ready.onclick = () => { sfx.play('click'); this.emit('ready', !(me && me.ready)); };
    const set = $('#lp-settings', this.el.lobby);
    if (set) set.onclick = () => this.openSettings();
    this.el.lobby.querySelectorAll('[data-kick]').forEach((b) => {
      b.onclick = () => this.emit('kick', { id: b.dataset.kick }, (res) => !res.ok && this.toast(esc(res.error), 'err'));
    });
    if (prev && !prev.started) {
      const prevIds = new Set(prev.players.map((p) => p.id));
      room.players.filter((p) => !prevIds.has(p.id)).forEach((p) => { sfx.play('turn'); this.toast(`👋 ${esc(p.name)} joined`); });
    }
  }

  openSettings() {
    const room = this.room;
    let next = { ...DEFAULT_SETTINGS, ...(room.settings || {}) };
    this.openModal('settings', `
      <h2>⚙️ Lobby settings</h2>
      <div id="settings-form"></div>
      <div class="modal-btns"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="settings-save">Save</button></div>`);
    renderSettingsForm($('#settings-form', this.el.modalBox), next, (s) => { next = s; }, { minPlayers: Math.max(2, room.players.length), currency: this.board.currency });
    $('#settings-save', this.el.modalBox).onclick = () => this.emit('settings', next, (res) => {
      if (!res.ok) this.toast(esc(res.error), 'err');
      else { this.closeModal(); this.toast('⚙️ Settings saved'); }
    });
    this.bindClose();
  }

  /** Dim the action buttons while the dice and pieces are still moving. */
  setBusy(on) {
    this.busy = on;
    this.el.actions.classList.toggle('busy', on);
  }

  /** Big animated title across the screen (game start, winner). */
  banner(title, sub = '') {
    const b = $('#banner');
    if (!b) return;
    b.innerHTML = `<div class="banner-title">${[...title].map((ch, i) => `<span style="--i:${i}">${ch === ' ' ? '&nbsp;' : esc(ch)}</span>`).join('')}</div>${sub ? `<div class="banner-sub">${esc(sub)}</div>` : ''}`;
    b.classList.remove('hidden', 'out');
    void b.offsetWidth;
    b.classList.add('in');
    sfx.play('win');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => { b.classList.add('out'); setTimeout(() => b.classList.add('hidden'), 600); }, 2600);
  }

  setSpeaking(set) {
    this.speaking = set;
    if (this.game) this.renderPlayers();
  }

  // ---------------- game ----------------
  setGame(game, fresh, initial) {
    this.game = game;
    if (game.auction) this.auctionReceived = performance.now();
    // Log lines
    game.log.filter((l) => l.seq > this.lastLogSeq).forEach((l) => this.addFeed(esc(l.text)));
    if (game.log.length) this.lastLogSeq = Math.max(this.lastLogSeq, game.log[game.log.length - 1].seq);

    if (!initial) fresh.forEach((ev) => this.onEvent(ev));
    this.renderPlayers();
    this.renderActions();
    this.renderAuction();
    this.renderTrades();
    if (this.modalKind === 'manage') this.renderManage();
    if (this.modalKind === 'assets') this.renderAssets(this.assetsOf);
    if (game.phase === 'over' && game.winner) this.showWinner();
  }

  onEvent(ev) {
    const mine = ev.pid === this.me;
    switch (ev.t) {
      case 'card':
        sfx.play('card');
        this.showCard(ev);
        break;
      case 'turn':
        if (mine) { sfx.play('turn'); this.toast('🎲 Your turn!', 'good'); }
        break;
      case 'buy': sfx.play('coin'); break;
      case 'pay': if (ev.from === this.me || ev.to === this.me) sfx.play(ev.to === this.me ? 'coin' : 'pay'); break;
      case 'jail': sfx.play('jail'); if (mine) this.toast('⛓️ You went to Jail!', 'err'); break;
      case 'build': sfx.play('build'); break;
      case 'trade': if (ev.to === this.me) { sfx.play('turn'); this.toast(`🤝 ${esc(this.nameOf(ev.from))} sent you a trade offer`); } break;
      case 'win': sfx.play('win'); break;
      default: break;
    }
  }

  showCard(ev) {
    const chance = ev.deck === 'chance';
    const el = this.el.card;
    el.className = `card-pop ${chance ? 'chance' : 'chest'}`;
    el.innerHTML = `<div class="card-title">${chance ? '❓ CHANCE' : '💰 COMMUNITY CHEST'}</div>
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
      return `<div class="prow ${turn ? 'turn' : ''} ${p.bankrupt ? 'out' : ''} ${rp && !rp.connected ? 'off' : ''}" data-assets="${p.id}">
        <i class="dot big" style="background:${p.color}"></i>
        <div class="pinfo">
          <div class="pname">${esc(p.name)}${p.id === this.me ? ' <span class="muted">(you)</span>' : ''}
            ${this.speaking.has(p.id) ? '<span class="speak">🔊</span>' : rp && rp.voice ? '<span class="muted">🎙️</span>' : ''}
            ${rp && !rp.connected ? '<span class="muted" title="Disconnected">📴</span>' : ''}
          </div>
          <div class="pmeta">${p.bankrupt ? 'Bankrupt' : `🏠 ${props}${p.inJail ? ' · ⛓️ Jail' : ''}${p.goojf.length ? ` · 🃏${p.goojf.length}` : ''}`}</div>
        </div>
        <div class="cash">${p.bankrupt ? '—' : this.money(p.cash)}</div>
        ${turn ? '<span class="turn-tag">🎲</span>' : ''}
      </div>`;
    }).join('')}
    <div class="bank muted small">Bank: ${g.housesLeft} houses · ${g.hotelsLeft} hotels</div>
    ${this.room && this.room.hostId === this.me && g.phase !== 'over' ? '<button class="btn tiny ghost" id="btn-host-tools">Host tools</button>' : ''}`;
    this.el.players.querySelectorAll('[data-assets]').forEach((row) => {
      row.onclick = () => this.openAssets(row.dataset.assets);
    });
    const tools = $('#btn-host-tools', this.el.players);
    if (tools) tools.onclick = () => this.openHostTools();
  }

  myDebt() { return this.game.debts.find((d) => d.debtor === this.me); }

  renderActions() {
    const g = this.game;
    const bar = this.el.actions;
    bar.classList.remove('hidden');
    const meP = this.gp(this.me);
    if (!meP) { bar.innerHTML = '<div class="status">Spectating</div>'; return; }
    const myTurn = g.current === this.me;
    const cur = this.gp(g.current);
    const buttons = [];
    let status = '';

    if (g.phase === 'over') {
      status = `🏆 <b>${esc(this.nameOf(g.winner))}</b> wins!`;
      if (this.room && this.room.hostId === this.me) buttons.push(['restart', '🔁 Back to lobby', 'primary']);
    } else if (meP.bankrupt) {
      status = 'You are bankrupt — watching the rest of the game.';
    } else if (this.myDebt()) {
      const d = this.myDebt();
      status = `You owe <b>${this.money(d.amount)}</b> to ${d.creditor ? esc(this.nameOf(d.creditor)) : 'the bank'} (${esc(d.reason)}). Raise money by selling or mortgaging.`;
      buttons.push(['payDebt', `Pay ${this.money(d.amount)}`, 'primary', meP.cash < d.amount]);
      buttons.push(['manage', '🏠 Properties'], ['trade', '🤝 Trade'], ['bankrupt', '💀 Declare bankruptcy', 'danger']);
    } else if (g.debts.length) {
      status = `Waiting for ${g.debts.map((d) => esc(this.nameOf(d.debtor))).join(', ')} to pay their debt…`;
      buttons.push(['manage', '🏠 Properties'], ['trade', '🤝 Trade']);
    } else if (g.phase === 'auction') {
      status = 'Auction in progress';
      buttons.push(['manage', '🏠 Properties']);
    } else if (myTurn) {
      if (g.phase === 'roll') {
        if (meP.inJail) {
          status = `You're in Jail (attempt ${meP.jailTurns + 1}/3).`;
          buttons.push(['roll', '🎲 Roll for doubles', 'primary']);
          buttons.push(['payJail', `Pay ${this.money(this.board.jailFine)}`, '', meP.cash < this.board.jailFine]);
          if (meP.goojf.length) buttons.push(['useCard', '🃏 Use Get Out of Jail card']);
        } else {
          status = g.extraRoll ? 'Doubles! Roll again.' : 'Your turn — roll the dice.';
          buttons.push(['roll', '🎲 Roll dice', 'primary']);
        }
      } else if (g.phase === 'buy') {
        const s = this.space(g.pendingBuy);
        status = `<span class="chip-color" style="background:${this.groupColor(g.pendingBuy)}"></span><b>${esc(s.name)}</b> is for sale — ${this.money(s.price)}`;
        buttons.push(['buy', `Buy for ${this.money(s.price)}`, 'primary', meP.cash < s.price]);
        buttons.push(['auction', '🔨 Auction']);
      } else if (g.phase === 'end') {
        status = 'Done? End your turn.';
        buttons.push(['endTurn', '➡️ End turn', 'primary']);
      }
      buttons.push(['manage', '🏠 Properties'], ['trade', '🤝 Trade']);
    } else {
      status = `${this.dot(g.current)}Waiting for <b>${esc(cur ? cur.name : '')}</b>…`;
      buttons.push(['manage', '🏠 Properties'], ['trade', '🤝 Trade']);
    }

    bar.innerHTML = `
      <div class="status">${status}</div>
      <div class="me-cash">${this.dot(this.me)}${this.money(meP.cash)}</div>
      <div class="btns">${buttons.map(([a, label, cls = '', disabled]) => `<button class="btn ${cls}" data-a="${a}" ${disabled ? 'disabled' : ''}>${label}</button>`).join('')}</div>`;
    bar.querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => this.handle(b.dataset.a); });
  }

  handle(a) {
    sfx.play('click');
    switch (a) {
      case 'manage': return this.openManage();
      case 'trade': return this.openTrade();
      case 'restart': return this.emit('restart', null, (res) => !res.ok && this.toast(esc(res.error), 'err'));
      case 'bankrupt':
        return this.confirm('Declare bankruptcy?', 'You will be out of the game and your assets go to your creditor.', () => this.act('bankrupt'));
      default: return this.act(a);
    }
  }

  /** Keyboard shortcuts for the primary action. */
  hotkey(code) {
    if (!this.game || this.modalKind || this.busy) return false;
    const btn = (name) => this.el.actions.querySelector(`[data-a="${name}"]:not([disabled])`);
    const map = { KeyR: 'roll', KeyE: 'endTurn', KeyB: 'buy' };
    const b = map[code] && btn(map[code]);
    if (b) { b.click(); return true; }
    return false;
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
          ${p.goojf.length ? `<label class="field"><span>Jail cards (has ${p.goojf.length})</span><input type="number" min="0" max="${p.goojf.length}" value="0" data-cards="${key}"></label>` : ''}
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
      <p class="muted small">Receiving a mortgaged property costs 10% interest. Properties in a set with buildings can't be traded.</p>
      <div class="modal-btns"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="t-send">Send offer</button></div>`);
    const box = this.el.modalBox;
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
          const houses = p.houses === 5 ? '🏨' : '🏠'.repeat(p.houses);
          const canBuild = s.type === 'street' && full && !p.mortgaged && p.houses < 5;
          return `<div class="m-row ${p.mortgaged ? 'mort' : ''}">
            <div class="m-name">${esc(s.name)} <span class="houses">${houses}</span>${p.mortgaged ? ' <span class="tag">MORTGAGED</span>' : ''}</div>
            <div class="m-rent muted small">Rent: ${typeof this.rentNow(i) === 'number' ? this.money(this.rentNow(i)) : this.rentNow(i)}</div>
            <div class="m-btns">
              ${s.type === 'street' ? `<button class="btn tiny" data-m="build" data-i="${i}" ${canBuild ? '' : 'disabled'}>+${p.houses === 4 ? 'Hotel' : 'House'}</button>
              <button class="btn tiny ghost" data-m="sell" data-i="${i}" ${p.houses ? '' : 'disabled'}>Sell (+${this.money(info.houseCost / 2)})</button>` : ''}
              ${p.mortgaged
                ? `<button class="btn tiny" data-m="unmortgage" data-i="${i}">Unmortgage (−${this.money(Math.ceil(s.price * 0.55))})</button>`
                : `<button class="btn tiny ghost" data-m="mortgage" data-i="${i}" ${p.houses ? 'disabled' : ''}>Mortgage (+${this.money(s.price / 2)})</button>`}
            </div>
          </div>`;
        }).join('')}
      </div>`;
    }).join('') : '<p class="muted">You don\'t own any properties yet.</p>';
    this.el.modalBox.innerHTML = `
      <h2>🏠 Your properties <span class="muted small">Cash ${this.money(meP ? meP.cash : 0)}</span></h2>
      <div class="m-list">${body}</div>
      <p class="muted small">Build evenly across a full colour set. Mortgage = half the price; unmortgage costs +10%.</p>
      <div class="modal-btns"><button class="btn" data-close>Close</button></div>`;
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
      <h2>${this.dot(id)}${esc(p.name)} <span class="muted small">${this.money(p.cash)}${p.goojf.length ? ` · 🃏×${p.goojf.length}` : ''}</span></h2>
      <div class="assets">${owned.length ? owned.map((i) => `<div class="asset ${g.props[i].mortgaged ? 'mort' : ''}">
        <span class="chip-color" style="background:${this.groupColor(i)}"></span>${esc(this.label(i))}
        <span class="houses">${g.props[i].houses === 5 ? '🏨' : '🏠'.repeat(g.props[i].houses)}</span>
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
        <tr><td>With hotel</td><td>${C(s.rent[5])}</td></tr>
      </table><div class="pc-foot">Houses ${C(hc)} each · Hotel ${C(hc)} + 4 houses<br>Mortgage ${C(s.price / 2)}</div>`;
    } else if (s.type === 'station') {
      body = `<table>${[1, 2, 3, 4].map((n) => `<tr><td>${n} station${n > 1 ? 's' : ''} owned</td><td>${C(this.board.stationRent[n])}</td></tr>`).join('')}</table><div class="pc-foot">Mortgage ${C(s.price / 2)}</div>`;
    } else if (s.type === 'utility') {
      body = '<p>One utility owned: rent is 4× the dice roll.<br>Both owned: 10× the dice roll.</p><div class="pc-foot">Mortgage ' + C(s.price / 2) + '</div>';
    } else {
      const text = { go: `Collect ${C(200)} every time you pass.`, chance: 'Draw a Chance card.', chest: 'Draw a Community Chest card.', tax: `Pay ${C(s.amount)} to the bank.`, jail: `Just visiting — or pay ${C(this.board.jailFine)}, use a card or roll doubles to get out.`, parking: 'Nothing happens. Take a break.', gotojail: 'Go directly to Jail. Do not pass GO.' }[s.type];
      body = `<p>${text}</p>`;
    }
    let status = '';
    if (p) {
      if (p.owner) {
        status = `<div class="pc-owner">${this.dot(p.owner)}Owned by <b>${esc(this.nameOf(p.owner))}</b>${p.mortgaged ? ' · <span class="tag">MORTGAGED</span>' : ''}${p.houses ? ` · ${p.houses === 5 ? '🏨 Hotel' : `🏠×${p.houses}`}` : ''}</div>`;
      } else status = '<div class="pc-owner muted">Unowned</div>';
    }
    const here = g ? g.players.filter((x) => !x.bankrupt && x.pos === i) : [];
    return `<div class="pc-head" style="--c:${this.groupColor(i)}"><span>${s.price ? C(s.price) : ''}</span><b>${esc(s.name)}</b></div>
      <div class="pc-body">${body}${status}${here.length ? `<div class="pc-here">${here.map((x) => `${this.dot(x.id)}${esc(x.name)}${x.inJail ? ' (in jail)' : ''}`).join(' ')}</div>` : ''}</div>`;
  }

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
    tip.style.left = `${Math.min(window.innerWidth - w - 10, x + 18)}px`;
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
  confirm(title, text, yes) {
    this.openModal('confirm', `<h2>${title}</h2><p>${text}</p><div class="modal-btns"><button class="btn ghost" data-close>Cancel</button><button class="btn danger" id="c-yes">Confirm</button></div>`);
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
        <h4>Lobby</h4>
        <p>Click the 3D view to look around. <kbd>W A S D</kbd> move · <kbd>Shift</kbd> run · <kbd>Space</kbd> jump · <kbd>Esc</kbd> free the mouse.</p>
        <h4>At the table</h4>
        <p>Hold <kbd>right mouse</kbd> and drag to look around · <kbd>scroll</kbd> to zoom · <kbd>V</kbd> top-down board view · hover a space to see its card.</p>
        <p>Shortcuts: <kbd>R</kbd> roll · <kbd>B</kbd> buy · <kbd>E</kbd> end turn · <kbd>M</kbd> mute · <kbd>Enter</kbd> chat.</p>
        <h4>Voice</h4>
        <p>Click <b>Join voice</b> and allow your microphone. Voices are positional: people closer to you are louder, and you hear them from their direction.</p>
        <h4>Rules</h4>
        <p>Classic rules: ${this.money(1500)} start, ${this.money(200)} for passing GO, doubles roll again (three in a row = Jail), unbought property goes to auction, rent doubles on a full colour set, build evenly, mortgage for half, unmortgage +10%. Free Parking does nothing. Last player standing wins.</p>
      </div>
      <div class="modal-btns"><button class="btn primary" data-close>Got it</button></div>`);
  }
}
