// backend/src/services/bot/skills/clientLookupSkill.ts
import { prisma } from '../../../lib/prisma';
import { ClientProfileData } from '../types';
import { calculateClientBalance } from '../../../utils/balanceUtils';
import { extractNovenoDigito } from '../../../utils/sriUtils';
import { digitsOnly, phoneMatchKey } from '../../../utils/phoneUtils';
import { getFirstName } from '../../../utils/nameUtils';

export interface IdentityCandidate {
  clientOwnerId: number;
  taxpayerId: number | null;
  clientName: string;
  razonSocial: string | null;
  ruc: string | null;
}

const CLIENT_INCLUDE = {
  taxpayers: {
    include: {
      documents: true,
    },
  },
  ledgerEntries: true,
} as const;

export class ClientLookupSkill {
  /**
   * Tabla SRI para día de vencimiento según noveno dígito
   */
  private static getSriDueDay(ruc?: string | null): number | null {
    const noveno = extractNovenoDigito(ruc);
    if (noveno === null) return null;
    const days: Record<number, number> = {
      1: 10, 2: 12, 3: 14, 4: 16, 5: 18, 6: 20, 7: 22, 8: 24, 9: 26, 0: 28
    };
    return days[noveno] || 28;
  }

  /**
   * Construye el perfil seguro que se envía al LLM.
   * IMPORTANTE: nunca incluir PIN, claves SRI/IESS ni secretos.
   */
  private static mapClient(found: any): ClientProfileData {
    const balance = calculateClientBalance(found.ledgerEntries || []);

    return {
      id: found.id,
      fullName: found.fullName,
      firstName: getFirstName(found.fullName),
      whatsappPhone: found.whatsappPhone,
      isVip: found.isVip,
      taxpayers: (found.taxpayers || []).map((t: any) => ({
        id: t.id,
        razonSocial: t.razonSocial,
        ruc: t.ruc,
        regimen: t.regimen,
        dueDay: this.getSriDueDay(t.ruc),
        fechaFirmaExpira: t.firmaExpira ? t.firmaExpira.toISOString() : null,
        documentsCount: (t.documents || []).length,
        documents: (t.documents || [])
          .slice()
          .sort(
            (a: any, b: any) =>
              (b.periodYear || 0) - (a.periodYear || 0) ||
              (b.periodMonth || 0) - (a.periodMonth || 0)
          )
          .slice(0, 20)
          .map((d: any) => ({
            category: d.category,
            year: d.periodYear ?? null,
            month: d.periodMonth ?? null,
          })),
      })),
      saldoPendienteTotal: balance,
    };
  }

  /**
   * Busca el ID del cliente dueño por teléfono, tolerando formatos
   * (0967491847, +593 96 749 1847, 593967491847, con espacios, etc.)
   */
  private static async findOwnerIdByPhone(phone: string): Promise<number | null> {
    const key = phoneMatchKey(phone);
    if (!key) return null;

    // Búsqueda rápida: la mayoría de teléfonos están guardados limpios.
    const cleanPhone = digitsOnly(phone);
    let candidates = await prisma.clientOwner.findMany({
      where: { whatsappPhone: { contains: key } },
      select: { id: true, whatsappPhone: true },
      take: 50,
    });

    let match =
      candidates.find((c) => digitsOnly(c.whatsappPhone) === cleanPhone) ||
      candidates.find((c) => phoneMatchKey(c.whatsappPhone) === key);
    if (match) return match.id;

    // Respaldo eficiente para teléfonos guardados con espacios, guiones o formato internacional.
    try {
      const rows = await prisma.$queryRaw<Array<{ id: number }>>`
        SELECT id FROM ClientOwner
        WHERE RIGHT(REGEXP_REPLACE(whatsappPhone, '[^0-9]', ''), 9) = ${key}
        LIMIT 1
      `;
      if (rows[0]?.id) return rows[0].id;
    } catch {
      // Si el motor no soporta REGEXP_REPLACE, se usa el respaldo en memoria.
    }

    candidates = await prisma.clientOwner.findMany({
      select: { id: true, whatsappPhone: true },
      take: 5000,
    });
    match =
      candidates.find((c) => digitsOnly(c.whatsappPhone) === cleanPhone) ||
      candidates.find((c) => phoneMatchKey(c.whatsappPhone) === key);
    return match?.id ?? null;
  }

  /**
   * Carga el perfil de un cliente por su ID, con el mismo shape seguro.
   */
  public static async loadClientProfile(clientOwnerId: number): Promise<ClientProfileData | null> {
    const found = await prisma.clientOwner.findUnique({
      where: { id: clientOwnerId },
      include: CLIENT_INCLUDE,
    });
    return found ? this.mapClient(found) : null;
  }

