# MAK PUB (formerly MITROPOLY)

A 3D first-person clubhouse for friends, in the browser: Monopoly-style board game, Texas Hold'em,
Okey and darts in one room, with caricature characters, proximity voice and a persistent fictional
currency (Maka). Renamed MAK PUB on 2026-12-09; the default Monopoly board keeps the name
MITROPOLY, and localStorage keys / the `mitropoly-player:` key-hash salt are unchanged on purpose
(renaming them would lose everyone's wallet). Codename for the 2.0 work: **Ascension**
(merged). Current work: the **club expansion**, on the local branch `club-expansion`.

> This file is the project's own. A `CLAUDE.md` one folder up (TuneVerdict, an unrelated thesis
> project) may also be loaded if the repo lives under that folder: ignore it here.

## Start here
1. "Where the work stands" just below — what is done, what isn't, and the exact next task.
2. `docs/CLUB_SPEC.md` — the owner's full request, word for word. Read the section you are about to build.
3. `docs/PROGRESS.md` — history up to 2.0. `docs/MASTERPLAN.md`, `docs/AUDIT.md` — older plans and weak spots.
4. `README.md` — the player-facing feature and rules reference (long, accurate, keep it updated).

## Where the work stands (2027-01-01)
The owner sent a 13-section request (`docs/CLUB_SPEC.md`) and the work stopped part-way, at their
request, for a handover. **Nothing of it is committed or pushed**: it is all in the working tree of
`club-expansion` (24 changed files plus the new ones), which starts from `main` = `110abcd`. `main` is
pushed and is the last finished version. Check `git status` first; if the new files
(`public/js/venue.js`, `server/game/blackjack.js`…) are missing, you are on another copy.

### Status by section of the request
| # | Section | Status |
|---|---|---|
| 1 | Bigger venue | **Mostly built.** 50 × 36 m, 7 areas plus a restroom, area culling, lights, signs, sounds per area, self-playing piano, voice and effects muffled through walls, map (M) with auto-walk, "Go there" in the table lists. Missing: a small always-on minimap (M opens a full map panel), bar TVs, spin wheel, the bouncer (only the coat check and a stool are there), velvet rope (the VIP Lounge is open to everyone), VIP poker table, Wall of Jail, evidence locker, jail cell, Wall of Fame, trophy cabinet. Okey and Darts still stand in the Main Hall, not the Games Room |
| 2 | Live dealers | **Blackjack only**: dealer, speed, skip shuffle, looks, tips, auto-tip, captions. The chalkboard with tips isn't built |
| 3 | Poker live dealer | Not started |
| 4 | Blackjack | **Playable**: rules, 3D table, dealer, controls |
| 5 | Spy | **Playable.** The server takes the host's own locations (`spyLocations` event) but no screen sends them |
| 6 | Werewolf | **Playable** |
| 7 | Liar's Table | **Playable**: cards, dice and the revolver |
| 8 | Pool | Not started |
| 9 | Shared rules for tables | Hands, hints, rules sheets, timers, 60 s reconnect: done for the four new tables. Missing: 3D chalkboards per area |
| 10 | Main menu | Not started |
| 11 | Progression, clubs, cosmetics, raids, events, cat… | Not started |
| 12 | Tests | Rules and venue: done. Browser and phone tests for the new tables: only drafts |
| 13 | Interior redesign and themes | Not started |

### Next task: finish this stage
1. **Phone bug, cause known, not fixed.** In `public/js/venue.js` `poster()`, `TX.capCanvas(canvas)`
   shrinks the picture on phones and sets the original canvas to 0 × 0, and the height is worked out
   from it afterwards (0/0 = NaN, "Computed radius is NaN"). Work out `canvas.height / canvas.width`
   **before** calling `capCanvas`, as `room.js` `poster()` does. Check: `node test/drafts/nan.mjs`.
