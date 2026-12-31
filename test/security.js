'use strict';
/* Identity and abuse: a saved wallet only answers to its own key, and floods are throttled. */
const assert = require('assert');
const { RoomManager } = require('../server/rooms');
const { limiter, RULES } = require('../server/rateLimit');
const { tempFile, makeStore, makeRoom, join } = require('./helpers');

const fakeIo = { to: () => ({ emit() {} }) };

(async () => {
  const store = await makeStore(tempFile('security'));
  const manager = new RoomManager(fakeIo, store);
  const clock = { t: 1e6 };

  // Alice plays in lobby A; her record (1000 Maka) is now in the store's cache, shared by every lobby.
  const roomA = makeRoom(manager, { buyIn: 1000, cigPrice: 50, dartsFee: 100 }, clock);
  join(roomA, 'alice_0001', 'Alice');
  await roomA.loadWallet('alice_0001');
  assert.strictEqual(roomA.walletOf('alice_0001'), 1000);

  // --- the door: her ID with another key gets into no lobby; her own key and new IDs do ---
  await assert.rejects(manager.admit('alice_0001', 'not-alices-secret'), /belongs to someone else/);
  await manager.admit('alice_0001', 'secret-of-alice_0001');
  await manager.admit('brand_new_01', 'whatever-key-01');

  // --- behind the door (if the check above were ever skipped): Mallory hosts lobby B with a big
  //     darts fee and walks in as "alice_0001" with her own key. Alice's Maka must not move. ---
  const roomB = makeRoom(manager, { buyIn: 1000, cigPrice: 50, dartsFee: 250 }, clock);
  const fake = join(roomB, 'alice_0001', 'Mallory');
  fake.secret = 'not-alices-secret';
  assert.strictEqual(await roomB.loadWallet('alice_0001'), null);
  assert.strictEqual(fake.walletDenied, true);
  assert.strictEqual(roomB.walletOf('alice_0001'), null, 'the impostor can see the balance');
  assert.strictEqual(roomB.cigarettesOf('alice_0001'), 0);
  assert.strictEqual(roomB.pokerView('alice_0001').me, undefined, 'the impostor gets the saved stats');
  fake.transform = { x: -6.15, y: 0, z: -9.6, ry: 0, rx: 0, m: 0 }; // standing at the cigarette machine
  await assert.rejects(roomB.buyCigarettes('alice_0001'));
  await assert.rejects(roomB.dartsAct('alice_0001', 'create', { mode: '501' }));
  await assert.rejects(roomB.sit('alice_0001', 'poker', 0), /different key/);
  assert.throws(() => roomB.spend('alice_0001', 10, 'a test'));
  assert.strictEqual(store.peek('alice_0001').chips, 1000, "Alice's Maka was spent from another lobby");
  assert.strictEqual(roomA.walletOf('alice_0001'), 1000);

  // The real Alice is untouched by all of that and can still spend her own Maka.
  roomA.players.get('alice_0001').transform = { x: -6.15, y: 0, z: -9.6, ry: 0, rx: 0, m: 0 };
  await roomA.buyCigarettes('alice_0001');
  assert.strictEqual(roomA.walletOf('alice_0001'), 950);

  // --- voice-line lookups only answer for real line names ---
  assert.strictEqual(roomA.voiceClip('alice_0001', '__proto__'), null);
  assert.strictEqual(roomA.voiceClip('alice_0001', 'constructor'), null);

  // --- rate limits: a burst is fine, a flood is cut off, and it recovers ---
  let t = 0;
  const allow = limiter(() => t);
  const sock = {};
  let passed = 0;
  for (let i = 0; i < 100; i++) if (allow(sock, 'chat')) passed++;
  assert.strictEqual(passed, RULES.chat[0]);
  t += 3000;
  passed = 0;
  for (let i = 0; i < 100; i++) if (allow(sock, 'chat')) passed++;
  assert.strictEqual(passed, 3, 'chat refills one message a second');
  // the game's own movement updates (15 a second) never hit the limit
  const walker = {};
  for (let i = 0; i < 15 * 60; i++) { t += 1000 / 15; assert.ok(allow(walker, 'move'), `move ${i} was dropped`); }
  // one flooding connection doesn't use up anyone else's allowance
  const flood = {};
  for (let i = 0; i < 1000; i++) allow(flood, 'move');
  assert.ok(!allow(flood, 'move'));
  assert.ok(allow({}, 'move'));
  assert.ok(allow(sock, 'no-such-rule'));

  await store.close();

  // --- an unreadable players.json is set aside, never overwritten by the next save ---
  const fs = require('fs');
  const path = require('path');
  const file = tempFile('corrupt');
  const good = await makeStore(file);
  await good.ensure('carol_0001', 'secret-of-carol_0001', 'Carol', 4321);
  await good.close();
  const saved = fs.readFileSync(file, 'utf8');
  assert.ok(saved.includes('carol_0001'));
  fs.writeFileSync(file, saved.slice(0, saved.length / 2)); // cut off mid-write
  const after = await makeStore(file);
  await after.ensure('dave_00001', 'secret-of-dave_00001', 'Dave', 1000);
  await after.close();
  const kept = fs.readdirSync(path.dirname(file)).filter((f) => f.includes('.unreadable-'));
  assert.strictEqual(kept.length, 1, 'the unreadable file was not kept');
  assert.ok(fs.readFileSync(path.join(path.dirname(file), kept[0]), 'utf8').includes('carol_0001'), "Carol's record is gone for good");
  assert.ok(fs.readFileSync(file, 'utf8').includes('dave_00001'));

  console.log('OK: a saved wallet only answers to its own key (door check + no reads or spending from another lobby), voice-line names, rate limits, an unreadable store file is kept.');
})().catch((err) => { console.error(err); process.exit(1); });
