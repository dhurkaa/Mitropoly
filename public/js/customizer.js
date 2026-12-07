import { AVATAR_OPTIONS, DEFAULT_AVATAR } from './avatar.js';

const MAX_IMAGE_CHARS = 190 * 1024;
const LABELS = {
  hair: { none: '🥚 Bald', short: '💇 Short', long: '🦁 Long', mohawk: '🦔 Mohawk', buzz: '🪒 Buzz', wild: '⚡ Wild' },
  hat: { hood: '🎅 Pointy hood', none: '🙅 None', cap: '🧢 Cap', beanie: '🧶 Beanie', tophat: '🎩 Top hat', crown: '👑 Crown' },
  nose: { long: '🥕 Long & droopy', hook: '🦅 Hook', potato: '🥔 Potato', pointy: '📌 Pointy', button: '🔘 Button' },
  beard: { full: '🧙 Full wizard', goatee: '🐐 Goatee', mustache: '🥸 Mustache', none: '🪒 Clean' },
  body: { lanky: '🦒 Lanky', chubby: '🍩 Chubby', buff: '💪 Buff' },
  token: { car: '🚗 Car', hat: '🎩 Hat', dog: '🐕 Dog', ship: '⛵ Ship', boot: '👢 Boot', iron: '🧺 Iron', thimble: '🧵 Thimble', cat: '🐈 Cat' },
};
const PALETTE = {
  outfit: ['#c62828', '#1e88e5', '#2e7d32', '#f9a825', '#6a1b9a', '#ef6c00', '#00838f', '#ad1457', '#37474f', '#f5f5f5'],
  hair: ['#b0aca6', '#f2f0ea', '#3b2314', '#1b1b1b', '#8d5524', '#d9a441', '#c0392b', '#5d6d7e'],
  pants: ['#263238', '#8e1b1b', '#1a237e', '#3e2723', '#455a64', '#f5f5f5', '#2e7d32', '#000000'],
  shoes: ['#c62828', '#f5f5f5', '#1b1b1b', '#1e88e5', '#f9a825', '#2e7d32'],
};
const TABS = [
  { id: 'face', label: 'Face', icon: '👃', focus: 'face' },
  { id: 'hair', label: 'Hair & hat', icon: '🎩', focus: 'face' },
  { id: 'outfit', label: 'Outfit', icon: '👕', focus: 'body' },
  { id: 'extras', label: 'Extras', icon: '✨', focus: 'body' },
];
const NAME_IDEAS = ['Baron Maka', 'Uncle Rent', 'Nonna Hotel', 'Sir Mortgage', 'Lucky Gnome', 'The Landlord', 'Dice Goblin', 'Captain Cash'];

const PROFILE_KEY = 'mitropoly.profile';

export function loadProfile() {
  try {
    const p = JSON.parse(localStorage.getItem(PROFILE_KEY)) || {};
    return { name: p.name || '', avatar: { ...DEFAULT_AVATAR, ...(p.avatar || {}) }, image: p.image || null };
  } catch {
    return { name: '', avatar: { ...DEFAULT_AVATAR }, image: null };
  }
}

export function saveProfile(p) {
  try { localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); } catch { /* storage full — image too big; ignore */ }
}

/** Square-crop and compress an uploaded image to a small JPEG data URL. */
export function processImage(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) return reject(new Error('Pick an image file'));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const size = 256;
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const g = c.getContext('2d');
      const s = Math.min(img.width, img.height);
      g.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
      URL.revokeObjectURL(url);
      let q = 0.85;
      let data = c.toDataURL('image/jpeg', q);
      while (data.length > MAX_IMAGE_CHARS && q > 0.3) { q -= 0.1; data = c.toDataURL('image/jpeg', q); }
      resolve(data);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image')); };
    img.src = url;
  });
}

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

/** A random but good-looking character. */
export function randomAvatar(current = {}) {
  const outfit = pick(PALETTE.outfit);
  return {
    ...current,
    skin: pick(AVATAR_OPTIONS.skin),
    shirt: outfit,
    pants: pick(['#263238', '#8e1b1b', '#1a237e', '#3e2723', '#455a64', outfit]),
    shoes: pick([outfit, '#f5f5f5', '#1b1b1b', '#c62828']),
    hairColor: pick(PALETTE.hair),
    hair: pick(AVATAR_OPTIONS.hair),
    hat: pick(AVATAR_OPTIONS.hat),
    nose: pick(AVATAR_OPTIONS.nose),
    beard: pick(AVATAR_OPTIONS.beard),
    body: pick(AVATAR_OPTIONS.body),
    glasses: Math.random() < 0.3,
  };
}

