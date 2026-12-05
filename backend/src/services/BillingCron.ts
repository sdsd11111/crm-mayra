// backend/src/services/BillingCron.ts
import cron from 'node-cron';
import { prisma } from '../lib/prisma';
import { EntryType, BankAccount, BillingFrequency } from '@prisma/client';
import { PdfService } from './PdfService';
import { BunnyStorageService } from './BunnyStorageService';
import { OutboundQueueService } from './bot/outboundQueueService';
import { calculateClientBalance } from '../utils/balanceUtils';
import { SriTaskCronService } from './SriTaskCronService';
import { EmailService } from './EmailService';

const CRON_TZ = 'America/Guayaquil';

/** Un teléfono es utilizable solo si no es el marcador PENDING_<RUC>. */
function isDeliverablePhone(phone?: string | null): boolean {
  if (!phone) return false;
  const raw = String(phone).trim();
  if (!raw || /^PENDING_/i.test(raw)) return false;
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 9 && digits.length <= 15;
}

/**
 * Clave YYYY-MM-DD de una fecha.
 * Las fechas de formulario se guardan como medianoche UTC; en ese caso se usa
 * el día UTC para no restar un día en Ecuador. Las fechas con hora se pasan a
 * hora de Ecuador.
 */
function dateKeyInEcuador(value: Date): string {
  const isUtcMidnight =
    value.getUTCHours() === 0 &&
    value.getUTCMinutes() === 0 &&
    value.getUTCSeconds() === 0 &&
    value.getUTCMilliseconds() === 0;
  if (isUtcMidnight) return value.toISOString().slice(0, 10);
  return value.toLocaleDateString('en-CA', { timeZone: CRON_TZ });
}

