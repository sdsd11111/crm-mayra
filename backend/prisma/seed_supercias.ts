// backend/prisma/seed_supercias.ts
// Ejecutar con: npm run seed:supercias
import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const file = path.resolve(process.cwd(), 'prisma/data/supercias-plan-cuentas.json');
  const accounts = JSON.parse(fs.readFileSync(file, 'utf8')) as any[];

  let saved = 0;
  for (const account of accounts) {
    await prisma.chartAccount.upsert({
      where: { code: account.code },
      update: account,
      create: account,
    });
    saved += 1;
  }

  console.log(`✅ Plan de Cuentas de Supercias cargado: ${saved} cuentas.`);
}

main()
  .catch((err) => {
    console.error('❌ Error cargando el Plan de Cuentas:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
