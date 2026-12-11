const CACHE_PREFIX = "myshift-pwa-";
const CACHE_VERSION = "v10";
const APP_CACHE = CACHE_PREFIX + CACHE_VERSION;
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./myshift-icon.svg",
  "./myshift-logo.svg",
  "./myshift-loading.svg"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(APP_CACHE)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== APP_CACHE)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // A régi, gyökér-scope PWA nem kezelheti az új, önálló alkalmazások útvonalait.
  // Ezek saját, szűkebb scope-ú Service Workerrel és külön cache-névtérrel működnek.
  if (url.origin === self.location.origin) {
    const standaloneAppPaths = ["apps/sajat/", "apps/ceges/", "apps/kozponti/"]
      .map(path => new URL(path, self.registration.scope).pathname);
    if (standaloneAppPaths.some(path =>
      url.pathname === path.slice(0, -1) || url.pathname.startsWith(path)
    )) return;
  }

  // Supabase adatforgalmat soha nem tárolunk a Service Worker cache-ben.
  if (url.hostname.endsWith(".supabase.co")) return;

  // Az alkalmazás megnyitása hálózatról frissül, kapcsolat nélkül a mentett verzió jön.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(APP_CACHE).then(cache => cache.put("./index.html", copy));
          }
          return response;
        })
        .catch(() => caches.match("./index.html").then(cached => cached || caches.match("./")))
    );
    return;
  }

  // Saját alkalmazásfájlok: cache first, hogy internet nélkül is betöltődjenek.
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request).then(cached => {
        if (cached) return cached;
        return fetch(request).then(response => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(APP_CACHE).then(cache => cache.put(request, copy));
          }
          return response;
        });
      })
    );
    return;
  }

  // Külső könyvtárak (pl. térkép és Supabase kliens): online frissítés,
  // offline esetben az előzőleg betöltött példány használata.
  if (url.hostname === "unpkg.com" || url.hostname === "cdn.jsdelivr.net") {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response && (response.ok || response.type === "opaque")) {
            const copy = response.clone();
            caches.open(APP_CACHE).then(cache => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
  }
});
