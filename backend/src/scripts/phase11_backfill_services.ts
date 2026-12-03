/**
 * Fase 11 â€” Generar la lista de "Servicios" de cada ficha a partir de sus
 * obligaciones. Mayra solo coloca el valor despuÃ©s.
 *
 * Uso:
 *   npx tsx src/scripts/phase11_backfill_services.ts
 *   npx tsx src/scripts/phase11_backfill_services.ts --execute
 */
import { prisma } from '../lib/prisma';
import { syncServicesFromChecks } from '../utils/serviceSync';

async function main() {
  const execute = process.argv.includes('--execute');
  console.log(`ðŸ”§ Modo: ${execute ? 'EJECUTAR' : 'SIMULACIÃ“N'}\n`);

  const taxpayers = await prisma.taxpayer.findMany({
    orderBy: { id: 'asc' },
  });

  let withServices = 0;
  let changed = 0;
  const samples: Array<{ id: number; razonSocial: string; services: any[]; total: number }> = [];

  for (const t of taxpayers) {
    const synced = syncServicesFromChecks(t);
    const services = JSON.parse(synced.servicesBreakdown);
    if (services.length > 0) withServices++;
    const before = t.servicesBreakdown || '';
    const beforeTotal = Number(t.autoBillAmount) || 0;
    if (before !== synced.servicesBreakdown || beforeTotal !== synced.autoBillAmount) changed++;

    if (samples.length < 8 && services.length > 0) {
      samples.push({
        id: t.id,
        razonSocial: t.razonSocial,
        services: services.map((s: any) => `${s.code}: ${s.concepto} ($${s.monto})`),
        total: synced.autoBillAmount,
      });
    }

    if (execute) {
      await prisma.taxpayer.update({
        where: { id: t.id },
        data: synced,
      });
    }
  }

  console.log(`ðŸ‘¥ Clientes: ${taxpayers.length}`);
  console.log(`ðŸ§¾ Con servicios generados: ${withServices}`);
  console.log(`âœï¸ Con cambios: ${changed}`);

  console.log('\nEjemplos:');
  for (const s of samples) {
    console.log(`\n#${s.id} ${s.razonSocial} â€” total $${s.total}`);
    for (const line of s.services) console.log(`   ${line}`);
  }

  if (!execute) {
    console.log('\nðŸ”’ SIMULACIÃ“N: no se escribiÃ³ nada. Ejecuta con --execute para aplicar.');
  } else {
    console.log('\nâœ… Servicios generados en todas las fichas.');
  }
}

main()
  .catch((e) => {
    console.error('âŒ', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

