/**
 * Fase 0 — Auditoría y respaldo antes de tocar el esquema.
 * Solo lectura + escribe un JSON de respaldo en /backups.
 *
 * Uso: npx tsx src/scripts/phase0_audit.ts
 */
import { PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';

const prisma = new PrismaClient();

async function main() {
  console.log('🔎 [Fase 0] Auditando base de datos...\n');

  const taxpayers = await prisma.taxpayer.findMany({
    include: {
      clientOwner: { select: { id: true, fullName: true, whatsappPhone: true } },
    },
    orderBy: { id: 'asc' },
  });

  const total = taxpayers.length;
  const activos = taxpayers.filter((t) => t.regimen !== 'INACTIVO_CERRADO');
  const inactivos = taxpayers.filter((t) => t.regimen === 'INACTIVO_CERRADO');

  const porRuc = new Map<string, number[]>();
  for (const t of taxpayers) {
    const key = (t.ruc || `SIN_RUC_${t.id}`).trim();
    if (!porRuc.has(key)) porRuc.set(key, []);
    porRuc.get(key)!.push(t.id);
  }
  const duplicados = [...porRuc.entries()].filter(([, ids]) => ids.length > 1);

  const porRegimen: Record<string, number> = {};
  for (const t of activos) porRegimen[t.regimen] = (porRegimen[t.regimen] || 0) + 1;

  const checkFields = [
    'checkDecla',
    'checkIva',
    'checkIce',
    'checkAnexo',
    'checkIess',
    'checkSut',
    'checkSalar',
    'checkSupercias',
    'checkPatente',
  ] as const;

  const checks: Record<string, number> = {};
  for (const f of checkFields) checks[f] = activos.filter((t: any) => t[f] === true).length;

  const conClaveSri = activos.filter((t) => Boolean(t.claveSri)).length;
  const conTelefonoReal = activos.filter(
    (t) => t.clientOwner.whatsappPhone && !t.clientOwner.whatsappPhone.startsWith('PENDING_')
  ).length;
  const conEmail = activos.filter((t) => Boolean(t.email)).length;
  const conFirmaExpira = activos.filter((t) => Boolean(t.firmaExpira)).length;
  const conServicios = activos.filter((t) => Boolean(t.servicesBreakdown)).length;

  const [tareas, documentos, cargos, clientes] = await Promise.all([
    prisma.task.count(),
    prisma.document.count(),
    prisma.ledgerEntry.count(),
    prisma.clientOwner.count(),
  ]);

  const resumen = {
    fecha: new Date().toISOString(),
    clientes,
    taxpayersTotal: total,
    activos: activos.length,
    inactivos: inactivos.length,
    porRegimen,
    checks,
    conClaveSri,
    conTelefonoReal,
    conEmail,
    conFirmaExpira,
    conServicios,
    duplicadosPorRuc: duplicados.length,
    tareas,
    documentos,
    cargos,
  };

  console.log('📊 RESUMEN');
  console.log(JSON.stringify(resumen, null, 2));

  if (duplicados.length > 0) {
    console.log('\n⚠️ RUC duplicados:');
    for (const [ruc, ids] of duplicados.slice(0, 20)) {
      console.log(`   ${ruc} → ids ${ids.join(', ')}`);
    }
  }

  const backupDir = path.resolve(__dirname, '../../../backups');
  if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(backupDir, `taxpayers_backup_${stamp}.json`);
  fs.writeFileSync(backupFile, JSON.stringify(taxpayers, null, 2), 'utf8');
  console.log(`\n💾 Respaldo escrito en: ${backupFile}`);
  console.log(`   Registros respaldados: ${taxpayers.length}`);
}

main()
  .catch((e) => {
    console.error('❌ Error en auditoría:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
