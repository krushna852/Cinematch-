/* CineMatch AI service worker. Hand-written on purpose (no Workbox/Serwist dependency; their Next 16 / Turbopack
 * compatibility was not evaluated). Safe-cache rules:
 *   - NEVER touches /api/*, non-GET requests, or any other origin except TMDB poster images.
 *   - HTML navigations are network-first and are NOT stored (they can be personalised); when offline, the
 *     pre-cached /offline page is shown.
 *   - Only public, content-hashed or static assets are cached: /_next/static/*, /icons/*, TMDB images (bounded).
 */
const VERSION = "v1";
const STATIC = `cm-static-${VERSION}`;
const IMAGES = `cm-images-${VERSION}`;
const OFFLINE_URL = "/offline";
const MAX_IMAGES = 120;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC)
      .then((c) => c.addAll([OFFLINE_URL, "/icons/icon-192.png", "/icons/icon-512.png"]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("cm-") && k !== STATIC && k !== IMAGES).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith("/api/")) return; // private/dynamic data: always the network, never a shared cache
    if (req.mode === "navigate") {
      event.respondWith(fetch(req).catch(() => caches.match(OFFLINE_URL).then((r) => r || Response.error())));
      return;
    }
    if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
      event.respondWith(
        caches.match(req).then(
          (hit) =>
            hit ||
            fetch(req).then((res) => {
              if (res.ok) {
                const copy = res.clone();
                caches.open(STATIC).then((c) => c.put(req, copy));
              }
              return res;
            }),
        ),
      );
    }
    return;
  }

  if (url.hostname === "image.tmdb.org" && url.pathname.startsWith("/t/p/")) {
    event.respondWith(
      caches.open(IMAGES).then(async (cache) => {
        const hit = await cache.match(req);
        const network = fetch(req)
          .then((res) => {
            // opaque (no-cors) image responses have status 0; both opaque and ok images are safe public content
            if (res.ok || res.type === "opaque") {
              cache.put(req, res.clone()).then(() => trim(IMAGES, MAX_IMAGES));
            }
            return res;
          })
          .catch(() => hit || Response.error());
        return hit || network;
      }),
    );
  }
});
