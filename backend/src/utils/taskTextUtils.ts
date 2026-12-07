// backend/src/utils/taskTextUtils.ts

/**
 * Utilidades para que las tareas se muestren con lenguaje humano.
 *
 * Las tareas del calendario guardan en `description` una etiqueta técnica
 * `[OBL:CODIGO:AAAA-MM]` que el sistema usa para:
 *   - no duplicar tareas (idempotencia),
 *   - vincular el documento de la Bóveda a la obligación exacta,
 *   - generar el cargo correcto en la cartera.
 *
 * Esa etiqueta NUNCA debe verla el usuario. Aquí la quitamos solo al mostrar
 * o al enviar mensajes; en la base de datos se conserva intacta.
 */

const INTERNAL_TAG_RE = /\[(?:OBL|SVC|TAXPAYER|TASK):[^\]\r\n]*\]/g;

const MONTH_NAMES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

const REGIMEN_LABELS: Record<string, string> = {
  MENSUAL: 'Mensual',
  SEMESTRAL: 'Semestral',
  ANUAL: 'Anual',
  COMPANIA_SUPERCIAS: 'Compañía (Supercias)',
  DEVOLUCION_IVA_3RA_EDAD: 'Devolución de IVA 3ra Edad / Discapacidad',
  INACTIVO_CERRADO: 'Inactivo / Cerrado',
  RIMPE_EMPRENDEDOR: 'RIMPE Emprendedor',
  RIMPE_POPULAR: 'RIMPE Popular',
  PERSONA_NATURAL: 'Persona Natural',
  SOCIEDAD: 'Sociedad',
};

/**
 * Obligaciones con día fijo: NO dependen del 9no dígito del RUC.
 * Mostrar el 9no dígito en estas tareas confunde al usuario.
 */
const FIXED_DAY_OBLIGATIONS = new Set([
  'DEV_IVA_MENSUAL',
  'IESS_MENSUAL',
  'SUPERCIAS_ANUAL',
  'UTILIDADES_SUT',
  'PATENTE_MUNICIPAL',
  'PROYECCION_RENTA_S1',
  'PROYECCION_RENTA_S2',
  'DECIMO_CUARTO',
  'DECIMO_TERCERO',
]);

/** Quita etiquetas internas y espacios sobrantes del texto visible. */
export function stripInternalTags(text?: string | null): string {
  if (!text) return '';
  return text
    .replace(INTERNAL_TAG_RE, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Devuelve una copia de la tarea con la descripción lista para el usuario. */
export function sanitizeTaskForDisplay<T extends { description?: string | null }>(
  task: T,
): T {
  if (!task || !task.description) return task;
  return { ...task, description: stripInternalTags(task.description) };
}

export function regimenLabel(regimen?: string | null): string {
  const key = String(regimen || '').trim().toUpperCase();
  return REGIMEN_LABELS[key] || regimen || 'No especificado';
}

/** `2026-12` → `diciembre 2026` */
export function periodLabel(year: number, month: number): string {
  return `${MONTH_NAMES[month - 1] || ''} ${year}`.trim();
}

/** ¿La obligación se vence según el 9no dígito del RUC? */
export function obligationUsesNinthDigit(code: string): boolean {
  return !FIXED_DAY_OBLIGATIONS.has(String(code || '').toUpperCase());
}

/**
 * Devuelve el teléfono real, o '' si es un marcador tipo `PENDING_<RUC>`
 * o no tiene suficientes dígitos.
 */
export function realPhone(phone?: string | null): string {
  const raw = String(phone || '').trim();
  if (!raw || /^PENDING_/i.test(raw)) return '';
  return raw.replace(/\D/g, '').length >= 9 ? raw : '';
}

/** Texto humano para el teléfono del cliente. */
export function phoneLabel(phone?: string | null): string {
  return realPhone(phone) || 'sin teléfono registrado';
}
