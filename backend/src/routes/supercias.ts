// backend/src/routes/supercias.ts
import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticateToken, requireRole } from '../middleware/auth';
import {
  SuperciasService,
  SuperciasDocumentType,
  SuperciasFormData,
} from '../services/SuperciasService';
import { SuperciasPlanService } from '../services/SuperciasPlanService';
import { BunnyStorageService } from '../services/BunnyStorageService';
import { BillingCron } from '../services/BillingCron';
import { DocCategory } from '@prisma/client';

const router = Router();
router.use(authenticateToken);

const missingTableWarnings = new Set<string>();

function logSuperciasDbWarning(error: any, table: string, message: string): void {
  if (error?.code === 'P2021') {
    if (!missingTableWarnings.has(table)) {
      missingTableWarnings.add(table);
      console.warn(`⚠️ ${message} (la tabla ${table} aún no existe; se creará con prisma db push).`);
    }
    return;
  }
  console.error(message, error);
}

/**
 * GET /api/supercias/plan-cuentas
 * Devuelve el Plan de Cuentas general cargado desde el Excel de Mayra.
 * Si la tabla todavía no existe (por ejemplo, antes de `prisma db push`),
 * entrega el JSON base para que la pantalla siga funcionando.
 */
router.get('/plan-cuentas', async (_req: Request, res: Response): Promise<void> => {
  let accounts: any[] = [];

  try {
    accounts = await prisma.chartAccount.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }],
    });

    if (accounts.length === 0) {
      await SuperciasPlanService.ensureSeeded();
      accounts = await prisma.chartAccount.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }],
      });
    }
  } catch (error) {
    logSuperciasDbWarning(
      error,
      'ChartAccount',
      'No se pudo consultar el Plan de Cuentas; se usa el Plan de Cuentas estático',
    );
  }

  if (accounts.length === 0) {
    accounts = SuperciasPlanService.getStaticPlan();
  }

  if (accounts.length === 0) {
    res.status(500).json({ success: false, message: 'No se pudo cargar el Plan de Cuentas.' });
    return;
  }

  res.json({ success: true, count: accounts.length, data: accounts });
});

function toNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => String(v || '').trim()).filter(Boolean);
}

function normalizeData(raw: any): SuperciasFormData {
  const accounts = Array.isArray(raw.accounts)
    ? raw.accounts
        .map((a: any) => ({
          code: a?.code ? String(a.code) : undefined,
          name: String(a?.name || '').trim(),
          detail: a?.detail ? String(a.detail) : undefined,
          amount: toNumber(a?.amount),
          note: a?.note ? String(a.note) : undefined,
        }))
        .filter((a: any) => a.name)
    : [];

  const partners = Array.isArray(raw.partners)
    ? raw.partners
        .map((p: any) => ({
          name: String(p?.name || '').trim(),
          cedula: p?.cedula ? String(p.cedula).trim() : undefined,
          percentage: p?.percentage !== undefined ? toNumber(p.percentage) : undefined,
          capital: p?.capital !== undefined ? toNumber(p.capital) : undefined,
          shares: p?.shares !== undefined ? toNumber(p.shares) : undefined,
        }))
        .filter((p: any) => p.name)
    : [];

  return {
    companyName: String(raw.companyName || '').trim(),
    ruc: String(raw.ruc || '').trim(),
    year: toNumber(raw.year, new Date().getFullYear()),
    capital: toNumber(raw.capital),
    bancos: toNumber(raw.bancos),
    utilidadPerdida: toNumber(raw.utilidadPerdida),
    resultado:
      raw.resultado === 'UTILIDAD' || raw.resultado === 'PERDIDA' ? raw.resultado : undefined,
    gerenteName: String(raw.gerenteName || '').trim(),
    presidenteName: raw.presidenteName ? String(raw.presidenteName).trim() : undefined,
    secretaryName: raw.secretaryName ? String(raw.secretaryName).trim() : undefined,
    city: raw.city ? String(raw.city).trim() : undefined,
    province: raw.province ? String(raw.province).trim() : undefined,
    address: raw.address ? String(raw.address).trim() : undefined,
    actaDate: raw.actaDate ? String(raw.actaDate) : undefined,
    horaInicio: raw.horaInicio ? String(raw.horaInicio) : undefined,
    horaFin: raw.horaFin ? String(raw.horaFin) : undefined,
    fechaCorte: raw.fechaCorte ? String(raw.fechaCorte) : undefined,
    tipoActa:
      raw.tipoActa === 'DISOLUCION' || raw.tipoActa === 'APROBACION'
        ? raw.tipoActa
        : undefined,
    objetoSocial: raw.objetoSocial ? String(raw.objetoSocial) : undefined,
    fechaConstitucion: raw.fechaConstitucion ? String(raw.fechaConstitucion) : undefined,
    expediente: raw.expediente ? String(raw.expediente) : undefined,
    ciudadConstitucion: raw.ciudadConstitucion ? String(raw.ciudadConstitucion).trim() : undefined,
    partners,
    agenda: toStringArray(raw.agenda),
    resolutions: toStringArray(raw.resolutions),
    actaBody: raw.actaBody ? String(raw.actaBody) : undefined,
    accounts,
    accountantName: raw.accountantName ? String(raw.accountantName).trim() : undefined,
  };
}

