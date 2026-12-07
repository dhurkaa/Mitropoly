/* The poker bet box: rejects non-numbers, decimals, too little and too much. */
import assert from 'node:assert';
import { validateBet, betLabel } from '../public/js/betInput.js';

const t = (text, o = {}) => validateBet(text, { minTo: 40, maxTo: 500, currency: 'Maka', ...o });

// valid
assert.deepStrictEqual(t('40'), { ok: true, value: 40, allIn: false, error: '' });
assert.strictEqual(t(' 120 ').value, 120);
assert.strictEqual(t('0120').value, 120, 'leading zeros are fine');
assert.strictEqual(t('500').allIn, true, 'the maximum is all-in');
assert.strictEqual(betLabel(t('500'), false), 'All-in');
assert.strictEqual(betLabel(t('120'), false), 'Raise to 120');
assert.strictEqual(betLabel(t('120'), true), 'Bet 120');

// empty: not valid, but no red message yet
assert.deepStrictEqual(t(''), { ok: false, error: '' });
assert.strictEqual(t('   ').ok, false);

// non-numbers
for (const bad of ['abc', '12a', '-50', '+50', '1e3', '5 0', '$50', 'NaN', 'Infinity', '٤٠']) {
  const r = t(bad);
  assert.strictEqual(r.ok, false, bad);
  assert.match(r.error, /Type a number/, bad);
}

// decimals
for (const bad of ['40.5', '40,5', '.5', '100.', '99.99']) {
  const r = t(bad);
  assert.strictEqual(r.ok, false, bad);
  assert.strictEqual(r.error, 'Whole numbers only', bad);
}

// below the minimum raise / bet
assert.deepStrictEqual(t('39'), { ok: false, error: 'Minimum raise is 40 Maka' });
assert.strictEqual(t('0').error, 'Minimum raise is 40 Maka');
assert.strictEqual(t('10', { isBet: true, minTo: 20 }).error, 'Minimum bet is 20 Maka');

// above the player's chips
assert.deepStrictEqual(t('501'), { ok: false, error: 'You only have 500 Maka' });
assert.strictEqual(t('99999999999999999999').error, 'You only have 500 Maka');

// short stack: can't make a full raise, so only all-in is allowed
const short = { minTo: 40, maxTo: 30 };
assert.deepStrictEqual(t('30', short), { ok: true, value: 30, allIn: true, error: '' });
assert.strictEqual(t('20', short).error, 'You can only go all-in (30 Maka)');
assert.strictEqual(t('40', short).error, 'You only have 30 Maka');

console.log('OK: bet box accepts whole amounts from the minimum raise up to all-in, and explains everything else.');
