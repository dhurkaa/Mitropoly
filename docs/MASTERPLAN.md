# Masterplan — MITRO TYCOON Ascension

Goal: a browser clubhouse friends want to spend evenings in. Quality over quantity; the existing
personality (Maka, caricatures, posters, inside jokes) is the product, not decoration.

| Phase | Scope | State |
|---|---|---|
| 0 Foundation | clone, audit, baselines, docs, CI | **done** (2026-12-08) |
| 1 Graphics | room atmosphere, materials, lighting, furniture, menu, HUD | **started**: atmosphere pass + presets shipped; furniture models, menu, HUD restyle open |
| 2 Animation & immersion | locomotion, expressions, first-person hands, cameras, audio | not started |
| 3 Perfect the four games | Mitro Tycoon, Poker, Okey, Darts feel and UI | not started |
| 4 Multiplayer & security | identity, wallet ledger, reconnection, abuse | **started**: critical wallet hole + rate limits fixed; see SECURITY.md for the open list |
| 5 Social | activities, creator, profiles, achievements, moderation | not started |
| 6 Expansion | one new game (eight-ball billiards preferred) | not started |
| 7 Cinematic | photo mode, highlights, share cards | not started |
| 8 Production validation | stress, security review, benchmarks, promo package | not started |

## Order of work inside the next phases (by value per effort)
1. **Wallet integrity (Phase 4, before anything public):** SECURITY.md H2–H4, M1–M3.
2. **Room, second pass (Phase 1):** modelled furniture via Blender (bar front, stools, poker
   chairs, couch), floor and wall material maps (normal/roughness), bartender on a platform,
   a real cinematic main menu rendered from the room instead of the card on a gradient.
3. **Characters (Phase 2):** action crossfade and a small action queue, two-bone IK for hands on
   props and feet on the floor, first-person hands for dice / cards / chips / tiles / darts.
4. **Game feel (Phase 3)** one table at a time, poker first (it carries the economy).
5. Everything else in the table above, in order.

## Rules of engagement
- Keep the game runnable and the tests green at every commit.
- Measure before and after every visual change (PERFORMANCE.md) and look at it in the browser.
- One exceptional thing beats ten half-built ones. No placeholder features, no dead buttons.
- Owner approval needed for: money, deploys, production data, destructive migrations, publishing.
