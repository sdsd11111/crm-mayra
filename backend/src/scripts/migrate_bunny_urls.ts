/**
 * Actualiza en la base de datos las URLs que apuntan a la zona vieja (mvps)
 * para que apunten a la zona nueva (mayracrm), conservando la misma ruta.
 *
 * Uso:
 *   npx tsx src/scripts/migrate_bunny_urls.ts           (simulación)
 *   npx tsx src/scripts/migrate_bunny_urls.ts --apply   (actualiza)
 */
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { prisma } from '../lib/prisma';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const APPLY = process.argv.includes('--apply');

function toNewUrl(value: string | null): string | null {
  if (!value) return value;
  return value
    .replace(/https?:\/\/mvps\.b-cdn\.net/gi, 'https://mayracrm.b-cdn.net')
    .replace(/https?:\/\/storage\.bunnycdn\.com\/mvps/gi, 'https://storage.bunnycdn.com/mayracrm');
}

async function main() {
  console.log('══════════════════════════════════════════════════════════');
  console.log(`Modo: ${APPLY ? 'ACTUALIZACIÓN REAL' : 'SIMULACIÓN (sin cambios)'}`);
  console.log('══════════════════════════════════════════════════════════\n');

  const targets: Array<{
    label: string;
    find: () => Promise<Array<{ id: number; value: string | null }>>;
    update: (id: number, value: string) => Promise<unknown>;
  }> = [
    {
      label: 'Document.bunnyUrl',
      find: () => prisma.document.findMany({ where: { bunnyUrl: { contains: 'mvps' } }, select: { id: true, bunnyUrl: true } }).then((r) => r.map((x) => ({ id: x.id, value: x.bunnyUrl }))),
      update: (id, value) => prisma.document.update({ where: { id }, data: { bunnyUrl: value } }),
    },
    {
      label: 'ChatMessage.mediaUrl',
      find: () => prisma.chatMessage.findMany({ where: { mediaUrl: { contains: 'mvps' } }, select: { id: true, mediaUrl: true } }).then((r) => r.map((x) => ({ id: x.id, value: x.mediaUrl }))),
      update: (id, value) => prisma.chatMessage.update({ where: { id }, data: { mediaUrl: value } }),
    },
    {
      label: 'OutboundQueueJob.mediaUrl',
      find: () => prisma.outboundQueueJob.findMany({ where: { mediaUrl: { contains: 'mvps' } }, select: { id: true, mediaUrl: true } }).then((r) => r.map((x) => ({ id: x.id, value: x.mediaUrl }))),
      update: (id, value) => prisma.outboundQueueJob.update({ where: { id }, data: { mediaUrl: value } }),
    },
    {
      label: 'Taxpayer.firmaFileUrl',
      find: () => prisma.taxpayer.findMany({ where: { firmaFileUrl: { contains: 'mvps' } }, select: { id: true, firmaFileUrl: true } }).then((r) => r.map((x) => ({ id: x.id, value: x.firmaFileUrl }))),
      update: (id, value) => prisma.taxpayer.update({ where: { id }, data: { firmaFileUrl: value } }),
    },
    {
      label: 'LedgerEntry.receiptUrl',
      find: () => prisma.ledgerEntry.findMany({ where: { receiptUrl: { contains: 'mvps' } }, select: { id: true, receiptUrl: true } }).then((r) => r.map((x) => ({ id: x.id, value: x.receiptUrl }))),
      update: (id, value) => prisma.ledgerEntry.update({ where: { id }, data: { receiptUrl: value } }),
    },
    {
      label: 'Task.fileUrl',
      find: () => prisma.task.findMany({ where: { fileUrl: { contains: 'mvps' } }, select: { id: true, fileUrl: true } }).then((r) => r.map((x) => ({ id: x.id, value: x.fileUrl }))),
      update: (id, value) => prisma.task.update({ where: { id }, data: { fileUrl: value } }),
    },
    {
      label: 'User.avatarUrl',
      find: () => prisma.user.findMany({ where: { avatarUrl: { contains: 'mvps' } }, select: { id: true, avatarUrl: true } }).then((r) => r.map((x) => ({ id: x.id, value: x.avatarUrl }))),
      update: (id, value) => prisma.user.update({ where: { id }, data: { avatarUrl: value } }),
    },
  ];

  let total = 0;
  let changed = 0;
  const backup: Array<{ model: string; field: string; id: number; oldValue: string | null; newValue: string | null }> = [];

  for (const target of targets) {
    const rows = await target.find();
    const affected = rows.filter((r) => toNewUrl(r.value) !== r.value);
    total += affected.length;
    console.log(`${target.label}: ${affected.length}`);
    for (const row of affected.slice(0, 5)) {
      console.log(`  · #${row.id}: ${toNewUrl(row.value)}`);
    }
    if (affected.length > 5) console.log(`  … y ${affected.length - 5} más`);

    const [model, field] = target.label.split('.');
    for (const row of affected) {
      backup.push({ model, field, id: row.id, oldValue: row.value, newValue: toNewUrl(row.value) });
    }

    if (APPLY) {
      for (const row of affected) {
        await target.update(row.id, toNewUrl(row.value)!);
        changed++;
      }
    }
  }

  if (APPLY && backup.length) {
    const backupDir = path.resolve(__dirname, '../../../backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.join(backupDir, `bunny_urls_backup_${stamp}.json`);
    fs.writeFileSync(file, JSON.stringify(backup, null, 2), 'utf8');
    console.log(`\n💾 Respaldo de las URLs originales: ${file}`);
  }

  console.log('\n──────────────────────────────────────────────────────────');
  console.log(`Total a actualizar: ${total}`);
  console.log(APPLY ? `Actualizadas: ${changed}` : 'Simulación. Agrega --apply para actualizar.');
  console.log('──────────────────────────────────────────────────────────');
}

main()
  .catch((err) => { console.error('Error fatal:', err); process.exitCode = 1; })
  .finally(async () => { await prisma.$disconnect(); });
