/* akbari Academy – Service Worker: nur für Benachrichtigungen (kein Offline-Cache) */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  const jobs = [self.registration.showNotification(d.title || 'akbari Academy', {
    body: d.body || 'Es gibt neue Inhalte.', icon: '/img/icon-192.png', badge: '/img/icon-192.png', tag: 'academy-neu', renotify: true, data: { url: d.url || '/#/' } })];
  if (typeof d.count === 'number' && self.navigator && 'setAppBadge' in self.navigator) jobs.push(d.count ? self.navigator.setAppBadge(d.count) : self.navigator.clearAppBadge());
  e.waitUntil(Promise.all(jobs).catch(() => {}));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/#/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if (new URL(c.url).origin === self.location.origin) { c.navigate ? c.navigate(url) : null; return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
