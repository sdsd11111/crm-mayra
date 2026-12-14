// backend/src/routes/clients.ts
import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticateToken, requireRole } from '../middleware/auth';
import { extractNovenoDigito, calculateFechaDecla, getObligationsForMonth } from '../utils/sriUtils';
import { syncServicesFromChecks, parsePriceMap } from '../utils/serviceSync';
import { calculateClientBalance } from '../utils/balanceUtils';
import { sanitizeTaxpayerForRole } from '../utils/sanitizeUtils';
import { parseProspectSubject, buildProspectNotes } from '../utils/prospectUtils';
import { generateSecurePin, isWeakPin } from '../utils/pinUtils';
import { sanitizeAsistenteResponse } from '../middleware/asistenteSanitizer';
import { EvolutionApiService } from '../services/EvolutionApiService';
import { TaxRegime, BillingFrequency, EntryType, BankAccount } from '@prisma/client';

const router = Router();

// Todas las rutas requieren token de sesiÃ³n
router.use(authenticateToken);
router.use(sanitizeAsistenteResponse);

/**
 * GET /api/clients
 * Lista todos los clientes dueÃ±os con sus empresas asociadas.
 * Acepta filtros: ?search=xxx&regimen=xxx&novenoDigito=X
 * Si el usuario es ASISTENTE, aplica "MODO CIEGO":
 * - Omite saldos pendientes
 * - Omite autoBillAmount
 * - Omite devIvaPercent
 * - Omite montos de ledgerEntries
 */
router.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const isAssistant = req.user?.role === 'ASISTENTE';
    const { search, regimen, novenoDigito } = req.query;

    const whereTaxpayer: any = {};
    if (regimen && typeof regimen === 'string' && regimen !== 'ALL') {
      whereTaxpayer.regimen = regimen as TaxRegime;
    }
    if (novenoDigito !== undefined && novenoDigito !== '' && novenoDigito !== 'ALL') {
      whereTaxpayer.novenoDigito = parseInt(novenoDigito as string, 10);
    }

    const whereClient: any = {};
    if (search && typeof search === 'string') {
      // Búsqueda tolerante al orden de las palabras:
      // "cesar reyes" encuentra "Reyes Jaramillo Cesar Augusto".
      const tokens = search.trim().split(/\s+/).filter(Boolean);
      if (tokens.length > 0) {
        whereClient.AND = tokens.map((token) => ({
          OR: [
            { fullName: { contains: token } },
            { whatsappPhone: { contains: token } },
            { email: { contains: token } },
            {
              taxpayers: {
                some: {
                  OR: [
                    { razonSocial: { contains: token } },
                    { ruc: { contains: token } },
                  ],
                },
              },
            },
          ],
        }));
      }
    }

    if (Object.keys(whereTaxpayer).length > 0) {
      whereClient.taxpayers = { some: whereTaxpayer };
    }

    const clients = await prisma.clientOwner.findMany({
      where: whereClient,
      include: {
        taxpayers: {
          where: whereTaxpayer,
          orderBy: { razonSocial: 'asc' },
        },
        ledgerEntries: isAssistant
          ? false
          : {
              select: {
                id: true,
                entryType: true,
                amount: true,
                bankAccount: true,
                taxpayerId: true,
              },
            },
      },
      orderBy: { fullName: 'asc' },
    });

    // Mapear respuesta segÃºn rol (Modo Ciego estricto)
    const sanitized = clients.map((c: any) => {
      const saldoTotal = !isAssistant && c.ledgerEntries
        ? calculateClientBalance(c.ledgerEntries)
        : 0;

      const cleanTaxpayers = c.taxpayers.map((t: any) =>
        sanitizeTaxpayerForRole(t, isAssistant)
      );

      return {
        id: c.id,
        fullName: c.fullName,
        whatsappPhone: c.whatsappPhone,
        securityPin: c.securityPin,
        isVip: c.isVip,
        dataConsentSigned: c.dataConsentSigned,
        notes: c.notes,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        taxpayers: cleanTaxpayers,
        ...(isAssistant
          ? {}
          : {
              saldoPendienteTotal: saldoTotal,
              totalMovimientos: c.ledgerEntries?.length || 0,
            }),
      };
    });

    res.json({
      success: true,
      count: sanitized.length,
      data: sanitized,
    });
  } catch (error) {
    console.error('Error al listar clientes:', error);
    res.status(500).json({
      success: false,
      message: 'Error interno al consultar el directorio de clientes.',
    });
  }
});

/**
 * GET /api/clients/tax-alerts
 * Redirige u ofrece el semÃ¡foro tributario y alertas de firma electrÃ³nica.
 */
router.get('/tax-alerts', async (req: Request, res: Response): Promise<void> => {
  try {
    const today = new Date();
    const ecNow = new Date(today.toLocaleString('en-US', { timeZone: 'America/Guayaquil' }));
    const currentMonth = ecNow.getMonth() + 1;
    const currentYear = ecNow.getFullYear();
    const currentDay = ecNow.getDate();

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
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    const semaforo = taxpayers.map((t) => {
      const digit = t.novenoDigito ?? extractNovenoDigito(t.ruc) ?? 0;
      const monthObligations = getObligationsForMonth(t, currentYear, currentMonth);
      const isDeclarationMonth = monthObligations.length > 0;

      // Verificar si todas las obligaciones del mes tienen documento subido en su categorÃ­a
      const pendingObligations = monthObligations.filter(
        (ob) => !t.documents.some((d) => d.category === ob.docCategory)
      );
      const hasDeclaration = isDeclarationMonth && pendingObligations.length === 0;

      const nextPending = pendingObligations
        .slice()
        .sort((a, b) => a.dueDay - b.dueDay)[0];
      const dueDay = nextPending?.dueDay ?? monthObligations[0]?.dueDay ?? 28;
      const lastDoc = t.documents[0] || null;
      const lastDeclarationDate = lastDoc ? lastDoc.createdAt : (t.ultimaDeclaracion || null);

      const daysUntilDue = dueDay - currentDay;

      let estado: 'VERDE' | 'AMARILLO' | 'ROJO';
      if (!isDeclarationMonth || hasDeclaration) {
        estado = 'VERDE';
      } else if (daysUntilDue >= 0 && daysUntilDue <= 1) {
        // Vence HOY o MAÃ‘ANA (estrictamente de hoy en adelante)
        estado = 'ROJO';
      } else if (daysUntilDue > 1) {
        // Vence en dÃ­as posteriores del mes en curso
        estado = 'AMARILLO';
      } else {
        // Fechas de dÃ­as pasados: por regla de negocio "de hoy en adelante", no generan alarma
        estado = 'VERDE';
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
        obligationsCount: monthObligations.length,
        pendingObligations: pendingObligations.map((ob) => ({
          code: ob.code,
          label: ob.label,
          dueDay: ob.dueDay,
        })),
        lastDeclarationDate,
        estado,
      };
    });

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
      data: {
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
      },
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
    console.error('Error en /api/clients/tax-alerts:', error);
    res.status(500).json({ success: false, message: 'Error al obtener alertas tributarias.' });
  }
});

