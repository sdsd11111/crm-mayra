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

/**
 * Números autorizados para que el bot responda automáticamente.
 * Por defecto SOLO el número oficial de Mayra (+593 99 627 4187) y el del
 * programador (593967491847). Se puede sobreescribir con BOT_ALLOWED_PHONES.
 */
const DEFAULT_BOT_ALLOWED_PHONES = '593996274187,593967491847';

export function getBotAllowedPhones(): string[] {
  const raw = (process.env.BOT_ALLOWED_PHONES || DEFAULT_BOT_ALLOWED_PHONES).trim();
  const keys = raw
    .split(',')
    .map((p) => phoneMatchKey(p.trim()))
    .filter(Boolean);
  return keys.length > 0 ? keys : DEFAULT_BOT_ALLOWED_PHONES.split(',').map((p) => phoneMatchKey(p));
}

export function isBotReplyAllowed(phone?: string | null): boolean {
  const key = phoneMatchKey(phone);
  return Boolean(key && getBotAllowedPhones().includes(key));
}
