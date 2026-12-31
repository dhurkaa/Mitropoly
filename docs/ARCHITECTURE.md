# Architecture

```
Browser (ES modules, no build)                Node 18+ (CommonJS)
┌──────────────────────────────┐   Socket.IO   ┌───────────────────────────────┐
│ main.js   app + socket wiring │◄────────────►│ index.js  events, admission,   │
│ world.js  renderer, input,    │   WebRTC      │           rate limits, relay   │
│           cameras, players    │◄─ ─ P2P ─ ─ ►│ rooms.js  Room / RoomManager   │
│ room.js   the clubhouse       │   (voice)     │ game/*    pure rules engines   │
│ atmosphere.js  air & grade    │               │ session.js poker scoreboard    │
│ perf.js   quality + merging   │   /shared/*   │ store.js  PlayerStore          │
│ avatar.js procedural rig      │◄──────────────│   ├ PostgreSQL (Prisma)        │
│ *Table.js, *Hud.js per game   │  rules as ESM │   └ data/players.json          │
│ audio.js, sfx.js, voice.js    │               └───────────────────────────────┘
└──────────────────────────────┘
```

## Server
- **index.js** — HTTP (static files, `/shared/:file`, `/api/config`, `/api/voice`, `/health`,
  `/ready`), socket events wrapped in `safe()` (errors go back through the ack), identity
  admission (`admit`), per-connection rate limits, graceful shutdown (`rooms.saveAll`).
- **rooms.js** — `Room`: players, seats (Monopoly 8, poker 8, Okey 4), host, reconnect grace
  (60 s), wallet access (`record`, `walletOf`, `spend`, `adjustWallet`), drinks, cigarettes,
  gifts, voice lines, and the hooks that connect each rules engine to wallets and broadcasts.
  `RoomManager`: codes, 1 s tick, empty lobbies removed after 30 min, `admit`, `saveAll`.
- **game/** — engines with no I/O: `engine.js` (Monopoly state machine), `poker.js` +
  `pokerEval.js`, `okey.js` + `okeyRules.js`, `darts.js` + `dartsBoard.js`, `board.js`/`cards.js`
  data, `roomSpots.js`. `dartsBoard.js`, `okeyRules.js`, `roomSpots.js` are also served to the
  browser wrapped as ES modules, so client and server can't disagree on scoring.
- **store.js** — one record per player (chips = Maka, stats, rebuy cooldown, cigarettes, darts
  best). In-memory cache, writes batched 250 ms later; JSON backend writes temp file + rename.
  `load(id, secret)` checks the key hash; `peek(id)` does not (use `Room.record`).

- **characters/** — a picture becomes a rigged character. `index.js` runs the job (queue, limits, refunds),
  `worker.mjs` does the heavy work in a thread that ends after a minute without work, `clean.mjs` turns any
  rigged GLB into three small ones (KTX2, meshopt) plus `meta.json` (bones, hands, mouth, seat height), and
  `check.mjs` plays every animation on it with the browser's own code. New service: add it to `MAKERS` in
  `providers.js` (`fullBody`, `model`, `rig`, `forget`).

## Client
- **world.js** owns the frame loop: `update(dt, real)` → local movement (sub-stepped with real
  time), remotes, avatars, room, tables, camera, props; then shadows every n-th frame and either
  the pipeline in `postfx.js` (mirror → scene → ambient occlusion → light in the air → bloom → ACES and vignette) or a direct render on Low/Potato.
- **room.js** builds everything static, then `mergeStatic` bakes it to one mesh per material.
  Returns colliders, zones, lights, `footprints`, `tableLamps`, `setTheme`.
- **atmosphere.js** captures the room into a cube map once (and on theme change) for reflections
  and bounce light; contact shadows; dust.
- **perf.js** `LEVELS`/`ORDER`, the `Quality` auto-stepper, `mergeStatic`, `mergeChildren`,
  `trimShadowCasters`.
- **modelBody.js / rigPose.js** — the caricature keeps animating, unseen; `RigPose` reads its joints each frame
  and writes the bone matrices of the generated model (two-bone arms and legs, feet on the floor, trousers on
  the seat). So a new emote or table move works on both without extra work.
- HUD: `immersive.js` (default) or classic panels in `hud.js`; one HUD module per game.
- Audio: one `AudioContext` with sfx / voice-over / voice channels (`audio.js`), all sounds
  synthesised (`sfx.js`), WebRTC mesh with HRTF panners (`voice.js`).

## Data flow of one action (poker raise)
client `poker {type:'raise', data:{amount}}` → `safe` → `ctx` (must be in a lobby and seated) →
`room.pokerAct` → `poker.js` validates turn and amount → `broadcastPoker` sends each player their
own filtered snapshot → clients animate. Chips reach the store when the hand ends.

## Constraints worth keeping
No bundler, no framework, no binary assets (players' generated characters are data, not source): the whole game is ~1 MB of source and starts with
`npm start`. Adding GLB assets (Blender) is allowed where a modelled asset clearly beats
procedural geometry; they must be lazy-loaded and compressed.
