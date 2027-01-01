'use strict';

/**
 * 8-ball pool: 1 against 1, 2 against 2 (partners take turns), or practice without rules.
 *
 * The shooter only says how they hit the cue ball. The whole shot is worked out here at once
 * (poolPhysics.js), the rules are applied to what happened, and everybody gets a recording to play
 * back. The recording goes out once, apart from the snapshots (`onShot`): it is far bigger than they are.
 */

const P = require('./poolPhysics');
const { TableGame, fail } = require('./tableGame');

const SEATS = 4;
const AWAY_TURN_MS = 6000;
const CHOOSE_MS = 20000;
const BETWEEN_MS = 3500;   // the table as it ended, before the next rack
const OVER_MS = 15000;
const PRACTICE_SPOT = { x: P.HEAD, z: 0 };
const GROUP = { solid: 'solids', stripe: 'stripes' };
const groupOf = (n) => (n === 0 ? 'cue' : n === 8 ? 'eight' : n < 8 ? 'solid' : 'stripe');
const other = (g) => (g === 'solid' ? 'stripe' : 'solid');
const POCKET_NAMES = ['top left', 'top middle', 'top right', 'bottom right', 'bottom middle', 'bottom left'];

class PoolTable extends TableGame {
  constructor(o = {}) {
    super({ ...o, seats: SEATS });
    this.fee = 0;
    this.clockMs = 30000;
    this.raceTo = 1;
    this.opening = 'coin';       // or 'lag'
    this.nextBreak = 'alternate'; // or 'winner'
    this.eightOnBreak = 'rerack'; // or 'win'
    this.kitchen = true;          // a scratch on the break: only from behind the head string
    this.swerve = true;
    this.lift = false;            // jump and massé shots
    this.help = 'short';
    this.game = null;
    this.deadline = 0;
    this.shotId = 0;
    this.session = {};           // id -> { name, wins }
    this.onShot = null;          // (recording) for everybody
    this.onOver = null;          // ({ winners, losers, … })
  }

  configure({ fee, clock, race, opening, nextBreak, eight, kitchen, swerve, lift, help } = {}) {
    if (fee !== undefined) this.fee = fee;
    if (clock !== undefined) this.clockMs = clock * 1000;
    if (race !== undefined) this.raceTo = race;
    if (opening) this.opening = opening;
    if (nextBreak) this.nextBreak = nextBreak;
    if (eight) this.eightOnBreak = eight;
    if (kitchen !== undefined) this.kitchen = kitchen;
    if (swerve !== undefined) this.swerve = swerve;
    if (lift !== undefined) this.lift = lift;
    if (help) this.help = help;
  }

  actions() {
    return {
      start: (id, d) => this.start(id, d.mode),
      shoot: (id, d) => this.shoot(id, d),
      place: (id, d) => this.place(id, d.x, d.z),
      call: (id, d) => this.call(id, d.pocket),
      choose: (id, d) => this.choose(id, d.what),
      rerack: (id) => this.rerack(id),
      take: (id) => this.takeCue(id),
      stop: (id) => this.stopPractice(id),
    };
  }

  running() { return ['shoot', 'choose', 'between'].includes(this.phase); }
  inGame(id) { return Boolean(this.running() && this.game.teams.some((t) => t.players.some((p) => p.id === id && !p.gone))); }
  atStake(id) { return this.game && this.game.pot && this.inGame(id) ? this.game.fee : 0; }

