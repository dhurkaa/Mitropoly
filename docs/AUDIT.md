# Audit — state of the game at commit d881ab9 (main, 2026-12-08)

Method: read the server entry point, room, renderer and quality code directly; two read-only
sub-audits (server integrity; animation + protocol); ran the game in a real-GPU Chromium via
Playwright and looked at every area. Screenshots: `docs/screenshots/baseline/`.

## What is already good (do not rewrite)
- Four complete games with server-authoritative rules and a serious test suite (400 bot Mitro Tycoon
  games, ~14k poker hands with chip conservation, 3000 Okey rounds, darts scoring for every ring).
- Hidden information is handled correctly: per-recipient poker and Okey snapshots, peeking shares
  only on/off.
- Zero-asset pipeline: procedural textures, geometry and audio. Loads fast, nothing to license.
- Performance engineering exists: static mesh merging, shadow redraw every n-th frame, far avatars
  updated every 4th frame, shader warm-up, adaptive quality.
- An immersive HUD philosophy that is actually implemented (contextual prompts, TAB overlay, world
  labels) and a README that documents everything.

## Weaknesses found (ordered by impact)
| # | Area | Finding | Evidence |
|---|---|---|---|
| 1 | Security | A saved wallet could be read and spent from another lobby by anyone who knew the (public) player ID | SECURITY.md H1 — **fixed** |
| 2 | Economy | Maka can be minted: new IDs are free and get the host-chosen buy-in (≤20000); host can set rebuy wait 0 | SECURITY.md H2 — open |
| 3 | Security | No rate limits on move / chat / rtc / avatar; no security headers | **fixed** |
| 4 | Graphics | Lighting came mostly from a generic studio environment map: flat fill, black ceiling, nothing grounded on the floor, metals reflecting a room that isn't there | baseline 04, 10 — **addressed** by the atmosphere pass |
| 5 | Graphics | Auto quality dropped to Low whenever the window was covered (browser throttles to 1 fps) and could only climb back twice | measured: level went high → low in a hidden window — **fixed**, test/quality.mjs |
| 6 | Graphics | No graphics setting in the UI at all (only auto and `?lowgfx=1`) | **fixed**: Settings → Graphics |
| 7 | Graphics | Furniture is boxes and cylinders (bar front, stools, chairs, couch); bartender is mostly hidden behind the counter; the floor is one flat colour map | baseline 07, 10 — open |
| 8 | Menu | Main menu is a card over a gradient with emoji buttons; no live room behind it | baseline 01 — open |
| 9 | Animation | One action slot, no crossfade or queue, no IK, Euler lerp with fixed easing; first-person hand exists only for the cigarette flick | ANIMATION_SYSTEM.md — open |
| 10 | Netcode | Remote movement is exponential smoothing toward the latest packet (no timestamps or buffer); positions are clamped but not validated | MULTIPLAYER_PROTOCOL.md — open, low risk (cosmetic) |
| 11 | Persistence | Corrupt JSON store starts empty and then overwrites the file; a database outage silently falls back to the JSON file | SECURITY.md M2 — open |
| 12 | Dev | Static files were cached for an hour in development, so edits didn't show | **fixed** (cache only when NODE_ENV=production) |
| 13 | Ops | No CI, no `.env.example`, no readiness endpoint | **fixed** (unit tests in Actions, `/ready`) |
| 14 | A11y | Emoji used as control icons; unstyled native controls in places; no reduced-motion setting | open |

## Not verified in this audit
Voice chat with real microphones and several peers; mobile/touch; behaviour with 20 players;
the PostgreSQL backend (only the JSON store ran here); frame rate on low-end hardware.
