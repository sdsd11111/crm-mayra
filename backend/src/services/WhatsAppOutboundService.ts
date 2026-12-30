// backend/src/services/WhatsAppOutboundService.ts
import { prisma } from '../lib/prisma';
import { ZernioService } from './ZernioService';
import { EvolutionApiService } from './EvolutionApiService';

export interface WhatsAppSendResult {
  success: boolean;
  channel?: 'zernio' | 'evolution';
  data?: any;
  messageId?: string;
  error?: string;
  fallbackFrom?: 'zernio';
}

interface ZernioTarget {
  conversationId: string;
  accountId?: string;
}

interface CacheEntry extends ZernioTarget {
  expiresAt: number;
}

/**
 * Capa única de salida de WhatsApp para todo el CRM.
 *
 * Orden de preferencia:
 *  1. Zernio (canal principal): usa el conversationId del ticket o lo busca por
 *     teléfono en la bandeja de Zernio.
 *  2. Evolution API (respaldo): si no hay conversación Zernio o Zernio falla.
 *
 * Devuelve siempre una forma compatible con EvolutionApiService:
 *   { success, data, messageId, error, channel }
 * y en `data.key.id` expone el id del mensaje en ambos canales para los
 * llamadores históricos que leen ese campo.
 */
export class WhatsAppOutboundService {
  private static conversationCache = new Map<string, CacheEntry>();
  private static readonly CACHE_TTL_MS = 5 * 60 * 1000;

  private static normalizePhone(phone: string): string {
    let digits = String(phone || '').replace(/\D/g, '');
    if (/^0\d{9}$/.test(digits)) {
      digits = `593${digits.slice(1)}`;
    }
    return digits;
  }

  private static phoneKey(phone: string): string {
    return this.normalizePhone(phone).slice(-9);
  }

  private static cacheKey(phone: string): string {
    return this.phoneKey(phone);
  }

  private static async resolveZernioTarget(params: {
    phone?: string;
    ticketId?: number | null;
  }): Promise<ZernioTarget | null> {
    let ticket: {
      channel?: string | null;
      whatsappPhone?: string | null;
      zernioConversationId?: string | null;
      zernioAccountId?: string | null;
    } | null = null;

    if (params.ticketId && Number.isFinite(Number(params.ticketId))) {
      ticket = await prisma.chatTicket.findUnique({
        where: { id: Number(params.ticketId) },
        select: {
          channel: true,
          whatsappPhone: true,
          zernioConversationId: true,
          zernioAccountId: true,
        },
      });
      if (ticket?.channel === 'zernio' && ticket.zernioConversationId) {
        return {
          conversationId: ticket.zernioConversationId,
          accountId: ticket.zernioAccountId || undefined,
        };
      }
    }

    const phone = params.phone || ticket?.whatsappPhone || '';
    if (!phone) return null;

    const key = this.phoneKey(phone);

    // 1. Ticket Zernio reciente con este teléfono
    const zernioTicket = await prisma.chatTicket.findFirst({
      where: {
        channel: 'zernio',
        zernioConversationId: { not: null },
        whatsappPhone: { endsWith: key },
      },
      orderBy: { updatedAt: 'desc' },
      select: { zernioConversationId: true, zernioAccountId: true },
    });
    if (zernioTicket?.zernioConversationId) {
      return {
        conversationId: zernioTicket.zernioConversationId,
        accountId: zernioTicket.zernioAccountId || undefined,
      };
    }

    // 2. Caché de búsqueda en la bandeja de Zernio
    const cached = this.conversationCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return { conversationId: cached.conversationId, accountId: cached.accountId };
    }

    // 3. Buscar conversación existente en Zernio por teléfono
    try {
      const found = await ZernioService.findConversationByPhone(phone);
      if (found) {
        this.conversationCache.set(key, {
          conversationId: found.conversationId,
          accountId: found.accountId,
          expiresAt: Date.now() + this.CACHE_TTL_MS,
        });
        return found;
      }
    } catch (err: any) {
      console.warn('[WhatsAppOutbound] No se pudo buscar conversación Zernio:', err?.message || err);
    }

