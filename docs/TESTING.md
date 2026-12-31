# Testing

```
npm test               # node only, ~1 minute, runs in CI
npm run test:browser   # headless Chrome, a few minutes, local only for now
```

| Suite | Covers |
|---|---|
| test/rules.js | Monopoly rule cases incl. rent mercy, free rent, card-driven rent |
| test/simulate.js | 400 random bot Monopoly games, engine invariants |
| test/poker.js | hand ranking, ~14k simulated hands, chip conservation, side pots, hidden cards |
| test/persist.js | bankroll save/reload, mid-hand disconnect, other lobbies, rebuys, key check, restart |
| test/scoreboard.js | Profit / Rebuys / Total Loss arithmetic |
| test/okey.js | rules, scoring modes, private racks, 3000 bot rounds |
| test/extras.js | rebuy cooldown, darts server throws, cigarettes, Okey Plus wallets, shutdown refunds |
| test/darts.js | marks, 301/501, Cricket, Cricket-Style 21, personal bests |
| test/bets.mjs | the poker bet box |
| test/quality.mjs | **new** graphics presets, auto stepping, throttled windows ignored, Ultra by hand |
| test/security.js | **new** wallet answers only to its key (door + in-lobby guard), rate limits |
| test/browser-spawn.mjs | spawning, movement right after spawn, couch collision |
| test/browser.mjs | two players: drinks, peeking, typed raise + voice line, chalkboard |
| test/browser-games.mjs | cigarettes, gifts, flick, darts turn, rent waiver, full Okey round |
| test/browser-immersive.mjs | the immersive HUD |
| test/browser-darts.mjs | darts menu, Cricket, Cricket-Style 21 |
| test/characters.mjs | characters from a picture: clean-up of six body shapes, all animations and chairs, job queue, limits, moderation, retries, storage, both services' calls (stand-ins) |
| test/browser-characters.mjs | the whole player flow with a pretend 3D service, first-person arms, detail levels, host switch, hiding one player |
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
