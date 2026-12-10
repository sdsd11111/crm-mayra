/**
 * Migra archivos de la zona Bunny antigua (mvps) a la zona nueva (mayracrm)
 * conservando EXACTAMENTE la misma estructura de rutas.
 *
 * Uso:
 *   npx tsx src/scripts/migrate_bunny_zone.ts                 (simulación de clientes/)
 *   npx tsx src/scripts/migrate_bunny_zone.ts --apply         (copia clientes/)
 *   npx tsx src/scripts/migrate_bunny_zone.ts --prefix=clientes --apply
 *   npx tsx src/scripts/migrate_bunny_zone.ts --all --apply   (copia todo)
 *
 * Seguridad:
 *   - NUNCA borra archivos del origen.
 *   - Si el archivo ya existe en destino con el mismo tamaño, lo omite.
 *   - Se puede volver a ejecutar sin duplicar.
 */
import dotenv from 'dotenv';
import path from 'path';
import { Readable } from 'stream';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const SOURCE_ZONE = process.env.BUNNY_LEGACY_STORAGE_ZONE || '';
const SOURCE_KEY = process.env.BUNNY_LEGACY_STORAGE_API_KEY || '';
const DEST_ZONE = process.env.BUNNY_STORAGE_ZONE || '';
const DEST_KEY = process.env.BUNNY_STORAGE_API_KEY || '';
const SOURCE_HOST = (process.env.BUNNY_LEGACY_STORAGE_HOST || 'storage.bunnycdn.com').replace(/^https?:\/\//, '');
const DEST_HOST = (process.env.BUNNY_STORAGE_HOST || 'storage.bunnycdn.com').replace(/^https?:\/\//, '');

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const ALL = args.includes('--all');
const PREFIX = (args.find((a) => a.startsWith('--prefix='))?.split('=')[1] || 'clientes').replace(/^\/+|\/+$/g, '');
const CONCURRENCY = Math.max(1, Math.min(8, parseInt(args.find((a) => a.startsWith('--concurrency='))?.split('=')[1] || '3', 10)));

const MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  pdf: 'application/pdf', txt: 'text/plain; charset=utf-8', csv: 'text/csv', json: 'application/json',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  zip: 'application/zip', rar: 'application/vnd.rar', mp4: 'video/mp4', m4a: 'audio/mp4',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', p12: 'application/x-pkcs12',
};

interface RemoteFile { path: string; size: number; }

function sourceUrl(p: string) { return `https://${SOURCE_HOST}/${SOURCE_ZONE}/${p}`; }
function destUrl(p: string) { return `https://${DEST_HOST}/${DEST_ZONE}/${p}`; }

async function listDir(zone: string, key: string, host: string, p: string): Promise<any[]> {
  const url = `https://${host}/${zone}/${p ? `${p}/` : ''}`;
  const res = await fetch(url, { headers: { AccessKey: key } });
  if (!res.ok) throw new Error(`Listar ${p || '/'} -> HTTP ${res.status}`);
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

async function walk(zone: string, key: string, host: string, p: string, acc: RemoteFile[]) {
  const entries = await listDir(zone, key, host, p);
  for (const e of entries) {
    const child = p ? `${p}/${e.ObjectName}` : e.ObjectName;
    if (e.IsDirectory) await walk(zone, key, host, child, acc);
    else acc.push({ path: child, size: Number(e.Length) || 0 });
  }
}

function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }

async function copyOne(file: RemoteFile): Promise<'copied' | 'skipped'> {
  const contentType = MIME[(file.path.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(sourceUrl(file.path), { headers: { AccessKey: SOURCE_KEY } });
      if (!res.ok) throw new Error(`origen HTTP ${res.status}`);
      if (!res.body) throw new Error('origen sin body');

      const put = await fetch(destUrl(file.path), {
        method: 'PUT',
        headers: { AccessKey: DEST_KEY, 'Content-Type': contentType },
        body: Readable.fromWeb(res.body as any),
        duplex: 'half',
      } as any);

      if (!put.ok) {
        const txt = await put.text().catch(() => '');
        throw new Error(`destino HTTP ${put.status} ${txt.slice(0, 120)}`);
      }
      return 'copied';
    } catch (err: any) {
      if (attempt === 3) throw err;
      await sleep(800 * attempt);
    }
  }
  return 'copied';
}

async function main() {
  if (!SOURCE_ZONE || !SOURCE_KEY || !DEST_ZONE || !DEST_KEY) {
    console.error('❌ Faltan variables BUNNY_LEGACY_* o BUNNY_* en backend/.env');
    process.exit(1);
  }
  if (SOURCE_ZONE === DEST_ZONE) {
    console.error('❌ La zona origen y destino son la misma. Abortado.');
    process.exit(1);
  }

  console.log('══════════════════════════════════════════════════════════');
  console.log(`Origen : ${SOURCE_ZONE}  (${SOURCE_HOST})`);
  console.log(`Destino: ${DEST_ZONE}  (${DEST_HOST})`);
  console.log(`Alcance: ${ALL ? 'TODO' : PREFIX + '/'}`);
  console.log(`Modo   : ${APPLY ? 'COPIA REAL' : 'SIMULACIÓN (sin cambios)'}`);
  console.log('══════════════════════════════════════════════════════════\n');

  const sourceFiles: RemoteFile[] = [];
  await walk(SOURCE_ZONE, SOURCE_KEY, SOURCE_HOST, ALL ? '' : PREFIX, sourceFiles);

  const destFiles: RemoteFile[] = [];
  await walk(DEST_ZONE, DEST_KEY, DEST_HOST, ALL ? '' : PREFIX, destFiles).catch(() => undefined);
  const destMap = new Map(destFiles.map((f) => [f.path, f.size]));

  const pending = sourceFiles.filter((f) => destMap.get(f.path) !== f.size);
  const totalMB = Math.round((sourceFiles.reduce((s, f) => s + f.size, 0) / 1024 / 1024) * 10) / 10;
  const pendingMB = Math.round((pending.reduce((s, f) => s + f.size, 0) / 1024 / 1024) * 10) / 10;

  console.log(`Archivos en origen : ${sourceFiles.length} (${totalMB} MB)`);
  console.log(`Ya existen iguales : ${sourceFiles.length - pending.length}`);
  console.log(`Por copiar         : ${pending.length} (${pendingMB} MB)\n`);

  if (!APPLY || pending.length === 0) {
    if (pending.length) {
      console.log('Vista previa (primeros 30):');
      pending.slice(0, 30).forEach((f) => console.log(`  · ${f.path}  (${Math.round(f.size / 1024)} KB)`));
      if (pending.length > 30) console.log(`  … y ${pending.length - 30} más`);
      console.log('\nPara ejecutar la copia real agrega: --apply');
    }
    return;
  }

  let copied = 0;
  let failed = 0;
  let index = 0;

  async function worker() {
    while (index < pending.length) {
      const file = pending[index++];
      try {
        await copyOne(file);
        copied++;
        if (copied % 10 === 0 || copied === pending.length) {
          console.log(`  ✓ ${copied}/${pending.length} copiados…`);
        }
      } catch (err: any) {
        failed++;
        console.error(`  ✗ ${file.path}: ${err.message}`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  console.log('\n══════════════════════════════════════════════════════════');
  console.log(`Copiados: ${copied} · Fallidos: ${failed}`);
  console.log('El origen NO se borró. Verifica en Bunny y luego actualiza las URLs de la base de datos.');
  console.log('══════════════════════════════════════════════════════════');
  if (failed) process.exitCode = 1;
}

main().catch((err) => {
  console.error('Error fatal:', err);
  process.exit(1);
});
