import R from '/shared/okeyRules.js';
import * as sfx from './sfx.js';
import { TILE_COLORS, TILE_MARKS, CUP_MARK } from './okeyTable.js';
import { isMobile, haptic } from './device.js';
import { openFull } from './mobileHud.js';
import { isImmersive, fade } from './ui.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = document) => root.querySelector(sel);
const ROW = 15;
const TURN_MS = 20000;
const RACK_KEY = 'makpub.okeyRack';
const MODE_LABEL = { classic: 'Classic · 20 points', maka: 'Okey 101 · for Maka' };

/** A tile as HTML. */
export function tileHtml(id, { cls = '', drag = false, okey = null } = {}) {
  if (id === null || id === undefined) return `<div class="ok-tile back ${cls}"></div>`;
  const t = R.tile(id);
  const wild = okey && R.isWild(id, okey);
  const svg = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${path}"/></svg>`;
  const body = t.fake ? `<span class="cup">${svg(CUP_MARK)}</span>` : `<b style="color:${TILE_COLORS[t.c]}">${t.n}</b><i style="color:${TILE_COLORS[t.c]}">${svg(TILE_MARKS[t.c])}</i>`;
  return `<div class="ok-tile ${wild ? 'wild' : ''} ${cls}" data-tile="${id}" ${drag ? 'data-drag="1"' : ''} title="${t.fake ? 'Fake okey (counts as the okey)' : `${R.COLORS[t.c]} ${t.n}${wild ? ' — OKEY (wild)' : ''}`}">${body}</div>`;
}

/**
 * The Okey panel (players, scores, setting up a game) and the rack bar (your tiles, drag and drop).
 * Only your own rack ever reaches this browser.
 */
export class OkeyHud {
  constructor({ me, emit, toast, onRack, onStand, onSetup, onConfirm, onRules, onScores }) {
    this.onRules = onRules || (() => {});
    this.onScores = onScores || (() => {});
    this.me = me;
    this.emit = emit;
    this.toast = toast;
    this.onRack = onRack || (() => {});
    this.onStand = onStand || (() => {});
    this.onSetup = onSetup || (() => {});     // phones: open the panel with the game settings
    this.onConfirm = onConfirm || ((_t, _h, yes) => yes());
    this.sel = null;     // phones: the tile picked with a tap
    this.history = [];   // finished rounds, for the score sheet
    this.state = null;
    this.active = false;
    this.rows = null;
    this.roundKey = null;
    this.bad = new Set();
    this.lastLogSeq = 0;
    this.received = performance.now();
    this.setup = { mode: 'classic', bet: 50 };
    this.el = { panel: $('#okey-panel'), bar: $('#okey-bar'), tools: $('#okey-tools') };
    this.drag = null;
    window.addEventListener('pointermove', (e) => this.onMove(e));
    window.addEventListener('pointerup', (e) => this.onUp(e));
    window.addEventListener('pointercancel', () => this.cancelDrag());
    this.el.bar.addEventListener('click', (e) => this.onTapPlace(e));
    setInterval(() => this.tick(), 200);
  }

  mySeat() { return this.state ? this.state.seats.findIndex((s) => s && s.id === this.me) : -1; }
  round() { return this.state && this.state.round; }
  myTurn() { const r = this.round(); return Boolean(r && this.state.phase === 'playing' && r.turn === this.mySeat()); }

  setActive(on) {
    this.active = on;
    this.el.panel.classList.toggle('hidden', !on);
    this.el.bar.classList.toggle('hidden', !on);
    if (!on) fade(this.el.tools, false);
    if (on) this.render();
  }

  /** Immersive HUD (3D rack): move one of your tiles to [row, col] (swaps with what's there). */
  moveTile(id, [row, col]) {
    const from = this.find(id);
    if (!from || !this.rows) return;
    if (from[0] === row && from[1] === col) return;
    const other = this.rows[row][col];
    this.rows[row][col] = id;
    this.rows[from[0]][from[1]] = other;
    sfx.play('clack');
    this.saveRack();
    this.render();
  }

  /** What the 3D table asks for: draw / move / discard / finish. */
  action3d(a) {
    if (a.type === 'move') this.moveTile(a.id, a.slot);
    else if (a.type === 'draw') {
      if (!this.myTurn() || this.round().step !== 'draw') { this.toast(this.myTurn() ? 'You already took a tile: throw one away.' : "It's not your turn.", 'err'); return; }
      this.drawFrom(a.from, a.slot || null);
    } else if (a.type === 'discard') this.discard(a.id);
    else if (a.type === 'finish') this.finish(a.id);
  }

  /** 0..1 of your turn left, or null when it isn't your turn. */
  timerFrac() {
    const r = this.round();
    if (!this.active || !r || !this.myTurn()) return null;
    return Math.max(0, r.remaining - (performance.now() - this.received)) / TURN_MS;
  }