2. Rerun the phone groups with `ANGLE=d3d11 node test/mobile.mjs <group>`, two or three at a time.
   - walk, tablet, poker, darts all failed on the NaN bug. Three also failed something else, perhaps
     only from load: walk "a tap takes a sip"; poker "she raises to 30, Bo sees it"; darts "after three
     darts it is the next player's turn". Walk's "screen: overview" (12 px text) has a CSS fix, not retested.
   - menus, monopoly, okey, `test/phone-load.mjs` and `test/browser-perf.mjs`: not run since the new venue.
3. Look at the new tables on a phone screen, and in Low and High graphics.
4. Turn `test/drafts/` into `test/browser-club.mjs` plus a phone group, covering the four tables, the
   map, peeking and tips. Add it to `package.json`, then delete the drafts. They play each game with
   scripted players and take screenshots: `node test/drafts/tab.mjs <outDir> blackjack|liars|spy|werewolf`.
5. Chalkboards, a screen for the host's Spy locations, touch Help for the new tables, README and docs.
6. Rerun everything, then go on: poker dealer (3) → Pool (8) → main menu (10) → progression and the
   rest (11) → interior redesign (13). Each stage must be playable and tested before the next.

### Last test results on this branch
- All 18 node suites passed; small client-only edits (hands, labels, phone CSS) came after.
- Desktop: spawn, browser, games, immersive, darts and okey-view passed (browser.mjs timed out once in
  parallel, passed on rerun). The four new tables were played through in a real browser without page errors.
- Never tested: real phones, a 30-minute session.

### New files
- Server: `server/game/tableGame.js` (seats, timers and timed events shared by the new tables),
  `blackjack.js`, `liars.js`, `spy.js`, `spyLocations.js`, `werewolf.js`.
- Venue: `venueLayout.js` (floor plan, doors, what can be seen from where), `venue.js`, `ambience.js`.
- Tables: `clubWorld.js`, `clubKit.js` (`ClubTable`), `dealer.js`, `blackjackTable.js`, `liarsTable.js`,
  `backRoomTables.js`, `held.js`, `avatarPoses.js`.
- Screens: `clubHud.js`, `clubMenus.js` (host options, map, auto-walk), `clubRules.js`, `tableList.js`.
- Tests: `blackjack.js`, `social.js`, `club.js`, `venue.mjs`.

### How the new tables work
- The server adds timed steps (`step(ms, ev)`) and decision timers start after them (`readyAt`). The
  browser plays each step at its time and shows `view`, the newest state whose steps have been played.
  Someone who reconnects sees the table as it is, with no replay.
- The venue has a fixed pool of 4 point lights (2 on phones). Never switch a light's visibility or hide
  a parent that holds lights: three.js then recompiles the shaders and the game stutters.

### The owner's decisions and wishes
- Commit, push or deploy only when asked; branch first if on `main`. No force-push.
- The name stays MAK PUB. Characters from a picture were removed because the 3D service costs money;
  the code is on the branch `characters-from-a-picture`. Don't bring it back or add paid services.
- Maka is never bought or cashed out with real money.
- **Keys changed:** M opens the map, so mute / push-to-talk moved from M to K. Tell the owner.
- `npm audit` lists 5 high-severity warnings (Prisma tools, `ws`). An update was offered, not decided.
- Keep test commands short: run independent suites side by side, but not so many that the PC stalls.

## Commands
```
npm ci                 # install (lockfile)
npm start              # http://localhost:3000   (npm run dev = restart on change)
npm test               # 18 node suites: rules, bot games, poker, persistence, okey, darts, security, boards, blackjack, social games, club, venue…
npm run test:phone     # the game by touch on an emulated phone and iPad; ANGLE=d3d11 uses the graphics card
npm run test:browser   # 7 headless-Chrome suites incl. Okey view and the 16-player benchmark (slow: software GL)
```
Env: see `.env.example`. With no `DATABASE_URL` wallets are saved in `data/players.json`.
`npm ci` may report Prisma's install scripts as blocked (npm 12 `allowScripts`); the JSON store
works without Prisma. For PostgreSQL run `npx prisma generate` once.

