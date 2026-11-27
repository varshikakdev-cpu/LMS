const CACHE_VERSION = 'makt-static-v7'
const OFFLINE_URLS = ['/en/offline', '/es/offline', '/ta/offline']
const PRECACHE_URLS = ['/icon.svg', '/favicon.ico', ...OFFLINE_URLS]

const BLOCKED_PATH_PREFIXES = [
  '/api/',
  '/auth/',
  '/dashboard/',
  '/admin/',
  '/teacher/',
  '/student/',
  '/platform/',
]

function isPrivateOrDynamicPath(pathname) {
  return BLOCKED_PATH_PREFIXES.some(
    (prefix) => pathname.includes(prefix)
  )
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(PRECACHE_URLS)).catch(() => undefined)
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_VERSION)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  )
})

self.addEventListener('message', (event) => {
  const type = event.data && event.data.type
  if (type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
  if (type === 'LOGOUT' || type === 'CLEAR_CACHES') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
    )
  }
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  if (req.headers.has('authorization')) return

  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (isPrivateOrDynamicPath(url.pathname)) return

  // Navigation requests: network-first, fallback to locale-matched offline page
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(async () => {
        const locale = url.pathname.startsWith('/ta')
          ? 'ta'
          : url.pathname.startsWith('/es')
            ? 'es'
            : 'en'
        const cache = await caches.open(CACHE_VERSION)
        const cached = await cache.match(`/${locale}/offline`)
        return cached || cache.match('/en/offline') || Response.error()
      })
    )
    return
  }

  // Only cache immutable Next.js static bundles and public icons
  const isStaticAsset =
    url.pathname.startsWith('/_next/static/') ||
    url.pathname === '/icon.svg' ||
    url.pathname === '/favicon.ico'

  if (!isStaticAsset) return

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached
      return fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone()
          caches.open(CACHE_VERSION).then((cache) => cache.put(req, clone))
        }
        return res
      })
    })
  )
})
