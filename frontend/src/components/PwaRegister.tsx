'use client';

// frontend/src/components/PwaRegister.tsx
// Registra el Service Worker al cargar la app para habilitar la instalación
// como PWA y las notificaciones push. El registro es idempotente: si el
// Service Worker ya está registrado (por usePushNotifications), se reutiliza.

import { useEffect } from 'react';

export default function PwaRegister() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    // En desarrollo el Service Worker no aporta y puede servir archivos viejos.
    if (process.env.NODE_ENV !== 'production') return;

    const register = () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .catch((err) => console.error('[PWA] Error al registrar el Service Worker:', err));
    };

    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register);
    }

    return () => {
      window.removeEventListener('load', register);
    };
  }, []);

  return null;
}
