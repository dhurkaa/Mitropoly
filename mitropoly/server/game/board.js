'use strict';

/**
 * Board definition — the single source of truth for names, prices and rents.
 * Sent to clients on join so the 3D board and HUD always match the server.
 *
 * To rename a space, change its `name` here. Prices/rents are the classic values.
 */

const GAME_TITLE = 'MITROPOLY';
const CURRENCY = 'Maka';
/** "1500 Maka" — every amount in the game goes through this. */
const money = (n) => `${n} ${CURRENCY}`;
const STARTING_CASH = 1500;
const GO_SALARY = 200;
const JAIL_FINE = 50;
const JAIL_INDEX = 10;
const MAX_HOUSES = 32;
const MAX_HOTELS = 12;

const GROUPS = {
  brown:     { label: 'Brown',      color: '#8B4513', houseCost: 50 },
  lightblue: { label: 'Light Blue', color: '#AAE0FA', houseCost: 50 },
  pink:      { label: 'Pink',       color: '#D93A96', houseCost: 100 },
  orange:    { label: 'Orange',     color: '#F7941D', houseCost: 100 },
  red:       { label: 'Red',        color: '#ED1B24', houseCost: 150 },
  yellow:    { label: 'Yellow',     color: '#FEF200', houseCost: 150 },
  green:     { label: 'Green',      color: '#1FB25A', houseCost: 200 },
  darkblue:  { label: 'Dark Blue',  color: '#0072BB', houseCost: 200 },
  station:   { label: 'Station',    color: '#222222' },
  utility:   { label: 'Utility',    color: '#888888' },
};

const street = (name, group, price, rent) => ({ type: 'street', name, group, price, rent });
const station = (name) => ({ type: 'station', name, group: 'station', price: 200 });
const utility = (name) => ({ type: 'utility', name, group: 'utility', price: 150 });

const SPACES = [
  { type: 'go', name: 'GO' },
  street('Garazha e Pallmes', 'brown', 60, [2, 10, 30, 90, 160, 250]),
  { type: 'chest', name: 'Community Chest' },
  street('Vaganica', 'brown', 60, [4, 20, 60, 180, 320, 450]),
  { type: 'tax', name: 'Income Tax', amount: 200 },
  station('Friends'),
  street('Banesa e Denisit', 'lightblue', 100, [6, 30, 90, 270, 400, 550]),
  { type: 'chance', name: 'Chance' },
  street('Shupa e Shoshes', 'lightblue', 100, [6, 30, 90, 270, 400, 550]),
  street('Garazha e Akilit', 'lightblue', 120, [8, 40, 100, 300, 450, 600]),
  { type: 'jail', name: 'Jail / Just Visiting' },
  street('Banesa e Dhurkes', 'pink', 140, [10, 50, 150, 450, 625, 750]),
  utility('Keku'),
  street('Shpija e Akilit', 'pink', 140, [10, 50, 150, 450, 625, 750]),
  street('Shpija e Strelles', 'pink', 160, [12, 60, 180, 500, 700, 900]),
  station('Arena Bar'),
  street('Garazha e Dhurkes', 'orange', 180, [14, 70, 200, 550, 750, 950]),
  { type: 'chest', name: 'Community Chest' },
  street('Shpija e Shoshes', 'orange', 180, [14, 70, 200, 550, 750, 950]),
  street('Te Xhafi', 'orange', 200, [16, 80, 220, 600, 800, 1000]),
  { type: 'parking', name: 'Free Parking' },
  street('Talismini', 'red', 220, [18, 90, 250, 700, 875, 1050]),
  { type: 'chance', name: 'Chance' },
  street('Jetta', 'red', 220, [18, 90, 250, 700, 875, 1050]),
  street('Garazha e Ervinit', 'red', 240, [20, 100, 300, 750, 925, 1100]),
  station('Te Liqeni'),
  street('Tavniku', 'yellow', 260, [22, 110, 330, 800, 975, 1150]),
  street('Gorimahalla', 'yellow', 260, [22, 110, 330, 800, 975, 1150]),
  utility('KRU - Mitrovica'),
  street('Shupkovci', 'yellow', 280, [24, 120, 360, 850, 1025, 1200]),
  { type: 'gotojail', name: 'Go To Jail' },
  street('Mitrometal', 'green', 300, [26, 130, 390, 900, 1100, 1275]),
  street('Te Brojat', 'green', 300, [26, 130, 390, 900, 1100, 1275]),
  { type: 'chest', name: 'Community Chest' },
  street('Arteoni', 'green', 320, [28, 150, 450, 1000, 1200, 1400]),
  station('Shpija e Pallmes'),
  { type: 'chance', name: 'Chance' },
  street('Golf 8', 'darkblue', 350, [35, 175, 500, 1100, 1300, 1500]),
  { type: 'tax', name: 'Luxury Tax', amount: 100 },
  street('Mercedes C220', 'darkblue', 400, [50, 200, 600, 1400, 1700, 2000]),
].map((s, index) => ({ ...s, index }));

const STATION_RENT = [0, 25, 50, 100, 200];
const UTILITY_MULT = [0, 4, 10];

const OWNABLE = new Set(['street', 'station', 'utility']);
const isOwnable = (i) => OWNABLE.has(SPACES[i].type);

/** Indices of every space in a group, precomputed. */
const GROUP_MEMBERS = Object.keys(GROUPS).reduce((acc, g) => {
  acc[g] = SPACES.filter((s) => s.group === g).map((s) => s.index);
  return acc;
}, {});

/** Display label that disambiguates duplicate names (e.g. "Mitrometal (Red)"). */
const NAME_COUNTS = SPACES.reduce((acc, s) => ((acc[s.name] = (acc[s.name] || 0) + 1), acc), {});
const label = (i) => {
  const s = SPACES[i];
  return NAME_COUNTS[s.name] > 1 && s.group ? `${s.name} (${GROUPS[s.group].label})` : s.name;
};

module.exports = {
  GAME_TITLE,
  CURRENCY,
  money,
  STARTING_CASH,
  GO_SALARY,
  JAIL_FINE,
  JAIL_INDEX,
  MAX_HOUSES,
  MAX_HOTELS,
  GROUPS,
  SPACES,
  STATION_RENT,
  UTILITY_MULT,
  GROUP_MEMBERS,
  isOwnable,
  label,
};
