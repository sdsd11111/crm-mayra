// backend/src/services/SriTaskCronService.ts
import { prisma } from '../lib/prisma';
import {
  extractNovenoDigito,
  getObligationsForMonth,
  AUTOMATED_CALENDAR_CATALOG,
  ScheduledObligation,
} from '../utils/sriUtils';
import { EvolutionApiService } from './EvolutionApiService';
import { PushNotificationService } from './PushNotificationService';
import {
  obligationUsesNinthDigit,
  periodLabel,
  regimenLabel,
  phoneLabel,
  realPhone,
  stripInternalTags,
} from '../utils/taskTextUtils';

let ioInstance: any = null;

export interface SriTaskRunResult {
  evaluated: number;
  createdTasks: number;
  skippedExisting: number;
  errors: number;
  details: Array<{
    taxpayer: string;
    ruc: string;
    obligationCode: string;
    obligationLabel: string;
    dueDate: string;
    action: 'CREATED' | 'SKIPPED_EXISTING' | 'NOT_DUE';
    assigneeId?: number | null;
    assigneeName?: string | null;
  }>;
}

export interface MorningDispatchResult {
  total: number;
  sent: number;
  skipped: number;
  warnings: string[];
}

export class SriTaskCronService {
  public static setSocketIo(io: any) {
    ioInstance = io;
  }