/**
 * Guarda el snapshot anual y los datos societarios permanentes.
 * Se usa al generar/guardar los PDFs para autocompletar la próxima vez.
 */
async function persistSuperciasSnapshot(
  taxpayerId: number,
  data: SuperciasFormData,
): Promise<void> {
  await prisma.superciasRecord.upsert({
    where: {
      taxpayerId_year: {
        taxpayerId,
        year: data.year,
      },
    },
    update: {
      companyName: data.companyName,
      ruc: data.ruc,
      city: data.city || null,
      province: data.province || null,
      address: data.address || null,
      gerenteName: data.gerenteName,
      presidenteName: data.presidenteName || null,
      secretaryName: data.secretaryName || null,
      actaDate: data.actaDate ? new Date(data.actaDate) : null,
      tipoActa: data.tipoActa || null,
      horaInicio: data.horaInicio || null,
      horaFin: data.horaFin || null,
      fechaCorte: data.fechaCorte || null,
      capital: data.capital,
      bancos: data.bancos,
      utilidadPerdida: data.utilidadPerdida,
      resultado: data.resultado || null,
      objetoSocial: data.objetoSocial || null,
      fechaConstitucion: data.fechaConstitucion || null,
      expediente: data.expediente || null,
      actaBody: data.actaBody || null,
      socios: (data.partners || []) as any,
      agenda: data.agenda || [],
      resoluciones: data.resolutions || [],
      notasCuentas: (data.accounts || []) as any,
      status: 'GENERADO',
    },
    create: {
      taxpayerId,
      year: data.year,
      companyName: data.companyName,
      ruc: data.ruc,
      city: data.city || null,
      province: data.province || null,
      address: data.address || null,
      gerenteName: data.gerenteName,
      presidenteName: data.presidenteName || null,
      secretaryName: data.secretaryName || null,
      actaDate: data.actaDate ? new Date(data.actaDate) : null,
      tipoActa: data.tipoActa || null,
      horaInicio: data.horaInicio || null,
      horaFin: data.horaFin || null,
      fechaCorte: data.fechaCorte || null,
      capital: data.capital,
      bancos: data.bancos,
      utilidadPerdida: data.utilidadPerdida,
      resultado: data.resultado || null,
      objetoSocial: data.objetoSocial || null,
      fechaConstitucion: data.fechaConstitucion || null,
      expediente: data.expediente || null,
      actaBody: data.actaBody || null,
      socios: (data.partners || []) as any,
      agenda: data.agenda || [],
      resoluciones: data.resolutions || [],
      notasCuentas: (data.accounts || []) as any,
      status: 'GENERADO',
    },
  });

  await prisma.superciasCompanyData.upsert({
    where: { taxpayerId },
    update: {
      objetoSocial: data.objetoSocial || null,
      fechaConstitucion: data.fechaConstitucion || null,
      expediente: data.expediente || null,
      ciudadConstitucion: data.ciudadConstitucion || null,
      direccion: data.address || null,
      ciudad: data.city || null,
      provincia: data.province || null,
      presidenteName: data.presidenteName || null,
      secretarioName: data.secretaryName || null,
      socios: (data.partners || []) as any,
    },
    create: {
      taxpayerId,
      objetoSocial: data.objetoSocial || null,
      fechaConstitucion: data.fechaConstitucion || null,
      expediente: data.expediente || null,
      ciudadConstitucion: data.ciudadConstitucion || null,
      direccion: data.address || null,
      ciudad: data.city || null,
      provincia: data.province || null,
      presidenteName: data.presidenteName || null,
      secretarioName: data.secretaryName || null,
      socios: (data.partners || []) as any,
    },
  });
}

