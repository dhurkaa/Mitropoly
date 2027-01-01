/** Every table in the club, once: names, icons and seats for the lists, the map and the hints. */
export const TABLES = {
  monopoly: { name: 'Monopoly', icon: '🎲', seats: 8, area: 'Main Hall' },
  poker: { name: "Texas Hold'em", short: 'Poker', icon: '♠', seats: 8, area: 'Main Hall' },
  blackjack: { name: 'Blackjack', icon: '🂡', seats: 7, area: 'Main Hall' },
  okey: { name: 'Okey', icon: '🀄', seats: 4, area: 'Main Hall' },
  spy: { name: 'Spy', icon: '🕵️', seats: 8, area: 'Back Room' },
  werewolf: { name: 'Werewolf', icon: '🐺', seats: 16, area: 'Back Room' },
  liars: { name: "Liar's Table", icon: '🔫', seats: 4, area: "Liar's Corner" },
  pool: { name: '8-ball pool', short: 'Pool', icon: '🎱', seats: 4, area: 'Games Room' },
};
export const CLUB = ['blackjack', 'spy', 'werewolf', 'liars', 'pool'];
/** "♠ Poker", or walking. */
export const whereText = (table) => (TABLES[table] ? `${TABLES[table].icon} ${TABLES[table].short || TABLES[table].name}` : '🚶 Walking');
