'use client';

import { useEffect, useRef } from 'react';

/**
 * Informa al backend qué chat de WhatsApp está viendo este dispositivo
 * (identificado por el endpoint de su suscripción push).
 *
 * El backend NO envía la push de un chat que ya está abierto y visible en
 * pantalla. Es importante hacerlo en el backend y no en el Service Worker:
 * Chrome exige que toda push muestre una notificación y, si el Service Worker
 * la omite, muestra su aviso genérico ("This site has been updated in the
 * background") y puede acabar bloqueando las pushes del sitio.
 *
 * Se reenvía al cambiar de chat, al recuperar/perder el foco de la ventana y
 * cada minuto mientras la pestaña siga visible.
 */

const HEARTBEAT_MS = 60_000;

async function getPushEndpoint(): Promise<string | null> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;

  try {
    const registration =
      (await navigator.serviceWorker.getRegistration('/sw.js')) ??
      (await navigator.serviceWorker.ready);
    const subscription = await registration.pushManager.getSubscription();
    return subscription?.endpoint ?? null;
  } catch {
    return null;
  }
}

/** ¿El usuario está mirando realmente esta pestaña ahora mismo? */
function isLookingAtPage(): boolean {
  return document.visibilityState === 'visible' && document.hasFocus();
}

export function useActiveChatTicket(ticketId: number | null, token: string | null) {
  const ticketIdRef = useRef<number | null>(ticketId);
  const tokenRef = useRef<string | null>(token);
  ticketIdRef.current = ticketId;
  tokenRef.current = token;

  const sendRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    const tabId =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

    let endpoint: string | null = null;
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    let mounted = true;

    const postPresence = (auth: string, payload: Record<string, unknown>) =>
      fetch('/api/push/active-chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${auth}`,
        },
        body: JSON.stringify(payload),
        keepalive: true,
      }).catch(() => {
        // Silencioso: es solo una optimización de notificaciones.
      });

    const send = async () => {
      const auth = tokenRef.current;
      if (!auth || !mounted) return;

      if (!endpoint) endpoint = await getPushEndpoint();
      if (!endpoint || !mounted) return;

      const visible = isLookingAtPage();
      await postPresence(auth, {
        endpoint,
        tabId,
        ticketId: visible ? ticketIdRef.current : null,
        visible,
      });
    };

    const stopHeartbeat = () => {
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = null;
      }
    };

    const syncHeartbeat = () => {
      if (isLookingAtPage()) {
        if (!heartbeat) heartbeat = setInterval(() => void send(), HEARTBEAT_MS);
      } else {
        stopHeartbeat();
      }
    };

    const onChange = () => {
      void send();
      syncHeartbeat();
    };

    sendRef.current = onChange;

    // Estado inicial
    onChange();
    document.addEventListener('visibilitychange', onChange);
    window.addEventListener('focus', onChange);
    window.addEventListener('blur', onChange);
    window.addEventListener('pageshow', onChange);

    // Al cerrar o recargar la pestaña, limpiar la presencia (best-effort).
    const onPageHide = () => {
      const auth = tokenRef.current;
      if (!auth || !endpoint) return;
      void postPresence(auth, {
        endpoint,
        tabId,
        ticketId: null,
        visible: false,
      });
    };
    window.addEventListener('pagehide', onPageHide);

    return () => {
      mounted = false;
      sendRef.current = null;
      stopHeartbeat();
      document.removeEventListener('visibilitychange', onChange);
      window.removeEventListener('focus', onChange);
      window.removeEventListener('blur', onChange);
      window.removeEventListener('pageshow', onChange);
      window.removeEventListener('pagehide', onPageHide);

      // Limpiar la presencia al salir de la pantalla.
      const auth = tokenRef.current;
      if (auth && endpoint) {
        void postPresence(auth, {
          endpoint,
          tabId,
          ticketId: null,
          visible: false,
        });
      }
    };
  }, []);

  // Reenviar cuando cambia el chat abierto (o cuando ya hay sesión).
  useEffect(() => {
    sendRef.current?.();
  }, [ticketId, token]);
}
