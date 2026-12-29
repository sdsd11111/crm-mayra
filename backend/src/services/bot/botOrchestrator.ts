// backend/src/services/bot/botOrchestrator.ts
import { ClientLookupSkill } from './skills/clientLookupSkill';
import { SlidingMemorySkill } from './skills/slidingMemorySkill';
import { ReasonerLlmSkill } from './skills/reasonerLlmSkill';
import { HumanBubbleSkill } from './skills/humanBubbleSkill';
import { CallCenterDispatcherSkill } from './skills/callCenterDispatcherSkill';
import { ClientPinSkill } from './skills/clientPinSkill';
import { BotToolsRegistry } from './tools/botToolsRegistry';
import { EvolutionApiService } from '../EvolutionApiService';
import { ZernioService, ZernioReplyButton, ZernioListSection } from '../ZernioService';
import { buildPinDeliveryMessage } from '../../utils/pinUtils';
import { formatWhatsAppReply } from '../../utils/whatsappFormatUtils';
import { prisma } from '../../lib/prisma';

export interface IncomingBotMessage {
  fromPhone: string;
  senderName?: string;
  messageText: string;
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
    const key = msg.fromPhone.replace(/\D/g, '').slice(-9) || msg.fromPhone;
    const existing = this.debounceMap.get(key);

    if (existing) {
      clearTimeout(existing.timer);
      if (msg.messageText?.trim()) existing.texts.push(msg.messageText.trim());
      if (msg.mediaInfo) existing.mediaInfo = msg.mediaInfo;
      if (msg.senderName) existing.senderName = msg.senderName;
      if (msg.channel) existing.channel = msg.channel;
      if (msg.zernioConversationId) existing.zernioConversationId = msg.zernioConversationId;
      if (msg.zernioAccountId) existing.zernioAccountId = msg.zernioAccountId;
    }

    const entry = existing || {
      texts: msg.messageText?.trim() ? [msg.messageText.trim()] : [],
      senderName: msg.senderName,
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
          clientOwnerId: client?.id || null,
          queueType: 'OPERATIVA_CHICAS',
          subject: `Chat - ${client?.fullName || msg.senderName || 'Cliente WhatsApp'}`,
          status: 'ABIERTO',
        },
      });
      currentTicketId = createdT.id;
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
          incomingText: consolidatedText,
          summary,
          recentMessages,
          clientProfile: client,
          phone: rawPhone,
          ticketId: currentTicketId,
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
    if (
      channelCtx?.channel === 'zernio' &&
      channelCtx.zernioConversationId
    ) {
      if (channelCtx.listMenu) {
        const sendRes = await ZernioService.sendInteractiveList({
          conversationId: channelCtx.zernioConversationId,
          accountId: channelCtx.zernioAccountId,
          bodyText: replyText,
          buttonLabel: channelCtx.listMenu.buttonLabel,
          sections: channelCtx.listMenu.sections,
          footerText: channelCtx.listMenu.footerText,
        });
        const sentMsgId = sendRes?.id || sendRes?.message?.id;
        if (sentMsgId) {
          await prisma.processedWebhookEvent.create({
            data: { messageId: `zernio_${sentMsgId}` },
          }).catch(() => {});
        }
        return;
      }

      if (channelCtx.buttons && channelCtx.buttons.length > 0) {
        const sendRes = await ZernioService.sendInteractiveButtons({
          conversationId: channelCtx.zernioConversationId,
          accountId: channelCtx.zernioAccountId,
          bodyText: replyText,
          buttons: channelCtx.buttons,
        });
        const sentMsgId = sendRes?.id || sendRes?.message?.id;
        if (sentMsgId) {
          await prisma.processedWebhookEvent.create({
            data: { messageId: `zernio_${sentMsgId}` },
          }).catch(() => {});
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
          conversationId: channelCtx.zernioConversationId,
          accountId: channelCtx.zernioAccountId,
          text: bubbles[i],
        });

        const sentMsgId = sendRes?.id || sendRes?.message?.id;
        if (sentMsgId) {
          await prisma.processedWebhookEvent.create({
            data: { messageId: `zernio_${sentMsgId}` },
          }).catch(() => {});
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
        }).catch(() => {});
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
  }): Promise<string | null> {
    const { phone, text, clientOwnerId, ticketId } = params;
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
        .sendClientDocument({ phone, clientOwnerId, ticketId }, { category: pendingDoc })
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
        .catch(() => {});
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
        .catch(() => {});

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
}
