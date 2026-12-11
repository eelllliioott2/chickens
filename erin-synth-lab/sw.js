/* Tiny offline cache — only used when the app is served over http(s).
 * (file:// and Capacitor already have everything locally.)
 * Bump CACHE when you change files so tablets pick up the new version. */
const CACHE = 'synth-lab-v1';
const FILES = ['./', 'index.html', 'css/app.css', 'js/audio.js', 'js/fm1.js', 'js/lessons.js',
  'js/progress.js', 'js/midi.js', 'js/app.js', 'manifest.webmanifest'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) =>
  Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request))));
