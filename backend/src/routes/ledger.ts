// backend/src/routes/ledger.ts
import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticateToken, requireRole } from '../middleware/auth';
import { PdfService } from '../services/PdfService';
import { EmailService } from '../services/EmailService';
import { WhatsAppOutboundService } from '../services/WhatsAppOutboundService';
import { BunnyStorageService } from '../services/BunnyStorageService';
import { BillingCron } from '../services/BillingCron';
import { calculateClientBalance } from '../utils/balanceUtils';
import { parseServiceArray, parsePriceMap } from '../utils/serviceSync';
import { EntryType, BankAccount } from '@prisma/client';

const router = Router();
router.use(authenticateToken);

/**
 * GET /api/ledger/banks-summary
 * Estadísticas para las 3 Burbujas de Bancos del Dashboard + Cartera Total.
 * Solo ADMIN_MAYRA y COBRADOR.
 */
router.get(
  '/banks-summary',
  requireRole(['ADMIN_MAYRA']),
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const now = new Date();
      const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

      // Todos los abonos del mes agrupados por banco
      const paymentsThisMonth = await prisma.ledgerEntry.findMany({
        where: {
          entryType: EntryType.ABONO_PAGO,
          entryDate: {
            gte: firstDayOfMonth,
          },
        },
      });

      let bancoPichincha = 0;
      let bancoDeLoja = 0;
      let cooperativaJep = 0;
      let efectivo = 0;
      let totalRecaudadoMes = 0;

      paymentsThisMonth.forEach((p) => {
        const val = Number(p.amount);
        totalRecaudadoMes += val;
        if (p.bankAccount === BankAccount.BANCO_PICHINCHA) bancoPichincha += val;
        else if (p.bankAccount === BankAccount.BANCO_DE_LOJA) bancoDeLoja += val;
        else if (p.bankAccount === BankAccount.COOPERATIVA_JEP) cooperativaJep += val;
        else if (p.bankAccount === BankAccount.EFECTIVO) efectivo += val;
      });

      // Cálculo del Saldo Total en Cartera Morosa (todos los tiempos)
      const allEntries = await prisma.ledgerEntry.findMany();
      let totalCarteraPendiente = 0;

      allEntries.forEach((e) => {
        const val = Number(e.amount);
        if (
          e.entryType === EntryType.CARGO_AUTOMATICO ||
          e.entryType === EntryType.CARGO_MANUAL ||
          e.entryType === EntryType.CARGO_COMISION_DEV
        ) {
          totalCarteraPendiente += val;
        } else if (
          e.entryType === EntryType.ABONO_PAGO ||
          e.entryType === EntryType.DESCUENTO_CRUCE
        ) {
          totalCarteraPendiente -= val;
        }
      });

      res.json({
        success: true,
        data: {
          totalRecaudadoMes: Number(totalRecaudadoMes.toFixed(2)),
          totalCarteraPendiente: Number(totalCarteraPendiente.toFixed(2)),
          banks: {
            pichincha: Number(bancoPichincha.toFixed(2)),
            loja: Number(bancoDeLoja.toFixed(2)),
            jep: Number(cooperativaJep.toFixed(2)),
            efectivo: Number(efectivo.toFixed(2)),
          },
        },
      });
    } catch (error) {
      console.error('Error al obtener balance bancario:', error);
      res.status(500).json({ success: false, message: 'Error interno al calcular bancos.' });
    }
  }
);

/**
 * POST /api/ledger/service-log
 * Registra la realización de un servicio (+1) por parte de asistentes o admin.
 *
 * - Busca el valor configurado del servicio (servicesBreakdown / servicePrices)
 *   sin que la asistente tenga que enviarlo ni verlo.
 * - Crea un cargo real en la cartera, para que el estado de cuenta de Mayra
 *   aumente.
 * - Si el servicio está en $0, registra el +1 con valor 0 y avisa que falta
 *   configurar el precio.
 */
