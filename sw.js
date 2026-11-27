/*
 * Service Worker: macht die App offline startfähig.
 * Strategie "Netz zuerst": Updates kommen sofort an, ohne Netz wird die zuletzt geladene Version genutzt.
 * Anfragen an Dropbox (andere Domain) werden nie zwischengespeichert – Kundendaten landen nicht im Cache.
 */
const CACHE = 'crm-v26';
const CORE = ['./', './index.html', './css/app.css', './js/storage.js', './js/brain.js', './js/erkennung.js', './js/ai.js', './js/app.js',
  './manifest.webmanifest', './mobil.html', './mobil.webmanifest', './icons/icon-192.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('./index.html')))
  );
});
