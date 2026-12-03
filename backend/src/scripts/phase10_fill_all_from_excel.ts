/**
 * Fase 10 — Llenar TODAS las casillas desde el Excel de clientes, tal como están.
 *
 * Columnas del Excel → campos del CRM:
 *   DECLA     → checkDecla + declaDetalle
 *   ICE       → checkIce + iceDetalle
 *   ANEXO     → checkAnexo + anexoDetalle
 *   IVA       → checkIva + ivaDetalle
 *   FIRMA     → claveFirma (no hay casilla; es clave)
 *   SALAR     → checkSalar
 *   SUT       → checkSut
 *   IESS      → checkIess
 *   SUPERCIAS → checkSupercias + superciasDetalle + expSupercias
 *
 * Regla: si la celda tiene CUALQUIER valor, la casilla se marca.
 * No borra ni desmarca nada. No toca montos ni servicios.
 *
 * Uso:
 *   npx tsx src/scripts/phase10_fill_all_from_excel.ts
 *   npx tsx src/scripts/phase10_fill_all_from_excel.ts --execute
 */
import * as path from 'path';
import * as fs from 'fs';
import { prisma } from '../lib/prisma';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const xlsx = require('xlsx');

const EXCEL_PATH = path.resolve(__dirname, '../../../docs/CLIENTES OFICINA NUEVO.xlsx');
const SHEET = 'LISTADO CLIENTES ';
const PATENTES_SHEET = 'PATENTES ';

function clean(val: any): string | null {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  return s.length ? s : null;
}

function cleanRuc(val: any): string | null {
  if (!val) return null;
  let s = String(val).trim().replace(/\.0$/, '').replace(/[^0-9]/g, '');
  if (!s) return null;
  if (s.length === 9) s = '0' + s;
  return s;
}

function normalizeName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

function isNegative(val: string | null): boolean {
  if (!val) return true;
  const u = val.toUpperCase();
  return u === 'NO' || u === 'N/A' || u === 'NA' || u.includes('NO APLICA');
}

interface ClientFlags {
  razonSocial: string;
  ruc: string;
  section: string;
  decla: string[];
  ice: string[];
  anexo: string[];
  iva: string[];
  firma: string[];
  salar: string[];
  sut: string[];
  iess: string[];
  supercias: string[];
  email: string | null;
  claveSri: string | null;
  rows: number[];
}

function readExcel(): Map<string, ClientFlags> {
  const wb = xlsx.readFile(EXCEL_PATH);
  const ws = wb.Sheets[SHEET];
  if (!ws) throw new Error(`No existe la hoja "${SHEET}"`);
  const rows: any[][] = xlsx.utils.sheet_to_json(ws, { header: 1, defval: null });

  let current = 'MENSUAL';
  const map = new Map<string, ClientFlags>();

  for (let i = 2; i < rows.length; i++) {
    const r = rows[i];
    if (!r) continue;
    const b = (clean(r[1]) || '').toUpperCase();
    if (['SEMESTRAL', 'ANUAL', 'COMPAÑIAS ANUAL', 'IVA', 'SACADOS'].includes(b)) {
      current = b;
      continue;
    }
    if (b.includes('CLAVES MAYRA')) {
      current = 'INTERNAL';
      continue;
    }
    if (current === 'INTERNAL' || current === 'SACADOS') continue;

    const ruc = cleanRuc(r[3]);
    const razon = clean(r[1]);
    if (!razon && !ruc) continue;

    const key = ruc || `SIN_RUC_FILA_${i + 1}`;
    const item: ClientFlags = map.get(key) || {
      razonSocial: razon || '',
      ruc: ruc || '',
      section: current,
      decla: [],
      ice: [],
      anexo: [],
      iva: [],
      firma: [],
      salar: [],
      sut: [],
      iess: [],
      supercias: [],
      email: null,
      claveSri: null,
      rows: [],
    };

    item.rows.push(i + 1);
    const push = (arr: string[], val: string | null) => {
      if (val && !arr.includes(val)) arr.push(val);
    };
    push(item.decla, clean(r[2]));
    push(item.ice, clean(r[5]));
    push(item.anexo, clean(r[6]));
    push(item.iva, clean(r[7]));
    push(item.firma, clean(r[8]));
    push(item.salar, clean(r[9]));
    push(item.sut, clean(r[10]));
    push(item.iess, clean(r[11]));
    push(item.supercias, clean(r[13]));
    if (!item.email) {
      const email = clean(r[14]);
      if (email && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) item.email = email;
    }
    if (!item.claveSri) item.claveSri = clean(r[4]);
    if (current === 'IVA') item.section = 'DEVOLUCION_IVA';
    if (current === 'COMPAÑIAS ANUAL') item.section = 'COMPANIA_SUPERCIAS';
    map.set(key, item);
  }

  return map;
}

