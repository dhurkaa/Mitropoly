'use strict';

/**
 * Custom Mitro Tycoon boards.
 *
 * The layout is fixed (where the streets, stations, utilities, taxes, cards and corners are, and
 * which colour group each street belongs to); a board fills it in:
 *
 *   {
 *     v: 2,
 *     name: 'MITRO TYCOON (Mitrovica)',   // how it's listed
 *     title: 'MITRO TYCOON',              // across the middle of the board
 *     logo: null | 'data:image/...',   // optional picture in the middle
 *     currency: 'Maka', goSalary: 250, background: '#f3e7cf',
 *     groups: { copper: { color, houseCost }, … },         // the 8 colour groups
 *     spaces: [40 × { name, photo?, price?, rent?, icon?, amount? }],  // index = place on the board
 *     stationRent: [35, 70, 135, 265], utilityMult: [5, 13],
 *     fati: [18 × { text, amount?, house?, villa? }], kasa: [18 × …],
 *   }
 *
 * A card keeps what it does; only its wording and, on money cards, the amounts change. The
 * placeholders for the text are listed in cards.js.
 *
 * Boards saved before the layout changed (v 1) are moved over by position: the first street stays
 * the first street. Their names, prices, rents, colours and pictures are kept; the corners, the card
 * spaces and the card texts are the new ones, because the old cards did other things.
 *
 * compile(spec) turns a board into what the rules engine and the browser use (see board.js).
 * validate(spec) is run by the editor, again on save and again when a game starts.
 */

const NAMES = require('./names');
const B = require('./board');
const { FATI, KASA } = require('./cards');

const LIMITS = { name: 24, title: 24, currency: 12, value: 99999, image: 200 * 1024, total: 2 * 1024 * 1024, cardText: 160 };
const STREET_GROUPS = ['copper', 'teal', 'violet', 'orange', 'raspberry', 'lime', 'forest', 'night'];
const ICONS = ['🚉', '🚂', '🚌', '🚕', '🚐', '✈️', '⛴️', '🚲', '🛺', '💡', '🚰', '📡', '🔥', '🍺', '☕', '🎰', '🏟️'];
/** Where everything is: type and group per space (from the built-in board). */
const LAYOUT = B.SPACES.map((s) => ({ type: s.type, group: s.group || null }));
const STREETS = LAYOUT.map((s, i) => (s.type === 'street' ? i : -1)).filter((i) => i >= 0);
const STATIONS = LAYOUT.map((s, i) => (s.type === 'station' ? i : -1)).filter((i) => i >= 0);
const UTILITIES = LAYOUT.map((s, i) => (s.type === 'utility' ? i : -1)).filter((i) => i >= 0);
const TAXES = LAYOUT.map((s, i) => (s.type === 'tax' ? i : -1)).filter((i) => i >= 0);
const CORNERS = { payday: 0, jail: 10, cafe: 20, police: 30 };
const MONEY_KINDS = new Set(['collect', 'pay', 'payEach', 'collectEach']);

const clone = (x) => JSON.parse(JSON.stringify(x));

/** The part of a card that a board may change. */
function cardTemplate({ text, amount, house, villa }) {
  return { text, ...(amount !== undefined ? { amount } : {}), ...(house !== undefined ? { house, villa } : {}) };
}

/** The built-in board (invented Mitrovica names, Maka) as a board spec. */
function tycoon() {
  return {
    v: 2,
    name: NAMES.tycoon,
    title: B.GAME_TITLE,
    logo: null,
    currency: B.CURRENCY,
    goSalary: B.GO_SALARY,
    background: '#f3e7cf',
    groups: Object.fromEntries(STREET_GROUPS.map((g) => [g, { color: B.GROUPS[g].color, houseCost: B.GROUPS[g].houseCost }])),
    spaces: B.SPACES.map((s) => {
      const out = { name: s.name };
      if (s.type === 'street') Object.assign(out, { price: s.price, rent: [...s.rent], photo: null });
      if (s.type === 'station') Object.assign(out, { price: s.price, icon: s.icon });
      if (s.type === 'utility') Object.assign(out, { price: s.price, icon: s.icon });
      if (s.type === 'tax') out.amount = s.amount;
      return out;
    }),
    stationRent: B.STATION_RENT.slice(1),
    utilityMult: B.UTILITY_MULT.slice(1),
    fati: FATI.map(cardTemplate),
    kasa: KASA.map(cardTemplate),
  };
}

