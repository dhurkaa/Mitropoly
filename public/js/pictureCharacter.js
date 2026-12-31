import { AVATAR_OPTIONS } from './avatar.js';

/**
 * "📷 From a picture": the editor tab where a picture becomes a 3D character you play as.
 *
 * One object per page. It keeps the list of your characters and the running job (the server does
 * the work, so closing the editor or losing the connection changes nothing), draws the tab, and
 * shows a small progress chip while you play.
 */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STEPS = [['prepare', 'Cutting out the background'], ['model', 'Building the 3D model'], ['paint', 'Painting the textures'], ['rig', 'Adding a skeleton'], ['test', 'Testing animations']];
const SIDES = [['front', 'Front', true], ['left', 'Left side'], ['back', 'Back'], ['right', 'Right side']];
const TESTS = [['walk', '🚶 Walk'], ['sit', '🪑 Sit'], ['wave', '👋 Wave'], ['dance', '🕺 Dance'], ['drink', '🍺 Drink'], ['smoke', '🚬 Smoke']];
const MAX_CHARS = 700 * 1024; // per picture, so four fit through the socket at once

/** Small drawings for the tips: what works and what doesn't. */
const tip = (ok, inner, text) => `<div class="pc-tip ${ok ? 'ok' : 'no'}"><svg viewBox="0 0 60 80" aria-hidden="true">${inner}</svg><span>${ok ? '✓' : '✕'} ${text}</span></div>`;
const MAN = (x, k, c = '#ffd45e') => `<g transform="translate(${x} 0) scale(${k})" fill="${c}"><circle cx="0" cy="14" r="8"/><path d="M-9 25h18l3 24h-5l-2 24h-4l-1-20-1 20h-4l-2-24h-5z"/><path d="M-9 26l-9 20 4 2 8-15zM9 26l9 20-4 2-8-15z"/></g>`;
const TIPS = [
  tip(true, `<rect width="60" height="80" rx="6" fill="#33405e"/>${MAN(30, 1)}`, 'Whole body, plain background'),
  tip(false, '<rect width="60" height="80" rx="6" fill="#33405e"/><circle cx="30" cy="40" r="20" fill="#ffd45e"/><path d="M4 80c2-22 50-22 52 0z" fill="#ffd45e"/>', 'Only the face: we draw the rest'),
  tip(false, `<rect width="60" height="80" rx="6" fill="#33405e"/>${MAN(17, 0.8)}${MAN(42, 0.8, '#8fb7ff')}`, 'Several characters'),
  tip(false, `<rect width="60" height="80" rx="6" fill="#4b5d3a"/><path d="M0 20l20 18L38 8l22 26v46H0z" fill="#6c8a4f"/><path d="M6 70h50M10 52h44" stroke="#8b6b4a" stroke-width="5"/>${MAN(30, 0.75)}`, 'Busy background'),
].join('');

/** Turned upright, at most 1024 px, without the photo's hidden data (place, camera). */
export async function readPicture(file) {
  if (!file || !/^image\//.test(file.type || 'image/')) throw new Error('Pick a picture (JPG, PNG or WebP)');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('Could not read that picture')); img.src = url; });
    if (Math.min(img.naturalWidth, img.naturalHeight) < 200) throw new Error('That picture is very small. Use one of at least 200 pixels.');
    let size = 1024;
    for (;;) {
      const k = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0, c.width, c.height);
      // Keep a cut-out picture cut out.
      const px = g.getImageData(0, 0, c.width, c.height).data;
      let clear = false;
      for (let i = 3; i < px.length; i += 400) if (px[i] < 20) { clear = true; break; }
      let data = clear ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.92);
      if (!clear && data.length > MAX_CHARS) data = c.toDataURL('image/jpeg', 0.8);
      if (data.length <= MAX_CHARS || size < 400) return data;
      size *= 0.8;
    }
  } finally { URL.revokeObjectURL(url); }
}

export class PictureCharacters {
  /**
   * ask(op, data) → Promise(answer)      the 'characters' event
   * current() / use(id | null)           which one you play as (use() may refuse: throws)
   * recolour(colours)                    "Match my colours"
   * open()                               show the editor at this tab
   * toast(html, kind)
   */
  constructor(hooks) {
    Object.assign(this, hooks);
    this.data = null;
    this.job = null;
    this.pics = {};
    this.rights = false;
    this.error = '';
    this.view = null; // the open tab: { root, stage }
    this.chip = document.createElement('button');
    this.chip.id = 'char-chip';
    this.chip.className = 'hidden';
    this.chip.onclick = () => this.open();
    document.body.appendChild(this.chip);
  }

