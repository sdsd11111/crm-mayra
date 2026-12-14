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
import { buildPinDeliveryMessage, evaluateLinkPolicy, generateSecurePin, isWeakPin } from '../utils/pinUtils';
import { containsSensitiveText, redactSensitiveText } from '../utils/redactUtils';
import {
  getEcuadorYearMonth,
  normalizePeriodHint,
  resolvePeriodHint,
} from '../utils/documentIntentUtils';
import { HumanBubbleSkill } from '../services/bot/skills/humanBubbleSkill';
import { formatWhatsAppReply } from '../utils/whatsappFormatUtils';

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

test('Detecta PIN débiles (0000, repetidos y últimos 4 del teléfono)', () => {
  assert.equal(isWeakPin('0000', '0991234567'), true);
  assert.equal(isWeakPin('', '0991234567'), true);
  assert.equal(isWeakPin('12', '0991234567'), true);
  assert.equal(isWeakPin('1111', '0991234567'), true);
  assert.equal(isWeakPin('4567', '0991234567'), true);
  assert.equal(isWeakPin('4567', '593991234567'), true);
  assert.equal(isWeakPin('8042', '0991234567'), false);
  assert.equal(isWeakPin('4829', null), false);
});

test('Genera siempre un PIN fuerte de 4 dígitos', () => {
  for (let i = 0; i < 500; i++) {
    const pin = generateSecurePin();
    assert.match(pin, /^\d{4}$/);
    assert.equal(isWeakPin(pin, '0991234567'), false, `PIN débil generado: ${pin}`);
  }
});

test('El mensaje del PIN lo entrega y explica para qué sirve', () => {
  const msg = buildPinDeliveryMessage('PEREZ LOPEZ JUAN CARLOS', '4829');
  assert.match(msg, /4829/);
  assert.match(msg, /Guárdelo/i);
  assert.match(msg, /firma electrónica/i);
  assert.match(msg, /claves del SRI/i);
  assert.equal(buildPinDeliveryMessage('Juan', ''), '');
});

