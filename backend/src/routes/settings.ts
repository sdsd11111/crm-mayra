// backend/src/routes/settings.ts
import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticateToken, requireRole } from '../middleware/auth';

const router = Router();
router.use(authenticateToken);

const TARIFF_KEY = 'defaultTariff';

function parseTariff(value: string | null | undefined): Record<string, number> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) out[k] = n;
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * GET /api/settings/tariff
 * Devuelve el tarifario por defecto (código de obligación → monto).
 */
router.get('/tariff', async (_req: Request, res: Response): Promise<void> => {
  try {
    const row = await prisma.appSetting.findUnique({ where: { key: TARIFF_KEY } });
    res.json({ success: true, data: parseTariff(row?.value) });
  } catch (error) {
    console.error('Error al leer tarifario:', error);
    res.status(500).json({ success: false, message: 'No se pudo leer el tarifario.' });
  }
});

/**
 * PUT /api/settings/tariff
 * Guarda el tarifario por defecto. Solo ADMIN_MAYRA.
 */
router.put('/tariff', requireRole(['ADMIN_MAYRA']), async (req: Request, res: Response): Promise<void> => {
  try {
    const parsed = parseTariff(JSON.stringify(req.body?.prices ?? req.body ?? {}));
    const value = JSON.stringify(parsed);
    await prisma.appSetting.upsert({
      where: { key: TARIFF_KEY },
      create: { key: TARIFF_KEY, value },
      update: { value },
    });
    res.json({ success: true, message: 'Tarifario guardado.', data: parsed });
  } catch (error) {
    console.error('Error al guardar tarifario:', error);
    res.status(500).json({ success: false, message: 'No se pudo guardar el tarifario.' });
  }
});

export default router;
