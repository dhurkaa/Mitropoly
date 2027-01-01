import NAMES from '/shared/names.js';
/** The "Touch controls" page of the in-game Help: small drawings and one line each. */
const phone = (body) => `<svg viewBox="0 0 120 64" aria-hidden="true"><rect x="2" y="2" width="116" height="60" rx="9" class="ph"/>${body}</svg>`;
const finger = (x, y) => `<circle cx="${x}" cy="${y}" r="6" class="fg"/>`;
const arrow = (x1, y1, x2, y2) => `<path d="M${x1} ${y1} L${x2} ${y2}" class="ar" marker-end="url(#th-a)"/>`;
const TILE = (x, y, on) => `<rect x="${x}" y="${y}" width="9" height="13" rx="2" class="${on ? 'gd' : 'tl'}"/>`;
const ITEMS = [
  [phone(`<circle cx="28" cy="42" r="13" class="ln"/>${finger(34, 35)}${arrow(28, 42, 38, 31)}`), 'Walk', 'Thumb on the left side. Push past the ring to run.'],
  [phone(`${finger(82, 32)}${arrow(76, 32, 56, 32)}${arrow(88, 32, 108, 32)}`), 'Look around', 'Drag on the right side (at a table: anywhere).'],
  [phone(`<path d="M76 40 v-14 h10 v14 M72 40 h18" class="ln"/>${finger(82, 30)}<path d="M22 50 Q45 54 68 42" class="dt"/>`), 'Walk there and use it', 'Tap a chair, the bar, the cigarette machine or the darts line.'],
  [phone(`<circle cx="60" cy="32" r="20" class="ln"/><text x="60" y="17">👋</text><text x="78" y="36">🕺</text><text x="42" y="36">😂</text>${finger(60, 34)}`), 'Emotes', 'Hold 😀, slide to one, let go.'],
  [phone(`<rect x="14" y="26" width="15" height="22" rx="2" class="gd"/><rect x="26" y="24" width="15" height="22" rx="2" class="gd"/>${finger(28, 40)}`), 'Poker: peek', 'Hold your cards. Let go to hide them.'],
  [phone(`${[0, 1, 2, 3, 4, 5, 6].map((i) => TILE(22 + i * 11, 44, i === 3)).join('')}${finger(59, 40)}${arrow(59, 38, 59, 14)}`), 'Okey: discard', 'Swipe a tile up. Drag to sort, or tap a tile, then its place.'],
  [phone(`<circle cx="60" cy="18" r="11" class="ln"/><circle cx="60" cy="18" r="3" class="gd"/>${finger(88, 40)}<path d="M84 34 v18" class="ar"/>${arrow(94, 52, 94, 16)}`), 'Darts', 'Drag to aim. Pull down, then flick up: the speed is the power.'],
  [phone(`<circle cx="60" cy="16" r="5" class="tl"/><path d="M60 24 V60" class="ln"/>${finger(60, 34)}${arrow(70, 30, 70, 56)}<rect x="98" y="12" width="11" height="42" rx="5" class="ln"/><rect x="98" y="12" width="11" height="14" rx="5" class="gd"/>`), 'Pool', 'Drag to aim. Drag back on the slider, or behind the cue ball, to set power, release to shoot. ✕: no shot.'],
  [phone(`<rect x="34" y="40" width="52" height="16" rx="5" class="gd"/><rect x="48" y="10" width="24" height="26" rx="3" class="tl"/>${finger(60, 46)}`), `${NAMES.spy}, Werewolf, ${NAMES.liars}`, `Hold “My folder” or “My card” to look. Let go and nobody sees it. At the ${NAMES.liars} your cards are on the bar when it is your turn.`],
  [phone(`${[0, 1, 2].map((i) => `<circle cx="${34 + i * 26}" cy="46" r="9" class="${i === 1 ? 'gd' : 'tl'}"/>`).join('')}${finger(60, 44)}${arrow(60, 38, 60, 14)}`), 'Blackjack', 'Tap the chips to bet, then Deal. Hit and Stand are buttons at the bottom.'],
  [phone(`<rect x="20" y="10" width="80" height="44" rx="3" class="ln"/><path d="M52 10 v20 M52 30 h48 M20 36 h32" class="ln"/>${finger(76, 42)}`), 'The map', '☰ → Map. Tap a table there and you walk to it by yourself.'],
  [phone(`<rect x="28" y="14" width="64" height="38" rx="5" class="ln"/><circle cx="60" cy="33" r="10" class="gd"/>${finger(44, 40)}${finger(78, 26)}`), 'Photo mode', '☰ → Photo mode. One finger looks, two fingers move and zoom.'],
  [phone(`<rect x="36" y="10" width="48" height="44" class="ln"/>${finger(48, 44)}${arrow(56, 36, 66, 26)}${finger(74, 18)}`), 'At a table', 'Pinch to zoom. Double-tap for the view from above.'],
  [phone(`<rect x="22" y="10" width="26" height="42" rx="3" class="gd"/>${finger(82, 40)}<path d="M82 40 m-11 0 a11 11 0 1 0 22 0 a11 11 0 1 0 -22 0" class="ln"/>`), `${NAMES.tycoon} cards`, 'Tap and hold a space on the board.'],
  [phone(`<rect x="6" y="34" width="108" height="26" rx="5" class="tl"/>${finger(60, 38)}${arrow(60, 40, 60, 58)}`), 'Close a sheet', 'Swipe it down, or tap the room.'],
  [phone(`${finger(60, 8)}${arrow(60, 10, 60, 40)}`), 'Scores & players', 'Swipe down from the top edge, or tap 📊.'],
  [phone(`<circle cx="96" cy="48" r="9" class="gd"/><text x="96" y="52">🍺</text>${finger(98, 44)}`), 'Drinks & cigarettes', 'Tap for a sip or a puff. Hold for more.'],
];
export function touchHelpHtml(open) {
  return `<details class="touch-help" ${open ? 'open' : ''}><summary>👆 Touch controls (phones and tablets)</summary>
    <svg width="0" height="0" style="position:absolute"><defs><marker id="th-a" viewBox="0 0 8 8" refX="5" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 L8 4 L0 8 z" fill="#ffc940"/></marker></defs></svg>
    <div class="th-grid">${ITEMS.map(([svg, title, text]) => `<figure>${svg}<figcaption><b>${title}</b>${text}</figcaption></figure>`).join('')}</div></details>`;
}
