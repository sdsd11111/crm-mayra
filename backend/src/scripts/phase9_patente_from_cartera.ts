/**
 * Fase 9 — Activar PATENTE usando la cartera real (hojas donde Mayra registró
 * "PATENTE"). Cruza el nombre de la hoja con el dueño o la razón social.
 *
 * Uso:
 *   npx tsx src/scripts/phase9_patente_from_cartera.ts
 *   npx tsx src/scripts/phase9_patente_from_cartera.ts --execute
 */
import * as path from 'path';
import { prisma } from '../lib/prisma';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const xlsx = require('xlsx');

const CARTERA_PATH = path.resolve(__dirname, '../../../docs/CARTERA CLIENTES.xlsx');

function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

async function main() {
  const execute = process.argv.includes('--execute');
  console.log(`📂 Cartera: ${CARTERA_PATH}`);
  console.log(`🔧 Modo: ${execute ? 'EJECUTAR' : 'SIMULACIÓN'}\n`);

  const wb = xlsx.readFile(CARTERA_PATH);
  const patenteSheets: string[] = [];

  for (const name of wb.SheetNames) {
    if (['ARCHIVO', 'Hoja1', 'Hoja2', 'CONSOLIDADO CXC'].includes(name)) continue;
    const rows: any[][] = xlsx.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '' });
    const hasPatente = rows.some((r) =>
      r.some((c) => c != null && /\bPATENTE\b/i.test(String(c)))
    );
    if (hasPatente) patenteSheets.push(name.trim());
  }

  const taxpayers = await prisma.taxpayer.findMany({
    select: {
      id: true,
      razonSocial: true,
      checkPatente: true,
      clientOwner: { select: { fullName: true } },
    },
  });

  const proposals: Array<{ sheet: string; taxpayerId: number; razonSocial: string; owner: string; reason: string }> = [];
  const unmatched: string[] = [];

  for (const sheet of patenteSheets) {
    const n = normalize(sheet);
    if (!n) continue;

    // 1) Coincidencia exacta por dueño
    let matches = taxpayers.filter((t) => normalize(t.clientOwner.fullName) === n);

    // 2) Coincidencia por razón social (exacta o contiene)
    if (matches.length === 0) {
      matches = taxpayers.filter((t) => {
        const r = normalize(t.razonSocial);
        return r === n || r.includes(n) || n.includes(r);
      });
    }

    // 3) Coincidencia parcial por dueño (una palabra contenida)
    if (matches.length === 0) {
      matches = taxpayers.filter((t) => {
        const o = normalize(t.clientOwner.fullName);
        return o.includes(n) || n.includes(o);
      });
    }

    if (matches.length === 0) {
      unmatched.push(sheet);
      continue;
    }

    for (const t of matches) {
      if (!t.checkPatente) {
        proposals.push({
          sheet,
          taxpayerId: t.id,
          razonSocial: t.razonSocial,
          owner: t.clientOwner.fullName,
          reason: 'hoja de cartera con PATENTE',
        });
      }
    }
  }

  const unique = new Map<number, (typeof proposals)[number]>();
  for (const p of proposals) unique.set(p.taxpayerId, p);

  console.log(`📄 Hojas de cartera con PATENTE: ${patenteSheets.length}`);
  console.log(`✅ Clientes a marcar: ${unique.size}`);
  console.log(`⚠️ Hojas sin coincidencia: ${unmatched.length}`);

  console.log('\nPropuestas:');
  for (const p of unique.values()) {
    console.log(`   #${p.taxpayerId} ${p.razonSocial} — dueño: ${p.owner} (hoja: ${p.sheet})`);
  }
  if (unmatched.length) {
    console.log('\nSin coincidencia:');
    for (const u of unmatched) console.log(`   ${u}`);
  }

  if (!execute) {
    console.log('\n🔒 SIMULACIÓN: no se escribió nada. Ejecuta con --execute para aplicar.');
    return;
  }

  let applied = 0;
  for (const p of unique.values()) {
    await prisma.taxpayer.update({
      where: { id: p.taxpayerId },
      data: { checkPatente: true },
    });
    applied++;
  }
  console.log(`\n✅ PATENTE activada en ${applied} cliente(s).`);
}

main()
  .catch((e) => {
    console.error('❌', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
