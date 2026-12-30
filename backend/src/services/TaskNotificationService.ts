// backend/src/services/TaskNotificationService.ts
import { prisma } from '../lib/prisma';
import { PushNotificationService } from './PushNotificationService';
import { WhatsAppOutboundService } from './WhatsAppOutboundService';
import { stripInternalTags } from '../utils/taskTextUtils';


interface TaskLike {
  id: number;
  title: string;
  description?: string | null;
  priority?: string | null;
  dueDate?: Date | string | null;
  assignedToId: number;
  createdById?: number | null;
  assignedTo?: { id: number; fullName?: string | null } | null;
  createdBy?: { id: number; fullName?: string | null } | null;
}

function formatDueDate(dueDate?: Date | string | null): string {
  if (!dueDate) return 'Sin fecha límite';
  const d = typeof dueDate === 'string' ? new Date(dueDate) : dueDate;
  if (Number.isNaN(d.getTime())) return 'Sin fecha límite';

  // Las fechas del formulario (input type=date) llegan como medianoche UTC:
  // se formatean en UTC para no mostrar el día anterior. Las fechas con hora
  // (cron SRI, etc.) se muestran en horario de Ecuador.
  const isUtcMidnight =
    d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;

  return d.toLocaleDateString('es-EC', {
    timeZone: isUtcMidnight ? 'UTC' : 'America/Guayaquil',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function getCrmUrl(): string {
  return (
    process.env.FRONTEND_URL ||
    process.env.CRM_PUBLIC_URL ||
    process.env.CORS_ORIGIN ||
    'http://localhost:3000'
  ).replace(/\/$/, '');
}

/**
 * Avisa al usuario asignado de una tarea por push (Dashboard/PWA) y por WhatsApp.
 * Se ejecuta de forma asíncrona: cualquier fallo se registra pero nunca bloquea la
 * creación/actualización de la tarea.
 */
export class TaskNotificationService {
  static notifyAssignedTask(
    task: TaskLike,
    reason: 'CREATED' | 'REASSIGNED' = 'CREATED',
    baseUrl?: string,
  ): void {
    void this.send(task, reason, baseUrl).catch((err) => {
      console.error('❌ [TaskNotificationService] Error notificando tarea:', err?.message || err);
    });
  }

  private static async send(
    task: TaskLike,
    reason: 'CREATED' | 'REASSIGNED',
    baseUrl?: string,
  ): Promise<void> {
    const assignee = await prisma.user.findUnique({
      where: { id: task.assignedToId },
      select: { id: true, fullName: true, phone: true, role: true },
    });

    if (!assignee) return;

    const creator =
      task.createdBy ||
      (task.createdById
        ? await prisma.user.findUnique({
            where: { id: task.createdById },
            select: { id: true, fullName: true },
          })
        : null);

    const crmUrl = (baseUrl?.replace(/\/$/, '') || getCrmUrl());
    const taskUrl = `${crmUrl}/dashboard`;
    const due = formatDueDate(task.dueDate);
    const priority = task.priority || 'MEDIA';

    // 1) Push notification (PWA / navegador) solo al usuario asignado.
    //    La URL es relativa para que el Service Worker navegue en el origen correcto del CRM.
    try {
      await PushNotificationService.sendToUserIds([assignee.id], {
        title: reason === 'REASSIGNED' ? '📌 Tarea reasignada a ti' : '📌 Nueva tarea asignada',
        body: `${task.title} · Prioridad ${priority} · ${due}`,
        url: '/dashboard',
        type: 'TASK',
        taskId: task.id,
        queueType: assignee.role === 'ADMIN_MAYRA' ? 'GERENCIAL_MAYRA' : 'OPERATIVA_CHICAS',
      });
    } catch (pushErr: any) {
      console.error(
        `⚠️ [TaskNotificationService] Push falló para ${assignee.fullName}; se intentará WhatsApp:`,
        pushErr?.message || pushErr,
      );
    }

    // 2) WhatsApp al teléfono del asignado.
    const phoneFallback =
      assignee.role === 'ADMIN_MAYRA' ? process.env.MAYRA_PERSONAL_PHONE : undefined;
    const targetPhone = (assignee.phone || phoneFallback || process.env.TASK_ALERT_PHONE || '').trim();

    if (!targetPhone || targetPhone.replace(/\D/g, '').length < 9) {
      console.log(
        `ℹ️ [TaskNotificationService] ${assignee.fullName} no tiene teléfono registrado; se envió solo push.`,
      );
      return;
    }

    const creatorName = creator?.fullName ? creator.fullName : 'Mayra Castillo';
    const lines = [
      reason === 'REASSIGNED'
        ? `🔁 *Tarea reasignada a ti — CRM Mayra Castillo*`
        : `🔔 *Nueva tarea asignada — CRM Mayra Castillo*`,
      ``,
      `📌 *Tarea:* ${task.title}`,
      `⚡ *Prioridad:* ${priority}`,
      `📅 *Fecha límite:* ${due}`,
      `👤 *Asignada por:* ${creatorName}`,
    ];

    if (task.description && task.description.trim()) {
      lines.push('', `📝 *Detalle:*`, stripInternalTags(task.description).slice(0, 600));
    }

    lines.push('', `👉 Revisa el CRM aquí: ${taskUrl}`);

    const result = await WhatsAppOutboundService.sendText({
      phone: targetPhone,
      text: lines.join('\n'),
    });

    if (result.success) {
      console.log(
        `📲 [TaskNotificationService] WhatsApp de tarea #${task.id} enviado a ${assignee.fullName} (${targetPhone})`,
      );
    } else {
      console.error(
        `⚠️ [TaskNotificationService] No se pudo enviar WhatsApp a ${assignee.fullName}: ${result.error}`,
      );
    }
  }
}
