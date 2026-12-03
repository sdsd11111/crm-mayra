// backend/src/utils/sriUtils.ts
import { DocCategory, TaxRegime } from '@prisma/client';

/**
 * Tabla Oficial del SRI de Ecuador para vencimientos mensuales según el 9no dígito del RUC.
 * Dígito 1 -> Día 10
 * Dígito 2 -> Día 12
 * Dígito 3 -> Día 14
 * Dígito 4 -> Día 16
 * Dígito 5 -> Día 18
 * Dígito 6 -> Día 20
 * Dígito 7 -> Día 22
 * Dígito 8 -> Día 24
 * Dígito 9 -> Día 26
 * Dígito 0 -> Día 28
 */
export const SRI_EXPIRATION_DAYS: Record<number, number> = {
  1: 10,
  2: 12,
  3: 14,
  4: 16,
  5: 18,
  6: 20,
  7: 22,
  8: 24,
  9: 26,
  0: 28,
};

/**
 * Extrae el noveno dígito de un RUC ecuatoriano (longitud 13 dígitos).
 * Si no es válido o tiene menos de 9 caracteres, retorna null.
 */
export function extractNovenoDigito(ruc?: string | null): number | null {
  if (!ruc) return null;
  const cleaned = ruc.trim().replace(/\D/g, '');
  if (cleaned.length < 9) return null;
  // El 9no dígito es el índice 8 (0-indexed)
  const digitChar = cleaned.charAt(8);
  const digit = parseInt(digitChar, 10);
  return isNaN(digit) ? null : digit;
}

/**
 * Traslada una fecha al siguiente día hábil si cae en sábado o domingo
 * conforme al Art. 116 del Código Tributario de Ecuador.
 */
export function adjustToNextBusinessDay(date: Date): Date {
  const adjusted = new Date(date);
  const dayOfWeek = adjusted.getDay(); // 0 = Domingo, 6 = Sábado
  if (dayOfWeek === 6) {
    adjusted.setDate(adjusted.getDate() + 2); // Pasa al Lunes
  } else if (dayOfWeek === 0) {
    adjusted.setDate(adjusted.getDate() + 1); // Pasa al Lunes
  }
  return adjusted;
}

/**
 * Calcula la fecha legal exacta de vencimiento SRI para un año, mes y RUC dados.
 * Retorna un objeto Date con la hora fijada a las 18:00 (hora hábil de corte SRI).
 */
export function getSriLegalDueDate(year: number, month: number, ruc: string): Date | null {
  const noveno = extractNovenoDigito(ruc);
  if (noveno === null) return null;

  const baseDay = SRI_EXPIRATION_DAYS[noveno] || 28;
  // month es 1-based (1 = Enero, 12 = Diciembre)
  const rawDate = new Date(year, month - 1, baseDay, 18, 0, 0, 0);
  return adjustToNextBusinessDay(rawDate);
}

/**
 * Calcula una fecha de vencimiento de día fijo del mes (ej. día 15 IESS, día 5 Dev IVA),
 * trasladada al siguiente día hábil si cae en fin de semana.
 */
export function getFixedDayDueDate(year: number, month: number, day: number): Date {
  const lastDayOfMonth = new Date(year, month, 0).getDate();
  const clampedDay = Math.min(Math.max(1, day), lastDayOfMonth);
  const rawDate = new Date(year, month - 1, clampedDay, 18, 0, 0, 0);
  return adjustToNextBusinessDay(rawDate);
}

/**
 * Calcula el texto de fecha de declaración sugerido a partir del RUC y régimen.
 * Ejemplo para RUC con 9no dígito 9 en régimen MENSUAL: "26C/MES"
 */
export function calculateFechaDecla(ruc?: string | null, regimen?: string): string | null {
  const noveno = extractNovenoDigito(ruc);
  if (noveno === null) return null;

  const dia = SRI_EXPIRATION_DAYS[noveno] || 28;

  if (regimen === 'SEMESTRAL' || regimen === 'DEVOLUCION_IVA_3RA_EDAD') {
    return `${dia} JU-EN`;
  }

  if (regimen === 'ANUAL') {
    return `${dia} MARZO`;
  }

  return `${dia}C/MES`;
}

export interface ParsedServiceItem {
  concepto: string;
  monto: number;
  freq?: string;
}

/**
 * Parsea de forma segura el JSON `servicesBreakdown` de un Taxpayer.
 */
export function parseServicesBreakdown(raw?: string | null): ParsedServiceItem[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return [];
  try {
    const parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s) => s && typeof s.concepto === 'string')
      .map((s) => ({
        concepto: String(s.concepto).trim(),
        monto: Number(s.monto || 0),
        freq: s.freq ? String(s.freq).toUpperCase() : undefined,
      }));
  } catch {
    return [];
  }
}

