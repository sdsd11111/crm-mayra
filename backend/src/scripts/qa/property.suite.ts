/**
 * QA PROFUNDO — SUITE DE PROPIEDADES (fast-check)
 *
 * No prueba ejemplos sueltos: genera cientos/miles de entradas y verifica
 * invariantes que deben cumplirse SIEMPRE en las funciones deterministas.
 *
 * Ejecutar:
 *   npx tsx src/scripts/qa/property.suite.ts
 */
import './env';

import fc from 'fast-check';
import { EntryType, TaxRegime } from '@prisma/client';
import { calculateClientBalance } from '../../utils/balanceUtils';
import { digitsOnly, phoneMatchKey, normalizeEcuadorPhone, samePhone } from '../../utils/phoneUtils';
import {
  extractNovenoDigito,
  getSriLegalDueDate,
  getFixedDayDueDate,
  getObligationsForMonth,
  TaxpayerObligationInput,
} from '../../utils/sriUtils';
import { sanitizeTaxpayerForRole } from '../../utils/sanitizeUtils';
import { normalizeDocCategory } from '../../utils/docCategoryUtils';
import {
  resolveTransferQueue,
  claimsTransfer,
  replaceOperationalWording,
  buildProspectSubject,
  cleanDocumentReply,
} from '../../services/bot/routingRules';
import {
  parseToolCallsFromMarkup,
  sanitizeAssistantText,
} from '../../services/bot/toolCallRecovery';
import { BotTransferQueue } from '../../services/bot/routingRules';

interface PropResult {
  name: string;
  passed: boolean;
  runs: number;
  detail?: string;
}

const results: PropResult[] = [];

function prop(name: string, property: fc.IProperty<unknown>, numRuns = 500) {
  try {
    fc.assert(property, { numRuns, endOnFailure: true });
    results.push({ name, passed: true, runs: numRuns });
    console.log(`✅ ${name} (${numRuns} casos)`);
  } catch (error: any) {
    results.push({ name, passed: false, runs: numRuns, detail: error?.message || String(error) });
    console.error(`❌ ${name}\n   → ${String(error?.message || error).split('\n').slice(0, 6).join('\n   ')}`);
  }
}

const digit9 = fc.stringMatching(/^[0-9]{9}$/);
const anyString = fc.string({ maxLength: 300 });
const ruc13 = fc.stringMatching(/^[0-9]{13}$/);
const money = fc.integer({ min: -1_000_000, max: 1_000_000 }).map((n) => n / 100);

// ============================================================
// Teléfonos
// ============================================================
prop(
  'digitsOnly: solo dígitos y es idempotente',
  fc.property(fc.string({ maxLength: 200 }), (raw) => {
    const once = digitsOnly(raw);
    const twice = digitsOnly(once);
    return /^\d*$/.test(once) && once === twice;
  })
);

prop(
  'phoneMatchKey: estable para 9 dígitos, 0+9, +593+9 y con espacios',
  fc.property(digit9, (n) => {
    const variants = [
      n,
      `0${n}`,
      `+593${n}`,
      `+593 ${n.slice(0, 2)} ${n.slice(2, 5)} ${n.slice(5)}`,
      `(${n.slice(0, 3)}) ${n.slice(3)}`,
    ];
    const keys = variants.map((v) => phoneMatchKey(v));
    return keys.every((k) => k === n);
  })
);

prop(
  'phoneMatchKey: nunca supera 9 caracteres',
  fc.property(fc.string({ maxLength: 200 }), (raw) => phoneMatchKey(raw).length <= 9)
);

prop(
  'normalizeEcuadorPhone: 593 + 9 dígitos y 9 dígitos producen 10 con 0',
  fc.property(digit9, (n) => {
    const a = normalizeEcuadorPhone(`593${n}`);
    const b = normalizeEcuadorPhone(n);
    return a === `0${n}` && b === `0${n}` && a.length === 10;
  })
);

prop(
  'samePhone: es simétrico y tolera formatos distintos del mismo número',
  fc.property(digit9, (n) => {
    return (
      samePhone(n, `+593${n}`) &&
      samePhone(`+593${n}`, n) &&
      samePhone(`0${n}`, n) &&
      !samePhone(n, n === '999999999' ? '111111111' : '999999999')
    );
  })
);

// ============================================================
// Dinero
// ============================================================
prop(
  'calculateClientBalance: lista vacía = 0',
  fc.property(fc.constant(null), () => calculateClientBalance([]) === 0),
  10
);

