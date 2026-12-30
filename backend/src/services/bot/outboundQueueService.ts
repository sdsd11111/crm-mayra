// backend/src/services/bot/outboundQueueService.ts
import { prisma } from '../../lib/prisma';
import { WhatsAppOutboundService } from '../WhatsAppOutboundService';

export class OutboundQueueService {
  private static isRunning = false;
  private static workerInterval: NodeJS.Timeout | null = null;
  private static lastRecoveryAt = 0;

  /**
   * Encola un nuevo trabajo de salida persistente en MySQL
   */
  public static async enqueue({
    whatsappPhone,
    jobType,
    textContent,
    mediaUrl,
    fileName,
    scheduledFor,
  }: {
    whatsappPhone: string;
    jobType: 'COBRANZA_MENSUAL' | 'PROMESA_HOY' | 'FIRMA_CADUCA' | 'FIRMA_CADUCA_5' | 'PROYECCION_RENTA';
    textContent: string;
    mediaUrl?: string;
    fileName?: string;
    scheduledFor?: Date;
  }): Promise<number> {
    const cleanPhone = whatsappPhone.replace(/\D/g, '');
    if (/^PENDING_/i.test(String(whatsappPhone).trim()) || cleanPhone.length < 9 || cleanPhone.length > 15) {
      throw new Error(`Teléfono no válido para WhatsApp: ${whatsappPhone}`);
    }
    const job = await prisma.outboundQueueJob.create({
      data: {
        whatsappPhone: cleanPhone,
        jobType,
        textContent,
        mediaUrl,
        fileName,
        scheduledFor: scheduledFor || new Date(),
        status: 'PENDING',
      },
    });

    // Iniciar el worker si está dormido
    this.startWorker();
    return job.id;
  }

  /**
   * Retorna el conteo actual de trabajos pendientes para la barra superior del CRM
   */
  public static async getQueueStatus(): Promise<{ pendingCount: number; processingCount: number; sentTodayCount: number }> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const [pending, processing, sentToday] = await Promise.all([
      prisma.outboundQueueJob.count({ where: { status: 'PENDING' } }),
      prisma.outboundQueueJob.count({ where: { status: 'PROCESSING' } }),
      prisma.outboundQueueJob.count({
        where: {
          status: 'SENT',
          sentAt: { gte: today },
        },
      }),
    ]);

