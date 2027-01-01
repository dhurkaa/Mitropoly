/** Rules sheets of the newer tables: one tab per topic, with small pictures. Used by Help and the 📜 button. */
const card = (r, s = '♠', cls = '') => `<span class="rc ${s === '♥' || s === '♦' ? 'red' : ''} ${cls}">${r}<i>${s}</i></span>`;
const back = '<span class="rc back"></span>';
const row = (pic, text) => `<div class="rs-row"><div class="rs-pic">${pic}</div><div>${text}</div></div>`;
const big = (e) => `<span class="rs-emoji">${e}</span>`;

export const CLUB_RULES = {
  blackjack: {
    title: '🂡 Blackjack',
    tabs: [
      { label: 'The goal', html: `
        ${row(card('K') + card('9', '♥'), '<b>Get closer to 21 than the dealer</b> without going over. You only play against the dealer, not against each other.')}
        ${row(card('A', '♦') + card('6'), 'An <b>ace</b> counts 11, or 1 if 11 would be too much. A hand where it still counts 11 is <b>soft</b>: this is a soft 17. J, Q and K count 10.')}
        ${row(card('A') + card('Q', '♥'), 'An ace with a 10, J, Q or K as your first two cards is <b>Blackjack</b> and pays 3 to 2. An ordinary win pays 1 to 1; a tie gives your bet back.')}` },
      { label: 'Your turn', html: `
        ${row(big('👇'), '<b>Hit</b>: one more card. Over 21 is a bust and the bet is gone.')}
        ${row(big('✋'), '<b>Stand</b>: you stay as you are.')}
        ${row(card('6') + card('5', '♥') + card('9', '♣', 'side'), '<b>Double</b>: twice the bet, exactly one more card (dealt sideways).')}
        ${row(card('8') + ' ' + card('8', '♦'), '<b>Split</b>: two cards of the same value become two hands, each with its own bet. Up to 4 hands. Split aces get one card each.')}
        ${row(big('🏳️'), '<b>Surrender</b>: give up at once and keep half your bet. The host can switch this off.')}` },
      { label: 'The dealer', html: `
        ${row(card('9', '♦') + back, 'One of the dealer’s cards stays face down until everybody has played.')}
        ${row(card('A') + back, 'With an ace showing you can take <b>insurance</b>: up to half your bet, paid 2 to 1 if the dealer has Blackjack. The dealer looks under the card first.')}
        ${row(card('10', '♣') + card('7'), 'The dealer draws to 16 and <b>stands on every 17</b>, soft ones too.')}
        ${row('<span class="rc cut"></span>', 'Six decks in one shoe. When the yellow cut card comes up, the round is finished and everything is shuffled again.')}` },
    ],
  },
  liars: {
    title: "🔫 Liar's Table",
    tabs: [
      { label: "Liar's Deck", html: `
        ${row(card('Q', '♥') + card('Q', '♥') + card('🃏', ''), 'The sign says which card <b>everybody plays</b> this round: Kings, Queens or Aces. Jokers count as any of them. The deck has 6 of each and 2 jokers.')}
        ${row(back + back, 'On your turn, put down <b>1 to 3 cards, face down</b>. You always claim they are the card on the sign. True or not.')}
        ${row(big('🫵'), 'The next player plays on, or calls <b>LIAR!</b> The last cards are turned over. If one of them was wrong, the liar goes to the revolver. If they were all right, the caller does.')}
        ${row(big('🈳'), 'If you have no cards left you are skipped. If the player after a play has none, they must call.')}` },
      { label: "Liar's Dice", html: `
        ${row(big('🎲'), 'Everybody has <b>5 dice under a cup</b>. Hold <kbd>Space</kbd> to look at yours.')}
        ${row('<b class="rs-num">5 × ⚃</b>', 'Bid how many dice of one number lie on the <b>whole table</b>. The next bid must be higher: more dice, or the same number of dice and a higher face.')}
        ${row('<span class="rs-emoji">⚀</span>', '<b>Ones are wild</b>: they count as every number.')}
        ${row(big('🫵'), 'Call <b>LIAR!</b> and all cups come up. Fewer than the bid: the bidder goes to the revolver. Enough: the caller does.')}` },
      { label: 'The revolver', html: `
        ${row(big('🔫'), 'A toy, with an orange tip. Six chambers, one of them loaded with… a flag.')}
        ${row('<b class="rs-num">2/6</b>', 'It is never spun again, so <b>every pull is more likely</b> to be the one. The numbers show how many each player has survived.')}
        ${row(big('💥'), '<b>BANG!</b> and you faint off your chair: you are a ghost until the game is over. The last one sitting wins, and takes the pot if there was a buy-in.')}` },
    ],
  },
  spy: {
    title: '🕵️ Spy',
    tabs: [
      { label: 'The round', html: `
        ${row(big('📁'), 'Everybody gets a folder with the same <b>secret place</b> and their own role there. One of you gets “You are the SPY” instead. Hold <kbd>Space</kbd> to look.')}
        ${row(big('💬'), 'The player in the light <b>asks anyone a question, out loud</b>. Whoever answers asks next, but not the one who just asked them. Pick who you ask with the buttons.')}
        ${row(big('🗺️'), 'All possible places are on the <b>list of places</b>. Tap one to cross it out, just for you.')}` },
      { label: 'Finding the spy', html: `
        ${row(big('☝️'), 'Once a round you may <b>accuse</b> somebody. Everybody else votes. The accused shows their folder only if <b>all</b> say yes.')}
        ${row(big('⏱️'), 'When time is up there is one last vote: the most votes is accused.')}
        ${row(big('🎯'), 'The spy can stop the round at any moment and <b>name the place</b>.')}` },
      { label: 'Points', html: `
        <table class="rs-table"><tr><td>The spy wins</td><td><b>2</b></td></tr><tr><td>… by naming the place before anybody was accused</td><td><b>4</b></td></tr><tr><td>… because an innocent player was convicted</td><td><b>4</b></td></tr><tr><td>The others win</td><td><b>1</b> each</td></tr><tr><td>… and you started the vote that caught the spy</td><td><b>+1</b></td></tr></table>` },
    ],
  },
  werewolf: {
    title: '🐺 Werewolf',
    tabs: [
      { label: 'Who is who', html: `
        ${row(big('🐺'), '<b>Werewolves</b> choose a victim every night. They win when they are as many as the others.')}
        ${row(big('🔍'), 'The <b>detective</b> finds out about one player each night: werewolf or not.')}
        ${row(big('💉'), 'The <b>doctor</b> protects one player each night, themself too, but never the same one twice in a row.')}
        ${row(big('🌾'), '<b>Villagers</b> only have their eyes and their vote. The village wins when every werewolf is gone.')}` },
      { label: 'Night and day', html: `
        ${row(big('🌙'), 'At night the screen goes dark and nobody can be heard. Werewolves see each other’s red eyes and may talk among themselves.')}
        ${row(big('☀️'), 'In the morning you hear who was attacked, and their role is shown. Then you <b>talk</b>, and <b>vote</b>: point at a suspect. The most votes is out. After a tie you vote again between those; then nobody goes.')}
        ${row(big('👻'), 'Whoever is out becomes a <b>ghost</b>: you see every role, but only other ghosts can hear you.')}` },
      { label: 'How many', html: `
        <table class="rs-table"><tr><td>5–7 players</td><td><b>1</b> werewolf</td></tr><tr><td>8–11 players</td><td><b>2</b> werewolves</td></tr><tr><td>12–16 players</td><td><b>3</b> werewolves</td></tr></table>
        <p class="muted small">Always one detective and one doctor. The host can change the number of werewolves, the time to talk, and let the player who starts be the narrator, in 🏠 House rules.</p>` },
    ],
  },
  pool: {
    title: '🎱 8-ball pool',
    tabs: [
      { label: 'The game', html: `
        ${row(big('🔺'), 'One side gets the <b>solids</b> (1–7), the other the <b>stripes</b> (9–15). Pot all of yours, then the <b>8</b>.')}
        ${row(big('💥'), 'The break has to pot a ball or send <b>four balls to a rail</b>. If not, your opponent racks again and breaks, or plays on. After the break the table is open: the first ball anybody pots decides who has which.')}
        ${row(big('🔁'), 'You go on as long as you pot your own. A miss or a foul ends your turn. 2 against 2: partners take turns at the table.')}
        ${row(big('🎱'), 'Only the 8 left? <b>Call its pocket</b> first: aim and press <kbd>E</kbd>, or click / tap the pocket from above.')}` },
      { label: 'Shooting', html: `
        ${row(big('🖱️'), '<b>Mouse</b>: move to aim, <kbd>A</kbd> <kbd>D</kbd> for a hair. Hold the left button and <b>drag back to set the power, release to shoot</b>. Only how far you drag counts, and the aim stands still meanwhile. No shot after all? Back to 0% and let go, or press the right button or <kbd>Esc</kbd>. Right button without the left: from above.')}
        ${row(big('👆'), '<b>Touch</b>: drag to aim, the wheel at the side for a hair. <b>Drag back to set the power, release to shoot</b>: on the slider, or on the table behind the cue ball. Back to 0% or ✕: no shot. Double-tap: from above. Pinch: closer.')}
        ${row(big('🌀'), '<b>Spin</b>: drag the red dot on the cue ball (or hold <kbd>Space</kbd> and move the mouse). High: it follows. Low: it comes back. Left or right: it turns off the cushions.')}
        ${row(big('✋'), '<b>Ball in hand</b>: put the cue ball where you like, green is fine, red is not. <kbd>R</kbd> picks it up again.')}` },
      { label: 'Fouls', html: `
        <table class="rs-table"><tr><td>The cue ball in a pocket, or off the table</td></tr><tr><td>Nothing hit, or the wrong ball first</td></tr><tr><td>After the hit, nothing potted and no ball touched a rail</td></tr><tr><td>A ball off the table</td></tr><tr><td>Out of time</td></tr></table>
        <p class="muted small">After a foul the other side has the ball in hand.</p>
        ${row(big('☠️'), '<b>You lose the frame</b> if the 8 goes down too early, in a pocket you didn’t call, on a foul, or off the table.')}` },
    ],
  },
};