export class BillingCron {
  /**
   * Ejecuta la facturación automática para un mes y año específico.
   * Utilizable tanto por el Cron programado como manualmente para pruebas.
   */
  public static async executeBillingRun(referenceDate: Date = new Date()): Promise<{
    processed: number;
    createdEntries: number;
    totalAmount: number;
  }> {
    const currentMonth = referenceDate.getMonth() + 1;
    const currentYear = referenceDate.getFullYear();
    const periodText = `${currentYear}-${String(currentMonth).padStart(2, '0')}`;

    console.log(`⏰ [BillingCron] Iniciando ciclo de facturación para período ${periodText}...`);

    const taxpayers = await prisma.taxpayer.findMany({
      where: {
        autoBillFreq: { not: BillingFrequency.NONE },
        autoBillAmount: { gt: 0 },
      },
      include: { clientOwner: true },
    });

    let createdEntries = 0;
    let totalAmount = 0;

    for (const t of taxpayers) {
      let shouldBill = false;
      let conceptLabel = '';

      if (t.autoBillFreq === BillingFrequency.MENSUAL) {
        shouldBill = true;
        conceptLabel = `Honorarios Contables Mensuales (${periodText})`;
      } else if (t.autoBillFreq === BillingFrequency.SEMESTRAL) {
        if (currentMonth === 1 || currentMonth === 7) {
          shouldBill = true;
          conceptLabel = `Honorarios Semestrales Semestre ${currentMonth === 1 ? 'I' : 'II'}/${currentYear}`;
        }
      } else if (t.autoBillFreq === BillingFrequency.ANUAL) {
        if (
          (t.regimen === 'COMPANIA_SUPERCIAS' && currentMonth === 4) ||
          (t.regimen !== 'COMPANIA_SUPERCIAS' && currentMonth === 3)
        ) {
          shouldBill = true;
          conceptLabel = `Honorarios Declaración Anual ${currentYear}`;
        }
      }

      // Priorizar servicesBreakdown si existe
      const rawBreakdown = t.servicesBreakdown || t.declaDetalle;
      let servicesList: Array<{ concepto: string; monto: number; freq?: string }> = [];
      if (rawBreakdown && rawBreakdown.trim().startsWith('[') && rawBreakdown.trim().endsWith(']')) {
        try {
          const parsed = JSON.parse(rawBreakdown);
          if (Array.isArray(parsed) && parsed.length > 0) {
            servicesList = parsed
              .filter(s => s && typeof s.concepto === 'string' && Number(s.monto) > 0)
              .map(s => ({
                concepto: String(s.concepto).trim(),
                monto: Number(s.monto),
                freq: s.freq ? String(s.freq).toUpperCase() : undefined,
              }));
          }
        } catch (_) {
          // Si no es JSON válido, usamos el concepto normal
        }
      }

      if (servicesList.length === 0) {
        if (!shouldBill) continue;
        const baseAmount = Number(t.autoBillAmount);
        if (baseAmount > 0) {
          const customConcept = t.declaDetalle && !t.declaDetalle.startsWith('[') ? t.declaDetalle.trim() : conceptLabel;
          servicesList = [{ concepto: `${customConcept} - ${t.razonSocial}`, monto: baseAmount }];
        }
      }

      for (let sIndex = 0; sIndex < servicesList.length; sIndex++) {
        const service = servicesList[sIndex];
        const finalAmount = service.monto;

        // Si el servicio individual tiene su propia frecuencia, evaluar si le toca facturarse este mes
        const effectiveFreq = service.freq || t.autoBillFreq;
        let serviceShouldBill = false;
        if (effectiveFreq === 'MENSUAL') {
          serviceShouldBill = true;
        } else if (effectiveFreq === 'SEMESTRAL') {
          if (currentMonth === 1 || currentMonth === 7) serviceShouldBill = true;
        } else if (effectiveFreq === 'ANUAL') {
          if (
            (t.regimen === 'COMPANIA_SUPERCIAS' && currentMonth === 4) ||
            (t.regimen !== 'COMPANIA_SUPERCIAS' && currentMonth === 3)
          ) {
            serviceShouldBill = true;
          }
        } else if (effectiveFreq === 'NONE') {
          serviceShouldBill = false;
        } else {
          serviceShouldBill = shouldBill;
        }

        if (!serviceShouldBill) continue;

        const fullConcept = service.concepto.includes(t.razonSocial)
          ? `${service.concepto} (${periodText})`
          : `${service.concepto} (${periodText}) - ${t.razonSocial}`;

        // Subíndice de período para idempotencia en MySQL si hay múltiples servicios
        const subPeriodText = servicesList.length > 1 ? `${periodText}-S${sIndex + 1}` : periodText;

        try {
          await prisma.ledgerEntry.create({
            data: {
              clientOwnerId: t.clientOwnerId,
              taxpayerId: t.id,
              entryType: EntryType.CARGO_AUTOMATICO,
              concept: fullConcept,
              periodText: subPeriodText,
              amount: finalAmount,
              bankAccount: BankAccount.NO_APLICA,
            },
          });
          createdEntries++;
          totalAmount += finalAmount;
        } catch (err: any) {
          if (err?.code === 'P2002') {
            console.log(`   ⭕ Cargo ya existe para ${t.razonSocial} (${subPeriodText}). Omitiendo.`);
            continue;
          }
          throw err;
        }
      }
    }

    console.log(
      `✅ [BillingCron] Ciclo finalizado: ${createdEntries} cargos generados por un total de $${totalAmount.toFixed(2)}.`
    );

    return {
      processed: taxpayers.length,
      createdEntries,
      totalAmount: Number(totalAmount.toFixed(2)),
    };
  }

