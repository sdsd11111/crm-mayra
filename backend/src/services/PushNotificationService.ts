import webpush = require('web-push');
import { prisma } from '../lib/prisma';
import { buildPushSubscriptionWhere } from './pushRouting';
import { ActiveChatPresence } from './ActiveChatPresence';

webpush.setVapidDetails(
  process.env.VAPID_SUBJECT || 'mailto:admin@estudiomayracastillo.com',
  process.env.VAPID_PUBLIC_KEY!,
  process.env.VAPID_PRIVATE_KEY!,
);

export interface PushPayload {
  title: string;
  body: string;
  ticketId?: number;
  taskId?: number;
  queueType?: string;
  url?: string;
  icon?: string;
  /** TASK | WHATSAPP | SYSTEM: permite al Service Worker decidir cómo comportarse. */
  type?: string;
}

export class PushNotificationService {
  /**
   * Envía push a todos los suscriptores de una cola específica.
   * OPERATIVA_CHICAS → asistentes
   * GERENCIAL_MAYRA / COBRANZA → Mayra
   */
  static async sendToQueue(queueType: string, payload: PushPayload): Promise<void> {
    // OPERATIVA_CHICAS: solo asistentes; GERENCIAL_MAYRA/COBRANZA: gerencial o global (null)
    // Filtrar también por rol: OPERATIVA solo asistentes; GERENCIAL/COBRANZA solo Mayra.
    const whereClause = buildPushSubscriptionWhere(queueType);

    const subs = await prisma.pushSubscription.findMany({
      where: whereClause,
    });

    await this.deliver(subs, queueType, payload);
  }

  /**
   * Envía push únicamente a usuarios concretos (por ejemplo, al asignado de una tarea).
   */
  static async sendToUserIds(userIds: number[], payload: PushPayload): Promise<void> {
    if (!userIds.length) return;

    const subs = await prisma.pushSubscription.findMany({
      where: { userId: { in: userIds } },
    });

    await this.deliver(subs, payload.queueType || 'TASK', payload);
  }

  private static async deliver(
    subs: Array<{ endpoint: string; p256dh: string; auth: string }>,
    queueType: string,
    payload: PushPayload,
  ): Promise<void> {
    if (subs.length === 0) return;

    // WhatsApp: no enviar la push si ese dispositivo ya tiene el chat abierto
    // y visible. Así no suena la notificación mientras el usuario lo está leyendo.
    // Las tareas (TASK) se notifican siempre.
    const isWhatsAppTicketPush =
      (payload.type || 'WHATSAPP') !== 'TASK' &&
      typeof payload.ticketId === 'number';
    const targets = isWhatsAppTicketPush
      ? subs.filter(
          (sub) => !ActiveChatPresence.isViewing(sub.endpoint, payload.ticketId as number),
        )
      : subs;

    if (targets.length === 0) return;

    const notification = JSON.stringify({
      title: payload.title,
      body: payload.body,
      icon: payload.icon || '/icon-192.png',
      badge: '/icon-72.png',
      data: {
        type: payload.type || 'WHATSAPP',
        ticketId: payload.ticketId,
        taskId: payload.taskId,
        queueType: payload.queueType || queueType,
        url: payload.url || `/whatsapp${payload.ticketId ? `?ticket=${payload.ticketId}` : ''}`,
      },
    });

    const results = await Promise.allSettled(
      targets.map((sub) =>
        webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          notification,
        ),
      ),
    );

    // Limpiar suscripciones expiradas (410 Gone)
    const expiredEndpoints: string[] = [];
    results.forEach((result, idx) => {
      if (result.status === 'rejected') {
        const err = result.reason as any;
        if (err?.statusCode === 410 || err?.statusCode === 404) {
          expiredEndpoints.push(targets[idx].endpoint);
        }
      }
    });

    if (expiredEndpoints.length > 0) {
      await prisma.pushSubscription.deleteMany({
        where: { endpoint: { in: expiredEndpoints } },
      });
    }
  }

  /**
   * Obtiene el ticket que lleva más tiempo esperando atención humana de una cola.
   */
  static async getOldestWaitingTicket(queueType: string): Promise<{ id: number; subject: string } | null> {
    return prisma.chatTicket.findFirst({
      where: {
        queueType,
        status: { not: 'RESUELTO' },
        needsHumanAttention: true,
      },
      orderBy: { lastClientMessageAt: 'asc' },
      select: { id: true, subject: true },
    });
  }
}
