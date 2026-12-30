// backend/src/routes/zernio.ts
import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { io } from '../index';
import { ZernioService, ZernioAttachment } from '../services/ZernioService';
import { BotOrchestrator } from '../services/bot/botOrchestrator';
import { MediaIngestionService } from '../services/bot/mediaIngestionService';
import { PushNotificationService } from '../services/PushNotificationService';
import { phoneMatchKey } from '../utils/phoneUtils';

const TEST_COMMAND_PHONES = (process.env.BOT_TEST_COMMAND_PHONES || '')
  .split(',')
  .map((p) => phoneMatchKey(p))
  .filter(Boolean);

const router = Router();

const ACTIVE_TICKET_STATUSES = ['OPEN', 'ABIERTO', 'PENDING', 'EN_PROCESO'];

/**
 * Redacta claves/contraseñas en los logs guardados en BD (consistente con whatsapp.ts).
 */
function redactSensitiveText(text: string): string {
  return String(text || '').replace(/(clave|contrase[nñ]a|pin)\s*[:=]?\s*\S+/gi, '$1: [OCULTO]');
}

function guessExtension(mimeType: string, kind: string): string {
  const mime = String(mimeType || '').toLowerCase();
  if (mime.includes('pdf')) return 'pdf';
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('mp4')) return 'mp4';
  if (mime.includes('ogg') || mime.includes('opus')) return 'ogg';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3';
  if (mime.includes('m4a')) return 'm4a';
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('word')) return 'docx';
  if (mime.includes('excel') || mime.includes('spreadsheet')) return 'xlsx';
  if (kind === 'image') return 'jpg';
  if (kind === 'video') return 'mp4';
  if (kind === 'audio') return 'ogg';
  return 'bin';
}

function attachmentKind(type: string): 'AUDIO' | 'IMAGE' | 'DOCUMENT' | 'VIDEO' | null {
  const t = String(type || '').toLowerCase();
  if (t === 'image' || t === 'sticker') return 'IMAGE';
  if (t === 'video') return 'VIDEO';
  if (t === 'audio') return 'AUDIO';
  if (t === 'file' || t === 'document' || t === 'share') return 'DOCUMENT';
  return null;
}

async function resolveClientIdentifier(phone: string): Promise<{
  senderPhoneKey: string;
  clientIdentifier: string | null;
}> {
  const senderPhoneKey = phoneMatchKey(phone);
  const registeredCandidates = await prisma.clientOwner.findMany({
    where: { whatsappPhone: { contains: senderPhoneKey } },
    include: { taxpayers: { select: { ruc: true }, take: 1 } },
    take: 25,
  });
  const registeredClient =
    registeredCandidates.find((c) => phoneMatchKey(c.whatsappPhone) === senderPhoneKey) || null;
  const clientIdentifier =
    registeredClient?.taxpayers?.[0]?.ruc ||
    (registeredClient ? `cliente_${registeredClient.id}` : null);
  return { senderPhoneKey, clientIdentifier };
}

