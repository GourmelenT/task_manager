/* Permet d'ouvrir l'application sans connexion.
   Réseau d'abord : une nouvelle version mise en ligne est prise tout de suite. */
const CACHE = 'taches-1';
const FILES = ['./', 'index.html', 'style.css', 'core.js', 'script.js', 'manifest.webmanifest', 'img/icon.svg', 'img/icon-192.png',
  'fonts/atkinson-hyperlegible-next-latin-wght-normal.woff2', 'fonts/playwrite-fr-moderne-fallback-wght-normal.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
// Ne touche qu'à ses propres caches : d'autres applications peuvent partager le même domaine.
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('taches-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(CACHE).then(x => x.put(e.request, c))); } return r; })
    .catch(() => caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || (e.request.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(l => l[0] ? l[0].focus() : self.clients.openWindow('./')));
});
