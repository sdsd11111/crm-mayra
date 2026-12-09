// backend/src/services/SuperciasPlanService.ts
import fs from 'fs';
import path from 'path';
import { prisma } from '../lib/prisma';

/**
 * Carga inicial del Plan de Cuentas general de Mayra.
 *
 * El archivo JSON se generó a partir de
 * `docs/supercias archivos/PLAN DE CUENTAS.xlsx`.
 * Si la tabla está vacía, se siembra automáticamente al iniciar el backend.
 */
export class SuperciasPlanService {
  private static seeded = false;

  /**
   * Devuelve el Plan de Cuentas directamente desde el JSON, sin tocar la BD.
   * Sirve como respaldo si la tabla aún no existe (por ejemplo, antes de
   * ejecutar `prisma db push` en un entorno local).
   */
  public static getStaticPlan(): any[] {
    try {
      const file = path.resolve(__dirname, '../../prisma/data/supercias-plan-cuentas.json');
      if (!fs.existsSync(file)) return [];
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!Array.isArray(data)) return [];
      return data.map((account, index) => ({ id: index + 1, ...account }));
    } catch (error) {
      console.error('⚠️ [Supercias] No se pudo leer el Plan de Cuentas estático:', error);
      return [];
    }
  }

  public static async ensureSeeded(): Promise<void> {
    if (this.seeded) return;

    try {
      const count = await prisma.chartAccount.count();
      if (count > 0) {
        this.seeded = true;
        return;
      }

      const file = path.resolve(__dirname, '../../prisma/data/supercias-plan-cuentas.json');
      if (!fs.existsSync(file)) {
        console.warn('⚠️ [Supercias] No se encontró el JSON del Plan de Cuentas:', file);
        return;
      }

      const accounts = JSON.parse(fs.readFileSync(file, 'utf8')) as Array<{
        code: string;
        name: string;
        accountType: string | null;
        groupName: string | null;
        level: number;
        parentCode: string | null;
        allowsDebit: boolean;
        allowsCredit: boolean;
        sortOrder: number;
        isActive: boolean;
      }>;

      if (!Array.isArray(accounts) || accounts.length === 0) return;

      // Upsert por lote para no saturar la conexión.
      const chunkSize = 50;
      for (let i = 0; i < accounts.length; i += chunkSize) {
        const chunk = accounts.slice(i, i + chunkSize);
        await prisma.$transaction(
          chunk.map((account) =>
            prisma.chartAccount.upsert({
              where: { code: account.code },
              update: account,
              create: account,
            }),
          ),
        );
      }

      this.seeded = true;
      console.log(`✅ [Supercias] Plan de Cuentas cargado (${accounts.length} cuentas).`);
    } catch (error: any) {
      if (error?.code === 'P2021') {
        console.warn(
          '⚠️ [Supercias] La tabla ChartAccount aún no existe. Se usará el Plan de Cuentas estático hasta aplicar prisma db push.',
        );
        return;
      }
      console.error('⚠️ [Supercias] No se pudo cargar el Plan de Cuentas:', error);
    }
  }
}
