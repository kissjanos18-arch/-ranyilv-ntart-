const CACHE_PREFIX = "myshift-sajat-pwa-";
const CACHE_VERSION = "v71";
const APP_CACHE = CACHE_PREFIX + CACHE_VERSION;
const APP_SHELL = ["./", "./index.html", "./manifest.webmanifest", "./myshift-icon.svg", "./myshift-logo.svg", "./myshift-loading.svg", "../shared/runtime.js", "../shared/dom.js", "../shared/date.js", "../shared/work-entry-utils.js", "../shared/company-invitation-utils.js", "../shared/company-membership-policy.js", "./migration-lifecycle.js", "./cloud-sync-lifecycle.js", "./cloud-sync-engine.js", "./indexeddb-migration.js", "./owner-storage.js", "./owner-storage-session.js", "./owner-storage-bridge.js", "./owner-cloud-routing.js", "./personal-shell.js", "./personal-app-boundary.css", "./personal-typography.css", "./personal-navigation.css", "./personal-header-workspace.css", "./personal-header-notifications.css", "./personal-platform-admin.css", "./personal-data-utils.js", "./personal-time-utils.js", "./personal-calendar-utils.js", "./personal-file-utils.js", "./personal-work-utils.js", "./personal-dashboard-utils.js", "./personal-company-utils.js", "./personal-bootstrap.js", "./personal-app-lock.js"];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(APP_CACHE).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== APP_CACHE).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.hostname.endsWith(".supabase.co")) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then(response => {
      if (response && response.ok) caches.open(APP_CACHE).then(cache => cache.put("./index.html", response.clone()));
      return response;
    }).catch(() => caches.open(APP_CACHE).then(cache => cache.match(new URL("./index.html", self.registration.scope).href).then(cached => cached || cache.match(new URL("./", self.registration.scope).href)))));
    return;
  }
  if (url.origin === self.location.origin) {
    event.respondWith(caches.open(APP_CACHE).then(cache => cache.match(request)).then(cached => cached || fetch(request).then(response => {
      if (response && response.ok) caches.open(APP_CACHE).then(cache => cache.put(request, response.clone()));
      return response;
    })));
    return;
  }
  if (url.hostname === "unpkg.com" || url.hostname === "cdn.jsdelivr.net") {
    event.respondWith(fetch(request).then(response => {
      if (response && (response.ok || response.type === "opaque")) caches.open(APP_CACHE).then(cache => cache.put(request, response.clone()));
      return response;
    }).catch(() => caches.open(APP_CACHE).then(cache => cache.match(request))));
  }
});