  setState(state, fresh, addFeed) {
    const wasMyTurn = this.myTurn();
    this.state = state;
    this.received = performance.now();
    if (addFeed) {
      state.log.filter((l) => l.seq > this.lastLogSeq).forEach((l) => addFeed(`🀄 ${esc(l.text)}`));
      if (state.log.length) this.lastLogSeq = Math.max(this.lastLogSeq, state.log[state.log.length - 1].seq);
    }
    this.syncRack();
    this.remember();
    if (this.active && this.myTurn() && !wasMyTurn) { sfx.play('turn'); haptic('turn'); }
    if (this.active) this.render();
  }

  // ---------------- the rack ----------------
  /** Keep the local layout in step with the tiles the server says are on my rack. */
  syncRack() {
    const r = this.round();
    const rack = r && r.rack;
    if (!rack) { this.rows = null; this.onRack(null); return; }
    const key = `${r.no}:${r.indicator}`;
    if (key !== this.roundKey) {
      this.roundKey = key;
      this.bad.clear();
      let saved = null;
      try { const s = JSON.parse(localStorage.getItem(RACK_KEY)); if (s && s.key === key) saved = s.rows; } catch { /* none */ }
      if (saved) this.rows = saved;
      else {
        // Fresh deal: sorted by colour and number, over both rows.
        const sorted = [...rack].sort((a, b) => sortKey(a) - sortKey(b));
        const half = Math.ceil(sorted.length / 2);
        this.rows = [0, 1].map((r) => Array.from({ length: ROW }, (_, i) => (i < half ? sorted[r * half + i] ?? null : null)));
      }
    }
    const have = new Set(rack);
    this.rows = this.rows.map((row) => row.map((id) => (id !== null && have.has(id) ? id : null)));
    const placed = new Set(this.rows.flat().filter((x) => x !== null));
    rack.filter((id) => !placed.has(id)).forEach((id) => {
      // New tile: where you dropped it, otherwise the first gap from the right of the bottom row.
      let spot = this.wantSlot && this.rows[this.wantSlot[0]][this.wantSlot[1]] === null ? this.wantSlot : null;
      if (!spot) {
        for (const row of [1, 0]) {
          for (let i = ROW - 1; i >= 0 && !spot; i--) if (this.rows[row][i] === null) spot = [row, i];
          if (spot) break;
        }
      }
      if (spot) this.rows[spot[0]][spot[1]] = id;
      this.lastNew = id;
    });
    this.wantSlot = null;
    this.saveRack();
  }

  saveRack() {
    if (this.rows) localStorage.setItem(RACK_KEY, JSON.stringify({ key: this.roundKey, rows: this.rows }));
    this.onRack(this.rows);
  }

  arrange(kind) {
    const r = this.round();
    if (!r || !r.rack) return;
    const res = kind === 'pairs' ? R.arrangePairs(r.rack, r.okey) : R.arrangeRuns(r.rack, r.okey);
    res.rest.sort((a, b) => sortKey(a) - sortKey(b));
    this.rows = R.layoutRack(res);
    this.bad.clear();
    sfx.play('clack', { count: 6 });
    this.saveRack();
    this.render();
  }

  /** Groups on the rack, as laid out (gaps split groups), without `except`. */
  groups(except) {
    return this.rows.flatMap((row) => R.groupsOfRow(row.map((id) => (id === except ? null : id))));
  }

  // ---------------- actions ----------------
  act(type, data = {}, onFail) {
    this.emit('okey', { type, data }, (res) => {
      if (!res.ok) {
        this.toast(`⚠️ ${esc(res.error)}`, 'err');
        if (onFail) onFail(res);
      }
    });
  }

  drawFrom(from, slot) {
    if (!this.myTurn() || this.round().step !== 'draw') return;
    this.wantSlot = slot || null;
    sfx.play('clack');
    this.act('draw', { from });
  }

  discard(id) {
    if (!this.myTurn() || this.round().step !== 'discard') { this.toast(this.myTurn() ? 'Take a tile first.' : "It's not your turn.", 'err'); return; }
    this.act('discard', { tile: id });
  }

  finish(id) {
    if (!this.myTurn() || this.round().step !== 'discard') { this.toast(this.myTurn() ? 'Take a tile first.' : "It's not your turn.", 'err'); return; }
    const groups = this.groups(id);
    this.act('finish', { tile: id, groups }, (res) => {
      if (res.bad) {
        this.bad = new Set(res.bad.flatMap((i) => groups[i] || []));
        this.render();
        setTimeout(() => { this.bad.clear(); this.render(); }, 4500);
      }
    });
  }

