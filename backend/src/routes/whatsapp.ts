// backend/src/routes/whatsapp.ts
import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { prisma } from '../lib/prisma';
import { authenticateToken, requireRole } from '../middleware/auth';
import { EvolutionApiService } from '../services/EvolutionApiService';
import { ZernioService } from '../services/ZernioService';

import { BotOrchestrator } from '../services/bot/botOrchestrator';
import { MediaIngestionService } from '../services/bot/mediaIngestionService';
import { OutboundQueueService } from '../services/bot/outboundQueueService';
import { BunnyStorageService } from '../services/BunnyStorageService';
import { MayraVoiceTaskService } from '../services/MayraVoiceTaskService';
import { PushNotificationService } from '../services/PushNotificationService';
import { phoneMatchKey } from '../utils/phoneUtils';
import { redactSensitiveText } from '../utils/redactUtils';
import { sanitizeTaxpayerForRole } from '../utils/sanitizeUtils';
import { extractNovenoDigito, getObligationsForMonth } from '../utils/sriUtils';
import multer from 'multer';
import { io } from '../index';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 30 * 1024 * 1024 }, // 30MB límite
});

const router = Router();

// Números autorizados a usar los comandos de prueba en producción, además del
// equipo interno registrado en Usuarios. Por defecto: el número del programador.
const TEST_COMMAND_PHONES = String(process.env.BOT_TEST_COMMAND_PHONES || '0967491847')
  .split(',')
  .map((p) => phoneMatchKey(p))
  .filter(Boolean);

// En producción el webhook NO puede quedar abierto: sin secreto se rechaza todo.
// En desarrollo/pruebas se permite para no frenar el trabajo local.
const isProduction = process.env.NODE_ENV === 'production';
const webhookSecretConfigured = Boolean(process.env.WHATSAPP_WEBHOOK_SECRET);

if (!webhookSecretConfigured) {
  console.warn(
    isProduction
      ? '[WhatsApp Webhook] ⚠️ WHATSAPP_WEBHOOK_SECRET no está configurado: se RECHAZARÁN todos los eventos del webhook.'
      : '[WhatsApp Webhook] Modo desarrollo: el webhook acepta eventos sin secreto.'
  );
}

/**
 * Borra tickets y mensajes de un teléfono (sin tocar la ficha del cliente).
 * Se usa para los comandos de prueba /simular_nuevo y /simular_cliente.
 */
async function clearTicketsForPhone(cleanPhone: string): Promise<number> {
  const tickets = await prisma.chatTicket.findMany({
    where: {
      OR: [
        { whatsappPhone: cleanPhone },
        { whatsappPhone: { endsWith: cleanPhone.slice(-9) } },
      ],
    },
    select: { id: true },
  });

  const ids = tickets.map((t) => t.id);
  if (ids.length > 0) {
    await prisma.chatMessage.deleteMany({ where: { ticketId: { in: ids } } });
    await prisma.chatTicket.deleteMany({ where: { id: { in: ids } } });
  }

  return ids.length;
}

/**
 * Modo Ciego: un ASISTENTE solo puede operar la bandeja OPERATIVA_CHICAS.
 * Devuelve true si la petición ya fue rechazada (y no debe continuar).
 */
async function blockAssistantOutsideOperativa(
  req: Request,
  res: Response,
  ticketId?: number | string | null
): Promise<boolean> {
  if (req.user?.role !== 'ASISTENTE') return false;

  const id = typeof ticketId === 'string' ? parseInt(ticketId, 10) : ticketId;
  if (!id || Number.isNaN(id)) {
    res.status(403).json({
      success: false,
      message: 'Acceso denegado: debe responder desde un ticket de la bandeja Operativa.',
    });
    return true;
  }

  const ticket = await prisma.chatTicket.findUnique({
    where: { id },
    select: { queueType: true },
  });

  if (!ticket || ticket.queueType !== 'OPERATIVA_CHICAS') {
    res.status(403).json({
      success: false,
      message: 'Acceso denegado: este chat no pertenece a su bandeja (Modo Ciego).',
    });
    return true;
  }

  return false;
}

/**
 * POST /api/whatsapp/webhook
 * Receptor oficial de Webhooks de Evolution API (messages.upsert).
 * Esta ruta no requiere JWT porque es invocada directamente por el servidor Evolution.
 */
