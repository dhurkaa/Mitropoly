'use strict';

const NAMES = require('./names');

/**
 * Progression: levels and tiers, achievements with titles, daily and weekly challenges, the daily
 * wheel and the cosmetics. Only data and sums (also served to the browser); server/progress.js keeps count.
 *
 * Everything is measured with counters ("pk.wins": poker hands won). An achievement is reached when a
 * counter gets to its goal; a challenge when it has gone up by its goal since the challenge was dealt.
 */

// ---------------- levels ----------------
const MAX_LEVEL = 50;
/** XP needed in total to be at this level: 0, 50, 150, 300… 39,000 at 40, 61,250 at 50. */
const xpFor = (level) => 25 * level * (level - 1);
function levelOf(xp) {
  const n = Math.floor((1 + Math.sqrt(1 + (4 * Math.max(0, xp || 0)) / 25)) / 2);
  return Math.max(1, Math.min(MAX_LEVEL, n));
}
const TIERS = [
  { id: 'bronze', name: 'Bronze', from: 1, color: '#c98a4b', icon: '🥉' },
  { id: 'silver', name: 'Silver', from: 10, color: '#c3ccd8', icon: '🥈' },
  { id: 'gold', name: 'Gold', from: 20, color: '#ffc940', icon: '🥇' },
  { id: 'platinum', name: 'Platinum', from: 30, color: '#7fe0d4', icon: '🔷' },
  { id: 'diamond', name: 'Diamond', from: 40, color: '#8fd3ff', icon: '💎' },
];
const tierOf = (level) => TIERS.reduce((t, x) => (level >= x.from ? x : t), TIERS[0]);

/** XP for a game: [playing, winning on top]. */
const XP = { poker: [10, 10], tycoon: [60, 150], okey: [15, 15], darts: [25, 35], blackjack: [10, 5], spy: [25, 20], werewolf: [40, 40], liars: [25, 35], pool: [30, 40] };
const GAMES = { poker: '♠ Poker', tycoon: `🎲 ${NAMES.tycoon}`, okey: '🀄 Okey', darts: '🎯 Darts', blackjack: '🂡 Blackjack', spy: `🕵️ ${NAMES.spy}`, werewolf: '🐺 Werewolf', liars: `🌶️ ${NAMES.liars}`, pool: '🎱 Pool' };