/**
 * GET /api/clients/prospect/:phone
 * Devuelve los datos que el bot capturó de un prospecto por su teléfono.
 * Se usa para prellenar el formulario de "Nuevo Cliente".
 */
router.get('/prospect/:phone', async (req: Request, res: Response): Promise<void> => {
  try {
    const phone = String(req.params.phone || '').replace(/\D/g, '');
    if (phone.length < 7) {
      res.json({ success: true, data: null });
      return;
    }
    const last9 = phone.slice(-9);
    const ticket = await prisma.chatTicket.findFirst({
      where: {
        OR: [
          { whatsappPhone: phone },
          { whatsappPhone: { endsWith: last9 } },
        ],
      },
      orderBy: { updatedAt: 'desc' },
      select: { subject: true, whatsappPhone: true },
    });

    const prospect = parseProspectSubject(ticket?.subject);
    res.json({
      success: true,
      data: prospect ? { ...prospect, phone: ticket?.whatsappPhone || phone } : null,
    });
  } catch (error) {
    console.error('Error en prospect-by-phone:', error);
    res.status(500).json({ success: false, message: 'No se pudo consultar el prospecto.' });
  }
});

/**
 * GET /api/clients/:id
 * Detalle completo de un DueÃ±o Pagador y sus empresas asociadas
 */
router.get('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const isAssistant = req.user?.role === 'ASISTENTE';
    const id = parseInt(req.params.id as string, 10);
    if (isNaN(id)) {
      res.status(400).json({ success: false, message: 'ID de cliente invÃ¡lido.' });
      return;
    }

    const client = await prisma.clientOwner.findUnique({
      where: { id },
      include: {
        taxpayers: {
          orderBy: { razonSocial: 'asc' },
        },
        ledgerEntries: isAssistant
          ? false
          : {
              orderBy: { entryDate: 'desc' },
              include: {
                createdBy: {
                  select: { id: true, username: true, fullName: true },
                },
              },
            },
      },
    });

    if (!client) {
      res.status(404).json({ success: false, message: 'Cliente no encontrado.' });
      return;
    }

    let saldoTotal = 0;
    if (!isAssistant && (client as any).ledgerEntries) {
      saldoTotal = calculateClientBalance((client as any).ledgerEntries);
    }

    const cleanTaxpayers = client.taxpayers.map((t: any) =>
      sanitizeTaxpayerForRole(t, isAssistant)
    );

    // Las asistentes no ven la cartera ni los montos, pero sí necesitan saber
    // qué servicios ya registraron con el botón +1. Se devuelve solo el
    // concepto, la fecha y quién lo registró (sin amount).
    const serviceLogs = isAssistant
      ? await prisma.ledgerEntry.findMany({
          where: {
            clientOwnerId: id,
            entryType: EntryType.CARGO_MANUAL,
          },
          select: {
            id: true,
            concept: true,
            periodText: true,
            entryDate: true,
            entryType: true,
            taxpayerId: true,
            createdBy: { select: { fullName: true } },
          },
          orderBy: { entryDate: 'desc' },
          take: 200,
        })
      : [];

    res.json({
      success: true,
      data: {
        ...client,
        ...(isAssistant ? { serviceLogs } : {}),
        taxpayers: cleanTaxpayers,
        ...(isAssistant
          ? {}
          : {
              saldoPendienteTotal: saldoTotal,
              ledgerEntries: (client as any).ledgerEntries?.map((e: any) => ({
                ...e,
                amount: Number(e.amount),
              })),
            }),
      },
    });
  } catch (error) {
    console.error('Error al obtener cliente:', error);
    res.status(500).json({ success: false, message: 'Error interno al consultar el cliente.' });
  }
});

