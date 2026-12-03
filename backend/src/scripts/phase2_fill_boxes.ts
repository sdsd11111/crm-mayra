/**
 * Fase 2 — Completar la ficha de los clientes ya migrados usando SOLO lo
 * inequívoco del Excel "CLIENTES OFICINA NUEVO.xlsx".
 *
 * Reglas de seguridad:
 *  - No crea clientes nuevos.
 *  - No borra ni sobrescribe valores existentes.
 *  - No cambia el régimen.
 *  - NO toca ICE / IESS / SUT / SALAR / PATENTE (columnas mezcladas con claves y montos):
 *    esas quedan como cajas para que Mayra/las asistentes las llenen.
 *
 * Uso:
 *   npx tsx src/scripts/phase2_fill_boxes.ts            (simulación)
 *   npx tsx src/scripts/phase2_fill_boxes.ts --execute  (aplica)
 */
import * as path from 'path';
import * as fs from 'fs';
import { prisma } from '../lib/prisma';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const xlsx = require('xlsx');

const EXCEL_PATH = path.resolve(__dirname, '../../../docs/CLIENTES OFICINA NUEVO.xlsx');
const SHEET = 'LISTADO CLIENTES ';
const REPORT_PATH = path.resolve(
  __dirname,
  `../../../backups/phase2_fill_boxes_${new Date().toISOString().replace(/[:.]/g, '-')}.json`
);

type Section = 'MENSUAL' | 'SEMESTRAL' | 'ANUAL' | 'COMPANIA_SUPERCIAS' | 'DEVOLUCION_IVA' | 'SACADOS' | 'INTERNAL';

interface ExcelClient {
  ruc: string;
  razonSocial: string;
  section: Section;
  anexo: string | null;
  iva: string | null;
  supercias: string | null;
  email: string | null;
  claveSri: string | null;
  fechaDecla: string | null;
  rows: number[];
}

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

function isNegative(val: string | null): boolean {
  if (!val) return true;
  const u = val.toUpperCase();
  return (
    u === 'NO' ||
    u === 'N/A' ||
    u === 'NA' ||
    u.includes('NO APLICA') ||
    u === '?' ||
    u === 'X'
  );
}

function validEmail(val: string | null): string | null {
  if (!val) return null;
  const s = val.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) ? s : null;
}

function readExcel(): Map<string, ExcelClient> {
  const wb = xlsx.readFile(EXCEL_PATH);
  const ws = wb.Sheets[SHEET];
  if (!ws) throw new Error(`No existe la hoja "${SHEET}" en ${EXCEL_PATH}`);
  const rows: any[][] = xlsx.utils.sheet_to_json(ws, { header: 1, defval: null });

  let current: Section = 'MENSUAL';
  const map = new Map<string, ExcelClient>();

  for (let i = 2; i < rows.length; i++) {
    const r = rows[i];
    if (!r) continue;

    const b = (clean(r[1]) || '').toUpperCase();
    if (b === 'SEMESTRAL') { current = 'SEMESTRAL'; continue; }
    if (b === 'ANUAL') { current = 'ANUAL'; continue; }
    if (b === 'COMPAÑIAS ANUAL') { current = 'COMPANIA_SUPERCIAS'; continue; }
    if (b === 'IVA') { current = 'DEVOLUCION_IVA'; continue; }
    if (b === 'SACADOS') { current = 'SACADOS'; continue; }
    if (b.includes('CLAVES MAYRA')) { current = 'INTERNAL'; continue; }

    if (current === 'INTERNAL' || current === 'SACADOS') continue;

    const ruc = cleanRuc(r[3]);
    const razon = clean(r[1]);
    if (!razon && !ruc) continue;

    const key = ruc || `SIN_RUC_FILA_${i + 1}`;
    const prev = map.get(key);

    const item: ExcelClient = prev || {
      ruc: ruc || '',
      razonSocial: razon || '',
      section: current,
      anexo: null,
      iva: null,
      supercias: null,
      email: null,
      claveSri: null,
      fechaDecla: null,
      rows: [],
    };

    item.rows.push(i + 1);
    item.anexo = item.anexo || clean(r[6]);
    item.iva = item.iva || clean(r[7]);
    const sup = clean(r[13]);
    if (sup) item.supercias = item.supercias || sup;
    item.email = item.email || validEmail(clean(r[14]));
    item.claveSri = item.claveSri || clean(r[4]);
    item.fechaDecla = item.fechaDecla || clean(r[2]);

    if (current === 'COMPANIA_SUPERCIAS') item.section = 'COMPANIA_SUPERCIAS';
    map.set(key, item);
  }

  return map;
}

