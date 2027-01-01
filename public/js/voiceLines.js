import * as A from './audio.js';

/**
 * Poker voice lines: short clips each player records for their own actions.
 *
 *   - Your clips live in this browser (localStorage) and are uploaded to the lobby when you join,
 *     so everyone hears them from your character.
 *   - mountRecorder() draws the Record / Stop / Upload / Play / Delete list (Settings and the poker panel).
 *   - LinePlayer fetches and decodes everyone else's clips.
 *   - announce() is the table announcer used when someone hasn't recorded a line.
 */
export const LINES = [
  { key: 'check', label: 'Check' },
  { key: 'call', label: 'Call' },
  { key: 'raise', label: 'Raise / Bet' },
  { key: 'allin', label: 'All-in' },
  { key: 'fold', label: 'Fold' },
  { key: 'win', label: 'Win a pot' },
  { key: 'okey', label: 'Okey finish' },
  { key: 'liar', label: '“Liar!”' },
  { key: 'survived', label: 'I survived' },
];
export const MAX_SECONDS = 4;
const MAX_UPLOAD = 256 * 1024;
const STORE_KEY = 'mitropoly.voiceLines';
const ANNOUNCER_KEY = 'mitropoly.announcer';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------------- your own clips ----------------
export function getLines() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch { return {}; }
}
export function hasAnyLine() { return Object.keys(getLines()).length > 0; }
function saveLine(key, data) {
  const all = getLines();
  if (data) all[key] = data; else delete all[key];
  try { localStorage.setItem(STORE_KEY, JSON.stringify(all)); } catch { throw new Error('Your browser storage is full. Delete a line first.'); }
}

const blobToDataUrl = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
async function decode(dataUrl) {
  const buf = await (await fetch(dataUrl)).arrayBuffer();
  return A.context().decodeAudioData(buf);
}

let previewSrc = null;
function preview(buffer) {
  A.unlock();
  if (previewSrc) { try { previewSrc.stop(); } catch { /* done */ } }
  const c = A.context();
  const src = c.createBufferSource();
  src.buffer = buffer;
  src.connect(A.bus('vo'));
  src.start();
  src.stop(c.currentTime + Math.min(MAX_SECONDS, buffer.duration));
  previewSrc = src;
}

/**
 * The recorder list. onChange(key, dataUrl|null) is called after a line is saved or deleted.
 * Returns { destroy() } (stops a recording in progress).
 */
export function mountRecorder(root, { onChange }) {
  const st = { recording: null, msg: '', msgKind: '' };
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'audio/*';
  input.hidden = true;
  let uploadKey = null;

  const say = (msg, kind = '') => { st.msg = msg; st.msgKind = kind; render(); };

  function render() {
    const lines = getLines();
    const rec = st.recording;
    root.innerHTML = `
      <div class="vl-list">${LINES.map(({ key, label }) => {
        const has = Boolean(lines[key]);
        const busy = rec && rec.key === key;
        return `<div class="vl-row ${has ? 'has' : ''} ${busy ? 'rec' : ''}" data-line="${key}">
          <div class="vl-name">${label}<span class="vl-state">${busy ? `● recording… ${rec.left}s` : has ? '✓ recorded' : 'announcer'}</span></div>
          <div class="vl-btns">
            ${busy ? '<button class="btn tiny danger" data-a="stop">⏹ Stop</button>' : `<button class="btn tiny" data-a="rec" ${rec ? 'disabled' : ''}>⏺ Record</button>`}
            <button class="btn tiny ghost" data-a="up" ${rec ? 'disabled' : ''} title="Upload an audio file">⤒ Upload</button>
            <button class="btn tiny ghost" data-a="play" ${has && !rec ? '' : 'disabled'} title="Play">▶</button>
            <button class="btn tiny ghost" data-a="del" ${has && !rec ? '' : 'disabled'} title="Delete">🗑</button>
          </div></div>`;
      }).join('')}</div>
      <p class="vl-msg ${st.msgKind}">${esc(st.msg) || `Up to ${MAX_SECONDS} seconds each. Lines you haven't recorded are read out by the table announcer.`}</p>`;
    root.appendChild(input);
    root.querySelectorAll('[data-a]').forEach((b) => {
      const key = b.closest('[data-line]').dataset.line;
      b.onclick = () => act(b.dataset.a, key).catch((err) => say(err.message || String(err), 'err'));
    });
  }

  async function store(key, dataUrl) {
    saveLine(key, dataUrl);
    if (onChange) onChange(key, dataUrl);
  }

  async function act(a, key) {
    if (a === 'rec') return startRecording(key);
    if (a === 'stop') { if (st.recording) st.recording.stop(); return undefined; }
    if (a === 'up') { uploadKey = key; input.value = ''; input.click(); return undefined; }
    if (a === 'play') { const d = getLines()[key]; if (d) preview(await decode(d)); return undefined; }
    if (a === 'del') { await store(key, null); say(`Deleted your "${LINES.find((l) => l.key === key).label}" line.`); }
    return undefined;
  }

  input.onchange = async () => {
    const file = input.files && input.files[0];
    if (!file || !uploadKey) return;
    try {
      if (!/^audio\//.test(file.type)) throw new Error('That is not an audio file.');
      if (file.size > MAX_UPLOAD) throw new Error('That file is too big (256 KB max). Short clips only.');
      const data = await blobToDataUrl(file);
      const buffer = await decode(data).catch(() => { throw new Error("Your browser can't play that file. Try MP3, OGG or WebM."); });
      await store(uploadKey, data);
      say(buffer.duration > MAX_SECONDS + 0.2 ? `Saved. Only the first ${MAX_SECONDS} seconds will play.` : 'Saved.', 'good');
    } catch (err) { say(err.message, 'err'); }
  };

  async function startRecording(key) {
    if (!navigator.mediaDevices || !window.MediaRecorder) throw new Error("This browser can't record audio. Use Upload instead.");
    A.unlock();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch { throw new Error('Allow the microphone to record (or use Upload).'); }
    const type = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
    const mr = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 48000 });
    const chunks = [];
    mr.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    const started = performance.now();
    const rec = {
      key,
      left: MAX_SECONDS,
      stop() { if (mr.state !== 'inactive') mr.stop(); },
    };
    st.recording = rec;
    st.msg = '';
    const tick = setInterval(() => {
      rec.left = Math.max(0, Math.ceil(MAX_SECONDS - (performance.now() - started) / 1000));
      if (performance.now() - started >= MAX_SECONDS * 1000) rec.stop(); else render();
    }, 200);
    mr.onstop = async () => {
      clearInterval(tick);
      stream.getTracks().forEach((t) => t.stop());
      st.recording = null;
      try {
        const blob = new Blob(chunks, { type: mr.mimeType || type || 'audio/webm' });
        if (blob.size < 200) throw new Error('Nothing was recorded. Check your microphone.');
        const data = await blobToDataUrl(blob);
        await store(key, data);
        say('Saved! Press ▶ to hear it.', 'good');
      } catch (err) { say(err.message, 'err'); }
    };
    mr.start(250);
    render();
  }

  render();
  return { destroy() { if (st.recording) st.recording.stop(); } };
}

