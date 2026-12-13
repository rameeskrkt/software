const CACHE_NAME = "barkuva-storefront-v4";
const SHELL_URLS = ["/", "/manifest.webmanifest", "/favicon.svg", "/icon-192.png", "/icon-512.png"];

async function discoverAppAssets() {
  const discovered = new Set(SHELL_URLS);
  try {
    const res = await fetch("/", { cache: "no-cache" });
    if (res && res.ok) {
      const html = await res.text();
      const assetMatches = html.match(/\/assets\/[^"'\s>]+/g) || [];
      for (const assetUrl of assetMatches) {
        discovered.add(assetUrl);
      }
      // Also inspect main JS bundle for imported static assets (e.g. QR image)
      const jsUrls = assetMatches.filter((u) => u.endsWith(".js"));
      for (const jsUrl of jsUrls) {
        try {
          const jsRes = await fetch(jsUrl, { cache: "no-cache" });
          if (jsRes && jsRes.ok) {
            const jsText = await jsRes.text();
            const embeddedAssets =
              jsText.match(/\/assets\/[^"'\s`\\]+\.(?:png|jpg|jpeg|webp|svg|woff2?)/g) || [];
            for (const item of embeddedAssets) {
              discovered.add(item);
            }
          }
        } catch {
        }
      }
    }
  } catch {
  }
  return Array.from(discovered);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        const urls = await discoverAppAssets();
        await Promise.all(
          urls.map((url) =>
            cache.add(url).catch(() => {
            })
          )
        );
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (
    url.origin === self.location.origin &&
    (url.pathname.startsWith("/api/") ||
      url.pathname === "/admin" ||
      url.pathname.startsWith("/admin/") ||
      url.pathname === "/backend" ||
      url.pathname.startsWith("/backend/"))
  ) {
    return;
  }

  // Network-first for HTML page navigations, falling back to cached shell when offline.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put("/", copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match("/").then((cached) => cached || caches.match("/index.html")))
    );
    return;
  }

  const isSameOriginAsset = url.origin === self.location.origin;
  const isGoogleFont =
    url.origin === "https://fonts.googleapis.com" || url.origin === "https://fonts.gstatic.com";

  if (!isSameOriginAsset && !isGoogleFont) return;

  // Cache-first for hashed Vite assets & icons, stale-while-revalidate for fonts
  event.respondWith(
    caches.match(req).then((cached) => {
      const networkFetch = fetch(req)
        .then((res) => {
          if (res && (res.ok || res.type === "opaque")) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
