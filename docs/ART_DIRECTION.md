# Art direction

**Underground Balkan gaming lounge.** Dark walnut, oxblood leather, brass, green felt, pink neon,
firelight. Stylised shapes with believable materials and light. Funny on purpose: caricature
people in a room that takes itself seriously.

## Light (the rule that matters most)
Pools of warm light in a dim room. Each activity has its own pool: billiard lamps over the
tables, pendants over the bar, the fire in the lounge, picture lamps on the boards. Between
pools it is dim but never black: you can always read the floor, the walls and the ceiling.
- Key: table spot lamps (the only shadow casters), ~3000 K.
- Fill: one hemisphere light, set by eye per mood in `ROOM_THEMES` (room.js).
- Bounce and reflections: a cube map captured from the room itself (atmosphere.js). Never go back
  to a generic studio environment: it flattens everything.
- Accents: neon (pink, flickers), jukebox (cycling), fire (flickers), EXIT green.
- Bloom is for emissive things only (threshold 0.97). Vignette 0.34, dither on. No depth of
  field, no lens dirt, no chromatic aberration.

## Materials
| Surface | Colour | Roughness | Notes |
|---|---|---|---|
| Walnut (furniture, beams) | `#3b2416` | 0.45 | grain texture |
| Wainscot trim | `#2a170c` | 0.4 | |
| Floor planks | `#d9c2a8` × map | 0.55 | wants a roughness/normal map next |
| Leather | `#7a1d1d`, `#5a3420` | 0.45–0.5 | |
| Brass | `#c9a14a` | 0.25, metal 0.9 | |
| Chrome | `#e6eaee` | 0.24, metal 0.82 | not a perfect mirror: the room is dark |
| Back-bar mirror | `#8fa0ad` | 0.32, metal 1 | smoked, so lamps glow in it instead of glaring |
| Felt | per mood | ~0.95 | |
| Wallpaper | `#2f4a3e` + gold motif | 0.9 | |

## Moods (host setting)
Classic den (built), Midnight (built), High roller (built). Planned after the room is excellent:
Retro Balkan café, Winter clubhouse.

## Characters
Keep: big noses, bushy beards, gnome hoods, chunky sneakers, the bartender's handlebar.
Improve next: hands (mittens today), shoes, clothing folds, silhouettes per build.

## Checklist for any visual change
Look at it from: spawn, each table seat, the bar, the two far corners, overhead table view.
On High and on Low. In all three moods. Then measure (PERFORMANCE.md) and keep both screenshots.

## Known visual debts (2026-12-08)
Furniture is primitive geometry (bar front, stools, chairs, couch); floor is saturated orange in
wide views and has no surface detail; bartender half-hidden by the counter; light cones are faint
and only over two tables; no modelled assets yet (Blender was not connected).
