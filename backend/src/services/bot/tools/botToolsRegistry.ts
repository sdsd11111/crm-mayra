// backend/src/services/bot/tools/botToolsRegistry.ts
import { DocCategory } from '@prisma/client';
import crypto from 'crypto';
import { prisma } from '../../../lib/prisma';
import { EvolutionApiService } from '../../EvolutionApiService';
import { WhatsAppOutboundService } from '../../WhatsAppOutboundService';
import { ZernioService } from '../../ZernioService';
import { PushNotificationService } from '../../PushNotificationService';
import { calculateClientBalance } from '../../../utils/balanceUtils';
import { normalizeDocumentArgs, normalizeDocCategory } from '../../../utils/docCategoryUtils';
import {
  normalizePeriodHint,
  resolvePeriodHint,
  getEcuadorYearMonth,
} from '../../../utils/documentIntentUtils';
import { generateSecurePin, isWeakPin, evaluateLinkPolicy, isRealPhone } from '../../../utils/pinUtils';
import { digitsOnly } from '../../../utils/phoneUtils';
import { resolveTransferQueue, isDevolucionIvaContext, buildProspectSubject } from '../routingRules';
import { ClientLookupSkill } from '../skills/clientLookupSkill';
import { io } from '../../../index';

export interface ToolExecutionContext {
  phone: string;
  clientOwnerId?: number;
  ticketId: number;
  forcedQueue?: 'OPERATIVA_CHICAS' | 'GERENCIAL_MAYRA';
  documentMissingNotified?: boolean;
  channel?: 'evolution' | 'zernio';
  zernioConversationId?: string;
  zernioAccountId?: string;
}

const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCK_MS = 15 * 60 * 1000;
const PIN_SESSION_MS = 15 * 60 * 1000;
const IDENTITY_TOKEN_MS = 10 * 60 * 1000;

export class BotToolsRegistry {
  // ────────────────────────────────────────────────────────────────────────
  // Helpers de seguridad y sesión
  // ────────────────────────────────────────────────────────────────────────

  /** Hash para comparar PINs en tiempo constante (evita timing attacks). */
  private static hashPin(pin: string): Buffer {
    return crypto.createHash('sha256').update(String(pin || ''), 'utf8').digest();
  }