export type ObligationCode =
  | 'IVA_MENSUAL'
  | 'IVA_SEMESTRAL'
  | 'RETENCIONES_MENSUAL'
  | 'ATS_MENSUAL'
  | 'ATS_SEMESTRAL'
  | 'ICE_MENSUAL'
  | 'IESS_MENSUAL'
  | 'DEV_IVA_MENSUAL'
  | 'ANEXO_RDEP'
  | 'ANEXO_GASTOS_PERSONALES'
  | 'RENTA_PN'
  | 'RENTA_SOCIEDADES'
  | 'RENTA_RIMPE_POPULAR'
  | 'SUPERCIAS_ANUAL'
  | 'UTILIDADES_SUT'
  | 'ANEXOS_SOCIETARIOS_MAYO'
  | 'ANEXO_PATRIMONIAL'
  | 'PATENTE_MUNICIPAL'
  | 'PROYECCION_RENTA_S1'
  | 'PROYECCION_RENTA_S2'
  | 'DECIMO_CUARTO'
  | 'DECIMO_TERCERO';

export interface TaxpayerObligationInput {
  id: number;
  razonSocial: string;
  ruc?: string | null;
  regimen: TaxRegime | string;
  checkDecla: boolean;
  checkIce: boolean;
  checkAnexo: boolean;
  checkIva: boolean;
  checkSalar: boolean;
  checkSut: boolean;
  checkIess: boolean;
  checkSupercias: boolean;
  checkPatente: boolean;
  checkRetenciones?: boolean;
  checkGastosPersonales?: boolean;
  checkAnexoSocietario?: boolean;
  checkPatrimonial?: boolean;
  tipoRenta?: string | null;
  anexoFrecuencia?: string | null;
  region?: string | null;
  declaDetalle?: string | null;
  iceDetalle?: string | null;
  anexoDetalle?: string | null;
  ivaDetalle?: string | null;
  salarDetalle?: string | null;
  sutDetalle?: string | null;
  iessDetalle?: string | null;
  superciasDetalle?: string | null;
  patenteDetalle?: string | null;
  retencionesDetalle?: string | null;
  gastosPersonalesDetalle?: string | null;
  anexosSocietariosDetalle?: string | null;
  patrimonialDetalle?: string | null;
  servicesBreakdown?: string | null;
  servicePrices?: string | null;
  autoBillAmount?: any;
}

export interface ScheduledObligation {
  code: ObligationCode;
  label: string;
  serviceConcept: string;
  docCategory: DocCategory;
  priority: 'URGENTE' | 'ALTA' | 'MEDIA';
  dueDate: Date;
  dueDay: number;
  frequency: 'MENSUAL' | 'SEMESTRAL' | 'ANUAL';
  isPrimaryBilling: boolean;
  suggestedAmount: number | null;
  notes: string;
}

/**
 * Determina todas las obligaciones tributarias, laborales y societarias
 * aplicables a un contribuyente para un mes y año específicos en Ecuador.
 * Es una función pura usada tanto por SriTaskCronService como por los semáforos.
 */
