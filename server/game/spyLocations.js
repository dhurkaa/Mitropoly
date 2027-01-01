'use strict';

/** Secret locations for the Spy table: a name and the jobs people have there. */
const LOCATIONS = [
  ['Trepça Mine', ['Miner', 'Shift boss', 'Lift operator', 'Geologist', 'Canteen cook', 'Safety inspector', 'Lost tourist']],
  ['Ibar Bridge', ['Patrol officer', 'Journalist', 'Fisherman', 'Cyclist', 'Couple on a walk', 'Street musician', 'Bridge painter']],
  ['Arena Bar', ['Bartender', 'DJ', 'Bouncer', 'Regular', 'Waiter', 'Birthday guest', 'Someone who only drinks coffee']],
  ['Te Liqeni', ['Fisherman', 'Boat owner', 'Grill master', 'Swimmer', 'Ice cream seller', 'Guard', 'Family on a picnic']],
  ['Mitrovica Bus Station', ['Bus driver', 'Ticket seller', 'Student going home', 'Taxi driver', 'Burek seller', 'Cleaner', 'Uncle from Germany']],
  ['Wedding Hall', ['Groom', 'Bride', 'Singer', 'Photographer', 'Waiter', 'Uncle who dances first', 'Uninvited guest']],
  ['Mosque Courtyard', ['Imam', 'Caretaker', 'Shoe repairman', 'Visitor', 'Tea seller', 'Neighbour', 'Student']],
  ['Football Stadium', ['Striker', 'Goalkeeper', 'Referee', 'Coach', 'Ultra with a drum', 'Sunflower seed seller', 'Club president']],
  ['Barbershop', ['Barber', 'Apprentice', 'Customer half shaved', 'Man waiting for hours', 'Football expert', 'Boy getting his first cut']],
  ['Bakery', ['Baker', 'Cashier', 'Delivery driver', 'Early customer', 'Flour supplier', 'Night shift worker', 'Health inspector']],
  ['Hospital', ['Surgeon', 'Nurse', 'Patient', 'Visitor with juice', 'Ambulance driver', 'Pharmacist', 'Cleaner']],
  ['Police Station', ['Chief', 'Detective', 'Suspect', 'Lawyer', 'Witness', 'Man who lost his ID', 'New recruit']],
  ['School', ['Teacher', 'Headteacher', 'Student without homework', 'Caretaker', 'Cook', 'Class clown', 'Angry parent']],
  ['Gym', ['Trainer', 'Man who only does arms', 'Beginner', 'Receptionist', 'Protein seller', 'Boxer', 'Mirror photographer']],
  ['Car Wash', ['Washer', 'Owner', 'Customer with a muddy car', 'Man with a new BMW', 'Tea maker', 'Taxi driver']],
  ["Mechanic's Garage", ['Mechanic', 'Apprentice', 'Angry customer', 'Parts dealer', 'Tow truck driver', 'Neighbour giving advice', 'Tyre specialist']],
  ['Airport', ['Pilot', 'Flight attendant', 'Border officer', 'Late passenger', 'Baggage handler', 'Duty-free seller', 'Family with nine suitcases']],
  ['Cruise Ship', ['Captain', 'Cook', 'Rich passenger', 'Musician', 'Seasick passenger', 'Lifeguard', 'Stowaway']],
  ['Casino', ['Dealer', 'Gambler', 'Security guard', 'Manager', 'Bartender', 'Card counter', 'Man asking for a loan']],
  ['Submarine', ['Commander', 'Sonar operator', 'Cook', 'Engineer', 'Torpedo officer', 'Doctor', 'Sailor who misses the sun']],
  ['Space Station', ['Commander', 'Scientist', 'Engineer', 'Space tourist', 'Doctor', 'Botanist', 'Alien pretending to be human']],
  ['Green Market', ['Pepper seller', 'Cheese seller', 'Haggling customer', 'Porter', 'Pickpocket', 'Inspector', 'Grandmother with a trolley']],
  ['Theatre', ['Actor', 'Director', 'Prompter', 'Costume maker', 'Critic', 'Person who fell asleep', 'Lighting technician']],
  ['Ski Resort', ['Instructor', 'Beginner', 'Lift operator', 'Rescuer', 'Hotel owner', 'Snowboarder', 'Person selling tea']],
  ['Beach in Durrës', ['Lifeguard', 'Umbrella renter', 'Corn seller', 'Sunburnt tourist', 'Swimmer', 'Hotel owner', 'Child with a bucket']],
  ['Train', ['Driver', 'Conductor', 'Passenger without a ticket', 'Snack seller', 'Sleeping student', 'Mechanic', 'Border guard']],
  ['Bank', ['Cashier', 'Manager', 'Security guard', 'Customer', 'Robber', 'Accountant', 'Person arguing about a fee']],
  ['Embassy', ['Ambassador', 'Visa officer', 'Applicant', 'Translator', 'Guard', 'Secretary', 'Diplomat']],
  ['Hotel', ['Receptionist', 'Chambermaid', 'Guest', 'Porter', 'Manager', 'Chef', 'Couple in secret']],
  ['Zoo', ['Zookeeper', 'Vet', 'Visitor', 'School child', 'Ticket seller', 'Photographer', 'Person in a bear costume']],
  ['Film Set', ['Director', 'Lead actor', 'Stunt double', 'Camera operator', 'Make-up artist', 'Extra', 'Producer']],
  ['Petrol Station', ['Attendant', 'Truck driver', 'Cashier', 'Lost driver', 'Tanker driver', 'Hitchhiker', 'Coffee machine repairer']],
  ['Pizzeria', ['Pizza maker', 'Waiter', 'Delivery rider', 'Owner', 'Hungry customer', 'Dishwasher', 'Food blogger']],
  ['Pirate Ship', ['Captain', 'Cook', 'Prisoner', 'Gunner', 'Cabin boy', 'Navigator', 'Parrot trainer']],
].map(([name, roles]) => ({ name, roles }));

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
