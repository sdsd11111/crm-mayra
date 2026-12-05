// backend/src/routes/supercias.ts
import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticateToken, requireRole } from '../middleware/auth';
import { SuperciasService } from '../services/SuperciasService';
import { BillingCron } from '../services/BillingCron';

const router = Router();
router.use(authenticateToken);

/**
 * POST /api/supercias/generate-pdf
 * Genera el paquete de los 3 informes de la Superintendencia de Compañías (Acta, Gerente, Notas).
 */
router.post('/generate-pdf', requireRole(['ADMIN_MAYRA']), async (req: Request, res: Response): Promise<void> => {
  try {
    const { companyName, ruc, year, capital, bancos, utilidadPerdida, gerenteName, presidenteName } = req.body;

    if (!companyName || !ruc || !year || !gerenteName) {
      res.status(400).json({
        success: false,
        message: 'Faltan campos obligatorios (companyName, ruc, year, gerenteName).',
      });
      return;
    }

    const pdfBuffer = await SuperciasService.generateSuperciasReports({
      companyName: companyName.trim(),
      ruc: ruc.trim(),
      year: parseInt(year, 10),
      capital: Number(capital || 400),
      bancos: Number(bancos || 400),
      utilidadPerdida: Number(utilidadPerdida || 0),
      gerenteName: gerenteName.trim(),
      presidenteName: presidenteName ? presidenteName.trim() : undefined,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="Supercias_${companyName.replace(/\s+/g, '_')}_${year}.pdf"`
    );
    res.send(pdfBuffer);
  } catch (error) {
    console.error('Error al generar informe de Supercias:', error);
    res.status(500).json({ success: false, message: 'Error interno al generar informe Supercias.' });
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