/**
 * GET /api/supercias/company-data?taxpayerId=1
 * Datos societarios permanentes de la compañía (objeto social, constitución,
 * expediente y ciudad). Se usan para autocompletar los informes.
 */
router.get('/company-data', async (req: Request, res: Response): Promise<void> => {
  const taxpayerId = parseInt(String(req.query.taxpayerId || ''), 10);

  if (!Number.isFinite(taxpayerId)) {
    res.json({ success: true, data: null });
    return;
  }

  try {
    const companyData = await prisma.superciasCompanyData.findUnique({
      where: { taxpayerId },
    });
    res.json({ success: true, data: companyData || null });
  } catch (error) {
    logSuperciasDbWarning(error, 'SuperciasCompanyData', 'No se pudieron consultar los datos societarios');
    res.json({ success: true, data: null });
  }
});

/**
 * GET /api/supercias/record?taxpayerId=1&year=2025
 * Devuelve el último snapshot guardado de Supercias para esa compañía/año.
 * Si todavía no existe (o la tabla no está creada), responde data: null.
 */
router.get('/record', async (req: Request, res: Response): Promise<void> => {
  const taxpayerId = parseInt(String(req.query.taxpayerId || ''), 10);
  const year = parseInt(String(req.query.year || ''), 10);

  if (!Number.isFinite(taxpayerId) || !Number.isFinite(year)) {
    res.json({ success: true, data: null });
    return;
  }

  try {
    const record = await prisma.superciasRecord.findUnique({
      where: { taxpayerId_year: { taxpayerId, year } },
    });
    res.json({ success: true, data: record || null });
  } catch (error) {
    logSuperciasDbWarning(error, 'SuperciasRecord', 'No se pudo consultar el respaldo anual de Supercias');
    res.json({ success: true, data: null });
  }
});

/**
 * POST /api/supercias/generate
 * Genera UN PDF de Supercias: INFORME | NOTAS | ACTA.
 * Body: { type, taxpayerId, preview?, ...datos }
 * `preview: true` devuelve el PDF sin guardar el snapshot en base de datos.
 */
