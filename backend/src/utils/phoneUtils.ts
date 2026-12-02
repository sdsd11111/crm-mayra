// backend/src/utils/phoneUtils.ts

/**
 * Utilidades de normalización de números telefónicos ecuatorianos.
 *
 * Los números pueden venir como:
 *  - 0967491847
 *  - +593 96 749 1847
 *  - 593967491847
 *  - "096 749 1847"
 *
 * Para comparar de forma segura usamos los últimos 9 dígitos, que se mantienen
 * estables entre el formato local (09XXXXXXXX) y el internacional (5939XXXXXXXX).
 */

export function digitsOnly(phone?: string | null): string {
  return String(phone || '').replace(/\D/g, '');
}

/** Clave de comparación: últimos 9 dígitos del número. */
export function phoneMatchKey(phone?: string | null): string {
  return digitsOnly(phone).slice(-9);
}

/**
 * Normaliza a formato local ecuatoriano de 10 dígitos cuando es posible.
 * Si no se puede determinar, devuelve los dígitos originales.
 */
export function normalizeEcuadorPhone(phone?: string | null): string {
  const digits = digitsOnly(phone);
  if (!digits) return '';

  if (digits.startsWith('593') && digits.length >= 12) {
    return `0${digits.slice(3)}`;
  }

  if (digits.length === 9) {
    return `0${digits}`;
  }

  return digits;
}

/** Compara dos teléfonos usando la clave de últimos 9 dígitos. */
export function samePhone(a?: string | null, b?: string | null): boolean {
  const keyA = phoneMatchKey(a);
  const keyB = phoneMatchKey(b);
  return Boolean(keyA && keyB && keyA === keyB);
}
