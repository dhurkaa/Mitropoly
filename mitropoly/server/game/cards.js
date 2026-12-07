'use strict';

const { SPACES, money: M } = require('./board');

const n = (i) => SPACES[i].name;

/** Classic Chance deck; destinations use your board's names. */
const CHANCE = [
  { text: `Advance to ${n(39)}.`, kind: 'advance', to: 39 },
  { text: `Advance to GO. Collect ${M(200)}.`, kind: 'advance', to: 0 },
  { text: `Advance to ${n(24)}. If you pass GO, collect ${M(200)}.`, kind: 'advance', to: 24 },
  { text: `Advance to ${n(11)}. If you pass GO, collect ${M(200)}.`, kind: 'advance', to: 11 },
  { text: 'Advance to the nearest Station. If unowned, you may buy it. If owned, pay the owner twice the rent.', kind: 'nearest', group: 'station' },
  { text: 'Advance to the nearest Station. If unowned, you may buy it. If owned, pay the owner twice the rent.', kind: 'nearest', group: 'station' },
  { text: 'Advance to the nearest Utility. If unowned, you may buy it. If owned, throw dice and pay the owner 10× the roll.', kind: 'nearest', group: 'utility' },
  { text: `Bank pays you a dividend of ${M(50)}.`, kind: 'collect', amount: 50 },
  { text: 'Get Out of Jail Free. Keep this card until needed or traded.', kind: 'goojf' },
  { text: 'Go back 3 spaces.', kind: 'back', n: 3 },
  { text: 'Go to Jail. Go directly to Jail, do not pass GO, do not collect.', kind: 'jail' },
  { text: `Make general repairs on all your property: ${M(25)} per house, ${M(100)} per hotel.`, kind: 'repairs', house: 25, hotel: 100 },
  { text: `Speeding fine. Pay ${M(15)}.`, kind: 'pay', amount: 15 },
  { text: `Take a trip to ${n(5)}. If you pass GO, collect ${M(200)}.`, kind: 'advance', to: 5 },
  { text: `You have been elected Chairman of the Board. Pay each player ${M(50)}.`, kind: 'payEach', amount: 50 },
  { text: `Your building loan matures. Collect ${M(150)}.`, kind: 'collect', amount: 150 },
];

/** Classic Community Chest deck. */
const CHEST = [
  { text: `Advance to GO. Collect ${M(200)}.`, kind: 'advance', to: 0 },
  { text: `Bank error in your favour. Collect ${M(200)}.`, kind: 'collect', amount: 200 },
  { text: `Doctor's fee. Pay ${M(50)}.`, kind: 'pay', amount: 50 },
  { text: `From sale of stock you get ${M(50)}.`, kind: 'collect', amount: 50 },
  { text: 'Get Out of Jail Free. Keep this card until needed or traded.', kind: 'goojf' },
  { text: 'Go to Jail. Go directly to Jail, do not pass GO, do not collect.', kind: 'jail' },
  { text: `Holiday fund matures. Collect ${M(100)}.`, kind: 'collect', amount: 100 },
  { text: `Income tax refund. Collect ${M(20)}.`, kind: 'collect', amount: 20 },
  { text: `It is your birthday. Collect ${M(10)} from every player.`, kind: 'collectEach', amount: 10 },
  { text: `Life insurance matures. Collect ${M(100)}.`, kind: 'collect', amount: 100 },
  { text: `Pay hospital fees of ${M(100)}.`, kind: 'pay', amount: 100 },
  { text: `Pay school fees of ${M(50)}.`, kind: 'pay', amount: 50 },
  { text: `Receive ${M(25)} consultancy fee.`, kind: 'collect', amount: 25 },
  { text: `You are assessed for street repairs: ${M(40)} per house, ${M(115)} per hotel.`, kind: 'repairs', house: 40, hotel: 115 },
  { text: `You have won second prize in a beauty contest. Collect ${M(10)}.`, kind: 'collect', amount: 10 },
  { text: `You inherit ${M(100)}.`, kind: 'collect', amount: 100 },
];

module.exports = { CHANCE, CHEST };
