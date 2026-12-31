/** Small helpers shared by the HUD modules. */

/** True while the immersive HUD is on (the default). */
export const isImmersive = () => document.body.classList.contains('immersive');

/**
 * Show or hide an element with a fade instead of popping (elements with the .fx class).
 * Hidden elements end up with .hidden once the fade is over.
 */
export function fade(el, on) {
  if (!el) return;
  clearTimeout(el._fadeTimer);
  if (on) {
    if (el.classList.contains('hidden')) {
      el.classList.add('fx-off');
      el.classList.remove('hidden');
      void el.offsetWidth; // start the transition from the hidden state
    }
    el.classList.remove('fx-off');
  } else {
    if (el.classList.contains('hidden')) return;
    el.classList.add('fx-off');
    el._fadeTimer = setTimeout(() => { if (el.classList.contains('fx-off')) el.classList.add('hidden'); }, 280);
  }
}
