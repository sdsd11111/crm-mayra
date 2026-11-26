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

const RECURRING_KEYWORDS = [
  { key: 'IVA', label: 'Declaración IVA', freq: 'MENSUAL' },
  { key: 'SEMESTRAL', label: 'Declaración IVA Semestral', freq: 'SEMESTRAL' },
  { key: 'RENTA', label: 'Declaración Impuesto a la Renta', freq: 'ANUAL' },
  { key: 'ATS', label: 'Anexo Transaccional (ATS)', freq: 'MENSUAL' },
  { key: 'ANEXO', label: 'Anexos Tributarios', freq: 'MENSUAL' },
  { key: 'IESS', label: 'Planillas IESS / SUT', freq: 'MENSUAL' },
  { key: 'CONTABILIDAD', label: 'Contabilidad Mensual', freq: 'MENSUAL' },
  { key: 'DECLARACION', label: 'Declaración Tributaria', freq: 'MENSUAL' },
];

async function syncServices() {
  const wb = XLSX.readFile('D:/Abel paginas/Ing Mayra/CRM Mayra/docs/CARTERA CLIENTES.xlsx');

  const sheetIndex = wb.SheetNames
    .filter((n) => n.trim().toUpperCase() !== 'ARCHIVO' && n.trim().toUpperCase() !== 'CONSOLIDADO CXC')
    .map((name) => ({
      rawName: name,
      n: norm(name),
      words: norm(name).split(' ').filter((w) => w.length > 2),
    }));

  const zeroTaxpayers = await prisma.taxpayer.findMany({
    where: { autoBillAmount: 0 },
    select: { id: true, clientOwnerId: true, razonSocial: true, ruc: true, autoBillFreq: true },
  });

  console.log(`Contribuyentes con tarifa $0.00 encontrados: ${zeroTaxpayers.length}`);

  let updated = 0;
  let matchedWithoutServices = 0;
  let notMatched = 0;

  for (const tp of zeroTaxpayers) {
    const tn = norm(tp.razonSocial);
    const match = sheetIndex.find(
      (s) =>
        tn.includes(s.n) ||
        s.n.includes(tn) ||
        (s.words.length >= 2 && s.words.every((w) => tn.includes(w)))
    );

    if (!match) {
      notMatched++;
      continue;
    }

    const rows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[match.rawName], { header: 1, defval: '' });
    const serviceMap = new Map<string, { id: string; concepto: string; monto: number; freq: string }>();

    for (const r of rows) {
      const desc = String(r[0] ?? '').trim();
      if (!desc) continue;
      const upperDesc = desc.toUpperCase();
      if (
        upperDesc.includes('TOTAL') ||
        upperDesc.includes('PAGADO') ||
        upperDesc.includes('PAGO AL SRI') ||
        upperDesc.includes('PAGO SRI') ||
        upperDesc.includes('MULTA') ||
        upperDesc.includes('TRABAJOS REALIZADOS')
      ) {
        continue;
      }

      // Find numeric amount in columns 1..3
      let val = 0;
      for (let c = 1; c <= 3; c++) {
        if (typeof r[c] === 'number' && !isNaN(r[c]) && r[c] > 0 && r[c] < 5000) {
          val = Number(r[c].toFixed(2));
          break;
        }
      }
      if (val <= 0) continue;

      const kw = RECURRING_KEYWORDS.find((k) => upperDesc.includes(k.key));
      if (kw) {
        serviceMap.set(kw.key, {
          id: `svc_${kw.key.toLowerCase()}`,
          concepto: kw.label,
          monto: val,
          freq: kw.freq,
        });
      }
    }

    const services = Array.from(serviceMap.values());
    if (services.length === 0) {
      matchedWithoutServices++;
      continue;
    }

    const total = Number(services.reduce((acc, s) => acc + s.monto, 0).toFixed(2));

    await prisma.taxpayer.update({
      where: { id: tp.id },
      data: {
        servicesBreakdown: JSON.stringify(services),
        autoBillAmount: total,
      },
    });

    updated++;
    if (tp.clientOwnerId === 34) {
      console.log(`📌 Cliente 34 (${tp.razonSocial}) actualizado -> Total: $${total}, Servicios:`, services);
    }
  }

  console.log('\n=== RESUMEN SINCRONIZACIÓN DE SERVICIOS ===');
  console.log(`✅ Actualizados con servicios reales: ${updated}`);
  console.log(`ℹ️  Coincidieron pero sin servicios recurrentes claros: ${matchedWithoutServices}`);
  console.log(`❓ Sin hoja coincidente en CARTERA CLIENTES.xlsx: ${notMatched}`);
  process.exit(0);
}

syncServices().catch((err) => {
  console.error(err);
  process.exit(1);
});
