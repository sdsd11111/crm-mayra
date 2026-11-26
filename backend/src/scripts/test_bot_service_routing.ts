import { WhatsAppBotEngine } from '../services/WhatsAppBotEngine';
import { prisma } from '../lib/prisma';

async function runRoutingTests() {
  console.log('🧪 Iniciando pruebas adversariales del enrutamiento del Bot...\n');

  // Buscar o tomar un cliente existente para la prueba
  const testClient = await prisma.clientOwner.findFirst({
    include: { taxpayers: true },
  });

  if (!testClient) {
    console.error('❌ No se encontró cliente en la base de datos para la prueba.');
    process.exit(1);
  }

  const phone = testClient.whatsappPhone;
  console.log(`👤 Cliente de prueba: ${testClient.fullName} (${phone})`);

  const cases = [
    {
      desc: 'Caso 1: Asesoría tributaria personalizada -> Debe ir a GERENCIAL_MAYRA',
      text: 'Buenas tardes Mayra, necesito una asesoría tributaria urgente sobre una herencia y retenciones',
      expectedFlow: 'CANALIZADO_GERENCIAL_MAYRA',
      expectedQueue: 'GERENCIAL_MAYRA',
    },
    {
      desc: 'Caso 2: Emisión de facturas urgentes -> Debe ir a OPERATIVA_CHICAS',
      text: 'Hola, por favor emitan una factura para Mojifru por 300 cajas',
      expectedFlow: 'FACTURACION_OPERATIVA_CHICAS',
      expectedQueue: 'OPERATIVA_CHICAS',
    },
    {
      desc: 'Caso 3: Declaraciones de IVA -> Debe ir a OPERATIVA_CHICAS',
      text: 'Estimadas chicas, ¿ya realizaron la declaración de IVA del mes anterior?',
      expectedFlow: 'DECLARACIONES_OPERATIVA_CHICAS',
      expectedQueue: 'OPERATIVA_CHICAS',
    },
    {
      desc: 'Caso 4: Devolución de IVA 3ra edad -> Debe ir a OPERATIVA_CHICAS',
      text: 'Por favor ayúdenme con el trámite de devolución de IVA de mi abuelito tercera edad',
      expectedFlow: 'DEVOLUCION_IVA_CHICAS',
      expectedQueue: 'OPERATIVA_CHICAS',
    },
    {
      desc: 'Caso 5: Desconocido pidiendo asesoría -> Debe ir a GERENCIAL_MAYRA',
      customPhone: '0999999991',
      text: 'Hola, soy nuevo y quiero una asesoría sobre costos para llevar la contabilidad',
      expectedFlow: 'CLIENTE_NUEVO_GERENCIAL',
      expectedQueue: 'GERENCIAL_MAYRA',
    },
  ];

  let passed = 0;

  for (const c of cases) {
    console.log(`👉 Probando: "${c.desc}"`);
    const targetPhone = c.customPhone || phone;
    const res = await WhatsAppBotEngine.handleIncomingMessage({
      fromPhone: targetPhone,
      messageText: c.text,
    });

    console.log(`   - Flow obtenido: ${res.flow} (esperado: ${c.expectedFlow})`);
    
    // Verificar ticket creado en BD
    const lastTicket = await prisma.chatTicket.findFirst({
      where: { whatsappPhone: targetPhone },
      orderBy: { createdAt: 'desc' },
    });

    const queueOk = lastTicket?.queueType === c.expectedQueue;
    console.log(`   - Cola asignada: ${lastTicket?.queueType} (esperado: ${c.expectedQueue}) -> ${queueOk ? '✅ OK' : '❌ FALLÓ'}`);

    if (res.flow === c.expectedFlow && queueOk) {
      passed++;
      console.log('   ✅ PASS\n');
    } else {
      console.log('   ❌ FAIL\n');
    }
  }

  console.log(`\n========================================`);
  console.log(`Total Casos: ${cases.length} | Aprobados: ${passed} | Fallidos: ${cases.length - passed}`);
  console.log(`========================================\n`);

  process.exit(passed === cases.length ? 0 : 1);
}

runRoutingTests().catch((e) => {
  console.error(e);
  process.exit(1);
});
