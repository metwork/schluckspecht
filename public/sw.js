// Hält eine Kopie der App auf dem Gerät. So startet sie sofort, auch bei schlechtem
// Netz. `version`, `files` und `appPage` stellt der Server diesem Skript voran, siehe app.js.
const PREFIX = 'schluckspecht-';
const CACHE = PREFIX + version;

// Zum Installieren müssen alle Dateien da sein, sonst bleibt es bei der alten Version.
self.addEventListener('install', (event) => {
  const fresh = files.map((file) => new Request(file, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(fresh)));
});

// Eine offene Seite braucht die Dateien ihrer eigenen Version. Darum übernimmt eine neue
// erst, wenn die Seite darum bittet, um sich gleich danach neu zu laden, siehe update.js.
self.addEventListener('message', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  const clean = async () => {
    const old = (await caches.keys()).filter((name) => name.startsWith(PREFIX) && name !== CACHE);
    await Promise.all(old.map((name) => caches.delete(name)));
  };
  event.waitUntil(Promise.all([self.clients.claim(), clean()]));
});

// Preise kommen immer vom Server, Kartenkacheln von OpenStreetMap.
self.addEventListener('fetch', (event) => {
  const { origin, pathname } = new URL(event.request.url);
  const file = appPage.test(pathname) ? '/' : pathname;
  if (origin !== location.origin || event.request.method !== 'GET' || !files.includes(file)) return;
  const stored = async () => (await (await caches.open(CACHE)).match(file)) ?? fetch(event.request);
  event.respondWith(stored());
});
