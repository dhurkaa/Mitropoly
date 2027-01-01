import NAMES from '/shared/names.js';
import { liarCardUrl } from './liarCards.js';
/** Rules sheets of the newer tables: one tab per topic, with small pictures. Used by Help and the 📜 button. */
const card = (r, s = '♠', cls = '') => `<span class="rc ${s === '♥' || s === '♦' ? 'red' : ''} ${cls}">${r}<i>${s}</i></span>`;
const back = '<span class="rc back"></span>';
const food = (k) => `<img class="rc-pic" src="${liarCardUrl(k)}" alt="">`;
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
    title: `🌶️ ${NAMES.liars}`,
    tabs: [
      { label: 'The cards', html: `
        ${row(food('B') + food('K') + food('Q') + food('X'), '24 cards: 7 <b>Burek</b>, 7 <b>Kafe</b>, 7 <b>Qebapa</b> and 3 <b>Xhoker</b>, the goat, who passes for any of them. Everybody gets five, and the lamp shows what <b>everybody plays</b> this round.')}
        ${row(back + back, 'On your turn, put down <b>1 to 3 cards, face down</b>. You always claim they are what the lamp says. True or not.')}
        ${row(big('🫵'), 'The next player plays on, or shouts <b>GËNJESHTAR!</b> (liar!). The last cards are turned over. If one of them was wrong, the liar drinks. If they were all right, the one who shouted does.')}
        ${row(big('🈳'), 'If you have no cards left you are skipped. If the player after a play has none, they must call.')}` },
      { label: "Liar's Dice", html: `
        ${row(big('🎲'), 'Everybody has <b>5 dice under a cup</b>. Hold <kbd>Space</kbd> to look at yours.')}
        ${row('<b class="rs-num">5 × ⚃</b>', 'Say how many dice of one number lie on the <b>whole table</b>. The next player has to go higher: more dice, or the same number of dice and a higher face.')}
        ${row('<span class="rs-emoji">⚀</span>', '<b>Ones are wild</b>: they count as every number.')}
        ${row(big('🫵'), 'Shout <b>GËNJESHTAR!</b> and every cup comes up. Fewer than was said: the one who said it drinks. Enough: the one who shouted does.')}` },
      { label: 'The chili cups', html: `
        ${row(big('🌶️'), 'Everybody has a tray with <b>six little cups</b>. Five hold water. One holds the hottest chili sauce in town, and nobody knows which.')}
        ${row('<b class="rs-num">2/6</b>', 'Your tray stays as it is for the whole game, so <b>every cup is more likely</b> to be the one. The numbers show how many each player has emptied.')}
        ${row(big('🥛'), 'Water: wipe your forehead and play on. <b>Chili</b>: you breathe fire, run for the milk and only watch until the game is over. The last one sitting wins, and takes the pot if there was a buy-in.')}` },
    ],
  },
  spy: {
    title: `🕵️ ${NAMES.spy}`,
    tabs: [
      { label: 'The round', html: `
        ${row(big('📁'), 'Every folder names the same <b>secret place</b> and gives you a job there. Every folder but one: that player is the <b>spy</b> and has to work out where you all are. Hold <kbd>Space</kbd> to look.')}
        ${row(big('💬'), 'Whoever is in the light <b>asks somebody a question, out loud</b>, and taps who it was for. That player answers and asks the next one, but not straight back. Know enough to be believed, say little enough to give nothing away.')}
        ${row(big('🗺️'), 'All the places it could be are on the <b>list</b>. Tap one to cross it out, just for you.')}` },
      { label: 'Finding the spy', html: `
        ${row(big('☝️'), 'You may <b>accuse</b> somebody once a round. The clock stops and the others vote: only if <b>all</b> of them agree does the folder get opened.')}
        ${row(big('⏱️'), 'When the time is up everybody points at somebody. Most fingers: that folder is opened. A tie: the spy walks out.')}
        ${row(big('🎯'), 'The spy may stop the round at any moment (not during a vote) and <b>name the place</b>.')}` },
      { label: 'Points', html: `
        <table class="rs-table"><tr><td>The spy names the place</td><td><b>3</b></td></tr><tr><td>Somebody innocent is convicted: for the spy</td><td><b>2</b></td></tr><tr><td>Nobody is convicted: for the spy</td><td><b>1</b></td></tr><tr><td>The spy is caught: for everybody else</td><td><b>2</b> each</td></tr><tr><td>… and for the one who accused them</td><td><b>+1</b></td></tr><tr><td>The spy names the wrong place: for everybody else</td><td><b>1</b> each</td></tr></table>` },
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
