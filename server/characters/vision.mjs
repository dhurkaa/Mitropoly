/**
 * Looks at an uploaded picture on this server, before anything is sent to another company:
 *
 *   inspect(image)  – refuse children, explicit or violent pictures; cut the character out of its
 *                     background; say whether the whole body is in the picture
 *   colours(image)  – "Match my colours": colours and features for the caricature
 *
 * Three small open models do the looking, on the processor (about a second per picture). They are
 * downloaded once, checked against the fingerprints below, and kept in MODEL_DIR (data/models).
 * If they can't be loaded, nothing gets through: a picture nobody checked is never sent on.
 *
 * Runs in a worker thread (worker.mjs), so the game never waits for it.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as ort from 'onnxruntime-web';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIR = process.env.MODEL_DIR || path.join(HERE, '..', '..', 'data', 'models');
const HF = 'https://huggingface.co';
/** name → where it comes from (a fixed version) and its SHA-256. */
const MODELS = {
  // CLIP ViT-B/32, image half (MIT): what is in the picture.
  clip: { url: `${HF}/Xenova/clip-vit-base-patch32/resolve/6b7c523703ae26e39be4b03774966f8571c7f523/onnx/vision_model_uint8.onnx`, sha: 'b95448754a6ae56964ec80c570c80bb9863787ee85f51b664abed8c0e5f22a7a' },
  // Marqo NSFW detector (Apache-2.0): explicit pictures.
  nsfw: { url: `${HF}/KanariKanaru/nsfw-image-detection-384-onnx/resolve/8edc47eedf74b30fd379673bc202fe3b754b1538/model.onnx`, sha: 'e9350e576608afe4b57a089ffeb0ebafa1389cdcea4882dd61df28c45f1c24d2' },
  // U²-Netp (Apache-2.0): the outline of the main subject.
  cut: { url: `${HF}/BritishWerewolf/U-2-Netp/resolve/7112208dbac3a3642496c8d54e2f0f9bb3dc1dc8/onnx/model.onnx`, sha: '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8' },
};

/**
 * Where the line is drawn (0–1). `child` was set on 200 faces with known ages (FairFace): 0.6 stops
 * every child under 10 and about 5 in 6 teenagers, and about 1 in 6 adults in their twenties too.
 */
export const LIMITS = { child: 0.6, nsfw: 0.6, nude: 0.8, violent: 0.75, other: 0.85 };

ort.env.logLevel = 'error';
ort.env.wasm.numThreads = Math.max(1, Math.min(4, Math.floor(cpus().length / 2)));

async function modelFile(name) {
  const { url, sha } = MODELS[name];
  const file = path.join(DIR, `${name}-${sha.slice(0, 8)}.onnx`);
  try { return await readFile(file); } catch { /* not here yet */ }
  const res = await fetch(url, { signal: AbortSignal.timeout(180000) });
  if (!res.ok) throw new Error(`model ${name}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const got = createHash('sha256').update(buf).digest('hex');
  if (got !== sha) throw new Error(`model ${name}: the download doesn't match its fingerprint`);
  await mkdir(DIR, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, buf);
  await rename(tmp, file);
  return buf;
}

const sessions = new Map();
function session(name) {
  if (!sessions.has(name)) {
    const p = modelFile(name).then((buf) => ort.InferenceSession.create(buf));
    sessions.set(name, p);
    p.catch(() => sessions.delete(name)); // try the download again next time
  }
  return sessions.get(name);
}

/** The picture as the numbers a model wants: 3 planes, normalised. */
async function planes(img, size, mean, std, resize) {
  const { data } = await sharp(img).flatten({ background: '#ffffff' }).toColourspace('srgb').resize(size, size, { background: '#ffffff', ...resize })
    .removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const n = size * size;
  const x = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = (data[i * 3 + c] / 255 - mean[c]) / std[c];
  return new ort.Tensor('float32', x, [1, 3, size, size]);
}

// ---------------- what is in it (CLIP) ----------------
let prompts = null;
async function answers() {
  if (prompts) return prompts;
  const raw = JSON.parse(await readFile(path.join(HERE, 'prompts.json'), 'utf8'));
  prompts = Object.fromEntries(Object.entries(raw).map(([g, a]) => [g, Object.entries(a).flatMap(([k, list]) => list.map(({ v }) => {
    const b = Buffer.from(v, 'base64');
    return [k, Float32Array.from(new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), (x) => x / 32767)];
  }))]));
  return prompts;
}

