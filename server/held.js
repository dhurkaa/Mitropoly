'use strict';

/**
 * Maka that has left a wallet but isn't anybody else's yet: bounties (bounty.js) and side bets
 * (sidebets.js). It is also written into the saved progress of whoever paid (`held`), so a restart
 * can't swallow it: HELD is what this server is really holding, and anything above that is given
 * back when the wallet is next loaded.
 */
const HELD = new Map(); // player → Maka held in any lobby on this server

/** n > 0: taken out of the wallet just now; n < 0: it has found an owner. */
function hold(room, id, n) {
  const now = Math.max(0, (HELD.get(id) || 0) + n);
  if (now) HELD.set(id, now); else HELD.delete(id);
  room.progress.setHeld(id, Math.max(now, room.progress.held(id) + n));
}

/** Into the wallet; for somebody who has gone home, the next time they come in. */
function give(room, id, n) {
  if (!(n > 0)) return;
  if (room.players.has(id)) room.credit(id, n); else room.progress.setHeld(id, room.progress.held(id) + n);
}

/** The wallet was just loaded: what no server holds any more goes back in. */
function restore(room, id) {
  const n = room.progress.held(id) - (HELD.get(id) || 0);
  if (n <= 0 || room.busyElsewhere(id)) return;
  room.progress.setHeld(id, HELD.get(id) || 0);
  room.credit(id, n);
}

module.exports = { HELD, hold, give, restore };
