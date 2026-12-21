// ZOONIE Offline Mobile & Desktop PWA Service Worker (Airplane Mode Ready)
const CACHE_NAME = "zoonie-shell-v2";
const PRECACHE_URLS = [
  "/",
  "/download",
  "/welcome",
  "/chat",
  "/login",
  "/signup",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/zoonie-logo-dark.png",
  "/zoonie-logo-light.png",
  "/zoonie-mark-dark.png",
  "/zoonie-mark-light.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Never intercept local backend API or external HuggingFace model weight streaming
  if (url.port === "8765" || url.pathname.startsWith("/api/") || url.origin !== self.location.origin) {
    return;
  }

  // Cache-first for immutable Next.js static JS/CSS chunks so Airplane Mode boots instantly
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  // Network-first with full offline fallback for pages
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match("/chat") || caches.match("/")))
  );
});
