const CACHE_PREFIX = "myshift-sajat-pwa-";
const CACHE_VERSION = "v124";
const APP_CACHE = CACHE_PREFIX + CACHE_VERSION;
const APP_SHELL = ["./", "./index.html", "./manifest.webmanifest", "./myshift-icon.svg", "./myshift-logo.svg", "./myshift-loading.svg", "../shared/runtime.js", "../shared/dom.js", "../shared/date.js", "../shared/work-entry-utils.js", "./migration-lifecycle.js", "./cloud-sync-lifecycle.js", "./cloud-sync-engine.js", "./indexeddb-migration.js", "./migration-coordinator.js", "./indexeddb-copy-engine.js", "./owner-storage.js", "./owner-storage-session.js", "./owner-storage-bridge.js", "./owner-cloud-routing.js", "./personal-shell.js", "./personal-app-boundary.css", "./personal-typography.css", "./personal-navigation.css", "./personal-header-workspace.css", "./personal-header-notifications.css",  "./personal-data-utils.js", "./personal-time-utils.js", "./wage-history.js", "./wage-accounting.js", "./personal-calendar-utils.js", "./personal-file-utils.js", "./personal-work-utils.js", "./personal-dashboard-utils.js", "./personal-qr.js", "./qr.html", "./personal-bootstrap.js", "./personal-access-gate.js", "./personal-app-lock.js", "./personal-migration-panel.js", "./project-work-location.css"];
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
  const scopeUrl = new URL(self.registration.scope);
  const sharedPath = new URL("../shared/", scopeUrl).pathname;
  const isAppRequest = url.origin === scopeUrl.origin && url.pathname.startsWith(scopeUrl.pathname);
  const isSharedRequest = url.origin === scopeUrl.origin && url.pathname.startsWith(sharedPath);
  if (request.mode === "navigate") {
    if (!isAppRequest) return;
    event.respondWith(fetch(request).then(response => {
      if (response && response.ok) caches.open(APP_CACHE).then(cache => cache.put("./index.html", response.clone()));
      return response;
    }).catch(() => caches.open(APP_CACHE).then(cache => cache.match(new URL("./index.html", self.registration.scope).href).then(cached => cached || cache.match(new URL("./", self.registration.scope).href)))));
    return;
  }
  if (isAppRequest || isSharedRequest) {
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

self.addEventListener("push",event=>{let p={};try{p=event.data?event.data.json():{};}catch(_){}event.waitUntil(self.registration.showNotification(String(p.title||"MYSHIFT"),{body:String(p.body||"Új értesítés"),icon:"./myshift-icon.svg",badge:"./myshift-icon.svg",tag:String(p.tag||"myshift-sajat"),renotify:false,data:{url:String(p.url||"./index.html")}}));});
self.addEventListener("notificationclick",event=>{event.notification.close();const target=new URL(event.notification.data?.url||"./index.html",self.registration.scope),scope=new URL(self.registration.scope);if(target.origin!==scope.origin||!target.pathname.startsWith(scope.pathname))return;event.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(list=>{for(const c of list){if(new URL(c.url).origin===target.origin)return c.navigate(target.href).then(()=>c.focus());}return self.clients.openWindow(target.href);}));});