    return null;
  }

  private static async registerZernioSent(messageId?: string): Promise<void> {
    if (!messageId) return;
    await prisma.processedWebhookEvent
      .create({ data: { messageId: `zernio_${messageId}` } })
      .catch(() => {});
  }

  private static normalizeZernioSuccess(raw: any): WhatsAppSendResult {
    const messageId = ZernioService.extractSentMessageId(raw);
    return {
      success: true,
      channel: 'zernio',
      messageId,
      data: {
        ...((raw && typeof raw === 'object') ? raw : {}),
        key: { id: messageId },
      },
    };
  }

  private static normalizeEvolutionResult(res: any): WhatsAppSendResult {
    const messageId = res?.data?.key?.id ? String(res.data.key.id) : undefined;
    return {
      success: Boolean(res?.success),
      channel: 'evolution',
      messageId,
      data: res?.data,
      error: res?.error,
    };
  }

  /**
   * Envía un texto por el canal principal disponible (Zernio → Evolution).
   */
  public static async sendText(params: {
    phone: string;
    text: string;
    ticketId?: number | null;
  }): Promise<WhatsAppSendResult> {
    const target = await this.resolveZernioTarget({ phone: params.phone, ticketId: params.ticketId });

    if (target) {
      try {
        const raw = await ZernioService.sendTextMessage({
          conversationId: target.conversationId,
          accountId: target.accountId,
          text: params.text,
        });
        const normalized = this.normalizeZernioSuccess(raw);
        await this.registerZernioSent(normalized.messageId);
        return normalized;
      } catch (err: any) {
        console.warn(
          `[WhatsAppOutbound] Zernio falló para ${params.phone}; usando Evolution como respaldo:`,
          err?.message || err
        );
      }
    }

    const evo = await EvolutionApiService.sendTextMessage({
      number: params.phone,
      text: params.text,
    });
    const normalized = this.normalizeEvolutionResult(evo);
    if (target) normalized.fallbackFrom = 'zernio';
    return normalized;
  }

  /**
   * Envía un archivo/documento por el canal principal disponible (Zernio → Evolution).
   */
  public static async sendMedia(params: {
    phone: string;
    mediaUrl?: string;
    base64?: string;
    caption?: string;
    fileName?: string;
    mediaType?: 'image' | 'document' | 'video' | 'audio' | 'file';
    isVoiceNote?: boolean;
    ticketId?: number | null;
  }): Promise<WhatsAppSendResult> {
    const target = await this.resolveZernioTarget({ phone: params.phone, ticketId: params.ticketId });

    if (target && params.mediaUrl) {
      try {
        const rawType = params.mediaType || 'file';
        const zernioType = rawType === 'document' ? 'file' : rawType;
        const raw = await ZernioService.sendMediaMessage({
          conversationId: target.conversationId,
          accountId: target.accountId,
          mediaUrl: params.mediaUrl,
          caption: params.caption || '',
          attachmentType: zernioType,
          fileName: params.fileName,
          isVoiceNote: params.isVoiceNote,
        });
        const normalized = this.normalizeZernioSuccess(raw);
        await this.registerZernioSent(normalized.messageId);
        return normalized;
      } catch (err: any) {
        console.warn(
          `[WhatsAppOutbound] Zernio falló enviando archivo a ${params.phone}; usando Evolution como respaldo:`,
          err?.message || err
        );
      }
    }

    const evoType =
      params.mediaType === 'image'
        ? 'image'
        : params.mediaType === 'video'
          ? 'video'
          : params.mediaType === 'audio'
            ? 'audio'
            : 'document';

    const evo =
      params.isVoiceNote && params.base64
        ? await EvolutionApiService.sendWhatsAppAudio({
            number: params.phone,
            base64: params.base64,
          })
        : await EvolutionApiService.sendMediaMessage({
            number: params.phone,
            mediaUrl: params.mediaUrl,
            base64: params.base64,
            caption: params.caption,
            fileName: params.fileName,
            mediaType: evoType,
          });
    const normalized = this.normalizeEvolutionResult(evo);
    if (target) normalized.fallbackFrom = 'zernio';
    return normalized;
  }

  /** Invalida la caché de conversaciones (útil tras crear/actualizar un ticket). */
  public static invalidatePhoneCache(phone?: string): void {
    if (!phone) {
      this.conversationCache.clear();
      return;
    }
    this.conversationCache.delete(this.cacheKey(phone));
  }
}
