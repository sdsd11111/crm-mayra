/**
 * Fase 3/4 — Verificación del cobro unificado y de los precios por obligación.
 * Todo corre dentro de una transacción con ROLLBACK: no deja datos.
 *
 * Uso: npx tsx src/scripts/phase3_verify_billing.ts
 */
import { prisma } from '../lib/prisma';
import { chargeCompletedTask } from '../services/ServiceBillingService';
import { getObligationsForMonth, TaxpayerObligationInput } from '../utils/sriUtils';

let passed = 0;
function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`❌ ${msg}`);
  passed++;
  console.log(`   ✅ ${msg}`);
}

async function main() {
  console.log('🧪 [Fase 3/4] Cobro unificado (con rollback)...');

  const tp = await prisma.taxpayer.findFirst({
    where: { clientOwnerId: { not: undefined } },
    select: { id: true, clientOwnerId: true, razonSocial: true },
  });
  if (!tp) throw new Error('No hay contribuyentes para probar.');

  const periodYear = 2026;
  const periodMonth = 12;
  const expectedKey = `SVC-${tp.id}-IVA_MENSUAL-${periodYear}-12`;

  await prisma.$transaction(async (tx) => {
    const task = await tx.task.create({
      data: {
        title: 'Prueba cobro IVA',
        description: '[OBL:IVA_MENSUAL:2026-12] prueba',
        status: 'PENDIENTE',
        taxpayerId: tp.id,
        serviceConcept: 'Declaración IVA',
        serviceAmount: 7.5,
        serviceTag: 'DECLARACION_IVA',
        periodYear,
        periodMonth,
        createdById: 1,
        assignedToId: 1,
      },
    });

    const first = await chargeCompletedTask(tx, task, null);
    assert(first === true, 'Primer completado → crea el cargo');

    const second = await chargeCompletedTask(tx, task, null);
    assert(second === false, 'Segundo completado → NO duplica');

    const entries = await tx.ledgerEntry.findMany({
      where: { taxpayerId: tp.id, periodText: expectedKey },
    });
    assert(entries.length === 1, 'Existe exactamente 1 cargo para la obligación');
    assert(Number(entries[0].amount) === 7.5, 'El monto del cargo es el de la tarea ($7.5)');
    assert(entries[0].taxpayerId === tp.id, 'El cargo queda vinculado al RUC (taxpayerId)');

    // Compatibilidad: si ya existía un cargo legado TASK-<id>, no vuelve a cobrar.
    await tx.ledgerEntry.deleteMany({ where: { taxpayerId: tp.id, periodText: expectedKey } });
    await tx.ledgerEntry.create({
      data: {
        clientOwnerId: tp.clientOwnerId,
        taxpayerId: tp.id,
        entryType: 'CARGO_AUTOMATICO',
        concept: 'Cargo legado',
        periodText: `TASK-${task.id}`,
        amount: 7.5,
        bankAccount: 'NO_APLICA',
      },
    });
    const legacy = await chargeCompletedTask(tx, task, null);
    assert(legacy === false, 'Cargo legado TASK-<id> → NO cobra de nuevo');

    throw new Error('__ROLLBACK__');
  }).catch((e) => {
    if (!String(e.message).includes('__ROLLBACK__')) throw e;
  });

  const leftovers = await prisma.ledgerEntry.count({ where: { periodText: expectedKey } });
  assert(leftovers === 0, 'Rollback confirmado: no quedaron cargos de prueba');

  console.log('\n🧪 [Fase 3] Precios por obligación...');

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
    checkIess: true,
    checkSupercias: false,
    checkPatente: false,
    servicePrices: JSON.stringify({ IVA_MENSUAL: 5, IESS_MENSUAL: 10 }),
  };

  const dic = getObligationsForMonth(base, 2026, 12);
  const iva = dic.find((o) => o.code === 'IVA_MENSUAL');
  const iess = dic.find((o) => o.code === 'IESS_MENSUAL');
  assert(iva?.suggestedAmount === 5, 'IVA toma el precio de la caja ($5)');
  assert(iess?.suggestedAmount === 10, 'IESS toma su propio precio ($10)');
  assert(iva?.isPrimaryBilling === true, 'Con precio explícito, cada obligación se factura aparte');

  const sinPrecio: TaxpayerObligationInput = { ...base, servicePrices: null };
  const ivaSin = getObligationsForMonth(sinPrecio, 2026, 12).find((o) => o.code === 'IVA_MENSUAL');
  assert(ivaSin?.suggestedAmount === null, 'Sin precio en la caja → no inventa monto');

  console.log(`\n✅ FASE 3/4 VERIFICADA: ${passed} comprobaciones OK.`);
}

main()
  .catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
