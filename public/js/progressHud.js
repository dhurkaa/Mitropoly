import PD from '/shared/progressData.js';
import * as sfx from './sfx.js';
import { announce } from './voiceLines.js';
import { badgeHtml, challengesHtml, mountProfile, playTune } from './profileView.js';
import { isMobile } from './device.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SHOWS_KEY = 'mitropoly.victoryShows';
/** Victory moves of other players: yours to switch off. */
export const showsOn = () => localStorage.getItem(SHOWS_KEY) !== 'off';
export const setShows = (on) => localStorage.setItem(SHOWS_KEY, on ? 'on' : 'off');

/** "+25 XP", achievements, challenges, levels, entrances, happy hour: what the club tells you, on screen. */
export class ProgressHud {
  constructor(app) {
    this.app = app;
    this.el = document.querySelector('#prog');
    this.el.innerHTML = '<div class="pg-xp hidden"></div><div class="pg-cards"></div>';
    this.xp = this.el.firstChild;
    this.cards = this.el.lastChild;
    this.queue = [];
    this.data = null;   // { profile, maka, stats }
    this.refresh();
    setInterval(() => this.clock(), 1000);
  }

  ask(op, id, cb) { this.app.socket.emit('profile', { op, id, clientId: this.app.session.clientId, secret: this.app.session.secret }, cb); }
  /** Ask for the newest numbers, a moment later: a game sends several messages at once. */
  refresh(ms = 300) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.ask('get', null, (r) => { if (r.ok) { this.data = r; this.nemesis(); } }), ms);
  }
  get view() { return this.data && this.data.profile; }

  message(m) {
    const A = this.app;
    const name = (id) => esc(A.hud.nameOf(id));
    const mine = m.id === A.session.clientId;
    switch (m.t) {
      case 'xp': this.gain(m); break;
      case 'level': {
        const got = m.unlocked.map((id) => PD.cosmetic(id)).filter(Boolean).map((c) => c.name).join(', ');
        this.card('level', badgeHtml(m.level, 'big'), `Level ${m.level}!`, got ? `New in your locker: ${esc(got)}` : 'The bar says cheers.');
        sfx.play('levelUp');
        break;
      }
      case 'ach': { const a = PD.ACHIEVEMENTS.find((x) => x.id === m.id); if (a) { this.card('ach', a.icon, a.name, `${esc(a.text)}${a.title ? `<br>🏷️ New title: <b>${esc(a.title)}</b>` : ''}`); sfx.play('win'); } break; }
      case 'challenge': this.card('ch', '🎯', m.week ? 'Weekly challenge done' : 'Challenge done', `${esc(m.text)}<br><b>+${m.xp} XP · +${m.maka} Maka</b>${m.gift ? ` · ${esc((PD.cosmetic(m.gift) || {}).name)}` : ''}`); sfx.play('coin'); break;
      case 'spun': this.card('spin', m.kind === 'cosmetic' ? '🎁' : m.kind === 'xp' ? '⭐' : '💰', m.kind === 'cosmetic' ? (PD.cosmetic(m.gift) || {}).name : `${m.n} ${m.kind === 'xp' ? 'XP' : 'Maka'}`, m.kind === 'cosmetic' ? 'It is in your locker.' : 'From the wheel. See you tomorrow!'); sfx.play('win'); break;
      case 'tier': {
        const T = PD.TIERS.find((x) => x.id === m.tier) || PD.TIERS[0];
        A.world.life.tierUp(m.id, m.tier);
        this.banner(`${T.icon} ${mine ? 'You are' : `${name(m.id)} is`} ${T.name} now!`, T.id === 'diamond' ? 'The VIP Lounge is open' : `Level ${m.level}`);
        break;
      }
      case 'victory': if (mine || showsOn()) A.world.life.victory(m.id, m.fx); break;
      default: break;
    }
    if (m.t !== 'victory' && m.t !== 'tier') this.refresh(900);
  }

  /** The bar fills up while you look at it; more XP within the same moment adds to it. */
  gain({ n, why, total, level }) {
    const S = this.sum = this.sum && performance.now() < this.sum.until ? this.sum : { n: 0 };
    S.n += n; S.until = performance.now() + 2600;
    const from = PD.xpFor(level), to = level >= PD.MAX_LEVEL ? total : PD.xpFor(level + 1);
    const pct = (x) => `${Math.max(0, Math.min(100, ((x - from) / Math.max(1, to - from)) * 100)).toFixed(1)}%`;
    this.xp.innerHTML = `${badgeHtml(level)}<div><div class="pg-line"><b>+${S.n} XP</b><span>${esc(why)}</span></div><div class="xp-bar"><i style="width:${pct(total - n)}"></i></div></div>`;
    this.xp.classList.remove('hidden');
    requestAnimationFrame(() => requestAnimationFrame(() => { const i = this.xp.querySelector('.xp-bar i'); if (i) i.style.width = pct(total); }));
    clearTimeout(this.xpTimer);
    this.xpTimer = setTimeout(() => this.xp.classList.add('hidden'), 2900);
  }

  card(kind, icon, title, text) { this.queue.push({ kind, icon, title, text }); if (!this.showing) this.next(); }
  next() {
    const c = this.queue.shift();
    this.showing = Boolean(c);
    if (!c) return;
    const d = document.createElement('div');
    d.className = `pg-card ${c.kind}`;
    d.setAttribute('role', 'status');
    d.innerHTML = `<i>${c.icon}</i><div><b>${esc(c.title)}</b><span>${c.text}</span></div>`;
    this.cards.append(d);
    const more = this.queue.length > 2;
    setTimeout(() => d.classList.add('out'), more ? 1700 : 3400);
    setTimeout(() => { d.remove(); this.next(); }, more ? 1950 : 3700);
  }

  /** Big words across the top: entrances, happy hour, a new tier. */
  banner(title, text = '', ms = 3600) {
    const old = document.querySelector('#prog .pg-banner');
    if (old) old.remove();
    const d = document.createElement('div');
    d.className = 'pg-banner';
    d.setAttribute('role', 'status');
    d.innerHTML = `<b>${title}</b>${text ? `<span>${text}</span>` : ''}`;
    this.el.append(d);
    setTimeout(() => d.classList.add('out'), ms - 300);
    setTimeout(() => d.remove(), ms);
  }

  /** The bouncer on the club's speakers. */
  entrance({ id, name, title, tune }) {
    const me = id === this.app.session.clientId;
    this.banner(`🎤 ${esc(name)}`, title ? esc(title) : me ? 'Welcome to the club' : 'just walked in', 3400);
    const s = playTune(tune, me ? 1 : 0.7);
    setTimeout(() => announce(`Ladies and gentlemen. ${name}!`), Math.min(2200, s * 1000 + 100));
  }

  /** What happens in the club by itself (server/clubLife.js). */
  life(m) {
    const w = this.app.world;
    const L = w.life;
    if (m.t === 'cat') L.catTo(m.spot);
    if (m.t === 'pet') L.petted(m.id);
    if (m.t === 'happy') { this.happyUntil = performance.now() + m.ms; if (m.ms) { this.banner('🔔 HAPPY HOUR!', 'XP counts double for 10 minutes', 4200); sfx.play('bell'); w.bartender.play('wave'); } else this.app.hud.toast('🔔 Happy hour is over.'); this.clock(); }
    if (m.t === 'dark') { L.dark(m.ms > 0); if (m.ms) { sfx.play('powerDown'); this.banner('🕯️ The power is out', 'The games go on by candlelight', 3600); } else sfx.play('powerUp'); }
  }
  /** What was going on when you came in. */
  start(s) {
    if (!s || this.started) return;
    this.started = true;
    const L = this.app.world.life;
    L.catTo(s.cat, true);
    if (s.happy) { this.happyUntil = performance.now() + s.happy; this.clock(); }
    if (s.dark) L.dark(true);
  }
  clock() {
    const left = Math.max(0, (this.happyUntil || 0) - performance.now());
    let c = document.querySelector('#happy');
    if (!left) { if (c) c.remove(); return; }
    if (!c) { c = document.createElement('div'); c.id = 'happy'; this.el.append(c); }
    const s = Math.ceil(left / 1000);
    c.textContent = `🔔 Double XP ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  // ---------------- rivals ----------------
  /** The one who beat you most this month wears a skull, on your screen only. */
  nemesis() {
    const n = this.view && this.view.nemesis;
    this.app.world.players.forEach((e, id) => e.avatar.setSkull(Boolean(n && n.id === id)));
  }
  /** You sat down: is there somebody here you have a score to settle with? */
  grudge(table) {
    const v = this.view;
    if (!v || !table) return;
    const here = new Set(this.app.room.players.filter((p) => p.table === table).map((p) => p.id));
    const r = v.nemesis && here.has(v.nemesis.id) && v.rivals.find((x) => x.id === v.nemesis.id);
    if (r) this.banner('💀 Grudge match', `${esc(r.name)} has beaten you ${r.l} times, you beat them ${r.w}`);
  }

  challengesHtml() { return `<section class="tb-ch"><h4>🎯 Challenges</h4>${challengesHtml(this.view)}</section>`; }

  /** 🏅 in the menu. */
  open(openFloat, tab) {
    const f = openFloat('profile', `<div class="fp-head"><h3>🏅 Profile</h3><button class="x" data-close title="Close (Esc)" aria-label="Close">✕</button></div><div class="pf"></div>`, { wide: true });
    mountProfile(f.el.querySelector('.pf'), (...a) => this.ask(...a), { tab, onChange: (r) => { this.data = r; this.nemesis(); } });
    return f;
  }

  spin() {
    this.app.socket.emit('spin', null, (r) => { if (!r.ok) this.app.hud.toast(`🎡 ${esc(r.error)}`, 'err'); else { this.app.hud.toast(isMobile() ? '🎡 Round it goes…' : '🎡 Round and round it goes…'); this.refresh(7500); } });
  }
}
