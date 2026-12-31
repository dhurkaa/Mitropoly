# Animation system (as built — `public/js/avatar.js`, driven by `world.js`)

## Rig
Rigid meshes on a joint tree, no skinning. `rig.scale = cfg.height`. Joints (`this.j`):
`body → hips → hipL/R → kneeL/R → footL/R`, `hips → spine → shL/R → elL/R → handL/R`,
`spine → neck → head` (head ×1.32). Limbs are capsules hanging −Y from a pivot. After building,
`mergeChildren` merges each joint's static meshes per material; pupils, eyelids, mouth and the
shirt print stay separate (`userData.dynamic`). Any config change rebuilds the rig.

## Pose model
`targetPose(t)` returns Euler targets per joint plus body height/rotation. Base state, in order:
seated → airborne → moving (`speed > 0.15`) → idle. Then prop overlays (drink, cigarette, dart
pull, poker peek), then the action overlay. `update(dt)`: advance time and the action → walk
phase (fires `onStep` at foot contacts) → landing → ease every joint toward its target with
`k = 1 − exp(−dt·(action ? 18 : 11))` → body → blink → mouth → hood spring chain.

| Piece | How |
|---|---|
| Walk / run | one procedural sine cycle; `run = clamp((speed−2)/3)` scales stride, knees, arms; WALK 3.2, RUN 6 m/s |
| Jump | `vy = 4.6`, gravity 13; fixed tuck pose in the air |
| Idle | breathing on spine/shoulders, weight shift, arm sway; blink 0.14 s every 2–6 s |
| Seated | fixed pose + finger tap; poker peek leans in by `peekW` |
| Look | `lookYaw/lookPitch` split neck 45 % / head 55 %, pupils follow |
| Mouth | flaps while the voice flag or `talk(seconds)` is active; laugh holds it open |
| Hood | 9-segment damped spring chain reacting to velocity, turn rate and bounce |

## Actions
`play(name, dur)` sets the single action slot `{name, t, dur}`.
- Emotes (`EMOTES`): wave, dance, laugh, facepalm, cheer, clap (2.2–4.5 s), 0.25 s fade in/out.
- `DRINK_ACTIONS`: receive, sip, sipSeated, toss, putdown.
- `ACTIONS`: light, puff, puffSeated, give, take, lightOther, buy, reach, flick, slam, dartThrow,
  pull, cigFlick, bonk, cough, crumple, grind, stub. Dice `shake`/`throw` take a caller duration.
- First-person hand (`world.buildFpHand`): a separate palm + fingers shown **only** for your own
  cigarette flick while walking.
- Far or off-screen avatars update every 4th frame with the accumulated time.

## Limitations (the Phase 2 work list)
1. One action slot: a new `play()` cuts the old one; no queue, no crossfade between actions.
2. No IK: hands don't truly reach props, feet slide (the walk cycle isn't foot-locked).
3. Per-axis Euler lerp with one easing constant: transitions feel uniform.
4. No turn-in-place, start/stop or landing-recovery poses.
5. First-person hands exist for one action; dice, cards, chips, tiles and darts have none.
6. Reactions are triggered ad hoc from game events in `world.js`; there is no reaction table,
   so hidden-information safety is by convention, not structure.

## Direction
Keep the procedural rig (it is the look). Add: an action layer with blend-in/out and a
two-entry queue; two-bone analytic IK for arms (prop targets) and legs (floor); a reaction map
`event → {emote, delay, who}` fed only by public events; a shared first-person hand rig driven by
the same action names as the third-person avatar.