async function main() {
  const execute = process.argv.includes('--execute');
  console.log(`📂 Excel: ${EXCEL_PATH}`);
  console.log(`🔧 Modo: ${execute ? 'EJECUTAR (escribe en producción)' : 'SIMULACIÓN (no escribe)'}\n`);

  const excel = readExcel();
  console.log(`📊 Clientes únicos leídos del Excel (sin SACADOS): ${excel.size}`);

  const taxpayers = await prisma.taxpayer.findMany({
    select: {
      id: true,
      ruc: true,
      razonSocial: true,
      regimen: true,
      email: true,
      claveSri: true,
      fechaDecla: true,
      checkAnexo: true,
      checkIva: true,
      checkSupercias: true,
      checkIce: true,
      checkIess: true,
      checkSut: true,
      checkSalar: true,
      checkPatente: true,
      anexoDetalle: true,
      ivaDetalle: true,
      superciasDetalle: true,
      expSupercias: true,
    },
  });

  const byRuc = new Map<string, typeof taxpayers[number]>();
  const byName = new Map<string, typeof taxpayers[number]>();
  const normalizeName = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, ' ')
      .trim();
  for (const t of taxpayers) {
    if (t.ruc) {
      const r = t.ruc.trim();
      byRuc.set(r, t);
      if (r.startsWith('0')) byRuc.set(r.slice(1), t);
      else byRuc.set('0' + r, t);
    }
    if (t.razonSocial) byName.set(normalizeName(t.razonSocial), t);
  }

  const findClient = (ex: ExcelClient): typeof taxpayers[number] | undefined => {
    if (ex.ruc) {
      const direct = byRuc.get(ex.ruc);
      if (direct) return direct;
      if (ex.ruc.length === 12) {
        const withZero = byRuc.get('0' + ex.ruc);
        if (withZero) return withZero;
      }
    }
    return byName.get(normalizeName(ex.razonSocial));
  };

  const updates: Array<{ id: number; ruc: string | null; razonSocial: string; changes: Record<string, any> }> = [];
  const counts: Record<string, number> = {};
  const unmatched: Array<{ ruc: string; razonSocial: string; rows: number[] }> = [];
  const manualBoxes: Record<string, number> = {
    ICE: 0, IESS: 0, SUT: 0, SALAR: 0, PATENTE: 0, tipoRenta: 0, region: 0,
  };

  for (const [key, ex] of excel) {
    const tp = findClient(ex);
    if (!tp) {
      unmatched.push({ ruc: ex.ruc || key, razonSocial: ex.razonSocial, rows: ex.rows });
      continue;
    }

    const changes: Record<string, any> = {};

    // ANEXO: solo si hay un valor positivo y la casilla está apagada.
    if (!tp.checkAnexo && !isNegative(ex.anexo)) {
      changes.checkAnexo = true;
      counts.checkAnexo = (counts.checkAnexo || 0) + 1;
    }
    if (!tp.anexoDetalle && ex.anexo) {
      changes.anexoDetalle = ex.anexo;
      counts.anexoDetalle = (counts.anexoDetalle || 0) + 1;
    }

    // IVA: solo si hay valor positivo.
    if (!tp.checkIva && !isNegative(ex.iva)) {
      changes.checkIva = true;
      counts.checkIva = (counts.checkIva || 0) + 1;
    }
    if (!tp.ivaDetalle && ex.iva) {
      changes.ivaDetalle = ex.iva;
      counts.ivaDetalle = (counts.ivaDetalle || 0) + 1;
    }

    // SUPERCIAS: expediente o marca.
    if (!tp.checkSupercias && ex.supercias) {
      changes.checkSupercias = true;
      counts.checkSupercias = (counts.checkSupercias || 0) + 1;
    }
    if (!tp.superciasDetalle && ex.supercias) {
      changes.superciasDetalle = ex.supercias;
      counts.superciasDetalle = (counts.superciasDetalle || 0) + 1;
    }
    if (!tp.expSupercias && ex.supercias && /^\d+$/.test(ex.supercias.trim())) {
      changes.expSupercias = ex.supercias.trim();
      counts.expSupercias = (counts.expSupercias || 0) + 1;
    }

    // Email / clave SRI / fecha: solo si la BD está vacía.
    if (!tp.email && ex.email) {
      changes.email = ex.email;
      counts.email = (counts.email || 0) + 1;
    }
    if (!tp.claveSri && ex.claveSri) {
      changes.claveSri = ex.claveSri;
      counts.claveSri = (counts.claveSri || 0) + 1;
    }
    if (!tp.fechaDecla && ex.fechaDecla) {
      changes.fechaDecla = ex.fechaDecla;
      counts.fechaDecla = (counts.fechaDecla || 0) + 1;
    }

    // Conteo de cajas que quedan para llenar a mano.
    if (!tp.checkIce) manualBoxes.ICE++;
    if (!tp.checkIess) manualBoxes.IESS++;
    if (!tp.checkSut) manualBoxes.SUT++;
    if (!tp.checkSalar) manualBoxes.SALAR++;
    if (!tp.checkPatente) manualBoxes.PATENTE++;

    if (Object.keys(changes).length > 0) {
      updates.push({ id: tp.id, ruc: tp.ruc, razonSocial: tp.razonSocial, changes });
    }
  }

  console.log(`\n📋 Coincidencias con la base: ${excel.size - unmatched.length}/${excel.size}`);
  console.log(`✏️ Clientes con algo que completar: ${updates.length}`);
  console.log(`\n🔢 Cambios propuestos por campo:`);
  for (const [k, v] of Object.entries(counts)) console.log(`   ${k}: ${v}`);
  console.log(`\n📦 Cajas que quedan para llenar a mano (total de clientes):`);
  for (const [k, v] of Object.entries(manualBoxes)) console.log(`   ${k}: ${v}`);

  if (unmatched.length) {
    console.log(`\n⚠️ Sin coincidencia por RUC (${unmatched.length}):`);
    for (const u of unmatched.slice(0, 20)) {
      console.log(`   ${u.ruc} — ${u.razonSocial} (filas ${u.rows.join(', ')})`);
    }
  }

  const report = {
    fecha: new Date().toISOString(),
    modo: execute ? 'EXECUTE' : 'DRY_RUN',
    excelPath: EXCEL_PATH,
    excelUnicos: excel.size,
    coincidencias: excel.size - unmatched.length,
    clientesConCambios: updates.length,
    cambiosPorCampo: counts,
    cajasManuales: manualBoxes,
    sinCoincidencia: unmatched,
    detalleCambios: updates,
  };
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf8');
  console.log(`\n💾 Reporte: ${REPORT_PATH}`);

  if (!execute) {
    console.log('\n🔒 SIMULACIÓN: no se escribió nada. Ejecuta con --execute para aplicar.');
    return;
  }

  let applied = 0;
  for (const u of updates) {
    await prisma.taxpayer.update({ where: { id: u.id }, data: u.changes });
    applied++;
  }
  console.log(`\n✅ Aplicados: ${applied} clientes actualizados (solo campos vacíos).`);
}

main()
  .catch((e) => {
    console.error('❌ Error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