  /**
   * Genera de forma automática e idempotente todas las tareas tributarias,
   * laborales y societarias del calendario Ecuador que vencen HOY (08:00 AM).
   *
   * @param referenceDate Fecha de evaluación (por defecto: ahora en Ecuador)
   */
  public static async generateDailySriTasks(referenceDate: Date = new Date()): Promise<SriTaskRunResult> {
    // Normalizar a zona horaria de Ecuador (UTC-5)
    const ecDateStr = referenceDate.toLocaleString('en-US', { timeZone: 'America/Guayaquil' });
    const ecNow = new Date(ecDateStr);

    const year = ecNow.getFullYear();
    const month = ecNow.getMonth() + 1; // 1-12

    const startOfToday = new Date(ecNow);
    startOfToday.setHours(0, 0, 0, 0);

    const endOfToday = new Date(ecNow);
    endOfToday.setHours(23, 59, 59, 999);

    const todayIsoDate = `${year}-${String(month).padStart(2, '0')}-${String(ecNow.getDate()).padStart(2, '0')}`;
    console.log(`⚡ [SriTaskCronService] Evaluando calendario completo para fecha Ecuador: ${todayIsoDate}`);

    // 1. Obtener usuarios para asignación (Mayra como supervisora y asistentes operativas)
    const [mayra, assistants] = await Promise.all([
      prisma.user.findFirst({ where: { role: 'ADMIN_MAYRA' } }),
      prisma.user.findMany({ where: { role: 'ASISTENTE', isActive: true } }),
    ]);

    if (!mayra) {
      console.error('❌ [SriTaskCronService] No se encontró la cuenta principal de ADMIN_MAYRA.');
      return { evaluated: 0, createdTasks: 0, skippedExisting: 0, errors: 1, details: [] };
    }

    // 2. Obtener contribuyentes activos (no cerrados)
    const taxpayers = await prisma.taxpayer.findMany({
      where: {
        regimen: { not: 'INACTIVO_CERRADO' },
      },
      include: {
        clientOwner: { select: { id: true, fullName: true, whatsappPhone: true } },
      },
    });

    let createdTasks = 0;
    let skippedExisting = 0;
    let errors = 0;
    const details: SriTaskRunResult['details'] = [];
    const periodKey = `${year}-${String(month).padStart(2, '0')}`;

    let assistantRoundRobin = 0;

    for (const t of taxpayers) {
      const obligations = getObligationsForMonth(t, year, month);
      if (obligations.length === 0) continue;

      const noveno = extractNovenoDigito(t.ruc);
      const rucLabel = t.ruc || 'Sin RUC';

      for (const ob of obligations) {
        const isDueToday = ob.dueDate >= startOfToday && ob.dueDate <= endOfToday;

        if (!isDueToday) {
          details.push({
            taxpayer: t.razonSocial,
            ruc: rucLabel,
            obligationCode: ob.code,
            obligationLabel: ob.label,
            dueDate: ob.dueDate.toISOString().split('T')[0],
            action: 'NOT_DUE',
          });
          continue;
        }

        // Verificar si ya tiene documento de ESTA obligación cargado en este período.
        // Se usa serviceTag (código de obligación) y se conserva el fallback por
        // categoría para documentos antiguos.
        const existingDoc = await prisma.document.findFirst({
          where: {
            taxpayerId: t.id,
            periodYear: year,
            periodMonth: month,
            OR: [
              { serviceTag: ob.code },
              { serviceTag: ob.docCategory },
              { serviceTag: null, category: ob.docCategory },
            ],
          },
          select: { id: true },
        });
        if (existingDoc) {
          skippedExisting++;
          details.push({
            taxpayer: t.razonSocial,
            ruc: rucLabel,
            obligationCode: ob.code,
            obligationLabel: ob.label,
            dueDate: ob.dueDate.toISOString().split('T')[0],
            action: 'SKIPPED_EXISTING',
          });
          continue;
        }

        // 3. IDEMPOTENCIA por obligación + período (y compatibilidad con tareas legadas)
        const obTag = `[OBL:${ob.code}:${periodKey}]`;
        const isLegacyPrimary =
          ob.code === 'IVA_MENSUAL' || ob.code === 'IVA_SEMESTRAL' || ob.code === 'RENTA_PN';

        const existingTask = await prisma.task.findFirst({
          where: {
            OR: [
              {
                taxpayerId: t.id,
                description: { contains: obTag },
              },
              ...(isLegacyPrimary
                ? [
                    {
                      title: { contains: t.razonSocial },
                      description: { contains: periodKey },
                      serviceConcept: 'Declaración SRI',
                    },
                  ]
                : []),
            ],
          },
          select: { id: true },
        });

        if (existingTask) {
          skippedExisting++;
          details.push({
            taxpayer: t.razonSocial,
            ruc: rucLabel,
            obligationCode: ob.code,
            obligationLabel: ob.label,
            dueDate: ob.dueDate.toISOString().split('T')[0],
            action: 'SKIPPED_EXISTING',
          });
          continue;
        }

        // Evitar doble cobro de autoBillAmount si ya existe otra tarea facturable este mes
        let effectiveServiceAmount = ob.suggestedAmount;
        if (effectiveServiceAmount && effectiveServiceAmount > 0 && !ob.isPrimaryBilling) {
          const alreadyBilledTask = await prisma.task.findFirst({
            where: {
              taxpayerId: t.id,
              periodYear: year,
              periodMonth: month,
              serviceAmount: { gt: 0 },
            },
            select: { id: true },
          });
          if (alreadyBilledTask && Number(t.autoBillAmount || 0) === effectiveServiceAmount) {
            effectiveServiceAmount = null;
          }
        }

        // 4. Asignación equitativa: Proyecciones de renta y Supercias complejas pueden ir a asistentes o Mayra
        let targetAssigneeId = mayra.id;
        if (assistants.length > 0) {
          const selected = assistants[assistantRoundRobin % assistants.length];
          targetAssigneeId = selected.id;
          assistantRoundRobin++;
        }

        const obligationTitle = `⚡ ${ob.label}: ${t.razonSocial}`;
        const clientPhone = phoneLabel(t.clientOwner.whatsappPhone);
        const usesNinthDigit = obligationUsesNinthDigit(ob.code);
        const descriptionLines = [
          `Obligación: ${ob.label}.`,
          `Período: ${periodLabel(year, month)}.`,
          `Régimen: ${regimenLabel(t.regimen)}.`,
        ];
        if (usesNinthDigit) {
          descriptionLines.push(`Vence según el 9no dígito del RUC (${noveno ?? 'N/A'}).`);
        }
        descriptionLines.push(
          `Fecha límite: ${ob.dueDate.toLocaleDateString('es-EC', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })} (vence hoy).`,
          `RUC: ${rucLabel} · Cliente: ${t.clientOwner.fullName}.`,
        );
        if (clientPhone !== 'sin teléfono registrado') {
          descriptionLines.push(`WhatsApp del cliente: ${clientPhone}.`);
        }
        descriptionLines.push(
          `📌 ${ob.notes}`,
          '',
          // Etiqueta técnica para idempotencia y cobro. Se oculta al mostrar.
          obTag,
        );
        const taskDescription = descriptionLines.join('\n');

        try {
          const newTask = await prisma.task.create({
            data: {
              title: obligationTitle.slice(0, 190),
              description: taskDescription,
              priority: ob.priority,
              status: 'PENDIENTE',
              dueDate: ob.dueDate,
              createdById: mayra.id,
              assignedToId: targetAssigneeId,
              taxpayerId: t.id,
              serviceConcept: ob.serviceConcept,
              serviceAmount:
                effectiveServiceAmount && effectiveServiceAmount > 0 ? effectiveServiceAmount : null,
              serviceTag: ob.docCategory,
              periodYear: year,
              periodMonth: month,
            },
            include: {
              assignedTo: { select: { id: true, fullName: true, username: true } },
              createdBy: { select: { id: true, fullName: true, username: true } },
            },
          });

          createdTasks++;
          details.push({
            taxpayer: t.razonSocial,
            ruc: rucLabel,
            obligationCode: ob.code,
            obligationLabel: ob.label,
            dueDate: ob.dueDate.toISOString().split('T')[0],
            action: 'CREATED',
            assigneeId: targetAssigneeId,
            assigneeName: newTask.assignedTo?.fullName || null,
          });

          if (ioInstance) {
            ioInstance.emit('task:created', {
              task: { ...newTask, description: stripInternalTags(newTask.description) },
              source: 'SRI_AUTO_CRON',
            });
          }
        } catch (err) {
          console.error(
            `❌ [SriTaskCronService] Error creando tarea (${ob.code}) para ${t.razonSocial}:`,
            err
          );
          errors++;
        }
      }
    }

    console.log(
      `✅ [SriTaskCronService] Finalizado: ${createdTasks} tareas creadas, ${skippedExisting} omitidas por idempotencia.`
    );

    // 5b. Crear tarea de supervisión para Mayra si se crearon tareas hoy (idempotente por día)
    if (createdTasks > 0) {
      const existingSupervision = await prisma.task.findFirst({
        where: {
          assignedToId: mayra.id,
          title: { startsWith: '📋 Supervisar Obligaciones del día' },
          description: { contains: todayIsoDate },
        },
      });
      if (!existingSupervision) {
        const createdNames = details
          .filter((d) => d.action === 'CREATED')
          .map((d) => `• ${d.taxpayer} — ${d.obligationLabel}`)
          .join('\n');
        await prisma.task.create({
          data: {
            title: `📋 Supervisar Obligaciones del día (${createdTasks})`,
            description: `Verificar que las asistentes hayan completado y subido a Bóveda Digital las ${createdTasks} obligaciones programadas para hoy (${todayIsoDate}):\n\n${createdNames}`,
            priority: 'ALTA',
            status: 'PENDIENTE',
            dueDate: endOfToday,
            createdById: mayra.id,
            assignedToId: mayra.id,
          },
        });
      }
    }

    // 6. Avisos matutinos: resumen para Mayra y aviso individual (push + WhatsApp)
    //    a cada asistente, solo con las tareas que le fueron asignadas.
    if (createdTasks > 0) {
      await this.sendMorningMessages({
        mayra,
        assistants,
        createdTasks,
        details: details.filter((d) => d.action === 'CREATED'),
        dateStr: ecNow.toLocaleDateString('es-EC', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        }),
      });
    }