  /** Phones ask before finishing, and show the groups you'd win with. A wrong hand goes straight to the server's check. */
  tryFinish(id) {
    const r = this.round();
    if (!this.myTurn() || r.step !== 'discard') { this.finish(id); return; }
    const groups = this.groups(id);
    const res = R.checkHand(groups, r.okey);
    if (!res.ok) { this.finish(id); return; }
    this.onConfirm('🏁 Finish the round?', `<div class="ok-win">${groups.map((g) => `<div>${g.map((t) => tileHtml(t, { okey: r.okey })).join('')}</div>`).join('')}</div>`, () => this.finish(id));
  }

  /** Move a tile to a slot; tiles in the way slide aside toward the nearest gap. Returns new rows. */
  placed(id, row, col) {
    const rows = this.rows.map((x) => x.slice());
    const from = this.find(id);
    if (from) rows[from[0]][from[1]] = null;
    const line = rows[row];
    if (line[col] !== null) {
      let gap = -1;
      for (let d = 1; d < ROW && gap < 0; d++) {
        // Prefer the side the tile came from, so a tile dragged past its neighbours swaps with them one by one.
        const sides = from && from[0] === row && from[1] < col ? [col - d, col + d] : [col + d, col - d];
        gap = sides.find((i) => i >= 0 && i < ROW && line[i] === null) ?? -1;
      }
      if (gap < 0) { if (!from) return null; rows[from[0]][from[1]] = line[col]; line[col] = null; }
      else if (gap > col) { for (let i = gap; i > col; i--) line[i] = line[i - 1]; }
      else for (let i = gap; i < col; i++) line[i] = line[i + 1];
    }
    line[col] = id;
    return rows;
  }

  /** While dragging on a phone: the other tiles already slide to where they would end up. */
  preview(row, col) {
    const key = row === null ? '' : `${row}:${col}`;
    if (this.previewKey === key) return;
    this.previewKey = key;
    const rows = row === null ? this.rows : this.placed(this.drag.id, row, col);
    if (!rows) return;
    const slots = [...this.el.bar.querySelectorAll('.ok-slot')];
    const at = (r, c) => slots[r * ROW + c].getBoundingClientRect();
    rows.forEach((line, r) => line.forEach((id, c) => {
      if (id === null || id === this.drag.id) return;
      const el = this.el.bar.querySelector(`.ok-rack [data-tile="${id}"]`);
      const from = this.find(id);
      if (!el || !from) return;
      const a = at(from[0], from[1]), b = at(r, c);
      el.style.transform = from[0] === r && from[1] === c ? '' : `translate(${b.left - a.left}px, ${b.top - a.top}px)`;
    }));
  }

  cancelDrag() {
    const d = this.drag;
    if (!d) return;
    if (d.src === 'rack' && d.moved) this.preview(null);
    this.previewKey = '';
    this.drag = null;
    document.documentElement.classList.remove('ok-dragging');
    if (this.later) { this.later = false; this.render(); }
    if (d.ghost) d.ghost.remove();
    d.el.classList.remove('dragging');
  }

  /** Phones: tap a tile, then tap where it goes (a slot, another tile's place, discard, finish). */
  pickTile(id) {
    if (this.sel === null) this.sel = id;
    else if (this.sel === id) this.sel = null;
    else { const at = this.find(id); this.moveSel(at[0], at[1]); return; }
    haptic('tap');
    this.render();
  }
  moveSel(row, col) {
    const rows = this.sel !== null && this.placed(this.sel, row, col);
    this.sel = null;
    if (rows) { this.rows = rows; sfx.play('clack'); this.saveRack(); }
    this.render();
  }
  onTapPlace(e) {
    if (!isMobile() || this.sel === null || e.target.closest('[data-src="rack"]')) return;
    const t = e.target.closest('[data-drop]');
    if (!t) return;
    const id = this.sel;
    if (t.dataset.drop === 'slot') this.moveSel(Number(t.dataset.row), Number(t.dataset.col));
    else { this.sel = null; this.render(); if (t.dataset.drop === 'discard') this.discard(id); else this.tryFinish(id); }
  }

  /** Tapped the 3D table: 'pile', 'left' or 'discard'. */
  tableTap(what) {
    if (what === 'pile' || what === 'left') { if (this.myTurn() && this.round().step === 'draw') { this.drawFrom(what); return true; } return false; }
    if (what === 'discard' && this.sel !== null) { const id = this.sel; this.sel = null; this.discard(id); return true; }
    return false;
  }

  /** Finished rounds for the score sheet. */
  remember() {
    const s = this.state;
    const r = s.round;
    if (!r || !r.result || s.phase === 'playing' || !s.game) return;
    const key = `${r.no}:${r.indicator}`;
    if (this.history.some((h) => h.key === key)) return;
    if (r.no === 1) this.history = [];
    this.history.push({ key, no: r.no, name: r.result.name || null, kind: r.result.kind, okey: r.result.okeyFinish, deltas: r.result.deltas || {}, names: Object.fromEntries(s.seats.filter(Boolean).map((x) => [x.id, x.name])) });
  }

