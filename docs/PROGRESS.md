# Progress

**Branch:** `development/makpub-2.0` (from `main` d881ab9). Nothing pushed, nothing deployed.
**Phase:** 0 done · 1 started · 4 started (critical fixes only) · owner's feature batch of 2026-12-09 done (see below). Last updated 2026-12-09.

## Done
| Commit | What |
|---|---|
| b679a48 | Atmosphere pass (captured reflections, contact shadows, dust, lamp cones, vignette/dither), ceiling boards, bar pendants, smoked mirror; graphics levels Potato→Ultra with Settings → Graphics; auto quality ignores throttled windows; walking speed independent of frame rate |
| 795e9ad | Wallet identity hole closed (`admit` + `Room.record`), per-connection rate limits, voice-line name check, security headers, `/ready`, no static caching in development |
| 5c5d915 | An unreadable `players.json` is set aside instead of overwritten (SECURITY M2a) |
| a59e7ce | `CLAUDE.md`, `docs/*`, `.env.example`, GitHub Actions for `npm test`, before/after screenshots, README update |

## 2026-12-09 batch (owner's request)
| Commit | What |
|---|---|
| 066bc04 | Renamed to MakPub; darts Standard Cricket + new 21 (coin flip, tiebreakers, bests); poker cards in the corner |
| abf1a76 | Custom Mitro Tycoon boards (editor, storage, engine), clear Okey view (camera, hands, fades), character LOD, Auto/dynamic resolution, graphics switches, F3 |
| (next) | Bottles without transmission (half the draw calls), per-joint character merge, darts corner merged, leak fixes, README/Help, benchmark + Okey view tests |

Not done from that request (honest list): game-state diffs over the network; instancing of chips/tiles/houses/
butts/chairs (bottles and books were already merged); texture atlases; lightmaps / static shadow baking;
room-zone occlusion culling; lazy building of table assets with a loading bar; lazy voice clips; UI re-render
throttling to 10/s (not audited; voice speaking checks already run ~8×/s); a 30-minute soak; the 300-draw-call budget in the
two crowded views (see PERFORMANCE.md).

## 2026-12-31: phones, tablets and the graphics upgrade merged in
Touch controls and phone screens, installable app, phone graphics, state diffs over the network; new frame
pipeline, high-poly shapes and surface detail on the desktop. The browser suites below that failed on
2026-12-09 pass now (with ANGLE=d3d11): the tests clicked without moving the mouse, checked the wrong screen for an update, or timed out while drawing in software.
Not done: a check on real phones, the 30-minute session.

## 2027-01-01: the club expansion (branch `club-expansion`)
| Commit | What |
|---|---|
| 90752e4 | The bigger venue and Blackjack, Spy, Werewolf and Liar's Table |
| e25be06 | A live dealer at the poker table |
| 400559b | 8-ball pool in the Games Room |
| e8e6e32 | Levels, achievements, challenges, the wheel, the locker, the bouncer, the cat |
| 033b125 | The new start screen, Albanian, easier-to-see settings |
| 46d2c75 | Six interiors and holiday decorations |
| 131b8bf | Police raids |
| 02c99a9 | Photo mode, Wall of Fame, bounties, tipsy and asleep, real sky and weather |
| 3593c18 | Televisions above the bar, side bets |

What isn't built, and what was never tested, is listed in `CLAUDE.md`. The sections below are from 2.0.

## Verified (how)
- `npm test`: 11 suites green, including new `test/quality.mjs` and `test/security.js`.
  `test/security.js` was checked to fail with the in-lobby guard removed.
- Browser suites, run one by one on this branch: see "Tests executed" below.
- Live in Chromium on a real GPU (Playwright): room renders with no console errors; two
  players in separate browser contexts see each other and each other's movement; chat flood of
  30 messages → 5 delivered, 25 answered "Slow down"; a third browser using player 1's ID with
  another key is refused on `create` and on `join`, player 1's wallet unchanged; `/ready` 200 with
  the new headers; Settings → Graphics lists Auto + five levels and shows what Auto picked.
