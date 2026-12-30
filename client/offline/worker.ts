export {}

declare const BUILD_ID: string
declare const FILES: readonly string[]
const worker = self as unknown as ServiceWorkerGlobalScope
const prefix = 'night-slide-static-'
const name = prefix + BUILD_ID
const files = new Set(FILES)

worker.addEventListener('install', event => {
  event.waitUntil(caches.open(name).then(cache =>
    cache.addAll(FILES.map(url => new Request(url, { cache: 'reload' })))))
})

// Let old clients finish with their matching bundle before pruning the previous cache.
worker.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== name) await caches.delete(key)
    }
    await worker.clients.claim()
  })())
})

worker.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  if (url.origin !== worker.location.origin) return
  const path = url.pathname === '/' ? '/index.html' : url.pathname
  if (!files.has(path)) return
  event.respondWith((async () => {
    try {
      const match = await caches.match(path, { cacheName: name })
      if (match) return match
    } catch {
      // The browser may have revoked cache access under storage pressure.
    }
    return fetch(event.request)
  })())
})
