import * as path from 'path';
import * as openpyxl from 'fs';
import { prisma } from '../lib/prisma';
import { TaxRegime, BillingFrequency } from '@prisma/client';
import { extractNovenoDigito } from '../utils/sriUtils';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const xlsx = require('xlsx');

interface RawClientRow {
  rowNum: number;
  section: string;
  razonSocial: string;
  fechaDecla: string | null;
  ruc: string | null;
  claveSri: string | null;
  montoColF: number | string | null;
  anexo: string | null;
  iva: string | null;
  claveFirma: string | null;
  claveSalar: string | null;
  claveSut: string | null;
  claveIess: string | null;
  montoColM: number | string | null;
  supercias: string | null;
  email: string | null;
}

interface ConsolidatedTaxpayer {
  ruc: string;
  razonSocial: string;
  fechaDecla: string | null;
  novenoDigito: number | null;
  regimen: TaxRegime;
  email: string | null;
  claveSri: string | null;
  claveFirma: string | null;
  claveSalar: string | null;
  claveSut: string | null;
  claveIess: string | null;
  claveSupercias: string | null;
  superciasDetalle: string | null;
  checkDecla: boolean;
  checkAnexo: boolean;
  checkIva: boolean;
  checkSupercias: boolean;
  anexoDetalle: string | null;
  ivaDetalle: string | null;
  autoBillFreq: BillingFrequency;
  autoBillAmount: number;
  servicesBreakdown: Array<{ concepto: string; monto: number }>;
  sourceRows: number[];
}

function cleanString(val: any): string | null {
  if (val === undefined || val === null) return null;
  const str = String(val).trim();
  return str.length > 0 ? str : null;
}

function cleanRuc(val: any): string | null {
  if (!val) return null;
  let str = String(val).trim().replace(/\.0$/, '');
  str = str.replace(/[^0-9]/g, '');
  if (!str) return null;
  // Si la cédula perdió el 0 inicial por ser número en Excel (9 dígitos -> 10)
  if (str.length === 9) str = '0' + str;
  // Si el RUC perdió el 0 inicial (12 dígitos que no son provincia 10-24)
  if (str.length === 12 && !str.startsWith('10') && !str.startsWith('11') && !str.startsWith('12') && !str.startsWith('17') && !str.startsWith('18') && !str.startsWith('19') && !str.startsWith('20') && !str.startsWith('21') && !str.startsWith('22') && !str.startsWith('23') && !str.startsWith('24')) {
    str = '0' + str;
  }
  return str;
}

function parseAmount(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  const cleaned = String(val).replace(/[^0-9.,]/g, '').replace(',', '.');
  const num = parseFloat(cleaned);
  return isNaN(num) ? 0 : num;
}

