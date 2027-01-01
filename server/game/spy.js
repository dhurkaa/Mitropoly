'use strict';

/**
 * Spiuni, 3–8 players. One folder is different: everybody else knows where they are and what they do
 * there, the spy knows nothing. They ask each other questions out loud; the server keeps the clock,
 * whose question it is, the votes and the points (POINTS).
 */

const NAMES = require('./names');
const { TableGame, fail } = require('./tableGame');
const { LOCATIONS, cleanCustom } = require('./spyLocations');

const SEATS = 8;
const VOTE_MS = 20000;
const REVEAL_MS = 12000;
/** The spy's points for naming the place, for getting somebody else convicted, for never being found; the others' for catching the spy (and more for the accuser) or for a wrong guess. */
const POINTS = { guessed: 3, innocent: 2, undecided: 1, caught: 2, accuser: 1, wrongGuess: 1 };

class SpyTable extends TableGame {
  constructor(o = {}) {
    super({ ...o, seats: SEATS });
    this.minutes = 8;
    this.custom = [];
    this.scores = {}; // id -> { name, points }
    this.round = null;
    this.roundNo = 0;
    this.lastLocation = null;
    this.onOver = null;
  }

  configure({ minutes, custom } = {}) {
    if (minutes) this.minutes = minutes;
    if (custom) this.custom = cleanCustom(custom);
  }

  locations() { return [...LOCATIONS, ...this.custom]; }

  actions() {
    return {
      start: (id) => this.start(id),
      ask: (id, d) => this.ask(id, String(d.target || '')),
      accuse: (id, d) => this.accuse(id, String(d.target || '')),
      vote: (id, d) => this.vote(id, d.yes === true),
      suspect: (id, d) => this.suspect(id, String(d.target || '')),
      guess: (id, d) => this.guess(id, String(d.location || '')),
      // The host's own locations are set through the room (it knows who the host is).
    };
  }

  running() { return ['playing', 'vote', 'final'].includes(this.phase); }
  player(id) { return this.round ? this.round.players.find((p) => p.id === id) : null; }
  inGame(id) { return this.running() && Boolean(this.player(id)); }
  need(id) { const p = this.running() && this.player(id); if (!p) fail("You're not in this round"); return p; }

  start(id) {
    if (this.seatOf(id) < 0) fail(`Sit at the ${NAMES.spy} table first`);
    if (this.running()) fail('A round is running');
    const seats = this.occupied();
    if (seats.length < 3) fail(`The ${NAMES.spy} table needs at least 3 players`);
    const all = this.locations();
    const fresh = all.filter((l) => l.name !== this.lastLocation);
    const loc = this.pick(fresh.length ? fresh : all);
    this.lastLocation = loc.name;
    const spy = this.pick(seats);
    let jobs = [];
    const job = () => { if (!jobs.length) jobs = this.shuffle(loc.roles); return jobs.pop(); };
    const players = seats.map((s) => ({ seat: s, id: this.seats[s].id, name: this.seats[s].name, role: s === spy ? null : job(), accused: false }));
    players.forEach((p) => { this.scores[p.id] = { name: p.name, points: (this.scores[p.id] || {}).points || 0 }; });
    this.roundNo += 1;
    this.round = {
      no: this.roundNo, location: loc.name, spy: this.seats[spy].id, players,
      asker: this.pick(players).id, before: null, endsAt: 0, vote: null, final: null, result: null,
      en: Object.fromEntries(all.filter((l) => l.en).map((l) => [l.name, l.en])), // what the names mean
      list: all.map((l) => l.name), // the sheet everyone may look at, fixed for the round
    };
    this.phase = 'playing';
    this.step(2500, { t: 'folders', seats, say: 'Open your folders' });
    this.round.endsAt = this.readyAt + this.minutes * 60000;
    this.deadline = this.round.endsAt;
    this.step(0, { t: 'asker', id: this.round.asker });
    this.addLog(`Round ${this.roundNo}: one of you is the spy.`);
  }