/**
 * POST /api/clients
 * Crea un nuevo DueÃ±o Pagador
 */

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Utilidades de Modo Ciego para servicios y montos
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function normalizeServiceConcept(value: any): string {
  return String(value || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseServiceList(raw: any): any[] {
  if (typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed.startsWith('[')) return [];
  try {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Convierte a 0 todos los montos de una lista de servicios (para asistentes). */
function zeroServiceAmounts(raw: any): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const list = parseServiceList(raw);
  if (list.length === 0) return String(raw).trim();
  return JSON.stringify(
    list.map((item: any, idx: number) => ({
      ...(item && typeof item === 'object' ? item : {}),
      id: item?.id || `svc_${Date.now()}_${idx}`,
      concepto: String(item?.concepto || `Servicio ${idx + 1}`).trim(),
      monto: 0,
      freq: item?.freq || 'MENSUAL',
    }))
  );
}

/**
 * Para asistentes: permite agregar/renombrar servicios, pero conserva los
 * montos que Mayra ya configurÃ³ y asigna 0 a los servicios nuevos.
 */
function mergeServiceLists(existingRaw: any, incomingRaw: any): string | null {
  const existingList = parseServiceList(existingRaw);
  const incomingList = parseServiceList(incomingRaw);

  if (incomingList.length === 0) {
    return typeof existingRaw === 'string' && existingRaw.trim() ? existingRaw.trim() : null;
  }

  const merged = incomingList.map((item: any, idx: number) => {
    const concept = normalizeServiceConcept(item?.concepto);
    const previous = existingList.find(
      (prev: any) => normalizeServiceConcept(prev?.concepto) === concept && concept
    );

    return {
      ...(previous || {}),
      ...(item && typeof item === 'object' ? item : {}),
      id: previous?.id || item?.id || `svc_${Date.now()}_${idx}`,
      concepto: String(item?.concepto || previous?.concepto || `Servicio ${idx + 1}`).trim(),
      monto: previous ? Number(previous.monto) || 0 : 0,
      freq: item?.freq || previous?.freq || 'MENSUAL',
    };
  });

  // No permitir que un asistente elimine servicios existentes por accidente.
  for (const previous of existingList) {
    const concept = normalizeServiceConcept(previous?.concepto);
    if (concept && !merged.some((item: any) => normalizeServiceConcept(item?.concepto) === concept)) {
      merged.push(previous);
    }
  }

  return JSON.stringify(merged);
}

async function mergeAssistantServiceAmounts(taxpayerId: number, incoming: any): Promise<string | null> {
  const existing = await prisma.taxpayer.findUnique({
    where: { id: taxpayerId },
    select: { servicesBreakdown: true },
  });
  return mergeServiceLists(existing?.servicesBreakdown, incoming);
}

async function mergeAssistantDetailAmounts(taxpayerId: number, incoming: any): Promise<string | null> {
  const existing = await prisma.taxpayer.findUnique({
    where: { id: taxpayerId },
    select: { declaDetalle: true },
  });
  return mergeServiceLists(existing?.declaDetalle, incoming);
}

/** Para creaciÃ³n: si el detalle es un JSON de servicios, lo guarda con montos en 0. */
function blindDetailForWrite(raw: any): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const text = String(raw).trim();
  if (!text.startsWith('[')) return text;
  return mergeServiceLists(null, text);
}

router.post('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const { fullName, whatsappPhone, email, securityPin, isVip, dataConsentSigned, notes } = req.body;

    if (!fullName || !fullName.trim()) {
      res.status(400).json({ success: false, message: 'El nombre completo es obligatorio.' });
      return;
    }
    if (!whatsappPhone || !whatsappPhone.trim()) {
      res.status(400).json({ success: false, message: 'El telÃ©fono de WhatsApp es obligatorio.' });
      return;
    }

    // Limpiar telÃ©fono
    const cleanPhone = whatsappPhone.trim().replace(/\D/g, '');

    // PIN: si no viene o es débil (0000, últimos 4 del teléfono), se genera
    // uno aleatorio. El bot se lo entrega al cliente en su primer mensaje.
    const rawPinInput = typeof securityPin === 'string' ? securityPin.trim() : '';
    if (rawPinInput && !/^\d{4}$/.test(rawPinInput)) {
      res.status(400).json({ success: false, message: 'El PIN debe tener exactamente 4 dígitos.' });
      return;
    }
    const finalPin =
      rawPinInput && !isWeakPin(rawPinInput, cleanPhone) ? rawPinInput : generateSecurePin();

    const existing = await prisma.clientOwner.findUnique({
      where: { whatsappPhone: cleanPhone },
    });
    if (existing) {
      res.status(400).json({
        success: false,
        message: `Ya existe un cliente registrado con el telÃ©fono ${cleanPhone}.`,
      });
      return;
    }

    // Traer los datos que el bot capturó en la conversación de WhatsApp (si existe).
    const last9 = cleanPhone.slice(-9);
    const prospectTicket = await prisma.chatTicket.findFirst({
      where: {
        OR: [
          { whatsappPhone: cleanPhone },
          { whatsappPhone: { endsWith: last9 } },
        ],
      },
      orderBy: { updatedAt: 'desc' },
      select: { subject: true },
    });
    const prospect = parseProspectSubject(prospectTicket?.subject);
    const finalNotes = notes?.trim() || (prospect ? buildProspectNotes(prospect) : null);
    const finalEmail = email?.trim() || prospect?.email || null;

    const created = await prisma.clientOwner.create({
      data: {
        fullName: fullName.trim(),
        whatsappPhone: cleanPhone,
        email: finalEmail,
        securityPin: finalPin,
        pinDeliveredAt: null,
        isVip: Boolean(isVip),
        dataConsentSigned: Boolean(dataConsentSigned),
        notes: finalNotes,
      },
    });

    // Vincular retroactivamente tickets previos de este número a la nueva ficha creada
    await prisma.chatTicket.updateMany({
      where: {
        OR: [
          { whatsappPhone: cleanPhone },
          { whatsappPhone: { endsWith: last9 } },
        ],
        clientOwnerId: null,
      },
      data: {
        clientOwnerId: created.id,
      },
    });

    res.status(201).json({
      success: true,
      message: 'Cliente creado con Ã©xito.',
      data: created,
    });
  } catch (error) {
    console.error('Error al crear cliente:', error);
    res.status(500).json({ success: false, message: 'Error interno al registrar el cliente.' });
  }
});

/**
 * PUT /api/clients/:id
 * Actualiza los datos de un DueÃ±o Pagador
 */
