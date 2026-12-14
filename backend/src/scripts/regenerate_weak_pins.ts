// backend/src/scripts/regenerate_weak_pins.ts
//
// Regenera los PIN de seguridad débiles del Directorio de Clientes.
//
// Un PIN es débil cuando es "0000", está vacío, tiene los 4 dígitos iguales o
// coincide con los últimos 4 dígitos del teléfono del cliente. Esos PIN son
// adivinables y permitirían pedir las claves del SRI o la firma electrónica.
//
// USO:
//   npx tsx src/scripts/regenerate_weak_pins.ts            (simulación, no escribe)
//   npx tsx src/scripts/regenerate_weak_pins.ts --apply    (escribe los cambios)
//
// Después de aplicar, el bot entregará el PIN nuevo al cliente en su próximo
// mensaje de WhatsApp (pinDeliveredAt queda en null a propósito).

import { prisma } from '../lib/prisma';
import { generateSecurePin, isWeakPin } from '../utils/pinUtils';

const APPLY = process.argv.includes('--apply');

async function main() {
  console.log('🔐 Revisión de PIN de seguridad de clientes');
  console.log(APPLY ? '⚠️  MODO APLICAR: se escribirán cambios en la base.\n' : '🧪 Simulación (usa --apply para escribir)\n');

  const clients = await prisma.clientOwner.findMany({
    orderBy: { id: 'asc' },
    select: {
      id: true,
      fullName: true,
      whatsappPhone: true,
      securityPin: true,
      pinDeliveredAt: true,
    },
  });

  let weakCount = 0;
  let updated = 0;
  let strongPending = 0;

  for (const client of clients) {
    const weak = isWeakPin(client.securityPin, client.whatsappPhone);

    if (!weak) {
      if (!client.pinDeliveredAt) strongPending++;
      continue;
    }

    weakCount++;
    const newPin = generateSecurePin();
    console.log(
      `#${client.id} ${client.fullName} (${client.whatsappPhone}): ` +
        `"${client.securityPin || '(vacío)'}" → ${newPin}`
    );

    if (APPLY) {
      await prisma.clientOwner.update({
        where: { id: client.id },
        data: { securityPin: newPin, pinDeliveredAt: null },
      });
      updated++;
    }
  }

  console.log('\n────────────────────────────────────────');
  console.log(`Clientes revisados:        ${clients.length}`);
  console.log(`PIN débiles encontrados:   ${weakCount}`);
  console.log(`PIN regenerados:           ${APPLY ? updated : 0}${APPLY ? '' : ' (simulación)'}`);
  console.log(`PIN fuertes sin entregar:  ${strongPending} (el bot los enviará en el próximo mensaje)`);
  console.log('────────────────────────────────────────');

  if (!APPLY && weakCount > 0) {
    console.log('\nVuelve a ejecutar con --apply para guardar los PIN nuevos.');
  }

  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error('Error en la regeneración de PIN:', error);
  await prisma.$disconnect();
  process.exit(1);
});