router.post('/generate', requireRole(['ADMIN_MAYRA']), async (req: Request, res: Response): Promise<void> => {
  try {
    const { type, taxpayerId, preview, ...raw } = req.body || {};
    const docType: SuperciasDocumentType =
      type === 'NOTAS' || type === 'ACTA' || type === 'INFORME' ? type : 'INFORME';
    const isPreview = Boolean(preview);

    const data = normalizeData(raw);
    const requiresGerente = docType !== 'NOTAS';

    if (!data.companyName || !data.ruc || !data.year || (requiresGerente && !data.gerenteName)) {
      res.status(400).json({
        success: false,
        message: 'Faltan campos obligatorios: razón social, RUC, año y gerente.',
      });
      return;
    }

    const pdfBuffer = await SuperciasService.generateDocument(docType, data);

    // Guardar/actualizar el snapshot anual (no bloquea la descarga si falla).
    // En vista previa no se guarda para no escribir en BD en cada cambio.
    if (taxpayerId && !isPreview) {
      try {
        const parsedTaxpayerId = parseInt(String(taxpayerId), 10);
        if (Number.isFinite(parsedTaxpayerId)) {
          await prisma.superciasRecord.upsert({
            where: {
              taxpayerId_year: {
                taxpayerId: parsedTaxpayerId,
                year: data.year,
              },
            },
            update: {
              companyName: data.companyName,
              ruc: data.ruc,
              city: data.city || null,
              province: data.province || null,
              address: data.address || null,
              gerenteName: data.gerenteName,
              presidenteName: data.presidenteName || null,
              secretaryName: data.secretaryName || null,
              actaDate: data.actaDate ? new Date(data.actaDate) : null,
              tipoActa: data.tipoActa || null,
              horaInicio: data.horaInicio || null,
              horaFin: data.horaFin || null,
              fechaCorte: data.fechaCorte || null,
              capital: data.capital,
              bancos: data.bancos,
              utilidadPerdida: data.utilidadPerdida,
              resultado: data.resultado || null,
              objetoSocial: data.objetoSocial || null,
              fechaConstitucion: data.fechaConstitucion || null,
              expediente: data.expediente || null,
              actaBody: data.actaBody || null,
              socios: (data.partners || []) as any,
              agenda: data.agenda || [],
              resoluciones: data.resolutions || [],
              notasCuentas: (data.accounts || []) as any,
              status: 'GENERADO',
            },
            create: {
              taxpayerId: parsedTaxpayerId,
              year: data.year,
              companyName: data.companyName,
              ruc: data.ruc,
              city: data.city || null,
              province: data.province || null,
              address: data.address || null,
              gerenteName: data.gerenteName,
              presidenteName: data.presidenteName || null,
              secretaryName: data.secretaryName || null,
              actaDate: data.actaDate ? new Date(data.actaDate) : null,
              tipoActa: data.tipoActa || null,
              horaInicio: data.horaInicio || null,
              horaFin: data.horaFin || null,
              fechaCorte: data.fechaCorte || null,
              capital: data.capital,
              bancos: data.bancos,
              utilidadPerdida: data.utilidadPerdida,
              resultado: data.resultado || null,
              objetoSocial: data.objetoSocial || null,
              fechaConstitucion: data.fechaConstitucion || null,
              expediente: data.expediente || null,
              actaBody: data.actaBody || null,
              socios: (data.partners || []) as any,
              agenda: data.agenda || [],
              resoluciones: data.resolutions || [],
              notasCuentas: (data.accounts || []) as any,
              status: 'GENERADO',
            },
          });

          // Guardar los datos societarios permanentes para reutilizarlos
          // automáticamente en los próximos años.
          await prisma.superciasCompanyData.upsert({
          where: { taxpayerId: parsedTaxpayerId },
          update: {
            objetoSocial: data.objetoSocial || null,
            fechaConstitucion: data.fechaConstitucion || null,
            expediente: data.expediente || null,
            ciudadConstitucion: data.ciudadConstitucion || null,
            direccion: data.address || null,
            ciudad: data.city || null,
            provincia: data.province || null,
            presidenteName: data.presidenteName || null,
            secretarioName: data.secretaryName || null,
            socios: (data.partners || []) as any,
          },
          create: {
            taxpayerId: parsedTaxpayerId,
            objetoSocial: data.objetoSocial || null,
            fechaConstitucion: data.fechaConstitucion || null,
            expediente: data.expediente || null,
            ciudadConstitucion: data.ciudadConstitucion || null,
            direccion: data.address || null,
            ciudad: data.city || null,
            provincia: data.province || null,
            presidenteName: data.presidenteName || null,
            secretarioName: data.secretaryName || null,
            socios: (data.partners || []) as any,
          },
        });
        }
      } catch (recordError) {
        logSuperciasDbWarning(
          recordError,
          'SuperciasRecord/CompanyData',
          'No se pudo guardar el respaldo de Supercias',
        );
      }
    }

    const safeCompany = data.companyName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `${isPreview ? 'inline' : 'attachment'}; filename="Supercias_${docType}_${safeCompany}_${data.year}.pdf"`,
    );
    if (isPreview) res.setHeader('Cache-Control', 'no-store');
    res.send(pdfBuffer);
  } catch (error) {
    console.error('Error al generar PDF de Supercias:', error);
    res.status(500).json({ success: false, message: 'Error interno al generar el PDF.' });
  }
});

/**
 * POST /api/supercias/save-boveda
 * Genera los 3 PDFs y los guarda en la Bóveda Digital de la empresa/cliente
 * con la etiqueta SUPERCIAS y la fecha de generación.
 */