export function getObligationsForMonth(
  taxpayer: TaxpayerObligationInput,
  year: number,
  month: number
): ScheduledObligation[] {
  if (taxpayer.regimen === 'INACTIVO_CERRADO') {
    return [];
  }

  const services = parseServicesBreakdown(taxpayer.servicesBreakdown);
  const serviceText = services.map((s) => s.concepto).join(' ');
  const detailText = [
    taxpayer.declaDetalle,
    taxpayer.iceDetalle,
    taxpayer.anexoDetalle,
    taxpayer.ivaDetalle,
    taxpayer.salarDetalle,
    taxpayer.sutDetalle,
    taxpayer.iessDetalle,
    taxpayer.superciasDetalle,
    taxpayer.patenteDetalle,
    serviceText,
  ]
    .filter(Boolean)
    .join(' ');

  const hasDetail = (re: RegExp): boolean => re.test(detailText);
  const hasService = (re: RegExp): boolean => services.some((s) => re.test(s.concepto));
  const findServiceAmount = (re: RegExp): number | null => {
    const matched = services.find((s) => re.test(s.concepto) && Number(s.monto) > 0);
    return matched ? Number(matched.monto) : null;
  };
  const baseBillAmount = Number(taxpayer.autoBillAmount || 0) > 0 ? Number(taxpayer.autoBillAmount) : null;

  // Precio explícito por obligación (caja "Monto" de cada servicio).
  let priceMap: Record<string, number> = {};
  if (taxpayer.servicePrices) {
    try {
      const parsed = JSON.parse(taxpayer.servicePrices);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed)) {
          const n = Number(v);
          if (Number.isFinite(n) && n > 0) priceMap[k] = n;
        }
      }
    } catch {
      priceMap = {};
    }
  }

  const rucClean = taxpayer.ruc ? taxpayer.ruc.trim() : '';
  const sriDueDate = rucClean.length >= 9 ? getSriLegalDueDate(year, month, rucClean) : null;

  const obligations: ScheduledObligation[] = [];
  const pushObligation = (
    item: Omit<ScheduledObligation, 'dueDay' | 'dueDate'> & { dueDate: Date | null }
  ) => {
    if (!item.dueDate) return;
    const sutFallback =
      ['UTILIDADES_SUT', 'DECIMO_CUARTO', 'DECIMO_TERCERO'].includes(item.code)
        ? priceMap['SUT']
        : undefined;
    const explicitPrice = priceMap[item.code] ?? sutFallback;
    if (explicitPrice && explicitPrice > 0) {
      // El monto de la caja manda: cada obligación se cobra por separado.
      item.suggestedAmount = explicitPrice;
      item.isPrimaryBilling = true;
    }
    obligations.push({
      ...item,
      dueDate: item.dueDate,
      dueDay: item.dueDate.getDate(),
    });
  };

  // 1. Régimen especial: Devolución de IVA Tercera Edad / Discapacidad
  if (taxpayer.regimen === 'DEVOLUCION_IVA_3RA_EDAD') {
    pushObligation({
      code: 'DEV_IVA_MENSUAL',
      label: 'Devolución de IVA 3ra Edad / Discapacidad',
      serviceConcept: 'Devolución de IVA',
      docCategory: DocCategory.DECLARACION_IVA,
      priority: 'ALTA',
      dueDate: getFixedDayDueDate(year, month, 5),
      frequency: 'MENSUAL',
      isPrimaryBilling: false, // Se factura vía DevIvaRecord con % comisión
      suggestedAmount: null,
      notes: 'Recopilar facturas del mes anterior y presentar solicitud de devolución de IVA en el portal SRI.',
    });
    return obligations;
  }

  const ivaDetail = taxpayer.ivaDetalle || '';
  const anexoDetail = taxpayer.anexoDetalle || '';
  const tipoRenta = (taxpayer.tipoRenta || '').toUpperCase();
  const isSociedad =
    taxpayer.regimen === 'COMPANIA_SUPERCIAS' || taxpayer.checkSupercias || tipoRenta === 'SOCIEDAD';
  const isRimpePopular =
    tipoRenta === 'RIMPE_POPULAR' || /NEGOCIO\s*POPULAR|RIMPE\s*POPULAR/i.test(detailText);
  const isRimpeEmprendedor =
    tipoRenta === 'RIMPE_EMPRENDEDOR' || /RIMPE\s*EMPRENDEDOR/i.test(detailText);
  const isPersonaNatural = tipoRenta === 'PERSONA_NATURAL';

  // 2. IVA Mensual / Semestral
  const explicitSemestralIva =
    taxpayer.regimen === 'SEMESTRAL' ||
    /SEMESTRAL/i.test(ivaDetail) ||
    hasService(/IVA\s*SEMESTRAL/i);
  const explicitNoIva = /\b(NO\s*IVA|SIN\s*IVA|NO\s*APLICA\s*IVA)\b/i.test(ivaDetail);

  if (explicitSemestralIva) {
    if (month === 1 || month === 7) {
      pushObligation({
        code: 'IVA_SEMESTRAL',
        label: 'Declaración IVA Semestral (F104)',
        serviceConcept: 'Declaración IVA Semestral',
        docCategory: DocCategory.DECLARACION_IVA,
        priority: 'URGENTE',
        dueDate: sriDueDate,
        frequency: 'SEMESTRAL',
        isPrimaryBilling: true,
        suggestedAmount: findServiceAmount(/IVA|SEMESTRAL|DECLARACI/i) ?? baseBillAmount,
        notes: `Declaración semestral de IVA (Semestre ${month === 1 ? 'II año anterior' : 'I año en curso'}). Multa SRI de $60 por omisión.`,
      });
    }
  } else if (
    !explicitNoIva &&
    (taxpayer.regimen === 'MENSUAL' ||
      taxpayer.regimen === 'COMPANIA_SUPERCIAS' ||
      taxpayer.checkIva)
  ) {
    pushObligation({
      code: 'IVA_MENSUAL',
      label: 'Declaración IVA Mensual (F104)',
      serviceConcept: 'Declaración IVA',
      docCategory: DocCategory.DECLARACION_IVA,
      priority: 'URGENTE',
      dueDate: sriDueDate,
      frequency: 'MENSUAL',
      isPrimaryBilling: true,
      suggestedAmount: findServiceAmount(/IVA|CONTABILIDAD|MENSUAL|DECLARACI/i) ?? baseBillAmount,
      notes: 'Verificar compras/ventas, conciliación y fondos del cliente antes de enviar. Multa SRI de $60 por omisión.',
    });
  }

  // 3. Retenciones en la Fuente (F103) — Mensual
  if (
    isSociedad ||
    taxpayer.checkRetenciones ||
    hasDetail(/RETENCI[OÓ]N|AGENTE\s*DE\s*RET/i)
  ) {
    pushObligation({
      code: 'RETENCIONES_MENSUAL',
      label: 'Retenciones en la Fuente (F103)',
      serviceConcept: 'Retenciones en la Fuente',
      docCategory: DocCategory.DECLARACION_IVA,
      priority: 'URGENTE',
      dueDate: sriDueDate,
      frequency: 'MENSUAL',
      isPrimaryBilling: false,
      suggestedAmount: findServiceAmount(/RETENCI/i),
      notes: 'Declaración mensual Formulario 103 de retenciones en la fuente de Impuesto a la Renta.',
    });
  }

  // 4. ATS (Anexo Transaccional Simplificado) — Mensual o Semestral independiente del IVA
  const atsFrequency = (taxpayer.anexoFrecuencia || '').toUpperCase();
  const atsExplicitNone = atsFrequency === 'NO_APLICA';
  if (
    !atsExplicitNone &&
    (taxpayer.checkAnexo || hasService(/\bATS\b|ANEXO\s+TRANSACCIONAL/i))
  ) {
    const atsIsSemestral =
      atsFrequency === 'SEMESTRAL' ||
      (atsFrequency !== 'MENSUAL' &&
        (/SEMESTRAL/i.test(anexoDetail) ||
          (taxpayer.regimen === 'SEMESTRAL' &&
            !/MENSUAL/i.test(anexoDetail) &&
            !hasService(/ATS.*MENSUAL/i))));

    if (atsIsSemestral) {
      if (month === 1 || month === 7) {
        pushObligation({
          code: 'ATS_SEMESTRAL',
          label: 'Anexo Transaccional Semestral (ATS)',
          serviceConcept: 'Anexo Transaccional (ATS)',
          docCategory: DocCategory.ANEXO_ATS,
          priority: 'URGENTE',
          dueDate: sriDueDate,
          frequency: 'SEMESTRAL',
          isPrimaryBilling: false,
          suggestedAmount: findServiceAmount(/\bATS\b|ANEXO/i),
          notes: 'Generar y validar XML del ATS semestral en DIMM/portal SRI.',
        });
      }
    } else {
      pushObligation({
        code: 'ATS_MENSUAL',
        label: 'Anexo Transaccional Mensual (ATS)',
        serviceConcept: 'Anexo Transaccional (ATS)',
        docCategory: DocCategory.ANEXO_ATS,
        priority: 'URGENTE',
        dueDate: sriDueDate,
        frequency: 'MENSUAL',
        isPrimaryBilling: false,
        suggestedAmount: findServiceAmount(/\bATS\b|ANEXO/i),
        notes: 'Generar y subir XML del ATS mensual en el portal SRI.',
      });
    }
  }

  // 5. ICE Mensual (Impuesto a los Consumos Especiales)
  if (taxpayer.checkIce || hasService(/\bICE\b/i)) {
    pushObligation({
      code: 'ICE_MENSUAL',
      label: 'Declaración de ICE Mensual',
      serviceConcept: 'Declaración ICE',
      docCategory: DocCategory.DECLARACION_ICE,
      priority: 'URGENTE',
      dueDate: sriDueDate,
      frequency: 'MENSUAL',
      isPrimaryBilling: false,
      suggestedAmount: findServiceAmount(/\bICE\b/i),
      notes: 'Declaración mensual del Impuesto a los Consumos Especiales.',
    });
  }

  // 6. Empleadores: IESS mensual (día 15), RDEP (enero), Utilidades (abril), 14to (mar/ago), 13ro (dic)
  const hasEmployees =
    taxpayer.checkIess ||
    taxpayer.checkSalar ||
    taxpayer.checkSut ||
    hasService(/\bIESS\b|\bSUT\b|PLANILLA|SALAR|DECIMO|RDEP/i);

  if (taxpayer.checkIess || taxpayer.checkSalar || hasService(/\bIESS\b|PLANILLA|SALAR/i)) {
    pushObligation({
      code: 'IESS_MENSUAL',
      label: 'Planillas y Aportes IESS',
      serviceConcept: 'Planillas IESS',
      docCategory: DocCategory.PLANILLA_IESS_SUT,
      priority: 'ALTA',
      dueDate: getFixedDayDueDate(year, month, 15),
      frequency: 'MENSUAL',
      isPrimaryBilling: false,
      suggestedAmount: findServiceAmount(/\bIESS\b|PLANILLA/i),
      notes: 'Generar y verificar pago de planilla mensual IESS (vence el día 15).',
    });
  }

  if (hasEmployees && month === 1) {
    pushObligation({
      code: 'ANEXO_RDEP',
      label: 'Anexo RDEP (Relación de Dependencia)',
      serviceConcept: 'Anexo RDEP',
      docCategory: DocCategory.ANEXO_ATS,
      priority: 'ALTA',
      dueDate: sriDueDate ?? getFixedDayDueDate(year, 1, 20),
      frequency: 'ANUAL',
      isPrimaryBilling: false,
      suggestedAmount: findServiceAmount(/\bRDEP\b/i),
      notes: 'Presentación anual del Anexo de Retenciones en la Fuente bajo Relación de Dependencia (enero–febrero).',
    });
  }

  if (
    month === 2 &&
    !isSociedad &&
    (taxpayer.checkGastosPersonales ||
      hasDetail(/GASTOS\s*PERSONALES/i) ||
      (taxpayer.regimen === 'ANUAL' && taxpayer.checkAnexo))
  ) {
    pushObligation({
      code: 'ANEXO_GASTOS_PERSONALES',
      label: 'Anexo de Gastos Personales (AGP)',
      serviceConcept: 'Anexo Gastos Personales',
      docCategory: DocCategory.ANEXO_ATS,
      priority: 'ALTA',
      dueDate: sriDueDate,
      frequency: 'ANUAL',
      isPrimaryBilling: false,
      suggestedAmount: findServiceAmount(/GASTOS\s*PERSONALES/i),
      notes: 'Recopilar facturas personales (vivienda, educación, salud, alimentación, vestimenta, turismo) y subir Anexo en febrero.',
    });
  }

  // 7. Impuesto a la Renta Anual según tipo de contribuyente
  if (month === 3 && !isSociedad && !isRimpePopular && !isRimpeEmprendedor) {
    if (
      isPersonaNatural ||
      taxpayer.regimen === 'ANUAL' ||
      taxpayer.checkDecla ||
      hasService(/RENTA/i)
    ) {
      pushObligation({
        code: 'RENTA_PN',
        label: 'Impuesto a la Renta Personas Naturales',
        serviceConcept: 'Declaración Impuesto a la Renta',
        docCategory: DocCategory.DECLARACION_RENTA,
        priority: 'URGENTE',
        dueDate: sriDueDate,
        frequency: 'ANUAL',
        isPrimaryBilling: taxpayer.regimen === 'ANUAL',
        suggestedAmount:
          findServiceAmount(/RENTA/i) ?? (taxpayer.regimen === 'ANUAL' ? baseBillAmount : null),
        notes: 'Declaración anual de Impuesto a la Renta Personas Naturales (marzo según 9no dígito).',
      });
    }
  }

  if (month === 4 && (isSociedad || isRimpeEmprendedor)) {
    pushObligation({
      code: 'RENTA_SOCIEDADES',
      label: isSociedad
        ? 'Impuesto a la Renta Sociedades (F101)'
        : 'Impuesto a la Renta RIMPE Emprendedor',
      serviceConcept: 'Declaración Impuesto a la Renta',
      docCategory: DocCategory.DECLARACION_RENTA,
      priority: 'URGENTE',
      dueDate: sriDueDate,
      frequency: 'ANUAL',
      isPrimaryBilling: taxpayer.regimen === 'ANUAL',
      suggestedAmount: findServiceAmount(/RENTA/i),
      notes: 'Declaración anual de Impuesto a la Renta Sociedades / RIMPE Emprendedores (abril según 9no dígito).',
    });
  }

  if (month === 5 && !isSociedad && isRimpePopular) {
    pushObligation({
      code: 'RENTA_RIMPE_POPULAR',
      label: 'Impuesto a la Renta RIMPE Negocio Popular',
      serviceConcept: 'Declaración RIMPE Negocio Popular',
      docCategory: DocCategory.DECLARACION_RENTA,
      priority: 'URGENTE',
      dueDate: sriDueDate,
      frequency: 'ANUAL',
      isPrimaryBilling: taxpayer.regimen === 'ANUAL',
      suggestedAmount: findServiceAmount(/RENTA|RIMPE/i) ?? baseBillAmount,
      notes: 'Declaración anual RIMPE Negocio Popular (mayo según 9no dígito).',
    });
  }

  // 8. Superintendencia de Compañías & Utilidades SUT (Abril)
  if (month === 4 && isSociedad) {
    pushObligation({
      code: 'SUPERCIAS_ANUAL',
      label: 'Estados Financieros e Informes Supercias',
      serviceConcept: 'Estados Financieros Supercias',
      docCategory: DocCategory.SUPERCIAS_ESTADOS,
      priority: 'URGENTE',
      dueDate: getFixedDayDueDate(year, 4, 20),
      frequency: 'ANUAL',
      isPrimaryBilling: false,
      suggestedAmount: findServiceAmount(/SUPERCIAS|BALANCE|ESTADO/i),
      notes: 'Elaborar TXT, Acta de Junta, Informe de Gerente y Notas a los EE.FF. en el módulo /supercias (plazo legal 30 de abril).',
    });
  }

  if (month === 4 && hasEmployees) {
    pushObligation({
      code: 'UTILIDADES_SUT',
      label: 'Liquidación y Formulario de Utilidades (SUT)',
      serviceConcept: 'Utilidades SUT',
      docCategory: DocCategory.PLANILLA_IESS_SUT,
      priority: 'ALTA',
      dueDate: getFixedDayDueDate(year, 4, 10),
      frequency: 'ANUAL',
      isPrimaryBilling: false,
      suggestedAmount: findServiceAmount(/UTILIDAD/i),
      notes: 'Verificar pago a trabajadores (hasta 15 de abril) y registrar formulario de utilidades en el SUT.',
    });
  }

  // 9. Mayo: Anexos Societarios (REBEFICS / Partícipes / Dividendos ADI), Patrimonial y Patente
  if (
    month === 5 &&
    (isSociedad ||
      taxpayer.checkAnexoSocietario ||
      hasDetail(/REBEFICS|PARTICIPES|DIVIDENDOS|\bADI\b/i))
  ) {
    pushObligation({
      code: 'ANEXOS_SOCIETARIOS_MAYO',
      label: 'Anexo Partícipes / REBEFICS y Dividendos (ADI)',
      serviceConcept: 'Anexos Societarios (REBEFICS / ADI)',
      docCategory: DocCategory.ANEXO_ATS,
      priority: 'ALTA',
      dueDate: sriDueDate ?? getFixedDayDueDate(year, 5, 20),
      frequency: 'ANUAL',
      isPrimaryBilling: false,
      suggestedAmount: findServiceAmount(/REBEFICS|PARTICIPES|DIVIDENDOS|SOCIOS/i),
      notes: 'Presentar Anexo de Accionistas, Partícipes, Socios y Beneficiarios Finales (REBEFICS) y Dividendos (ADI).',
    });
  }

  if (month === 5 && (taxpayer.checkPatrimonial || hasDetail(/PATRIMONIAL/i))) {
    pushObligation({
      code: 'ANEXO_PATRIMONIAL',
      label: 'Declaración Patrimonial Anual',
      serviceConcept: 'Anexo Patrimonial',
      docCategory: DocCategory.ANEXO_ATS,
      priority: 'ALTA',
      dueDate: sriDueDate ?? getFixedDayDueDate(year, 5, 20),
      frequency: 'ANUAL',
      isPrimaryBilling: false,
      suggestedAmount: findServiceAmount(/PATRIMONIAL/i),
      notes: 'Presentación anual de Declaración Patrimonial ante el SRI.',
    });
  }

  if (month === 5 && (taxpayer.checkPatente || hasService(/PATENTE/i))) {
    pushObligation({
      code: 'PATENTE_MUNICIPAL',
      label: 'Patente Municipal Anual',
      serviceConcept: 'Patente Municipal',
      docCategory: DocCategory.OTRO_DOCUMENTO,
      priority: 'ALTA',
      dueDate: getFixedDayDueDate(year, 5, 15),
      frequency: 'ANUAL',
      isPrimaryBilling: false,
      suggestedAmount: findServiceAmount(/PATENTE/i),
      notes: 'Liquidar y tramitar pago de Patente Municipal anual (y 1.5 por mil sobre activos totales si aplica).',
    });
  }

  // 10. Proyecciones de Impuesto a la Renta (Mayo y Octubre)
  if (taxpayer.checkDecla || taxpayer.regimen === 'ANUAL' || isSociedad || hasService(/PROYECCI[OÓ]N|RENTA/i)) {
    if (month === 5) {
      pushObligation({
        code: 'PROYECCION_RENTA_S1',
        label: 'Proyección Impuesto a la Renta (Semestre I)',
        serviceConcept: 'Proyección de Renta',
        docCategory: DocCategory.PROYECCION_RENTA,
        priority: 'MEDIA',
        dueDate: getFixedDayDueDate(year, 5, 15),
        frequency: 'SEMESTRAL',
        isPrimaryBilling: false,
        suggestedAmount: findServiceAmount(/PROYECCI[OÓ]N/i),
        notes: 'Revisar facturas acumuladas del 1er semestre y enviar proyección preventiva de Renta al cliente.',
      });
    } else if (month === 10) {
      pushObligation({
        code: 'PROYECCION_RENTA_S2',
        label: 'Proyección Impuesto a la Renta (Semestre II)',
        serviceConcept: 'Proyección de Renta',
        docCategory: DocCategory.PROYECCION_RENTA,
        priority: 'MEDIA',
        dueDate: getFixedDayDueDate(year, 10, 15),
        frequency: 'SEMESTRAL',
        isPrimaryBilling: false,
        suggestedAmount: findServiceAmount(/PROYECCI[OÓ]N/i),
        notes: 'Revisar cierre fiscal preliminar para que el cliente reúna facturas antes de fin de año.',
      });
    }
  }

  // 11. Décimo Cuarto Sueldo (Marzo Costa / Agosto Sierra-Loja) y Décimo Tercer Sueldo (Diciembre)
  if (hasEmployees) {
    const region = (taxpayer.region || '').toUpperCase();
    const isCosta =
      region === 'COSTA' || /COSTA|GUAYAQUIL|MANABI|EL\s*ORO|GALAPAGOS/i.test(taxpayer.sutDetalle || '');
    const decimo14Month = isCosta ? 3 : 8;
    if (month === decimo14Month) {
      pushObligation({
        code: 'DECIMO_CUARTO',
        label: `Décimo Cuarto Sueldo (${isCosta ? 'Costa' : 'Sierra/Amazonía'})`,
        serviceConcept: 'Décimo Cuarto Sueldo (SUT)',
        docCategory: DocCategory.PLANILLA_IESS_SUT,
        priority: 'ALTA',
        dueDate: getFixedDayDueDate(year, decimo14Month, 10),
        frequency: 'ANUAL',
        isPrimaryBilling: false,
        suggestedAmount: findServiceAmount(/DECIMO\s*CUARTO|14TO/i),
        notes: `Preparar cálculo y registro SUT de Décimo Cuarto Sueldo (límite legal 15 de ${isCosta ? 'marzo' : 'agosto'}).`,
      });
    }

    if (month === 12) {
      pushObligation({
        code: 'DECIMO_TERCERO',
        label: 'Décimo Tercer Sueldo y Cierre Anual (SUT)',
        serviceConcept: 'Décimo Tercer Sueldo (SUT)',
        docCategory: DocCategory.PLANILLA_IESS_SUT,
        priority: 'ALTA',
        dueDate: getFixedDayDueDate(year, 12, 15),
        frequency: 'ANUAL',
        isPrimaryBilling: false,
        suggestedAmount: findServiceAmount(/DECIMO\s*TERCERO|13RO/i),
        notes: 'Calcular Décimo Tercer Sueldo (límite legal de pago 24 de diciembre) y preparar registro SUT.',
      });
    }
  }

  return obligations;
}

