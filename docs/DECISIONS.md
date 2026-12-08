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

## Open — need the owner
1. **Maka faucet (SECURITY H2):** fixed starting balance and a minimum rebuy wait would change
   current house rules. How strict?
2. **Property-game branding** before any commercial step: new name and board identity.
3. **Okey for Maka (H4):** require every seated player to opt in?
4. **CSP and self-hosted fonts:** fine to drop the Google Fonts CDN?
5. **Accounts / recovery:** today a cleared browser loses the wallet. Optional recovery code?
