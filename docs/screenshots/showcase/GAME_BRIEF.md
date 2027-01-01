# MITRO TYCOON — brief for brainstorming

**What it is.** A 3D first-person clubhouse that runs in the browser, made for a group of friends.
You walk around one big room as a caricature character (big nose, bushy beard, gnome hood, chunky
sneakers), sit down at any table, and talk with proximity voice chat. Up to 20 people in a lobby,
joined with a 5-letter code. No install, no account.

**Setting and tone.** An underground Balkan gaming lounge: dark wood, leather, brass, green felt,
a pink neon "MITRO TYCOON" sign over the bar, a fireplace, joke posters of the regulars ("WANTED",
fight-night and movie posters). Funny on purpose; the room takes itself seriously, the people don't.

**What you can do today**
- **Mitro Tycoon-style board game** (2–8): auctions, trades, physics dice, a dice camera, and the
  owner can "let it slide" instead of charging rent. Board uses local place names and "Maka".
- **Texas Hold'em** (2–8): side pots, hold Space to peek at your cards, typed bets, recordable
  voice lines ("All-in!"), a chalkboard on the wall that keeps the night's score.
- **Okey** (Turkish tile rummy, 2–4): you drag tiles on a 3D rack; classic points or played for Maka.
- **Darts** (1–8): first-person aiming with hand sway and a power wind-up; 301/501, Cricket,
  Cricket-Style 21, Around the Clock; chalk scoreboard on the cabinet doors.
- **The bar**: a bartender serves six drinks you carry, sip and put on the table.
- **Cigarettes** (optional, can be hidden): buy a pack from a machine, offer one to a friend, and
  flick the butt — it can land in someone's drink, the dartboard, the fireplace, or set off the
  smoke alarm.
- **Emotes**: wave, dance, laugh, facepalm, cheer, clap; characters also react to game events.
- **Maka**: a fictional, saved currency (your poker bankroll). Not purchasable, not redeemable.
- **Character editor**: body, face, outfit, board-game token, your own picture on the hoodie.
- **Two HUD styles**: "immersive" (default: the room on screen, UI only when there is a decision,
  hold TAB for everything) and classic panels. Both appear in the screenshots.

**How it is built.** Three.js in the browser, Node + Socket.IO server that decides every roll,
card, tile and dart, WebRTC voice. Everything is procedural: no image, model or audio files.

**Known weak spots (ideas welcome here)**
- Furniture and characters are simple shapes; hands are mittens; animation has no blending or IK.
- The main menu is a card on a gradient with emoji buttons, not a live view of the room.
- Little to do away from the tables: no couch sitting, jukebox, dancing together, photos.
- No progression, profiles, achievements or cosmetics to earn.
- Only one room; three lighting moods (classic, midnight, high roller).

**What I want ideas for.** Things that make friends want to spend the evening here: social
activities and physical comedy in the room, a fifth game (billiards is the front-runner), cosmetic
progression that isn't a grind, a better menu and character studio, and ways to make the room and
characters look and move better — while keeping it running on an ordinary laptop.

## Screenshots (file names say what they show)
01–06 menu, character editor tabs, host settings · 07–25 the room and every corner ·
26–31 another player and emotes · 32–34 bar menu, drink, darts setup · 35–40 poker (classic HUD):
seat view, peeking, TAB overlay, emote wheel, Esc menu · 41–44 Okey · 45–55 the board game:
dice, dice camera, buying, rent decision, overhead view, property list · 56–60 the immersive HUD ·
61–64 players seen from the room, sit prompt, east wall · 65–66 darts at the throw line.