/**
 * Devuelve un resumen del catálogo de servicios y meses en los que se disparan
 * automáticamente en el CRM, útil para el panel/calendario del frontend.
 */
export interface AutomatedCalendarCatalogItem {
  code: ObligationCode;
  name: string;
  frequency: 'MENSUAL' | 'SEMESTRAL' | 'ANUAL';
  months: number[];
  dueRule: string;
  triggerCondition: string;
  docCategory: DocCategory;
}

export const AUTOMATED_CALENDAR_CATALOG: AutomatedCalendarCatalogItem[] = [  {
    code: 'IVA_MENSUAL',
    name: 'Declaración IVA Mensual (F104)',
    frequency: 'MENSUAL',
    months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    dueRule: 'Días 10 al 28 según 9no dígito del RUC',
    triggerCondition: 'Régimen Mensual / Compañía Supercias / Check IVA',
    docCategory: DocCategory.DECLARACION_IVA,
  },
  {
    code: 'RETENCIONES_MENSUAL',
    name: 'Retenciones en la Fuente (F103)',
    frequency: 'MENSUAL',
    months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    dueRule: 'Días 10 al 28 según 9no dígito del RUC',
    triggerCondition: 'Compañía Supercias o detalle/servicio Retenciones',
    docCategory: DocCategory.DECLARACION_IVA,
  },
  {
    code: 'ATS_MENSUAL',
    name: 'Anexo Transaccional Simplificado (ATS Mensual)',
    frequency: 'MENSUAL',
    months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    dueRule: 'Días 10 al 28 según 9no dígito del RUC',
    triggerCondition: 'Check ANEXO activo (o servicio ATS mensual)',
    docCategory: DocCategory.ANEXO_ATS,
  },
  {
    code: 'ICE_MENSUAL',
    name: 'Declaración ICE Mensual',
    frequency: 'MENSUAL',
    months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    dueRule: 'Días 10 al 28 según 9no dígito del RUC',
    triggerCondition: 'Check ICE activo',
    docCategory: DocCategory.DECLARACION_ICE,
  },
  {
    code: 'IESS_MENSUAL',
    name: 'Planillas y Aportes IESS',
    frequency: 'MENSUAL',
    months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    dueRule: 'Día 15 de cada mes (o siguiente día hábil)',
    triggerCondition: 'Check IESS o SALAR activo',
    docCategory: DocCategory.PLANILLA_IESS_SUT,
  },
  {
    code: 'DEV_IVA_MENSUAL',
    name: 'Devolución de IVA 3ra Edad / Discapacidad',
    frequency: 'MENSUAL',
    months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    dueRule: 'Día 5 de cada mes (o siguiente día hábil)',
    triggerCondition: 'Régimen Devolución IVA 3ra Edad',
    docCategory: DocCategory.DECLARACION_IVA,
  },
  {
    code: 'IVA_SEMESTRAL',
    name: 'Declaración IVA Semestral (F104)',
    frequency: 'SEMESTRAL',
    months: [1, 7],
    dueRule: 'Enero y Julio, días 10 al 28 según 9no dígito',
    triggerCondition: 'Régimen Semestral o detalle Semestral',
    docCategory: DocCategory.DECLARACION_IVA,
  },
  {
    code: 'ATS_SEMESTRAL',
    name: 'Anexo Transaccional Semestral (ATS)',
    frequency: 'SEMESTRAL',
    months: [1, 7],
    dueRule: 'Enero y Julio, días 10 al 28 según 9no dígito',
    triggerCondition: 'Check ANEXO en régimen Semestral',
    docCategory: DocCategory.ANEXO_ATS,
  },
  {
    code: 'ANEXO_RDEP',
    name: 'Anexo RDEP (Relación de Dependencia)',
    frequency: 'ANUAL',
    months: [1],
    dueRule: 'Enero, días 10 al 28 según 9no dígito',
    triggerCondition: 'Empleadores (Check IESS / SALAR / SUT)',
    docCategory: DocCategory.ANEXO_ATS,
  },
  {
    code: 'ANEXO_GASTOS_PERSONALES',
    name: 'Anexo de Gastos Personales (AGP)',
    frequency: 'ANUAL',
    months: [2],
    dueRule: 'Febrero, días 10 al 28 según 9no dígito',
    triggerCondition: 'Personas naturales con Gastos Personales o Anual+Anexo',
    docCategory: DocCategory.ANEXO_ATS,
  },
  {
    code: 'RENTA_PN',
    name: 'Impuesto a la Renta Personas Naturales',
    frequency: 'ANUAL',
    months: [3],
    dueRule: 'Marzo, días 10 al 28 según 9no dígito',
    triggerCondition: 'Personas Naturales (Régimen Anual o Check DECLA)',
    docCategory: DocCategory.DECLARACION_RENTA,
  },
  {
    code: 'RENTA_SOCIEDADES',
    name: 'Impuesto a la Renta Sociedades y RIMPE Emprendedor',
    frequency: 'ANUAL',
    months: [4],
    dueRule: 'Abril, días 10 al 28 según 9no dígito',
    triggerCondition: 'Compañías Supercias o RIMPE Emprendedor',
    docCategory: DocCategory.DECLARACION_RENTA,
  },
  {
    code: 'SUPERCIAS_ANUAL',
    name: 'Estados Financieros, Acta, Gerente y Notas Supercias',
    frequency: 'ANUAL',
    months: [4],
    dueRule: '20 de Abril (límite legal 30 de abril)',
    triggerCondition: 'Compañías Supercias / Check SUPERCIAS',
    docCategory: DocCategory.SUPERCIAS_ESTADOS,
  },
  {
    code: 'UTILIDADES_SUT',
    name: 'Liquidación y Formulario de Utilidades (SUT)',
    frequency: 'ANUAL',
    months: [4],
    dueRule: '10 de Abril (límite pago 15 de abril)',
    triggerCondition: 'Empleadores (Check IESS / SALAR / SUT)',
    docCategory: DocCategory.PLANILLA_IESS_SUT,
  },
  {
    code: 'RENTA_RIMPE_POPULAR',
    name: 'Impuesto a la Renta RIMPE Negocio Popular',
    frequency: 'ANUAL',
    months: [5],
    dueRule: 'Mayo, días 10 al 28 según 9no dígito',
    triggerCondition: 'Detalle/Servicio RIMPE Negocio Popular',
    docCategory: DocCategory.DECLARACION_RENTA,
  },
  {
    code: 'ANEXOS_SOCIETARIOS_MAYO',
    name: 'Anexo Partícipes / REBEFICS y Dividendos (ADI)',
    frequency: 'ANUAL',
    months: [5],
    dueRule: 'Mayo, días 10 al 28 según 9no dígito',
    triggerCondition: 'Compañías Supercias o detalle REBEFICS/Dividendos',
    docCategory: DocCategory.ANEXO_ATS,
  },
  {
    code: 'ANEXO_PATRIMONIAL',
    name: 'Declaración Patrimonial Anual',
    frequency: 'ANUAL',
    months: [5],
    dueRule: 'Mayo, días 10 al 28 según 9no dígito',
    triggerCondition: 'Detalle/Servicio Patrimonial',
    docCategory: DocCategory.ANEXO_ATS,
  },
  {
    code: 'PATENTE_MUNICIPAL',
    name: 'Patente Municipal Anual',
    frequency: 'ANUAL',
    months: [5],
    dueRule: '15 de Mayo (campaña may–jun)',
    triggerCondition: 'Check PATENTE activo',
    docCategory: DocCategory.OTRO_DOCUMENTO,
  },
  {
    code: 'PROYECCION_RENTA_S1',
    name: 'Proyección Impuesto a la Renta (Semestre I)',
    frequency: 'SEMESTRAL',
    months: [5],
    dueRule: '15 de Mayo (tarea + envío WhatsApp)',
    triggerCondition: 'Clientes con Renta / Supercias / Check DECLA',
    docCategory: DocCategory.PROYECCION_RENTA,
  },
  {
    code: 'DECIMO_CUARTO',
    name: 'Décimo Cuarto Sueldo (SUT)',
    frequency: 'ANUAL',
    months: [3, 8],
    dueRule: '10 de Agosto Sierra/Loja (o 10 de Marzo Costa)',
    triggerCondition: 'Empleadores (Check IESS / SALAR / SUT)',
    docCategory: DocCategory.PLANILLA_IESS_SUT,
  },
  {
    code: 'PROYECCION_RENTA_S2',
    name: 'Proyección Impuesto a la Renta (Semestre II)',
    frequency: 'SEMESTRAL',
    months: [10],
    dueRule: '15 de Octubre (tarea + envío WhatsApp)',
    triggerCondition: 'Clientes con Renta / Supercias / Check DECLA',
    docCategory: DocCategory.PROYECCION_RENTA,
  },
  {
    code: 'DECIMO_TERCERO',
    name: 'Décimo Tercer Sueldo y Cierre Anual (SUT)',
    frequency: 'ANUAL',
    months: [12],
    dueRule: '15 de Diciembre (límite pago 24 de diciembre)',
    triggerCondition: 'Empleadores (Check IESS / SALAR / SUT)',
    docCategory: DocCategory.PLANILLA_IESS_SUT,
  },
];

/**
 * Devuelve los servicios únicos que el motor generará durante un año para un
 * contribuyente. Se usa para poblar automáticamente la lista de "Servicios"
 * que Mayra ve en la ficha y donde coloca el valor.
 */
export function getServiceCodesForYear(
  taxpayer: TaxpayerObligationInput,
  year: number
): Array<{ code: string; concepto: string; freq: 'MENSUAL' | 'SEMESTRAL' | 'ANUAL' }> {
  const map = new Map<string, { code: string; concepto: string; freq: 'MENSUAL' | 'SEMESTRAL' | 'ANUAL' }>();
  for (let month = 1; month <= 12; month++) {
    for (const ob of getObligationsForMonth(taxpayer, year, month)) {
      if (!map.has(ob.code)) {
        map.set(ob.code, {
          code: ob.code,
          concepto: ob.serviceConcept,
          freq: ob.frequency,
        });
      }
    }
  }
  return [...map.values()];
}