test('Enmascara credenciales antes de guardarlas en el CRM', () => {
  const reply =
    '✅ *Identidad verificada correctamente.*\n\nEstos son sus accesos:\n\n' +
    '*Mojifru S.A.* (RUC 1104567890001)\n\n' +
    '🌐 *SRI*\n👤 Usuario/RUC: 1104567890001\n🔑 Contraseña: Abc123!x\n\n' +
    '✍️ *Firma Electrónica*\n🔑 Contraseña: p12clave#9';

  const clean = redactSensitiveText(reply);
  assert.doesNotMatch(clean, /Abc123!x/);
  assert.doesNotMatch(clean, /p12clave#9/);
  assert.match(clean, /Usuario\/RUC: \*\*\*\*/);
  assert.match(clean, /Contraseña: \*\*\*\*/);
  assert.equal(containsSensitiveText(reply), true);
  assert.equal(containsSensitiveText(clean), false);
  assert.equal(redactSensitiveText(clean), clean, 'Debe ser idempotente');
});

test('Enmascara el PIN y no toca texto normal', () => {
  const pinMsg = buildPinDeliveryMessage('PEREZ LOPEZ JUAN CARLOS', '4829');
  const cleanPinMsg = redactSensitiveText(pinMsg);

  assert.doesNotMatch(cleanPinMsg, /4829/);
  assert.match(cleanPinMsg, /PIN de seguridad: \*\*\*\*/);
  assert.match(cleanPinMsg, /Guárdelo/i);

  const normal = 'Necesito mi declaración de IVA de octubre por favor.';
  assert.equal(redactSensitiveText(normal), normal);
});

test('Política de vínculo: ficha con otro número real requiere validación de Mayra', () => {
  const chatPhone = '593967491847';

  // Ficha con OTRO número real y PIN nunca entregado → Mayra valida.
  assert.equal(
    evaluateLinkPolicy({
      fichaPhone: '0963410409',
      securityPin: '7391',
      pinDeliveredAt: null,
      chatPhone,
    }),
    'mayra_approval'
  );
  // Ficha con otro número real y PIN débil → Mayra valida.
  assert.equal(
    evaluateLinkPolicy({
      fichaPhone: '0963410409',
      securityPin: '0000',
      pinDeliveredAt: null,
      chatPhone,
    }),
    'mayra_approval'
  );
  // Ficha con otro número real, PIN fuerte YA entregado → se pide PIN.
  assert.equal(
    evaluateLinkPolicy({
      fichaPhone: '0963410409',
      securityPin: '7391',
      pinDeliveredAt: new Date(),
      chatPhone,
    }),
    'pin_required'
  );
  // Ficha con teléfono PENDING_ (sin número real) → se vincula y se entrega PIN.
  assert.equal(
    evaluateLinkPolicy({
      fichaPhone: 'PENDING_1104135700001',
      securityPin: '0000',
      pinDeliveredAt: null,
      chatPhone,
    }),
    'allow'
  );
  // Ficha PENDING_ con PIN fuerte nunca entregado → se entrega sin cambiarlo.
  assert.equal(
    evaluateLinkPolicy({
      fichaPhone: 'PENDING_1104135700001',
      securityPin: '7391',
      pinDeliveredAt: null,
      chatPhone,
    }),
    'allow'
  );
});

test('Resuelve períodos relativos del habla (la última, la anterior, mes pasado)', () => {
  assert.equal(normalizePeriodHint('la última'), 'ultima');
  assert.equal(normalizePeriodHint('la más reciente'), 'ultima');
  assert.equal(normalizePeriodHint('la anterior'), 'anterior');
  assert.equal(normalizePeriodHint('la del mes pasado'), 'mes_pasado');
  assert.equal(normalizePeriodHint('la de este mes'), 'mes_actual');
  assert.equal(normalizePeriodHint('la del año pasado'), 'anio_pasado');
  assert.equal(normalizePeriodHint('noviembre'), null);

  // Enero: el mes pasado es diciembre del año anterior.
  assert.deepEqual(resolvePeriodHint('mes_pasado', { year: 2027, month: 1 }), {
    year: 2026,
    month: 12,
  });
  assert.deepEqual(resolvePeriodHint('mes_pasado', { year: 2026, month: 12 }), {
    year: 2026,
    month: 11,
  });
  assert.deepEqual(resolvePeriodHint('anio_pasado', { year: 2026, month: 12 }), { year: 2025 });
  assert.deepEqual(resolvePeriodHint('anterior', { year: 2026, month: 12 }), {
    pick: 'previous',
  });
  assert.deepEqual(resolvePeriodHint('ultima', { year: 2026, month: 12 }), { pick: 'latest' });

  // Zona horaria Ecuador: 2026-01-01 02:00 UTC todavía es 31/dic/2025 en Ecuador.
  assert.deepEqual(getEcuadorYearMonth(new Date('2026-01-01T02:00:00Z')), {
    year: 2025,
    month: 12,
  });
});

test('Divide respuestas en burbujas humanas (párrafos, listas y oraciones)', () => {
  const twoParas = HumanBubbleSkill.splitBubbles(
    'Listo, Cesar. 😊\n\nAquí tiene su declaración de IVA de febrero.'
  );
  assert.equal(twoParas.length, 2);
  assert.match(twoParas[1], /Aquí tiene su declaración/);

  const withList = HumanBubbleSkill.splitBubbles(
    'Tengo estas opciones:\n• Febrero 2026\n• Diciembre 2026\n¿Cuál le envío?'
  );
  assert.equal(withList.length, 2);
  assert.match(withList[0], /Tengo estas opciones/);
  assert.match(withList[1], /• Febrero 2026/);

  const twoSentences = HumanBubbleSkill.splitBubbles(
    'Claro que sí, Cesar, con mucho gusto le ayudo con su trámite. ¿Me confirma de qué mes necesita la declaración de IVA?'
  );
  assert.equal(twoSentences.length, 2);
  assert.match(twoSentences[1], /^¿Me confirma/);

  const short = HumanBubbleSkill.splitBubbles('Hola, Cesar. ¿En qué le ayudo?');
  assert.equal(short.length, 1);

  const manyParas = HumanBubbleSkill.splitBubbles('Uno.\n\nDos.\n\nTres.\n\nCuatro.');
  assert.equal(manyParas.length, 3);
});

test('Garantiza una viñeta por línea en los mensajes de WhatsApp', () => {
  const crammed =
    'Con gusto 😊 Estos son nuestros servicios: • Declaraciones: IVA, Renta y retenciones • Facturación electrónica • Firmas electrónicas';
  const formatted = formatWhatsAppReply(crammed);
  const lines = formatted.split('\n').filter(Boolean);

  assert.equal(lines[0], 'Con gusto 😊 Estos son nuestros servicios:');
  assert.equal(lines.length, 4);
  for (const line of lines.slice(1)) {
    assert.match(line, /^• /);
  }

  const alreadyOk = 'Tengo estas opciones:\n• Febrero 2026\n• Diciembre 2026';
  assert.equal(formatWhatsAppReply(alreadyOk), alreadyOk);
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
