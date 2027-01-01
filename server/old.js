'use strict';

/** The names an older version of this server saved things under (see legacy.js), or empty strings. */
let file = {};
try { file = require('./legacy'); } catch (err) { if (err.code !== 'MODULE_NOT_FOUND') throw err; }
const env = (k, v) => (process.env[k] === undefined ? v || '' : process.env[k]);
module.exports = {
  keySalt: env('LEGACY_KEY_SALT', file.keySalt),
  boardTable: env('LEGACY_BOARD_TABLE', file.boardTable).replace(/\W/g, ''),
  tycoonKey: env('LEGACY_TYCOON_KEY', file.tycoonKey),
};
