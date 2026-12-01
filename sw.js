const CACHE_NAME = 'mp3-garage-shell-v7'
const APP_SHELL = [
  './',
  './index.html',
  './app.js',
  './worker.js',
  './styles.css',
  './manifest.webmanifest',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable.png',
  './icons/icon-192.svg',
  './icons/icon-512.svg',
  './icons/icon-maskable.svg',
  './vendor/lamejs.iife.js',
  './vendor/LICENSE.lamejs',
]

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME)
    await Promise.all(APP_SHELL.map(async (asset) => {
      const canonicalUrl = new URL(asset, self.registration.scope)
      const freshUrl = new URL(canonicalUrl)
      freshUrl.searchParams.set('__shell', CACHE_NAME)
      const response = await fetch(new Request(freshUrl, { cache: 'reload' }))
      if (!response.ok) throw new Error(`Could not precache ${asset}: ${response.status}`)
      await cache.put(canonicalUrl, response)
    }))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith('mp3-garage-shell-') && key !== CACHE_NAME)
      .map((key) => caches.delete(key)),
  )).then(() => self.clients.claim()))
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return
  const url = new URL(request.url)
  if (!url.pathname.startsWith(new URL('./', self.registration.scope).pathname)) return
  event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then((response) => {
    if (response.ok && response.type === 'basic') {
      const copy = response.clone()
      caches.open(CACHE_NAME).then((cache) => cache.put(request, copy))
    }
    return response
  }).catch(async () => {
    if (request.mode === 'navigate') return caches.match('./index.html')
    throw new Error('This asset is not available offline.')
  })))
})
