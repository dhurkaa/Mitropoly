/**
 * The cards of Gënjeshtari, drawn by hand on a canvas: burek, kafe, qebapa and the xhoker (a goat
 * that knows more than it says). One drawing each, used on the table, in your hand, in the bar at the
 * bottom of the screen and in the rules.
 */
export const LIAR_CARDS = {
  B: { name: 'Burek', back: '#f6d79a', ink: '#8a4a12' },
  K: { name: 'Kafe', back: '#cfe3dc', ink: '#3d2418' },
  Q: { name: 'Qebapa', back: '#f2c3b0', ink: '#7a2016' },
  X: { name: 'Xhoker', back: '#cdbdf0', ink: '#3c1f78' },
};

/** Draws into a box of 200 × 200 around (0, 0). */
const ART = {
  B(g) { // a slice of a coiled pie, flaky, with steam
    g.fillStyle = '#d98f2b'; g.beginPath(); g.moveTo(0, -78); g.arc(0, 52, 112, -Math.PI * 0.79, -Math.PI * 0.21); g.lineTo(0, 78); g.closePath(); g.fill();
    g.fillStyle = '#f2bd5a'; g.beginPath(); g.moveTo(0, 64); g.lineTo(-76, -22); g.quadraticCurveTo(0, -84, 76, -22); g.closePath(); g.fill();
    g.strokeStyle = '#b96a16'; g.lineWidth = 6; g.lineCap = 'round';
    [0.32, 0.56, 0.8].forEach((k) => { g.beginPath(); g.moveTo(-76 * k, 64 - 86 * k); g.quadraticCurveTo(0, 64 - 148 * k, 76 * k, 64 - 86 * k); g.stroke(); });
    g.fillStyle = '#fff3cf'; [[-30, -18], [14, -30], [34, -8], [-8, 14]].forEach(([x, y]) => { g.beginPath(); g.ellipse(x, y, 7, 3.5, 0.5, 0, 7); g.fill(); });
  },
  K(g) { // a little long-handled pot and its cup
    g.strokeStyle = '#6b3b1c'; g.lineWidth = 11; g.lineCap = 'round'; g.beginPath(); g.moveTo(28, -20); g.lineTo(88, -62); g.stroke();
    g.fillStyle = '#c47a3a'; g.beginPath(); g.moveTo(-50, -34); g.lineTo(30, -34); g.quadraticCurveTo(20, -8, 34, 22); g.quadraticCurveTo(38, 52, -10, 52); g.quadraticCurveTo(-58, 52, -54, 22); g.quadraticCurveTo(-40, -8, -50, -34); g.fill();
    g.fillStyle = '#3a1d0e'; g.beginPath(); g.ellipse(-10, -34, 40, 9, 0, 0, 7); g.fill(); g.fillStyle = '#a8703f'; g.beginPath(); g.ellipse(-16, -34, 22, 4.5, 0, 0, 7); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 5; g.beginPath(); g.moveTo(-40, 0); g.quadraticCurveTo(-46, 22, -36, 38); g.stroke();
    g.fillStyle = '#fbfbf8'; g.beginPath(); g.moveTo(34, 34); g.lineTo(86, 34); g.quadraticCurveTo(82, 72, 60, 72); g.quadraticCurveTo(38, 72, 34, 34); g.fill(); g.fillStyle = '#4a2613'; g.beginPath(); g.ellipse(60, 35, 25, 5.5, 0, 0, 7); g.fill();
    g.strokeStyle = '#c8202b'; g.lineWidth = 4; g.beginPath(); g.moveTo(39, 50); g.quadraticCurveTo(60, 57, 81, 50); g.stroke();
    g.strokeStyle = 'rgba(61,36,24,.45)'; g.lineWidth = 5; [-28, -6].forEach((x) => { g.beginPath(); g.moveTo(x, -50); g.bezierCurveTo(x - 12, -62, x + 12, -70, x, -84); g.stroke(); });
  },
  Q(g) { // five of them on a plate, onions, an ajvar spoonful
    g.fillStyle = '#fbfbf8'; g.beginPath(); g.ellipse(0, 22, 92, 52, 0, 0, 7); g.fill(); g.strokeStyle = '#9db6c8'; g.lineWidth = 5; g.beginPath(); g.ellipse(0, 20, 76, 40, 0, 0, 7); g.stroke();
    [[-40, 10, -0.25], [-14, 4, -0.1], [13, 4, 0.1], [-26, -16, -0.15], [2, -20, 0.02]].forEach(([x, y, a]) => { g.save(); g.translate(x, y); g.rotate(a + 0.08); g.fillStyle = '#5c2914'; g.beginPath(); g.roundRect(-13, -30, 26, 60, 13); g.fill(); g.fillStyle = '#8f4a26'; g.beginPath(); g.roundRect(-9, -26, 12, 50, 6); g.fill(); g.strokeStyle = '#341408'; g.lineWidth = 3.5; [-12, 2, 16].forEach((k) => { g.beginPath(); g.moveTo(-11, k); g.lineTo(11, k - 5); g.stroke(); }); g.restore(); });
    g.strokeStyle = '#fff'; g.lineWidth = 6; [[48, 4], [58, 18]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 13, 0, 7); g.stroke(); g.strokeStyle = '#c58bc0'; g.lineWidth = 3; });
    g.fillStyle = '#d8401f'; g.beginPath(); g.ellipse(34, 44, 24, 12, 0.1, 0, 7); g.fill();
  },
  X(g) { // the goat
    g.strokeStyle = '#6d5a3a'; g.lineWidth = 13; g.lineCap = 'round'; [-1, 1].forEach((s) => { g.beginPath(); g.moveTo(s * 22, -42); g.bezierCurveTo(s * 34, -88, s * 70, -92, s * 74, -56); g.stroke(); });
    g.fillStyle = '#f7f2e8'; [-1, 1].forEach((s) => { g.beginPath(); g.ellipse(s * 62, -14, 28, 11, s * 0.35, 0, 7); g.fill(); });
    g.beginPath(); g.moveTo(-44, -44); g.quadraticCurveTo(0, -66, 44, -44); g.quadraticCurveTo(46, 20, 22, 50); g.quadraticCurveTo(0, 64, -22, 50); g.quadraticCurveTo(-46, 20, -44, -44); g.fill();
    g.beginPath(); g.moveTo(-16, 54); g.lineTo(0, 94); g.lineTo(16, 54); g.fill();
    g.fillStyle = '#f2c531'; [-20, 20].forEach((x) => { g.beginPath(); g.ellipse(x, -12, 11, 9, 0, 0, 7); g.fill(); }); g.fillStyle = '#1b1327'; [-20, 20].forEach((x) => { g.fillRect(x - 8, -14.5, 16, 5); });
    g.fillStyle = '#e79aa0'; g.beginPath(); g.ellipse(0, 30, 15, 9, 0, 0, 7); g.fill();
    g.strokeStyle = '#1b1327'; g.lineWidth = 4.5; g.beginPath(); g.moveTo(-15, 43); g.quadraticCurveTo(6, 54, 20, 38); g.stroke(); // that smile
    g.beginPath(); g.moveTo(10, -32); g.lineTo(32, -38); g.stroke();
  },
};

