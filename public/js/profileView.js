import NAMES from '/shared/names.js';
import PD from '/shared/progressData.js';
import * as A from './audio.js';
import { tone } from './sfx.js';

/**
 * Your profile as HTML: level, challenges, titles and achievements, the locker, rivals. Used by the main
 * menu and by 🏅 in the club. `view` is what the server sends for the `profile` event.
 */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => Number(n || 0).toLocaleString('en-US');

/** The round badge: level on the colour of the tier. */
export const badgeHtml = (level, cls = '') => `<span class="lv-badge ${PD.tierOf(level).id} ${cls}" title="${PD.tierOf(level).name}, level ${level}">${level}</span>`;

export function levelHtml(v) {
  const T = PD.tierOf(v.level);
  const k = v.to ? (v.xp - v.from) / (v.to - v.from) : 1;
  return `<div class="lv-row">${badgeHtml(v.level, 'big')}<div class="lv-main"><div class="lv-top"><b>Level ${v.level}</b><span class="lv-tier ${T.id}">${T.icon} ${T.name}</span><span class="muted small">${v.to ? `${num(v.xp - v.from)} / ${num(v.to - v.from)} XP` : 'The top level'}</span></div><div class="xp-bar"><i style="width:${(k * 100).toFixed(1)}%"></i></div></div></div>`;
}

const challenge = (c, swap) => `<li class="${c.done ? 'done' : ''}"><div><span>${c.done ? '✅ ' : ''}${esc(c.text)}</span><div class="ch-bar"><i style="width:${Math.round((c.n / c.goal) * 100)}%"></i></div></div><b>${num(c.n)}/${num(c.goal)}</b>${swap && !c.done ? `<button class="btn tiny ghost" data-reroll="${c.id}" title="Swap for another (once a day)" aria-label="Swap this challenge">🔄</button>` : ''}</li>`;
export function challengesHtml(v, { swap = false } = {}) {
  if (!v) return '<p class="muted small">Play one round and your challenges appear here.</p>';
  const R = PD.REWARD;
  return `<h5>Today <span class="muted">· ${R.daily.xp} XP and ${R.daily.maka} Maka each</span></h5><ul class="ch-list">${v.day.map((c) => challenge(c, swap && v.reroll)).join('')}</ul>
    <h5>This week <span class="muted">· ${R.weekly.xp} XP, ${R.weekly.maka} Maka and something for the locker</span></h5><ul class="ch-list">${v.week.map((c) => challenge(c, false)).join('')}</ul>`;
}

// ---------------- achievements and titles ----------------
function achievementsHtml(v) {
  const list = PD.ACHIEVEMENTS.slice().sort((a, b) => Boolean(v.ach[b.id]) - Boolean(v.ach[a.id]) || (v.stat[b.stat] || 0) / b.goal - (v.stat[a.stat] || 0) / a.goal);
  const got = list.filter((a) => v.ach[a.id]).length;
  const titles = list.filter((a) => a.title && v.ach[a.id]);
  return `<section><h4>🏷️ Title under your name</h4><div class="pills">${[{ id: '', title: 'None' }, ...titles].map((a) => `<button class="pill ${(v.title || '') === a.id ? 'on' : ''}" data-title="${a.id}">${esc(a.title)}</button>`).join('')}</div>${titles.length ? '' : '<p class="muted small">Achievements with a 🏷️ give you one.</p>'}</section>
    <section><h4>🏅 Achievements <span class="muted">· ${got} of ${list.length}</span></h4><ul class="ach-list">${list.map((a) => {
    const n = Math.min(a.goal, v.stat[a.stat] || 0);
    const on = Boolean(v.ach[a.id]);
    return `<li class="${on ? 'on' : ''}"><i>${a.icon}</i><div><b>${esc(a.name)}</b><small>${esc(a.text)}${a.title ? ` · 🏷️ ${esc(a.title)}` : ''}</small>${on ? '' : `<div class="ch-bar"><i style="width:${Math.round((n / a.goal) * 100)}%"></i></div>`}</div><span class="muted small">${on ? `+${a.xp} XP` : `${num(n)}/${num(a.goal)}`}</span></li>`;
  }).join('')}</ul></section>`;
}

