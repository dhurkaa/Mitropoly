# MakPub

MakPub (the pub where you play for Maka) is a 3D first-person club for friends, played in the browser. It is a building of 50 × 36 m with a Main Hall, Games Room, Back Room, Liar's Corner, VIP Lounge, entrance and restroom. In it stand a **Mitro Tycoon table** (2–8 players), a **Texas Hold'em table** (2–8), a **Blackjack table** with a live dealer (1–7), an **Okey table** (2–4), a **dartboard** (1–8), a **pool table** (1–4), and tables for **Spiuni** (3–8), **Werewolf** (5–16) and **Gënjeshtari** (2–4). You walk around as a caricature character of your own making, sit down at any table, and talk using proximity voice chat.

Features:
- Character editor with tabs for body, face, outfit and token, a randomize button, and your own picture on the hoodie. **🎨 Match my colours** (Outfit tab) takes the skin, hair and clothes colours from a picture; the picture never leaves your device.
- Animated characters: they walk, breathe and blink, their hoods swing, their mouths move while they talk on voice, and they do six emotes (keys 1–6). They also react by themselves when they buy property, get taken to the station or win.
- Dice rolls: the roller's character shakes the dice in their hand and throws them, and the camera swings over the board so everyone sees where the token lands.
- A detailed club room: a bar with a neon sign, a fireplace lounge, bookshelves, a jukebox, a ceiling fan, a working clock, and posters of fights, films and wanted uncles that never existed.
- Host settings: private or public lobby, lobby name, interior (six looks, see [The club](#the-club)), Mitro Tycoon starting money and PAYDAY salary, poker buy-in and blinds, the poker rebuy waits, the price of a pack of cigarettes and a darts entry fee. The last three can also be changed later under **🏠 House rules** in the Lobby panel.
- Dice are thrown with real physics: they tumble, bounce off the board's edge and land on the rolled numbers.
- Poker chips are saved: your bankroll follows you to any poker table, in any lobby, on any day.
- Hold **Space** to peek at your poker cards. They stay face down until you do.
- A working bar: order a drink from the bartender, carry it around, sip it, and put it on the table when you sit down.
- A chalkboard next to the poker table keeps score for the evening.
- Record your own voice lines ("Check", "Call", "Raise", "All-in", "Fold", "Win", and "Okey finish"). Everyone hears them from your character.
- Poker rebuys have a cooldown that grows each time (5, 15, 30 minutes, then doubling).
- Mitro Tycoon owners can let someone off the rent, or never charge a friend at all (🤝).
- Playable darts on the east wall, thrown in first person: 301 and 501 (straight or double in, straight or double out), Standard Cricket (1v1, 2v2 teams or free-for-all), 21 (Twenty One: solo practice with a saved personal best, or head-to-head with a coin flip and a tiebreaker) and Around the Clock. The score is chalked on the cabinet doors next to the board.
- An Okey table (a traditional rummy game with tiles): classic 20-point games, or **Okey 101** rounds played for Maka.
- A cigarette machine by the bar. Your Maka (the saved poker bankroll) buys packs; smoke, offer one to a friend, or light theirs. Whoever would rather not see it gets **lollipops** instead (Settings).
- Plays on phones and tablets too, in the same lobbies as computers: see [Phones and tablets](#phones-and-tablets).
- **A map** (**M**): see where everybody is and press **Go** to walk to an area or a table by yourself. A small map can stay on the screen. Walls and doors muffle voices and music.
- **Levels, challenges and a locker**: every game earns XP; there are achievements with titles, daily and weekly challenges, a free spin of the wheel every day, and a cat.
- **Police raids** (mostly false alarms), **photo mode** with a Wall of Fame, **bounties** at the poker table, **side bets** on darts and pool, and televisions above the bar that show the matches live.
- **The real sky:** the windows show the time of day and the weather Mitrovica has right now.
- A start screen in English and Albanian that remembers your last lobbies.
- **Live dealers** at the poker and Blackjack tables who deal, talk and take tips, and chalkboards that keep the evening's scores.

## Playing safely

- **Private or public.** A lobby is private unless the host opens it: only people with the code get in. Public lobbies are listed under **Open lobbies** on the start screen. They refuse names and boards with other people's trademarks in them, and never show a [Friends Pack](#friends-pack).
- **13 and older.** The game asks for the month and year of birth once; they stay on the device. Under 16, voice chat is off to begin with, there is no voice with strangers in public lobbies, and cigarettes are lollipops.
- **Mute, block, report.** Look at a player and press **F** (on a phone, tap them), or press 🚩 next to their name in the lobby list. A blocked player's voice, chat and pictures are gone for you. Three reports from different people hide a character's pictures and give it the default look. The host can send anybody out; from a public lobby they don't get back in.
- **Pictures.** Before your first one the game asks you to agree to the rules: only yourself, something you made, or somebody who said yes. A picture is shown in the lobby you are in and is gone when you leave.
- **Legal** (start screen and Settings): credits and licences, terms of use, privacy, and **Delete my account and data**.
- **Maka is play money.** Simulated gambling for fun. Maka has no real-world value and can't be bought, sold or cashed out.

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
4. The deploy log should say `poker bankrolls (Maka wallets) are saved in PostgreSQL`.

That's all: `npm install` generates the Prisma client, and the server creates the `PokerPlayer` table the first time it starts (and adds new columns to a table made by an older version). The same row holds the player's Maka, poker stats, rebuy cooldown, cigarettes and 21 personal bests; custom Mitro Tycoon boards go in a `TycoonBoard` table it creates the same way. To create it by hand instead, run `npm run db:push` with `DATABASE_URL` set. If the database can't be reached, the server logs why and falls back to the JSON file, so the game keeps working.

When the server is stopped or redeployed in the middle of a hand, everyone at the poker table keeps their chips, including what they had in the pot. Bets in an unfinished Okey 101 round and darts entry fees go back to the players.

### The creator of the game, and Diamond members (optional)

**You, the creator:** choose a password (at least 8 characters, hard to guess, not one you use anywhere else) and add it as `CREATOR_PASSWORD` under **Environment**. Then join a lobby, open **⚙️ Settings**, type it under **👑 Creator of the game** and press **Unlock**: once on every phone or computer you play on. You are then a Diamond member (the VIP Lounge is open to you), you never wait for a poker rebuy, and the menu (**Esc**, or ☰ on a phone) has **👑 Refill**: 10,000 Maka each time, as often as you like, except in the middle of a hand or while your Maka is confiscated. Your friends see the password box, but not your button. After ten wrong passwords the server only takes one a minute. **Switch off on this device** is in the same place; changing the password on the server switches it off everywhere (your level stays). Each device still has its own wallet. Maka is play money and can't be bought.

**Somebody else:** add `DIAMOND_PLAYERS` under **Environment** with their player ID (several: put commas between them). They are level 40 from the next time they join, with the VIP Lounge open to them. The level is saved, so it stays when you remove the setting. To find your own ID, open the game in the browser you play in, press F12, and type this in the **Console**:

```
JSON.parse(localStorage.getItem('makpub.session')).clientId
```

Share only this ID, never the `secret` saved next to it: that is the key to your wallet.

### Running it in public

Set these under **Environment** before strangers can play (all of them are in `.env.example`):

- `CONTACT_EMAIL`: where complaints go. It is shown in the Terms of Use, which promise an answer within 48 hours. Use an address made for this, not your private one.
- `OPEN_METEO_KEY`: only if the game earns money from adverts, subscriptions or sales. Open-Meteo's free service is for non-commercial use (a tip jar is fine); with a key from a paid plan the server asks their customer address instead. `WEATHER=off` is the other way out.
- `PUBLIC_BUILD`: on by default. `off` is for a friends' server: hosts of private lobbies are then offered the packs in `friends-pack/`.

The creator sees what has been reported under **⚙️ Settings → 👑 Creator of the game → 🚩 Reports**, and can take a board down, ban somebody, or say that nothing is wrong.

**The public build:** `npm run build:public` copies the game to `dist/public` without the tests, the developer notes and the Friends Pack, writes `THIRD_PARTY_LICENSES`, and stops with an error if it finds a banned word, a real name from our group or an asset that isn't in `ASSETS_LICENSES.md`. That folder is what you upload; `npm ci` and `npm start` run it.

### Voice chat behind strict networks (optional)

Voice connects peer-to-peer using Google's STUN servers, which works for most home networks. If one friend can never hear the others (some mobile hotspots and university or corporate networks), add a TURN server through environment variables on Render:

```
TURN_URL=turn:your.turn.server:3478
TURN_USERNAME=...
TURN_CREDENTIAL=...
```

Alternatively, `ICE_SERVERS` accepts a full JSON array of RTCIceServer objects.

## Controls

### The screen (immersive HUD)

The screen shows the room, not panels. By default there's only a small dot in the middle, a short hint when you look at something you can use (**E – Sit**, **E – Drink**, **E – Darts**), and toasts that fade after a few seconds. Buttons appear only when you have a decision to make, and slide away again.

- **Esc**: the menu (lobby code and invite link, voice, settings, help, stand up, leave). The game keeps running behind it.
- Hold **TAB**: everything at once (who's in the lobby, your table's players and scores, your wallet and cigarettes, the chat history). Let go and it's gone.
- **Enter**: one chat line. New messages show faintly above it for 6 seconds.
- Hold **B**: the emote wheel. Move the mouse to pick, let go to play it (**1–6** still work).
- A small mic shows in the corner only while you talk or while you're muted.
- Money is in the room: cash piles in front of each Mitro Tycoon seat, chip stacks at poker, and the amount on everyone's name tag ("Eris · 1,240").
- **Mitro Tycoon:** on your turn a small pill shows what you can do (Roll **R**, Buy **B**, Auction, End turn **E**). **P** fans your property cards out in front of you: click one to build, sell or mortgage. **T** trades. FATI and KASA E LAGJES cards flip over above the board. Rent decisions (**Y** collect / **N** let it slide) and trade offers slide in from the right; auctions get a slim strip at the top.
- **Poker:** everything is on the table. On your turn a slim bet strip appears, with the clock as a thin line running around it. Players' actions pop up over their heads ("Raise 60"); at showdown the winning hand floats over the winner.
- **Okey:** the view sits just above your rack, angled down at the table: your rack at the bottom, the pile, the indicator and both neighbours' discards above it. Your own body isn't drawn there; your hands come up at the edge of the screen for a moment when you draw, place or throw a tile, drink or smoke. Anything in the way (someone's head, nose, hood or arms, a glass, smoke) fades to see-through. **V** is a top-down view where tiles can still be dragged; hold the right mouse button to look around, and the view eases back when you let go. You play on the rack in 3D: drag tiles to sort them, click the pile (or your left neighbour's tile) to draw, drag a tile to your discard spot on the right to throw it, or into the middle to finish. A glowing line along your rack is your clock; the indicator glows. A small icon row has Arrange runs / pairs, the rules sheet and the score sheet.
- **Darts:** at the line, a thin power arc fills around the crosshair while you wind up, and each dart floats up at the board as it lands ("T20 – 60" in 301/501, "T20 – 3 marks" in Standard Cricket and 21). A small line under the crosshair shows the darts you have left and, in 21, the round and target ("Round 3 – Target: 18 (dart 2 of 3)"). Hold **TAB** for the full scoreboard.
- The first time you sit at each table you get a short hint; dismiss it and it won't come back.

Prefer panels? **⚙️ Settings → Immersive HUD** off brings back the classic layout below. There's also a HUD opacity slider.

### All keys

| Where | Control |
| --- | --- |
| Walking | Click the view to look around. **WASD** move, **Shift** run, **Space** jump, **Esc** free the mouse, **E** sit at a nearby chair |
| At a table | Hold **right mouse** and drag to look around, **scroll** to zoom, **V** overhead view, **Q** stand up |
| Mitro Tycoon | **R** roll, **B** buy (a quick tap), **E** end turn, **P** property cards, **T** trade, **Y** / **N** collect rent or let it slide. Hover a space to see its card. Top right: the **Who owns what** map (every space in its owner's colour, yours starred in gold, houses, mortgages, tokens, a count per player; hover for the card, click the header to fold it) |
| Poker | **F** fold, **C** check or call (while it's your turn). Type an amount in the bet box and press **Enter** to bet or raise. Min, ½ Pot, Pot and Max fill in the box |
| Peeking | Hold **Space** to look at your cards. On a touch screen, press and hold the cards |
| The bar | Walk up to the counter and press **E** to order. **G** sip, **X** put it down (on the bar) or throw it away |
| Pool | Move the mouse to aim. Hold **left mouse**, drag back to set the power (0–100%), release to shoot. Back to 0%, **right mouse** or **Esc** while holding: no shot. Click the small ball for spin, **V** the view from above. With the cue ball in hand, click where it goes |
| The club | **E** uses what you stand next to: the wheel, the cat, the evidence locker, the Wall of Fame. **P** opens photo mode while you are on your feet |
| A police raid | **H** to hide, then the key it shows. On a phone: tap HIDE, then swipe the way it points |
| Blackjack, Spiuni, Werewolf, Gënjeshtari | Buttons at the bottom of the screen for everything you can do, and 📜 for the rules. Blackjack: **H** hit, **S** stand, **D** double, **P** split, **U** surrender. Gënjeshtari: **P** play the picked cards, **L** call GËNJESHTAR! Hold **Space** to look at your folder, role card, cards or dice |
| Cigarettes | **E** at the machine (or the bar) to buy a pack. **C** light up, **C** again for a drag, **C C** quickly to finish it (put it out or flick it). **F** offers the player you're looking at a cigarette, a pack or a light |
| Darts | **E** at the throw line opens the darts panel. At the line: aim with the mouse, hold **left mouse** to wind up, release to throw, hold **right mouse** to steady your hand. **WASD** steps back |
| Okey | Drag tiles to sort your rack. Click the pile (or drag your left neighbour's tile onto the rack) to draw. Drag a tile to **Discard**, or your last tile onto 🏁 to finish. **Arrange runs** / **Arrange pairs** sort for you |
| Anywhere | Hold **B** (or **1–6**) emotes, hold **TAB** for players and scores, **Esc** menu, **M** map, **K** mute (or hold to talk), **Enter** chat, **⚙️** volume, voice lines and HUD. The 🎥 button (classic HUD) or the Esc menu turns the dice camera on or off |

### Graphics

**⚙️ Settings → Graphics** picks a level. **Auto** (the default) watches the first 10 seconds and picks a level for this computer. It also lowers the render resolution step by step, down to 70%, when things get busy.
- **Potato / Low:** no shadows or effects. For weak laptops (`?lowgfx=1` in the URL forces Low).
- **Medium:** shadows, ambient occlusion, light in the air, bloom.
- **High:** also soft shadows that blur with distance, moonlight through the windows and a reflecting floor.
- **Ultra:** everything at a higher resolution. Auto never picks it.

There are also switches for shadows, glow (bloom), reflections, smoke particles, character detail and render resolution, and an FPS counter. **F3** shows the full overlay: fps, frame time, draw calls, triangles, textures, memory and network messages per second. Characters further than 6 m are drawn simpler (and further than 15 m simpler still) and animate at half rate past 8 m.

## Phones and tablets

Open the same address in Safari (iPhone, iPad) or Chrome (Android). The game notices the touch screen and switches to touch controls; **Settings → Controls** switches by hand.

**Install it like an app** (needs the HTTPS address, for example on Render):
- **iPhone / iPad:** in Safari tap **Share**, then **Add to Home Screen**.
- **Android:** tap **Install** in the hint on the start screen, or Chrome's ⋮ menu → **Add to Home screen**.

It then opens fullscreen and starts faster. The menus and the character editor work upright; in the room, hold the phone sideways. A tablet works both ways.

> A phone on your Wi-Fi can also open `http://<your PC's address>:3000`, but over plain `http` the browser doesn't allow the microphone, installing, or keeping the screen on.

| Where | Touch control |
| --- | --- |
| Walking | Left thumb: a joystick appears where you touch; push further to run. Drag on the right side to look around. **⤴** jumps |
| Using things | Tap a chair, the bar, the cigarette machine or the darts line from up to about 4 m away: you walk there and use it. Up close, a button shows what you can do |
| Emotes | Press 😀, drag to one, let go |
| Drink, cigarette | A round button: tap to sip or take a drag, long-press for more (put down, flick, give) |
| Giving | Tap a player and pick what to give |
| Map | ☰ → 🗺️ Map: tap **Go** and you walk there |
| Blackjack, Spiuni, Werewolf, Gënjeshtari | Big buttons at the bottom. Press and hold 👀 to look at your folder, role card, cards or dice |
| Pool | Drag to aim; the wheel at the side aims finely. Drag back on the power slider, or on the table behind the cue ball, to set the power; lift your finger to shoot. Back to 0% or ✕: no shot. Tap the small ball for spin. With the cue ball in hand, drag it into place |
| Any table | Drag to look, pinch to zoom, double-tap for the view from above |
| Mitro Tycoon | The buttons at the bottom show what you can do now. Hold a space to see its card. 🏠 your properties, 🤝 trade |
| Poker | Hold your cards to peek. Fold, Call and Raise at the bottom right; Raise opens a number pad |
| Okey | Drag a tile, or tap it and then its new place. Tap the pile or the left tile to draw. Swipe a tile up to discard. Drag the last one to 🏁 |
| Darts | Drag to aim. Pull down and flick up to throw; the speed of the flick is the power. With **Easy aim** (Settings): hold to fill the meter, let go to throw |
| Top corners | ☰ menu, 💬 chat, 📊 scores (or swipe down from the top edge), 😀 emotes, 🎤 microphone |

Panels slide up from the bottom; swipe them down to close. **Settings** also has button size and opacity, left-handed layout, look sensitivity, vibration (Android), hold to talk, voice with your own table only, 30 or 60 frames a second, and a battery saver.

**Graphics on phones:** no real-time shadows, reflections or bloom. The room's shadows are painted once, materials are simpler, and each character is one draw call. The resolution moves by itself to hold the frame rate, and if the phone gets hot and slows down the game lowers its graphics a step. Phones are sent only what changed after each action, not the whole table.

If you switch to another app, your seat is kept for 3 minutes.

## Rules

**Texas Hold'em:** no-limit poker with blinds that rotate around the table. All-ins create side pots. Each decision has a 30-second timer, after which you check if you can, otherwise you fold. A player who runs out of chips can rebuy for the lobby's buy-in, but each rebuy starts a wait before the next one: 5 minutes after the 1st, 15 after the 2nd, 30 after the 3rd, then it doubles (60, 120, 240 minutes…) up to 24 hours. After 24 hours without a rebuy it's back to 5 minutes. The wait belongs to the player (it's saved with the bankroll), so leaving, refreshing or going to another lobby doesn't reset it. While you wait, the Rebuy button counts down ("Rebuy in 12:34"); stay and watch or stand up. The host can change the list of waits. The chalkboard still counts every rebuy.

**Mitro Tycoon** is a property-trading board game: buy streets, collect sets, build, trade, and be the last one with money.
- Everyone starts with 2000 Maka and collects a salary of 250 Maka for passing **PAYDAY**.
- Doubles roll again. Three doubles in a row send you to **STACIONI** (the police station); so does landing on **KONTROLL POLICIE** (a police stop). If you only land on the station you are **Vetëm vizitë**, just visiting.
- To leave the station, pay 75 Maka, use a card, or roll doubles. After 3 failed tries you must pay.
- **FATI** (luck) and **KASA E LAGJES** (the neighbourhood fund) are the two decks, 18 cards each. **TATIMI** is a tax of 240 Maka, **GJOBA** a fine of 135.
- A property nobody buys goes to an auction with a timer.
- Rent doubles on an unimproved full colour set. Stations charge 35, 70, 135 or 265 Maka depending on how many the owner has. Utilities charge 5× the dice roll, or 13× if the owner has both.
- Houses (*shtëpi*) and villas must be built and sold evenly across a set; four houses make way for a villa. The bank has 36 houses and 14 villas.
- Mortgaging pays 60% of the property's price, and taking it back costs 66%. Receiving a mortgaged property in a trade costs 6%.
- Players can trade cash, properties and cards that let you leave the station. A property can't be traded while its set has buildings.
- If you can't pay what you owe, you raise money or go bankrupt. A bankrupt player's assets go to the creditor, or back to the bank if the debt was to the bank.
- **PUSHIM KAFE** is a coffee break: nothing happens.
- **Rent is the owner's call.** When someone lands on your property (also when a card sends them there), you get 8 seconds: **Collect** or **Let it slide**. Doing nothing collects. Letting it slide waives all of it (it never becomes a debt), the log says "Ana let Besnik off the hook (350 Maka)" and your character waves. If you're disconnected, the rent is collected straight away. Meanwhile the player who landed can look at their properties but can't roll or end the turn.
- **Free rent for…**: the 🤝 switch next to a player in the Players list means they never pay you rent, with no prompt (for alliances). Players who get free rent from someone show a small 🤝 badge.

**Darts.** Walk up to the throw line and press **E** to set up a game (or join one); whoever set it up starts it. 3 darts a turn. The server decides where every dart lands from your aim, power and sway, and works out all the scoring. The host can set an entry fee; the winner takes the pot, and a team or a tie shares it.

- **Marks** (Standard Cricket and 21): every dart counts exactly where it lands. Single 1 mark ("/"), double 2 ("X"), treble 3 (circled X "⊗"), outer bull 1, inner bull 2. Anything outside the targets in play, or off the board, is no marks. Each dart shows as it lands ("T20 – 3 marks", "D17 – 2 marks", "Inner bull – 2 marks", "Miss") and is chalked on the cabinet doors, stroke by stroke, with the scratch of the chalk.
- **301 / 501:** count down to exactly 0. Straight in/out, double in, double out, or double in + double out. Going below 0, onto 1 with double out, or reaching 0 without a double is a bust: back to the score at the start of the turn.
- **Standard Cricket** (21 marks to close): 1v1, 2v2 teams (1st and 3rd to join against 2nd and 4th; partners alternate, A1, B1, A2, B2) or a 3–4 player free-for-all; 3 darts a turn.
  - Targets are 20, 19, 18, 17, 16, 15 and the bull; other numbers don't count. 3 marks close a target, in any order, over as many darts and turns as you like.
  - Once you have 3 marks on a target and an opponent doesn't, every extra hit scores its value × the ring (single 18 = 18, D18 = 36, T18 = 54; outer bull 25, inner bull 50). A dart that closes a target scores its extra marks right away (1 mark on 20, then a T20: closed, plus 20 points).
  - When everyone has closed a target it's closed for scoring and crossed out.
  - The first player or team to close all seven with at least as many points as every opponent wins at once. Closed everything but behind? Keep scoring on targets your opponents haven't closed until you're level or ahead.
  - Optional round limit (off by default): after the last round, most points wins; if level, most marks.
  - Scoreboard (cabinet doors and **TAB**): targets 20 → 15 and Bull down the middle, a column per player or team, marks as / X ⊗, points and marks per round (MPR) under each column, closed rows crossed out, the thrower's column boxed; the right door shows the darts left and each dart thrown.
- **21 (Twenty One)**: solo practice or head-to-head (2–8). A coin flip, tossed in 3D over the darts table, decides who throws first.
  - Seven rounds, one per target in order: 20, 19, 18, 17, 16, 15, then the bull. In each round every player throws exactly 3 darts at that round's target; other numbers count for nothing.
  - Singles and the outer bull are 1 mark, doubles and the inner bull 2, trebles 3. Marks above 3 in a round still count (a round can give up to 9).
  - The total, picked when the game is set up: **Points** (each mark is worth the round's number, 4 marks on 17 = 68; a bull mark is 25) or **Marks only**. Highest total wins.
  - **21 ✓** in gold for anyone with at least 3 marks on every target.
  - Ties (host's choice): **closest to the bull** (one dart each; the server measures each dart's distance from the bull's centre and shows it; exactly level throws again) or **first to hit the bull** (one dart each in turn until someone does).
  - Solo practice keeps your total, marks per round, hit rate per target and a personal best (highest total, for points and for marks), saved with your profile.
  - The hint under the crosshair: "Round 3 – Target: 18 (dart 2 of 3)". The chalkboard arrows the current round and writes "+n" for marks past 3.
- **Around the Clock:** hit 1, 2, 3 … 20 in order, then the bull.

## Poker: bankroll, peeking, scoreboard, voice lines

**Your bankroll.** Your chips are saved under the player ID your browser keeps, together with a hash of its private key (the key itself is never stored). They're saved when a hand ends, when you stand up and when you disconnect. Sit at any poker table later, in any lobby, and you get your saved balance back instead of a fresh buy-in. New players start with the lobby's buy-in. If you lose connection mid-hand, what you already bet stays in the pot and the rest is saved. The poker panel shows your bankroll, your biggest pot, hands won and your all-time result. You can only sit at one poker table at a time.

**The dealer.** A live dealer stands at the far side of the table and plays every hand with their own hands: shuffle, blinds, two rounds of cards, sweeping the bets into the pot (with a labelled stack for every side pot), a burned card before the flop, turn and river, pulling in folded hands, turning the cards up at the showdown and pushing each pot to its winner. They announce every action, with captions; your own recorded voice line plays instead when you have one. Everyone sees the same step at the same moment, and your 30 seconds only start once the dealer is done. Tip them 5, 10 or 25 Maka (**Esc** menu, **☰** or the poker panel), or switch on the automatic tip after big wins. The host sets the speed (Relaxed, Normal, Fast), the clothes and whether shuffles are skipped.

**Your cards in the corner.** While you're dealt in, your two hole cards sit in the bottom-left corner of the screen in every view (seat, overhead **V**, looking around), slid in with the deal and fanned like cards in a hand. They're face down ("Hold SPACE" under them for your first few hands). When you fold they slide away; at a showdown where your hand is shown they turn up on their own. **⚙️ Settings → Poker → Always show my cards face up** skips the holding.

**Peeking.** Hold **Space** (or press and hold the corner cards) and they flip up with your made hand under them ("Pair of 9s", "Two Pair, Kings and 9s"). In the room, your character leans in, cups a hand over the cards and lifts their corners, and your view tips down so you see the faces. Everyone else sees the same movement, but only ever the backs: the server only sends "peeking on/off", never your cards. Space doesn't peek while you're typing a bet or a chat message, and never makes you jump while seated.

**Bet box.** Type the amount to bet or raise to. It must be a whole number, at least the minimum raise, at most your chips. The reason shows in red while the button is disabled. Typing your whole stack turns the button into **All-in**. The server checks everything again.

**Chalkboard.** The board on the east wall, between the POKER NIGHT poster and the window, keeps score for this lobby since it was created. Everyone who has sat at the poker table gets a row, and players who left stay on it, greyed out:
- **Profit:** chips now plus chips in the current pot, minus what they started the session with, minus rebuys.
- **Rebuys:** how many times they bought back in this session.
- **Total Loss:** all the chips they lost in hands this session.

The leader gets a chalk crown and the biggest loser a chalk skull. A changed row is wiped with the eraser and written again. People who join late see the full board. The same table is in **📋 Scoreboard** in the poker panel.

**Voice lines.** Under **🎙️ My voice lines** (poker panel) or **⚙️ Settings**, record up to 4 seconds each for Check, Call, Raise/Bet, All-in, Fold and Win a pot, or upload an audio file. The recorder opens over the table, so you stay seated. If it's your turn, your timer keeps running and is shown in the panel. Your lines are kept in your browser and sent to the lobby when you join. They play from your character's mouth. For lines you haven't recorded, a table announcer reads the action out (you can switch it off in Settings). The first time you sit at the poker table, the game offers to record them.

## Blackjack

Up to 7 players against a live dealer, with your Maka. Six decks; the dealer stands on every 17; Blackjack pays 3 to 2. You can **hit, stand, double, split** (up to 4 hands), **surrender** and take **insurance**. You have 15 seconds to bet and 20 for a decision.

- The dealer deals at the speed the host picks (Relaxed, Normal, Fast) and comments on what happens, with captions.
- **Tips:** tip the dealer with a button, or switch on the automatic tip after a win.
- The chalkboard beside the dealer shows who is up, who is down and tonight's tips.
- The host sets the lowest and highest bet, surrender, the dealer's speed and whether shuffles are skipped, in **🏠 House rules**.

## The Back Room: Spiuni and Werewolf

Both are played by talking. Nobody else ever receives your secret: the server only sends you your own.

**Spiuni** (3–8 players). Everybody gets the same place and a role in it, except one: the spy, who knows neither. There are 36 places, most of them from around here (the mine, the green market, a wedding hall, the bus to Prishtina). Ask each other questions, out loud; accuse when you think you know. The spy gets 3 points for naming the place, 2 if somebody innocent is voted out, and 1 for never being found. If the spy is caught, everybody else gets 2, and whoever accused them 1 more. If the spy names the wrong place, everybody else gets 1. The host can add **up to 20 places of their own** (**➕ Own places** at the table, or in House rules); they are kept in the host's browser.

**Werewolf** (5–16 players). At night the werewolves choose a victim, the detective checks a player and the doctor protects one. By day you talk and vote. The dead become ghosts who only hear each other. The narrator is a voice, or the host.

## Liar's Corner

**Gënjeshtari** (The Liar), 2–4 players, with cards or with dice.

- **The cards.** 24 of them: 7 Burek, 7 Kafe, 7 Qebapa and 3 Xhoker, which pass for any of them. Everybody gets five. One of the three foods is the table card of the round. Put down 1 to 3 cards, face down, and claim that is what they are. The next player plays on, or shouts **GËNJESHTAR!**, and the last cards are turned over.
- **Liar's Dice.** Five dice each under a cup; say how many of one number lie on the whole table, higher every time. Ones are wild.
- **The chili cups.** Whoever was wrong drinks. Everybody has a tray of six little cups: five hold water, one the hottest sauce in town, and nobody knows which. The tray is never filled again, so every cup is riskier. Water: wipe your forehead and play on. Chili: breathe fire, run to the bar for milk, and watch the rest.

The last one sitting wins, and takes the pot if the host set a buy-in.

## The club

**Levels.** Every game earns XP, more for a win. 🏅 **Profile** (the menu, or the start screen) has your level from Bronze to Diamond, the achievements and the titles they give, three daily and three weekly challenges, your record against everybody you have played, and the **locker**: card backs, dice, cues, entrance tunes and victory moves. Nothing in it can be bought with real money, and nothing in it helps you win.

**What goes on by itself.** The daily **wheel** hangs right of the bar. The bouncer keeps the **VIP Lounge** for Diamond members and one guest each. Now and then the bell rings for **happy hour** (XP counts double) or the power goes out for a minute. The cat goes where it likes. The host can switch each of these off.

**Interiors.** The host picks one of six looks when opening the lobby, or later under **🏠 House rules → Interior**: every wall, floor and lamp changes. One is suggested for the time of year, and holidays bring their own decorations.

**The windows** show Mitrovica at the time it really is there, with the weather it really has ([Weather data by Open-Meteo.com](https://open-meteo.com/), CC BY 4.0; only the town's coordinates are sent, and `WEATHER=off` on the server switches it off). On New Year's Eve there are fireworks.

**Police raids.** A siren, and six seconds to hide. Most are false alarms. In a real one the police take somebody who was gambling or smoking and didn't hide. Their Maka goes to the evidence locker for five minutes (they keep it, they just can't spend it), their mugshot goes on the Wall of Jail, and they sit a minute in the cell by the front door. A friend can pay 10 % bail at the locker. Every game and every clock stands still meanwhile. The host decides how many are real, for how long, whether there is a fine, or that there are none.

**Photo mode.** **P** (or the menu) sets the camera free: fly, zoom, tilt, pick a look and a pose. Save the picture, or pin it to the **Wall of Fame** in the hallway, where others can star it; the favourite hangs in the frame of honour. The wall holds 18 pictures and lasts as long as the lobby.

**Bounties.** Look at somebody, press **F** and put 10 to 5,000 Maka on their head. Whoever takes their last chips at the poker table gets it. It comes back if either of you leaves.

**Side bets.** When a darts or pool match begins, everybody who isn't in it gets a card: pick a stake and who wins. The odds come from the players' records (even money for somebody new). Bets close after the first visit or shot, after 25 seconds at the earliest. A walkover or a shared win gives every stake back. The host sets the largest bet, or none.

**Three drinks** and you sway a little; coffee and time help. It never touches a game, and Settings switches it off. **Three minutes** without touching anything and your character falls asleep.

## Pool

8-ball in the Games Room: **1 v 1**, **2 v 2**, or **practice** alone. The balls roll, spin and bounce with real physics, worked out once on the server, so everybody sees the same shot.

- The opening is a lag or a coin flip. After a legal break the first ball potted on purpose decides who has solids and who has stripes. Clear your group, call a pocket for the 8 and pot it.
- **Fouls** (the wrong ball first, no ball to a cushion, the cue ball in a pocket or off the table, out of time) give the other side the cue ball in hand. The 8 potted early, in the wrong pocket or together with the cue ball loses the frame.
- You walk round the table and play with the cue: aim, drag back to set the power, release to shoot. Only the distance you drag counts, never the speed, and the aim stands still meanwhile. There is also spin, a raised cue for jumps and curves, and a shot clock. A guide line shows where the ball goes, as long as the host allows it.
- The slate on the wall shows the frames. **House rules** has the stake, the clock, the length of the match, the guide lines, the opening, who breaks next, and how strict the 8 is.

## Darts

The board hangs in a cabinet on the east wall, next to the chalkboard; the inside of its doors is a small chalk scoreboard. There's a brass throw line (oche) on the floor 2.37 m in front of it, and a high table with a cup of darts.

- Walk up to the line and press **E**: set up a game (**501** with double out on or off, or **Around the Clock**: 1 to 20 in order, then the bull) or join one that is waiting. 1–8 players. Whoever set it up starts it.
- On your turn you step up to the line. Your aim sways gently like a real hand; hold the **right mouse button** to steady it for a moment (then you need to catch your breath). Hold the **left mouse button** to wind up (the arm pulls back and the power meter fills, then empties again), and release to throw. Power decides how high or low the dart lands.
- Darts fly in an arc and stick with a thunk. Misses stick in the wall or drop to the floor.
- Scoring comes from the exact point the dart hits: singles, doubles (outer ring), trebles (inner ring), 25 for the outer bull, 50 for the bull. **501:** going below zero, landing on 1 (with double out) or finishing without a double is a bust, and the score goes back to where the turn started. **Around the Clock:** you move on only by hitting your current number (any ring).
- 3 darts a turn. Then they're pulled out and the next player steps up; everyone else waits back from the line. The HUD shows whose turn it is, darts left, everyone's score and a checkout hint in 501 ("T20 T20 BULL"). The cabinet doors show the same in chalk.
- 180s and bulls get a cheer, busts a groan; characters cheer, facepalm, or dance on the winning throw.
- Everything is decided on the server: your browser only sends where you aimed, the power and the sway at the moment you let go. The server adds a little random spread, works out where the dart lands and scores it, so everyone sees the same throw.
- Entry fee (optional, off by default): the host can set one; it comes from each player's bankroll and the winner takes the pot. Leaving before the start gives it back.

## Okey

The square table in the south-west corner, by the bookshelves. Walk up and press **E** to sit; 2–4 players (4 is the classic game). Anyone seated can start a game; anyone else can watch. You only ever receive your own tiles: the others see the backs of your rack.

**The tiles.** 106: yellow, blue, black and red, 1–13, two of each, plus 2 fake okeys (the coffee cups). Every colour also has its own mark: a bean, a drop, a flame and a pepper. Each round one tile is turned face up as the **indicator** (a fake okey never is). The **okey** is one higher in the same colour (13 → 1); the two okeys are wild. The fake okeys are not wild: they count as the okey's colour and number.

**Playing.** The starting player gets 15 tiles and begins by discarding one; everyone else gets 14. The start moves one seat to the right each round. Turns go to the right: take the top of the face-down pile **or** the tile your left neighbour just discarded, then discard one face up to your right. 20 seconds a turn; if time runs out you draw from the pile and throw that tile away.

**Finishing.** Lay out 14 tiles as runs (3+ in a row, same colour; 12-13-1 is fine, 13-1-2 isn't) and sets (3 or 4 of a number in different colours), with okeys filling any gap. Or as 7 pairs of identical tiles (an okey can complete a pair). Then drag your 15th tile onto 🏁 in the middle. Groups are what's between the gaps on your rack. If something's wrong the finish is refused and the wrong groups turn red (no penalty). Finishing by putting down an okey is an "okey finish". A player holding the indicator's twin can show it on their first turn, before they discard. If the pile runs out, nobody wins the round.

**Scoring.** Picked when the game is set up:
- **Classic (20 points):** everyone starts on 20. When someone finishes, the others lose 2 (normal), 4 (okey finish), 4 (pairs) or 8 (pairs ending with an okey). Showing the indicator costs everyone else 1. When someone is at 0 or below, the highest score wins.
- **Okey 101 (for Maka):** every round is played for Maka from the saved bankroll. Pick the bet (25 / 50 / 100 / 250 / 500). Everyone puts it in at the start; the winner takes the pot, and each loser pays extra for a special finish (×2 for an okey or pairs finish, ×4 for pairs with an okey). Showing the indicator earns 25% of the bet from each other player. A round with no winner gives the bets back. You need 4× the bet to sit at a Maka table, and you can only play for Maka in one lobby at a time.

**The rack.** Drag tiles around (two rows, gaps allowed), or press **Arrange runs** / **Arrange pairs**. The bar shows this round's okey, the indicator and how many tiles are left. In 3D, characters reach for the pile and flick their discards; the winner slams the last tile down, cheers, and their rack tilts toward the table so everyone can see it.

## Cigarettes and your Maka wallet

Your **Maka** is your saved poker bankroll; when you're not at a table it's shown top left ("👛 1,240 Maka").
- **Buying:** the cigarette machine stands by the bar (glowing panel, pull knobs). Walk up and press **E**, or buy from the bartender in the bar menu. A pack of 20 costs 50 Maka (the host can change it) and comes with a free lighter. You can't buy while you have chips in a poker hand or a bet in an Okey round.
- **Your pack:** a pack holds 20, and every cigarette you light, or give away, comes out of your own pack: the count is shown next to your wallet ("🚬 14 left"). When the last one is taken, your character crumples the empty pack (with a paper crunch) and tosses it into the nearest ashtray. With none left, **C** says "Out of cigarettes – buy a pack at the machine (50 Maka)". The count lives on the server and is saved with you.
- **Smoking:** **C** anywhere, walking or seated at any table. Your character takes one out, flicks the lighter and lights up; the tip glows brighter with every drag (every few seconds, or **C** for one right now), smoke comes out with each breath and a thin trail rises from the tip. It burns down with the odd bit of ash and lasts about 3 minutes. Seated, it rests in an ashtray in front of you between drags. There are ashtrays on every table, the bar and the coffee table.
- **Finishing:** when it burns down to the filter, or you press **C C** quickly, you get 6 seconds to choose: **Put it out** (ground into the nearest ashtray if you're seated or standing next to one, otherwise stubbed out underfoot) or **Flick it 😎**. Choose nothing and it's put out.
- **The flick** (pure comedy, everyone sees it): a cool-guy pose and a "tsk" (in first person you see your own hand snap), then the butt sails across the room in slow motion trailing sparks. The server picks what happens, the same for everyone, and the chat announces it ("😎 Ana flicked a cigarette… and it bounced off Besnik's head!"): it bonks someone on the head (stars, an angry shake), lands in an ashtray across the room ("Nothing but net!"), drops into someone's drink (splash, fizz, the drink goes cloudy, facepalm), sticks in the dartboard (in the bull: "BULLSEYE?!", never counts in a darts game), bounces off the wall and rolls under a table, sets off the smoke alarm (chirp, the lights flicker, everyone coughs), or lands in the fireplace (whoosh, sparks). One flick every 20 seconds.
- **Butts** stay where they land (floor, dartboard) for a few minutes, then fade. Ashtrays fill up during the night and stay full until the lobby closes.
- **Giving:** look at someone within about 2 m and press **F** (or use 🤝 next to their name in the Lobby panel) to offer a cigarette or a whole pack, or to light their cigarette. They get "Ana offers you a cigarette – Accept / No thanks"; accepting plays a hand-over and moves it on the server.
- Purely cosmetic: no health effects. **⚙️ → Lollipops instead of cigarettes** turns them into lollipops on your own screen, with no smoke, and changes the words too. It is on to begin with for players under 16.
- The server checks everything: you can't give more than you have, buy without the Maka, or send more than one offer every few seconds. Inventories are saved with the bankroll.

At the poker table **C** and **F** are still check/call and fold while it's your turn.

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
- **Windows:** soft rain on the glass, only near a window and only while it rains in Mitrovica. There is no wind, hum or murmur anywhere: between sounds the club is silent.
- **Fireplace:** quiet crackles and pops, nothing in between. It's local: silent beyond about 6 m and louder as you walk up to it.
- **Bar:** the bartender pours, glasses clink, sips gulp, and a thrown-away glass breaks.
- **Chalkboard:** the eraser and the chalk scratching out new numbers.
- **Darts:** a whoosh as the dart leaves the hand, a thunk in the board (harder in the wall), a clatter on the floor, the darts being pulled out, a cheer for 180s and bulls, a groan for a bust.
- **Okey:** the shuffle rattle at the start of a round, tile clacks, and a knock when a tile is put down.
- **Cigarettes:** the lighter's click and gas, the drag and the exhale, the machine dropping a pack, the empty pack crumpling, grinding one out, and the flick: the "tsk", a bonk, a splash and fizz, the smoke alarm's chirp and everyone coughing, the fire flaring up.
- **Voice-over:** characters say short gibberish lines in their own voice ("Mine!" when buying, "Oh no!" at the station) and their mouths move while they talk. At poker, recorded voice lines or the announcer take over.

**⚙️ Settings** has volume sliders for master, sound effects (including the fireplace), character voices and the announcer, and voice chat. Each has its own channel in `public/js/audio.js`. The sounds themselves are in `public/js/sfx.js`.

## Custom Mitro Tycoon boards

**🎨 Board editor** on the main menu (or **🎨 Board** at the Mitro Tycoon table before a game) opens a live 3D preview of the board on the left (click any space to edit it, drag to turn it) and tabs on the right:
- **General:** board name, title in the middle, an optional centre logo (made small automatically), currency, PAYDAY salary, board colour.
- **Properties:** the 22 streets in their 8 colour groups: names, an optional photo per street (shown on the space and its hover card), the colour of each group.
- **Stations & Utilities:** names and icons. **Corners & Taxes:** PAYDAY, STACIONI ("STACIONI / Vetëm vizitë" splits into the two parts of the corner), PUSHIM KAFE, KONTROLL POLICIE, both taxes and their amounts.
- **Cards:** the text of all 18 FATI and 18 KASA E LAGJES cards and the amounts on money cards; each card keeps what it does. `{payday}`, `{jail}`, `{property:39}`, `{amount}`, `{house}`, `{villa}` and `{salary}` fill in the board's names and money.
- **Prices & rents** (advanced, closed by default): price, rents (base, 1–4 houses, villa) and house cost per street, station rents and utility multipliers, and **Reset to the usual values**.

Start from **Mitro Tycoon**, **The Village** or **Blank**, or **Duplicate** any board. Problems show next to the field (empty or duplicate names, names over 24 characters, rents that don't go up with every house, negative, fractional or over-99,999 values, pictures over 200 KB or 2 MB in all) and the board can't be saved until they're fixed.

Boards are saved on the server under your player ID (PostgreSQL when `DATABASE_URL` is set, otherwise `data/boards.json`), up to 20 each. Each has a share code ("BRD-7KQ2"): **Import by code** adds a copy to your boards. **Export** / **Import file** use a .json file. Only the creator can change or delete a board; anyone can play on it. A board with somebody else's trademark in it can be played in private lobbies, but others can't copy it with its code, and public lobbies refuse it. **🚩 Report board** is next to every board from somebody else.

### Friends Pack

A private lobby can look like your own crew's: a **Friends Pack** is a .json file with a board and the names and lines for the posters. The host loads it under **🏠 House rules → Friends Pack**; it stays in that lobby and is never stored for anybody else. The format is at the top of `server/friendsPack.js`. Keep your packs in a folder `friends-pack/` next to the game: Git and the public build leave it out.

At the table, the board is picked from the templates, your boards or a share code, and the 3D board swaps straight away for everyone. The host decides who may change it (host only, or anyone seated). When the game starts the server checks the board again and copies it into the game: later edits never reach a running game, and reconnecting players get the same board. Everything else (auctions, houses, mortgages, rent waiving, trading, bankruptcy) works as before.

## Project structure

```
server/
  index.js          Express + Socket.IO: lobby/game events, WebRTC signaling relay, voice-line clips
  rooms.js          Lobbies, seats, host, reconnects, drinks, peeking, voice lines, wallet, rebuy cooldown,
                    cigarettes and gifts, darts and Okey hooks, input sanitizing
  diff.js           State patches: phones get only what changed
  shell.js          Compressed static files and the service worker (sw.template.js)
  rateLimit.js      Per-connection limits for chat, movement, voice signalling and lobby creation
  store.js          Saved players (bankroll = Maka, stats, rebuy cooldown, cigarettes): PostgreSQL via Prisma, or data/players.json
  session.js        The lobby's poker scoreboard (Profit / Rebuys / Total Loss)
  game/board.js     Board data (names, prices, rents)
  game/cards.js     The FATI and KASA E LAGJES decks
  game/names.js     What the game, the board game and the other modes are called
  game/looks.js     The default character and what a character may look like
  config.js         PUBLIC_BUILD and CONTACT_EMAIL
  words.js          The word filter (blocked-words.txt); safety.js reports and bans; friendsPack.js the packs;
                    licenses.js the licence texts
  game/engine.js    Mitro Tycoon rules engine (pure state machine)
  game/poker.js     Texas Hold'em engine (blinds, betting, side pots, showdown)
  game/pokerEval.js Poker hand ranking
  game/darts.js     Darts games (301/501, Standard Cricket, 21, Around the Clock), turns, teams, round limit, coin flip, tiebreakers, entry fees, personal bests
  game/boards.js    Custom Mitro Tycoon boards: templates, checks, compiling a board for the engine and the browser
  boardStore.js     Saved boards (PostgreSQL or data/boards.json), share codes, owners
  game/dartsBoard.js Dartboard geometry, scoring, marks, throw physics, checkouts (shared with the browser)
  game/okey.js      Okey table engine (dealing, turns, timers, both scoring modes, private racks)
  game/okeyRules.js Okey tiles, run/set/pair checks, auto-arrange (shared with the browser)
  game/tableGame.js What the newer tables share: seats, timers, timed events, reconnecting
  game/blackjack.js / liars.js / spy.js / werewolf.js   Their rules; spyLocations.js has the built-in places
  game/pool.js      8-ball rules; game/poolPhysics.js the balls (shared with the browser)
  progress.js       XP, achievements, challenges, the wheel, the locker; progressHooks.js listens to the games;
                    game/progressData.js is the list of everything (shared with the browser)
  clubLife.js       Happy hour, power cuts, the cat
  raid.js           Police raids, the cell, bail
  fame.js           Pictures on the Wall of Fame
  bounty.js / sidebets.js   Maka on people and matches; held.js keeps it safe meanwhile
  weather.js        The weather in Mitrovica
  game/roomSpots.js Ashtrays, fireplace, smoke alarm, tables: where butts can go (shared with the browser)
prisma/
  schema.prisma     The PokerPlayer table
public/
  js/world.js       Renderer, walking/sitting, tap to walk, cameras (dice cam, peeking), players, drinks, bartender
  js/postfx.js      Floor reflection, ambient occlusion, light in the air, bloom, ACES tone mapping
  js/materials.js   Surface detail (normal and roughness maps, noise), skin, rim light, soft shadows
  js/geo.js         High-poly shapes: bevelled boxes, upholstery, turned legs
  js/device.js      Phone, tablet or desktop, and the settings that belong to this device
  js/touch.js       Fingers on the 3D view: joystick, look, taps, pinch, dart flicks
  js/mobileHud.js   The phone screen: corners, bottom sheets, chat, emote wheel
  js/lite.js        Phone graphics: painted shadows, simple materials, one-call characters
  js/pathfind.js    The way around the furniture for tap to walk
  js/keypad.js      Number pad for bets and cash
  js/overlay.js     The scores overview on phones
  js/appShell.js    Install hint, fullscreen, turn your phone, keeping the screen on
  js/touchHelp.js   The Touch controls page in Help
  css/mobile.css    Everything about the phone layout
  js/room.js        The detailed club room (bar, fireplace, posters, lights…)
  js/venueLayout.js Floor plan of the club: areas, doorways, what can be seen and heard from where
  js/venue.js       The other areas: walls, furniture, signs, lamps, and drawing only what is in view
  js/ambience.js    The piano that plays by itself, and rain on the windows while it rains in Mitrovica
  js/clubWorld.js   The newer tables in the 3D room; js/clubKit.js is their common base (ClubTable)
  js/blackjackTable.js / js/liarsTable.js / js/backRoomTables.js   Those tables and their animations
  js/poolTable.js   The pool table in 3D, cues and shots; js/poolHud.js aiming, power and spin, js/poolStroke.js drag distance → power
  js/dealer.js      The live dealer
  js/held.js        Cards, folders and dice you look at in your hands
  js/clubHud.js     Their buttons; js/clubRules.js the rules sheets; js/clubMenus.js host options, own places, map
  js/tableList.js   The list of tables in the lobby
  js/safety.js      Age, rules for pictures, reports, blocking; js/legal.js the Legal pages; js/sweets.js lollipops
  js/brand.js       The logo and the neon; js/boardArt.js, js/pieces.js the drawings and pieces of Mitro Tycoon
  js/menu.js        The start screen; js/menuScene.js the club behind it, js/menuMusic.js, js/i18n.js Albanian,
                    js/a11y.js larger text and less movement, js/news.js what's new
  js/interior.js    The interiors and holiday decorations; js/paint.js wallpapers, floors and carpets
  js/clubLife.js    The wheel, the bouncer, the cat, victory shows; js/progressHud.js and js/profileView.js their screens
  js/raid.js        The police, mugshots, the HIDE prompt
  js/photo.js       Photo mode and the Wall of Fame
  js/tvs.js         The televisions and the betting card
  js/mood.js        Tipsy, asleep, wanted; the new year
  js/sky.js         What the windows look out on
  js/atmosphere.js  The air: reflections captured from the room, contact shadows, dust
  js/perf.js        Graphics levels (Potato to Ultra), the auto picker, merging of static meshes
  js/tycoonTable.js / js/pokerTable.js / js/okeyTable.js   The tables and their animations
  js/okeyHud.js     The Okey rack panel (drag and drop, arrange, finish)
  js/dartsArea.js   The darts corner: board, cabinet with chalk doors (score grids), oche, dart flights
  js/dartsScore.js  Darts scoreboards as HTML (Cricket grid, 21) for TAB and the darts panel
  js/boardEditor.js The Mitro Tycoon board editor (live 3D preview, tabs, checks, sharing)
  js/smoking.js     Cigarettes, butts, lighter, pack, ashtrays, smoke, sparks and cartoon stars
  js/avatar.js      Caricature characters, pose blending, emotes, hood physics + tokens
  js/textures.js    Procedural textures and the posters (no image files needed)
  js/pokerHud.js    Poker controls: bet box, peeking, bankroll
  js/betInput.js    Checks the typed bet
  js/chalkboard.js  The chalk scoreboard (canvas texture) and the 📋 popup table
  js/drinks.js      The six drink models
  js/voiceLines.js  Voice-line recorder, playback, announcer
  js/boardLayout.js Board texture painting + space geometry
  js/hud.js         Game UI (actions, auction, trades, properties, tooltips)
  js/immersive.js   The immersive HUD: Esc menu, hold-TAB overlay, emote wheel, fading chat, hints, labels over the room
  js/propertyFan.js Your Mitro Tycoon property cards, fanned out in 3D in front of the camera
  js/ui.js          Small shared HUD helpers (fade in / out)
  js/voice.js       Proximity voice (WebRTC mesh + Web Audio HRTF panners)
  js/audio.js       Shared audio system: one AudioContext, sfx / voice-over / voice channels, listener
  js/sfx.js         All synthesized sounds: footsteps, chairs, dice, chips, fireplace, character voices
  js/dicePhysics.js Rigid-body dice throw, simulated up front and played back
  js/posters.js     Extra poster artwork (wanted, movie and fight posters)
  js/customizer.js  Character editor + image upload (cropped/compressed to 256px)
  js/matchColours.js Reads the character's colours from a picture, in the browser
  js/main.js        App controller / socket wiring
test/
  rules.js          Targeted rule checks (incl. collect / let it slide / timeout / owner offline / free rent / rent from cards)
  simulate.js       400 random bot games checking engine invariants
  poker.js          Hand ranking + ~14,000 simulated poker hands (chips are never created or lost)
  persist.js        Bankrolls save and reload (mid-hand disconnects, other lobbies, rebuys, restarts)
  scoreboard.js     Profit / Rebuys / Total Loss across rebuys, side pots, split pots, players leaving
  okey.js           Okey: the okey from the indicator, hand checks, both scoring modes, private racks, 3000 bot rounds
  extras.js         Rebuy cooldown, darts scoring and server-side throws, cigarettes (pack count, putting out,
                    every flick outcome, the empty pack), Okey 101 wallets, refunds on shutdown
  safety.js         The word filter, private and public lobbies, pictures, reports, bans, voice, deleting an account
  legacy.js         Wallets and boards from before the game had its name
  build.js          The public build: nothing banned in it, every asset listed, and it starts
  boards.js         Custom boards: checks, a game on a custom board, saving/sharing/owners, locked into a game
  darts.js          Darts: marks for every ring, 301/501 in/out, Standard Cricket (closing, points, overflow,
                    closed targets, winning, round limit, 2v2 order) and 21 (3 darts a round, totals, 21 ✓,
                    coin flip, both tiebreakers, personal bests saved and reloaded)
  bets.mjs          The bet box rejects non-numbers, decimals, too little and too much
  quality.mjs       Graphics levels: Auto's first 10 s, dynamic resolution, a covered window is not a slow computer
  security.js       A saved wallet only answers to its own key (also from another lobby); rate limits
  diff.mjs          Phone state patches rebuild the exact state (20,000 random changes)
  blackjack.js / social.js / club.js   Rules of the newer tables, and how they behave in a lobby
  pool.js           Pool: the physics, every rule, 25 simulated matches
  cue.mjs           The pool cue: the same drag is the same power, whatever the frame rate; clicks never shoot
  progress.js       XP, levels, every achievement can be earned, challenges, the wheel, cosmetics, rivals
  raid.js           Raids: who is caught, clocks standing still, locked Maka, bail
  fun.js            The Wall of Fame, bounties and side bets (no Maka lost or made), tipsy, the weather
  venue.mjs         The floor plan: every area can be reached, nothing blocks a door, sound through walls
  browser-club.mjs  Poker and Blackjack with their dealers, Spiuni, Werewolf, Gënjeshtari, Pool, the map, the club's own life,
                    raids, photo mode, the age question, the Legal pages, reports, the start screen, the interiors, and a minute of silence in every area (no steady noise), played in Chrome (clubPlay.mjs has the
                    play-throughs, shared with the phone tests)
  mobile.mjs        The whole game by touch on an emulated phone and iPad, with a desktop player in the lobby;
                    checks every screen for covered, tiny or cut-off controls
  phone-load.mjs    A phone with 16 players: load time, frame rate, textures, memory, data, the heat guard
  phone.mjs         Emulated phones for those two tests
  browser.mjs       Two players in headless Chrome: drinks, peeking, a typed raise with a voice line, the chalkboard
  browser-games.mjs Two players: buying and smoking, giving a cigarette, flicking one, filling an ashtray,
                    a darts turn, waiving rent, a full Okey round
  browser-darts.mjs Two players: the darts menu, a Standard Cricket game (marks, grid on the panel and in TAB),
                    21 solo with its round hint, a 21 head-to-head coin flip
  browser-okey-view.mjs Four players at Okey (drinks, smoke): from every seat and the top-down view, idle and
                    mid-action, the rack, pile, indicator and discards are on screen and nothing covers them
  browser-perf.mjs  16 players, every table: draw calls and triangles per view and level, characters' detail
                    levels, and no GPU resources left behind after players come and go
```

Project documentation for developers (plan, audit, architecture, security, performance) is in `docs/` and `CLAUDE.md`.

Run the tests with `npm test`. The browser tests need Google Chrome: `npm run test:browser` and `npm run test:phone` (set `CHROME_PATH` if Chrome isn't found). For the phone tests, `ANGLE=d3d11` uses the graphics card, `SHOTS=<folder>` saves screenshots, and `MINUTES=30` makes the load test a long session.
