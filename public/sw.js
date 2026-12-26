const CACHE = 'lodgeledger-tz-v2'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('lodgeledger-tz-') && key !== CACHE) await caches.delete(key)
    await self.clients.claim()
  })())
})
// No offline fallback for authenticated records or API requests. An old
// cached sign-in shell must not reopen a retired workspace.