    return {
      evaluated: taxpayers.length,
      createdTasks,
      skippedExisting,
      errors,
      details,
    };
  }

  /**
   * Genera una vista previa del calendario mensual completo sin crear tareas,
   * mostrando qué obligaciones saldrán y en qué fecha exacta para cada contribuyente.
   */
  public static async getMonthlyCalendarPreview(year: number, month: number): Promise<{
    year: number;
    month: number;
    catalog: typeof AUTOMATED_CALENDAR_CATALOG;
    totalScheduled: number;
    byObligation: Record<string, { name: string; count: number }>;
    items: Array<{
      taxpayerId: number;
      razonSocial: string;
      ruc: string | null;
      regimen: string;
      clientName: string;
      obligation: ScheduledObligation;
    }>;
  }> {
    const taxpayers = await prisma.taxpayer.findMany({
      where: { regimen: { not: 'INACTIVO_CERRADO' } },
      include: { clientOwner: { select: { fullName: true } } },
      orderBy: { razonSocial: 'asc' },
    });

    const items: Array<{
      taxpayerId: number;
      razonSocial: string;
      ruc: string | null;
      regimen: string;
      clientName: string;
      obligation: ScheduledObligation;
    }> = [];
    const byObligation: Record<string, { name: string; count: number }> = {};

    for (const t of taxpayers) {
      const obligations = getObligationsForMonth(t, year, month);
      for (const ob of obligations) {
        items.push({
          taxpayerId: t.id,
          razonSocial: t.razonSocial,
          ruc: t.ruc,
          regimen: t.regimen,
          clientName: t.clientOwner.fullName,
          obligation: ob,
        });
        if (!byObligation[ob.code]) {
          byObligation[ob.code] = { name: ob.label, count: 0 };
        }
        byObligation[ob.code].count++;
      }
    }

    items.sort((a, b) => a.obligation.dueDay - b.obligation.dueDay);

    return {
      year,
      month,
      catalog: AUTOMATED_CALENDAR_CATALOG,
      totalScheduled: items.length,
      byObligation,
      items,
    };
  }

  /**
   * Avisos matutinos de las tareas generadas:
   *  - Mayra recibe el resumen completo (supervisión) por WhatsApp.
   *  - Cada asistente recibe únicamente SUS tareas por push (PWA) y WhatsApp.
   *    Así el aviso distingue a qué asistente corresponde cada tarea.
   *
   * Devuelve un reporte de entrega para poder avisar en pantalla si faltó
   * configurar un teléfono o si Evolution API rechazó el mensaje.
   */
  private static async sendMorningMessages(params: {
    mayra: { id: number; fullName: string; phone?: string | null; role?: string };
    assistants: Array<{ id: number; fullName: string; phone?: string | null; role?: string }>;
    createdTasks: number;
    details: Array<{
      taxpayer: string;
      ruc: string;
      obligationLabel: string;
      dueDate: string;
      assigneeId?: number | null;
      assigneeName?: string | null;
    }>;
    dateStr: string;
  }): Promise<MorningDispatchResult> {
    const { mayra, assistants, createdTasks, details, dateStr } = params;
    const result: MorningDispatchResult = {
      total: createdTasks,
      sent: 0,
      skipped: 0,
      warnings: [],
    };

    const crmUrl = (
      process.env.FRONTEND_URL ||
      process.env.CRM_PUBLIC_URL ||
      process.env.CORS_ORIGIN ||
      'http://localhost:3000'
    ).replace(/\/$/, '');

    // 1) Resumen completo para Mayra (supervisión).
    const mayraPhone =
      realPhone(process.env.MAYRA_PERSONAL_PHONE) || realPhone(mayra.phone);

    if (!mayraPhone) {
      const warning =
        'Mayra no tiene WhatsApp configurado. Configure MAYRA_PERSONAL_PHONE o el teléfono del usuario Mayra en Configuración → Equipo.';
      console.warn(`⚠️ [SriTaskCronService] ${warning}`);
      result.skipped++;
      result.warnings.push(warning);
    } else {
      const clientListPreview = details
        .slice(0, 15)
        .map((d, idx) => `${idx + 1}. *${d.taxpayer}* — ${d.obligationLabel} (RUC: ${d.ruc})`)
        .join('\n');
      const extraCount =
        details.length > 15 ? `\n_...y ${details.length - 15} obligación(es) más._` : '';

      const message = [
        `👩‍💼 *Resumen Matutino de Obligaciones — Ing. Mayra Castillo*`,
        `📅 *Fecha:* ${dateStr}`,
        `⚡ *Total de obligaciones que vencen hoy:* ${createdTasks}`,
        ``,
        `📋 *Detalle del día:*`,
        clientListPreview + extraCount,
        ``,
        `_Las tareas ya han sido distribuidas automáticamente a tus asistentes en el CRM._`,
      ].join('\n');

      try {
        const res = await EvolutionApiService.sendTextMessage({
          number: mayraPhone,
          text: message,
        });
        if (res.success) {
          result.sent++;
          console.log(
            `📲 [SriTaskCronService] Resumen matutino enviado a Mayra (${mayraPhone})`,
          );
        } else {
          result.skipped++;
          result.warnings.push(`No se pudo enviar el resumen a Mayra: ${res.error || 'Evolution API rechazó el mensaje.'}`);
          console.error(
            `❌ [SriTaskCronService] No se pudo enviar resumen a Mayra (${mayraPhone}):`,
            res.error,
          );
        }
      } catch (err: any) {
        result.skipped++;
        result.warnings.push(`Error enviando resumen a Mayra: ${err.message}`);
        console.error(
          `❌ [SriTaskCronService] Error enviando resumen a Mayra:`,
          err.message,
        );
      }
    }

    // 2) Aviso individual a cada asistente: solo sus tareas asignadas.
    for (const a of assistants) {
      const mine = details.filter((d) => d.assigneeId === a.id);
      if (mine.length === 0) continue;

      // Push (PWA / navegador) al usuario exacto.
      try {
        const first = mine[0];
        const rest = mine.length - 1;
        await PushNotificationService.sendToUserIds([a.id], {
          title:
            mine.length === 1
              ? '📌 Nueva tarea asignada'
              : `📌 ${mine.length} tareas asignadas para hoy`,
          body:
            mine.length === 1
              ? `${first.taxpayer} — ${first.obligationLabel}`
              : `${first.taxpayer} — ${first.obligationLabel} y ${rest} más`,
          url: '/dashboard',
          type: 'TASK',
          queueType: 'OPERATIVA_CHICAS',
        });
      } catch (err: any) {
        console.error(
          `❌ [SriTaskCronService] Error enviando push a ${a.fullName}:`,
          err?.message || err,
        );
      }

      // WhatsApp con la lista personal (solo lo asignado a esta asistente).
      const phone = realPhone(a.phone);
      if (!phone) {
        const warning = `${a.fullName} no tiene WhatsApp configurado; recibió solo la notificación push. Complete su teléfono en Configuración → Equipo.`;
        console.warn(`⚠️ [SriTaskCronService] ${warning}`);
        result.skipped++;
        result.warnings.push(warning);
        continue;
      }

      const personalPreview = mine
        .slice(0, 15)
        .map((d, idx) => `${idx + 1}. *${d.taxpayer}* — ${d.obligationLabel} (RUC: ${d.ruc})`)
        .join('\n');
      const personalExtra =
        mine.length > 15 ? `\n_...y ${mine.length - 15} tarea(s) más._` : '';

      const personalMessage = [
        `👋 *Hola ${a.fullName} — Tareas asignadas para hoy*`,
        `📅 *Fecha:* ${dateStr}`,
        `⚡ *Tareas asignadas a ti:* ${mine.length}`,
        ``,
        `📋 *Tu lista:*`,
        personalPreview + personalExtra,
        ``,
        `👉 Revisa tu módulo de tareas en el CRM: ${crmUrl}/dashboard`,
      ].join('\n');

      try {
        const res = await EvolutionApiService.sendTextMessage({
          number: phone,
          text: personalMessage,
        });
        if (res.success) {
          result.sent++;
          console.log(
            `📲 [SriTaskCronService] WhatsApp de tareas enviado a ${a.fullName} (${phone}) — ${mine.length} tarea(s)`,
          );
        } else {
          result.skipped++;
          result.warnings.push(
            `No se pudo enviar WhatsApp a ${a.fullName}: ${res.error || 'Evolution API rechazó el mensaje.'}`,
          );
          console.error(
            `❌ [SriTaskCronService] No se pudo enviar WhatsApp a ${a.fullName} (${phone}):`,
            res.error,
          );
        }
      } catch (err: any) {
        result.skipped++;
        result.warnings.push(`Error enviando WhatsApp a ${a.fullName}: ${err.message}`);
        console.error(
          `❌ [SriTaskCronService] Error enviando WhatsApp a ${a.fullName}:`,
          err.message,
        );
      }
    }

    return result;
  }
}
