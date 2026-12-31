/**
 * Darts scoreboards as HTML (the TAB overlay and the classic darts panel). The chalkboard on the
 * cabinet doors draws the same thing on a canvas (dartsArea.js).
 *   Standard Cricket: the classic grid, targets down the middle, one column per player/team.
 *   21: the seven targets in order with the current round arrowed, marks per round per player
 *       ("+n" past 3), the running total, and "21 ✓" in gold for 3+ marks on every target.
 * Marks: "/" for 1, "X" for 2, a circled X (⊗) for 3.
 */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const TARGETS = [20, 19, 18, 17, 16, 15, 25];
export const tName = (t) => (t === 25 ? 'Bull' : String(t));
export const markGlyph = (n) => (n >= 3 ? '⊗' : n === 2 ? 'X' : n === 1 ? '/' : '');
const dartIcons = (left) => `<span class="darts-left">${'<i class="dart-ico"></i>'.repeat(Math.max(0, left))}${'<i class="dart-ico used"></i>'.repeat(3 - Math.max(0, left))}</span>`;
const fmtMpr = (n) => (Number(n) || 0).toFixed(2);

/** Darts left this turn for whoever is throwing. */
export function dartsLeft(g) { return g.state === 'playing' ? (g.pulling ? 0 : 3 - g.darts.length) : 3; }

/** One side's (player's or team's) players, by id. */
function sideOf(g, id) { const p = g.players.find((x) => x.id === id); return p && g.sides ? g.sides[p.side] : null; }

export function cricketHtml(g, me) {
  const sides = g.sides || [];
  if (!sides.length) return `<p class="muted small">Waiting to start: ${g.players.map((p) => esc(p.name)).join(', ')}</p>`;
  const turnSide = g.turn ? sideOf(g, g.turn) : null;
  const mySide = sideOf(g, me);
  const half = Math.ceil(sides.length / 2);
  const left = sides.slice(0, half);
  const right = sides.slice(half);
  const cls = (s) => `${s === turnSide ? 'turn' : ''} ${s === mySide ? 'me' : ''} ${s.out ? 'out' : ''} ${g.winners && s.members.some((m) => g.winners.includes(m)) ? 'won' : ''}`;
  const head = (s) => {
    const names = s.members.map((id) => (g.players.find((p) => p.id === id) || {}).name).filter(Boolean);
    return `<th class="cr-side ${cls(s)}">${esc(g.format === 'teams' ? s.name : names[0] || s.name)}${g.format === 'teams' ? `<div class="muted small">${names.map(esc).join(' & ')}</div>` : ''}</th>`;
  };
  const cell = (s, t) => `<td class="cr-mark ${cls(s)}">${markGlyph(s.marks[t])}</td>`;
  const rows = TARGETS.map((t) => `<tr class="${(g.dead || []).includes(t) ? 'dead' : ''}">${left.map((s) => cell(s, t)).join('')}<th class="cr-num">${tName(t)}</th>${right.map((s) => cell(s, t)).join('')}</tr>`).join('');
  const foot = (f, label) => `<tr class="cr-foot">${left.map((s) => `<td class="${cls(s)}">${f(s)}</td>`).join('')}<th class="cr-num muted small">${label}</th>${right.map((s) => `<td class="${cls(s)}">${f(s)}</td>`).join('')}</tr>`;
  const players = g.players.map((p) => `<span class="${p.id === g.turn ? 'cur' : ''}">${esc(p.name)} <b>${fmtMpr(p.mpr)}</b></span>`).join(' · ');
  return `<table class="cricket-grid">
      <thead><tr>${left.map(head).join('')}<th class="cr-num"></th>${right.map(head).join('')}</tr></thead>
      <tbody>${rows}${foot((s) => `<b>${s.points}</b>`, 'Pts')}${foot((s) => fmtMpr(s.mpr), 'MPR')}</tbody>
    </table>
    <div class="cr-mpr muted small">Marks per round: ${players}</div>`;
}

/** One round's marks in 21: "/", "X", "⊗", and "⊗+2" for marks past 3. */
export const marks21 = (n) => (n > 3 ? `⊗<span class="cr-plus">+${n - 3}</span>` : markGlyph(n));