async function ingestFirstAttachment(params: {
  phone: string;
  clientIdentifier: string | null;
  attachments: ZernioAttachment[];
  caption: string;
}): Promise<{
  mediaInfo?: {
    mediaType: string;
    mediaUrl: string;
    fileName: string;
    mimeType: string;
  };
  content: string;
}> {
  const att = params.attachments[0];
  if (!att) return { content: params.caption };

  const kind = attachmentKind(att.type);
  if (!kind) {
    return { content: params.caption || '[Archivo adjunto recibido]' };
  }

  try {
    const downloaded = await ZernioService.downloadMedia(att.url);
    const finalMime =
      att.mimeType ||
      downloaded.contentType ||
      (kind === 'AUDIO'
        ? 'audio/ogg'
        : kind === 'IMAGE'
          ? 'image/jpeg'
          : kind === 'VIDEO'
            ? 'video/mp4'
            : 'application/pdf');
    const ext = guessExtension(finalMime, att.type);
    const finalFileName =
      att.fileName ||
      downloaded.fileName ||
      `archivo_${att.type}_${Date.now()}.${ext}`;

    const processed = await MediaIngestionService.processMediaBuffer({
      phone: params.phone,
      clientIdentifier: params.clientIdentifier,
      buffer: downloaded.buffer,
      mimeType: finalMime,
      fileName: finalFileName,
      mediaType: kind,
    });

    let content = '';
    if (processed.mediaType === 'AUDIO') {
      if (processed.transcription) {
        content = `🎤 [Nota de voz]: "${processed.transcription}"`;
      } else {
        content = params.caption ? `🎤 [Audio]: ${params.caption}` : '🎤 [Audio recibido del cliente]';
      }
    } else if (processed.mediaType === 'IMAGE') {
      if (processed.ocrText) {
        const categoryTag = processed.docCategory ? `[${processed.docCategory}]` : '';
        content = params.caption
          ? `📷 [Foto ${categoryTag}]: ${params.caption}\n[Texto extraído/OCR]:\n${processed.ocrText}`
          : `📷 [Foto ${categoryTag} enviada por cliente]\n[Texto extraído/OCR]:\n${processed.ocrText}`;
      } else {
        content = params.caption
          ? `📷 [Foto]: ${params.caption}`
          : '📷 [Foto adjuntada por el cliente]';
      }
    } else if (processed.mediaType === 'VIDEO') {
      content = params.caption
        ? `🎥 [Video]: ${params.caption}`
        : '🎥 [Video recibido del cliente]';
    } else {
      content = params.caption
        ? `📄 [Documento ${processed.fileName}]: ${params.caption}`
        : `📄 [Documento adjuntado: ${processed.fileName}]`;
    }

    if (params.attachments.length > 1) {
      content += `\n📎 (+${params.attachments.length - 1} archivo(s) adicional(es))`;
    }

    return {
      mediaInfo: {
        mediaType: processed.mediaType,
        mediaUrl: processed.mediaUrl,
        fileName: processed.fileName,
        mimeType: processed.mimeType,
      },
      content,
    };
  } catch (err: any) {
    console.error('[Zernio Webhook] No se pudo procesar el adjunto:', err?.message || err);
    const fallback =
      kind === 'IMAGE'
        ? '[Foto adjuntada por el cliente]'
        : kind === 'AUDIO'
          ? '[Audio recibido del cliente]'
          : kind === 'VIDEO'
            ? '[Video recibido del cliente]'
            : `[Documento adjunto: ${att.fileName || att.type}]`;
    return { content: params.caption || fallback };
  }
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
 * Receptor de eventos `message.received` / `message.sent` de Zernio (WhatsApp Inbox).
 * Replica la paridad funcional con Evolution API: guarda todos los mensajes en el CRM,
 * procesa multimedia, detecta intervención humana y encola al bot.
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
      attachments: parsed.attachments.length,
      interactiveId: parsed.buttonReplyId,
    });

    if (parsed.event && parsed.event !== 'message.received' && parsed.event !== 'message.sent') {
      res.status(200).json({ status: 'IGNORED_EVENT', event: parsed.event });
      return;
    }

    // Este endpoint alimenta el CRM de WhatsApp; ignorar otras redes si algún día
    // la cuenta de Zernio recibe eventos de Instagram/Messenger/etc.
    if (parsed.platform && parsed.platform !== 'whatsapp') {
      res.status(200).json({ status: 'IGNORED_PLATFORM', platform: parsed.platform });
      return;
    }

    if (!parsed.senderPhone) {
      res.status(200).json({ status: 'IGNORED_EMPTY_PHONE' });
      return;
    }

    // Lista blanca opcional de pruebas. Vacía = abierto a todos (igual que Evolution).
    if (!ZernioService.isPhoneAllowed(parsed.senderPhone)) {
      console.log(`🛡️ [Zernio Webhook] Número ${parsed.senderPhone} ignorado (fuera de ZERNIO_ALLOWED_PHONES).`);
      res.status(200).json({ status: 'IGNORED_NOT_IN_ALLOWLIST' });
      return;
    }

    // Idempotencia anti-duplicados. El messageId (wamid) coincide con el que
    // devuelve la API al enviar, por lo que también evita duplicar ecos propios.
    const dedupeKeys: string[] = [];
    if (parsed.messageId) dedupeKeys.push(`zernio_${parsed.messageId}`);
    if (parsed.eventId) dedupeKeys.push(`zernio_event_${parsed.eventId}`);
    if (dedupeKeys.length > 0) {
      const alreadyProcessed = await prisma.processedWebhookEvent.findFirst({
        where: { messageId: { in: dedupeKeys } },
      });
      if (alreadyProcessed) {
        res.status(200).json({ status: 'ALREADY_PROCESSED' });
        return;
      }
      await prisma.processedWebhookEvent
        .create({ data: { messageId: dedupeKeys[0] } })
        .catch(() => {});
      if (dedupeKeys[1]) {
        await prisma.processedWebhookEvent
          .create({ data: { messageId: dedupeKeys[1] } })
          .catch(() => {});
      }
    }

    const isOutgoing =
      parsed.event === 'message.sent' ||
      parsed.direction === 'outgoing' ||
      parsed.direction === 'outbound';

    // ── Mensajes salientes (respuesta humana desde Zernio Inbox / otro dispositivo) ──
    // Los ecos del propio bot/CRM ya quedaron registrados en processedWebhookEvent
    // al enviar, por lo que aquí solo llegan mensajes humanos externos.
    if (isOutgoing) {
      const ticket = await prisma.chatTicket.findFirst({
        where: {
          OR: [
            ...(parsed.conversationId ? [{ zernioConversationId: parsed.conversationId }] : []),
            { whatsappPhone: parsed.senderPhone },
          ],
        },
        orderBy: { updatedAt: 'desc' },
      });

      if (ticket && (parsed.text || parsed.attachments.length > 0)) {
        const content = parsed.text || '[Archivo enviado por el asesor]';
        const humanMsg = await prisma.chatMessage.create({
          data: {
            ticketId: ticket.id,
            sender: 'HUMAN',
            senderType: 'HUMAN',
            evolutionMessageId: parsed.messageId ? `zernio_${parsed.messageId}` : null,
            content: redactSensitiveText(content),
          },
        });
        await prisma.chatTicket.update({
          where: { id: ticket.id },
          data: {
            channel: 'zernio',
            zernioConversationId: parsed.conversationId || ticket.zernioConversationId,
            zernioAccountId: parsed.accountId || ticket.zernioAccountId,
            botPaused: true,
          },
        });
        if (io) {
          io.emit('whatsapp:new-message', {
            ticketId: ticket.id,
            queue: ticket.queueType,
            clientPhone: ticket.whatsappPhone,
            message: humanMsg,
            botPaused: true,
            isHumanReply: true,
          });
        }
      }

      res.status(200).json({ status: 'HUMAN_INTERVENTION_RECORDED' });
      return;
    }

    if (!parsed.text && parsed.attachments.length === 0) {
      res.status(200).json({ status: 'IGNORED_EMPTY_MESSAGE' });
      return;
    }

    // ── Comandos de prueba (/reset, /simular_nuevo, /simular_cliente) ──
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
      const sentId = ZernioService.extractSentMessageId(sendRes);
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
      const sentId = ZernioService.extractSentMessageId(sendRes);
      if (sentId) {
        await prisma.processedWebhookEvent.create({ data: { messageId: `zernio_${sentId}` } }).catch(() => {});
      }
      if (io) {
        io.emit('whatsapp:new-message', { action: 'RESET', clientPhone: parsed.senderPhone });
      }
      res.status(200).json({ status: simulateNew ? 'SIMULATE_NEW_ON' : 'SIMULATE_NEW_OFF' });
      return;
    }

    // ── Ingesta de adjuntos (audio, imagen, video, documento) ──
    let mediaInfo:
      | { mediaType: string; mediaUrl: string; fileName: string; mimeType: string }
      | undefined;
    let messageContent = parsed.text;

    if (parsed.attachments.length > 0) {
      const { clientIdentifier } = await resolveClientIdentifier(parsed.senderPhone);
      const ingested = await ingestFirstAttachment({
        phone: parsed.senderPhone,
        clientIdentifier,
        attachments: parsed.attachments,
        caption: parsed.text,
      });
      mediaInfo = ingested.mediaInfo;
      messageContent = ingested.content;
    }

    if (!messageContent && !mediaInfo) {
      messageContent = parsed.text || '[Mensaje multimedia recibido]';
    }

    // Buscar/actualizar ticket activo y garantizar los datos de canal Zernio.
    const existingActive = await prisma.chatTicket.findFirst({
      where: {
        whatsappPhone: parsed.senderPhone,
        status: { in: ACTIVE_TICKET_STATUSES },
      },
      orderBy: { updatedAt: 'desc' },
    });

    let activeTicket = existingActive;
    if (activeTicket) {
      activeTicket = await prisma.chatTicket.update({
        where: { id: activeTicket.id },
        data: {
          channel: 'zernio',
          zernioConversationId: parsed.conversationId || activeTicket.zernioConversationId,
          zernioAccountId: parsed.accountId || activeTicket.zernioAccountId,
        },
      });
    }

    // Si el ticket está pausado por un asesor, guardar y emitir sin disparar el bot.
    if (activeTicket?.botPaused) {
      const clientMsg = await prisma.chatMessage.create({
        data: {
          ticketId: activeTicket.id,
          sender: 'CLIENT',
          senderType: 'CLIENT',
          evolutionMessageId: parsed.messageId ? `zernio_${parsed.messageId}` : null,
          content: redactSensitiveText(messageContent),
          mediaType: mediaInfo?.mediaType || null,
          mediaUrl: mediaInfo?.mediaUrl || null,
          mimeType: mediaInfo?.mimeType || null,
          fileName: mediaInfo?.fileName || null,
        },
      });

      await prisma.chatTicket.update({
        where: { id: activeTicket.id },
        data: { lastClientMessageAt: new Date(), needsHumanAttention: true },
      });

      const clientName = parsed.senderName || parsed.senderPhone;
      PushNotificationService.sendToQueue(activeTicket.queueType, {
        title: `💬 Cliente esperando: ${clientName}`,
        body: messageContent.substring(0, 100),
        ticketId: activeTicket.id,
        queueType: activeTicket.queueType,
      }).catch((e) => console.error('[Push] Error al enviar:', e));

      if (io) {
        io.emit('whatsapp:new-message', {
          ticketId: activeTicket.id,
          queue: activeTicket.queueType,
          clientPhone: parsed.senderPhone,
          clientName,
          message: clientMsg,
          botPaused: true,
          needsHumanAttention: true,
        });
      }

      res.status(200).json({ status: 'BOT_PAUSED_HUMAN_IN_CONTROL' });
      return;
    }

    // Bot activo: encolar en BotOrchestrator usando el canal Zernio.
    BotOrchestrator.enqueueMessage({
      fromPhone: parsed.senderPhone,
      senderName: parsed.senderName,
      messageText: messageContent,
      buttonReplyId: parsed.buttonReplyId,
      channel: 'zernio',
      zernioConversationId: parsed.conversationId,
      zernioAccountId: parsed.accountId,
      mediaInfo,
    });

    res.status(200).json({ status: 'SUCCESS' });
  } catch (error) {
    console.error('Error procesando webhook de Zernio:', error);
    res.status(500).json({ status: 'ERROR' });
  }
});

export default router;
