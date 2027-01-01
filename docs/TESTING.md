# Testing

```
npm test               # node only, ~1 minute, runs in CI
npm run test:browser   # headless Chrome, a few minutes, local only for now
```

| Suite | Covers |
|---|---|
| test/rules.js | Mitro Tycoon rule cases incl. rent mercy, free rent, card-driven rent |
| test/simulate.js | 400 random bot Mitro Tycoon games, engine invariants |
| test/poker.js | hand ranking, ~14k simulated hands, chip conservation, side pots, hidden cards |
| test/persist.js | bankroll save/reload, mid-hand disconnect, other lobbies, rebuys, key check, restart |
| test/scoreboard.js | Profit / Rebuys / Total Loss arithmetic |
| test/okey.js | rules, scoring modes, private racks, 3000 bot rounds |
| test/extras.js | rebuy cooldown, darts server throws, cigarettes, Okey 101 wallets, shutdown refunds |
| test/darts.js | marks, 301/501, Cricket, Cricket-Style 21, personal bests |
| test/bets.mjs | the poker bet box |
| test/quality.mjs | **new** graphics presets, auto stepping, throttled windows ignored, Ultra by hand |
| test/security.js | **new** wallet answers only to its key (door + in-lobby guard), rate limits |
| test/blackjack.js, social.js, pool.js, club.js | the newer tables: rules, hidden hands, physics, how they behave in a lobby |
| test/progress.js | XP, levels, achievements (each can really be earned), challenges, wheel, locker |
| test/raid.js | raids: clocks stand still, who is caught, locked Maka, bail, limits |
| test/fun.js | Wall of Fame, bounties and side bets (every Maka accounted for, also after a crash), tipsy, weather |
| test/venue.mjs | floor plan: reachable, no blocked doors, sound through walls |
| test/browser-club.mjs [group] | the newer tables, the map and the club's life in Chrome; play-throughs in clubPlay.mjs, shared with the phone tests |
| test/browser-perf.mjs | draw calls and triangles with 16 players, per view and level |
| test/browser-spawn.mjs | spawning, movement right after spawn, couch collision |
| test/browser.mjs | two players: drinks, peeking, typed raise + voice line, chalkboard |
| test/browser-games.mjs | cigarettes, gifts, flick, darts turn, rent waiver, full Okey round |
| test/browser-immersive.mjs | the immersive HUD |
| test/browser-darts.mjs | darts menu, Cricket, Cricket-Style 21 |
| test/safety.js | word filter, private and public lobbies, pictures, reports, bans, voice under 16, deleting an account (a real server) |
| test/database.js | the same upgrade on PostgreSQL, and deleted things stay deleted; only by hand, with `TEST_DATABASE_URL` of an empty database |
| test/legacy.js | wallets and boards from before the game had its name |
| test/build.js | the public build: banned words, names, assets, licences; it starts by itself |
| test/browser-safety.mjs | the age question, Legal pages, public lobbies, reporting, blocking, deleting an account |
| test/colours.mjs | match my colours: whole body, cut-out, head and shoulders, empty picture |
| test/diff.mjs | phone state patches rebuild the exact state |
| test/mobile.mjs | every game by touch on an emulated phone and iPad, screens checked for covered or tiny controls |
| test/phone-load.mjs | phone with 16 players: load, frame rate, textures, memory, heat guard (`MINUTES=30` for a long run) |

Set `ANGLE=d3d11` to draw on the graphics card instead of in software (much faster).

## Rules
- Never disable or loosen a test to get green. A failing timing test usually means a real bug
  (the spawn test failing on a slow headless GPU was: walking speed depended on frame rate).
- Every fixed bug gets a regression test where practical; make sure it fails without the fix.
- Server tests use `test/helpers.js` (in-memory lobby, fake Socket.IO, temp JSON store, a clock
  you control). `join()` there bypasses `index.js`, so socket-level behaviour (admission, rate
  limits in the event handlers) is only covered through the functions they call.
- For a baseline comparison use `git worktree add <dir> origin/main`, not `git stash`.

## Manual / Playwright checks
Screenshot tour: set `__app.world.me` to `{x, z, yaw, pitch}` and capture (coordinates in
PROGRESS.md). Hidden automation windows are throttled: wait ~2.5 s per shot and never read FPS.

## Gaps
No socket-level integration test (needs `socket.io-client` as a dev dependency); browser suites
not in CI; no multi-player load test; voice chat untested by automation; no PostgreSQL test.