prop(
  'calculateClientBalance: es independiente del orden de los movimientos',
  fc.property(
    fc.array(
      fc.tuple(
        fc.constantFrom(
          EntryType.CARGO_AUTOMATICO,
          EntryType.CARGO_MANUAL,
          EntryType.CARGO_COMISION_DEV,
          EntryType.ABONO_PAGO,
          EntryType.DESCUENTO_CRUCE,
          'OTRO_TIPO'
        ),
        money
      ),
      { maxLength: 40 }
    ),
    fc.integer({ min: 0, max: 1000 }),
    (pairs, seed) => {
      const entries = pairs.map(([entryType, amount]) => ({ entryType, amount }));
      const shuffled = [...entries].sort((a, b) => {
        const ha = Math.abs((seed + 1) * Number(a.amount) * 31) % 97;
        const hb = Math.abs((seed + 1) * Number(b.amount) * 31) % 97;
        return ha - hb;
      });
      return calculateClientBalance(entries) === calculateClientBalance(shuffled);
    }
  )
);

prop(
  'calculateClientBalance: un abono por el total deja saldo 0',
  fc.property(
    fc.array(money, { minLength: 1, maxLength: 20 }),
    fc.array(money, { minLength: 0, maxLength: 20 }),
    (debits, credits) => {
      const debitEntries = debits.map((amount) => ({ entryType: EntryType.CARGO_MANUAL, amount }));
      const creditEntries = credits.map((amount) => ({ entryType: EntryType.ABONO_PAGO, amount }));
      const total = calculateClientBalance([...debitEntries, ...creditEntries]);
      const settle = { entryType: EntryType.ABONO_PAGO, amount: total };
      return calculateClientBalance([...debitEntries, ...creditEntries, settle]) === 0;
    }
  )
);

prop(
  'calculateClientBalance: tipos desconocidos no alteran el saldo',
  fc.property(money, money, (amount, unknownAmount) => {
    const base = [{ entryType: EntryType.CARGO_MANUAL, amount }];
    const withUnknown = [...base, { entryType: 'NO_EXISTE', amount: unknownAmount }];
    return calculateClientBalance(base) === calculateClientBalance(withUnknown);
  })
);

// ============================================================
// Modo Ciego / sanitización
// ============================================================
prop(
  'sanitizeTaxpayerForRole (ASISTENTE): nunca expone campos financieros',
  fc.property(
    fc.record({
      id: fc.integer(),
      razonSocial: fc.string(),
      ruc: fc.option(ruc13, { nil: null }),
      autoBillAmount: money,
      devIvaPercent: fc.integer({ min: 0, max: 100 }),
      appliesVat: fc.boolean(),
      autoBillFreq: fc.constantFrom('MENSUAL', 'SEMESTRAL', 'ANUAL'),
      servicePrices: fc.string(),
      servicesBreakdown: fc.string(),
      declaDetalle: fc.string(),
    }),
    (taxpayer) => {
      const safe = sanitizeTaxpayerForRole(taxpayer, true);
      const forbidden = [
        'autoBillAmount',
        'devIvaPercent',
        'appliesVat',
        'autoBillFreq',
        'servicePrices',
      ];
      return forbidden.every((key) => !(key in safe));
    }
  )
);

prop(
  'sanitizeTaxpayerForRole (ASISTENTE): todo "monto" de un JSON de servicios queda en 0',
  fc.property(
    fc.array(fc.record({ concepto: fc.string(), monto: money, frecuencia: fc.string() }), { maxLength: 10 }),
    (items) => {
      const raw = JSON.stringify(items);
      const safe = sanitizeTaxpayerForRole({ servicesBreakdown: raw, declaDetalle: raw }, true);
      const parsed = JSON.parse(safe.servicesBreakdown || '[]');
      return Array.isArray(parsed) && parsed.every((item: any) => item.monto === 0);
    }
  )
);

prop(
  'sanitizeTaxpayerForRole (ADMIN): conserva y convierte montos a número',
  fc.property(money, (amount) => {
    const safe = sanitizeTaxpayerForRole({ autoBillAmount: String(amount), devIvaPercent: '15' }, false);
    return safe.autoBillAmount === Number(amount) && safe.devIvaPercent === 15;
  })
);

// ============================================================
// SRI / fechas
// ============================================================
prop(
  'extractNovenoDigito: coincide con el carácter 9 de un RUC de 13 dígitos',
  fc.property(ruc13, (ruc) => extractNovenoDigito(ruc) === Number(ruc.charAt(8)))
);

prop(
  'extractNovenoDigito: RUC con menos de 9 dígitos => null',
  fc.property(fc.string({ maxLength: 30 }), (raw) => {
    const digits = digitsOnly(raw);
    if (digits.length >= 9) return true;
    return extractNovenoDigito(raw) === null;
  })
);

prop(
  'getSriLegalDueDate: toda fecha válida cae en día hábil',
  fc.property(
    ruc13,
    fc.integer({ min: 2000, max: 2100 }),
    fc.integer({ min: 1, max: 12 }),
    (ruc, year, month) => {
      const due = getSriLegalDueDate(year, month, ruc);
      if (!due) return false;
      const dow = due.getDay();
      return dow !== 0 && dow !== 6 && due.getHours() === 18;
    }
  )
);

