// Service worker: lets the installed app open and play offline.
// The file list comes from sw-files.js (written by `npm run sw`, see scripts/build-sw.js).
//
// - Pictures, sounds, fonts, libraries: kept on the phone, fetched again only when their contents change.
// - Code and content (HTML, JS, CSS, JSON): always asked from the network first (4 s), so fixes reach him at
//   once; the saved copy is used when offline. That way even a forgotten `npm run sw` can't freeze old text.
// - Map tiles: saved as they are seen. The time check (timeapi.io) is never cached.

importScripts('sw-files.js');

const FILES = self.SW_FILES ?? {};
const CORE = self.SW_CORE ?? [];
const EXTRAS = self.SW_EXTRAS ?? [];
const APP_CACHE = 'advent-app';          // same-origin files, keyed "path?v=fingerprint"
const WEB_CACHE = 'advent-web';          // fonts and libraries from CDNs
const MAP_CACHE = 'advent-maps';         // OpenStreetMap tiles
const MAX_TILES = 400;
const NETWORK_FIRST = /\.(html|js|mjs|css|json|webmanifest)$/i;
const BASE = new URL('./', self.location).href;

const pathOf = (url) => (url.startsWith(BASE) ? url.slice(BASE.length).split(/[?#]/)[0] : null);
const keyFor = (path) => `${BASE}${path}?v=${FILES[path]}`;

/** Save any of these files that aren't saved yet in their current version. */
async function store(paths) {
  const cache = await caches.open(APP_CACHE);
  for (const path of paths) {
    if (!FILES[path] || await cache.match(keyFor(path))) continue;
    try {
      const res = await fetch(`${BASE}${path}`, { cache: 'no-cache' });
      if (res.ok) await cache.put(keyFor(path), res);
    } catch { /* offline or a missing file: it will be saved the next time it is used */ }
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(store(CORE).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Drop old versions of files and files that no longer exist.
    const wanted = new Set(Object.keys(FILES).map(keyFor));
    const cache = await caches.open(APP_CACHE);
    for (const req of await cache.keys()) if (!wanted.has(req.url)) await cache.delete(req);
    await self.clients.claim();
  })());
});

// The page asks for the door pictures once it has loaded (not when data saver is on).
self.addEventListener('message', (event) => {
  if (event.data === 'warm') event.waitUntil(store(EXTRAS));
});

async function fromNetwork(request, cacheKey, cache) {
  const res = await fetch(request);
  if (res.ok && cacheKey) await cache.put(cacheKey, res.clone());
  return res;
}

function timeout(ms) { return new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)); }

async function sameOrigin(request, path) {
  const cache = await caches.open(APP_CACHE);
  const known = path in FILES;
  const key = known ? keyFor(path) : null;
  if (NETWORK_FIRST.test(path) || !known) {
    try {
      return await Promise.race([fromNetwork(request, key, cache), timeout(4000)]);
    } catch {
      const saved = (key && await cache.match(key)) || await cache.match(request, { ignoreSearch: true })
        || (await findAnyVersion(cache, path));
      if (saved) return saved;
      throw new Error(`offline: ${path}`);
    }
  }
  return (await cache.match(key)) || fromNetwork(request, key, cache);
}

/** An older saved version of a file, better than nothing when offline. */
async function findAnyVersion(cache, path) {
  for (const req of await cache.keys()) if (pathOf(req.url) === path) return cache.match(req);
  return null;
}

async function cacheFirst(request, name) {
  const cache = await caches.open(name);
  const saved = await cache.match(request);
  if (saved) return saved;
  const res = await fetch(request);
  if (res.ok || res.type === 'opaque') await cache.put(request, res.clone());
  return res;
}

async function mapTile(request) {
  const cache = await caches.open(MAP_CACHE);
  const saved = await cache.match(request);
  const fresh = fetch(request).then(async (res) => {
    if (res.ok || res.type === 'opaque') {
      await cache.put(request, res.clone());
      const keys = await cache.keys();
      for (const old of keys.slice(0, Math.max(0, keys.length - MAX_TILES))) await cache.delete(old);
    }
    return res;
  });
  return saved || fresh;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = request.url;

  if (request.mode === 'navigate' && url.startsWith(BASE)) {
    event.respondWith(sameOrigin(request, 'index.html').catch(() => Response.error()));
    return;
  }
  const path = pathOf(url);
  if (path !== null) {
    if (path === 'sw.js' || path === 'sw-files.js') return;
    event.respondWith(sameOrigin(request, path || 'index.html').catch(() => Response.error()));
    return;
  }
  const host = new URL(url).hostname;
  if (host === 'fonts.googleapis.com' || host === 'fonts.gstatic.com' || host === 'cdnjs.cloudflare.com' || host === 'cdn.jsdelivr.net') {
    event.respondWith(cacheFirst(request, WEB_CACHE).catch(() => Response.error()));
  } else if (host === 'tile.openstreetmap.org') {
    event.respondWith(mapTile(request).catch(() => Response.error()));
  }
  // Everything else (the time check) goes straight to the network.
});
