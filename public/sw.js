/* eslint-disable no-restricted-globals */
// Yalla Center PWA Service Worker (OpenNext / Cloudflare Workers compatible)
// Security rule: Cache ONLY static UI assets (JS/CSS/brand/fonts). NEVER cache /api/*, Firestore, Auth, or portal HTML.

const UI_CACHE_NAME = 'yc-ui-shell-v1';
const STATIC_ASSET_PREFIXES = ['/_next/static/', '/brand/'];
const STATIC_EXACT_PATHS = ['/manifest.json', '/manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(UI_CACHE_NAME).then((cache) => cache.addAll(['/brand/yalla-center-icon.png']).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== UI_CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'YC_CLEAR_CACHE') {
    caches.delete(UI_CACHE_NAME).catch(() => {});
  }
});

function isCacheableUiRequest(url) {
  if (url.origin !== self.location.origin) {
    return url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  }
  const { pathname } = url;
  if (pathname.startsWith('/api/')) return false;
  if (STATIC_EXACT_PATHS.includes(pathname)) return true;
  return STATIC_ASSET_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Never intercept API, Auth, Firestore, or portal HTML navigations
  if (!isCacheableUiRequest(url)) return;

  event.respondWith(
    caches.open(UI_CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request);
      if (cached) {
        // Revalidate in background
        fetch(request)
          .then((fresh) => {
            if (fresh && fresh.ok) cache.put(request, fresh.clone()).catch(() => {});
          })
          .catch(() => {});
        return cached;
      }

      const response = await fetch(request);
      if (response && response.ok) {
        cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    })
  );
});