    return {
      pendingCount: pending,
      processingCount: processing,
      sentTodayCount: sentToday,
    };
  }

  /**
   * Verifica si la hora actual en Ecuador está en el rango hábil permitido (08:30 a 19:00, Lunes a Sábado)
   */
  public static isWithinAllowedSchedule(): boolean {
    const ecString = new Date().toLocaleString('en-US', { timeZone: 'America/Guayaquil' });
    const ecDate = new Date(ecString);
    const day = ecDate.getDay(); // 0 = Domingo, 6 = Sábado
    if (day === 0) return false; // Domingo cerrado

    const hour = ecDate.getHours();
    const minute = ecDate.getMinutes();
    const timeVal = hour + minute / 60;

    return timeVal >= 8.5 && timeVal <= 19.0;
  }

  /**
   * Genera delay aleatorio entre 25 y 55 segundos
   */
  private static getRandomAntiBanDelayMs(): number {
    const min = 25000;
    const max = 55000;
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  /**
   * Normaliza el estado viejo 'PENDIENTE' y recupera jobs que quedaron
   * atascados en 'PROCESSING' (por reinicio o caída) hace más de 10 minutos.
   */
  private static async recoverStuckJobs(): Promise<void> {
    await prisma.outboundQueueJob.updateMany({
      where: { status: 'PENDIENTE' },
      data: { status: 'PENDING' },
    });

    const cutoff = new Date(Date.now() - 10 * 60 * 1000);
    const recovered = await prisma.outboundQueueJob.updateMany({
      where: {
        status: 'PROCESSING',
        createdAt: { lt: cutoff },
      },
      data: { status: 'PENDING' },
    });

    if (recovered.count > 0) {
      console.log(
        `♻️ [OutboundQueue] ${recovered.count} job(s) atascados en PROCESSING devueltos a PENDING.`,
      );
    }
  }

  /**
   * Inicia el ciclo del worker
   */
  public static startWorker(): void {
    if (this.workerInterval) return;

    // Recuperar jobs que quedaron trabados antes de arrancar.
    void this.recoverStuckJobs();

    this.workerInterval = setInterval(async () => {
      if (this.isRunning) return;

      // Cada 5 minutos, recuperar jobs viejos en PROCESSING o con estado PENDIENTE.
      if (Date.now() - this.lastRecoveryAt > 5 * 60 * 1000) {
        this.lastRecoveryAt = Date.now();
        await this.recoverStuckJobs().catch((err) =>
          console.error('[OutboundQueueService] Error recuperando jobs:', err),
        );
      }

      // 1. Respetar ventana de horario hábil en Ecuador
      if (!this.isWithinAllowedSchedule()) {
        return;
      }

      this.isRunning = true;
      try {
        await this.processNextJob();
      } catch (err) {
        console.error('[OutboundQueueService] Error procesando job:', err);
      } finally {
        this.isRunning = false;
      }
    }, 10000); // Revisa cada 10s si hay jobs pendientes
  }

  /**
   * Procesa exactamente 1 solo job a la vez con delay humano
   */
  private static async processNextJob(): Promise<void> {
    const now = new Date();

    const nextJob = await prisma.outboundQueueJob.findFirst({
      where: {
        status: 'PENDING',
        scheduledFor: { lte: now },
        attempts: { lt: 3 },
      },
      orderBy: { createdAt: 'asc' },
    });

    if (!nextJob) return;

    // Marcar como en proceso
    await prisma.outboundQueueJob.update({
      where: { id: nextJob.id },
      data: { status: 'PROCESSING', attempts: { increment: 1 } },
    });

    try {
      // 1. Simular presencia escribiendo por 2 segundos
      await new Promise(r => setTimeout(r, 2000));

      let sendResult: any = null;

      // 2. Buscar ticket para usar su canal (Zernio principal / Evolution respaldo)
      const ticket = await prisma.chatTicket.findFirst({
        where: { whatsappPhone: nextJob.whatsappPhone },
        orderBy: { updatedAt: 'desc' },
      });

      // 2.1 Enviar por texto o media por el canal principal disponible
      if (nextJob.mediaUrl) {
        sendResult = await WhatsAppOutboundService.sendMedia({
          phone: nextJob.whatsappPhone,
          mediaUrl: nextJob.mediaUrl,
          caption: nextJob.textContent,
          fileName: nextJob.fileName || 'documento.pdf',
          mediaType: 'document',
          ticketId: ticket?.id,
        });
      } else {
        sendResult = await WhatsAppOutboundService.sendText({
          phone: nextJob.whatsappPhone,
          text: nextJob.textContent,
          ticketId: ticket?.id,
        });
      }

      // 2.2 Si ningún canal confirma el envío, NO marcar como SENT.
      if (!sendResult || sendResult.success === false) {
        throw new Error(
          sendResult?.error || 'Ningún canal de WhatsApp confirmó el envío del mensaje.',
        );
      }

      // 3. REGISTRO OBLIGATORIO: Guardar el id del mensaje para que el eco no auto-pause el bot.
      //    (El servicio ya registra los ids Zernio; aquí se conserva el escudo para Evolution.)
      const sentMessageId = sendResult?.messageId || sendResult?.data?.key?.id;
      if (sentMessageId && sendResult?.channel !== 'zernio') {
        await prisma.processedWebhookEvent.create({
          data: { messageId: sentMessageId },
        }).catch(() => {});
      }

      // 4. Reflejar el envío en el CRM si existe ticket
      if (ticket) {
        await prisma.chatMessage.create({
          data: {
            ticketId: ticket.id,
            sender: 'BOT',
            senderType: 'BOT',
            evolutionMessageId: sentMessageId || null,
            content: nextJob.textContent,
            mediaUrl: nextJob.mediaUrl,
            fileName: nextJob.fileName,
          },
        });
      }

      // 5. Marcar como completado
      await prisma.outboundQueueJob.update({
        where: { id: nextJob.id },
        data: {
          status: 'SENT',
          sentAt: new Date(),
        },
      });

      console.log(`✅ [OutboundQueue] Job #${nextJob.id} enviado exitosamente a +${nextJob.whatsappPhone}.`);

      // 6. Pausa aleatoria anti-baneo de 25 a 55 segundos antes del siguiente
      const delay = this.getRandomAntiBanDelayMs();
      console.log(`⏱️ [OutboundQueue] Esperando ${Math.round(delay / 1000)}s para proteger el chip...`);
      await new Promise(r => setTimeout(r, delay));

    } catch (error: any) {
      console.error(`❌ [OutboundQueue] Error enviando job #${nextJob.id}:`, error.message);
      await prisma.outboundQueueJob.update({
        where: { id: nextJob.id },
        data: {
          status: nextJob.attempts >= 2 ? 'FAILED' : 'PENDING',
          lastError: error.message || 'Error desconocido',
        },
      });
    }
  }

  /**
   * Encola múltiples jobs en una sola query SQL (batch insert).
   * Mucho más rápido que llamar enqueue() en un loop para cobranza masiva.
   * Target: 50 registros en < 400ms contra MySQL remoto.
   */
  public static async enqueueBatch(jobs: Array<{
    whatsappPhone: string;
    jobType: 'COBRANZA_MENSUAL' | 'PROMESA_HOY' | 'FIRMA_CADUCA' | 'FIRMA_CADUCA_5' | 'PROYECCION_RENTA';
    textContent: string;
    mediaUrl?: string;
    fileName?: string;
    scheduledFor?: Date;
  }>): Promise<{ count: number }> {
    if (jobs.length === 0) return { count: 0 };

    const validJobs = jobs.filter((j) => {
      const raw = String(j.whatsappPhone || '').trim();
      if (!raw || /^PENDING_/i.test(raw)) return false;
      const digits = raw.replace(/\D/g, '');
      return digits.length >= 9 && digits.length <= 15;
    });
    if (validJobs.length === 0) return { count: 0 };

    const now = new Date();
    const result = await prisma.outboundQueueJob.createMany({
      data: validJobs.map(j => ({
        whatsappPhone: j.whatsappPhone.replace(/\D/g, ''),
        jobType: j.jobType,
        textContent: j.textContent,
        mediaUrl: j.mediaUrl,
        fileName: j.fileName,
        scheduledFor: j.scheduledFor || now,
        status: 'PENDING',
      })),
      skipDuplicates: false,
    });

    // Iniciar el worker si está dormido
    this.startWorker();
    return { count: result.count };
  }
}
