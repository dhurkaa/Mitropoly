# The owner's request for the club expansion (word for word)

Everything below is the owner's own text, unchanged. Where the work stands is in `CLAUDE.md`
("Where the work stands"). Decisions made since that override it: the game is called MakPub and its
board game Mitro Tycoon, other names and rules changed for the public release (see `README.md`), and characters generated from a picture were removed.

---

Update MITROPOLY with everything below. Keep everything that already exists
(Monopoly, Poker, Okey, Darts, the bar, drinks, cigarettes, characters including
picture-generated ones, voice chat and voice-overs, immersive HUD, mobile support,
the saved Maka bankroll) and make every new part follow the same rules for
seating, first-person hands, sound, HUD, mobile controls and performance.
Maka is a free in-game currency only: it can never be bought or cashed out with
real money anywhere in the game.

=====================================================================
## 1. A bigger venue with zones
=====================================================================
Grow the single room into a club of about 50 m × 36 m with connected areas,
separated by archways and half walls (no loading screens):
- Main Hall (existing look, expanded): the bar with the cigarette machine, the
  daily spin wheel and the bar TVs, the fireplace lounge, Monopoly, Poker and the
  new Blackjack table.
- Games Room: Okey, Darts (with room behind the throw line), the new Pool table,
  and an arm-wrestling side table, with pool-room style lighting.
- The Back Room (dim, smoky, wood panels, a single swinging lamp): the Spy table
  and the Werewolf table.
- Liar's Corner: a run-down saloon corner with creaky floorboards, a flickering
  bulb, sawdust, old barrels and a dusty piano (it plays by itself now and then).
  It has the Liar's Table.
- VIP Lounge (Diamond members only, see section 11): behind a velvet rope
  guarded by the bouncer. Leather booths, gold lamps, a private bar, a
  private poker table, and a view of the city through big windows.
- Entrance: the front door, a coat check with the bouncer, the Wall of Jail
  corkboard, the police evidence locker (a small barred window), and a small
  jail cell with bars (see the police raids in section 11.5).
