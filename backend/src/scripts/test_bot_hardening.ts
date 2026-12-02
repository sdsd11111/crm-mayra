// backend/src/scripts/test_bot_hardening.ts
//
// Test de las correcciones críticas del bot, sin enviar WhatsApp ni llamar a DeepSeek.
// Uso: npx tsx src/scripts/test_bot_hardening.ts
import assert from 'node:assert/strict';
import { DocCategory } from '@prisma/client';
import {
  hasToolMarkup,
  parseToolCallsFromMarkup,
  sanitizeAssistantText,
} from '../services/bot/toolCallRecovery';
import {
  buildProspectFallback,
  buildProspectSubject,
  claimsTransfer,
  cleanDocumentReply,
  isDevolucionIvaContext,
  replaceOperationalWording,
  resolveTransferQueue,
} from '../services/bot/routingRules';
import { normalizeDocCategory, normalizeDocumentArgs } from '../utils/docCategoryUtils';
import { buildPushSubscriptionWhere } from '../services/pushRouting';

let passed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    passed++;
    console.log(`✅ ${name}`);
  } catch (error: any) {
    console.error(`❌ ${name}`);
    console.error(error?.message || error);
    process.exitCode = 1;
  }
}

const dsml = `<｜｜DSML｜｜ calls>
<｜｜DSML｜｜ invoke name="send_client_document">
<｜｜DSML｜｜ parameter name="documentType" string="true">RENTA</｜｜DSML｜｜ parameter>
<｜｜DSML｜｜ parameter name="year" string="true">2024</｜｜DSML｜｜ parameter>
</｜｜DSML｜｜ invoke>
</｜｜DSML｜｜ calls>`;

console.log('🧪 Test de endurecimiento del bot\n');

test('Detecta markup DSML', () => {
  assert.equal(hasToolMarkup(dsml), true);
  assert.equal(hasToolMarkup('Hola, ¿en qué le ayudo?'), false);
});

test('Recupera send_client_document desde DSML', () => {
  const calls = parseToolCallsFromMarkup(dsml);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'send_client_document');
  assert.equal(calls[0].args.documentType, 'RENTA');
  assert.equal(String(calls[0].args.year), '2024');
});

test('Limpia DSML antes de enviarlo al cliente', () => {
  assert.equal(sanitizeAssistantText(dsml), '');
  assert.equal(sanitizeAssistantText(`Hola\n${dsml}`), 'Hola');
  assert.equal(sanitizeAssistantText('Respuesta normal'), 'Respuesta normal');
});

test('Normaliza documentType/year a categoría y número', () => {
  const normalized = normalizeDocumentArgs({ documentType: 'RENTA', year: '2024' });
  assert.equal(normalized.category, DocCategory.DECLARACION_RENTA);
  assert.equal(normalized.year, 2024);
});

test('Normaliza alias de categorías de la Bóveda', () => {
  assert.equal(normalizeDocCategory('RENTA'), DocCategory.DECLARACION_RENTA);
  assert.equal(normalizeDocCategory('RUC_SRI'), DocCategory.RUC_CERTIFICADO);
  assert.equal(normalizeDocCategory('FIRMA'), DocCategory.FIRMA_ELECTRONICA_P12);
  assert.equal(normalizeDocCategory('declaración de iva'), DocCategory.DECLARACION_IVA);
});

test('Detecta devolución de IVA / tercera edad / discapacidad', () => {
  assert.equal(isDevolucionIvaContext('quisiera devolucion de iva'), true);
  assert.equal(isDevolucionIvaContext('Es para tercera edad'), true);
  assert.equal(isDevolucionIvaContext('Persona con discapacidad'), true);
  assert.equal(isDevolucionIvaContext('Necesito mi declaración de IVA'), false);
});

