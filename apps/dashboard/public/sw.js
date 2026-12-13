// Coquille de l'application hors ligne. Les données (API) ne sont JAMAIS mises en cache.
const CACHE = "admin-v1";
const BASE = new URL("./", self.location).pathname;

self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.add(BASE))); self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return;
  if (e.request.mode === "navigate") {
    e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); void caches.open(CACHE).then((c) => c.put(BASE, copy)); } return r; }).catch(() => caches.match(BASE)));
    return;
  }
  if (url.pathname.startsWith(BASE + "assets/")) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); void caches.open(CACHE).then((c) => c.put(e.request, copy)); } return r; })));
  }
});

// Notifications push
self.addEventListener("push", (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch { /* charge illisible */ }
  e.waitUntil(self.registration.showNotification(data.title || "Nouvelle notification", { body: data.body || "", icon: BASE + "icon-192.png", badge: BASE + "icon-192.png" }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => new URL(c.url).pathname.startsWith(BASE));
    return open ? open.focus() : self.clients.openWindow(BASE + "notifications");
  }));
});
