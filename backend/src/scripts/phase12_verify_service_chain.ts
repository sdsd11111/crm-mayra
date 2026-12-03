/**
 * Verificación de la cadena Servicio → Tarea → Cobro, con rollback.
 * Uso: npx tsx src/scripts/phase12_verify_service_chain.ts
 */
import { prisma } from '../lib/prisma';
import { syncServicesFromChecks } from '../utils/serviceSync';
import { getObligationsForMonth } from '../utils/sriUtils';
import { chargeCompletedTask } from '../services/ServiceBillingService';

let passed = 0;
function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`❌ ${msg}`);
  passed++;
  console.log(`   ✅ ${msg}`);
}

async function main() {
  const tp = await prisma.taxpayer.findFirst({
    where: { id: 53 },
  });
  if (!tp) throw new Error('No existe el cliente de prueba 53');

  await prisma.$transaction(async (tx) => {
    const services = JSON.parse(tp.servicesBreakdown || '[]');
    const ice = services.find((s: any) => s.code === 'ICE_MENSUAL');
    assert(Boolean(ice), 'El cliente tiene generado el servicio ICE_MENSUAL');

    ice.monto = 60;
    const withAmount = {
      ...tp,
      servicesBreakdown: JSON.stringify(services),
      servicePrices: tp.servicePrices,
    };
    const synced = syncServicesFromChecks(withAmount);
    const updated = await tx.taxpayer.update({
      where: { id: tp.id },
      data: synced,
    });
    assert(Number(updated.autoBillAmount) === 60, 'El total de la ficha sube a $60');

    const prices = JSON.parse(updated.servicePrices || '{}');
    assert(Number(prices.ICE_MENSUAL) === 60, 'servicePrices queda con ICE = $60');

    const obl = getObligationsForMonth(updated, 2027, 1).find((o) => o.code === 'ICE_MENSUAL');
    assert(Number(obl?.suggestedAmount) === 60, 'La tarea de ICE nace con $60');

    const task = await tx.task.create({
      data: {
        title: 'Prueba cadena ICE',
        description: '[OBL:ICE_MENSUAL:2027-01]',
        status: 'PENDIENTE',
        taxpayerId: tp.id,
        serviceConcept: obl?.serviceConcept,
        serviceAmount: obl?.suggestedAmount,
        serviceTag: 'DECLARACION_ICE',
        periodYear: 2027,
        periodMonth: 1,
        createdById: 1,
        assignedToId: 1,
      },
    });
    const charged = await chargeCompletedTask(tx, task, null);
    assert(charged === true, 'Al completar la tarea se crea el cargo');

    const entry = await tx.ledgerEntry.findFirst({
      where: { taxpayerId: tp.id, periodText: 'SVC-53-ICE_MENSUAL-2027-01' },
    });
    assert(Number(entry?.amount) === 60, 'El cargo en cartera es de $60');

    throw new Error('__ROLLBACK__');
  }).catch((e) => {
    if (!String(e.message).includes('__ROLLBACK__')) throw e;
  });

  const after = await prisma.taxpayer.findUnique({
    where: { id: tp.id },
    select: { autoBillAmount: true, servicesBreakdown: true },
  });
  assert(Number(after?.autoBillAmount) === Number(tp.autoBillAmount), 'Rollback: la ficha quedó intacta');

  console.log(`\n✅ CADENA SERVICIO → TAREA → COBRO VERIFICADA: ${passed} comprobaciones.`);
}

main()
  .catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