  // ---------- data ----------
  async load() {
    try {
      this.data = await this.ask('list');
      this.failed = '';
      this.setJob(this.data.job, true);
    } catch (err) { this.failed = err.message; }
    // The one you were playing as is gone (deleted, or its files were lost).
    const id = this.current();
    if (this.data && id && !this.find(id)) this.use(null).catch(() => {});
    this.render();
    if (this.onLoaded) this.onLoaded();
  }
  find(id) { const c = this.data && this.data.characters.find((x) => x.id === id); return c && !c.lost ? c : null; }
  /** What to put on the stage: the character being looked at, or null for the caricature. */
  shown() { return this.find(this.looking || this.current()); }

  setJob(job, quiet = false) {
    const before = this.job;
    this.job = job;
    if (job && job.state === 'done') {
      if (!this.data.characters.some((c) => c.id === job.character.id)) this.data.characters.unshift(job.character);
      this.looking = job.character.id;
      if (!quiet && !(before && before.state === 'done') && !this.view) this.toast('📷 Your new character is ready! Open the character editor to try it on.', 'good');
    }
    if (job && job.state === 'failed' && !quiet && !this.view) this.toast(`📷 ${esc(job.error)}`, 'err');
    if (job && job.state === 'confirm' && !quiet && !this.view) this.toast('📷 Have a look at your character’s full-body picture before we go on.', 'good');
    this.drawChip();
  }
  /** 'characterJob' from the server. */
  async onJob(job) {
    if (!this.data) { await this.load(); return; }
    const same = this.job && this.job.id === job.id && this.job.state === job.state;
    this.setJob(job);
    if (job.state === 'done' || job.state === 'failed') { try { const d = await this.ask('list'); this.data = { ...d, job }; } catch { /* the old list will do */ } }
    if (same && this.view && this.view.root.querySelector('.pc-steps')) this.drawSteps(); else this.render();
  }

  drawChip() {
    const j = this.job;
    const on = j && !this.view && ['queued', 'running', 'confirm', 'done', 'failed'].includes(j.state);
    this.chip.classList.toggle('hidden', !on);
    if (!on) return;
    const step = STEPS.find(([k]) => k === j.step);
    const text = { queued: 'Waiting for a free slot', running: step ? step[1] : 'Working', confirm: 'Is this picture right?', done: 'Your character is ready', failed: 'It didn’t work' }[j.state];
    this.chip.className = `chip-${j.state}`;
    this.chip.innerHTML = `<i style="width:${j.state === 'running' ? j.pct : 100}%"></i><span>📷 ${esc(text)}${j.state === 'running' ? ` · ${j.pct}%` : ''}</span>`;
  }

  // ---------- the tab ----------
  mount(root, stage) {
    this.view = { root, stage };
    this.drawChip();
    if (!this.data) this.load(); else this.render();
  }
  unmount() { this.view = null; this.looking = null; this.drawChip(); }

  render() {
    if (!this.view) return;
    const { root, stage } = this.view;
    if (!root.isConnected) { this.unmount(); return; }
    const d = this.data;
    if (!d) { root.innerHTML = this.failed ? `<p class="error">${esc(this.failed)}</p><button type="button" class="btn small" id="pc-retry">Try again</button>` : '<p class="muted">Loading…</p>'; const r = root.querySelector('#pc-retry'); if (r) r.onclick = () => { this.failed = ''; this.render(); this.load(); }; return; }
    const j = this.job;
    const busy = j && ['queued', 'running'].includes(j.state);
    root.innerHTML = `${busy ? this.busyHtml() : j && j.state === 'confirm' ? this.confirmHtml(j) : j && j.state === 'done' ? this.resultHtml(j) : this.uploadHtml(d)}${this.mineHtml(d)}`;
    if (busy) this.drawSteps();
    this.wire();
    if (stage) stage.wear(this.shown());
  }

