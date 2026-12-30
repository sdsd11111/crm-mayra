// backend/src/services/ZernioService.ts
import crypto from 'crypto';
import { digitsOnly, phoneMatchKey } from '../utils/phoneUtils';

export interface ZernioReplyButton {
  id: string;
  title: string; // Máximo 20 caracteres en WhatsApp Cloud API
}

export interface ZernioListRow {
  id: string;
  title: string; // Máximo 24 caracteres en WhatsApp Cloud API
  description?: string; // Máximo 72 caracteres
}

export interface ZernioListSection {
  title: string; // Máximo 24 caracteres
  rows: ZernioListRow[];
}

export interface ZernioAttachment {
  type: string; // image | video | file | audio | sticker | share
  url: string;
  mimeType?: string;
  fileName?: string;
  payload?: {
    voice?: boolean;
    id?: string;
    [key: string]: any;
  };
}

export interface ParsedZernioInbound {
  event: string;
  eventId: string;
  messageId: string;
  platformMessageId: string;
  platform: string;
  conversationId: string;
  accountId: string;
  direction: 'incoming' | 'outgoing' | string;
  senderPhone: string;
  senderName?: string;
  text: string;
  attachments: ZernioAttachment[];
  buttonReplyId?: string;
  buttonReplyTitle?: string;
  timestamp?: string;
}

/**
 * Servicio estático para integrar Zernio API (WhatsApp Business Cloud API / Inbox):
 * validación de webhooks HMAC, lista blanca opcional de pruebas, envío de texto,
 * botones/listas nativas, archivos multimedia y descarga autenticada de adjuntos.
 */
export class ZernioService {
  private static readonly BASE_URL = 'https://api.zernio.com';

  private static getApiKey(): string {
    return (process.env.ZERNIO_API_KEY || '').trim();
  }

  private static getDefaultAccountId(): string {
    return (process.env.ZERNIO_ACCOUNT_ID || '').trim();
  }