test('Fuerza devolución de IVA a GERENCIAL_MAYRA', () => {
  assert.equal(
    resolveTransferQueue('OPERATIVA_CHICAS', 'quisiera devolucion de iva'),
    'GERENCIAL_MAYRA'
  );
  assert.equal(
    resolveTransferQueue('OPERATIVA_CHICAS', 'Es para tercera edad'),
    'GERENCIAL_MAYRA'
  );
  assert.equal(
    resolveTransferQueue('OPERATIVA_CHICAS', 'Necesito mi declaración de IVA'),
    'OPERATIVA_CHICAS'
  );
  assert.equal(
    resolveTransferQueue('OPERATIVA_CHICAS', 'cualquier cosa', 'GERENCIAL_MAYRA'),
    'GERENCIAL_MAYRA'
  );
});

test('Detecta cuando el bot afirma haber transferido', () => {
  assert.equal(claimsTransfer('Ya transferí su caso a nuestro equipo operativo'), true);
  assert.equal(claimsTransfer('Le contactarán en breve'), true);
  assert.equal(claimsTransfer('¿La devolución es por tercera edad o discapacidad?'), false);
});

test('Corrige “equipo operativo” por Mayra en devolución de IVA', () => {
  const fixed = replaceOperationalWording('Ya transferí su caso a nuestro equipo operativo');
  assert.match(fixed, /Ing\. Mayra Castillo/);
  assert.doesNotMatch(fixed, /equipo operativo/i);
});

test('Quita la pregunta contradictoria cuando ya se envió el documento', () => {
  const text =
    'La declaración de Renta de 2026 no consta. ¿Desea que le envíe la declaración de Renta de un año anterior (por ejemplo, 2025 o 2024) mientras tanto? 📄 Aquí tiene su documento. ¡Listo! ¿Desea que también le envíe la de 2024?';
  const cleaned = cleanDocumentReply(text, true);

  assert.doesNotMatch(cleaned, /año anterior|mientras tanto/i);
  assert.match(cleaned, /también le envíe la de 2024/i);
  assert.equal(cleanDocumentReply(text, false), text);
});

test('Construye el asunto del prospecto con nombre y motivo', () => {
  const subject = buildProspectSubject('Ana Pérez', 'Devolución de IVA tercera edad');
  assert.match(subject, /^Prospecto: Ana Pérez/);
  assert.match(subject, /Devolución de IVA tercera edad/);

  const fallback = buildProspectSubject('  ', '');
  assert.match(fallback, /Prospecto: Prospecto WhatsApp/);
  assert.match(fallback, /Consulta por WhatsApp/);
});

test('Respuesta natural para un prospecto (sin mensajes internos)', () => {
  const msg = buildProspectFallback('Juan Pérez', 'Devolución de IVA para su abuelita');
  assert.match(msg, /Gracias, Juan/);
  assert.match(msg, /Ing\. Mayra Castillo/);
  assert.match(msg, /Devolución de IVA/);
  assert.doesNotMatch(msg, /ticket/i);
});

test('Push OPERATIVA solo para asistentes', () => {
  const where = buildPushSubscriptionWhere('OPERATIVA_CHICAS');
  assert.equal(where.user.role, 'ASISTENTE');
  assert.deepEqual(where.OR, [{ queueType: 'OPERATIVA_CHICAS' }, { queueType: null }]);
});

test('Push GERENCIAL/COBRANZA solo para Mayra', () => {
  const gerencial = buildPushSubscriptionWhere('GERENCIAL_MAYRA');
  assert.equal(gerencial.user.role, 'ADMIN_MAYRA');
  assert.deepEqual(gerencial.OR, [{ queueType: 'GERENCIAL_MAYRA' }, { queueType: null }]);

  const cobranza = buildPushSubscriptionWhere('COBRANZA');
  assert.equal(cobranza.user.role, 'ADMIN_MAYRA');
  assert.deepEqual(cobranza.OR, [{ queueType: 'COBRANZA' }, { queueType: null }]);
});

console.log(`\n${passed} pruebas pasaron.`);
if (process.exitCode) {
  console.error('❌ Algunas pruebas fallaron.');
} else {
  console.log('✅ Todas las pruebas del bot pasaron.');
}