router.put('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = parseInt(req.params.id as string, 10);
    if (isNaN(id)) {
      res.status(400).json({ success: false, message: 'ID invÃ¡lido.' });
      return;
    }

    const isAssistant = req.user?.role === 'ASISTENTE';
    const { fullName, whatsappPhone, email, securityPin, isVip, dataConsentSigned, notes } = req.body;

    const existingClient = await prisma.clientOwner.findUnique({ where: { id } });
    if (!existingClient) {
      res.status(404).json({ success: false, message: 'Cliente no encontrado.' });
      return;
    }

    const rawPhone = typeof whatsappPhone === 'string' ? whatsappPhone.trim() : '';
    const isPendingPhone = /^PENDING_/i.test(rawPhone);
    const phoneDigits = rawPhone.replace(/\D/g, '');
    const isSettingRealPhone = !isPendingPhone && phoneDigits.length >= 9;
    // Si el teléfono sigue siendo PENDING_<RUC>, no se guarda como si fuera real.
    const cleanPhone = rawPhone && !isPendingPhone ? phoneDigits : undefined;

    const existingPin = String(existingClient.securityPin || '').trim();
    const pinPhoneReference = phoneDigits || existingClient.whatsappPhone;
    const existingPinIsDefault = isWeakPin(existingPin, pinPhoneReference);
    const incomingPin = typeof securityPin === 'string' ? securityPin.trim() : '';

    if (!isAssistant && incomingPin && !/^\d{4}$/.test(incomingPin)) {
      res.status(400).json({ success: false, message: 'El PIN debe tener exactamente 4 dígitos.' });
      return;
    }

    // Reglas del PIN:
    //  - Si Mayra escribió un PIN válido y fuerte, se guarda.
    //  - Si el cliente aún tiene un PIN débil (0000, vacío o los últimos 4 del
    //    teléfono) y se registra un WhatsApp real, se genera automáticamente.
    //  - Si ya tenía un PIN real y el campo llega vacío/0000, se conserva
    //    (antes se borraba por accidente).
    //  - Todo PIN nuevo se deja pendiente de entrega: el bot lo envía en el
    //    siguiente mensaje del cliente.
    let finalPin: string | undefined;
    if (!isAssistant) {
      if (incomingPin && !isWeakPin(incomingPin, pinPhoneReference)) {
        finalPin = incomingPin;
      } else if (isSettingRealPhone && existingPinIsDefault) {
        finalPin = generateSecurePin();
      } else {
        finalPin = undefined;
      }
    }

    const updated = await prisma.clientOwner.update({
      where: { id },
      data: {
        ...(fullName ? { fullName: fullName.trim() } : {}),
        ...(cleanPhone ? { whatsappPhone: cleanPhone } : {}),
        ...(email !== undefined ? { email: email ? email.trim() : null } : {}),
        ...(finalPin !== undefined ? { securityPin: finalPin, pinDeliveredAt: null } : {}),
        ...(isVip !== undefined ? { isVip: Boolean(isVip) } : {}),
        ...(dataConsentSigned !== undefined ? { dataConsentSigned: Boolean(dataConsentSigned) } : {}),
        ...(notes !== undefined ? { notes } : {}),
      },
    });

    res.json({
      success: true,
      message: 'Cliente actualizado con Ã©xito.',
      data: updated,
    });
  } catch (error: any) {
    if (error?.code === 'P2002') {
      res.status(400).json({
        success: false,
        message: 'Ya existe otro cliente registrado con ese número de WhatsApp.',
      });
      return;
    }
    console.error('Error al actualizar cliente:', error);
    res.status(500).json({ success: false, message: 'Error interno al actualizar el cliente.' });
  }
});

/**
 * POST /api/clients/:id/taxpayers
 * Agrega una Empresa / RUC a un DueÃ±o Pagador
 */
router.post('/:id/taxpayers', async (req: Request, res: Response): Promise<void> => {
  try {
    const clientOwnerId = parseInt(req.params.id as string, 10);
    if (isNaN(clientOwnerId)) {
      res.status(400).json({ success: false, message: 'ID de cliente invÃ¡lido.' });
      return;
    }

    const isAssistant = req.user?.role === 'ASISTENTE';
    const {
      razonSocial,
      ruc,
      regimen,
      email,
      claveSri,
      claveFirma,
      firmaFileUrl,
      firmaExpira,
      ultimaDeclaracion,
      claveSalar,
      claveSut,
      claveIess,
      claveSupercias,
      expSupercias,
      claveSercop,
      checkDecla,
      checkIce,
      checkAnexo,
      checkIva,
      checkSalar,
      checkSut,
      checkIess,
      checkSupercias,
      checkPatente,
      checkRetenciones,
      checkGastosPersonales,
      checkAnexoSocietario,
      checkPatrimonial,
      tipoRenta,
      anexoFrecuencia,
      region,
      autoBillFreq,
      autoBillAmount,
      appliesVat,
      devIvaPercent,
    } = req.body;

    if (!razonSocial || !razonSocial.trim()) {
      res.status(400).json({ success: false, message: 'La razÃ³n social es obligatoria.' });
      return;
    }

    const novenoDigito = extractNovenoDigito(ruc);
    const fechaDecla = calculateFechaDecla(ruc, regimen);

    const data: any = {
      clientOwnerId,
      razonSocial: razonSocial.trim(),
      ruc: ruc ? ruc.trim() : null,
      novenoDigito,
      fechaDecla,
      regimen: regimen || TaxRegime.MENSUAL,
      email: email ? email.trim() : null,
      claveSri: claveSri || null,
      claveFirma: claveFirma || null,
      firmaFileUrl: firmaFileUrl || null,
      firmaExpira: firmaExpira ? new Date(firmaExpira) : null,
      ultimaDeclaracion: ultimaDeclaracion ? new Date(ultimaDeclaracion) : null,
      claveSalar: claveSalar || null,
      claveSut: claveSut || null,
      claveIess: claveIess || null,
      claveSupercias: claveSupercias || null,
      expSupercias: expSupercias || null,
      claveSercop: claveSercop || null,
      checkDecla: Boolean(checkDecla),
      checkIce: Boolean(checkIce),
      checkAnexo: Boolean(checkAnexo),
      checkIva: Boolean(checkIva),
      checkSalar: Boolean(checkSalar),
      checkSut: Boolean(checkSut),
      checkIess: Boolean(checkIess),
      checkSupercias: Boolean(checkSupercias),
      checkPatente: Boolean(checkPatente),
      checkRetenciones: Boolean(checkRetenciones),
      checkGastosPersonales: Boolean(checkGastosPersonales),
      checkAnexoSocietario: Boolean(checkAnexoSocietario),
      checkPatrimonial: Boolean(checkPatrimonial),
      tipoRenta: tipoRenta ? String(tipoRenta).trim() : null,
      anexoFrecuencia: anexoFrecuencia ? String(anexoFrecuencia).trim() : null,
      region: region ? String(region).trim() : null,
      declaDetalle: isAssistant ? blindDetailForWrite(req.body.declaDetalle) : req.body.declaDetalle !== undefined ? (req.body.declaDetalle ? String(req.body.declaDetalle).trim() : null) : null,
      iceDetalle: req.body.iceDetalle !== undefined ? (req.body.iceDetalle ? String(req.body.iceDetalle).trim() : null) : null,
      anexoDetalle: req.body.anexoDetalle !== undefined ? (req.body.anexoDetalle ? String(req.body.anexoDetalle).trim() : null) : null,
      ivaDetalle: req.body.ivaDetalle !== undefined ? (req.body.ivaDetalle ? String(req.body.ivaDetalle).trim() : null) : null,
      salarDetalle: req.body.salarDetalle !== undefined ? (req.body.salarDetalle ? String(req.body.salarDetalle).trim() : null) : null,
      sutDetalle: req.body.sutDetalle !== undefined ? (req.body.sutDetalle ? String(req.body.sutDetalle).trim() : null) : null,
      iessDetalle: req.body.iessDetalle !== undefined ? (req.body.iessDetalle ? String(req.body.iessDetalle).trim() : null) : null,
      superciasDetalle: req.body.superciasDetalle !== undefined ? (req.body.superciasDetalle ? String(req.body.superciasDetalle).trim() : null) : null,
      patenteDetalle: req.body.patenteDetalle !== undefined ? (req.body.patenteDetalle ? String(req.body.patenteDetalle).trim() : null) : null,
      retencionesDetalle: req.body.retencionesDetalle !== undefined ? (req.body.retencionesDetalle ? String(req.body.retencionesDetalle).trim() : null) : null,
      gastosPersonalesDetalle: req.body.gastosPersonalesDetalle !== undefined ? (req.body.gastosPersonalesDetalle ? String(req.body.gastosPersonalesDetalle).trim() : null) : null,
      anexosSocietariosDetalle: req.body.anexosSocietariosDetalle !== undefined ? (req.body.anexosSocietariosDetalle ? String(req.body.anexosSocietariosDetalle).trim() : null) : null,
      patrimonialDetalle: req.body.patrimonialDetalle !== undefined ? (req.body.patrimonialDetalle ? String(req.body.patrimonialDetalle).trim() : null) : null,
      servicesBreakdown: isAssistant
        ? zeroServiceAmounts(req.body.servicesBreakdown)
        : req.body.servicesBreakdown !== undefined
          ? (req.body.servicesBreakdown ? String(req.body.servicesBreakdown).trim() : null)
          : null,
      servicePrices: !isAssistant && req.body.servicePrices !== undefined
        ? (req.body.servicePrices ? String(req.body.servicePrices).trim() : null)
        : null,
    };

    // Solo ADMIN_MAYRA puede configurar precios de cobro
    if (!isAssistant) {
      if (autoBillFreq) data.autoBillFreq = autoBillFreq;
      if (autoBillAmount !== undefined) data.autoBillAmount = Number(autoBillAmount);
      if (appliesVat !== undefined) data.appliesVat = Boolean(appliesVat);
      if (devIvaPercent !== undefined) data.devIvaPercent = Number(devIvaPercent);
    }

    const created = await prisma.taxpayer.create({
      data,
    });

    // Generar automÃ¡ticamente la lista de servicios desde las obligaciones.
    const synced = syncServicesFromChecks(created);
    const finalCreated = await prisma.taxpayer.update({
      where: { id: created.id },
      data: synced,
    });

    // Los cargos de servicios mensuales/periÃ³dicos NO se generan al crear el cliente;
    // se generan al completar la tarea correspondiente o manualmente con el botÃ³n +1.

    res.status(201).json({
      success: true,
      message: 'Empresa / RUC registrado con Ã©xito.',
      data: isAssistant ? sanitizeTaxpayerForRole(finalCreated, true) : finalCreated,
    });
  } catch (error) {
    console.error('Error al agregar taxpayer:', error);
    res.status(500).json({ success: false, message: 'Error interno al registrar empresa/RUC.' });
  }
});

