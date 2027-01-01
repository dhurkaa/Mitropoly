import { translate } from './i18n.js';

/**
 * Looking after the players, on their side: how old they are, the rules for pictures, and who they have
 * blocked or muted. All of it stays in this browser; the server is only told "16 or over" (yes or no) and
 * the list of blocked players, so that no calls go between the two.
 */
const BORN = 'makpub.born';         // "2009-04": month and year, never sent anywhere
const PICTURES = 'makpub.pictureRules';
const BLOCKED = 'makpub.blocked';   // { id: name }
const MIN_AGE = 13;
const VOICE_AGE = 16;               // below: no voices among strangers

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------------- a question on top of everything ----------------
let box = null;
/** html with [data-answer] buttons. Resolves to the answer, or null when it was closed with Esc (if it may be). */
export function askBox(html, { closable = true, bind } = {}) {
  if (box) box.close(null);
  const el = document.createElement('div');
  el.id = 'ask-box';
  el.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true" tabindex="-1">${html}</div>`;
  document.body.append(el);
  translate(el);
  if (document.pointerLockElement) document.exitPointerLock();
  const before = document.activeElement;
  return new Promise((done) => {
    const close = (answer) => { if (box !== me) return; box = null; el.remove(); if (before && before.isConnected) before.focus(); done(answer); };
    const me = box = { close };
    el.addEventListener('keydown', (e) => {
      e.stopPropagation(); // the game behind it must not hear the keys
      if (e.key === 'Escape' && closable) close(null);
      if (e.key !== 'Tab') return;
      const all = [...el.querySelectorAll('button, input, select, textarea, a[href]')].filter((x) => !x.disabled);
      const k = all.indexOf(document.activeElement) + (e.shiftKey ? -1 : 1);
      if (k < 0 || k >= all.length) { e.preventDefault(); (k < 0 ? all.at(-1) : all[0]).focus(); }
    });
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-answer]'); if (b) close(b.dataset.answer); });
    if (bind) bind(el, close);
    (el.querySelector('[autofocus], select, input') || el.firstChild).focus();
  });
}

// ---------------- how old ----------------
function age() {
  const m = /^(\d{4})-(\d{2})$/.exec(localStorage.getItem(BORN) || '');
  if (!m) return null;
  const now = new Date();
  // Only the month is known: the birthday counts once that month is over.
  const months = (now.getFullYear() - Number(m[1])) * 12 + now.getMonth() + 1 - Number(m[2]) - 1;
  return Math.floor(months / 12);
}
export const adult = () => (age() ?? 0) >= VOICE_AGE;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Asked once, at the first start. Nobody under 13 gets past it. Says nothing about which answer is the right one. */
export async function ageGate() {
  while (age() === null) {
    const year = new Date().getFullYear();
    let pick = null;
    const go = await askBox(`<h2>When were you born?</h2>
      <p class="muted">Some parts of the club depend on your age. This stays on your device.</p>
      <div class="age-row"><select id="age-m" aria-label="Month"><option value="">Month</option>${MONTHS.map((m, i) => `<option value="${String(i + 1).padStart(2, '0')}">${m}</option>`).join('')}</select>
      <select id="age-y" aria-label="Year"><option value="">Year</option>${Array.from({ length: 110 }, (_, i) => `<option>${year - i}</option>`).join('')}</select></div>
      <div class="modal-btns"><button class="btn primary big" data-answer="go" disabled>Continue</button></div>`, {
      closable: false,
      bind: (el) => { const [m, y] = el.querySelectorAll('select'); m.onchange = y.onchange = () => { pick = m.value && y.value ? { m: m.value, y: y.value } : null; el.querySelector('.btn').disabled = !pick; }; },
    });
    if (go !== 'go' || !pick) continue;
    const sure = await askBox(`<h2>${MONTHS[Number(pick.m) - 1]} ${pick.y}</h2><p>Is that right? You can't change it later.</p>
      <div class="modal-btns"><button class="btn ghost" data-answer="no">Change it</button><button class="btn primary big" data-answer="yes" autofocus>Yes, that's right</button></div>`, { closable: false });
    if (sure === 'yes') localStorage.setItem(BORN, `${pick.y}-${pick.m}`);
  }
  if (age() >= MIN_AGE) return;
  await askBox(`<h2>See you later</h2><p>The club is for players of ${MIN_AGE} and over. Come back when you are old enough: we'll be here.</p>`, { closable: false });
  await new Promise(() => {}); // (nothing to click: the game stays closed)
}