// ---------------- achievements ----------------
// [id, icon, name, what to do, counter, goal, title it unlocks (optional)]. XP: by difficulty (last number).
const A = (id, icon, name, text, stat, goal, title = null, xp = 50) => ({ id, icon, name, text, stat, goal, title, xp });
const ACHIEVEMENTS = [
  A('pk1', '♠', 'First Pot', 'Win a poker hand', 'pk.wins', 1),
  A('pk50', '🃏', 'Card Shark', 'Win 50 poker hands', 'pk.wins', 50, 'Card Shark', 150),
  A('pk250', '🦈', 'The House Hates Me', 'Win 250 poker hands', 'pk.wins', 250, 'The House Hates Me', 400),
  A('pkpot', '💰', 'Deep Pockets', 'Win a pot of 2,000 Maka', 'pk.pot', 2000, 'Deep Pockets', 150),
  A('pkall', '🚀', 'All In, All Good', 'Win 10 hands while all-in', 'pk.allin', 10, null, 100),
  A('pk72', '🤡', 'The Worst Hand', 'Win a pot holding 7-2', 'pk.72', 1, 'Lucky Seven-Deuce', 100),
  A('pkshow', '🙈', 'Never Folds', 'Go to showdown in 20 hands in a row', 'pk.showRow', 20, 'Never Folds', 250),
  A('pkfull', '🏠', 'Full House Party', 'Win 10 hands with a full house or better', 'pk.full', 10, null, 150),
  A('pkko', '🥊', 'Lights Out', 'Take someone’s last chips 10 times', 'pk.knock', 10, 'The Undertaker', 150),
  A('mo1', '🔑', 'Landlord', `Win a ${NAMES.tycoon} game`, 'mo.wins', 1, 'Landlord', 100),
  A('mo10', '🏰', 'Villa Tycoon', `Win 10 ${NAMES.tycoon} games`, 'mo.wins', 10, 'Villa Tycoon', 400),
  A('morent', '🧾', 'The Tax Collector', 'Collect 5,000 Maka in rent', 'mo.rent', 5000, 'The Tax Collector', 200),
  A('mohotel', '🏡', 'Sea View, No Sea', 'Build 10 villas', 'mo.hotel', 10, null, 150),
  A('mopark', '☕', 'Just One Coffee', 'Land on the coffee break 25 times', 'mo.parking', 25, 'Always on a Break', 200),
  A('moauc', '🔨', 'Going Once…', 'Win 15 auctions', 'mo.auction', 15, null, 100),
  A('mojail', '⛓️', 'Regular Guest', 'Go to the police station 20 times', 'mo.jail', 20, 'Jailbird', 100),
  A('mowaive', '🤝', 'Soft Heart', 'Let someone off the rent 10 times', 'mo.waive', 10, 'Soft Heart', 100),
  A('ok1', '🀄', 'Okey!', 'Finish a round of Okey', 'ok.wins', 1),
  A('ok25', '🧩', 'Tile Master', 'Win 25 rounds of Okey', 'ok.wins', 25, 'Tile Master', 200),
  A('okpairs', '👯', 'Two by Two', 'Finish with pairs 3 times', 'ok.pairs', 3, null, 150),
  A('okokey', '🃏', 'The Hard Way', 'Finish by throwing the okey', 'ok.okey', 1, 'Okey Legend', 200),
  A('da1', '🎯', 'On the Board', 'Win a darts game', 'da.wins', 1),
  A('da25', '🏹', 'Sharp Eye', 'Win 25 darts games', 'da.wins', 25, 'Sharp Eye', 250),
  A('da180', '💯', 'Three in the Treble', 'Throw three treble 20s in one turn', 'da.180', 1, 'Treble Trouble', 250),
  A('dabull', '🐂', 'Bullseye Bandit', 'Hit 50 bulls', 'da.bull', 50, 'Bullseye Bandit', 200),
  A('daout', '📌', 'Big Finish', 'Check out from 80 or more', 'da.checkout', 80, null, 200),
  A('bj1', '🂡', 'Twenty-One', 'Be dealt a Blackjack', 'bj.natural', 1),
  A('bj21', '🎰', 'Natural Talent', 'Be dealt 21 Blackjacks', 'bj.natural', 21, 'Natural Talent', 300),
  A('bjrow', '🔥', 'Hot Streak', 'Win 5 rounds of Blackjack in a row', 'bj.row', 5, 'Hot Hand', 150),
  A('po1', '🎱', 'Eight Ball', 'Win a pool match', 'po.wins', 1),
  A('po25', '🦾', 'The Hustler', 'Win 25 pool matches', 'po.wins', 25, 'The Hustler', 250),
  A('porun', '🧨', 'On a Roll', 'Pot 5 balls in one turn', 'po.run', 5, null, 200),
  A('poballs', '🕳️', 'Deep Pocketer', 'Pot 200 balls', 'po.balls', 200, null, 150),
  A('li1', '🤥', 'Poker Face', `Win a ${NAMES.liars} game`, 'li.wins', 1),
  A('li10', '🎭', 'Professional Liar', `Win 10 ${NAMES.liars} games`, 'li.wins', 10, 'Professional Liar', 250),
  A('li5', '🧯', 'Fireproof', 'Drink 5 cups of water in one game: the chili was in the sixth of 6', 'li.cups', 5, 'Fireproof (6/6)', 250),
  A('licatch', '☝️', 'I Knew It', 'Catch 20 liars', 'li.caught', 20, 'Human Lie Detector', 150),
  A('sp5', '🕵️', 'Double Agent', 'Win 5 rounds as the spy', 'sp.spy', 5, 'Double Agent', 250),
  A('sp10', '🔎', 'Counter-Intelligence', 'Help catch the spy 10 times', 'sp.caught', 10, null, 150),
  A('we10', '🏡', 'Village Elder', 'Win 10 games of Werewolf', 'we.wins', 10, 'Village Elder', 250),
  A('wewolf', '🐺', 'Howl at the Moon', 'Win 5 times as a werewolf', 'we.wolf', 5, 'Alpha Wolf', 250),
  A('dr25', '🍺', 'Regular', 'Order 25 drinks', 'so.drinks', 25, 'Regular', 100),
  A('drrakia', '🥃', 'Made of Rakia', 'Order 15 rakias', 'so.rakia', 15, 'Made of Rakia', 100),
  A('smflick', '😎', 'Nothing but Net', 'Flick a cigarette into someone’s drink 5 times', 'so.flickDrink', 5, 'Menace', 150),
  A('tip50', '🪙', 'Big Tipper', 'Tip the dealer 50 times', 'so.tips', 50, 'Big Tipper', 150),
  A('gift20', '🎁', 'Good Friend', 'Give away 20 cigarettes, packs or lights', 'so.gifts', 20, 'Good Friend', 100),
  A('cat100', '🐈', 'Cat Whisperer', 'Pet the club’s cat 100 times', 'so.cat', 100, 'Cat Whisperer', 250),
  A('spin7', '🎡', 'Lucky Spinner', 'Spin the wheel on 7 days', 'so.spins', 7, null, 100),
  A('ra1', '🚔', 'First Offence', 'Get arrested in a police raid', 'so.arrests', 1, 'First Offence'),
  A('ra5', '⛓️', 'Repeat Offender', 'Get arrested 5 times', 'so.arrests', 5, 'Repeat Offender', 150),
  A('ra20', '🧨', 'Public Enemy No. 1', 'Get arrested 20 times', 'so.arrests', 20, 'Public Enemy No. 1', 300),
  A('boun', '🤠', 'Bounty Hunter', 'Collect 3 bounties at the poker table', 'pk.bounty', 3, 'Bounty Hunter', 200),
  A('bets', '📺', 'Armchair Expert', 'Win 10 side bets', 'so.bets', 10, 'Armchair Expert', 150),
  A('photo', '📸', 'Paparazzo', 'Pin 10 pictures to the Wall of Fame', 'so.photos', 10, 'Paparazzo', 100),
  A('rahide', '🫣', 'Nothing to See Here', 'Hide in time in 10 raids', 'so.hides', 10, 'Nothing to See Here', 150),
  A('rabail', '🔓', 'One Phone Call', 'Pay somebody’s bail 3 times', 'so.bail', 3, 'The Lawyer', 100),
  A('all9', '🗺️', 'The Whole Club', 'Play every one of the nine games', 'kinds', 9, 'Jack of All Trades', 250),
  A('ch30', '✅', 'To-do List', 'Complete 30 challenges', 'so.challenges', 30, 'Overachiever', 300),
  A('vip', '💎', "The Bouncer's Favourite", 'Reach Diamond (level 40)', 'level', 40, "The Bouncer's Favourite", 500),
];

