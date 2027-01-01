// Cache the app on the device so it starts quickly even on slow connections. The server prepends
// `version`, `files` and `appPage` to this script in app.js.
const PREFIX = 'schluckspecht-';
const CACHE = PREFIX + version;

// Install only after all files have loaded successfully. Otherwise keep the old version.
self.addEventListener('install', (event) => {
  const fresh = files.map((file) => new Request(file, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(fresh)));
});

// Open tabs need the files matching their current version. Activate the new worker only when a page
// requests it immediately before reloading. See update.js.
self.addEventListener('message', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  const clean = async () => {
    const old = (await caches.keys()).filter((name) => name.startsWith(PREFIX) && name !== CACHE);
    await Promise.all(old.map((name) => caches.delete(name)));
  };
  event.waitUntil(Promise.all([self.clients.claim(), clean()]));
});

// Always fetch prices from the server and map tiles from OpenStreetMap.
self.addEventListener('fetch', (event) => {
  const { origin, pathname } = new URL(event.request.url);
  const file = appPage.test(pathname) ? '/' : pathname;
  if (origin !== location.origin || event.request.method !== 'GET' || !files.includes(file)) return;
  const stored = async () => (await (await caches.open(CACHE)).match(file)) ?? fetch(event.request);
  event.respondWith(stored());
});