/**
 * Renders the character editor into `root`.
 * onChange(profile) fires on every edit; `showName` hides the name field in-game.
 * onFocus('face' | 'body') lets the preview zoom in on what's being edited.
 */
export function renderCustomizer(root, profile, onChange, { showName = true, onFocus = () => {}, tab = 'face' } = {}) {
  const p = { ...profile, avatar: { ...profile.avatar } };
  let current = tab;
  const emit = () => onChange({ ...p, avatar: { ...p.avatar } });
  const rerender = () => renderCustomizer(root, p, onChange, { showName, onFocus, tab: current });

  const tiles = (key) => `
    <div class="tiles" data-key="${key}">
      ${AVATAR_OPTIONS[key].map((v, i) => `<button type="button" class="tile ${p.avatar[key] === v ? 'on' : ''}" data-v="${v}" style="--i:${i}">${LABELS[key][v]}</button>`).join('')}
    </div>`;
  const colors = (key, list, label) => `
    <div class="field"><span>${label}</span>
      <div class="swatches" data-color="${key}">
        ${list.map((c, i) => `<button type="button" class="swatch ${p.avatar[key] === c ? 'on' : ''}" data-c="${c}" style="background:${c};--i:${i}" title="${c}"></button>`).join('')}
        <label class="swatch custom" title="Pick any colour"><input type="color" value="${p.avatar[key]}" data-picker="${key}"><span>＋</span></label>
      </div>
    </div>`;

  const paneHtml = (id) => ({
    face: () => `
      <div class="field"><span>Skin</span>
        <div class="swatches">${AVATAR_OPTIONS.skin.map((c, i) => `<button type="button" class="swatch ${p.avatar.skin === c ? 'on' : ''}" data-skin="${c}" style="background:${c};--i:${i}"></button>`).join('')}</div>
      </div>
      <div class="field"><span>Nose</span>${tiles('nose')}</div>
      <div class="field"><span>Beard</span>${tiles('beard')}</div>`,
    hair: () => `
      <div class="field"><span>Hat</span>${tiles('hat')}</div>
      <div class="field"><span>Hair</span>${tiles('hair')}</div>
      ${colors('hairColor', PALETTE.hair, 'Hair & beard colour')}`,
    outfit: () => `
      <div class="field"><span>Build</span>${tiles('body')}</div>
      ${colors('shirt', PALETTE.outfit, 'Hoodie & hat')}
      ${colors('pants', PALETTE.pants, 'Trousers')}
      ${colors('shoes', PALETTE.shoes, 'Sneakers')}`,
    extras: () => `
      <label class="toggle"><input type="checkbox" id="cz-glasses" ${p.avatar.glasses ? 'checked' : ''}><span class="knob"></span><span>Round spectacles</span></label>
      <div class="field"><span>Board token</span>${tiles('token')}</div>
      <div class="field"><span>Hoodie picture</span>
        <div class="upload-row">
          <label class="btn small">📷 Upload picture<input type="file" id="cz-file" accept="image/*" hidden></label>
          <button type="button" class="btn small ghost ${p.image ? '' : 'hidden'}" id="cz-remove">Remove</button>
          ${p.image ? `<img class="thumb" src="${p.image}" alt="">` : '<span class="muted small">Printed on the front of your hoodie</span>'}
        </div>
        <p class="error" id="cz-error"></p>
      </div>`,
  }[id])();

  root.innerHTML = `
    ${showName ? `
      <div class="name-row">
        <label class="field grow"><span>Your name</span><input id="cz-name" maxlength="16" placeholder="Your name" autocomplete="off" value="${(p.name || '').replace(/"/g, '&quot;')}"></label>
        <button type="button" class="btn icon" id="cz-name-dice" title="Suggest a name">🎲</button>
      </div>` : ''}
    <div class="cz-tabs" role="tablist">
      ${TABS.map((t) => `<button type="button" role="tab" class="cz-tab ${t.id === current ? 'on' : ''}" data-tab="${t.id}"><span>${t.icon}</span>${t.label}</button>`).join('')}
      <span class="cz-ink"></span>
    </div>
    <div class="cz-pane" id="cz-pane">${paneHtml(current)}</div>
    <div class="cz-foot">
      <button type="button" class="btn small" id="cz-random">🎲 Randomize</button>
      <button type="button" class="btn small ghost" id="cz-reset">↺ Classic gnome</button>
    </div>`;

  const $ = (sel) => root.querySelector(sel);
  const moveInk = () => {
    const on = root.querySelector('.cz-tab.on');
    const ink = $('.cz-ink');
    if (on && ink) { ink.style.width = `${on.offsetWidth}px`; ink.style.transform = `translateX(${on.offsetLeft}px)`; }
  };
  requestAnimationFrame(moveInk);

  const bindPane = () => {
    const paneEl = $('#cz-pane');
    paneEl.querySelectorAll('[data-skin]').forEach((b) => b.addEventListener('click', () => {
      p.avatar.skin = b.dataset.skin;
      paneEl.querySelectorAll('[data-skin]').forEach((x) => x.classList.toggle('on', x === b));
      emit();
    }));
    paneEl.querySelectorAll('.tiles').forEach((group) => group.addEventListener('click', (e) => {
      const b = e.target.closest('.tile');
      if (!b) return;
      p.avatar[group.dataset.key] = b.dataset.v;
      group.querySelectorAll('.tile').forEach((x) => x.classList.toggle('on', x === b));
      b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
      emit();
    }));
    paneEl.querySelectorAll('[data-color]').forEach((group) => {
      const key = group.dataset.color;
      group.addEventListener('click', (e) => {
        const b = e.target.closest('[data-c]');
        if (!b) return;
        p.avatar[key] = b.dataset.c;
        group.querySelectorAll('[data-c]').forEach((x) => x.classList.toggle('on', x === b));
        emit();
      });
      group.querySelector('[data-picker]').addEventListener('input', (e) => {
        p.avatar[key] = e.target.value;
        group.querySelectorAll('[data-c]').forEach((x) => x.classList.remove('on'));
        emit();
      });
    });
    const gl = $('#cz-glasses');
    if (gl) gl.addEventListener('change', (e) => { p.avatar.glasses = e.target.checked; emit(); });
    const file = $('#cz-file');
    if (file) file.addEventListener('change', async (e) => {
      try {
        p.image = await processImage(e.target.files[0]);
        emit();
        rerender();
      } catch (err) {
        $('#cz-error').textContent = err.message;
      }
    });
    const rm = $('#cz-remove');
    if (rm) rm.addEventListener('click', () => { p.image = null; emit(); rerender(); });
  };
  bindPane();

  const showTab = (id) => {
    if (id === current) return;
    const order = TABS.map((t) => t.id);
    const dir = order.indexOf(id) > order.indexOf(current) ? 1 : -1;
    current = id;
    root.querySelectorAll('.cz-tab').forEach((t) => t.classList.toggle('on', t.dataset.tab === id));
    moveInk();
    const paneEl = $('#cz-pane');
    paneEl.style.setProperty('--dir', dir);
    paneEl.classList.remove('slide'); void paneEl.offsetWidth;
    paneEl.innerHTML = paneHtml(id);
    paneEl.classList.add('slide');
    bindPane();
    onFocus(TABS.find((t) => t.id === id).focus);
  };
  root.querySelectorAll('.cz-tab').forEach((t) => t.addEventListener('click', () => showTab(t.dataset.tab)));

  if (showName) {
    $('#cz-name').addEventListener('input', (e) => { p.name = e.target.value; emit(); });
    $('#cz-name-dice').addEventListener('click', () => {
      p.name = pick(NAME_IDEAS);
      $('#cz-name').value = p.name;
      emit();
    });
  }
  $('#cz-random').addEventListener('click', () => { p.avatar = randomAvatar(p.avatar); emit(); rerender(); });
  $('#cz-reset').addEventListener('click', () => { p.avatar = { ...DEFAULT_AVATAR, token: p.avatar.token }; emit(); rerender(); });
}
