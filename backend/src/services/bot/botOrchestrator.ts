// backend/src/services/bot/botOrchestrator.ts
import { ClientLookupSkill } from './skills/clientLookupSkill';
import { SlidingMemorySkill } from './skills/slidingMemorySkill';
import { ReasonerLlmSkill } from './skills/reasonerLlmSkill';
import { HumanBubbleSkill } from './skills/humanBubbleSkill';
import { CallCenterDispatcherSkill } from './skills/callCenterDispatcherSkill';
import { ClientPinSkill } from './skills/clientPinSkill';
import { BotToolsRegistry } from './tools/botToolsRegistry';
import { EvolutionApiService } from '../EvolutionApiService';
import { WhatsAppOutboundService } from '../WhatsAppOutboundService';
import { ZernioService, ZernioReplyButton, ZernioListSection } from '../ZernioService';
import { buildPinDeliveryMessage } from '../../utils/pinUtils';
import { formatWhatsAppReply } from '../../utils/whatsappFormatUtils';
import { isBotReplyAllowed } from '../../utils/phoneUtils';
import { prisma } from '../../lib/prisma';

export interface IncomingBotMessage {
  fromPhone: string;
  senderName?: string;
  messageText: string;
  buttonReplyId?: string;
  channel?: 'evolution' | 'zernio';
  zernioConversationId?: string;
  zernioAccountId?: string;
  mediaInfo?: {
    mediaType: string;
    mediaUrl: string;
    fileName: string;
    mimeType: string;
  };
}

interface ChannelContext {
  channel?: 'evolution' | 'zernio';
  zernioConversationId?: string;
  zernioAccountId?: string;
  buttons?: ZernioReplyButton[];
  listMenu?: {
    buttonLabel: string;
    sections: ZernioListSection[];
    footerText?: string;
  };
}

export class BotOrchestrator {
  private static debounceMap = new Map<
    string,
    {
      texts: string[];
      senderName?: string;
      buttonReplyId?: string;
      channel?: 'evolution' | 'zernio';
      zernioConversationId?: string;
      zernioAccountId?: string;
      mediaInfo?: IncomingBotMessage['mediaInfo'];
      timer: NodeJS.Timeout;
    }
  >();
  private static processingPhones = new Set<string>();

