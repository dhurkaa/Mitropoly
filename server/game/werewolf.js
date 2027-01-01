'use strict';

/**
 * Werewolf, 5–16 players, moderated by the game (or by a human narrator who isn't playing).
 * Werewolves pick a victim at night, the Doctor protects someone, the Detective looks into someone;
 * by day everybody argues and votes.
 *
 * Secrets: a player only ever receives their own role, wolves also get each other's, the Detective
 * their own findings, and ghosts (and the human narrator) everything. Events never name a role
 * before it is public. voiceFor(id) says who may hear whom in each phase.
 */

const { TableGame, fail } = require('./tableGame');

const SEATS = 16;
const MIN = 5;
const ROLE_MS = 12000;    // time to look at your card before the first night
const WOLF_MS = 40000;
const POWER_MS = 25000;
const VOTE_MS = 40000;
const OVER_MS = 20000;
const wolvesFor = (n) => (n <= 7 ? 1 : n <= 11 ? 2 : 3);
const ROLE_NAMES = { wolf: 'Werewolf', detective: 'Detective', doctor: 'Doctor', villager: 'Villager' };
const NIGHT = ['wolves', 'doctor', 'detective'];

class WerewolfTable extends TableGame {
  constructor(o = {}) {
    super({ ...o, seats: SEATS });
    this.wolfCount = 0;      // 0: by the number of players
    this.discussMinutes = 4;
    this.humanNarrator = false;
    this.game = null;
    this.deadline = 0;
    this.session = {};       // id -> { name, wins }
    this.onOver = null;
  }

  configure({ wolves, minutes, human } = {}) {
    if (wolves !== undefined) this.wolfCount = wolves;
    if (minutes) this.discussMinutes = minutes;
    if (human !== undefined) this.humanNarrator = Boolean(human);
  }

  actions() {
    return {
      start: (id) => this.start(id),
      ready: (id) => this.ready(id),
      wolf: (id, d) => this.wolfPick(id, String(d.target || '')),
      protect: (id, d) => this.protect(id, String(d.target || '')),
      investigate: (id, d) => this.investigate(id, String(d.target || '')),
      vote: (id, d) => this.vote(id, d.target === null ? null : String(d.target || '')),
      skipTalk: (id) => this.skipTalk(id),
      next: (id) => this.narratorNext(id),
    };
  }

  running() { return Boolean(this.game) && this.phase !== 'idle' && this.phase !== 'over'; }
  player(id) { return this.game ? this.game.players.find((p) => p.id === id) : null; }
  inGame(id) { const p = this.player(id); return Boolean(this.running() && p && p.alive); }
  isGhost(id) { const p = this.player(id); return Boolean(this.running() && p && !p.alive); }
  isNarrator(id) { return Boolean(this.running() && this.game.narrator === id); }
  isNight() { return NIGHT.includes(this.phase); }
  alive(role) { return this.game.players.filter((p) => p.alive && (!role || p.role === role)); }

  living(id) {
    const p = this.player(id);
    if (!p || !p.alive || !this.running()) fail(p ? 'Ghosts can only watch' : "You're not in this game");
    return p;
  }

  target(id) {
    const t = this.player(id);
    if (!t || !t.alive) fail('Pick a living player');
    return t;
  }

  // ---------- starting ----------
  start(id) {
    if (this.seatOf(id) < 0) fail('Sit at the Werewolf table first');
    if (this.running()) fail('A game is running');
    this.needReady();
    let seats = this.occupied();
    const narrator = this.humanNarrator ? id : null; // whoever presses Start tells the story
    if (narrator) seats = seats.filter((s) => this.seats[s].id !== narrator);
    if (seats.length < MIN) fail(`Werewolf needs at least ${MIN} players${narrator ? ' besides the narrator' : ''}`);
    // The wolves must start as a real minority, whatever the host has set.
    const wolves = Math.max(1, Math.min(this.wolfCount || wolvesFor(seats.length), Math.floor((seats.length - 1) / 2)));
    const roles = this.shuffle([...Array(wolves).fill('wolf'), 'detective', 'doctor', ...Array(seats.length - wolves - 2).fill('villager')]);
    this.game = {
      players: seats.map((s, i) => ({ seat: s, id: this.seats[s].id, name: this.seats[s].name, role: roles[i], alive: true, known: false })),
      narrator, wolves, night: 0, picks: {}, protected: null, lastProtected: null, findings: [], votes: {}, revote: null, ready: {}, skips: {}, died: null, winner: null,
    };
    this.phase = 'roles';
    this.step(2500, { t: 'cards', seats, say: 'Look at your cards' });
    this.deadline = this.readyAt + ROLE_MS;
    this.addLog(`A new game: ${wolves} ${wolves === 1 ? 'werewolf hides' : 'werewolves hide'} among ${seats.length} players.`);
  }

