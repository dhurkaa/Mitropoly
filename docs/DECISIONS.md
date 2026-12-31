# Decisions

| Date | Decision | Why |
|---|---|---|
| 2026-12-08 | Keep the no-build, zero-asset architecture | It works, loads fast and has no licensing surface. Modelled GLBs may be added where they clearly win. |
| 2026-12-08 | Reflections and bounce light come from a cube map captured from the room; fill is a hemisphere light tuned per mood | The generic studio environment map was doing most of the lighting and flattened the room. Cost: one capture at load and on theme change. |
| 2026-12-08 | Contact shadows are baked quads, not screen-space AO | One draw call, works on Potato, no noise. Real AO can be added on Ultra later. |
| 2026-12-08 | Five graphics levels; auto never picks Ultra; frames > 500 ms are ignored | A covered window is throttled to 1 fps and used to drop the game to Low for good. |
| 2026-12-08 | Identity is checked before entering a lobby (`admit`) and again inside (`Room.record`) | Player IDs are public; the secret is the only credential. Two layers because the store cache is shared. |
| 2026-12-08 | Rate limits are per connection, token buckets, generous | Stop floods without touching normal play; per-IP limits wait for a deployment decision (proxies). |
| 2026-12-08 | Local movement is sub-stepped with real elapsed time | Walking speed depended on frame rate below 20 fps. |
| 2026-12-08 | Static files are cached only when `NODE_ENV=production` | Edits didn't show up in development. |

| 2026-12-09 | Name MAK PUB; the default Monopoly board stays MITROPOLY; storage keys unchanged | Owner's request; renaming keys would wipe wallets. |
| 2026-12-09 | Custom board = fixed layout + editable content; cards keep their actions | Keeps the rules engine and its tests valid; only data changes. |
| 2026-12-09 | Host's "Passing GO" setting defaults to the board's own salary | The board now carries one; an explicit host value still overrides. |
| 2026-12-09 | Okey: hide your own body in the seat view instead of trimming it | The camera sits over the rack; nothing of you is useful there. |
| 2026-12-09 | Character LOD by rebuilding the rig with lower-poly shapes | Reuses the procedural rig; one rebuild a frame at most. |
| 2026-12-31 | Generated characters are driven by the caricature's joints instead of animation clips | One animation system: grips, seats, table rules and new emotes work on every body. |
| 2026-12-31 | Picture checks run on our server and block when they can't run | Nothing leaves the server unchecked, and no second paid service. Cost: about 550 MB of memory while checking, so small servers keep the feature off. |

## Open — need the owner
1. **Maka faucet (SECURITY H2):** fixed starting balance and a minimum rebuy wait would change
   current house rules. How strict?
2. **Property-game branding** before any commercial step: new name and board identity.
3. **Okey for Maka (H4):** require every seated player to opt in?
4. **CSP and self-hosted fonts:** fine to drop the Google Fonts CDN?
5. **Accounts / recovery:** today a cleared browser loses the wallet. Optional recovery code?
