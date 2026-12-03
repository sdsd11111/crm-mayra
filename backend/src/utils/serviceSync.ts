// backend/src/utils/serviceSync.ts
//
// Mantiene la lista de "Servicios" de la ficha con SOLO las casillas marcadas.
// Mayra coloca el valor de cada cliente (no hay tarifa fija).

export function parsePriceMap(value: string | null | undefined): Record<string, number> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) out[k] = n;
    }
    return out;
  } catch {
    return {};
  }
}

export function parseServiceArray(value: any): any[] {
  if (!value || typeof value !== 'string' || !value.trim().startsWith('[')) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

interface ServiceDef {
  code: string;
  concepto: string;
  freq: 'MENSUAL' | 'SEMESTRAL' | 'ANUAL';
}

/**
 * Servicios que corresponden EXACTAMENTE a las casillas marcadas.
 */
function servicesFromChecks(t: any): ServiceDef[] {
  const out: ServiceDef[] = [];

  // Régimen especial: Devolución de IVA 3ra Edad / Discapacidad
  if (t.regimen === 'DEVOLUCION_IVA_3RA_EDAD') {
    out.push({ code: 'DEV_IVA_MENSUAL', concepto: 'Devolución de IVA', freq: 'MENSUAL' });
  }

  if (t.checkDecla) out.push({ code: 'DECLA', concepto: 'Declaración SRI', freq: 'MENSUAL' });

  if (t.checkIva) {
    const semestral = t.regimen === 'SEMESTRAL' || /SEMESTRAL/i.test(t.ivaDetalle || '');
    out.push({
      code: semestral ? 'IVA_SEMESTRAL' : 'IVA_MENSUAL',
      concepto: 'Declaración IVA',
      freq: semestral ? 'SEMESTRAL' : 'MENSUAL',
    });
  }

  if (t.checkIce) out.push({ code: 'ICE_MENSUAL', concepto: 'Declaración ICE', freq: 'MENSUAL' });

  if (t.checkAnexo) {
    const semestral =
      t.anexoFrecuencia === 'SEMESTRAL' ||
      (!t.anexoFrecuencia && t.regimen === 'SEMESTRAL');
    out.push({
      code: semestral ? 'ATS_SEMESTRAL' : 'ATS_MENSUAL',
      concepto: 'Anexo Transaccional (ATS)',
      freq: semestral ? 'SEMESTRAL' : 'MENSUAL',
    });
  }

  if (t.checkIess) out.push({ code: 'IESS_MENSUAL', concepto: 'Planillas IESS', freq: 'MENSUAL' });
  if (t.checkSut) out.push({ code: 'SUT', concepto: 'SUT / Décimos', freq: 'ANUAL' });
  if (t.checkSalar) out.push({ code: 'SALAR', concepto: 'Salarios (SALAR)', freq: 'MENSUAL' });
  if (t.checkSupercias) out.push({ code: 'SUPERCIAS_ANUAL', concepto: 'Supercias', freq: 'ANUAL' });
  if (t.checkPatente) out.push({ code: 'PATENTE_MUNICIPAL', concepto: 'Patente Municipal', freq: 'ANUAL' });
  if (t.checkRetenciones) out.push({ code: 'RETENCIONES_MENSUAL', concepto: 'Retenciones en la Fuente', freq: 'MENSUAL' });
  if (t.checkGastosPersonales) out.push({ code: 'ANEXO_GASTOS_PERSONALES', concepto: 'Anexo Gastos Personales', freq: 'ANUAL' });
  if (t.checkAnexoSocietario) out.push({ code: 'ANEXOS_SOCIETARIOS_MAYO', concepto: 'REBEFICS / ADI', freq: 'ANUAL' });
  if (t.checkPatrimonial) out.push({ code: 'ANEXO_PATRIMONIAL', concepto: 'Declaración Patrimonial', freq: 'ANUAL' });

  return out;
}

export function syncServicesFromChecks(taxpayer: any): {
  servicesBreakdown: string;
  autoBillAmount: number;
  servicePrices: string;
} {
  const existing = parseServiceArray(taxpayer.servicesBreakdown);
  const prices = parsePriceMap(taxpayer.servicePrices);
  const defs = servicesFromChecks(taxpayer);

  const byCode = new Map<string, any>();
  for (const s of existing) {
    if (s && typeof s.code === 'string' && s.code.trim()) byCode.set(s.code.trim(), s);
  }
  // Servicios manuales (sin code): se conservan (ej. Firma Electrónica).
  const manual = existing.filter((s) => !s || typeof s.code !== 'string' || !s.code.trim());

  const merged: any[] = [];
  for (const d of defs) {
    const prev = byCode.get(d.code);
    const prevMonto = prev ? Number(prev.monto) || 0 : 0;
    // Si la ficha ya tiene un monto, manda ese; si no, usa el precio por obligación.
    const monto = prevMonto > 0 ? prevMonto : prices[d.code] || 0;
    merged.push({
      id: prev?.id || `svc_${d.code}`,
      code: d.code,
      concepto: prev?.concepto || d.concepto,
      monto,
      freq: prev?.freq || d.freq,
    });
  }
  for (const m of manual) merged.push(m);

  const total = merged.reduce((sum, s) => sum + (Number(s.monto) || 0), 0);
  const nextPrices: Record<string, number> = { ...prices };
  for (const s of merged) {
    if (s.code && Number(s.monto) > 0) nextPrices[s.code] = Number(s.monto);
  }

  return {
    servicesBreakdown: JSON.stringify(merged),
    autoBillAmount: total,
    servicePrices: JSON.stringify(nextPrices),
  };
}
