# Performance

## How to measure (and how not to)
A browser window that is covered, minimised or in a background tab is throttled to about one
frame a second. FPS read from an automation window is therefore wrong. Measure **render cost**:

```js
// in the page console, inside a lobby
const w = __app.world, r = w.renderer, gl = r.getContext(), px = new Uint8Array(4);
const frame = () => { w.update(1/60); r.shadowMap.needsUpdate = r.shadowMap.enabled && w.quality.shadowFrame();
  w.quality.frame++; w.renderFrame(); };
for (let i = 0; i < 20; i++) frame(); gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);
const t0 = performance.now(); for (let i = 0; i < 120; i++) frame();
gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px); (performance.now() - t0) / 120  // ms per frame
```
`readPixels` forces the GPU to finish, so the number includes GPU time. Set the camera first with
`Object.assign(w.me, { x, z, yaw, pitch })`. Pin a level with `w.quality.setMode('high')`.

## Results (2026-12-08)
Conditions: AMD Radeon RX 6600, Chromium via Playwright (ANGLE D3D11), 1440×810, DPR 1, one
player alone in the room, 120 frames per spot. Single runs; expect ±0.5 ms of noise. **Not** a
measurement on low-end hardware and not an FPS figure.

| ms per frame | lounge | centre | bar | corner |
|---|---|---|---|---|
| Baseline (main) High | 2.04 | 2.90 | 3.71 | 2.10 |
| Baseline Medium | 1.99 | 2.36 | 3.35 | 1.72 |
| Baseline Low | 0.62 | 1.02 | 2.52 | 0.80 |
| **Now** Ultra | 2.14 | 3.28 | 4.21 | 2.46 |
| **Now** High | 1.84 | 2.54 | 3.29 | 2.36 |
| **Now** Medium | 2.30 | 2.85 | 3.97 | 2.25 |
| **Now** Low | 0.81 | 1.13 | 3.02 | 1.52 |
| **Now** Potato | 0.62 | 2.20 | 5.28* | 1.73 |

\* measured right after switching levels (shader recompiles); treat as an outlier, re-measure.

Reading: the atmosphere pass (captured reflections, contact shadows, dust, cones, grade) costs
nothing measurable at High on this GPU. All levels are far under the 16.6 ms budget **on this
machine**; the 60 fps mid-range and 30 fps low-end targets are still untested.

Baseline scene, High: 76–353 draw calls and 63k–264k triangles per frame depending on the view
(shadow frames are the high end), 498 meshes, 12 lights of which 3 cast shadows, 379 geometries,
63 textures, JS heap ~32 MB. Draw calls after the pass were not re-counted (it adds: 1 contact
mesh, 1 points cloud, 2 cones, 1 fullscreen pass, 2 point lights, 9 small bar meshes pre-merge).

## The bigger club, 16 players (2027-01-01)
`test/browser-perf.mjs` with `ANGLE=d3d11`, same graphics card. Average draw calls a frame / most triangles:

| | overview | bar | okey | darts | lounge | centre | poker |
|---|---|---|---|---|---|---|---|
| Low | 19 / 35k | 138 / 149k | 97 / 116k | 47 / 61k | 158 / 139k | 398 / 234k | 601 / 393k |
| Medium | 111 / 810k | 189 / 807k | 252 / 1383k | 165 / 898k | **291** / 1331k | 544 / 1490k | 815 / 1924k |
| High | 254 / 1367k | 347 / 1462k | 559 / 2486k | 317 / 1443k | 601 / 2405k | 1121 / 2731k | 1565 / 3626k |

The lounge on Medium is the one close to its limit (300): it looks through two doors. Phone textures:
191 MB of 200. Both had gone over with the televisions, the wall pictures and the cat; the cat is now one
piece per joint (it was 30 meshes) and door signs are 512 px on phones. Look at these two first when adding something.

## 16 players, every table (2026-12-09)
Conditions: RX 6600, Chromium/ANGLE D3D11, 1440×810, 15 bots added in-page (8 at poker, 4 at Okey,
2 at Mitro Tycoon, 1 walking) + 1 player. Whole-frame counts (shadow and bloom passes included), average
of 6 frames; "max" is a shadow-refresh frame. Same harness as `test/browser-perf.mjs`.

| Level | overview | bar | Okey | darts | lounge | room centre | over the poker table |
|---|---|---|---|---|---|---|---|
| High: calls | 152 | 206 | 218 | 177 | 169 | 523 | 687 (max 819) |
| Medium: calls | 113 | 178 | 173 | 137 | 132 | 489 | 643 |
| Low: calls | 20 | 107 | 68 | 43 | 43 | 404 | 538 |
| Triangles (High, max) | 202k | 221k | 249k | 226k | 230k | 304k | 490k |

What changed it: the bar bottles used `transmission`, which made three.js render the whole scene a
second time every frame (−45% draw calls everywhere, poker view on Low 61 ms → 6 ms); characters merge
per joint (53 → 42 meshes); simpler characters past 6 m / 15 m; the darts corner merged.

**Budget status:** under 600k triangles in every view. Under 300 draw calls in the typical views at
every level. **Not met** in the two crowded views (room centre with 14 characters in view, standing
over a full poker table): each nearby character still costs ~40 draw calls. The fix is one skinned
mesh per character (a rig rewrite) — not done. 30-minute soak: not run; the leak check in
`browser-perf.mjs` (8 rounds of 15 players joining/leaving + level switches) is the stand-in.
FPS on a mid-range laptop / integrated GPU: **not measured** (no such hardware here).

## After the graphics upgrade (2026-12-31)
Same benchmark (`test/browser-perf.mjs`), each level on a page that started on it: shapes are built for
the starting level. Average calls (max on a shadow frame), and the most triangles in a frame. The high-poly
shapes and the extra passes cost more than before on Medium and High; Low stays close to the old numbers.

| Level | overview | bar | Okey | darts | lounge | room centre | over the poker table |
|---|---|---|---|---|---|---|---|
| High | 399 (736), 2.3M | 450 (676), 2.3M | 554 (944), 2.6M | 466 (821), 2.3M | 487 (853), 2.5M | 1184 (1563), 2.9M | 1549 (2002), 3.7M |
| Medium | 192 (497), 1.4M | 232 (433), 1.3M | 265 (618), 1.6M | 218 (522), 1.4M | 281 (616), 1.6M | 588 (925), 1.7M | 714 (1102), 2.1M |
| Low | 21, 28k | 113, 124k | 70, 52k | 48, 35k | 86, 69k | 412, 184k | 531, 347k |

Over the full poker table: about 4 ms a frame on Medium and 8 ms on High on the development PC. Emulated
phone with 16 players: steady 30 FPS, 98 MB of textures. **Not measured:** real phones, integrated graphics.

## Budgets (targets, not claims)
| Level | Frame budget | Draw calls | Shadow lights |
|---|---|---|---|
| Ultra / High | 8 ms on a mid-range GPU | ≤ 400 | 3 |
| Medium | 12 ms integrated GPU | ≤ 300 | 3 @1024 |
| Low / Potato | 33 ms low-end | ≤ 200 | 0 |

## Levels (`public/js/perf.js`)
Potato, Low, Medium, High, Ultra. `auto` starts at High on ≥8 threads (else Medium), steps down
after ~2.5 s over 24 ms/frame, steps up (twice at most, never into Ultra) after 20 s under 11 ms.
Frames over 500 ms are throttling, not slowness, and are ignored. Settings → Graphics picks a level.

## Open work
Measure with 8 and 20 players; measure on an integrated GPU; count draw calls per level; consider
instancing the chairs and bottles; dynamic resolution instead of level steps.
