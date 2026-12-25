// HOTSPOT Service Worker v3.6.0 — PWA shell
//
// Chrome, Edge and Android install a PWA only when a service worker with a
// fetch handler is registered and controlling the page. This worker is
// network-first: the hunt needs a live connection, and the cache is only a
// fallback if the network fails outright. Cache keys include the request URL
// so a versioned asset cannot be served as a different build.
const VERSION = 'v3.6.0';
const CACHE_NAME = 'hotspot-' + VERSION;
const SHELL = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon-180.png',
  '/favicon-32.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

// The pinned libraries and fonts the page loads from CDNs: the scripts carry
// a fixed version in their path and the font files never change, so a cached
// copy is always the one asked for. Nothing live is on this list: the
// database, PeerJS signalling and map tiles are never touched.
function isPinnedLibrary(url) {
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') return true;
  if (url.hostname === 'unpkg.com' || url.hostname === 'cdn.jsdelivr.net') return /@\d/.test(url.pathname);
  if (url.hostname === 'www.gstatic.com') return url.pathname.startsWith('/firebasejs/');
  return false;
}

function offlineFallback(req) {
  return caches.match(req).then((cached) => {
    if (cached) return cached;
    if (req.mode === 'navigate') return caches.match('/index.html').then((page) => page || caches.match('/'));
    return new Response('', { status: 503, statusText: 'Offline' });
  }).then((res) => res || new Response('', { status: 503, statusText: 'Offline' }));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;

  // Only same-origin GETs and the pinned libraries above.
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  const sameOrigin = url.origin === self.location.origin;
  const library = !sameOrigin && isPinnedLibrary(url);
  if (!sameOrigin && !library) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        // Cache under the full URL including its ?v= query, so a hit can only
        // ever be the exact build that asked for it. A library script loaded
        // by a plain <script> tag comes back opaque (no status to read); it
        // is kept too, and only ever used when the network fails outright.
        if (res && (res.ok || (library && res.type === 'opaque'))) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => offlineFallback(req))
  );
});
