// backend/src/scripts/test_full_calendar_rules.ts
import assert from 'assert';
import {
  getObligationsForMonth,
  AUTOMATED_CALENDAR_CATALOG,
  TaxpayerObligationInput,
} from '../utils/sriUtils';

function baseTaxpayer(overrides: Partial<TaxpayerObligationInput>): TaxpayerObligationInput {
  return {
    id: 1,
    razonSocial: 'PRUEBA S.A.S.',
    ruc: '1191797716001', // 9no dígito 6 -> día 20
    regimen: 'MENSUAL',
    checkDecla: true,
    checkIce: false,
    checkAnexo: false,
    checkIva: true,
    checkSalar: false,
    checkSut: false,
    checkIess: false,
    checkSupercias: false,
    checkPatente: false,
    ...overrides,
  };
}

function run() {
  // 1. Compañía Supercias con empleados, ICE, ATS, Patente (cubre Ene, Feb, Mar, Abr, May, Ago, Oct, Dic + Mensuales)
  const compania = baseTaxpayer({
    id: 10,
    razonSocial: 'COMPAÑIA COMPLETA SAS',
    ruc: '1191797716001', // 9no dígito 6 -> día 20
    regimen: 'COMPANIA_SUPERCIAS',
    checkIce: true,
    checkAnexo: true,
    checkIess: true,
    checkSut: true,
    checkSupercias: true,
    checkPatente: true,
    superciasDetalle: '372048',
  });

  const seenCodes = new Set<string>();
  for (let m = 1; m <= 12; m++) {
    const obs = getObligationsForMonth(compania, 2026, m);
    obs.forEach((o) => seenCodes.add(o.code));
  }

  for (const expected of [
    'IVA_MENSUAL',
    'RETENCIONES_MENSUAL',
    'ATS_MENSUAL',
    'ICE_MENSUAL',
    'IESS_MENSUAL',
    'ANEXO_RDEP',
    'RENTA_SOCIEDADES',
    'SUPERCIAS_ANUAL',
    'UTILIDADES_SUT',
    'ANEXOS_SOCIETARIOS_MAYO',
    'PATENTE_MUNICIPAL',
    'PROYECCION_RENTA_S1',
    'PROYECCION_RENTA_S2',
    'DECIMO_CUARTO',
    'DECIMO_TERCERO',
  ]) {
    assert(seenCodes.has(expected), `Faltó ${expected} en compañía completa`);
  }

  // Verificar que en Diciembre salga Décimo Tercero el 15 dic
  const decComp = getObligationsForMonth(compania, 2026, 12);
  const d13 = decComp.find((o) => o.code === 'DECIMO_TERCERO');
  assert(d13 && d13.dueDay === 15, 'Décimo Tercero debe vencer el 15 de diciembre de 2026');

  // 2. Cliente Mixto: IVA Semestral + ATS Mensual + Gastos Personales + Persona Natural Renta Marzo
  const medicoMixto = baseTaxpayer({
    id: 20,
    razonSocial: 'DR. MEDICO MIXTO',
    ruc: '1103640767001', // 9no dígito 6 -> día 20
    regimen: 'SEMESTRAL',
    checkAnexo: true,
    anexoDetalle: 'MENSUAL / GASTOS PERSONALES',
    declaDetalle: 'RENTA MARZO / PATRIMONIAL',
  });

  const febMedico = getObligationsForMonth(medicoMixto, 2026, 2).map((o) => o.code);
  assert(febMedico.includes('ATS_MENSUAL'), 'Debe incluir ATS_MENSUAL en febrero aunque sea IVA SEMESTRAL');
  assert(febMedico.includes('ANEXO_GASTOS_PERSONALES'), 'Debe incluir Gastos Personales en febrero');
  assert(!febMedico.includes('IVA_SEMESTRAL'), 'No debe incluir IVA_SEMESTRAL en febrero');

  const marMedico = getObligationsForMonth(medicoMixto, 2026, 3).map((o) => o.code);
  assert(marMedico.includes('RENTA_PN'), 'Debe incluir RENTA_PN en marzo');

  const julMedico = getObligationsForMonth(medicoMixto, 2026, 7).map((o) => o.code);
  assert(julMedico.includes('IVA_SEMESTRAL'), 'Debe incluir IVA_SEMESTRAL en julio');

  const mayMedico = getObligationsForMonth(medicoMixto, 2026, 5).map((o) => o.code);
  assert(mayMedico.includes('ANEXO_PATRIMONIAL'), 'Debe incluir ANEXO_PATRIMONIAL en mayo');

  // 3. RIMPE Negocio Popular -> Renta en Mayo
  const popular = baseTaxpayer({
    id: 30,
    razonSocial: 'TIENDA POPULAR',
    ruc: '1105106866001',
    regimen: 'ANUAL',
    declaDetalle: 'RIMPE NEGOCIO POPULAR',
    checkIva: false,
  });
  assert(
    getObligationsForMonth(popular, 2026, 5).some((o) => o.code === 'RENTA_RIMPE_POPULAR'),
    'RIMPE Negocio Popular debe declarar en mayo'
  );
  assert(
    !getObligationsForMonth(popular, 2026, 3).some((o) => o.code === 'RENTA_PN'),
    'RIMPE Negocio Popular no debe duplicarse en marzo'
  );

  // 4. Devolución IVA 3ra edad -> día 5 mensual
  const terceraEdad = baseTaxpayer({
    id: 40,
    razonSocial: 'ABUELITO FELIZ',
    regimen: 'DEVOLUCION_IVA_3RA_EDAD',
  });
  const devEne = getObligationsForMonth(terceraEdad, 2026, 1);
  assert(devEne.length === 1 && devEne[0].code === 'DEV_IVA_MENSUAL' && devEne[0].dueDay === 5);

  // 5. Semestral estándar con ATS Semestral
  const semStd = baseTaxpayer({
    id: 50,
    razonSocial: 'SEMESTRAL ESTANDAR',
    regimen: 'SEMESTRAL',
    checkAnexo: true,
    anexoDetalle: 'SI',
  });
  assert(
    getObligationsForMonth(semStd, 2026, 1).some((o) => o.code === 'ATS_SEMESTRAL'),
    'Semestral con checkAnexo debe tener ATS_SEMESTRAL en enero'
  );
  assert(
    !getObligationsForMonth(semStd, 2026, 2).some((o) => o.code === 'ATS_SEMESTRAL'),
    'Semestral con ATS_SEMESTRAL no debe dispararse en febrero'
  );

  // 6. Verificar catálogo completo
  assert.strictEqual(AUTOMATED_CALENDAR_CATALOG.length, 22, 'Deben existir 22 reglas en AUTOMATED_CALENDAR_CATALOG');

  console.log('✅ TODAS LAS REGLAS DEL CALENDARIO (22/22 OBLIGACIONES, ENE-DIC) VERIFICADAS CON ÉXITO.');
}

run();
