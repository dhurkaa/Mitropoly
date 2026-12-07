/**
 * Checks what a player typed in the poker bet box. The server checks again; this is for the
 * red message under the box and to keep the Raise/Bet button disabled until the amount works.
 *
 *   minTo   the smallest "raise to" / bet allowed (current bet + minimum raise)
 *   maxTo   everything the player has (their bet this round + chips): betting this is all-in
 *   isBet   true when nobody has bet yet this round ("Bet" instead of "Raise")
 *
 * Returns { ok, value, allIn, error } — error is '' when the box is simply empty.
 */
export function validateBet(text, { minTo, maxTo, isBet = false, currency = 'Maka' }) {
  const t = String(text ?? '').trim();
  if (!t) return { ok: false, error: '' };
  if (/^\d*[.,]\d+$|^\d+[.,]$/.test(t)) return { ok: false, error: 'Whole numbers only' };
  if (!/^\d+$/.test(t)) return { ok: false, error: `Type a number, like ${Math.min(minTo, maxTo)}` };
  const value = Number(t);
  if (value > maxTo) return { ok: false, error: `You only have ${maxTo} ${currency}` };
  if (maxTo < minTo && value !== maxTo) return { ok: false, error: `You can only go all-in (${maxTo} ${currency})` };
  if (value < minTo && value !== maxTo) return { ok: false, error: `Minimum ${isBet ? 'bet' : 'raise'} is ${minTo} ${currency}` };
  return { ok: true, value, allIn: value === maxTo, error: '' };
}

/** Text for the Raise/Bet button. */
export function betLabel(check, isBet) {
  if (check.ok && check.allIn) return 'All-in';
  const verb = isBet ? 'Bet' : 'Raise to';
  return check.ok ? `${verb} ${check.value}` : verb;
}
