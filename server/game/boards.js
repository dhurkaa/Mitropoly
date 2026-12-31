'use strict';

/**
 * Custom Monopoly boards.
 *
 * The layout is fixed (where the streets, stations, utilities, taxes, cards and corners are, and
 * which colour group each street belongs to); a board fills it in:
 *
 *   {
 *     v: 1,
 *     name: 'MITROPOLY (Mitrovica)',   // how it's listed
 *     title: 'MITROPOLY',              // across the middle of the board
 *     logo: null | 'data:image/...',   // optional picture in the middle
 *     currency: 'Maka', goSalary: 200, background: '#bfdcc5',
 *     groups: { brown: { color, houseCost }, … },          // the 8 colour groups
 *     spaces: [40 × { name, photo?, price?, rent?, icon?, amount? }],  // index = place on the board
 *     stationRent: [25, 50, 100, 200], utilityMult: [4, 10],
 *     chance: [16 × { text, amount?, house?, hotel? }], chest: [16 × …],
 *   }
 *
 * A card keeps its action (advance to GO, go to jail, pay, …); only its wording and, on money
 * cards, the amounts change. Placeholders in the text: {GO}, {jail}, {property:N} (any space's
 * name), {amount}, {house}, {hotel}, {salary} (the GO salary), {currency}.
 *
 * compile(spec) turns a board into what the rules engine and the browser use (see board.js).
 * validate(spec) is run by the editor, again on save and again when a game starts.
 */

const B = require('./board');
const { CHANCE, CHEST } = require('./cards');

const LIMITS = { name: 24, title: 24, currency: 12, value: 99999, image: 200 * 1024, total: 2 * 1024 * 1024, cardText: 160 };
const STREET_GROUPS = ['brown', 'lightblue', 'pink', 'orange', 'red', 'yellow', 'green', 'darkblue'];
const ICONS = ['🚉', '🚂', '🚌', '🚕', '✈️', '⛴️', '🚲', '🛺', '💡', '🚰', '📡', '🔥', '🍺', '☕', '🎰', '🏟️'];
/** Where everything is: type and group per space (from the built-in board). */
const LAYOUT = B.SPACES.map((s) => ({ type: s.type, group: s.group || null }));
const STREETS = LAYOUT.map((s, i) => (s.type === 'street' ? i : -1)).filter((i) => i >= 0);
const STATIONS = LAYOUT.map((s, i) => (s.type === 'station' ? i : -1)).filter((i) => i >= 0);
const UTILITIES = LAYOUT.map((s, i) => (s.type === 'utility' ? i : -1)).filter((i) => i >= 0);
const TAXES = LAYOUT.map((s, i) => (s.type === 'tax' ? i : -1)).filter((i) => i >= 0);
const CORNERS = { go: 0, jail: 10, parking: 20, gotojail: 30 };
const MONEY_KINDS = new Set(['collect', 'pay', 'payEach', 'collectEach']);

const clone = (x) => JSON.parse(JSON.stringify(x));

/** Card wording with placeholders, from the built-in decks (destinations and amounts as tags). */
function cardTemplate(card) {
  const t = { advance: card.to === 0 ? 'Advance to {GO}. Collect {salary}.' : `Advance to {property:${card.to}}.${card.to === 39 ? '' : ' If you pass {GO}, collect {salary}.'}` }[card.kind];
  let text = t || card.text;
  if (card.kind === 'advance' && card.to === 5) text = 'Take a trip to {property:5}. If you pass {GO}, collect {salary}.';
  if (card.amount !== undefined) text = text.replace(`${card.amount} Maka`, '{amount}');
  if (card.kind === 'repairs') text = text.replace(`${card.house} Maka`, '{house}').replace(`${card.hotel} Maka`, '{hotel}');
  if (card.kind === 'jail') text = 'Go to {jail}. Go directly to {jail}, do not pass {GO}, do not collect.';
  const out = { text };
  if (card.amount !== undefined) out.amount = card.amount;
  if (card.kind === 'repairs') { out.house = card.house; out.hotel = card.hotel; }
  return out;
}