  private static pinsMatch(input: string, expected?: string | null): boolean {
    if (!expected) return false;
    const a = this.hashPin(input);
    const b = this.hashPin(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  private static getFlowData(session: any): Record<string, any> {
    const raw = session?.flowData;
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...(raw as any) } : {};
  }

  private static async saveFlowData(phone: string, flowData: Record<string, any>): Promise<void> {
    await prisma.botSession.upsert({
      where: { whatsappPhone: phone },
      update: { flowData: flowData as any, lastInteractionAt: new Date() },
      create: { whatsappPhone: phone, flowData: flowData as any, lastInteractionAt: new Date() },
    });
  }

  private static pinLockMessage(flowData: Record<string, any>): string | null {
    const until = flowData?.pinLockedUntil ? new Date(flowData.pinLockedUntil) : null;
    if (until && !isNaN(until.getTime()) && until.getTime() > Date.now()) {
      const mins = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60000));
      return `🔒 Por seguridad, el ingreso de PIN está bloqueado temporalmente. Intente nuevamente en ${mins} minuto(s) o comuníquese con la Ing. Mayra.`;
    }
    return null;
  }

  private static async registerFailedPin(
    phone: string,
    flowData: Record<string, any>
  ): Promise<{ message: string; locked: boolean }> {
    const attempts = Number(flowData.pinAttempts || 0) + 1;
    const next: Record<string, any> = { ...flowData, pinAttempts: attempts };
    let message = 'PIN de seguridad incorrecto.';
    let locked = false;

    if (attempts >= MAX_PIN_ATTEMPTS) {
      next.pinAttempts = 0;
      next.pinLockedUntil = new Date(Date.now() + PIN_LOCK_MS).toISOString();
      message =
        '🔒 Demasiados intentos incorrectos. Por seguridad, el acceso quedó bloqueado por 15 minutos.';
      locked = true;
    } else {
      message += ` Le quedan ${MAX_PIN_ATTEMPTS - attempts} intento(s).`;
    }

    await this.saveFlowData(phone, next);
    return { message, locked };
  }

  private static maskRuc(ruc?: string | null): string {
    const digits = String(ruc || '').replace(/\D/g, '');
    if (!digits) return 'S/R';
    if (digits.length <= 6) return digits;
    return `${digits.slice(0, 4)}****${digits.slice(-3)}`;
  }

  private static maskPersonName(name?: string | null): string {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'Cliente';
    return parts
      .map((p, idx) => (idx === 0 ? p : `${p.charAt(0)}.`))
      .join(' ');
  }

  private static resolveFileExtension(fileType?: string | null, url?: string | null): string {
    const mimeMap: Record<string, string> = {
      'application/pdf': 'pdf',
      'application/msword': 'doc',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
      'application/vnd.ms-excel': 'xls',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'application/zip': 'zip',
    };

    if (fileType && mimeMap[fileType]) return mimeMap[fileType];

    if (fileType && fileType.includes('/')) {
      const fromMime = fileType.split('/').pop()?.split(';')[0]?.trim();
      if (fromMime && fromMime.length <= 8) return fromMime.replace(/^\./, '');
    }
    if (fileType && /^[a-zA-Z0-9]{2,6}$/.test(fileType)) {
      return fileType.toLowerCase();
    }
    const match = String(url || '').match(/\.([a-zA-Z0-9]{2,6})(?:\?|#|$)/);
    return match ? match[1].toLowerCase() : 'pdf';
  }

  // ────────────────────────────────────────────────────────────────────────
  // 1. verify_security_pin: validación con bloqueo por intentos
  // ────────────────────────────────────────────────────────────────────────
  public static async verifySecurityPin(
    ctx: ToolExecutionContext,
    args: { pin: string }
  ): Promise<{ success: boolean; message: string }> {
    if (!ctx.clientOwnerId) {
      return { success: false, message: 'El número no corresponde a un cliente con PIN configurado.' };
    }

    const session = await prisma.botSession.findUnique({
      where: { whatsappPhone: ctx.phone },
    });
    const flowData = this.getFlowData(session);

    const lockMessage = this.pinLockMessage(flowData);
    if (lockMessage) {
      return { success: false, message: lockMessage };
    }

    const client = await prisma.clientOwner.findUnique({
      where: { id: ctx.clientOwnerId },
      select: { securityPin: true, whatsappPhone: true },
    });

    if (isWeakPin(client?.securityPin, client?.whatsappPhone)) {
      return {
        success: false,
        message:
          'Su PIN de seguridad se está configurando. En un momento se lo envío por este chat; cuando lo tenga, ingréselo para continuar.',
      };
    }

    const cleanInput = String(args.pin || '').replace(/\D/g, '');
    if (!cleanInput || !this.pinsMatch(cleanInput, client?.securityPin)) {
      const failure = await this.registerFailedPin(ctx.phone, flowData);
      return { success: false, message: failure.message };
    }

    const validUntil = new Date(Date.now() + PIN_SESSION_MS);

    await prisma.botSession.upsert({
      where: { whatsappPhone: ctx.phone },
      update: {
        pinVerifiedUntil: validUntil,
        lastInteractionAt: new Date(),
        flowData: { ...flowData, pinAttempts: 0, pinLockedUntil: null } as any,
      },
      create: {
        whatsappPhone: ctx.phone,
        pinVerifiedUntil: validUntil,
        flowData: { pinAttempts: 0, pinLockedUntil: null } as any,
      },
    });

    return {
      success: true,
      message: 'PIN verificado con éxito. Acceso seguro autorizado por los próximos 15 minutos.',
    };
  }

  // ────────────────────────────────────────────────────────────────────────
  // 1.b get_client_credentials: entrega usuario (RUC) + contraseña/claves
  //     SOLO con PIN verificado y sesión vigente (15 min).
  // ────────────────────────────────────────────────────────────────────────
  public static async getClientCredentials(
    ctx: ToolExecutionContext,
    args: { services?: Array<'SRI' | 'FIRMA' | 'IESS' | 'SUT'> }
  ): Promise<{
    success: boolean;
    message: string;
    credentials?: Array<{
      razonSocial: string;
      ruc: string | null;
      sri: string | null;
      firma: string | null;
      iess: string | null;
      sut: string | null;
    }>;
  }> {
    if (!ctx.clientOwnerId) {
      return {
        success: false,
        message: 'El número no está vinculado a una ficha de cliente; no es posible entregar claves.',
      };
    }

    const session = await prisma.botSession.findUnique({
      where: { whatsappPhone: ctx.phone },
      select: { pinVerifiedUntil: true },
    });

    if (!session?.pinVerifiedUntil || session.pinVerifiedUntil.getTime() < Date.now()) {
      return {
        success: false,
        message:
          'PIN_REQUIRED: Para entregar claves o contraseñas, primero debe validar su PIN de seguridad de 4 dígitos.',
      };
    }

    const client = await prisma.clientOwner.findUnique({
      where: { id: ctx.clientOwnerId },
      select: {
        fullName: true,
        taxpayers: {
          select: {
            razonSocial: true,
            ruc: true,
            claveSri: true,
            claveFirma: true,
            claveIess: true,
            claveSut: true,
          },
          orderBy: { id: 'asc' },
        },
      },
    });

    if (!client) {
      return { success: false, message: 'No se encontró la ficha del cliente.' };
    }

    const requested = Array.isArray(args.services) && args.services.length
      ? new Set(args.services.map((s) => String(s).toUpperCase()))
      : new Set<string>(['SRI']);

    const credentials = (client.taxpayers || []).map((t) => ({
      razonSocial: t.razonSocial,
      ruc: t.ruc || null,
      sri: t.claveSri || null,
      firma: t.claveFirma || null,
      iess: t.claveIess || null,
      sut: t.claveSut || null,
    }));

    const blocks: string[] = [];
    for (const c of credentials) {
      const lines: string[] = [];
      const title = c.ruc ? `*${c.razonSocial}* (RUC ${c.ruc})` : `*${c.razonSocial}*`;

      if (requested.has('SRI')) {
        if (c.ruc && c.sri) {
          lines.push(`🌐 *SRI*\n👤 Usuario/RUC: ${c.ruc}\n🔑 Contraseña: ${c.sri}`);
        } else if (c.sri) {
          lines.push(`🌐 *SRI*\n🔑 Contraseña: ${c.sri}`);
        }
      }
      if (requested.has('FIRMA') && c.firma) {
        lines.push(`✍️ *Firma Electrónica*\n🔑 Contraseña: ${c.firma}`);
      }
      if (requested.has('IESS') && c.iess) {
        lines.push(`🏥 *IESS*\n🔑 Contraseña: ${c.iess}`);
      }
      if (requested.has('SUT') && c.sut) {
        lines.push(`📋 *SUT / Ministerio de Trabajo*\n🔑 Contraseña: ${c.sut}`);
      }

      if (lines.length) blocks.push(`${title}\n\n${lines.join('\n\n')}`);
    }

    if (!blocks.length) {
      return {
        success: false,
        message:
          'No constan claves registradas para este servicio. La Ing. Mayra Castillo puede ayudarle a gestionarlas.',
      };
    }

    return {
      success: true,
      credentials,
      message:
        `✅ *Identidad verificada correctamente.*\n\n` +
        `Estos son sus accesos:\n\n${blocks.join('\n\n──────────\n\n')}\n\n` +
        `_Mantenga estas claves en estricta confidencialidad._`,
    };
  }

  // ────────────────────────────────────────────────────────────────────────
  // 2. lookup_client_identity: reconoce clientes que escriben desde otro número
  // ────────────────────────────────────────────────────────────────────────
  public static async lookupClientIdentity(
    ctx: ToolExecutionContext,
    args: { query: string }
  ): Promise<{
    found: boolean;
    alreadyIdentified?: boolean;
    candidates?: Array<{
      token: string;
      displayName: string;
      clientName: string;
      ruc: string;
      isCompany: boolean;
    }>;
    message: string;
  }> {
    if (ctx.clientOwnerId) {
      return {
        found: true,
        alreadyIdentified: true,
        message: 'El número ya está vinculado a una ficha de cliente. Atienda directamente.',
      };
    }

    const query = String(args.query || '').trim();
    if (query.length < 4) {
      return { found: false, message: 'Indique un RUC, cédula o nombre más completo para buscar.' };
    }

    const candidates = await ClientLookupSkill.findIdentityCandidates(query);
    if (candidates.length === 0) {
      return {
        found: false,
        message:
          'No se encontró ninguna coincidencia en el directorio. Confirme el RUC/cédula o el nombre completo, o derive a GERENCIAL_MAYRA si es cliente nuevo.',
      };
    }

    const session = await prisma.botSession.findUnique({
      where: { whatsappPhone: ctx.phone },
    });
    const flowData = this.getFlowData(session);

    const tokens = candidates.map((c) => ({
      token: crypto.randomUUID(),
      ...c,
    }));

    await this.saveFlowData(ctx.phone, {
      ...flowData,
      identityCandidates: tokens,
      identityCandidatesExpiresAt: new Date(Date.now() + IDENTITY_TOKEN_MS).toISOString(),
    });

    return {
      found: true,
      candidates: tokens.map((c) => ({
        token: c.token,
        displayName: c.razonSocial || c.clientName,
        clientName: this.maskPersonName(c.clientName),
        ruc: this.maskRuc(c.ruc),
        isCompany: Boolean(c.razonSocial),
      })),
      message:
        'Se encontraron posibles coincidencias. Pida al cliente que confirme su empresa/nombre. Cuando confirme, llame a link_client_with_pin con el token SIN pedir el PIN: si la ficha ya tiene PIN el sistema se lo pedirá, y si no, el PIN se genera y se envía automáticamente al cliente.',
    };
  }

  // ────────────────────────────────────────────────────────────────────────
  // 3. link_client_with_pin: vincula el chat a una ficha existente con PIN
  // ────────────────────────────────────────────────────────────────────────
  /**
   * Vincula el chat a una ficha existente.
   *
   * Si la ficha todavía no tiene un PIN fuerte (0000, vacío o los últimos 4
   * dígitos del teléfono), el sistema genera un PIN nuevo y lo devuelve en
   * `autoPin` para que se le entregue al cliente. En ese caso NO se pide PIN.
   *
   * Si la ficha ya tiene un PIN fuerte, devuelve `pinRequired` y el LLM debe
   * solicitarlo antes de reintentar.
   */
  public static async linkClientWithPin(
    ctx: ToolExecutionContext,
    args: { token: string; pin?: string }
  ): Promise<{
    success: boolean;
    clientName?: string;
    clientOwnerId?: number;
    autoPin?: string;
    pinRequired?: boolean;
    requiresMayraApproval?: boolean;
    message: string;
  }> {
    if (ctx.clientOwnerId) {
      return {
        success: true,
        message: 'La conversación ya está vinculada a una ficha de cliente.',
      };
    }

    const session = await prisma.botSession.findUnique({
      where: { whatsappPhone: ctx.phone },
    });
    const flowData = this.getFlowData(session);

    if (flowData.linkedClientOwnerId) {
      return {
        success: true,
        message: 'La conversación ya está vinculada a una ficha de cliente.',
      };
    }

    const lockMessage = this.pinLockMessage(flowData);
    if (lockMessage) {
      return { success: false, message: lockMessage };
    }

    const expiresAt = flowData.identityCandidatesExpiresAt
      ? new Date(flowData.identityCandidatesExpiresAt)
      : null;
    const candidates: any[] = Array.isArray(flowData.identityCandidates)
      ? flowData.identityCandidates
      : [];

    if (!candidates.length || !expiresAt || expiresAt.getTime() < Date.now()) {
      return {
        success: false,
        message:
          'La búsqueda de identidad expiró. Vuelva a solicitar el RUC/nombre y use lookup_client_identity nuevamente.',
      };
    }

    let candidate = candidates.find((c) => c.token === String(args.token || ''));
    if (!candidate && candidates.length === 1) {
      // Si solo hay una coincidencia pendiente, no dependemos de que el modelo
      // reproduzca el token exacto entre turnos.
      candidate = candidates[0];
    }
    if (!candidate) {
      return {
        success: false,
        message: 'El token de identidad no es válido. Vuelva a buscar el cliente por RUC/nombre.',
      };
    }

    const client = await prisma.clientOwner.findUnique({
      where: { id: Number(candidate.clientOwnerId) },
      select: { id: true, fullName: true, securityPin: true, whatsappPhone: true, pinDeliveredAt: true },
    });

    if (!client) {
      return { success: false, message: 'No se encontró la ficha del cliente.' };
    }

    // Política de vinculación:
    //  - Si la ficha ya tiene OTRO número real registrado y el PIN nunca se
    //    entregó, NO se vincula ni se envía PIN: Mayra debe validar identidad.
    //  - Si la ficha no tiene número real (PENDING_), se guarda el número del
    //    chat en la ficha y se entrega el PIN.
    const policy = evaluateLinkPolicy({
      fichaPhone: client.whatsappPhone,
      securityPin: client.securityPin,
      pinDeliveredAt: client.pinDeliveredAt,
      chatPhone: ctx.phone,
    });

    if (policy === 'mayra_approval') {
      await this.saveFlowData(ctx.phone, {
        ...flowData,
        identityCandidates: [],
        identityCandidatesExpiresAt: null,
        linkApprovalRequestedAt: new Date().toISOString(),
      });
      return {
        success: false,
        requiresMayraApproval: true,
        clientName: client.fullName,
        message:
          `MAYRA_APPROVAL_REQUIRED: La ficha de ${client.fullName} ya tiene un número de WhatsApp registrado. ` +
          'No vincule ni envíe PIN: el sistema ya transfirió el caso a la Ing. Mayra Castillo para que valide identidad.',
      };
    }

    if (!isRealPhone(client.whatsappPhone)) {
      // Colocar el número del chat en la ficha (si está libre).
      const phoneDigits = digitsOnly(ctx.phone);
      const taken = await prisma.clientOwner
        .findUnique({ where: { whatsappPhone: phoneDigits }, select: { id: true } })
        .catch(() => null);
      if (!taken) {
        await prisma.clientOwner
          .update({ where: { id: client.id }, data: { whatsappPhone: phoneDigits } })
          .catch(() => {});
      }
    }

    const cleanPin = String(args.pin || '').replace(/\D/g, '');
    let autoPin: string | undefined;

    if (isWeakPin(client.securityPin, client.whatsappPhone)) {
      // La ficha nunca tuvo un PIN utilizable: se genera uno nuevo y se entrega
      // al cliente en este mismo turno (BotOrchestrator lo envía determinísticamente).
      autoPin = generateSecurePin();
      await prisma.clientOwner.update({
        where: { id: client.id },
        data: { securityPin: autoPin, pinDeliveredAt: null },
      });
    } else if (!client.pinDeliveredAt) {
      // Tiene un PIN fuerte pero el cliente nunca lo recibió (p. ej. ficha
      // migrada con teléfono PENDING_): se entrega ahora, sin cambiarlo.
      autoPin = client.securityPin;
    } else if (!cleanPin) {
      // La ficha ya tiene PIN y ya fue entregado: no se cuenta el intento, solo se pide.
      return {
        success: false,
        pinRequired: true,
        message:
          'PIN_REQUIRED: La ficha ya tiene un PIN configurado. Solicite al cliente su PIN de 4 dígitos y vuelva a llamar a link_client_with_pin con el token y el PIN.',
      };
    } else if (!this.pinsMatch(cleanPin, client.securityPin)) {
      const failure = await this.registerFailedPin(ctx.phone, flowData);
      return { success: false, message: failure.message };
    }

    const validUntil = new Date(Date.now() + PIN_SESSION_MS);

    await prisma.botSession.upsert({
      where: { whatsappPhone: ctx.phone },
      update: {
        pinVerifiedUntil: validUntil,
        lastInteractionAt: new Date(),
        flowData: {
          ...flowData,
          linkedClientOwnerId: client.id,
          linkedAt: new Date().toISOString(),
          identityCandidates: [],
          identityCandidatesExpiresAt: null,
          pinAttempts: 0,
          pinLockedUntil: null,
        } as any,
      },
      create: {
        whatsappPhone: ctx.phone,
        pinVerifiedUntil: validUntil,
        flowData: {
          linkedClientOwnerId: client.id,
          linkedAt: new Date().toISOString(),
          pinAttempts: 0,
          pinLockedUntil: null,
        } as any,
      },
    });

    // Vincular también el ticket actual para que el CRM muestre la ficha correcta.
    await prisma.chatTicket
      .update({ where: { id: ctx.ticketId }, data: { clientOwnerId: client.id } })
      .catch(() => {});

    return {
      success: true,
      clientName: client.fullName,
      clientOwnerId: client.id,
      ...(autoPin ? { autoPin } : {}),
      message: autoPin
        ? `Conversación vinculada a la ficha de ${client.fullName}. Se generó un PIN nuevo: entréguelo al cliente tal como lo devuelve el sistema, sin modificarlo.`
        : `Identidad validada con PIN. La conversación quedó vinculada a la ficha de ${client.fullName}.`,
    };
  }

  // ────────────────────────────────────────────────────────────────────────
  // 4. send_client_document: búsqueda robusta y envío del archivo real
  // ────────────────────────────────────────────────────────────────────────
  public static async sendClientDocument(
    ctx: ToolExecutionContext,
    args: { ruc?: string; category: string; year?: number; month?: number; period?: string }
  ): Promise<{
    success: boolean;
    message: string;
    availablePeriods?: string[];
    missStreak?: number;
  }> {
    const normalizedArgs = normalizeDocumentArgs(args);
    const requested = normalizedArgs.requested;
    const category = normalizedArgs.category;

    // Las claves no son documentos: se entregan con get_client_credentials
    // únicamente después de validar el PIN de seguridad.
    if (/CLAVE|PASSWORD|CONTRASE/i.test(requested)) {
      return {
        success: false,
        message:
          'Esto no es un documento. Use la herramienta get_client_credentials después de validar el PIN para entregar el usuario (RUC) y la contraseña.',
      };
    }

    if (!category) {
      return {
        success: false,
        message:
          'No pude identificar con certeza qué documento necesita. Indique por favor si es declaración de IVA, Renta, Anexos/ATS, certificado RUC, planillas IESS, firma electrónica u otro.',
      };
    }

    // Sesión del chat: PIN verificado + estado de intentos fallidos de documentos.
    const session = await prisma.botSession.findUnique({
      where: { whatsappPhone: ctx.phone },
    });
    const flowData = this.getFlowData(session);

    // Escudo de seguridad en código TS para firmas y claves
    const isSensitive =
      category === DocCategory.FIRMA_ELECTRONICA_P12 ||
      /CLAVE|PASSWORD|CONTRASE/i.test(requested);

    if (isSensitive) {
      const now = new Date();
      if (!session?.pinVerifiedUntil || session.pinVerifiedUntil < now) {
        return {
          success: false,
          message:
            'PIN_REQUIRED: Para acceder a documentos o firmas con claves confidenciales, debe ingresar primero su PIN de seguridad de 4 dígitos.',
        };
      }
    }

    const whereDoc: any = {
      OR: [{ category }, { serviceTag: category }],
    };

    const yearArg = normalizedArgs.year;
    const monthArg = normalizedArgs.month;
    const rucArg = normalizedArgs.ruc;

    // Período: explícito (year/month), relativo ("la última", "la anterior",
    // "la del mes pasado", ...) o por defecto el más reciente disponible.
    const periodHint = normalizePeriodHint(normalizedArgs.period);
    const hasExplicitPeriod =
      (yearArg !== undefined && yearArg !== null) || (monthArg !== undefined && monthArg !== null);
    const resolvedPeriod = resolvePeriodHint(periodHint, getEcuadorYearMonth());

    if (hasExplicitPeriod) {
      if (yearArg) whereDoc.periodYear = Number(yearArg);
      if (monthArg) whereDoc.periodMonth = Number(monthArg);
    } else {
      if (resolvedPeriod.year) whereDoc.periodYear = resolvedPeriod.year;
      if (resolvedPeriod.month) whereDoc.periodMonth = resolvedPeriod.month;
    }
    const pickPrevious = !hasExplicitPeriod && resolvedPeriod.pick === 'previous';

    if (rucArg) {
      if (!ctx.clientOwnerId) {
        return { success: false, message: 'Operación no permitida para usuarios no registrados.' };
      }

      const rucDigits = String(rucArg).replace(/\D/g, '');
      const taxpayers = await prisma.taxpayer.findMany({
        where: { clientOwnerId: ctx.clientOwnerId },
        select: { id: true, ruc: true },
      });
      const tp = taxpayers.find(
        (t) => String(t.ruc || '').replace(/\D/g, '') === rucDigits
      );

      if (!tp) {
        return {
          success: false,
          message: 'No posee ninguna empresa asociada a su cuenta con el RUC indicado.',
        };
      }
      whereDoc.taxpayerId = tp.id;
    } else if (ctx.clientOwnerId) {
      const taxpayers = await prisma.taxpayer.findMany({
        where: { clientOwnerId: ctx.clientOwnerId },
        select: { id: true },
      });
      whereDoc.taxpayerId = { in: taxpayers.map((t) => t.id) };
    } else {
      return { success: false, message: 'Operación no autorizada.' };
    }

    let doc: any = null;
    if (pickPrevious) {
      const topTwo = await prisma.document.findMany({
        where: whereDoc,
        orderBy: [{ periodYear: 'desc' }, { periodMonth: 'desc' }, { createdAt: 'desc' }],
        take: 2,
      });
      doc = topTwo[1] || null;
    } else {
      doc = await prisma.document.findFirst({
        where: whereDoc,
        orderBy: [{ periodYear: 'desc' }, { periodMonth: 'desc' }, { createdAt: 'desc' }],
      });
    }

    if (!doc) {
      // Si no existe ese período, buscar los períodos disponibles de la misma
      // categoría para ofrecer una alternativa en vez de cerrar en "no existe".
      const availableWhere: any = {
        OR: [{ category }, { serviceTag: category }],
      };
      if (whereDoc.taxpayerId) availableWhere.taxpayerId = whereDoc.taxpayerId;

      const availableDocs = await prisma.document
        .findMany({
          where: availableWhere,
          orderBy: [{ periodYear: 'desc' }, { periodMonth: 'desc' }, { createdAt: 'desc' }],
          take: 30,
          select: { periodYear: true, periodMonth: true },
        })
        .catch(() => [] as any[]);

      const periods = (availableDocs as any[])
        .filter((d) => d.periodYear)
        .map((d) =>
          d.periodMonth
            ? `${d.periodYear}/${String(d.periodMonth).padStart(2, '0')}`
            : `${d.periodYear}`
        );
      const availablePeriods = Array.from(new Set(periods)).slice(0, 5);

      const availableNote = availablePeriods.length
        ? ` Períodos disponibles de esta categoría: ${availablePeriods.join(', ')}. ` +
          `Si el cliente pidió "la última" o la más reciente, ofrécele o envíale la más reciente disponible (${availablePeriods[0]}).`
        : '';

      ctx.documentMissingNotified = true;
      await prisma.chatTicket.update({
        where: { id: ctx.ticketId },
        data: { queueType: 'OPERATIVA_CHICAS', needsHumanAttention: true },
      });

      // Racha de intentos fallidos para la misma categoría (red de seguridad
      // contra bucles: tras 2 intentos se escala a un humano).
      const prevMiss: any = flowData.docMiss;
      const sameCategory =
        prevMiss && prevMiss.category === category && prevMiss.at
          ? Date.now() - new Date(prevMiss.at).getTime() < 30 * 60 * 1000
          : false;
      const missStreak = sameCategory ? Number(prevMiss.count || 0) + 1 : 1;
      await this.saveFlowData(ctx.phone, {
        ...flowData,
        docMiss: { category, count: missStreak, at: new Date().toISOString() },
      }).catch(() => {});

      return {
        success: false,
        availablePeriods,
        missStreak,
        message:
          `El documento solicitado (${category}) no existe para ese período en la bóveda digital.` +
          `${availableNote} Se ha notificado al equipo de asistentes para que lo elaboren o lo carguen. ` +
          `NO sigas intentando otros meses adivinando: ofrece al cliente los períodos disponibles.`,
      };
    }

    const ext = this.resolveFileExtension(doc.fileType, doc.bunnyUrl);
    const safeTitle = doc.title.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
    const captionText = `📄 Aquí tiene su documento oficial: *${doc.title}*`;

    let sendSuccess = false;
    let sentMsgId: string | undefined;

    if (ctx.channel === 'zernio' && ctx.zernioConversationId) {
      try {
        const zRes = await ZernioService.sendMediaMessage({
          conversationId: ctx.zernioConversationId,
          accountId: ctx.zernioAccountId,
          mediaUrl: doc.bunnyUrl,
          caption: captionText,
          attachmentType: 'file',
          fileName: `${safeTitle}.${ext}`,
        });
        sendSuccess = true;
        sentMsgId = ZernioService.extractSentMessageId(zRes);
      } catch (err) {
        console.error('[sendClientDocument Zernio] Error al enviar documento:', err);
      }
    } else {
      const sendRes = await EvolutionApiService.sendMediaMessage({
        number: ctx.phone,
        mediaUrl: doc.bunnyUrl,
        caption: captionText,
        mediaType: 'document',
        fileName: `${safeTitle}.${ext}`,
      });
      sendSuccess = sendRes.success;
      sentMsgId = (sendRes.data as any)?.key?.id;
    }

    if (!sendSuccess) {
      await prisma.chatTicket.update({
        where: { id: ctx.ticketId },
        data: { queueType: 'OPERATIVA_CHICAS', needsHumanAttention: true },
      });
      return {
        success: false,
        message:
          'No se pudo enviar el archivo por WhatsApp en este momento. Se notificó al equipo de asistentes para que lo reenvíe.',
      };
    }

    // Registrar el messageId del archivo enviado para que el eco fromMe
    // no se interprete como intervención humana ni pause el bot.
    if (sentMsgId) {
      const eventKey = ctx.channel === 'zernio' ? `zernio_${sentMsgId}` : sentMsgId;
      await prisma.processedWebhookEvent
        .create({ data: { messageId: eventKey } })
        .catch(() => {});
    }

    // Guardar el documento en el historial del ticket para que aparezca
    // también en el chat del CRM (no solo en WhatsApp).
    let savedDocMessage: any = null;
    try {
      savedDocMessage = await prisma.chatMessage.create({
        data: {
          ticketId: ctx.ticketId,
          sender: 'BOT',
          senderType: 'BOT',
          evolutionMessageId: sentMsgId || null,
          content: `📄 Aquí tiene su documento oficial: ${doc.title}`,
          mediaType: 'DOCUMENT',
          mediaUrl: doc.bunnyUrl,
          mimeType: doc.fileType,
          fileName: `${safeTitle}.${ext}`,
        },
      });
    } catch (err) {
      console.error('[sendClientDocument] No se pudo guardar el documento en el chat:', err);
    }

    if (savedDocMessage && io) {
      io.emit('whatsapp:new-message', {
        ticketId: ctx.ticketId,
        clientPhone: ctx.phone,
        message: savedDocMessage,
      });
    }

    // Si en este mismo turno se había marcado "documento faltante" y luego
    // se encontró/envió otro año, ya no hace falta la alerta de atención.
    if (ctx.documentMissingNotified) {
      await prisma.chatTicket
        .update({ where: { id: ctx.ticketId }, data: { needsHumanAttention: false } })
        .catch(() => {});
      ctx.documentMissingNotified = false;
    }

    await prisma.document
      .update({ where: { id: doc.id }, data: { sentByWhatsapp: true } })
      .catch(() => {});

    // Envío exitoso: se limpia la racha de documentos faltantes.
    if (flowData.docMiss) {
      await this.saveFlowData(ctx.phone, { ...flowData, docMiss: null }).catch(() => {});
    }

    return { success: true, message: `Documento "${doc.title}" enviado al cliente por WhatsApp.` };
  }

  // ────────────────────────────────────────────────────────────────────────
  // 4.b list_client_documents: lista los documentos disponibles del cliente
  //     (categoría y período) para que el bot ofrezca opciones concretas.
  // ────────────────────────────────────────────────────────────────────────
  public static async listClientDocuments(
    ctx: ToolExecutionContext,
    args: { category?: string; ruc?: string }
  ): Promise<{
    success: boolean;
    documents?: Array<{ category: string; year: number | null; month: number | null; title: string }>;
    totalCount?: number;
    years?: number[];
    message: string;
  }> {
    if (!ctx.clientOwnerId) {
      return {
        success: false,
        message: 'Esta consulta solo está disponible para clientes registrados.',
      };
    }

    let category: DocCategory | null = null;
    const requestedCat = String(args.category || '').trim();
    if (requestedCat) {
      category = normalizeDocCategory(requestedCat);
      if (!category) {
        return {
          success: false,
          message:
            'No reconocí esa categoría de documento. Use una categoría de la Bóveda (DECLARACION_IVA, DECLARACION_RENTA, ANEXO_ATS, PLANILLA_IESS_SUT, etc.).',
        };
      }
    }

    const whereDoc: any = {};
    if (category) {
      whereDoc.OR = [{ category }, { serviceTag: category }];
    }

    const rucArg = args.ruc;
    if (rucArg) {
      const rucDigits = String(rucArg).replace(/\D/g, '');
      const taxpayers = await prisma.taxpayer.findMany({
        where: { clientOwnerId: ctx.clientOwnerId },
        select: { id: true, ruc: true },
      });
      const tp = taxpayers.find((t) => String(t.ruc || '').replace(/\D/g, '') === rucDigits);
      if (!tp) {
        return {
          success: false,
          message: 'No posee ninguna empresa asociada a su cuenta con el RUC indicado.',
        };
      }
      whereDoc.taxpayerId = tp.id;
    } else {
      const taxpayers = await prisma.taxpayer.findMany({
        where: { clientOwnerId: ctx.clientOwnerId },
        select: { id: true },
      });
      whereDoc.taxpayerId = { in: taxpayers.map((t) => t.id) };
    }

    const [docs, totalCount] = await Promise.all([
      prisma.document.findMany({
        where: whereDoc,
        orderBy: [{ periodYear: 'desc' }, { periodMonth: 'desc' }, { createdAt: 'desc' }],
        take: 60,
        select: { category: true, periodYear: true, periodMonth: true, title: true },
      }),
      prisma.document.count({ where: whereDoc }),
    ]);

    if (!docs.length) {
      return {
        success: true,
        documents: [],
        totalCount: 0,
        years: [],
        message: category
          ? `No constan documentos de la categoría ${category} en la bóveda del cliente.`
          : 'No constan documentos cargados en la bóveda del cliente.',
      };
    }

    const allDocuments = docs.map((d: any) => ({
      category: d.category as string,
      year: d.periodYear ?? null,
      month: d.periodMonth ?? null,
      title: String(d.title || ''),
    }));

    const years = Array.from(
      new Set(allDocuments.map((d) => d.year).filter((y): y is number => typeof y === 'number'))
    )
      .sort((a, b) => b - a)
      .slice(0, 10);

    // No listar decenas: se muestran como máximo las 5 más recientes y se
    // indica cuántos quedan + los años disponibles para filtrar.
    const MAX_OPTIONS = 5;
    const shown = allDocuments.slice(0, MAX_OPTIONS);
    const remaining = Math.max(0, totalCount - shown.length);

    const docLines = shown.map((d) => {
      const period = d.month
        ? `${String(d.month).padStart(2, '0')}/${d.year}`
        : d.year
          ? `${d.year}`
          : 'sin período';
      return `• ${period} — ${d.category} — ${d.title}`;
    });

    const moreNote =
      remaining > 0
        ? `\n… y ${remaining} documento(s) más. NO listes todos: ofrece filtrar por año (${years.join(', ')}) o pregunta cuál necesita.`
        : '';

    return {
      success: true,
      documents: shown,
      totalCount,
      years,
      message:
        `Documentos disponibles (más recientes primero, ${totalCount} en total). ` +
        `Presenta como máximo 4-5 opciones con viñetas:\n${docLines.join('\n')}${moreNote}`,
    };
  }

  // ────────────────────────────────────────────────────────────────────────
  // 5. get_account_balance_and_banks
  // ────────────────────────────────────────────────────────────────────────
  public static async getAccountBalanceAndBanks(
    ctx: ToolExecutionContext
  ): Promise<{ saldoPendiente: number; banks: string; message: string }> {
    if (!ctx.clientOwnerId) {
      return {
        saldoPendiente: 0,
        banks: 'Pichincha, Banco de Loja, Cooperativa JEP',
        message: 'No posee una ficha de cliente activa. Para consultas de honorarios se le derivará con Mayra Castillo.',
      };
    }

    const entries = await prisma.ledgerEntry.findMany({
      where: { clientOwnerId: ctx.clientOwnerId },
    });

    const balance = calculateClientBalance(entries);

    const bankDetails = `
*Cuentas Autorizadas para Transferencias:*
• *Banco Pichincha* (Cta. Corriente / Ahorros)
• *Banco de Loja*
• *Cooperativa JEP*
• *Efectivo / Caja* en oficina
_Por favor enviar el comprobante con la referencia para conciliar en su estado de cuenta._
`.trim();

    return {
      saldoPendiente: balance,
      banks: bankDetails,
      message: `Saldo pendiente total: $${balance.toFixed(2)}.`,
    };
  }

  // ────────────────────────────────────────────────────────────────────────
  // 6. register_payment_promise
  // ────────────────────────────────────────────────────────────────────────
  public static async registerPaymentPromise(
    ctx: ToolExecutionContext,
    args: { promisedDate: string; amount?: number; notes?: string }
  ): Promise<{ success: boolean; message: string }> {
    if (!ctx.clientOwnerId) {
      return { success: false, message: 'Solo clientes registrados pueden asentar promesas de pago.' };
    }

    const pDate = new Date(args.promisedDate);
    await prisma.paymentPromise.create({
      data: {
        clientOwnerId: ctx.clientOwnerId,
        promisedDate: isNaN(pDate.getTime()) ? new Date(Date.now() + 3 * 24 * 3600 * 1000) : pDate,
        promisedAmount: args.amount ? args.amount : null,
        notes: args.notes || 'Registrado por el Bot de WhatsApp',
        status: 'PENDIENTE',
      },
    });

    return {
      success: true,
      message: `Promesa de pago agendada para el ${pDate.toLocaleDateString('es-EC')}.`,
    };
  }

  // ────────────────────────────────────────────────────────────────────────
  // 7. save_firma_electronica_step
  // ────────────────────────────────────────────────────────────────────────
  public static async saveFirmaElectronicaStep(
    ctx: ToolExecutionContext,
    args: { hasRuc?: boolean; years?: number; stepCompleted: string; notes?: string }
  ): Promise<{ success: boolean; message: string }> {
    const session = await prisma.botSession.upsert({
      where: { whatsappPhone: ctx.phone },
      update: { currentFlow: 'FIRMA_STEPS', lastInteractionAt: new Date() },
      create: { whatsappPhone: ctx.phone, currentFlow: 'FIRMA_STEPS' },
    });

    const currentData: any = session.flowData ? session.flowData : {};
    currentData[args.stepCompleted] = {
      completedAt: new Date().toISOString(),
      notes: args.notes || null,
      hasRuc: args.hasRuc,
      years: args.years,
    };

    await prisma.botSession.update({
      where: { id: session.id },
      data: { flowData: currentData },
    });

    if (args.stepCompleted === 'DATOS_COMPLETOS' || args.stepCompleted === 'PAGO_CONFIRMADO') {
      // Notificar y transferir a Mayra para validación de cobro y a las asistentes para la emisión
      await prisma.chatTicket.update({
        where: { id: ctx.ticketId },
        data: {
          queueType: 'GERENCIAL_MAYRA',
          botPaused: true,
        },
      });

      // Obtener nombre real del cliente/empresa para la tarea
      const owner = ctx.clientOwnerId
        ? await prisma.clientOwner.findUnique({
            where: { id: ctx.clientOwnerId },
            select: {
              fullName: true,
              taxpayers: { select: { id: true, razonSocial: true }, take: 1 },
            },
          })
        : null;
      const taxpayer = owner?.taxpayers?.[0];
      const clientLabel = taxpayer?.razonSocial || owner?.fullName || `Cliente ${ctx.phone}`;

      // Crear Task de alta prioridad para Mayra
      const mayraUser = await prisma.user.findFirst({ where: { role: 'ADMIN_MAYRA' } });
      if (mayraUser) {
        await prisma.task.create({
          data: {
            title: `🔐 Firma Electrónica por Emitir: ${clientLabel}`.slice(0, 120),
            description: `El cliente ha completado los requisitos de firma electrónica y envió confirmación de pago por WhatsApp. Validar acreditación bancaria y autorizar emisión a las asistentes. Tel: ${ctx.phone}`,
            dueDate: new Date(),
            status: 'PENDIENTE',
            createdById: mayraUser.id,
            assignedToId: mayraUser.id,
            taxpayerId: taxpayer?.id ?? null,
            serviceConcept: 'Firma Electrónica',
            serviceTag: DocCategory.FIRMA_ELECTRONICA_P12,
          },
        }).catch(() => {});
      }

      if (io) {
        io.emit('whatsapp:new-message', {
          ticketId: ctx.ticketId,
          queue: 'GERENCIAL_MAYRA',
          clientPhone: ctx.phone,
          isEscalated: true,
          escalationReason: `Requisitos de firma completados y pago enviado. Requiere validación de Mayra.`,
        });
      }
    }

    return {
      success: true,
      message: `Paso de firma electrónica registrado: ${args.stepCompleted}.`,
    };
  }

  // ────────────────────────────────────────────────────────────────────────
  // 8. save_prospect_info: guarda nombre y motivo en el ticket de WhatsApp
  //    (sin crear ficha en el Directorio de Clientes)
  // ────────────────────────────────────────────────────────────────────────
  public static async saveProspectInfo(
    ctx: ToolExecutionContext,
    args: { fullName: string; reason?: string; business?: string; email?: string; ruc?: string }
  ): Promise<{ success: boolean; message: string; subject?: string }> {
    if (ctx.clientOwnerId) {
      return {
        success: false,
        message: 'El cliente ya está registrado en el sistema; no es un prospecto.',
      };
    }

    const fullName = String(args.fullName || '').trim();
    if (fullName.length < 2) {
      return { success: false, message: 'Indique el nombre completo del prospecto.' };
    }

    const reason = String(
      args.reason || (args as any).motivo || (args as any).serviceInterest || ''
    ).trim();

    const subject = buildProspectSubject(
      fullName,
      reason,
      String((args as any).business || '').trim(),
      String(args.ruc || '').trim(),
      String(args.email || '').trim()
    );

    await prisma.chatTicket.update({
      where: { id: ctx.ticketId },
      data: { subject },
    });

    if (io) {
      io.emit('whatsapp:new-message', {
        ticketId: ctx.ticketId,
        clientPhone: ctx.phone,
        leadUpdated: true,
        subject,
      });
    }

    return {
      success: true,
      message: `Prospecto guardado en el ticket de WhatsApp: ${fullName} — ${
        reason || 'Consulta por WhatsApp'
      }`,
      subject,
    };
  }

  // ────────────────────────────────────────────────────────────────────────
  // 9. transfer_to_human
  // ────────────────────────────────────────────────────────────────────────
  public static async transferToHuman(
    ctx: ToolExecutionContext,
    args: { queue: 'OPERATIVA_CHICAS' | 'GERENCIAL_MAYRA'; summary: string }
  ): Promise<{
    success: boolean;
    message: string;
    queue: 'OPERATIVA_CHICAS' | 'GERENCIAL_MAYRA';
  }> {
    // La Devolución de IVA (tercera edad/discapacidad) es SIEMPRE gerencial.
    // Se revisa el resumen y los últimos mensajes del ticket para no depender
    // de que el modelo recuerde la regla.
    const recentMessages = await prisma.chatMessage.findMany({
      where: { ticketId: ctx.ticketId },
      orderBy: { createdAt: 'desc' },
      take: 8,
      select: { content: true },
    });

    const contextText = [args.summary, ...recentMessages.map((m) => m.content)].join('\n');
    const isDevIva = isDevolucionIvaContext(contextText);

    const finalQueue: 'OPERATIVA_CHICAS' | 'GERENCIAL_MAYRA' = resolveTransferQueue(
      args.queue,
      contextText,
      ctx.forcedQueue
    );

    const finalSummary = isDevIva
      ? 'Devolución de IVA (tercera edad/discapacidad): requiere atención directa de la Ing. Mayra Castillo.'
      : args.summary;

    const existing = await prisma.chatTicket.findUnique({
      where: { id: ctx.ticketId },
      select: { botPaused: true, needsHumanAttention: true, queueType: true },
    });

    // Evitar notificaciones duplicadas si el modelo llamó dos veces a la herramienta.
    if (
      existing?.botPaused &&
      existing.needsHumanAttention &&
      existing.queueType === finalQueue
    ) {
      return {
        success: true,
        message: 'La conversación ya estaba transferida a la cola correspondiente.',
        queue: finalQueue,
      };
    }

    const updated = await prisma.chatTicket.update({
      where: { id: ctx.ticketId },
      data: {
        queueType: finalQueue,
        botPaused: true,
        needsHumanAttention: true,
        lastClientMessageAt: new Date(),
      },
      include: {
        clientOwner: { select: { fullName: true } },
      },
    });

    const clientLabel = updated.clientOwner?.fullName || ctx.phone;

    if (io) {
      io.emit('whatsapp:new-message', {
        ticketId: updated.id,
        queue: finalQueue,
        queueType: finalQueue,
        clientPhone: ctx.phone,
        clientName: clientLabel,
        isEscalated: true,
        needsHumanAttention: true,
        escalationReason: finalSummary,
      });
    }

    // Enviar notificación Push a los suscriptores de la cola (y solo a ese rol)
    PushNotificationService.sendToQueue(finalQueue, {
      title: `🔔 Atención requerida (${finalQueue === 'OPERATIVA_CHICAS' ? 'Operativa' : 'Gerencial'})`,
      body: `${clientLabel}: ${finalSummary.slice(0, 120)}`,
      ticketId: updated.id,
      queueType: finalQueue,
    }).catch((err) => console.error('[transferToHuman] Error Push:', err));

    // Enviar aviso por WhatsApp al equipo correspondiente con link directo al ticket
    const targetRole = finalQueue === 'OPERATIVA_CHICAS' ? 'ASISTENTE' : 'ADMIN_MAYRA';
    const frontendUrl = (process.env.FRONTEND_URL || 'https://crmmayra.178.238.238.158.sslip.io').replace(/\/$/, '');
    const crmLink = `${frontendUrl}/whatsapp?ticket=${updated.id}`;
    const waAlertText =
      `🔔 *Nuevo caso transferido (${finalQueue === 'OPERATIVA_CHICAS' ? 'Equipo Operativo' : 'Gerencial'})*\n\n` +
      `👤 *Cliente:* ${clientLabel}\n` +
      `📱 *Teléfono:* ${ctx.phone}\n` +
      `📝 *Motivo:* ${finalSummary}\n\n` +
      `👉 *Abrir chat en el CRM:*\n${crmLink}`;

    prisma.user
      .findMany({
        where: { role: targetRole, isActive: true, phone: { not: null } },
        select: { phone: true },
      })
      .then(async (users) => {
        for (const u of users) {
          if (u.phone && u.phone.trim()) {
            await WhatsAppOutboundService.sendText({
              phone: u.phone.trim(),
              text: waAlertText,
            }).catch((err) => console.error('[transferToHuman] Error WA a equipo:', err));
          }
        }
      })
      .catch((err) => console.error('[transferToHuman] Error buscando equipo:', err));

    return {
      success: true,
      message: `Conversación transferida a ${finalQueue}. Bot pausado para atención humana.`,
      queue: finalQueue,
    };
  }

  // ────────────────────────────────────────────────────────────────────────
  // 9. reset_active_flow
  // ────────────────────────────────────────────────────────────────────────
  public static async resetActiveFlow(
    ctx: ToolExecutionContext
  ): Promise<{ success: boolean; message: string }> {
    const existing = await prisma.botSession.findUnique({
      where: { whatsappPhone: ctx.phone },
    });

    const currentData: any = existing?.flowData ? { ...(existing.flowData as any) } : {};
    currentData.rejectedAt = new Date().toISOString();
    currentData.status = 'RECHAZADO_POR_CLIENTE';

    await prisma.botSession.upsert({
      where: { whatsappPhone: ctx.phone },
      update: {
        currentFlow: 'IDLE',
        flowData: currentData,
        lastInteractionAt: new Date(),
      },
      create: {
        whatsappPhone: ctx.phone,
        currentFlow: 'IDLE',
        flowData: currentData,
      },
    });

    return {
      success: true,
      message: 'Flujo de renovación cerrado como rechazado por el cliente. Estado del bot en reposo.',
    };
  }
}
