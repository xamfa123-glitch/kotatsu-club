// Kotatsu Club service worker: makes the site installable and opens the right page from a notification.
// It deliberately caches nothing, so members always get the newest version of the site.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const href = new URL((e.notification.data && e.notification.data.href) || '#watch', self.registration.scope).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) if (c.url.startsWith(self.registration.scope)) { await c.focus(); return c.navigate ? c.navigate(href) : null; }
    return self.clients.openWindow(href);
  })());
});