// ---------------- challenges ----------------
// Daily ones can be done in an evening, weekly ones take a few.
const C = (id, text, stat, goal) => ({ id, text, stat, goal });
const DAILY = [
  C('d1', 'Play 10 hands of poker', 'pk.hands', 10), C('d2', 'Win 3 poker hands', 'pk.wins', 3), C('d3', 'Win a hand while all-in', 'pk.allin', 1),
  C('d4', 'Go to showdown 4 times', 'pk.show', 4), C('d5', 'Win a pot without showing your cards', 'pk.byFold', 1),
  C('d6', `Play a ${NAMES.tycoon} game to the end`, 'mo.games', 1), C('d7', `Win a ${NAMES.tycoon} auction`, 'mo.auction', 1), C('d8', 'Buy 5 properties', 'mo.buy', 5),
  C('d9', 'Collect 300 Maka in rent', 'mo.rent', 300), C('d10', `Close a ${NAMES.tycoon} trade`, 'mo.trades', 1), C('d11', 'Let someone off the rent', 'mo.waive', 1),
  C('d12', 'Play 3 rounds of Okey', 'ok.rounds', 3), C('d13', 'Win a round of Okey', 'ok.wins', 1),
  C('d14', 'Play 2 darts games', 'da.games', 2), C('d15', 'Hit 3 bulls', 'da.bull', 3), C('d16', 'Hit 5 trebles', 'da.treble', 5), C('d17', 'Win a darts game', 'da.wins', 1), C('d18', 'Score 300 at darts', 'da.points', 300),
  C('d19', 'Play 10 rounds of Blackjack', 'bj.rounds', 10), C('d20', 'Win 5 rounds of Blackjack', 'bj.wins', 5), C('d21', 'Be dealt a Blackjack', 'bj.natural', 1), C('d22', 'Win a doubled hand', 'bj.double', 1),
  C('d23', 'Pot 10 balls', 'po.balls', 10), C('d24', 'Sink 3 balls in one turn', 'po.three', 1), C('d25', 'Play a pool match', 'po.games', 1), C('d26', 'Win a frame of pool', 'po.frames', 1),
  C('d27', `Play 2 games of ${NAMES.liars}`, 'li.games', 2), C('d28', 'Survive 3 chili cups', 'li.survived', 3), C('d29', 'Catch a liar', 'li.caught', 1), C('d30', `Win a ${NAMES.liars} game`, 'li.wins', 1),
  C('d31', `Play 2 rounds of ${NAMES.spy}`, 'sp.rounds', 2), C('d32', 'Catch the spy', 'sp.caught', 1), C('d33', 'Play a game of Werewolf', 'we.games', 1),
  C('d34', 'Order 3 drinks', 'so.drinks', 3), C('d35', 'Tip the dealer twice', 'so.tips', 2), C('d36', 'Give a friend a cigarette or a light', 'so.gifts', 1),
  C('d37', 'Flick a cigarette', 'so.flicks', 1), C('d38', 'Spin the wheel by the bar', 'so.spins', 1), C('d39', 'Pet the cat 3 times', 'so.cat', 3), C('d40', 'Play 2 different games', 'dayKinds', 2),
];
const WEEKLY = [
  C('w1', 'Win 20 poker hands', 'pk.wins', 20), C('w2', 'Play 80 hands of poker', 'pk.hands', 80), C('w3', 'Win a pot holding 7-2', 'pk.72', 1), C('w4', 'Win 2 hands with a full house or better', 'pk.full', 2), C('w5', 'Take someone’s last chips twice', 'pk.knock', 2),
  C('w6', `Win a ${NAMES.tycoon} game`, 'mo.wins', 1), C('w7', 'Collect 2,000 Maka in rent', 'mo.rent', 2000), C('w8', 'Build 3 villas', 'mo.hotel', 3), C('w9', 'Win 5 auctions', 'mo.auction', 5),
  C('w10', 'Win 6 rounds of Okey', 'ok.wins', 6), C('w11', 'Finish a round of Okey with pairs', 'ok.pairs', 1),
  C('w12', 'Win 5 darts games', 'da.wins', 5), C('w13', 'Hit 20 bulls', 'da.bull', 20), C('w14', 'Hit a 180', 'da.180', 1), C('w15', 'Hit 40 trebles', 'da.treble', 40),
  C('w16', 'Win 30 rounds of Blackjack', 'bj.wins', 30), C('w17', 'Be dealt 4 Blackjacks', 'bj.natural', 4),
  C('w18', 'Win 4 pool matches', 'po.wins', 4), C('w19', 'Pot 60 balls', 'po.balls', 60), C('w20', 'Sink 3 balls in one turn, 4 times', 'po.three', 4),
  C('w21', `Win 4 games of ${NAMES.liars}`, 'li.wins', 4), C('w22', 'Catch 8 liars', 'li.caught', 8), C('w23', 'Survive 15 chili cups', 'li.survived', 15),
  C('w24', `Win 5 rounds of ${NAMES.spy}`, 'sp.wins', 5), C('w25', 'Win a round as the spy', 'sp.spy', 1), C('w26', 'Win 3 games of Werewolf', 'we.wins', 3),
  C('w27', 'Flick a cigarette into someone’s drink', 'so.flickDrink', 1), C('w28', 'Spin the wheel on 4 days', 'so.spins', 4), C('w29', 'Complete 8 daily challenges', 'so.daily', 8), C('w30', 'Play 5 different games', 'weekKinds', 5),
];
const REWARD = { daily: { xp: 80, maka: 50 }, weekly: { xp: 300, maka: 250 } };