/**
 * PUT /api/clients/taxpayers/:taxpayerId
 * Actualiza una Empresa / RUC
 */
router.put('/taxpayers/:taxpayerId', async (req: Request, res: Response): Promise<void> => {
  try {
    const taxpayerId = parseInt(req.params.taxpayerId as string, 10);
    if (isNaN(taxpayerId)) {
      res.status(400).json({ success: false, message: 'ID invÃ¡lido.' });
      return;
    }

    const isAssistant = req.user?.role === 'ASISTENTE';
    const body = req.body;

    const dataToUpdate: any = {};

    if (body.razonSocial) dataToUpdate.razonSocial = body.razonSocial.trim();
    if (body.ruc !== undefined) {
      dataToUpdate.ruc = body.ruc ? body.ruc.trim() : null;
      dataToUpdate.novenoDigito = extractNovenoDigito(body.ruc);
      dataToUpdate.fechaDecla = calculateFechaDecla(body.ruc, body.regimen);
    }
    if (body.regimen) dataToUpdate.regimen = body.regimen;
    if (body.email !== undefined) dataToUpdate.email = body.email ? body.email.trim() : null;
    if (body.claveSri !== undefined) dataToUpdate.claveSri = body.claveSri;
    if (body.claveFirma !== undefined) dataToUpdate.claveFirma = body.claveFirma;
    if (body.firmaFileUrl !== undefined) dataToUpdate.firmaFileUrl = body.firmaFileUrl || null;
    if (body.firmaExpira !== undefined) {
      dataToUpdate.firmaExpira = body.firmaExpira ? new Date(body.firmaExpira) : null;
    }
    if (body.ultimaDeclaracion !== undefined) {
      dataToUpdate.ultimaDeclaracion = body.ultimaDeclaracion ? new Date(body.ultimaDeclaracion) : null;
    }
    if (body.claveSalar !== undefined) dataToUpdate.claveSalar = body.claveSalar;
    if (body.claveSut !== undefined) dataToUpdate.claveSut = body.claveSut;
    if (body.claveIess !== undefined) dataToUpdate.claveIess = body.claveIess;
    if (body.claveSupercias !== undefined) dataToUpdate.claveSupercias = body.claveSupercias;
    if (body.expSupercias !== undefined) dataToUpdate.expSupercias = body.expSupercias;
    if (body.claveSercop !== undefined) dataToUpdate.claveSercop = body.claveSercop;

    if (body.checkDecla !== undefined) dataToUpdate.checkDecla = Boolean(body.checkDecla);
    if (body.checkIce !== undefined) dataToUpdate.checkIce = Boolean(body.checkIce);
    if (body.checkAnexo !== undefined) dataToUpdate.checkAnexo = Boolean(body.checkAnexo);
    if (body.checkIva !== undefined) dataToUpdate.checkIva = Boolean(body.checkIva);
    if (body.checkSalar !== undefined) dataToUpdate.checkSalar = Boolean(body.checkSalar);
    if (body.checkSut !== undefined) dataToUpdate.checkSut = Boolean(body.checkSut);
    if (body.checkIess !== undefined) dataToUpdate.checkIess = Boolean(body.checkIess);
    if (body.checkSupercias !== undefined) dataToUpdate.checkSupercias = Boolean(body.checkSupercias);
    if (body.checkPatente !== undefined) dataToUpdate.checkPatente = Boolean(body.checkPatente);
    if (body.checkRetenciones !== undefined) dataToUpdate.checkRetenciones = Boolean(body.checkRetenciones);
    if (body.checkGastosPersonales !== undefined) dataToUpdate.checkGastosPersonales = Boolean(body.checkGastosPersonales);
    if (body.checkAnexoSocietario !== undefined) dataToUpdate.checkAnexoSocietario = Boolean(body.checkAnexoSocietario);
    if (body.checkPatrimonial !== undefined) dataToUpdate.checkPatrimonial = Boolean(body.checkPatrimonial);
    if (body.tipoRenta !== undefined) dataToUpdate.tipoRenta = body.tipoRenta ? String(body.tipoRenta).trim() : null;
    if (body.anexoFrecuencia !== undefined) dataToUpdate.anexoFrecuencia = body.anexoFrecuencia ? String(body.anexoFrecuencia).trim() : null;
    if (body.region !== undefined) dataToUpdate.region = body.region ? String(body.region).trim() : null;

    if (body.declaDetalle !== undefined) {
      if (!isAssistant) {
        dataToUpdate.declaDetalle = body.declaDetalle ? String(body.declaDetalle).trim() : null;
      } else {
        const detailText = body.declaDetalle ? String(body.declaDetalle).trim() : '';
        if (!detailText) {
          dataToUpdate.declaDetalle = null;
        } else if (detailText.startsWith('[')) {
          dataToUpdate.declaDetalle = await mergeAssistantDetailAmounts(taxpayerId, detailText);
        } else {
          dataToUpdate.declaDetalle = detailText;
        }
      }
    }
    if (body.iceDetalle !== undefined) dataToUpdate.iceDetalle = body.iceDetalle ? String(body.iceDetalle).trim() : null;
    if (body.anexoDetalle !== undefined) dataToUpdate.anexoDetalle = body.anexoDetalle ? String(body.anexoDetalle).trim() : null;
    if (body.ivaDetalle !== undefined) dataToUpdate.ivaDetalle = body.ivaDetalle ? String(body.ivaDetalle).trim() : null;
    if (body.salarDetalle !== undefined) dataToUpdate.salarDetalle = body.salarDetalle ? String(body.salarDetalle).trim() : null;
    if (body.sutDetalle !== undefined) dataToUpdate.sutDetalle = body.sutDetalle ? String(body.sutDetalle).trim() : null;
    if (body.iessDetalle !== undefined) dataToUpdate.iessDetalle = body.iessDetalle ? String(body.iessDetalle).trim() : null;
    if (body.superciasDetalle !== undefined) dataToUpdate.superciasDetalle = body.superciasDetalle ? String(body.superciasDetalle).trim() : null;
    if (body.patenteDetalle !== undefined) dataToUpdate.patenteDetalle = body.patenteDetalle ? String(body.patenteDetalle).trim() : null;
    if (body.retencionesDetalle !== undefined) dataToUpdate.retencionesDetalle = body.retencionesDetalle ? String(body.retencionesDetalle).trim() : null;
    if (body.gastosPersonalesDetalle !== undefined) dataToUpdate.gastosPersonalesDetalle = body.gastosPersonalesDetalle ? String(body.gastosPersonalesDetalle).trim() : null;
    if (body.anexosSocietariosDetalle !== undefined) dataToUpdate.anexosSocietariosDetalle = body.anexosSocietariosDetalle ? String(body.anexosSocietariosDetalle).trim() : null;
    if (body.patrimonialDetalle !== undefined) dataToUpdate.patrimonialDetalle = body.patrimonialDetalle ? String(body.patrimonialDetalle).trim() : null;
    if (body.servicesBreakdown !== undefined) {
      dataToUpdate.servicesBreakdown = isAssistant
        ? await mergeAssistantServiceAmounts(taxpayerId, body.servicesBreakdown)
        : body.servicesBreakdown
          ? String(body.servicesBreakdown).trim()
          : null;
    }
    if (!isAssistant && body.servicePrices !== undefined) {
      dataToUpdate.servicePrices = body.servicePrices
        ? String(body.servicePrices).trim()
        : null;
    }

    // Campos financieros bloqueados para Asistente
    if (!isAssistant) {
      if (body.autoBillFreq !== undefined) dataToUpdate.autoBillFreq = body.autoBillFreq;
      if (body.autoBillAmount !== undefined) dataToUpdate.autoBillAmount = Number(body.autoBillAmount);
      if (body.appliesVat !== undefined) dataToUpdate.appliesVat = Boolean(body.appliesVat);
      if (body.devIvaPercent !== undefined) dataToUpdate.devIvaPercent = Number(body.devIvaPercent);
    }

    let updated = await prisma.taxpayer.update({
      where: { id: taxpayerId },
      data: dataToUpdate,
    });

    // Reflejar automÃ¡ticamente las obligaciones como servicios en la ficha.
    updated = await prisma.taxpayer.update({
      where: { id: taxpayerId },
      data: syncServicesFromChecks(updated),
    });

    // Sincronizar/crear cargos de cuenta corriente SOLO si se pide explÃ­citamente.
    // El flujo normal cobra al completar la tarea o subir el documento, no al guardar
    // la ficha (evita el doble cobro).
    if (!isAssistant && body.syncLedger === true && updated.autoBillFreq !== BillingFrequency.NONE) {
      const now = new Date();
      const currentMonth = now.getMonth() + 1;
      const currentYear = now.getFullYear();
      const periodText = `${currentYear}-${String(currentMonth).padStart(2, '0')}`;

      let servicesList: Array<{ concepto: string; monto: number }> = [];
      if (updated.servicesBreakdown && updated.servicesBreakdown.trim().startsWith('[')) {
        try {
          const parsed = JSON.parse(updated.servicesBreakdown);
          if (Array.isArray(parsed)) {
            servicesList = parsed
              .filter(s => s && typeof s.concepto === 'string' && Number(s.monto) > 0)
              .map(s => ({ concepto: String(s.concepto).trim(), monto: Number(s.monto) }));
          }
        } catch {}
      }
      if (servicesList.length === 0 && Number(updated.autoBillAmount) > 0) {
        servicesList = [{ concepto: `Honorarios Contables - ${updated.razonSocial}`, monto: Number(updated.autoBillAmount) }];
      }

      for (let sIndex = 0; sIndex < servicesList.length; sIndex++) {
        const service = servicesList[sIndex];
        const subPeriodText = servicesList.length > 1 ? `${periodText}-S${sIndex + 1}` : periodText;
        const fullConcept = service.concepto.includes(updated.razonSocial)
          ? `${service.concepto} (${periodText})`
          : `${service.concepto} (${periodText}) - ${updated.razonSocial}`;

        try {
          // Si ya existe el cargo automÃ¡tico para este periodo, actualizamos el monto si cambiÃ³
          const existing = await prisma.ledgerEntry.findFirst({
            where: {
              taxpayerId: updated.id,
              periodText: subPeriodText,
              entryType: EntryType.CARGO_AUTOMATICO,
            },
          });

          if (existing) {
            await prisma.ledgerEntry.update({
              where: { id: existing.id },
              data: {
                concept: fullConcept,
                amount: service.monto,
              },
            });
          } else {
            await prisma.ledgerEntry.create({
              data: {
                clientOwnerId: updated.clientOwnerId,
                taxpayerId: updated.id,
                entryType: EntryType.CARGO_AUTOMATICO,
                concept: fullConcept,
                periodText: subPeriodText,
                amount: service.monto,
                bankAccount: BankAccount.NO_APLICA,
              },
            });
          }
        } catch (err: any) {
          // Omitir errores de concurrencia
        }
      }
    }

    res.json({
      success: true,
      message: 'Empresa / RUC actualizado con Ã©xito.',
      data: isAssistant ? sanitizeTaxpayerForRole(updated, true) : updated,
    });
  } catch (error) {
    console.error('Error al actualizar taxpayer:', error);
    res.status(500).json({ success: false, message: 'Error interno al actualizar.' });
  }
});

