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
  // The sender is the title. The words stay encrypted: only the app can open them.
  e.waitUntil(self.registration.showNotification(data.from || 'SecureChat', {
    body: text || 'Sent you a message 💬 Tap to read it',
    icon: '/icon-192.png', tag: data.tag, renotify: !!data.tag, data: { peer: data.peer, kind: data.kind },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { peer, kind } = e.notification.data || {};
  const target = peer && { peer, kind };
  e.waitUntil((async () => {
    // Phones do not always deliver the address or the message to a sleeping app, so leave a note it can pick up too.
    if (target) await caches.open('securechat-open').then((c) => c.put('/open', new Response(JSON.stringify({ ...target, at: Date.now() }))));
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!open) return self.clients.openWindow(target ? `/?chat=${peer}&kind=${kind}` : '/');
    if (target) open.postMessage({ open: target });
    return open.focus();
  })());
});
