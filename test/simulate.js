'use strict';
/* Random-bot simulation: plays many games and checks engine invariants. */
const assert = require('assert');
const { Game } = require('../server/game/engine');
const B = require('../server/game/board');

let clock = 0;
const now = () => clock;

function invariants(g) {
  const s = g.snapshot();
  let houses = 0;
  let hotels = 0;
  s.props.forEach((p, i) => {
    if (!p) return;
    if (p.owner) assert(g.player(p.owner) && !g.player(p.owner).bankrupt, `prop ${i} owned by bankrupt/unknown`);
    if (p.houses === 5) hotels++; else houses += p.houses;
    if (p.houses) assert(!p.mortgaged, 'mortgaged with houses');
  });
  assert.strictEqual(houses + s.housesLeft, B.MAX_HOUSES, 'house count');
  assert.strictEqual(hotels + s.hotelsLeft, B.MAX_HOTELS, 'hotel count');
  s.players.forEach((p) => assert(p.cash >= 0 && Number.isInteger(p.cash), `cash ${p.name}=${p.cash}`));
  const goojfHeld = s.players.reduce((n, p) => n + p.goojf.length, 0);
  assert.strictEqual(g.decks.chance.length + g.decks.chest.length + goojfHeld, 32, 'deck sizes');
}

function botStep(g, rng) {
  const s = g.snapshot();
  if (s.phase === 'over') return false;
  // Debtors act first
  if (s.debts.length) {
    const d = s.debts[0];
    const p = g.player(d.debtor);
    if (p.cash >= d.amount) return g.act(p.id, 'payDebt').ok || true;
    const mine = g.ownedBy(p.id);
    const sellable = mine.find((i) => g.props[i].houses > 0 && g.act(p.id, 'sell', { space: i }).ok);
    if (sellable !== undefined) return true;
    const mort = mine.find((i) => !g.props[i].mortgaged && g.act(p.id, 'mortgage', { space: i }).ok);
    if (mort !== undefined) return true;
    g.act(p.id, 'bankrupt');
    return true;
  }
  if (s.phase === 'rent') {
    // The owner collects, lets it slide, or lets the timer run out.
    const r = rng();
    if (r < 0.15) { clock += 9000; assert(g.tick(), 'rent timer'); } else assert(g.act(s.rent.owner, 'rent', { collect: r < 0.8 }).ok);
    return true;
  }
  if (s.phase === 'auction') {
    clock += 3000;
    const bidders = s.auction.active;
    const pid = bidders[Math.floor(rng() * bidders.length)];
    const p = g.player(pid);
    if (rng() < 0.5 && p.cash > s.auction.highBid + 10) g.act(pid, 'bid', { amount: s.auction.highBid + 10 });
    else g.act(pid, 'pass');
    g.tick();
    return true;
  }
  const p = g.cur;
  // Random side actions
  const r = rng();
  if (r < 0.15) {
    g.ownedBy(p.id).forEach((i) => g.act(p.id, 'build', { space: i }));
  } else if (r < 0.18) {
    const other = g.alive().find((o) => o.id !== p.id);
    const mine = g.ownedBy(p.id);
    if (other && mine.length) {
      g.act(p.id, 'proposeTrade', { to: other.id, offer: { props: [mine[0]] }, request: { cash: 50 } });
      const t = g.trades[g.trades.length - 1];
      if (t) g.act(other.id, rng() < 0.5 ? 'acceptTrade' : 'rejectTrade', { id: t.id });
    }
  } else if (r < 0.19) {
    const other = g.alive().find((o) => o.id !== p.id);
    if (other) assert(g.act(p.id, 'freeRent', { to: other.id, on: rng() < 0.5 }).ok);
  } else if (r < 0.2) {
    const m = g.ownedBy(p.id).find((i) => g.props[i].mortgaged);
    if (m !== undefined) g.act(p.id, 'unmortgage', { space: m });
  }
  if (s.phase === 'roll') {
    if (p.inJail && p.goojf.length && rng() < 0.5) g.act(p.id, 'useCard');
    else if (p.inJail && rng() < 0.3) g.act(p.id, 'payJail');
    const res = g.act(p.id, 'roll');
    assert(res.ok, `roll failed: ${res.error}`);
  } else if (s.phase === 'buy') {
    if (rng() < 0.8 && g.act(p.id, 'buy').ok) return true;
    assert(g.act(p.id, 'auction').ok);
  } else if (s.phase === 'end') {
    assert(g.act(p.id, 'endTurn').ok);
  }
  return true;
}

let seed = 1;
const rng = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

let finished = 0;
const GAMES = 400;
for (let n = 0; n < GAMES; n++) {
  const count = 2 + (n % 7);
  const g = new Game(Array.from({ length: count }, (_, i) => ({ id: `p${i}`, name: `P${i}`, seat: i })), { rng, now });
  let steps = 0;
  while (steps < 6000 && botStep(g, rng)) {
    invariants(g);
    steps++;
  }
  if (g.phase === 'over') finished++;
}
console.log(`OK: ${GAMES} games, ${finished} finished with a winner, invariants held.`);
