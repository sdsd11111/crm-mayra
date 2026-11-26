import { prisma } from '../lib/prisma';

async function removeSacados() {
  // 1. Find all taxpayers with regimen INACTIVO_CERRADO
  const inactivos = await prisma.taxpayer.findMany({
    where: { regimen: 'INACTIVO_CERRADO' },
    select: { id: true, clientOwnerId: true, razonSocial: true },
  });

  console.log(`Encontrados ${inactivos.length} contribuyentes INACTIVO_CERRADO (SACADOS).`);

  if (inactivos.length === 0) {
    console.log('No hay registros para eliminar.');
    process.exit(0);
  }

  const ownerIds = [...new Set(inactivos.map((t) => t.clientOwnerId))];

  // 2. Delete those taxpayers
  const deletedTaxpayers = await prisma.taxpayer.deleteMany({
    where: { regimen: 'INACTIVO_CERRADO' },
  });

  // 3. Delete ClientOwners that now have 0 taxpayers
  const emptyOwners = await prisma.clientOwner.findMany({
    where: {
      id: { in: ownerIds },
      taxpayers: { none: {} },
    },
    select: { id: true },
  });

  let deletedOwnersCount = 0;
  if (emptyOwners.length > 0) {
    const res = await prisma.clientOwner.deleteMany({
      where: { id: { in: emptyOwners.map((o) => o.id) } },
    });
    deletedOwnersCount = res.count;
  }

  const remainingTaxpayers = await prisma.taxpayer.count();
  const remainingOwners = await prisma.clientOwner.count();

  console.log(`✅ Eliminados: ${deletedTaxpayers.count} taxpayers y ${deletedOwnersCount} clientOwners sin empresas.`);
  console.log(`📊 Total restante en BD: ${remainingOwners} ClientOwners, ${remainingTaxpayers} Taxpayers.`);
  process.exit(0);
}

removeSacados().catch((err) => {
  console.error('❌ Error:', err);
  process.exit(1);
});
