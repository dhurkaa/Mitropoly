/**
 * The menu in English and Albanian. The English text is the key: translate(root) swaps every text it finds
 * here, so screens are written once. A text that isn't in the list stays English. (The games' own screens
 * are English only.)
 */
const KEY = 'makpub.lang';
export const LANGS = { en: 'English', sq: 'Shqip' };
export const lang = () => (LANGS[localStorage.getItem(KEY)] ? localStorage.getItem(KEY) : 'en');
export function setLang(l) { localStorage.setItem(KEY, l); location.reload(); }

const SQ = {
  // tabs
  Play: 'Luaj', Character: 'Personazhi', Boards: 'Tabelat', Profile: 'Profili', Settings: 'Cilësimet', "What's new": 'Të rejat',
  // play
  'Your name': 'Emri yt', 'Type your name': 'Shkruaj emrin', 'Random look': 'Pamje e rastit', 'Change my look': 'Ndrysho pamjen',
  Welcome: 'Mirë se erdhe', 'Three quick steps and you are in.': 'Tre hapa të shpejtë dhe hyre.', 'Type your name.': 'Shkruaj emrin.', 'Pick a look.': 'Zgjidh pamjen.', 'Host a lobby, or join a friend.': 'Hap një lobi, ose bashkohu me një shok.',
  'Host a lobby': 'Hap një lobi', 'Open the club and send your friends the code.': 'Hape klubin dhe dërgoju kodin shokëve.', 'Join with a code': 'Hyr me kod', 'Five letters, from whoever is hosting.': 'Pesë shkronja, nga ai që e ka hapur lobin.', Join: 'Hyr', Rejoin: 'Kthehu', 'Your game is still running': 'Loja jote ende vazhdon', 'Recent lobbies': 'Lobit e fundit', closed: 'mbyllur', 'Checking…': 'Po shikoj…',
  "Today's challenges": 'Sfidat e sotme', 'All of them': 'Të gjitha', 'Play one round and your challenges appear here.': 'Luaj një raund dhe sfidat shfaqen këtu.',
  'Type your name first.': 'Shkruaj emrin së pari.', 'Enter the 5-letter lobby code.': 'Shkruaj kodin me 5 shkronja.', 'drag to spin': 'tërhiqe për ta rrotulluar',
  // character
  '🧍 Body': '🧍 Trupi', '👃 Face': '👃 Fytyra', '👕 Outfit': '👕 Rrobat', '🎲 Token': '🎲 Figura', '🎲 Random': '🎲 Rastësi', Skin: 'Lëkura', Build: 'Trupi', Height: 'Gjatësia', Nose: 'Hunda', 'Nose size': 'Madhësia e hundës', Eyes: 'Sytë', Eyebrows: 'Vetullat', Ears: 'Veshët', Beard: 'Mjekra', Mustache: 'Mustaqet', 'Hair & beard colour': 'Ngjyra e flokëve dhe mjekrës',
  'Colours from a picture': 'Ngjyrat nga një foto', '🎨 Match my colours': '🎨 Merr ngjyrat e mia', 'A whole body on a plain background works best. The picture stays on your device.': 'Më së miri del me trup të plotë e sfond të thjeshtë. Fotoja mbetet në pajisjen tënde.', Hat: 'Kapela', 'Hat colour': 'Ngjyra e kapelës', Hoodie: 'Duksi', Pants: 'Pantallonat', Sneakers: 'Atletet', Glasses: 'Syzet', 'Picture on your hoodie': 'Foto në duks', '📷 Upload picture': '📷 Ngarko foto', Remove: 'Hiqe', 'JPG or PNG, any size. It’s cropped square.': 'JPG ose PNG, çfarëdo madhësie. Pritet katror.', 'Mitro Tycoon token': 'Figura e Mitro Tycoon', 'Try an emote': 'Provo një lëvizje',
  None: 'Asnjë', Normal: 'Normal', Long: 'E gjatë', Round: 'E rrumbullakët', Pointy: 'E mprehtë', Big: 'Të mëdhenj', Skinny: 'I hollë', Chubby: 'Topolak', Sleepy: 'Të përgjumur', Shocked: 'Të habitur', Crazy: 'Të çmendur', Angry: 'Të inatosura', Thin: 'Të holla', Bushy: 'E dendur', Classic: 'Klasike',
  '🎁 Your locker': '🎁 Dollapi yt', 'Card backs, dice, cues, victory moves and your entrance tune.': 'Letrat, zaret, stekat, lëvizjet e fitores dhe muzika jote e hyrjes.', 'Open the locker': 'Hape dollapin',
  // boards
  'Mitro Tycoon boards': 'Tabelat e Mitro Tycoon', 'Make your own board: names, prices, rents, cards and pictures. Everyone at your table plays on it.': 'Bëje tabelën tënde: emra, çmime, qira, letra dhe foto. Të gjithë në tavolinë luajnë me të.', 'Open the board editor': 'Hape redaktorin e tabelave', 'Your boards': 'Tabelat e tua', Edit: 'Ndrysho', 'None yet.': 'Ende asnjë.', 'Loading…': 'Po ngarkohet…',
  // profile
  '🎯 Challenges': '🎯 Sfidat', '🏅 Achievements': '🏅 Arritjet', '🎁 Locker': '🎁 Dollapi', '📊 Record': '📊 Historia', Today: 'Sot', 'This week': 'Këtë javë', '🏷️ Title under your name': '🏷️ Titulli nën emër', 'Card backs': 'Letrat', Dice: 'Zaret', 'Pool cues': 'Stekat', 'Victory moves': 'Lëvizjet e fitores', 'Entrance tunes': 'Muzika e hyrjes', 'In use': 'Në përdorim', Use: 'Përdore', '📊 Your numbers': '📊 Numrat e tu', '⚔️ Rivals': '⚔️ Rivalët', '🕘 Recent games': '🕘 Lojërat e fundit', 'Nothing yet. Sit down somewhere!': 'Ende asgjë. Ulu diku!', 'Games against friends are counted here.': 'Këtu numërohen lojërat kundër shokëve.', '🎡 The wheel by the bar has a free spin for you today.': '🎡 Rrota te bari ka sot një rrotullim falas për ty.', '🎡 You had your spin today. The wheel waits for you tomorrow.': '🎡 E rrotullove sot. Rrota të pret nesër.', 'Nothing here yet. Play one round in the club and your level, challenges and achievements start.': 'Ende asgjë. Luaj një raund në klub dhe fillojnë niveli, sfidat dhe arritjet.',
  // settings
  Language: 'Gjuha', Sound: 'Zëri', Master: 'Kryesori', 'Menu music': 'Muzika e menysë', 'Sound effects': 'Efektet', 'Character voices & announcer': 'Zërat e personazheve', 'Voice chat': 'Biseda me zë', Graphics: 'Grafika', Quality: 'Cilësia', 'Easier to see': 'Më lehtë për t’u parë', 'Larger text': 'Shkronja më të mëdha', 'Less movement (no sliding or flickering on the screens)': 'Më pak lëvizje (pa rrëshqitje e dridhje)', 'Four suit colours (♦ blue, ♣ green)': 'Katër ngjyra letrash (♦ blu, ♣ gjelbër)', 'In the games': 'Në lojëra', 'Show other players’ victory moves': 'Shfaq lëvizjet e fitores të të tjerëve', 'Show smoking (cigarettes, smoke and offers)': 'Shfaq duhanin (cigare, tym dhe oferta)', 'Blackjack: show the basic strategy': 'Blackjack: shfaq strategjinë bazë', 'Tip the dealer automatically on big wins': 'Jepi bakshish dilerit vetë te fitoret e mëdha', 'Announcer reads out poker actions': 'Spikeri i lexon veprimet në poker', Controls: 'Kontrollet', Automatic: 'Automatik', Small: 'Të vogla', Large: 'Të mëdha', 'Look sensitivity': 'Ndjeshmëria e shikimit', 'Button size': 'Madhësia e butonave', 'Button opacity': 'Dukshmëria e butonave', 'Frame rate': 'Kuadro për sekondë', 'Battery saver (30 frames, half resolution)': 'Kursim baterie (30 kuadro, gjysmë rezolucion)', 'Left-handed (joystick on the right)': 'Mëngjarash (leva djathtas)', Vibrate: 'Dridhje', 'More settings are in ⚙️ once you are in the club.': 'Cilësime të tjera gjenden te ⚙️ kur të jesh në klub.',
  // host
  '🏠 Host a lobby': '🏠 Hap një lobi', 'Lobby name': 'Emri i lobit', 'Room mood': 'Atmosfera', 'Starting money': 'Paraja fillestare', 'Passing payday pays': 'Kalimi te PAYDAY paguan', 'Who picks the board': 'Kush e zgjedh tabelën', 'The host': 'Pronari i lobit', 'Anyone at the table': 'Kushdo në tavolinë', 'Buy-in': 'Hyrja', 'Rebuy waits (min)': 'Pritja për rihyrje (min)', 'Darts entry fee': 'Hyrja te shigjetat', 'Pack of cigarettes': 'Pakoja e cigareve', Cancel: 'Anulo', 'Create lobby': 'Krijo lobin', '🎉 In the club': '🎉 Në klub', 'Announce everyone who walks in': 'Njofto këdo që hyn', 'Happy hour about once an hour (double XP)': 'Happy hour rreth një herë në orë (XP e dyfishtë)', 'A power cut now and then (one minute by candlelight)': 'Ndonjë ndërprerje rryme (një minutë me qirinj)', 'Smallest bet': 'Basti më i vogël', 'Largest bet': 'Basti më i madh', 'Dealer speed': 'Shpejtësia e dilerit', 'Dealer’s clothes': 'Rrobat e dilerit', Stake: 'Basti', 'Race to': 'Deri në', 'Shot clock': 'Koha për goditje', 'Aiming lines': 'Vijat e shënjestrimit',
};

const words = () => (lang() === 'sq' ? SQ : null);
export const t = (s) => { const W = words(); return (W && W[s]) || s; };

const swap = (s, W) => { const k = s.trim(); return k && W[k] ? s.replace(k, () => W[k]) : s; };
export function translate(root) {
  const W = words();
  if (!W || !root) return;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) { const s = swap(n.data, W); if (s !== n.data) n.data = s; }
  root.querySelectorAll('[placeholder], [title], [aria-label]').forEach((el) => ['placeholder', 'title', 'aria-label'].forEach((a) => { const v = el.getAttribute(a); if (v && W[v.trim()]) el.setAttribute(a, W[v.trim()]); }));
}
/** Keeps a part of the page translated while it changes. */
export function watch(root) {
  if (!words()) return;
  document.documentElement.lang = lang();
  translate(root);
  new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach((n) => { if (n.nodeType === 1) translate(n); else if (n.nodeType === 3) { const s = swap(n.data, words()); if (s !== n.data) n.data = s; } }))).observe(root, { childList: true, subtree: true });
}