/**
 * POST /api/clients/taxpayers/:taxpayerId/send-firma-tariff
 * Envía el tarifario oficial de firma electrónica al WhatsApp del cliente.
 * Disponible para Mayra y las asistentes (no requiere ticket de chat).
 */
router.post('/taxpayers/:taxpayerId/send-firma-tariff', async (req: Request, res: Response): Promise<void> => {
  try {
    const taxpayerId = parseInt(req.params.taxpayerId as string, 10);
    if (isNaN(taxpayerId)) {
      res.status(400).json({ success: false, message: 'ID de empresa inválido.' });
      return;
    }

    const taxpayer = await prisma.taxpayer.findUnique({
      where: { id: taxpayerId },
      include: {
        clientOwner: { select: { fullName: true, whatsappPhone: true } },
      },
    });

    if (!taxpayer) {
      res.status(404).json({ success: false, message: 'Empresa no encontrada.' });
      return;
    }

    const phone = taxpayer.clientOwner.whatsappPhone?.trim();
    if (!phone) {
      res.status(400).json({
        success: false,
        message: 'El cliente no tiene un número de WhatsApp registrado en su ficha.',
      });
      return;
    }

    const firstName = taxpayer.clientOwner.fullName?.trim().split(/\s+/)[0] || '';
    const message =
      `${firstName ? `Hola ${firstName}, ` : 'Hola, '}le comparto el tarifario oficial de firma electrónica del Estudio Contable Mayra Castillo:\n\n` +
      `🔐 *Tarifario Oficial — Firma Electrónica (.p12)*\n` +
      `_Estudio Contable Mayra Castillo_\n\n` +
      `*Precios con IVA incluido:*\n` +
      `• 1 mes: $15\n` +
      `• 1 año: $21\n` +
      `• 2 años: $32\n` +
      `• 3 años: $47\n` +
      `• 4 años: $67\n\n` +
      `📍 *Oficina:* Calle Juan José Peña entre 10 de Agosto y José Antonio Eguiguren (Loja)\n` +
      `📞 *Teléfono:* 099 627 4187\n\n` +
      `_Requisitos Persona Natural: Foto de cédula ambos lados, selfie al mentón y correo._`;

    const result = await EvolutionApiService.sendTextMessage({ number: phone, text: message });
    if (!result.success) {
      res.status(502).json({
        success: false,
        message: result.error || 'No se pudo enviar el tarifario por WhatsApp.',
      });
      return;
    }

    res.json({
      success: true,
      message: `Tarifario enviado por WhatsApp a ${taxpayer.clientOwner.fullName}.`,
      phone,
    });
  } catch (error: any) {
    console.error('Error al enviar tarifario de firma:', error);
    res.status(500).json({ success: false, message: error.message || 'Error interno.' });
  }
});

