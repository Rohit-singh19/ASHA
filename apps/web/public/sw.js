/* ASHA Saathi service worker: keeps the app usable with no network (docs/adr/0002).
 *  - app shell and hashed assets: cached as they are used, served cache-first
 *  - /vad (Silero model, worklet, ONNX Runtime) and /audio (prompt packs): cache-first
 *  - navigation: network first, falling back to the cached shell so /asha opens offline
 *  - /api: never cached here; the app keeps its own data in IndexedDB
 */
const VERSION = 'v1';
const SHELL = `asha-shell-${VERSION}`;
const VOICE = `asha-voice-${VERSION}`;
const KEEP = [SHELL, VOICE];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll(['/', '/manifest.webmanifest', '/icon.svg']))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(names.filter((n) => !KEEP.includes(n)).map((n) => caches.delete(n))),
      )
      .then(() => self.clients.claim()),
  );
});

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  // Only keep complete, successful responses (a 206 partial or an error page must not stick).
  if (res.ok && res.status === 200) cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/metrics') return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          if (res.ok) caches.open(SHELL).then((c) => c.put('/', copy));
          return res;
        })
        .catch(async () => (await caches.match('/')) || Response.error()),
    );
    return;
  }
  if (url.pathname.startsWith('/vad/') || url.pathname.startsWith('/audio/')) {
    event.respondWith(cacheFirst(request, VOICE).catch(() => Response.error()));
    return;
  }
  if (url.pathname.startsWith('/assets/') || /\.(svg|webmanifest|css|js)$/.test(url.pathname)) {
    event.respondWith(cacheFirst(request, SHELL).catch(() => Response.error()));
  }
});

// The app asks us to download the voice files ahead of time, on Wi-Fi only (it checks).
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'prefetch-voice' && Array.isArray(event.data.urls)) {
    event.waitUntil(
      caches
        .open(VOICE)
        .then((c) => c.addAll(event.data.urls))
        .catch(() => {}),
    );
  }
});
