# MITROPOLY

A 3D first-person property-trading board game for 2–8 friends, played in the browser. It includes lobbies, customizable characters (with your own picture on the shirt), seats around a table, and proximity voice chat.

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
| Lobby | Click the view to look around. **WASD** move, **Shift** run, **Space** jump, **Esc** free the mouse |
| At the table | Hold **right mouse** and drag to look around, **scroll** to zoom, **V** top-down board view, hover a space for its card |
| Shortcuts | **R** roll, **B** buy, **E** end turn, **M** mute, **Enter** chat |

If the game runs slowly on a weak laptop, add `?lowgfx=1` to the URL. This turns off shadows and antialiasing.

## Rules

The game uses the classic rules and amounts:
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

## Changing names or prices

Every property name, price and rent is in `server/game/board.js`. Edit it and restart the server. The 3D board is redrawn from that file.

## Project structure

```
server/
  index.js          Express + Socket.IO: lobby/game events, WebRTC signaling relay
  rooms.js          Lobbies, seats, host, reconnects, input sanitizing
  game/board.js     Board data (names, prices, rents)
  game/cards.js     Chance / Community Chest decks
  game/engine.js    Authoritative rules engine (pure state machine)
public/
  js/world.js       Three.js room, table, board, chairs, tokens, dice, first-person controls
  js/avatar.js      Customizable blocky characters + board tokens
  js/boardLayout.js Board texture painting + space geometry
  js/hud.js         Game UI (actions, auction, trades, properties, tooltips)
  js/voice.js       Proximity voice (WebRTC mesh + Web Audio HRTF panners)
  js/customizer.js  Character editor + image upload (cropped/compressed to 256px)
  js/main.js        App controller / socket wiring
test/
  rules.js          Targeted rule checks
  simulate.js       400 random bot games checking engine invariants
```

Run the tests with `npm test`.
