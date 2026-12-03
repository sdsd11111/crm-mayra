/**
 * Carga el entorno de pruebas aislado (.env.test) ANTES de importar Prisma,
 * el servidor Express o cualquier servicio que lea process.env al cargarse.
 *
 * Uso: debe ser el PRIMER import del script de pruebas.
 */
import path from 'path';
import dotenv from 'dotenv';

const envPath = path.resolve(__dirname, '../../../.env.test');

const result = dotenv.config({ path: envPath, override: true });

if (result.error) {
  throw new Error(
    `No se pudo cargar ${envPath}. Copia backend/qa.env.example como backend/.env.test ` +
      'y apúntalo a una BD local de QA.'
  );
}

// Blindaje: nunca permitir que las pruebas corran contra una BD remota por accidente.
const dbUrl = process.env.DATABASE_URL || '';
const isLocal = /(^|@)(localhost|127\.0\.0\.1)(:|\/)/.test(dbUrl);
if (!isLocal) {
  throw new Error(
    `DATABASE_URL de pruebas no es local (${dbUrl.split('@').pop()}). ` +
      'Abortando para no tocar datos reales.'
  );
}

process.env.NODE_ENV = 'test';
process.env.SKIP_RUNTIME_INIT = '1';

export const QA_ENV_PATH = envPath;
