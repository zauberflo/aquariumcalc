// Offline-Betrieb: Netz zuerst (damit Updates sofort ankommen), sonst Cache.
const CACHE = 'aquacalc-v41';
const FILES = ['./', 'style.css', 'datenschutz.html', 'privacy.html', 'manifest.webmanifest', 'manifest.en.webmanifest', 'icons/icon-32.png', 'icons/icon-180.png', 'icons/icon-192.png',
  'icons/icon-512.png', ...['account', 'account-ui', 'app', 'calc', 'chart', 'cloud', 'crypt', 'devices', 'direct', 'dosing', 'drive', 'en', 'exif', 'feed', 'firebase-config', 'help', 'help.en', 'i18n', 'icp', 'layout', 'legacy', 'lights', 'photos', 'push', 'reef', 'sheet', 'species', 'species-pictures', 'species.en', 'store', 'tanks', 'tools', 'viewer', 'webpush'].map((f) => `js/${f}.js`)];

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
    // pdf.js und die Bilder der Arten ändern sich nie: beim ersten Gebrauch laden, danach aus dem Cache
    if (/\/(vendor|species)\//.test(e.request.url)) {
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

// Mitteilungen über fällige Aufgaben, verschickt von push-service/
self.addEventListener('push', (e) => {
  if (e.notification) return; // iOS ab 18.4 zeigt sie selbst an
  let n = {};
  const german = /^de/i.test(self.navigator.language);
  try { n = e.data.json().notification ?? {}; } catch { /* unlesbar: allgemein melden, iOS verlangt immer eine Anzeige */ }
  e.waitUntil(self.registration.showNotification(n.title || 'AquaCalc', {
    body: n.body || (german ? 'Eine Aufgabe ist fällig.' : 'A task is due.'), lang: n.lang || (german ? 'de' : 'en'), icon: 'icons/icon-192.png', data: { url: n.navigate },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { scope } = self.registration;
  const url = e.notification.data?.url?.startsWith(scope) ? e.notification.data.url : scope;
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window' })).find((c) => c.url.startsWith(scope));
    if (!open) return self.clients.openWindow(url);
    await open.focus().catch(() => {});
    open.postMessage({ open: url }); // nicht neu laden, damit offene Eingaben bleiben
  })());
});
