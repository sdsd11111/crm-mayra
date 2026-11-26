import { prisma } from '../lib/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';

async function runDevIvaAdversarialTests() {
  console.log('🧪 Iniciando pruebas adversariales de Devolución de IVA 3ra Edad...\n');
  const baseUrl = 'http://localhost:4000';

  // 1. Obtener usuario Mayra y una Asistente
  const [mayraUser, asistenteUser] = await Promise.all([
    prisma.user.findFirst({ where: { role: 'ADMIN_MAYRA' } }),
    prisma.user.findFirst({ where: { role: 'ASISTENTE' } }),
  ]);

  if (!mayraUser || !asistenteUser) {
    console.error('❌ Faltan usuarios de prueba en la base de datos.');
    process.exit(1);
  }

  const jwtSecret = process.env.JWT_SECRET || 'crm_mayra_castillo_2026_secreto_seguro_xK9mP2vL8nQ4wR7j';
  const tokenMayra = jwt.sign({ id: mayraUser.id, username: mayraUser.username, role: mayraUser.role }, jwtSecret, { expiresIn: '1h' });
  const tokenAsistente = jwt.sign({ id: asistenteUser.id, username: asistenteUser.username, role: asistenteUser.role }, jwtSecret, { expiresIn: '1h' });

  // 2. Obtener un contribuyente activo
  const taxpayer = await prisma.taxpayer.findFirst({
    include: { clientOwner: true },
  });

  if (!taxpayer) {
    console.error('❌ No se encontró contribuyente para pruebas.');
    process.exit(1);
  }

  console.log(`👤 Contribuyente de prueba: ${taxpayer.razonSocial} (ID: ${taxpayer.id}, Comisión: ${taxpayer.devIvaPercent || 10}%)`);

  const testYear = 2026;
  const testMonth = 11;

  // Limpiar registros previos de prueba para este período
  await prisma.$transaction([
    prisma.devIvaRecord.deleteMany({
      where: { taxpayerId: taxpayer.id, periodYear: testYear, periodMonth: testMonth },
    }),
    prisma.ledgerEntry.deleteMany({
      where: { taxpayerId: taxpayer.id, periodText: `${testYear}-11`, entryType: 'CARGO_COMISION_DEV' },
    }),
  ]);

  // CASO 1: Registro válido por ASISTENTE (Debe aplicar Modo Ciego: sin porcentajes ni total de comisión)
  console.log('\n👉 Caso 1: Asistente registra devolución de IVA de $150.00...');
  const res1 = await request(baseUrl)
    .post('/api/ledger/dev-iva')
    .set('Authorization', `Bearer ${tokenAsistente}`)
    .send({
      taxpayerId: taxpayer.id,
      periodYear: testYear,
      periodMonth: testMonth,
      requestedAmount: 150.00,
    });

  if (res1.status === 201 && res1.body.data.status === 'PROCESADO_Y_REGISTRADO' && res1.body.data.commissionTotal === undefined) {
    console.log('   ✅ PASS: Registro 201 creado y Modo Ciego verificado (comisión oculta al asistente).');
  } else {
    console.error('   ❌ FAIL:', res1.status, res1.body);
    process.exit(1);
  }

  // CASO 2: Intentar duplicar el mismo período (Debe rebotar con 409 Conflict)
  console.log('\n👉 Caso 2: Intento de duplicidad del mismo período (Año: 2026, Mes: 11)...');
  const res2 = await request(baseUrl)
    .post('/api/ledger/dev-iva')
    .set('Authorization', `Bearer ${tokenAsistente}`)
    .send({
      taxpayerId: taxpayer.id,
      periodYear: testYear,
      periodMonth: testMonth,
      requestedAmount: 200.00,
    });

  if (res2.status === 409) {
    console.log(`   ✅ PASS: Rechazado con 409 Conflict (${res2.body.message}). Idempotencia blindada.`);
  } else {
    console.error('   ❌ FAIL: No bloqueó duplicado:', res2.status, res2.body);
    process.exit(1);
  }

  // CASO 3: Consulta GET por ASISTENTE (Verificar que el array sanitice commissionPct y commissionTotal)
  console.log('\n👉 Caso 3: Asistente consulta historial GET /api/ledger/dev-iva/:id...');
  const res3 = await request(baseUrl)
    .get(`/api/ledger/dev-iva/${taxpayer.id}`)
    .set('Authorization', `Bearer ${tokenAsistente}`);

  const assistantRecord = res3.body.data.find((r: any) => r.periodYear === testYear && r.periodMonth === testMonth);
  if (assistantRecord && assistantRecord.commissionTotal === undefined && assistantRecord.commissionPct === undefined) {
    console.log('   ✅ PASS: Modo Ciego en listado verificado (solo ve requestedAmount).');
  } else {
    console.error('   ❌ FAIL: Asistente vio comisiones:', assistantRecord);
    process.exit(1);
  }

  // CASO 4: Consulta GET por ADMIN_MAYRA (Debe ver commissionPct y commissionTotal)
  console.log('\n👉 Caso 4: Mayra consulta historial GET /api/ledger/dev-iva/:id...');
  const res4 = await request(baseUrl)
    .get(`/api/ledger/dev-iva/${taxpayer.id}`)
    .set('Authorization', `Bearer ${tokenMayra}`);

  const adminRecord = res4.body.data.find((r: any) => r.periodYear === testYear && r.periodMonth === testMonth);
  if (adminRecord && adminRecord.commissionTotal > 0 && adminRecord.commissionPct > 0) {
    console.log(`   ✅ PASS: Mayra ve liquidación completa: Monto: $${adminRecord.requestedAmount}, Comisión (${adminRecord.commissionPct}%): $${adminRecord.commissionTotal}.`);
  } else {
    console.error('   ❌ FAIL: Mayra no vio comisiones:', adminRecord);
    process.exit(1);
  }

  // CASO 5: Verificación en Base de Datos del LedgerEntry generado
  console.log('\n👉 Caso 5: Verificando integridad de cuenta corriente (LedgerEntry CARGO_COMISION_DEV)...');
  const ledgerCargo = await prisma.ledgerEntry.findFirst({
    where: {
      taxpayerId: taxpayer.id,
      periodText: `${testYear}-11`,
      entryType: 'CARGO_COMISION_DEV',
    },
  });

  if (ledgerCargo && Number(ledgerCargo.amount) === adminRecord.commissionTotal) {
    console.log(`   ✅ PASS: Cargo contable verificado en Ledger: $${ledgerCargo.amount} aplicado a cliente.`);
  } else {
    console.error('   ❌ FAIL: No se encontró el cargo en Ledger:', ledgerCargo);
    process.exit(1);
  }

  // CASO 6: Anulación por Mayra (DELETE) y verificación de extorno en Ledger
  console.log('\n👉 Caso 6: Mayra anula el trámite (DELETE) y verifica extorno contable...');
  const res6 = await request(baseUrl)
    .delete(`/api/ledger/dev-iva/${adminRecord.id}`)
    .set('Authorization', `Bearer ${tokenMayra}`);

  const ledgerAfterDelete = await prisma.ledgerEntry.findFirst({
    where: {
      taxpayerId: taxpayer.id,
      periodText: `${testYear}-11`,
      entryType: 'CARGO_COMISION_DEV',
    },
  });

  if (res6.status === 200 && !ledgerAfterDelete) {
    console.log('   ✅ PASS: Registro eliminado y cargo en cuenta corriente extornado atómicamente.');
  } else {
    console.error('   ❌ FAIL: Error en borrado o cargo no extornado:', res6.status, ledgerAfterDelete);
    process.exit(1);
  }

  console.log('\n🎉 ¡TODAS LAS PRUEBAS ADVERSARIALES DE BACKEND PASARON EXITOSAMENTE (6/6)!');
  process.exit(0);
}

runDevIvaAdversarialTests().catch((e) => {
  console.error(e);
  process.exit(1);
});
