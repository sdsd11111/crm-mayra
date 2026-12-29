// backend/src/services/ZernioService.ts
import crypto from 'crypto';
import axios from 'axios';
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
   * Envía un mensaje de texto simple a una conversación activa de Zernio Inbox.
   */
  public static async sendTextMessage(params: {
    conversationId: string;
    accountId?: string;
    text: string;
  }): Promise<any> {
    const apiKey = this.getApiKey();
    const accountId = params.accountId || this.getDefaultAccountId();
    if (!apiKey || !accountId || !params.conversationId) {
      throw new Error('Faltan credenciales o conversationId para enviar por Zernio.');
    }

    const url = `${this.BASE_URL}/v1/inbox/conversations/${encodeURIComponent(params.conversationId)}/messages`;
    const response = await axios.post(
      url,
      {
        accountId,
        message: params.text,
      },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        timeout: 15000,
      }
    );
    return response.data;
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
    const apiKey = this.getApiKey();
    const accountId = params.accountId || this.getDefaultAccountId();
    if (!apiKey || !accountId || !params.conversationId) {
      throw new Error('Faltan credenciales o conversationId para enviar botones por Zernio.');
    }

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

    const url = `${this.BASE_URL}/v1/inbox/conversations/${encodeURIComponent(params.conversationId)}/messages`;
    const response = await axios.post(
      url,
      {
        accountId,
        message: params.bodyText,
        interactive,
      },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        timeout: 15000,
      }
    );
    return response.data;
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
    const apiKey = this.getApiKey();
    const accountId = params.accountId || this.getDefaultAccountId();
    if (!apiKey || !accountId || !params.conversationId) {
      throw new Error('Faltan credenciales o conversationId para enviar lista por Zernio.');
    }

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

    const url = `${this.BASE_URL}/v1/inbox/conversations/${encodeURIComponent(params.conversationId)}/messages`;
    const response = await axios.post(
      url,
      {
        accountId,
        message: params.bodyText,
        interactive,
      },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        timeout: 15000,
      }
    );
    return response.data;
  }
}
