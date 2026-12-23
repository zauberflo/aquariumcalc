// Offline-Betrieb: Netz zuerst (damit Updates sofort ankommen), sonst Cache.
const CACHE = 'aquacalc-v10';
const FILES = ['./', 'style.css', 'manifest.webmanifest', 'icons/icon-32.png', 'icons/icon-180.png', 'icons/icon-192.png',
  'icons/icon-512.png', ...['app', 'calc', 'chart', 'exif', 'gas', 'icp', 'legacy', 'photos', 'reef', 'species', 'store', 'sync', 'tanks', 'tools', 'viewer'].map((f) => `js/${f}.js`)];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  // Auf github.io teilen sich mehrere Apps den Speicher – nur eigene alte Caches löschen.
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('aquacalc-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // pdf.js ist groß und ändert sich nie: beim ersten Gebrauch laden, danach aus dem Cache
    if (e.request.url.includes('/vendor/')) {
      const hit = await cache.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    }
    try {
      const res = await fetch(e.request, { cache: 'no-cache', signal: AbortSignal.timeout(4000) });
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    } catch {
      return (await cache.match(e.request, { ignoreSearch: true })) ?? Response.error();
    }
  })());
});