function readPatenteNames(): string[] {
  const wb = xlsx.readFile(EXCEL_PATH);
  const ws = wb.Sheets[PATENTES_SHEET];
  if (!ws) return [];
  const rows: any[][] = xlsx.utils.sheet_to_json(ws, { header: 1, defval: null });
  return rows
    .map((r) => clean(r?.[0]))
    .filter((n): n is string => Boolean(n) && !/INGRESADO/i.test(n!));
}

async function main() {
  const execute = process.argv.includes('--execute');
  console.log(`📂 Excel: ${EXCEL_PATH}`);
  console.log(`🔧 Modo: ${execute ? 'EJECUTAR' : 'SIMULACIÓN'}\n`);

  const excel = readExcel();
  const taxpayers = await prisma.taxpayer.findMany({
    select: {
      id: true,
      ruc: true,
      razonSocial: true,
      regimen: true,
      checkDecla: true,
      checkIce: true,
      checkAnexo: true,
      checkIva: true,
      checkSalar: true,
      checkSut: true,
      checkIess: true,
      checkSupercias: true,
      checkPatente: true,
      declaDetalle: true,
      iceDetalle: true,
      anexoDetalle: true,
      ivaDetalle: true,
      salarDetalle: true,
      sutDetalle: true,
      iessDetalle: true,
      superciasDetalle: true,
      expSupercias: true,
      email: true,
      claveSri: true,
      claveFirma: true,
    },
  });

  const byRuc = new Map<string, typeof taxpayers[number]>();
  const byName = new Map<string, typeof taxpayers[number]>();
  for (const t of taxpayers) {
    if (t.ruc) {
      const r = t.ruc.trim();
      byRuc.set(r, t);
      if (r.startsWith('0')) byRuc.set(r.slice(1), t);
      else byRuc.set('0' + r, t);
    }
    if (t.razonSocial) byName.set(normalizeName(t.razonSocial), t);
  }

  const find = (f: ClientFlags) => {
    if (f.ruc) {
      const direct = byRuc.get(f.ruc);
      if (direct) return direct;
      if (f.ruc.length === 12) {
        const withZero = byRuc.get('0' + f.ruc);
        if (withZero) return withZero;
      }
    }
    return byName.get(normalizeName(f.razonSocial));
  };

  const excelCounts = {
    DECLA: 0, ICE: 0, ANEXO: 0, IVA: 0, FIRMA: 0, SALAR: 0, SUT: 0, IESS: 0, SUPERCIAS: 0,
  };
  const proposedCounts = {
    checkDecla: 0, checkIce: 0, checkAnexo: 0, checkIva: 0, checkSalar: 0, checkSut: 0, checkIess: 0, checkSupercias: 0,
  };

  const updates: Array<{ id: number; razonSocial: string; changes: Record<string, any>; evidence: string[] }> = [];
  const unmatched: string[] = [];

  for (const f of excel.values()) {
    if (f.decla.length) excelCounts.DECLA++;
    if (f.ice.length) excelCounts.ICE++;
    if (f.anexo.length) excelCounts.ANEXO++;
    if (f.iva.length) excelCounts.IVA++;
    if (f.firma.length) excelCounts.FIRMA++;
    if (f.salar.length) excelCounts.SALAR++;
    if (f.sut.length) excelCounts.SUT++;
    if (f.iess.length) excelCounts.IESS++;
    if (f.supercias.length) excelCounts.SUPERCIAS++;

    const t = find(f);
    if (!t) {
      unmatched.push(`${f.razonSocial} (${f.ruc || 'sin RUC'})`);
      continue;
    }

    const changes: Record<string, any> = {};
    const evidence: string[] = [];

    if (f.decla.length && !t.checkDecla && t.regimen !== 'DEVOLUCION_IVA_3RA_EDAD') {
      changes.checkDecla = true;
      proposedCounts.checkDecla++;
      evidence.push(`DECLA: ${f.decla[0]}`);
    }
    if (!t.declaDetalle && f.decla.length) changes.declaDetalle = f.decla[0];

    if (f.ice.length && !t.checkIce) {
      changes.checkIce = true;
      proposedCounts.checkIce++;
      evidence.push(`ICE: ${f.ice[0]}`);
    }
    if (!t.iceDetalle && f.ice.length) changes.iceDetalle = f.ice[0];

    if (f.anexo.length && !isNegative(f.anexo[0]) && !t.checkAnexo) {
      changes.checkAnexo = true;
      proposedCounts.checkAnexo++;
      evidence.push(`ANEXO: ${f.anexo[0]}`);
    }
    if (!t.anexoDetalle && f.anexo.length) changes.anexoDetalle = f.anexo[0];

    if (f.iva.length && !isNegative(f.iva[0]) && !t.checkIva) {
      changes.checkIva = true;
      proposedCounts.checkIva++;
      evidence.push(`IVA: ${f.iva[0]}`);
    }
    if (!t.ivaDetalle && f.iva.length) changes.ivaDetalle = f.iva[0];

    if (f.salar.length && !t.checkSalar) {
      changes.checkSalar = true;
      proposedCounts.checkSalar++;
      evidence.push(`SALAR: ${f.salar[0]}`);
    }
    if (f.sut.length && !t.checkSut) {
      changes.checkSut = true;
      proposedCounts.checkSut++;
      evidence.push(`SUT: ${f.sut[0]}`);
    }
    if (f.iess.length && !t.checkIess) {
      changes.checkIess = true;
      proposedCounts.checkIess++;
      evidence.push(`IESS: ${f.iess[0]}`);
    }

    if (f.supercias.length && !t.checkSupercias) {
      changes.checkSupercias = true;
      proposedCounts.checkSupercias++;
      evidence.push(`SUPERCIAS: ${f.supercias[0]}`);
    }
    if (!t.superciasDetalle && f.supercias.length) changes.superciasDetalle = f.supercias[0];
    if (!t.expSupercias && f.supercias.length && /^\d+$/.test(f.supercias[0].trim())) {
      changes.expSupercias = f.supercias[0].trim();
    }

    if (!t.email && f.email) changes.email = f.email;
    if (!t.claveSri && f.claveSri) changes.claveSri = f.claveSri;
    if (!t.claveFirma && f.firma.length) changes.claveFirma = f.firma[0];

    if (Object.keys(changes).length > 0) {
      updates.push({ id: t.id, razonSocial: t.razonSocial, changes, evidence });
    }
  }

  // Patente desde la hoja PATENTES
  const patenteNames = readPatenteNames();
  const patenteUpdates: Array<{ id: number; razonSocial: string }> = [];
  for (const name of patenteNames) {
    const t = byName.get(normalizeName(name));
    if (t && !t.checkPatente) patenteUpdates.push({ id: t.id, razonSocial: t.razonSocial });
  }

  console.log('📊 Cobertura del Excel vs base (clientes únicos):\n');
  console.log('Columna      Excel   Casillas a activar');
  console.log(`DECLA        ${String(excelCounts.DECLA).padStart(5)}   ${proposedCounts.checkDecla}`);
  console.log(`ICE          ${String(excelCounts.ICE).padStart(5)}   ${proposedCounts.checkIce}`);
  console.log(`ANEXO        ${String(excelCounts.ANEXO).padStart(5)}   ${proposedCounts.checkAnexo}`);
  console.log(`IVA          ${String(excelCounts.IVA).padStart(5)}   ${proposedCounts.checkIva}`);
  console.log(`FIRMA        ${String(excelCounts.FIRMA).padStart(5)}   (clave)`);
  console.log(`SALAR        ${String(excelCounts.SALAR).padStart(5)}   ${proposedCounts.checkSalar}`);
  console.log(`SUT          ${String(excelCounts.SUT).padStart(5)}   ${proposedCounts.checkSut}`);
  console.log(`IESS         ${String(excelCounts.IESS).padStart(5)}   ${proposedCounts.checkIess}`);
  console.log(`SUPERCIAS    ${String(excelCounts.SUPERCIAS).padStart(5)}   ${proposedCounts.checkSupercias}`);
  console.log(`PATENTE      (hoja)      ${patenteUpdates.length}`);

  if (unmatched.length) {
    console.log(`\n⚠️ Sin coincidencia (${unmatched.length}):`);
    for (const u of unmatched.slice(0, 15)) console.log(`   ${u}`);
  }

  console.log(`\n📝 Clientes con cambios: ${updates.length}`);

  const reportPath = path.resolve(
    __dirname,
    `../../../backups/phase10_fill_all_${new Date().toISOString().replace(/[:.]/g, '-')}.json`
  );
  fs.writeFileSync(
    reportPath,
    JSON.stringify({ fecha: new Date().toISOString(), modo: execute ? 'EXECUTE' : 'DRY_RUN', excelCounts, proposedCounts, patente: patenteUpdates, unmatched, updates }, null, 2),
    'utf8'
  );
  console.log(`💾 Reporte: ${reportPath}`);

  if (!execute) {
    console.log('\n🔒 SIMULACIÓN: no se escribió nada. Ejecuta con --execute para aplicar.');
    return;
  }

  let applied = 0;
  for (const u of updates) {
    await prisma.taxpayer.update({ where: { id: u.id }, data: u.changes });
    applied++;
  }
  for (const p of patenteUpdates) {
    await prisma.taxpayer.update({ where: { id: p.id }, data: { checkPatente: true } });
  }
  console.log(`\n✅ Aplicado: ${applied} cliente(s) + ${patenteUpdates.length} patente(s).`);
}

main()
  .catch((e) => {
    console.error('❌ Error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
