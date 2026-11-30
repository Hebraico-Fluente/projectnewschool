/* Offline shell for the installed app. Static files of /app/ are served
   from cache and refreshed in the background; the API is never cached — a
   notebook always comes from the server (and typed text has its own queue). */
const CACHE = 'ns-app-v4';
const SHELL = ['./', './index.html', './app.css', './api.js', './dom.js', './router.js', './login.js', './notebook.js',
  './autosave.js', './session.js', './student.js', './teacher.js', './admin.js', './present.js', './homework.js', './manifest.webmanifest', './icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith('/app/')) return;
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