export function html21(g, me) {
  const ps = g.players;
  const unit = g.scoring === 'marks' ? 'marks' : 'pts';
  const nowIdx = g.state === 'playing' && g.target !== null ? TARGETS.indexOf(g.target) : -1;
  const head = ps.map((p) => `<th class="${p.id === g.turn ? 'turn' : ''} ${p.id === me ? 'me' : ''} ${(g.winners || []).includes(p.id) ? 'won' : ''}">${esc(p.name)}</th>`).join('');
  const rows = TARGETS.map((t, i) => `<tr class="${i === nowIdx ? 'now' : ''}"><th class="cr-num">${i === nowIdx ? '<span class="cr-arrow">➜</span>' : ''}${tName(t)}</th>${ps.map((p) => `<td class="cr-mark">${i <= nowIdx || g.state !== 'playing' || g.tiebreak ? marks21(p.r21[i]) : ''}</td>`).join('')}</tr>`).join('');
  const foot = (label, f) => `<tr class="cr-foot"><th class="cr-num muted small">${label}</th>${ps.map((p) => `<td>${f(p)}</td>`).join('')}</tr>`;
  const solo = g.style === 'solo' && ps[0];
  const tb = g.tiebreak;
  return `<table class="cricket-grid c21">
      <thead><tr><th class="cr-num"></th>${head}</tr></thead>
      <tbody>${rows}
        ${foot('Total', (p) => `<b>${p.total}</b> <span class="muted small">${unit}</span>${p.full ? ' <span class="gold21">21 ✓</span>' : ''}`)}
        ${foot('MPR', (p) => fmtMpr(p.mpr))}
        ${solo ? foot('Best', (p) => (p.best ? `${p.best} ${unit}` : '—')) : ''}
      </tbody></table>
    ${solo ? `<div class="cr-mpr muted small">Hit rate: ${TARGETS.map((t) => { const h = solo.hits[t]; return `${tName(t)} ${h.darts ? Math.round((h.hits / h.darts) * 100) : 0}%`; }).join(' · ')}</div>` : ''}
    ${tb ? `<div class="cr-mpr small"><b>Tiebreak</b> (${g.tiebreakRule === 'firstBull' ? 'first to hit the bull' : 'closest to the bull'}): ${tb.throws.map((x) => `${esc((ps.find((p) => p.id === x.id) || {}).name)} ${g.tiebreakRule === 'firstBull' ? (x.bull ? 'bull!' : 'no') : x.dist === null ? 'miss' : `${x.dist} mm`}`).join(' · ') || 'one dart each'}</div>` : ''}`;
}

/** Score column for the simple modes (301/501 left, Around the Clock target). */
export function simpleValue(g, p) {
  if (g.mode === '301' || g.mode === '501') return `${p.score}${p.opened === false ? ' <span class="muted small">(not in)</span>' : ''}`;
  if (g.mode === 'clock') return p.target > 20 ? 'Bull' : String(p.target);
  if (g.mode === '21') return `${p.total} ${g.scoring === 'marks' ? 'marks' : 'pts'}`;
  if (g.mode === 'cricket') { const s = sideOf(g, p.id); return s ? `${s.points} pts` : ''; }
  return '';
}

/** The full scoreboard for any mode. */
export function scoreHtml(g, me) {
  if (g.mode === 'cricket') return cricketHtml(g, me);
  if (g.mode === '21') return html21(g, me);
  const rows = g.players.map((p) => `<tr class="${p.id === g.turn ? 'turn' : ''} ${p.id === me ? 'me' : ''}"><td>${esc(p.name)}</td><td class="num">${simpleValue(g, p)}</td></tr>`).join('');
  return `<table class="score-table"><thead><tr><th>Player</th><th class="num">${g.mode === 'clock' ? 'Target' : 'Left'}</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/** This turn: who throws, darts left (3 icons), and each dart as it landed. */
export function turnHtml(g, me) {
  if (g.state !== 'playing') return '';
  const cur = g.players.find((p) => p.id === g.turn);
  const mine = g.turn === me;
  return `<div class="dh-turn ${mine ? 'mine' : ''}">${mine ? '<b>Your throw</b>' : `<b>${esc(cur ? cur.name : '')}</b> to throw`} ${dartIcons(dartsLeft(g))}</div>
    <div class="dh-darts">${g.darts.map((d) => `<span class="${d.bust ? 'bad' : ''}">${esc(d.note || d.label)}</span>`).join(' · ') || '&nbsp;'}</div>
    ${g.tip ? `<div class="dh-hint">${esc(g.tip)}</div>` : ''}
    ${g.hint && g.hint.length ? `<div class="dh-hint">Checkout: <b>${g.hint.join(' ')}</b></div>` : ''}`;
}

/** "🏆 Ana wins!" / "🏆 Team A wins!" / solo result. */
export function winnerText(g) {
  const names = (g.winners && g.winners.length ? g.winners : [g.winner]).map((id) => (g.players.find((p) => p.id === id) || {}).name).filter(Boolean);
  if (g.mode === '21' && g.style === 'solo') return `🏁 ${esc(names[0] || '')}: ${esc(g.result || 'done')}`;
  if (g.mode === 'cricket' && g.format === 'teams' && g.sides) {
    const s = sideOf(g, g.winner);
    if (s && names.length === s.members.length) return `🏆 <b>${esc(s.name)}</b> (${names.map(esc).join(' & ')}) win!`;
  }
  return `🏆 <b>${names.map(esc).join(' & ')}</b> ${names.length > 1 ? 'share the win' : 'wins'}!${g.result && !/shared/.test(g.result) ? ` <span class="muted small">${esc(g.result)}</span>` : ''}`;
}
