'use strict';
/* Shared helpers for the server tests: an in-memory lobby with a fake Socket.IO and a temp JSON store. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { RoomManager } = require('../server/rooms');
const { PlayerStore } = require('../server/store');

const fakeIo = { to: () => ({ emit() {} }) };

function tempFile(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `mitropoly-${tag}-`));
  return path.join(dir, 'players.json');
}

async function makeStore(file) {
  return new PlayerStore({ file }).init();
}

/** A lobby whose clocks (poker, rebuy cooldowns, Okey, darts) we control. */
function makeRoom(manager, settings = {}, clock = { t: 0 }) {
  const room = manager.create(settings);
  room.poker.now = () => clock.t;
  room.now = () => clock.t;
  room.okey.now = () => clock.t;
  room.darts.now = () => clock.t;
  return room;
}

function join(room, id, name = id) {
  const p = room.addPlayer({ clientId: id, name }, { id: `sock-${id}` });
  p.secret = `secret-of-${id}`;
  return p;
}

/** Everyone still in the hand just checks or calls until it's over. */
function playOut(room, clock, choose) {
  const g = room.poker;
  let guard = 0;
  while (g.phase === 'playing' && guard++ < 200) {
    const s = g.snapshot();
    const seat = s.seats[s.hand.toActSeat];
    const toCall = s.hand.currentBet - seat.bet;
    const pick = choose ? choose(seat, s) : null;
    let res = pick ? room.pokerAct(seat.id, pick.type, pick.data) : { ok: false };
    if (!res.ok) res = room.pokerAct(seat.id, toCall > 0 ? 'call' : 'check');
    if (!res.ok) throw new Error(res.error);
  }
  clock.t += 1;
}

function silence() {
  const log = console.log;
  console.log = (...a) => { if (!String(a[0]).startsWith('[store]')) log(...a); };
}

module.exports = { RoomManager, PlayerStore, fakeIo, tempFile, makeStore, makeRoom, join, playOut, silence };