router.post('/webhook', async (req: Request, res: Response): Promise<void> => {
  try {
    const body = req.body;

    // Seguridad del webhook:
    //  - Si WHATSAPP_WEBHOOK_SECRET está configurado, se exige siempre.
    //  - En producción es obligatorio (fail-closed): sin secreto no se procesa
    //    nada, para que nadie pueda inyectar mensajes falsos al bot.
    //  - En desarrollo/pruebas se acepta sin secreto.
    const expectedSecret = process.env.WHATSAPP_WEBHOOK_SECRET;
    if (expectedSecret) {
      const provided =
        req.header('x-webhook-secret') ||
        req.header('x-evolution-webhook-secret') ||
        (typeof req.query.secret === 'string' ? req.query.secret : '') ||
        body?.secret ||
        '';
      const providedBuf = Buffer.from(String(provided));
      const expectedBuf = Buffer.from(String(expectedSecret));
      const secretOk =
        providedBuf.length === expectedBuf.length && crypto.timingSafeEqual(providedBuf, expectedBuf);
      if (!secretOk) {
        res.status(401).json({ status: 'UNAUTHORIZED' });
        return;
      }
    } else if (isProduction) {
      console.error(
        '[WhatsApp Webhook] Evento RECHAZADO: falta WHATSAPP_WEBHOOK_SECRET en el entorno de producción.'
      );
      res.status(503).json({ status: 'WEBHOOK_NOT_CONFIGURED' });
      return;
    }

    const event = body?.event;
    console.log('📩 [Evolution Webhook Event]:', event || 'Unknown');

    const key = body?.data?.key;
    const remoteJid = key?.remoteJid || '';
    const messageId = key?.id;

    // 1. Filtrar inmediatamente grupos (@g.us), difusiones y estados
    if (!remoteJid || remoteJid.includes('@g.us') || remoteJid.includes('status@broadcast') || remoteJid.includes('@broadcast')) {
      res.status(200).json({ status: 'IGNORED_GROUP_OR_BROADCAST' });
      return;
    }

    const cleanPhone = remoteJid.replace('@s.whatsapp.net', '').replace(/\D/g, '');

    // Verificar si el número pertenece al equipo interno (Mayra o Asistentes configuradas en el CRM)
    const internalUsers = await prisma.user.findMany({
      where: { phone: { not: null }, isActive: true },
      select: { id: true, fullName: true, phone: true, role: true },
    });
    const senderPhoneKey = phoneMatchKey(cleanPhone);
    const matchedInternal = internalUsers.find(
      (u) => u.phone && phoneMatchKey(u.phone) === senderPhoneKey
    );

    // Los comandos de prueba (/reset, /simular_nuevo, /simular_cliente) son
    // solo para el equipo interno y los números de la allowlist (programador).
    // En producción un cliente no puede borrar su historial ni simular ser nuevo.
    const isTestCommandPhone = TEST_COMMAND_PHONES.includes(senderPhoneKey);
    const canUseTestCommands = !isProduction || Boolean(matchedInternal) || isTestCommandPhone;

    // Bot abierto a todos los clientes (filtro de pruebas removido)

    // 2. Control de idempotencia anti-duplicados por messageId
    if (messageId) {
      const alreadyProcessed = await prisma.processedWebhookEvent.findUnique({
        where: { messageId },
      });
      if (alreadyProcessed) {
        res.status(200).json({ status: 'ALREADY_PROCESSED' });
        return;
      }
      // Registrar evento recibido
      await prisma.processedWebhookEvent.create({
        data: { messageId },
      }).catch(() => {});
    }

    let messageContent =
      body.data?.message?.conversation ||
      body.data?.message?.extendedTextMessage?.text ||
      body.data?.message?.imageMessage?.caption ||
      '';

    let incomingMedia: any = null;

    // 4. Ingesta Multimedia Real (Audio, Foto, Documento/PDF, Video a BunnyCDN)
    if (key?.fromMe !== true && body.data?.message) {
      // Buscar si el cliente ya está registrado para agrupar por su ID/RUC
      const registeredCandidates = await prisma.clientOwner.findMany({
        where: { whatsappPhone: { contains: senderPhoneKey } },
        include: { taxpayers: { select: { ruc: true }, take: 1 } },
        take: 25,
      });
      const registeredClient = registeredCandidates.find(
        (c) => phoneMatchKey(c.whatsappPhone) === senderPhoneKey
      ) || null;
      const clientIdentifier = registeredClient?.taxpayers?.[0]?.ruc || (registeredClient ? `cliente_${registeredClient.id}` : null);

      incomingMedia = await MediaIngestionService.processIncomingMedia({
        phone: cleanPhone,
        clientIdentifier,
        messageKeyId: messageId,
        messageData: body.data.message,
      });

      if (incomingMedia) {
        if (incomingMedia.mediaType === 'AUDIO' && incomingMedia.transcription) {
          messageContent = `🎤 [Nota de voz]: "${incomingMedia.transcription}"`;
        } else if (incomingMedia.mediaType === 'IMAGE') {
          if (incomingMedia.ocrText) {
            const categoryTag = incomingMedia.docCategory ? `[${incomingMedia.docCategory}]` : '';
            messageContent = messageContent
              ? `📷 [Foto ${categoryTag}]: ${messageContent}\n[Texto extraído/OCR]:\n${incomingMedia.ocrText}`
              : `📷 [Foto ${categoryTag} enviada por cliente]\n[Texto extraído/OCR]:\n${incomingMedia.ocrText}`;
          } else {
            messageContent = messageContent ? `📷 [Foto]: ${messageContent}` : '📷 [Foto adjuntada por el cliente]';
          }
        } else if (incomingMedia.mediaType === 'VIDEO') {
          messageContent = messageContent ? `🎥 [Video]: ${messageContent}` : '🎥 [Video recibido del cliente]';
        } else if (incomingMedia.mediaType === 'DOCUMENT') {
          messageContent = messageContent ? `📄 [Documento ${incomingMedia.fileName}]: ${messageContent}` : `📄 [Documento adjuntado: ${incomingMedia.fileName}]`;
        }
      }
    }

    // 3. Manejo de mensajes salientes (fromMe === true): Evitar auto-sabotaje y detectar intervención humana
    if (key?.fromMe === true) {
      // Buscar ticket activo
      const ticket = await prisma.chatTicket.findFirst({
        where: { whatsappPhone: cleanPhone },
        orderBy: { updatedAt: 'desc' },
      });

      if (ticket && messageContent) {
        // Guardar mensaje como intervención humana (desde celular físico o WhatsApp Web)
        await prisma.chatMessage.create({
          data: {
            ticketId: ticket.id,
            sender: 'HUMAN',
            senderType: 'HUMAN',
            evolutionMessageId: messageId || null,
            content: redactSensitiveText(messageContent),
          },
        });

        // Pausar el bot para que no interrumpa al humano
        await prisma.chatTicket.update({
          where: { id: ticket.id },
          data: { botPaused: true },
        });

        // Notificar al CRM por WebSocket
        if (io) {
          io.emit('whatsapp:new-message', {
            ticketId: ticket.id,
            queue: ticket.queueType,
            clientPhone: cleanPhone,
            botPaused: true,
            isHumanReply: true,
          });
        }
      }

      res.status(200).json({ status: 'HUMAN_INTERVENTION_RECORDED' });
      return;
    }

    // 4. Mensaje entrante del cliente
    if (cleanPhone && messageContent) {
      // 4.0 COMANDO DE RESET: Si el usuario escribe /reset o /reiniciar, limpiar tickets, sesiones e historial para pruebas
      const trimmedText = messageContent.trim().toLowerCase();

      // Comandos reservados al equipo: un cliente no debe ejecutarlos.
      if (!canUseTestCommands && trimmedText.startsWith('/')) {
        await EvolutionApiService.sendTextMessage({
          number: cleanPhone,
          text: 'No reconozco ese comando. Escríbame su consulta y con gusto le ayudo. 😊',
        });
        res.status(200).json({ status: 'COMMAND_NOT_ALLOWED' });
        return;
      }
      if (canUseTestCommands && (trimmedText === '/reset' || trimmedText === '/reiniciar')) {
        const tickets = await prisma.chatTicket.findMany({
          where: {
            OR: [
              { whatsappPhone: cleanPhone },
              { whatsappPhone: { endsWith: cleanPhone.slice(-9) } },
            ],
          },
          select: { id: true },
        });

        const ticketIds = tickets.map((t) => t.id);
        if (ticketIds.length > 0) {
          // Eliminar mensajes asociados
          await prisma.chatMessage.deleteMany({
            where: { ticketId: { in: ticketIds } },
          });
          // Eliminar tickets
          await prisma.chatTicket.deleteMany({
            where: { id: { in: ticketIds } },
          });
        }

        // Eliminar también sesiones activas del bot y de MayraVoiceTaskService
        await prisma.botSession.deleteMany({
          where: {
            OR: [
              { whatsappPhone: cleanPhone },
              { whatsappPhone: { endsWith: cleanPhone.slice(-9) } },
            ],
          },
        });

        // Enviar confirmación al WhatsApp
        await EvolutionApiService.sendTextMessage({
          number: cleanPhone,
          text: '🔄 *Historial reiniciado exitosamente.*\nSe borraron tus tickets, sesiones y mensajes previos. Ahora puedes iniciar una conversación desde cero como cliente nuevo.',
        });

        // Notificar al CRM por WebSocket
        if (io) {
          io.emit('whatsapp:new-message', {
            action: 'RESET',
            clientPhone: cleanPhone,
          });
        }

        res.status(200).json({ status: 'RESET_COMPLETED', cleanedTickets: ticketIds.length });
        return;
      }

      // 4.0.1 COMANDOS DE PRUEBA: simular cliente nuevo sin borrar la ficha real
      if (canUseTestCommands && trimmedText === '/simular_nuevo') {
        const cleaned = await clearTicketsForPhone(cleanPhone);

        const session = await prisma.botSession.findUnique({
          where: { whatsappPhone: cleanPhone },
        });
        const flowData =
          session?.flowData && typeof session.flowData === 'object'
            ? { ...(session.flowData as any) }
            : {};
        flowData.simulateNewProspect = true;

        await prisma.botSession.upsert({
          where: { whatsappPhone: cleanPhone },
          update: { flowData, currentFlow: 'IDLE', lastInteractionAt: new Date() },
          create: {
            whatsappPhone: cleanPhone,
            flowData,
            currentFlow: 'IDLE',
            lastInteractionAt: new Date(),
          },
        });

        const sendRes = await EvolutionApiService.sendTextMessage({
          number: cleanPhone,
          text:
            '🧪 *Modo cliente nuevo activado.*\n' +
            'Historial de este chat limpiado. El bot no usará tu ficha real en esta prueba.\n\n' +
            'Envía *hola* para iniciar como cliente nuevo. Para volver a tu ficha real: */simular_cliente*.',
        });
        const sentId = (sendRes?.data as any)?.key?.id;
        if (sentId) {
          await prisma.processedWebhookEvent.create({ data: { messageId: sentId } }).catch(() => {});
        }

        if (io) {
          io.emit('whatsapp:new-message', { action: 'RESET', clientPhone: cleanPhone });
        }

        res.status(200).json({ status: 'SIMULATE_NEW_ON', cleanedTickets: cleaned });
        return;
      }

      if (canUseTestCommands && trimmedText === '/simular_cliente') {
        const cleaned = await clearTicketsForPhone(cleanPhone);

        const session = await prisma.botSession.findUnique({
          where: { whatsappPhone: cleanPhone },
        });
        const flowData =
          session?.flowData && typeof session.flowData === 'object'
            ? { ...(session.flowData as any) }
            : {};
        flowData.simulateNewProspect = false;

        await prisma.botSession.upsert({
          where: { whatsappPhone: cleanPhone },
          update: { flowData, currentFlow: 'IDLE', lastInteractionAt: new Date() },
          create: {
            whatsappPhone: cleanPhone,
            flowData,
            currentFlow: 'IDLE',
            lastInteractionAt: new Date(),
          },
        });

        const sendRes = await EvolutionApiService.sendTextMessage({
          number: cleanPhone,
          text:
            '✅ *Modo cliente real activado.*\n' +
            'Historial de prueba limpiado. El bot volverá a reconocerte con tu ficha real.',
        });
        const sentId = (sendRes?.data as any)?.key?.id;
        if (sentId) {
          await prisma.processedWebhookEvent.create({ data: { messageId: sentId } }).catch(() => {});
        }

        if (io) {
          io.emit('whatsapp:new-message', { action: 'RESET', clientPhone: cleanPhone });
        }

        res.status(200).json({ status: 'SIMULATE_NEW_OFF', cleanedTickets: cleaned });
        return;
      }

      // 4.1 FLUJO INTERNO DEL EQUIPO (Mayra y Asistentes nunca pasan al bot de clientes)
      if (matchedInternal) {
        if (matchedInternal.role === 'ADMIN_MAYRA') {
          const textToEvaluate = (incomingMedia?.mediaType === 'AUDIO' && incomingMedia.transcription)
            ? incomingMedia.transcription
            : messageContent;

          const voiceTaskResult = await MayraVoiceTaskService.processMayraMessage({
            mayraUser: { id: matchedInternal.id, fullName: matchedInternal.fullName },
            mayraPhone: cleanPhone,
            rawText: textToEvaluate,
            audioUrl: incomingMedia?.mediaType === 'AUDIO' ? incomingMedia.mediaUrl : null,
            audioFileName: incomingMedia?.mediaType === 'AUDIO' ? incomingMedia.fileName : null,
          });

          if (voiceTaskResult.created) {
            console.log(`⚡ [MayraVoiceTaskService] Tarea creada desde WhatsApp por Mayra: "${voiceTaskResult.task.title}" (ID: ${voiceTaskResult.task.id})`);
            res.status(200).json({
              status: 'TASK_CREATED_BY_MAYRA',
              taskId: voiceTaskResult.task.id,
              title: voiceTaskResult.task.title,
            });
            return;
          }

          res.status(200).json({ status: 'MAYRA_TASK_FLOW_HANDLED' });
          return;
        }

        // Asistentes solo reciben avisos por WhatsApp; no interactúan con el bot de clientes
        res.status(200).json({ status: 'IGNORED_INTERNAL_USER', role: matchedInternal.role });
        return;
      }

      // Verificar si el ticket está pausado por intervención humana
      const activeTicket = await prisma.chatTicket.findFirst({
        where: {
          whatsappPhone: cleanPhone,
          status: { in: ['OPEN', 'ABIERTO', 'PENDING', 'EN_PROCESO'] },
        },
        orderBy: { updatedAt: 'desc' },
      });

      if (activeTicket?.botPaused) {
        // Solo guardar y emitir al CRM para las asistentes/Mayra, SIN disparar el bot
        const clientMsg = await prisma.chatMessage.create({
          data: {
            ticketId: activeTicket.id,
            sender: 'CLIENT',
            senderType: 'CLIENT',
            evolutionMessageId: messageId || null,
            content: redactSensitiveText(messageContent || (incomingMedia ? `[Archivo: ${incomingMedia.fileName}]` : 'Mensaje multimedia')),
            mediaType: incomingMedia?.mediaType || null,
            mediaUrl: incomingMedia?.mediaUrl || null,
            mimeType: incomingMedia?.mimeType || null,
            fileName: incomingMedia?.fileName || null,
          },
        });

        // Marcar ticket como "necesita atención humana" y registrar timestamp del mensaje cliente
        const now = new Date();
        await prisma.chatTicket.update({
          where: { id: activeTicket.id },
          data: { lastClientMessageAt: now, needsHumanAttention: true },
        });

        // Nombre del cliente (senderName o teléfono)
        const clientName = body.data?.pushName || cleanPhone;

        // Enviar push a los operadores de esta cola.
        // El ticketId debe ser el del mensaje real (no el más antiguo en espera):
        // el Service Worker lo usa para no notificar si el operador ya tiene
        // ese mismo chat abierto y visible en pantalla.
        PushNotificationService.sendToQueue(activeTicket.queueType, {
          title: `💬 Cliente esperando: ${clientName}`,
          body: messageContent?.substring(0, 100) || '📎 Archivo multimedia',
          ticketId: activeTicket.id,
          queueType: activeTicket.queueType,
        }).catch((e) => console.error('[Push] Error al enviar:', e));

        if (io) {
          io.emit('whatsapp:new-message', {
            ticketId: activeTicket.id,
            queue: activeTicket.queueType,
            clientPhone: cleanPhone,
            message: clientMsg,
            botPaused: true,
            needsHumanAttention: true,
          });
        }

        res.status(200).json({ status: 'BOT_PAUSED_HUMAN_IN_CONTROL' });
        return;
      }

      // Si el bot está activo, encolar mediante BotOrchestrator (debounce 3.5s + lock por teléfono)
      BotOrchestrator.enqueueMessage({
        fromPhone: cleanPhone,
        senderName: body.data?.pushName,
        messageText: messageContent || (incomingMedia ? `[Archivo adjunto: ${incomingMedia.fileName}]` : ''),
        mediaInfo: incomingMedia || undefined,
      });
    }

    res.status(200).json({ status: 'SUCCESS' });
  } catch (error) {
    console.error('Error procesando webhook de Evolution API:', error);
    res.status(500).json({ status: 'ERROR' });
  }
});