## Architecture in one screen
- `server/index.js` Express + Socket.IO: events, rate limits, identity admission, WebRTC relay.
- `server/rooms.js` lobbies, seats, wallet, cigarettes, gifts, hooks into the games.
- `server/game/*` pure rules engines (Monopoly `engine.js`, `poker.js`, `okey.js`, `darts.js`, and the
  new tables on top of `tableGame.js`).
  Three files are served to the browser as ES modules via `/shared/:file`.
- `server/store.js` player records: PostgreSQL (Prisma) or a JSON file; write-behind cache.
- `server/game/boards.js` custom Monopoly boards (also served to the browser as `/shared/boards.js`);
  `server/boardStore.js` saves them. The engine reads names/prices/rents/cards from `game.B`.
- `public/js/world.js` renderer, input, cameras, players. `room.js` the clubhouse.
  `atmosphere.js` captured reflections / contact shadows / dust. `postfx.js` the frame pipeline (floor
  mirror, ambient occlusion, light in the air, bloom, ACES, vignette). `perf.js` quality levels and
  static-mesh merging. `geo.js` high-poly shapes, `materials.js` surface detail. `avatar.js` procedural rig. One file per table and per HUD.
- No build step, no framework, no image or model assets: everything is procedural
  (canvas textures, Three.js geometry, WebAudio synthesis). Three.js r170 from `node_modules`.

- Phones and tablets (`device.js` `isMobile()`): `touch.js`, `mobileHud.js`, `css/mobile.css`, and cheap
  graphics in `lite.js`. The immersive HUD is off there. Phones get state as diffs (`server/diff.js`).
  `server/shell.js` serves compressed files and the service worker; its version is made from the files.

## Conventions
- Render a frame with `world.renderFrame()`, never `renderer.render` directly.
- Plain ES modules in the browser, CommonJS on the server. No bundler, no TypeScript.
- The server is authoritative: rules, turns, randomness, hidden cards/tiles, wallets. The client
  sends intent only. Never send another player's hidden information.
- Every read of a saved record inside a `Room` goes through `room.record(id)`, never
  `store.peek(id)` (see docs/SECURITY.md).
- Anything that moves or is looked up later in the room gets `userData.dynamic = true`, or
  `mergeStatic` bakes it into one mesh.
- New visual effects must be gated by a graphics level in `perf.js` `LEVELS` (and a Settings switch if heavy).
- Never use `transmission` materials: three.js then renders the whole scene twice per frame.
- Characters: `mergeRig` merges each animated joint's static parts; mark anything moved at runtime
  `userData.dynamic` or make it a joint, or it gets baked in.
- Browser tests: `test/browserKit.mjs`; pause pages you aren't checking (`__app.world.paused`) and
  wait in frames, not seconds (four software-rendered pages are slow).
- Comments explain why, in plain words. Match the existing voice.
- Every fixed bug gets a regression test where practical. Never disable a test to pass.
- Maka is fictional and non-redeemable: no real money, no cash-out, no paid random rewards.

## Tools and how they were used (verify each session; they change)
| Tool | Status when last checked (2026-12-08) | Use |
|---|---|---|
| Playwright MCP | working | drive the real game, screenshots, in-page benchmarks |
| Built-in browser / preview server | working (`.claude/launch.json`) | dev server |
| Context7 | available | version-specific docs before using an unfamiliar API |
| Blender MCP | installed, **not connected** (start the add-on's server inside Blender) | modelled GLB assets |
| Sentry MCP, 21st.dev MCP | **need authorisation** (`/mcp`) | error reports, UI references |
| GitHub MCP, Render MCP, Chrome DevTools MCP, Paprika3D | **not present in the session** | use `git`/`gh`; in-page measurements |
Do not claim a tool was used when it was unavailable. Document the gap and use the alternative.

## Measuring performance
Browser windows that are covered or in the background are throttled to ~1 frame a second, so FPS
read from a hidden automation window is meaningless. Measure render cost instead (see
docs/PERFORMANCE.md for the snippet): N frames of `world.update` + render, then `gl.readPixels`.

## Never without the owner's explicit approval
Deploying, touching a production database or player wallets, force-pushing, spending money,
publishing anything, adding paid services.
