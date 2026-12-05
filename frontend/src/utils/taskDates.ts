// frontend/src/utils/taskDates.ts

export const ECUADOR_TIME_ZONE = 'America/Guayaquil';

/**
 * Convierte una fecha ISO a la clave de calendario YYYY-MM-DD.
 *
 * Las tareas creadas desde <input type="date"> se guardan como medianoche UTC
 * (ej. "2026-12-05T00:00:00.000Z"). Si se convierten a hora de Ecuador se
 * restaría un día, por eso ese caso se resuelve con la fecha UTC.
 * Las fechas con hora (createdAt, vencimientos del cron) se convierten a
 * hora de Ecuador.
 */
export function toTaskDateKey(value?: string | null): string {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  const isUtcMidnight =
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0;

  if (isUtcMidnight) return date.toISOString().slice(0, 10);

  return date.toLocaleDateString('en-CA', { timeZone: ECUADOR_TIME_ZONE });
}

/** Clave YYYY-MM-DD del día actual en Ecuador. */
export function getTodayKey(now: Date = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: ECUADOR_TIME_ZONE });
}

/** Suma o resta días a una clave YYYY-MM-DD sin problemas de zona horaria. */
export function addDaysToDateKey(key: string, days: number): string {
  const [year, month, day] = key.split('-').map(Number);
  if (!year || !month || !day) return key;
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

export function isTaskDateToday(value: string | null | undefined, todayKey: string): boolean {
  return Boolean(value) && toTaskDateKey(value) === todayKey;
}

export function isTaskDateYesterday(value: string | null | undefined, todayKey: string): boolean {
  return Boolean(value) && toTaskDateKey(value) === addDaysToDateKey(todayKey, -1);
}

export function isTaskDateFuture(value: string | null | undefined, todayKey: string): boolean {
  return Boolean(value) && toTaskDateKey(value) > todayKey;
}

/**
 * Formatea una fecha de tarea para mostrarla, conservando el día correcto
 * aunque la fecha se haya guardado como medianoche UTC.
 */
export function formatTaskDate(
  value: string | null | undefined,
  options: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit', year: 'numeric' },
): string {
  const key = toTaskDateKey(value);
  if (!key) return '';
  const [year, month, day] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('es-EC', {
    timeZone: 'UTC',
    ...options,
  });
}
