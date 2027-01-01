'use strict';

/**
 * What a character can look like: one list for the server (which checks it) and the browser (which
 * shows it). The first value of each list is the default. `upgradeLook` turns looks saved by older
 * versions into these.
 */
const OPTIONS = {
  hat: ['plis', 'none', 'cap', 'beanie', 'sleeping', 'straw', 'crown', 'cowboy'],
  nose: ['round', 'long', 'pointy', 'potato', 'hook'],
  beard: ['stubble', 'none', 'goatee', 'full', 'long'],
  mustache: ['handlebar', 'none', 'classic', 'walrus'],
  brows: ['bushy', 'thin', 'angry', 'unibrow'],
  eyes: ['normal', 'sleepy', 'wide', 'crazy'],
  ears: ['big', 'normal', 'pointy'],
  build: ['normal', 'skinny', 'chubby'],
  glasses: ['none', 'round', 'shades', 'nerd'],
  token: ['burek', 'xhezve', 'football', 'tractor', 'goat', 'cifteli', 'hatch', 'mic', 'checker', 'horseshoe'],
};
const COLORS = { skin: '#f2c09b', hair: '#3e2723', top: '#1f6f78', pants: '#3b3a4a', shoes: '#c9772b', hatColor: '#f4f0e4' };

const DEFAULT = { ...COLORS, ...Object.fromEntries(Object.entries(OPTIONS).map(([k, v]) => [k, v[0]])), noseSize: 1.15, height: 1.04 };

/** Values that no longer exist, and what they became. */
const OLD = {
  hat: { hood: 'sleeping', tophat: 'straw' },
  token: { car: 'hatch', hat: 'horseshoe', dog: 'goat', ship: 'football', boot: 'football', iron: 'xhezve', thimble: 'xhezve', cat: 'goat' },
};
/** The default character of older versions: someone who never changed it gets the new default. */
const OLD_DEFAULT = { skin: '#e8b08f', hair: '#9e9e9e', top: '#c62828', pants: '#b71c1c', shoes: '#d32f2f', hatColor: '#c62828', hat: 'hood', nose: 'long', beard: 'full', mustache: 'classic', build: 'skinny' };

function upgradeLook(a) {
  if (!a || typeof a !== 'object') return {};
  const token = (OLD.token[a.token] || a.token);
  if (Object.entries(OLD_DEFAULT).every(([k, v]) => a[k] === v)) return { ...DEFAULT, ...(token ? { token } : {}) };
  return { ...a, ...(OLD.hat[a.hat] ? { hat: OLD.hat[a.hat] } : {}), ...(token ? { token } : {}) };
}

module.exports = { OPTIONS, COLORS, DEFAULT, upgradeLook };