// ---------------- the locker ----------------
const how = (c) => (c.how.level ? `Level ${c.how.level}` : c.how.ach ? `“${(PD.ACHIEVEMENTS.find((a) => a.id === c.how.ach) || {}).name}”` : c.how.week ? 'Weekly challenge or the wheel' : '');
const VIC = { cheer: '🙌', confetti: '🎉', spotlight: '🔦', money: '💸', dance: '🕺', fireworks: '🎆' };
function look(c) {
  const { a, b, fx } = c.look;
  if (c.slot === 'back') return `<span class="lk-back" style="--a:${a};--b:${b}"></span>`;
  if (c.slot === 'dice') return `<span class="lk-dice" style="--a:${a};--b:${b}"><i></i><i></i><i></i><i></i><i></i></span>`;
  if (c.slot === 'cue') return `<span class="lk-cue" style="--a:${a};--b:${b}"></span>`;
  return `<span class="lk-icon">${c.slot === 'victory' ? VIC[fx] : '🎺'}</span>`;
}
function lockerHtml(v, maka) {
  return Object.entries(PD.SLOTS).map(([slot, name]) => `<section><h4>${esc(name)}</h4><div class="lk-grid">${PD.COSMETICS.filter((c) => c.slot === slot).map((c) => {
    const own = v.own.includes(c.id);
    const on = v.look[slot] === c.id;
    const act = on ? '<small class="lk-on">In use</small>' : own ? `<button class="btn tiny" data-wear="${c.id}">Use</button>` : c.how.price ? `<button class="btn tiny" data-buy="${c.id}" ${maka >= c.how.price ? '' : 'disabled'}>${num(c.how.price)} Maka</button>` : `<small class="muted">🔒 ${esc(how(c))}</small>`;
    return `<div class="lk ${own ? '' : 'off'} ${on ? 'on' : ''}" style="--r:${PD.RARITY[c.rarity]}">${look(c)}<b>${esc(c.name)}</b><small class="lk-r">${c.rarity}</small>${slot === 'tune' ? `<button class="btn tiny ghost" data-tune="${c.id}" aria-label="Play ${esc(c.name)}">▶</button>` : ''}${act}</div>`;
  }).join('')}</div></section>`).join('');
}

// ---------------- rivals, numbers, recent games ----------------
const ago = (t) => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 2 ? 'just now' : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
function recordHtml(v, stats, darts21) {
  const s = stats || {};
  const S = v.stat;
  const cells = [['Poker hands won', S['pk.wins']], ['Biggest pot', s.biggestPot], [`${NAMES.tycoon} wins`, S['mo.wins']], ['Okey rounds won', S['ok.wins']], ['Darts games won', S['da.wins']], ['Pool matches won', S['po.wins']], [`${NAMES.liars} wins`, S['li.wins']], ['Blackjack hands won', S['bj.wins']], ['Spy rounds won', S['sp.wins']], ['Werewolf wins', S['we.wins']], ['Best score, darts 21', darts21 && darts21[0]], ['Most marks, darts 21', darts21 && darts21[1]]].filter(([, n]) => n);
  return `<section><h4>📊 Your numbers</h4>${cells.length ? `<div class="num-grid">${cells.map(([l, n]) => `<div><b>${num(n)}</b><span>${l}</span></div>`).join('')}</div>` : '<p class="muted small">Nothing yet. Sit down somewhere!</p>'}</section>
    <section><h4>⚔️ Rivals</h4>${v.nemesis ? `<p class="nem">💀 Your nemesis this month: <b>${esc(v.nemesis.name)}</b>, who beat you ${v.nemesis.n} times.</p>` : ''}${v.rivals.length ? `<ul class="riv-list">${v.rivals.map((r) => `<li><b>${esc(r.name)}</b><span class="riv-bar"><i style="width:${Math.round((r.w / Math.max(1, r.w + r.l)) * 100)}%"></i></span><span>you ${num(r.w)} – ${num(r.l)} them</span></li>`).join('')}</ul>` : '<p class="muted small">Games against friends are counted here.</p>'}</section>
    <section><h4>🕘 Recent games</h4>${v.recent.length ? `<ul class="rec-list">${v.recent.map((r) => `<li><b>${PD.GAMES[r.g] || r.g}</b><span>${r.n > 1 ? `${r.n} rounds, ${r.w} won` : r.w ? 'Won 🏆' : 'Played'}</span><span class="muted small">+${num(r.xp)} XP · ${ago(r.at)}</span></li>`).join('')}</ul>` : '<p class="muted small">None yet.</p>'}</section>`;
}

