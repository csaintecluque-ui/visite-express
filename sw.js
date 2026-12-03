/* Service worker : met l'appli en cache pour qu'elle fonctionne hors ligne.
   Changer VERSION à chaque mise en ligne pour forcer la mise à jour. */
const VERSION = 'visite-express-v1.1.1';
const FICHIERS = [
  './', './index.html', './manifest.webmanifest', './css/app.css?v=1.1.1', './css/visite.css?v=1.1.1',
  './js/core.js?v=1.1.1', './js/visites.js?v=1.1.1', './js/capture.js?v=1.1.1', './js/photo.js?v=1.1.1',
  './js/annotation.js?v=1.1.1', './js/plans.js?v=1.1.1', './js/carte.js?v=1.1.1',
  './js/batiment.js?v=1.1.1', './js/cloture.js?v=1.1.1',
  './lib/jszip.min.js', './lib/jspdf.umd.min.js', './lib/pdf.min.js', './lib/pdf.worker.min.js',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((cles) => Promise.all(cles.filter((k) => k.startsWith('visite-express') && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: url.pathname.endsWith('/') }).then((r) => r || fetch(e.request).then((rep) => {
    if (rep.ok) { const copie = rep.clone(); caches.open(VERSION).then((c) => c.put(e.request, copie)); }
    return rep;
  }).catch(() => caches.match('./index.html'))));
});
