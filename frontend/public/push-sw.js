/* Brogaard Suite Web Push handler for Workbox Service Worker */

self.addEventListener('push', (event) => {
  let payload = {
    title: 'Brogaard Suite',
    body: 'Ny opdatering',
    tag: 'brogaard-suite-push',
    url: '/',
    unreadCount: undefined,
    data: { module: 'mail' }
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          title: parsed.title || payload.title,
          body: parsed.body || payload.body,
          tag: parsed.tag || payload.tag,
          url: parsed.url || payload.url,
          unreadCount: typeof parsed.unreadCount === 'number' ? parsed.unreadCount : undefined,
          data: parsed.data || payload.data
        };
      }
    } catch {
      try {
        const text = event.data.text();
        if (text) payload.body = text;
      } catch {
        // Ignorér
      }
    }
  }

  const tasks = [
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/suite-icon.svg',
      badge: '/suite-icon.svg',
      tag: payload.tag,
      data: {
        url: payload.url || '/',
        ...(payload.data || {})
      }
    })
  ];

  if (typeof payload.unreadCount === 'number' && self.navigator) {
    try {
      if (payload.unreadCount > 0 && typeof self.navigator.setAppBadge === 'function') {
        tasks.push(self.navigator.setAppBadge(payload.unreadCount).catch(() => {}));
      } else if (typeof self.navigator.clearAppBadge === 'function') {
        tasks.push(self.navigator.clearAppBadge().catch(() => {}));
      }
    } catch {
      // Ignorér hvis App Badging ikke understøttes i Service Worker
    }
  }

  event.waitUntil(Promise.all(tasks));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = typeof data.url === 'string' && data.url ? data.url : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clientList) => {
      for (const client of clientList) {
        try {
          if (new URL(client.url).origin === self.location.origin) {
            if ('focus' in client) {
              await client.focus();
            }
            client.postMessage({
              type: 'BROGAARD_NOTIFICATION_CLICK',
              data
            });
            return;
          }
        } catch {
          // Ignorér ugyldig client URL
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
