'use strict';

/**
 * Secret places for Spiuni, written for this game: the name everybody uses, what it is in English, and
 * the jobs people have there. Mostly the kind of places you find around Mitrovica.
 */
const LOCATIONS = [
  ['Minierat e Trepçës', 'The mines', ['Miner on his last shift', 'Lift operator', 'Crystal collector', 'Canteen cook', 'Geologist who talks to rocks', 'Somebody who lost his lamp', 'New boy with clean boots']],
  ['Tregu i Gjelbër', 'The green market', ['Pepper seller', 'Cheese expert who only tastes', 'Porter with a wheelbarrow', 'Grandmother with a trolley', 'Honey seller', 'Customer with a 50 note', 'Scale repairer']],
  ['Dasma në Sallë', 'A wedding in the hall', ['Groom who can’t dance', 'Cousin with the video camera', 'Singer on his fourth hour', 'Uncle who leads the dance', 'Waiter with twelve plates', 'Aunt who counts the envelopes', 'Guest at the wrong wedding']],
  ['Berberi', 'The barber', ['Barber', 'Apprentice with the broom', 'Customer with half a beard', 'Man who only came to talk', 'Boy before his first haircut', 'Football expert', 'Cologne enthusiast']],
  ['Furra e Bukës', 'The bread bakery', ['Night baker', 'Cashier', 'First customer of the day', 'Flour driver', 'Child sent for two loaves', 'Somebody eating the crust already', 'Oven whisperer']],
  ['Autobusi për Prishtinë', 'The bus to Prishtina', ['Driver', 'Ticket man', 'Student with laundry', 'Man who takes two seats', 'Woman with a live chicken', 'Somebody asking “are we there?”', 'Passenger for another town']],
  ['Kafeneja e Pleqve', 'The old men’s café', ['Domino champion', 'Waiter since 1971', 'Retired teacher', 'Man asleep behind a newspaper', 'Politics expert', 'Grandson sent to fetch him', 'The one who never pays']],
  ['Stadiumi në Ndeshje', 'The stadium on match day', ['Referee', 'Goalkeeper with cold hands', 'Drummer in the stands', 'Sunflower seed seller', 'Coach without a voice', 'Ball boy', 'Fan of the other team, hiding']],
  ['Lavazhi', 'The car wash', ['Man with the hose', 'Customer with a muddy jeep', 'Boss under an umbrella', 'Coffee carrier', 'Man who washes his car daily', 'Carpet owner', 'Passer-by, now wet']],
  ['Servisi i Veturave', 'The car workshop', ['Mechanic under a car', 'Apprentice holding the lamp', 'Customer who “already knows” the fault', 'Spare-parts runner', 'Tow driver', 'Neighbour with advice', 'Car painter']],
  ['Shkolla Fillore', 'The primary school', ['Teacher', 'Head teacher', 'Child without homework', 'Caretaker with all the keys', 'Parent who came to complain', 'Snack-stand seller', 'Class president']],
  ['Palestra', 'The gym', ['Trainer', 'Man who only does arms', 'Beginner on the wrong machine', 'Receptionist', 'Mirror photographer', 'Boxer', 'Member since January 2nd']],
  ['Kampingu në Bjeshkë', 'Camping in the mountains', ['Guide', 'Fire starter with no dry wood', 'Shepherd', 'Somebody who forgot the tent', 'Guitar player with three songs', 'Blueberry picker', 'City person looking for signal']],
  ['Ekskursioni i Shkollës', 'The school trip', ['Tired teacher', 'Bus driver', 'Child who is going to be sick', 'Child with everybody’s sweets', 'Tour guide', 'Couple at the back of the bus', 'The one who got left behind']],
  ['Fushata Zgjedhore', 'The election campaign', ['Candidate', 'Speech writer', 'Man with the megaphone', 'Journalist', 'Voter here for the sandwiches', 'Poster gluer', 'Cousin who was promised a job']],
  ['Pazari i Shtunës', 'The Saturday bazaar', ['Sock seller', 'Haggler', 'Watch repairer', 'Man selling one single door', 'Lost child', 'Tea carrier', 'Inspector in plain clothes']],
  ['Ura mbi Lumë', 'The bridge over the river', ['Fisherman', 'Cyclist', 'Couple on a walk', 'Street musician', 'Painter on a ladder', 'Duck feeder', 'Photographer']],
  ['Liqeni i Madh', 'The big lake', ['Boat owner', 'Grill master', 'Lifeguard without swimmers', 'Uncle asleep in the sun', 'Corn seller', 'Child with a net', 'Swimmer, in April']],
  ['Ordinanca e Dentistit', 'The dentist', ['Dentist', 'Nurse', 'Patient with a numb face', 'Child who bites', 'Somebody pretending it stopped hurting', 'Technician', 'Patient’s moral support']],
  ['Studioja e Këngës', 'The recording studio', ['Singer', 'Producer', 'Çifteli player', 'Sound engineer with headphones', 'Brother who paid for it', 'Backing singer', 'Man who only came for the Wi-Fi']],
  ['Zyra e Dokumenteve', 'The documents office', ['Clerk on a break', 'Man with the wrong form', 'Security guard', 'Person number 312', 'Photocopy seller', 'Translator', 'Newborn’s proud father']],
  ['Kopshti Zoologjik', 'The little zoo', ['Keeper', 'Vet', 'School child', 'Ticket seller', 'Bear’s best friend', 'Ice cream seller', 'Visitor who shouts at goats']],
  ['Festivali i Filmit', 'The film festival', ['Director', 'Actor in sunglasses', 'Projectionist', 'Critic who fell asleep', 'Popcorn seller', 'Jury member', 'Somebody in the wrong cinema']],
  ['Shtëpia e Gjyshes', 'Grandmother’s house', ['Grandmother', 'Grandchild who is “too thin”', 'Uncle on the sofa', 'Neighbour who came for sugar', 'The one fixing the television', 'Hen', 'Son-in-law on his first visit']],
  ['Kantieri i Ndërtimit', 'The building site', ['Site boss', 'Crane operator', 'Bricklayer', 'Engineer with the plans upside down', 'Cement driver', 'Old man watching the digger', 'Owner who wants it by Friday']],
  ['Stacioni i Zjarrfikësve', 'The fire station', ['Fire chief', 'Driver of the big truck', 'Cook of the night shift', 'Volunteer', 'Cat rescued from a tree', 'Hose tester', 'Child on a visit']],
  ['Aeroporti', 'The airport', ['Pilot', 'Uncle from Germany', 'Customs officer', 'Passenger with nine suitcases', 'Family of fourteen with flowers', 'Coffee seller', 'Taxi driver with a name on a card']],
  ['Kulla e Sahatit', 'The clock tower', ['Clock keeper', 'Pigeon', 'Tourist out of breath', 'Bell ringer', 'Somebody who is always late', 'Restorer', 'Guard afraid of heights']],
  ['Ferma e Dhive', 'The goat farm', ['Farmer', 'Cheese maker', 'Vet', 'Shepherd dog trainer', 'Buyer from the city', 'Child with a favourite goat', 'The goat’s lawyer']],
  ['Piknik për 1 Maj', 'The May Day picnic', ['Grill boss', 'Salad committee', 'Cousin with the loud speaker', 'Football on the grass', 'Person who brought only a fork', 'Wasp victim', 'Ant researcher']],
  ['Dyqani i Lagjes', 'The corner shop', ['Shopkeeper with the debt book', 'Child with coins', 'Bread delivery', 'Man who sits on the crates', 'Neighbour in slippers', 'Lottery dreamer', 'Cat of the house']],
  ['Ski në Mal', 'Skiing', ['Instructor', 'Beginner going too fast', 'Lift operator', 'Tea seller', 'Rescuer', 'Person who came for the photos', 'Snow-machine driver']],
  ['Turneu i Shahut', 'The chess tournament', ['Grandmaster, age nine', 'Arbiter who says shh', 'Nervous father', 'Player who forgot the clock', 'Champion of 1988', 'Journalist', 'Man who thought it was tavëll']],
  ['Stacioni i Motit', 'The weather station', ['Weather reporter', 'Cloud watcher', 'Farmer with a complaint', 'Balloon engineer', 'Trainee with an umbrella', 'Satellite fixer', 'Grandfather whose knee knows better']],
  ['Panairi i Librit', 'The book fair', ['Poet', 'Publisher', 'Reader with a wheeled suitcase', 'Writer with no queue', 'Writer with a queue', 'School class', 'Somebody looking for the toilets']],
  ['Anija Kozmike', 'The spaceship', ['Captain', 'Mechanic with tape', 'Cook of powdered burek', 'Space tourist', 'Plant keeper', 'Alien pretending to be from Peja', 'Navigator with a paper map']],
].map(([name, en, roles]) => ({ name, en, roles }));

const clean = (s, max) => String(s ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

/** The host's own locations: [{ name, roles: [..] }], cleaned. Anything unusable is dropped. */
function cleanCustom(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 20).map((l) => ({
    name: clean(l && l.name, 32),
    roles: (Array.isArray(l && l.roles) ? l.roles : []).map((r) => clean(r, 32)).filter(Boolean).slice(0, 8),
    custom: true,
  })).filter((l) => l.name && l.roles.length);
}

module.exports = { LOCATIONS, cleanCustom };
