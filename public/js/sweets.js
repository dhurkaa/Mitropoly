import { adult } from './safety.js';

/**
 * "Lollipops instead of cigarettes", a setting for this screen only: what somebody else lights, you see as
 * a lollipop, without a flame or smoke, and every text says so too. Nothing changes for the others.
 * On by itself for players under 16.
 */
const KEY = 'makpub.showSmoking'; // 'on' | 'off'
export const sweets = { on: false };
/** Once the age is known (main.js). */
export function startSweets() { const saved = localStorage.getItem(KEY); sweets.on = saved ? saved === 'off' : !adult(); watchWords(); }
export function setSweets(on) { sweets.on = on; localStorage.setItem(KEY, on ? 'off' : 'on'); if (on) watchWords(); }

// The games say "cigarette" in a lot of places, also the server in the chat. The words are swapped on
// their way to the screen, the longer ones first.
const WORDS = [
  [/cigarette machine/gi, 'sweet machine'], [/pack of cigarettes/gi, 'bag of lollipops'], [/cigarette/g, 'lollipop'], [/Cigarette/g, 'Lollipop'], [/🚬/g, '🍭'],
  [/empty pack/gi, 'empty bag'], [/the ashtray/gi, 'the bowl'], [/an ashtray/gi, 'a bowl'], [/ashtray/gi, 'bowl'], [/\bto light up\b/g, 'to unwrap one'], [/\bLight up\b/g, 'Unwrap one'], [/\blights up\b/g, 'unwraps one'],
  [/🔥 Light their lollipop/g, '🍭 Unwrap theirs'], [/\ba light\b/g, 'help with the wrapper'], [/\bPut it out\b/g, 'Put it down'], [/\bput out\b/g, 'put down'], [/\bSmoking\b/g, 'Has a lollipop'],
  [/<b>C<\/b> smoke\b/g, '<b>C</b> lollipop'], [/\bbutt\b/g, 'stick'], [/\bsmoke\b(?= ·)/g, 'lollipop'], [/\ba sip or a puff\b/g, 'a sip or a lick'],
];
export const sweeten = (s) => (sweets.on ? WORDS.reduce((a, [re, to]) => a.replace(re, to), s) : s);

const fix = (n) => { const s = sweeten(n.data); if (s !== n.data) n.data = s; };
function fixAll(root) {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) fix(n);
  root.querySelectorAll('[title], [aria-label]').forEach((el) => ['title', 'aria-label'].forEach((a) => { const v = el.getAttribute(a); if (v && sweeten(v) !== v) el.setAttribute(a, sweeten(v)); }));
}
let watching = false;
export function watchWords() {
  if (!sweets.on) return;
  fixAll(document.body);
  if (watching) return;
  watching = true;
  new MutationObserver((list) => { if (sweets.on) list.forEach((m) => m.addedNodes.forEach((n) => { if (n.nodeType === 3) fix(n); else if (n.nodeType === 1 && !/^(SCRIPT|STYLE)$/.test(n.tagName)) fixAll(n); })); }).observe(document.body, { childList: true, subtree: true });
}
