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

async function migrateLineItems() {
  const wb = XLSX.readFile('D:/Abel paginas/Ing Mayra/CRM Mayra/docs/CARTERA CLIENTES.xlsx');

  const sheetIndex = wb.SheetNames
    .filter((n) => n.trim().toUpperCase() !== 'ARCHIVO' && n.trim().toUpperCase() !== 'CONSOLIDADO CXC')
    .map((name) => ({
      rawName: name,
      n: norm(name),
      words: norm(name).split(' ').filter((w) => w.length > 2),
    }));

  const initialEntries = await prisma.ledgerEntry.findMany({
    where: { periodText: 'SALDO_INICIAL_CXC' },
    include: { taxpayer: true, clientOwner: true },
  });

  console.log(`Asientos globales SALDO_INICIAL_CXC encontrados: ${initialEntries.length}`);

  const admin = await prisma.user.findFirst({ where: { role: 'ADMIN_MAYRA' } });
  let migratedClients = 0;
  let totalLineItemsCreated = 0;

  for (const entry of initialEntries) {
    if (!entry.taxpayer) continue;
    const tn = norm(entry.taxpayer.razonSocial);
    const match = sheetIndex.find(
      (s) =>
        tn.includes(s.n) ||
        s.n.includes(tn) ||
        (s.words.length >= 2 && s.words.every((w) => tn.includes(w)))
    );

    if (!match) continue;

    const rows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[match.rawName], { header: 1, defval: '' });
    const items: Array<{ concept: string; amount: number }> = [];

    for (const r of rows) {
      const desc = String(r[0] ?? '').trim();
      if (!desc) continue;
      const upper = desc.toUpperCase();
      if (
        upper.includes('TOTAL') ||
        upper.includes('PAGADO') ||
        upper.includes('TRABAJOS REALIZADOS') ||
        upper.includes('ESTADO DE CUENTA')
      ) {
        continue;
      }

      const rowStr = r.map((c) => String(c).toUpperCase()).join(' ');
      if (rowStr.includes('PAGADO')) continue;

      let val = 0;
      for (let c = 1; c <= 3; c++) {
        if (typeof r[c] === 'number' && !isNaN(r[c]) && r[c] > 0 && r[c] < 20000) {
          val = Number(r[c].toFixed(2));
          break;
        }
      }
      if (val > 0) {
        items.push({ concept: desc.slice(0, 180), amount: val });
      }
    }

    if (items.length === 0) continue;

    const targetTotal = Number(entry.amount);
    const itemsSum = Number(items.reduce((acc, it) => acc + it.amount, 0).toFixed(2));
    const diff = Number((targetTotal - itemsSum).toFixed(2));

    const rowsToInsert = items.map((it, idx) => ({
      clientOwnerId: entry.clientOwnerId,
      taxpayerId: entry.taxpayerId,
      entryType: EntryType.CARGO_MANUAL as EntryType,
      concept: it.concept,
      periodText: `HIST-${idx + 1}`,
      amount: it.amount,
      bankAccount: BankAccount.NO_APLICA,
      createdById: admin?.id ?? null,
    }));

    if (Math.abs(diff) >= 0.01) {
      rowsToInsert.push({
        clientOwnerId: entry.clientOwnerId,
        taxpayerId: entry.taxpayerId,
        entryType: diff > 0 ? EntryType.CARGO_MANUAL : EntryType.DESCUENTO_CRUCE,
        concept: diff > 0 ? 'Saldo histórico anterior (ajuste cartera)' : 'Abonos / cruce histórico cartera',
        periodText: 'AJUSTE_CXC',
        amount: Math.abs(diff),
        bankAccount: BankAccount.NO_APLICA,
        createdById: admin?.id ?? null,
      });
    }

    await prisma.$transaction(
      async (tx) => {
        await tx.ledgerEntry.delete({ where: { id: entry.id } });
        await tx.ledgerEntry.createMany({ data: rowsToInsert });
      },
      { timeout: 20000 }
    );

    migratedClients++;
    totalLineItemsCreated += items.length;

    if (entry.clientOwnerId === 34) {
      console.log(`📌 Cliente 34 desglosado: ${items.length} ítems (Suma ítems: $${itemsSum}, Saldo objetivo: $${targetTotal}, Ajuste: $${diff})`);
    }
  }

  console.log(`\n=== RESUMEN DESGLOSE DE CARTERA ===`);
  console.log(`✅ Clientes desglosados: ${migratedClients}`);
  console.log(`📄 Total ítems individuales creados: ${totalLineItemsCreated}`);
  process.exit(0);
}

migrateLineItems().catch((err) => {
  console.error(err);
  process.exit(1);
});
