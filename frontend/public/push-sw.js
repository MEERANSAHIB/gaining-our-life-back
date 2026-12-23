/* Minimal Web Push service worker (F4). Shows push notifications without Firebase browser SDK. */
self.addEventListener('push', (event) => {
  let payload = { title: 'LifeBack', body: 'Check in with your detox lap.', data: {} };
  try {
    if (event.data) payload = { ...payload, ...event.data.json() };
  } catch {
    // Fallback to default notification copy.
  }
  event.waitUntil(
    self.registration.showNotification(payload.title || 'LifeBack', {
      body: payload.body || '',
      icon: '/icon.svg',
      badge: '/icon.svg',
      data: payload.data || {},
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      if (clients.length > 0) {
        return clients[0].focus();
      }
      return self.clients.openWindow('/');
    }),
  );
});
