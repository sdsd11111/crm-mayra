'use client';

import { useEffect, useCallback, useState } from 'react';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function usePushNotifications(token: string | null, queueType?: string) {
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('unsupported');

  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setPermission(Notification.permission);
    }
  }, []);

  const subscribe = useCallback(async () => {
    if (!token || typeof window === 'undefined') return;
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;

    try {
      // 1. Registrar el Service Worker
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;

      // 2. Obtener clave pública VAPID del backend
      const keyRes = await fetch(`/api/push/vapid-public-key`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!keyRes.ok) return;
      const { publicKey } = await keyRes.json();

      // 3. Solicitar permiso al usuario
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== 'granted') return;

      // 4. Suscribirse al push manager
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey).buffer as ArrayBuffer,
      });

      const sub = subscription.toJSON();

      // 5. Registrar la suscripción en el backend
      await fetch(`/api/push/subscribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          endpoint: sub.endpoint,
          keys: sub.keys,
          queueType: queueType || null,
        }),
      });
    } catch (err) {
      console.error('[PushNotifications] Error al suscribir:', err);
    }
  }, [token, queueType]);

  const unsubscribe = useCallback(async () => {
    if (!token || typeof window === 'undefined') return;
    if (!('serviceWorker' in navigator)) return;

    try {
      const registration = await navigator.serviceWorker.getRegistration('/sw.js');
      if (!registration) return;

      const subscription = await registration.pushManager.getSubscription();
      if (!subscription) return;

      const endpoint = subscription.endpoint;
      await subscription.unsubscribe();

      await fetch(`/api/push/subscribe`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ endpoint }),
      });
    } catch (err) {
      console.error('[PushNotifications] Error al desuscribir:', err);
    }
  }, [token]);

  // Auto-suscribir cuando el usuario está autenticado
  useEffect(() => {
    if (token && permission === 'granted') {
      subscribe();
    }
  }, [token, permission, subscribe]);

  return { permission, subscribe, unsubscribe };
}
