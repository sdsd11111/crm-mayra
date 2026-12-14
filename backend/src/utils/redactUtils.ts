// backend/src/utils/redactUtils.ts
//
// Oculta credenciales antes de GUARDARLAS en el CRM o de reenviarlas al modelo.
// El cliente sí recibe sus claves por WhatsApp; lo que no debe quedar escrito
// en la base (ni volver al prompt de la IA) es el secreto en texto plano.

/** Patrones de credenciales que usa el bot y que escribe el propio cliente. */
const REDACTION_RULES: Array<[RegExp, string]> = [
  // "👤 Usuario/RUC: 1104567890001"
  [/((?:👤\s*)?Usuario\s*\/?\s*RUC\s*:\s*)[^\n]+/gi, '$1****'],
  // "🔑 Contraseña: abc123" / "Clave: abc123" / "Password: abc123"
  [/((?:🔑\s*)?(?:Contrase[ñn]a|Clave|Password)\s*:\s*)[^\n]+/gi, '$1****'],
  // "🌐 SRI\n🔑 ..." cubierto arriba; aquí el PIN entregado:
  [/(PIN de seguridad\s*:\s*)\*?\d{4}\*?/gi, '$1****'],
  // "mi PIN es 1234" / "PIN: 1234"
  [/(PIN(?:\s+de seguridad)?\s*(?:es|ser[áa])?\s*:\s*)\*?\d{4}\*?/gi, '$1****'],
  // "su contraseña es: abc123" / "la clave es 1234"
  [/((?:contrase[ñn]a|clave)\s+(?:es|ser[áa])\s*:?\s*)[^\s,.;:]{4,}/gi, '$1****'],
];

/**
 * Devuelve el texto con las credenciales enmascaradas.
 * Es idempotente: aplicar dos veces deja el mismo resultado.
 */
export function redactSensitiveText(text?: string | null): string {
  let out = String(text ?? '');
  if (!out) return out;

  for (const [pattern, replacement] of REDACTION_RULES) {
    out = out.replace(pattern, replacement);
  }

  return out;
}

/** true si el texto contiene una credencial que fue (o debía ser) enmascarada. */
export function containsSensitiveText(text?: string | null): boolean {
  const original = String(text ?? '');
  if (!original) return false;
  return redactSensitiveText(original) !== original;
}
