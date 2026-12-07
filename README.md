# MITROPOLY

A 3D first-person game room for friends, played in the browser. One room holds a **Monopoly table** (2–8 players) and a **Texas Hold'em table** (2–8 players). You walk around as a caricature character (big nose, bushy beard, floppy gnome hood, chunky sneakers), sit down at either table, and talk using proximity voice chat.

Features:
- Character editor with tabs for body, face, outfit and token, a randomize button, and your own picture on the hoodie.
- Animated characters: they walk, breathe and blink, their hoods swing, their mouths move while they talk on voice, and they do six emotes (keys 1–6). They also react by themselves when they buy property, go to jail or win.
- Dice rolls: the roller's character shakes the dice in their hand and throws them, and the camera swings over the board so everyone sees where the token lands.
- A detailed club room: a bar with a neon sign, a fireplace lounge, bookshelves, a jukebox, a ceiling fan, a working clock, and the posters (Hama Makin, Pallm Dekqimi, Dhurim Pacovi).
- Host settings: lobby name, room mood (Classic den, Midnight or High roller), Monopoly starting money and Pass GO amount, poker buy-in and blinds.
- Dice are thrown with real physics: they tumble, bounce off the board's edge and land on the rolled numbers.

## Run it locally

```bash
npm install
npm start          # http://localhost:3000
```

Open it in two browser windows to test by yourself. Microphones only work on `localhost` or over HTTPS. That means friends on other PCs need the deployed version (below).

## Deploy for friends (Render, free)

1. Push this folder to a GitHub repo.
2. On https://render.com, choose **New → Web Service** and pick the repo.
3. Settings:
   - **Runtime:** Node
   - **Build command:** `npm install`
   - **Start command:** `npm start`
   - **Instance type:** Free
4. Deploy, then open the `https://<name>.onrender.com` URL.

One person clicks **Host a lobby**, then shares the 5-letter code or the invite link (click the code at the top to copy it). Everyone else enters the code and clicks **Join**.

> On the free plan, Render puts the server to sleep after 15 minutes without visitors. The first visit after that takes about 30–60 seconds to wake it up. Lobbies live in memory, so a restart or redeploy ends any running games.

### Voice chat behind strict networks (optional)

Voice connects peer-to-peer using Google's STUN servers, which works for most home networks. If one friend can never hear the others (some mobile hotspots and university or corporate networks), add a TURN server through environment variables on Render:

```
TURN_URL=turn:your.turn.server:3478
TURN_USERNAME=...
TURN_CREDENTIAL=...
```

Alternatively, `ICE_SERVERS` accepts a full JSON array of RTCIceServer objects.

## Controls

| Where | Control |
| --- | --- |
| Walking | Click the view to look around. **WASD** move, **Shift** run, **Space** jump, **Esc** free the mouse, **E** sit at a nearby chair |
| At a table | Hold **right mouse** and drag to look around, **scroll** to zoom, **V** overhead view, **Q** stand up |
| Monopoly | **R** roll, **B** buy, **E** end turn. Hover a space to see its card |
| Poker | **F** fold, **C** check or call. Use the slider or the ½ Pot / Pot buttons to raise |
| Anywhere | **1–6** emotes, **M** mute, **Enter** chat. The 🎥 button turns the dice camera on or off |

If the game runs slowly on a weak laptop, add `?lowgfx=1` to the URL. This turns off shadows and antialiasing.

## Rules

**Texas Hold'em:** no-limit poker with blinds that rotate around the table. All-ins create side pots. Each decision has a 30-second timer, after which you check if you can, otherwise you fold. A player who runs out of chips can rebuy, and anyone who stands up keeps their chips for when they sit back down.

**Monopoly** uses the classic rules and amounts:
- Everyone starts with 1500 Maka and collects 200 Maka for passing GO.
- Doubles roll again. Three doubles in a row sends you to Jail.
- To leave Jail, pay 50 Maka, use a card, or roll doubles. After 3 failed tries you must pay.
- A property nobody buys goes to an auction with a timer.
- Rent doubles on an unimproved full colour set. Stations charge 25, 50, 100 or 200 Maka depending on how many the owner has. Utilities charge 4× the dice roll, or 10× if the owner has both.
- Houses must be built and sold evenly across a set. The bank has 32 houses and 12 hotels.
- Mortgaging pays half the property's price. Unmortgaging costs that amount plus 10%. Receiving a mortgaged property in a trade costs 10% interest.
- Players can trade cash, properties and Get Out of Jail Free cards. A property can't be traded while its set has buildings.
- If you can't pay what you owe, you raise money or go bankrupt. A bankrupt player's assets go to the creditor, or back to the bank if the debt was to the bank.
- Free Parking does nothing.

## Sound

Every sound is generated in code and comes from where it happens in the room. The listener follows your head, so a dice roll at the other table is quieter and comes from that side.
- **Footsteps** on each step of the walk cycle: a wooden thump and click, sometimes a creak. They are muffled on the rugs and louder when running. Landing a jump makes a thump.
- **Chairs** creak when anyone sits down or stands up.
- **Tables:** dice rattle in the roller's hand and click on each bounce, and tokens tap on every space. At poker you hear cards being dealt, chips, and a knock on the table for a check.
- **Fireplace:** a low roar with random crackles and pops.
- **Voice-over:** characters say short gibberish lines in their own voice ("Mine!" when buying, "Oh no!" at Jail, "Ship it!" when winning a pot) and their mouths move while they talk.

Sound effects, voice-over and voice chat each have their own channel in `public/js/audio.js`. The sounds themselves are in `public/js/sfx.js`.

## Changing names or prices

Every property name, price and rent is in `server/game/board.js`. Edit it and restart the server. The 3D board is redrawn from that file.

## Project structure

```
server/
  index.js          Express + Socket.IO: lobby/game events, WebRTC signaling relay
  rooms.js          Lobbies, seats, host, reconnects, input sanitizing
  game/board.js     Board data (names, prices, rents)
  game/cards.js     Chance / Community Chest decks
  game/engine.js    Monopoly rules engine (pure state machine)
  game/poker.js     Texas Hold'em engine (blinds, betting, side pots, showdown)
  game/pokerEval.js Poker hand ranking
public/
  js/world.js       Renderer, bloom, walking/sitting, cameras (incl. dice cam), players
  js/room.js        The detailed club room (bar, fireplace, posters, lights…)
  js/monopolyTable.js / js/pokerTable.js   The two tables and their animations
  js/avatar.js      Caricature characters, pose blending, emotes, hood physics + tokens
  js/textures.js    Procedural textures and the posters (no image files needed)
  js/pokerHud.js    Poker controls
  js/boardLayout.js Board texture painting + space geometry
  js/hud.js         Game UI (actions, auction, trades, properties, tooltips)
  js/voice.js       Proximity voice (WebRTC mesh + Web Audio HRTF panners)
  js/audio.js       Shared audio system: one AudioContext, sfx / voice-over / voice channels, listener
  js/sfx.js         All synthesized sounds: footsteps, chairs, dice, chips, fireplace, character voices
  js/dicePhysics.js Rigid-body dice throw, simulated up front and played back
  js/posters.js     Extra poster artwork (wanted, movie and fight posters)
  js/customizer.js  Character editor + image upload (cropped/compressed to 256px)
  js/main.js        App controller / socket wiring
test/
  rules.js          Targeted rule checks
  simulate.js       400 random bot games checking engine invariants
  poker.js          Hand ranking + ~14,000 simulated poker hands (chips are never created or lost)
```

Run the tests with `npm test`.