const VILLAGE_NAMES = {
  streets: ['Pebble Lane', 'Teapot Row', 'Ferry Steps', 'Lantern Street', 'Clover Hill', 'Windmill Road', 'Button Alley', 'Copper Yard',
    'Orchard Walk', 'Fiddler Green', 'Honey Street', 'Anchor Street', 'Walnut Square', 'Drum Corner', 'Meadow Gate', 'Feather Lane',
    'Starling Road', 'Juniper Court', 'Sailmaker Street', 'Thistle Gardens', 'Moonlight Terrace', 'Lighthouse Point'],
  stations: ['Milk Train', 'Night Bus', 'Harbour Tram', 'Hill Taxi'],
  utilities: ['Old Windmill', 'Village Well'],
};

/** The same prices and rents on an English village. */
function village() {
  const b = tycoon();
  b.name = 'The Village';
  b.title = 'THE VILLAGE';
  b.currency = 'Coins';
  b.background = '#dfead6';
  STREETS.forEach((i, k) => { b.spaces[i].name = VILLAGE_NAMES.streets[k]; });
  STATIONS.forEach((i, k) => { b.spaces[i].name = VILLAGE_NAMES.stations[k]; });
  UTILITIES.forEach((i, k) => { b.spaces[i].name = VILLAGE_NAMES.utilities[k]; });
  return b;
}

/** The usual values, placeholder names ("Street 1"…) to fill in. */
function blank() {
  const b = tycoon();
  b.name = 'My board';
  b.title = 'MY BOARD';
  b.currency = 'Coins';
  STREETS.forEach((i, k) => { b.spaces[i].name = `Street ${k + 1}`; });
  STATIONS.forEach((i, k) => { b.spaces[i].name = `Station ${k + 1}`; });
  UTILITIES.forEach((i, k) => { b.spaces[i].name = `Utility ${k + 1}`; });
  return b;
}

const TEMPLATES = {
  tycoon: { name: NAMES.tycoon, make: tycoon },
  village: { name: 'The Village', make: village },
  blank: { name: 'Blank', make: blank },
};
const template = (id) => (TEMPLATES[id] ? TEMPLATES[id].make() : null);