export async function runMigration(isExecute: boolean = false) {
  const filePath = path.resolve('docs', 'CLIENTES OFICINA NUEVO.xlsx');
  console.log(`📂 Leyendo archivo: ${filePath}`);

  const workbook = xlsx.readFile(filePath);
  const sheetName = 'LISTADO CLIENTES ';
  const sheet = workbook.Sheets[sheetName];

  if (!sheet) {
    throw new Error(`No se encontró la hoja "${sheetName}" en el archivo Excel.`);
  }

  // Convertir a matriz de filas crudas (array de arrays)
  const rows: any[][] = xlsx.utils.sheet_to_json(sheet, { header: 1, defval: null });
  console.log(`📊 Total filas leídas del Excel: ${rows.length}`);

  let currentSection = 'MENSUAL';
  const rawRecords: RawClientRow[] = [];
  const excludedRecords: Array<{ row: number; razon: string; motivo: string }> = [];

  for (let i = 2; i < rows.length; i++) {
    const r = rows[i];
    const rowNum = i + 1; // 1-based row in Excel

    const colA = cleanString(r[0]);
    const colB = cleanString(r[1]); // RAZON SOCIAL o Encabezado Sección
    const colC = cleanString(r[2]); // FECHA DECLA
    const colD = cleanRuc(r[3]);    // RUC / CEDULA
    const colE = cleanString(r[4]); // CLAVE SRI
    const colF = r[5];              // MENSUAL / ICE
    const colG = cleanString(r[6]); // ANEXO
    const colH = cleanString(r[7]); // IVA
    const colI = cleanString(r[8]); // FIRMA
    const colJ = cleanString(r[9]); // SALAR
    const colK = cleanString(r[10]); // SUT
    const colL = cleanString(r[11]); // IESS
    const colM = r[12];             // MONTO COL 13
    const colN = cleanString(r[13]); // SUPERCIAS
    const colO = cleanString(r[14]); // EMAIL

    const bUpper = (colB || '').toUpperCase();

    // Detectores de salto de sección
    if (bUpper === 'SEMESTRAL') {
      currentSection = 'SEMESTRAL';
      continue;
    } else if (bUpper === 'ANUAL') {
      currentSection = 'ANUAL';
      continue;
    } else if (bUpper === 'COMPAÑIAS ANUAL') {
      currentSection = 'COMPANIA_SUPERCIAS';
      continue;
    } else if (bUpper === 'IVA') {
      currentSection = 'DEVOLUCION_IVA_3RA_EDAD';
      continue;
    } else if (bUpper.includes('CLAVES MAYRA')) {
      currentSection = 'MAYRA_INTERNAL';
      continue;
    } else if (bUpper === 'SACADOS') {
      currentSection = 'INACTIVO_CERRADO';
      continue;
    }

    if (currentSection === 'MAYRA_INTERNAL') {
      excludedRecords.push({ row: rowNum, razon: colB || 'Sin razón', motivo: 'Credenciales privadas de Mayra Castillo' });
      continue;
    }

    // Omitir filas vacías
    if (!colB && !colD) {
      continue;
    }

    rawRecords.push({
      rowNum,
      section: currentSection,
      razonSocial: colB || `CONTRIBUYENTE S/N (Fila ${rowNum})`,
      fechaDecla: colC,
      ruc: colD,
      claveSri: colE,
      montoColF: colF,
      anexo: colG,
      iva: colH,
      claveFirma: colI,
      claveSalar: colJ,
      claveSut: colK,
      claveIess: colL,
      montoColM: colM,
      supercias: colN,
      email: colO,
    });
  }

  console.log(`🔍 Registros operativos capturados: ${rawRecords.length}`);
  console.log(`⛔ Registros excluidos (Claves internas Mayra): ${excludedRecords.length}`);

  // Consolidación de registros por RUC único
  const consolidatedMap = new Map<string, ConsolidatedTaxpayer>();
  let syntheticIdCounter = 1;

  for (const raw of rawRecords) {
    // Si no tiene RUC, creamos una clave sintética única basada en la fila
    const rucKey = raw.ruc || `SIN_RUC_FILA_${raw.rowNum}`;

    let regime: TaxRegime = TaxRegime.MENSUAL;
    let billFreq: BillingFrequency = BillingFrequency.MENSUAL;

    if (raw.section === 'SEMESTRAL') {
      regime = TaxRegime.SEMESTRAL;
      billFreq = BillingFrequency.SEMESTRAL;
    } else if (raw.section === 'ANUAL') {
      regime = TaxRegime.ANUAL;
      billFreq = BillingFrequency.ANUAL;
    } else if (raw.section === 'COMPANIA_SUPERCIAS') {
      regime = TaxRegime.COMPANIA_SUPERCIAS;
      billFreq = BillingFrequency.ANUAL;
    } else if (raw.section === 'DEVOLUCION_IVA_3RA_EDAD') {
      regime = TaxRegime.DEVOLUCION_IVA_3RA_EDAD;
      billFreq = BillingFrequency.NONE;
    } else if (raw.section === 'INACTIVO_CERRADO') {
      continue; // SACADOS excluidos por instrucción del usuario
    }

    const monto1 = parseAmount(raw.montoColF);
    const monto2 = parseAmount(raw.montoColM);
    const totalRowAmount = monto1 + monto2;

    const services: Array<{ concepto: string; monto: number }> = [];
    if (monto1 > 0) {
      services.push({ concepto: `Servicio ${raw.section}`, monto: monto1 });
    }
    if (monto2 > 0) {
      services.push({ concepto: `Servicio Adicional / Anual`, monto: monto2 });
    }

    if (consolidatedMap.has(rucKey)) {
      // MERGE DE REGISTRO DUPLICADO
      const existing = consolidatedMap.get(rucKey)!;
      existing.sourceRows.push(raw.rowNum);

      // Si el existente es mensual y viene de supercias, el régimen maestro es COMPANIA_SUPERCIAS
      if (raw.section === 'COMPANIA_SUPERCIAS') {
        existing.regimen = TaxRegime.COMPANIA_SUPERCIAS;
        existing.checkSupercias = true;
      }
      if (raw.section === 'INACTIVO_CERRADO') {
        existing.regimen = TaxRegime.INACTIVO_CERRADO;
      }

      // Consolidar credenciales sin sobrescribir con nulos
      existing.claveSri = existing.claveSri || raw.claveSri;
      existing.claveFirma = existing.claveFirma || raw.claveFirma;
      existing.claveSalar = existing.claveSalar || raw.claveSalar;
      existing.claveSut = existing.claveSut || raw.claveSut;
      existing.claveIess = existing.claveIess || raw.claveIess;
      existing.claveSupercias = existing.claveSupercias || raw.supercias;
      existing.email = existing.email || raw.email;
      existing.fechaDecla = existing.fechaDecla || raw.fechaDecla;

      // Consolidar checks
      if (raw.anexo) {
        existing.checkAnexo = true;
        existing.anexoDetalle = raw.anexo;
      }
      if (raw.iva) {
        existing.checkIva = true;
        existing.ivaDetalle = raw.iva;
      }
      if (raw.supercias) {
        existing.checkSupercias = true;
        existing.superciasDetalle = raw.supercias;
      }

      // Sumar honorarios y desgloses
      if (services.length > 0) {
        existing.servicesBreakdown.push(...services);
        existing.autoBillAmount += totalRowAmount;
      }
    } else {
      // NUEVO REGISTRO
      const noveno = raw.ruc ? extractNovenoDigito(raw.ruc) : null;

      consolidatedMap.set(rucKey, {
        ruc: raw.ruc || `SIN_RUC_${syntheticIdCounter++}`,
        razonSocial: raw.razonSocial,
        fechaDecla: raw.fechaDecla,
        novenoDigito: noveno,
        regimen: regime,
        email: raw.email,
        claveSri: raw.claveSri,
        claveFirma: raw.claveFirma,
        claveSalar: raw.claveSalar,
        claveSut: raw.claveSut,
        claveIess: raw.claveIess,
        claveSupercias: raw.supercias,
        superciasDetalle: raw.supercias,
        checkDecla: regime !== TaxRegime.DEVOLUCION_IVA_3RA_EDAD,
        checkAnexo: Boolean(raw.anexo),
        checkIva: Boolean(raw.iva),
        checkSupercias: regime === TaxRegime.COMPANIA_SUPERCIAS || Boolean(raw.supercias),
        anexoDetalle: raw.anexo,
        ivaDetalle: raw.iva,
        autoBillFreq: billFreq,
        autoBillAmount: totalRowAmount,
        servicesBreakdown: services,
        sourceRows: [raw.rowNum],
      });
    }
  }

  const finalTaxpayers = Array.from(consolidatedMap.values());
  console.log(`\n======================================================`);
  console.log(`📋 REPORTE DE CONSOLIDACIÓN (DRY-RUN)`);
  console.log(`======================================================`);
  console.log(`🔹 Total de Contribuyentes Únicos a migrar: ${finalTaxpayers.length}`);

  const byRegime: Record<string, number> = {};
  let totalBillingSum = 0;
  for (const t of finalTaxpayers) {
    byRegime[t.regimen] = (byRegime[t.regimen] || 0) + 1;
    totalBillingSum += t.autoBillAmount;
  }

  console.log(`🔹 Distribución por Régimen:`, byRegime);
  console.log(`🔹 Total de Facturación Mensual proyectada: $${totalBillingSum.toFixed(2)}`);
  console.log(`🔹 Clientes consolidados con múltiples filas: ${finalTaxpayers.filter(t => t.sourceRows.length > 1).length}`);

  if (!isExecute) {
    console.log(`\n🔒 MODO DRY-RUN ACTIVO: Cero escrituras en la base de datos.`);
    console.log(`Ejecute con --execute para aplicar los cambios a la base de datos local.`);
    return { success: true, count: finalTaxpayers.length };
  }

  console.log(`\n🚀 INICIANDO ESCRITURA EN BASE DE DATOS LOCAL...`);

  let createdCount = 0;
  let updatedCount = 0;

  for (const item of finalTaxpayers) {
    // 1. Obtener o crear ClientOwner
    // Teléfono seguro provisional
    const safePhone = `PENDING_${item.ruc}`;

    // Buscar si ya existe el taxpayer por RUC
    const existingTaxpayer = await prisma.taxpayer.findUnique({
      where: { ruc: item.ruc },
      include: { clientOwner: true },
    });

    if (existingTaxpayer) {
      // Actualizar registro existente
      await prisma.taxpayer.update({
        where: { id: existingTaxpayer.id },
        data: {
          razonSocial: item.razonSocial,
          fechaDecla: item.fechaDecla,
          novenoDigito: item.novenoDigito,
          regimen: item.regimen,
          email: item.email || existingTaxpayer.email,
          claveSri: item.claveSri || existingTaxpayer.claveSri,
          claveFirma: item.claveFirma || existingTaxpayer.claveFirma,
          claveSalar: item.claveSalar || existingTaxpayer.claveSalar,
          claveSut: item.claveSut || existingTaxpayer.claveSut,
          claveIess: item.claveIess || existingTaxpayer.claveIess,
          claveSupercias: item.claveSupercias || existingTaxpayer.claveSupercias,
          superciasDetalle: item.superciasDetalle || existingTaxpayer.superciasDetalle,
          checkDecla: item.checkDecla,
          checkAnexo: item.checkAnexo,
          checkIva: item.checkIva,
          checkSupercias: item.checkSupercias,
          anexoDetalle: item.anexoDetalle || existingTaxpayer.anexoDetalle,
          ivaDetalle: item.ivaDetalle || existingTaxpayer.ivaDetalle,
          autoBillFreq: item.autoBillFreq,
          autoBillAmount: item.autoBillAmount > 0 ? item.autoBillAmount : existingTaxpayer.autoBillAmount,
          servicesBreakdown: JSON.stringify(item.servicesBreakdown),
        },
      });
      updatedCount++;
    } else {
      // Crear nuevo ClientOwner y Taxpayer
      const clientOwner = await prisma.clientOwner.create({
        data: {
          fullName: item.razonSocial,
          whatsappPhone: safePhone,
          securityPin: '0000',
          isVip: false,
          notes: `Migrado desde Excel (Filas: ${item.sourceRows.join(', ')})`,
        },
      });

      await prisma.taxpayer.create({
        data: {
          clientOwnerId: clientOwner.id,
          razonSocial: item.razonSocial,
          ruc: item.ruc,
          fechaDecla: item.fechaDecla,
          novenoDigito: item.novenoDigito,
          regimen: item.regimen,
          email: item.email,
          claveSri: item.claveSri,
          claveFirma: item.claveFirma,
          claveSalar: item.claveSalar,
          claveSut: item.claveSut,
          claveIess: item.claveIess,
          claveSupercias: item.claveSupercias,
          superciasDetalle: item.superciasDetalle,
          checkDecla: item.checkDecla,
          checkAnexo: item.checkAnexo,
          checkIva: item.checkIva,
          checkSupercias: item.checkSupercias,
          anexoDetalle: item.anexoDetalle,
          ivaDetalle: item.ivaDetalle,
          autoBillFreq: item.autoBillFreq,
          autoBillAmount: item.autoBillAmount,
          servicesBreakdown: JSON.stringify(item.servicesBreakdown),
        },
      });
      createdCount++;
    }
  }

  console.log(`\n✅ MIGRACIÓN LOCAL COMPLETADA EXITOSAMENTE:`);
  console.log(`   🟢 Creados nuevos: ${createdCount}`);
  console.log(`   🟡 Actualizados existentes: ${updatedCount}`);
  console.log(`   Total procesados: ${createdCount + updatedCount}`);

  return { success: true, createdCount, updatedCount };
}

if (require.main === module) {
  const isExecute = process.argv.includes('--execute');
  runMigration(isExecute)
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('❌ Error en migración:', err);
      process.exit(1);
    });
}