/**
 * DELETE /api/clients/:id
 * Elimina un Cliente DueÃ±o y toda su informaciÃ³n en cascada (Empresas, RUCs, Documentos, Contabilidad, etc.)
 */
router.delete('/:id', requireRole(['ADMIN_MAYRA']), async (req: Request, res: Response): Promise<void> => {
  try {
    const id = parseInt(req.params.id as string, 10);
    if (isNaN(id)) {
      res.status(400).json({ success: false, message: 'ID invÃ¡lido.' });
      return;
    }

    const client = await prisma.clientOwner.findUnique({
      where: { id },
      include: {
        taxpayers: true,
      },
    });

    if (!client) {
      res.status(404).json({ success: false, message: 'Cliente no encontrado.' });
      return;
    }

    // Desvincular o limpiar ChatTickets asociados si los hubiere
    await prisma.chatTicket.updateMany({
      where: { clientOwnerId: id },
      data: { clientOwnerId: null },
    });

    // Eliminar el cliente dueÃ±o (Prisma y la BD eliminarÃ¡n en cascada taxpayers, ledger, documentos, etc.)
    await prisma.clientOwner.delete({
      where: { id },
    });

    res.json({
      success: true,
      message: `Cliente ${client.fullName} y toda su informaciÃ³n asociada han sido eliminados con Ã©xito.`,
    });
  } catch (error) {
    console.error('Error al eliminar cliente dueÃ±o:', error);
    res.status(500).json({ success: false, message: 'Error interno al eliminar el cliente.' });
  }
});