/** The built-in MITROPOLY board (Mitrovica names, Maka) as a board spec. */
function mitropoly() {
  return {
    v: 1,
    name: 'MITROPOLY (Mitrovica)',
    title: B.GAME_TITLE,
    logo: null,
    currency: B.CURRENCY,
    goSalary: B.GO_SALARY,
    background: '#bfdcc5',
    groups: Object.fromEntries(STREET_GROUPS.map((g) => [g, { color: B.GROUPS[g].color, houseCost: B.GROUPS[g].houseCost }])),
    spaces: B.SPACES.map((s) => {
      const out = { name: s.name };
      if (s.type === 'street') Object.assign(out, { price: s.price, rent: [...s.rent], photo: null });
      if (s.type === 'station') Object.assign(out, { price: s.price, icon: '🚉' });
      if (s.type === 'utility') Object.assign(out, { price: s.price, icon: s.index === 12 ? '💡' : '🚰' });
      if (s.type === 'tax') out.amount = s.amount;
      return out;
    }),
    stationRent: B.STATION_RENT.slice(1),
    utilityMult: B.UTILITY_MULT.slice(1),
    chance: CHANCE.map(cardTemplate),
    chest: CHEST.map(cardTemplate),
  };
}

const CLASSIC_NAMES = {
  streets: ['Old Mill Lane', 'Baker Row', 'Harbour Road', 'Chapel Street', 'Kings Way', 'Victoria Avenue', 'Market Square', 'Elm Grove',
    'Station Hill', 'Rose Avenue', 'Bridge Street', 'High Street', 'Castle Road', 'Park Lane East', 'Queens Avenue', 'Mayfair Court',
    'Regent Place', 'Garden Crescent', 'Oxford Terrace', 'Bond Avenue', 'Riverside Walk', 'Palace Gardens'],
  stations: ['North Station', 'East Station', 'South Station', 'West Station'],
  utilities: ['Electric Company', 'Water Works'],
};

/** Classic prices and rents with plain, generic street names. */
function classic() {
  const b = mitropoly();
  b.name = 'Classic';
  b.title = 'CLASSIC';
  b.currency = '$';
  STREETS.forEach((i, k) => { b.spaces[i].name = CLASSIC_NAMES.streets[k]; });
  STATIONS.forEach((i, k) => { b.spaces[i].name = CLASSIC_NAMES.stations[k]; });
  UTILITIES.forEach((i, k) => { b.spaces[i].name = CLASSIC_NAMES.utilities[k]; });
  return b;
}

/** Classic values, placeholder names ("Street 1"…) to fill in. */
function blank() {
  const b = mitropoly();
  b.name = 'My board';
  b.title = 'MY BOARD';
  b.currency = 'Coins';
  STREETS.forEach((i, k) => { b.spaces[i].name = `Street ${k + 1}`; });
  STATIONS.forEach((i, k) => { b.spaces[i].name = `Station ${k + 1}`; });
  UTILITIES.forEach((i, k) => { b.spaces[i].name = `Utility ${k + 1}`; });
  return b;
}

