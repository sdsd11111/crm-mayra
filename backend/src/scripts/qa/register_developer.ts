/**
 * Registra un cliente de prueba en la BD LOCAL de QA.
 * Uso: npx tsx src/scripts/qa/register_developer.ts
 *
 * Cambia PHONE / PIN / RUC si necesitas otro perfil.
 * NO ejecutar contra la BD de producción sin revisar el entorno.
 */
import './env';

import { prisma } from '../../lib/prisma';
import { BankAccount, DocCategory, EntryType, TaxRegime, UserRole } from '@prisma/client';

const PHONE = process.env.QA_DEV_PHONE || '593967491847';
const PIN = process.env.QA_DEV_PIN || '4829';
const RUC = process.env.QA_DEV_RUC || '1199674918471';
const FULL_NAME = process.env.QA_DEV_NAME || 'Abel — Programador (QA)';
const COMPANY = process.env.QA_DEV_COMPANY || 'Abel QA S.A.S.';
const BALANCE = Number(process.env.QA_DEV_BALANCE || '145.50');

async function main() {
  const db = (process.env.DATABASE_URL || '').split('@').pop();
  console.log(`🗄️  Base: ${db}`);
  if (!/(localhost|127\.0\.0\.1)/.test(process.env.DATABASE_URL || '')) {
    throw new Error('Este script solo debe ejecutarse contra la BD local de QA.');
  }

  // Usuario admin para auditoría de documentos/cargos
  let admin = await prisma.user.findFirst({ where: { role: UserRole.ADMIN_MAYRA } });
  if (!admin) {
    admin = await prisma.user.create({
      data: {
        username: 'qa_dev_admin',
        passwordHash: 'dummy',
        fullName: 'Admin QA Dev',
        role: UserRole.ADMIN_MAYRA,
      },
    });
  }

  const client = await prisma.clientOwner.upsert({
    where: { whatsappPhone: PHONE },
    update: { fullName: FULL_NAME, securityPin: PIN },
    create: { fullName: FULL_NAME, whatsappPhone: PHONE, securityPin: PIN },
  });

  let taxpayer = await prisma.taxpayer.findUnique({ where: { ruc: RUC } });
  if (!taxpayer) {
    taxpayer = await prisma.taxpayer.create({
      data: {
        clientOwnerId: client.id,
        razonSocial: COMPANY,
        ruc: RUC,
        regimen: TaxRegime.MENSUAL,
        novenoDigito: 1,
        claveSri: 'AbelSriQA2026',
        claveFirma: 'AbelFirmaQA2026',
      },
    });
  } else {
    taxpayer = await prisma.taxpayer.update({
      where: { id: taxpayer.id },
      data: {
        clientOwnerId: client.id,
        razonSocial: COMPANY,
        regimen: TaxRegime.MENSUAL,
        claveSri: 'AbelSriQA2026',
        claveFirma: 'AbelFirmaQA2026',
      },
    });
  }

  // Idempotencia: limpiar cargos y documentos previos de este cliente de prueba
  await prisma.ledgerEntry.deleteMany({ where: { clientOwnerId: client.id } });
  await prisma.document.deleteMany({ where: { taxpayerId: taxpayer.id } });

  await prisma.ledgerEntry.create({
    data: {
      clientOwnerId: client.id,
      taxpayerId: taxpayer.id,
      entryType: EntryType.CARGO_MANUAL,
      concept: 'Honorarios QA Programador',
      amount: BALANCE,
      bankAccount: BankAccount.NO_APLICA,
      createdById: admin.id,
    },
  });

  await prisma.document.create({
    data: {
      taxpayerId: taxpayer.id,
      category: DocCategory.DECLARACION_IVA,
      title: 'Declaracion IVA Mayo 2026 — QA Programador',
      periodYear: 2026,
      periodMonth: 5,
      bunnyPath: 'qa/abel/iva_mayo_2026.pdf',
      bunnyUrl: 'https://qa.local/abel/iva_mayo_2026.pdf',
      fileType: 'pdf',
      uploadedById: admin.id,
    },
  });

  await prisma.botSession.deleteMany({ where: { whatsappPhone: PHONE } });

  console.log('\n✅ Cliente de prueba listo (SOLO en la BD local)');
  console.log(`   Nombre:      ${client.fullName}`);
  console.log(`   WhatsApp:    ${client.whatsappPhone}`);
  console.log(`   PIN:         ${PIN}`);
  console.log(`   Empresa:     ${taxpayer.razonSocial}`);
  console.log(`   RUC:         ${taxpayer.ruc}`);
  console.log(`   Saldo:       $${BALANCE.toFixed(2)}`);
  console.log(`   Documento:   Declaración IVA Mayo 2026`);
  console.log(`   Clave SRI:   AbelSriQA2026`);
  console.log(`   Clave firma: AbelFirmaQA2026`);
  console.log('\n⚠️  Este registro NO existe en la base de producción.');
  console.log('   Para probar el WhatsApp real hay que registrar el mismo perfil en la BD remota.\n');
}

main()
  .catch((error) => {
    console.error('❌ Error:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
