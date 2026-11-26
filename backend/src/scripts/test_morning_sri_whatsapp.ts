import { SriTaskCronService } from '../services/SriTaskCronService';
import { prisma } from '../lib/prisma';
import dotenv from 'dotenv';
dotenv.config();

async function testMorningDispatch() {
  console.log('⚡ [Test] Simulando ejecucion matutina de tareas SRI y aviso por WhatsApp...');

  // Asegurar que Mayra o una asistente tenga un teléfono de prueba configurado
  const mayra = await prisma.user.findFirst({ where: { role: 'ADMIN_MAYRA' } });
  console.log(`👤 Usuario Mayra encontrado: ${mayra?.fullName} (Tel: ${mayra?.phone || 'Sin tel'})`);

  // Ejecutar el generador con fecha de hoy
  const result = await SriTaskCronService.generateDailySriTasks(new Date());

  console.log('\n📊 Resultado de la generación:');
  console.log(`   - Contribuyentes evaluados: ${result.evaluated}`);
  console.log(`   - Tareas creadas hoy: ${result.createdTasks}`);
  console.log(`   - Tareas omitidas por idempotencia: ${result.skippedExisting}`);
  console.log(`   - Errores: ${result.errors}`);

  process.exit(0);
}

testMorningDispatch().catch((err) => {
  console.error(err);
  process.exit(1);
});