- Hallways with framed posters (the existing funny ones plus new ones), the Wall
  of Fame, the trophy cabinet, and a restroom (a small room players can walk
  into; it's a safe spot during police raids).
- Every area has its own lighting mood, rug, decor and ambient sounds (bar
  chatter loop, fire, piano, rain on the windows in the Back Room).
- Getting around:
  - A small minimap toggle (M on desktop; on mobile, a map button inside the ☰
    menu).
  - A "Go to table…" list in the ☰ menu that walks you there automatically
    (path-finding around furniture).
  - Signs above each area.
  - Spawn points at the entrance (using the safe spawn system).
- Sound: walls and archways dampen voice chat and effects between areas (quieter
  and muffled through walls, clearer through open archways). A table's game
  sounds are mostly heard in that area.
- Performance: split the venue into zones. Only render and animate what's
  visible from your zone, and only build a table's detailed props when you're in
  or near its zone. Keep the earlier performance targets (desktop and mobile).
- The Lobby panel / TAB overlay lists all tables with seats taken, game status
  and a "Go there" button.

=====================================================================
## 2. Live dealers (shared system for Poker and Blackjack)
=====================================================================
- A dealer character run by the game stands at a dedicated dealer spot at each of
  these tables and performs every step of the game live, with real
  animations.
- Look: a well-dressed caricature gnome in a waistcoat, white shirt, bow tie,
  sleeve garters and a green visor, with neat hands. Each table's dealer has their
  own face and name tag ("Dealer"). The host can pick from a few dealer looks.
- Idle: straightens the deck or shoe, taps the table, glances at whoever is
  deciding, and checks his watch if someone takes too long.
- Speaks out loud (announcer voice, with a text caption): actions, totals,
  results. When a player has a recorded voice line for their action, it plays
  instead and the dealer only nods.
- Cards slide across the felt with a little spin and settle. Chips slide in
  stacks; sweeps and pushes are smooth hand motions.
- Everything is driven by timed server events, so every player sees the same
  thing at the same time. Decision timers only start after the dealer's
  animation for that step has finished. Players who reconnect see the current
  state already laid out (no replay).
- Pace (host setting "Dealer speed"): Relaxed / Normal / Fast (about half the
  time), plus "Skip shuffle animation".
- Tipping: any seated player can tip the dealer (5 / 10 / 25 Maka from the
  bankroll), and winners can switch on "Tip automatically on big wins". The
  dealer taps the chip on the table, drops it in the tip box, and says "Thank
  you!". The chalkboard shows "Dealer tips tonight".
- Reactions: eyebrows up and a slow clap after a huge pot or a royal flush or a
  blackjack; "Good luck" at an all-in or a big double; "Nice hand" to big
  winners.
- The dealer never smokes, and his hands never cover community cards or
  anyone's cards.
- Players' first-person hands: chips slide forward from your hand; dealt cards
  slide into view in front of you; won chips slide to you and your hands pull
  them into your stack.
- Performance: a dealer is one fully animated character (always full detail at
  its table). Cards and chips in motion use instancing and object pools. On
  phones, shuffles are simplified and dealing/sweeping stays.

=====================================================================
## 3. Poker: real-time dealer
=====================================================================
- The dealer stands at a dealer spot cut into the middle of one long side of the
  oval table, with a deck, a chip rack, a muck (discard) holder and a tip box. The
  8 player seats are rearranged evenly around the rest of the table. The dealer
  button still marks the positional dealer between players.
- Each hand, live:
  1. Shuffle: riffle, bridge, cut, with the sounds.
  2. Blinds: the dealer points at the small and big blind; their chips slide in.
  3. Deal: pitches one card at a time, starting left of the button, two rounds
     around. Your own cards then appear in your bottom-left corner slot
     (hold SPACE to peek).
  4. Betting: chips slide from the bettor's stack to the line in front of them;
     the dealer announces each action ("Raise to 60", "Call", "All-in!", "Check",
     "Fold").
  5. End of each betting round: the dealer sweeps all bets into the pot. With
     all-ins he builds separate, labelled side-pot stacks ("Main pot 300",
     "Side pot 120").
  6. Burn and turn: before the flop, the turn and the river, he burns one card
     face down into the muck, then lays out the flop (3 cards, flipped with one
     sweep), then the turn, then the river.
  7. Folding: the folded hand slides toward the dealer and he pulls it into the
     muck.
  8. Showdown: he turns up the hands to be shown in order, announces the winning
     hand ("Two pair, Kings and Nines – pot to Hama"), pushes each pot to its
     winner (split pots divided), and moves the dealer button.
- Normal pace: about 3–4 s for shuffle and deal, 1 s per community card, 2 s for
  the pot push.

=====================================================================
## 4. Blackjack table with a real-time dealer
=====================================================================
### Table
- A classic half-moon casino table: green felt printed with "BLACKJACK PAYS 3 TO
  2 · DEALER STANDS ON SOFT 17 · INSURANCE PAYS 2 TO 1", 7 betting circles,
  a dealer chip tray, a 6-deck shoe, a discard holder, a cut card, and a tip box.
- 7 seats; anyone can join between rounds. Bets come from the saved Maka
  bankroll. The host sets the table minimum and maximum (default 10–500 Maka).

### Rules
- 6-deck shoe, reshuffled when the cut card comes out (about 75% dealt).
- Betting phase: 15 s timer; chips are placed in the betting circle.
  "Repeat bet" and quick amounts.
- Deal: two cards to each player face up; dealer one face up and one face down
  (hole card).
- The dealer checks for blackjack when showing an Ace or a 10-value card.
- Insurance is offered when the dealer shows an Ace (up to half the bet, pays
  2:1).
- Player actions (20 s per decision):
  - Hit, Stand
  - Double (any first two cards, one more card; double after split allowed)
  - Split (equal-value pairs, up to 4 hands; split Aces get one card each and
    can't be split again)
  - Surrender (late surrender, half the bet back; host can turn it off)
- The dealer draws to 16 and stands on all 17s, including soft 17.
- Payouts: blackjack 3:2, win 1:1, push returns the bet; a blackjack after a
  split counts as 21, not blackjack.

### The dealer, live, step by step
1. New shoe: shuffles the 6 decks in big riffle shuffles, lets a player
   (random or the host's choice) place the cut card with a click or tap,
   loads the shoe, and burns the first card into the discard holder.
2. Bets: says "Place your bets", waves a hand over the table when betting closes
   ("No more bets").
3. Deal: slides cards out of the shoe one at a time, left to right (first base to
   third base): one card to each player, one to himself face up, a second to each
   player, and the hole card face down, tucked under.
4. Peek: with an Ace or 10 showing, he lifts the corner of the hole card. If it's
   blackjack, he flips it and settles immediately.
5. Insurance: says "Insurance?", waits, then collects the losing insurance bets
   or pays the winning ones.
6. Player turns: he points at each player in order and announces totals ("Soft
   17", "Twenty", "Bust!" and pulls the busted bet into the tray).
   - Hit: slides the next card to the hand.
   - Double: the extra chips slide in, and the card is dealt sideways.
   - Split: separates the two cards into two hands, the matching bet slides in,
     and he deals to each hand in turn.
   - Surrender: takes half the bet and returns the other half.
7. Dealer's turn: flips the hole card, then draws cards one by one until he
   stands on 17+ or busts ("Dealer has 19", "Dealer busts!").
8. Settling, from right to left: collects losing bets chip by chip into the tray,
   pays winning bets by stacking matching chips next to them, pays blackjacks
   3:2, taps the table for pushes. Then he clears all the cards into the discard
   holder in one sweep.
9. Shuffle time: when the cut card appears, he finishes the round and then
   shuffles a new shoe.
- Normal pace: about 3 s to deal, 0.6 s per card, 2–3 s to settle the table.

### Screen & controls
- Hand totals ("Soft 17"), one-tap action buttons on your turn (Hit, Stand,
  Double, Split, Surrender, Insurance), and bet chips with quick amounts.
- An optional "basic strategy" hint toggle in Settings.
- First-person hands push chips forward; tap the felt to hit, wave a flat hand to
  stand. Others see the same gestures.

### Server
- Shuffles and deals everything, keeps the hole card and the shoe order secret,
  settles every bet, and saves bankroll changes after each round.

=====================================================================
## 5. Spy table (social deduction, Spyfall-style)
=====================================================================
- A round wooden table with 8 chairs under a single green lamp, a stack of
  dossier folders, and a "TOP SECRET" stamp.
- 3–8 players. Each round:
  - Everyone except one player gets the same secret location card and a role
    at that location. One random player gets "You are the SPY" instead,
    with no location.
  - The location card appears as a folder you open by holding SPACE (or holding
    the folder on mobile). Others see you peek into your folder.
  - Locations: a list of at least 30, including local ones: Trepça Mine,
    Ibar Bridge, Arena Bar, Te Liqeni, Mitrovica Bus Station, Wedding Hall, Mosque
    Courtyard, Football Stadium, Barbershop, Bakery, Hospital, Police Station,
    School, Gym, Car Wash, Mechanic's Garage, Airport, Cruise Ship, Casino,
    Submarine, Space Station, etc. Each location has 6–8 roles. The host can
    add custom locations with their own roles.
- Play (talking over voice chat):
  - A round timer (host setting, default 8 minutes).
  - The game picks who asks first. That player asks any other player a question
    out loud; the one who answers asks the next question (not back to the one who
    just asked).
  - The current asker has a spotlight glow.
  - A shared "Location list" sheet is open to everyone (the spy uses it to
    guess).
- Accusations: once per round, each player may call a vote on someone. Everyone
  else votes Yes/No. If everyone except the accused votes Yes, the accused
  reveals their card:
  - Spy caught: the others win.
  - Innocent accused: the spy wins.
  Failed votes continue the round.
- The spy may stop the round at any time (except during a vote) to guess the
  location. Correct: the spy wins. Wrong: the others win.
- If the timer runs out, a final vote happens: each player votes for one suspect,
  and the most votes is accused, with the same reveal rules.
- Scoring (classic Spyfall):
  - Spy wins: 2 points; 4 if nobody was accused before the guess; 4 if an
    innocent player was convicted.
  - Non-spies win: 1 point each; +1 for the player who started the
    successful vote.
  - Scores across rounds go on the Back Room chalkboard.
- Server: picks the location, roles and spy, sends each player only their own
  card, and handles votes, the timer and guesses.

=====================================================================
## 6. Werewolf table (Werewolves, Detective, Doctor)
=====================================================================
- A large round table for 5–16 players with candles, carved wolf heads on the
  chairs, a big moon window behind, and a narrator's lectern.
- Narrator: the game moderates itself with an announcer voice (and a text
  caption), so nobody has to sit out as the moderator. A player can choose to
  be the human narrator instead (host setting).
- Roles:
  - Werewolves: 1 for 5–7 players, 2 for 8–11, 3 for 12–16. The host can
    change this.
  - Detective (1): each night, investigates one player and secretly learns
    "Werewolf" or "Not a werewolf".
  - Doctor (1): each night, protects one player (themself allowed); can't protect
    the same player two nights in a row. If the werewolves attack the protected
    player, nobody dies.
  - Villagers: everyone else. No special power.
- Each player gets a role card, peeked by holding SPACE (or holding the card on
  mobile), and sees their win condition.
- Night:
  - The room darkens to moonlight. Every player's screen goes dark ("Close your
    eyes…") except when it's their role's turn.
  - Order:
    - Werewolves: they wake together, see each other with red eye glints,
      pick a victim by pointing at a player, and need to agree.
    - Doctor: protects one player.
    - Detective: investigates one player. The result shows only on the
      Detective's screen (a small card: "🔍 Hama – NOT a werewolf").
  - Voice: at night, everyone is muted except werewolves while they choose, who
    hear only each other.
- Day:
  - Sunrise. The narrator announces who died (or "Nobody died tonight"), and
    their role is revealed.
  - Discussion timer (host setting, default 4 minutes), then a vote: everyone
    points at a suspect (the pointing arm is visible on characters, the tally is
    shown over heads).
  - The player with the most votes is eliminated (ties: revote between the tied
    players, then nobody is eliminated). Their role is revealed.
- Elimination is shown in a cartoon, non-graphic way: the player's chair tips
  back into a puff of smoke, and they come back as a translucent ghost that can
  walk around and watch.
- Dead players:
  - Ghosts can't talk to the living; ghost chat and ghost voice are only heard
    by other ghosts.
  - Ghosts see everyone's roles.
- Wins:
  - Villagers (including the Detective and Doctor) win when all werewolves are
    eliminated.
  - Werewolves win when they equal or outnumber the rest.
- Server: assigns roles secretly, runs the night order and timers, hides all
  information each player shouldn't have, controls who can hear whom by phase,
  and resolves deaths and protection.

=====================================================================
## 7. Liar's Table (Liar's Bar–style bluffing with a cartoon revolver)
=====================================================================
- An old round poker table in Liar's Corner, 4 chairs, a single bulb swinging
  above, and a cartoon revolver in front of each player.
  Our own original art and name (not copied from any existing game).
- Liar's Deck mode (2–4 players):
  - The deck has 20 cards: 6 Kings, 6 Queens, 6 Aces, 2 Jokers (wild).
  - Each round: shuffle, deal 5 cards to each living player, and draw a "table
    card" (King, Queen or Ace), shown big on a sign above the table.
  - On your turn, play 1–3 cards face down and claim they are all the table
    card. You see your own cards (hold SPACE to fan them up, first-person hands).
  - The next player either plays their own cards (accepting your claim) or calls
    "LIAR!" (button / shout voice line).
  - When "LIAR!" is called, the last played cards are flipped:
    - If any of them isn't the table card or a Joker, the player who played them
      lied and must take a turn at roulette.
    - Otherwise the caller was wrong and takes a turn at roulette.
  - A player with no cards left is skipped. If the next player has no cards,
    they must call "LIAR!" on the last play.
  - After a roulette turn, a new round starts: reshuffle, new table card, deal
    to everyone still in.
- Roulette (cartoon style, comedic, no blood):
  - Each player's revolver has 6 chambers with 1 bullet in a random chamber, and
    keeps its chambers between rounds, so each pull is more likely to fire.
  - Show how many pulls each player has survived (e.g. "2/6").
  - Pulling: the character lifts the cartoon revolver, the camera shakes
    slightly, and a dramatic pause with a heartbeat sound.
    - Empty: a "click", the character exhales, and the others groan or cheer.
    - Bullet: a big cartoon "BANG!" flag pops out of the barrel with confetti,
      the character faints backwards off the chair and comes back as a ghost
      spectator for the rest of the game.
  - The last player standing wins. Optional Maka buy-in (host setting), and the
    winner takes the pot.
- Optional second mode, Liar's Dice: each player has 5 dice under a cup; players
  raise bids on how many dice of a face are on the whole table (1s are wild);
  calling "LIAR!" reveals all dice, and the loser takes a roulette turn.
- Voice lines: the earlier recorder gets "Liar!" and "I survived" clips; the
  announcer is the fallback.
- Server: deals, keeps hands and the bullet position secret, checks claims,
  handles every roulette pull with secure randomness, and decides the winner.

=====================================================================
## 8. Pool table: 8-ball, fully playable and smooth
=====================================================================
### Table & room
- A 9-foot pool table in the Games Room: blue-green felt (cloth texture with a
  subtle nap), solid wooden frame and rails with diamond sights, leather pocket
  baskets, a cue rack on the wall with cues of different colours, chalk cubes, a
  triangle rack, a scoreboard chalkboard, and a low rectangular lamp with 3
  shades over the table.
- Ball set: 1–7 solids, 9–15 stripes, the black 8, the cue ball. Glossy balls
  with reflections, rolling textures (the numbers visibly roll and spin), and
  soft contact shadows.

### Physics (smooth and realistic)
- A dedicated pool physics simulation with a fixed time step (at least 480 steps
  per second), running the same on the server and in browsers:
  - Ball–ball collisions: elastic with a little loss of energy, a small amount
    of "throw" from friction, and correct transfer of spin.
  - Sliding vs rolling: balls slide at first, then start rolling naturally.
    Rolling friction slows balls realistically; balls spinning in place slow
    down too.
  - Cue ball spin (English): top spin (follow), back spin (draw), side spin
    (it affects how the cue ball comes off cushions), and stun.
    A light swerve on strong side spin, with a host toggle.
  - Cushions: realistic bounce with loss of speed; side spin changes the
    rebound angle.
  - Pockets: proper pocket openings with angled edges (jaws). Balls can rattle
    in the jaws and stay out, or drop in, depending on speed and angle.
    Corner pockets are wider than side pockets.
  - Continuous collision detection so fast balls never pass through each other
    or the rails; balls never overlap.
  - Balls jumping off the table: allowed on very hard, steep shots (counts as
    a foul) and returned to the table.
- Server-authoritative and identical for everyone:
  - The shooter sends only the shot: aim direction, power, the spot where the cue
    hits the cue ball (spin), and the cue elevation.
  - The server simulates the whole shot and sends back the result plus a
    compact recording (ball positions and spins over time). Every client plays
    that recording back with interpolation at their own frame rate, so it's
    smooth and the same for everyone.
  - The shooter's client runs the same simulation instantly as a prediction,
    and blends into the server's result if anything differs.
- Sounds: cue tip strike (softer or harder with power), the click of ball–ball
  contacts (louder for harder hits), the thud of cushions, balls dropping into
  the pocket and rolling down the ball return, chalking the cue.

### Controls
- Walk up and press E (tap on mobile) to join or start a game. When it's your
  turn your character steps to the cue ball. The camera drops into a low
  shooting view behind the cue ball (smoothly), with first-person hands holding
  the cue (the bridge hand on the felt, the back hand on the butt of the cue).
- Desktop:
  - Mouse moves the aim (A/D for fine adjustment).
  - Hold the left mouse button and pull the mouse back to set the power (the cue
    draws back), then push forward to strike (the stroke speed decides the
    power).
  - A "click to shoot with power bar" option in Settings for players who
    prefer it.
  - Right mouse button / S toggles the overhead view of the table.
  - Spin selector: a cue-ball icon in the corner; drag the dot to choose where
    to hit (top, bottom, left, right).
  - Elevation slider (for jump and masse shots), host option.
  - C to chalk the cue (cosmetic).
- Mobile:
  - Drag on the table to aim; a fine-aim wheel at the side.
  - A power slider at the edge: pull down, release to shoot.
  - A spin selector button. Pinch to zoom; double-tap for the overhead view.
- Aiming help (host setting: Full / Short / Off, default Short):
  - a guideline to the first ball the cue ball will hit, with a ghost ball at
    the contact point;
  - a short line for where the object ball will go and where the cue ball will
    deflect;
  - no lines in "Off" (for pro friends).
- Ball in hand: drag the cue ball to place it anywhere legal (only behind the
  head string after a scratch on the break, if that rule is on), with a red/green
  outline while dragging.
- Other players watch from around the table. The camera of each spectator can
  follow the action (auto camera) or stay free.

### 8-ball rules (standard pool rules)
- Rack: the triangle with the 8 ball in the centre, a solid and a stripe in the
  back corners, the rest random. A racking animation by the shooter's
  character or the game.
- Who breaks: lag for break (both shoot to the far rail and back; closest to the
  head rail wins) or a coin flip (host option). After that the break alternates,
  or the winner breaks (host option).
- Legal break: at least one ball pocketed, or at least four balls driven to a
  rail. If it's not legal, the opponent chooses: re-rack and break themselves, or
  play on from where the balls lie.
- The 8 pocketed on the break: re-rack and break again (or a win, host option).
  A scratch on the break: ball in hand behind the head string for the opponent.
- The table is "open" after the break. The first player to legally pocket a ball
  (after the break) gets that group (solids or stripes); the opponent gets the
  other group.
- Turn: you keep shooting as long as you legally pocket your own group's balls.
  Missing, or a foul, ends your turn.
- Fouls (the opponent gets ball in hand anywhere):
  - the cue ball goes in a pocket (scratch) or off the table;
  - the cue ball hits nothing;
  - the first ball hit is not one of your group (once groups are set), or is the
    8 before your group is cleared;
  - after contact, no ball is pocketed and no ball touches a rail;
  - an object ball leaves the table (it comes back on the foot spot).
  Show the foul name on screen ("Foul – wrong ball first").
- The 8 ball: once your group is cleared, you must call the pocket for the 8
  (tap or click the pocket; an arrow shows the call).
  - Pocketing the 8 in the called pocket on a legal shot wins.
  - You lose if you pocket the 8 before your group is cleared, in an uncalled
    pocket, on the same shot as a foul (including a scratch), or knock it off the
    table.
- 30-second shot clock with a visible ring (host setting, off/30/60 s); running
  out counts as a foul.
- Modes: 1v1, 2v2 (partners alternate turns), and Practice (free play, any ball,
  re-rack button, no rules).
- Optional Maka stake (host setting); the winner takes the pot from the saved
  bankroll.
- Scoreboard: each player's group with pocketed balls shown, a frame counter,
  "Race to N" (host setting: 1, 3, 5).

=====================================================================
## 9. Shared requirements for all new tables
=====================================================================
- Sit with E (or tap on mobile), stand with Q. "Start" is available to seated
  players once the minimum is reached; spectators can watch from nearby.
- Immersive HUD: only what's needed on your turn, plus TAB for the full
  table info. Every decision with a timer must always be visible.
- First-person hands for every action (holding cards, peeking, pointing to vote,
  lifting the revolver, pushing chips, holding the cue), and the same actions
  visible on the character for others. Hands never cover cards or important
  parts of the table.
- Characters (caricature or generated from a picture) sit correctly on every new
  chair type.
- All hidden information stays on the server and is only sent to the right
  player.
- Each game has a rules sheet (illustrated tabs, like the Okey sheet) and a
  first-time hint.
- The chalkboards in each area show the scores for that table's session.
- Reconnecting keeps your seat and your hand or role (with a 60 s grace
  period); after that, the game continues without you (auto-stand in
  Blackjack, auto-pass in Liar's, treated as asleep in Werewolf, your shot clock
  runs out in Pool).

=====================================================================
## 10. Complete main menu redesign
=====================================================================
Replace the current menu with a new one.

Look & feel:
- A live 3D background: a slow cinematic camera drifting through the club (the
  bar glowing, the fireplace, the dealers shuffling, a pool ball rolling, a dart
  stuck in the board, the club cat stretching, smoke in the lamplight), with the
  player's character standing in the foreground, doing idle moves and random
  emotes. Uses a light rendering preset so it's fast.
- A modern design: dark glass panels with gold accents, the MITROPOLY logo as an
  animated neon sign that flickers on at startup, smooth slide and fade
  transitions, hover and press animations on every button, and subtle sounds
  for clicks and hovers.
- Background music: a soft lounge/jazz loop with a mute button (remembered).
- A fast loading screen with a progress bar and rotating tips ("Hold SPACE to
  peek at your cards", "Press 2 to dance", "Tip the dealer for good luck",
  "Spin the wheel at the bar once a day", "Hide fast when you hear sirens").
- Your club level badge, title and Maka are always visible in the top corner.

Structure (big tabs on the left on desktop, bottom tab bar on mobile):
- PLAY (default):
  - Big "Host a lobby" card: the host settings step, laid out as clear cards
    (lobby name, which club it belongs to, privacy, max players, which tables
    are available, Monopoly starting money and board, poker buy-in and blinds,
    rebuy cooldown, Blackjack limits, dealer speed and dealer look, Okey bet,
    darts and pool options, character uploads on/off, random events on/off,
    police raids settings, side bets on/off, bounties on/off). Settings are
    remembered.
  - "Join with code": big 5-letter code boxes that jump to the next box as you
    type, and paste support.
  - "Recent lobbies": the last few lobbies you were in, with their name, host,
    number of players and a Rejoin button when they're still open.
  - Quick "Rejoin" banner when your last game is still running.
  - "Tonight": the next scheduled tournament and today's challenges.
- CHARACTER: the full character editor (caricature options and "Character from
  a picture"), with your character big on a spotlit stage in the 3D scene
  (the camera moves to the stage when this tab opens). "My characters" shelf.
  A LOCKER section for cosmetics (section 11): outfits, hats, card backs,
  dice, cues, chips, tokens, felts, victory animations, entrance tune.
- CLUB: your group's club (section 11): level, treasury, upgrade shop,
  interior theme (section 13), members, the Wall of Fame, the Wall of Jail and
  rap sheets, the trophy cabinet, tournament schedule, the Discord connection.
- BOARDS: the Monopoly board editor and your saved boards.
- PROFILE:
  - name, character, club level and XP bar, chosen title, Maka bankroll;
  - stats per game (poker hands won and biggest pot; Monopoly wins; darts
    average and best checkout; pool frames won; Okey wins; blackjack results;
    Werewolf/Spy/Liar's wins);
  - achievements with badges and the titles they unlock;
  - daily and weekly challenges with progress;
  - rivalries (head-to-head records against each friend, your nemesis);
  - your rap sheet (arrests and charges);
  - recent games and your saved clips.
- SETTINGS: graphics (presets, render scale, FPS cap), audio (master, music,
  effects, voice-overs, voice chat, dealer voice, commentator), controls (mouse
  sensitivity, key list, touch layout, left-handed), HUD (immersive, size,
  opacity), gameplay (tipsy mode on/off, show other players' victory animations,
  slow-motion moments on/off), accessibility (larger text, reduced motion,
  colour-blind friendly card and tile colours), language (English and Albanian;
  all menu text in a translation file).
- WHAT'S NEW: a small card showing the latest update notes.

Details:
- Remember the last tab and the name. Show a first-time welcome: type your name,
  pick or randomize a character, and you're ready (3 quick steps).
- Fully usable with mouse, keyboard (Tab/arrows/Enter/Esc), touch, and a
  gamepad (D-pad and A/B for the menu).
- Mobile portrait layout: the 3D character at the top, the content below, and
  the bottom tab bar. Never cramped: one main action per screen, big buttons.
- Performance: the menu's 3D scene pauses when the browser tab is hidden and
  uses the lowest graphics settings on phones. It shows something usable within
  2 seconds; heavy parts load in the background.

=====================================================================
## 11. Progression, social moments, slapstick, events and polish
=====================================================================
All progress is saved on the server per player (and per club), using the same
storage as the bankroll (PostgreSQL through Prisma, or the local JSON file).

### 11.1 Progression (the "one more game" pull)
- Club levels:
  - Players earn XP from every game: 10 XP for playing a round or hand, more for
    winning (scaled by game length), and bonuses for challenges and
    achievements. Show "+25 XP" pop-ups and an XP bar.
  - Levels 1–50 in 5 tiers: Bronze, Silver, Gold, Platinum, Diamond. Each tier
    has a badge on the name tag and in the menu; a tier-up gets a short
    celebration (spotlight, fanfare, confetti) seen by the whole room.
  - Diamond (level 40+) opens the VIP Lounge: the bouncer unhooks the velvet rope
    for Diamond members and blocks everyone else with a shake of the head
    ("Members only, my friend"). Diamond players can bring one guest at a time.
- Funny titles under your name tag, earned from achievements, chosen in the
  Profile (one at a time). Examples:
  - "The Tax Collector": collect 5,000 Maka in Monopoly rent.
  - "Professional Liar": win 10 Liar's Table games.
  - "Never Folds": go to showdown in 20 poker hands in a row.
  - "Free Parking Thief": land on Free Parking 25 times.
  - "Cat Whisperer", "Bullseye Bandit", "The Bouncer's Favourite",
    "Survivor (6/6)", "Card Shark", "Hotel Tycoon".
  At least 40 achievements across all games, each with a badge.
- Daily and weekly challenges:
  - 3 daily and 3 weekly challenges per player, picked from a list of at least
    60 (e.g. "Win a pot holding 7-2", "Flick a cigarette into someone's drink",
    "Hit a 180", "Survive 3 roulette pulls", "Win a Monopoly auction",
    "Sink 3 balls in one turn", "Catch the spy", "Hide in time during a raid").
  - Daily ones reset at midnight Kosovo time (Europe/Belgrade), weekly ones on
    Monday. One free reroll per day.
  - Rewards: XP and Maka; weekly ones also give a cosmetic.
  - A small toast and sound when one is completed; progress in the Profile and
    the TAB overlay.
- Daily spin:
  - A big wheel on the wall by the bar. Once a day each player walks up, presses
    E and spins it (it ticks past the pegs and slows down) for free Maka
    (25–500), XP, or a small cosmetic.
  - The server decides the result. Free once per day only; no way to buy more
    spins.
- A shared club for your friends:
  - A host creates a club (name, logo upload, colours) and invites friends;
    lobbies are opened "under" a club, and every lobby of that club is the same
    club building with its upgrades and interior theme.
  - Club treasury: members contribute Maka (and a small share of every pot or
    game buy-in can automatically go to the club: host setting, default 2%).
    Every contribution is logged.
  - Club levels go up with members' total XP.
  - Upgrade shop (bought with the treasury, any member can propose; the club
    owner or a member vote confirms):
    - a bigger bar with more drinks
    - extra tables (a second poker table, more chairs)
    - a neon sign with the club's name
    - a mounted moose head, a jukebox upgrade, a karaoke corner
    - new posters, rugs and wall colours, interior themes (section 13)
    - a bigger trophy cabinet, a nicer VIP lounge
    Upgrades appear in the 3D venue for everyone in that club's lobbies.

### 11.2 Showing off
- Unlockable cosmetics (from levels, achievements, challenges, the daily spin,
  tournaments; some buyable with Maka only):
  - card backs, dice, pool cues, chip designs, Monopoly tokens, table felts
    (your own seat area at Okey and Poker), outfits, hats.
  - Everyone sees your cosmetics: your card back on your cards, your dice when
    you roll, your cue when you shoot.
  - Cosmetics are chosen in the Locker; rarities Common / Rare / Epic /
    Legendary with coloured frames.
- Victory animations (picked in the Locker), played when you win a game (a
  Monopoly game, a poker pot over 10× the big blind, a pool frame, a darts game,
  an Okey game, Liar's Table):
  - a confetti cannon, a slow-motion moonwalk around your chair, money raining
    from the ceiling over your seat, a spotlight with a trumpet fanfare, a
    gnome breakdance.
  - Short (3–4 s), never blocking the next turn, and other players can switch
    them off on their own screen.
- Entrances:
  - When a player joins, the bouncer at the entrance announces them over the
    club speakers ("Ladies and gentlemen… PALLM DEKQIMI!"), using the
    announcer voice with their name, and their walk-in tune plays (pick from 10
    short tunes in the Locker, or a recorded 3-second voice clip).
  - The spotlight follows them for a few steps.
  - Host setting to turn entrances off; at most one entrance every 5 seconds
    (others queue).

### 11.3 Moments for the group chat
- "Play of the Night":
  - The server logs highlight candidates during the session with a score:
    biggest pot, luckiest river card (the player had under 10% chance to win
    before it), an 8-ball on the break, a 180, a 9-darter, surviving 5 roulette
    pulls, a Monopoly hotel bankruptcy, a cigarette flick that landed in a drink,
    the spy guessing right in the last seconds, a dramatic police arrest.
  - Because every game is driven by recorded events, each highlight can be
    replayed in 3D from the logged events (no video recording on the server).
  - At the end of the session (or when the host presses "Play of the Night"),
    the TVs above the bar and a big screen in the Main Hall replay the top 5
    with a cinematic camera, slow motion and captions ("#1 – Hama's river
    miracle"), and the commentator voice.
  - Players can save any highlight as a short clip (WebM video) or GIF, made in
    their own browser from the replay, and download or share it.
  - The Profile keeps your saved clips.
- Cinematic moments (setting to turn off):
  - All-in on the river: slow motion as the card turns, a heartbeat sound, and
    the camera pushing in for everyone at the table.
  - Pool 8-ball shot, the last dart of a 501, the last roulette pull, the
    Monopoly bankruptcy roll: the camera pushes in and slows down slightly.
  - Never slows down anything that has a timer.
- Commentator voice for darts and pool:
  - Darts: "ONE HUNDRED AND EIGHTYYY!", checkout calls ("Game shot, and the
    leg!"), "Bullseye!", "Bust!".
  - Pool: "What a break!", "Off the rail and in!", "Scratch!", "And that's the
    frame!".
  - Generated with the announcer voice by default; the host can upload their
    own commentator clips (like voice lines) for the classic phrases.
- Rivalries:
  - Head-to-head records between every pair of players across all games
    ("Hama has beaten you 14 times – you've beaten him 9 times").
  - The player who beat you the most this month is your nemesis: a little skull
    next to their name tag (only on your screen), and a "Grudge match" banner
    when you sit at the same table.
  - Rivalry cards in the Profile.
- Bounties:
  - Any player can put a Maka bounty on a friend (from their own bankroll) for
    poker. Whoever knocks that player out (wins the pot that takes their last
    chips) collects it.
  - The bounty shows as a gold "WANTED 💰 250" tag over the player's head.
  - Unclaimed bounties are returned at the end of the session.
- Side bets:
  - Spectators watching a darts or pool match (in person or on the bar TVs)
    can bet Maka on who wins.
  - Odds are set by the players' records (simple fractional odds shown before the
    bet), or even money for players without a history.
  - Bets close when the match starts, or after the first visit/shot (host
    setting), and are paid out automatically by the server.
  - Max bet per match is a host setting; players in the match can't bet on
    themselves to lose.
  - The bar TVs show other tables live (picture-in-picture feed of the darts
    board and the pool table) with the current bets.

### 11.4 Slapstick and physics
- Things you can push around:
  - spinning bar stools (push them, sit on one and spin);
  - peanuts and napkins at the bar to throw (they bounce and land; a direct hit
    on someone's head plays a "bonk");
  - a whoopee cushion that can be hidden on an empty chair. When someone sits on
    it: the sound, and a little stink cloud.
  These use a lightweight physics engine. Prop positions are synced, and
  everyone sees the same thing.
- Spilled drinks:
  - Dropping or flicking a drink leaves a puddle on the floor for 2 minutes.
  - Walking through it at running speed can make the character slip: a
    ragdoll-style fall with arms flailing, then they get up. Walking slowly is
    safe.
  - The bar mop NPC (the bouncer in an apron) cleans puddles now and then.
- Tipsy mode (cosmetic, switch it off in Settings; off for everyone if the host
  turns it off):
  - After 3+ drinks in a short time: the camera sways a little, the character
    hiccups now and then, and walks slightly wobbly. Coffee or time clears it.
  - It never changes any game result, aim, card or timer.
- A club cat:
  - It wanders around, sleeps on the poker felt (curled up near the pot), sits
    on the Okey table, chases dropped peanuts, rubs against players' legs and
    purrs.
  - Sometimes it knocks a Monopoly token off the board (comedy only: the token
    pops right back to its space).
  - It never blocks the important cards, tiles, pockets or board spaces (same
    occlusion rules as characters).
  - Players can pet it (E): it purrs, and petting it 100 times unlocks "Cat
    Whisperer".
- Idle players fall asleep:
  - After 3 minutes without input, the character slumps in their chair or
    leans on the wall, with floating "Zzz", snoring, and a little drool bubble.
  - After 10 minutes, the bouncer walks over, taps them on the shoulder, and
    if they still don't react, carries them over his shoulder to the lounge couch.
  - Games handle sleeping players as before: auto-actions or a timer run out.
    Any input wakes them up with a startled jump.
- Arm wrestling:
  - A side table with two chairs. Two players sit and grip hands. On "GO",
    both rapidly tap a key (or the screen); the faster tapper pushes the arms
    their way, with a small rhythm bonus for steady tapping (so it's not just
    the fastest finger).
  - Faces turn red and veins pop; the loser's hand slams down; the winner
    flexes.
  - Optional Maka stake. Best of 3. Wins count toward rivalries.

### 11.5 Random events (host can switch each on/off)
- Happy hour: about once an hour (random), a bell rings and the bartender
  shouts "HAPPY HOUR!". Drinks are free and XP is doubled for 10 minutes, with
  a countdown on the bar sign.
- Power outage: now and then for 60 seconds. The lights cut with a "clunk",
  candles light up on every table with warm flickering light, and the games keep
  going in the dark (cards, tiles, board stay readable). The lights come back
  with a buzz.
- Police raids (fake and real). The host can switch raids off, or choose
  "Fake only".
  - How a raid starts (the same for both, so nobody knows which it is):
    - A distant siren, blue lights flashing through the windows, and the
      bartender shouting "COPS!".
    - All game timers pause for the whole raid, so no game is affected by it.
    - Everyone gets 6 seconds to hide. A big "HIDE!" prompt appears with a quick
      action: press H then a random key shown on screen (on mobile, tap the
      "HIDE!" button then swipe in the direction shown).
    - Succeeding plays a hiding animation: cards slide under the table, chips go
      into pockets and coffee cups appear instead, the cigarette is stubbed out
      or hidden behind the back, and the character whistles innocently.
    - Players can also run into the restroom or behind the bar to be safe.
  - Fake raid (about 2 out of 3 raids, host setting): the siren fades away,
    "False alarm!", everyone sighs with relief, and everything goes back exactly
    as it was.
  - Real raid (about 1 out of 3, host setting):
    - The front door bursts open and 2–4 police officers come in (caricature
      cops with huge mustaches, caps, flashlights and notepads). They walk
      through the club shining flashlights while sweaty players try to look
      innocent.
    - Who gets caught (the server decides):
      - Players at a table with Maka at stake (poker, blackjack, Okey with a bet,
        Liar's Table, darts or pool with a stake, arm wrestling with a stake) who
        failed or didn't do the hide action.
      - Players smoking or holding a lit cigarette who didn't hide it.
      - Bad luck: if nobody failed, there's a small chance (host setting, default
        20%) the cops grab one random "suspicious" player anyway (the one
        holding the most Maka at a table).
      - Players in the restroom or behind the bar, and players who hid in time,
        are never caught.
    - The arrest:
      - The officer grabs the player, handcuffs them (click sound), and walks
        them to the entrance.
      - A camera flash, and their mugshot is taken: their own character
        (caricature or generated) in front of a height chart, front view and side
        view, holding a placard: "MITROPOLY PD · <NAME> · <date> · Charge:
        Illegal Gambling" (or "Smoking Indoors", "Running a Card Ring",
        "Suspicious Moustache"…). The character's face shows the
        "shocked" or "smirk" expression at random.
      - Everyone else sees the arrest with a "BUSTED!" caption, and the
        commentator says "And they're taken away!".
    - The Wall of Jail:
      - A corkboard by the entrance (opposite the Wall of Fame), titled
        "MOST WANTED / CAUGHT IN MITROPOLY", where every mugshot is pinned with a
        thumbtack and the date. Shows the 30 latest; older ones go into a
        "Rap sheets" folder in the Club tab.
      - Each player's Profile shows their rap sheet (number of arrests, charges)
        and titles: "First Offence", "Repeat Offender" (5 arrests), "Public Enemy
        No. 1" (most arrests in the club).
      - The mugshot can be saved as an image or shared to Discord (if the club
        allows it).
    - Stripped of their money:
      - All of the arrested player's Maka bankroll is "confiscated" and locked in
        the police evidence locker for a set time (host setting, default
        5 minutes; options 2, 5, 10, 15).
      - During that time they can't bet, buy in, rebuy, tip, buy drinks or
        cigarettes, side-bet or pay bounties, and their wallet shows
        "🔒 0 Maka – confiscated (3:42)".
      - Chips and money already inside a running game are NOT taken, so games
        aren't broken: they keep playing that game normally, and only new
        spending is blocked.
      - When the time is up, the money comes back ("Your Maka has been
        released"), minus an optional fine (host setting: none, 5% or 10%,
        default none). The fine goes to the club treasury as "police bribes".
      - Bail: any friend can walk to the evidence locker by the entrance and pay
        bail (10% of the confiscated amount, from their own Maka) to release the
        money early. The bail goes to the club treasury, and both players see
        "<Friend> paid your bail!".
    - Jail time (comedy):
      - Arrested players who are NOT in a running game spend 60 seconds in a small
        jail cell next to the entrance (bars, a bench, a tin cup to rattle
        along the bars).
      - They can still chat and use voice, and friends can visit and talk through
        the bars.
      - Arrested players who ARE in a running game skip the cell, so their game
        isn't interrupted.
      - Either way, they wear a striped prisoner outfit and a cartoon ball and
        chain for the confiscation time (it clinks when they walk).
    - Afterwards: the officers leave, the siren fades, all game timers resume
      exactly where they paused.
  - Limits: at most one raid every 30 minutes (host setting), never during a
    tournament's final table or a Werewolf night, and never in the first 10
    minutes of a lobby.
  - The server decides everything (fake or real, who is caught, timers,
    confiscation, release and bail), and everyone sees the same raid.
- Real time outside:
  - The windows show Mitrovica's actual time of day (dawn, day, sunset, night)
    and live weather (rain, snow, fog, clear) from a free weather API (e.g.
    Open-Meteo for Mitrovica), updated every 15 minutes.
  - On New Year's Eve, fireworks at midnight Kosovo time, with a countdown on
    the TVs and everyone's characters cheering. Add other holidays too.

### 11.6 Triple-A polish
- Music that reacts:
  - A layered lounge/jazz soundtrack where layers (drums, bass, strings) fade in
    and out with what's happening: tension builds during big pots, all-ins,
    the last round of a game, the final pull of a roulette, police raids, and
    drops back after.
  - Each area has its own music and volume (the piano in Liar's Corner, a
    moodier track in the Back Room); smooth cross-fades when walking between
    areas.
- Facial expressions and better animations:
  - Caricature characters get face shapes (blendshapes): smile, smirk, shock,
    angry, sad, wink, and blinking. Expressions react to events (shock on a bad
    river, smirk on a bluff, grin when winning) and to emotes.
    The mouth moves with voice chat volume.
  - Generated characters use their face rig if they have one, otherwise
    head movement only.
  - Add motion-captured animations (from a licensed library) for walking,
    sitting down, standing up, idle variety, cheering, shuffling, dealing,
    hiding during raids, being handcuffed and arm wrestling, retargeted to both
    character types and blended with the existing procedural system.
- Lighting:
  - Pre-baked lighting (light maps baked in Blender or a similar tool, shipped
    as compressed textures) for all static surfaces, plus light probes so
    characters and moving objects match the room's light.
  - The real-time lights stay only for the table lamps, candles, fire, neon,
    the police lights and the power outage.
  - Keep the performance targets on desktop and mobile.
- Photo mode:
  - P (or the camera icon in the ☰ menu) freezes your view into a free camera
    (fly around, tilt, zoom, depth of field, filters like film grain, black and
    white, warm), with the UI hidden.
  - Characters can hold a pose (pick an emote frame).
  - Take a picture: save it, or "Pin to Wall of Fame". It prints as a Polaroid
    and appears on the Wall of Fame in the club's hallway for every member,
    with a date and an optional caption. The club can hold 100 photos; members
    can vote favourites into the frame of honour.
- Tournament night:
  - The club owner schedules tournaments (e.g. Friday 21:00): poker (freezeout
    with rising blinds every 10 minutes and a final table), darts knockout (501
    or Cricket), pool knockout (race to 2), Okey.
  - Players sign up in the menu or on a board at the entrance; brackets are drawn
    automatically (seeded by club level or random). A bracket screen and the TVs
    show live progress.
  - Winners get a trophy with their name engraved in the club's trophy cabinet,
    a title ("Champion – Dec 2026") and cosmetics. Optional Maka entry fee and
    prize pool.
- Discord:
  - The club can connect a Discord server with a webhook URL (pasted in the
    Club tab, stored on the server).
  - Posts: "Eris opened the club 🎲 – join with code ABCD5", tournament
    reminders and results, Play of the Night clips (when the player who saved it
    chooses "Share to Discord"), new trophies, mugshots (when allowed).
  - Members can turn their own posts off; never posts anything without a club
    setting allowing it.

=====================================================================
## 12. Tests
=====================================================================
- Venue: zones render and cull correctly; spawns are safe; walking around
  automatically reaches every table; voice and sound dampen between
  areas; the performance targets hold with 16+ players and all tables running.
- Dealers (Poker and Blackjack):
  - Every dealer animation matches the server state, and every client sees the
    same timing.
  - Decision timers start only after the cards land.
  - Dealer speed settings work; reconnecting mid-hand doesn't replay anything.
  - Tipping deducts from the bankroll.
- Poker dealer:
  - Dealing order and card count; burns before the flop, turn and river.
  - Side pots built and paid correctly, including split pots.
  - The dealer button moves after each hand.
- Blackjack:
  - Every action, including splits (up to 4 hands), double after split, split
    Aces, insurance, late surrender, the dealer's blackjack check, dealer soft 17,
    payouts and pushes.
  - The cut card and the reshuffle; the hole card and shoe order are never sent
    early.
  - Thousands of simulated rounds with Maka conserved.
- Spy:
  - Only the spy lacks the location; question order; accusation votes
    (unanimous rule); the spy's guess; the timer's final vote; Spyfall scoring.
- Werewolf:
  - Role counts per player number; the Doctor's protection (including
    self-protection and the no-repeat rule); the Detective's results are correct
    and private; ties; win conditions.
  - Who can hear whom in each phase; ghosts see roles but can't reach the
    living.
- Liar's Table:
  - The 20-card deck, claims checked with Jokers as wild, who takes the
    roulette turn, players with no cards, revolver chambers kept between rounds,
    elimination and the winner, and the Liar's Dice bids.
  - No hidden data leaks to other players.
- Pool:
  - Physics: deterministic (the same shot gives the same result on the server
    and in every browser), no overlap or passing through at full power,
    realistic follow/draw/stun/side spin and cushion angles, pocket jaws
    rejecting bad-angle shots, energy always decreasing.
  - Rules: legal and illegal break, open table, group assignment, each foul and
    ball in hand, losses on the 8, called pocket, 2v2 order, shot clock.
  - Playback: smooth at 30 FPS and at 144 FPS; spectators and the shooter see
    the same thing.
  - Mobile and desktop controls play a full frame.
- Progression:
  - XP and level-ups for every game; tier badges; the VIP rope only opens for
    Diamond (plus one guest).
  - Achievements and titles unlock at the right moment; daily/weekly challenges
    reset at the right Kosovo time, the reroll works, rewards are paid once.
  - The daily spin works once per day and its result comes from the server.
  - Club treasury contributions and the automatic share add up; upgrades appear
    for all members.
- Showing off: cosmetics show for all players; victory animations play and can
  be hidden; entrances queue and respect the host switch.
- Moments:
  - Highlight scoring picks the right top 5; replays match what happened; clips
    export as WebM and GIF.
  - Cinematic moments never slow a timer.
  - Rivalry counts are correct; bounties are paid to the right player and
    refunded when unclaimed.
  - Side bets: odds, closing time, automatic payouts, Maka conserved.
- Slapstick: props are synced for everyone; puddles and slips; tipsy mode never
  changes any result; the cat never covers important things; sleeping and
  being carried out; arm-wrestling results and stakes.
- Events: each event can be switched off; the power outage never changes a game
  state or timer; happy hour doubles XP only during its window; weather and time
  match Mitrovica; the New Year countdown fires at midnight.
- Police raids:
  - Fake and real raids look the same until the officers enter (or don't).
  - Every game timer pauses and resumes exactly.
  - Hiding in time, the restroom and behind the bar always keep players safe.
  - Caught players are chosen correctly (stake tables, smoking, the random
    chance).
  - The mugshot shows the player's own character and charge and appears on the
    Wall of Jail and in the rap sheet.
  - Confiscation locks spending for the set time without touching money inside
    running games.
  - Release returns the right amount (minus any fine); bail releases early and
    pays the treasury.
  - Jail time only for players not in a game.
  - Raids respect the limits (cooldown, tournaments, Werewolf nights, first 10
    minutes).
- Polish: the music layers follow the events; facial expressions play; baked
  lighting and light probes keep the performance targets; photo mode and the Wall
  of Fame save, show and limit correctly; tournament brackets, blinds, trophies;
  Discord posts only when allowed.
- Main menu: every tab and flow works (host, join with code, rejoin, editor,
  locker, club, boards, profile, settings) on desktop, tablet and phone
  (portrait and landscape), with keyboard-only and gamepad, both languages,
  music on/off; the first 3D frame shows within the time budget on a mid-range
  phone.
- Update the README and the in-game Help with every new table's rules, controls,
  progression, events, police raids and club features.

=====================================================================
## 13. Interior redesign (new look for the inside of the club)
=====================================================================
Give the whole interior a new, consistent look. Keep the layout, the tables,
the seats, the colliders and every gameplay object where they are; only the
visuals change. Cards, boards, tiles, the dartboard and the pool table stay at
least as readable as before.

### Art direction
- Style: warm, stylized realism that suits the caricature characters: slightly
  chunky, exaggerated shapes (thick table edges, oversized lamp shades, fat
  cushions, big brass fittings) with realistic materials and real wear.
- Palette: deep walnut and oak, oxblood and bottle-green leather, aged brass,
  cream plaster, smoky amber light. Each area adds its own accent colour (Main
  Hall gold, Games Room green, Back Room red, Liar's Corner rust, VIP black and
  gold, Entrance cold blue-grey).
- The club should feel lived-in and local, like a Mitrovica bar that has been
  open for 30 years, not a showroom.

### Materials
- Replace the procedural canvas textures for walls, floors, wood, fabric,
  leather and metal with proper PBR texture sets (colour, normal,
  roughness/metal, ambient occlusion), compressed (KTX2/Basis) with mipmaps.
  Keep procedural textures only for things that change at runtime (chalkboards,
  posters with custom text, the Monopoly board, cards, mugshots, photos).
- Trim sheets and tiling textures for mouldings, skirting, panelling and floors,
  so the venue stays light on memory.
- Wear and detail decals: scuffs on the floor near tables and the bar, ring
  stains on tables, cigarette burns on the bar top, chipped paint on door frames,
  worn leather on chair arms, fingerprints on the brass rail, water stains near
  windows.
- Floors: herringbone parquet in the Main Hall, dark planks in the Games Room,
  worn rugs over stone in the Back Room, creaky raw planks with sawdust in Liar's
  Corner, black-and-white marble tiles at the Entrance, deep carpet in the VIP
  Lounge.
- Glass and liquids: real-looking reflections on bottles and glasses behind the
  bar (reflection probes, not real-time mirrors); the bar mirror uses a blurred
  reflection probe of the room.

### Area by area
- Main Hall:
  - Dark wood wainscoting to waist height, warm cream plaster above, framed
    pictures of old Mitrovica (original illustrations: the old town at night,
    the Trepça tower, the river), a pressed-tin ceiling with exposed wooden
    beams.
  - The bar: a long curved bar with a thick walnut top, a brass foot rail,
    leather-topped stools, back shelves lit from below with rows of bottles, a
    big mirror with "MITROPOLY" painted in gold, a row of beer taps, a coffee
    machine (it clears tipsy mode), a cash register, a hanging glass rack, and a
    chalk menu board with drink prices in Maka.
  - Fireplace lounge: a stone fireplace with a heavy wooden mantel, an old radio
    on it, framed family-style photos, two worn Chesterfield sofas, armchairs, a
    low table with newspapers and a backgammon board (decor), a thick rug.
  - Pendant lamps over each table and wall sconces with fabric shades.
- Games Room:
  - Green-painted panels and dark wood, the long pool lamp, framed football
    scarves and club pennants (original designs), a scoreboard chalkboard, the
    cue rack, a brass oche line on the floor with a worn spot behind it, and a
    row of high tables with stools along the wall for spectators.
- The Back Room:
  - Low ceiling, dark red wallpaper with a faded pattern, heavy curtains, a
    single swinging lamp over each table, a light cigarette haze (soft fog), a
    filing cabinet with "TOP SECRET" folders by the Spy table, the big moon
    window and candle stands by the Werewolf table, rain streaks on the windows.
- Liar's Corner:
  - Rough planks, barrels, sawdust on the floor, the flickering bulb, the dusty
    upright piano, faded "WANTED" posters (with the friends' funny posters
    among them), a cracked mirror, cobwebs in the corners, a mounted cartoon
    deer head.
- VIP Lounge:
  - Black lacquer and brushed gold, deep velvet booths, a backlit onyx bar, a
    small chandelier, the big window with a night view of the city, a cigar
    cabinet, framed gold records and trophies, and a small stage corner with an
    empty microphone stand and soft jazz.
- Entrance:
  - Marble tiles, a heavy wooden front door with a small barred peek window,
    the coat check counter with hangers and coats, the bouncer's stool, the
    velvet rope, the Wall of Jail corkboard, the police evidence locker with its
    barred window, the small jail cell (bars, a bench, a bucket, a tin cup), and
    a neon "OPEN" sign facing the street.
- Hallways and restroom:
  - Framed posters with picture lights, the Wall of Fame with Polaroids and
    small spotlights, the glass trophy cabinet with lit shelves, a worn runner
    rug. The restroom has tiles, a sink with a mirror, a hand-dryer sound when
    you walk past, and a "Wet floor" sign.

### Lighting and atmosphere
- Built on the baked lighting from section 11.6: warm pools of light over each
  table, darker walkways between them, and clear contrast so the tables draw
  the eye.
- Light colours: amber (about 2700 K) table lamps, warmer firelight, cool blue
  window light at night, coloured neon accents per area.
- Soft light shafts through the windows by day and a light haze around lamps
  (cheap, faked with light cards and fog; off on low graphics).
- Small animated life: dust in the light beams, flickering neon letters, a
  dripping beer tap, steam from the coffee machine, the ceiling fan, curtains
  moving near the windows.
- Glare control: the table lamps keep cards, tiles and boards readable, with no
  hot spots or reflections (the same rules as before).

### Interior themes (club setting)
- The club owner picks the interior theme in the CLUB tab, and every lobby of
  that club uses it. Themes change materials, colours, lights and decor props
  only, never the layout.
  - Mitrovica Classic (default): the look described above.
  - Speakeasy 1920s: art deco patterns, gold and black, brass lamps, jazz.
  - Neon Lounge: dark concrete, purple and cyan neon strips, modern furniture.
  - Winter Chalet: log walls, a bigger fire, fur rugs, snow on the windows,
    string lights (suggested automatically in December–February).
  - Balkan Tavern: woven tablecloths, copper pots, traditional patterns,
    wooden benches, a folk-music radio.
- Extra theme decor can be unlocked or upgraded with the club treasury (the
  section 11.1 upgrade shop). Seasonal decor appears on holidays (New Year
  garlands and a tree, etc.).
- Theme preview in the CLUB tab: the menu camera flies through the club in the
  chosen theme before you apply it.

### Readability and gameplay rules
- Tables, seats, doors, the bar, the spin wheel, the dartboard, the pool table,
  the Wall of Fame, the Wall of Jail, the evidence locker, the jail cell, the
  restroom and every interactive object stay where they are, with the same
  colliders and interaction points.
- Interactive objects get a subtle glow outline when you look at them from close
  range, so they stand out from the decor.
- No decor near tables blocks the camera views (board view, dice cam, pool
  shooting view, darts view) or hides cards and tiles.
- Spawn points and walking paths stay clear; the safe spawn system is unchanged.

### Performance
- Merge static decor per zone, instance repeated props (bottles, stools,
  glasses, books, barrels), use LODs for all decor, and only load a zone's
  detailed props and high-resolution textures when you're in it or next to it.
- A texture budget per graphics preset (Ultra / High / Medium / Low / Phone);
  phones get half-resolution textures, no haze and simpler decals.
- Keep the earlier performance targets on desktop and mobile with 16+ players.

### Tests
- Every interactive object keeps its position, collider and interaction point
  in every theme.
- No decor blocks the board view, dice cam, pool view, darts view, or any cards
  and tiles (automatic camera checks from every seat).
- Each theme loads and switches correctly for all members of a club; seasonal
  decor appears on the right dates.
- Memory and frame-rate budgets hold for each graphics preset, on desktop and
  phone, in every theme.
- Update the README with the interior themes and how to pick them.
