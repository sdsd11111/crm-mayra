// public/sw.js — Service Worker para notificaciones push del CRM Mayra Castillo

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload;
  try {
    payload = event.data.json();
  } catch {
    payload = { title: 'CRM Mayra', body: event.data.text() };
  }

  const { title, body, icon, badge, data } = payload;

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      const isViewingWhatsApp = clientList.some(
        (client) =>
          client.focused &&
          client.visibilityState === 'visible' &&
          client.url.includes('/whatsapp')
      );
      if (isViewingWhatsApp) return;

      return self.registration.showNotification(title || 'CRM Mayra Castillo', {
        body: body || 'Tienes un mensaje nuevo.',
        icon: icon || '/icon-192.png',
        badge: badge || '/icon-72.png',
        tag: data?.ticketId ? `ticket-${data.ticketId}` : 'crm-notification',
        renotify: true,
        requireInteraction: true, // No desaparece automáticamente
        data: data || {},
        vibrate: [200, 100, 200],
      });
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const data = event.notification.data || {};
  const targetUrl = data.url || (data.ticketId ? `/whatsapp?ticket=${data.ticketId}` : '/whatsapp');

  event.waitUntil(
    clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        // Si ya hay una pestaña del CRM abierta, navegar en ella
        for (const client of clientList) {
          if (client.url.includes(self.location.origin) && 'focus' in client) {
            client.focus();
            return client.navigate(targetUrl);
          }
        }
        // Si no hay pestaña abierta, abrir una nueva
        return clients.openWindow(targetUrl);
      })
  );
});

self.addEventListener('notificationclose', (_event) => {
  // Opcional: telemetría de dismissals
});
