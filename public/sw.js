// Service worker for offline use.
//
// - Page navigations: network first, so every deploy is seen immediately;
//   the cached page is used only when the network is unavailable.
// - Vite build output under assets/ has content hashes in the file names, so
//   it is cached on first use and never revalidated.
// - Other same-origin files (example image, icons, GIF worker): served from
//   cache while a fresh copy is fetched in the background.
const PAGES = 'v2t-pages'
const ASSETS = 'v2t-assets'
const FILES = 'v2t-files'
const KEEP = [PAGES, ASSETS, FILES]
const MAX_ASSETS = 40

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // Drop caches of older worker versions (e.g. the former "ascii-art-v1").
    for (const name of await caches.keys()) {
      if (!KEEP.includes(name)) await caches.delete(name)
    }
    await self.clients.claim()
  })())
})

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName)
  const keys = await cache.keys()
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i])
}

async function networkFirst(request) {
  const cache = await caches.open(PAGES)
  try {
    const response = await fetch(request)
    if (response.ok) await cache.put(request.url.split('?')[0], response.clone())
    return response
  } catch {
    const cached = await cache.match(request.url.split('?')[0])
    return cached || (await cache.match(new URL('./', self.registration.scope).href)) || Response.error()
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(ASSETS)
  const cached = await cache.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response.ok) {
    await cache.put(request, response.clone())
    trim(ASSETS, MAX_ASSETS)
  }
  return response
}

async function staleWhileRevalidate(event) {
  const cache = await caches.open(FILES)
  const cached = await cache.match(event.request)
  const fresh = fetch(event.request).then(response => {
    if (response.ok) cache.put(event.request, response.clone())
    return response
  })
  if (cached) {
    event.waitUntil(fresh.catch(() => {}))
    return cached
  }
  return fresh
}

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request))
  } else if (url.pathname.includes('/assets/')) {
    event.respondWith(cacheFirst(request))
  } else {
    event.respondWith(staleWhileRevalidate(event))
  }
})