  openScores() {
    const s = this.state;
    const g = s.game;
    const unit = g && g.mode === 'maka' ? ' Maka' : '';
    const now = `<div class="fs-list">${s.seats.filter(Boolean).map((x) => `<div class="ov-row ${x.id === this.me ? 'me' : ''}"><span>${esc(x.name)}</span><b>${x.score !== null && g && g.mode === 'classic' ? `${x.score} points` : ''}</b></div>`).join('')}</div>${g && g.mode === 'maka' ? `<p class="muted">Every round is played for ${g.bet} Maka each.</p>` : '<p class="muted">Everyone starts on 20 points. The first at 0 or below ends the game; the highest score wins.</p>'}`;
    const rounds = this.history.length ? `<div class="fs-list">${this.history.slice().reverse().map((h) => `<div class="fs-round"><b>Round ${h.no}: ${h.name ? `${esc(h.name)} ${h.kind === 'pairs' ? 'with pairs' : ''}${h.okey ? ' with the okey' : ''}` : 'nobody (the pile ran out)'}</b><span>${Object.entries(h.deltas).map(([id, d]) => `${esc(h.names[id] || 'Player')} <b class="${d > 0 ? 'good' : 'bad'}">${d > 0 ? '+' : ''}${d}${unit}</b>`).join(' · ')}</span></div>`).join('')}</div>` : '<p class="muted">No round finished yet.</p>';
    openFull('🀄 Scores', [{ label: 'Now', html: now }, { label: 'Rounds', html: rounds }]);
  }

  openRules() {
    const t = (list) => `<div class="fs-tiles">${list.map((x) => tileHtml(x)).join('')}</div>`;
    openFull('🀄 Okey rules', [
      { label: 'A turn', html: '<ol><li><b>Draw:</b> tap the pile, or the tile your left neighbour just threw away.</li><li><b>Sort:</b> drag tiles (others slide aside), or tap a tile and then its new place. A gap ends a group.</li><li><b>Discard:</b> swipe a tile up, or tap it and then the discard spot.</li></ol><p>Turns go to the right. You have 20 seconds.</p>' },
      { label: 'Groups', html: `<p><b>Run:</b> the same colour in a row, at least 3. 12-13-1 works, 13-1-2 doesn't.</p>${t([2, 3, 4, 5])}<p><b>Set:</b> the same number in 3 or 4 different colours.</p>${t([6, 19, 32])}<p><b>The okey</b> is one above the face-up indicator, in the same colour. It stands for any tile. The ★ tiles count as the okey's own number.</p>` },
      { label: 'Finishing', html: '<p>With 15 tiles, make 14 of them fit into runs and sets, or into <b>seven pairs</b>. Drag the last one to the 🏁 in the middle.</p><p>Finishing by throwing away the okey itself, or with pairs, counts double; both together count four times.</p><p>Holding the indicator’s twin? Show it on your first turn.</p>' },
      { label: 'Scoring', html: '<p><b>Classic:</b> everyone has 20 points. A finish costs the others 2 (okey or pairs 4, both 8). The first at 0 ends the game.</p><p><b>Okey 101:</b> every round is played for Maka. The winner takes the bets; special finishes pay ×2 or ×4; showing the indicator earns 25% of the bet from each player.</p>' },
    ]);
  }

  // ---------------- drag and drop ----------------
  onDown(e, el) {
    if (e.button !== 0) return;
    const src = el.dataset.src;
    const id = el.dataset.tile !== undefined ? Number(el.dataset.tile) : null;
    const box = el.getBoundingClientRect();
    this.drag = { src, id, el, x0: e.clientX, y0: e.clientY, moved: false, ghost: null, w: box.width, h: box.height, trail: [] };
    e.preventDefault();
  }

