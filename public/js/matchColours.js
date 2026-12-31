/**
 * "Match my colours": the caricature in the colours of a picture. All of it happens here in the
 * browser, so the picture never leaves the device.
 */
const SIZE = 320;
const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const isSkin = ([r, g, b]) => r > 60 && r > g && g > b * 0.9 && r - b > 18 && r - g < 95;

/** The most common colour in a box of the figure (fractions of its size); `skip(rgb)` leaves pixels out. */
function common({ px, w, x0, y0, fw, fh }, [l, t, r, b], skip = () => false) {
  const bins = new Map();
  for (let y = Math.floor(y0 + t * fh); y < y0 + b * fh; y++) for (let x = Math.floor(x0 + l * fw); x < x0 + r * fw; x++) {
    const i = (y * w + x) * 4;
    if (!px[i + 3]) continue;
    const c = [px[i], px[i + 1], px[i + 2]];
    if (skip(c)) continue;
    const key = c.map((v) => v >> 5).join();
    const bin = bins.get(key) || { n: 0, s: [0, 0, 0] };
    bin.n += 1;
    c.forEach((v, k) => { bin.s[k] += v; });
    bins.set(key, bin);
  }
  const top = [...bins.values()].sort((p, q) => q.n - p.n)[0];
  return top ? hex(top.s.map((v) => v / top.n)) : null;
}

/** Pixels (RGBA) → { skin, hair, top, … } or null when there is no figure in them. */
export function coloursOf(px, w, h) {
  // The figure is whatever differs from a plain border (or is not see-through), or else the middle.
  const border = [];
  for (let x = 0; x < w; x++) border.push(x);
  for (let y = 0; y < h; y++) border.push(y * w, y * w + w - 1);
  const clear = border.filter((i) => px[i * 4 + 3] < 20).length > border.length / 2;
  const med = [0, 1, 2].map((c) => border.map((i) => px[i * 4 + c]).sort((a, b) => a - b)[border.length >> 1]);
  const off = (i) => Math.max(...med.map((m, c) => Math.abs(px[i * 4 + c] - m)));
  const plain = clear || border.filter((i) => off(i) < 26).length > border.length * 0.8;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let i = 0; i < w * h; i++) {
    const x = i % w, y = (i - x) / w;
    const on = clear ? px[i * 4 + 3] > 128 : plain ? off(i) >= 26 : x > w * 0.2 && x < w * 0.8 && y > h * 0.04;
    px[i * 4 + 3] = on ? 255 : 0;
    if (on) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  const fig = { px, w, x0, y0, fw: x1 - x0 + 1, fh: y1 - y0 + 1 };
  if (x1 < 0 || fig.fw * fig.fh < w * h * 0.02) return null;
  // Only a tall figure on a plain background is surely a whole body: otherwise trousers and shoes stay as they are.
  const full = plain && fig.fh > fig.fw * 1.3;
  const at = full
    ? { hair: [0.3, 0, 0.7, 0.06], face: [0.38, 0.05, 0.62, 0.15], top: [0.3, 0.2, 0.7, 0.42], pants: [0.25, 0.55, 0.75, 0.82], shoes: [0.1, 0.93, 0.9, 1] }
    : { hair: [0.3, 0, 0.7, 0.14], face: [0.35, 0.2, 0.65, 0.5], top: [0.2, 0.72, 0.8, 1] };
  const out = {
    skin: common(fig, at.face, (c) => !isSkin(c)) || common(fig, at.face), hair: common(fig, at.hair),
    top: common(fig, at.top, full ? undefined : isSkin), pants: full && common(fig, at.pants), shoes: full && common(fig, at.shoes),
  };
  out.hatColor = out.top;
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v));
}

/** File → colours. Throws an Error whose text is for the player. */
export async function matchColours(file) {
  if (!file) throw new Error('Pick a picture (JPG, PNG or WebP).');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = () => rej(new Error(/\.hei[cf]$/i.test(file.name || '') ? 'This is an iPhone photo (HEIC), which this browser can’t open. Save it as JPG first.' : 'This browser can’t open that picture. Try a JPG or PNG.'));
      img.src = url;
    });
    const k = Math.min(1, SIZE / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, c.width, c.height);
    const found = coloursOf(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
    if (!found) throw new Error('No character found in that picture. A whole body on a plain background works best.');
    return found;
  } finally { URL.revokeObjectURL(url); }
}