function normalizeServiceConcept(value: string | null | undefined): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * La tabla LedgerEntry tiene un índice único por
 * (taxpayerId, periodText, entryType). Para permitir varios cargos manuales
 * del mismo servicio en el mismo mes, se agrega un sufijo humano (#2, #3...).
 * La UI muestra solo el período (ej. "Dic 2026"), así que el sufijo no se ve.
 */
async function ensureUniqueManualPeriod(
  taxpayerId: number | null,
  periodText: string | null,
  excludeEntryId?: number,
): Promise<string | null> {
  if (!taxpayerId || !periodText) return periodText;

  const base = String(periodText).trim();
  if (!base) return null;

  let candidate = base;
  let counter = 1;

  for (;;) {
    const existing = await prisma.ledgerEntry.findFirst({
      where: {
        taxpayerId,
        periodText: candidate,
        entryType: EntryType.CARGO_MANUAL,
        ...(excludeEntryId ? { id: { not: excludeEntryId } } : {}),
      },
      select: { id: true },
    });

    if (!existing) return candidate;

    counter += 1;
    candidate = `${base} #${counter}`;
  }
}

router.post(
  '/service-log',
  requireRole(['ADMIN_MAYRA', 'ASISTENTE']),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { clientOwnerId, taxpayerId, concept, code, periodText, entryDate } = req.body;
      if (!clientOwnerId || !concept) {
        res.status(400).json({ success: false, message: 'clientOwnerId y concept son obligatorios.' });
        return;
      }

      const parsedClientOwnerId = parseInt(clientOwnerId, 10);
      const parsedTaxpayerId = taxpayerId ? parseInt(taxpayerId, 10) : null;

      let taxpayer: {
        id: number;
        clientOwnerId: number;
        servicesBreakdown: string | null;
        servicePrices: string | null;
        autoBillAmount: any;
      } | null = null;

      if (parsedTaxpayerId) {
        taxpayer = await prisma.taxpayer.findUnique({
          where: { id: parsedTaxpayerId },
          select: {
            id: true,
            clientOwnerId: true,
            servicesBreakdown: true,
            servicePrices: true,
            autoBillAmount: true,
          },
        });
        if (!taxpayer || taxpayer.clientOwnerId !== parsedClientOwnerId) {
          res.status(400).json({
            success: false,
            message: 'La empresa indicada no pertenece a este cliente.',
          });
          return;
        }
      }

      // ── Buscar el valor del servicio sin exponerlo a la asistente ──────────
      const cleanCode = code ? String(code).trim() : '';
      const cleanConcept = normalizeServiceConcept(concept);

      // Facturación electrónica: precio fijo de $1 por cada factura emitida.
      // No depende de que el cliente tenga el servicio configurado.
      const FACTURACION_ELECTRONICA_PRICE = 1;
      const isFacturacionElectronica =
        cleanCode === 'FACTURACION_ELECTRONICA' ||
        cleanConcept === 'facturacion electronica' ||
        cleanConcept.includes('facturacion electronica');

      let unitPrice = 0;
      if (taxpayer) {
        const prices = parsePriceMap(taxpayer.servicePrices);
        const services = parseServiceArray(taxpayer.servicesBreakdown);

        if (cleanCode && Number(prices[cleanCode]) > 0) {
          unitPrice = Number(prices[cleanCode]);
        }

        if (!unitPrice && cleanCode) {
          const byCode = services.find(
            (s: any) => String(s?.code || '').trim() === cleanCode,
          );
          if (byCode && Number(byCode.monto) > 0) unitPrice = Number(byCode.monto);
        }

        if (!unitPrice) {
          const byConcept = services.find(
            (s: any) => normalizeServiceConcept(s?.concepto) === cleanConcept,
          );
          if (byConcept && Number(byConcept.monto) > 0) unitPrice = Number(byConcept.monto);
        }

        // Clientes antiguos: un solo honorario global.
        if (!unitPrice && services.length === 0 && Number(taxpayer.autoBillAmount) > 0) {
          unitPrice = Number(taxpayer.autoBillAmount);
        }
      }

      // Facturación electrónica siempre vale $1, sin importar la configuración.
      if (isFacturacionElectronica) {
        unitPrice = FACTURACION_ELECTRONICA_PRICE;
      }

      // El período se guarda limpio (ej. "2026-12"). Si el servicio se hace
      // varias veces en el mes, el helper agrega un sufijo interno (#2, #3)
      // para respetar el índice único; la UI muestra solo "Dic 2026".
      let finalPeriodText = periodText ? String(periodText).trim() : null;
      finalPeriodText = await ensureUniqueManualPeriod(parsedTaxpayerId, finalPeriodText);

      // Evitar doble cobro: si el mismo servicio ya fue cargado automáticamente
      // por una tarea completada en este período, no se duplica.
      const monthMatch = /^(\d{4})-(\d{2})$/.exec(finalPeriodText || '');
      if (parsedTaxpayerId && cleanCode && monthMatch) {
        const autoKey = `SVC-${parsedTaxpayerId}-${cleanCode}-${monthMatch[1]}-${monthMatch[2]}`;
        const existingAuto = await prisma.ledgerEntry.findFirst({
          where: {
            taxpayerId: parsedTaxpayerId,
            entryType: EntryType.CARGO_AUTOMATICO,
            periodText: autoKey,
          },
          select: { id: true },
        });
        if (existingAuto) {
          res.status(200).json({
            success: true,
            message:
              'Este servicio ya fue cargado automáticamente en este período. No se duplicó el cobro.',
            amountConfigured: true,
            duplicated: true,
            data: { id: existingAuto.id },
          });
          return;
        }
      }

      const created = await prisma.ledgerEntry.create({
        data: {
          clientOwnerId: parsedClientOwnerId,
          taxpayerId: parsedTaxpayerId,
          entryType: EntryType.CARGO_MANUAL,
          concept: String(concept).trim(),
          amount: unitPrice,
          periodText: finalPeriodText,
          entryDate: entryDate ? new Date(entryDate) : new Date(),
          createdById: req.user!.id,
        },
      });

      const amountConfigured = unitPrice > 0;

      // La respuesta NO incluye el monto: la asistente trabaja en modo ciego.
      res.status(201).json({
        success: true,
        message: amountConfigured
          ? 'Servicio registrado y cargado a la cartera del cliente.'
          : 'Servicio registrado. Mayra debe configurar el valor para cargarlo a la cartera.',
        amountConfigured,
        data: {
          id: created.id,
          concept: created.concept,
          periodText: created.periodText,
          entryDate: created.entryDate,
          entryType: created.entryType,
          taxpayerId: created.taxpayerId,
        },
      });
    } catch (error) {
      console.error('Error en POST /api/ledger/service-log:', error);
      res.status(500).json({ success: false, message: 'Error al registrar servicio realizado.' });
    }
  }
);

