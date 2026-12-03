/**
 * Vista previa real: cuántas tareas generaría el cron y cuántas traen monto.
 * Solo lectura.
 *
 * Uso: npx tsx src/scripts/phase7_preview.ts [año]
 */
import { prisma } from '../lib/prisma';
import { SriTaskCronService } from '../services/SriTaskCronService';

async function main() {
  const year = Number(process.argv[2] || new Date().getFullYear());

  const withPrices = await prisma.taxpayer.count({
    where: { servicePrices: { not: null } },
  });
  console.log(`👥 Clientes con monto configurado: ${withPrices}\n`);

  for (let month = 1; month <= 12; month++) {
    const preview = await SriTaskCronService.getMonthlyCalendarPreview(year, month);
    const withAmount = preview.items.filter(
      (i) => i.obligation.suggestedAmount && i.obligation.suggestedAmount > 0
    ).length;
    const porOb = Object.entries(preview.byObligation)
      .map(([code, v]) => `${code}=${v.count}`)
      .join(', ');
    console.log(
      `${String(month).padStart(2, '0')}/${year} → ${String(preview.totalScheduled).padStart(3)} tareas ` +
        `(${withAmount} con monto) | ${porOb}`
    );
  }

  const totalYear = await Promise.all(
    Array.from({ length: 12 }, (_, i) => SriTaskCronService.getMonthlyCalendarPreview(year, i + 1))
  ).then((r) => r.reduce((s, p) => s + p.totalScheduled, 0));
  console.log(`\n📦 Total de tareas en ${year}: ${totalYear}`);
}

main()
  .catch((e) => {
    console.error('❌ Error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
