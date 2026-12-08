# Interface design system

Status: this documents **what the UI is today** plus the rules new UI must follow. The visual
restyle of menu and HUD (Phase 1/5) has not been done; do not treat the current look as final.

## Principle
The player sees the room, not panels. UI appears when there is a decision and leaves when it is
made: contextual prompt, decision pill/card, world-space label, hold-TAB overlay, Esc menu.

## Tokens today (`public/css/style.css :root`)
`--bg #0f1220` · `--panel rgba(16,20,34,.78)` · `--panel-solid #161b2e` · `--line rgba(255,255,255,.09)`
· `--text #eef1f8` · `--muted #9aa3b8` · `--gold #ffc940` · `--red #e5484d` · `--green #2fbf71`
· `--blue #4c8dff` · radius 14px. Fonts: Fredoka (display), Inter (text), Gochi Hand (chalk).

## Direction for the restyle (proposal — needs a design pass in the browser)
- Palette from the room, not from a dashboard: walnut `#1c120b` panels, parchment `#f1e4c8` text,
  brass `#c9a14a` for focus and primary actions, oxblood `#7a1d1d` for danger, felt green for
  success. Retire the blue-grey glass.
- One display face with character for titles and numbers on boards; one quiet text face.
- Controls are objects: brass plates, chalk, card stock, chips. Corners 4–6 px, not pills.
- Original line icons instead of emoji for every control (emoji stay in chat and jokes).
- Motion: 150–250 ms, ease-out, only to show where something came from. Respect
  `prefers-reduced-motion` and add an in-game reduced-motion setting.

## Rules for every control
Real `<button>`/`<input>`/`<select>` with a label; visible focus ring (brass); keyboard reachable;
44 px minimum hit height on touch; text contrast ≥ 4.5:1; every key hint shown next to its action;
nothing that looks clickable does nothing. Native controls must be themed (`color-scheme: dark`).

## Screens to design (none restyled yet)
Main menu (live room behind it; Play, Host, Join, Customize, Profile, Settings) · lobby creation ·
character studio · settings · loading · connection lost · match results · host admin.