/**
 * POST /api/ledger/charge
 * Registra un Cargo Manual en la bolsa de deuda del cliente.
 */
router.post(
  '/charge',
  requireRole(['ADMIN_MAYRA']),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { clientOwnerId, taxpayerId, concept, amount, periodText, recurringFreq } = req.body;

      if (!clientOwnerId || !concept || amount === undefined) {
        res.status(400).json({
          success: false,
          message: 'Faltan campos obligatorios (clientOwnerId, concept, amount).',
        });
        return;
      }

      const numAmount = Number(amount);
      if (isNaN(numAmount) || numAmount <= 0) {
        res.status(400).json({ success: false, message: 'El monto debe ser mayor a 0.' });
        return;
      }

      // Calcular nextChargeDate según la frecuencia de recurrencia
      let nextChargeDate: Date | null = null;
      const validFreqs = ['MENSUAL', 'SEMESTRAL', 'ANUAL'];
      const freq = recurringFreq && validFreqs.includes(recurringFreq) ? recurringFreq : null;
      if (freq) {
        const base = new Date();
        if (freq === 'MENSUAL') base.setMonth(base.getMonth() + 1);
        else if (freq === 'SEMESTRAL') base.setMonth(base.getMonth() + 6);
        else if (freq === 'ANUAL') base.setFullYear(base.getFullYear() + 1);
        nextChargeDate = base;
      }

      const parsedTaxpayerId = taxpayerId ? parseInt(taxpayerId, 10) : null;
      let finalPeriodText = periodText ? String(periodText).trim() : null;
      finalPeriodText = await ensureUniqueManualPeriod(parsedTaxpayerId, finalPeriodText);

      const entry = await prisma.ledgerEntry.create({
        data: {
          clientOwnerId: parseInt(clientOwnerId, 10),
          taxpayerId: parsedTaxpayerId,
          entryType: EntryType.CARGO_MANUAL,
          concept: concept.trim(),
          amount: numAmount,
          periodText: finalPeriodText,
          bankAccount: BankAccount.NO_APLICA,
          createdById: req.user!.id,
          recurringFreq: freq,
          nextChargeDate,
        },
      });

      res.status(201).json({
        success: true,
        message: 'Cargo registrado con éxito en la cuenta corriente.',
        data: entry,
      });
    } catch (error) {
      console.error('Error al registrar cargo:', error);
      res.status(500).json({ success: false, message: 'Error al registrar el cargo.' });
    }
  }
);

/**
 * PATCH /api/ledger/entry/:id
 * Permite a Mayra corregir un cargo manual (concepto, monto, período o fecha).
 */
router.patch(
  '/entry/:id',
  requireRole(['ADMIN_MAYRA']),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = parseInt(req.params.id as string, 10);
      if (isNaN(id)) {
        res.status(400).json({ success: false, message: 'ID de cargo inválido.' });
        return;
      }

      const entry = await prisma.ledgerEntry.findUnique({ where: { id } });
      if (!entry) {
        res.status(404).json({ success: false, message: 'Cargo no encontrado.' });
        return;
      }

      if (entry.entryType !== EntryType.CARGO_MANUAL) {
        res.status(400).json({
          success: false,
          message: 'Solo se pueden editar cargos manuales.',
        });
        return;
      }

      const { concept, amount, periodText, entryDate } = req.body;
      const data: any = {};

      if (concept !== undefined) {
        const cleanConcept = String(concept || '').trim();
        if (!cleanConcept) {
          res.status(400).json({ success: false, message: 'El concepto no puede estar vacío.' });
          return;
        }
        data.concept = cleanConcept;
      }

      if (amount !== undefined) {
        const numAmount = Number(amount);
        if (!Number.isFinite(numAmount) || numAmount < 0) {
          res.status(400).json({ success: false, message: 'El monto debe ser mayor o igual a 0.' });
          return;
        }
        data.amount = numAmount;
      }

      if (periodText !== undefined) {
        const cleanPeriod = periodText ? String(periodText).trim() : null;
        data.periodText = await ensureUniqueManualPeriod(entry.taxpayerId, cleanPeriod, entry.id);
      }

      if (entryDate !== undefined) {
        const parsedDate = entryDate ? new Date(entryDate) : new Date();
        if (Number.isNaN(parsedDate.getTime())) {
          res.status(400).json({ success: false, message: 'Fecha inválida.' });
          return;
        }
        data.entryDate = parsedDate;
      }

      const updated = await prisma.ledgerEntry.update({
        where: { id },
        data,
      });

      res.json({
        success: true,
        message: 'Cargo actualizado correctamente.',
        data: updated,
      });
    } catch (error) {
      console.error('Error al editar cargo manual:', error);
      res.status(500).json({ success: false, message: 'Error interno al editar el cargo.' });
    }
  },
);

