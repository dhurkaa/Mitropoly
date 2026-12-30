import { haptic } from './device.js';

/**
 * A number pad in a bottom sheet, for phones: the phone's own keyboard would cover the table.
 *
 *   openKeypad({ title, value, chips: [[label, amount]], step, check(text) → { ok, error, label }, onOk(value), onClose })
 *
 * Only one is open at a time. The returned pad has refresh(next options) and close().
 */
let current = null;
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function openKeypad(opts) {
  if (current) current.close();
  const el = $('#keypad');
  let o = { step: 10, chips: [], ...opts };
  let text = String(o.value ?? '');
  let fresh = true; // the first digit replaces the suggested amount
  el.innerHTML = `
    <div class="kp-left">
      <div class="kp-amount"><button class="btn" data-k="minus" aria-label="Less">−</button><div class="kp-text"><small></small><output></output></div><button class="btn" data-k="plus" aria-label="More">+</button></div>
      <div class="kp-chips"></div>
      <div class="kp-error" aria-live="polite"></div>
      <div class="kp-ok"><button class="btn ghost" data-k="close">Cancel</button><button class="btn primary" data-k="ok"></button></div>
    </div>
    <div class="kp-digits">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '00', '⌫'].map((d) => `<button class="btn" data-d="${d}">${d}</button>`).join('')}</div>`;
  const pad = {
    get text() { return text; },
    set(v) { text = String(v); fresh = true; draw(); },
    refresh(next) { o = { ...o, ...next }; chips(); draw(); },
    close() {
      if (current !== pad) return;
      current = null;
      el.classList.add('hidden');
      el.innerHTML = '';
      if (o.onClose) o.onClose();
    },
  };
  const draw = () => {
    const r = o.check(text);
    $('small', el).textContent = o.title;
    $('output', el).textContent = text || '0';
    $('.kp-text', el).classList.toggle('bad', Boolean(r.error));
    $('.kp-error', el).textContent = r.error || '';
    const ok = $('[data-k=ok]', el);
    ok.textContent = r.label || 'OK';
    ok.disabled = !r.ok;
    return r;
  };
  const chips = () => {
    $('.kp-chips', el).innerHTML = o.chips.map(([label, v]) => `<button class="btn" data-v="${v}">${esc(label)}</button>`).join('');
    el.querySelectorAll('[data-v]').forEach((b) => { b.onclick = () => pad.set(b.dataset.v); });
  };
  el.querySelectorAll('[data-d]').forEach((b) => {
    b.onclick = () => {
      haptic('tap');
      const d = b.dataset.d;
      if (d === '⌫') text = text.slice(0, -1);
      else text = ((fresh ? '' : text) + d).replace(/^0+(?=\d)/, '').slice(0, 9);
      fresh = false;
      draw();
    };
  });
  const nudge = (dir) => () => { text = String(Math.max(0, (Number(text) || 0) + dir * o.step)); fresh = true; draw(); };
  $('[data-k=minus]', el).onclick = nudge(-1);
  $('[data-k=plus]', el).onclick = nudge(1);
  $('[data-k=close]', el).onclick = () => pad.close();
  $('[data-k=ok]', el).onclick = () => { const r = draw(); if (!r.ok) return; const v = Number(text) || 0; pad.close(); o.onOk(v, r); };
  current = pad;
  chips();
  draw();
  el.classList.remove('hidden');
  return pad;
}
export const closeKeypad = () => { if (current) current.close(); };
export const keypadOpen = () => Boolean(current);
