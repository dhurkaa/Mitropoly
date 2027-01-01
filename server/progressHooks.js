'use strict';

/**
 * Listens to the nine games of one lobby and tells its Progress what happened. Nothing in a game
 * knows about this: the games say what they always said (events and results), and it is counted here.
 */

const D = require('./game/dartsBoard');

/** Hear every event a game sends out. `where` is the method that sends them. */
function tap(game, where, hear) {
  const was = game[where].bind(game);
  game[where] = (...a) => { const r = was(...a); hear(where === 'step' ? a[1] : a[0]); return r; };
}

function hookPoker(room, g) {
  const pr = room.progress;
  const was = g.onHandEnd;
  g.onHandEnd = (s) => {
    was(s);
    const at = g.ready();
    const pot = s.players.reduce((n, p) => n + p.put, 0);
    const in_ = s.players.filter((p) => p.put > 0 || !p.folded);
    const won = (p) => p.won > p.put;
    const winner = s.players.filter(won).sort((a, b) => b.won - a.won)[0];
    s.players.forEach((p) => {
      pr.add(p.id, 'pk.hands', 1, at);
      const show = !s.byFold && !p.folded;
      if (show) pr.add(p.id, 'pk.show', 1, at);
      pr.streak(p.id, 'pk.showRow', show, at);
      if (!won(p)) return;
      pr.add(p.id, 'pk.wins', 1, at);
      pr.best(p.id, 'pk.pot', p.won, at);
      if (p.allIn && !s.byFold) pr.add(p.id, 'pk.allin', 1, at);
      if (s.byFold) pr.add(p.id, 'pk.byFold', 1, at);
      if (show && p.cat >= 6) pr.add(p.id, 'pk.full', 1, at);
      const ranks = p.hole.map((c) => c[0]).sort().join('');
      if (ranks === '27') pr.add(p.id, 'pk.72', 1, at);
    });
    if (winner && winner.won > g.bb * 10) room.celebrate(winner.id, at);
    if (winner) s.players.filter((p) => p.chips === 0 && p.put > 0 && !won(p)).forEach((p) => { pr.add(winner.id, 'pk.knock', 1, at); room.bounties.claim(winner.id, p.id, at); });
    // Folding the blinds is not losing to somebody: only whoever was in the pot to the end counts.
    const losers = in_.filter((p) => !won(p) && !p.folded);
    pr.game('poker', s.players.map((p) => ({ id: p.id, won: won(p) })), { at, scale: 1, merge: true, beat: winner && pot >= g.bb * 6 ? losers.map((l) => [winner.id, l.id]) : [] });
  };
}

function hookMonopoly(room, g) {
  const pr = room.progress;
  tap(g, 'emit', (e) => {
    if (e.t === 'buy') { pr.add(e.pid, 'mo.buy'); if (e.auction) pr.add(e.pid, 'mo.auction'); }
   
    else if (e.t === 'pay' && e.to && e.rent) pr.add(e.to, 'mo.rent', e.amount);
    else if (e.t === 'waive') pr.add(e.owner, 'mo.waive');
    else if (e.t === 'build' && g.props[e.space].houses === 5) pr.add(e.pid, 'mo.hotel');
    else if (e.t === 'jail') pr.add(e.pid, 'mo.jail');
    else if (e.t === 'move' && g.B.SPACES[e.to].type === 'parking') pr.add(e.pid, 'mo.parking');
    else if (e.t === 'tradeDone') { pr.add(e.from, 'mo.trades'); pr.add(e.to, 'mo.trades'); }
    else if (e.t === 'win') {
      pr.add(e.pid, 'mo.wins');
      g.players.forEach((p) => pr.add(p.id, 'mo.games'));
      pr.game('monopoly', g.players.map((p) => ({ id: p.id, won: p.id === e.pid })));
      room.celebrate(e.pid);
    }
  });
}

function hookOkey(room, g) {
  const pr = room.progress;
  g.onRoundEnd = ({ deltas, result }) => {
    const ids = Object.values(g.round.ids);
    if (!result.winnerId || result.kind === 'walkover') return; // nobody finished: not a round anyone won
    ids.forEach((id) => pr.add(id, 'ok.rounds'));
    pr.add(result.winnerId, 'ok.wins');
    if (result.kind === 'pairs') pr.add(result.winnerId, 'ok.pairs');
    if (result.okeyFinish) pr.add(result.winnerId, 'ok.okey');
    pr.game('okey', ids.map((id) => ({ id, won: id === result.winnerId })), { merge: true });
    if (deltas && result.winnerId) room.celebrate(result.winnerId);
  };
}

function hookDarts(room, g) {
  const pr = room.progress;
  const bets = { open: (...a) => room.sideBets.open(...a), first: (k) => room.sideBets.first(k), over: (...a) => room.sideBets.over(...a) };
  let turns = 0;
  tap(g, 'emit', (e) => {
    const x = g.game;
    if (e.t === 'start') {
      turns = 0;
      const sides = x.mode === 'cricket' ? x.sides.map((s) => ({ name: s.name, ids: s.members })) : x.players.map((p) => ({ name: p.name, ids: [p.id] }));
      // On as long as somebody of every side is still there.
      bets.open('darts', () => g.game === x && sides.every((s) => s.ids.some((id) => x.players.some((p) => p.id === id))), sides, 'da');
    } else if (e.t === 'turn' && ++turns === 2) bets.first('darts');
    else if (e.t === 'win') bets.over('darts', e.how === 'walkover' ? null : e.ids, g.now() + 1500);
    if (e.t === 'dart' && e.dart) {
      if (e.dart.score > 0) pr.add(e.id, 'da.points', e.dart.score);
      if (e.dart.where === 'board' && e.dart.mult === 3) pr.add(e.id, 'da.treble');
    } else if (e.t === 'bull') pr.add(e.id, 'da.bull');
    else if (e.t === 'oneEighty') pr.add(e.id, 'da.180');
    else if (e.t === 'win' && e.how !== 'solo' && e.how !== 'walkover' && x.players.length > 1) {
      const won = new Set(e.ids);
      x.players.forEach((p) => pr.add(p.id, 'da.games'));
      e.ids.forEach((id) => pr.add(id, 'da.wins'));
      if (/01$/.test(x.mode) && x.darts) pr.best(e.id, 'da.checkout', x.darts.reduce((n, d) => n + d.score, 0));
      pr.game('darts', x.players.map((p) => ({ id: p.id, won: won.has(p.id) })));
      room.celebrate(e.id);
    }
  });
}

