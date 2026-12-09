// backend/src/services/bot/routingRules.ts
//
// Reglas deterministas de enrutamiento del bot. Se usan como escudo
// para no depender exclusivamente de lo que decida el LLM.

import { getFirstName } from '../../utils/nameUtils';

export type BotTransferQueue = 'OPERATIVA_CHICAS' | 'GERENCIAL_MAYRA';

const DEV_IVA_RE = /devoluci[oó]n(?:\s+de)?\s+iva|tercera\s+edad|3ra\s+edad|discapacidad/i;
const SAS_RE =
  /creaci[oó]n(?:\s+o\s+liquidaci[oó]n)?\s+de\s+sas|liquidaci[oó]n\s+de\s+sas|disolver\s+(?:una\s+)?sas|sociedad(?:es)?\s+por\s+acciones\s+simplificadas/i;
const TRANSFER_CLAIM_RE = /transfer|deriv|remit|envi[eé] su caso|equipo|le contactar[áa]n|le contactamos/i;

/** true si el texto hace referencia a una Devolución de IVA / tercera edad / discapacidad. */
export function isDevolucionIvaContext(text?: string | null): boolean {
  return DEV_IVA_RE.test(String(text || ''));
}

/** true si el texto hace referencia a creación/liquidación de SAS (siempre gerencial). */
export function isSasContext(text?: string | null): boolean {
  return SAS_RE.test(String(text || ''));
}

/**
 * Decide la cola final de una transferencia.
 * - Si hay una cola forzada por contexto, se respeta.
 * - Devolución de IVA => GERENCIAL_MAYRA.
 * - Creación o liquidación de SAS => GERENCIAL_MAYRA.
 * - Resto => la cola solicitada por el LLM.
 */
export function resolveTransferQueue(
  requestedQueue: BotTransferQueue,
  contextText: string,
  forcedQueue?: BotTransferQueue | null
): BotTransferQueue {
  if (forcedQueue) return forcedQueue;
  return isDevolucionIvaContext(contextText) || isSasContext(contextText)
    ? 'GERENCIAL_MAYRA'
    : requestedQueue;
}

/** true si el texto del bot afirma que transfirió/derivó el caso. */
export function claimsTransfer(text?: string | null): boolean {
  return TRANSFER_CLAIM_RE.test(String(text || ''));
}

/** Corrige el lenguaje cuando una devolución de IVA se deriva a Mayra. */
export function replaceOperationalWording(text?: string | null): string {
  return String(text || '')
    .replace(/equipo operativo/gi, 'la Ing. Mayra Castillo')
    .replace(/bandeja operativa/gi, 'la bandeja de la Ing. Mayra Castillo')
    .replace(/nuestro equipo/gi, 'la Ing. Mayra Castillo');
}

/** Construye el asunto visible en WhatsApp para un prospecto nuevo. */
export function buildProspectSubject(
  fullName?: string | null,
  reason?: string | null,
  business?: string | null,
  ruc?: string | null,
  email?: string | null
): string {
  const name = String(fullName || '').trim() || 'Prospecto WhatsApp';
  const parts = [`Prospecto: ${name}`];
  const motive = String(reason || '').trim() || 'Consulta por WhatsApp';
  const biz = String(business || '').trim();
  const doc = String(ruc || '').trim();
  const mail = String(email || '').trim();
  if (motive) parts.push(`Motivo: ${motive}`);
  if (biz) parts.push(`Negocio: ${biz}`);
  if (doc) parts.push(`RUC: ${doc}`);
  if (mail) parts.push(`Email: ${mail}`);
  return parts.join(' | ').slice(0, 180);
}

/** Respuesta natural para el cliente cuando se guardó un prospecto. */
export function buildProspectFallback(fullName?: string | null, reason?: string | null): string {
  const firstName = getFirstName(fullName);
  const motive = String(reason || '').trim() || 'su consulta';
  return `Gracias${firstName ? `, ${firstName}` : ''}. Ya registré sus datos; le paso con la Ing. Mayra Castillo para que le ayude con ${motive}.`;
}

/**
 * Cuando ya se envió un documento, elimina preguntas contradictorias del tipo
 * "¿Desea que le envíe la declaración de un año anterior mientras tanto?".
 * Conserva ofertas posteriores como "¿Desea que también le envíe la de 2024?".
 */
export function cleanDocumentReply(text: string, documentSent: boolean): string {
  let clean = String(text || '').trim();
  if (!documentSent || !clean) return clean;

  clean = clean.replace(/¿[^?]*(año anterior|mientras tanto)[^?]*\?/gi, '');

  return clean
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,!?])/g, '$1')
    .trim();
}

