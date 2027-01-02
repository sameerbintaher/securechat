// Only shows notifications. It caches nothing, so a new version of the app is always picked up.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data.json(); } catch { /* show the plain notice */ }
  const text = {
    request: `${data.from} sent you a friend request`,
    accepted: `${data.from} accepted your friend request`,
    cleared: `✨ Your messages with ${data.from} disappeared`,
    keep: `${data.from} wants to keep your chat`,
    kept: `Your chat with ${data.from} is now kept`,
    call: `📞 ${data.from} is calling you`,
    missed: `📵 Missed call from ${data.from}`,
    unkept: `Your chat with ${data.from} will clear again`,
  }[data.kind];
  e.waitUntil(self.registration.showNotification('SecureChat', {
    body: text || (data.from ? `New message from ${data.from}` : 'New message'),
    icon: '/icon-192.png', tag: data.tag, renotify: !!data.tag,
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    .then((open) => (open.length ? open[0].focus() : self.clients.openWindow('/'))));
});
