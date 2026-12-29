// backend/src/routes/zernio.ts
import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { io } from '../index';
import { ZernioService } from '../services/ZernioService';
import { BotOrchestrator } from '../services/bot/botOrchestrator';
import { PushNotificationService } from '../services/PushNotificationService';
import { phoneMatchKey } from '../utils/phoneUtils';

const TEST_COMMAND_PHONES = (process.env.BOT_TEST_COMMAND_PHONES || '')
  .split(',')
  .map((p) => phoneMatchKey(p))
  .filter(Boolean);

const router = Router();

/**
 * Redacta claves/contraseñas en los logs guardados en BD (consistente con whatsapp.ts).
 */
function redactSensitiveText(text: string): string {
  return String(text || '').replace(/(clave|contrase[nñ]a|pin)\s*[:=]?\s*\S+/gi, '$1: [OCULTO]');
}

/**
 * GET /api/zernio/health
 * Verificación rápida de que el endpoint de Zernio está activo.
 */
router.get('/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    service: 'Zernio Webhook Endpoint',
    configured: Boolean(process.env.ZERNIO_API_KEY && process.env.ZERNIO_WEBHOOK_SECRET),
    allowedPhonesConfigured: Boolean((process.env.ZERNIO_ALLOWED_PHONES || '').trim()),
  });
});

/**
 * POST /api/zernio/webhook
 * Receptor de eventos `message.received` de Zernio (WhatsApp Business Cloud API).
 */