const TABS = [['me', '🎯 Challenges'], ['ach', '🏅 Achievements'], ['locker', '🎁 Locker'], ['record', '📊 Record']];
/**
 * The whole profile with its tabs. ask(op, id, cb): the `profile` event.
 * @returns {{ refresh: function }}
 */
export function mountProfile(root, ask, { tab = 'me', onChange = () => {} } = {}) {
  let data = null;
  let error = '';
  const draw = () => {
    const v = data && data.profile;
    const top = root.scrollTop;
    root.innerHTML = !data ? `<p class="muted">${esc(error) || 'Loading…'}</p>` : !v ? '<p class="muted">Nothing here yet. Play one round in the club and your level, challenges and achievements start.</p>'
      : `${levelHtml(v)}<div class="pf-tabs" role="tablist">${TABS.map(([k, l]) => `<button class="pill ${k === tab ? 'on' : ''}" role="tab" aria-selected="${k === tab}" data-pf="${k}">${l}</button>`).join('')}</div>
        <p class="error small pf-err">${esc(error)}</p><div class="pf-body">${tab === 'me' ? challengesHtml(v, { swap: true }) + `<p class="muted small">${v.spun ? '🎡 You had your spin today. The wheel waits for you tomorrow.' : '🎡 The wheel by the bar has a free spin for you today.'}</p>` : tab === 'ach' ? achievementsHtml(v) : tab === 'locker' ? lockerHtml(v, data.maka) : recordHtml(v, data.stats, data.darts21)}</div>`;
    root.scrollTop = top;
  };
  const go = (op, id) => ask(op, id, (r) => { if (r.ok) { data = r; error = ''; onChange(r, op); } else error = r.error; draw(); });
  root.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.pf) { tab = d.pf; error = ''; draw(); } else if (d.reroll) go('reroll', d.reroll); else if (d.title !== undefined) go('title', d.title); else if (d.wear) go('wear', d.wear); else if (d.buy) go('buy', d.buy); else if (d.tune) playTune(d.tune);
  };
  draw();
  go('get');
  return { refresh: () => go('get') };
}

/** A walk-in tune: short notes on a brassy square wave. Returns its length in seconds. */
export function playTune(id, gain = 1) {
  const c = PD.cosmetic(id) || PD.cosmetic('tun0');
  if (!A.running()) return 0;
  const ctx = A.context();
  const t = ctx.currentTime + 0.03;
  let end = 0;
  c.look.n.forEach(([beat, semi], i, all) => {
    const at = beat * 0.24;
    const dur = Math.min(0.8, ((all[i + 1] ? all[i + 1][0] : beat + 2) - beat) * 0.24 + 0.08);
    const f = 392 * 2 ** (semi / 12);
    tone(ctx, A.bus('sfx'), t + at, { type: 'square', f, attack: 0.012, dur, gain: 0.035 * gain });
    tone(ctx, A.bus('sfx'), t + at, { type: 'triangle', f: f / 2, attack: 0.012, dur, gain: 0.07 * gain });
    end = Math.max(end, at + dur);
  });
  return end;
}