// ---------------- cosmetics ----------------
const RARITY = { common: '#9aa3b8', rare: '#4c8dff', epic: '#b06bff', legendary: '#ffb02e' };
// how: { level } | { ach } | { price } | { week } (weekly challenges and the wheel hand these out) | {} (everybody has it)
const K = (id, slot, name, rarity, how, look = {}) => ({ id, slot, name, rarity, how, look });
const SLOTS = { back: 'Card backs', dice: 'Dice', cue: 'Pool cues', victory: 'Victory moves', tune: 'Entrance tunes' };
const COSMETICS = [
  K('back0', 'back', 'House red', 'common', {}, { a: '#8f1d2c', b: '#d9a441' }), K('back1', 'back', 'Midnight', 'common', { price: 300 }, { a: '#16264d', b: '#8fb2ff' }),
  K('back2', 'back', 'Bottle green', 'common', { level: 5 }, { a: '#0e4630', b: '#cfe8b0' }), K('back3', 'back', 'Violet', 'rare', { week: 1 }, { a: '#4a1c6b', b: '#ffb3f5' }),
  K('back4', 'back', 'Black and gold', 'epic', { level: 25 }, { a: '#101010', b: '#ffc940' }), K('back5', 'back', 'Diamond', 'legendary', { level: 40 }, { a: '#0c3a52', b: '#c9f1ff' }),
  K('dice0', 'dice', 'Ivory', 'common', {}, { a: '#fbf7ea', b: '#1a1a1a' }), K('dice1', 'dice', 'Casino red', 'common', { price: 300 }, { a: '#c3202e', b: '#ffffff' }),
  K('dice2', 'dice', 'Ocean', 'rare', { level: 8 }, { a: '#1769aa', b: '#e8f6ff' }), K('dice3', 'dice', 'Obsidian', 'rare', { week: 1 }, { a: '#17171c', b: '#ffc940' }),
  K('dice4', 'dice', 'Jade', 'epic', { ach: 'mo10' }, { a: '#17795a', b: '#f5ffe0' }), K('dice5', 'dice', 'Solid gold', 'legendary', { level: 35 }, { a: '#d9a520', b: '#3a2600' }),
  K('cue0', 'cue', 'House cue', 'common', {}, { a: '#d9b27a', b: '#4a2a18' }), K('cue1', 'cue', 'Rosewood', 'common', { price: 400 }, { a: '#c58b62', b: '#6b1f24' }),
  K('cue2', 'cue', 'Blue note', 'rare', { level: 12 }, { a: '#e5d3ab', b: '#1c4fa0' }), K('cue3', 'cue', 'Viper', 'rare', { week: 1 }, { a: '#e0cf9c', b: '#1f7a3a' }),
  K('cue4', 'cue', 'The Hustler', 'epic', { ach: 'po25' }, { a: '#2a2a30', b: '#b0162c' }), K('cue5', 'cue', 'Ivory and gold', 'legendary', { level: 45 }, { a: '#fff6df', b: '#d6a420' }),
  K('vic0', 'victory', 'Cheer', 'common', {}, { fx: 'cheer' }), K('vic1', 'victory', 'Confetti cannon', 'common', { level: 3 }, { fx: 'confetti' }),
  K('vic2', 'victory', 'Spotlight and fanfare', 'rare', { price: 1500 }, { fx: 'spotlight' }), K('vic3', 'victory', 'It’s raining Maka', 'epic', { level: 20 }, { fx: 'money' }),
  K('vic4', 'victory', 'Gnome dance', 'epic', { week: 1 }, { fx: 'dance' }), K('vic5', 'victory', 'Fireworks', 'legendary', { level: 30 }, { fx: 'fireworks' }),
  K('tun0', 'tune', 'Doorbell', 'common', {}, { n: [[0, 0], [1, -4]] }), K('tun1', 'tune', 'Trumpets', 'common', { level: 2 }, { n: [[0, 0], [1, 0], [2, 0], [3, 5], [5, 9], [7, 12]] }),
  K('tun2', 'tune', 'Smooth', 'common', { price: 250 }, { n: [[0, 0], [1.5, 3], [2, 7], [3.5, 10], [4, 12]] }), K('tun3', 'tune', 'Villain', 'common', { price: 250 }, { n: [[0, 0], [2, 1], [4, 0], [6, -5]] }),
  K('tun4', 'tune', 'Circus', 'rare', { level: 10 }, { n: [[0, 0], [0.5, 7], [1, 4], [1.5, 7], [2, 2], [2.5, 9], [3, 5], [3.5, 9], [4, 12]] }), K('tun5', 'tune', 'Western', 'rare', { ach: 'li10' }, { n: [[0, -5], [1, -2], [1.5, 0], [3, 3], [4, 2], [4.5, -2], [6, -5]] }),
  K('tun6', 'tune', 'Champion', 'epic', { ach: 'da25' }, { n: [[0, 0], [1, 4], [2, 7], [3, 12], [4.5, 7], [5, 12]] }), K('tun7', 'tune', 'Mystery', 'rare', { ach: 'sp5' }, { n: [[0, 0], [1, 3], [2, 6], [3, 9], [4, 6], [5, 12]] }),
  K('tun8', 'tune', 'Lullaby', 'common', { week: 1 }, { n: [[0, 7], [1.5, 2], [2, 5], [4, 4], [5.5, -1], [6, 0]] }), K('tun9', 'tune', 'Royal entrance', 'legendary', { level: 50 }, { n: [[0, 0], [0.5, 0], [1, 0], [1.5, 7], [3, 5], [3.5, 4], [4, 2], [4.5, 12], [6, 7]] }),
];
const cosmetic = (id) => COSMETICS.find((c) => c.id === id) || null;
const DEFAULTS = { back: 'back0', dice: 'dice0', cue: 'cue0', victory: 'vic0', tune: 'tun0' };

// ---------------- the daily wheel ----------------
/** What is on it, clockwise. `w`: how likely. The server picks. */
const WHEEL = [
  { kind: 'maka', n: 25, w: 20 }, { kind: 'xp', n: 50, w: 14 }, { kind: 'maka', n: 50, w: 18 }, { kind: 'cosmetic', n: 1, w: 5 },
  { kind: 'maka', n: 100, w: 14 }, { kind: 'xp', n: 100, w: 10 }, { kind: 'maka', n: 75, w: 14 }, { kind: 'maka', n: 500, w: 2 },
  { kind: 'maka', n: 150, w: 8 }, { kind: 'xp', n: 200, w: 4 }, { kind: 'maka', n: 250, w: 4 }, { kind: 'xp', n: 75, w: 12 },
];

module.exports = { MAX_LEVEL, xpFor, levelOf, TIERS, tierOf, XP, GAMES, ACHIEVEMENTS, DAILY, WEEKLY, REWARD, RARITY, SLOTS, COSMETICS, cosmetic, DEFAULTS, WHEEL };