  /**
   * Encola mensajes entrantes por teléfono con debounce de 3.5s para agrupar ráfagas
   * (ej. "Hola" + "Que servicios ofrecen?") y evitar respuestas paralelas duplicadas.
   */
  public static enqueueMessage(
    msg: IncomingBotMessage,
    delayMs = Number(process.env.BOT_DEBOUNCE_MS ?? 3500)
  ): void {
    // Lista estricta: el bot solo responde a los números autorizados.
    if (!isBotReplyAllowed(msg.fromPhone)) {
      console.log(
        `🛡️ [BotOrchestrator] Mensaje de ${msg.fromPhone} ignorado: número fuera de la lista permitida.`
      );
      return;
    }

    const key = msg.fromPhone.replace(/\D/g, '').slice(-9) || msg.fromPhone;
    const existing = this.debounceMap.get(key);

    if (existing) {
      clearTimeout(existing.timer);
      if (msg.messageText?.trim()) existing.texts.push(msg.messageText.trim());
      if (msg.mediaInfo) existing.mediaInfo = msg.mediaInfo;
      if (msg.senderName) existing.senderName = msg.senderName;
      if (msg.buttonReplyId) existing.buttonReplyId = msg.buttonReplyId;
      if (msg.channel) existing.channel = msg.channel;
      if (msg.zernioConversationId) existing.zernioConversationId = msg.zernioConversationId;
      if (msg.zernioAccountId) existing.zernioAccountId = msg.zernioAccountId;
    }

    const entry = existing || {
      texts: msg.messageText?.trim() ? [msg.messageText.trim()] : [],
      senderName: msg.senderName,
      buttonReplyId: msg.buttonReplyId,
      channel: msg.channel,
      zernioConversationId: msg.zernioConversationId,
      zernioAccountId: msg.zernioAccountId,
      mediaInfo: msg.mediaInfo,
      timer: null as unknown as NodeJS.Timeout,
    };

    // Si el texto acumulado hasta ahora es solo un saludo corto, esperar más
    // tiempo por si el cliente está escribiendo su pedido (evita responder solo "Hola").
    const combinedSoFar = entry.texts.join('\n').trim();
    const isOnlyGreetingSoFar =
      !entry.mediaInfo &&
      /^(hola|buenos\s+d[ií]as|buenas\s+tardes|buenas\s+noches|buenas|saludos|hey|hi|hello|qu[eé]\s+tal)[!.,¡¿?\s]*$/i.test(
        combinedSoFar
      );
    const effectiveDelay = isOnlyGreetingSoFar ? Math.max(delayMs, 12000) : delayMs;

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
          buttonReplyId: entry.buttonReplyId,
          channel: entry.channel,
          zernioConversationId: entry.zernioConversationId,
          zernioAccountId: entry.zernioAccountId,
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
   * Orquesta la llegada de un mensaje ya consolidado por el debounce de ráfaga.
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

    // 1. El mensaje ya viene consolidado por enqueueMessage (debounce por ráfaga).
    //    No se aplica un segundo debounce aquí: duplicaba la espera y separaba
    //    mensajes de una misma ráfaga en dos respuestas distintas.
    const consolidatedText = String(msg.messageText || '').trim();

    // 2. Skill de Búsqueda y Registro Automático de Clientes
    const { client, isNewClient } = await ClientLookupSkill.identifyClient(rawPhone, msg.senderName);

    // 2.1 Entrega única del PIN de seguridad.
    //     Si la ficha nunca recibió su PIN (o tenía un PIN débil tipo 0000),
    //     se prepara aquí y se envía junto con la respuesta de este turno.
    let pinDelivery: { pin: string; clientOwnerId: number } | null = null;
    if (client) {
      try {
        const prepared = await ClientPinSkill.prepareDelivery(client.id);
        if (prepared.pin) {
          pinDelivery = { pin: prepared.pin, clientOwnerId: client.id };
        }
      } catch (pinError) {
        console.error('[BotOrchestrator] No se pudo preparar el PIN de seguridad:', pinError);
      }
    }

    const appendPinNotice = (reply: string): string => {
      if (!pinDelivery) return reply;
      const notice = buildPinDeliveryMessage(client?.fullName, pinDelivery.pin);
      return [String(reply || '').trim(), notice].filter(Boolean).join('\n\n');
    };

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
          channel: msg.channel === 'zernio' ? 'zernio' : 'evolution',
          zernioConversationId: msg.zernioConversationId || null,
          zernioAccountId: msg.zernioAccountId || null,
          clientOwnerId: client?.id || null,
          queueType: 'OPERATIVA_CHICAS',
          subject: `Chat - ${client?.fullName || msg.senderName || 'Cliente WhatsApp'}`,
          status: 'ABIERTO',
        },
      });
      currentTicketId = createdT.id;
    } else if (msg.channel === 'zernio' && msg.zernioConversationId) {
      await prisma.chatTicket
        .update({
          where: { id: currentTicketId },
          data: {
            channel: 'zernio',
            zernioConversationId: msg.zernioConversationId,
            zernioAccountId: msg.zernioAccountId || null,
          },
        })
        .catch(() => {});
    }

    // 4.5 Entrega determinista de claves del SRI (usuario/RUC + contraseña).
    //     Se resuelve aquí, sin depender del LLM, para que el bot nunca diga
    //     "no se comparten por chat" cuando el teléfono y el PIN coinciden.
    if (client) {
      const credentialReply = await this.handleCredentialRequest({
        phone: rawPhone,
        text: consolidatedText,
        clientOwnerId: client.id,
        ticketId: currentTicketId,
        channel: msg.channel,
        zernioConversationId: msg.zernioConversationId,
        zernioAccountId: msg.zernioAccountId,
      });

      if (credentialReply) {
        const finalCredentialReply = appendPinNotice(credentialReply);
        await CallCenterDispatcherSkill.dispatchTicket({
          clientPhone: rawPhone,
          clientName: client.fullName || msg.senderName || 'Cliente WhatsApp',
          clientOwnerId: client.id,
          queue: 'OPERATIVA_CHICAS',
          incomingText: consolidatedText,
          responseText: finalCredentialReply,
          mediaInfo: msg.mediaInfo,
        });

        await this.sendReplyBubbles(rawPhone, finalCredentialReply, {
          channel: msg.channel,
          zernioConversationId: msg.zernioConversationId,
          zernioAccountId: msg.zernioAccountId,
        });
        if (pinDelivery) {
          await ClientPinSkill.markDelivered(pinDelivery.clientOwnerId);
        }

        return {
          handled: true,
          replyText: finalCredentialReply,
          queue: 'OPERATIVA_CHICAS',
        };
      }
    }

    // 4.6 Confirmación determinista de identidad por RUC:
    //     si hay UNA ficha propuesta pendiente y el cliente responde "sí",
    //     vinculamos directamente sin depender de que el LLM reproduzca el token.
    if (!client) {
      const identityOutcome = await this.handlePendingIdentityConfirmation({
        phone: rawPhone,
        text: consolidatedText,
        ticketId: currentTicketId,
        recentMessages,
      });

      if (identityOutcome) {
        const finalIdentityReply = appendPinNotice(identityOutcome.replyText);
        await CallCenterDispatcherSkill.dispatchTicket({
          clientPhone: rawPhone,
          clientName: identityOutcome.clientName || msg.senderName || 'Cliente WhatsApp',
          clientOwnerId: identityOutcome.clientOwnerId,
          queue: identityOutcome.queue,
          incomingText: consolidatedText,
          responseText: finalIdentityReply,
          mediaInfo: msg.mediaInfo,
          isEscalated: identityOutcome.requiresHuman,
          escalationReason: identityOutcome.humanReason,
        });

        await this.sendReplyBubbles(rawPhone, finalIdentityReply, {
          channel: msg.channel,
          zernioConversationId: msg.zernioConversationId,
          zernioAccountId: msg.zernioAccountId,
        });
        if (identityOutcome.pinDeliveredFor) {
          await ClientPinSkill.markDelivered(identityOutcome.pinDeliveredFor);
        }
        if (pinDelivery) {
          await ClientPinSkill.markDelivered(pinDelivery.clientOwnerId);
        }

        return {
          handled: true,
          replyText: finalIdentityReply,
          queue: identityOutcome.queue,
        };
      }
    }

    // 4.7 Flujos interactivos nativos por servicio (Punto 1: Asesoría, Punto 2: Impuestos, etc.)
    const interactiveOutcome = await this.handleInteractiveServiceFlow({
      phone: rawPhone,
      text: consolidatedText,
      buttonReplyId: msg.buttonReplyId,
      client,
      ticketId: currentTicketId,
      channel: msg.channel,
      zernioConversationId: msg.zernioConversationId,
      zernioAccountId: msg.zernioAccountId,
    });

    if (interactiveOutcome?.handled) {
      const finalInteractiveReply = appendPinNotice(interactiveOutcome.replyText);
      await CallCenterDispatcherSkill.dispatchTicket({
        clientPhone: rawPhone,
        clientName: client?.fullName || msg.senderName || 'Cliente WhatsApp',
        clientOwnerId: client?.id,
        queue: interactiveOutcome.queue,
        incomingText: consolidatedText,
        responseText: finalInteractiveReply,
        mediaInfo: msg.mediaInfo,
      });

      await this.sendReplyBubbles(rawPhone, finalInteractiveReply, {
        channel: msg.channel,
        zernioConversationId: msg.zernioConversationId,
        zernioAccountId: msg.zernioAccountId,
        buttons: interactiveOutcome.buttons,
        listMenu: interactiveOutcome.listMenu,
      });
      if (pinDelivery) {
        await ClientPinSkill.markDelivered(pinDelivery.clientOwnerId);
      }

      return {
        handled: true,
        replyText: finalInteractiveReply,
        queue: interactiveOutcome.queue,
      };
    }

    const effectiveTextForLlm = interactiveOutcome?.augmentedText || consolidatedText;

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
      const greetingName = client?.firstName
        ? `, ${client.firstName}`
        : '';
      const greetingReply =
        `¡Hola${greetingName}! Muy ${saludoHora}. Le saluda el *Estudio Contable y Tributario Mayra Castillo*. 😊\n\n` +
        `¿En qué servicio o trámite le podemos ayudar el día de hoy?`;

      turnResult = {
        replyText: greetingReply,
        targetQueue: 'OPERATIVA_CHICAS',
        needsClarification: false,
        requiresHuman: false,
      };
    } else {
      // Skill Razonadora (LLM DeepSeek estructurado con Function Calling nativo)
      try {
        turnResult = await ReasonerLlmSkill.executeTurn({
          incomingText: effectiveTextForLlm,
          summary,
          recentMessages,
          clientProfile: client,
          phone: rawPhone,
          ticketId: currentTicketId,
          channel: msg.channel,
          zernioConversationId: msg.zernioConversationId,
          zernioAccountId: msg.zernioAccountId,
        });
      } catch (llmError: any) {
        // Resiliencia: si el LLM falla, NO se pierde el mensaje del cliente.
        // Se registra el ticket y se responde con un fallback que deriva a humano.
        console.error('[BotOrchestrator] LLM no disponible, usando fallback:', llmError?.message || llmError);
        turnResult = {
          replyText:
            'En este momento estoy teniendo una dificultad técnica para procesar su solicitud. ' +
            'Ya la dejé registrada y una asesora le responderá en breve. 🙏',
          targetQueue: 'OPERATIVA_CHICAS',
          needsClarification: false,
          requiresHuman: true,
          humanReason: 'Fallo del LLM: requiere atención humana',
        };
      }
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

    // 5.1 Aviso de PIN: se agrega al final del turno en el que se configura.
    turnResult.replyText = formatWhatsAppReply(appendPinNotice(turnResult.replyText));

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
        WhatsAppOutboundService.sendText({
          phone: personalPhone,
          text: `⭐ *ALERTA CLIENTE VIP*: El cliente VIP *${client.fullName}* ha escrito fuera de horario: "${consolidatedText}".`,
        }).catch(() => { });
      }
    }

    // 8. Actualizar resumen semántico de memoria si excede los 10 mensajes
    await SlidingMemorySkill.updateSummaryIfNeeded(
      ticketId,
      summary,
      await prisma.chatMessage.count({ where: { ticketId } }),
      (text) => ReasonerLlmSkill.compressHistory(text)
    );

    // 9. Skill de Burbujas Humanas: dividir respuesta en mensajes naturales espaciados
    const greetingListMenu =
      isSimpleGreeting && msg.channel === 'zernio'
        ? {
          buttonLabel: 'Ver servicios',
          footerText: 'Seleccione una opción para ayudarle',
          sections: [
            {
              title: 'Servicios del Estudio',
              rows: [
                {
                  id: 'srv_asesoria',
                  title: 'Asesoría Contable',
                  description: 'Contabilidad, Supercias, IESS y Ministerio de Trabajo (SUT)',
                },
                {
                  id: 'srv_impuestos',
                  title: 'Declaración Impuestos',
                  description: 'IVA mensual/semestral, Renta, Retenciones y ATS',
                },
                {
                  id: 'srv_facturacion',
                  title: 'Facturación Electrónica',
                  description: 'Emisión de facturas electrónicas y acompañamiento SRI',
                },
                {
                  id: 'srv_devolucion_iva',
                  title: 'Devolución de IVA',
                  description: 'Trámite para tercera edad y personas con discapacidad',
                },
                {
                  id: 'srv_firmas',
                  title: 'Firmas Electrónicas',
                  description: 'Emisión y renovación de firma electrónica (.p12)',
                },
                {
                  id: 'srv_sas',
                  title: 'Creación / Liq. de SAS',
                  description: 'Constitución, disolución y liquidación de compañías SAS',
                },
                {
                  id: 'srv_documentos',
                  title: 'Claves y Documentos',
                  description: 'Declaraciones, certificado RUC o claves (con PIN)',
                },
              ],
            },
          ],
        }
        : undefined;

    await this.sendReplyBubbles(rawPhone, turnResult.replyText, {
      channel: msg.channel,
      zernioConversationId: msg.zernioConversationId,
      zernioAccountId: msg.zernioAccountId,
      listMenu: greetingListMenu,
    });

    // 10. El PIN ya salió: no se vuelve a enviar en los próximos turnos.
    if (pinDelivery) {
      await ClientPinSkill.markDelivered(pinDelivery.clientOwnerId);
    }

    return {
      handled: true,
      replyText: turnResult.replyText,
      queue: turnResult.targetQueue,
    };
  }

  /**
   * Envía una respuesta partida en burbujas humanas y registra los IDs de salida
   * para evitar que el eco del webhook (fromMe) dispare el bot de nuevo.
   */
  private static async sendReplyBubbles(
    rawPhone: string,
    replyText: string,
    channelCtx?: ChannelContext
  ): Promise<void> {
    // Conversaciones que llegan por Zernio SIEMPRE responden por Zernio.
    // No se mezcla con Evolution aunque falte el conversationId en el payload:
    // en ese caso se busca la conversación en la bandeja de Zernio por teléfono.
    if (channelCtx?.channel === 'zernio') {
      let conversationId = channelCtx.zernioConversationId || '';
      let accountId = channelCtx.zernioAccountId;

      if (!conversationId) {
        try {
          const found = await ZernioService.findConversationByPhone(rawPhone);
          if (found) {
            conversationId = found.conversationId;
            accountId = accountId || found.accountId;
          }
        } catch (err: any) {
          console.warn('[BotOrchestrator] No se pudo resolver conversación Zernio:', err?.message || err);
        }
      }

      if (!conversationId) {
        console.error(
          `[BotOrchestrator] Mensaje Zernio de ${rawPhone} sin conversationId; se omite envío para no mezclar canales.`
        );
        return;
      }

      if (channelCtx.listMenu) {
        const sendRes = await ZernioService.sendInteractiveList({
          conversationId,
          accountId,
          bodyText: replyText,
          buttonLabel: channelCtx.listMenu.buttonLabel,
          sections: channelCtx.listMenu.sections,
          footerText: channelCtx.listMenu.footerText,
        });
        const sentMsgId = ZernioService.extractSentMessageId(sendRes);
        if (sentMsgId) {
          await prisma.processedWebhookEvent.create({
            data: { messageId: `zernio_${sentMsgId}` },
          }).catch(() => { });
        }
        return;
      }

      if (channelCtx.buttons && channelCtx.buttons.length > 0) {
        const sendRes = await ZernioService.sendInteractiveButtons({
          conversationId,
          accountId,
          bodyText: replyText,
          buttons: channelCtx.buttons,
        });
        const sentMsgId = ZernioService.extractSentMessageId(sendRes);
        if (sentMsgId) {
          await prisma.processedWebhookEvent.create({
            data: { messageId: `zernio_${sentMsgId}` },
          }).catch(() => { });
        }
        return;
      }

      const bubbles = HumanBubbleSkill.splitBubbles(replyText);
      for (let i = 0; i < bubbles.length; i++) {
        if (i > 0 && process.env.BOT_DEBOUNCE_MS === undefined) {
          const pauseMs = 900 + Math.floor(Math.random() * 800);
          await new Promise((r) => setTimeout(r, pauseMs));
        }

        const sendRes = await ZernioService.sendTextMessage({
          conversationId,
          accountId,
          text: bubbles[i],
        });

        const sentMsgId = ZernioService.extractSentMessageId(sendRes);
        if (sentMsgId) {
          await prisma.processedWebhookEvent.create({
            data: { messageId: `zernio_${sentMsgId}` },
          }).catch(() => { });
        }
      }
      return;
    }

    const bubbles = HumanBubbleSkill.splitBubbles(replyText);

    for (let i = 0; i < bubbles.length; i++) {
      if (i > 0 && process.env.BOT_DEBOUNCE_MS === undefined) {
        // Pausa variable entre burbujas, como si la persona estuviera escribiendo.
        const pauseMs = 900 + Math.floor(Math.random() * 800);
        await new Promise((r) => setTimeout(r, pauseMs));
      }

      const sendRes = await EvolutionApiService.sendTextMessage({
        number: rawPhone,
        text: bubbles[i],
      });

      const sentMsgId = (sendRes?.data as any)?.key?.id;
      if (sentMsgId) {
        await prisma.processedWebhookEvent.create({
          data: { messageId: sentMsgId },
        }).catch(() => { });
      }
    }
  }

  /**
   * Flujo determinista de claves (SRI usuario/RUC + contraseña) con PIN.
   * Devuelve null si el mensaje no es una solicitud de claves ni un PIN pendiente.
   */
  private static async handleCredentialRequest(params: {
    phone: string;
    text: string;
    clientOwnerId: number;
    ticketId: number;
    channel?: 'evolution' | 'zernio';
    zernioConversationId?: string;
    zernioAccountId?: string;
  }): Promise<string | null> {
    const {
      phone,
      text,
      clientOwnerId,
      ticketId,
      channel,
      zernioConversationId,
      zernioAccountId,
    } = params;
    const trimmed = text.trim();
    const asksCredentials = /(clave|contrase[nñ]a|password|credencial)/i.test(trimmed);
    const isPinOnly = /^\D*\d{4}\D*$/.test(trimmed);

    const session = await prisma.botSession.findUnique({
      where: { whatsappPhone: phone },
    });
    const flowData =
      session?.flowData && typeof session.flowData === 'object' && !Array.isArray(session.flowData)
        ? { ...(session.flowData as any) }
        : {};
    const awaitingPin = Boolean(flowData.awaitingCredentialPin);

    const pinCandidate = this.extractStandalonePin(trimmed);
    const hasPinContext = /pin|clave|contrase/i.test(trimmed);
    const isPinReply = isPinOnly || (hasPinContext && Boolean(pinCandidate));

    if (!asksCredentials && !(awaitingPin && isPinReply)) return null;

    const requestedServices: Array<'SRI' | 'FIRMA' | 'IESS' | 'SUT'> = asksCredentials
      ? this.detectCredentialServices(trimmed)
      : (Array.isArray(flowData.credentialServices) && flowData.credentialServices.length
        ? flowData.credentialServices
        : ['SRI']);

    const pin = pinCandidate;
    const pinLooksLikeYear = pin ? /^(19|20)\d{2}$/.test(pin) : false;
    const shouldVerifyPin =
      Boolean(pin) &&
      (isPinOnly || isPinReply || (!pinLooksLikeYear && /pin|clave|contrase/i.test(trimmed)));
    const sessionValid = Boolean(
      session?.pinVerifiedUntil && session.pinVerifiedUntil.getTime() > Date.now()
    );

    if (!sessionValid && shouldVerifyPin && pin) {
      const verification = await BotToolsRegistry.verifySecurityPin(
        { phone, clientOwnerId, ticketId },
        { pin }
      );
      if (!verification.success) return verification.message;
    }

    const refreshed = await prisma.botSession.findUnique({
      where: { whatsappPhone: phone },
      select: { pinVerifiedUntil: true, flowData: true },
    });
    const verified = Boolean(
      refreshed?.pinVerifiedUntil && refreshed.pinVerifiedUntil.getTime() > Date.now()
    );

    if (!verified) {
      const currentFlow =
        refreshed?.flowData && typeof refreshed.flowData === 'object' && !Array.isArray(refreshed.flowData)
          ? { ...(refreshed.flowData as any) }
          : {};

      await prisma.botSession.upsert({
        where: { whatsappPhone: phone },
        update: {
          flowData: {
            ...currentFlow,
            awaitingCredentialPin: true,
            credentialServices: requestedServices,
            credentialPendingDoc:
              this.detectPendingDocument(trimmed) || currentFlow.credentialPendingDoc || null,
          } as any,
          lastInteractionAt: new Date(),
        },
        create: {
          whatsappPhone: phone,
          flowData: {
            awaitingCredentialPin: true,
            credentialServices: requestedServices,
            credentialPendingDoc: this.detectPendingDocument(trimmed) || null,
          } as any,
        },
      });

      const label = requestedServices.includes('SRI')
        ? 'SRI'
        : requestedServices.includes('FIRMA')
          ? 'Firma Electrónica'
          : requestedServices.includes('IESS')
            ? 'IESS'
            : 'SUT';
      return (
        `🔒 Para entregarle sus accesos de *${label}* necesito validar su identidad.\n\n` +
        `Por favor escriba su *PIN de seguridad de 4 dígitos*.`
      );
    }

    const result = await BotToolsRegistry.getClientCredentials(
      { phone, clientOwnerId, ticketId },
      { services: requestedServices }
    );

    // Si en el mismo pedido también solicitó un documento (ej. certificado RUC),
    // se envía ahora que la identidad ya está validada.
    const flowDataAfter = refreshed?.flowData && typeof refreshed.flowData === 'object'
      ? (refreshed.flowData as any)
      : {};
    const pendingDoc = this.detectPendingDocument(trimmed) || flowDataAfter.credentialPendingDoc || null;
    let docNote = '';
    if (pendingDoc) {
      const docRes = await BotToolsRegistry
        .sendClientDocument(
          {
            phone,
            clientOwnerId,
            ticketId,
            channel,
            zernioConversationId,
            zernioAccountId,
          },
          { category: pendingDoc }
        )
        .catch(() => null);
      if (docRes?.success) {
        docNote = '\n\n📄 También le acabo de enviar el documento solicitado.';
      }
    }

    // Limpiar la espera de PIN para no reutilizar el flag en mensajes futuros.
    if (refreshed?.flowData && typeof refreshed.flowData === 'object') {
      await prisma.botSession
        .update({
          where: { whatsappPhone: phone },
          data: {
            flowData: {
              ...(refreshed.flowData as any),
              awaitingCredentialPin: false,
              credentialServices: [],
              credentialPendingDoc: null,
            } as any,
          },
        })
        .catch(() => { });
    }

    return `${result.message}${docNote}`;
  }

  private static extractStandalonePin(text: string): string | null {
    const matches = [...text.matchAll(/(?:^|\D)(\d{4})(?!\d)/g)];
    if (!matches.length) return null;
    return matches[matches.length - 1][1];
  }

  private static detectCredentialServices(
    text: string
  ): Array<'SRI' | 'FIRMA' | 'IESS' | 'SUT'> {
    const t = text.toLowerCase();
    const services: Array<'SRI' | 'FIRMA' | 'IESS' | 'SUT'> = [];

    if (/firma|p12/.test(t)) services.push('FIRMA');
    if (/iess/.test(t)) services.push('IESS');
    if (/\bsut\b|ministerio de trabajo/.test(t)) services.push('SUT');
    if (/\bsri\b|ruc|renta|iva|tributari|impuesto/.test(t)) services.push('SRI');
    if (!services.length) services.push('SRI');

    return services;
  }

  /** Detecta si el mensaje también pide un documento concreto de la bóveda. */
  private static detectPendingDocument(text: string): string | null {
    const t = text.toLowerCase();
    if (/certificado.*ruc|ruc.*certificado|documento.*ruc/.test(t)) return 'RUC_CERTIFICADO';
    if (/renta/.test(t)) return 'DECLARACION_RENTA';
    if (/\biva\b/.test(t)) return 'DECLARACION_IVA';
    if (/\bats\b|anexo/.test(t)) return 'ANEXO_ATS';
    if (/planilla|iess|sut/.test(t)) return 'PLANILLA_IESS_SUT';
    return null;
  }

  /**
   * Si el bot propuso una única ficha (por RUC/cédula) y el cliente responde
   * afirmativamente, se ejecuta el vínculo aquí mismo, sin depender del LLM.
   */
  private static async handlePendingIdentityConfirmation(params: {
    phone: string;
    text: string;
    ticketId: number;
    recentMessages: Array<{ role: 'user' | 'assistant'; content: string }>;
  }): Promise<{
    replyText: string;
    queue: 'OPERATIVA_CHICAS' | 'GERENCIAL_MAYRA';
    clientOwnerId?: number;
    clientName?: string;
    requiresHuman?: boolean;
    humanReason?: string;
    pinDeliveredFor?: number;
  } | null> {
    const { phone, text, ticketId, recentMessages } = params;

    const session = await prisma.botSession.findUnique({ where: { whatsappPhone: phone } });
    const flowData =
      session?.flowData && typeof session.flowData === 'object' && !Array.isArray(session.flowData)
        ? { ...(session.flowData as any) }
        : {};

    if (flowData.linkedClientOwnerId) return null;

    const candidates: any[] = Array.isArray(flowData.identityCandidates)
      ? flowData.identityCandidates
      : [];
    const expiresAt = flowData.identityCandidatesExpiresAt
      ? new Date(flowData.identityCandidatesExpiresAt)
      : null;

    if (candidates.length !== 1 || !expiresAt || expiresAt.getTime() < Date.now()) return null;

    const normalized = String(text || '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    const isAffirmative =
      normalized.length > 0 &&
      normalized.length <= 60 &&
      /^(si+|correcto|confirmo|afirmativo|exacto|esa es|ese es|asi es|claro|de acuerdo|ok|perfecto)\b/.test(
        normalized
      );
    if (!isAffirmative) return null;

    const lastAssistant = [...recentMessages]
      .reverse()
      .find((m) => m.role === 'assistant');
    const askedForConfirmation = Boolean(
      lastAssistant &&
      /confirm|coincide|es su (empresa|ficha)|estoy en lo correcto/i.test(
        String(lastAssistant.content || '')
      )
    );
    if (!askedForConfirmation) return null;

    const linkResult: any = await BotToolsRegistry.linkClientWithPin(
      { phone, ticketId },
      { token: String(candidates[0].token || '') }
    );

    if (linkResult?.requiresMayraApproval) {
      const summary =
        `Vínculo por confirmar: ${linkResult.clientName || 'cliente'} escribe desde el número ${phone} ` +
        `y su ficha ya tiene un número de WhatsApp registrado. ` +
        `Validar identidad antes de vincular y enviar el PIN.`;

      await prisma.chatTicket
        .update({
          where: { id: ticketId },
          data: {
            subject: `Vínculo por confirmar: ${linkResult.clientName || 'Cliente'} — nuevo número ${phone}`.slice(0, 180),
          },
        })
        .catch(() => { });

      await BotToolsRegistry.transferToHuman(
        { phone, ticketId },
        { queue: 'GERENCIAL_MAYRA', summary }
      );

      return {
        replyText:
          'Gracias. Para proteger su información, voy a pedir a la Ing. Mayra Castillo que valide este número antes de vincularlo. En breve le atenderá.',
        queue: 'GERENCIAL_MAYRA',
        clientName: linkResult.clientName,
        requiresHuman: true,
        humanReason: summary,
      };
    }

    if (linkResult?.success && linkResult.autoPin) {
      return {
        replyText:
          `Ya vinculé su número con su ficha en el estudio.\n\n` +
          buildPinDeliveryMessage(linkResult.clientName, linkResult.autoPin),
        queue: 'OPERATIVA_CHICAS',
        clientOwnerId: linkResult.clientOwnerId,
        clientName: linkResult.clientName,
        pinDeliveredFor: linkResult.clientOwnerId,
      };
    }

    if (linkResult?.success || linkResult?.pinRequired) {
      return {
        replyText: 'Perfecto. Para continuar, ingrese su PIN de seguridad de 4 dígitos.',
        queue: 'OPERATIVA_CHICAS',
        clientOwnerId: linkResult.clientOwnerId,
        clientName: linkResult.clientName,
      };
    }

    return {
      replyText:
        'No pude validar su identidad en este momento. Escriba nuevamente su RUC o cédula para intentarlo, por favor.',
      queue: 'OPERATIVA_CHICAS',
    };
  }

  /**
   * Maneja las selecciones de botones/listas nativas del menú de servicios.
   * Punto 1: Asesoría Contable.
   * Punto 2: Declaración Impuestos (IVA, Renta, Retenciones/ATS + descarga PDF nativa).
   */
  private static async handleInteractiveServiceFlow(params: {
    phone: string;
    text: string;
    buttonReplyId?: string;
    client: Awaited<ReturnType<typeof ClientLookupSkill.identifyClient>>['client'];
    ticketId: number;
    channel?: 'evolution' | 'zernio';
    zernioConversationId?: string;
    zernioAccountId?: string;
  }): Promise<{
    handled: boolean;
    replyText: string;
    queue: 'OPERATIVA_CHICAS' | 'GERENCIAL_MAYRA';
    buttons?: ZernioReplyButton[];
    listMenu?: ChannelContext['listMenu'];
    augmentedText?: string;
  } | null> {
    const {
      phone,
      text,
      buttonReplyId,
      client,
      ticketId,
      channel,
      zernioConversationId,
      zernioAccountId,
    } = params;
    const normalizedText = text.trim().toLowerCase();

    const saveFlowState = async (patch: Record<string, any>) => {
      const existing = await prisma.botSession.findUnique({ where: { whatsappPhone: phone } });
      const current =
        existing?.flowData && typeof existing.flowData === 'object' && !Array.isArray(existing.flowData)
          ? { ...(existing.flowData as any) }
          : {};
      const next = { ...current, ...patch };
      for (const k of Object.keys(next)) {
        if (next[k] === undefined) delete next[k];
      }
      await prisma.botSession.upsert({
        where: { whatsappPhone: phone },
        update: { flowData: next, lastInteractionAt: new Date() },
        create: {
          whatsappPhone: phone,
          flowData: next,
          currentFlow: 'IDLE',
          lastInteractionAt: new Date(),
        },
      });
      return next;
    };

    // ── PUNTO 1: ASESORÍA CONTABLE ───────────────────────────────────────
    if (
      buttonReplyId === 'srv_asesoria' ||
      normalizedText === 'asesoría contable' ||
      normalizedText === 'asesoria contable'
    ) {
      const greeting = client?.firstName ? `${client.firstName}, con` : 'Con';
      return {
        handled: true,
        replyText: `${greeting} gusto le ayudamos con su *Asesoría Contable*. ¿Sobre qué área necesita atención?`,
        queue: 'GERENCIAL_MAYRA',
        buttons: [
          { id: 'asesoria_supercias', title: 'Supercias / Balances' },
          { id: 'asesoria_iess_sut', title: 'IESS / Min. Trabajo' },
          { id: 'asesoria_plan', title: 'Plan Contable / Otro' },
        ],
      };
    }

    const areaMap: Record<string, string> = {
      asesoria_supercias: 'Supercias / Balances',
      asesoria_iess_sut: 'IESS / Ministerio de Trabajo (SUT)',
      asesoria_plan: 'Plan Contable / Asesoría General',
    };
    const matchedArea =
      (buttonReplyId && areaMap[buttonReplyId]) ||
      Object.values(areaMap).find((label) => label.toLowerCase() === normalizedText);

    if (matchedArea) {
      await saveFlowState({ pendingAsesoriaArea: matchedArea });

      if (client) {
        return {
          handled: true,
          replyText:
            `Perfecto, *${client.firstName || client.fullName}* (${matchedArea}).\n` +
            `Cuénteme brevemente qué necesita revisar o consultar para pasárselo directo a la Ing. Mayra Castillo.`,
          queue: 'GERENCIAL_MAYRA',
        };
      }

      return {
        handled: true,
        replyText:
          `Perfecto (*${matchedArea}*). Para atenderle mejor con la Ing. Mayra Castillo, por favor indíqueme:\n\n` +
          `• Su *nombre completo*\n` +
          `• *Tipo de negocio o RUC* (si tiene)\n` +
          `• *Breve detalle* de su consulta`,
        queue: 'GERENCIAL_MAYRA',
      };
    }

    // ── PUNTO 2: DECLARACIÓN IMPUESTOS ───────────────────────────────────
    if (
      buttonReplyId === 'srv_impuestos' ||
      normalizedText === 'declaración impuestos' ||
      normalizedText === 'declaracion impuestos'
    ) {
      const greeting = client?.firstName ? `${client.firstName}, ¿qué` : '¿Qué';
      return {
        handled: true,
        replyText: `${greeting} impuesto o declaración necesita gestionar hoy?`,
        queue: 'OPERATIVA_CHICAS',
        buttons: [
          { id: 'imp_iva', title: 'Declaración de IVA' },
          { id: 'imp_renta', title: 'Impuesto a la Renta' },
          { id: 'imp_ats', title: 'Retenciones / ATS' },
        ],
      };
    }

    const taxMap: Record<string, { label: string; category: string }> = {
      imp_iva: { label: 'Declaración de IVA', category: 'DECLARACION_IVA' },
      imp_renta: { label: 'Impuesto a la Renta', category: 'DECLARACION_RENTA' },
      imp_ats: { label: 'Retenciones / ATS', category: 'ANEXO_ATS' },
    };
    const matchedTax =
      (buttonReplyId && taxMap[buttonReplyId]) ||
      Object.values(taxMap).find((t) => t.label.toLowerCase() === normalizedText);

    if (matchedTax) {
      await saveFlowState({
        pendingTaxType: matchedTax,
        pendingTaxProspectForm: !client ? true : undefined,
        pendingTaxAction: undefined,
        pendingTaxDocDownload: undefined,
      });

      if (!client) {
        return {
          handled: true,
          replyText:
            `Con gusto le asesoramos con su *${matchedTax.label}*.\n\n` +
            `Para que la Ing. Mayra Castillo revise su caso y le cotice, por favor envíeme en un mensaje:\n` +
            `• Su *nombre completo*\n` +
            `• *RUC o cédula* (si ya dispone)\n` +
            `• *Actividad o régimen* (RIMPE / General, si lo sabe)\n` +
            `• *Período o detalle* de lo que necesita declarar`,
          queue: 'GERENCIAL_MAYRA',
        };
      }

      return {
        handled: true,
        replyText:
          `Perfecto, *${client.firstName || client.fullName}* (*${matchedTax.label}*).\n` +
          `¿Qué desea hacer?`,
        queue: 'OPERATIVA_CHICAS',
        buttons: [
          { id: 'imp_accion_declarar', title: 'Hacer declaración' },
          { id: 'imp_accion_descargar', title: 'Descargar PDF' },
          { id: 'imp_accion_consulta', title: 'Consulta / Reclamo' },
        ],
      };
    }

    // Paso 2.3: Acciones para Cliente Existente en Declaración Impuestos
    if (
      client &&
      (buttonReplyId === 'imp_accion_declarar' ||
        buttonReplyId === 'imp_accion_descargar' ||
        buttonReplyId === 'imp_accion_consulta')
    ) {
      const session = await prisma.botSession.findUnique({ where: { whatsappPhone: phone } });
      const flowData =
        session?.flowData && typeof session.flowData === 'object' && !Array.isArray(session.flowData)
          ? (session.flowData as any)
          : {};
      const taxInfo: { label: string; category: string } = flowData.pendingTaxType || {
        label: 'Declaración de IVA',
        category: 'DECLARACION_IVA',
      };

      if (buttonReplyId === 'imp_accion_declarar') {
        await saveFlowState({ pendingTaxAction: 'declarar' });
        return {
          handled: true,
          replyText:
            `Listo, vamos a procesar su *${taxInfo.label}*.\n` +
            `Indíqueme el *período* (mes/año) y envíeme por aquí los comprobantes o detalle para pasarlo de inmediato al equipo operativo.`,
          queue: 'OPERATIVA_CHICAS',
        };
      }

      if (buttonReplyId === 'imp_accion_consulta') {
        await saveFlowState({ pendingTaxAction: 'consulta' });
        return {
          handled: true,
          replyText:
            `Cuénteme su *consulta o reclamo* sobre *${taxInfo.label}*.\n` +
            `Si se trata de multas, glosas o un reclamo, lo pasaré directo con la Ing. Mayra Castillo; si es una consulta operativa, con las asistentes.`,
          queue: 'OPERATIVA_CHICAS',
        };
      }

      // imp_accion_descargar: listar PDFs reales de esa categoría en la bóveda con Lista Nativa
      const docsResult = await BotToolsRegistry.listClientDocuments(
        { phone, clientOwnerId: client.id, ticketId },
        { category: taxInfo.category }
      );

      if (!docsResult.success || !docsResult.documents || docsResult.documents.length === 0) {
        return {
          handled: true,
          replyText:
            `Aún no veo archivos cargados de *${taxInfo.label}* en su bóveda digital.\n` +
            `¿Desea solicitar la declaración o realizar una consulta?`,
          queue: 'OPERATIVA_CHICAS',
          buttons: [
            { id: 'imp_accion_declarar', title: 'Hacer declaración' },
            { id: 'imp_accion_consulta', title: 'Consulta / Reclamo' },
          ],
        };
      }

      const monthNames = [
        '', 'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
        'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
      ];
      const rows = docsResult.documents.slice(0, 10).map((d, idx) => {
        const y = d.year || 0;
        const m = d.month || 0;
        const periodLabel = m && y ? `${monthNames[m] || `Mes ${m}`} ${y}` : (y ? `Año ${y}` : 'Documento');
        return {
          id: `imp_doc_${y}_${m}_${idx}`,
          title: periodLabel.slice(0, 24),
          description: String(d.title || taxInfo.label).slice(0, 72),
        };
      });

      return {
        handled: true,
        replyText: `Tengo estos documentos disponibles de *${taxInfo.label}*. Seleccione el período que desea descargar:`,
        queue: 'OPERATIVA_CHICAS',
        listMenu: {
          buttonLabel: 'Elegir período',
          footerText: 'Se verificará su PIN si es necesario',
          sections: [
            {
              title: taxInfo.label.slice(0, 24),
              rows,
            },
          ],
        },
      };
    }

    // Paso 2.4: Selección de un período de la lista nativa (`imp_doc_<year>_<month>_<idx>`)
    if (client && buttonReplyId && /^imp_doc_(\d+)_(\d+)_\d+$/.test(buttonReplyId)) {
      const [, yearStr, monthStr] = buttonReplyId.match(/^imp_doc_(\d+)_(\d+)_\d+$/)!;
      const year = Number(yearStr) || undefined;
      const month = Number(monthStr) || undefined;

      const session = await prisma.botSession.findUnique({ where: { whatsappPhone: phone } });
      const flowData =
        session?.flowData && typeof session.flowData === 'object' && !Array.isArray(session.flowData)
          ? (session.flowData as any)
          : {};
      const taxInfo: { label: string; category: string } = flowData.pendingTaxType || {
        label: 'Declaración de IVA',
        category: 'DECLARACION_IVA',
      };

      const sendRes = await BotToolsRegistry.sendClientDocument(
        {
          phone,
          clientOwnerId: client.id,
          ticketId,
          channel,
          zernioConversationId,
          zernioAccountId,
        },
        { category: taxInfo.category, year, month }
      );

      if (sendRes.message?.startsWith('PIN_REQUIRED:')) {
        await saveFlowState({
          pendingTaxDocDownload: { category: taxInfo.category, year, month, label: taxInfo.label },
        });
        return {
          handled: true,
          replyText: `Para enviarle su documento de *${taxInfo.label}*, por favor ingrese su *PIN de seguridad de 4 dígitos*.`,
          queue: 'OPERATIVA_CHICAS',
        };
      }

      await saveFlowState({ pendingTaxDocDownload: undefined });
      return {
        handled: true,
        replyText: sendRes.success
          ? `Listo, ya le envié su documento de *${taxInfo.label}*. ¿Necesita algo más?`
          : sendRes.message,
        queue: 'OPERATIVA_CHICAS',
      };
    }

    // ── PUNTO 3: FACTURACIÓN ELECTRÓNICA ─────────────────────────────────
    if (
      buttonReplyId === 'srv_facturacion' ||
      normalizedText === 'facturación electrónica' ||
      normalizedText === 'facturacion electronica'
    ) {
      if (!client) {
        await saveFlowState({ pendingFacturacionMode: 'prospecto' });
        return {
          handled: true,
          replyText:
            `Con gusto le asesoramos con *Facturación Electrónica*.\n\n` +
            `Para que la Ing. Mayra Castillo revise su caso, por favor envíeme en un mensaje:\n` +
            `• Su *nombre completo*\n` +
            `• *RUC o actividad económica*\n` +
            `• *Qué necesita* sobre facturación electrónica`,
          queue: 'GERENCIAL_MAYRA',
        };
      }

      return {
        handled: true,
        replyText: `Perfecto, *${client.firstName || client.fullName}* (*Facturación Electrónica*). ¿Qué necesita hacer?`,
        queue: 'OPERATIVA_CHICAS',
        buttons: [
          { id: 'fact_emitir', title: 'Emitir una factura' },
          { id: 'fact_consultar', title: 'Consultar' },
        ],
      };
    }

    if (client && (buttonReplyId === 'fact_emitir' || buttonReplyId === 'fact_consultar')) {
      if (buttonReplyId === 'fact_emitir') {
        await saveFlowState({ pendingFacturacionMode: 'emitir' });
        return {
          handled: true,
          replyText:
            `Para emitir su factura electrónica en el SRI, por favor envíeme en un mensaje estos *5 datos*:\n` +
            `1. *RUC o cédula* del comprador\n` +
            `2. *Nombre o razón social*\n` +
            `3. *Descripción* del producto o servicio\n` +
            `4. *Valor o subtotal*\n` +
            `5. *Forma de pago*`,
          queue: 'OPERATIVA_CHICAS',
        };
      }

      await saveFlowState({ pendingFacturacionMode: 'consultar' });
      return {
        handled: true,
        replyText:
          `Cuénteme su consulta sobre *Facturación Electrónica* para pasársela al equipo operativo.`,
        queue: 'OPERATIVA_CHICAS',
      };
    }

    // ── PUNTO 4: DEVOLUCIÓN DE IVA ───────────────────────────────────────
    if (
      buttonReplyId === 'srv_devolucion_iva' ||
      normalizedText === 'devolución de iva' ||
      normalizedText === 'devolucion de iva'
    ) {
      if (!client) {
        return {
          handled: true,
          replyText: `Con gusto le asesoramos con la *Devolución de IVA*. ¿Para qué caso aplica?`,
          queue: 'GERENCIAL_MAYRA',
          buttons: [
            { id: 'deviva_tercera_edad', title: 'Tercera edad' },
            { id: 'deviva_discapacidad', title: 'Discapacidad' },
          ],
        };
      }

      return {
        handled: true,
        replyText: `Perfecto, *${client.firstName || client.fullName}* (*Devolución de IVA*). ¿Qué necesita realizar?`,
        queue: 'OPERATIVA_CHICAS',
        buttons: [
          { id: 'deviva_hacer', title: 'Hacer devolución' },
          { id: 'deviva_archivo', title: 'Archivo / Consulta' },
        ],
      };
    }

    if (!client && (buttonReplyId === 'deviva_tercera_edad' || buttonReplyId === 'deviva_discapacidad')) {
      const tipo = buttonReplyId === 'deviva_tercera_edad' ? 'Tercera edad' : 'Discapacidad';
      await saveFlowState({ pendingDevIvaMode: `prospecto:${tipo}` });
      return {
        handled: true,
        replyText:
          `Perfecto (*Devolución de IVA - ${tipo}*).\n\n` +
          `Para que la Ing. Mayra Castillo le brinde la información y cotización, por favor envíeme:\n` +
          `• Su *nombre completo*\n` +
          `• *Número de cédula o RUC*\n` +
          `• *Breve detalle* de su consulta`,
        queue: 'GERENCIAL_MAYRA',
      };
    }

    if (client && (buttonReplyId === 'deviva_hacer' || buttonReplyId === 'deviva_archivo')) {
      if (buttonReplyId === 'deviva_hacer') {
        await saveFlowState({ pendingDevIvaMode: 'cliente_hacer' });
        return {
          handled: true,
          replyText:
            `Listo, vamos a gestionar su *Devolución de IVA*.\n` +
            `Indíqueme el *período* (mes/año) o envíeme los comprobantes para pasarlo al equipo operativo.`,
          queue: 'OPERATIVA_CHICAS',
        };
      }

      await saveFlowState({ pendingDevIvaMode: 'cliente_archivo' });
      return {
        handled: true,
        replyText:
          `Indíqueme qué *archivo o consulta* necesita sobre su *Devolución de IVA* para revisarlo o derivarlo al equipo operativo.`,
        queue: 'OPERATIVA_CHICAS',
      };
    }

    // ── PUNTO 5: FIRMAS ELECTRÓNICAS (.p12) ──────────────────────────────
    if (
      buttonReplyId === 'srv_firmas' ||
      normalizedText === 'firmas electrónicas' ||
      normalizedText === 'firmas electronicas'
    ) {
      const greeting = client?.firstName ? `${client.firstName}, con` : 'Con';
      return {
        handled: true,
        replyText: `${greeting} gusto le ayudamos con su *Firma Electrónica (.p12)*. ¿Qué desea hacer?`,
        queue: 'OPERATIVA_CHICAS',
        buttons: [
          { id: 'firma_emitir', title: 'Emitir / Renovar' },
          { id: 'firma_enviar_p12', title: 'Enviar nuevo .p12' },
          { id: 'firma_no_renovar', title: 'No por ahora' },
        ],
      };
    }

    if (buttonReplyId === 'firma_emitir') {
      return {
        handled: true,
        replyText:
          `Somos distribuidores autorizados de *Firmas Electrónicas (.p12)*.\n` +
          `Seleccione la vigencia que desea contratar (precios con IVA incluido):`,
        queue: 'OPERATIVA_CHICAS',
        listMenu: {
          buttonLabel: 'Elegir vigencia',
          footerText: 'Precios oficiales con IVA incluido',
          sections: [
            {
              title: 'Planes Firma .p12',
              rows: [
                { id: 'firma_plan_1m', title: '1 mes — $15.00', description: 'Vigencia 1 mes (IVA incluido)' },
                { id: 'firma_plan_1y', title: '1 año — $21.00', description: 'Vigencia 1 año (IVA incluido)' },
                { id: 'firma_plan_2y', title: '2 años — $32.00', description: 'Vigencia 2 años (IVA incluido)' },
                { id: 'firma_plan_3y', title: '3 años — $47.00', description: 'Vigencia 3 años (IVA incluido)' },
                { id: 'firma_plan_4y', title: '4 años — $67.00', description: 'Vigencia 4 años (IVA incluido)' },
              ],
            },
          ],
        },
      };
    }

    const firmaPlanMap: Record<string, { label: string; years: number }> = {
      firma_plan_1m: { label: '1 mes ($15.00)', years: 0 },
      firma_plan_1y: { label: '1 año ($21.00)', years: 1 },
      firma_plan_2y: { label: '2 años ($32.00)', years: 2 },
      firma_plan_3y: { label: '3 años ($47.00)', years: 3 },
      firma_plan_4y: { label: '4 años ($67.00)', years: 4 },
    };
    const matchedFirmaPlan =
      (buttonReplyId && firmaPlanMap[buttonReplyId]) ||
      Object.values(firmaPlanMap).find((p) => normalizedText.startsWith(p.label.split(' ')[0] + ' '));

    if (buttonReplyId && firmaPlanMap[buttonReplyId]) {
      await saveFlowState({ pendingFirmaPlan: firmaPlanMap[buttonReplyId] });
      return {
        handled: true,
        replyText: `Excelente elección: *${firmaPlanMap[buttonReplyId].label}*.\n¿La firma es para *Persona Natural* o *Empresa / Representante Legal*?`,
        queue: 'OPERATIVA_CHICAS',
        buttons: [
          { id: 'firma_tipo_natural', title: 'Persona Natural' },
          { id: 'firma_tipo_empresa', title: 'Empresa / Rep. Legal' },
        ],
      };
    }

    if (buttonReplyId === 'firma_tipo_natural' || buttonReplyId === 'firma_tipo_empresa') {
      const isEmpresa = buttonReplyId === 'firma_tipo_empresa';
      const session = await prisma.botSession.findUnique({ where: { whatsappPhone: phone } });
      const flowData =
        session?.flowData && typeof session.flowData === 'object' && !Array.isArray(session.flowData)
          ? (session.flowData as any)
          : {};
      const plan = flowData.pendingFirmaPlan || { label: '1 año ($21.00)', years: 1 };

      await BotToolsRegistry.saveFirmaElectronicaStep(
        { phone, clientOwnerId: client?.id, ticketId },
        {
          hasRuc: isEmpresa ? true : undefined,
          years: plan.years,
          stepCompleted: 'PLAN_SELECCIONADO',
          notes: `Plan ${plan.label} - ${isEmpresa ? 'Persona Jurídica / Rep. Legal' : 'Persona Natural'}`,
        }
      );

      await saveFlowState({ pendingFirmaPlan: undefined, pendingFirmaDocs: true });

      const requisitos = isEmpresa
        ? `1️⃣ *Nombramiento vigente* de Rep. Legal inscrito en el Registro Mercantil\n` +
          `2️⃣ *RUC* de la compañía\n` +
          `3️⃣ *Foto de cédula* (anverso y reverso) y *selfie al mentón* del Rep. Legal\n` +
          `4️⃣ *Correo electrónico* y *dirección física*\n` +
          `5️⃣ *Comprobante de pago*`
        : `1️⃣ *Foto clara de la cédula* (anverso y reverso)\n` +
          `2️⃣ *Selfie nítida* sosteniendo la cédula a la altura del mentón\n` +
          `3️⃣ *Correo electrónico* donde recibirá su archivo .p12\n` +
          `4️⃣ *Dirección física exacta* (y RUC si aplica)\n` +
          `5️⃣ *Comprobante de pago*`;

      return {
        handled: true,
        replyText:
          `Perfecto (*${plan.label}* — *${isEmpresa ? 'Empresa / Rep. Legal' : 'Persona Natural'}*).\n\n` +
          `Envíeme por aquí los siguientes requisitos:\n${requisitos}\n\n` +
          `🏦 *Cuentas oficiales para el pago:* Banco Pichincha, Banco de Loja o Cooperativa JEP.`,
        queue: 'OPERATIVA_CHICAS',
      };
    }

    if (buttonReplyId === 'firma_enviar_p12') {
      await saveFlowState({ pendingFirmaP12Upload: true });
      return {
        handled: true,
        replyText:
          `¡Excelente! Envíeme por aquí su nuevo archivo *.p12* y la *clave* correspondiente para actualizarlo en el estudio y continuar con sus trámites sin interrupción.`,
        queue: 'OPERATIVA_CHICAS',
      };
    }

    if (buttonReplyId === 'firma_no_renovar') {
      await prisma.botSession
        .updateMany({
          where: { whatsappPhone: phone },
          data: { currentFlow: 'IDLE', flowData: {} },
        })
        .catch(() => {});
      return {
        handled: true,
        replyText:
          `Comprendido, gracias por avisarnos. 😊\n` +
          `Recuerde que si renueva su firma por cuenta propia, es importante enviarnos el nuevo archivo *.p12* y su clave para seguir emitiendo sus facturas y declaraciones del SRI sin interrupción.`,
        queue: 'OPERATIVA_CHICAS',
      };
    }

    // ── PUNTO 6: CREACIÓN / LIQUIDACIÓN DE SAS ───────────────────────────
    if (
      buttonReplyId === 'srv_sas' ||
      normalizedText === 'creación / liq. de sas' ||
      normalizedText === 'creacion / liq. de sas'
    ) {
      const greeting = client?.firstName ? `${client.firstName}, con` : 'Con';
      return {
        handled: true,
        replyText: `${greeting} gusto le asesoramos con *Compañías SAS* junto a la Ing. Mayra Castillo. ¿Qué trámite necesita?`,
        queue: 'GERENCIAL_MAYRA',
        buttons: [
          { id: 'sas_crear', title: 'Crear una SAS' },
          { id: 'sas_liquidar', title: 'Liquidar / Disolver' },
        ],
      };
    }

    if (buttonReplyId === 'sas_crear' || buttonReplyId === 'sas_liquidar') {
      const isCrear = buttonReplyId === 'sas_crear';
      await saveFlowState({ pendingSasMode: isCrear ? 'crear' : 'liquidar' });

      if (isCrear) {
        if (client) {
          return {
            handled: true,
            replyText:
              `Perfecto, *${client.firstName || client.fullName}* (*Crear una SAS*).\n` +
              `Para pasarle el caso completo a la Ing. Mayra Castillo, indíqueme:\n` +
              `• *Giro o actividad* del negocio\n` +
              `• *Número de accionistas*`,
            queue: 'GERENCIAL_MAYRA',
          };
        }
        return {
          handled: true,
          replyText:
            `Perfecto (*Crear una SAS*).\n` +
            `Para pasarle el caso completo a la Ing. Mayra Castillo, indíqueme:\n` +
            `• Su *nombre completo*\n` +
            `• *Giro o actividad* del negocio\n` +
            `• *Número de accionistas*`,
          queue: 'GERENCIAL_MAYRA',
        };
      }

      if (client) {
        return {
          handled: true,
          replyText:
            `Perfecto, *${client.firstName || client.fullName}* (*Liquidar / Disolver SAS*).\n` +
            `Para pasarle el caso a la Ing. Mayra Castillo, indíqueme:\n` +
            `• *Nombre o RUC* de la SAS\n` +
            `• Si tiene obligaciones pendientes en *SRI / Supercias* (si lo sabe)`,
          queue: 'GERENCIAL_MAYRA',
        };
      }
      return {
        handled: true,
        replyText:
          `Perfecto (*Liquidar / Disolver SAS*).\n` +
          `Para pasarle el caso a la Ing. Mayra Castillo, indíqueme:\n` +
          `• Su *nombre completo*\n` +
          `• *RUC o razón social* de la SAS\n` +
          `• *Motivo breve* o estado actual`,
        queue: 'GERENCIAL_MAYRA',
      };
    }

    // ── PUNTO 7: CLAVES Y DOCUMENTOS ─────────────────────────────────────
    if (
      buttonReplyId === 'srv_documentos' ||
      normalizedText === 'claves y documentos'
    ) {
      if (!client) {
        return {
          handled: true,
          replyText:
            `Para acceder a sus *Claves y Documentos*, necesito validar su identidad.\n` +
            `Por favor envíeme su *número de RUC o cédula* para buscar su ficha en el sistema.`,
          queue: 'OPERATIVA_CHICAS',
        };
      }

      return {
        handled: true,
        replyText: `Perfecto, *${client.firstName || client.fullName}*. ¿Qué desea consultar o descargar?`,
        queue: 'OPERATIVA_CHICAS',
        buttons: [
          { id: 'doc_claves', title: 'Mis Claves' },
          { id: 'doc_ruc', title: 'Certificado RUC' },
          { id: 'doc_otros', title: 'Otros documentos' },
        ],
      };
    }

    if (client && buttonReplyId === 'doc_claves') {
      const credReply = await this.handleCredentialRequest({
        phone,
        text: 'clave sri firma iess sut',
        clientOwnerId: client.id,
        ticketId,
        channel,
        zernioConversationId,
        zernioAccountId,
      });
      return {
        handled: true,
        replyText:
          credReply ||
          'Para entregarle sus claves, por favor ingrese su *PIN de seguridad de 4 dígitos*.',
        queue: 'OPERATIVA_CHICAS',
      };
    }

    if (client && buttonReplyId === 'doc_ruc') {
      const sendRes = await BotToolsRegistry.sendClientDocument(
        {
          phone,
          clientOwnerId: client.id,
          ticketId,
          channel,
          zernioConversationId,
          zernioAccountId,
        },
        { category: 'RUC_CERTIFICADO' }
      );

      if (sendRes.message?.startsWith('PIN_REQUIRED:')) {
        await saveFlowState({
          pendingTaxDocDownload: { category: 'RUC_CERTIFICADO', label: 'Certificado de RUC' },
        });
        return {
          handled: true,
          replyText: `Para enviarle su *Certificado de RUC*, por favor ingrese su *PIN de seguridad de 4 dígitos*.`,
          queue: 'OPERATIVA_CHICAS',
        };
      }

      return {
        handled: true,
        replyText: sendRes.success
          ? `Listo, ya le envié su *Certificado de RUC*. ¿Necesita algo más?`
          : sendRes.message,
        queue: 'OPERATIVA_CHICAS',
      };
    }

    if (client && buttonReplyId === 'doc_otros') {
      const docsResult = await BotToolsRegistry.listClientDocuments(
        { phone, clientOwnerId: client.id, ticketId },
        {}
      );

      if (!docsResult.success || !docsResult.documents || docsResult.documents.length === 0) {
        return {
          handled: true,
          replyText:
            `Aún no veo archivos cargados en su bóveda digital. Indíqueme qué documento necesita y lo notifico al equipo operativo.`,
          queue: 'OPERATIVA_CHICAS',
        };
      }

      const monthNames = [
        '', 'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun',
        'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic',
      ];
      const rows = docsResult.documents.slice(0, 10).map((d, idx) => {
        const y = d.year || 0;
        const m = d.month || 0;
        const periodLabel = m && y ? `${monthNames[m] || m} ${y}` : (y ? `${y}` : '');
        const cleanCat = String(d.category || 'DOC').replace(/_/g, ' ');
        const title = periodLabel ? `${cleanCat.slice(0, 14)} ${periodLabel}` : cleanCat;
        return {
          id: `vault_doc_${d.category}_${y}_${m}_${idx}`,
          title: title.slice(0, 24),
          description: String(d.title || cleanCat).slice(0, 72),
        };
      });

      return {
        handled: true,
        replyText: `Estos son los documentos más recientes en su bóveda. Seleccione el que desea descargar:`,
        queue: 'OPERATIVA_CHICAS',
        listMenu: {
          buttonLabel: 'Elegir documento',
          footerText: 'Se verificará su PIN si es necesario',
          sections: [
            {
              title: 'Bóveda Digital',
              rows,
            },
          ],
        },
      };
    }

    if (client && buttonReplyId && /^vault_doc_([A-Z0-9_]+)_(\d+)_(\d+)_\d+$/.test(buttonReplyId)) {
      const [, cat, yearStr, monthStr] = buttonReplyId.match(
        /^vault_doc_([A-Z0-9_]+)_(\d+)_(\d+)_\d+$/
      )!;
      const year = Number(yearStr) || undefined;
      const month = Number(monthStr) || undefined;
      const docLabel = cat.replace(/_/g, ' ');

      const sendRes = await BotToolsRegistry.sendClientDocument(
        {
          phone,
          clientOwnerId: client.id,
          ticketId,
          channel,
          zernioConversationId,
          zernioAccountId,
        },
        { category: cat, year, month }
      );

      if (sendRes.message?.startsWith('PIN_REQUIRED:')) {
        await saveFlowState({
          pendingTaxDocDownload: { category: cat, year, month, label: docLabel },
        });
        return {
          handled: true,
          replyText: `Para enviarle su documento (*${docLabel}*), por favor ingrese su *PIN de seguridad de 4 dígitos*.`,
          queue: 'OPERATIVA_CHICAS',
        };
      }

      return {
        handled: true,
        replyText: sendRes.success
          ? `Listo, ya le envié su documento (*${docLabel}*). ¿Necesita algo más?`
          : sendRes.message,
        queue: 'OPERATIVA_CHICAS',
      };
    }

    // ── CONTINUACIÓN DE ESTADOS PENDIENTES (Texto / PIN) ─────────────────
    const session = await prisma.botSession.findUnique({ where: { whatsappPhone: phone } });
    const flowData =
      session?.flowData && typeof session.flowData === 'object' && !Array.isArray(session.flowData)
        ? { ...(session.flowData as any) }
        : {};

    if (client && flowData.pendingTaxDocDownload && /^\D*\d{4}\D*$/.test(text.trim())) {
      const pinDigits = text.trim().replace(/\D/g, '').slice(0, 4);
      const pendingDoc = flowData.pendingTaxDocDownload;
      const pinCheck = await BotToolsRegistry.verifySecurityPin(
        { phone, clientOwnerId: client.id, ticketId },
        { pin: pinDigits }
      );
      if (!pinCheck.success) {
        return {
          handled: true,
          replyText: pinCheck.message,
          queue: 'OPERATIVA_CHICAS',
        };
      }

      const sendRes = await BotToolsRegistry.sendClientDocument(
        {
          phone,
          clientOwnerId: client.id,
          ticketId,
          channel,
          zernioConversationId,
          zernioAccountId,
        },
        {
          category: pendingDoc.category,
          year: pendingDoc.year,
          month: pendingDoc.month,
        }
      );

      if (sendRes.success) {
        await saveFlowState({ pendingTaxDocDownload: undefined });
        return {
          handled: true,
          replyText: `PIN verificado. Ya le envié su documento de *${pendingDoc.label}*. ¿Necesita algo más?`,
          queue: 'OPERATIVA_CHICAS',
        };
      }

      return {
        handled: true,
        replyText: sendRes.message,
        queue: 'OPERATIVA_CHICAS',
      };
    }

    if (flowData.pendingTaxProspectForm) {
      const taxLabel = flowData.pendingTaxType?.label || 'Declaración de impuestos';
      await saveFlowState({ pendingTaxProspectForm: undefined, pendingTaxType: undefined });
      return {
        handled: false,
        replyText: '',
        queue: 'GERENCIAL_MAYRA',
        augmentedText: `[Prospecto nuevo para ${taxLabel}. Derivar a GERENCIAL_MAYRA con los datos proporcionados] ${text}`,
      };
    }

    if (flowData.pendingTaxAction) {
      const action = String(flowData.pendingTaxAction);
      const taxLabel = flowData.pendingTaxType?.label || 'Declaración de impuestos';
      await saveFlowState({ pendingTaxAction: undefined, pendingTaxType: undefined });
      const targetRule =
        action === 'declarar'
          ? 'Derivar a OPERATIVA_CHICAS para procesar la declaración.'
          : 'Si es reclamo, multa o glosa, derivar a GERENCIAL_MAYRA; si es consulta operativa simple, a OPERATIVA_CHICAS.';
      return {
        handled: false,
        replyText: '',
        queue: 'OPERATIVA_CHICAS',
        augmentedText: `[Cliente existente - ${taxLabel} (${action}). ${targetRule}] ${text}`,
      };
    }

    if (flowData.pendingSasMode) {
      const sasMode = String(flowData.pendingSasMode);
      await saveFlowState({ pendingSasMode: undefined });
      const label = sasMode === 'crear' ? 'Creación de SAS' : 'Liquidación / Disolución de SAS';
      return {
        handled: false,
        replyText: '',
        queue: 'GERENCIAL_MAYRA',
        augmentedText: `[Solicitud de ${label}. Derivar SIEMPRE a GERENCIAL_MAYRA con transfer_to_human y estos datos] ${text}`,
      };
    }

    if (flowData.pendingFirmaDocs) {
      await saveFlowState({ pendingFirmaDocs: undefined });
      return {
        handled: false,
        replyText: '',
        queue: 'GERENCIAL_MAYRA',
        augmentedText: `[Cliente en flujo FIRMA_STEPS enviando requisitos/comprobante de firma electrónica. Si envió comprobante o completó los datos, llamar a save_firma_electronica_step con stepCompleted='DATOS_COMPLETOS' o 'PAGO_CONFIRMADO'] ${text}`,
      };
    }

    if (flowData.pendingFirmaP12Upload) {
      await saveFlowState({ pendingFirmaP12Upload: undefined });
      return {
        handled: false,
        replyText: '',
        queue: 'OPERATIVA_CHICAS',
        augmentedText: `[Cliente envía nuevo archivo .p12 / clave de firma renovada por su cuenta. Derivar a OPERATIVA_CHICAS para actualizar su ficha] ${text}`,
      };
    }

    if (flowData.pendingDevIvaMode) {
      const mode = String(flowData.pendingDevIvaMode);
      await saveFlowState({ pendingDevIvaMode: undefined });
      if (mode.startsWith('prospecto:')) {
        const tipo = mode.split(':')[1] || 'General';
        return {
          handled: false,
          replyText: '',
          queue: 'GERENCIAL_MAYRA',
          augmentedText: `[Prospecto nuevo - Devolución de IVA (${tipo}). Quiere información/contratar: derivar a GERENCIAL_MAYRA con transfer_to_human] ${text}`,
        };
      }
      if (mode === 'cliente_hacer') {
        return {
          handled: false,
          replyText: '',
          queue: 'OPERATIVA_CHICAS',
          augmentedText: `[Cliente existente solicita HACER su Devolución de IVA. Derivar a OPERATIVA_CHICAS para que las asistentes lo procesen] ${text}`,
        };
      }
      return {
        handled: false,
        replyText: '',
        queue: 'OPERATIVA_CHICAS',
        augmentedText: `[Cliente existente pide ARCHIVO o CONSULTA sobre Devolución de IVA. Si pide un documento de bóveda verificar/enviar; si requiere atención pasar a OPERATIVA_CHICAS] ${text}`,
      };
    }

    if (flowData.pendingFacturacionMode) {
      const mode = String(flowData.pendingFacturacionMode);
      await saveFlowState({ pendingFacturacionMode: undefined });
      if (mode === 'prospecto') {
        return {
          handled: false,
          replyText: '',
          queue: 'GERENCIAL_MAYRA',
          augmentedText: `[Prospecto nuevo para Facturación Electrónica. Derivar a GERENCIAL_MAYRA con los datos proporcionados] ${text}`,
        };
      }
      if (mode === 'emitir') {
        return {
          handled: false,
          replyText: '',
          queue: 'OPERATIVA_CHICAS',
          augmentedText: `[Cliente existente solicita EMITIR FACTURA ELECTRÓNICA. Usar transfer_to_human con queue OPERATIVA_CHICAS y motivo explícito de facturación con estos datos] ${text}`,
        };
      }
      return {
        handled: false,
        replyText: '',
        queue: 'OPERATIVA_CHICAS',
        augmentedText: `[Cliente existente - Consulta sobre Facturación Electrónica. Derivar a OPERATIVA_CHICAS con transfer_to_human] ${text}`,
      };
    }

    if (flowData.pendingAsesoriaArea) {
      const area = String(flowData.pendingAsesoriaArea);
      await saveFlowState({ pendingAsesoriaArea: undefined });

      return {
        handled: false,
        replyText: '',
        queue: 'GERENCIAL_MAYRA',
        augmentedText: `[Solicitud de Asesoría Contable - Área: ${area}. Derivar a GERENCIAL_MAYRA cuando tenga los datos] ${text}`,
      };
    }

    return null;
  }
}
