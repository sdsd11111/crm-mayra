import * as XLSX from 'xlsx';
import { prisma } from '../lib/prisma';

function norm(s: string): string {
  return s
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function auditCartera() {
  const wb = XLSX.readFile('D:/Abel paginas/Ing Mayra/CRM Mayra/docs/CARTERA CLIENTES.xlsx');
  const taxpayers = await prisma.taxpayer.findMany({
    select: { id: true, razonSocial: true, ruc: true, clientOwnerId: true },
  });

  const tpNorms = taxpayers.map((t) => ({ ...t, n: norm(t.razonSocial) }));

  let matchedCount = 0;
  let emptySheets: string[] = [];
  let pendingSheets: Array<{ sheet: string; matchedTo: string | null; totalNumeric: number; hasPagado: boolean; rowsCount: number }> = [];
  let unmatchedDetails: Array<{ sheet: string; rowsCount: number; sample: string }> = [];

  for (const sheetName of wb.SheetNames) {
    if (sheetName.trim().toUpperCase() === 'ARCHIVO') continue;

    const rows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[sheetName], { header: 1, defval: '' });
    const nonEmptyRows = rows.filter((r) => r.some((cell) => String(cell).trim() !== ''));

    if (nonEmptyRows.length <= 1) {
      emptySheets.push(sheetName.trim());
      continue;
    }

    const sn = norm(sheetName);
    const words = sn.split(' ').filter((w) => w.length > 2);
    const found = tpNorms.find(
      (t) =>
        t.n.includes(sn) ||
        sn.includes(t.n) ||
        (words.length >= 2 && words.every((w) => t.n.includes(w)))
    );

    if (found) matchedCount++;

    // Analyze amounts & pagado/pendiente
    let totalNumeric = 0;
    let hasPagado = false;
    let hasPendiente = false;

    for (const r of nonEmptyRows) {
      const rowText = r.map((c) => String(c).trim()).join(' ').toUpperCase();
      if (rowText.includes('PAGADO')) hasPagado = true;
      if (rowText.includes('PENDIENTE') || rowText.includes('DEBE') || rowText.includes('SALDO')) hasPendiente = true;

      for (const cell of r) {
        if (typeof cell === 'number' && !isNaN(cell) && cell > 0 && cell < 100000) {
          // Avoid counting 'TOTAL' row double if possible, just rough sum for audit
          if (!rowText.includes('TOTAL')) {
            totalNumeric += cell;
          }
        }
      }
    }

    if (!found) {
      const firstFew = nonEmptyRows
        .slice(0, 3)
        .map((r) => r.filter((c) => String(c).trim() !== '').join(' | '))
        .join(' // ');
      unmatchedDetails.push({
        sheet: sheetName.trim(),
        rowsCount: nonEmptyRows.length,
        sample: firstFew.slice(0, 120),
      });
    }

    if (hasPendiente || !hasPagado) {
      pendingSheets.push({
        sheet: sheetName.trim(),
        matchedTo: found ? found.razonSocial : null,
        totalNumeric: Number(totalNumeric.toFixed(2)),
        hasPagado,
        rowsCount: nonEmptyRows.length,
      });
    }
  }

  console.log('=== AUDITORÍA CARTERA CLIENTES.xlsx ===');
  console.log(`Total hojas cliente (sin ARCHIVO): ${wb.SheetNames.length - 1}`);
  console.log(`Hojas vacías / solo cabecera: ${emptySheets.length} -> ${emptySheets.join(', ')}`);
  console.log(`Coinciden directo con BD: ${matchedCount}`);
  console.log(`NO coinciden directo (con datos): ${unmatchedDetails.length}`);
  console.log(`Hojas con posible saldo pendiente (sin "pagado" o con "pendiente/saldo"): ${pendingSheets.length}`);

  console.log('\n--- Hojas NO coincidentes (con datos) ---');
  unmatchedDetails.forEach((u, i) => {
    console.log(`${i + 1}. [${u.sheet}] (${u.rowsCount} filas): ${u.sample}`);
  });

  process.exit(0);
}

auditCartera().catch((err) => {
  console.error(err);
  process.exit(1);
});