  /**
   * Encola el Estado de Cuenta (PDF) por WhatsApp a todos los clientes con saldo > $0
   * a través de la cola OutboundQueueService (anti-baneo con cadencia 25-55s en horario laboral).
   * Se dispara automáticamente los días 1-5 de cada mes a las 09:00 AM.
   * También puede dispararse manualmente desde el Dashboard.
   */
  public static async executeCollectionRun(): Promise<{ enqueued: number; errors: number }> {
    console.log('📲 [BillingCron] Iniciando encolamiento masivo de cobranza por WhatsApp...');

    // Obtener todos los ClientOwners con saldo pendiente
    const clients = await prisma.clientOwner.findMany({
      where: { whatsappPhone: { not: '' } },
      include: {
        taxpayers: true,
        ledgerEntries: true,
      },
    });

    let enqueued = 0;
    let errors = 0;

    for (const client of clients) {
      // Calcular saldo total usando la fuente única de verdad
      const balance = calculateClientBalance(client.ledgerEntries);

      if (balance <= 0) continue;

      try {
        const monthName = new Date().toLocaleString('es-EC', { month: 'long', year: 'numeric' });
        const textContent =
          `Estimado/a *${client.fullName}*, le saludamos del Estudio Contable Mayra Castillo. 🏢\n\n` +
          `Le adjuntamos su *Estado de Cuenta de ${monthName}*. Su saldo pendiente es de *$${balance.toFixed(2)}*.\n\n` +
          `Para cancelar puede hacerlo a nuestras cuentas bancarias (Pichincha, Banco de Loja o JEP) ` +
          `y enviar el comprobante a este mismo número. ¡Gracias por su confianza! 🙏`;

        // Generar PDF estado de cuenta y subirlo a BunnyStorage
        const pdfBuffer = await PdfService.generateStatement(client.id);
        const fileName = `Estado_Cuenta_${client.fullName.replace(/\s+/g, '_')}_${Date.now()}.pdf`;
        const uploadResult = await BunnyStorageService.uploadWhatsappMedia({
          phone: client.whatsappPhone,
          fileName,
          fileBuffer: pdfBuffer,
          contentType: 'application/pdf',
        });

        // Si el teléfono aún es PENDING_, no encolar en WhatsApp; enviar por correo si tiene email
        if (client.whatsappPhone.startsWith('PENDING_')) {
          const fallbackEmail = client.email || client.taxpayers[0]?.email;
          if (fallbackEmail) {
            await EmailService.sendEmail({
              to: fallbackEmail,
              subject: `Estado de Cuenta - ${client.fullName} | Estudio Contable Mayra Castillo`,
              html: EmailService.getDocumentDeliveryHtml({
                clientName: client.fullName,
                documentTitle: `Estado de Cuenta Consolidado (Saldo pendiente: $${balance.toFixed(2)})`,
                notes: 'Adjuntamos el detalle actualizado de sus servicios y abonos en el Estudio Contable.',
              }),
              attachments: [{ filename: fileName, content: pdfBuffer, contentType: 'application/pdf' }],
            });
            enqueued++;
            console.log(`   📧 Cobranza enviada por correo a ${client.fullName} (${fallbackEmail}) — Saldo: $${balance.toFixed(2)}`);
          }
          continue;
        }

        await OutboundQueueService.enqueue({
          whatsappPhone: client.whatsappPhone,
          jobType: 'COBRANZA_MENSUAL',
          textContent,
          mediaUrl: uploadResult?.bunnyUrl || undefined,
          fileName,
        });

        enqueued++;
        console.log(`   📥 Cobranza encolada para ${client.fullName} (${client.whatsappPhone}) — Saldo: $${balance.toFixed(2)}`);
      } catch (err) {
        errors++;
        console.error(`   ❌ Error encolando cobranza para ${client.fullName}:`, err);
      }
    }

    console.log(`📲 [CobranzaCron] Finalizado: ${enqueued} encolados, ${errors} errores.`);
    return { enqueued, errors };
  }