async function embed(img) {
  const s = await session('clip');
  const r = await s.run({ pixel_values: await planes(img, 224, [0.48145466, 0.4578275, 0.40821073], [0.26862954, 0.26130258, 0.27577711], { fit: 'contain' }) });
  const v = r.image_embeds.data;
  const n = Math.hypot(...v);
  return Float32Array.from(v, (x) => x / n);
}

/** { answer: 0..1 } for one group of questions; the answers add up to 1. */
async function ask(e, group) {
  const list = (await answers())[group];
  const out = {};
  let total = 0;
  list.forEach(([k, v]) => {
    let d = 0;
    for (let i = 0; i < v.length; i++) d += v[i] * e[i];
    const w = Math.exp(100 * d);
    out[k] = (out[k] || 0) + w;
    total += w;
  });
  Object.keys(out).forEach((k) => { out[k] /= total; });
  return out;
}
const best = (o) => Object.entries(o).sort((a, b) => b[1] - a[1])[0];

async function explicit(img) {
  const s = await session('nsfw');
  const r = await s.run({ [s.inputNames[0]]: await planes(img, 384, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5], { fit: 'fill' }) });
  const [bad, ok] = r[s.outputNames[0]].data;
  return 1 / (1 + Math.exp(ok - bad));
}

// ---------------- cutting out ----------------
/**
 * Alpha (0–255) for every pixel. The model draws a soft outline at 320 px; on a plain background
 * the colour of the border sharpens it (everything connected to the border in that colour goes).
 */
async function outline(rgb, w, h) {
  const k = 320 / Math.max(w, h);
  const iw = Math.max(1, Math.round(w * k)), ih = Math.max(1, Math.round(h * k));
  const small = await sharp(rgb, { raw: { width: w, height: h, channels: 3 } }).resize(iw, ih, { fit: 'fill' }).raw().toBuffer();
  const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  const x = new Float32Array(3 * 320 * 320);
  for (let y = 0; y < ih; y++) for (let q = 0; q < iw; q++) for (let c = 0; c < 3; c++) x[c * 102400 + y * 320 + q] = (small[(y * iw + q) * 3 + c] / 255 - mean[c]) / std[c];
  const s = await session('cut');
  const r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, 320, 320]) });
  const m = r[s.outputNames[0]].data;
  let lo = Infinity, hi = -Infinity;
  for (let y = 0; y < ih; y++) for (let q = 0; q < iw; q++) { const v = m[y * 320 + q]; if (v < lo) lo = v; if (v > hi) hi = v; }
  const mask = Buffer.alloc(iw * ih);
  for (let y = 0; y < ih; y++) for (let q = 0; q < iw; q++) mask[y * iw + q] = Math.round(255 * Math.min(1, Math.max(0, ((m[y * 320 + q] - lo) / (hi - lo || 1) - 0.25) / 0.5)));
  const alpha = await sharp(mask, { raw: { width: iw, height: ih, channels: 1 } }).resize(w, h, { fit: 'fill', kernel: 'cubic' }).toColourspace('b-w').raw().toBuffer();

  // Is the border one plain colour? (Only pixels the model calls background count.)
  const border = [];
  for (let q = 0; q < w; q += 3) border.push(q, (h - 1) * w + q);
  for (let y = 0; y < h; y += 3) border.push(y * w, y * w + w - 1);
  const out = border.filter((i) => alpha[i] < 60);
  if (out.length < border.length * 0.6) return { alpha, plain: false };
  const med = [0, 1, 2].map((c) => { const v = out.map((i) => rgb[i * 3 + c]).sort((a, b) => a - b); return v[v.length >> 1]; });
  const off = (i) => Math.max(Math.abs(rgb[i * 3] - med[0]), Math.abs(rgb[i * 3 + 1] - med[1]), Math.abs(rgb[i * 3 + 2] - med[2]));
  if (out.filter((i) => off(i) < 22).length < out.length * 0.9) return { alpha, plain: false };
  // Flood in from the border over the background colour; stop where the model is sure of the character.
  const bg = new Uint8Array(w * h);
  const stack = out.filter((i) => off(i) < 22);
  stack.forEach((i) => { bg[i] = 1; });
  while (stack.length) {
    const i = stack.pop();
    const q = i % w;
    for (const n of [q > 0 ? i - 1 : -1, q < w - 1 ? i + 1 : -1, i - w, i + w]) {
      if (n < 0 || n >= w * h || bg[n] || off(n) >= 26 || alpha[n] > 235) continue;
      bg[n] = 1;
      stack.push(n);
    }
  }
  // Everything the flood didn't reach is the character, as long as it is near what the model saw.
  const near = await sharp(alpha, { raw: { width: w, height: h, channels: 1 } }).blur(Math.max(2, w / 60)).toColourspace('b-w').raw().toBuffer();
  const sharpA = Buffer.alloc(w * h);
  for (let i = 0; i < w * h; i++) sharpA[i] = bg[i] ? 0 : near[i] > 12 ? 255 : 0;
  return { alpha: await sharp(sharpA, { raw: { width: w, height: h, channels: 1 } }).blur(0.8).toColourspace('b-w').raw().toBuffer(), plain: true };
}

