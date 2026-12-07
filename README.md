# MITROPOLY

A 3D first-person game room for friends, played in the browser. One room holds a **Monopoly table** (2–8 players) and a **Texas Hold'em table** (2–8 players). You walk around as a caricature character (big nose, bushy beard, floppy gnome hood, chunky sneakers), sit down at either table, and talk using proximity voice chat.

Features:
- Character editor with tabs for body, face, outfit and token, a randomize button, and your own picture on the hoodie.
- Animated characters: they walk, breathe and blink, their hoods swing, their mouths move while they talk on voice, and they do six emotes (keys 1–6). They also react by themselves when they buy property, go to jail or win.
- Dice rolls: the roller's character shakes the dice in their hand and throws them, and the camera swings over the board so everyone sees where the token lands.
- A detailed club room: a bar with a neon sign, a fireplace lounge, bookshelves, a jukebox, a ceiling fan, a working clock, and the posters (Hama Makin, Pallm Dekqimi, Dhurim Pacovi).
- Host settings: lobby name, room mood (Classic den, Midnight or High roller), Monopoly starting money and Pass GO amount, poker buy-in and blinds.
- Dice are thrown with real physics: they tumble, bounce off the board's edge and land on the rolled numbers.
- Poker chips are saved: your bankroll follows you to any poker table, in any lobby, on any day.
- Hold **Space** to peek at your poker cards. They stay face down until you do.
- A working bar: order a drink from the bartender, carry it around, sip it, and put it on the table when you sit down.
- A chalkboard next to the poker table keeps score for the evening.
- Record your own poker voice lines ("Check", "Call", "Raise", "All-in", "Fold", "Win"). Everyone hears them from your character.

## Run it locally

```bash
npm install
npm start          # http://localhost:3000
```

Open it in two browser windows to test by yourself. Microphones only work on `localhost` or over HTTPS. That means friends on other PCs need the deployed version (below).