router.post('/webhook', async (req: Request, res: Response): Promise<void> => {
  try {
    const rawBody: Buffer | string = (req as any).rawBody || JSON.stringify(req.body || {});
    const signature = req.header('x-zernio-signature') || '';

    if (!ZernioService.verifyWebhookSignature(rawBody, signature)) {
      console.warn('[Zernio Webhook] Firma X-Zernio-Signature inválida o faltante.');
      res.status(401).json({ status: 'UNAUTHORIZED' });
      return;
    }

    const parsed = ZernioService.extractIncomingMessage(req.body);
    console.log('📩 [Zernio Webhook Event]:', parsed.event || 'Unknown', {
      from: parsed.senderPhone,
      direction: parsed.direction,
      conversationId: parsed.conversationId,
    });

    if (parsed.event && parsed.event !== 'message.received') {
      res.status(200).json({ status: 'IGNORED_EVENT', event: parsed.event });
      return;
    }

    const isInbound = parsed.direction === 'inbound' || parsed.direction === 'incoming';
    if (!isInbound || !parsed.senderPhone) {
      res.status(200).json({ status: 'IGNORED_OUTBOUND_OR_EMPTY' });
      return;
    }

    // Filtro estricto de pruebas (ej. solo responder a 593967491847)
    if (!ZernioService.isPhoneAllowed(parsed.senderPhone)) {
      console.log(`🛡️ [Zernio Webhook] Número ${parsed.senderPhone} ignorado (fuera de ZERNIO_ALLOWED_PHONES).`);
      res.status(200).json({ status: 'IGNORED_NOT_IN_ALLOWLIST' });
      return;
    }

    // Idempotencia anti-duplicados
    if (parsed.messageId) {
      const eventKey = `zernio_${parsed.messageId}`;
      const alreadyProcessed = await prisma.processedWebhookEvent.findUnique({
        where: { messageId: eventKey },
      });
      if (alreadyProcessed) {
        res.status(200).json({ status: 'ALREADY_PROCESSED' });
        return;
      }
      await prisma.processedWebhookEvent.create({ data: { messageId: eventKey } }).catch(() => {});
    }

    if (!parsed.text) {
      res.status(200).json({ status: 'IGNORED_EMPTY_TEXT' });
      return;
    }

    // Comandos de prueba (/reset, /simular_nuevo, /simular_cliente) para números autorizados
    const trimmedText = parsed.text.trim().toLowerCase();
    const senderPhoneKey = phoneMatchKey(parsed.senderPhone);
    const canUseTestCommands =
      process.env.NODE_ENV !== 'production' || TEST_COMMAND_PHONES.includes(senderPhoneKey);

    if (canUseTestCommands && (trimmedText === '/reset' || trimmedText === '/reiniciar')) {
      const tickets = await prisma.chatTicket.findMany({
        where: {
          OR: [
            { whatsappPhone: parsed.senderPhone },
            { whatsappPhone: { endsWith: parsed.senderPhone.slice(-9) } },
          ],
        },
        select: { id: true },
      });
      const ticketIds = tickets.map((t) => t.id);
      if (ticketIds.length > 0) {
        await prisma.chatMessage.deleteMany({ where: { ticketId: { in: ticketIds } } });
        await prisma.chatTicket.deleteMany({ where: { id: { in: ticketIds } } });
      }
      await prisma.botSession.deleteMany({
        where: {
          OR: [
            { whatsappPhone: parsed.senderPhone },
            { whatsappPhone: { endsWith: parsed.senderPhone.slice(-9) } },
          ],
        },
      });

      const sendRes = await ZernioService.sendTextMessage({
        conversationId: parsed.conversationId,
        accountId: parsed.accountId,
        text: '🔄 *Historial reiniciado exitosamente.*\nSe borraron tus tickets, sesiones y mensajes previos. Ahora puedes iniciar una conversación desde cero.',
      });
      const sentId = sendRes?.id || sendRes?.message?.id;
      if (sentId) {
        await prisma.processedWebhookEvent.create({ data: { messageId: `zernio_${sentId}` } }).catch(() => {});
      }
      if (io) {
        io.emit('whatsapp:new-message', { action: 'RESET', clientPhone: parsed.senderPhone });
      }
      res.status(200).json({ status: 'RESET_COMPLETED', cleanedTickets: ticketIds.length });
      return;
    }

    if (canUseTestCommands && (trimmedText === '/simular_nuevo' || trimmedText === '/simular_cliente')) {
      const simulateNew = trimmedText === '/simular_nuevo';
      const tickets = await prisma.chatTicket.findMany({
        where: {
          OR: [
            { whatsappPhone: parsed.senderPhone },
            { whatsappPhone: { endsWith: parsed.senderPhone.slice(-9) } },
          ],
        },
        select: { id: true },
      });
      const ticketIds = tickets.map((t) => t.id);
      if (ticketIds.length > 0) {
        await prisma.chatMessage.deleteMany({ where: { ticketId: { in: ticketIds } } });
        await prisma.chatTicket.deleteMany({ where: { id: { in: ticketIds } } });
      }

      const session = await prisma.botSession.findUnique({ where: { whatsappPhone: parsed.senderPhone } });
      const flowData =
        session?.flowData && typeof session.flowData === 'object' ? { ...(session.flowData as any) } : {};
      flowData.simulateNewProspect = simulateNew;

      await prisma.botSession.upsert({
        where: { whatsappPhone: parsed.senderPhone },
        update: { flowData, currentFlow: 'IDLE', lastInteractionAt: new Date() },
        create: { whatsappPhone: parsed.senderPhone, flowData, currentFlow: 'IDLE', lastInteractionAt: new Date() },
      });

      const sendRes = await ZernioService.sendTextMessage({
        conversationId: parsed.conversationId,
        accountId: parsed.accountId,
        text: simulateNew
          ? '🧪 *Modo cliente nuevo activado.*\nHistorial limpiado. Envía *hola* para iniciar como prospecto nuevo. Para volver: */simular_cliente*.'
          : '✅ *Modo cliente real activado.*\nHistorial limpiado. El bot volverá a reconocerte con tu ficha real.',
      });
      const sentId = sendRes?.id || sendRes?.message?.id;
      if (sentId) {
        await prisma.processedWebhookEvent.create({ data: { messageId: `zernio_${sentId}` } }).catch(() => {});
      }
      if (io) {
        io.emit('whatsapp:new-message', { action: 'RESET', clientPhone: parsed.senderPhone });
      }
      res.status(200).json({ status: simulateNew ? 'SIMULATE_NEW_ON' : 'SIMULATE_NEW_OFF' });
      return;
    }

    // Verificar si el ticket está pausado por intervención humana
    const activeTicket = await prisma.chatTicket.findFirst({
      where: {
        whatsappPhone: parsed.senderPhone,
        status: { in: ['OPEN', 'ABIERTO', 'PENDING', 'EN_PROCESO'] },
      },
      orderBy: { updatedAt: 'desc' },
    });

    if (activeTicket?.botPaused) {
      const clientMsg = await prisma.chatMessage.create({
        data: {
          ticketId: activeTicket.id,
          sender: 'CLIENT',
          senderType: 'CLIENT',
          evolutionMessageId: parsed.messageId ? `zernio_${parsed.messageId}` : null,
          content: redactSensitiveText(parsed.text),
        },
      });

      await prisma.chatTicket.update({
        where: { id: activeTicket.id },
        data: { lastClientMessageAt: new Date(), needsHumanAttention: true },
      });

      const clientName = parsed.senderName || parsed.senderPhone;
      PushNotificationService.sendToQueue(activeTicket.queueType, {
        title: `💬 Cliente esperando: ${clientName}`,
        body: parsed.text.substring(0, 100),
        ticketId: activeTicket.id,
        queueType: activeTicket.queueType,
      }).catch((e) => console.error('[Push] Error al enviar:', e));

      if (io) {
        io.emit('whatsapp:new-message', {
          ticketId: activeTicket.id,
          queue: activeTicket.queueType,
          clientPhone: parsed.senderPhone,
          message: clientMsg,
          botPaused: true,
          needsHumanAttention: true,
        });
      }

      res.status(200).json({ status: 'BOT_PAUSED_HUMAN_IN_CONTROL' });
      return;
    }

    // Encolar en BotOrchestrator usando el canal Zernio (con soporte de botones nativos)
    BotOrchestrator.enqueueMessage({
      fromPhone: parsed.senderPhone,
      senderName: parsed.senderName,
      messageText: parsed.text,
      buttonReplyId: parsed.buttonReplyId,
      channel: 'zernio',
      zernioConversationId: parsed.conversationId,
      zernioAccountId: parsed.accountId,
    });

    res.status(200).json({ status: 'SUCCESS' });
  } catch (error) {
    console.error('Error procesando webhook de Zernio:', error);
    res.status(500).json({ status: 'ERROR' });
  }
});

export default router;
