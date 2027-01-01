import NAMES from '/shared/names.js';
import { openFull } from './mobileHud.js';
import { askBox } from './safety.js';

/**
 * The Legal pages: credits and licences, terms of use, privacy. Opened from the menu's footer and from
 * Settings. What they promise is what the code does: change them together (server/safety.js, store.js,
 * voice.js, weather.js).
 */
const UPDATED = '1 January 2027';
export const FUN_NOTE = "Simulated gambling for fun. Maka has no real-world value and can't be bought, sold or cashed out.";
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const G = NAMES.game;

const terms = (mail) => `
  <p class="muted small">Last changed: ${UPDATED}</p>
  <h4>The short version</h4>
  <p>${G} is a game for fun. Be kind, only use pictures you may use, and remember that Maka is play money.</p>
  <h4>Who can play</h4>
  <p>You have to be 13 or older. If you are under 16, voice chat is not available in public lobbies.</p>
  <h4>Maka is play money</h4>
  <p>${FUN_NOTE} You may not sell, buy or swap Maka, items or accounts for money or for anything outside the game. Winning here says nothing about winning at games with real money.</p>
  <h4>How we treat each other</h4>
  <ul><li>No insults, threats, hate, harassment or sexual content: not in a name, a picture, a board, the chat or your voice.</li><li>Don't share other people's private details.</li><li>Don't pretend to be somebody else.</li><li>Don't cheat, and don't attack or overload the servers.</li></ul>
  <h4>What you upload</h4>
  <p>You may only upload pictures of yourself, things you made, or things somebody allowed you to use. Not allowed: characters, logos and brands that belong to others, celebrities, and real people who didn't agree. What you upload stays yours. You only allow ${G} to show it to the players you share it with.</p>
  <h4>Removing things and players</h4>
  <p>The host can remove a player from a lobby at any time. We can remove any content, and ban players who break these rules. Characters and boards that three players have reported are hidden until we have looked at them.</p>
  <h4>Something here belongs to you? (takedown requests)</h4>
  <p>Write to ${mail} and tell us:</p>
  <ol><li>what it is and why it is yours,</li><li>where it is: the code of the board (BRD-…), or the lobby and the player's name,</li><li>how we can reach you.</li></ol>
  <p>We remove reported content within 48 hours. If it was yours and was removed by mistake, write to the same address.</p>
  <h4>No promises</h4>
  <p>${G} is offered as it is. It can change, be away for a while, or stop, and saved Maka or boards can be lost. Nothing in these terms takes away rights that the law in your country gives you.</p>
  <h4>Changes</h4>
  <p>When these terms change, the date at the top changes too.</p>`;

const privacy = (mail) => `
  <p class="muted small">Last changed: ${UPDATED}</p>
  <h4>The short version</h4>
  <p>No sign-up, no e-mail address, no advertising, no tracking. We don't sell your data or give it to advertisers. You can delete everything with the button at the bottom.</p>
  <h4>Saved on our server</h4>
  <ul>
    <li><b>Your player record:</b> a random player ID, a scrambled form of your private key, your name, your Maka, your statistics, levels and challenges, and the names of players you have played against.</li>
    <li><b>Boards you save</b> in the board editor, with the pictures on them. Anyone with the code can open them.</li>
    <li><b>Reports:</b> who reported whom or which board, the reason, and the names at the time. Deleted after 90 days. A ban is kept until it is lifted.</li>
  </ul>
  <h4>Only in the server's memory, while the lobby is open</h4>
  <ul><li>How your character looks and the picture on its shirt: gone when you leave the lobby.</li><li>The lines you recorded for the card tables: gone when you leave the lobby.</li><li>The last 50 lines of the chat, pictures on the Wall of Fame and the poker scoreboard: gone when the lobby closes.</li></ul>
  <h4>Saved on your device only</h4>
  <p>Your private key, your character and picture, your recorded lines, your settings, the month and year you were born, the players you blocked and the lobbies you were in. The server is only told whether you are 16 or over. If you clear your browser's data, this is gone, and so is the way back to your player record.</p>
  <h4>Voice chat</h4>
  <p>Voice chat goes straight from player to player. The server only connects the calls: <b>it does not hear or record them.</b> Another player could record what they hear, as with any call. For a direct call, the players in it can find out each other's internet address (IP), and a public address service (by default one from Google) is asked for yours. If you don't want that, don't join voice chat.</p>
  <h4>Others who are involved</h4>
  <p>Whoever hosts the server sees your IP address, as with every website. The weather at the windows is for the town in the game: the weather service gets a request from our server and learns nothing about you. There are no cookies.</p>
  <h4>Children</h4>
  <p>${G} is not for children under 13. If you think a younger child plays here, write to us and we delete the record.</p>
  <h4>Your rights</h4>
  <p>You can see, correct and delete what is saved about you. Most of it is in your Profile; for anything else write to ${mail}.</p>
  <h4>Delete my account and data</h4>
  <p>This deletes your player record with all your Maka, your boards, your reports, and everything ${G} keeps on this device. It can't be undone.</p>
  <p><button class="btn danger" data-delete-account>🗑️ Delete my account and data</button></p>`;

