/**
 * Fase 1 — Verificación de las cajas nuevas.
 *
 * 1) Prueba de persistencia con ROLLBACK (no deja cambios en producción).
 * 2) Prueba pura del motor de obligaciones con las cajas nuevas.
 *
 * Uso: npx tsx src/scripts/phase1_verify_boxes.ts
 */
import { PrismaClient } from '@prisma/client';
import { getObligationsForMonth, TaxpayerObligationInput } from '../utils/sriUtils';

const prisma = new PrismaClient();

const base: TaxpayerObligationInput = {
  id: 1,
  razonSocial: 'TEST',
  ruc: '1191795210001',
  regimen: 'MENSUAL',
  checkDecla: false,
  checkIce: false,
  checkAnexo: false,
  checkIva: true,
  checkSalar: false,
  checkSut: false,
  checkIess: false,
  checkSupercias: false,
  checkPatente: false,
};

function codes(t: TaxpayerObligationInput, month: number): string[] {
  return getObligationsForMonth(t, 2026, month).map((o) => o.code);
}

let passed = 0;
function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`❌ ${msg}`);
  passed++;
  console.log(`   ✅ ${msg}`);
}

async function main() {
  console.log('🧪 [Fase 1] Verificando persistencia (con rollback)...');
  const first = await prisma.taxpayer.findFirst({ orderBy: { id: 'asc' }, select: { id: true } });
  if (!first) throw new Error('No hay contribuyentes para probar.');

  await prisma.$transaction(async (tx) => {
    const updated = await tx.taxpayer.update({
      where: { id: first.id },
      data: {
        checkGastosPersonales: true,
        checkAnexoSocietario: true,
        checkPatrimonial: true,
        checkRetenciones: true,
        tipoRenta: 'PERSONA_NATURAL',
        anexoFrecuencia: 'MENSUAL',
        region: 'COSTA',
        gastosPersonalesDetalle: 'prueba',
        retencionesDetalle: 'prueba',
      },
    });
    assert(updated.checkGastosPersonales === true, 'Guarda checkGastosPersonales');
    assert(updated.checkAnexoSocietario === true, 'Guarda checkAnexoSocietario');
    assert(updated.checkPatrimonial === true, 'Guarda checkPatrimonial');
    assert(updated.checkRetenciones === true, 'Guarda checkRetenciones');
    assert(updated.tipoRenta === 'PERSONA_NATURAL', 'Guarda tipoRenta');
    assert(updated.anexoFrecuencia === 'MENSUAL', 'Guarda anexoFrecuencia');
    assert(updated.region === 'COSTA', 'Guarda region');

    const reread = await tx.taxpayer.findUnique({ where: { id: first.id } });
    assert(reread?.gastosPersonalesDetalle === 'prueba', 'Guarda gastosPersonalesDetalle');
    assert(reread?.retencionesDetalle === 'prueba', 'Guarda retencionesDetalle');

    // Rollback intencional: nada de esto queda en la base.
    throw new Error('__ROLLBACK__');
  }).catch((e) => {
    if (!String(e.message).includes('__ROLLBACK__')) throw e;
  });

  const after = await prisma.taxpayer.findUnique({
    where: { id: first.id },
    select: { checkGastosPersonales: true, tipoRenta: true, region: true },
  });
  assert(
    after?.checkGastosPersonales === false && after?.tipoRenta === null && after?.region === null,
    'Rollback confirmado: la base quedó intacta'
  );

  console.log('\n🧪 [Fase 1] Verificando disparadores del motor...');

  assert(!codes(base, 2).includes('ANEXO_GASTOS_PERSONALES'), 'Sin caja → no sale Gastos Personales');
  assert(
    codes({ ...base, checkGastosPersonales: true }, 2).includes('ANEXO_GASTOS_PERSONALES'),
    'checkGastosPersonales → sale en febrero'
  );

  assert(
    codes({ ...base, checkRetenciones: true }, 6).includes('RETENCIONES_MENSUAL'),
    'checkRetenciones → sale Retenciones en junio'
  );

  assert(
    !codes({ ...base, tipoRenta: 'RIMPE_POPULAR' }, 3).includes('RENTA_PN'),
    'RIMPE Popular → NO sale Renta PN en marzo'
  );
  assert(
    codes({ ...base, tipoRenta: 'RIMPE_POPULAR' }, 5).includes('RENTA_RIMPE_POPULAR'),
    'RIMPE Popular → sale Renta Popular en mayo'
  );
  assert(
    codes({ ...base, tipoRenta: 'PERSONA_NATURAL' }, 3).includes('RENTA_PN'),
    'Persona Natural → sale Renta PN en marzo'
  );
  assert(
    codes({ ...base, tipoRenta: 'SOCIEDAD' }, 4).includes('RENTA_SOCIEDADES'),
    'Sociedad → sale Renta Sociedades en abril'
  );

  const semestral: TaxpayerObligationInput = {
    ...base,
    regimen: 'SEMESTRAL',
    checkIva: false,
    checkAnexo: true,
    anexoFrecuencia: 'MENSUAL',
  };
  assert(
    codes(semestral, 2).includes('ATS_MENSUAL'),
    'IVA semestral + ATS mensual → sale ATS en febrero'
  );
  assert(
    !codes(semestral, 2).includes('ATS_SEMESTRAL'),
    'IVA semestral + ATS mensual → NO sale ATS semestral en febrero'
  );
  assert(
    !codes({ ...semestral, anexoFrecuencia: 'NO_APLICA' }, 2).some((c) => c.startsWith('ATS')),
    'anexoFrecuencia NO_APLICA → no sale ningún ATS'
  );

  assert(
    codes({ ...base, checkAnexoSocietario: true }, 5).includes('ANEXOS_SOCIETARIOS_MAYO'),
    'checkAnexoSocietario → sale REBEFICS/ADI en mayo'
  );
  assert(
    codes({ ...base, checkPatrimonial: true }, 5).includes('ANEXO_PATRIMONIAL'),
    'checkPatrimonial → sale Patrimonial en mayo'
  );

  const empleador: TaxpayerObligationInput = { ...base, checkIess: true };
  assert(
    codes(empleador, 8).includes('DECIMO_CUARTO'),
    'Empleador sin región → 14to en agosto (Sierra/Loja por defecto)'
  );
  const costa: TaxpayerObligationInput = { ...base, checkIess: true, region: 'COSTA' };
  assert(
    codes(costa, 3).includes('DECIMO_CUARTO'),
    'Empleador Costa → 14to en marzo'
  );
  assert(
    !codes(costa, 8).includes('DECIMO_CUARTO'),
    'Empleador Costa → NO 14to en agosto'
  );
  const sierra: TaxpayerObligationInput = { ...base, checkIess: true, region: 'SIERRA' };
  assert(
    codes(sierra, 8).includes('DECIMO_CUARTO'),
    'Empleador Sierra → 14to en agosto'
  );
  assert(
    !codes(sierra, 3).includes('DECIMO_CUARTO'),
    'Empleador Sierra → NO 14to en marzo'
  );

  console.log(`\n✅ FASE 1 VERIFICADA: ${passed} comprobaciones OK.`);
}

main()
  .catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
