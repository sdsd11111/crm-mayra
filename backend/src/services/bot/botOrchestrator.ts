// backend/src/services/bot/botOrchestrator.ts
import { DebounceQueueSkill } from './skills/debounceQueueSkill';
import { ClientLookupSkill } from './skills/clientLookupSkill';
import { SlidingMemorySkill } from './skills/slidingMemorySkill';
import { ReasonerLlmSkill } from './skills/reasonerLlmSkill';
import { HumanBubbleSkill } from './skills/humanBubbleSkill';
import { CallCenterDispatcherSkill } from './skills/callCenterDispatcherSkill';
import { EvolutionApiService } from '../EvolutionApiService';
import { prisma } from '../../lib/prisma';

export interface IncomingBotMessage {
  fromPhone: string;
  senderName?: string;
  messageText: string;
  mediaInfo?: {
    mediaType: string;
    mediaUrl: string;
    fileName: string;
    mimeType: string;
  };
}

export class BotOrchestrator {
  private static debounceMap = new Map<
    string,
    {
      texts: string[];
      senderName?: string;
      mediaInfo?: IncomingBotMessage['mediaInfo'];
      timer: NodeJS.Timeout;
    }
  >();
  private static processingPhones = new Set<string>();

  /**
   * Encola mensajes entrantes por teléfono con debounce de 3.5s para agrupar ráfagas
   * (ej. "Hola" + "Que servicios ofrecen?") y evitar respuestas paralelas duplicadas.
   */
  public static enqueueMessage(msg: IncomingBotMessage, delayMs = 3500): void {
    const key = msg.fromPhone.replace(/\D/g, '').slice(-9) || msg.fromPhone;
    const existing = this.debounceMap.get(key);

    if (existing) {
      clearTimeout(existing.timer);
      if (msg.messageText?.trim()) existing.texts.push(msg.messageText.trim());
      if (msg.mediaInfo) existing.mediaInfo = msg.mediaInfo;
      if (msg.senderName) existing.senderName = msg.senderName;
    }

    const entry = existing || {
      texts: msg.messageText?.trim() ? [msg.messageText.trim()] : [],
      senderName: msg.senderName,
      mediaInfo: msg.mediaInfo,
      timer: null as unknown as NodeJS.Timeout,
    };

    // Si el texto acumulado hasta ahora es solo un saludo corto, esperar 6s por si el cliente está escribiendo su pedido
    const combinedSoFar = entry.texts.join('\n').trim();
    const isOnlyGreetingSoFar =
      !entry.mediaInfo &&
      /^(hola|buenos\s+d[ií]as|buenas\s+tardes|buenas\s+noches|buenas|saludos|hey|hi|hello|qu[eé]\s+tal)[!.,¡¿?\s]*$/i.test(
        combinedSoFar
      );
    const effectiveDelay = isOnlyGreetingSoFar ? Math.max(delayMs, 6000) : delayMs;

    entry.timer = setTimeout(async () => {
      if (this.processingPhones.has(key)) {
        // Si el turno anterior sigue generando, reintentar en 1.5s
        this.enqueueMessage({ ...msg, messageText: '' }, 1500);
        return;
      }

      this.debounceMap.delete(key);
      this.processingPhones.add(key);
      try {
        await this.processMessage({
          fromPhone: msg.fromPhone,
          senderName: entry.senderName,
          messageText: entry.texts.join('\n'),
          mediaInfo: entry.mediaInfo,
        });
      } catch (err) {
        console.error('[BotOrchestrator Error]:', err);
      } finally {
        this.processingPhones.delete(key);
      }
    }, effectiveDelay);

    this.debounceMap.set(key, entry);
  }