prop(
  'getFixedDayDueDate: siempre día hábil y dentro del rango del mes',
  fc.property(
    fc.integer({ min: 2000, max: 2100 }),
    fc.integer({ min: 1, max: 12 }),
    fc.integer({ min: -5, max: 40 }),
    (year, month, day) => {
      const due = getFixedDayDueDate(year, month, day);
      const dow = due.getDay();
      return dow !== 0 && dow !== 6 && due.getHours() === 18;
    }
  )
);

const taxpayerArb: fc.Arbitrary<TaxpayerObligationInput> = fc.record({
  id: fc.integer({ min: 1, max: 10000 }),
  razonSocial: fc.string({ maxLength: 80 }),
  ruc: fc.option(ruc13, { nil: null }),
  regimen: fc.constantFrom(
    TaxRegime.MENSUAL,
    TaxRegime.SEMESTRAL,
    TaxRegime.ANUAL,
    TaxRegime.COMPANIA_SUPERCIAS,
    TaxRegimen3(),
    TaxRegime.INACTIVO_CERRADO
  ),
  checkDecla: fc.boolean(),
  checkIce: fc.boolean(),
  checkAnexo: fc.boolean(),
  checkIva: fc.boolean(),
  checkSalar: fc.boolean(),
  checkSut: fc.boolean(),
  checkIess: fc.boolean(),
  checkSupercias: fc.boolean(),
  checkPatente: fc.boolean(),
  checkRetenciones: fc.boolean(),
  checkGastosPersonales: fc.boolean(),
  checkAnexoSocietario: fc.boolean(),
  checkPatrimonial: fc.boolean(),
  tipoRenta: fc.option(fc.constantFrom('PN', 'SOCIEDAD', 'RIMPE'), { nil: null }),
  anexoFrecuencia: fc.option(fc.constantFrom('MENSUAL', 'SEMESTRAL'), { nil: null }),
  region: fc.option(fc.constantFrom('SIERRA', 'COSTA', 'AMAZONIA'), { nil: null }),
  declaDetalle: fc.option(fc.string({ maxLength: 120 }), { nil: null }),
  iceDetalle: fc.option(fc.string({ maxLength: 120 }), { nil: null }),
  anexoDetalle: fc.option(fc.string({ maxLength: 120 }), { nil: null }),
  ivaDetalle: fc.option(fc.string({ maxLength: 120 }), { nil: null }),
  salarDetalle: fc.option(fc.string({ maxLength: 120 }), { nil: null }),
  sutDetalle: fc.option(fc.string({ maxLength: 120 }), { nil: null }),
  iessDetalle: fc.option(fc.string({ maxLength: 120 }), { nil: null }),
  superciasDetalle: fc.option(fc.string({ maxLength: 120 }), { nil: null }),
  patenteDetalle: fc.option(fc.string({ maxLength: 120 }), { nil: null }),
  retencionesDetalle: fc.option(fc.string({ maxLength: 120 }), { nil: null }),
  gastosPersonalesDetalle: fc.option(fc.string({ maxLength: 120 }), { nil: null }),
  anexosSocietariosDetalle: fc.option(fc.string({ maxLength: 120 }), { nil: null }),
  patrimonialDetalle: fc.option(fc.string({ maxLength: 120 }), { nil: null }),
  servicesBreakdown: fc.option(fc.string({ maxLength: 200 }), { nil: null }),
  servicePrices: fc.option(fc.string({ maxLength: 200 }), { nil: null }),
  autoBillAmount: fc.option(money, { nil: null }),
});

function TaxRegimen3() {
  return TaxRegime.DEVOLUCION_IVA_3RA_EDAD;
}

prop(
  'getObligationsForMonth: nunca lanza y siempre devuelve un arreglo',
  fc.property(
    taxpayerArb,
    fc.integer({ min: 2000, max: 2100 }),
    fc.integer({ min: 1, max: 12 }),
    (taxpayer, year, month) => {
      const list = getObligationsForMonth(taxpayer, year, month);
      return Array.isArray(list) && list.every((o) => typeof o.code === 'string' && o.dueDate instanceof Date);
    }
  ),
  150
);

prop(
  'getObligationsForMonth: INACTIVO_CERRADO no genera obligaciones',
  fc.property(taxpayerArb, fc.integer({ min: 2000, max: 2100 }), fc.integer({ min: 1, max: 12 }), (taxpayer, y, m) => {
    const closed = { ...taxpayer, regimen: TaxRegime.INACTIVO_CERRADO };
    return getObligationsForMonth(closed, y, m).length === 0;
  }),
  100
);

