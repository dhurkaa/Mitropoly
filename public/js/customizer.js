import { AVATAR_OPTIONS, DEFAULT_AVATAR, EMOTES } from './avatar.js';

const MAX_IMAGE_CHARS = 190 * 1024;
const PROFILE_KEY = 'mitropoly.profile.v2';

const LABELS = {
  hat: { hood: '🧝 Gnome hood', none: 'None', cap: '🧢 Cap', beanie: 'Beanie', tophat: '🎩 Top hat', crown: '👑 Crown', cowboy: '🤠 Cowboy' },
  nose: { long: 'Long', round: 'Round', pointy: 'Pointy', potato: 'Potato', hook: 'Hook' },
  beard: { full: 'Bushy', none: 'None', goatee: 'Goatee', stubble: 'Stubble', long: 'Wizard' },
  mustache: { classic: 'Classic', none: 'None', handlebar: 'Handlebar', walrus: 'Walrus' },
  brows: { bushy: 'Bushy', thin: 'Thin', angry: 'Angry', unibrow: 'Unibrow' },
  eyes: { normal: 'Normal', sleepy: 'Sleepy', wide: 'Shocked', crazy: 'Crazy' },
  ears: { normal: 'Normal', big: 'Big', pointy: 'Elf' },
  build: { skinny: 'Skinny', normal: 'Normal', chubby: 'Chubby' },
  glasses: { none: 'None', round: 'Round', shades: '😎 Shades', nerd: 'Nerd' },
  token: { car: '🚗 Car', hat: '🎩 Hat', dog: '🐕 Dog', ship: '⛵ Ship', boot: '👢 Boot', iron: '🧺 Iron', thimble: '🧵 Thimble', cat: '🐈 Cat' },
};

const PALETTES = {
  hair: ['#f5f5f5', '#9e9e9e', '#212121', '#3e2723', '#6d4c41', '#d7a35d', '#c0392b', '#ff7043'],
  clothes: ['#c62828', '#d32f2f', '#ad1457', '#6a1b9a', '#283593', '#1565c0', '#00838f', '#2e7d32', '#9e9d24', '#f9a825', '#ef6c00', '#4e342e', '#212121', '#eceff1'],
};

export function loadProfile() {
  try {
    const p = JSON.parse(localStorage.getItem(PROFILE_KEY)) || {};
    return { name: p.name || '', avatar: { ...DEFAULT_AVATAR, ...(p.avatar || {}) }, image: p.image || null, character: typeof p.character === 'string' ? p.character : null };
  } catch {
    return { name: '', avatar: { ...DEFAULT_AVATAR }, image: null, character: null };
  }
}

export function saveProfile(p) {
  try { localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); } catch { /* storage full */ }
}