// Todas las rutas siguientes requieren autenticación en el CRM
router.use(authenticateToken);

// Alias retrocompatible para el frontend
router.get('/status', async (_req: Request, res: Response): Promise<void> => {
  try {
    const result = await EvolutionApiService.getConnectionState();
    res.json({
      success: true,
      instanceName: process.env.EVOLUTION_INSTANCE_NAME || 'mayra_castillo',
      apiUrl: process.env.EVOLUTION_API_URL || 'http://178.238.238.158:8080',
      ...result,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * GET /api/whatsapp/instance-status
 * Consulta el estado de conexión de la instancia de Evolution API.
 */
router.get('/instance-status', async (_req: Request, res: Response): Promise<void> => {
  try {
    const result = await EvolutionApiService.getConnectionState();
    res.json({
      success: true,
      instanceName: process.env.EVOLUTION_INSTANCE_NAME || 'mayra_castillo',
      apiUrl: process.env.EVOLUTION_API_URL || 'http://178.238.238.158:8080',
      ...result,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/whatsapp/instance-connect
 * Solicita el código QR para conectar WhatsApp.
 */
router.post('/instance-connect', requireRole(['ADMIN_MAYRA']), async (_req: Request, res: Response): Promise<void> => {
  try {
    // Si la instancia no está creada, intentamos crearla primero
    await EvolutionApiService.createInstance();
    const qrResult = await EvolutionApiService.getQrCode();
    res.json(qrResult);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/whatsapp/instance-logout
 * Desconecta la sesión de WhatsApp de Mayra.
 */
router.post('/instance-logout', requireRole(['ADMIN_MAYRA']), async (_req: Request, res: Response): Promise<void> => {
  try {
    const result = await EvolutionApiService.logoutInstance();
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/whatsapp/instance-restart
 * Reinicia la instancia de WhatsApp.
 */
router.post('/instance-restart', requireRole(['ADMIN_MAYRA']), async (_req: Request, res: Response): Promise<void> => {
  try {
    const result = await EvolutionApiService.restartInstance();
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * GET /api/whatsapp/chats
 * Obtiene la lista de chats y tickets abiertos filtrados por bandeja.
 *
 * CONTROL DE ACCESO POR ROL:
 * - ADMIN_MAYRA / COBRADOR → puede ver todas las colas o filtrar por ?queue=
 * - ASISTENTE              → solo ve OPERATIVA_CHICAS (forzado a nivel backend)
 */
router.get('/chats', async (req: Request, res: Response): Promise<void> => {
  try {
    const userRole = req.user!.role;
    const { queue } = req.query;

    const where: any = {};

    // Modo Ciego: ASISTENTE solo ve OPERATIVA_CHICAS, sin importar el ?queue=.
    if (userRole === 'ASISTENTE') {
      where.queueType = 'OPERATIVA_CHICAS';
    } else if (queue && queue !== 'ALL') {
      where.queueType = queue;
    }

    const tickets = await prisma.chatTicket.findMany({
      where,
      include: {
        clientOwner: {
          include: {
            taxpayers: {
              include: {
                documents: {
                  take: 3,
                  orderBy: { createdAt: 'desc' },
                },
              },
            },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    // Los montos de servicios se ocultan en Modo Ciego.
    const safeTickets = tickets.map((t: any) =>
      t.clientOwner
        ? {
            ...t,
            clientOwner: {
              ...t.clientOwner,
              taxpayers: (t.clientOwner.taxpayers || []).map((tp: any) =>
                sanitizeTaxpayerForRole(tp, userRole === 'ASISTENTE')
              ),
            },
          }
        : t
    );

    res.json({
      success: true,
      count: safeTickets.length,
      data: safeTickets,
      userRole, // Frontend usa esto para decidir qué pestañas mostrar
    });
  } catch (error) {
    console.error('Error al obtener chats:', error);
    res.status(500).json({ success: false, message: 'Error al consultar chats.' });
  }
});

/**
 * POST /api/whatsapp/send-reply
 * Envío manual de respuesta desde el CRM hacia el cliente.
 * ASISTENTE solo puede responder tickets de OPERATIVA_CHICAS.
 */
router.post('/send-reply', async (req: Request, res: Response): Promise<void> => {
  try {
    const { phone, message, ticketId } = req.body;
    const userRole = req.user!.role;

    if (!phone || !message) {
      res.status(400).json({ success: false, message: 'Faltan parámetros (phone, message).' });
      return;
    }

    // Modo Ciego: ASISTENTE solo responde tickets de OPERATIVA_CHICAS.
    if (await blockAssistantOutsideOperativa(req, res, ticketId)) return;

    const parsedTicketId = ticketId ? parseInt(String(ticketId), 10) : null;
    const ticketForChannel = parsedTicketId
      ? await prisma.chatTicket.findUnique({
          where: { id: parsedTicketId },
          select: { channel: true, zernioConversationId: true, zernioAccountId: true },
        })
      : null;

    let result: any;
    if (
      ticketForChannel?.channel === 'zernio' &&
      ticketForChannel.zernioConversationId
    ) {
      result = await ZernioService.sendTextMessage({
        conversationId: ticketForChannel.zernioConversationId,
        accountId: ticketForChannel.zernioAccountId || undefined,
        text: message,
      });
      const sentId = ZernioService.extractSentMessageId(result);
      if (sentId) {
        await prisma.processedWebhookEvent
          .create({ data: { messageId: `zernio_${sentId}` } })
          .catch(() => {});
      }
    } else {
      result = await EvolutionApiService.sendTextMessage({
        number: phone,
        text: message,
      });
    }

    if (ticketId) {
      // Registrar mensaje humano en BD
      await prisma.chatMessage.create({
        data: {
          ticketId: parseInt(ticketId, 10),
          sender: 'HUMAN',
          senderType: 'HUMAN',
          content: redactSensitiveText(message),
        },
      });

      // Pausar automáticamente el bot para que no interrumpa al humano
      await prisma.chatTicket.update({
        where: { id: parseInt(ticketId, 10) },
        data: {
          status: 'EN_PROCESO',
          assignedToId: req.user!.id,
          botPaused: true,
          pausedById: req.user!.id,
        },
      });

      if (io) {
        io.emit('whatsapp:new-message', {
          ticketId: parseInt(ticketId, 10),
          botPaused: true,
          isHumanReply: true,
        });
      }
    }

    res.json({
      success: true,
      message:
        ticketForChannel?.channel === 'zernio'
          ? 'Mensaje enviado exitosamente vía Zernio.'
          : 'Mensaje enviado exitosamente vía Evolution API.',
      data: result,
    });
  } catch (error) {
    console.error('Error al responder chat:', error);
    res.status(500).json({ success: false, message: 'Error interno al enviar mensaje.' });
  }
});

/**
 * POST /api/whatsapp/send-media
 * Envío de archivos multimedia (Audios PTT, Imágenes, Videos, PDFs)
 * desde el CRM por Mayra o las asistentes hacia el WhatsApp del cliente.
 */
router.post('/send-media', upload.single('file'), async (req: Request, res: Response): Promise<void> => {
  try {
    const { phone, ticketId, caption, isPtt } = req.body;
    const file = req.file;
    const userRole = req.user!.role;

    if (!phone || !file) {
      res.status(400).json({ success: false, message: 'Faltan parámetros requeridos (phone o archivo).' });
      return;
    }

    // Modo Ciego: ASISTENTE solo envía archivos en tickets de OPERATIVA_CHICAS.
    if (await blockAssistantOutsideOperativa(req, res, ticketId)) return;

    const cleanPhone = phone.replace(/\D/g, '');

    // 1. Obtener identificador del cliente si existe
    const registeredClient = await prisma.clientOwner.findFirst({
      where: {
        OR: [
          { whatsappPhone: cleanPhone },
          { whatsappPhone: { endsWith: cleanPhone.slice(-9) } },
        ],
      },
      include: { taxpayers: { select: { ruc: true }, take: 1 } },
    });
    const clientIdentifier = registeredClient?.taxpayers?.[0]?.ruc || (registeredClient ? `cliente_${registeredClient.id}` : null);

    // 2. Subir a BunnyCDN estructurado: clientes/{id}/chat-media/...
    const { bunnyUrl } = await BunnyStorageService.uploadWhatsappMedia({
      phone: cleanPhone,
      clientIdentifier,
      fileName: file.originalname || `archivo_${Date.now()}`,
      fileBuffer: file.buffer,
      contentType: file.mimetype,
    });

    // 3. Determinar tipo de medio
    let mediaTypeStr: 'AUDIO' | 'IMAGE' | 'VIDEO' | 'DOCUMENT' = 'DOCUMENT';
    if (file.mimetype.startsWith('audio/') || isPtt === 'true' || isPtt === true) {
      mediaTypeStr = 'AUDIO';
    } else if (file.mimetype.startsWith('image/')) {
      mediaTypeStr = 'IMAGE';
    } else if (file.mimetype.startsWith('video/')) {
      mediaTypeStr = 'VIDEO';
    }

    // 4. Enviar mediante Evolution API o Zernio según el canal del ticket
    let sendResult: any = null;
    const isPttAudio = isPtt === 'true' || isPtt === true || (mediaTypeStr === 'AUDIO' && file.mimetype.includes('opus'));
    const parsedTicketId = ticketId ? parseInt(String(ticketId), 10) : null;
    const ticketForChannel = parsedTicketId
      ? await prisma.chatTicket.findUnique({
          where: { id: parsedTicketId },
          select: { channel: true, zernioConversationId: true, zernioAccountId: true },
        })
      : null;

    if (
      ticketForChannel?.channel === 'zernio' &&
      ticketForChannel.zernioConversationId
    ) {
      const zernioAttachmentType =
        mediaTypeStr === 'IMAGE'
          ? 'image'
          : mediaTypeStr === 'VIDEO'
            ? 'video'
            : mediaTypeStr === 'AUDIO'
              ? 'audio'
              : 'file';
      sendResult = await ZernioService.sendMediaMessage({
        conversationId: ticketForChannel.zernioConversationId,
        accountId: ticketForChannel.zernioAccountId || undefined,
        mediaUrl: bunnyUrl,
        caption: caption || '',
        attachmentType: zernioAttachmentType,
        fileName: file.originalname,
        isVoiceNote: isPttAudio,
      });
      const zSentId = ZernioService.extractSentMessageId(sendResult);
      if (zSentId) {
        await prisma.processedWebhookEvent
          .create({ data: { messageId: `zernio_${zSentId}` } })
          .catch(() => {});
      }
    } else if (isPttAudio) {
      // Nota de voz WhatsApp real PTT (Push-To-Talk)
      const base64Audio = `data:${file.mimetype};base64,${file.buffer.toString('base64')}`;
      sendResult = await EvolutionApiService.sendWhatsAppAudio({
        number: cleanPhone,
        base64: base64Audio,
      });
    } else {
      const evoMediaType = mediaTypeStr === 'IMAGE' ? 'image' : mediaTypeStr === 'VIDEO' ? 'video' : 'document';
      sendResult = await EvolutionApiService.sendMediaMessage({
        number: cleanPhone,
        mediaUrl: bunnyUrl,
        caption: caption || '',
        fileName: file.originalname,
        mediaType: evoMediaType,
      });
    }

    // 5. Guardar en BD del CRM
    if (ticketId) {
      const tId = parseInt(ticketId, 10);
      const savedMsg = await prisma.chatMessage.create({
        data: {
          ticketId: tId,
          sender: 'HUMAN',
          senderType: 'HUMAN',
          content: redactSensitiveText(caption || (mediaTypeStr === 'AUDIO' ? '🎤 [Nota de voz enviada]' : `[Archivo adjunto: ${file.originalname}]`)),
          mediaType: mediaTypeStr,
          mediaUrl: bunnyUrl,
          fileName: file.originalname,
          mimeType: file.mimetype,
        },
      });

      await prisma.chatTicket.update({
        where: { id: tId },
        data: {
          status: 'EN_PROCESO',
          assignedToId: req.user!.id,
          botPaused: true,
          pausedById: req.user!.id,
        },
      });

      if (io) {
        io.emit('whatsapp:new-message', {
          ticketId: tId,
          botPaused: true,
          isHumanReply: true,
          message: savedMsg,
        });
      }
    }

    res.json({
      success: true,
      message: 'Archivo enviado exitosamente.',
      mediaUrl: bunnyUrl,
      mediaType: mediaTypeStr,
      data: sendResult,
    });
  } catch (error: any) {
    console.error('Error enviando archivo multimedia desde CRM:', error);
    res.status(500).json({ success: false, message: error.message || 'Error interno al enviar archivo.' });
  }
});

/**
 * POST /api/whatsapp/send-media-url
 * Envía un documento de la Bóveda Digital directamente al WhatsApp del cliente
 * usando una URL pública de BunnyCDN (sin re-subir el archivo).
 * Usado desde el sidebar de chat cuando la asistente pulsa "Enviar por WhatsApp"
 * sobre un documento ya almacenado en la Bóveda.
 */
router.post('/send-media-url', async (req: Request, res: Response): Promise<void> => {
  try {
    const { phone, ticketId, mediaUrl, fileName, caption } = req.body;
    const userRole = req.user!.role;

    if (!phone || !mediaUrl || !fileName) {
      res.status(400).json({ success: false, message: 'Faltan parámetros requeridos (phone, mediaUrl, fileName).' });
      return;
    }

    // Modo Ciego: ASISTENTE solo envía documentos en tickets de OPERATIVA_CHICAS.
    if (await blockAssistantOutsideOperativa(req, res, ticketId)) return;

    const cleanPhone = phone.replace(/\D/g, '');

    // Determinar tipo de medio por extensión del nombre de archivo
    const ext = (fileName.split('.').pop() || '').toLowerCase();
    let mediaTypeStr: 'IMAGE' | 'VIDEO' | 'DOCUMENT' = 'DOCUMENT';
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic'].includes(ext)) mediaTypeStr = 'IMAGE';
    else if (['mp4', 'mov', 'avi', 'mkv', 'webm'].includes(ext)) mediaTypeStr = 'VIDEO';

    const parsedTicketId = ticketId ? parseInt(String(ticketId), 10) : null;
    const ticketForChannel = parsedTicketId
      ? await prisma.chatTicket.findUnique({
          where: { id: parsedTicketId },
          select: { channel: true, zernioConversationId: true, zernioAccountId: true },
        })
      : null;

    let sendResult: any;
    if (
      ticketForChannel?.channel === 'zernio' &&
      ticketForChannel.zernioConversationId
    ) {
      sendResult = await ZernioService.sendMediaMessage({
        conversationId: ticketForChannel.zernioConversationId,
        accountId: ticketForChannel.zernioAccountId || undefined,
        mediaUrl,
        caption: caption || '',
        attachmentType: mediaTypeStr === 'IMAGE' ? 'image' : mediaTypeStr === 'VIDEO' ? 'video' : 'file',
        fileName,
      });
      const zSentId = ZernioService.extractSentMessageId(sendResult);
      if (zSentId) {
        await prisma.processedWebhookEvent
          .create({ data: { messageId: `zernio_${zSentId}` } })
          .catch(() => {});
      }
    } else {
      // Mapear al formato de Evolution API
      const evoMediaType: 'image' | 'video' | 'document' =
        mediaTypeStr === 'IMAGE' ? 'image' : mediaTypeStr === 'VIDEO' ? 'video' : 'document';

      // Enviar mediante Evolution API (URL pública de BunnyCDN)
      sendResult = await EvolutionApiService.sendMediaMessage({
        number: cleanPhone,
        mediaUrl,
        caption: caption || '',
        fileName,
        mediaType: evoMediaType,
      });
    }

    // Registrar en BD y actualizar ticket si se proporcionó ticketId
    if (ticketId) {
      const tId = parseInt(ticketId, 10);
      const savedMsg = await prisma.chatMessage.create({
        data: {
          ticketId: tId,
          sender: 'HUMAN',
          senderType: 'HUMAN',
          content: redactSensitiveText(caption || `📂 [Documento de Bóveda enviado: ${fileName}]`),
          mediaType: mediaTypeStr,
          mediaUrl,
          fileName,
          mimeType: mediaTypeStr === 'IMAGE' ? 'image/jpeg' : mediaTypeStr === 'VIDEO' ? 'video/mp4' : 'application/pdf',
        },
      });

      await prisma.chatTicket.update({
        where: { id: tId },
        data: {
          status: 'EN_PROCESO',
          assignedToId: req.user!.id,
          botPaused: true,
          pausedById: req.user!.id,
        },
      });

      // Marcar el documento como enviado por WhatsApp
      await prisma.document.updateMany({
        where: { bunnyUrl: mediaUrl },
        data: { sentByWhatsapp: true },
      });

      if (io) {
        io.emit('whatsapp:new-message', {
          ticketId: tId,
          botPaused: true,
          isHumanReply: true,
          message: savedMsg,
        });
      }
    }

    res.json({
      success: true,
      message: 'Documento de Bóveda enviado exitosamente por WhatsApp.',
      mediaUrl,
      mediaType: mediaTypeStr,
      data: sendResult,
    });
  } catch (error: any) {
    console.error('Error enviando documento de Bóveda por WhatsApp:', error);
    res.status(500).json({ success: false, message: error.message || 'Error interno.' });
  }
});

/**
 * PATCH /api/whatsapp/tickets/:id/toggle-bot
 * Pausa o reactiva el bot para un ticket específico.
 */
router.patch('/tickets/:id/toggle-bot', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10);
    const { botPaused, closeTicket } = req.body;

    if (Number.isNaN(id)) {
      res.status(400).json({ success: false, message: 'Ticket inválido.' });
      return;
    }

    // Modo Ciego: ASISTENTE no puede pausar/cerrar tickets de otras bandejas.
    if (await blockAssistantOutsideOperativa(req, res, id)) return;

    const dataToUpdate: any = {};
    if (botPaused !== undefined) {
      dataToUpdate.botPaused = Boolean(botPaused);
      dataToUpdate.pausedById = botPaused ? req.user!.id : null;
    }

    if (closeTicket) {
      dataToUpdate.status = 'CERRADO';
      dataToUpdate.botPaused = false; // Al cerrar el ticket, el bot queda reactivado para futuros mensajes
    }

    const updated = await prisma.chatTicket.update({
      where: { id },
      data: dataToUpdate,
    });

    if (io) {
      io.emit('whatsapp:new-message', {
        ticketId: updated.id,
        botPaused: updated.botPaused,
        status: updated.status,
      });
    }

    res.json({
      success: true,
      message: `Bot ${updated.botPaused ? 'pausado' : 'activado'} correctamente.`,
      ticket: updated,
    });
  } catch (error) {
    console.error('Error al cambiar estado del bot:', error);
    res.status(500).json({ success: false, message: 'Error interno al actualizar bot.' });
  }
});

/**
 * POST /api/whatsapp/acknowledge
 * El operador (asistente o Mayra) reconoce los tickets en espera de su cola.
 * Limpia needsHumanAttention en todos los tickets ABIERTOS de esa cola.
 * Devuelve el ID del ticket más antiguo para hacer deep-link.
 */
router.post('/acknowledge', authenticateToken, async (req: Request, res: Response): Promise<void> => {
  try {
    const userRole = req.user!.role;
    const queueType = userRole === 'ASISTENTE' ? 'OPERATIVA_CHICAS' : (req.body.queueType || 'GERENCIAL_MAYRA');

    // Desmarcar needsHumanAttention de todos los tickets activos de esta cola
    await prisma.chatTicket.updateMany({
      where: { queueType, status: { not: 'RESUELTO' }, needsHumanAttention: true },
      data: { needsHumanAttention: false },
    });

    // Buscar el ticket más antiguo para deep-link
    const oldest = await prisma.chatTicket.findFirst({
      where: { queueType, status: { not: 'RESUELTO' } },
      orderBy: { lastClientMessageAt: 'asc' },
      select: { id: true },
    });

    // Notificar a todos los clientes conectados (reducir el contador en tiempo real)
    if (io) {
      io.emit('whatsapp:acknowledged', { queueType });
    }

    res.json({ success: true, redirectTicketId: oldest?.id ?? null });
  } catch (error) {
    console.error('[Acknowledge] Error:', error);
    res.status(500).json({ success: false, message: 'Error al reconocer tickets.' });
  }
});

/**
 * POST /api/whatsapp/test-message
 * Simulador de mensaje entrante para pruebas en desarrollo (sin túnel webhook público).
 */
router.post('/test-message', requireRole(['ADMIN_MAYRA']), async (req: Request, res: Response): Promise<void> => {
  try {
    const { phone, text, senderName } = req.body;

    if (!phone || !text) {
      res.status(400).json({ success: false, message: 'Faltan parámetros (phone, text).' });
      return;
    }

    const botResponse = await BotOrchestrator.processMessage(
      {
        fromPhone: phone,
        messageText: text,
        senderName: senderName || 'Cliente Prueba',
      },
      { skipDebounce: true }
    );

    res.json({
      success: true,
      message: 'Mensaje simulado y procesado por el bot real.',
      botResponse,
    });
  } catch (error) {
    console.error('Error en simulador de WhatsApp:', error);
    res.status(500).json({ success: false, message: 'Error en simulación.' });
  }
});

/**
 * GET /api/whatsapp/tax-alerts
 * Semáforo tributario y alertas de firma electrónica para el Dashboard.
 * Retorna:
 *   - clients con estado VERDE/AMARILLO/ROJO según declaraciones del mes
 *   - firmas electrónicas que expiran en <= 5 días
 */
router.get('/tax-alerts', async (req: Request, res: Response): Promise<void> => {
  try {
    const today = new Date();
    const ecNow = new Date(today.toLocaleString('en-US', { timeZone: 'America/Guayaquil' }));
    const currentMonth = ecNow.getMonth() + 1;
    const currentYear = ecNow.getFullYear();
    const currentDay = ecNow.getDate();

    // Obtener todos los taxpayers activos con documentos del mes actual
    const taxpayers = await prisma.taxpayer.findMany({
      where: {
        regimen: { not: 'INACTIVO_CERRADO' },
      },
      include: {
        clientOwner: true,
        documents: {
          where: {
            periodYear: currentYear,
            periodMonth: currentMonth,
          },
        },
      },
    });

    // Alertas de semáforo por declaración usando reglas del calendario Ecuador
    const semaforo = taxpayers.map((t) => {
      const digit = t.novenoDigito ?? extractNovenoDigito(t.ruc) ?? 0;
      const monthObligations = getObligationsForMonth(t, currentYear, currentMonth);
      const isDeclarationMonth = monthObligations.length > 0;
      const pendingObligations = monthObligations.filter(
        (ob) => !t.documents.some((d) => d.category === ob.docCategory)
      );
      const hasDeclaration = isDeclarationMonth && pendingObligations.length === 0;
      const nextPending = pendingObligations.slice().sort((a, b) => a.dueDay - b.dueDay)[0];
      const dueDay = nextPending?.dueDay ?? monthObligations[0]?.dueDay ?? 28;
      const daysUntilDue = dueDay - currentDay;

      let estado: 'VERDE' | 'AMARILLO' | 'ROJO';
      if (!isDeclarationMonth || hasDeclaration) {
        estado = 'VERDE';
      } else if (daysUntilDue <= 1 && daysUntilDue >= 0) {
        estado = 'ROJO'; // Vence hoy o mañana y no hay archivo
      } else if (daysUntilDue < 0) {
        estado = 'ROJO'; // Ya venció y no hay archivo
      } else {
        estado = 'AMARILLO'; // Pendiente pero aún tiene tiempo
      }

      return {
        taxpayerId: t.id,
        clientId: t.clientOwner.id,
        razonSocial: t.razonSocial,
        ruc: t.ruc,
        regimen: t.regimen,
        claveSri: t.claveSri || null,
        clientName: t.clientOwner.fullName,
        novenoDigito: digit,
        dueDay,
        daysUntilDue,
        hasDeclaration,
        isDeclarationMonth,
        estado,
      };
    });

    // Alertas de firma electrónica próximas a vencer (<= 30 días según requerimiento de Mayra)
    const thirtyDaysFromNow = new Date(today);
    thirtyDaysFromNow.setDate(thirtyDaysFromNow.getDate() + 30);

    const firmasExpirando = await prisma.taxpayer.findMany({
      where: {
        firmaExpira: {
          gte: today,
          lte: thirtyDaysFromNow,
        },
      },
      include: { clientOwner: true },
      orderBy: { firmaExpira: 'asc' },
    });

    const firmaAlerts = firmasExpirando.map((t) => {
      const daysLeft = Math.ceil(
        (t.firmaExpira!.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
      );
      return {
        taxpayerId: t.id,
        razonSocial: t.razonSocial,
        ruc: t.ruc,
        clientName: t.clientOwner.fullName,
        whatsappPhone: t.clientOwner.whatsappPhone,
        firmaExpira: t.firmaExpira,
        daysLeft,
      };
    });

    res.json({
      success: true,
      semaforo: {
        verde: semaforo.filter((s) => s.estado === 'VERDE').length,
        amarillo: semaforo.filter((s) => s.estado === 'AMARILLO').length,
        rojo: semaforo.filter((s) => s.estado === 'ROJO').length,
        items: semaforo,
      },
      firmaAlerts: {
        count: firmaAlerts.length,
        items: firmaAlerts,
      },
    });
  } catch (error) {
    console.error('Error en tax-alerts:', error);
    res.status(500).json({ success: false, message: 'Error al obtener alertas tributarias.' });
  }
});

/**
 * GET /api/whatsapp/queue-status
 * Retorna el estado en tiempo real de la cola de salida anti-baneo persistente.
 */
router.get('/queue-status', authenticateToken, async (_req: Request, res: Response): Promise<void> => {
  try {
    const status = await OutboundQueueService.getQueueStatus();
    res.json({ success: true, ...status });
  } catch (error) {
    console.error('Error al consultar queue-status:', error);
    res.status(500).json({ success: false, message: 'Error al obtener estado de la cola' });
  }
});

/**
 * GET /api/whatsapp/messages/:ticketId
 * Devuelve todos los mensajes de un ticket ordenados cronológicamente.
 * Usado por /whatsapp (Centro WhatsApp) para reemplazar los mensajes dummy.
 */
router.get('/messages/:ticketId', authenticateToken, async (req: Request, res: Response): Promise<void> => {
  try {
    const rawTicketId = Array.isArray(req.params.ticketId) ? req.params.ticketId[0] : req.params.ticketId;
    const ticketId = parseInt(rawTicketId, 10);
    if (isNaN(ticketId)) {
      res.status(400).json({ success: false, message: 'ticketId inválido' });
      return;
    }

    // Modo Ciego: ASISTENTE no puede leer mensajes de GERENCIAL_MAYRA ni COBRANZA.
    if (await blockAssistantOutsideOperativa(req, res, ticketId)) return;

    const messages = await prisma.chatMessage.findMany({
      where: { ticketId },
      orderBy: { createdAt: 'asc' },
    });
    res.json({ success: true, data: messages });
  } catch (error) {
    console.error('Error al obtener mensajes del ticket:', error);
    res.status(500).json({ success: false, message: 'Error al obtener mensajes' });
  }
});

/**
 * GET /api/whatsapp/client/:clientOwnerId/tickets
 * Devuelve todos los tickets (conversaciones) de un cliente con sus mensajes.
 * Usado por la pestaña "Chat" en el perfil /clientes/[id].
 */
router.get('/client/:clientOwnerId/tickets', authenticateToken, async (req: Request, res: Response): Promise<void> => {
  try {
    const rawClientId = Array.isArray(req.params.clientOwnerId) ? req.params.clientOwnerId[0] : req.params.clientOwnerId;
    const clientOwnerId = parseInt(rawClientId, 10);
    if (isNaN(clientOwnerId)) {
      res.status(400).json({ success: false, message: 'clientOwnerId inválido' });
      return;
    }
    const tickets = await prisma.chatTicket.findMany({
      where:
        req.user!.role === 'ASISTENTE'
          ? { clientOwnerId, queueType: 'OPERATIVA_CHICAS' }
          : { clientOwnerId },
      include: {
        messages: { orderBy: { createdAt: 'asc' } },
        assignedTo: { select: { id: true, fullName: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });
    res.json({ success: true, data: tickets });
  } catch (error) {
    console.error('Error al obtener tickets del cliente:', error);
    res.status(500).json({ success: false, message: 'Error al obtener historial de chat' });
  }
});

/**
 * GET /api/whatsapp/stats
 * Devuelve conteo de mensajes pendientes por cola para el dashboard.
 * - ASISTENTE → solo operativa
 * - ADMIN_MAYRA → gerencial + cobranza
 */
router.get('/stats', authenticateToken, async (req: Request, res: Response): Promise<void> => {
  try {
    const userRole = req.user!.role;

    const [gerencial, operativa, cobranza] = await Promise.all([
      prisma.chatTicket.count({
        where: { queueType: 'GERENCIAL_MAYRA', status: { not: 'RESUELTO' }, needsHumanAttention: true },
      }),
      prisma.chatTicket.count({
        where: { queueType: 'OPERATIVA_CHICAS', status: { not: 'RESUELTO' }, needsHumanAttention: true },
      }),
      prisma.chatTicket.count({
        where: { queueType: 'COBRANZA', status: { not: 'RESUELTO' }, needsHumanAttention: true },
      }),
    ]);

    res.json({
      pendingMessages: {
        gerencial: userRole === 'ASISTENTE' ? 0 : gerencial,
        operativa: userRole === 'ASISTENTE' ? operativa : operativa,
        cobranza: userRole === 'ASISTENTE' ? 0 : cobranza,
      },
    });
  } catch (error) {
    console.error('[Stats] Error:', error);
    res.status(500).json({ message: 'Error al obtener estadísticas.' });
  }
});

export default router;
