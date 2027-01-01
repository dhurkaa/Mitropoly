import * as THREE from 'three';

/**
 * What the club's windows look out on: Mitrovica at the time it really is there, with the weather it
 * really has (server/weather.js). One wide picture shared by every window; each window shows its own
 * part of it. The view is painted once a minute; rain, snow and fireworks are drawn over it a few
 * times a second, and only while a room with windows is in sight.
 */
const ZONE = 'Europe/Belgrade';
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' });
/** { month, day, hour, minute, second, h }: what the clocks in Kosovo say. h: hours with the minutes in them. */
export function kosovoTime(t = Date.now()) {
  const o = {};
  clock.formatToParts(new Date(t)).forEach((p) => { if (p.type !== 'literal') o[p.type] = Number(p.value); });
  o.h = o.hour + o.minute / 60 + o.second / 3600;
  return o;
}
/** How high the sun stands over Mitrovica (degrees), roughly. */
export function sunHeight({ month, day, h }) {
  const n = (month - 1) * 30.4 + day;
  const summer = (month > 3 || (month === 3 && day >= 28)) && (month < 10 || (month === 10 && day < 28));
  const tilt = -23.44 * Math.cos((2 * Math.PI * (n + 10)) / 365) * (Math.PI / 180);
  const lat = 42.89 * (Math.PI / 180);
  const noon = 11.65 + (summer ? 1 : 0); // it is a little east of its time zone
  return Math.asin(Math.sin(lat) * Math.sin(tilt) + Math.cos(lat) * Math.cos(tilt) * Math.cos(((h - noon) / 12) * Math.PI)) * (180 / Math.PI);
}
/** Seconds to the new year (negative: since), or null when it isn't near. */
export function newYearIn(t = Date.now()) {
  const k = kosovoTime(t);
  if (k.month === 12 && k.day === 31 && k.hour === 23) return 3600 - k.minute * 60 - k.second;
  if (k.month === 1 && k.day === 1 && k.hour === 0) return -(k.minute * 60 + k.second);
  return null;
}

// [top, middle, horizon] by the height of the sun.
const SKIES = [
  [-14, ['#050817', '#11142f', '#2a2350']],
  [-6, ['#0d1538', '#3a2f63', '#a3566a']],
  [0, ['#28407c', '#a8688a', '#ff9d5c']],
  [8, ['#3f74b8', '#8fb6dc', '#f4d9b0']],
  [20, ['#3c7cc9', '#7fb2e3', '#cfe4f3']],
];
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const css = (c, a = 1) => `rgba(${c.map(Math.round).join(',')},${a})`;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
function skyAt(h) {
  const i = clamp(SKIES.findIndex(([at]) => at > h), 1, SKIES.length - 1);
  const top = h >= SKIES[SKIES.length - 1][0] ? 1 : clamp((h - SKIES[i - 1][0]) / (SKIES[i][0] - SKIES[i - 1][0]), 0, 1);
  const [a, b] = h >= SKIES[SKIES.length - 1][0] ? [SKIES[SKIES.length - 1][1], SKIES[SKIES.length - 1][1]] : [SKIES[i - 1][1], SKIES[i][1]];
  return [0, 1, 2].map((k) => mix(rgb(a[k]), rgb(b[k]), top));
}
/** The same town every time. */
function dice(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }

const W = 1024, H = 384;
export class Sky {
  constructor() {
    const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    this.base = mk(W, H); this.canvas = mk(W, H);
    this.g = this.canvas.getContext('2d');
    this.map = new THREE.CanvasTexture(this.canvas); this.map.colorSpace = THREE.SRGBColorSpace; this.map.anisotropy = 4;
    this.material = new THREE.MeshBasicMaterial({ map: this.map });
    this.kind = 'clear';
    this.windows = 0;
    this.drops = Array.from({ length: 170 }, () => [Math.random(), Math.random(), 0.5 + Math.random() * 0.5]);
    this.bursts = [];
    this.paint();
  }