// ---------------- everyone's clips ----------------
export class LinePlayer {
  constructor() { this.clips = new Map(); } // `${id}:${line}` -> { v, buffer }

  /** Fetch new or changed clips listed in the room data (players[].lines = { line: version }). */
  sync(code, players) {
    const keep = new Set();
    players.forEach((p) => Object.entries(p.lines || {}).forEach(([line, v]) => {
      const key = `${p.id}:${line}`;
      keep.add(key);
      const cur = this.clips.get(key);
      if (cur && cur.v === v) return;
      const entry = { v, buffer: null };
      this.clips.set(key, entry);
      entry.load = () => { entry.load = null; this.load(entry, key, code, p.id, line, v); };
      if (!this.lazy) entry.load(); // phones fetch a line the first time it's needed
    }));
    [...this.clips.keys()].forEach((k) => { if (!keep.has(k)) this.clips.delete(k); });
  }

  /** Fetch every line of these players now (you sat down at the poker table with them). */
  warm(ids) { this.clips.forEach((c, key) => { if (c.load && ids.includes(key.slice(0, key.lastIndexOf(':')))) c.load(); }); }

  load(entry, key, code, id, line, v) {
      fetch(`/api/voice/${encodeURIComponent(code)}/${encodeURIComponent(id)}/${line}?v=${v}`)
        .then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
        .then((buf) => A.context().decodeAudioData(buf))
        .then((buffer) => { if (this.clips.get(key) === entry) entry.buffer = buffer; })
        .catch((err) => console.warn(`[voice lines] could not load ${line} for ${id}:`, err.message || err));
  }

  get(id, line) { const c = this.clips.get(`${id}:${line}`); if (c && c.load) c.load(); return c ? c.buffer : null; }
}

// ---------------- table announcer ----------------
export function announcerEnabled() { return localStorage.getItem(ANNOUNCER_KEY) !== 'off'; }
export function setAnnouncer(on) { localStorage.setItem(ANNOUNCER_KEY, on ? 'on' : 'off'); }

let voice = null;
function pickVoice() {
  if (voice || !window.speechSynthesis) return voice;
  const list = speechSynthesis.getVoices();
  voice = list.find((v) => /^en/i.test(v.lang) && /daniel|george|guy|david|male|uk english/i.test(v.name))
    || list.find((v) => /^en/i.test(v.lang)) || null;
  return voice;
}
if (window.speechSynthesis) speechSynthesis.onvoiceschanged = () => { voice = null; pickVoice(); };

/** Say a short line as the poker announcer. Returns false if it can't (then callers use the gibberish voice). */
export function announce(text) {
  if (!announcerEnabled() || !window.speechSynthesis || !window.SpeechSynthesisUtterance) return false;
  try {
    if (speechSynthesis.pending) speechSynthesis.cancel(); // never fall behind the table
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice();
    if (v) u.voice = v;
    u.rate = 1.08;
    u.pitch = 0.85;
    u.volume = Math.max(0, Math.min(1, A.getVolume('master') * A.getVolume('vo')));
    if (u.volume <= 0.01) return true;
    speechSynthesis.speak(u);
    return true;
  } catch { return false; }
}