const credits = `
  <p>${G} was made with care, for friends. Everything you see and hear is drawn and played by the game itself.</p>
  <p>🌦️ <a href="https://open-meteo.com/" target="_blank" rel="noopener">Weather data by Open-Meteo.com</a>, used under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>. We turn it into clear, cloudy, fog, rain, snow or storm.</p>
  <h4>Assets</h4><div class="lg-doc" data-doc="/legal/assets">Loading…</div>
  <h4>Open-source software</h4><pre class="lg-doc" data-doc="/legal/third-party">Loading…</pre>`;

/** The few things our own Markdown files use: headings, tables, lists, bold, code. */
function markdown(src) {
  const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\[([^\]]+)\]\((https:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  return src.split(/\n{2,}/).map((b) => {
    const lines = b.trim().split('\n');
    if (/^#/.test(lines[0])) return `<h5>${inline(lines[0].replace(/^#+\s*/, ''))}</h5>${lines.length > 1 ? markdown(lines.slice(1).join('\n')) : ''}`;
    if (/^\|/.test(lines[0])) {
      const rows = lines.filter((l) => !/^\|[\s|:-]+\|$/.test(l)).map((l) => l.replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim())));
      return `<div class="lg-table"><table><thead><tr>${rows[0].map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.slice(1).map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    }
    if (/^- /.test(lines[0])) return `<ul>${b.trim().split(/\n- /).map((l) => `<li>${inline(l.replace(/^- /, ''))}</li>`).join('')}</ul>`;
    return b.trim() ? `<p>${inline(b.trim())}</p>` : '';
  }).join('');
}

/** page: 'credits' | 'terms' | 'privacy'. onDelete: () => Promise, deletes the account on the server. */
export async function openLegal(page, onDelete) {
  let contact = '';
  try { contact = (await (await fetch('/api/config')).json()).contact || ''; } catch { /* shown as missing */ }
  const mail = contact ? `<a href="mailto:${esc(contact)}">${esc(contact)}</a>` : '<i>whoever runs this server (they have not set an address yet)</i>';
  const pages = ['credits', 'terms', 'privacy'];
  openFull('Legal', [{ label: 'Credits & Licences', html: `<div class="lg">${credits}</div>` }, { label: 'Terms of Use', html: `<div class="lg">${terms(mail)}</div>` }, { label: 'Privacy Policy', html: `<div class="lg">${privacy(mail)}</div>` }]);
  const el = document.querySelector('#fullsheet');
  const go = el.querySelectorAll('[data-t]')[pages.indexOf(page)];
  const view = el.querySelector('.fs-pages');
  view.scrollLeft = pages.indexOf(page) * view.clientWidth;
  if (go) go.focus({ preventScroll: true });
  el.querySelectorAll('[data-doc]').forEach(async (d) => {
    try { const r = await fetch(d.dataset.doc); if (!r.ok) throw new Error(); const s = await r.text(); if (d.tagName === 'PRE') d.textContent = s; else d.innerHTML = markdown(s); } catch { d.textContent = 'This list could not be loaded.'; }
  });
  el.querySelector('[data-delete-account]').onclick = () => askDelete(onDelete);
}

async function askDelete(onDelete) {
  const a = await askBox(`<h2>🗑️ Delete everything?</h2>
    <p>Your Maka, levels, statistics, boards and settings are deleted, on the server and on this device. <b>This can't be undone.</b></p>
    <label class="field"><span>Type DELETE to confirm</span><input id="del-sure" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
    <p class="error" role="alert"></p>
    <div class="modal-btns"><button class="btn ghost" data-answer="no" autofocus>Keep my account</button><button class="btn danger" id="del-go" disabled>Delete for good</button></div>`, {
    bind: (el, close) => {
      const go = el.querySelector('#del-go');
      el.querySelector('#del-sure').oninput = (e) => { go.disabled = e.target.value.trim().toUpperCase() !== 'DELETE'; };
      go.onclick = async () => { go.disabled = true; const err = await onDelete(); if (err) { el.querySelector('.error').textContent = err; go.disabled = false; } else close('gone'); };
    },
  });
  if (a !== 'gone') return;
  // Everything on this device too, the old names included (index.html would copy them back).
  localStorage.clear();
  sessionStorage.clear();
  await askBox('<h2>Everything is deleted</h2><p>Thank you for playing. The door is always open.</p><div class="modal-btns"><button class="btn primary" data-answer="ok" autofocus>Close</button></div>');
  window.location.href = '/';
}