  // ---------- starting ----------
  start(id, mode) {
    if (this.seatOf(id) < 0) fail('Join the pool table first');
    if (this.running()) fail('A game is running');
    this.needReady();
    const seats = this.occupied();
    const one = (s) => ({ id: this.seats[s].id, name: this.seats[s].name, seat: s, gone: false });
    let teams;
    if (mode === 'practice') teams = [{ players: [one(this.seatOf(id))] }];
    else if (mode === '2v2') {
      if (seats.length < 4) fail('2 against 2 needs 4 players');
      teams = [{ players: [one(seats[0]), one(seats[2])] }, { players: [one(seats[1]), one(seats[3])] }];
    } else {
      if (seats.length < 2) fail('1 against 1 needs 2 players');
      const mine = this.seatOf(id);
      const rival = seats.find((s) => s !== mine);
      teams = [{ players: [one(mine)] }, { players: [one(rival)] }];
    }
    const practice = mode === 'practice';
    const fee = practice ? 0 : this.fee;
    const everyone = teams.flatMap((t) => t.players);
    const paid = [];
    try {
      if (fee) everyone.forEach((p) => { this.bank.take(p.id, fee); paid.push(p.id); });
    } catch (err) {
      paid.forEach((pid) => this.bank.give(pid, fee));
      fail(err.message);
    }
    teams.forEach((t) => { t.group = null; t.wins = 0; t.next = 0; });
    this.game = {
      mode: practice ? 'practice' : mode === '2v2' ? '2v2' : '1v1',
      teams, fee, pot: fee * everyone.length, raceTo: practice ? 1 : this.raceTo,
      frame: 0, team: 0, turn: -1, breaker: 0, balls: [], down: [],
      isBreak: false, inHand: null, called: null, lag: null, choices: null, foul: null, winner: null, shots: 0,
    };
    this.addLog(practice ? `${teams[0].players[0].name} is practising.` : `New pool match: ${this.names(0)} against ${this.names(1)}${fee ? ` for ${this.game.pot} Maka` : ''}.`);
    if (practice) { this.newFrame(0); return; }
    if (this.opening === 'lag') this.startLag(0, []);
    else {
      const first = this.rng() < 0.5 ? 0 : 1;
      this.step(2200, { t: 'coin', team: first, say: `${this.names(first)} ${this.game.teams[first].players.length > 1 ? 'break' : 'breaks'}` });
      this.newFrame(first);
    }
  }

  names(t) { return this.game.teams[t].players.filter((p) => !p.gone).map((p) => p.name).join(' & ') || this.game.teams[t].players[0].name; }

  /** Both shoot to the far rail and back; the closer to the head rail breaks. One after the other. */
  startLag(i, results) {
    const g = this.game;
    g.lag = { i, results };
    g.balls = [{ n: 0, x: P.HEAD, z: i ? 0.32 : -0.32 }];
    g.down = [];
    this.step(1200, { t: 'lag', team: i, say: i ? `${this.names(1)}, your turn to lag` : 'Lag for the break: to the far rail and back' });
    this.giveTurn(i, null);
  }

  newFrame(team) {
    const g = this.game;
    g.lag = null;
    g.frame += 1;
    g.breaker = team;
    g.teams.forEach((t) => { t.group = null; });
    this.setRack(team);
  }

  setRack(team) {
    const g = this.game;
    g.balls = [{ n: 0, ...PRACTICE_SPOT }, ...P.rack(this.rng)];
    g.down = [];
    g.isBreak = true;
    g.foul = null;
    this.step(2400, { t: 'rack', frame: g.frame });
    this.giveTurn(team, 'kitchen');
  }

  // ---------- turns ----------
  /** same: the player who just shot goes on. */
  giveTurn(team, inHand, same = false) {
    const g = this.game;
    const T = g.teams[team];
    if (!same) {
      // Partners take turns at the table.
      const here = T.players.filter((p) => !p.gone);
      const p = here[T.next % here.length];
      T.next = (T.next + 1) % here.length;
      g.turn = p.seat;
    }
    g.team = team;
    g.inHand = inHand;
    g.called = null;
    g.choices = null;
    this.phase = 'shoot';
    this.step(0, { t: 'turn', seat: g.turn });
    this.setClock();
  }

  setClock() {
    const g = this.game;
    const s = this.seats[g.turn];
    if (g.mode === 'practice') this.deadline = 0;
    else if (s && this.away(s.id)) this.deadline = this.readyAt + AWAY_TURN_MS;
    else this.deadline = this.clockMs ? this.readyAt + this.clockMs : 0;
  }

  current(id) {
    const g = this.game;
    if (this.phase !== 'shoot' || !g) fail('No shot to play');
    if (this.seatOf(id) < 0 || g.turn !== this.seatOf(id)) fail("It's not your turn");
    this.needReady();
    return g;
  }

  /** Nothing of their own left: only the 8 counts now. */
  onEight(team = this.game.team) {
    const g = this.game;
    const mine = g.teams[team] && g.teams[team].group;
    return Boolean(g.mode !== 'practice' && mine && !g.balls.some((b) => groupOf(b.n) === mine));
  }