  /** The asker has put a question to someone: they answer out loud and ask the next one. */
  ask(id, target) {
    const r = this.round;
    this.need(id);
    if (this.phase !== 'playing') fail('Finish the vote first');
    if (r.asker !== id) fail("It's not your question");
    const t = this.player(target);
    if (!t || target === id) fail('Pick another player');
    if (target === r.before && r.players.length > 2) fail(`${t.name} just asked you: pick someone else`);
    r.before = id;
    r.asker = target;
    this.step(0, { t: 'asker', id: target, from: id });
  }

  accuse(id, target) {
    const r = this.round;
    const p = this.need(id);
    if (this.phase !== 'playing') fail('A vote is already running');
    const t = this.player(target);
    if (!t || target === id) fail('Pick another player');
    if (p.accused) fail('You already called a vote this round');
    p.accused = true;
    // The round clock stops while they vote.
    r.vote = { by: id, target, votes: { [id]: true }, left: Math.max(1000, r.endsAt - this.now()) };
    this.phase = 'vote';
    this.deadline = this.now() + VOTE_MS;
    this.step(0, { t: 'accuse', id, target, say: `${p.name} accuses ${t.name}` });
    this.countVote();
  }

  vote(id, yes) {
    const r = this.round;
    this.need(id);
    if (this.phase !== 'vote') fail('There is no vote');
    if (id === r.vote.target) fail("You can't vote about yourself");
    if (r.vote.votes[id] !== undefined) fail('You already voted');
    r.vote.votes[id] = yes;
    this.step(0, { t: 'voted', id, yes });
    this.countVote();
  }

  /** Everyone except the accused has to say yes. (Players who have dropped out don't count.) */
  countVote(timeUp = false) {
    const r = this.round;
    const v = r.vote;
    const voters = r.players.filter((p) => p.id !== v.target && !this.away(p.id));
    const no = voters.some((p) => v.votes[p.id] === false);
    if (!no && !timeUp && voters.some((p) => v.votes[p.id] === undefined)) return;
    const target = this.player(v.target);
    r.vote = null;
    if (no || voters.some((p) => v.votes[p.id] !== true)) {
      this.phase = 'playing';
      r.endsAt = this.now() + v.left;
      this.deadline = r.endsAt;
      this.step(0, { t: 'voteFailed', target: v.target, say: 'Not everyone agrees. Carry on' });
      return;
    }
    this.convict(target, v.by);
  }

  convict(target, by) {
    const r = this.round;
    if (target.id === r.spy) this.finish('caught', { accused: target.id, by });
    else this.finish('innocent', { accused: target.id, by });
  }

  startFinal() {
    const r = this.round;
    this.phase = 'final';
    r.final = {};
    this.deadline = this.now() + VOTE_MS + 10000;
    this.step(0, { t: 'final', say: 'Time is up. Who is the spy?' });
  }

  suspect(id, target) {
    const r = this.round;
    this.need(id);
    if (this.phase !== 'final') fail('That vote comes when the time is up');
    if (!this.player(target) || target === id) fail('Pick another player');
    r.final[id] = target;
    this.step(0, { t: 'suspected', id });
    if (r.players.every((p) => r.final[p.id] || this.away(p.id))) this.endFinal();
  }

  endFinal() {
    const r = this.round;
    const count = {};
    Object.values(r.final).forEach((t) => { count[t] = (count[t] || 0) + 1; });
    const top = Object.entries(count).sort((a, b) => b[1] - a[1]);
    if (!top.length || (top[1] && top[1][1] === top[0][1])) return this.finish('undecided', {}); // no majority: the spy walks
    this.convict(this.player(top[0][0]), null);
  }

  guess(id, location) {
    const r = this.round;
    this.need(id);
    if (r.spy !== id) fail('Only the spy can guess the location');
    if (this.phase === 'vote') fail('Not during a vote');
    if (!r.list.includes(location)) fail('Pick a location from the list');
    this.finish(location === r.location ? 'guessed' : 'wrongGuess', { guess: location });
  }