  onMove(e) {
    const d = this.drag;
    if (!d) return;
    const M = isMobile();
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < (M ? 9 : 5)) return;
    d.trail.push({ t: performance.now(), y: e.clientY });
    if (d.trail.length > 12) d.trail.shift();
    if (!d.moved) {
      d.moved = true;
      d.ghost = d.el.cloneNode(true);
      d.ghost.classList.add('ghost');
      if (M) { d.ghost.classList.add('lifted'); d.ghost.style.width = `${d.w}px`; d.ghost.style.height = `${d.h}px`; this.sel = null; document.documentElement.classList.add('ok-dragging'); }
      document.body.appendChild(d.ghost);
      d.el.classList.add('dragging');
    }
    d.ghost.style.left = `${e.clientX - (M ? d.w / 2 : 18)}px`;
    d.ghost.style.top = `${e.clientY - (M ? d.h * 0.9 : 25)}px`; // a finger would hide it: lift it above
    this.el.bar.querySelectorAll('.drop-hot').forEach((x) => x.classList.remove('drop-hot'));
    const t = this.dropTarget(e);
    if (t) t.classList.add('drop-hot');
    if (M && d.src === 'rack') { const s = t && t.dataset.drop === 'slot'; this.preview(s ? Number(t.dataset.row) : null, s ? Number(t.dataset.col) : null); }
  }

  dropTarget(e) {
    const under = document.elementFromPoint(e.clientX, e.clientY);
    return under && under.closest('[data-drop]');
  }

  onUp(e) {
    const d = this.drag;
    if (!d) return;
    if (this.later) { this.later = false; setTimeout(() => this.render(), 0); }
    const M = isMobile();
    document.documentElement.classList.remove('ok-dragging');
    if (M && d.src === 'rack' && d.moved) this.preview(null);
    this.previewKey = '';
    this.drag = null;
    if (d.ghost) d.ghost.remove();
    d.el.classList.remove('dragging');
    this.el.bar.querySelectorAll('.drop-hot').forEach((x) => x.classList.remove('drop-hot'));
    if (!d.moved) {
      // A click: on the pile draws, on the left discard takes it.
      if (d.src === 'pile') this.drawFrom('pile');
      if (d.src === 'left') this.drawFrom('left');
      if (d.src === 'rack' && M) this.pickTile(d.id);
      return;
    }
    let t = this.dropTarget(e);
    if (M && d.src === 'rack' && !(t && t.dataset.drop !== 'slot')) {
      // Swiped up toward the table: that's a discard.
      const now = performance.now();
      const a = d.trail.find((p) => now - p.t < 110);
      const flung = a && a.y - e.clientY > 24 && (a.y - e.clientY) / Math.max(16, now - a.t) > 0.45 && e.clientY < d.y0 - 24;
      const above = e.clientY < this.el.bar.querySelector('.ok-rack').getBoundingClientRect().top - 12;
      if (flung || above) { this.discard(d.id); return; }
    }
    if (!t) return;
    const drop = t.dataset.drop;
    if (d.src === 'rack') {
      if (drop === 'slot') {
        const [row, col] = [Number(t.dataset.row), Number(t.dataset.col)];
        const from = this.find(d.id);
        if (!from) return;
        if (M) { const rows = this.placed(d.id, row, col); if (rows) { this.rows = rows; sfx.play('clack'); this.saveRack(); } this.render(); return; }
        const other = this.rows[row][col];
        this.rows[row][col] = d.id;
        this.rows[from[0]][from[1]] = other; // swap (or move into the gap)
        sfx.play('clack');
        this.saveRack();
        this.render();
      } else if (drop === 'discard') this.discard(d.id);
      else if (drop === 'finish') { if (M) this.tryFinish(d.id); else this.finish(d.id); }
    } else if (drop === 'slot' && (d.src === 'pile' || d.src === 'left')) {
      this.drawFrom(d.src, [Number(t.dataset.row), Number(t.dataset.col)]);
    }
  }

  find(id) {
    for (let r = 0; r < 2; r++) { const i = this.rows[r].indexOf(id); if (i >= 0) return [r, i]; }
    return null;
  }

  // ---------------- view ----------------
  tick() {
    if (!this.active || !this.state) return;
    const r = this.round();
    const bar = $('.ok-timer .bar', this.el.bar);
    if (bar && r) bar.style.width = `${(Math.max(0, r.remaining - (performance.now() - this.received)) / TURN_MS) * 100}%`;
    const next = $('.ok-next', this.el.panel);
    if (next && r) next.textContent = `Next round in ${Math.ceil(Math.max(0, r.nextIn - (performance.now() - this.received)) / 1000)} s`;
  }

  render() {
    const s = this.state;
    if (!s || !this.active) return;
    if (this.drag && this.drag.moved && isMobile()) { this.later = true; return; } // don't pull the tile from under the finger
    const r = s.round;
    const me = this.mySeat();
    const g = s.game;
    const playing = s.phase === 'playing';
    const nameOf = (k) => (s.seats[k] ? s.seats[k].name : '');
    // ---- side panel ----
    const seated = s.seats.filter(Boolean).length;
    const around = r && playing ? r.active : s.seats.map((x, k) => (x ? k : -1)).filter((k) => k >= 0);
    const myLeft = me >= 0 ? prevIn(around, me) : -1;
    const canSetUp = s.phase === 'idle' || s.phase === 'over';
    this.el.panel.innerHTML = `
      <div class="pp-head"><h3>🀄 Okey</h3><span class="muted small">${g ? MODE_LABEL[g.mode] + (g.mode === 'maka' ? ` · ${g.bet} Maka` : '') : 'Turkish tile rummy'}</span></div>
      ${s.seats.map((x, k) => {
        if (!x) return `<div class="prow empty"><div class="pinfo"><div class="pname muted">Empty seat</div></div></div>`;
        const turn = r && playing && r.turn === k;
        return `<div class="prow ${turn ? 'turn' : ''} ${x.connected ? '' : 'off'}">
          <div class="pinfo"><div class="pname">${esc(x.name)}${x.id === this.me ? ' <span class="muted">(you)</span>' : ''}</div>
          <div class="pmeta">${x.playing ? `${x.tiles} tiles` : r && playing ? 'Sitting out' : ''}${k === myLeft && k !== me ? ' · on your left' : ''}</div></div>
          <div class="cash">${x.score !== null && g && g.mode === 'classic' ? `${x.score}` : ''}</div>
        </div>`;
      }).join('')}
      ${r && r.pot ? `<div class="muted small">Pot: <b>${r.pot} Maka</b></div>` : ''}
      ${s.phase === 'between' ? '<div class="ok-next muted small"></div>' : ''}
      ${s.phase === 'over' && s.winner ? `<div class="ok-result">🏆 <b>${esc((s.seats.find((x) => x && x.id === s.winner) || { name: 'The winner' }).name)}</b> wins the game!</div>` : ''}
      ${canSetUp ? `<div class="ok-setup">
          <label class="field"><span>Game</span><select id="ok-mode">${Object.entries(MODE_LABEL).map(([k, v]) => `<option value="${k}" ${this.setup.mode === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          <label class="field ${this.setup.mode === 'maka' ? '' : 'hidden'}"><span>Bet per round</span><select id="ok-bet">${s.bets.map((b) => `<option value="${b}" ${this.setup.bet === b ? 'selected' : ''}>${b} Maka</option>`).join('')}</select></label>
          <p class="muted small">${this.setup.mode === 'maka' ? `Everyone needs ${this.setup.bet * 4} Maka (4× the bet). Winner takes the pot; okey or pairs finishes pay double, both together ×4.` : 'Everyone starts on 20. A win costs the others 2 (okey or pairs finish 4, both 8). First to 0 ends it.'}</p>
          <button class="btn primary small" id="ok-start" ${seated < 2 ? 'disabled' : ''}>▶ Start ${seated < 2 ? '(need 2)' : `(${seated} players)`}</button>
        </div>` : ''}
      <button class="btn tiny ghost" id="ok-stand">🚶 Stand up</button>`;
    const mode = $('#ok-mode', this.el.panel);
    if (mode) mode.onchange = () => { this.setup.mode = mode.value; this.render(); };
    const bet = $('#ok-bet', this.el.panel);
    if (bet) bet.onchange = () => { this.setup.bet = Number(bet.value); this.render(); };
    const start = $('#ok-start', this.el.panel);
    if (start) start.onclick = () => this.act('start', this.setup);
    $('#ok-stand', this.el.panel).onclick = () => this.onStand();
    // Immersive HUD: the panel only comes up as a small card when there's a game to set up.
    this.el.panel.classList.toggle('setup-mode', canSetUp);
    this.renderTools(s);

    // ---- rack bar ----
    const bar = this.el.bar;
    if (!r || !r.rack) {
      const res = r && r.result;
      bar.innerHTML = `<div class="status">${res ? this.resultText(res, s) : s.phase === 'playing' ? 'Watching this round. You play from the next one.' : 'Waiting for a game to start…'}</div>${isMobile() ? `<div class="ok-btns">${canSetUp ? '<button class="btn primary" data-ok="setup">▶ Set up a game</button>' : ''}<button class="btn" data-ok="rules">Rules</button><button class="btn" data-ok="scores">Scores</button></div>` : ''}`;
      this.bindButtons();
      return;
    }
    const myTurn = this.myTurn();
    const leftSeat = r.active.length ? prevIn(r.active, me) : -1;
    const leftTop = leftSeat >= 0 ? r.discards[leftSeat][r.discards[leftSeat].length - 1] : undefined;
    const myTop = r.discards[me] && r.discards[me][r.discards[me].length - 1];
    let status;
    if (!playing) status = r.result ? this.resultText(r.result, s) : '';
    else if (myTurn) status = r.step === 'draw' ? '<b>Your turn:</b> take a tile from the pile or from your left' : '<b>Discard</b> a tile to your right, or drag your last tile to the middle to finish';
    else status = `Waiting for <b>${esc(nameOf(r.turn))}</b>…`;
    const okeyId = r.okey.c * 13 + r.okey.n - 1;
    const slot = (row, col) => {
      const id = this.rows[row][col];
      return `<div class="ok-slot" data-drop="slot" data-row="${row}" data-col="${col}">${id !== null ? tileHtml(id, { cls: `${this.bad.has(id) ? 'bad' : ''} ${id === this.lastNew ? 'new' : ''}`, okey: r.okey }).replace('data-tile', 'data-src="rack" data-tile') : ''}</div>`;
    };
    if (this.sel !== null && !this.find(this.sel)) this.sel = null;
    if (isMobile()) { this.renderMobile({ r, playing, myTurn, status, leftTop, myTop, okeyId, slot }); return; }
    bar.innerHTML = `
      <div class="ok-top">
        <div class="status">${status}</div>
        <div class="ok-info">
          <span title="The okey (wild) this round">Okey ${tileHtml(okeyId, { cls: 'mini wild' })}</span>
          <span title="Indicator">Indicator ${tileHtml(r.indicator, { cls: 'mini' })}</span>
          <span>🀫 ${r.pile} left</span>
        </div>
      </div>
      ${playing ? `<div class="ok-timer ${myTurn ? 'mine' : ''}"><div class="bar"></div></div>` : ''}
      <div class="ok-main">
        <div class="ok-side">
          <div class="ok-label">From your left</div>
          <div class="ok-zone left ${myTurn && r.step === 'draw' && leftTop !== undefined ? 'can' : ''}">${leftTop !== undefined ? tileHtml(leftTop, { okey: r.okey }).replace('data-tile', 'data-src="left" data-tile') : '<span class="muted small">—</span>'}</div>
          <div class="ok-label">Pile</div>
          <div class="ok-zone pile ${myTurn && r.step === 'draw' ? 'can' : ''}"><div class="ok-tile back" data-src="pile">${r.pile}</div></div>
        </div>
        <div class="ok-rack">
          <div class="ok-row">${Array.from({ length: ROW }, (_, i) => slot(0, i)).join('')}</div>
          <div class="ok-row">${Array.from({ length: ROW }, (_, i) => slot(1, i)).join('')}</div>
        </div>
        <div class="ok-side">
          <div class="ok-label">Discard →</div>
          <div class="ok-zone discard ${myTurn && r.step === 'discard' ? 'can' : ''}" data-drop="discard">${myTop !== undefined ? tileHtml(myTop, { okey: r.okey }) : '<span class="muted small">drop here</span>'}</div>
          <div class="ok-label">Finish</div>
          <div class="ok-zone finish ${myTurn && r.step === 'discard' ? 'can' : ''}" data-drop="finish" title="Drag your 15th tile here to finish">🏁</div>
        </div>
      </div>
      <div class="ok-btns">
        <button class="btn small" data-ok="runs">🔢 Arrange runs</button>
        <button class="btn small" data-ok="pairs">👯 Arrange pairs</button>
        ${r.canShow ? '<button class="btn small primary" data-ok="show">👁 Show the indicator</button>' : ''}
      </div>`;
    bar.querySelectorAll('[data-src]').forEach((el) => el.addEventListener('pointerdown', (e) => this.onDown(e, el)));
    this.bindButtons();
    this.tick();
  }

  bindButtons() {
    this.el.bar.querySelectorAll('[data-ok]').forEach((b) => {
      b.onclick = () => {
        if (b.dataset.ok === 'rules') this.openRules();
        if (b.dataset.ok === 'scores') this.openScores();
        if (b.dataset.ok === 'setup') this.onSetup();
        if (b.dataset.ok === 'runs') this.arrange('runs');
        if (b.dataset.ok === 'pairs') this.arrange('pairs');
        if (b.dataset.ok === 'show') this.act('show');
      };
    });
  }

  /** Phones, held sideways: the rack fills the bottom of the screen; the draw, discard and finish spots float above it. */
  renderMobile({ r, playing, myTurn, status, leftTop, myTop, okeyId, slot }) {
    const bar = this.el.bar;
    const draw = myTurn && r.step === 'draw';
    const throwing = myTurn && r.step === 'discard';
    const short = myTurn ? (r.step === 'draw' ? '<b>Take a tile</b>' : this.sel !== null ? '<b>Tap where it goes</b>' : '<b>Swipe a tile up to discard</b>') : status;
    bar.innerHTML = `
      <div class="ok-zones">
        <div class="ok-zone left ${draw && leftTop !== undefined ? 'can' : ''}" data-label="Left">${leftTop !== undefined ? tileHtml(leftTop, { okey: r.okey }).replace('data-tile', 'data-src="left" data-tile') : ''}</div>
        <div class="ok-zone pile ${draw ? 'can' : ''}" data-label="Pile"><div class="ok-tile back" data-src="pile">${r.pile}</div></div>
        <div class="ok-mid"><div class="status">${short}</div><div class="ok-info"><span>Okey ${tileHtml(okeyId, { cls: 'mini wild' })}</span><span>Shown ${tileHtml(r.indicator, { cls: 'mini' })}</span>${r.canShow ? '<button class="btn small primary" data-ok="show">👁 Show it</button>' : ''}</div></div>
        <div class="ok-zone finish ${throwing ? 'can' : ''}" data-drop="finish" data-label="Finish">🏁</div>
        <div class="ok-zone discard ${throwing ? 'can' : ''}" data-drop="discard" data-label="Discard">${myTop !== undefined ? tileHtml(myTop, { okey: r.okey }) : ''}</div>
      </div>
      ${playing ? `<div class="ok-timer ${myTurn ? 'mine' : ''}"><div class="bar"></div></div>` : ''}
      <div class="ok-main">
        <div class="ok-rack">
          <div class="ok-row">${Array.from({ length: ROW }, (_, i) => slot(0, i)).join('')}</div>
          <div class="ok-row">${Array.from({ length: ROW }, (_, i) => slot(1, i)).join('')}</div>
        </div>
        <div class="ok-icons">
          <button class="btn" data-ok="runs" aria-label="Arrange runs">🔢</button><button class="btn" data-ok="pairs" aria-label="Arrange pairs">👯</button>
          <button class="btn" data-ok="rules" aria-label="Rules">📖</button><button class="btn" data-ok="scores" aria-label="Scores">🏆</button>
        </div>
      </div>`;
    if (this.sel !== null) { const el = bar.querySelector(`.ok-rack [data-tile="${this.sel}"]`); if (el) el.classList.add('picked'); }
    bar.querySelectorAll('[data-src]').forEach((el) => el.addEventListener('pointerdown', (e) => this.onDown(e, el)));
    this.bindButtons();
    this.tick();
  }

  /** Immersive HUD: a small icon row at the edge of the rack, plus what to do right now. */
  renderTools(s) {
    const el = this.el.tools;
    if (!isImmersive() || !this.active) { fade(el, false); return; }
    const r = s.round;
    const playing = s.phase === 'playing';
    const mine = r && r.rack;
    let status = '';
    if (!r) status = s.phase === 'idle' || s.phase === 'over' ? '' : 'Waiting…';
    else if (!mine) status = r.result ? this.resultText(r.result, s) : playing ? 'Watching this round. You play from the next one.' : '';
    else if (!playing) status = r.result ? this.resultText(r.result, s) : '';
    else if (this.myTurn()) status = r.step === 'draw' ? "<b>Your turn:</b> click the pile, or your left neighbour's tile" : '<b>Throw a tile:</b> drag it to your discard spot (right) · into the middle to finish';
    else status = `Waiting for <b>${esc(s.seats[r.turn] ? s.seats[r.turn].name : '')}</b>…`;
    const key = JSON.stringify([status, Boolean(mine), Boolean(r && r.canShow), this.myTurn()]);
    if (key !== this.toolsKey) {
      this.toolsKey = key;
      el.innerHTML = `<div class="ot-status ${this.myTurn() ? 'mine' : ''}">${status}</div>
        <div class="ot-btns">
          ${mine ? '<button class="ot-btn" data-t="runs" title="Arrange runs">🔢</button><button class="ot-btn" data-t="pairs" title="Arrange pairs">👯</button>' : ''}
          ${r && r.canShow ? '<button class="ot-btn lit" data-t="show" title="Show the indicator">👁</button>' : ''}
          <button class="ot-btn" data-t="rules" title="Rules sheet">📜</button>
          <button class="ot-btn" data-t="scores" title="Score sheet">📋</button>
          <button class="ot-btn" data-t="stand" title="Stand up (Q)">🚶</button>
        </div>`;
      el.querySelectorAll('[data-t]').forEach((b) => {
        b.onclick = () => {
          const t = b.dataset.t;
          if (t === 'runs' || t === 'pairs') this.arrange(t);
          if (t === 'show') this.act('show');
          if (t === 'rules') this.onRules();
          if (t === 'scores') this.onScores();
          if (t === 'stand') this.onStand();
        };
      });
    }
    fade(el, Boolean(status || mine || (r && r.canShow)) || s.phase !== 'idle');
  }

  resultText(res, s) {
    if (res.winner === null || res.winner === undefined) return 'The pile ran out: nobody wins this round.';
    const kind = res.kind === 'walkover' ? 'is the last player left' : `finished${res.kind === 'pairs' ? ' with pairs' : ''}${res.okeyFinish ? ' with the okey' : ''}`;
    const mine = res.deltas && res.deltas[this.me];
    const mode = s.game ? s.game.mode : 'classic';
    return `🏆 <b>${esc(res.name)}</b> ${kind}!${mine ? ` <span class="${mine > 0 ? 'good' : 'bad'}">${mine > 0 ? '+' : ''}${mine}${mode === 'maka' ? ' Maka' : ' points'}</span>` : ''}`;
  }
}

const sortKey = (id) => { const t = R.tile(id); return t.fake ? 999 : t.c * 20 + t.n; };
function prevIn(list, seat) {
  for (let k = 1; k <= 4; k++) { const s = (seat - k + 8) % 4; if (list.includes(s)) return s; }
  return -1;
}
