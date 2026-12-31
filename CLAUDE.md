# MAK PUB (formerly MITROPOLY)

A 3D first-person clubhouse for friends, in the browser: Monopoly-style board game, Texas Hold'em,
Okey and darts in one room, with caricature characters, proximity voice and a persistent fictional
currency (Maka). Renamed MAK PUB on 2026-12-09; the default Monopoly board keeps the name
MITROPOLY, and localStorage keys / the `mitropoly-player:` key-hash salt are unchanged on purpose
(renaming them would lose everyone's wallet). Codename for the 2.0 work: **Ascension**. Branch: `development/mitropoly-2.0`.

> This file is the project's own. A `CLAUDE.md` one folder up (TuneVerdict, an unrelated thesis
> project) may also be loaded if the repo lives under that folder: ignore it here.

## Start here
1. `docs/PROGRESS.md` — where the work stands and the exact next task.
2. `docs/MASTERPLAN.md` — phases and priorities. `docs/AUDIT.md` — what is actually weak.
3. `README.md` — the player-facing feature and rules reference (long, accurate, keep it updated).

## Commands
```
npm ci                 # install (lockfile)
npm start              # http://localhost:3000   (npm run dev = restart on change)
npm test               # 14 node suites: rules, bot games (3 boards), poker, persistence, okey, darts, security, boards, characters…
npm run test:phone     # the game by touch on an emulated phone and iPad; ANGLE=d3d11 uses the graphics card
npm run test:browser   # 8 headless-Chrome suites incl. characters, Okey view and the 16-player benchmark (slow: software GL)
```
Env: see `.env.example`. With no `DATABASE_URL` wallets are saved in `data/players.json`.
`npm ci` may report Prisma's install scripts as blocked (npm 12 `allowScripts`); the JSON store
works without Prisma. For PostgreSQL run `npx prisma generate` once.

## Architecture in one screen
- `server/index.js` Express + Socket.IO: events, rate limits, identity admission, WebRTC relay.
- `server/rooms.js` lobbies, seats, wallet, cigarettes, gifts, hooks into the games.
- `server/game/*` pure rules engines (Monopoly `engine.js`, `poker.js`, `okey.js`, `darts.js`).
  Three files are served to the browser as ES modules via `/shared/:file`.
- `server/store.js` player records: PostgreSQL (Prisma) or a JSON file; write-behind cache.
- `server/game/boards.js` custom Monopoly boards (also served to the browser as `/shared/boards.js`);
  `server/boardStore.js` saves them. The engine reads names/prices/rents/cards from `game.B`.
- `public/js/world.js` renderer, input, cameras, players. `room.js` the clubhouse.
  `atmosphere.js` captured reflections / contact shadows / dust. `postfx.js` the frame pipeline (floor
  mirror, ambient occlusion, light in the air, bloom, ACES, vignette). `perf.js` quality levels and
  static-mesh merging. `geo.js` high-poly shapes, `materials.js` surface detail. `avatar.js` procedural rig. One file per table and per HUD.
- `server/characters/` picture → 3D character (job queue, picture check, paid 3D service, clean-up, test);
  `public/js/rigPose.js` puts the caricature's animation on its skeleton, `modelBody.js` loads it, `fpArms.js` its arms.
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
- A new animation or seat: add it to `SCENES` in `server/characters/check.mjs`, so generated characters are tested with it.
- Never call the real image-to-3D service from a test: it costs money. `IMG3D_PROVIDER=mock` with the test hooks.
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