export function randomAvatar(token) {
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  return {
    skin: pick(AVATAR_OPTIONS.skin), hair: pick(PALETTES.hair), top: pick(PALETTES.clothes), pants: pick(PALETTES.clothes),
    shoes: pick(PALETTES.clothes), hatColor: pick(PALETTES.clothes),
    hat: pick(AVATAR_OPTIONS.hat), nose: pick(AVATAR_OPTIONS.nose), beard: pick(AVATAR_OPTIONS.beard), mustache: pick(AVATAR_OPTIONS.mustache),
    brows: pick(AVATAR_OPTIONS.brows), eyes: pick(AVATAR_OPTIONS.eyes), ears: pick(AVATAR_OPTIONS.ears), build: pick(AVATAR_OPTIONS.build),
    glasses: Math.random() < 0.6 ? 'none' : pick(AVATAR_OPTIONS.glasses), token: token || pick(AVATAR_OPTIONS.token),
    noseSize: Math.round((0.7 + Math.random() * 0.9) * 100) / 100, height: Math.round((0.9 + Math.random() * 0.25) * 100) / 100,
  };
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

const TABS = [
  { id: 'body', label: '🧍 Body', focus: 'body' },
  { id: 'face', label: '👃 Face', focus: 'face' },
  { id: 'outfit', label: '👕 Outfit', focus: 'body' },
  { id: 'token', label: '🎲 Token', focus: 'token' },
  { id: 'picture', label: '📷 From a picture', focus: 'body' },
];

/**
 * Tabbed character editor. onChange(profile) fires on every edit.
 * opts.stage: AvatarStage to focus the camera / play emotes.
 * opts.pictures: PictureCharacters (pictureCharacter.js), the "From a picture" tab.
 */
export function renderCustomizer(root, profile, onChange, { showName = true, stage = null, tab = 'body', pictures = null, only = null } = {}) {
  if (only) tab = only;
  const p = { ...profile, avatar: { ...profile.avatar } };
  const emit = () => onChange({ ...p, avatar: { ...p.avatar } });
  const a = p.avatar;

  const pills = (key) => `<div class="pills" data-key="${key}">${AVATAR_OPTIONS[key].map((v) => `<button type="button" class="pill ${a[key] === v ? 'on' : ''}" data-v="${v}">${LABELS[key][v]}</button>`).join('')}</div>`;
  const colors = (key, palette) => `
    <div class="color-pick" data-color="${key}">
      ${palette.map((c) => `<button type="button" class="swatch ${a[key] === c ? 'on' : ''}" data-c="${c}" style="background:${c}"></button>`).join('')}
      <label class="swatch custom" title="Custom colour"><input type="color" value="${a[key]}"></label>
    </div>`;
  const field = (label, html) => `<div class="field"><span>${label}</span>${html}</div>`;
  const slider = (key, label, min, max, step, fmt) => `<div class="field"><span>${label} <b class="sv" data-sv="${key}">${fmt(a[key])}</b></span><input type="range" class="slider" data-slider="${key}" min="${min}" max="${max}" step="${step}" value="${a[key]}"></div>`;

  const panes = {
    body: `
      ${field('Skin', colors('skin', AVATAR_OPTIONS.skin))}
      ${field('Build', pills('build'))}
      ${slider('height', 'Height', 0.85, 1.2, 0.01, (v) => `${Math.round(v * 175)} cm`)}`,
    face: `
      ${field('Nose', pills('nose'))}
      ${slider('noseSize', 'Nose size', 0.5, 1.8, 0.01, (v) => `${Math.round(v * 100)}%`)}
      ${field('Eyes', pills('eyes'))}
      ${field('Eyebrows', pills('brows'))}
      ${field('Ears', pills('ears'))}
      ${field('Beard', pills('beard'))}
      ${field('Mustache', pills('mustache'))}
      ${field('Hair & beard colour', colors('hair', PALETTES.hair))}`,
    outfit: `
      ${field('Hat', pills('hat'))}
      ${field('Hat colour', colors('hatColor', PALETTES.clothes))}
      ${field('Hoodie', colors('top', PALETTES.clothes))}
      ${field('Pants', colors('pants', PALETTES.clothes))}
      ${field('Sneakers', colors('shoes', PALETTES.clothes))}
      ${field('Glasses', pills('glasses'))}
      ${field('Picture on your hoodie', `
        <div class="upload-row">
          <label class="btn small">📷 Upload picture<input type="file" id="cz-file" accept="image/*" hidden></label>
          ${p.image ? `<img class="thumb" src="${p.image}" alt=""><button type="button" class="btn small ghost" id="cz-remove">Remove</button>` : '<span class="muted small">JPG or PNG, any size. It’s cropped square.</span>'}
        </div><p class="error" id="cz-error"></p>`)}`,
    token: `
      ${field('Monopoly token', pills('token'))}
      ${field('Try an emote', `<div class="pills">${Object.entries(EMOTES).map(([k, e]) => `<button type="button" class="pill" data-emote="${k}">${e.label}</button>`).join('')}</div>`)}`,
  };

  if (pictures) pictures.unmount();
  root.innerHTML = `
    ${showName ? `<label class="field name-field"><span>Your name</span><input id="cz-name" maxlength="16" placeholder="Type your name" value="${(p.name || '').replace(/"/g, '&quot;')}"></label>` : ''}
    <div class="cz-tabs">${TABS.filter((t) => (only ? t.id === only : t.id !== 'picture' || pictures)).map((t) => `<button type="button" class="cz-tab ${t.id === tab ? 'on' : ''}" data-tab="${t.id}">${t.label}</button>`).join('')}
      <button type="button" class="cz-tab dice" id="cz-random" title="Randomize everything">🎲 Random</button></div>
    <div class="cz-pane">${tab !== 'picture' && pictures && pictures.shown() ? '<p class="cz-note">You’re playing as a character from a picture. This is your caricature. <button type="button" class="linkish" id="cz-plain">Play as it</button></p>' : ''}${panes[tab] || ''}</div>`;

  if (stage) stage.focus(TABS.find((t) => t.id === tab).focus);
  const rerender = (nextTab = tab) => renderCustomizer(root, p, onChange, { showName, stage, tab: nextTab, pictures, only });
  const $ = (sel) => root.querySelector(sel);

  if (tab === 'picture') {
    // It changes what you play as, and (match my colours) the caricature itself.
    pictures.recolour = (c) => { Object.assign(p.avatar, c); emit(); };
    pictures.onUse = (id) => { p.character = id; };
    pictures.mount($('.cz-pane'), stage);
  } else if (stage) stage.wear(null);
  if ($('#cz-plain')) $('#cz-plain').onclick = () => pictures.use(null).then(() => { p.character = null; rerender(); }, () => {});

  if (showName) $('#cz-name').addEventListener('input', (e) => { p.name = e.target.value; emit(); });
  root.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => rerender(b.dataset.tab); });
  $('#cz-random').onclick = () => { p.avatar = randomAvatar(); emit(); rerender(); if (stage) stage.play('cheer'); };
  root.querySelectorAll('.pills[data-key]').forEach((group) => group.addEventListener('click', (e) => {
    const b = e.target.closest('.pill');
    if (!b) return;
    a[group.dataset.key] = b.dataset.v;
    group.querySelectorAll('.pill').forEach((x) => x.classList.toggle('on', x === b));
    emit();
  }));
  root.querySelectorAll('.color-pick').forEach((cp) => {
    const key = cp.dataset.color;
    cp.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', () => {
      a[key] = b.dataset.c;
      cp.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('on', x === b));
      emit();
    }));
    cp.querySelector('input[type=color]').addEventListener('input', (e) => { a[key] = e.target.value; cp.querySelectorAll('.swatch').forEach((x) => x.classList.remove('on')); emit(); });
  });
  root.querySelectorAll('[data-slider]').forEach((s) => s.addEventListener('input', () => {
    const key = s.dataset.slider;
    a[key] = Number(s.value);
    const label = root.querySelector(`[data-sv="${key}"]`);
    label.textContent = key === 'height' ? `${Math.round(a[key] * 175)} cm` : `${Math.round(a[key] * 100)}%`;
    emit();
  }));
  root.querySelectorAll('[data-emote]').forEach((b) => { b.onclick = () => stage && stage.play(b.dataset.emote); });
  const file = $('#cz-file');
  if (file) file.addEventListener('change', async (e) => {
    try { p.image = await processImage(e.target.files[0]); emit(); rerender(); } catch (err) { $('#cz-error').textContent = err.message; }
  });
  const rm = $('#cz-remove');
  if (rm) rm.onclick = () => { p.image = null; emit(); rerender(); };
}
