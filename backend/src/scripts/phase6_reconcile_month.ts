/**
 * Fase 6 — Conciliación mensual: tareas completadas vs cargos en cartera.
 *
 * Uso:
 *   npx tsx src/scripts/phase6_reconcile_month.ts             (mes actual)
 *   npx tsx src/scripts/phase6_reconcile_month.ts 2026 12
 *
 * No escribe nada. Devuelve código 1 si hay diferencias.
 */
import { prisma } from '../lib/prisma';

async function main() {
  const now = new Date();
  const year = Number(process.argv[2] || now.getFullYear());
  const month = Number(process.argv[3] || now.getMonth() + 1);

  const from = new Date(year, month - 1, 1, 0, 0, 0, 0);
  const to = new Date(year, month, 1, 0, 0, 0, 0);

  console.log(`📅 Conciliación ${String(month).padStart(2, '0')}/${year}\n`);

  const tasks = await prisma.task.findMany({
    where: {
      status: 'COMPLETADA',
      serviceAmount: { gt: 0 },
      taxpayerId: { not: null },
      OR: [
        { periodYear: year, periodMonth: month },
        { periodYear: null, completedAt: { gte: from, lt: to } },
      ],
    },
    select: {
      id: true,
      taxpayerId: true,
      serviceAmount: true,
      serviceConcept: true,
      completedAt: true,
    },
  });

  const allCharges = await prisma.ledgerEntry.findMany({
    where: {
      entryType: 'CARGO_AUTOMATICO',
      entryDate: { gte: from, lt: to },
      taxpayerId: { not: null },
    },
    select: { id: true, taxpayerId: true, amount: true, concept: true, periodText: true },
  });

  // Los cargos por tarea usan SVC-... (nuevo) o TASK-... (legado).
  // Los cargos con periodText YYYY-MM son honorarios configurados, no tareas.
  const charges = allCharges.filter(
    (c) => c.periodText?.startsWith('SVC-') || c.periodText?.startsWith('TASK-')
  );
  const configuredCharges = allCharges.filter(
    (c) => !(c.periodText?.startsWith('SVC-') || c.periodText?.startsWith('TASK-'))
  );

  const taskSum = new Map<number, { count: number; total: number }>();
  for (const t of tasks) {
    const id = t.taxpayerId!;
    const prev = taskSum.get(id) || { count: 0, total: 0 };
    prev.count++;
    prev.total += Number(t.serviceAmount || 0);
    taskSum.set(id, prev);
  }

  const chargeSum = new Map<number, { count: number; total: number }>();
  for (const c of charges) {
    const id = c.taxpayerId!;
    const prev = chargeSum.get(id) || { count: 0, total: 0 };
    prev.count++;
    prev.total += Number(c.amount || 0);
    chargeSum.set(id, prev);
  }

  const ids = new Set<number>([...taskSum.keys(), ...chargeSum.keys()]);
  const rows: Array<{ taxpayerId: number; razonSocial: string; tasks: number; taskTotal: number; charges: number; chargeTotal: number; diff: number }> = [];

  for (const id of ids) {
    const t = taskSum.get(id) || { count: 0, total: 0 };
    const c = chargeSum.get(id) || { count: 0, total: 0 };
    const tp = await prisma.taxpayer.findUnique({ where: { id }, select: { razonSocial: true } });
    rows.push({
      taxpayerId: id,
      razonSocial: tp?.razonSocial || `#${id}`,
      tasks: t.count,
      taskTotal: Number(t.total.toFixed(2)),
      charges: c.count,
      chargeTotal: Number(c.total.toFixed(2)),
      diff: Number((t.total - c.total).toFixed(2)),
    });
  }

  rows.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));

  const totalTasks = rows.reduce((s, r) => s + r.taskTotal, 0);
  const totalCharges = rows.reduce((s, r) => s + r.chargeTotal, 0);
  const mismatches = rows.filter((r) => Math.abs(r.diff) > 0.009);

  console.log(`Tareas completadas con monto: ${tasks.length} → $${totalTasks.toFixed(2)}`);
  console.log(`Cargos por tarea del mes:     ${charges.length} → $${totalCharges.toFixed(2)}`);
  if (configuredCharges.length) {
    const configTotal = configuredCharges.reduce((s, c) => s + Number(c.amount || 0), 0);
    console.log(`Cargos configurados (no tarea): ${configuredCharges.length} → $${configTotal.toFixed(2)} (informativos)`);
  }
  console.log(`Clientes con diferencia: ${mismatches.length}\n`);

  if (rows.length) {
    console.log('Cliente'.padEnd(42) + 'Tareas'.padStart(8) + 'Cobrado'.padStart(10) + 'Diferencia'.padStart(12));
    for (const r of rows.slice(0, 25)) {
      const name = r.razonSocial.length > 40 ? r.razonSocial.slice(0, 39) + '…' : r.razonSocial;
      console.log(
        name.padEnd(42) +
          String(r.tasks).padStart(8) +
          '$' + r.chargeTotal.toFixed(2).padStart(9) +
          '$' + r.diff.toFixed(2).padStart(11)
      );
    }
  }

  if (mismatches.length > 0) {
    console.log('\n⚠️ Hay diferencias. Revisar si son tareas históricas (anteriores al cobro unificado) o un cobro faltante.');
    process.exitCode = 1;
  } else if (rows.length === 0) {
    console.log('ℹ️ No hay tareas ni cargos en ese mes (nada que conciliar).');
  } else {
    console.log('\n✅ Conciliación perfecta: todo lo completado está cobrado.');
  }
}

main()
  .catch((e) => {
    console.error('❌ Error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