  /**
   * Orquesta la llegada de un mensaje con arquitectura de skills y buffer de 10s
   */
  public static async processMessage(
    msg: IncomingBotMessage,
    options?: { skipDebounce?: boolean }
  ): Promise<{
    handled: boolean;
    replyText: string;
    queue: string;
  }> {
    const rawPhone = msg.fromPhone.replace(/\D/g, '');

    // 1. Buffer de coalescencia humana: 10 segundos para acumular líneas seguidas.
    //    En el simulador se omite para responder de inmediato.
    const consolidatedText = options?.skipDebounce
      ? msg.messageText.trim()
      : await DebounceQueueSkill.enqueueMessage(rawPhone, msg.messageText);

    // 2. Skill de Búsqueda y Registro Automático de Clientes
    const { client, isNewClient } = await ClientLookupSkill.identifyClient(rawPhone, msg.senderName);

    // 3. Skill de Memoria Deslizante (10 mensajes + resumen acumulado)
    const { summary, recentMessages } = await SlidingMemorySkill.getMemory(rawPhone);

    // 4. Obtener o crear ticket ACTIVO para contexto de ejecución
    const existingTicket = await prisma.chatTicket.findFirst({
      where: {
        whatsappPhone: rawPhone,
        status: { in: ['OPEN', 'ABIERTO', 'PENDING', 'EN_PROCESO'] },
      },
      orderBy: { updatedAt: 'desc' },
    });

    let currentTicketId = existingTicket?.id;
    if (!currentTicketId) {
      const createdT = await prisma.chatTicket.create({
        data: {
          whatsappPhone: rawPhone,
          clientOwnerId: client?.id || null,
          queueType: 'OPERATIVA_CHICAS',
          subject: `Chat - ${client?.fullName || msg.senderName || 'Cliente WhatsApp'}`,
          status: 'ABIERTO',
        },
      });
      currentTicketId = createdT.id;
    }

    // 5. Respuesta determinista si es SOLO un saludo simple (sin consulta ni trámite)
    const isSimpleGreeting = /^(hola|buenos\s+d[ií]as|buenas\s+tardes|buenas\s+noches|buenas|saludos|hey|hi|hello|qu[eé]\s+tal)[!.,¡¿?\s]*$/i.test(
      consolidatedText.trim()
    );

    let turnResult: Awaited<ReturnType<typeof ReasonerLlmSkill.executeTurn>>;
    if (isSimpleGreeting) {
      const hourEc = Number(
        new Intl.DateTimeFormat('en-US', {
          timeZone: 'America/Guayaquil',
          hour: 'numeric',
          hour12: false,
        }).format(new Date())
      );
      const saludoHora = hourEc < 12 ? 'buenos días' : hourEc < 19 ? 'buenas tardes' : 'buenas noches';
      const greetingName = client?.fullName
        ? `, ${String(client.fullName).trim().split(/\s+/)[0]}`
        : '';
      const greetingReply =
        `¡Hola${greetingName}! Muy ${saludoHora}. Le saluda el *Estudio Contable y Tributario Mayra Castillo*. 😊\n\n` +
        `Será un gusto atenderle. Podemos ayudarle con:\n` +
        `• *Asesoría Contable y Tributaria* integral\n` +
        `• *Declaraciones de Impuestos ante el SRI* (IVA, Renta, Retenciones, ATS)\n` +
        `• *Devolución de IVA* (Tercera Edad y Personas con Discapacidad)\n` +
        `• *Facturación Electrónica* y *Firmas Electrónicas* (emisión y renovación)\n` +
        `• *Asesoría Societaria y Laboral* (Supercias, Ministerio de Trabajo, IESS)\n` +
        `• *Regularización Tributaria* (clausuras, impugnaciones, multas)\n\n` +
        `¿En qué servicio o trámite le podemos ayudar el día de hoy?`;

      turnResult = {
        replyText: greetingReply,
        targetQueue: 'OPERATIVA_CHICAS',
        needsClarification: false,
        requiresHuman: false,
      };
    } else {
      // Skill Razonadora (LLM DeepSeek estructurado con Function Calling nativo)
      turnResult = await ReasonerLlmSkill.executeTurn({
        incomingText: consolidatedText,
        summary,
        recentMessages,
        clientProfile: client,
        phone: rawPhone,
        ticketId: currentTicketId,
      });
    }

    // Escudo final: nunca enviar markup de herramientas (DSML/XML) al cliente.
    const rawReplyText = String(turnResult.replyText || '');
    const sanitizedReplyText = rawReplyText
      .replace(/<[^>]*DSML[^>]*>[\s\S]*$/i, '')
      .replace(/<\|?\s*tool_call[\s\S]*$/i, '')
      .replace(/<｜｜[\s\S]*$/i, '')
      .trim();

    turnResult.replyText =
      sanitizedReplyText || 'Permítame un momento, estoy verificando su solicitud.';

    if (sanitizedReplyText !== rawReplyText.trim()) {
      console.warn('[BotOrchestrator] Se eliminó markup de herramienta de la respuesta al cliente.');
    }

    // 6. Skill de Despacho Call Center & WebSocket a las pantallas del CRM
    const ticketId = await CallCenterDispatcherSkill.dispatchTicket({
      clientPhone: rawPhone,
      clientName: client?.fullName || msg.senderName || 'Cliente WhatsApp',
      clientOwnerId: client?.id,
      taxpayerId: turnResult.identifiedTaxpayerId,
      queue: turnResult.targetQueue,
      incomingText: consolidatedText,
      responseText: turnResult.replyText,
      mediaInfo: msg.mediaInfo,
      isEscalated: turnResult.requiresHuman,
      escalationReason: turnResult.humanReason,
    });

    // 7. Regla VIP: Alerta personal si es cliente VIP fuera de horario
    if (client && (client as any).isVip) {
      const ecHour = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Guayaquil' })).getHours();
      const isOutsideHours = ecHour < 8 || ecHour >= 19;
      const personalPhone = process.env.MAYRA_PERSONAL_PHONE;
      if (isOutsideHours && personalPhone) {
        EvolutionApiService.sendTextMessage({
          number: personalPhone,
          text: `⭐ *ALERTA CLIENTE VIP*: El cliente VIP *${client.fullName}* ha escrito fuera de horario: "${consolidatedText}".`,
        }).catch(() => {});
      }
    }

    // 8. Actualizar resumen semántico de memoria si excede los 10 mensajes
    await SlidingMemorySkill.updateSummaryIfNeeded(
      ticketId,
      summary,
      recentMessages.length + 2,
      (text) => ReasonerLlmSkill.compressHistory(text)
    );

    // 9. Skill de Burbujas Humanas: dividir respuesta en mensajes naturales espaciados
    const bubbles = HumanBubbleSkill.splitBubbles(turnResult.replyText);

    for (let i = 0; i < bubbles.length; i++) {
      if (i > 0 && process.env.BOT_DEBOUNCE_MS === undefined) {
        // Pausa de 1.2s entre burbujas para simular escritura humana (solo en producción)
        await new Promise((r) => setTimeout(r, 1200));
      }
      const sendRes = await EvolutionApiService.sendTextMessage({
        number: rawPhone,
        text: bubbles[i],
      });

      // Registrar messageId de salida del bot para evitar auto-sabotaje por eco de fromMe
      const sentMsgId = (sendRes?.data as any)?.key?.id;
      if (sentMsgId) {
        await prisma.processedWebhookEvent.create({
          data: { messageId: sentMsgId },
        }).catch(() => {});
      }
    }

    return {
      handled: true,
      replyText: turnResult.replyText,
      queue: turnResult.targetQueue,
    };
  }
}
