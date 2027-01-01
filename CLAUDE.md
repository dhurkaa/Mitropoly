# MakPub

A 3D first-person clubhouse for friends, in the browser: Mitro Tycoon-style board game, Texas Hold'em,
Okey and darts in one room, with caricature characters, proximity voice and a persistent fictional
currency (Maka). All names are in `server/game/names.js`: the game is **MakPub**, the board game **Mitro Tycoon**.
Wallets and boards saved under the old name are moved over by `server/legacy.js` and a script in `index.html`:
never remove those, or people lose their Maka. Codename for the 2.0 work: **Ascension**
(merged). The **club expansion** (branch `club-expansion`) was merged into `main` on 2027-01-01.

> This file is the project's own. A `CLAUDE.md` one folder up (TuneVerdict, an unrelated thesis
> project) may also be loaded if the repo lives under that folder: ignore it here.

## Start here
1. "Where the work stands" just below — what is done, what isn't, and the exact next task.
2. `docs/CLUB_SPEC.md` — the owner's full request, word for word. Read the section you are about to build.
3. `docs/PROGRESS.md` — history up to 2.0. `docs/MASTERPLAN.md`, `docs/AUDIT.md` — older plans and weak spots.
4. `README.md` — the player-facing feature and rules reference (long, accurate, keep it updated).

## Where the work stands (2027-01-01)
The owner's 13-section request (`docs/CLUB_SPEC.md`) is built and playable, apart from the list under
"Not built". It was merged into `main` and pushed on 2027-01-01, at the owner's request (`main` is what gets
deployed: new work goes on a branch, and merging stays the owner's decision).

### The public release (2027-01-01)
The game was made safe to publish: our own names, board, prices, cards, art, tiles, tunes and brands, and the
screens that a public game needs. What matters when you work on it:
- **Words:** names of other games and real brands stay out of everything, comments included. `server/blocked-words.txt`
  is the list (also used for public lobbies and shared boards); `npm run build:public` and `test/build.js` check it.
- **Assets:** every file in `public/` that isn't code goes into `ASSETS_LICENSES.md` in the same commit, or the build fails.
- **Friends Pack:** the real names and the old board are in `friends-pack/`, **on the owner's PC only**. The repository is
  public, so the folder is in `.gitignore`: never commit it or write those names anywhere else. Packs load only in
  private lobbies.
- **Gambling note, age question, rules for pictures, reports, blocking, deleting an account:** `safety.js` (server and
  browser), `legal.js`, `sweets.js`. When something new is stored about a player, `deleteAccount` must remove it and the
  Privacy Policy must name it.
- `dist/public` is what gets uploaded to a store; `store/itch.md` is the text for the page.
- Still to do by the owner: set `CONTACT_EMAIL` on the server, have the legal texts read by somebody who knows the law,
  take new screenshots, and get a weather plan (`OPEN_METEO_KEY`) or `WEATHER=off` before earning money with it.
- Not in the game, so nothing to make safe: Discord posts, karaoke, playable arm wrestling, characters from a picture.

### Status by section of the earlier request
| # | Section | Status |
|---|---|---|
| 1 | Bigger venue | Built: areas, map (M), optional small map, TVs, wheel, bouncer and VIP Lounge, cell, evidence locker, Wall of Jail, Wall of Fame. Okey and Darts still stand in the Main Hall, not the Games Room |
| 2–4 | Live dealers, poker dealer, Blackjack | Built |
| 5–7 | Spiuni, Werewolf, Gënjeshtari | Built, with a screen for the host's own places |
| 8 | Pool | Built: 8-ball, server physics |
| 9 | Shared rules for tables | Built, with chalkboards |
| 10 | Main menu | Built, except the options the server has no support for (see below) |
| 11 | Progression and events | Mostly built: levels, achievements, challenges, wheel, locker, cat, happy hour, power cuts, raids, photo mode, bounties, side bets, tipsy/asleep, real sky and weather |
| 12 | Tests | Built: 26 node suites, browser and phone groups for every new table and the club's life |
| 13 | Interior redesign and themes | Built: six interiors and seasonal decor |

### Not built
- Clubs with a treasury, tournaments and the trophy cabinet, Discord, replays / Play of the Night.
- VIP poker table, arm wrestling and the other physics props, puddles, carrying sleepers to the couch.
- Motion capture and baked light maps (everything is procedural).
- Walls that outlast the lobby: the Wall of Jail and the Wall of Fame are in the lobby's memory.
- Menu options: private/public, maximum players, which tables are open, a CLUB tab.

### Next task
1. Ask the owner to play it on a real phone and for a longer evening: neither was ever tested.
2. PostgreSQL was tried on 2027-01-01 with a temporary local database, not on Render: a database made by the
   old version is upgraded, wallets stay, held Maka comes back after a crash, the old version can still use
   it. The Prisma client must be generated from the new schema (`npm ci` does it), or saving fails.
