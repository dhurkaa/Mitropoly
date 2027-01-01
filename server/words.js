'use strict';

/**
 * Words that stay out of public lobbies and shared boards: names of other people's games and of real
 * brands. The list is blocked-words.txt next to this file, so it can be added to without touching code.
 */
const fs = require('fs');
const path = require('path');

/** Lower case, no accents, and the usual tricks undone (a 0 for an o, an @ for an a). */
const SWAP = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };
function plain(text) {
  const t = String(text ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’`.]/g, '');
  // Only inside a word: "Table 8" and "1 Maka" keep their digits.
  return t.replace(/[a-z0-9@$!]*[a-z][a-z0-9@$!]*/g, (w) => w.replace(/!+$/, '').replace(/[013457@$!]/g, (c) => SWAP[c]));
}

function parse(src) {
  const list = [];
  let section = '';
  src.split(/\r?\n/).forEach((raw) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const head = /^\[(\w+)\]$/.exec(line);
    if (head) { section = head[1]; return; }
    const nameOnly = /^name:\s*/i.test(line);
    const word = line.replace(/^name:\s*/i, '');
    const end = word.startsWith('*');
    const letters = plain(word.replace(/^\*/, '')).split(/[^a-z0-9]+/).filter(Boolean).join('[^a-z0-9]*');
    if (letters) list.push({ word: word.replace(/^\*/, ''), section, nameOnly, re: new RegExp(`${end ? '' : '(?<![a-z0-9])'}${letters}(?![a-z0-9])`) });
  });
  return list;
}

const LIST = parse(fs.readFileSync(path.join(__dirname, 'blocked-words.txt'), 'utf8'));

/** The blocked words in a text. name: false for running text, where an ordinary word is fine. */
function findBlocked(text, { name = true } = {}) {
  const t = plain(text);
  return t ? LIST.filter((w) => (name || !w.nameOnly) && w.re.test(t)).map((w) => w.word) : [];
}

/** The blocked words anywhere on a board (see boards.js for what a board holds). */
function blockedOnBoard(spec) {
  const names = [spec.name, spec.title, spec.currency, ...(spec.spaces || []).map((s) => s && s.name)];
  const cards = [...(spec.fati || []), ...(spec.kasa || [])].map((c) => c && c.text);
  return [...new Set([...names.flatMap((n) => findBlocked(n)), ...cards.flatMap((c) => findBlocked(c, { name: false }))])];
}

module.exports = { LIST, findBlocked, blockedOnBoard, plain, parse };