  /**
   * Verifica la firma HMAC-SHA256 enviada en el header `X-Zernio-Signature`.
   */
  public static verifyWebhookSignature(
    rawBody: string | Buffer,
    signatureHeader?: string
  ): boolean {
    const secret = (process.env.ZERNIO_WEBHOOK_SECRET || '').trim();
    if (!secret) {
      return process.env.NODE_ENV !== 'production';
    }
    if (!signatureHeader) return false;

    const cleanSig = signatureHeader.replace(/^sha256=/i, '').trim();
    const hmacHex = crypto
      .createHmac('sha256', secret)
      .update(rawBody)
      .digest('hex');
    const hmacBase64 = crypto
      .createHmac('sha256', secret)
      .update(rawBody)
      .digest('base64');

    const sigBuf = Buffer.from(cleanSig);
    for (const candidate of [hmacHex, hmacBase64]) {
      const candBuf = Buffer.from(candidate);
      if (sigBuf.length === candBuf.length && crypto.timingSafeEqual(sigBuf, candBuf)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Control de lista blanca opcional por teléfono para pruebas seguras.
   * Si ZERNIO_ALLOWED_PHONES está vacío o no definido, se permite cualquier número
   * (mismo comportamiento abierto que Evolution API).
   */
  public static isPhoneAllowed(phone: string): boolean {
    const rawAllowlist = (process.env.ZERNIO_ALLOWED_PHONES || '').trim();
    if (!rawAllowlist) return true;

    const allowedKeys = rawAllowlist
      .split(',')
      .map((p) => phoneMatchKey(p.trim()))
      .filter(Boolean);

    if (allowedKeys.length === 0) return true;
    const incomingKey = phoneMatchKey(phone);
    return Boolean(incomingKey && allowedKeys.includes(incomingKey));
  }

  /**
   * Extrae de forma uniforme los datos de `message.received` / `message.sent`
   * de Zernio, incluyendo texto, adjuntos y respuestas de botones/listas nativas.
   */
  public static extractIncomingMessage(payload: any): ParsedZernioInbound {
    const event = String(payload?.event || '');
    const msg = payload?.message || {};
    const conv = payload?.conversation || {};
    const acc = payload?.account || {};
    const meta = payload?.metadata && typeof payload.metadata === 'object' ? payload.metadata : {};

    const direction = String(msg?.direction || 'incoming');

    // Button/list reply metadata: Zernio expone los campos en payload.metadata.
    const buttonReply =
      msg?.interactive?.button_reply ||
      msg?.interactive?.list_reply ||
      msg?.button ||
      msg?.postback ||
      null;

    const buttonReplyId =
      meta?.interactiveId ||
      meta?.buttonPayload ||
      meta?.quickReplyPayload ||
      meta?.postbackPayload ||
      buttonReply?.id ||
      buttonReply?.payload ||
      undefined;
    const buttonReplyTitle =
      meta?.postbackTitle ||
      buttonReply?.title ||
      buttonReply?.text ||
      (buttonReplyId && msg?.text ? String(msg.text) : undefined);

    const attachments: ZernioAttachment[] = Array.isArray(msg?.attachments)
      ? msg.attachments
          .filter((a: any) => a && typeof a === 'object')
          .map((a: any) => ({
            type: String(a.type || 'file').toLowerCase(),
            url: String(a.url || ''),
            mimeType: a.mimeType ? String(a.mimeType) : undefined,
            fileName: a.fileName ? String(a.fileName) : undefined,
            payload: a.payload && typeof a.payload === 'object' ? a.payload : undefined,
          }))
          .filter((a: ZernioAttachment) => Boolean(a.url))
      : [];

    // Sender precedence:
    //  - Entrante: sender.phoneNumber (E.164), luego sender.id (teléfono), luego participante.
    //  - Saliente: el remitente es el negocio; el contacto es conversation.participantId.
    const senderPhoneNumber = String(msg?.sender?.phoneNumber || '').trim();
    const senderId = String(msg?.sender?.id || '').trim();
    const senderIdDigits = digitsOnly(senderId);
    const participantId = String(conv?.participantId || '').trim();
    const participantDigits = digitsOnly(participantId);

    const rawSenderId =
      direction === 'outgoing'
        ? participantDigits || digitsOnly(senderPhoneNumber) || senderIdDigits
        : digitsOnly(senderPhoneNumber) || (senderIdDigits.length >= 9 ? senderIdDigits : '') || participantDigits;

    const eventId = String(payload?.id || '');
    const platformMessageId = String(msg?.platformMessageId || '');
    const internalId = String(msg?.id || '');

    // El id de plataforma (wamid) coincide con el messageId que devuelve el endpoint de envío.
    const messageId = platformMessageId || internalId || eventId;

    const messageText = String(
      msg?.text ??
        msg?.body ??
        msg?.caption ??
        ''
    ).trim();

    const rawText = messageText || buttonReplyTitle || buttonReplyId || '';

    return {
      event,
      eventId,
      messageId,
      platformMessageId,
      platform: String(msg?.platform || ''),
      conversationId: String(msg?.conversationId || conv?.id || ''),
      accountId: String(acc?.accountId || acc?.id || this.getDefaultAccountId()),
      direction,
      senderPhone: rawSenderId,
      senderName: msg?.sender?.name
        ? String(msg.sender.name)
        : conv?.participantName
          ? String(conv.participantName)
          : undefined,
      text: String(rawText).trim(),
      attachments,
      buttonReplyId: buttonReplyId !== undefined ? String(buttonReplyId) : undefined,
      buttonReplyTitle: buttonReplyTitle !== undefined ? String(buttonReplyTitle) : undefined,
      timestamp: msg?.sentAt ? String(msg.sentAt) : undefined,
    };
  }

  /**
   * Extrae el ID de mensaje de la respuesta de envío de Zernio.
   * Respuesta real: { success: true, data: { messageId, conversationId, ... } }
   */
  public static extractSentMessageId(response: any): string | undefined {
    const id =
      response?.data?.messageId ||
      response?.messageId ||
      response?.id ||
      response?.message?.id ||
      response?.data?.id;
    return id ? String(id) : undefined;
  }

  /**
   * Envía un payload a la conversación de Zernio Inbox usando fetch nativo (Node 20+).
   */
  private static async postInboxMessage(
    conversationId: string,
    payload: Record<string, any>
  ): Promise<any> {
    const apiKey = this.getApiKey();
    if (!apiKey || !payload.accountId || !conversationId) {
      throw new Error('Faltan credenciales o conversationId para enviar por Zernio.');
    }

    const url = `${this.BASE_URL}/v1/inbox/conversations/${encodeURIComponent(conversationId)}/messages`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Zernio API HTTP ${response.status}: ${errText}`);
    }
    return response.json();
  }

  /**
   * Envía un mensaje de texto simple a una conversación activa de Zernio Inbox.
   */
  public static async sendTextMessage(params: {
    conversationId: string;
    accountId?: string;
    text: string;
  }): Promise<any> {
    const accountId = params.accountId || this.getDefaultAccountId();
    return this.postInboxMessage(params.conversationId, {
      accountId,
      message: params.text,
    });
  }

  /**
   * Envía un mensaje interactivo con botones de respuesta nativos de WhatsApp (máx. 3 botones).
   */
  public static async sendInteractiveButtons(params: {
    conversationId: string;
    accountId?: string;
    bodyText: string;
    buttons: ZernioReplyButton[];
    headerText?: string;
    footerText?: string;
  }): Promise<any> {
    const accountId = params.accountId || this.getDefaultAccountId();
    const sanitizedButtons = params.buttons.slice(0, 3).map((btn) => ({
      type: 'postback',
      title: btn.title.slice(0, 20),
      payload: btn.id.slice(0, 256),
    }));

    const textParts = [
      params.headerText ? `*${params.headerText}*` : '',
      params.bodyText,
      params.footerText ? `_${params.footerText}_` : '',
    ].filter(Boolean);

    return this.postInboxMessage(params.conversationId, {
      accountId,
      message: textParts.join('\n\n'),
      buttons: sanitizedButtons,
    });
  }

  /**
   * Envía un menú interactivo tipo Lista de WhatsApp (hasta 10 opciones en total).
   */
  public static async sendInteractiveList(params: {
    conversationId: string;
    accountId?: string;
    bodyText: string;
    buttonLabel: string; // Máximo 20 caracteres
    sections: ZernioListSection[];
    headerText?: string;
    footerText?: string;
  }): Promise<any> {
    const accountId = params.accountId || this.getDefaultAccountId();
    const sanitizedSections = params.sections.map((sec) => ({
      title: sec.title.slice(0, 24),
      rows: sec.rows.slice(0, 10).map((row) => ({
        id: row.id.slice(0, 200),
        title: row.title.slice(0, 24),
        ...(row.description ? { description: row.description.slice(0, 72) } : {}),
      })),
    }));

    const interactive: Record<string, any> = {
      type: 'list',
      body: { text: params.bodyText },
      action: {
        button: params.buttonLabel.slice(0, 20),
        sections: sanitizedSections,
      },
    };

    if (params.headerText) {
      interactive.header = { type: 'text', text: params.headerText.slice(0, 60) };
    }
    if (params.footerText) {
      interactive.footer = { text: params.footerText.slice(0, 60) };
    }

    return this.postInboxMessage(params.conversationId, {
      accountId,
      message: params.bodyText,
      interactive,
    });
  }

  /**
   * Envía un archivo multimedia o documento (PDF) a una conversación de Zernio Inbox.
   * Zernio usa attachmentType: image | video | audio | file | sticker (NO "document").
   */
  public static async sendMediaMessage(params: {
    conversationId: string;
    accountId?: string;
    mediaUrl: string;
    caption?: string;
    attachmentType?: 'document' | 'image' | 'video' | 'audio' | 'file';
    fileName?: string;
    isVoiceNote?: boolean;
  }): Promise<any> {
    const accountId = params.accountId || this.getDefaultAccountId();
    const rawType = params.attachmentType || 'file';
    const zernioType =
      rawType === 'document' ? 'file' : rawType;

    const payload: Record<string, any> = {
      accountId,
      message: params.caption || '',
      attachmentUrl: params.mediaUrl,
      attachmentType: zernioType,
    };

    if (zernioType === 'file' && params.fileName) {
      payload.attachmentName = params.fileName.slice(0, 200);
    }
    if (zernioType === 'audio' && params.isVoiceNote) {
      payload.voiceNote = true;
    }

    return this.postInboxMessage(params.conversationId, payload);
  }

  /**
   * Busca en la bandeja de Zernio una conversación de WhatsApp existente por teléfono.
   * Se usa para envíos proactivos del CRM (cobranza, estados de cuenta, documentos).
   */
  public static async findConversationByPhone(
    phone: string,
    accountId?: string
  ): Promise<{ conversationId: string; accountId: string } | null> {
    const apiKey = this.getApiKey();
    const acc = (accountId || this.getDefaultAccountId()).trim();
    if (!apiKey || !acc) return null;

    const digits = digitsOnly(phone);
    if (!digits) return null;
    const targetKey = digits.slice(-9);

    const url =
      `${this.BASE_URL}/v1/inbox/conversations?accountId=${encodeURIComponent(acc)}` +
      `&platform=whatsapp&limit=100&sortOrder=desc`;
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Zernio conversations HTTP ${response.status}: ${errText.slice(0, 200)}`);
    }

    const json = await response.json();
    const items: any[] = Array.isArray(json?.data) ? json.data : [];
    const match = items.find((c) => {
      const candidates = [c?.participantId, c?.participantUsername, c?.participantName];
      return candidates.some((v) => {
        const k = digitsOnly(v).slice(-9);
        return k.length === 9 && k === targetKey;
      });
    });

    if (!match?.id) return null;
    return {
      conversationId: String(match.id),
      accountId: String(match.accountId || acc),
    };
  }

  /**
   * Descarga un adjunto entrante de Zernio.
   * Los adjuntos de WhatsApp apuntan a /v1/whatsapp/media/{mediaId} y exigen
   * Authorization: Bearer <ZERNIO_API_KEY>. Los CDN externos se descargan sin token.
   */
  public static async downloadMedia(url: string): Promise<{
    buffer: Buffer;
    contentType: string;
    fileName?: string;
  }> {
    const fullUrl = /^https?:\/\//i.test(url)
      ? url
      : `${this.BASE_URL}${url.startsWith('/') ? '' : '/'}${url}`;

    const headers: Record<string, string> = {};
    const isZernioUrl = fullUrl.startsWith(this.BASE_URL) || fullUrl.includes('/v1/whatsapp/media/');
    if (isZernioUrl) {
      const apiKey = this.getApiKey();
      if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
      }
    }

    const response = await fetch(fullUrl, {
      headers,
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Zernio media HTTP ${response.status}: ${errText.slice(0, 200)}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const contentType = response.headers.get('content-type') || 'application/octet-stream';
    const disposition = response.headers.get('content-disposition') || '';
    const nameMatch = disposition.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i);
    const fileName = nameMatch ? decodeURIComponent(nameMatch[1].replace(/"/g, '').trim()) : undefined;

    return {
      buffer: Buffer.from(arrayBuffer),
      contentType,
      fileName,
    };
  }
}