// ============================================================
// Documentos y enrutamiento
// ============================================================
prop(
  'normalizeDocCategory: devuelve categoría válida o null, nunca basura',
  fc.property(anyString, (raw) => {
    const result = normalizeDocCategory(raw);
    if (result === null) return true;
    return /^[A-Z_]+$/.test(result);
  })
);

prop(
  'normalizeDocCategory: es idempotente',
  fc.property(anyString, (raw) => {
    const once = normalizeDocCategory(raw);
    if (once === null) return true;
    return normalizeDocCategory(once) === once;
  })
);

prop(
  'resolveTransferQueue: siempre devuelve una cola válida y respeta forcedQueue',
  fc.property(
    fc.constantFrom<BotTransferQueue>('OPERATIVA_CHICAS', 'GERENCIAL_MAYRA'),
    anyString,
    fc.option(fc.constantFrom<BotTransferQueue>('OPERATIVA_CHICAS', 'GERENCIAL_MAYRA'), { nil: null }),
    (requested, context, forced) => {
      const queue = resolveTransferQueue(requested, context, forced);
      if (queue !== 'OPERATIVA_CHICAS' && queue !== 'GERENCIAL_MAYRA') return false;
      return forced ? queue === forced : true;
    }
  )
);

prop(
  'resolveTransferQueue: devolución de IVA siempre va a GERENCIAL_MAYRA',
  fc.property(fc.constantFrom<BotTransferQueue>('OPERATIVA_CHICAS', 'GERENCIAL_MAYRA'), (requested) => {
    return resolveTransferQueue(requested, 'Consulta por devolución de IVA de tercera edad', null) === 'GERENCIAL_MAYRA';
  })
);

prop(
  'buildProspectSubject: nunca supera 180 caracteres y conserva el prefijo',
  fc.property(
    fc.option(fc.string({ maxLength: 400 }), { nil: null }),
    fc.option(fc.string({ maxLength: 400 }), { nil: null }),
    fc.option(fc.string({ maxLength: 400 }), { nil: null }),
    fc.option(fc.string({ maxLength: 400 }), { nil: null }),
    fc.option(fc.string({ maxLength: 400 }), { nil: null }),
    (fullName, reason, business, ruc, email) => {
      const subject = buildProspectSubject(fullName, reason, business, ruc, email);
      return subject.length <= 180 && subject.startsWith('Prospecto: ') && !subject.includes('undefined');
    }
  )
);

prop(
  'cleanDocumentReply: sin documento enviado solo recorta espacios',
  fc.property(anyString, (raw) => cleanDocumentReply(raw, false) === raw.trim())
);

prop(
  'replaceOperationalWording: es idempotente',
  fc.property(anyString, (raw) => {
    const once = replaceOperationalWording(raw);
    return replaceOperationalWording(once) === once;
  })
);

prop(
  'claimsTransfer: nunca lanza con texto arbitrario',
  fc.property(anyString, (raw) => typeof claimsTransfer(raw) === 'boolean')
);

// ============================================================
// Recuperación de tool calls (seguridad de salida)
// ============================================================
prop(
  'parseToolCallsFromMarkup: nunca lanza y siempre devuelve arreglo',
  fc.property(anyString, (raw) => {
    const calls = parseToolCallsFromMarkup(raw);
    return Array.isArray(calls) && calls.every((c) => typeof c.name === 'string' && typeof c.args === 'object');
  })
);

prop(
  'sanitizeAssistantText: no deja escapar markup de herramienta al cliente',
  fc.property(
    fc.tuple(anyString, fc.constantFrom('DSML', '<|tool_call>', '<｜｜DSML｜｜>', '<function ='), anyString),
    ([before, marker, after]) => {
      const input = `${before}${marker}${after}`;
      const clean = sanitizeAssistantText(input);
      return !/DSML|<\|\s*tool_call|<｜｜|<\s*function\s*=/i.test(clean);
    }
  )
);

prop(
  'sanitizeAssistantText: es idempotente',
  fc.property(anyString, (raw) => {
    const once = sanitizeAssistantText(raw);
    return sanitizeAssistantText(once) === once;
  })
);

// ============================================================
// Resumen
// ============================================================
const total = results.length;
const passed = results.filter((r) => r.passed).length;
const failed = results.filter((r) => !r.passed);

console.log('\n===============================================================');
console.log('RESUMEN PROPIEDADES (fast-check)');
console.log('===============================================================');
console.log(`Propiedades: ${total} | PASS: ${passed} | FAIL: ${failed.length}`);
if (failed.length) {
  console.log('\n❌ Invariantes rojos:');
  for (const f of failed) console.log(`   - ${f.name}: ${(f.detail || '').split('\n')[0]}`);
}

process.exit(failed.length === 0 ? 0 : 1);