  /**
   * Revisa promesas de pago vencidas/pendientes y envía UN solo recordatorio
   * por cliente, con la lista/tabla de todas sus promesas.
   *
   * Corre todos los días a las 09:00 (no solo los primeros días del mes).
   * - El día de la promesa: envía un aviso y la deja PENDIENTE.
   * - Si no paga: se marca VENCIDA en silencio, sin enviar otro WhatsApp.
   *   El seguimiento queda para el cobrador o para la cobranza del próximo mes.
   */
  public static async executePromiseReminders(): Promise<{ enqueued: number }> {
    console.log('⏰ [BillingCron] Revisando promesas de pago pendientes para encolar...');

    const todayKey = new Date().toLocaleDateString('en-CA', { timeZone: CRON_TZ });

    const allPending = await prisma.paymentPromise.findMany({
      where: { status: 'PENDIENTE' },
      include: { clientOwner: true },
      orderBy: { promisedDate: 'asc' },
    });

    // Solo las que vencen hoy o ya están vencidas (no las de mañana).
    const duePromises = allPending.filter(
      (p) => dateKeyInEcuador(p.promisedDate) <= todayKey,
    );

    const byClient = new Map<
      number,
      {
        client: (typeof duePromises)[number]['clientOwner'];
        promises: typeof duePromises;
      }
    >();

    for (const promise of duePromises) {
      const existing = byClient.get(promise.clientOwnerId);
      if (existing) {
        existing.promises.push(promise);
      } else {
        byClient.set(promise.clientOwnerId, {
          client: promise.clientOwner,
          promises: [promise],
        });
      }
    }

    let enqueued = 0;

    for (const { client, promises } of byClient.values()) {
      const dueToday = promises.filter(
        (p) => dateKeyInEcuador(p.promisedDate) === todayKey,
      );
      const overdue = promises.filter(
        (p) => dateKeyInEcuador(p.promisedDate) < todayKey,
      );

      // Las promesas que ya pasaron su fecha se marcan VENCIDAS en silencio:
      // no se envía otro WhatsApp. El seguimiento queda para el cobrador o
      // para la cobranza mensual del próximo mes.
      if (overdue.length > 0) {
        await prisma.paymentPromise.updateMany({
          where: { id: { in: overdue.map((p) => p.id) } },
          data: { status: 'VENCIDA' },
        });
      }

      // Solo se envía mensaje si hay al menos una promesa que vence HOY.
      if (dueToday.length === 0) continue;

      if (!isDeliverablePhone(client.whatsappPhone)) {
        console.log(
          `   ℹ️ Promesa(s) de ${client.fullName} omitida(s): teléfono no válido (${client.whatsappPhone}).`,
        );
        continue;
      }

      const detailLines = dueToday.map((p, idx) => {
        const amount = p.promisedAmount
          ? `$${Number(p.promisedAmount).toFixed(2)}`
          : 'Monto no indicado';
        const date = p.promisedDate.toLocaleDateString('es-EC', {
          timeZone: CRON_TZ,
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
        });
        const note = p.notes ? ` — ${p.notes}` : '';
        return `${idx + 1}. *${date}* · ${amount}${note}`;
      });

      const total = dueToday.reduce(
        (acc, p) => acc + Number(p.promisedAmount || 0),
        0,
      );

      const lines = [
        `Hola *${client.fullName}*, le saludamos del Estudio Contable Mayra Castillo. 👋`,
        ``,
        `Le recordamos que hoy es la fecha acordada para su pago:`,
        ``,
        ...detailLines,
      ];

      if (total > 0) {
        lines.push('', `*Total prometido:* $${total.toFixed(2)}`);
      }

      lines.push(
        '',
        `Puede realizar el depósito a nuestras cuentas: Banco Pichincha, Banco de Loja o Cooperativa JEP, y enviarnos el comprobante. ¡Gracias! 💙`,
      );

      try {
        await OutboundQueueService.enqueue({
          whatsappPhone: client.whatsappPhone,
          jobType: 'PROMESA_HOY',
          textContent: lines.join('\n'),
        });

        enqueued++;
        console.log(
          `   📱 Recordatorio de ${dueToday.length} promesa(s) del día encolado para ${client.fullName} (${client.whatsappPhone})`,
        );
      } catch (err) {
        console.error(`   ❌ Error encolando recordatorio a ${client.fullName}:`, err);
      }
    }

    console.log(`⏰ [PromisesReminder] Finalizado: ${enqueued} clientes encolados.`);
    return { enqueued };
  }

