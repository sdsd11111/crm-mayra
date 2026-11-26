import { prisma } from '../lib/prisma';
import { SriTaskCronService } from '../services/SriTaskCronService';

async function main() {
  console.log('=== VERIFICACIÓN DE BASE DE DATOS LOCAL TRAS MIGRACIÓN ===');

  const [owners, taxpayers] = await Promise.all([
    prisma.clientOwner.count(),
    prisma.taxpayer.count(),
  ]);
  console.log('📊 TOTALES:', { clientOwners: owners, taxpayers: taxpayers });

  // 1. Verificar registro consolidado PADFIT SAS
  const padfit = await prisma.taxpayer.findFirst({
    where: { razonSocial: { contains: 'PADFIT' } },
    include: { clientOwner: true },
  });
  console.log('\n🔍 CASO CONSOLIDADO (PADFIT SAS):', {
    id: padfit?.id,
    razonSocial: padfit?.razonSocial,
    ruc: padfit?.ruc,
    regimen: padfit?.regimen,
    novenoDigito: padfit?.novenoDigito,
    fechaDecla: padfit?.fechaDecla,
    autoBillAmount: padfit?.autoBillAmount,
    autoBillFreq: padfit?.autoBillFreq,
    servicesBreakdown: padfit?.servicesBreakdown,
    checkDecla: padfit?.checkDecla,
    checkSupercias: padfit?.checkSupercias,
    claveSri: padfit?.claveSri ? '*** (Presente)' : null,
    claveSalar: padfit?.claveSalar,
    claveIess: padfit?.claveIess,
    clientOwner: {
      id: padfit?.clientOwner.id,
      fullName: padfit?.clientOwner.fullName,
      whatsappPhone: padfit?.clientOwner.whatsappPhone,
    },
  });

  // 2. Probar ejecución del Cron SRI
  console.log('\n⚡ PROBANDO EJECUCIÓN DE SriTaskCronService CON FECHA DE HOY...');
  const cronResult = await SriTaskCronService.generateDailySriTasks(new Date());
  console.log('🎯 RESULTADO DEL CRON SRI:', {
    evaluatedTaxpayers: cronResult.evaluated,
    createdTasks: cronResult.createdTasks,
    skippedExisting: cronResult.skippedExisting,
    sampleDetails: cronResult.details.slice(0, 5),
  });

  // 2.1 Probar IDEMPOTENCIA (2da corrida el mismo día no debe crear tareas duplicadas)
  console.log('\n⚡ PROBANDO IDEMPOTENCIA (2DA EJECUCIÓN)...');
  const cronResult2 = await SriTaskCronService.generateDailySriTasks(new Date());
  console.log('🛡️ RESULTADO DE IDEMPOTENCIA:', {
    evaluatedTaxpayers: cronResult2.evaluated,
    createdTasks: cronResult2.createdTasks,
    skippedExisting: cronResult2.skippedExisting,
  });

  // 3. Verificar total de tareas en la tabla Task
  const totalTasks = await prisma.task.count();
  console.log(`📌 Total de tareas registradas en Task: ${totalTasks}`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error('Error:', e);
    process.exit(1);
  });