- Before/after screenshots: `docs/screenshots/baseline/` and `docs/screenshots/after/`.

## Tests executed
| Suite | Result |
|---|---|
| npm test (11 node suites) | pass |
| test/browser-spawn.mjs | pass (10/10). On `main` it fails 3/10 on this machine: frame-rate-dependent walking, fixed in b679a48 |
| test/browser.mjs | pass (45 checks) |
| test/browser-games.mjs | pass (54 checks) |
| test/browser-immersive.mjs | **3 checks fail** (click a 3D property card; drag an Okey tile to discard; drag a tile along the rack). `main` fails the same checks plus one more (4) on this machine, so not caused by this branch — but **not diagnosed** |
| test/browser-darts.mjs | **fails** with a timeout ("waiting for Bo's darts on Ana"), twice. `main` also times out, earlier ("dart 1 on Bo"). Not caused by this branch; **not diagnosed** |

## Performance
See PERFORMANCE.md. High: ~1.8–3.3 ms/frame render cost on an RX 6600 at 1440×810, one player —
unchanged from baseline within noise. FPS on mid/low-end hardware: **not measured**.

## Known bugs / debts
- Open security and economy findings H2–H4, M1, M2b, M3, M4, L1, L2, L4 (SECURITY.md). H2 (Maka can be
  minted) matters most and needs an owner decision.
- Floor reads too saturated orange in wide views; furniture is still primitive geometry;
  bartender half-hidden behind the counter; light cones only over Mitro Tycoon and poker.
- Potato benchmark at the bar showed an outlier (5.3 ms) right after a level switch; re-measure.
- `test/browser-immersive.mjs` and `test/browser-darts.mjs` fail on this machine on `main` and on
  this branch (see above). Suspect: 3D pointer picking and frame-driven waits in headless Chrome
  pages that are not in front (throttled). Diagnose before trusting those two suites; do not
  loosen them.
- Browser suites are not in CI. No socket-level integration test.

## Tools: what was and wasn't used this session
Used: Playwright MCP (driving the game, screenshots, in-page benchmarks, multi-player contexts),
the preview dev server, two read-only sub-audits, git. **Not used because unavailable:** Blender
MCP (add-on server not running), Sentry and 21st.dev (need authorisation), GitHub MCP, Render MCP,
Chrome DevTools MCP and Paprika3D (not present in the session). No modelled assets were made.
Design skills (UI/UX, frontend design) were not invoked: no interface restyle was done yet.

## Remaining (see MASTERPLAN.md / ROADMAP.md)
Everything in Phases 1 (rest), 2, 3, 4 (rest), 5, 6, 7, 8.

## Exact next task
0. Diagnose the two failing browser suites (run with a visible Chrome window: do they pass?).
1. Ask the owner the five questions in DECISIONS.md ("Open — need the owner").
2. Then SECURITY.md H3 and L2 (no decision needed): block Maka tables while in a paid darts game
   in any lobby; clear an Okey seat's rack when its player leaves between rounds. Regression
   tests in `test/security.js` / `test/okey.js`.
3. Then the room second pass: connect Blender (start the add-on server), model the bar stool and
   poker chair first, add a floor roughness/normal map, raise the bartender on a platform.

## Screenshot tour (for comparable shots)
`Object.assign(__app.world.me, {x, z, yaw: Math.atan2(-(tx-x), -(tz-z)), pitch})`, 1440×810, High:
SW overview (-13.5, 9.5 → 0,0, -0.1) · NE overview (13.5, -9 → 0,0, -0.1) · Mitro Tycoon (-6.2, 4.4 →
-6.2,0.5, -0.4) · Poker (6.2, 4.4 → 6.2,0.5, -0.4) · Okey (-8.2, 5.2 → -10.6,7.3, -0.4) · Darts
(10.5, 3 → 15,3, 0.05) · Bar (0, -4.6 → 0,-11, 0.05) · Lounge (0, 2.6 → 0,11, -0.08).
