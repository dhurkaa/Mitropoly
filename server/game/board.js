'use strict';

/**
 * Board definition — the single source of truth for names, prices and rents.
 * Sent to clients on join so the 3D board and HUD always match the server.
 *
 * Everything here is our own: the layout, the invented Mitrovica names and the price table. To rename
 * a space, change its `name`; the game's own name is in names.js. docs/GAME_DESIGN.md says how the
 * numbers were balanced.
 */

const NAMES = require('./names');
const GAME_TITLE = NAMES.tycoon;
const CURRENCY = 'Maka';
/** "1500 Maka" — every amount in the game goes through this. */
const money = (n) => `${n} ${CURRENCY}`;
const STARTING_CASH = 2000;
const GO_SALARY = 250;
const JAIL_FINE = 75;
const JAIL_INDEX = 10;
const MAX_HOUSES = 36;
const MAX_VILLAS = 14;
/** In hundredths of the price: what a mortgage pays, what taking it back costs, and the fee when a mortgaged property changes hands. */
const MORTGAGE = { value: 60, redeem: 66, transfer: 6 };

const GROUPS = {
  copper:    { label: 'Copper',    color: '#b4602c', houseCost: 65 },
  teal:      { label: 'Teal',      color: '#2fb3ab', houseCost: 75 },
  violet:    { label: 'Violet',    color: '#9457cf', houseCost: 125 },
  orange:    { label: 'Orange',    color: '#f28a1e', houseCost: 140 },
  raspberry: { label: 'Raspberry', color: '#d4326a', houseCost: 190 },
  lime:      { label: 'Lime',      color: '#a3c42a', houseCost: 205 },
  forest:    { label: 'Forest',    color: '#2c7a4b', houseCost: 255 },
  night:     { label: 'Night',     color: '#2b3f8f', houseCost: 275 },
  station:   { label: 'Station',   color: '#3b3f4a' },
  utility:   { label: 'Utility',   color: '#8a8f9c' },
};

const street = (name, group, price, rent) => ({ type: 'street', name, group, price, rent });
const station = (name, icon) => ({ type: 'station', name, group: 'station', price: 260, icon });
const utility = (name, icon) => ({ type: 'utility', name, group: 'utility', price: 195, icon });
const fati = () => ({ type: 'fati', name: 'FATI' });
const kasa = () => ({ type: 'kasa', name: 'KASA E LAGJES' });

const SPACES = [
  { type: 'payday', name: 'PAYDAY' },
  street('Rruga e Bukës', 'copper', 75, [4, 16, 45, 125, 220, 335]),
  street('Ura e Vogël', 'copper', 85, [6, 27, 80, 235, 410, 585]),
  fati(),
  street('Rruga e Peshkatarëve', 'teal', 125, [8, 38, 115, 345, 515, 710]),
  street('Mulliri i Vjetër', 'teal', 130, [9, 42, 125, 360, 540, 735]),
  station('Treni i Minierës', '🚂'),
  street('Parku i Lumit', 'teal', 155, [11, 54, 140, 405, 595, 805]),
  { type: 'tax', name: 'TATIMI', amount: 240 },
  kasa(),
  { type: 'jail', name: 'STACIONI / Vetëm vizitë' },
  street('Lagjja e Minatorëve', 'violet', 180, [13, 64, 195, 590, 815, 985]),
  street('Sokaku i Qelqit', 'violet', 190, [14, 70, 205, 610, 840, 1010]),
  utility('Rryma e Lagjes', '💡'),
  street('Kodra e Erës', 'violet', 215, [17, 82, 245, 670, 930, 1190]),
  fati(),
  station('Autobusi i Natës', '🚌'),
  street('Pazari i Shtunës', 'orange', 235, [18, 92, 260, 725, 985, 1255]),
  street('Rruga e Furrtarëve', 'orange', 245, [20, 97, 275, 750, 1015, 1285]),
  street('Kafja e Vjetër', 'orange', 265, [22, 108, 300, 805, 1070, 1340]),
  { type: 'cafe', name: 'PUSHIM KAFE' },
  street('Sheshi i Tregut', 'raspberry', 290, [24, 118, 330, 925, 1160, 1395]),
  street('Rruga e Këpucarëve', 'raspberry', 295, [25, 122, 345, 945, 1185, 1420]),
  street('Oborri i Shkollës', 'raspberry', 325, [28, 136, 405, 1010, 1240, 1475]),
  station('Taksi te Ura', '🚕'),
  kasa(),
  street('Kopshti i Mollëve', 'lime', 345, [30, 146, 440, 1065, 1295, 1530]),
  utility('Uji i Burimit', '🚰'),
  street('Rruga e Bletëve', 'lime', 355, [31, 152, 455, 1090, 1325, 1560]),
  street('Fusha e Topit', 'lime', 375, [33, 164, 485, 1140, 1370, 1610]),
  { type: 'police', name: 'KONTROLL POLICIE' },
  street('Pisha e Madhe', 'forest', 395, [35, 172, 515, 1195, 1455, 1690]),
  kasa(),
  street('Rruga e Çezmës', 'forest', 405, [36, 178, 535, 1220, 1485, 1720]),
  street('Vila mbi Kodër', 'forest', 430, [39, 205, 610, 1345, 1610, 1875]),
  { type: 'tax', name: 'GJOBA', amount: 135 },
  station('Kombi i Fshatit', '🚐'),
  fati(),
  street('Bulevardi i Dritave', 'night', 465, [46, 230, 665, 1460, 1735, 2010]),
  street('Kulla e Sahatit', 'night', 540, [66, 270, 810, 1850, 2260, 2660]),
].map((s, index) => ({ ...s, index }));

const STATION_RENT = [0, 35, 70, 135, 265];
const UTILITY_MULT = [0, 5, 13];
/** The card that sends you to a utility: this many times the throw, whoever owns the other one. */
const UTILITY_CARD_TIMES = 13;

const OWNABLE = new Set(['street', 'station', 'utility']);
const isOwnable = (i) => OWNABLE.has(SPACES[i].type);

/** Indices of every space in a group, precomputed. */
const GROUP_MEMBERS = Object.keys(GROUPS).reduce((acc, g) => {
  acc[g] = SPACES.filter((s) => s.group === g).map((s) => s.index);
  return acc;
}, {});

/** Display label that disambiguates duplicate names (e.g. "Ura (Teal)"). */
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
  MAX_VILLAS,
  MORTGAGE,
  GROUPS,
  SPACES,
  STATION_RENT,
  UTILITY_MULT,
  UTILITY_CARD_TIMES,
  GROUP_MEMBERS,
  isOwnable,
  label,
};
