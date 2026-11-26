import * as XLSX from 'xlsx';
import { prisma } from '../lib/prisma';
import { EntryType, BankAccount } from '@prisma/client';

function norm(s: string): string {
  return s
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function importCarteraCxc() {
  const wb = XLSX.readFile('D:/Abel paginas/Ing Mayra/CRM Mayra/docs/CARTERA CLIENTES.xlsx');
  const rows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets['CONSOLIDADO CXC'], { header: 1, defval: '' });

  const taxpayers = await prisma.taxpayer.findMany({
    select: { id: true, razonSocial: true, clientOwnerId: true },
  });
  const tpNorms = taxpayers.map((t) => ({ ...t, n: norm(t.razonSocial) }));

  const admin = await prisma.user.findFirst({ where: { role: 'ADMIN_MAYRA' } });

  let imported = 0;
  let skippedZeroOrEmpty = 0;
  let skippedDuplicate = 0;
  let unmatched: Array<{ name: string; amount: number }> = [];
  let totalImportedAmount = 0;

  for (const r of rows) {
    const rawName = String(r[0] ?? '').trim();
    if (!rawName || rawName.toUpperCase().includes('GLOBAL COBRAR')) continue;

    // Find numeric balance in columns 1..4
    let amount = 0;
    for (let c = 1; c < Math.min(r.length, 5); c++) {
      if (typeof r[c] === 'number' && !isNaN(r[c]) && r[c] > 0) {
        amount = Number(r[c].toFixed(2));
        break;
      }
    }

    if (amount <= 0) {
      skippedZeroOrEmpty++;
      continue;
    }

    const sn = norm(rawName);
    const words = sn.split(' ').filter((w) => w.length > 2);
    const found = tpNorms.find(
      (t) =>
        t.n.includes(sn) ||
        sn.includes(t.n) ||
        (words.length >= 2 && words.every((w) => t.n.includes(w)))
    );

    if (!found) {
      unmatched.push({ name: rawName, amount });
      continue;
    }

    // Idempotency check: unique_billing_charge (taxpayerId, periodText, entryType)
    const periodText = 'SALDO_INICIAL_CXC';
    const existing = await prisma.ledgerEntry.findFirst({
      where: {
        taxpayerId: found.id,
        periodText,
        entryType: EntryType.CARGO_MANUAL,
      },
    });

    if (existing) {
      skippedDuplicate++;
      continue;
    }

    await prisma.ledgerEntry.create({
      data: {
        clientOwnerId: found.clientOwnerId,
        taxpayerId: found.id,
        entryType: EntryType.CARGO_MANUAL,
        concept: `Saldo inicial Cartera Excel (${rawName})`,
        periodText,
        amount,
        bankAccount: BankAccount.NO_APLICA,
        createdById: admin?.id ?? null,
      },
    });

    imported++;
    totalImportedAmount += amount;
  }

  console.log('=== IMPORTACIÓN CONSOLIDADO CXC ===');
  console.log(`✅ Saldos importados: ${imported} (Total: $${totalImportedAmount.toFixed(2)})`);
  console.log(`⏭️  Omitidos por saldo $0 o vacío: ${skippedZeroOrEmpty}`);
  console.log(`🔁 Omitidos por idempotencia (ya importados): ${skippedDuplicate}`);
  console.log(`❓ Sin coincidencia directa en BD: ${unmatched.length}`);
  if (unmatched.length > 0) {
    console.log('   Ejemplos sin coincidencia:', unmatched.slice(0, 15).map((u) => `${u.name} ($${u.amount})`).join(', '));
  }

  process.exit(0);
}

importCarteraCxc().catch((err) => {
  console.error(err);
  process.exit(1);
});
