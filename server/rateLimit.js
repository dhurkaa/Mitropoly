'use strict';

/**
 * Per-connection rate limits for socket events (token buckets).
 *
 *   const allow = limiter(() => Date.now());
 *   if (!allow(socket.data, 'chat')) ...   // too fast: drop it or answer "Slow down"
 *
 * Each rule is [burst, refill per second]: `burst` events at once, then `refill` a second.
 * The numbers leave normal play far from the limit (the client sends 'move' at most 15 times a
 * second) and only stop a script that floods the lobby.
 */
const RULES = {
  move: [40, 30],
  peek: [20, 10],
  rtc: [120, 60],        // WebRTC signalling comes in bursts (ICE candidates, up to 19 peers)
  chat: [5, 1],
  avatar: [6, 0.5],      // every change is re-sent to the whole lobby (the shirt picture is up to 200 KB)
  voiceLine: [14, 0.5],  // 7 lines uploaded on join, then the odd re-record
  lobby: [6, 0.1],       // create / join
  club: [20, 6],         // Blackjack, Spy, Werewolf, Liar's Table: every action re-sends the table
  profile: [20, 3],      // your profile, titles, the locker, recent lobbies
  photo: [3, 0.1],       // a picture for the Wall of Fame (up to 200 KB)
  report: [6, 0.05],     // reports: a handful, then three a minute
  pack: [4, 0.1],        // a Friends Pack (carries a whole board)
  boards: [20, 1],       // the board editor: list, open, save, delete, import (saves carry pictures)
};

function limiter(now = () => Date.now(), rules = RULES) {
  return function allow(bag, key) {
    const rule = rules[key];
    if (!rule) return true;
    const [burst, refill] = rule;
    const buckets = bag.buckets || (bag.buckets = {});
    const t = now();
    const b = buckets[key] || (buckets[key] = { tokens: burst, at: t });
    b.tokens = Math.min(burst, b.tokens + ((t - b.at) / 1000) * refill);
    b.at = t;
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  };
}

module.exports = { limiter, RULES };
