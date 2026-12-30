/*
 * MITROPOLY service worker (served by server/shell.js, which fills in the version and file list).
 * Keeps the app shell and Three.js on the phone, so the game opens fast; without a connection the
 * player gets the "No connection" page. Game traffic (/socket.io, /api) never goes through here.
 */
const CACHE = 'mitropoly-__VERSION__';
const FONTS = 'mitropoly-fonts';
const FILES = __FILES__;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(FILES.map((url) => new Request(url, { cache: 'no-cache' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith('mitropoly-') && n !== CACHE && n !== FONTS).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') { e.respondWith(font(request)); return; }
  if (url.origin !== location.origin || url.pathname.startsWith('/api') || url.pathname.startsWith('/health')) return;
  if (request.mode === 'navigate') { e.respondWith(page(request)); return; }
  if (url.pathname.startsWith('/socket.io/') && !url.pathname.endsWith('.js')) return;
  e.respondWith(asset(request));
});

/** Pages: the network first (the lobby needs a connection anyway), then the "No connection" screen. */
async function page(request) {
  try { return await fetch(request); } catch { return (await caches.match('/offline.html')) || Response.error(); }
}

/** Scripts, styles, icons: from this version's cache, otherwise the network. */
async function asset(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.status === 200) cache.put(request, res.clone());
  return res;
}

async function font(request) {
  const cache = await caches.open(FONTS);
  const hit = await cache.match(request);
  if (hit) return hit;
  try {
    const res = await fetch(request);
    if (res.ok || res.type === 'opaque') cache.put(request, res.clone());
    return res;
  } catch { return Response.error(); }
}