/**
 * DELETE /api/ledger/entry/:id
 * Elimina un cargo registrado por error en la cuenta corriente.
 * Solo ADMIN_MAYRA. Las comisiones de Devolución de IVA deben anularse desde
 * su propio módulo para mantener sincronizado el registro del trámite.
 */
router.delete(
  '/entry/:id',
  requireRole(['ADMIN_MAYRA']),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = parseInt(req.params.id as string, 10);
      if (isNaN(id)) {
        res.status(400).json({ success: false, message: 'ID de cargo inválido.' });
        return;
      }

      const entry = await prisma.ledgerEntry.findUnique({ where: { id } });
      if (!entry) {
        res.status(404).json({ success: false, message: 'Cargo no encontrado.' });
        return;
      }

      if (entry.entryType === EntryType.CARGO_COMISION_DEV) {
        res.status(400).json({
          success: false,
          message:
            'Para anular una comisión de Devolución de IVA usá el módulo de Devolución de IVA.',
        });
        return;
      }

      if (
        entry.entryType !== EntryType.CARGO_MANUAL &&
        entry.entryType !== EntryType.CARGO_AUTOMATICO
      ) {
        res.status(400).json({
          success: false,
          message: 'Solo se pueden eliminar cargos de la cuenta corriente.',
        });
        return;
      }

      await prisma.ledgerEntry.delete({ where: { id } });

      res.json({
        success: true,
        message: 'Cargo eliminado correctamente de la cuenta corriente.',
        data: { id },
      });
    } catch (error) {
      console.error('Error al eliminar cargo:', error);
      res.status(500).json({ success: false, message: 'Error interno al eliminar el cargo.' });
    }
  },
);

/**
 * POST /api/ledger/payment
 * Registra un Abono/Pago clasificado con uno de los 3 Bancos obligatorios.
 */
router.post(
  '/payment',
  requireRole(['ADMIN_MAYRA']),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { clientOwnerId, amount, bankAccount, concept, receiptUrl } = req.body;

      if (!clientOwnerId || !amount || !bankAccount) {
        res.status(400).json({
          success: false,
          message: 'Faltan campos obligatorios (clientOwnerId, amount, bankAccount).',
        });
        return;
      }

      const numAmount = Number(amount);
      if (isNaN(numAmount) || numAmount <= 0) {
        res.status(400).json({ success: false, message: 'El monto del abono debe ser mayor a 0.' });
        return;
      }

      const validAccounts: BankAccount[] = [
        BankAccount.BANCO_PICHINCHA,
        BankAccount.BANCO_DE_LOJA,
        BankAccount.COOPERATIVA_JEP,
        BankAccount.EFECTIVO,
        BankAccount.CRUCE_CUENTAS,
      ];

      if (!validAccounts.includes(bankAccount)) {
        res.status(400).json({
          success: false,
          message: 'Cuenta bancaria o destino de pago inválido.',
        });
        return;
      }

      const entry = await prisma.ledgerEntry.create({
        data: {
          clientOwnerId: parseInt(clientOwnerId, 10),
          entryType: EntryType.ABONO_PAGO,
          concept: concept ? concept.trim() : `Abono a cuenta ${bankAccount.replace(/_/g, ' ')}`,
          amount: numAmount,
          bankAccount,
          receiptUrl: receiptUrl || null,
          createdById: req.user!.id,
        },
      });

      res.status(201).json({
        success: true,
        message: 'Abono registrado con éxito y acreditado a la cuenta bancaria.',
        data: entry,
      });
    } catch (error) {
      console.error('Error al registrar abono:', error);
      res.status(500).json({ success: false, message: 'Error al registrar el abono.' });
    }
  }
);

/**
 * POST /api/ledger/dev-iva
 * Modo Ciego para Devolución de IVA 3ra Edad.
 * Accesible tanto por ASISTENTE como por ADMIN_MAYRA.
 * La asistente ingresa únicamente lo solicitado al SRI ($).
 * El backend calcula la comisión en silencio y añade el cargo.
 */
