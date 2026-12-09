const scope = self.registration.scope;
const prefix = 'flexrep:' + scope + ':';
const cacheName = prefix + '4.0.0-6';
const asset = path => new URL(path, scope).href;
const shell = [
  './index.html', './google-callback.html', './style.css', './manifest.webmanifest', './firebase-config.js', './esercizi.xlsx',
  './modello-scheda.xlsx',
  './assets/chevron.svg', './assets/icon.svg', './assets/icon-192.png', './assets/icon-512.png', './assets/icon-maskable.png',
  './js/theme.js', './js/app.js', './js/views.js', './js/plan.js', './js/records.js', './js/storage.js',
  './js/routine.js', './js/routine-editor.js', './js/routine-download.js', './js/series.js',
  './js/excel.js', './js/cloud.js', './js/firebase-session.js', './js/google-signin.js', './js/google-callback.js',
  './vendor/xlsx.mini.min.js',
  './vendor/firebase-app.js', './vendor/firebase-auth.js', './vendor/firebase-firestore.js',
].map(asset);
const fresh = new Set([asset('./esercizi.xlsx'), asset('./firebase-config.js')]);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(shell.map(url => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(prefix) && name !== cacheName).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function respond(request, url) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(url);
  if (cached && !fresh.has(url)) return cached;
  const controller = new AbortController();
  const timer = cached ? setTimeout(() => controller.abort(), 3500) : null;
  try {
    const response = await fetch(request, { signal: controller.signal });
    if (response.ok && response.type === 'basic') {
      await cache.put(url, response.clone()).catch(() => {});
      return response;
    }
    return cached ?? response;
  } catch {
    return cached ?? new Response('FlexRep non disponibile offline.', { status: 503 });
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  const url = new URL(request.url);
  const resource = url.origin + url.pathname;
  if (request.mode === 'navigate' && (resource === scope || resource === asset('./index.html'))) {
    event.respondWith(respond(new Request(asset('./index.html')), asset('./index.html')));
  } else if (shell.includes(resource)) {
    event.respondWith(respond(request, resource));
  }
});
