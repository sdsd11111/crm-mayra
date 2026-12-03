/**
 * Fase 8 — Activar casillas IESS / SUT / SALAR (y Patente si coincide) a partir
 * del Excel real, SOLO donde la columna tenía algún valor (clave, monto o nota).
 *
 * No toca ICE (esa columna contiene honorarios, no marca de servicio).
 * No sobrescribe detalles ni claves. Solo enciende casillas apagadas.
 *
 * Uso:
 *   npx tsx src/scripts/phase8_activate_boxes.ts            (simulación)
 *   npx tsx src/scripts/phase8_activate_boxes.ts --execute  (aplica)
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

interface RowFlags {
  razonSocial: string;
  ruc: string;
  iess: string[];
  sut: string[];
  salar: string[];
  ice: string[];
  iva: string[];
  rows: number[];
}

function readFlags(): Map<string, RowFlags> {
  const wb = xlsx.readFile(EXCEL_PATH);
  const ws = wb.Sheets[SHEET];
  if (!ws) throw new Error(`No existe la hoja "${SHEET}"`);
  const rows: any[][] = xlsx.utils.sheet_to_json(ws, { header: 1, defval: null });

  let current = 'MENSUAL';
  const map = new Map<string, RowFlags>();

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
    const item: RowFlags = map.get(key) || {
      razonSocial: razon || '',
      ruc: ruc || '',
      iess: [],
      sut: [],
      salar: [],
      ice: [],
      iva: [],
      rows: [],
    };
    item.rows.push(i + 1);
    const iess = clean(r[11]);
    const sut = clean(r[10]);
    const salar = clean(r[9]);
    const ice = clean(r[5]);
    const iva = clean(r[7]);
    if (iess) item.iess.push(iess);
    if (sut) item.sut.push(sut);
    if (salar) item.salar.push(salar);
    if (ice) item.ice.push(ice);
    if (iva) item.iva.push(iva);
    map.set(key, item);
  }

  return map;
}

function readPatenteNames(): string[] {
  const wb = xlsx.readFile(EXCEL_PATH);
  const ws = wb.Sheets[PATENTES_SHEET];
  if (!ws) return [];
  const rows: any[][] = xlsx.utils.sheet_to_json(ws, { header: 1, defval: null });
  const names: string[] = [];
  for (const r of rows) {
    const name = clean(r?.[0]);
    if (name && !/INGRESADO/i.test(name)) names.push(name);
  }
  return names;
}

async function main() {
  const execute = process.argv.includes('--execute');
  const includeIce = process.argv.includes('--ice');
  console.log(`📂 Excel: ${EXCEL_PATH}`);
  console.log(`🔧 Modo: ${execute ? 'EJECUTAR' : 'SIMULACIÓN'}`);
  console.log(`🧊 ICE masivo: ${includeIce ? 'SÍ (--ice)' : 'NO (solo casos confirmados a mano)'}\n`);

  const flags = readFlags();
  const taxpayers = await prisma.taxpayer.findMany({
    select: {
      id: true,
      ruc: true,
      razonSocial: true,
      checkIess: true,
      checkSut: true,
      checkSalar: true,
      checkIce: true,
      checkIva: true,
      checkPatente: true,
      iceDetalle: true,
      ivaDetalle: true,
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

  const find = (f: RowFlags) => {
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

  const updates: Array<{ id: number; razonSocial: string; changes: Record<string, any>; evidence: string[] }> = [];
  const counts = { checkIess: 0, checkSut: 0, checkSalar: 0, checkIce: 0, checkIva: 0 };
  const iceCandidates: Array<{ razonSocial: string; values: string[] }> = [];
  let withIess = 0;
  let withSut = 0;
  let withSalar = 0;
  let withIce = 0;

  for (const f of flags.values()) {
    const t = find(f);
    if (!t) continue;

    const changes: Record<string, any> = {};
    const evidence: string[] = [];

    if (!t.checkIess && f.iess.length > 0) {
      changes.checkIess = true;
      counts.checkIess++;
      evidence.push(`IESS: ${f.iess.slice(0, 3).join(' / ')}`);
    }
    if (!t.checkSut && f.sut.length > 0) {
      changes.checkSut = true;
      counts.checkSut++;
      evidence.push(`SUT: ${f.sut.slice(0, 3).join(' / ')}`);
    }
    if (!t.checkSalar && f.salar.length > 0) {
      changes.checkSalar = true;
      counts.checkSalar++;
      evidence.push(`SALAR: ${f.salar.slice(0, 3).join(' / ')}`);
    }
    // ICE: la columna mezcla honorarios con ICE real. Solo se marca en masa si
    // se pide explícitamente con --ice; por defecto se omite.
    if (f.ice.length > 0) {
      withIce++;
      if (includeIce) {
        if (!t.checkIce) {
          changes.checkIce = true;
          counts.checkIce++;
          evidence.push(`ICE: ${f.ice.slice(0, 3).join(' / ')}`);
        }
        if (!t.iceDetalle) changes.iceDetalle = f.ice[0];
      }
    }
    // IVA: seguridad extra, si la columna trae valor y estaba apagado.
    if (f.iva.length > 0) {
      if (!t.checkIva) {
        changes.checkIva = true;
        counts.checkIva++;
        evidence.push(`IVA: ${f.iva.slice(0, 3).join(' / ')}`);
      }
      if (!t.ivaDetalle) changes.ivaDetalle = f.iva[0];
    }

    if (f.iess.length) withIess++;
    if (f.sut.length) withSut++;
    if (f.salar.length) withSalar++;

    if (f.ice.length) {
      iceCandidates.push({ razonSocial: t.razonSocial, values: f.ice.slice(0, 3) });
    }

    if (Object.keys(changes).length > 0) {
      updates.push({ id: t.id, razonSocial: t.razonSocial, changes, evidence });
    }
  }

  // Patente: lista explícita de la hoja PATENTES
  const patenteNames = readPatenteNames();
  const patenteUpdates: Array<{ id: number; razonSocial: string }> = [];
  for (const name of patenteNames) {
    const t = byName.get(normalizeName(name));
    if (t && !t.checkPatente) {
      patenteUpdates.push({ id: t.id, razonSocial: t.razonSocial });
    }
  }

  console.log(`📊 Clientes con algo en la columna IESS: ${withIess}`);
  console.log(`📊 Clientes con algo en la columna SUT: ${withSut}`);
  console.log(`📊 Clientes con algo en la columna SALAR: ${withSalar}`);
  console.log(`📊 Clientes con algo en la columna ICE: ${withIce}`);
  console.log(`\n✏️ Casillas a activar:`);
  console.log(`   checkIess: ${counts.checkIess}`);
  console.log(`   checkSut: ${counts.checkSut}`);
  console.log(`   checkSalar: ${counts.checkSalar}`);
  console.log(`   checkIce: ${counts.checkIce}`);
  console.log(`   checkIva: ${counts.checkIva}`);
  console.log(`   checkPatente (hoja PATENTES): ${patenteUpdates.length}`);

  if (iceCandidates.length) {
    console.log(`\n🧊 Ejemplos de ICE que se marcarán:`);
    for (const c of iceCandidates.slice(0, 8)) {
      console.log(`   ${c.razonSocial} → ${c.values.join(' / ')}`);
    }
  }

  if (updates.length) {
    console.log(`\nEjemplos de lo que se activará:`);
    for (const u of updates.slice(0, 12)) {
      console.log(`   ${u.razonSocial}: ${u.evidence.join(' | ')}`);
    }
  }

  const report = {
    fecha: new Date().toISOString(),
    modo: execute ? 'EXECUTE' : 'DRY_RUN',
    counts,
    patente: patenteUpdates,
    iceCandidates,
    updates,
  };
  const reportPath = path.resolve(
    __dirname,
    `../../../backups/phase8_activate_boxes_${new Date().toISOString().replace(/[:.]/g, '-')}.json`
  );
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
  console.log(`\n💾 Reporte: ${reportPath}`);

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
  console.log(`\n✅ Aplicado: ${applied} cliente(s) con IESS/SUT/SALAR + ${patenteUpdates.length} con Patente.`);
}

main()
  .catch((e) => {
    console.error('❌ Error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
