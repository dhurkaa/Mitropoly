/** Easier to see: larger text, less movement, four suit colours. Kept in the browser; classes on <html>. */
const KEY = 'mitropoly.access';
let saved = {};
try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* defaults */ }
export const ACCESS = { big: 'Larger text', calm: 'Less movement (no sliding or flickering on the screens)', four: 'Four suit colours (♦ blue, ♣ green)' };
export const access = { big: saved.big === true, calm: saved.calm === true, four: saved.four === true };
const apply = () => Object.keys(ACCESS).forEach((k) => document.documentElement.classList.toggle(k === 'four' ? 'four-suits' : k === 'big' ? 'big-text' : 'calm', access[k]));
export function setAccess(k, on) { access[k] = Boolean(on); localStorage.setItem(KEY, JSON.stringify(access)); apply(); }
apply();
if (saved.calm === undefined && window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) { access.calm = true; apply(); }