/**
 * DELETE /api/clients/taxpayers/:taxpayerId
 */
router.delete('/taxpayers/:taxpayerId', requireRole(['ADMIN_MAYRA']), async (req: Request, res: Response): Promise<void> => {
  try {
    const taxpayerId = parseInt(req.params.taxpayerId as string, 10);
    if (isNaN(taxpayerId)) {
      res.status(400).json({ success: false, message: 'ID invÃ¡lido.' });
      return;
    }

    await prisma.taxpayer.delete({
      where: { id: taxpayerId },
    });

    res.json({
      success: true,
      message: 'Empresa / RUC eliminado con Ã©xito.',
    });
  } catch (error) {
    console.error('Error al eliminar taxpayer:', error);
    res.status(500).json({ success: false, message: 'Error interno al eliminar.' });
  }
});

// ==========================================
// SERVICIOS PENDIENTES Y TARIFARIO POR DEFECTO
// ==========================================

const TARIFF_SETTING_KEY = 'defaultTariff';

const SERVICE_CHECK_DEFS = [
  { key: 'checkIess', label: 'IESS' },
  { key: 'checkSut', label: 'SUT' },
  { key: 'checkSalar', label: 'SALAR' },
  { key: 'checkIce', label: 'ICE' },
  { key: 'checkPatente', label: 'PATENTE' },
] as const;

/**
 * GET /api/clients/calendar/pending-services
 * Lista los clientes con cajas de servicio incompletas.
 * (Ruta con prefijo para no chocar con GET /:id)
 */
router.get('/calendar/pending-services', async (_req: Request, res: Response): Promise<void> => {
  try {
    const [taxpayers, tariffRow] = await Promise.all([
      prisma.taxpayer.findMany({
        where: { regimen: { not: 'INACTIVO_CERRADO' } },
        include: { clientOwner: { select: { id: true, fullName: true, whatsappPhone: true } } },
        orderBy: { razonSocial: 'asc' },
      }),
      prisma.appSetting.findUnique({ where: { key: TARIFF_SETTING_KEY } }),
    ]);

    const tariff = parsePriceMap(tariffRow?.value);
    const tariffCodes = Object.keys(tariff);

    const items = taxpayers.map((t: any) => {
      const prices = parsePriceMap(t.servicePrices);
      const missingChecks = SERVICE_CHECK_DEFS.filter((d) => !t[d.key]).map((d) => d.label);
      const missingMeta: string[] = [];
      if (!t.tipoRenta) missingMeta.push('TIPO_RENTA');
      if (!t.region) missingMeta.push('REGION');

      const priceCodes = Object.keys(prices);
      const missingTariff = tariffCodes.filter((c) => !prices[c]);
      const ready = Boolean(t.tipoRenta) && priceCodes.length > 0;

      return {
        id: t.id,
        razonSocial: t.razonSocial,
        ruc: t.ruc,
        regimen: t.regimen,
        clientName: t.clientOwner?.fullName || '',
        whatsappPhone: t.clientOwner?.whatsappPhone || '',
        checks: {
          checkIess: t.checkIess,
          checkSut: t.checkSut,
          checkSalar: t.checkSalar,
          checkIce: t.checkIce,
          checkPatente: t.checkPatente,
        },
        tipoRenta: t.tipoRenta || '',
        region: t.region || '',
        anexoFrecuencia: t.anexoFrecuencia || '',
        priceCount: priceCodes.length,
        missingChecks,
        missingMeta,
        missingTariff,
        ready,
      };
    });

    const summary = {
      total: items.length,
      ready: items.filter((i) => i.ready).length,
      pending: items.filter((i) => !i.ready).length,
      withoutPrices: items.filter((i) => i.priceCount === 0).length,
      withoutTipoRenta: items.filter((i) => !i.tipoRenta).length,
      missingByCheck: SERVICE_CHECK_DEFS.reduce((acc, d) => {
        acc[d.label] = items.filter((i) =>
          (i.checks as any)[d.key] === false
        ).length;
        return acc;
      }, {} as Record<string, number>),
      tariffCodes: tariffCodes.length,
    };

    res.json({ success: true, data: { summary, items } });
  } catch (error) {
    console.error('Error en pending-services:', error);
    res.status(500).json({ success: false, message: 'No se pudo calcular los servicios pendientes.' });
  }
});

/**
 * POST /api/clients/apply-default-tariff
 * Aplica el tarifario por defecto SOLO a los cÃ³digos que el cliente aÃºn no tiene.
 * No activa casillas ni cambia rÃ©gimen.
 */
router.post(
  '/apply-default-tariff',
  requireRole(['ADMIN_MAYRA']),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const row = await prisma.appSetting.findUnique({ where: { key: TARIFF_SETTING_KEY } });
      const tariff = parsePriceMap(row?.value);
      if (Object.keys(tariff).length === 0) {
        res.status(400).json({
          success: false,
          message: 'Primero configura el tarifario por defecto.',
        });
        return;
      }

      const ids: number[] | null = Array.isArray(req.body?.taxpayerIds)
        ? req.body.taxpayerIds.map((n: any) => Number(n)).filter((n: number) => Number.isFinite(n))
        : null;

      const taxpayers = await prisma.taxpayer.findMany({
        where: {
          regimen: { not: 'INACTIVO_CERRADO' },
          ...(ids && ids.length > 0 ? { id: { in: ids } } : {}),
        },
        select: { id: true, servicePrices: true },
      });

      let updated = 0;
      let skipped = 0;

      for (const t of taxpayers) {
        const current = parsePriceMap(t.servicePrices);
        const needsAny = Object.keys(tariff).some((code) => current[code] === undefined);
        if (!needsAny) {
          skipped++;
          continue;
        }
        const merged: Record<string, number> = { ...tariff, ...current };
        await prisma.taxpayer.update({
          where: { id: t.id },
          data: { servicePrices: JSON.stringify(merged) },
        });
        updated++;
      }

      res.json({
        success: true,
        message: `Tarifario aplicado a ${updated} cliente(s).`,
        data: { updated, skipped, codes: Object.keys(tariff).length },
      });
    } catch (error) {
      console.error('Error al aplicar tarifario:', error);
      res.status(500).json({ success: false, message: 'No se pudo aplicar el tarifario.' });
    }
  }
);

export default router;