// ---------------- cleaning and checking ----------------
/** Names are plain text: no tags, no control characters, single spaces. */
function cleanText(v, max) {
  return String(v ?? '').replace(/<[^>]*>?/g, '').replace(/[<>]/g, '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max + 50);
}
const IMG_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const isInt = (v) => Number.isInteger(v);
const imageBytes = (s) => (s ? Math.floor(((s.length - s.indexOf(',') - 1) * 3) / 4) : 0);
const isColor = (v) => /^#[0-9a-fA-F]{6}$/.test(String(v || ''));

// Where things were on boards saved before the layout changed (v 1), in the order they come.
const V1 = {
  street: [1, 3, 6, 8, 9, 11, 13, 14, 16, 18, 19, 21, 23, 24, 26, 27, 29, 31, 32, 34, 37, 39], station: [5, 15, 25, 35], utility: [12, 28], tax: [4, 38],
  groups: ['brown', 'lightblue', 'pink', 'orange', 'red', 'yellow', 'green', 'darkblue'],
};
/** An old board on the new layout (see the top of this file). */
function fromV1(src) {
  const out = { ...src, v: 2, spaces: [], groups: {} };
  const old = Array.isArray(src.spaces) ? src.spaces : [];
  Object.entries({ street: STREETS, station: STATIONS, utility: UTILITIES, tax: TAXES }).forEach(([type, now]) => now.forEach((i, k) => { out.spaces[i] = old[V1[type][k]]; }));
  V1.groups.forEach((g, k) => { if (src.groups && src.groups[g]) out.groups[STREET_GROUPS[k]] = src.groups[g]; });
  return out;
}

/**
 * Bring an untrusted board into shape (types, trimmed text, known keys only). Missing parts come
 * from the built-in board so an old or partial file still loads; validate() then says what's
 * wrong with what's left.
 */
function normalize(input) {
  const base = tycoon();
  let src = input && typeof input === 'object' ? input : {};
  if (src.v === 1) src = fromV1(src);
  const num = (v, d) => (v === '' || v === null || v === undefined ? d : Number(v));
  const out = {
    v: 2,
    name: cleanText(src.name ?? base.name, LIMITS.name),
    title: cleanText(src.title ?? base.title, LIMITS.title),
    logo: typeof src.logo === 'string' && src.logo ? src.logo : null,
    currency: cleanText(src.currency ?? base.currency, LIMITS.currency),
    goSalary: num(src.goSalary, base.goSalary),
    background: isColor(src.background) ? src.background : base.background,
    groups: {},
    spaces: [],
    stationRent: Array.isArray(src.stationRent) ? src.stationRent.slice(0, 4).map((v) => num(v, NaN)) : base.stationRent,
    utilityMult: Array.isArray(src.utilityMult) ? src.utilityMult.slice(0, 2).map((v) => num(v, NaN)) : base.utilityMult,
    fati: [],
    kasa: [],
  };
  STREET_GROUPS.forEach((g) => {
    const s = (src.groups && src.groups[g]) || {};
    out.groups[g] = { color: isColor(s.color) ? s.color.toLowerCase() : base.groups[g].color, houseCost: num(s.houseCost, base.groups[g].houseCost) };
  });
  LAYOUT.forEach((l, i) => {
    const s = (Array.isArray(src.spaces) && src.spaces[i]) || {};
    const b = base.spaces[i];
    const sp = { name: cleanText(s.name ?? b.name, LIMITS.name) };
    if (l.type === 'street') {
      sp.price = num(s.price, b.price);
      sp.rent = Array.isArray(s.rent) ? s.rent.slice(0, 6).map((v) => num(v, NaN)) : [...b.rent];
      sp.photo = typeof s.photo === 'string' && s.photo ? s.photo : null;
    }
    if (l.type === 'station' || l.type === 'utility') {
      sp.price = num(s.price, b.price);
      sp.icon = ICONS.includes(s.icon) ? s.icon : b.icon;
    }
    if (l.type === 'tax') sp.amount = num(s.amount, b.amount);
    out.spaces.push(sp);
  });
  ['fati', 'kasa'].forEach((deck) => {
    const defs = deck === 'fati' ? FATI : KASA;
    defs.forEach((def, k) => {
      const s = (Array.isArray(src[deck]) && src[deck][k]) || {};
      const b = base[deck][k];
      const c = { text: cleanText(s.text ?? b.text, LIMITS.cardText) };
      if (b.amount !== undefined) c.amount = num(s.amount, b.amount);
      if (b.house !== undefined) { c.house = num(s.house, b.house); c.villa = num(s.villa, b.villa); }
      out[deck].push(c);
    });
  });
  return out;
}

/**
 * Everything wrong with a (normalized) board, as [{ path, msg }]. Empty: it's valid.
 * Paths point at the editor field: "spaces.3.name", "groups.teal.houseCost", "fati.7.amount", …
 */
function validate(b) {
  const errs = [];
  const err = (path, msg) => errs.push({ path, msg });
  const text = (path, v, max, what) => {
    if (!v) err(path, `${what} can't be empty`);
    else if (v.length > max) err(path, `${what} is too long (${max} characters at most)`);
  };
  const value = (path, v, what, { min = 0 } = {}) => {
    if (!isInt(v)) err(path, `${what} must be a whole number`);
    else if (v < min) err(path, `${what} can't be ${min > 0 ? `less than ${min}` : 'negative'}`);
    else if (v > LIMITS.value) err(path, `${what} can't be more than ${LIMITS.value.toLocaleString('en-US')}`);
  };
  text('name', b.name, LIMITS.name, 'The board name');
  text('title', b.title, LIMITS.title, 'The title');
  text('currency', b.currency, LIMITS.currency, 'The currency');
  value('goSalary', b.goSalary, 'The salary');
  STREET_GROUPS.forEach((g) => value(`groups.${g}.houseCost`, b.groups[g].houseCost, 'A house', { min: 1 }));
  const seen = new Map();
  LAYOUT.forEach((l, i) => {
    const s = b.spaces[i];
    const what = l.type === 'street' ? 'A street name' : l.type === 'station' ? 'A station name' : l.type === 'utility' ? 'A utility name' : 'A name';
    text(`spaces.${i}.name`, s.name, LIMITS.name, what);
    if (['street', 'station', 'utility'].includes(l.type) && s.name) {
      const key = s.name.toLowerCase();
      if (seen.has(key)) err(`spaces.${i}.name`, `"${s.name}" is used twice (also space ${seen.get(key)})`);
      else seen.set(key, i);
    }
    if (s.price !== undefined) value(`spaces.${i}.price`, s.price, 'A price', { min: 1 });
    if (l.type === 'street') {
      if (s.rent.length !== 6) err(`spaces.${i}.rent`, 'A street needs 6 rents: base, 1–4 houses, villa');
      s.rent.forEach((r, k) => value(`spaces.${i}.rent.${k}`, r, 'A rent'));
      if (s.rent.every(isInt) && s.rent.some((r, k) => k > 0 && r <= s.rent[k - 1])) err(`spaces.${i}.rent`, 'Rents must go up with every house (base < 1 house < … < villa)');
    }
    if (l.type === 'tax') value(`spaces.${i}.amount`, s.amount, 'A tax');
  });
  if (b.stationRent.length !== 4) err('stationRent', 'Station rent needs 4 values (1–4 stations owned)');
  b.stationRent.forEach((v, k) => value(`stationRent.${k}`, v, 'A station rent'));
  if (b.stationRent.every(isInt) && b.stationRent.some((v, k) => k > 0 && v <= b.stationRent[k - 1])) err('stationRent', 'Station rent must go up with every station owned');
  if (b.utilityMult.length !== 2) err('utilityMult', 'Utilities need 2 multipliers (1 or 2 owned)');
  b.utilityMult.forEach((v, k) => value(`utilityMult.${k}`, v, 'A utility multiplier', { min: 1 }));
  if (b.utilityMult.every(isInt) && b.utilityMult[1] <= b.utilityMult[0]) err('utilityMult', 'Owning both utilities must multiply by more');
  ['fati', 'kasa'].forEach((deck) => b[deck].forEach((c, k) => {
    text(`${deck}.${k}.text`, c.text, LIMITS.cardText, 'Card text');
    ['amount', 'house', 'villa'].forEach((f) => { if (c[f] !== undefined) value(`${deck}.${k}.${f}`, c[f], 'An amount'); });
  }));
  // Pictures: JPG / PNG / WebP data, 200 KB each, 2 MB for the whole board.
  let total = 0;
  const image = (path, v) => {
    if (!v) return;
    if (!IMG_RE.test(v)) { err(path, 'Pictures must be JPG, PNG or WebP'); return; }
    const n = imageBytes(v);
    total += n;
    if (n > LIMITS.image) err(path, `That picture is ${Math.round(n / 1024)} KB (200 KB at most)`);
  };
  image('logo', b.logo);
  STREETS.forEach((i) => image(`spaces.${i}.photo`, b.spaces[i].photo));
  if (total > LIMITS.total) err('logo', `The pictures add up to ${Math.round(total / 1024)} KB (2 MB at most for a board)`);
  return errs;
}

/** normalize + validate: { board, errors }. */
function check(input) {
  const board = normalize(input);
  return { board, errors: validate(board) };
}

// ---------------- what the engine and the browser use ----------------
function fillText(text, b, card = {}) {
  const money = (n) => `${n} ${b.currency}`;
  return text
    .replace(/\{payday\}/g, b.spaces[CORNERS.payday].name)
    .replace(/\{group:(\w+)\}/g, (m, g) => (B.GROUPS[g] ? B.GROUPS[g].label.toLowerCase() : m))
    .replace(/\{times\}/g, B.UTILITY_CARD_TIMES)
    .replace(/\{jail\}/g, b.spaces[CORNERS.jail].name.split('/')[0].trim())
    .replace(/\{property:(\d{1,2})\}/g, (m, n) => (b.spaces[Number(n)] ? b.spaces[Number(n)].name : m))
    .replace(/\{amount\}/g, money(card.amount ?? 0))
    .replace(/\{house\}/g, money(card.house ?? 0))
    .replace(/\{villa\}/g, money(card.villa ?? 0))
    .replace(/\{salary\}/g, money(b.goSalary))
    .replace(/\{currency\}/g, b.currency);
}

/** A deck is called what its first space is called on this board. */
const deckName = (b, type) => b.spaces[LAYOUT.findIndex((l) => l.type === type)].name;

/**
 * A (valid) board in the shape of board.js: SPACES, GROUPS, GROUP_MEMBERS, rents, decks with the
 * card texts filled in, money() in the board's currency, plus `client` for the browser.
 */
function compile(spec) {
  const b = spec;
  const GROUPS = {};
  STREET_GROUPS.forEach((g) => { GROUPS[g] = { label: B.GROUPS[g].label, color: b.groups[g].color, houseCost: b.groups[g].houseCost }; });
  GROUPS.station = { ...B.GROUPS.station };
  GROUPS.utility = { ...B.GROUPS.utility };
  const SPACES = LAYOUT.map((l, index) => {
    const s = b.spaces[index];
    const out = { type: l.type, name: s.name, index };
    if (l.group) out.group = l.group;
    if (s.price !== undefined) out.price = s.price;
    if (l.type === 'street') out.rent = [...s.rent];
    if (l.type === 'tax') out.amount = s.amount;
    if (s.icon) out.icon = s.icon;
    if (s.photo) out.photo = true; // the picture itself travels once, in client.photos
    return out;
  });
  const GROUP_MEMBERS = Object.keys(GROUPS).reduce((acc, g) => { acc[g] = SPACES.filter((s) => s.group === g).map((s) => s.index); return acc; }, {});
  const counts = SPACES.reduce((acc, s) => ((acc[s.name] = (acc[s.name] || 0) + 1), acc), {});
  const deck = (defs, texts) => defs.map((def, k) => {
    const c = { ...def, ...(texts[k].amount !== undefined ? { amount: texts[k].amount } : {}), ...(texts[k].house !== undefined ? { house: texts[k].house, villa: texts[k].villa } : {}) };
    c.text = fillText(texts[k].text, b, c);
    return c;
  });
  const money = (n) => `${n} ${b.currency}`;
  const compiled = {
    GAME_TITLE: b.title,
    CURRENCY: b.currency,
    money,
    STARTING_CASH: B.STARTING_CASH,
    GO_SALARY: b.goSalary,
    JAIL_FINE: B.JAIL_FINE,
    JAIL_INDEX: B.JAIL_INDEX,
    MAX_HOUSES: B.MAX_HOUSES,
    MAX_VILLAS: B.MAX_VILLAS,
    MORTGAGE: B.MORTGAGE,
    UTILITY_CARD_TIMES: B.UTILITY_CARD_TIMES,
    DECKS: { fati: deckName(b, 'fati'), kasa: deckName(b, 'kasa') },
    GROUPS,
    SPACES,
    STATION_RENT: [0, ...b.stationRent],
    UTILITY_MULT: [0, ...b.utilityMult],
    GROUP_MEMBERS,
    isOwnable: (i) => ['street', 'station', 'utility'].includes(SPACES[i] && SPACES[i].type),
    label: (i) => (counts[SPACES[i].name] > 1 && SPACES[i].group ? `${SPACES[i].name} (${GROUPS[SPACES[i].group].label})` : SPACES[i].name),
    FATI: deck(FATI, b.fati),
    KASA: deck(KASA, b.kasa),
  };
  compiled.client = {
    name: b.name,
    title: b.title,
    currency: b.currency,
    goSalary: b.goSalary,
    background: b.background,
    logo: b.logo,
    photos: Object.fromEntries(STREETS.filter((i) => b.spaces[i].photo).map((i) => [i, b.spaces[i].photo])),
    spaces: SPACES,
    groups: GROUPS,
    groupMembers: GROUP_MEMBERS,
    stationRent: compiled.STATION_RENT,
    utilityMult: compiled.UTILITY_MULT,
    jailFine: B.JAIL_FINE,
    mortgage: B.MORTGAGE,
    decks: compiled.DECKS,
  };
  return compiled;
}

const DEFAULT = compile(tycoon());

module.exports = {
  LIMITS, ICONS, LAYOUT, STREETS, STATIONS, UTILITIES, TAXES, CORNERS, STREET_GROUPS, MONEY_KINDS, TEMPLATES,
  template, tycoon, village, blank, normalize, validate, check, compile, fillText, cleanText, DEFAULT, clone,
};