  /** The glass of one window: its own part of the view. */
  glass(w, h) {
    const geo = new THREE.PlaneGeometry(w, h);
    const wide = ((w / h) * H) / W;
    const from = ((this.windows++ * 0.37) % 1) * (1 - wide);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, from + uv.getX(i) * wide);
    return new THREE.Mesh(geo, this.material);
  }

  setWeather(kind) { this.kind = kind; this.paint(); }
  /** For the tests and screenshots: { month, day, h }, or null for the real time. */
  pretend(time, kind) { this.time = time; if (kind) this.kind = kind; this.paint(); }

  paint() {
    const T = this.time || kosovoTime();
    const g = this.base.getContext('2d');
    const r = dice(4242);
    const sun = sunHeight(T);
    const dull = { cloudy: 0.5, fog: 0.75, rain: 0.8, storm: 0.95, snow: 0.7 }[this.kind] || 0;
    const light = clamp((sun + 8) / 20, 0, 1); // 0 night … 1 day
    const grey = mix([24, 26, 38], [150, 160, 172], light);
    const [top, mid, low] = skyAt(sun).map((c) => mix(c, grey, dull));
    const sky = g.createLinearGradient(0, 0, 0, H * 0.8);
    sky.addColorStop(0, css(top)); sky.addColorStop(0.55, css(mid)); sky.addColorStop(1, css(low));
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    const stars = clamp((-sun - 5) / 7, 0, 1) * (1 - dull);
    for (let i = 0; i < 190; i++) { const a = r(), x = r() * W, y = r() * H * 0.5; if (stars > 0) { g.fillStyle = `rgba(255,255,255,${a * stars})`; g.fillRect(x, y, a > 0.9 ? 3 : 2, a > 0.9 ? 3 : 2); } }
    if (sun > -3 && dull < 0.7) { // from the left in the morning to the right in the evening
      const x = W * clamp((T.h - 5) / 15, 0.05, 0.95), y = H * clamp(0.68 - sun / 85, 0.1, 0.72);
      const halo = g.createRadialGradient(x, y, 4, x, y, 120); halo.addColorStop(0, `rgba(255,240,200,${0.9 - dull})`); halo.addColorStop(0.16, `rgba(255,225,160,${0.45 * (1 - dull)})`); halo.addColorStop(1, 'rgba(255,210,140,0)');
      g.fillStyle = halo; g.fillRect(x - 120, y - 120, 240, 240);
    } else if (sun < -4 && dull < 0.7) {
      g.fillStyle = `rgba(245,243,206,${1 - dull})`; g.beginPath(); g.arc(W * 0.78, 74, 24, 0, 7); g.fill();
      g.fillStyle = css(mix(top, mid, 0.3)); g.beginPath(); g.arc(W * 0.78 + 9, 68, 20, 0, 7); g.fill();
    }
    // Clouds.
    const clouds = { clear: 3, cloudy: 16, rain: 26, storm: 30, snow: 22, fog: 10 }[this.kind];
    for (let i = 0; i < clouds; i++) {
      const x = r() * W, y = H * (0.05 + r() * 0.38), s = 40 + r() * 70;
      const c = mix(mix([40, 42, 60], [245, 246, 250], light), grey, dull * 0.8);
      for (let k = 0; k < 6; k++) { const px = x + (k - 2.5) * s * 0.42, py = y + Math.sin(k * 2.1) * s * 0.08, R = s * (0.3 + r() * 0.25); const b = g.createRadialGradient(px, py, 0, px, py, R); b.addColorStop(0, css(c, 0.34)); b.addColorStop(1, css(c, 0)); g.fillStyle = b; g.fillRect(px - R, py - R, R * 2, R * 2); }
    }
    // Two rows of hills, the nearer one with the old fort on it.
    const land = mix([13, 14, 24], [74, 98, 84], light);
    [[0.62, 46, mix(land, low, 0.55), 1.3], [0.7, 38, mix(land, low, 0.25), 2.4]].forEach(([y, a, c, f], row) => {
      const at = (x) => H * y - a * (0.5 + 0.5 * Math.sin(x * 0.0031 * f + row * 2.2)) - a * 0.35 * Math.sin(x * 0.0102 * f + 1);
      g.fillStyle = css(c); g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += 8) g.lineTo(x, at(x)); g.lineTo(W, H); g.fill();
      if (!row) return;
      const fx = 300, fy = at(fx); g.beginPath(); g.moveTo(fx - 46, fy + 12); [[-46, -14], [-34, -14], [-34, -30], [-20, -30], [-20, -12], [8, -12], [8, -24], [22, -24], [22, -8], [44, -8], [44, 14]].forEach(([dx, dy]) => g.lineTo(fx + dx, fy + dy)); g.fill();
    });
    // The town. Its lights come on in the evening.
    const lit = clamp((4 - sun) / 9, 0, 1);
    for (let b = 0; b < 46; b++) {
      const bw = 26 + r() * 44, bh = 36 + r() * 120, x = r() * (W + 40) - 40, shade = r();
      g.fillStyle = css(mix(mix([11, 12, 22], [22, 22, 38], shade), mix([126, 112, 100], [196, 178, 156], shade), light * (1 - dull * 0.35))); g.fillRect(x, H - bh, bw, bh);
      g.fillStyle = css(mix([8, 8, 15], [128, 62, 44], light)); g.fillRect(x - 2, H - bh - 5, bw + 4, 6);
      for (let wy = H - bh + 10; wy < H - 6; wy += 15) for (let wx = x + 6; wx < x + bw - 8; wx += 12) {
        const on = r(), cold = r() > 0.85;
        g.fillStyle = on < 0.45 * lit ? (cold ? '#9fd8ff' : '#ffd36b') : css(mix([9, 9, 17], [62, 78, 96], light)); g.fillRect(wx, wy, 5, 7);
      }
      if (this.kind === 'snow') { g.fillStyle = css(mix([120, 126, 150], [246, 249, 255], light)); g.fillRect(x - 3, H - bh - 8, bw + 6, 5); }
    }
    if (this.kind === 'fog') { const f = g.createLinearGradient(0, H * 0.2, 0, H); f.addColorStop(0, css(grey, 0.25)); f.addColorStop(1, css(grey, 0.9)); g.fillStyle = f; g.fillRect(0, 0, W, H); }
    this.light = light;
    this.paintedAt = Date.now();
    this.draw(0);
  }

  get moving() { return ['rain', 'storm', 'snow'].includes(this.kind) || this.party; }

  draw(t) {
    const g = this.g;
    g.drawImage(this.base, 0, 0);
    if (this.kind === 'snow') this.drops.forEach(([x, y, s], i) => { g.fillStyle = `rgba(255,255,255,${0.5 + s * 0.5})`; g.beginPath(); g.arc(((x + Math.sin(t * 0.6 + i) * 0.012 + 1) % 1) * W, ((y + t * 0.07 * s) % 1) * H, 1.2 + s * 1.9, 0, 7); g.fill(); });
    else if (this.kind === 'rain' || this.kind === 'storm') {
      g.lineWidth = 1.5;
      this.drops.forEach(([x, y, s]) => { const px = x * W, py = ((y + t * 1.5 * s) % 1) * H; g.strokeStyle = `rgba(205,220,255,${0.16 + s * 0.24})`; g.beginPath(); g.moveTo(px, py); g.lineTo(px - 5, py + 20 + s * 22); g.stroke(); });
      if (this.kind === 'storm' && Math.sin(t * 0.9) * Math.sin(t * 2.3) > 0.9) { g.fillStyle = 'rgba(225,232,255,.45)'; g.fillRect(0, 0, W, H); }
    }
    if (this.party) this.fireworks(g, t);
    this.map.needsUpdate = true;
  }

  fireworks(g, t) {
    if (Math.random() < 0.5 && this.bursts.length < 7) this.bursts.push({ x: Math.random() * W, y: H * (0.1 + Math.random() * 0.4), t, hue: Math.random() * 360, n: 22 + Math.random() * 14 });
    this.bursts = this.bursts.filter((b) => t - b.t < 1.8);
    this.bursts.forEach((b) => {
      const k = (t - b.t) / 1.8, R = 78 * (1 - (1 - k) ** 3);
      g.fillStyle = `hsla(${b.hue},95%,${72 - k * 20}%,${1 - k})`;
      for (let i = 0; i < b.n; i++) { const a = (i / b.n) * Math.PI * 2, R2 = R * (0.75 + 0.25 * Math.sin(i * 7)); g.fillRect(b.x + Math.cos(a) * R2 - 2, b.y + Math.sin(a) * R2 + k * k * 34 - 2, 4, 4); }
    });
  }

  /** seen: a room with windows is in sight. still: phones, or "less movement". */
  update(now, seen, still) {
    const ny = this.time ? null : newYearIn();
    this.party = this.force || (ny !== null && ny <= 0 && ny > -900);
    if (!seen) return;
    if (!this.time && Date.now() - this.paintedAt > 60000) this.paint();
    if (!this.moving || now < (this.next || 0)) return;
    this.next = now + (still ? 1000 : 125);
    this.draw(now / 1000);
  }
}
let only = null;
/** One sky for the whole club. */
export const sky = () => only || (only = new Sky());