router.post('/dev-iva', async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      taxpayerId,
      periodYear,
      periodMonth,
      requestedAmount,
      customCommissionPct,
      customCommissionAmount,
    } = req.body;

    if (!taxpayerId || !periodYear || !periodMonth || requestedAmount === undefined) {
      res.status(400).json({
        success: false,
        message: 'Faltan campos obligatorios (taxpayerId, periodYear, periodMonth, requestedAmount).',
      });
      return;
    }

    const numRequested = Number(requestedAmount);
    if (isNaN(numRequested) || numRequested <= 0) {
      res.status(400).json({ success: false, message: 'El monto solicitado debe ser mayor a 0.' });
      return;
    }

    const parsedTaxpayerId = parseInt(taxpayerId, 10);
    const parsedYear = parseInt(periodYear, 10);
    const parsedMonth = parseInt(periodMonth, 10);

    const taxpayer = await prisma.taxpayer.findUnique({
      where: { id: parsedTaxpayerId },
      include: { clientOwner: true },
    });

    if (!taxpayer) {
      res.status(404).json({ success: false, message: 'Empresa o contribuyente no encontrado.' });
      return;
    }

    // Validar duplicado exacto para el mismo contribuyente y período
    const existingRecord = await prisma.devIvaRecord.findFirst({
      where: {
        taxpayerId: parsedTaxpayerId,
        periodYear: parsedYear,
        periodMonth: parsedMonth,
      },
    });

    if (existingRecord) {
      res.status(409).json({
        success: false,
        message: `Ya existe una solicitud de devolución de IVA registrada para el período ${parsedMonth}/${parsedYear}.`,
      });
      return;
    }

    const isAssistant = req.user?.role === 'ASISTENTE';
    let commissionPct = Number(taxpayer.devIvaPercent || 10.0);
    let commissionTotal = Number(((numRequested * commissionPct) / 100).toFixed(2));

    if (!isAssistant) {
      if (customCommissionAmount !== undefined && customCommissionAmount !== null && !isNaN(Number(customCommissionAmount)) && Number(customCommissionAmount) >= 0) {
        commissionTotal = Number(Number(customCommissionAmount).toFixed(2));
        commissionPct = numRequested > 0 ? Number(((commissionTotal / numRequested) * 100).toFixed(2)) : 0;
      } else if (customCommissionPct !== undefined && customCommissionPct !== null && !isNaN(Number(customCommissionPct)) && Number(customCommissionPct) >= 0) {
        commissionPct = Number(customCommissionPct);
        commissionTotal = Number(((numRequested * commissionPct) / 100).toFixed(2));
      }
    }
    const periodText = `${parsedYear}-${String(parsedMonth).padStart(2, '0')}`;

    // Ejecutar en transacción atómica: DevIvaRecord + LedgerEntry (CARGO_COMISION_DEV)
    const { record } = await prisma.$transaction(async (tx) => {
      const newRec = await tx.devIvaRecord.create({
        data: {
          taxpayerId: taxpayer.id,
          periodYear: parsedYear,
          periodMonth: parsedMonth,
          requestedAmount: numRequested,
          commissionPct,
          commissionTotal,
        },
      });

      await tx.ledgerEntry.create({
        data: {
          clientOwnerId: taxpayer.clientOwnerId,
          taxpayerId: taxpayer.id,
          entryType: EntryType.CARGO_COMISION_DEV,
          concept: `Comisión Dev. IVA ${parsedMonth}/${parsedYear} - ${taxpayer.razonSocial}`,
          periodText,
          amount: commissionTotal,
          bankAccount: BankAccount.NO_APLICA,
          createdById: req.user!.id,
        },
      });

      return { record: newRec };
    });

    res.status(201).json({
      success: true,
      message: 'Devolución de IVA registrada y procesada con éxito.',
      data: isAssistant
        ? {
            id: record.id,
            taxpayerId: record.taxpayerId,
            periodYear: record.periodYear,
            periodMonth: record.periodMonth,
            requestedAmount: record.requestedAmount,
            status: 'PROCESADO_Y_REGISTRADO',
          }
        : record,
    });
  } catch (error: any) {
    console.error('Error al procesar devolución de IVA:', error);
    res.status(500).json({ success: false, message: error.message || 'Error interno al procesar la devolución de IVA.' });
  }
});

/**
 * GET /api/ledger/dev-iva/:taxpayerId
 * Lista el historial de devoluciones de IVA de un contribuyente.
 * Sanitizado por rol (Modo Ciego para ASISTENTE).
 */
router.get('/dev-iva/:taxpayerId', async (req: Request, res: Response): Promise<void> => {
  try {
    const taxpayerId = parseInt(req.params.taxpayerId as string, 10);
    if (isNaN(taxpayerId)) {
      res.status(400).json({ success: false, message: 'ID de contribuyente inválido.' });
      return;
    }

    const isAssistant = req.user?.role === 'ASISTENTE';

    const records = await prisma.devIvaRecord.findMany({
      where: { taxpayerId },
      orderBy: [
        { periodYear: 'desc' },
        { periodMonth: 'desc' },
        { createdAt: 'desc' },
      ],
    });

    const sanitized = records.map((r) => {
      if (isAssistant) {
        return {
          id: r.id,
          taxpayerId: r.taxpayerId,
          periodYear: r.periodYear,
          periodMonth: r.periodMonth,
          requestedAmount: Number(r.requestedAmount),
          status: 'REGISTRADO_SRI',
          createdAt: r.createdAt,
        };
      }
      return {
        id: r.id,
        taxpayerId: r.taxpayerId,
        periodYear: r.periodYear,
        periodMonth: r.periodMonth,
        requestedAmount: Number(r.requestedAmount),
        commissionPct: Number(r.commissionPct),
        commissionTotal: Number(r.commissionTotal),
        createdAt: r.createdAt,
      };
    });

    res.json({
      success: true,
      count: sanitized.length,
      data: sanitized,
    });
  } catch (error: any) {
    console.error('Error al listar devoluciones de IVA:', error);
    res.status(500).json({ success: false, message: 'Error al consultar historial de devoluciones.' });
  }
});

/**
 * DELETE /api/ledger/dev-iva/:id
 * Anula un trámite de devolución de IVA y extorna el cargo de cuenta corriente.
 * Solo ADMIN_MAYRA.
 */
