'use strict';

/**
 * Friends Packs: a board and the people on the posters, in one JSON file that a host puts up in a
 * PRIVATE lobby. This is where a group of friends keeps its own names and jokes; the game itself only
 * has invented ones.
 *
 *   { "format": "makpub-friends-pack", "v": 1, "name": "Our pack",
 *     "board": { … a board as boards.js describes it … },
 *     "posters": { "wanted": { "name": "…" }, "movie": { "name": "…" }, "fight": { "name": "…" } } }
 *
 * A file from the host's device works everywhere. The packs in friends-pack/ on the server itself are
 * only offered when PUBLIC_BUILD is off, and that folder is not in a public build at all.
 */
const fs = require('fs');
const path = require('path');
const config = require('./config');
const BOARDS = require('./game/boards');

const FORMAT = 'makpub-friends-pack';
const POSTERS = ['wanted', 'movie', 'fight', 'wanted2', 'movie2', 'fight2'];
const DIR = path.join(__dirname, '..', 'friends-pack');
const MAX_POSTER_NAME = 24;

/** A pack somebody sent, checked: { name, board (or null), posters }. Throws if it can't be used. */
function checkPack(pack) {
  if (!pack || typeof pack !== 'object' || pack.format !== FORMAT) throw new Error("That file isn't a Friends Pack");
  if (pack.v !== 1) throw new Error('That Friends Pack is from another version of the game');
  const posters = {};
  POSTERS.forEach((k) => {
    const name = pack.posters && pack.posters[k] ? BOARDS.cleanText(pack.posters[k].name, MAX_POSTER_NAME) : '';
    if (name) posters[k] = { name };
  });
  let board = null;
  if (pack.board) {
    const r = BOARDS.check(pack.board);
    if (r.errors.length) throw new Error(`The board in that pack isn't finished: ${r.errors[0].msg}`);
    board = r.board;
  }
  if (!board && !Object.keys(posters).length) throw new Error('That Friends Pack is empty');
  return { name: BOARDS.cleanText(pack.name, 28) || 'Friends Pack', board, posters };
}

/** The packs on this server: [{ id, name }]. Always empty in a public build. */
function serverPacks() {
  if (config.PUBLIC_BUILD) return [];
  let files = [];
  try { files = fs.readdirSync(DIR).filter((f) => /^[\w-]+\.json$/.test(f)); } catch { return []; }
  return files.flatMap((f) => {
    try { const p = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); return p.format === FORMAT ? [{ id: f.slice(0, -5), name: p.name }] : []; } catch { return []; }
  });
}
function serverPack(id) {
  if (!serverPacks().some((p) => p.id === id)) throw new Error('No such pack on this server');
  return JSON.parse(fs.readFileSync(path.join(DIR, `${id}.json`), 'utf8'));
}

module.exports = { FORMAT, POSTERS, checkPack, serverPacks, serverPack };
