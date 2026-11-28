const version = 'prime8pixels-public-__BUILD__';
const publicPages = ['/', '/studio', '/modules', '/demos', '/factory', '/regions', '/af/', '/af/studio', '/af/modules', '/af/demos', '/af/factory', '/af/regions'];
const assets = ['/i18n.js', '/style.css', '/app.js', '/pricing.mjs', '/studio.css', '/studio.js', '/mascot.webp',
  '/opportunity.js', '/opportunity-model.mjs', '/pwa.js', '/factory.js', '/factory-model.mjs', '/demos.mjs', '/demos-page.js',
  '/launch.css', '/manifest.webmanifest', '/app-icon-192.png', '/app-icon-512.png', '/favicon.ico'];
const safePaths = new Set([...publicPages, ...assets]);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(version).then(cache => cache.addAll([...publicPages, ...assets])));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('prime8pixels-public-') && key !== version) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.search ||
      request.headers.has('Authorization') || !safePaths.has(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(version);
    if (request.mode !== 'navigate') {
      const cached = await cache.match(url.pathname);
      if (cached) return cached;
    }
    try { return await fetch(request); }
    catch {
      return (await cache.match(url.pathname)) ?? new Response('Offline', { status: 503 });
    }
  })());
});