router.delete(
  '/dev-iva/:id',
  requireRole(['ADMIN_MAYRA']),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = parseInt(req.params.id as string, 10);
      if (isNaN(id)) {
        res.status(400).json({ success: false, message: 'ID inválido.' });
        return;
      }

      const record = await prisma.devIvaRecord.findUnique({
        where: { id },
        include: { taxpayer: true },
      });

      if (!record) {
        res.status(404).json({ success: false, message: 'Registro de devolución no encontrado.' });
        return;
      }

      const periodText = `${record.periodYear}-${String(record.periodMonth).padStart(2, '0')}`;

      await prisma.$transaction(async (tx) => {
        await tx.devIvaRecord.delete({ where: { id } });

        await tx.ledgerEntry.deleteMany({
          where: {
            taxpayerId: record.taxpayerId,
            periodText,
            entryType: EntryType.CARGO_COMISION_DEV,
          },
        });
      });

      res.json({
        success: true,
        message: `Devolución del período ${record.periodMonth}/${record.periodYear} anulada y cargo extornado con éxito.`,
      });
    } catch (error: any) {
      console.error('Error al anular devolución de IVA:', error);
      res.status(500).json({ success: false, message: 'Error al anular la devolución de IVA.' });
    }
  }
);

/**
 * GET /api/ledger/statement-pdf/:clientOwnerId
 * Genera y descarga el PDF de Estado de Cuenta Consolidado.
 */