  uploadHtml(d) {
    if (!d.enabled) {
      return `<div class="pc-off"><b>📷 Play as the character in a picture</b>
        <p class="muted small">${d.small ? 'This server doesn’t have enough memory for it. Whoever runs the server can move it to a bigger one (see the README).' : 'This needs an image-to-3D service, and this server doesn’t have one set up. Whoever runs the server can add a key (see the README).'}</p>
        <p class="small">You can still give your caricature the colours of a picture:</p>${this.matchHtml()}<p class="error">${esc(this.error)}</p></div>`;
    }
    const full = d.characters.length >= d.limits.saved;
    const none = d.limits.left <= 0;
    const can = this.pics.front && this.rights && !full && !none;
    const f = this.job && this.job.state === 'failed' ? this.job : null;
    return `
      ${f ? `<div class="pc-failed"><span>😕 ${esc(f.error)}${f.refunded && !/given back/.test(f.error) ? ' <i>This try wasn’t counted.</i>' : ''}</span><button type="button" class="x" data-seen title="OK">✕</button></div>` : ''}
      <div class="pc-tips">${TIPS}</div>
      <div class="pc-slots">${SIDES.map(([k, label, need]) => `
        <label class="pc-slot ${this.pics[k] ? 'has' : ''} ${need ? 'main' : ''}" title="${label}">${this.pics[k] ? `<img src="${this.pics[k]}" alt="${label}"><button type="button" class="x" data-clear="${k}" title="Remove">✕</button>` : `<b>${need ? '📷' : '＋'}</b>`}
          <span>${label}${need ? '' : ' <i>(optional)</i>'}</span><input type="file" accept="image/*" data-pic="${k}" hidden></label>`).join('')}</div>
      <label class="pc-rights"><input type="checkbox" id="pc-rights" ${this.rights ? 'checked' : ''}> <span>This is me, or I have the right to use this picture.</span></label>
      <div class="pc-go"><button type="button" class="btn primary" id="pc-go" ${can ? '' : 'disabled'}>✨ Generate</button>
        <span class="muted small">${full ? `You have ${d.limits.saved} characters: delete one first.` : none ? 'No tries left today.' : `${d.limits.left} of ${d.limits.daily} tries left today · takes a few minutes`}</span></div>
      <p class="error" id="pc-error">${esc(this.error)}</p>
      <p class="muted small">Your picture is checked on this server first, then sent to ${esc(d.provider.name)} to build the 3D model. We delete it when the job ends${d.provider.keeps ? `; ${esc(d.provider.keeps)}` : ''}. No pictures of children.</p>
      <details class="pc-match"><summary>Or just match my colours</summary>${this.matchHtml()}</details>`;
  }
  matchHtml() { return `<label class="btn small ${this.matching ? 'disabled' : ''}">${this.matching ? 'Looking at the picture…' : '🎨 Match my colours'}<input type="file" accept="image/*" id="pc-match" hidden ${this.matching ? 'disabled' : ''}></label><p class="muted small">The picture stays on this server and isn’t kept.</p>`; }

  busyHtml() { return `<div class="pc-steps"></div><p class="muted small">You can close this and keep playing. We’ll tell you when it’s ready.</p>`; }
  drawSteps() {
    const box = this.view && this.view.root.querySelector('.pc-steps');
    if (!box) return;
    const j = this.job;
    const at = STEPS.findIndex(([k]) => k === j.step);
    box.innerHTML = `<div class="pc-bar"><i style="width:${j.pct}%"></i><b>${j.state === 'queued' ? 'Waiting for a free slot…' : `${j.pct}%`}</b></div>
      <ol>${STEPS.map(([, label], i) => `<li class="${i < at ? 'done' : i === at ? 'now' : ''}">${i < at ? '✓' : i === at ? '⏳' : '·'} ${label}</li>`).join('')}</ol>
      ${j.state === 'queued' ? '<button type="button" class="btn small ghost" data-dismiss>Stop</button>' : ''}`;
    const s = box.querySelector('[data-dismiss]');
    if (s) s.onclick = () => this.dismiss();
  }
  confirmHtml(j) {
    return `<div class="pc-confirm"><img src="${j.preview}" alt="Full-body picture of your character"><div><b>Is this your character?</b>
      <p class="muted small">The picture didn’t show the whole body, so we had the rest drawn. The 3D model will look like this.</p>
      <button type="button" class="btn primary" id="pc-yes">👍 Yes, build it</button><button type="button" class="btn ghost" id="pc-no">Stop</button></div></div>`;
  }
  resultHtml(j) {
    return `<div class="pc-result"><b>🎉 Here it is! Drag to turn it around.</b>
      ${this.testsHtml()}
      <div class="pc-go"><button type="button" class="btn primary" data-use="${j.character.id}">✓ Use this character</button><button type="button" class="btn small" id="pc-again">↻ Try again</button><button type="button" class="btn small ghost" id="pc-keep">Keep my caricature</button></div></div>`;
  }
  testsHtml() { return `<div class="pills">${TESTS.map(([k, l]) => `<button type="button" class="pill" data-test="${k}">${l}</button>`).join('')}</div>`; }