  finish(how, extra) {
    const r = this.round;
    const spyWins = ['guessed', 'innocent', 'undecided'].includes(how);
    const gained = {};
    if (how !== 'void') {
      if (spyWins) gained[r.spy] = POINTS[how];
      else r.players.forEach((p) => { if (p.id !== r.spy) gained[p.id] = POINTS[how] + (how === 'caught' && extra.by === p.id ? POINTS.accuser : 0); });
    }
    Object.entries(gained).forEach(([id, n]) => { if (this.scores[id]) this.scores[id].points += n; });
    r.result = { how, spyWins: how === 'void' ? null : spyWins, spy: r.spy, location: r.location, roles: Object.fromEntries(r.players.map((p) => [p.id, p.role])), gained, ...extra };
    r.vote = null;
    this.phase = 'reveal';
    const spyName = r.players.find((p) => p.id === r.spy).name;
    this.step(3000, { t: 'result', how, spy: r.spy, location: r.location, say: how === 'void' ? 'The round is off' : spyWins ? `The spy wins! It was ${spyName}` : `The spy was ${spyName}. Well done` });
    this.addLog(how === 'void' ? 'The round was called off.' : `${spyName} was the spy at ${r.location}. ${spyWins ? 'The spy wins.' : 'The others win.'}`);
    this.deadline = this.readyAt + REVEAL_MS;
    if (this.onOver && how !== 'void') this.onOver({ how, spy: r.spy, spyWins, players: r.players.map((p) => p.id), gained, left: Math.max(0, r.endsAt - this.now()) });
  }

  onLeave(id) {
    if (!this.running() || !this.player(id)) return;
    const r = this.round;
    const wasSpy = r.spy === id;
    if (wasSpy || r.players.length - 1 < 3) return this.finish('void', {});
    r.players = r.players.filter((p) => p.id !== id);
    if (r.before === id) r.before = null;
    if (r.asker === id) { r.asker = this.pick(r.players).id; this.step(0, { t: 'asker', id: r.asker }); }
    if (this.phase === 'vote') {
      if (r.vote.target === id || r.vote.by === id) { r.endsAt = this.now() + r.vote.left; r.vote = null; this.phase = 'playing'; this.deadline = r.endsAt; } else this.countVote();
    } else if (this.phase === 'final') {
      delete r.final[id];
      Object.keys(r.final).forEach((k) => { if (r.final[k] === id) delete r.final[k]; });
      if (r.players.every((p) => r.final[p.id] || this.away(p.id))) this.endFinal();
    }
  }

  tick() {
    const now = this.now();
    if (!this.deadline || now < this.deadline) {
      // The question waits for someone who is long gone: pass it on.
      const r = this.round;
      if (this.phase === 'playing' && this.away(r.asker)) {
        const here = r.players.filter((p) => !this.away(p.id));
        if (here.length) { r.asker = this.pick(here).id; this.step(0, { t: 'asker', id: r.asker }); return true; }
      }
      return false;
    }
    this.deadline = 0;
    if (this.phase === 'playing') this.startFinal();
    else if (this.phase === 'vote') this.countVote(true);
    else if (this.phase === 'final') this.endFinal();
    else if (this.phase === 'reveal') { this.phase = 'idle'; } else return false;
    return true;
  }

  snapshot(viewerId) {
    const r = this.round;
    const me = r && this.player(viewerId);
    const live = r && this.running();
    const shown = r && (live || this.phase === 'reveal');
    return {
      ...this.base(),
      minutes: this.minutes,
      remaining: this.left(this.deadline),
      round: shown ? {
        no: r.no,
        players: r.players.map((p) => ({ seat: p.seat, id: p.id, name: p.name, accused: p.accused })),
        asker: r.asker,
        before: r.before,
        clock: this.phase === 'vote' ? r.vote.left : live && this.phase === 'playing' ? this.left(r.endsAt) : 0,
        vote: r.vote && { by: r.vote.by, target: r.vote.target, votes: r.vote.votes },
        final: this.phase === 'final' ? Object.keys(r.final) : null, // who has voted, not for whom
        list: r.list,
        en: r.en,
        result: this.phase === 'reveal' ? r.result : null,
      } : null,
      me: live && me ? (r.spy === viewerId ? { spy: true } : { spy: false, location: r.location, role: me.role }) : null,
      scores: Object.entries(this.scores).map(([id, s]) => ({ id, ...s })),
      custom: this.custom.map((l) => l.name),
    };
  }
}

module.exports = { SpyTable, SPY_SEATS: SEATS, POINTS };
