import NAMES from '/shared/names.js';
/**
 * The marks of the game, painted with the canvas: the gold Maka coin and the neon pub sign. Every
 * place that shows them (menu, bar, front door, banknotes, tab icon) uses these, so there is one of each.
 */
export const DISPLAY = '"Fredoka", "Segoe UI", system-ui, sans-serif';

/** A gold coin with a letter or two on it. */
export function drawCoin(g, x, y, r, text = 'M', { glow = 0 } = {}) {
  g.save();
  g.translate(x, y);
  if (glow) { g.shadowColor = '#ffb52e'; g.shadowBlur = glow; }
  const rim = g.createLinearGradient(-r, -r, r, r);
  rim.addColorStop(0, '#fff0a8'); rim.addColorStop(0.45, '#f2b51f'); rim.addColorStop(1, '#a86a08');
  g.fillStyle = rim;
  g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
  g.shadowBlur = 0;
  if (r > 9) {
    // Milled edge, then the sunk face.
    g.strokeStyle = 'rgba(120,70,0,.55)'; g.lineWidth = Math.max(1, r * 0.05);
    for (let k = 0; k < 28; k++) { const a = (k / 28) * Math.PI * 2; g.beginPath(); g.moveTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); g.stroke(); }
    const face = g.createLinearGradient(-r, -r, r, r);
    face.addColorStop(0, '#d99612'); face.addColorStop(1, '#ffdc6b');
    g.fillStyle = face;
    g.beginPath(); g.arc(0, 0, r * 0.8, 0, Math.PI * 2); g.fill();
  }
  if (text) {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `700 ${r * (text.length > 1 ? 0.86 : 1.2)}px ${DISPLAY}`;
    g.fillStyle = 'rgba(255,245,190,.85)'; g.fillText(text, r * 0.03, r * 0.1);
    g.fillStyle = '#7a4702'; g.fillText(text, 0, r * 0.06);
  }
  g.restore();
}

/** One glass tube of the sign: a wide glow, then the hot core. */
function tube(g, text, x, y, color, core, blur) {
  g.fillStyle = color; g.shadowColor = color;
  for (const b of [blur, blur * 0.45]) { g.shadowBlur = b; g.fillText(text, x, y); }
  g.shadowBlur = 0;
  g.fillStyle = core; g.fillText(text, x, y);
}

/**
 * The sign: the game's name in two colours and the town under it in small letters, with a coin as
 * the dot of its first "i". Drawn on nothing, so it can hang on any wall. Made for 1024 × 400.
 */
export function paintLogo(g, W, H) {
  g.save();
  g.clearRect(0, 0, W, H);
  g.scale(W / 1024, W / 1024);
  const h = H / (W / 1024);
  const cut = NAMES.game.search(/[A-Z](?=[^A-Z]*$)/) || NAMES.game.length; // "MakPub" → "Mak" + "Pub"
  const a = NAMES.game.slice(0, cut), b = NAMES.game.slice(cut);
  g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  let size = 250;
  do { g.font = `700 ${size}px ${DISPLAY}`; size -= 6; } while (g.measureText(NAMES.game).width > 850);
  const wa = g.measureText(a).width, wb = g.measureText(b).width;
  const x0 = 512 - (wa + wb) / 2, y = h * 0.6;
  tube(g, a, x0, y, '#ff8a2b', '#fff1d6', 46);
  tube(g, b, x0 + wa, y, '#ff2f83', '#ffe3ef', 46);
  // The town: its first i has no dot of its own, the coin is the dot.
  const i = NAMES.city.indexOf('i');
  const town = i < 0 ? NAMES.city : `${NAMES.city.slice(0, i)}ı${NAMES.city.slice(i + 1)}`;
  g.font = `600 84px ${DISPLAY}`;
  g.letterSpacing = '7px';
  const wt = g.measureText(town).width, tx = 512 - wt / 2, ty = h * 0.89;
  tube(g, town, tx, ty, '#2fc4d6', '#e6fdff', 26);
  if (i >= 0) {
    const cx = tx + g.measureText(town.slice(0, i)).width + g.measureText('ı').width / 2;
    drawCoin(g, cx - 3, ty - 66, 15, '', { glow: 18 });
  }
  g.restore();
}

/** How brightly the sign burns `s` seconds after it was switched on: a few false starts, then steady. */
export function signOn(s) {
  if (s < 0.35) return 0.06;
  if (s > 2.1) return 1;
  return [[0.45, 1], [0.7, 0.08], [0.8, 0.9], [0.86, 0.15], [1.25, 0.08], [1.36, 1], [1.44, 0.3], [1.6, 0.95], [1.68, 0.2]].reduce((v, [t, b]) => (s >= t - 0.1 ? b : v), 0.06);
}

/** The sign as a picture for the page (menu, loading screen), made once the fonts are there. */
let url = null;
export function logoUrl() {
  if (!url) {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 400;
    paintLogo(c.getContext('2d'), c.width, c.height);
    url = c.toDataURL('image/png');
  }
  return url;
}

/** Canvas text is painted once, so wait for our fonts (not for ever: a slow line gets the fallback). */
export const fontsReady = () => Promise.race([
  Promise.all(['700 40px Fredoka', '600 40px Fredoka', '500 40px Fredoka', '400 20px Inter', '600 20px Inter', '700 20px Inter', '400 20px "Gochi Hand"'].map((f) => document.fonts.load(f, 'Aaë'))).catch(() => {}),
  new Promise((ok) => setTimeout(ok, 2500)),
]);