const TEMPLATES = {
  mitropoly: { name: 'MITROPOLY (Mitrovica)', make: mitropoly },
  classic: { name: 'Classic', make: classic },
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

/**
 * Bring an untrusted board into shape (types, trimmed text, known keys only). Missing parts come
 * from the MITROPOLY template so an old or partial file still loads; validate() then says what's
 * wrong with what's left.
 */
function normalize(input) {
  const base = mitropoly();
  const src = input && typeof input === 'object' ? input : {};
  const num = (v, d) => (v === '' || v === null || v === undefined ? d : Number(v));
  const out = {
    v: 1,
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
    chance: [],
    chest: [],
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
  ['chance', 'chest'].forEach((deck) => {
    const defs = deck === 'chance' ? CHANCE : CHEST;
    defs.forEach((def, k) => {
      const s = (Array.isArray(src[deck]) && src[deck][k]) || {};
      const b = base[deck][k];
      const c = { text: cleanText(s.text ?? b.text, LIMITS.cardText) };
      if (b.amount !== undefined) c.amount = num(s.amount, b.amount);
      if (b.house !== undefined) { c.house = num(s.house, b.house); c.hotel = num(s.hotel, b.hotel); }
      out[deck].push(c);
    });
  });
  return out;
}

/**
 * Everything wrong with a (normalized) board, as [{ path, msg }]. Empty: it's valid.
 * Paths point at the editor field: "spaces.3.name", "groups.red.houseCost", "chance.7.amount", …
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
  value('goSalary', b.goSalary, 'The GO salary');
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
      if (s.rent.length !== 6) err(`spaces.${i}.rent`, 'A street needs 6 rents: base, 1–4 houses, hotel');
      s.rent.forEach((r, k) => value(`spaces.${i}.rent.${k}`, r, 'A rent'));
      if (s.rent.every(isInt) && s.rent.some((r, k) => k > 0 && r <= s.rent[k - 1])) err(`spaces.${i}.rent`, 'Rents must go up with every house (base < 1 house < … < hotel)');
    }
    if (l.type === 'tax') value(`spaces.${i}.amount`, s.amount, 'A tax');
  });
  if (b.stationRent.length !== 4) err('stationRent', 'Station rent needs 4 values (1–4 stations owned)');
  b.stationRent.forEach((v, k) => value(`stationRent.${k}`, v, 'A station rent'));
  if (b.stationRent.every(isInt) && b.stationRent.some((v, k) => k > 0 && v <= b.stationRent[k - 1])) err('stationRent', 'Station rent must go up with every station owned');
  if (b.utilityMult.length !== 2) err('utilityMult', 'Utilities need 2 multipliers (1 or 2 owned)');
  b.utilityMult.forEach((v, k) => value(`utilityMult.${k}`, v, 'A utility multiplier', { min: 1 }));
  if (b.utilityMult.every(isInt) && b.utilityMult[1] <= b.utilityMult[0]) err('utilityMult', 'Owning both utilities must multiply by more');
  ['chance', 'chest'].forEach((deck) => b[deck].forEach((c, k) => {
    text(`${deck}.${k}.text`, c.text, LIMITS.cardText, 'Card text');
    ['amount', 'house', 'hotel'].forEach((f) => { if (c[f] !== undefined) value(`${deck}.${k}.${f}`, c[f], 'An amount'); });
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
    .replace(/\{GO\}/g, b.spaces[CORNERS.go].name)
    .replace(/\{jail\}/g, b.spaces[CORNERS.jail].name.split('/')[0].trim())
    .replace(/\{property:(\d{1,2})\}/g, (m, n) => (b.spaces[Number(n)] ? b.spaces[Number(n)].name : m))
    .replace(/\{amount\}/g, money(card.amount ?? 0))
    .replace(/\{house\}/g, money(card.house ?? 0))
    .replace(/\{hotel\}/g, money(card.hotel ?? 0))
    .replace(/\{salary\}/g, money(b.goSalary))
    .replace(/\{currency\}/g, b.currency);
}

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
    const c = { ...def, ...(texts[k].amount !== undefined ? { amount: texts[k].amount } : {}), ...(texts[k].house !== undefined ? { house: texts[k].house, hotel: texts[k].hotel } : {}) };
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
    MAX_HOTELS: B.MAX_HOTELS,
    GROUPS,
    SPACES,
    STATION_RENT: [0, ...b.stationRent],
    UTILITY_MULT: [0, ...b.utilityMult],
    GROUP_MEMBERS,
    isOwnable: (i) => ['street', 'station', 'utility'].includes(SPACES[i] && SPACES[i].type),
    label: (i) => (counts[SPACES[i].name] > 1 && SPACES[i].group ? `${SPACES[i].name} (${GROUPS[SPACES[i].group].label})` : SPACES[i].name),
    CHANCE: deck(CHANCE, b.chance),
    CHEST: deck(CHEST, b.chest),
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
  };
  return compiled;
}

const DEFAULT = compile(mitropoly());

module.exports = {
  LIMITS, ICONS, LAYOUT, STREETS, STATIONS, UTILITIES, TAXES, CORNERS, STREET_GROUPS, MONEY_KINDS, TEMPLATES,
  template, mitropoly, classic, blank, normalize, validate, check, compile, fillText, cleanText, DEFAULT, clone,
};