/** The character on a transparent background, cropped with a small margin. */
export async function cutOut(img) {
  const base = sharp(img, { limitInputPixels: 40e6 }).rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true });
  const { data: rgba, info } = await base.ensureAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  const w = info.width, h = info.height;
  const rgb = Buffer.alloc(w * h * 3);
  let clear = 0;
  for (let i = 0; i < w * h; i++) {
    const a = rgba[i * 4 + 3];
    if (a < 20) clear++;
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = a < 20 ? 255 : rgba[i * 4 + c];
  }
  // Already cut out (a PNG with a transparent background)? Then keep that outline.
  let alpha;
  if (clear > w * h * 0.08) { alpha = Buffer.alloc(w * h); for (let i = 0; i < w * h; i++) alpha[i] = rgba[i * 4 + 3]; } else ({ alpha } = await outline(rgb, w, h));

  let x0 = w, y0 = h, x1 = -1, y1 = -1, area = 0, bottom = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (alpha[y * w + x] > 128) { area++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (y >= h - 3) bottom++; }
  if (area < w * h * 0.02) return null;
  const pad = Math.round(Math.max(w, h) * 0.02);
  const left = Math.max(0, x0 - pad), top = Math.max(0, y0 - pad);
  const width = Math.min(w, x1 + pad + 1) - left, height = Math.min(h, y1 + pad + 1) - top;
  const out = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) { rgb.copy(out, i * 4, i * 3, i * 3 + 3); out[i * 4 + 3] = alpha[i]; }
  const png = await sharp(out, { raw: { width: w, height: h, channels: 4 } }).extract({ left, top, width, height }).png().toBuffer();
  // Runs off the bottom of the picture over a wide stretch: the legs aren't in it.
  return { png, width, height, cropped: bottom / 3 > (x1 - x0 + 1) * 0.3 };
}

const headOf = async (cut) => {
  // The top of the cut-out, about as wide as it is tall: the face, for the age check.
  const s = Math.round(Math.min(cut.width, cut.height * 0.3));
  const { data, info } = await sharp(cut.png).extract({ left: 0, top: 0, width: cut.width, height: Math.max(8, Math.min(cut.height, s)) }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let sx = 0, n = 0;
  for (let i = 0; i < info.width * info.height; i++) if (data[i * 4 + 3] > 128) { sx += i % info.width; n++; }
  const cx = n ? sx / n : cut.width / 2;
  const side = Math.min(info.width, Math.round(info.height * 1.15));
  return sharp(cut.png).extract({ left: Math.max(0, Math.min(info.width - side, Math.round(cx - side / 2))), top: 0, width: side, height: info.height }).png().toBuffer();
};

/**
 * Check one picture. Returns { refuse, scores } when it can't be used ('child' | 'explicit' |
 * 'violent' | 'empty'), otherwise { png, width, height, fullBody, humanoid, scores }.
 */
export async function inspect(img) {
  const flat = await sharp(img, { limitInputPixels: 40e6 }).rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).png().toBuffer();
  const e = await embed(flat);
  const [violence, nude, kind, age, nsfw] = [await ask(e, 'violence'), await ask(e, 'nude'), await ask(e, 'kind'), await ask(e, 'age'), await explicit(flat)];
  const share = (a) => a.child / (a.child + a.adult + a.none * 0.5);
  const scores = { nsfw, nude: nude.nude, violent: violence.violent, child: share(age), other: kind.other };
  const refuse = (why) => ({ refuse: why, scores });
  if (scores.violent > LIMITS.violent) return refuse('violent');
  if (scores.nsfw > LIMITS.nsfw || scores.nude > LIMITS.nude) return refuse('explicit');
  const cut = await cutOut(img);
  if (cut) {
    const face = await ask(await embed(await headOf(cut)), 'age');
    scores.child = Math.max(scores.child, share(face));
  }
  if (scores.child > LIMITS.child) return refuse('child');
  if (!cut) return refuse('empty');
  const frame = await ask(await embed(cut.png), 'frame');
  scores.full = frame.full;
  return { ...cut, fullBody: !cut.cropped && cut.height > cut.width * 1.05 && frame.full > 0.3, humanoid: scores.other < LIMITS.other, scores };
}