  place(id, x, z) {
    const g = this.current(id);
    if (!g.inHand) fail('The cue ball stays where it is');
    x = Number(x); z = Number(z);
    if (!P.canPlace(g.balls, x, z, g.inHand === 'kitchen')) fail(g.inHand === 'kitchen' ? 'Behind the head string, and not on another ball' : 'Not there');
    const cue = g.balls.find((b) => b.n === 0);
    cue.x = x; cue.z = z;
  }

  call(id, pocket) {
    const g = this.current(id);
    if (!this.onEight()) fail('You only call the pocket for the 8');
    if (!Number.isInteger(pocket) || pocket < 0 || pocket > 5) fail('Pick a pocket');
    if (g.called === pocket) return;
    g.called = pocket;
    this.step(0, { t: 'call', pocket });
  }

  shoot(id, d) {
    const g = this.current(id);
    const num = (v, lo, hi, or = 0) => { v = Number(v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : or; };
    const ax = num(d.ax, -1, 1), az = num(d.az, -1, 1);
    if (Math.abs(ax) + Math.abs(az) < 0.1) fail('Aim first');
    if (this.onEight() && g.called === null) fail('Call a pocket for the 8 first');
    const shot = { ax, az, power: num(d.power, 0.02, 1, 0.3), side: num(d.side, -1, 1), top: num(d.top, -1, 1), lift: this.lift ? num(d.lift, 0, 1) : 0 };
    const before = g.balls.map((b) => ({ ...b }));
    const res = P.simulate(before, shot, { swerve: this.swerve });
    g.shots += 1;
    this.deadline = 0;
    const rec = { id: ++this.shotId, ms: res.ms, tracks: res.tracks, sounds: res.sounds, down: res.down, off: res.off };
    if (this.onShot) this.onShot(rec);
    this.step(260 + res.ms + 450, { t: 'shot', shot: rec.id, seat: g.turn, ms: res.ms, ...shot });
    const onEight = this.onEight();
    g.balls = res.balls;
    res.down.forEach((b) => { if (b.n) g.down.push(b.n); });
    g.inHand = null;
    g.foul = null;
    if (g.lag) this.afterLag(res);
    else if (g.mode === 'practice') this.afterPractice(res);
    else if (g.isBreak) this.afterBreak(res);
    else this.afterShot(res, onEight);
  }

  // ---------- what a shot means ----------
  putBack(list) {
    const g = this.game;
    list.forEach((n) => {
      if (!n) return;
      g.balls.push({ n, ...P.spotFor(g.balls) });
      this.step(500, { t: 'spot', n });
    });
  }

  cueBack(x = P.HEAD) {
    const g = this.game;
    if (g.balls.some((b) => b.n === 0)) return;
    // Anywhere free near the head spot, until the next player puts it where they like.
    let at = { x, z: 0 };
    for (let i = 0; i < 60 && !P.canPlace(g.balls, at.x, at.z); i++) at = { x: x - (i % 9) * 0.06, z: (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.02 };
    g.balls.push({ n: 0, ...at });
  }

  afterLag(res) {
    const g = this.game;
    const { i, results } = g.lag;
    const cue = res.balls.find((b) => b.n === 0);
    const rails = res.cueRails || [];
    // It has to come back from the far rail and stay out of the pockets and off the sides.
    const good = cue && rails.includes('foot') && !rails.includes('side');
    results.push(good ? cue.x + P.HX : null);
    this.step(900, { t: 'lagged', team: i, cm: good ? Math.round((cue.x + P.HX) * 100) : null, say: good ? `${Math.round((cue.x + P.HX) * 100)} cm from the rail` : 'No good' });
    if (i === 0) { this.startLag(1, results); return; }
    const [a, b] = results.map((r) => (r === null ? 99 : r));
    if (a === b) { this.step(900, { t: 'again', say: 'Nobody: lag again' }); g.teams.forEach((t) => { t.next = 0; }); this.startLag(0, []); return; }
    const w = a < b ? 0 : 1;
    g.teams.forEach((t) => { t.next = 0; });
    this.step(1400, { t: 'coin', team: w, say: `${this.names(w)} won the lag` });
    this.newFrame(w);
  }

  afterPractice(res) {
    const g = this.game;
    g.isBreak = false;
    this.putBack(res.off);
    const scratch = !g.balls.some((b) => b.n === 0);
    this.cueBack();
    if (g.balls.length === 1) { this.step(900, { t: 'clear', say: 'Table cleared!' }); this.setRack(0); g.inHand = 'any'; return; }
    if (scratch) this.step(700, { t: 'foul', name: 'Scratch', soft: true });
    this.giveTurn(0, 'any', true);
  }

  foulOf(res, onEight) {
    const g = this.game;
    const mine = g.teams[g.team].group;
    if (res.down.some((b) => b.n === 0)) return 'Scratch';
    if (res.off.includes(0)) return 'Cue ball off the table';
    if (res.first < 0) return 'Nothing hit';
    if (!g.isBreak) {
      const kind = groupOf(res.first);
      if (mine && !onEight && kind !== mine) return kind === 'eight' ? 'The 8 was hit first' : 'Wrong ball first';
      if (onEight && kind !== 'eight') return 'Wrong ball first';
      if (!mine && kind === 'eight') return 'The 8 was hit first';
      if (!res.down.length && !res.railAfter) return 'No ball reached a rail';
    }
    if (res.off.length) return 'Ball off the table';
    return null;
  }

  /** Balls the shooter potted fairly (for the statistics). */
  potted(n) { const s = this.seats[this.game.turn]; if (n && s && this.onPotted) this.onPotted(s.id, n); }

  sayFoul(name) {
    this.game.foul = name;
    this.addLog(`Foul by ${this.seats[this.game.turn] ? this.seats[this.game.turn].name : 'the shooter'}: ${name.toLowerCase()}.`);
    this.step(1500, { t: 'foul', name, seat: this.game.turn, say: `Foul. ${name}` });
  }

  afterBreak(res) {
    const g = this.game;
    const rival = 1 - g.team;
    const foul = this.foulOf(res, false);
    const eightGone = res.down.some((b) => b.n === 8) || res.off.includes(8);
    if (eightGone) {
      if (this.eightOnBreak === 'win' && !foul && res.down.some((b) => b.n === 8)) { this.winFrame(g.team, 'The 8 on the break!'); return; }
      this.step(1500, { t: 'eightBreak', say: 'The 8 on the break. Rack them again' });
      g.teams[g.team].next = this.indexOf(g.team, g.turn);
      this.setRack(g.team);
      return;
    }
    g.isBreak = false;
    this.putBack(res.off);
    this.cueBack();
    const toRail = Object.keys(res.rails).filter((n) => n !== '0').length;
    const legal = res.down.some((b) => b.n > 0) || toRail >= 4;
    if (foul) this.sayFoul(foul); else this.potted(res.down.filter((b) => b.n > 0).length);
    if (!legal) {
      if (!foul) this.step(1300, { t: 'foul', name: 'Not a legal break', seat: g.turn, say: 'Not a legal break' });
      g.hand = foul ? (this.kitchen ? 'kitchen' : 'any') : null;
      this.giveTurn(rival, null);
      this.phase = 'choose';
      g.choices = ['play', 'rerack'];
      this.deadline = this.readyAt + CHOOSE_MS;
      return;
    }
    if (foul) { this.giveTurn(rival, this.kitchen ? 'kitchen' : 'any'); return; }
    if (res.down.length) this.giveTurn(g.team, null, true);
    else this.giveTurn(rival, null);
  }

  indexOf(team, seat) { return Math.max(0, this.game.teams[team].players.filter((p) => !p.gone).findIndex((p) => p.seat === seat)); }

  choose(id, what) {
    const g = this.game;
    if (this.phase !== 'choose' || !g || g.turn !== this.seatOf(id)) fail('Nothing to choose');
    this.needReady();
    if (!['play', 'rerack'].includes(what)) fail('Play on, or rack again?');
    this.doChoose(what);
  }

  doChoose(what) {
    const g = this.game;
    const { team, turn } = g;
    g.foul = null;
    if (what === 'rerack') {
      g.breaker = team;
      g.teams[team].next = this.indexOf(team, turn);
      this.setRack(team);
    } else this.giveTurn(team, g.hand || null, true);
    g.hand = null;
  }

  afterShot(res, onEight) {
    const g = this.game;
    const T = g.teams[g.team];
    const rival = 1 - g.team;
    const foul = this.foulOf(res, onEight);
    const eight = res.down.find((b) => b.n === 8);
    if (eight || res.off.includes(8)) {
      if (!eight) this.winFrame(rival, 'The 8 left the table');
      else if (foul) { this.sayFoul(foul); this.winFrame(rival, 'The 8 went down on a foul'); } else if (!onEight) this.winFrame(rival, 'The 8 went down too early');
      else if (eight.pocket !== g.called) this.winFrame(rival, 'The 8 went in the wrong pocket');
      else { this.potted(1); this.winFrame(g.team, 'The 8, where it was called'); }
      return;
    }
    this.putBack(res.off);
    this.cueBack();
    if (foul) { this.sayFoul(foul); this.giveTurn(rival, 'any'); return; }
    const potted = res.down.filter((b) => b.n > 0);
    this.potted(potted.filter((b) => !T.group || groupOf(b.n) === T.group).length);
    if (!T.group && potted.length) {
      T.group = groupOf(potted[0].n);
      g.teams[rival].group = other(T.group);
      this.addLog(`${this.names(g.team)} ${T.players.length > 1 ? 'have' : 'has'} ${GROUP[T.group]}.`);
      this.step(1300, { t: 'group', team: g.team, group: T.group, say: `${this.names(g.team)}: ${GROUP[T.group]}` });
    }
    if (potted.some((b) => groupOf(b.n) === T.group)) this.giveTurn(g.team, null, true);
    else this.giveTurn(rival, null);
  }

  // ---------- the end of a frame ----------
  winFrame(team, why) {
    const g = this.game;
    const T = g.teams[team];
    T.wins += 1;
    g.inHand = null;
    g.called = null;
    g.turn = -1;
    const over = T.wins >= g.raceTo;
    this.addLog(`${this.names(team)} ${T.players.length > 1 ? 'win' : 'wins'} frame ${g.frame}. ${why}.`);
    this.step(2600, { t: 'frame', team, why, wins: g.teams.map((t) => t.wins), over, say: `${why}. ${this.names(team)} ${T.players.length > 1 ? 'win' : 'wins'}${over ? '' : ' the frame'}!` });
    if (over) { this.winMatch(team); return; }
    this.phase = 'between';
    g.next = this.nextBreak === 'winner' ? team : 1 - g.breaker;
    this.deadline = this.readyAt + BETWEEN_MS;
  }

  winMatch(team) {
    const g = this.game;
    const winners = g.teams[team].players.filter((p) => !p.gone);
    g.winner = team;
    g.turn = -1;
    g.inHand = null;
    g.choices = null;
    this.phase = 'over';
    const { pot } = g;
    if (pot) {
      const share = Math.floor(pot / winners.length);
      winners.forEach((p, i) => this.bank.give(p.id, share + (i === 0 ? pot - share * winners.length : 0)));
    }
    winners.forEach((p) => { const s = this.session[p.id] = this.session[p.id] || { wins: 0 }; s.name = p.name; s.wins += 1; });
    this.step(1500, { t: 'match', team, pot });
    this.addLog(`${this.names(team)} ${winners.length > 1 ? 'win' : 'wins'} the match${pot ? ` and ${pot} Maka` : ''}.`);
    if (this.onOver) this.onOver({ winners: winners.map((p) => p.id), losers: g.teams[1 - team].players.map((p) => p.id), pot, frames: g.frame });
    g.pot = 0;
    this.deadline = this.readyAt + OVER_MS;
  }

  // ---------- practice ----------
  practising(id) {
    if (!this.game || this.game.mode !== 'practice' || this.phase !== 'shoot') fail('Only while practising');
    if (this.seatOf(id) < 0) fail('Join the pool table first');
    this.needReady();
    return this.game;
  }
  rerack(id) { this.practising(id); this.setRack(0); this.game.inHand = 'any'; }
  /** Somebody else at the table wants a go. */
  takeCue(id) {
    const g = this.practising(id);
    const s = this.seatOf(id);
    if (g.turn === s) return;
    g.teams[0].players = [{ id, name: this.seats[s].name, seat: s, gone: false }];
    g.teams[0].next = 0;
    this.giveTurn(0, 'any');
  }
  stopPractice(id) { this.practising(id); this.game = null; this.phase = 'idle'; this.deadline = 0; this.step(0, { t: 'stop' }); }

  // ---------- leaving ----------
  onLeave(id, seat) {
    const g = this.game;
    if (!g || !this.running()) return;
    if (g.mode === 'practice') {
      if (g.turn !== seat) return;
      const next = this.occupied().find((s) => s !== seat);
      if (next === undefined) { this.game = null; this.phase = 'idle'; this.deadline = 0; return; }
      g.teams[0].players = [{ id: this.seats[next].id, name: this.seats[next].name, seat: next, gone: false }];
      g.teams[0].next = 0;
      this.giveTurn(0, 'any');
      return;
    }
    const team = g.teams.findIndex((t) => t.players.some((p) => p.id === id && !p.gone));
    if (team < 0) return;
    const T = g.teams[team];
    T.players.find((p) => p.id === id).gone = true;
    T.next = 0;
    if (T.players.every((p) => p.gone)) {
      this.addLog(`${this.seats[seat].name} gave up the match.`);
      this.step(800, { t: 'gaveUp', team });
      this.winMatch(1 - team);
      return;
    }
    // The partner plays on alone.
    if (g.turn === seat && this.phase === 'choose') { g.turn = T.players.find((p) => !p.gone).seat; this.step(0, { t: 'turn', seat: g.turn }); } else if (g.turn === seat) this.giveTurn(team, g.inHand);
  }

  refund() {
    const g = this.game;
    if (!g || !g.pot || !this.running()) return;
    const left = g.teams.flatMap((t) => t.players).filter((p) => !p.gone);
    const share = Math.floor(g.pot / left.length);
    left.forEach((p, i) => this.bank.give(p.id, share + (i === 0 ? g.pot - share * left.length : 0)));
    g.pot = 0;
  }

  tick() {
    const now = this.now();
    const g = this.game;
    if (this.phase === 'shoot' && g.mode !== 'practice' && now >= this.readyAt) {
      // Somebody lost their connection: the others don't wait the whole clock (or for ever, without one).
      const s = this.seats[g.turn];
      if (s && this.away(s.id) && (!this.deadline || this.deadline > now + AWAY_TURN_MS)) { this.deadline = now + AWAY_TURN_MS; return true; }
    }
    if (!this.deadline || now < this.deadline) return false;
    this.deadline = 0;
    if (this.phase === 'shoot') {
      if (g.lag) { this.afterLag({ balls: [], cueRails: [] }); return true; }
      const rival = 1 - g.team;
      this.sayFoul('Out of time');
      if (g.isBreak) { g.breaker = rival; this.giveTurn(rival, 'kitchen'); } else this.giveTurn(rival, 'any');
    } else if (this.phase === 'choose') this.doChoose('play');
    else if (this.phase === 'between') this.newFrame(g.next);
    else if (this.phase === 'over') { this.phase = 'idle'; this.game = null; } else return false;
    return true;
  }

  snapshot() {
    const g = this.game;
    return {
      ...this.base(),
      fee: this.fee, clock: this.clockMs / 1000, help: this.help, liftOn: this.lift, swerve: this.swerve,
      remaining: this.left(this.deadline),
      game: g && {
        mode: g.mode, raceTo: g.raceTo, frame: g.frame, team: g.team, turn: g.turn, pot: g.pot, breaker: g.breaker,
        teams: g.teams.map((t) => ({ group: t.group, wins: t.wins, players: t.players })),
        balls: g.balls.map((b) => [b.n, b.x, b.z]), // exact: the shooter's browser plays the same shot with them
        down: g.down, isBreak: g.isBreak, inHand: g.inHand, called: g.called, onEight: this.phase === 'shoot' && this.onEight(),
        lag: g.lag && { i: g.lag.i, cm: g.lag.results.map((r) => (r === null ? null : Math.round(r * 100))) },
        choices: g.choices, foul: g.foul, winner: g.winner,
      },
      session: Object.values(this.session),
    };
  }
}

module.exports = { PoolTable, POOL_SEATS: SEATS, groupOf, POCKET_NAMES };
