/**
 * Which device this is, and the settings that belong to it (kept in this browser).
 *
 * Mobile mode is on for touch phones and tablets, or when picked by hand in Settings
 * ("Controls": auto / desktop / mobile). Everything asks isMobile() at the moment it needs to
 * know, so switching works without a reload.
 */
const KEY = 'mitropoly.device';
const DEFAULTS = {
  controls: 'auto',     // auto | desktop | mobile
  hudSize: 'normal',    // small | normal | large
  hudOpacity: 1,        // 0.4 … 1
  lefty: false,         // joystick on the right, buttons on the left
  look: 1,              // look sensitivity (touch)
  haptics: true,
  easyAim: false,       // darts: hold to fill the meter instead of the flick
  poolBar: false,       // pool: a power bar (hold, let go) instead of the stroke with the mouse
  faceUp: false,        // poker: your own cards always face up (only on your screen)
  fpsCap: 0,            // 0 = default for this device (30 on phones, 60 on tablets, none on desktop)
  saver: false,         // battery saver
  ptt: false,           // hold to talk
  voiceTable: false,    // voice only with players at your table
};
let saved = {};
try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* defaults */ }
export const prefs = { ...DEFAULTS, ...saved };
const listeners = new Set();

export function setPref(key, value) {
  prefs[key] = value;
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* private mode */ }
  applyClasses();
  listeners.forEach((f) => f(key, value));
}
export function onPref(f) { listeners.add(f); return () => listeners.delete(f); }

const coarse = window.matchMedia ? window.matchMedia('(pointer: coarse)') : { matches: false };
/** A device whose main pointer is a finger (an iPad says it's a Mac; its pointer gives it away). */
export const touchDevice = () => coarse.matches && (navigator.maxTouchPoints || 0) > 0;
export const isMobile = () => (prefs.controls === 'auto' ? touchDevice() : prefs.controls === 'mobile');
export const isTablet = () => isMobile() && Math.min(window.screen.width, window.screen.height, Math.max(window.innerWidth, window.innerHeight)) >= 600;
export const isPhone = () => isMobile() && !isTablet();
export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isInstalled = () => Boolean(navigator.standalone || (window.matchMedia && (window.matchMedia('(display-mode: fullscreen)').matches || window.matchMedia('(display-mode: standalone)').matches)));

/** Text for this kind of device. */
export const tip = (desktop, mobile) => (isMobile() ? mobile : desktop);

/** Frames per second to aim for (0 = as fast as the screen). */
export function frameCap() {
  if (!isMobile()) return 0;
  if (prefs.saver) return 30;
  return prefs.fpsCap || (isTablet() ? 60 : 30);
}

/** On mobile data? true / false, or null when the browser doesn't say (iPhone). */
export function onCellular() {
  const c = navigator.connection;
  if (!c) return null;
  if (c.saveData) return true;
  return c.type ? c.type === 'cellular' : null;
}

const PATTERNS = { turn: [40, 60, 40], dice: 25, win: [60, 50, 60, 50, 120], bust: [140], gift: [30, 40, 30], tap: 10 };
/** A short buzz (Android; iPhones don't allow it). */
export function haptic(name) {
  if (!prefs.haptics || !isMobile() || !navigator.vibrate) return;
  try { navigator.vibrate(PATTERNS[name] || 20); } catch { /* not allowed yet */ }
}

export function applyClasses() {
  const c = document.documentElement.classList;
  c.toggle('mobile', isMobile());
  c.toggle('tablet', isTablet());
  c.toggle('phone', isPhone());
  c.toggle('lefty', isMobile() && prefs.lefty);
  ['small', 'normal', 'large'].forEach((s) => c.toggle(`hud-${s}`, prefs.hudSize === s));
  document.documentElement.style.setProperty('--hud-opacity', String(prefs.hudOpacity));
}
applyClasses();
window.addEventListener('resize', applyClasses);
if (coarse.addEventListener) coarse.addEventListener('change', () => { applyClasses(); listeners.forEach((f) => f('controls')); });
