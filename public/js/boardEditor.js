import NAMES from '/shared/names.js';
import * as THREE from 'three';
import BOARDS from '/shared/boards.js';
import { picturesOk, askPictures, askBoardReport } from './safety.js';
import { paintBoard, loadBoardImages, spaceRect, TEX } from './boardLayout.js';

/**
 * The Mitro Tycoon board editor: a live 3D preview on the left (click a space to edit it), tabs on the
 * right. Boards are checked with the same code the server uses (/shared/boards.js), saved on the
 * server under your player ID, shared by code ("BRD-7KQ2"), exported and imported as .json.
 *
 *   openBoardEditor({ socket, auth: () => ({ clientId, secret, name }), toast, start, onUse })
 *     start: { code } | { template } to open first (default: the MITRO TYCOON template)
 *     onUse(from): when set (you're at a lobby), a "Put on the table" button calls it
 */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = document) => root.querySelector(sel);
const TABS = [['general', 'General'], ['props', 'Properties'], ['stations', 'Stations & Utilities'], ['corners', 'Corners & Taxes'], ['cards', 'Cards'], ['prices', 'Prices & rents']];
const GROUP_LABEL = Object.fromEntries(BOARDS.STREET_GROUPS.map((g) => [g, BOARDS.DEFAULT.client.groups[g].label]));
const DECK = BOARDS.DEFAULT.client.decks;
const CORNER_LABEL = { 0: 'Payday', 10: 'Police station (inside / visitors, split with "/")', 20: 'Coffee break', 30: 'Police stop (takes you to the station)' };
const CARD_KIND = { advance: 'moves you', nearest: 'nearest', collect: 'you collect', pay: 'you pay', pass: 'a way out of the station', back: 'moves you back', forward: 'moves you on', jail: 'to the station', repairs: 'repairs', payEach: 'pay each player', collectEach: 'collect from each' };

/** Shrink a picture to a JPEG data URL under the board limit (200 KB). */
function compressImage(file, maxSide) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) { reject(new Error('Pick a JPG, PNG or WebP picture')); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * k));
      c.height = Math.max(1, Math.round(img.height * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let q = 0.85;
      let data = c.toDataURL('image/jpeg', q);
      while (data.length > 260000 && q > 0.3) { q -= 0.1; data = c.toDataURL('image/jpeg', q); }
      resolve(data);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that picture')); };
    img.src = url;
  });
}

/** Read / write a dotted path ("spaces.3.rent.2") in the board. */
const getPath = (o, path) => path.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
function setPath(o, path, v) {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((x, k) => x[k], o)[last] = v;
}
/** Whole numbers are stored as numbers; anything else stays text so the check can say what's wrong. */
const asValue = (raw) => (/^\s*-?\d+(\.\d+)?\s*$/.test(raw) ? Number(raw) : raw);