router.get(
  '/statement-pdf/:clientOwnerId',
  requireRole(['ADMIN_MAYRA']),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const clientOwnerId = parseInt(req.params.clientOwnerId as string, 10);
      if (isNaN(clientOwnerId)) {
        res.status(400).json({ success: false, message: 'ID de cliente inválido.' });
        return;
      }

      const client = await prisma.clientOwner.findUnique({
        where: { id: clientOwnerId },
        select: { id: true, fullName: true },
      });

      if (!client) {
        res.status(404).json({ success: false, message: 'Cliente no encontrado.' });
        return;
      }

      const pdfBuffer = await PdfService.generateStatement(clientOwnerId);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="Estado_Cuenta_${client.fullName.replace(/\s+/g, '_')}.pdf"`
      );
      res.send(pdfBuffer);
    } catch (error) {
      console.error('Error al generar PDF de estado de cuenta:', error);
      res.status(500).json({ success: false, message: 'Error interno al generar el PDF.' });
    }
  }
);

/**
 * POST /api/ledger/send-statement/:clientOwnerId
 * Envía el PDF de Estado de Cuenta Consolidado en 1 clic por Correo o WhatsApp.
 */
router.post(
  '/send-statement/:clientOwnerId',
  requireRole(['ADMIN_MAYRA']),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const clientOwnerId = parseInt(req.params.clientOwnerId as string, 10);
      const { channel, email, phone } = req.body as {
        channel: 'EMAIL' | 'WHATSAPP';
        email?: string;
        phone?: string;
      };

      if (isNaN(clientOwnerId)) {
        res.status(400).json({ success: false, message: 'ID de cliente inválido.' });
        return;
      }
      if (channel !== 'EMAIL' && channel !== 'WHATSAPP') {
        res.status(400).json({ success: false, message: 'Canal inválido. Use EMAIL o WHATSAPP.' });
        return;
      }

      const client = await prisma.clientOwner.findUnique({
        where: { id: clientOwnerId },
        include: {
          taxpayers: true,
          ledgerEntries: { orderBy: { entryDate: 'asc' } },
        },
      });

      if (!client) {
        res.status(404).json({ success: false, message: 'Cliente no encontrado.' });
        return;
      }

      const totalBalance = calculateClientBalance(client.ledgerEntries);

      const pdfBuffer = await PdfService.generateStatement(clientOwnerId);

      const fileName = `Estado_Cuenta_${client.fullName.replace(/[^a-zA-Z0-9_-]/g, '_')}_${Date.now()}.pdf`;

      if (channel === 'EMAIL') {
        const targetEmail = email?.trim() || client.email || client.taxpayers[0]?.email;
        if (!targetEmail) {
          res.status(400).json({
            success: false,
            message: 'Este cliente no tiene un correo electrónico registrado.',
          });
          return;
        }

        const html = EmailService.getDocumentDeliveryHtml({
          clientName: client.fullName,
          documentTitle: `Estado de Cuenta Consolidado (Saldo pendiente: $${totalBalance.toFixed(2)})`,
          notes: 'Adjuntamos el detalle actualizado de trabajos realizados, cargos y abonos registrados en el Estudio Contable.',
        });

        const mailRes = await EmailService.sendEmail({
          to: targetEmail,
          subject: `Estado de Cuenta - ${client.fullName} | Estudio Contable Mayra Castillo`,
          html,
          attachments: [{ filename: fileName, content: pdfBuffer, contentType: 'application/pdf' }],
        });

        if (!mailRes.success) {
          res.status(500).json({ success: false, message: mailRes.error || 'Error enviando correo.' });
          return;
        }

        res.json({ success: true, message: `Estado de cuenta enviado por correo a ${targetEmail}.` });
        return;
      }

      // WHATSAPP
      const targetPhone = (phone?.trim() || client.whatsappPhone || '').replace(/\D/g, '');
      if (!targetPhone || client.whatsappPhone.startsWith('PENDING_')) {
        res.status(400).json({
          success: false,
          message: 'Este cliente aún no tiene un número de WhatsApp real registrado.',
        });
        return;
      }

      let mediaUrl: string | undefined;
      let base64: string | undefined;
      try {
        const uploadRes = await BunnyStorageService.uploadFile({
          ruc: client.taxpayers[0]?.ruc || String(client.id),
          year: new Date().getFullYear(),
          category: 'ESTADO_CUENTA',
          fileName,
          fileBuffer: pdfBuffer,
          contentType: 'application/pdf',
        });
        mediaUrl = `${uploadRes.bunnyUrl}?v=${Date.now()}`;
      } catch (bunnyErr) {
        console.warn('[send-statement] BunnyStorage falló, enviando PDF en base64:', bunnyErr);
        base64 = pdfBuffer.toString('base64');
      }

      const caption = `📄 *Estado de Cuenta — Estudio Contable Mayra Castillo*\nEstimado(a) *${client.fullName}*, adjuntamos el detalle de sus servicios y abonos.\n💰 *Saldo pendiente actual:* $${totalBalance.toFixed(2)}`;
      const waRes = await WhatsAppOutboundService.sendMedia({
        phone: targetPhone,
        mediaUrl,
        base64,
        fileName,
        caption,
        mediaType: 'document',
      });

      if (!waRes.success) {
        res.status(500).json({ success: false, message: waRes.error || 'Error enviando por WhatsApp (¿sesión desconectada?).' });
        return;
      }

      res.json({ success: true, message: `Estado de cuenta enviado por WhatsApp a ${targetPhone}.` });
    } catch (error: any) {
      console.error('Error enviando estado de cuenta:', error);
      res.status(500).json({ success: false, message: error.message || 'Error interno al enviar estado de cuenta.' });
    }
  }
);

/**
 * POST /api/ledger/cron-trigger
 * Disparador manual para probar el ciclo de facturación automática del mes actual.
 */
router.post(
  '/cron-trigger',
  requireRole(['ADMIN_MAYRA']),
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const result = await BillingCron.executeBillingRun();
      res.json({
        success: true,
        message: 'Ciclo de facturación automática ejecutado con éxito.',
        data: result,
      });
    } catch (error) {
      console.error('Error al ejecutar cron manual:', error);
      res.status(500).json({ success: false, message: 'Error al ejecutar facturación automática.' });
    }
  }
);

/**
 * POST /api/ledger/trigger-collection
 * Disparador manual de cobranza masiva WhatsApp (PDF estado de cuenta a todos con saldo > $0).
 * Accesible desde el botón "Disparar Cobranza Mensual WhatsApp" del Dashboard.
 */
router.post(
  '/trigger-collection',
  requireRole(['ADMIN_MAYRA']),
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const result = await BillingCron.executeCollectionRun();
      res.json({
        success: true,
        message: `Cobranza masiva encolada: ${result.enqueued} estados de cuenta ingresados a la cola anti-baneo.`,
        data: result,
      });
    } catch (error) {
      console.error('Error al ejecutar cobranza masiva:', error);
      res.status(500).json({ success: false, message: 'Error al ejecutar cobranza masiva.' });
    }
  }
);

/**
 * GET /api/ledger/top-debtors
 * Retorna los 5 clientes con mayor saldo pendiente acumulado (> $0)
 */
router.get(
  '/top-debtors',
  requireRole(['ADMIN_MAYRA']),
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const clients = await prisma.clientOwner.findMany({
        include: {
          taxpayers: {
            select: { id: true, razonSocial: true, ruc: true },
          },
          ledgerEntries: {
            orderBy: { entryDate: 'desc' },
          },
        },
      });

      const debtorsList = clients
        .map((client) => {
          const saldoPendiente = calculateClientBalance(client.ledgerEntries);
          if (saldoPendiente <= 0) return null;

          // Totales brutos
          const CARGOS: string[] = [EntryType.CARGO_AUTOMATICO, EntryType.CARGO_MANUAL, EntryType.CARGO_COMISION_DEV];
          const ABONOS: string[] = [EntryType.ABONO_PAGO, EntryType.DESCUENTO_CRUCE];
          const totalCargos = client.ledgerEntries
            .filter((e) => CARGOS.includes(e.entryType))
            .reduce((acc, e) => acc + Number(e.amount), 0);
          const totalAbonos = client.ledgerEntries
            .filter((e) => ABONOS.includes(e.entryType))
            .reduce((acc, e) => acc + Number(e.amount), 0);

          // Último abono
          const lastPaymentEntry = client.ledgerEntries.find(
            (e) => e.entryType === EntryType.ABONO_PAGO
          );

          // Días de antigüedad del cargo más antiguo impago
          const oldestCharge = client.ledgerEntries
            .filter((e) => e.entryType !== EntryType.ABONO_PAGO)
            .sort((a, b) => a.entryDate.getTime() - b.entryDate.getTime())[0];

          let daysOverdue = 0;
          if (oldestCharge) {
            const diffTime = Math.abs(Date.now() - oldestCharge.entryDate.getTime());
            daysOverdue = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
          }

          return {
            clientId: client.id,
            clientName: client.fullName,
            whatsappPhone: client.whatsappPhone,
            empresas: client.taxpayers.map((t) => t.razonSocial).join(', '),
            saldoPendiente,
            totalCargos: Number(totalCargos.toFixed(2)),
            totalAbonos: Number(totalAbonos.toFixed(2)),
            daysOverdue,
            lastPayment: lastPaymentEntry ? lastPaymentEntry.entryDate.toISOString() : null,
          };
        })
        .filter((d): d is NonNullable<typeof d> => d !== null)
        .sort((a, b) => b.saldoPendiente - a.saldoPendiente)
        .slice(0, 5);

      res.json({
        success: true,
        debtors: debtorsList,
      });
    } catch (error) {
      console.error('Error al obtener top debtors:', error);
      res.status(500).json({ success: false, message: 'Error al obtener deudores principales.' });
    }
  }
);

/**
 * GET /api/ledger/promises-today
 * Promesas de pago que vencen hoy o están vencidas/pendientes,
 * junto con tickets de GERENCIAL_MAYRA y documentos subidos hoy.
 */
router.get(
  '/promises-today',
  requireRole(['ADMIN_MAYRA']),
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);

      const endOfToday = new Date();
      endOfToday.setHours(23, 59, 59, 999);

      // 1. Promesas de pago pendientes o vencidas con fecha <= hoy.
      //    Las VENCIDAS se muestran para que el cobrador haga seguimiento manual.
      const promises = await prisma.paymentPromise.findMany({
        where: {
          status: { in: ['PENDIENTE', 'VENCIDA'] },
          promisedDate: {
            lte: endOfToday,
          },
        },
        include: {
          clientOwner: {
            select: { id: true, fullName: true, whatsappPhone: true },
          },
        },
        orderBy: { promisedDate: 'asc' },
      });

      // 2. Tickets en cola GERENCIAL_MAYRA abiertos
      const gerencialTicketsCount = await prisma.chatTicket.count({
        where: {
          queueType: 'GERENCIAL_MAYRA',
          status: 'ABIERTO',
        },
      });

      // 3. Documentos subidos hoy por el equipo
      const docsTodayCount = await prisma.document.count({
        where: {
          createdAt: {
            gte: startOfToday,
          },
        },
      });

      res.json({
        success: true,
        data: {
          promises: promises.map((p) => ({
            id: p.id,
            clientId: p.clientOwner.id,
            clientName: p.clientOwner.fullName,
            whatsappPhone: p.clientOwner.whatsappPhone,
            amount: p.promisedAmount ? Number(p.promisedAmount) : 0,
            promisedDate: p.promisedDate,
            notes: p.notes,
            status: p.status,
            isToday: p.promisedDate >= startOfToday && p.promisedDate <= endOfToday,
            isOverdue: p.status === 'VENCIDA' || p.promisedDate < startOfToday,
          })),
          gerencialTicketsCount,
          docsTodayCount,
        },
      });
    } catch (error) {
      console.error('Error al obtener promesas y atención de Mayra:', error);
      res.status(500).json({ success: false, message: 'Error interno.' });
    }
  }
);

/**
 * PATCH /api/ledger/promises/:id/status
 * Actualizar estado de una promesa de pago (CUMPLIDA / CANCELADA)
 */
router.patch(
  '/promises/:id/status',
  requireRole(['ADMIN_MAYRA']),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const promiseId = parseInt(req.params.id as string, 10);
      const { status } = req.body;

      if (!status || !['CUMPLIDA', 'CANCELADA', 'PENDIENTE', 'INCUMPLIDA', 'VENCIDA'].includes(status)) {
        res.status(400).json({ success: false, message: 'Estado inválido.' });
        return;
      }

      const updated = await prisma.paymentPromise.update({
        where: { id: promiseId },
        data: { status },
      });

      res.json({ success: true, data: updated });
    } catch (error) {
      console.error('Error al actualizar promesa:', error);
      res.status(500).json({ success: false, message: 'Error al actualizar promesa.' });
    }
  }
);

/**
 * GET /api/ledger/debtors-count
 * Cuenta cuántos clientes tienen saldo > 0 para el modal de confirmación de cobranza
 */
router.get(
  '/debtors-count',
  requireRole(['ADMIN_MAYRA']),
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const clients = await prisma.clientOwner.findMany({
        include: {
          ledgerEntries: true,
        },
      });

      let count = 0;
      let totalDebt = 0;

      for (const client of clients) {
        const saldo = calculateClientBalance(client.ledgerEntries);
        if (saldo > 0) {
          count++;
          totalDebt += saldo;
        }
      }

      res.json({
        success: true,
        count,
        totalDebt: Math.round(totalDebt * 100) / 100,
      });
    } catch (error) {
      console.error('Error al contar deudores:', error);
      res.status(500).json({ success: false, message: 'Error al contar deudores.' });
    }
  }
);

export default router;