// ---------------- pictures ----------------
export const picturesOk = () => localStorage.getItem(PICTURES) === 'yes';
/** True once they have promised to only use pictures they may use. */
export async function askPictures() {
  if (picturesOk()) return true;
  const a = await askBox(`<h2>📷 Before you use a picture</h2>
    <p>Other players will see it. Only use:</p>
    <ul><li>a picture of <b>yourself</b>,</li><li>something <b>you made</b>,</li><li>somebody who <b>agreed</b> to it.</li></ul>
    <p>Not allowed: characters that belong to others (from films, comics, anime or games), logos and brands, celebrities, real people who didn't agree, and anything hurtful or sexual.</p>
    <p class="muted small">Your picture is shown in the lobby you are in and nowhere else, and is deleted from the server when you leave. Three reports hide it. (Pictures you put on a board of your own stay with that board: whoever has its code sees them.)</p>
    <label class="check-row"><input type="checkbox" id="pic-ok"> <span>I will only use pictures like that</span></label>
    <div class="modal-btns"><button class="btn ghost" data-answer="no">Cancel</button><button class="btn primary" data-answer="yes" disabled>Continue</button></div>`, {
    bind: (el) => { el.querySelector('#pic-ok').onchange = (e) => { el.querySelector('[data-answer=yes]').disabled = !e.target.checked; }; },
  });
  if (a === 'yes') localStorage.setItem(PICTURES, 'yes');
  return a === 'yes';
}
/** A label with a file field in it: the rules come before the first picture. */
export function guardPictures(label) {
  label.addEventListener('click', async (e) => {
    if (picturesOk()) return;
    e.preventDefault();
    if (await askPictures()) label.querySelector('input[type=file]').click();
  });
}

// ---------------- blocked players ----------------
const load = () => { try { const o = JSON.parse(localStorage.getItem(BLOCKED)); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } };
let blocked = load();
export const isBlocked = (id) => Object.hasOwn(blocked, id);
export const blockedList = () => Object.entries(blocked).map(([id, name]) => ({ id, name }));
export function setBlocked(id, name) { blocked = load(); if (name === null) delete blocked[id]; else blocked[id] = name; localStorage.setItem(BLOCKED, JSON.stringify(blocked)); }

// ---------------- reports ----------------
/** Ask what is wrong with a player. Resolves to { kind, reason, block } or null. */
export async function askReport(name) {
  let out = null;
  const a = await askBox(`<h2>🚩 Report ${esc(name)}</h2>
    <label class="check-row"><input type="radio" name="rp" value="character" checked> <span>Their character, picture or name</span></label>
    <label class="check-row"><input type="radio" name="rp" value="voice"> <span>What they say or write</span></label>
    <label class="field"><span>What is wrong? (you can leave this empty)</span><input id="rp-why" maxlength="200" autocomplete="off"></label>
    <label class="check-row"><input type="checkbox" id="rp-block" checked> <span>Block them too: I don't hear or read them any more</span></label>
    <p class="muted small">Three reports about a character hide it for everybody. The host is told and can remove them.</p>
    <div class="modal-btns"><button class="btn ghost" data-answer="no">Cancel</button><button class="btn danger" data-answer="send">Report</button></div>`, {
    bind: (el) => { const read = () => { out = { kind: el.querySelector('[name=rp]:checked').value, reason: el.querySelector('#rp-why').value, block: el.querySelector('#rp-block').checked }; }; read(); el.addEventListener('input', read); el.addEventListener('change', read); },
  });
  return a === 'send' ? out : null;
}
/** The same for a shared board: the reason, or null. */
export async function askBoardReport(name) {
  let why = '';
  const a = await askBox(`<h2>🚩 Report “${esc(name)}”</h2><p>For boards with other people's brands or characters, real people who didn't agree, or anything hurtful.</p>
    <label class="field"><span>What is wrong? (you can leave this empty)</span><input maxlength="200" autocomplete="off"></label>
    <div class="modal-btns"><button class="btn ghost" data-answer="no">Cancel</button><button class="btn danger" data-answer="send">Report</button></div>`, { bind: (el) => { el.querySelector('input').oninput = (e) => { why = e.target.value; }; } });
  return a === 'send' ? why : null;
}
