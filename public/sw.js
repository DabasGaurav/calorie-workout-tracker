// Notifications only. Nothing is cached: the app always needs a connection.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('push', (e) => {
  const d = e.data ? e.data.json() : {}
  e.waitUntil(self.registration.showNotification(d.title || 'Tracker', { body: d.body || 'Time to log your day.', icon: '/icon-192.png', tag: 'reminder' }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (open[0]) { await open[0].focus(); open[0].postMessage('open-today') } else await self.clients.openWindow('/')
  })())
})
