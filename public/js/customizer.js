import { AVATAR_OPTIONS, DEFAULT_AVATAR } from './avatar.js';

const MAX_IMAGE_CHARS = 190 * 1024;
const LABELS = {
  hair: { none: 'Bald', short: 'Short', long: 'Long', mohawk: 'Mohawk', buzz: 'Buzz' },
  hat: { none: 'None', cap: 'Cap', beanie: 'Beanie', tophat: 'Top hat', crown: 'Crown' },
  token: { car: '🚗 Car', hat: '🎩 Hat', dog: '🐕 Dog', ship: '⛵ Ship', boot: '👢 Boot', iron: '🧺 Iron', thimble: '🧵 Thimble', cat: '🐈 Cat' },
};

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

/**
 * Renders the character editor into `root`.
 * onChange(profile) fires on every edit; `showName` hides the name field in-game.
 */
export function renderCustomizer(root, profile, onChange, { showName = true } = {}) {
  const p = { ...profile, avatar: { ...profile.avatar } };
  const emit = () => onChange({ ...p, avatar: { ...p.avatar } });

  const pills = (key, values) => `
    <div class="pills" data-key="${key}">
      ${values.map((v) => `<button type="button" class="pill ${p.avatar[key] === v ? 'on' : ''}" data-v="${v}">${LABELS[key][v]}</button>`).join('')}
    </div>`;

  root.innerHTML = `
    ${showName ? `<label class="field"><span>Name</span><input id="cz-name" maxlength="16" placeholder="Your name" value="${(p.name || '').replace(/"/g, '&quot;')}"></label>` : ''}
    <div class="field"><span>Skin</span>
      <div class="swatches">${AVATAR_OPTIONS.skin.map((c) => `<button type="button" class="swatch ${p.avatar.skin === c ? 'on' : ''}" data-skin="${c}" style="background:${c}"></button>`).join('')}</div>
    </div>
    <div class="color-row">
      <label class="field color"><span>Shirt</span><input type="color" id="cz-shirt" value="${p.avatar.shirt}"></label>
      <label class="field color"><span>Pants</span><input type="color" id="cz-pants" value="${p.avatar.pants}"></label>
      <label class="field color"><span>Hair</span><input type="color" id="cz-hairColor" value="${p.avatar.hairColor}"></label>
      <label class="field check"><input type="checkbox" id="cz-glasses" ${p.avatar.glasses ? 'checked' : ''}><span>Glasses</span></label>
    </div>
    <div class="field"><span>Hair style</span>${pills('hair', AVATAR_OPTIONS.hair)}</div>
    <div class="field"><span>Hat</span>${pills('hat', AVATAR_OPTIONS.hat)}</div>
    <div class="field"><span>Board token</span>${pills('token', AVATAR_OPTIONS.token)}</div>
    <div class="field"><span>Shirt picture</span>
      <div class="upload-row">
        <label class="btn small">📷 Upload picture<input type="file" id="cz-file" accept="image/*" hidden></label>
        <button type="button" class="btn small ghost ${p.image ? '' : 'hidden'}" id="cz-remove">Remove</button>
        ${p.image ? `<img class="thumb" src="${p.image}" alt="">` : '<span class="muted">Shows on the front of your shirt</span>'}
      </div>
      <p class="error" id="cz-error"></p>
    </div>`;

  const $ = (id) => root.querySelector(id);
  if (showName) $('#cz-name').addEventListener('input', (e) => { p.name = e.target.value; emit(); });
  root.querySelectorAll('[data-skin]').forEach((b) => b.addEventListener('click', () => {
    p.avatar.skin = b.dataset.skin;
    root.querySelectorAll('[data-skin]').forEach((x) => x.classList.toggle('on', x === b));
    emit();
  }));
  ['shirt', 'pants', 'hairColor'].forEach((k) => $(`#cz-${k}`).addEventListener('input', (e) => { p.avatar[k] = e.target.value; emit(); }));
  $('#cz-glasses').addEventListener('change', (e) => { p.avatar.glasses = e.target.checked; emit(); });
  root.querySelectorAll('.pills').forEach((group) => group.addEventListener('click', (e) => {
    const b = e.target.closest('.pill');
    if (!b) return;
    p.avatar[group.dataset.key] = b.dataset.v;
    group.querySelectorAll('.pill').forEach((x) => x.classList.toggle('on', x === b));
    emit();
  }));
  $('#cz-file').addEventListener('change', async (e) => {
    try {
      p.image = await processImage(e.target.files[0]);
      emit();
      renderCustomizer(root, p, onChange, { showName });
    } catch (err) {
      $('#cz-error').textContent = err.message;
    }
  });
  $('#cz-remove').addEventListener('click', () => {
    p.image = null;
    emit();
    renderCustomizer(root, p, onChange, { showName });
  });
}
