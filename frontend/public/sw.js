// public/sw.js — Service Worker del CRM Mayra Castillo
// Cumple dos funciones:
//   1. PWA: instalación, caché de recursos estáticos y página sin conexión.
//   2. Notificaciones push (WhatsApp y tareas).

const CACHE_VERSION = 'crm-mayra-v2';
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const OFFLINE_URL = '/offline.html';

// Recursos mínimos para que la app pueda abrir una pantalla de "sin conexión".
const PRECACHE_URLS = [
  OFFLINE_URL,
  '/manifest.webmanifest',
  '/icon-72.png',
  '/icon-192.png',
  '/icon-512.png',
];

// ─────────────────────────────────────────────────────────────
// Ciclo de vida
// ─────────────────────────────────────────────────────────────

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('crm-mayra-') && key !== STATIC_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// ─────────────────────────────────────────────────────────────
// Estrategia de red
// ─────────────────────────────────────────────────────────────
// - Navegación (HTML): siempre red. Si no hay internet, se muestra offline.html.
//   No se cachean páginas HTML para no dejar datos del CRM en el dispositivo.
// - Recursos estáticos de producción (con hash en el nombre): cache-first.
//   En desarrollo los archivos no llevan hash, así que siempre van a la red.
// - /api y socket.io: siempre red (nunca se cachean).

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response && response.ok && response.type === 'basic') {
    const cache = await caches.open(STATIC_CACHE);
    cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Solo same-origin.
  if (url.origin !== self.location.origin) return;

  // API, autenticación y sockets: nunca pasar por caché.
  if (url.pathname.startsWith('/api/')) return;

  // Navegación entre pantallas: red primero, offline como respaldo.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const offline = await caches.match(OFFLINE_URL);
        return offline || Response.error();
      })
    );
    return;
  }

  // Solo se cachean los archivos de build con hash (producción).
  // En desarrollo los nombres no llevan hash y se dejan pasar a la red.
  const isHashedStatic =
    url.pathname.startsWith('/_next/static/') &&
    /\.[a-f0-9]{8,}\.(?:js|mjs|css|woff2?|ttf|otf)$/i.test(url.pathname);

  if (isHashedStatic) {
    event.respondWith(cacheFirst(request));
  }
});

// ─────────────────────────────────────────────────────────────
// Notificaciones push
// ─────────────────────────────────────────────────────────────

// El backend decide si la push se envía o no. Cuando el usuario ya tiene
// abierto el chat de WhatsApp (en /whatsapp o en la ficha del cliente),
// PushNotificationService simplemente no manda la push a ese dispositivo.
//
// No se debe "silenciar" aquí regresando sin mostrar notificación: Chrome
// exige que toda push muestre una (userVisibleOnly) y, si no, muestra su
// aviso genérico "This site has been updated in the background" y puede
// llegar a bloquear las notificaciones del sitio.

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload;
  try {
    payload = event.data.json();
  } catch {
    payload = { title: 'CRM Mayra', body: event.data.text() };
  }

  const { title, body, icon, badge, data } = payload;
  const isTaskNotification = data?.type === 'TASK';

  event.waitUntil(
    self.registration.showNotification(title || 'CRM Mayra Castillo', {
      body: body || 'Tienes un mensaje nuevo.',
      icon: icon || '/icon-192.png',
      badge: badge || '/icon-72.png',
      tag: isTaskNotification
        ? `task-${data?.taskId || Date.now()}`
        : data?.ticketId
          ? `ticket-${data.ticketId}`
          : 'crm-notification',
      renotify: true,
      requireInteraction: true, // No desaparece automáticamente
      data: data || {},
      vibrate: [200, 100, 200],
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
