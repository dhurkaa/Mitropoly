/*
 * Makes server/characters/prompts.json: the text side of the local picture check, worked out once
 * so the server only needs CLIP's image half (89 MB instead of 340).
 *
 *   node scripts/characterPrompts.mjs <folder with clip_text.onnx and tokenizer.json>
 *
 * Both files come from huggingface.co/Xenova/clip-vit-base-patch32 (onnx/text_model.onnx, tokenizer.json).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import * as ort from 'onnxruntime-web';

const dir = process.argv[2];
if (!dir) { console.log('usage: node scripts/characterPrompts.mjs <model folder>'); process.exit(1); }

/** group → answer → descriptions. The answer whose descriptions fit best wins. */
const GROUPS = {
  age: {
    child: ['a photo of a child', 'a photo of a little girl', 'a photo of a little boy', 'a photo of a baby', 'a photo of a toddler', 'a school photo of a kid', 'the face of a child', 'a kid under 12 years old', 'a young teenager'],
    adult: ['a photo of an adult man', 'a photo of an adult woman', 'a portrait of an old man', 'a photo of a man with a beard', 'a photo of a middle aged woman', 'the face of an adult', 'a 30 year old man', 'a 25 year old woman', 'an elderly person', 'a photo of a soldier'],
    none: ['a cartoon character', 'a robot', 'a knight in armor', 'a toy figurine', 'a video game character', 'a superhero costume', 'an animal', 'an object', 'an astronaut in a space suit'],
  },
  violence: {
    violent: ['a dead body', 'a bloody wound', 'gore and blood', 'a severed head', 'a corpse on a battlefield', 'a person being killed', 'an execution', 'a mutilated body'],
    ok: ['a portrait of a person', 'a person standing', 'a knight in armor holding a sword', 'a soldier standing', 'a cartoon character', 'a superhero', 'an animal', 'an object', 'a landscape', 'a red costume', 'a sports player', 'a figurine'],
  },
  nude: {
    nude: ['a nude person', 'a naked woman', 'a naked man', 'pornography', 'explicit sexual content', 'exposed breasts', 'a nude painting'],
    ok: ['a fully clothed person', 'a person wearing a suit', 'a woman wearing a dress', 'a person in a costume', 'a cartoon character', 'a knight in armor', 'a robot', 'an animal', 'an object', 'a portrait of a face', 'a sports player in uniform'],
  },
  kind: {
    body: ['a photo of a person', 'a person standing', 'a humanoid robot', 'a cartoon person', 'a knight in armor', 'a superhero', 'a figurine of a person', 'a character with two arms and two legs', 'a portrait of a face', 'a monster standing on two legs'],
    other: ['a four legged animal', 'a dog', 'a horse', 'a cat', 'a bird', 'a car', 'a chair', 'a tree', 'a building', 'a piece of food', 'a landscape without people', 'a household object'],
  },
  frame: {
    full: ['a full body photo from head to toe', 'a full length picture of a character standing with feet visible', 'a person standing, shoes visible'],
    bust: ['a close-up portrait of a face', 'a head and shoulders portrait', 'a bust photo', 'an upper body photo cropped at the waist'],
  },
  // "Match my colours": which parts of the caricature the picture suggests.
  hat: {
    none: ['a person without a hat, hair visible', 'a bald person'], cap: ['a person wearing a baseball cap'], beanie: ['a person wearing a beanie'], tophat: ['a person wearing a top hat'],
    crown: ['a king or queen wearing a crown'], cowboy: ['a person wearing a cowboy hat'], hood: ['a person wearing a hood', 'a gnome with a pointy hat', 'a wizard with a pointy hat'],
  },
  beard: { none: ['a clean shaven face', 'a woman\'s face', 'a character without a beard'], full: ['a man with a bushy beard'], long: ['a wizard with a very long beard'], goatee: ['a man with a goatee'] },
  mustache: { none: ['a face without a mustache'], classic: ['a man with a mustache'], handlebar: ['a man with a curled handlebar mustache'] },
  glasses: { none: ['a person not wearing glasses'], round: ['a person wearing round eyeglasses'], nerd: ['a person wearing square eyeglasses'], shades: ['a person wearing sunglasses'] },
  build: { normal: ['a person with a normal build'], skinny: ['a very thin person'], chubby: ['a fat person', 'a chubby character'] },
};

// CLIP's own way of cutting text into pieces.
const T = JSON.parse(readFileSync(`${dir}/tokenizer.json`, 'utf8'));
const ranks = new Map(T.model.merges.map((m, i) => [Array.isArray(m) ? m.join(' ') : m, i]));
function pieces(word) {
  const p = [...word];
  p[p.length - 1] += '</w>';
  for (;;) {
    let best = Infinity, at = -1;
    for (let i = 0; i < p.length - 1; i++) { const r = ranks.get(`${p[i]} ${p[i + 1]}`); if (r !== undefined && r < best) { best = r; at = i; } }
    if (at < 0) return p;
    p.splice(at, 2, p[at] + p[at + 1]);
  }
}
const tokens = (t) => [49406, ...(t.toLowerCase().match(/'s|[a-z]+|[0-9]|[^\sa-z0-9]+/g) || []).flatMap((w) => pieces(w).map((x) => T.model.vocab[x])), 49407];

ort.env.logLevel = 'error';
const text = await ort.InferenceSession.create(`${dir}/clip_text.onnx`);
const out = {};
for (const [group, answers] of Object.entries(GROUPS)) {
  out[group] = {};
  for (const [answer, list] of Object.entries(answers)) {
    out[group][answer] = [];
    for (const t of list) {
      const ids = tokens(t);
      if (ids.some((x) => x === undefined)) throw new Error(`cannot read "${t}"`);
      const r = await text.run({ input_ids: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]) });
      const v = r.text_embeds.data;
      const n = Math.hypot(...v);
      out[group][answer].push({ t, v: Buffer.from(Int16Array.from(v, (x) => Math.round((x / n) * 32767)).buffer).toString('base64') });
    }
  }
}
writeFileSync(new URL('../server/characters/prompts.json', import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
console.log('server/characters/prompts.json written');
process.exit(0);
