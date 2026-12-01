/* Vite inserts the asset list and revision when it emits sw.js. */
const { revision, files } = JSON.parse('PRECACHE_CONFIG')
const scope = self.registration.scope
const cachePrefix = `mutts-shell:${scope}:`
const cacheName = cachePrefix + revision
const retainedClients = new URL('.retained-clients', scope).href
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

async function releaseUnusedCaches() {
  const cache = await caches.open(cacheName)
  const record = await cache.match(retainedClients)
  if (!record) return
  const retained = await record.json()
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  if (clients.some(client => retained.ids.includes(client.id))) return
  await Promise.all(retained.names.map(name => caches.delete(name)))
  await cache.delete(retainedClients)
}

self.addEventListener('message', (event) => {
  if (event.data === 'MUTTS_UPDATE') event.waitUntil(self.skipWaiting())
  if (event.data === 'MUTTS_CLIENT_READY') event.waitUntil(releaseUnusedCaches())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = (await caches.keys()).filter(name => name.startsWith(cachePrefix) && name !== cacheName)
    if (names.length) {
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const ids = clients.filter(client => client.url.startsWith(scope)).map(client => client.id)
      const cache = await caches.open(cacheName)
      await cache.put(retainedClients, new self.Response(JSON.stringify({ names, ids })))
      await releaseUnusedCaches()
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  const isShellNavigation = request.mode === 'navigate' && navigationPaths.has(url.origin + url.pathname)
  const cachedUrl = isShellNavigation ? shell : url.href
  const isOldAsset = !assets.has(cachedUrl) && url.href.startsWith(new URL('assets/', scope).href)
  if (!assets.has(cachedUrl) && !isOldAsset) return

  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    if (!isOldAsset) return (await cache.match(cachedUrl)) ?? fetch(request)
    // An open tab can still request a lazy chunk from its original shell, even offline.
    const record = await cache.match(retainedClients)
    if (record) {
      const { names } = await record.json()
      for (const name of names) {
        const previous = await caches.match(cachedUrl, { cacheName: name })
        if (previous) return previous
      }
    }
    return fetch(request)
  })())
})