// ---------------- match my colours ----------------
const hex = (c) => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;

/** The most common colour in a box of the cut-out (fractions of its size); `skip(rgb)` leaves pixels out. */
function common(px, w, h, [x0, y0, x1, y1], skip = () => false) {
  const bins = new Map();
  for (let y = Math.floor(y0 * h); y < y1 * h; y += 2) for (let x = Math.floor(x0 * w); x < x1 * w; x += 2) {
    const i = (y * w + x) * 4;
    if (px[i + 3] < 200) continue;
    const c = [px[i], px[i + 1], px[i + 2]];
    if (skip(c)) continue;
    const key = c.map((v) => v >> 5).join();
    const b = bins.get(key) || { n: 0, s: [0, 0, 0] };
    b.n += 1;
    c.forEach((v, k) => { b.s[k] += v; });
    bins.set(key, b);
  }
  const top = [...bins.values()].sort((a, b) => b.n - a.n)[0];
  return top ? top.s.map((v) => v / top.n) : null;
}
const isSkin = ([r, g, b]) => r > 60 && r > g && g > b * 0.9 && r - b > 18 && r - g < 95;

/** The outline without a model, for small servers: whatever differs from a plain border, or else the middle. */
async function roughCut(img) {
  const { data: px, info: { width: w, height: h } } = await sharp(img, { limitInputPixels: 40e6 }).rotate().resize(320, 320, { fit: 'inside', withoutEnlargement: true }).ensureAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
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
  if ((x1 - x0) * (y1 - y0) < w * h * 0.02) return null;
  const png = await sharp(px, { raw: { width: w, height: h, channels: 4 } }).extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }).png().toBuffer();
  return { png, cropped: !plain };
}

/** Colours and features for the caricature, read from the picture (`light`: only the colours, without the models). */
export async function colours(img, light = false) {
  const cut = await (light ? roughCut(img) : cutOut(img));
  if (!cut) return null;
  const { data: px, info: { width: w, height: h } } = await sharp(cut.png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const full = !cut.cropped && h > w * 1.3;
  const band = full
    ? { hair: [0.3, 0, 0.7, 0.06], face: [0.38, 0.05, 0.62, 0.15], top: [0.3, 0.2, 0.7, 0.42], pants: [0.25, 0.55, 0.75, 0.82], shoes: [0.1, 0.93, 0.9, 1] }
    : { hair: [0.3, 0, 0.7, 0.14], face: [0.35, 0.2, 0.65, 0.5], top: [0.2, 0.72, 0.8, 1] };
  const out = {};
  const put = (k, c) => { if (c) out[k] = hex(c); };
  put('skin', common(px, w, h, band.face, (c) => !isSkin(c)) || common(px, w, h, band.face));
  put('hair', common(px, w, h, band.hair));
  put('top', common(px, w, h, band.top, full ? undefined : isSkin));
  if (full) { put('pants', common(px, w, h, band.pants)); put('shoes', common(px, w, h, band.shoes)); }
  if (light) return { ...out, hatColor: out.top };
  const e = await embed(cut.png);
  for (const key of ['hat', 'beard', 'mustache', 'glasses', 'build']) {
    const [k, v] = best(await ask(e, key));
    out[key] = v > 0.55 ? k : key === 'build' ? 'normal' : 'none';
  }
  out.hatColor = out.hat !== 'none' && out.hair ? out.hair : out.top;
  return out;
}

/** Load the models ahead of the first picture. */
export const ready = () => Promise.all(['clip', 'nsfw', 'cut'].map(session));
