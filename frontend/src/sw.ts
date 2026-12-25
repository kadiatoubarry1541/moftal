/// <reference lib="WebWorker" />
/// <reference types="vite-plugin-pwa/client" />

import { precacheAndRoute, cleanupOutdatedCaches, matchPrecache } from 'workbox-precaching'
import { registerRoute, NavigationRoute } from 'workbox-routing'
import { NetworkFirst, CacheFirst, StaleWhileRevalidate } from 'workbox-strategies'
import { ExpirationPlugin } from 'workbox-expiration'
import { CacheableResponsePlugin } from 'workbox-cacheable-response'
import { clientsClaim, skipWaiting } from 'workbox-core'

declare const self: ServiceWorkerGlobalScope

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5002').replace(/\/api\/?$/, '');

skipWaiting()
clientsClaim()

// Intercepte le fetch du manifest.webmanifest avant Workbox.
// Quand Chrome vérifie l'installabilité PWA, le SW lui retourne le bon manifest
// selon la page active (gestion interne ou app principale).
// C'est la seule méthode fiable : Chrome lit le manifest avant que main.tsx s'exécute.
self.addEventListener('fetch', (event: FetchEvent) => {
  const url = new URL(event.request.url)
  if (url.pathname !== '/manifest.webmanifest') return

  event.respondWith(
    (async () => {
      try {
        const client = event.clientId ? await self.clients.get(event.clientId) : null
        const clientPath = client ? new URL(client.url).pathname : ''

        const gestionMatch = clientPath.match(/^(\/gestion-[^/]+\/([^/]+))/)
        const proMatch = clientPath.match(/^\/espace-pro\/([^/]+)/)

        if (gestionMatch) {
          const tenantCode = gestionMatch[2]
          // Racine de la gestion seulement : une seule identité d'application par établissement
          const res = await fetch(
            `${API_BASE}/api/professionals/pro-manifest/by-tenant/${tenantCode}?startUrl=${encodeURIComponent(gestionMatch[1])}`
          )
          if (res.ok) return res
        } else if (proMatch) {
          const res = await fetch(`${API_BASE}/api/professionals/pro-manifest/${proMatch[1]}`)
          if (res.ok) return res
        }
      } catch { /* silencieux — fallback ci-dessous */ }

      return fetch(event.request)
    })()
  )
})

precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()

// À chaque nouvelle version du SW qui prend le relais, on vide le cache de
// pages (pages-cache) : sans ça, un utilisateur avec une connexion lente peut
// continuer à voir une page mise en cache il y a plusieurs jours (jusqu'à 7j)
// même après plusieurs nouveaux déploiements, car NetworkFirst ne retombe sur
// le réseau que si le cache est absent ou expiré — jamais "juste parce qu'il y
// a une nouvelle version".
self.addEventListener('activate', (event: ExtendableEvent) => {
  event.waitUntil(caches.delete('pages-cache'))
})

// Navigation SPA : NetworkFirst — essaie toujours le réseau en priorité.
// Si réseau indisponible → sert index.html depuis le cache (app fonctionne quand même).
// Ainsi l'app s'ouvre toujours, que ce soit /espace-pro/:id, /gestion-*, ou la home.
registerRoute(
  new NavigationRoute(
    new NetworkFirst({
      cacheName: 'pages-cache',
      networkTimeoutSeconds: 5, // 5s max d'attente réseau, sinon bascule sur le cache
      plugins: [
        // maxAgeSeconds court : filet de sécurité en plus du vidage sur activate() —
        // borne le risque de page périmée à 1 jour max, pas 7.
        new ExpirationPlugin({ maxEntries: 20, maxAgeSeconds: 24 * 60 * 60 }),
        // Hors connexion et page jamais ouverte (ou cache vidé après une mise à jour) :
        // on sert l'index.html précaché — l'app s'ouvre quand même (Santé/Éducation
        // lisent ensuite leurs données gardées sur l'appareil).
        { handlerDidError: async () => (await matchPrecache('/index.html')) || (await matchPrecache('index.html')) || undefined }
      ]
    }),
    { denylist: [/\/api\//, /\/uploads\//] }
  )
)

// Fichiers du site non téléchargés d'avance (carte, administration, langues…) :
// gardés dès la première utilisation. Leur nom change à chaque version.
registerRoute(
  ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/assets/'),
  new CacheFirst({
    cacheName: 'fichiers-du-site',
    plugins: [
      // Fichier d'une ancienne version : l'hébergeur répond la page du site (HTML),
      // à ne jamais garder à la place du vrai fichier
      { cacheWillUpdate: async ({ response }) => (response.ok && !(response.headers.get('content-type') || '').includes('text/html') ? response : null) },
      new ExpirationPlugin({ maxEntries: 40, maxAgeSeconds: 90 * 24 * 60 * 60, purgeOnQuotaError: true }),
    ],
  })
)

// Google Fonts : Cache First (1 an)
registerRoute(
  /^https:\/\/fonts\.googleapis\.com\/.*/i,
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 31_536_000 })]
  })
)

