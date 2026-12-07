/** The lobby settings form, used when hosting and from the lobby panel. */

export const DEFAULT_SETTINGS = { lobbyName: 'Game night', maxPlayers: 8, startingCash: 1500, goSalary: 200, theme: 'classic' };
export const THEMES = {
  classic: { label: 'Classic den', desc: 'Warm lamps, green felt, crackling fire', felt: '#1d5a2a', swatch: 'linear-gradient(135deg,#1d5a2a,#4a2a17 60%,#ffcf8a)' },
  night: { label: 'Midnight', desc: 'Moonlight, navy felt, low lights', felt: '#1a2a55', swatch: 'linear-gradient(135deg,#1a2a55,#0b1026 60%,#9ad1ff)' },
  casino: { label: 'High roller', desc: 'Red felt, gold and neon glow', felt: '#7a1420', swatch: 'linear-gradient(135deg,#7a1420,#2a0a10 55%,#ffc940)' },
};
const CASH = [1000, 1500, 2000, 2500, 3000];
const GO = [100, 200, 300, 400];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function settingsSummary(s, currency = 'Maka') {
  return [
    `👥 ${s.maxPlayers} max`,
    `💰 ${s.startingCash} ${currency}`,
    `🏁 GO +${s.goSalary}`,
    `${s.theme === 'night' ? '🌙' : s.theme === 'casino' ? '🎰' : '🔥'} ${THEMES[s.theme].label}`,
  ];
}

/**
 * Render the form into root. onChange(settings) fires on every edit.
 * minPlayers disables player counts below the number already in the lobby.
 */
export function renderSettingsForm(root, settings, onChange, { editable = true, minPlayers = 2, currency = 'Maka' } = {}) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const seg = (key, values, fmt = (v) => v, min = -Infinity) => `
    <div class="seg" data-key="${key}">
      ${values.map((v) => `<button type="button" class="seg-btn ${s[key] === v ? 'on' : ''}" data-v="${v}" ${!editable || v < min ? 'disabled' : ''}>${fmt(v)}</button>`).join('')}
    </div>`;
  root.innerHTML = `
    <div class="settings">
      <label class="field"><span>Lobby name</span><input id="set-name" maxlength="28" value="${esc(s.lobbyName)}" ${editable ? '' : 'disabled'}></label>
      <div class="field"><span>Max players</span>${seg('maxPlayers', [2, 3, 4, 5, 6, 7, 8], (v) => v, minPlayers)}</div>
      <div class="field"><span>Starting cash</span>${seg('startingCash', CASH, (v) => `${v}`)}</div>
      <div class="field"><span>Passing GO pays</span>${seg('goSalary', GO, (v) => `+${v}`)}</div>
      <div class="field"><span>Table room</span>
        <div class="themes">
          ${Object.entries(THEMES).map(([k, t]) => `
            <button type="button" class="theme ${s.theme === k ? 'on' : ''}" data-theme="${k}" ${editable ? '' : 'disabled'}>
              <i style="background:${t.swatch}"></i><b>${t.label}</b><small>${t.desc}</small>
            </button>`).join('')}
        </div>
      </div>
      <p class="muted small">Money is in ${esc(currency)}. Classic rules otherwise: doubles roll again, auctions for unbought property, build evenly.</p>
    </div>`;
  const emit = () => onChange({ ...s });
  const name = root.querySelector('#set-name');
  name.addEventListener('input', () => { s.lobbyName = name.value; emit(); });
  root.querySelectorAll('.seg').forEach((g) => g.addEventListener('click', (e) => {
    const b = e.target.closest('.seg-btn');
    if (!b || b.disabled) return;
    s[g.dataset.key] = Number(b.dataset.v);
    g.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('on', x === b));
    emit();
  }));
  root.querySelectorAll('[data-theme]').forEach((b) => b.addEventListener('click', () => {
    s.theme = b.dataset.theme;
    root.querySelectorAll('[data-theme]').forEach((x) => x.classList.toggle('on', x === b));
    emit();
  }));
  return () => ({ ...s });
}
