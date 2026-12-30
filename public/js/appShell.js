import { isMobile, isPhone, isIOS, isInstalled, touchDevice } from './device.js';

/**
 * What makes the web page behave like an app on a phone: the service worker, "Add to Home
 * Screen", fullscreen + landscape, "turn your phone", "tap to start", keeping the screen awake.
 */
const HINT_KEY = 'mitropoly.installHint';
const $ = (s) => document.querySelector(s);

// ---------------- service worker ----------------
/** Phones keep the app shell; a new version is picked up on the menu (never during a game). */
export function registerWorker({ inRoom }) {
  if (!('serviceWorker' in navigator) || !window.isSecureContext || !touchDevice()) return;
  const hadOne = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadOne && !inRoom()) location.reload(); });
  navigator.serviceWorker.register('/sw.js').then((reg) => reg.update()).catch((err) => console.info('[app] no service worker:', err.message));
}

// ---------------- Add to Home Screen ----------------
let installEvent = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; showInstallHint(); });
export function showInstallHint() {
  const box = $('#install-hint');
  if (!box || !isMobile() || isInstalled() || localStorage.getItem(HINT_KEY)) return;
  if (!installEvent && !isIOS()) return; // Android tells us when it can be installed
  box.innerHTML = `<img src="/icons/icon-192.png" alt=""><div><b>Play it like an app</b>
    <span>${isIOS() ? 'Tap <b>Share</b> <i class="ios-share"></i> in Safari, then <b>Add to Home Screen</b>. It opens fullscreen, without the browser bars.' : 'Opens fullscreen from your home screen, and starts faster.'}</span></div>
    ${installEvent ? '<button class="btn small primary" data-i="yes">Install</button>' : ''}<button class="btn small ghost" data-i="no">${installEvent ? 'Not now' : 'OK'}</button>`;
  box.classList.remove('hidden');
  const close = () => { localStorage.setItem(HINT_KEY, '1'); box.classList.add('hidden'); };
  box.querySelector('[data-i=no]').onclick = close;
  const yes = box.querySelector('[data-i=yes]');
  if (yes) yes.onclick = async () => { close(); installEvent.prompt(); await installEvent.userChoice.catch(() => {}); installEvent = null; };
}

// ---------------- fullscreen, landscape ----------------
const fullscreenOn = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);
export async function goFullscreen() {
  const el = document.documentElement;
  if (!fullscreenOn() && !isInstalled()) {
    try { await (el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen && !isIOS() ? el.webkitRequestFullscreen() : null); } catch { /* not allowed */ }
  }
  try { await screen.orientation.lock('landscape'); } catch { /* iPhone, desktop */ }
}

/** Phones play sideways. Held upright in the room, this asks to turn it (the game keeps running behind it). */
export function watchOrientation() {
  const box = $('#rotate');
  const check = () => {
    const show = isPhone() && document.documentElement.classList.contains('in-room') && window.innerHeight > window.innerWidth;
    box.classList.toggle('hidden', !show);
  };
  ['resize', 'orientationchange'].forEach((e) => window.addEventListener(e, () => { check(); setTimeout(check, 300); }));
  check();
  return check;
}

// ---------------- tap to start ----------------
/** After joining: the first tap unlocks sound (needed on iPhone), fullscreen and landscape. */
export function tapToStart({ ready, onStart }) {
  const box = $('#tap-start');
  box.classList.remove('hidden');
  const label = box.querySelector('b');
  const wait = setInterval(() => { if (ready()) { clearInterval(wait); label.textContent = 'Tap to start'; box.classList.add('ready'); } }, 150);
  box.onclick = () => {
    clearInterval(wait);
    box.onclick = null;
    onStart();
    goFullscreen();
    keepAwake(true);
    box.classList.add('hidden');
  };
}

// ---------------- keep the screen on ----------------
let wanted = false;
let lock = null;
let video = null;
export async function keepAwake(on) {
  wanted = on;
  if (!on) {
    if (lock) lock.release().catch(() => {});
    if (video) video.pause();
    lock = null;
    return;
  }
  if (navigator.wakeLock) {
    try { lock = await navigator.wakeLock.request('screen'); return; } catch { /* fall through */ }
  }
  fallbackVideo();
}
/** Browsers without the Wake Lock API: a tiny silent video keeps the screen on while it plays. */
function fallbackVideo() {
  if (!isMobile() || !HTMLCanvasElement.prototype.captureStream) return;
  if (!video) {
    const c = document.createElement('canvas');
    c.width = c.height = 2;
    const g = c.getContext('2d');
    video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = c.captureStream(1);
    setInterval(() => { if (!video.paused) g.fillRect(0, 0, 1, 1); }, 1000);
  }
  video.play().catch(() => {});
}

// ---------------- background and back ----------------
/** onHide() when the app goes to the background, onShow(msAway) when it's back. */
export function watchVisibility({ onHide, onShow }) {
  let since = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { since = performance.now(); onHide(); return; }
    if (wanted) keepAwake(true);
    onShow(performance.now() - since);
  });
}