  ready(id) {
    if (this.phase !== 'roles') return;
    this.living(id);
    this.game.ready[id] = true;
    if (this.alive().every((p) => this.game.ready[p.id] || this.away(p.id))) this.deadline = Math.min(this.deadline, Math.max(this.now(), this.readyAt));
  }

  // ---------- night ----------
  nightfall() {
    const g = this.game;
    g.night += 1;
    g.picks = {};
    g.protected = null;
    g.finding = null;
    this.step(3000, { t: 'night', n: g.night, say: 'Night falls. Everyone, close your eyes' });
    this.wake('wolves');
  }

  wake(phase) {
    const g = this.game;
    this.phase = phase;
    const role = { wolves: 'wolf', doctor: 'doctor', detective: 'detective' }[phase];
    // Roles are shown when someone dies, so skipping a dead one gives nothing away.
    if (!this.alive(role).length) return this.nightNext();
    this.step(1800, { t: 'wake', role, say: { wolves: 'Werewolves, wake up and choose', doctor: 'Doctor, wake up. Who will you protect?', detective: 'Detective, wake up. Who do you suspect?' }[phase] });
    this.deadline = this.readyAt + (this.alive(role).every((p) => this.away(p.id)) ? 2000 : phase === 'wolves' ? WOLF_MS : POWER_MS);
  }

  nightNext() {
    this.deadline = 0;
    const i = NIGHT.indexOf(this.phase);
    if (i < NIGHT.length - 1) return this.wake(NIGHT[i + 1]);
    this.sunrise();
  }

  wolfPick(id, targetId) {
    const g = this.game;
    const p = this.living(id);
    if (this.phase !== 'wolves' || p.role !== 'wolf') fail("It's not your turn");
    this.needReady();
    const t = this.target(targetId);
    if (t.role === 'wolf') fail('Not one of your own');
    g.picks[id] = targetId;
    const wolves = this.alive('wolf').filter((w) => !this.away(w.id));
    if (wolves.every((w) => g.picks[w.id] === targetId)) this.wolvesDone();
  }

  wolvesDone() {
    const g = this.game;
    const count = {};
    this.alive('wolf').forEach((w) => { const t = g.picks[w.id]; if (t) count[t] = (count[t] || 0) + 1; });
    const top = Math.max(0, ...Object.values(count));
    const best = Object.keys(count).filter((k) => count[k] === top);
    g.victim = best.length ? this.pick(best) : null; // no agreement in time: most votes, then luck
    this.step(1500, { t: 'sleep', role: 'wolf', say: 'Werewolves, go back to sleep' });
    this.nightNext();
  }

  protect(id, targetId) {
    const g = this.game;
    const p = this.living(id);
    if (this.phase !== 'doctor' || p.role !== 'doctor') fail("It's not your turn");
    this.needReady();
    const t = this.target(targetId);
    if (g.lastProtected === t.id) fail(`You protected ${t.id === id ? 'yourself' : t.name} last night: choose someone else`);
    g.protected = t.id;
    this.doctorDone();
  }

  doctorDone() {
    this.game.lastProtected = this.game.protected;
    this.step(1500, { t: 'sleep', role: 'doctor', say: 'Doctor, go back to sleep' });
    this.nightNext();
  }

  investigate(id, targetId) {
    const g = this.game;
    const p = this.living(id);
    if (this.phase !== 'detective' || p.role !== 'detective') fail("It's not your turn");
    this.needReady();
    if (g.finding === g.night) fail('One player a night');
    const t = this.target(targetId);
    if (t.id === id) fail('You know who you are');
    g.finding = g.night;
    g.findings.push({ night: g.night, id: t.id, name: t.name, wolf: t.role === 'wolf' });
    this.step(3500, { t: 'sleep', role: 'detective', say: 'Detective, go back to sleep' }); // time to read the card
    this.nightNext();
  }

  sunrise() {
    const g = this.game;
    const v = g.victim && g.victim !== g.protected ? this.player(g.victim) : null;
    g.victim = null;
    this.step(2500, { t: 'sunrise', say: 'The sun comes up' });
    if (v && v.alive) this.kill(v, 'night');
    else { g.died = null; this.step(2000, { t: 'nobody', say: 'Nobody died tonight' }); this.addLog(`Night ${g.night}: nobody died.`); }
    if (this.checkWin()) return;
    this.phase = 'discuss';
    g.skips = {};
    this.deadline = this.readyAt + this.discussMinutes * 60000;
    this.step(0, { t: 'discuss', say: 'Discuss' });
  }

