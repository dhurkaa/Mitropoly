'use strict';

/**
 * The two card decks: FATI (luck) and KASA E LAGJES (the neighbourhood's fund). All written for this
 * game. What a card does is fixed (`kind`); a custom board may change its words and amounts.
 *
 * In the text: {payday}, {jail}, {property:N} (the name of space N), {group:orange} (a colour's name),
 * {amount}, {house}, {villa}, {salary}, {currency}. boards.js fills them in for the board in play.
 *
 *   advance (to) · nearest (group) · collect · pay · payEach · collectEach · pass (leave the station
 *   once) · jail · back (n) · forward (n) · repairs (house, villa)
 */

const FATI = [
  { kind: 'advance', to: 39, text: 'Your uncle drops you off at {property:39} and drives away. Move there.' },
  { kind: 'advance', to: 0, text: 'The boss paid early, for once! Go to {payday} and collect {salary}.' },
  { kind: 'nearest', group: 'orange', text: 'Free burek at the bakery: move to the nearest {group:orange} property.' },
  { kind: 'nearest', group: 'station', text: 'Run, the last bus is leaving! Move to the nearest station. If somebody owns it, the ticket costs double.' },
  { kind: 'nearest', group: 'utility', text: 'The lights went out again. Move to the nearest utility. If somebody owns it, throw the dice and pay {times} times the throw.' },
  { kind: 'collect', amount: 150, text: 'Your cousin from Germany sends money: collect {amount}.' },
  { kind: 'collect', amount: 65, text: 'Your homemade ajvar sold out before noon. Collect {amount}.' },
  { kind: 'collect', amount: 90, text: 'You sang at a wedding and nobody asked you to stop. Collect {amount}.' },
  { kind: 'pay', amount: 50, text: 'You parked on the pavement: pay {amount}.' },
  { kind: 'pay', amount: 30, text: 'You bet that the cat would catch the mouse. They are friends now. Pay {amount}.' },
  { kind: 'pay', amount: 110, text: 'Your phone fell off the bridge while you were filming the river. Pay {amount}.' },
  { kind: 'payEach', amount: 40, text: 'Your team won and you shouted "coffee is on me!". Pay each player {amount}.' },
  { kind: 'collectEach', amount: 25, text: 'You are the only one who knows the Wi-Fi password. Every player gives you {amount}.' },
  { kind: 'pass', text: 'Your old classmate works at the front desk. Keep this card: it gets you out of {jail} once. You may trade it.' },
  { kind: 'jail', text: 'You argued with the referee. The referee is also a policeman. Off to {jail}, with no pay on the way.' },
  { kind: 'back', n: 4, text: 'You left the stove on! Hurry back 4 spaces.' },
  { kind: 'repairs', house: 35, villa: 130, text: 'The wind took your roof tiles to the next village. Pay {house} for each house and {villa} for each villa.' },
  { kind: 'forward', n: 2, text: 'Somebody holds the door open for you, much too early. Jog 2 spaces forward.' },
];

const KASA = [
  { kind: 'advance', to: 20, text: 'The whole neighbourhood is having coffee without you. Go to {property:20}. If you pass {payday}, collect {salary}.' },
  { kind: 'collect', amount: 180, text: 'The fund was counted twice and there is money left over. Nobody knows why. Collect {amount}.' },
  { kind: 'collect', amount: 120, text: 'You are the tavëll champion of the street. Collect {amount}.' },
  { kind: 'collect', amount: 75, text: 'You carried a washing machine to the fifth floor. Collect {amount} and a cold drink.' },
  { kind: 'collect', amount: 45, text: 'You took back every empty bottle in the building. Collect {amount}.' },
  { kind: 'collect', amount: 30, text: 'You found a note in last winter’s jacket. Collect {amount}.' },
  { kind: 'collect', amount: 95, text: 'Your grandmother pushed something into your pocket and told nobody. Collect {amount}.' },
  { kind: 'collectEach', amount: 20, text: 'You got engaged! Every player puts {amount} in the envelope.' },
  { kind: 'pay', amount: 85, text: 'Three weddings in one weekend. Three envelopes. Pay {amount}.' },
  { kind: 'pay', amount: 55, text: 'New lamps for the stairs, and it is your turn. Pay {amount}.' },
  { kind: 'pay', amount: 120, text: 'The lift is stuck again and you were the last one in it. Pay {amount}.' },
  { kind: 'pay', amount: 35, text: 'Your free kick was perfect, and so was the window. Pay {amount}.' },
  { kind: 'payEach', amount: 15, text: 'You lost the bet: ice cream for everybody. Pay each player {amount}.' },
  { kind: 'pass', text: 'The neighbours signed a letter saying you are a good person. Keep this card: it gets you out of {jail} once. You may trade it.' },
  { kind: 'jail', text: 'Çifteli practice at three in the morning. The neighbours called. You are taken to {jail}, with no pay on the way.' },
  { kind: 'repairs', house: 45, villa: 145, text: 'The street is being painted and everyone pays for their own walls: {house} for each house, {villa} for each villa.' },
  { kind: 'nearest', group: 'teal', text: 'Fishing trip! Carry the rods to the nearest {group:teal} property.' },
  { kind: 'advance', to: 0, text: 'Your car would not start, so the neighbours pushed it all the way to {payday}. Collect {salary}.' },
];

module.exports = { FATI, KASA };