3. Then the "Not built" list, in the order the owner wants.

### Files added by the club expansion
- Server: `game/tableGame.js` (seats, timers and timed events shared by the new tables), `blackjack.js`,
  `liars.js`, `spy.js`, `spyLocations.js`, `werewolf.js`, `pool.js`, `poolPhysics.js`, `progressData.js`;
  `progress.js`, `progressHooks.js`, `clubLife.js`, `raid.js`, `fame.js`, `bounty.js`, `sidebets.js`,
  `creator.js` (the creator password), `held.js` (Maka held for bounties and bets, given back after a crash), `weather.js`.
- Venue: `venueLayout.js` (floor plan, doors, what can be seen from where), `venue.js`, `ambience.js`,
  `interior.js`, `paint.js`, `sky.js`, `tvs.js`, `clubLife.js`.
- Tables: `clubWorld.js`, `clubKit.js` (`ClubTable`), `dealer.js`, `blackjackTable.js`, `liarsTable.js`,
  `backRoomTables.js`, `poolTable.js`, `held.js`, `avatarPoses.js`.
- Screens: `menu.js`, `menuScene.js`, `i18n.js`, `clubHud.js`, `clubMenus.js` (host options, map, auto-walk),
  `clubRules.js`, `poolHud.js`, `progressHud.js`, `profileView.js`, `tableList.js`, `photo.js`, `raid.js`, `mood.js`.
- Tests: `test/clubPlay.mjs` holds the play-throughs; `browser-club.mjs` and `mobile.mjs` both use them.

### How the new tables work
- The server adds timed steps (`step(ms, ev)`) and decision timers start after them (`readyAt`). The
  browser plays each step at its time and shows `view`, the newest state whose steps have been played.
  Someone who reconnects sees the table as it is, with no replay.
- The venue has a fixed pool of 4 point lights (2 on phones). Never switch a light's visibility or hide
  a parent that holds lights: three.js then recompiles the shaders and the game stutters.

### The owner's decisions and wishes
- Commit, push or deploy only when asked; branch first if on `main`. No force-push.
- The name stays MakPub. Characters from a picture were removed because the 3D service costs money;
  the code is on the branch `characters-from-a-picture`. Don't bring it back or add paid services.
- Maka is never bought or cashed out with real money.
- **Pool:** drag back sets the power, release shoots (`poolStroke.js`). The push forward and the power-bar setting
  in `docs/CLUB_SPEC.md` are gone on purpose.
- **Sound:** no wind and no steady noise anywhere. The only loop allowed is rain on the windows while it rains.
- **Keys:** M opens the map (mute / push-to-talk moved to K), P is photo mode, H hides in a raid.
- This PC has Windows animations off, so the club starts in "less movement" here and nobody sways.
- The server asks Open-Meteo for Mitrovica's weather; `WEATHER=off` stops it.
- `npm audit` lists 5 high-severity warnings (Prisma tools, `ws`). An update was offered, not decided.
- Keep test commands short: run independent suites side by side, but not so many that the PC stalls.

## Commands
```
npm ci                 # install (lockfile)
npm start              # http://localhost:3000   (npm run dev = restart on change)
npm test               # 26 node suites: rules, bot games, poker, persistence, okey, darts, security, blackjack, pool, progress, raids, venue…
npm run build:public   # dist/public: the copy for a store; stops on a banned word, a real name or an asset without a licence
npm run test:phone     # the game by touch on an emulated phone and iPad; ANGLE=d3d11 uses the graphics card
npm run test:browser   # 9 headless-Chrome suites incl. Okey view and the 16-player benchmark (slow: software GL)
```
Env: see `.env.example`. With no `DATABASE_URL` wallets are saved in `data/players.json`.
`npm ci` may report Prisma's install scripts as blocked (npm 12 `allowScripts`); the JSON store
works without Prisma. For PostgreSQL run `npx prisma generate` once.

## Architecture in one screen
- `server/index.js` Express + Socket.IO: events, rate limits, identity admission, WebRTC relay.
- `server/rooms.js` lobbies, seats, wallet, cigarettes, gifts, hooks into the games.
- `server/game/*` pure rules engines (Mitro Tycoon `engine.js`, `poker.js`, `okey.js`, `darts.js`, and the
  new tables on top of `tableGame.js`).
  Three files are served to the browser as ES modules via `/shared/:file`.
- `server/store.js` player records: PostgreSQL (Prisma) or a JSON file; write-behind cache.
- `server/game/boards.js` custom Mitro Tycoon boards (also served to the browser as `/shared/boards.js`);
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