router.post('/save-boveda', requireRole(['ADMIN_MAYRA']), async (req: Request, res: Response): Promise<void> => {
  try {
    const { taxpayerId, ...raw } = req.body || {};
    const parsedTaxpayerId = parseInt(String(taxpayerId), 10);

    if (!Number.isFinite(parsedTaxpayerId)) {
      res.status(400).json({ success: false, message: 'Selecciona una empresa/RUC válida.' });
      return;
    }

    const data = normalizeData(raw);
    if (!data.companyName || !data.ruc || !data.year || !data.gerenteName) {
      res.status(400).json({
        success: false,
        message: 'Faltan campos obligatorios: razón social, RUC, año y gerente.',
      });
      return;
    }

    const taxpayer = await prisma.taxpayer.findUnique({
      where: { id: parsedTaxpayerId },
      include: { clientOwner: { select: { fullName: true } } },
    });

    if (!taxpayer) {
      res.status(404).json({ success: false, message: 'Empresa no encontrada.' });
      return;
    }

    const generationDate = new Date();
    const dateLabel = generationDate.toLocaleDateString('es-EC').replace(/\//g, '-');
    const safeCompany = data.companyName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);

    const documents = [
      { type: 'INFORME' as SuperciasDocumentType, label: 'Informe de Gerente' },
      { type: 'NOTAS' as SuperciasDocumentType, label: 'Notas a los Estados Financieros' },
      { type: 'ACTA' as SuperciasDocumentType, label: 'Acta de Asamblea' },
    ];

    const createdDocs: any[] = [];

    for (const item of documents) {
      const pdfBuffer = await SuperciasService.generateDocument(item.type, data);
      const uploadResult = await BunnyStorageService.uploadFile({
        ruc: taxpayer.ruc || `ID_${taxpayer.id}`,
        year: data.year,
        category: 'SUPERCIAS_ESTADOS',
        fileName: `Supercias_${item.type}_${safeCompany}_${data.year}_${dateLabel}.pdf`,
        fileBuffer: pdfBuffer,
        contentType: 'application/pdf',
      });

      const createdDoc = await prisma.document.create({
        data: {
          taxpayerId: parsedTaxpayerId,
          category: 'SUPERCIAS_ESTADOS' as DocCategory,
          title: `Supercias - ${item.label} ${data.year} - ${dateLabel}`,
          periodYear: data.year,
          periodMonth: null,
          bunnyPath: uploadResult.bunnyPath,
          bunnyUrl: uploadResult.bunnyUrl,
          fileType: 'pdf',
          uploadedById: req.user!.id,
          serviceTag: 'SUPERCIAS',
        },
      });
      createdDocs.push(createdDoc);
    }

    try {
      await persistSuperciasSnapshot(parsedTaxpayerId, data);
    } catch (snapshotError) {
      logSuperciasDbWarning(
        snapshotError,
        'SuperciasRecord/CompanyData',
        'No se pudo guardar el respaldo de Supercias',
      );
    }

    res.json({
      success: true,
      message: `3 archivos de Supercias guardados en la Bóveda de ${
        taxpayer.clientOwner?.fullName || taxpayer.razonSocial
      }.`,
      data: createdDocs,
    });
  } catch (error) {
    console.error('Error al guardar los PDFs de Supercias en la Bóveda:', error);
    res.status(500).json({
      success: false,
      message: 'Error interno al guardar los archivos en la Bóveda.',
    });
  }
});

/**
 * POST /api/supercias/send-renta-projections
 * Módulo de envío masivo semestral de Proyecciones de Impuesto a la Renta (Mayo / Octubre).
 */
router.post('/send-renta-projections', requireRole(['ADMIN_MAYRA']), async (req: Request, res: Response): Promise<void> => {
  try {
    const { periodSemester, year } = req.body; // 'I' (Mayo) | 'II' (Octubre)
    const sem: 'I' | 'II' = periodSemester === 'I' ? 'I' : 'II';
    const yr = Number(year) || new Date().getFullYear();

    const result = await BillingCron.executeRentaProjectionsCampaign(sem, yr);

    res.json({
      success: true,
      message: `Proyecciones de Renta encoladas: ${result.enqueued} por WhatsApp y ${result.emailed} por correo.`,
      count: result.enqueued + result.emailed,
      ...result,
    });
  } catch (error) {
    console.error('Error al enviar proyecciones:', error);
    res.status(500).json({ success: false, message: 'Error al enviar proyecciones.' });
  }
});

export default router;