On your own PC, poker bankrolls are saved in `data/players.json` (created on first use; delete it to reset everyone's chips).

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

### Saving poker chips on Render (database)

A Render web service forgets its files on every restart and redeploy. To keep everyone's poker bankroll, give the game a PostgreSQL database:

1. On Render, choose **New → Postgres**. Any name works. Pick the same region as the web service and the plan you want (check Render's current limits for free databases).
2. When it's ready, open the database and copy its **Internal Database URL**.
3. Open the web service → **Environment** → add `DATABASE_URL` with that URL, and save. Render redeploys.
4. The deploy log should say `poker bankrolls are saved in PostgreSQL`.

That's all: `npm install` generates the Prisma client, and the server creates the `PokerPlayer` table the first time it starts. To create it by hand instead, run `npm run db:push` with `DATABASE_URL` set. If the database can't be reached, the server logs why and falls back to the JSON file, so the game keeps working.

When the server is stopped or redeployed in the middle of a hand, everyone at the poker table keeps their chips, including what they had in the pot.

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
| Poker | **F** fold, **C** check or call. Type an amount in the bet box and press **Enter** to bet or raise. Min, ½ Pot, Pot and Max fill in the box |
| Peeking | Hold **Space** to look at your cards. On a touch screen, press and hold the cards |
| The bar | Walk up to the counter and press **E** to order. **G** sip, **X** put it down (on the bar) or throw it away |
| Anywhere | **1–6** emotes, **M** mute, **Enter** chat, **⚙️** volume and voice lines. The 🎥 button turns the dice camera on or off |

If the game runs slowly on a weak laptop, add `?lowgfx=1` to the URL. This turns off shadows and antialiasing.

## Rules

**Texas Hold'em:** no-limit poker with blinds that rotate around the table. All-ins create side pots. Each decision has a 30-second timer, after which you check if you can, otherwise you fold. A player who runs out of chips can rebuy for the lobby's buy-in.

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

## Poker: bankroll, peeking, scoreboard, voice lines

**Your bankroll.** Your chips are saved under the player ID your browser keeps, together with a hash of its private key (the key itself is never stored). They're saved when a hand ends, when you stand up and when you disconnect. Sit at any poker table later, in any lobby, and you get your saved balance back instead of a fresh buy-in. New players start with the lobby's buy-in. If you lose connection mid-hand, what you already bet stays in the pot and the rest is saved. The poker panel shows your bankroll, your biggest pot, hands won and your all-time result. You can only sit at one poker table at a time.

**Peeking.** Your two cards stay face down, on the table and in the panel. Hold **Space** and they flip up in the panel with your hand's name under it. In the room, your character leans in, cups a hand over the cards and lifts their corners, and your view tips down so you see the faces. Everyone else sees the same movement, but only ever the backs: the server only sends "peeking on/off", never your cards. Space doesn't peek while you're typing a bet or a chat message, and never makes you jump while seated.

**Bet box.** Type the amount to bet or raise to. It must be a whole number, at least the minimum raise, at most your chips. The reason shows in red while the button is disabled. Typing your whole stack turns the button into **All-in**. The server checks everything again.

**Chalkboard.** The board on the east wall, between the POKER NIGHT poster and the window, keeps score for this lobby since it was created. Everyone who has sat at the poker table gets a row, and players who left stay on it, greyed out:
- **Profit:** chips now plus chips in the current pot, minus what they started the session with, minus rebuys.
- **Rebuys:** how many times they bought back in this session.
- **Total Loss:** all the chips they lost in hands this session.

The leader gets a chalk crown and the biggest loser a chalk skull. A changed row is wiped with the eraser and written again. People who join late see the full board. The same table is in **📋 Scoreboard** in the poker panel.

**Voice lines.** Under **🎙️ My voice lines** (poker panel) or **⚙️ Settings**, record up to 4 seconds each for Check, Call, Raise/Bet, All-in, Fold and Win a pot, or upload an audio file. The recorder opens over the table, so you stay seated. If it's your turn, your timer keeps running and is shown in the panel. Your lines are kept in your browser and sent to the lobby when you join. They play from your character's mouth. For lines you haven't recorded, a table announcer reads the action out (you can switch it off in Settings). The first time you sit at the poker table, the game offers to record them.

## The bar

Walk up to the counter and press **E**. The bartender serves 🍺 Beer, 🍷 Wine, 🍸 Cocktail (martini with an olive), 🥃 Rakia, ☕ Coffee (it steams) and 🥤 Soda (straw and ice). Drinks are free and you can hold one at a time.
- **G:** take a sip. You raise the glass, gulp, and the level drops. A glass lasts about 8 sips.
- **Sitting down:** your drink waits on the table in front of your seat. G still works: you reach for it, drink, and put it back. It goes back into your hand when you stand up.
- **X:** put it down on the bar, or throw it away anywhere else.

Everyone sees what everyone is holding. The drink and how full it is are kept by the server, so they survive reconnects.

## Sound

Every sound is generated in code and comes from where it happens in the room. The listener follows your head, so a dice roll at the other table is quieter and comes from that side.
- **Footsteps** on each step of the walk cycle: a wooden thump and click, sometimes a creak. They are muffled on the rugs and louder when running. Landing a jump makes a thump.
- **Chairs** creak when anyone sits down or stands up.
- **Tables:** dice rattle in the roller's hand and click on each bounce, and tokens tap on every space. At poker you hear cards being dealt, chips, and a knock on the table for a check.
- **Fireplace:** a low roar with quiet crackles and pops. It's local: silent beyond about 6 m and louder as you walk up to it.
- **Bar:** the bartender pours, glasses clink, sips gulp, and a thrown-away glass breaks.
- **Chalkboard:** the eraser and the chalk scratching out new numbers.
- **Voice-over:** characters say short gibberish lines in their own voice ("Mine!" when buying, "Oh no!" at Jail) and their mouths move while they talk. At poker, recorded voice lines or the announcer take over.

**⚙️ Settings** has volume sliders for master, sound effects (including the fireplace), character voices and the announcer, and voice chat. Each has its own channel in `public/js/audio.js`. The sounds themselves are in `public/js/sfx.js`.

## Changing names or prices

Every property name, price and rent is in `server/game/board.js`. Edit it and restart the server. The 3D board is redrawn from that file.

## Project structure

```
server/
  index.js          Express + Socket.IO: lobby/game events, WebRTC signaling relay, voice-line clips
  rooms.js          Lobbies, seats, host, reconnects, drinks, peeking, voice lines, input sanitizing
  store.js          Saved poker bankrolls: PostgreSQL via Prisma, or data/players.json
  session.js        The lobby's poker scoreboard (Profit / Rebuys / Total Loss)
  game/board.js     Board data (names, prices, rents)
  game/cards.js     Chance / Community Chest decks
  game/engine.js    Monopoly rules engine (pure state machine)
  game/poker.js     Texas Hold'em engine (blinds, betting, side pots, showdown)
  game/pokerEval.js Poker hand ranking
prisma/
  schema.prisma     The PokerPlayer table
public/
  js/world.js       Renderer, bloom, walking/sitting, cameras (dice cam, peeking), players, drinks, bartender
  js/room.js        The detailed club room (bar, fireplace, posters, lights…)
  js/monopolyTable.js / js/pokerTable.js   The two tables and their animations
  js/avatar.js      Caricature characters, pose blending, emotes, hood physics + tokens
  js/textures.js    Procedural textures and the posters (no image files needed)
  js/pokerHud.js    Poker controls: bet box, peeking, bankroll
  js/betInput.js    Checks the typed bet
  js/chalkboard.js  The chalk scoreboard (canvas texture) and the 📋 popup table
  js/drinks.js      The six drink models
  js/voiceLines.js  Voice-line recorder, playback, announcer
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
  persist.js        Bankrolls save and reload (mid-hand disconnects, other lobbies, rebuys, restarts)
  scoreboard.js     Profit / Rebuys / Total Loss across rebuys, side pots, split pots, players leaving
  bets.mjs          The bet box rejects non-numbers, decimals, too little and too much
  browser.mjs       Two players in headless Chrome: drinks, peeking, a typed raise with a voice line, the chalkboard
```

Run the tests with `npm test`. The browser test needs Google Chrome: `npm run test:browser` (set `CHROME_PATH` if Chrome isn't found).
