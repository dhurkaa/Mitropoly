'use strict';

/**
 * What the game was called before, for servers that already have players: their wallets were saved
 * under a key hash and a board table with the old name in them. Left out of the public build, where
 * nobody has played yet; a server that needs it there can set LEGACY_KEY_SALT, LEGACY_BOARD_TABLE
 * and LEGACY_TYCOON_KEY instead.
 */
module.exports = { keySalt: 'mitropoly-player:', boardTable: 'MonopolyBoard', tycoonKey: 'monopoly' };