// Uploads distants : Cache First (30 jours)
registerRoute(
  /\/uploads\/.*/i,
  new CacheFirst({
    cacheName: 'uploads-cache',
    plugins: [new ExpirationPlugin({ maxEntries: 100, maxAgeSeconds: 2_592_000 })]
  })
)

// Fichiers enregistrés en base (logo de l'établissement, photos des élèves et
// du personnel, livres PDF de la bibliothèque) : gardés sur l'appareil pour
// s'afficher et se lire aussi sans connexion. Un fichier enregistré ne change
// jamais (un nouveau logo = un nouveau fichier).
registerRoute(
  ({ url, request }) => request.method === 'GET' && url.pathname.startsWith('/api/fichiers/'),
  new CacheFirst({
    cacheName: 'fichiers-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 400, maxAgeSeconds: 90 * 24 * 60 * 60, purgeOnQuotaError: true }),
    ],
  })
)

// Images locales : Stale-While-Revalidate (7 jours)
registerRoute(
  /\.(svg|png|webp|ico)$/i,
  new StaleWhileRevalidate({
    cacheName: 'images-cache',
    plugins: [new ExpirationPlugin({ maxEntries: 30, maxAgeSeconds: 604_800 })]
  })
)

// ─── Web Push ────────────────────────────────────────────────────────────────

// Chiffre sur l'icône de l'application (messages non lus)
type NavigateurBadge = { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
async function majBadgeIcone(nombre: unknown) {
  if (typeof nombre !== 'number') return
  const nav = self.navigator as unknown as NavigateurBadge
  try {
    if (nombre > 0) await nav.setAppBadge?.(nombre)
    else await nav.clearAppBadge?.()
  } catch { /* non pris en charge */ }
}

self.addEventListener('push', (event: PushEvent) => {
  if (!event.data) return
  const data = event.data.json()
  const title = data.title || 'Moftal'
  const options: NotificationOptions & { renotify?: boolean; vibrate?: number[] } = {
    body: data.message || '',
    // Android n'affiche pas les SVG : photo de l'expéditeur (photo de profil),
    // sinon l'icône Moftal ; petite icône blanche dans la barre d'état.
    icon: data.icon || '/icon-moftal-192.png',
    badge: '/badge-moftal.png',
    tag: data.id || 'moftal-notif',
    renotify: true,
    vibrate: [200, 100, 200],
    data: { url: data.url || '/' }
  }
  event.waitUntil((async () => {
    if (data.type === 'message') {
      await majBadgeIcone(data.badgeCount)
      // Application ouverte : le compteur du bouton 💬 se met à jour tout de suite
      const fenetres = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      fenetres.forEach(c => c.postMessage({ type: 'nouveau-message' }))
    }
    if (data.type === 'appel') {
      // Moftal est à l'écran : il sonne déjà lui-même
      const fenetres = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (fenetres.some(c => c.visibilityState === 'visible' && !new URL(c.url).pathname.startsWith('/gestion-'))) return
      options.requireInteraction = true
      options.vibrate = [400, 200, 400, 200, 400, 200, 400, 200, 400]
    }
    if (data.type === 'appel_manque') {
      // L'appel ne sonne plus : sa notification laisse la place à « Appel manqué »
      for (const n of await self.registration.getNotifications()) if (n.tag.startsWith('appel-')) n.close()
    }
    await self.registration.showNotification(title, options)
  })())
})

self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close()
  const targetUrl = (event.notification.data?.url as string) || '/'

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(clientList => {
        for (const client of clientList) {
          if ('focus' in client) {
            // Appel : la page ouverte sonne toute seule ; la recharger couperait un appel
            if (event.notification.tag.startsWith('appel-') && !new URL(client.url).pathname.startsWith('/gestion-')) {
              return (client as WindowClient).focus()
            }
            (client as WindowClient).navigate(targetUrl)
            return (client as WindowClient).focus()
          }
        }
        return self.clients.openWindow(targetUrl)
      })
  )
})
