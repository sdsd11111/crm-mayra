// backend/src/services/ZernioService.ts
import crypto from 'crypto';
import { phoneMatchKey } from '../utils/phoneUtils';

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

export interface ParsedZernioInbound {
  event: string;
  messageId: string;
  conversationId: string;
  accountId: string;
  direction: 'inbound' | 'outbound' | string;
  senderPhone: string;
  senderName?: string;
  text: string;
  buttonReplyId?: string;
  buttonReplyTitle?: string;
}

/**
 * Servicio estático para integrar Zernio API (WhatsApp Business Cloud API):
 * validación de webhooks HMAC, lista blanca de pruebas, envío de texto y botones nativos.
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
   * Control de lista blanca por teléfono para pruebas seguras.
   * Si ZERNIO_ALLOWED_PHONES está definido, solo permite esos números.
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
   * Extrae de forma uniforme los datos de un evento `message.received` de Zernio,
   * soportando texto plano y respuestas de botones interactivos nativos.
   */
  public static extractIncomingMessage(payload: any): ParsedZernioInbound {
    const event = String(payload?.event || '');
    const msg = payload?.message || {};
    const conv = payload?.conversation || {};
    const acc = payload?.account || {};

    const buttonReply =
      msg?.interactive?.button_reply ||
      msg?.interactive?.list_reply ||
      msg?.button ||
      null;

    const buttonReplyId = buttonReply?.id ? String(buttonReply.id) : undefined;
    const buttonReplyTitle =
      buttonReply?.title || buttonReply?.text
        ? String(buttonReply.title || buttonReply.text)
        : undefined;

    const rawText =
      msg?.text ??
      msg?.body ??
      buttonReplyTitle ??
      buttonReplyId ??
      '';

    const rawSenderId = String(
      msg?.sender?.id ||
        msg?.from ||
        conv?.participant?.id ||
        ''
    );

    return {
      event,
      messageId: String(msg?.id || payload?.id || ''),
      conversationId: String(msg?.conversationId || conv?.id || ''),
      accountId: String(acc?.id || this.getDefaultAccountId()),
      direction: String(msg?.direction || 'inbound'),
      senderPhone: rawSenderId.replace(/\D/g, ''),
      senderName: msg?.sender?.name ? String(msg.sender.name) : undefined,
      text: String(rawText).trim(),
      buttonReplyId,
      buttonReplyTitle,
    };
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
      type: 'reply',
      reply: {
        id: btn.id.slice(0, 256),
        title: btn.title.slice(0, 20),
      },
    }));

    const interactive: Record<string, any> = {
      type: 'button',
      body: { text: params.bodyText },
      action: { buttons: sanitizedButtons },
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
   */
  public static async sendMediaMessage(params: {
    conversationId: string;
    accountId?: string;
    mediaUrl: string;
    caption?: string;
    attachmentType?: 'document' | 'image' | 'video' | 'audio';
  }): Promise<any> {
    const accountId = params.accountId || this.getDefaultAccountId();
    return this.postInboxMessage(params.conversationId, {
      accountId,
      message: params.caption || '',
      attachmentUrl: params.mediaUrl,
      attachmentType: params.attachmentType || 'document',
    });
  }
}
