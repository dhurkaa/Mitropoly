/* Browser copy of server/game/pokerEval.js (keep in sync). */

/**
 * Texas Hold'em hand evaluation. Cards are 2-char strings: rank + suit, e.g. "As", "Td", "7h".
 * Scores are arrays compared lexicographically: [category, ...tiebreak ranks].
 */

const RANKS = '23456789TJQKA';
const SUITS = 'cdhs';
const NAMES = ['High Card', 'Pair', 'Two Pair', 'Three of a Kind', 'Straight', 'Flush', 'Full House', 'Four of a Kind', 'Straight Flush'];

const rankOf = (c) => RANKS.indexOf(c[0]) + 2;

function newDeck() {
  const deck = [];
  for (const r of RANKS) for (const s of SUITS) deck.push(r + s);
  return deck;
}

function compare(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d;
  }
  return 0;
}

function eval5(cards) {
  const ranks = cards.map(rankOf).sort((x, y) => y - x);
  const flush = cards.every((c) => c[1] === cards[0][1]);
  const unique = [...new Set(ranks)];
  let straightHigh = 0;
  if (unique.length === 5) {
    if (unique[0] - unique[4] === 4) straightHigh = unique[0];
    else if (unique.join() === '14,5,4,3,2') straightHigh = 5; // wheel
  }
  const counts = {};
  ranks.forEach((r) => { counts[r] = (counts[r] || 0) + 1; });
  const groups = Object.entries(counts)
    .map(([r, n]) => [Number(r), n])
    .sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const byGroup = groups.map((g) => g[0]);

  if (straightHigh && flush) return [8, straightHigh];
  if (groups[0][1] === 4) return [7, ...byGroup];
  if (groups[0][1] === 3 && groups[1][1] === 2) return [6, ...byGroup];
  if (flush) return [5, ...ranks];
  if (straightHigh) return [4, straightHigh];
  if (groups[0][1] === 3) return [3, ...byGroup];
  if (groups[0][1] === 2 && groups[1][1] === 2) return [2, ...byGroup];
  if (groups[0][1] === 2) return [1, ...byGroup];
  return [0, ...ranks];
}

/** Best 5-card hand out of 5–7 cards. */
function bestHand(cards) {
  let best = null;
  const n = cards.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++)
    for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) {
      const five = [cards[a], cards[b], cards[c], cards[d], cards[e]];
      const score = eval5(five);
      if (!best || compare(score, best.score) > 0) best = { score, cards: five };
    }
  const cat = best.score[0];
  best.name = cat === 8 && best.score[1] === 14 ? 'Royal Flush' : NAMES[cat];
  return best;
}

export { newDeck, bestHand, compare, eval5, NAMES };