  kill(p, how) {
    p.alive = false;
    p.known = true;
    this.game.died = { id: p.id, role: p.role, how };
    const role = ROLE_NAMES[p.role];
    this.step(3500, { t: 'out', id: p.id, seat: p.seat, role: p.role, how, say: how === 'night' ? `${p.name} did not survive the night. They were ${p.role === 'villager' ? 'a villager' : `the ${role}`}` : `${p.name} is voted out. They were ${p.role === 'villager' ? 'a villager' : p.role === 'wolf' ? 'a werewolf!' : `the ${role}`}` });
    this.addLog(`${p.name} (${role}) ${how === 'night' ? 'died in the night' : how === 'vote' ? 'was voted out' : 'left the village'}.`);
  }

  // ---------- day ----------
  /** Everybody has said enough: more than half of the living want to vote now. */
  skipTalk(id) {
    this.living(id);
    if (this.phase !== 'discuss') return;
    this.game.skips[id] = true;
    if (Object.keys(this.game.skips).length > this.alive().length / 2) { this.deadline = 0; this.startVote(null); }
  }

  startVote(among) {
    const g = this.game;
    g.votes = {};
    g.revote = among;
    this.phase = 'vote';
    this.step(1500, { t: 'vote', among, say: among ? 'A tie. Vote again, between them' : 'Time to vote. Point at your suspect' });
    this.deadline = this.readyAt + VOTE_MS;
  }

  vote(id, targetId) {
    const g = this.game;
    this.living(id);
    if (this.phase !== 'vote') fail('There is no vote now');
    this.needReady();
    if (targetId) {
      if (targetId === id) fail("You can't vote for yourself");
      this.target(targetId);
      if (g.revote && !g.revote.includes(targetId)) fail('Only between the tied players');
    }
    g.votes[id] = targetId || null;
    if (this.alive().every((p) => g.votes[p.id] !== undefined || this.away(p.id))) this.deadline = Math.min(this.deadline, this.now() + 1500); // a moment to change your mind
  }

  countVotes() {
    const g = this.game;
    this.deadline = 0;
    const count = {};
    Object.values(g.votes).forEach((t) => { if (t) count[t] = (count[t] || 0) + 1; });
    const top = Math.max(0, ...Object.values(count));
    const tied = Object.keys(count).filter((k) => count[k] === top);
    if (tied.length > 1 && !g.revote) return this.startVote(tied);
    if (tied.length !== 1) {
      this.step(2000, { t: 'spared', say: 'The village can not decide. Nobody goes' });
      this.addLog('The vote was tied: nobody was eliminated.');
    } else this.kill(this.player(tied[0]), 'vote');
    if (this.checkWin()) return;
    this.nightfall();
  }

  checkWin() {
    const g = this.game;
    const wolves = this.alive('wolf').length;
    const rest = this.alive().length - wolves;
    if (wolves && wolves < rest) return false;
    g.winner = wolves ? 'wolves' : 'village';
    this.phase = 'over';
    g.players.forEach((p) => {
      p.known = true;
      if ((p.role === 'wolf') === (g.winner === 'wolves')) { const s = this.session[p.id] = this.session[p.id] || { wins: 0 }; s.name = p.name; s.wins += 1; }
    });
    this.step(3000, { t: 'over', winner: g.winner, say: wolves ? 'The werewolves win' : 'The village wins' });
    this.addLog(wolves ? 'The werewolves have taken over the village.' : 'All the werewolves are gone. The village wins.');
    this.deadline = this.readyAt + OVER_MS;
    if (this.onOver) this.onOver({ winner: g.winner, players: g.players.map((p) => ({ id: p.id, name: p.name, role: p.role, won: (p.role === 'wolf') === (g.winner === 'wolves') })) });
    return true;
  }

  /** A human narrator moves the story on instead of waiting for the clock. */
  narratorNext(id) {
    if (!this.isNarrator(id)) fail('Only the narrator can do that');
    this.needReady();
    if (this.deadline) { this.deadline = this.now(); this.tick(); }
  }

  // ---------- who hears whom ----------
  /**
   * The players this one may talk to right now, or null for "no rule" (not in the game).
   * Night: only wolves, among themselves, while they choose. Ghosts: only other ghosts (and the narrator).
   */
  voiceFor(id) {
    if (!this.running()) return null;
    const g = this.game;
    const ids = (list) => list.filter((p) => p.id !== id).map((p) => p.id);
    if (g.narrator === id) return ids(g.players);
    const p = this.player(id);
    if (!p) return null;
    if (!p.alive) return [...ids(g.players.filter((x) => !x.alive)), ...(g.narrator ? [g.narrator] : [])];
    if (this.isNight()) return this.phase === 'wolves' && p.role === 'wolf' ? ids(this.alive('wolf')) : [];
    return [...ids(this.alive()), ...(g.narrator ? [g.narrator] : [])];
  }

