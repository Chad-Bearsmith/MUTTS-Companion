/* Vite inserts the asset list and revision when it emits sw.js. */
const { revision, files } = JSON.parse('PRECACHE_CONFIG')
const scope = self.registration.scope
const cachePrefix = `mutts-shell:${scope}:`
const cacheName = cachePrefix + revision
const shell = new URL('index.html', scope).href
const navigationPaths = new Set([scope, shell])
const assets = new Set(files.map((path) => new URL(path, scope).href))

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(cacheName)
      .then((cache) => cache.addAll([...assets].map((url) => new Request(url, { cache: 'reload' }))))
      .catch(async (error) => {
        await caches.delete(cacheName)
        throw error
      }),
  )
})

self.addEventListener('message', (event) => {
  if (event.data === 'MUTTS_UPDATE') event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names
      .filter((name) => name.startsWith(cachePrefix) && name !== cacheName)
      .map((name) => caches.delete(name)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  const isShellNavigation = request.mode === 'navigate' && navigationPaths.has(url.origin + url.pathname)
  const cachedUrl = isShellNavigation ? shell : url.href
  if (!assets.has(cachedUrl)) return

  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    return (await cache.match(cachedUrl)) ?? fetch(request)
  })())
})