  mineHtml(d) {
    const cur = this.current();
    const sel = this.shown();
    const plain = { id: '', name: 'My caricature' };
    const off = this.offHere && this.offHere();
    return `<div class="pc-mine">${off ? `<p class="cz-note">${esc(off)}</p>` : ''}<span class="pc-title">My characters <span class="muted small">${d.characters.length}/${d.limits.saved}</span></span>
      <div class="pc-cards">${[plain, ...d.characters].map((c) => `
        <button type="button" class="pc-card ${(sel ? sel.id : '') === c.id ? 'sel' : ''} ${c.lost ? 'lost' : ''}" data-look="${c.id}">
          ${c.id ? (c.thumb ? `<img src="/api/characters/${c.id}/${c.v}/thumb.webp" alt="">` : '<b>🧍</b>') : '<b>🧙</b>'}
          <span>${esc(c.name)}</span>${(cur || '') === c.id ? '<em>playing</em>' : ''}</button>`).join('')}</div>
      ${sel ? `
        ${this.job && this.job.state === 'done' ? '' : this.testsHtml()}
        <div class="field"><span>Name</span><input id="pc-name" maxlength="24" value="${esc(sel.name)}"></div>
        <div class="field"><span>Height <b id="pc-hv">${Math.round(sel.height * 175)} cm</b></span><input type="range" class="slider" id="pc-height" min="0.85" max="1.2" step="0.01" value="${sel.height}"></div>
        <div class="field"><span>Name tag height <b id="pc-tv">${this.tagText(sel.tag)}</b></span><input type="range" class="slider" id="pc-tag" min="-0.3" max="0.6" step="0.02" value="${sel.tag}"></div>
        <div class="pc-go">${sel.id === cur ? '<span class="muted small">You’re playing as this one.</span>' : `<button type="button" class="btn primary small" data-use="${sel.id}">✓ Play as this one</button>`}
          <button type="button" class="btn small ghost" id="pc-delete">${this.deleting === sel.id ? 'Really delete?' : '🗑 Delete'}</button></div>`
      : cur ? '<div class="pc-go"><button type="button" class="btn primary small" data-use="">✓ Play as my caricature</button></div>' : ''}
      ${d.characters.some((c) => c.lost) ? '<p class="muted small">Greyed out: this server lost the files of that character. You can delete it.</p>' : ''}</div>`;
  }
  tagText(v) { return Math.abs(v) < 0.01 ? 'normal' : `${v > 0 ? '+' : '−'}${Math.round(Math.abs(v) * 100)} cm`; }