  /** May this chat line go to everybody ('all'), only to these players (a list), or nowhere (null)? */
  chatFor(id) {
    if (!this.running() || (!this.player(id) && !this.isNarrator(id))) return 'all';
    if (this.isNarrator(id)) return 'all';
    if (this.isGhost(id)) return [id, ...this.voiceFor(id)];
    if (this.isNight()) { const v = this.voiceFor(id); return v.length ? [id, ...v] : null; }
    return 'all';
  }

  // ---------- leaving ----------
  onLeave(id) {
    if (!this.running()) return;
    const g = this.game;
    if (g.narrator === id) { g.narrator = null; return; } // the game tells the story from here
    const p = this.player(id);
    if (!p || !p.alive) return; // a ghost getting up to walk around stays a ghost
    this.kill(p, 'left');
    delete g.votes[id];
    delete g.picks[id];
    Object.keys(g.votes).forEach((k) => { if (g.votes[k] === id) delete g.votes[k]; });
    Object.keys(g.picks).forEach((k) => { if (g.picks[k] === id) delete g.picks[k]; });
    if (g.victim === id) g.victim = null;
    if (g.revote) g.revote = g.revote.filter((x) => x !== id);
    if (this.checkWin()) return;
    const role = { wolves: 'wolf', doctor: 'doctor', detective: 'detective' }[this.phase];
    if (role && !this.alive(role).length) this.nightNext();
  }

  tick() {
    const now = this.now();
    if (!this.deadline || now < this.deadline) return false;
    this.deadline = 0;
    if (this.phase === 'roles') this.nightfall();
    else if (this.phase === 'wolves') this.wolvesDone();
    else if (this.phase === 'doctor') this.doctorDone();
    else if (this.phase === 'detective') { this.step(800, { t: 'sleep', role: 'detective', say: 'Detective, go back to sleep' }); this.nightNext(); }
    else if (this.phase === 'discuss') this.startVote(null);
    else if (this.phase === 'vote') this.countVotes();
    else if (this.phase === 'over') { this.phase = 'idle'; this.game = null; } else return false;
    return true;
  }

  snapshot(viewerId) {
    const g = this.game;
    const me = this.player(viewerId);
    const over = this.phase === 'over';
    const all = Boolean(g) && (over || this.isNarrator(viewerId) || Boolean(me && !me.alive));
    const wolf = Boolean(me && me.role === 'wolf');
    const yourTurn = Boolean(me && me.alive && ((this.phase === 'wolves' && wolf) || (this.phase === 'doctor' && me.role === 'doctor') || (this.phase === 'detective' && me.role === 'detective')));
    const sees = (p) => all || p.known || p.id === viewerId || (wolf && p.role === 'wolf');
    return {
      ...this.base(),
      min: MIN, wolfCount: this.wolfCount, minutes: this.discussMinutes, humanNarrator: this.humanNarrator,
      night: Boolean(g) && this.isNight(),
      remaining: this.left(this.deadline),
      game: g && {
        n: g.night, wolves: g.wolves, narrator: g.narrator, winner: g.winner, died: g.died, revote: g.revote,
        players: g.players.map((p) => ({ seat: p.seat, id: p.id, name: p.name, alive: p.alive, role: sees(p) ? p.role : null })),
        votes: this.phase === 'vote' ? g.votes : null,
        skips: this.phase === 'discuss' ? Object.keys(g.skips).length : 0,
      },
      me: g && (me || this.isNarrator(viewerId)) ? {
        role: me ? me.role : 'narrator',
        alive: me ? me.alive : true,
        ghost: Boolean(me && !me.alive),
        yourTurn,
        picks: this.phase === 'wolves' && (wolf && me.alive || all) ? g.picks : null,
        protectedLast: me && me.role === 'doctor' ? g.lastProtected : null,
        findings: me && me.role === 'detective' ? g.findings : all && !over ? g.findings : [],
        hear: this.voiceFor(viewerId),
        // People who aren't in the game: only the living talk to them, and only by day.
        outside: !this.running() || this.isNarrator(viewerId) || Boolean(me && me.alive && !this.isNight()),
      } : null,
      session: Object.values(this.session),
    };
  }
}

module.exports = { WerewolfTable, WEREWOLF_SEATS: SEATS, wolvesFor };