/** A whole card face, W × H. */
export function drawLiarCard(g, W, H, kind, { plain = false } = {}) {
  const C = LIAR_CARDS[kind];
  const s = W / 200;
  g.save();
  g.fillStyle = '#fdfbf3'; g.beginPath(); g.roundRect(0, 0, W, H, 14 * s); g.fill();
  g.fillStyle = C.back; g.beginPath(); g.roundRect(10 * s, 10 * s, W - 20 * s, H - 20 * s, 12 * s); g.fill();
  // A woven border, like a tablecloth.
  g.strokeStyle = C.ink; g.globalAlpha = 0.55; g.lineWidth = 3 * s; g.setLineDash([9 * s, 6 * s]); g.strokeRect(18 * s, 18 * s, W - 36 * s, H - 36 * s); g.setLineDash([]); g.globalAlpha = 1;
  g.save(); g.translate(W / 2, H * (plain ? 0.5 : 0.45)); g.scale(s * 0.86, s * 0.86); ART[kind](g); g.restore();
  if (!plain) { g.fillStyle = C.ink; g.textAlign = 'center'; g.font = `700 ${31 * s}px Fredoka, "Segoe UI", sans-serif`; g.fillText(C.name.toUpperCase(), W / 2, H - 30 * s); }
  g.restore();
}

const urls = new Map();
/** The same picture for the screens: url('B') → data URL. */
export function liarCardUrl(kind) {
  if (!urls.has(kind)) {
    const c = document.createElement('canvas'); c.width = 150; c.height = 206;
    drawLiarCard(c.getContext('2d'), 150, 206, kind);
    urls.set(kind, c.toDataURL());
  }
  return urls.get(kind);
}
