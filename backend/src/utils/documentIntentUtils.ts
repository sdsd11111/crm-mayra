// backend/src/utils/documentIntentUtils.ts
//
// Resolución de períodos relativos que el cliente expresa en lenguaje natural
// ("la última", "la anterior", "la del mes pasado", "la de este año").
//
// El LLM entiende la frase y pasa el "period" a la herramienta; estas funciones
// resuelven ese período contra el calendario de Ecuador y la bóveda digital.

export type PeriodHint =
  | 'ultima'
  | 'anterior'
  | 'mes_pasado'
  | 'mes_actual'
  | 'anio_actual'
  | 'anio_pasado';

function normalizeText(text?: string | null): string {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/**
 * Normaliza una expresión relativa de período a un valor canónico.
 * Devuelve null si no la reconoce.
 */
export function normalizePeriodHint(raw?: string | null): PeriodHint | null {
  const t = normalizeText(raw);
  if (!t) return null;

  if (/\b(ultim[oa]s?|latest|mas\s+reciente|reciente)\b/.test(t)) return 'ultima';
  if (/\b(anterior|penultim[oa])\b/.test(t)) return 'anterior';
  if (/\b(mes\s+anterior|mes\s+pasado)\b/.test(t)) return 'mes_pasado';
  if (/\b(mes\s+actual|este\s+mes|mes\s+en\s+curso)\b/.test(t)) return 'mes_actual';
  if (/\b(ano\s+anterior|ano\s+pasado|anio\s+anterior|anio\s+pasado)\b/.test(t)) return 'anio_pasado';
  if (/\b(este\s+ano|ano\s+actual|anio\s+actual|ano\s+en\s+curso)\b/.test(t)) return 'anio_actual';

  return null;
}

/** Año y mes actuales en la zona horaria de Ecuador (America/Guayaquil). */
export function getEcuadorYearMonth(now: Date = new Date()): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Guayaquil',
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(now);

  const year = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  return { year, month };
}

export interface ResolvedPeriod {
  year?: number;
  month?: number;
  /** 'previous' = usar el segundo documento más reciente de la categoría. */
  pick?: 'latest' | 'previous';
}

/**
 * Traduce un período relativo a filtros concretos de año/mes.
 * - `anterior` pide el penúltimo documento disponible (pick: 'previous').
 * - `ultima` (o null) usa el más reciente (pick: 'latest').
 */
export function resolvePeriodHint(
  hint: PeriodHint | null,
  nowEc: { year: number; month: number }
): ResolvedPeriod {
  switch (hint) {
    case 'mes_pasado':
      return nowEc.month === 1
        ? { year: nowEc.year - 1, month: 12 }
        : { year: nowEc.year, month: nowEc.month - 1 };
    case 'mes_actual':
      return { year: nowEc.year, month: nowEc.month };
    case 'anio_actual':
      return { year: nowEc.year };
    case 'anio_pasado':
      return { year: nowEc.year - 1 };
    case 'anterior':
      return { pick: 'previous' };
    case 'ultima':
    default:
      return { pick: 'latest' };
  }
}
