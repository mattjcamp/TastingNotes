// Service worker source. ./route.ts puts `const CONFIG = {...}` above this.
//
// The whole app is static files; the notes live in the browser's own database.
// So each build is downloaded in full and then served from that copy, online or
// off. A new build waits until the person accepts it (components/ServiceWorker),
// so one visit never mixes files from two builds.
const CACHE = `app-${CONFIG.version}`;
const PAGES = new Set(CONFIG.pages);
const ASSETS = new Set(CONFIG.assets);

// Next.js asks for a page's data, rather than its HTML, when a link is tapped.
const dataKey = (path) => `${path}?data`;

async function download(cache, url, key, headers) {
  const res = await fetch(url, { cache: "reload", headers });
  if (!res.ok || res.redirected) throw new Error(`${url}: ${res.status}`);
  await cache.put(key, res);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await Promise.all([
        ...CONFIG.assets.map((url) => download(cache, url, url)),
        ...CONFIG.pages.map((url) => download(cache, url, url)),
        ...CONFIG.pages.map((url) => download(cache, url, dataKey(url), { RSC: "1" })),
      ]);
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "use-new-version") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  let key = null;
  if (ASSETS.has(url.pathname)) key = url.pathname;
  else if (PAGES.has(url.pathname)) {
    if (request.headers.get("RSC") === "1") key = dataKey(url.pathname);
    else if (request.mode === "navigate") key = url.pathname;
  }
  if (!key) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(key, { ignoreVary: true });
      if (!hit) return fetch(request);
      // A copy, so the page sees the address it asked for (with its ?id=…)
      // rather than the one this was downloaded from.
      return new Response(hit.body, { status: hit.status, headers: hit.headers });
    })(),
  );
});
