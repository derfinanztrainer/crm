/*
 * Service Worker: macht die App offline startfähig.
 * Strategie "Netz zuerst": Updates kommen sofort an, ohne Netz wird die zuletzt geladene Version genutzt.
 * Dabei wird der Browser-Cache übergangen (GitHub Pages lässt Dateien sonst bis zu 10 Minuten veraltet im Cache).
 * Anfragen an Dropbox (andere Domain) werden nie zwischengespeichert – Kundendaten landen nicht im Cache.
 */
const CACHE = 'crm-v28';
const CORE = ['./', './index.html', './css/app.css', './js/storage.js', './js/brain.js', './js/erkennung.js', './js/ai.js', './js/app.js',
  './manifest.webmanifest', './mobil.html', './mobil.webmanifest', './icons/icon-192.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  // immer beim Server nachfragen (no-cache = nur bei Änderung neu laden)
  const fresh = req.mode === 'navigate' ? fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(req, { cache: 'no-cache' });
  e.respondWith(
    fresh
      .then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match(req.mode === 'navigate' && req.url.includes('mobil') ? './mobil.html' : './index.html')))
  );
});