  /**
   * Busca cliente por número telefónico.
   *
   * Orden de identificación:
   *  1. Teléfono registrado en el directorio (posesión del número).
   *  2. Vínculo seguro previo creado con PIN (para clientes que escriben
   *     desde otro número y validaron su identidad).
   *  3. Prospecto (no se contamina el directorio oficial con números desconocidos).
   */
  public static async identifyClient(phone: string, _pushName?: string): Promise<{
    client: ClientProfileData | null;
    isNewClient: boolean;
  }> {
    const cleanPhone = digitsOnly(phone);
    const session = await prisma.botSession.findUnique({
      where: { whatsappPhone: cleanPhone },
    });

    // Comando de prueba /simular_nuevo: ignora la ficha real solo en este chat.
    if (Boolean((session?.flowData as any)?.simulateNewProspect)) {
      return { client: null, isNewClient: true };
    }

    const ownerId = await this.findOwnerIdByPhone(phone);

    if (ownerId) {
      const found = await prisma.clientOwner.findUnique({
        where: { id: ownerId },
        include: CLIENT_INCLUDE,
      });
      if (found) {
        return { isNewClient: false, client: this.mapClient(found) };
      }
    }

    // Vínculo creado tras validar PIN desde un número distinto al registrado.
    const linkedClientOwnerId = Number((session?.flowData as any)?.linkedClientOwnerId);
    if (Number.isFinite(linkedClientOwnerId) && linkedClientOwnerId > 0) {
      const linked = await this.loadClientProfile(linkedClientOwnerId);
      if (linked) {
        return { isNewClient: false, client: linked };
      }
    }

    return {
      client: null,
      isNewClient: true,
    };
  }

  /**
   * Busca posibles clientes existentes por RUC/cédula o por nombre/razón social.
   * Devuelve datos internos; el registro de herramientas los convierte en
   * "tokens" opacos antes de exponerlos al LLM.
   */
  public static async findIdentityCandidates(query: string): Promise<IdentityCandidate[]> {
    const rawQuery = String(query || '').trim();
    if (rawQuery.length < 4) return [];

    const digits = digitsOnly(rawQuery);
    const looksLikeDocument = digits.length >= 9;
    const results = new Map<string, IdentityCandidate>();

    const addCandidate = (
      clientOwnerId: number,
      clientName: string,
      taxpayerId: number | null,
      razonSocial: string | null,
      ruc: string | null
    ) => {
      const key = `${clientOwnerId}::${taxpayerId ?? 'owner'}`;
      if (!results.has(key)) {
        results.set(key, { clientOwnerId, clientName, taxpayerId, razonSocial, ruc });
      }
    };

    if (looksLikeDocument) {
      const taxpayers = await prisma.taxpayer.findMany({
        select: {
          id: true,
          ruc: true,
          razonSocial: true,
          clientOwnerId: true,
          clientOwner: { select: { fullName: true } },
        },
      });

      for (const t of taxpayers) {
        const storedRuc = digitsOnly(t.ruc);
        if (storedRuc && (storedRuc === digits || storedRuc.includes(digits))) {
          addCandidate(t.clientOwnerId, t.clientOwner.fullName, t.id, t.razonSocial, t.ruc);
        }
      }
    } else {
      const [taxpayers, owners] = await Promise.all([
        prisma.taxpayer.findMany({
          where: { razonSocial: { contains: rawQuery } },
          select: {
            id: true,
            ruc: true,
            razonSocial: true,
            clientOwnerId: true,
            clientOwner: { select: { fullName: true } },
          },
          take: 10,
        }),
        prisma.clientOwner.findMany({
          where: { fullName: { contains: rawQuery } },
          select: {
            id: true,
            fullName: true,
            taxpayers: { select: { id: true, razonSocial: true, ruc: true } },
          },
          take: 10,
        }),
      ]);

      for (const t of taxpayers) {
        addCandidate(t.clientOwnerId, t.clientOwner.fullName, t.id, t.razonSocial, t.ruc);
      }

      for (const owner of owners) {
        if (owner.taxpayers.length === 0) {
          addCandidate(owner.id, owner.fullName, null, null, null);
        } else {
          for (const t of owner.taxpayers) {
            addCandidate(owner.id, owner.fullName, t.id, t.razonSocial, t.ruc);
          }
        }
      }
    }

    return Array.from(results.values()).slice(0, 5);
  }
}