export function openBoardEditor({ socket, auth, start = { template: 'tycoon' }, onUse = null, onClose = null }) {
  const old = $('#board-editor');
  if (old) old.remove();
  const root = document.createElement('div');
  root.id = 'board-editor';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Board editor');
  document.body.appendChild(root);

  const st = { spec: BOARDS.tycoon(), code: null, mine: true, source: 'template:tycoon', tab: 'general', sel: -1, errors: [], dirty: false, list: { mine: [], templates: [] } };
  const call = (op, data = {}) => new Promise((res) => socket.emit('boards', { op, ...auth(), ...data }, res));

  root.innerHTML = `
    <div class="be-top">
      <h2>🎨 Board editor</h2>
      <label class="be-open"><span class="sr">Open a board</span><select id="be-open" title="Open a template or one of your boards"></select></label>
      <button class="btn tiny" id="be-dup" title="A copy of this board, yours to change">⧉ Duplicate</button>
      <span class="be-import"><input id="be-code" placeholder="BRD-XXXX" maxlength="8" aria-label="Share code to import" spellcheck="false"><button class="btn tiny" id="be-import">Import by code</button></span>
      <button class="btn tiny ghost" id="be-export" title="Download as a .json file">⤓ Export</button>
      <label class="btn tiny ghost" title="Load a .json file">⤒ Import file<input type="file" id="be-file" accept=".json,application/json" hidden></label>
      <button class="btn tiny ghost danger" id="be-del">🗑 Delete</button>
      <span class="be-grow"></span>
      <span class="be-code" id="be-share"></span>
      ${onUse ? `<button class="btn tiny" id="be-use" title="Put this board on the ${NAMES.tycoon} table">🎲 Put on the table</button>` : ''}
      <button class="btn primary" id="be-save">Save</button>
      <button class="x" id="be-close" aria-label="Close the board editor">✕</button>
    </div>
    <div class="be-body">
      <div class="be-preview"><canvas id="be-3d" aria-label="Live 3D preview of the board: click a space to edit it" role="img"></canvas><p class="muted small">Live preview · click a space to edit it · drag to turn</p></div>
      <div class="be-side">
        <nav class="be-tabs" role="tablist">${TABS.map(([k, l]) => `<button role="tab" data-tab="${k}">${l}</button>`).join('')}</nav>
        <div class="be-pane" id="be-pane"></div>
        <div class="be-status" id="be-status" aria-live="polite"></div>
        <div class="be-toast hidden" id="be-toast" role="status"></div>
      </div>
    </div>`;

  /** Messages from the editor (saved, imported, errors), shown for a few seconds. */
  let sayTimer = 0;
  const say = (html, kind = '') => {
    const el = $('#be-toast', root);
    el.innerHTML = html;
    el.className = `be-toast ${kind}`;
    clearTimeout(sayTimer);
    sayTimer = setTimeout(() => el.classList.add('hidden'), 4500);
  };

  // ---------------- 3D preview ----------------
  const canvas = $('#be-3d', root);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
  scene.add(new THREE.HemisphereLight('#fff6e6', '#3a2a20', 2.2));
  const sun = new THREE.DirectionalLight('#ffffff', 1.4);
  sun.position.set(2, 5, 3);
  scene.add(sun);
  // Full size from the start: a texture can't change size after its first upload.
  const paint = document.createElement('canvas');
  paint.width = TEX;
  paint.height = TEX;
  const tex = new THREE.CanvasTexture(paint);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const boardMesh = new THREE.Mesh(new THREE.BoxGeometry(4, 0.06, 4), [
    ...[0, 1].map(() => new THREE.MeshStandardMaterial({ color: '#1b1b1b' })),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75 }),
    ...[0, 1, 2].map(() => new THREE.MeshStandardMaterial({ color: '#1b1b1b' })),
  ]);
  scene.add(boardMesh);
  const view = { yaw: 0, pitch: 0.95, dist: 7.2 };
  const place = () => {
    camera.position.set(Math.sin(view.yaw) * Math.cos(view.pitch) * view.dist, Math.sin(view.pitch) * view.dist, Math.cos(view.yaw) * Math.cos(view.pitch) * view.dist);
    camera.lookAt(0, 0, 0.15);
  };
  const draw = () => {
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / r.height;
    camera.updateProjectionMatrix();
    place();
    renderer.render(scene, camera);
  };
  let paintSeq = 0;
  let paintTimer = 0;
  const repaint = () => {
    clearTimeout(paintTimer);
    paintTimer = setTimeout(async () => {
      const seq = ++paintSeq;
      const { board } = BOARDS.check(st.spec);
      const client = BOARDS.compile(board).client;
      const images = await loadBoardImages(client);
      if (seq !== paintSeq) return;
      paintBoard(paint, client, images);
      if (st.sel >= 0) {
        // The space being edited, outlined.
        const g = paint.getContext('2d');
        const r = spaceRect(st.sel);
        g.strokeStyle = '#ffb300';
        g.lineWidth = 14;
        g.strokeRect(r.x + 7, r.y + 7, r.w - 14, r.h - 14);
      }
      tex.needsUpdate = true;
      draw();
    }, 140);
  };
  const ro = new ResizeObserver(draw);
  ro.observe(canvas);
  // Drag to turn; click (without dragging) to pick a space.
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, yaw: view.yaw, pitch: view.pitch, moved: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 4) drag.moved = true;
    view.yaw = drag.yaw - dx * 0.008;
    view.pitch = THREE.MathUtils.clamp(drag.pitch + dy * 0.006, 0.45, 1.5);
    draw();
  });
  canvas.addEventListener('pointerup', (e) => {
    const d = drag;
    drag = null;
    if (!d || d.moved) return;
    const r = canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObject(boardMesh)[0];
    if (!hit || !hit.uv || hit.face.normal.y < 0.5) return;
    const cx = hit.uv.x * TEX, cy = (1 - hit.uv.y) * TEX;
    for (let i = 0; i < 40; i++) {
      const s = spaceRect(i);
      if (cx >= s.x && cx <= s.x + s.w && cy >= s.y && cy <= s.y + s.h) { selectSpace(i); return; }
    }
  });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); view.dist = THREE.MathUtils.clamp(view.dist + Math.sign(e.deltaY) * 0.4, 4, 11); draw(); }, { passive: false });

  /** Jump to the field of a space picked on the preview. */
  function selectSpace(i) {
    st.sel = i;
    const type = BOARDS.LAYOUT[i].type;
    st.tab = type === 'street' ? 'props' : type === 'station' || type === 'utility' ? 'stations' : type === 'fati' || type === 'kasa' ? 'cards' : 'corners';
    render();
    const field = $(`[data-path="spaces.${i}.name"]`, root);
    if (field) { field.focus(); field.select(); field.scrollIntoView({ block: 'center' }); }
    repaint();
  }

  // ---------------- the panes ----------------
  const field = (path, label, { type = 'text', max, cls = '', ph = '' } = {}) => {
    const v = getPath(st.spec, path);
    const input = type === 'textarea'
      ? `<textarea data-path="${path}" maxlength="${max || 200}" rows="2" placeholder="${esc(ph)}">${esc(v)}</textarea>`
      : type === 'color'
        ? `<input type="color" data-path="${path}" value="${esc(v)}">`
        : `<input data-path="${path}" ${type === 'int' ? 'inputmode="numeric" data-int="1"' : ''} ${max ? `maxlength="${max}"` : ''} value="${esc(v ?? '')}" placeholder="${esc(ph)}" spellcheck="false">`;
    return `<label class="be-f ${cls}"><span>${label}</span>${input}<em class="be-err" data-err="${path}"></em></label>`;
  };
  const photoField = (path, label) => {
    const v = getPath(st.spec, path);
    return `<div class="be-photo"><span>${label}</span>${v ? `<img src="${esc(v)}" alt="">` : '<i class="muted small">none</i>'}
      <label class="btn tiny ghost">Choose…<input type="file" accept="image/*" data-photo="${path}" hidden></label>
      ${v ? `<button class="btn tiny ghost" data-unphoto="${path}">Remove</button>` : ''}<em class="be-err" data-err="${path}"></em></div>`;
  };
  const iconField = (path) => `<select data-path="${path}" aria-label="Icon">${BOARDS.ICONS.map((ic) => `<option ${getPath(st.spec, path) === ic ? 'selected' : ''}>${ic}</option>`).join('')}</select>`;

  const panes = {
    general: () => `
      ${field('name', 'Board name (how it\'s listed)', { max: 24 })}
      ${field('title', 'Title in the middle of the board', { max: 24 })}
      ${photoField('logo', 'Centre logo (optional)')}
      <div class="be-row">${field('currency', 'Currency', { max: 12 })}${field('goSalary', 'Payday salary', { type: 'int' })}${field('background', 'Board colour', { type: 'color' })}</div>
      <p class="muted small">Names: 24 characters at most. Long names shrink and wrap on the board by themselves. Pictures: JPG, PNG or WebP, made small automatically (200 KB each, 2 MB for the whole board).</p>`,
    props: () => BOARDS.STREET_GROUPS.map((g) => `
      <fieldset class="be-group"><legend><input type="color" data-path="groups.${g}.color" value="${esc(st.spec.groups[g].color)}" aria-label="${GROUP_LABEL[g]} colour"> ${GROUP_LABEL[g]}</legend>
        ${BOARDS.STREETS.filter((i) => BOARDS.LAYOUT[i].group === g).map((i) => `<div class="be-street ${st.sel === i ? 'sel' : ''}">${field(`spaces.${i}.name`, `Space ${i}`, { max: 24 })}${photoField(`spaces.${i}.photo`, 'Photo')}</div>`).join('')}
      </fieldset>`).join(''),
    stations: () => `
      <h4>Stations</h4>${BOARDS.STATIONS.map((i) => `<div class="be-row ${st.sel === i ? 'sel' : ''}">${field(`spaces.${i}.name`, `Space ${i}`, { max: 24 })}<label class="be-f narrow"><span>Icon</span>${iconField(`spaces.${i}.icon`)}</label></div>`).join('')}
      <h4>Utilities</h4>${BOARDS.UTILITIES.map((i) => `<div class="be-row ${st.sel === i ? 'sel' : ''}">${field(`spaces.${i}.name`, `Space ${i}`, { max: 24 })}<label class="be-f narrow"><span>Icon</span>${iconField(`spaces.${i}.icon`)}</label></div>`).join('')}`,
    corners: () => `
      <h4>Corners</h4>${[0, 10, 20, 30].map((i) => `<div class="${st.sel === i ? 'sel' : ''}">${field(`spaces.${i}.name`, CORNER_LABEL[i], { max: 24 })}</div>`).join('')}
      <h4>Taxes</h4>${BOARDS.TAXES.map((i) => `<div class="be-row ${st.sel === i ? 'sel' : ''}">${field(`spaces.${i}.name`, `Space ${i}`, { max: 24 })}${field(`spaces.${i}.amount`, 'Amount', { type: 'int', cls: 'narrow' })}</div>`).join('')}
      <h4>Card spaces</h4>${BOARDS.LAYOUT.map((l, i) => (l.type === 'fati' || l.type === 'kasa' ? `<div class="${st.sel === i ? 'sel' : ''}">${field(`spaces.${i}.name`, `Space ${i} (${DECK[l.type]})`, { max: 24 })}</div>` : '')).join('')}`,
    cards: () => `<p class="muted small">Every card keeps what it does; change the words and, on money cards, the amounts. In the text, <code>{payday}</code>, <code>{jail}</code>, <code>{property:39}</code> (any space by its number), <code>{amount}</code>, <code>{house}</code>, <code>{villa}</code> and <code>{salary}</code> fill in this board's names and money.</p>
      ${['fati', 'kasa'].map((deck) => `<h4>${DECK[deck]}</h4>${st.spec[deck].map((c, k) => `
        <div class="be-card"><div class="be-card-k muted small">${k + 1} · ${CARD_KIND[cardKind(deck, k)] || ''}</div>${field(`${deck}.${k}.text`, 'Text', { type: 'textarea', max: 160 })}
        <div class="be-row">${c.amount !== undefined ? field(`${deck}.${k}.amount`, 'Amount', { type: 'int', cls: 'narrow' }) : ''}${c.house !== undefined ? field(`${deck}.${k}.house`, 'Per house', { type: 'int', cls: 'narrow' }) + field(`${deck}.${k}.villa`, 'Per villa', { type: 'int', cls: 'narrow' }) : ''}</div>
        <div class="be-card-out muted small" data-card="${deck}.${k}"></div></div>`).join('')}`).join('')}`,
    prices: () => `<details class="be-adv"><summary>Prices &amp; rents (advanced)</summary>
      <p class="muted small">The usual values unless you change them. Rents must go up with every house; nothing negative or over 99,999.</p>
      <button class="btn tiny ghost" id="be-reset">Reset to the usual values</button>
      ${BOARDS.STREET_GROUPS.map((g) => `<fieldset class="be-group"><legend>${GROUP_LABEL[g]}</legend>${field(`groups.${g}.houseCost`, 'House cost', { type: 'int', cls: 'narrow' })}
        <table class="be-rents"><thead><tr><th></th><th>Price</th><th>Base</th><th>1</th><th>2</th><th>3</th><th>4</th><th>Villa</th></tr></thead><tbody>
        ${BOARDS.STREETS.filter((i) => BOARDS.LAYOUT[i].group === g).map((i) => `<tr><th>${esc(st.spec.spaces[i].name)}</th><td>${num(`spaces.${i}.price`)}</td>${[0, 1, 2, 3, 4, 5].map((k) => `<td>${num(`spaces.${i}.rent.${k}`)}</td>`).join('')}</tr>
          <tr class="be-err-row"><td colspan="8"><em class="be-err" data-err="spaces.${i}.rent"></em></td></tr>`).join('')}</tbody></table></fieldset>`).join('')}
      <fieldset class="be-group"><legend>Stations</legend><div class="be-row">${BOARDS.STATIONS.map((i) => field(`spaces.${i}.price`, `${esc(st.spec.spaces[i].name)} price`, { type: 'int', cls: 'narrow' })).join('')}</div>
        <div class="be-row">${[0, 1, 2, 3].map((k) => field(`stationRent.${k}`, `Rent, ${k + 1} owned`, { type: 'int', cls: 'narrow' })).join('')}</div><em class="be-err" data-err="stationRent"></em></fieldset>
      <fieldset class="be-group"><legend>Utilities</legend><div class="be-row">${BOARDS.UTILITIES.map((i) => field(`spaces.${i}.price`, `${esc(st.spec.spaces[i].name)} price`, { type: 'int', cls: 'narrow' })).join('')}</div>
        <div class="be-row">${[0, 1].map((k) => field(`utilityMult.${k}`, `× dice, ${k + 1} owned`, { type: 'int', cls: 'narrow' })).join('')}</div><em class="be-err" data-err="utilityMult"></em></fieldset>
    </details>`,
  };
  function num(path) { return `<input class="be-num" data-path="${path}" data-int="1" inputmode="numeric" value="${esc(getPath(st.spec, path))}" aria-label="${path}"><em class="be-err" data-err="${path}"></em>`; }
  function cardKind(deck, k) {
    const defs = deck === 'fati' ? BOARDS.DEFAULT.FATI : BOARDS.DEFAULT.KASA;
    return defs[k] && defs[k].kind;
  }

  function render() {
    root.querySelectorAll('[data-tab]').forEach((b) => { b.classList.toggle('on', b.dataset.tab === st.tab); b.setAttribute('aria-selected', String(b.dataset.tab === st.tab)); });
    const pane = $('#be-pane', root);
    const top = pane.scrollTop;
    pane.innerHTML = panes[st.tab]();
    pane.scrollTop = top;
    const reset = $('#be-reset', root);
    if (reset) reset.onclick = () => {
      const c = BOARDS.tycoon();
      BOARDS.STREET_GROUPS.forEach((g) => { st.spec.groups[g].houseCost = c.groups[g].houseCost; });
      BOARDS.LAYOUT.forEach((l, i) => { if (c.spaces[i].price !== undefined) st.spec.spaces[i].price = c.spaces[i].price; if (c.spaces[i].rent) st.spec.spaces[i].rent = [...c.spaces[i].rent]; });
      st.spec.stationRent = [...c.stationRent];
      st.spec.utilityMult = [...c.utilityMult];
      changed(true);
    };
    check();
  }

  /** Check the board (same rules as the server) and show what's wrong next to each field. */
  function check() {
    st.errors = BOARDS.check(st.spec).errors;
    root.querySelectorAll('[data-err]').forEach((el) => { el.textContent = ''; });
    root.querySelectorAll('.be-bad').forEach((el) => el.classList.remove('be-bad'));
    st.errors.forEach((e) => {
      const el = root.querySelector(`[data-err="${e.path}"]`);
      if (el && !el.textContent) el.textContent = e.msg;
      const input = root.querySelector(`[data-path="${e.path}"]`);
      if (input) input.classList.add('be-bad');
    });
    // Cards: how each one reads on this board.
    root.querySelectorAll('[data-card]').forEach((el) => {
      const [deck, k] = el.dataset.card.split('.');
      const c = st.spec[deck][Number(k)];
      el.textContent = `Reads: ${BOARDS.fillText(BOARDS.cleanText(c.text, 160), BOARDS.normalize(st.spec), c)}`;
    });
    const tabs = Object.fromEntries(TABS.map(([k]) => [k, 0]));
    st.errors.forEach((e) => { tabs[tabOf(e.path)] += 1; });
    root.querySelectorAll('[data-tab]').forEach((b) => { b.dataset.errs = tabs[b.dataset.tab] || ''; });
    const n = st.errors.length;
    $('#be-status', root).innerHTML = n
      ? `<b class="bad">${n} thing${n === 1 ? '' : 's'} to fix before saving</b> <span class="muted small">(${esc(st.errors[0].msg)})</span>`
      : `<span class="good">✓ Ready to play</span>${st.dirty ? ' <span class="muted small">· not saved yet</span>' : ''}`;
    $('#be-save', root).disabled = n > 0;
    $('#be-del', root).disabled = !(st.code && st.mine);
    $('#be-share', root).innerHTML = st.code ? `Share code <b>${esc(st.code)}</b>${st.mine ? '' : ' <span class="muted small">(someone else\'s: Save makes your own copy)</span> <button class="linkish" id="be-report">🚩 Report board</button>'}` : '<span class="muted small">Not saved yet</span>';
    if ($('#be-report', root)) $('#be-report', root).onclick = async () => {
      const reason = await askBoardReport(st.spec.name);
      if (reason === null) return;
      socket.emit('report', { kind: 'board', code: st.code, reason, ...auth() }, (r) => say(r.ok ? '🚩 Thank you. Your report was sent.' : `⚠️ ${esc(r.error)}`, r.ok ? 'good' : 'err'));
    };
    const use = $('#be-use', root);
    if (use) use.disabled = n > 0 || st.dirty;
  }
  function tabOf(path) {
    const [a, b, c] = path.split('.');
    if (['name', 'title', 'logo', 'currency', 'goSalary', 'background'].includes(a)) return 'general';
    if (a === 'fati' || a === 'kasa') return 'cards';
    if (a === 'groups') return c === 'houseCost' ? 'prices' : 'props';
    if (a === 'stationRent' || a === 'utilityMult') return 'prices';
    if (a === 'spaces') {
      const t = BOARDS.LAYOUT[Number(b)].type;
      if (c === 'price' || c === 'rent') return 'prices';
      if (t === 'street') return 'props';
      if (t === 'station' || t === 'utility') return 'stations';
      return 'corners';
    }
    return 'general';
  }

  function changed(rerender = false) {
    st.dirty = true;
    if (rerender) render(); else check();
    repaint();
  }

  // ---------------- events ----------------
  root.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.dataset || !el.dataset.path) return;
    setPath(st.spec, el.dataset.path, el.dataset.int ? asValue(el.value) : el.value);
    changed(false);
  });
  root.addEventListener('change', async (e) => {
    const el = e.target;
    if (el.tagName === 'SELECT' && el.dataset.path) { setPath(st.spec, el.dataset.path, el.value); changed(false); return; }
    if (el.dataset && el.dataset.photo) {
      try {
        const data = await compressImage(el.files[0], el.dataset.photo === 'logo' ? 512 : 320);
        setPath(st.spec, el.dataset.photo, data);
        changed(true);
      } catch (err) { say(`⚠️ ${esc(err.message)}`, 'err'); }
    }
  });
  // The rule about pictures comes before the first file is picked. (A click on a label arrives once more on
  // the input inside it, which is the one that opens the window for files.)
  root.addEventListener('click', async (e) => {
    const label = e.target.closest('label');
    const input = e.target.matches('[data-photo]') ? e.target : label && label.querySelector('input[data-photo]');
    if (!input || picturesOk()) return;
    e.preventDefault();
    if (await askPictures() && input.isConnected) input.click();
  });
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab],[data-unphoto]');
    if (!t) return;
    if (t.dataset.tab) { st.tab = t.dataset.tab; render(); return; }
    setPath(st.spec, t.dataset.unphoto, null);
    changed(true);
  });
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } e.stopPropagation(); });
  root.addEventListener('keyup', (e) => e.stopPropagation());

  function load(spec, { code = null, mine = true, source = null } = {}) {
    st.spec = BOARDS.normalize(spec);
    st.code = code;
    st.mine = mine;
    st.source = source || (code ? code : 'new');
    st.dirty = false;
    st.sel = -1;
    render();
    repaint();
  }
  async function refreshList(selected) {
    const r = await call('list');
    if (!r.ok) { say(`⚠️ ${esc(r.error)}`, 'err'); return; }
    st.list = r;
    const sel = $('#be-open', root);
    sel.innerHTML = `<optgroup label="Templates">${r.templates.map((t) => `<option value="t:${t.id}">${esc(t.name)}</option>`).join('')}</optgroup>
      <optgroup label="My boards (${r.mine.length}/20)">${r.mine.map((b) => `<option value="c:${b.code}">${esc(b.name)} · ${b.code}</option>`).join('') || '<option disabled>none yet</option>'}</optgroup>`;
    if (selected) sel.value = selected;
  }
  async function openFrom(from) {
    if (st.dirty && !window.confirm('Leave this board without saving?')) return false;
    const r = await call('get', from);
    if (!r.ok) { say(`⚠️ ${esc(r.error)}`, 'err'); return false; }
    load(r.spec, { code: r.code, mine: r.mine, source: r.source });
    $('#be-open', root).value = r.code ? `c:${r.code}` : `t:${from.template}`;
    return true;
  }
  $('#be-open', root).onchange = async (e) => {
    const v = e.target.value;
    const ok = await openFrom(v.startsWith('t:') ? { template: v.slice(2) } : { code: v.slice(2) });
    if (!ok) e.target.value = st.code ? `c:${st.code}` : '';
  };
  $('#be-save', root).onclick = async () => {
    check();
    if (st.errors.length) return;
    const r = await call('save', { spec: st.spec, code: st.code && st.mine ? st.code : undefined });
    if (!r.ok) { say(`⚠️ ${esc(r.error)}`, 'err'); return; }
    if (!r.saved) { st.errors = r.errors; say(`⚠️ ${esc(r.errors[0].msg)}`, 'err'); return; }
    load(r.spec, { code: r.code, mine: true });
    await refreshList(`c:${r.code}`);
    if (r.blocked.length) say(`💾 Saved <b>${esc(r.spec.name)}</b>. It says “${esc(r.blocked[0])}”, which belongs to somebody else: this board only works in private lobbies and can't be copied with its code.`, 'err');
    else say(`💾 Saved <b>${esc(r.spec.name)}</b> · share code <b>${esc(r.code)}</b>`, 'good');
  };
  $('#be-dup', root).onclick = async () => {
    if (st.dirty || !st.code) {
      // Not saved (or a template): the copy starts as a new, unsaved board of yours.
      const spec = BOARDS.clone(st.spec);
      spec.name = `Copy of ${spec.name}`.slice(0, 24);
      load(spec, { code: null, mine: true });
      st.dirty = true;
      check();
      return;
    }
    const r = await call('copy', { code: st.code });
    if (!r.ok) { say(`⚠️ ${esc(r.error)}`, 'err'); return; }
    load(r.spec, { code: r.code, mine: true });
    await refreshList(`c:${r.code}`);
    say(`⧉ Copied as <b>${esc(r.code)}</b>`, 'good');
  };
  $('#be-import', root).onclick = async () => {
    const code = $('#be-code', root).value.trim().toUpperCase();
    if (!/^BRD-[A-Z0-9]{4}$/.test(code)) { say('⚠️ A share code looks like BRD-7KQ2', 'err'); return; }
    const r = await call('copy', { code, rename: false });
    if (!r.ok) { say(`⚠️ ${esc(r.error)}`, 'err'); return; }
    load(r.spec, { code: r.code, mine: true });
    await refreshList(`c:${r.code}`);
    $('#be-code', root).value = '';
    say(`📥 Imported <b>${esc(r.spec.name)}</b> as your own copy (${esc(r.code)})`, 'good');
  };
  $('#be-export', root).onclick = () => {
    const blob = new Blob([JSON.stringify(st.spec, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(st.spec.name || 'board').replace(/[^\w\- ]+/g, '').trim() || 'board'}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $('#be-file', root).onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 3 * 1024 * 1024) { say('⚠️ That file is too big for a board', 'err'); return; }
    try {
      const spec = JSON.parse(await f.text());
      load(spec, { code: null, mine: true });
      st.dirty = true;
      check();
      say(`📂 Loaded <b>${esc(st.spec.name)}</b>: check it and Save`, 'good');
    } catch { say("⚠️ That isn't a board file", 'err'); }
  };
  $('#be-del', root).onclick = async () => {
    if (!st.code || !st.mine || !window.confirm(`Delete "${st.spec.name}" (${st.code}) for good? Games already started on it carry on.`)) return;
    const r = await call('delete', { code: st.code });
    if (!r.ok) { say(`⚠️ ${esc(r.error)}`, 'err'); return; }
    say(`🗑 Deleted ${esc(st.code)}`);
    await openFrom({ template: 'tycoon' });
    await refreshList('t:tycoon');
  };
  if (onUse) $('#be-use', root).onclick = () => onUse(st.code ? { code: st.code } : { template: st.source.replace('template:', '') });
  function close() {
    if (st.dirty && !window.confirm('Close without saving?')) return;
    ro.disconnect();
    renderer.dispose();
    tex.dispose();
    boardMesh.geometry.dispose();
    root.remove();
    if (onClose) onClose();
  }
  $('#be-close', root).onclick = close;

  render();
  repaint();
  refreshList(start.code ? `c:${start.code}` : `t:${start.template || 'tycoon'}`).then(() => openFrom(start));
  return { close, state: st, select: selectSpace };
}
