import { Router, Request, Response } from 'express';
import { authenticateToken } from '../middleware/auth';
import { prisma } from '../lib/prisma';
import { ActiveChatPresence } from '../services/ActiveChatPresence';

const router = Router();

/**
 * GET /api/push/vapid-public-key
 * Devuelve la clave pública VAPID para que el frontend pueda suscribirse.
 */
router.get('/vapid-public-key', authenticateToken, (_req: Request, res: Response): void => {
  const key = process.env.VAPID_PUBLIC_KEY;
  if (!key) {
    res.status(500).json({ message: 'VAPID no configurado en servidor.' });
    return;
  }
  res.json({ publicKey: key });
});

/**
 * POST /api/push/active-chat
 * Registra qué chat de WhatsApp está viendo este dispositivo en este momento
 * (o lo limpia cuando ya no lo está). Se usa para no enviar la push de un chat
 * que el usuario ya tiene abierto en pantalla.
 * Body: { endpoint, tabId, ticketId: number | null, visible: boolean }
 */
router.post('/active-chat', authenticateToken, (req: Request, res: Response): void => {
  const { endpoint, tabId, ticketId, visible } = req.body as {
    endpoint?: string;
    tabId?: string;
    ticketId?: number | null;
    visible?: boolean;
  };

  if (!endpoint || !tabId || typeof endpoint !== 'string' || typeof tabId !== 'string') {
    res.status(400).json({ message: 'Se requiere endpoint y tabId.' });
    return;
  }

  if (visible && typeof ticketId === 'number' && Number.isFinite(ticketId)) {
    ActiveChatPresence.set(endpoint, tabId, ticketId);
  } else {
    ActiveChatPresence.clear(endpoint, tabId);
  }

  res.json({ success: true });
});

/**
 * POST /api/push/subscribe
 * Registra la PushSubscription del browser del usuario actual.
 * Body: { endpoint, keys: { p256dh, auth }, queueType? }
 */
router.post('/subscribe', authenticateToken, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const { endpoint, keys, queueType } = req.body as {
      endpoint: string;
      keys: { p256dh: string; auth: string };
      queueType?: string;
    };

    if (!endpoint || !keys?.p256dh || !keys?.auth) {
      res.status(400).json({ message: 'Payload inválido: se requiere endpoint y keys.' });
      return;
    }

    // Upsert: si ya existe la subscripción para este usuario+endpoint, actualizar
    await prisma.pushSubscription.upsert({
      where: {
        userId_endpoint: {
          userId,
          // Se usa el endpoint completo. El índice único de la BD ya limita
          // la comparación a los primeros 500 caracteres; truncarlo aquí
          // hacía que el upsert no encontrara la suscripción existente y
          // fallara con "Unique constraint failed".
          endpoint,
        },
      },
      update: {
        p256dh: keys.p256dh,
        auth: keys.auth,
        queueType: queueType || null,
      },
      create: {
        userId,
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        queueType: queueType || null,
      },
    });

    res.json({ success: true });
  } catch (error) {
    console.error('[Push] Error al suscribir:', error);
    res.status(500).json({ message: 'Error al registrar suscripción.' });
  }
});

/**
 * DELETE /api/push/subscribe
 * Elimina la suscripción push del usuario actual (logout o permiso denegado).
 * Body: { endpoint }
 */
router.delete('/subscribe', authenticateToken, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const { endpoint } = req.body as { endpoint: string };

    if (!endpoint) {
      res.status(400).json({ message: 'Se requiere endpoint.' });
      return;
    }

    await prisma.pushSubscription.deleteMany({
      where: { userId, endpoint },
    });

    res.json({ success: true });
  } catch (error) {
    console.error('[Push] Error al desuscribir:', error);
    res.status(500).json({ message: 'Error al eliminar suscripción.' });
  }
});

export default router;