  public static async checkFirmaExpiry(): Promise<{ enqueued: number }> {
    console.log('🔑 [BillingCron] Verificando firmas electrónicas por expirar a 30 días para retención y venta...');

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const alertThreshold = new Date(today);
    alertThreshold.setDate(alertThreshold.getDate() + 30); // 30 días como exige Mayra

    const expiringTaxpayers = await prisma.taxpayer.findMany({
      where: {
        firmaExpira: {
          gte: today,
          lte: alertThreshold,
        },
      },
      include: {
        clientOwner: true,
      },
    });

    let enqueued = 0;

    for (const taxpayer of expiringTaxpayers) {
      const client = taxpayer.clientOwner;
      if (!isDeliverablePhone(client.whatsappPhone)) {
        console.log(
          `   ℹ️ Alerta de firma omitida para ${client.fullName}: teléfono no válido (${client.whatsappPhone}).`,
        );
        continue;
      }

      const daysLeft = Math.ceil(
        (taxpayer.firmaExpira!.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
      );

      // Evitar el spam: un aviso lejano (~30 días) y uno cercano (~5 días).
      // Se mira la cola para no depender de un campo nuevo en la base.
      const isNearExpiry = daysLeft <= 5;
      const lookbackDays = isNearExpiry ? 5 : 25;
      const alertJobType = isNearExpiry ? 'FIRMA_CADUCA_5' : 'FIRMA_CADUCA';
      const recentAlert = await prisma.outboundQueueJob.findFirst({
        where: {
          whatsappPhone: client.whatsappPhone.replace(/\D/g, ''),
          jobType: alertJobType,
          createdAt: {
            gte: new Date(today.getTime() - lookbackDays * 24 * 60 * 60 * 1000),
          },
        },
        select: { id: true },
      });

      if (recentAlert) {
        console.log(
          `   ℹ️ Alerta de firma para ${client.fullName} ya enviada recientemente; se omite.`,
        );
        continue;
      }

      // No sobrescribir un flujo de firma que el cliente ya esté respondiendo.
      const existingSession = await prisma.botSession.findUnique({
        where: { whatsappPhone: client.whatsappPhone },
        select: { currentFlow: true },
      });

      if (!existingSession || existingSession.currentFlow !== 'FIRMA_STEPS') {
        await prisma.botSession.upsert({
          where: { whatsappPhone: client.whatsappPhone },
          update: {
            currentFlow: 'FIRMA_STEPS',
            flowData: {
              taxpayerId: taxpayer.id,
              razonSocial: taxpayer.razonSocial,
              daysLeft,
              step: 'OFERTA_ENVIADA',
              startedAt: new Date().toISOString(),
            },
          },
          create: {
            whatsappPhone: client.whatsappPhone,
            currentFlow: 'FIRMA_STEPS',
            flowData: {
              taxpayerId: taxpayer.id,
              razonSocial: taxpayer.razonSocial,
              daysLeft,
              step: 'OFERTA_ENVIADA',
              startedAt: new Date().toISOString(),
            },
          },
        });
      }

      const message =
        `🔐 *Aviso Preventivo de Firma Electrónica* — Estudio Contable Mayra Castillo\n\n` +
        `Estimado/a *${client.fullName}*, le informamos que la firma electrónica (.p12) de *${taxpayer.razonSocial}* caduca en *${daysLeft} días* (${taxpayer.firmaExpira!.toLocaleDateString('es-EC')}).\n\n` +
        `Como somos *distribuidores autorizados de firmas electrónicas*, podemos gestionar su renovación de inmediato para evitar bloqueos en la emisión de sus facturas del SRI.\n\n` +
        `¿Desea que gestionemos su renovación ahora mismo? Responda *SÍ* y le indicaremos los planes y requisitos según sea Persona Natural o Empresa. ✍️`;

      try {
        await OutboundQueueService.enqueue({
          whatsappPhone: client.whatsappPhone,
          jobType: alertJobType,
          textContent: message,
        });
        enqueued++;
        console.log(
          `   🔑 Alerta de firma (${isNearExpiry ? '5 días' : '30 días'}) encolada para ${client.fullName} — ${taxpayer.razonSocial} (${daysLeft} días)`,
        );
      } catch (err) {
        console.error(`   ❌ Error encolando alerta firma a ${client.fullName}:`, err);
      }
    }

    console.log(`🔑 [FirmaExpiry] Finalizado: ${enqueued} alertas preventivas a 30 días encoladas.`);
    return { enqueued };
  }

  public static init(): void {
    // Iniciar worker de la cola anti-baneo persistente
    OutboundQueueService.startWorker();

    // 1. Facturación automática masiva del día 1 DESACTIVADA:
    // El cobro se genera al completar la tarea del servicio en el día exacto del 9no dígito (SriTaskCronService -> PATCH /tasks/:id) o con +1.

    // 2. Cobranza masiva WhatsApp: Días 1 al 5 de cada mes a las 09:00 AM
    cron.schedule('0 9 1-5 * *', async () => {
      try {
        await this.executeCollectionRun();
      } catch (err) {
        console.error('❌ Error ejecutando CobranzaCron:', err);
      }
    }, { timezone: CRON_TZ });

    // 3. Recordatorios de promesas de pago: Diario a las 09:00 AM
    cron.schedule('0 9 * * *', async () => {
      try {
        await this.executePromiseReminders();
      } catch (err) {
        console.error('❌ Error ejecutando PromisesReminder:', err);
      }
    }, { timezone: CRON_TZ });

    // 5. Recordatorios de cargos recurrentes manuales: Diario a las 09:05 AM
    cron.schedule('5 9 * * *', async () => {
      try {
        await this.executeRecurringChargeReminders();
      } catch (err) {
        console.error('❌ Error ejecutando RecurringChargesReminder:', err);
      }
    }, { timezone: CRON_TZ });

    // 4. Alertas de firma electrónica por expirar: Diario a las 08:00 AM
    cron.schedule('0 8 * * *', async () => {
      try {
        await this.checkFirmaExpiry();
      } catch (err) {
        console.error('❌ Error ejecutando FirmaExpiryCron:', err);
      }
    }, { timezone: CRON_TZ });

    // 5. Generador Automático de Tareas SRI (Regla Días Pares / 1 día antes): Diario a las 08:00 AM
    cron.schedule('0 8 * * *', async () => {
      try {
        console.log('⏰ [Cron 08:00 AM] Ejecutando generador de tareas SRI automáticas...');
        await SriTaskCronService.generateDailySriTasks();
      } catch (err) {
        console.error('❌ Error ejecutando SriTaskCron:', err);
      }
    }, { timezone: CRON_TZ });

    // 6. Auto-reactivación del Bot WhatsApp tras 1 hora de inactividad humana (cada 15 min)
    cron.schedule('*/15 * * * *', async () => {
      try {
        await this.reactivatePausedBots();
      } catch (err) {
        console.error('❌ Error ejecutando BotAutoReactivate:', err);
      }
    }, { timezone: CRON_TZ });

    // 7. Campaña Semestral de Proyección de Impuesto a la Renta (15 de Mayo y 15 de Octubre a las 09:10 AM)
    cron.schedule('10 9 15 5 *', async () => {
      try {
        await this.executeRentaProjectionsCampaign('I');
      } catch (err) {
        console.error('❌ Error ejecutando ProyeccionRenta Mayo:', err);
      }
    }, { timezone: CRON_TZ });

    cron.schedule('10 9 15 10 *', async () => {
      try {
        await this.executeRentaProjectionsCampaign('II');
      } catch (err) {
        console.error('❌ Error ejecutando ProyeccionRenta Octubre:', err);
      }
    }, { timezone: CRON_TZ });

    console.log('⏰ BillingCron iniciado con 8 jobs programados:');
    console.log('   📋 Facturación automática: Por tarea completada (9no dígito / +1)');
    console.log('   📲 Cobranza WhatsApp: Días 1-5 de mes a las 09:00 AM');
    console.log('   📅 Recordatorio promesas: Diario a las 09:00 AM');
    console.log('   🔁 Recordatorio cargos recurrentes: Diario a las 09:05 AM');
    console.log('   🔑 Alerta firmas .p12: Diario a las 08:00 AM (30 y 5 días)');
    console.log('   ⚡ Tareas Calendario Completo (SRI/IESS/SUT/Supercias/Patentes): Diario a las 08:00 AM');
    console.log('   📊 Proyecciones de Renta: 15 de Mayo y 15 de Octubre a las 09:10 AM');
  }

  /**
   * Encola (vía OutboundQueueService anti-baneo o Email fallback) el aviso preventivo
   * semestral de Proyección de Impuesto a la Renta en Mayo (Sem I) y Octubre (Sem II).
   */
  public static async executeRentaProjectionsCampaign(
    periodSemester: 'I' | 'II' = 'II',
    year: number = new Date().getFullYear()
  ): Promise<{ enqueued: number; emailed: number; errors: number }> {
    console.log(`📊 [BillingCron] Iniciando campaña Proyección de Renta (${year} - Semestre ${periodSemester})...`);

    const clients = await prisma.clientOwner.findMany({
      where: { whatsappPhone: { not: '' } },
      include: {
        taxpayers: {
          where: {
            regimen: { notIn: ['INACTIVO_CERRADO', 'DEVOLUCION_IVA_3RA_EDAD'] },
          },
        },
      },
    });

    let enqueued = 0;
    let emailed = 0;
    let errors = 0;

    for (const c of clients) {
      if (!c.taxpayers || c.taxpayers.length === 0) continue;

      const empresas = c.taxpayers.map((t) => t.razonSocial).join(', ') || c.fullName;
      const text =
        `Estimado(a) *${c.fullName}* (${empresas}):\n\n` +
        `📊 Le saludamos del *Estudio Contable Mayra Castillo*. Le recordamos que estamos en temporada de *Proyección de Impuesto a la Renta (${year} - Semestre ${periodSemester})*.\n\n` +
        `Es fundamental que revise con anticipación sus facturas de gastos y compras para proyectar oportunamente sus impuestos y evitar sorpresas al cierre de año.\n\n` +
        `Por favor confírmenos si ya tiene listas sus facturas o si requiere que le preparemos su proyección preliminar. ¡Que tenga un excelente día! 🙏`;

      try {
        if (c.whatsappPhone.startsWith('PENDING_')) {
          const fallbackEmail = c.email || c.taxpayers[0]?.email;
          if (fallbackEmail) {
            await EmailService.sendEmail({
              to: fallbackEmail,
              subject: `Proyección de Impuesto a la Renta (${year} - Semestre ${periodSemester}) | Estudio Contable Mayra Castillo`,
              html: EmailService.getDocumentDeliveryHtml({
                clientName: c.fullName,
                documentTitle: `Recordatorio de Proyección de Impuesto a la Renta (${year} - Semestre ${periodSemester})`,
                notes: 'Por favor revise sus facturas de compras y gastos para preparar su proyección tributaria a tiempo.',
              }),
            });
            emailed++;
          }
          continue;
        }

        await OutboundQueueService.enqueue({
          whatsappPhone: c.whatsappPhone,
          jobType: 'PROYECCION_RENTA',
          textContent: text,
        });
        enqueued++;
      } catch (err) {
        errors++;
        console.error(`   ❌ Error encolando proyección de renta para ${c.fullName}:`, err);
      }
    }

    console.log(`📊 [ProyeccionRenta] Finalizado: ${enqueued} encolados, ${emailed} por correo, ${errors} errores.`);
    return { enqueued, emailed, errors };
  }

  /**
   * Revisa LedgerEntries con recurringFreq activo cuya nextChargeDate ya llegó,
   * crea una Task de recordatorio para Mayra y avanza la nextChargeDate al siguiente período.
   */
  public static async executeRecurringChargeReminders(): Promise<{ reminded: number }> {
    console.log('🔁 [BillingCron] Revisando cargos recurrentes pendientes...');
    const now = new Date();
    let reminded = 0;

    // Buscar el usuario ADMIN_MAYRA para asignarle la Task
    const mayra = await prisma.user.findFirst({ where: { role: 'ADMIN_MAYRA' } });
    if (!mayra) {
      console.warn('⚠️ [RecurringCharges] No se encontró usuario ADMIN_MAYRA para asignar tareas.');
      return { reminded: 0 };
    }

    const dueEntries = await prisma.ledgerEntry.findMany({
      where: {
        recurringFreq: { not: null },
        nextChargeDate: { lte: now },
        entryType: 'CARGO_MANUAL',
      },
      include: {
        clientOwner: { select: { id: true, fullName: true } },
      },
    });

    for (const entry of dueEntries) {
      try {
        // Crear Task de recordatorio
        await prisma.task.create({
          data: {
            title: `💳 Cargo recurrente: ${entry.concept}`,
            description: `Recordatorio automático: aplicar cargo "${entry.concept}" por $${Number(entry.amount).toFixed(2)} al cliente "${entry.clientOwner.fullName}" (recurrencia: ${entry.recurringFreq}).`,
            dueDate: entry.nextChargeDate,
            status: 'PENDIENTE',
            createdById: mayra.id,
            assignedToId: mayra.id,
          },
        });

        // Calcular la siguiente nextChargeDate
        const base = entry.nextChargeDate ? new Date(entry.nextChargeDate) : new Date();
        if (entry.recurringFreq === 'MENSUAL') base.setMonth(base.getMonth() + 1);
        else if (entry.recurringFreq === 'SEMESTRAL') base.setMonth(base.getMonth() + 6);
        else if (entry.recurringFreq === 'ANUAL') base.setFullYear(base.getFullYear() + 1);

        await prisma.ledgerEntry.update({
          where: { id: entry.id },
          data: { nextChargeDate: base },
        });

        reminded++;
        console.log(`   🔁 Recordatorio creado para "${entry.clientOwner.fullName}" — ${entry.concept}`);
      } catch (err) {
        console.error(`   ❌ Error procesando cargo recurrente id=${entry.id}:`, err);
      }
    }

    console.log(`🔁 [RecurringCharges] Finalizado: ${reminded} recordatorios creados.`);
    return { reminded };
  }

  /**
   * Reactiva automáticamente el bot en tickets pausados con más de 60 minutos de inactividad.
   */
  public static async reactivatePausedBots(): Promise<{ reactivated: number }> {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const result = await prisma.chatTicket.updateMany({
      where: {
        botPaused: true,
        updatedAt: { lt: oneHourAgo },
      },
      data: {
        botPaused: false,
        pausedById: null,
      },
    });
    if (result.count > 0) {
      console.log(`🤖 [BotAutoReactivate] ${result.count} chat(s) reactivados tras 1 hora de inactividad.`);
    }
    return { reactivated: result.count };
  }
}