function hookClub(room) {
  const pr = room.progress;
  const { blackjack, spy, werewolf, liars, pool } = room.club;

  blackjack.onSettled = (list) => list.forEach((x) => {
    const won = x.back > x.put;
    pr.add(x.id, 'bj.rounds');
    if (won) pr.add(x.id, 'bj.wins');
    if (x.back !== x.put) pr.streak(x.id, 'bj.row', won);
    if (x.blackjack) pr.add(x.id, 'bj.natural');
    if (x.doubled) pr.add(x.id, 'bj.double');
    pr.game('blackjack', [{ id: x.id, won }], { merge: true });
  });

  spy.onOver = ({ spy: who, spyWins, players }) => {
    const at = spy.readyAt;
    players.forEach((id) => {
      pr.add(id, 'sp.rounds', 1, at);
      const won = (id === who) === spyWins;
      if (won) pr.add(id, 'sp.wins', 1, at);
      if (won) pr.add(id, id === who ? 'sp.spy' : 'sp.caught', 1, at);
    });
    pr.game('spy', players.map((id) => ({ id, won: (id === who) === spyWins })), { at });
  };

  werewolf.onOver = ({ players }) => {
    const at = werewolf.readyAt;
    const list = players.filter((p) => p.role !== 'narrator');
    list.forEach((p) => {
      pr.add(p.id, 'we.games', 1, at);
      if (p.won) pr.add(p.id, 'we.wins', 1, at);
      if (p.won && p.role === 'wolf') pr.add(p.id, 'we.wolf', 1, at);
    });
    pr.game('werewolf', list, { at });
  };

  tap(liars, 'step', (e) => {
    const seat = (k) => (liars.game.players.find((p) => p.seat === k) || {}).id;
    if (e.t === 'liar') liars.caller = seat(e.seat);
    else if ((e.t === 'reveal' || e.t === 'revealDice') && e.lied) pr.add(liars.caller, 'li.caught', 1, liars.readyAt);
    else if (e.t === 'click') { pr.add(seat(e.seat), 'li.survived', 1, liars.readyAt); pr.best(seat(e.seat), 'li.pulls', e.pulls, liars.readyAt); }
  });
  liars.onOver = ({ winner, players }) => {
    if (!winner) return;
    const at = liars.readyAt;
    players.forEach((p) => pr.add(p.id, 'li.games', 1, at));
    pr.add(winner, 'li.wins', 1, at);
    pr.game('liars', players.map((p) => ({ id: p.id, won: p.id === winner })), { at });
    room.celebrate(winner, at);
  };

  let run = 0;
  let runBy = null;
  let booked = null;
  tap(pool, 'step', (e) => {
    const g = pool.game;
    if (g && g !== booked && g.mode !== 'practice') {
      booked = g;
      room.sideBets.open('pool', () => pool.game === g, g.teams.map((t) => ({ name: t.players.map((p) => p.name).join(' & '), ids: t.players.map((p) => p.id) })), 'po');
    } else if (g && g === booked && e.t === 'turn' && !g.isBreak && !g.lag) room.sideBets.first('pool');
    if (e.t === 'rack') { run = 0; runBy = null; }
    if (!g || g.mode === 'practice') return;
    if (e.t === 'turn' && e.seat !== runBy) { run = 0; runBy = e.seat; }
    if (e.t === 'frame') g.teams[e.team].players.filter((p) => !p.gone).forEach((p) => pr.add(p.id, 'po.frames', 1, pool.readyAt));
  });
  pool.onPotted = (id, n) => {
    const at = pool.readyAt;
    if (pool.seatOf(id) !== runBy) { run = 0; runBy = pool.seatOf(id); }
    const before = run;
    run += n;
    pr.add(id, 'po.balls', n, at);
    pr.best(id, 'po.run', run, at);
    if (before < 3 && run >= 3) pr.add(id, 'po.three', 1, at);
  };
  pool.onOver = ({ winners, losers, frames }) => {
    const at = pool.readyAt;
    room.sideBets.over('pool', pool.game.teams[1 - pool.game.winner].players.every((p) => p.gone) ? null : winners, at);
    [...winners, ...losers].forEach((id) => pr.add(id, 'po.games', 1, at));
    winners.forEach((id) => pr.add(id, 'po.wins', 1, at));
    pr.game('pool', [...winners.map((id) => ({ id, won: true })), ...losers.map((id) => ({ id, won: false }))], { at, scale: 1 + Math.max(0, (frames || 1) - 1) * 0.5 });
    winners.forEach((id) => room.celebrate(id, at));
  };
}

function hookProgress(room) {
  hookPoker(room, room.poker);
  hookOkey(room, room.okey);
  hookDarts(room, room.darts);
  hookClub(room);
}

module.exports = { hookProgress, hookMonopoly, D };
