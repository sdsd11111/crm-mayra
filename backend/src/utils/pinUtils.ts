// backend/src/utils/pinUtils.ts
//
// PIN de seguridad del cliente (4 dígitos).
//
// Reglas del estudio:
//  - El PIN solo se pide para entregar la firma electrónica (.p12) y las claves
//    del SRI / IESS / SUT.
//  - Se genera SIEMPRE de forma aleatoria y criptográfica. Nunca se usa el
//    teléfono, la cédula ni "0000" (son datos públicos o adivinables).
//  - El PIN se entrega una sola vez por WhatsApp y el cliente debe guardarlo.

import { randomInt } from 'crypto';
import { digitsOnly } from './phoneUtils';
import { getFirstName } from './nameUtils';

/** PIN por defecto histórico: no es un PIN válido, obliga a regenerar. */
export const DEFAULT_WEAK_PIN = '0000';

/**
 * Genera un PIN de 4 dígitos criptográficamente seguro (1000-9999).
 * Se evita 0000 y los PIN repetidos tipo 1111.
 */
export function generateSecurePin(): string {
  for (let i = 0; i < 20; i++) {
    const pin = String(randomInt(1000, 10000));
    if (!isWeakPin(pin)) return pin;
  }
  // Respaldo improbable: cualquier valor de 4 dígitos distinto de los débiles.
  return String(randomInt(1000, 9999));
}

/**
 * Un PIN es débil (y por lo tanto NO sirve como factor de seguridad) cuando:
 *  - está vacío o no tiene 4 dígitos,
 *  - es "0000" (default histórico),
 *  - tiene todos los dígitos iguales (1111, 2222, ...),
 *  - coincide con los últimos 4 dígitos del teléfono del cliente.
 */
export function isWeakPin(pin?: string | null, phone?: string | null): boolean {
  const clean = String(pin || '').replace(/\D/g, '');
  if (!/^\d{4}$/.test(clean)) return true;
  if (clean === DEFAULT_WEAK_PIN) return true;
  if (/^(\d)\1{3}$/.test(clean)) return true;

  const phoneDigits = digitsOnly(phone);
  if (phoneDigits.length >= 4 && clean === phoneDigits.slice(-4)) return true;

  return false;
}

/**
 * Mensaje que recibe el cliente cuando se le entrega (o reentrega) su PIN.
 * Es determinista: se envía tal cual, sin pasar por el modelo de IA.
 */
export function buildPinDeliveryMessage(fullName?: string | null, pin?: string | null): string {
  const cleanPin = String(pin || '').replace(/\D/g, '');
  if (!cleanPin) return '';

  const firstName = getFirstName(fullName);
  const saludo = firstName ? `Listo, ${firstName}.` : 'Listo.';

  return (
    `🔐 ${saludo} Este es su PIN de seguridad: *${cleanPin}*\n\n` +
    `Guárdelo y no lo comparta. Solo se lo pediremos para enviarle su firma electrónica y sus claves del SRI, IESS o SUT. ` +
    `Los demás documentos no necesitan PIN.`
  );
}
