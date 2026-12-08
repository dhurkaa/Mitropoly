# Performance

## How to measure (and how not to)
A browser window that is covered, minimised or in a background tab is throttled to about one
frame a second. FPS read from an automation window is therefore wrong. Measure **render cost**:

```js
// in the page console, inside a lobby
const w = __app.world, r = w.renderer, gl = r.getContext(), px = new Uint8Array(4);
const frame = () => { w.update(1/60); r.shadowMap.needsUpdate = r.shadowMap.enabled && w.quality.shadowFrame();
  w.quality.frame++; w.useBloom ? w.composer.render() : r.render(w.scene, w.camera); };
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