  // ---------- actions ----------
  wire() {
    const { root, stage } = this.view;
    const $ = (s) => root.querySelector(s);
    const all = (s, f) => root.querySelectorAll(s).forEach(f);
    const guard = (f) => async (...a) => { this.error = ''; try { await f(...a); } catch (err) { this.error = err.message; if ($('#pc-error')) $('#pc-error').textContent = err.message; else this.toast(`⚠️ ${esc(err.message)}`, 'err'); } };
    all('[data-pic]', (i) => { i.onchange = guard(async () => { this.pics[i.dataset.pic] = await readPicture(i.files[0]); this.render(); }); });
    all('[data-clear]', (b) => { b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); delete this.pics[b.dataset.clear]; this.render(); }; });
    all('[data-seen]', (b) => { b.onclick = guard(() => this.dismiss()); });
    if ($('#pc-rights')) $('#pc-rights').onchange = (e) => { this.rights = e.target.checked; this.render(); };
    if ($('#pc-go')) {
      $('#pc-go').onclick = guard(async () => {
        $('#pc-go').disabled = true;
        const images = SIDES.filter(([k]) => this.pics[k]).map(([view]) => ({ view, data: this.pics[view] }));
        try { this.job = (await this.ask('start', { images, rights: this.rights })).job; } catch (err) { this.error = err.message; this.render(); throw err; }
        this.data.limits.left -= 1;
        this.render();
      });
    }
    if ($('#pc-match')) {
      $('#pc-match').onchange = guard(async (e) => {
        const data = await readPicture(e.target.files[0]);
        this.matching = true; this.render();
        try {
          const { colours } = await this.ask('colours', { data });
          // Only what the caricature knows; everything else stays as it was.
          const ok = Object.fromEntries(Object.entries(colours).filter(([k, v]) => (/^#[0-9a-f]{6}$/.test(v) && ['skin', 'hair', 'top', 'pants', 'shoes', 'hatColor'].includes(k)) || (AVATAR_OPTIONS[k] && AVATAR_OPTIONS[k].includes(v))));
          if (this.current()) await this.use(null);
          this.looking = null;
          this.recolour(ok);
          this.toast('🎨 Your caricature has the colours of the picture now.', 'good');
        } finally { this.matching = false; this.render(); }
      });
    }
    if ($('#pc-yes')) $('#pc-yes').onclick = guard(async () => { $('#pc-yes').disabled = true; await this.ask('answer', { id: this.job.id, yes: true }); });
    if ($('#pc-no')) $('#pc-no').onclick = guard(() => this.ask('answer', { id: this.job.id, yes: false }));
    if ($('#pc-again')) $('#pc-again').onclick = guard(() => this.dismiss());
    if ($('#pc-keep')) $('#pc-keep').onclick = guard(async () => { this.looking = null; if (this.current()) await this.use(null); await this.dismiss(); });
    all('[data-test]', (b) => { b.onclick = () => stage && stage.act(b.dataset.test); });
    all('[data-look]', (b) => { b.onclick = () => { this.looking = b.dataset.look || (this.current() ? '-' : null); this.deleting = null; this.render(); }; });
    all('[data-use]', (b) => { b.onclick = guard(async () => { await this.use(b.dataset.use || null); this.looking = null; if (this.job && this.job.state === 'done') await this.dismiss(); else this.render(); if (stage) stage.act('wave'); }); });
    const sel = this.shown();
    if (sel && $('#pc-height')) {
      const save = () => { clearTimeout(this.saving); this.saving = setTimeout(guard(() => this.ask('update', { id: sel.id, height: sel.height, tag: sel.tag, title: sel.name })), 350); };
      $('#pc-height').oninput = (e) => { sel.height = Number(e.target.value); $('#pc-hv').textContent = `${Math.round(sel.height * 175)} cm`; if (stage) stage.wear(sel); save(); };
      $('#pc-tag').oninput = (e) => { sel.tag = Number(e.target.value); $('#pc-tv').textContent = this.tagText(sel.tag); if (stage) { stage.wear(sel); stage.showTag(sel.name); } save(); };
      $('#pc-name').onchange = (e) => { sel.name = e.target.value.trim() || sel.name; save(); this.render(); };
      $('#pc-delete').onclick = guard(async () => {
        if (this.deleting !== sel.id) { this.deleting = sel.id; this.render(); return; }
        await this.ask('delete', { id: sel.id });
        this.deleting = null; this.looking = null;
        this.data.characters = this.data.characters.filter((c) => c.id !== sel.id);
        if (this.job && this.job.state === 'done' && this.job.character.id === sel.id) await this.dismiss();
        if (this.current() === sel.id) await this.use(null);
        this.render();
      });
      // The first time it's on the stage: a small picture of it for the list.
      if (!sel.thumb && stage && !this.shooting) {
        this.shooting = true;
        stage.snapshot(sel).then((data) => data && this.ask('thumb', { id: sel.id, data }).then(() => { sel.thumb = true; this.render(); })).catch(() => {}).finally(() => { this.shooting = false; });
      }
    }
  }
  async dismiss() {
    const j = this.job;
    if (!j) return;
    await this.ask('dismiss', { id: j.id });
    this.job = null;
    if (j.state === 'done' || j.state === 'failed') this.looking = this.looking === '-' ? '-' : null;
    this.drawChip();
    this.render();
  }
}
