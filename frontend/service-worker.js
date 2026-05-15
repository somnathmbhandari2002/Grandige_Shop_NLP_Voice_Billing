const CACHE_NAME = "grandige-angadi-v5";
const APP_SHELL = [
  "/",
  "/billing",
  "/branch-dashboard",
  "/branch-portal",
  "/products",
  "/sales",
  "/static/css/style.css",
  "/static/js/app.js",
  "/static/js/offline-store.js",
  "/static/js/voice-input.js",
  "/static/js/billing.js",
  "/static/js/branch-dashboard.js",
  "/manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        if (cached) return cached;
        if (event.request.mode === "navigate") {
          return caches.match("/billing");
        }
        throw new Error("Offline and resource not cached");
      })
  );
});
