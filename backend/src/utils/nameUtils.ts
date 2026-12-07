// backend/src/utils/nameUtils.ts
//
// El directorio guarda muchos nombres en formato ecuatoriano oficial:
//   "REYES JARAMILLO CESAR AUGUSTO"  (2 apellidos + 2 nombres)
//   "JUMBO QUICHIMBO DARWIN ALFREDO"
// Si el bot toma la primera palabra, saluda con el apellido ("REYES").
// Estas funciones intentan obtener el nombre de pila para saludar.

const COMPANY_WORDS = new Set([
  'sas', 'sa', 'cia', 'compania', 'ltda', 'limitada', 'sociedad', 'empresa',
  'corporacion', 'cooperativa', 'fundacion', 'asociacion', 'negocio', 'almacen',
  'tienda', 'farmacia', 'constructora', 'industria', 'industrias', 'industrial',
  'comercial', 'servicio', 'servicios', 'grupo', 'company', 'corporation', 'corp',
  'service', 'services', 'group', 'distribuidora', 'importadora', 'exportadora',
  'inversiones', 'consultora', 'estudio', 'estudios', 'centro', 'clinica',
  'hospital', 'universidad', 'colegio', 'escuela', 'banco', 'financiera',
  'seguros', 'transporte', 'logistica', 'agro', 'agropecuaria', 'productores',
  'products', 'foods', 'trading', 'holding', 'entidad', 'institucion',
]);

const STOP_WORDS = new Set([
  'de', 'del', 'la', 'las', 'los', 'y', 'e', 'da', 'das', 'do', 'dos',
  'sr', 'sra', 'srta', 'dr', 'dra', 'ing', 'abg', 'lic', 'mg', 'mgs',
]);

const COMMON_FIRST_NAMES = new Set([
  'aaron', 'abel', 'abigail', 'adrian', 'agustin', 'alberto', 'alejandra',
  'alejandro', 'alex', 'alexander', 'alexandra', 'alfredo', 'alicia', 'alvaro',
  'amanda', 'ana', 'andrea', 'andres', 'angel', 'angela', 'anibal', 'antonio',
  'aracely', 'ariel', 'arturo', 'augusto', 'aurora', 'beatriz', 'benjamin',
  'bernardo', 'blanca', 'bolivar', 'brayan', 'bryan', 'byron', 'camila',
  'carla', 'carlos', 'carmen', 'carolina', 'catalina', 'cecilia', 'cesar',
  'christian', 'christopher', 'cindy', 'clara', 'claudia', 'cristian',
  'cristhopher', 'cristina', 'cristobal', 'daniel', 'daniela', 'dario',
  'david', 'diana', 'diego', 'dolores', 'doris', 'edgar', 'edison', 'eduardo',
  'elena', 'elias', 'elizabeth', 'elsa', 'emilio', 'enrique', 'erika',
  'ernesto', 'esteban', 'estefania', 'eugenia', 'eva', 'evans', 'fabian',
  'fabricio', 'fatima', 'felipe', 'fernanda', 'fernando', 'fidel', 'flor',
  'francisco', 'gabriel', 'gabriela', 'geovanny', 'german', 'gladys',
  'gonzalo', 'grace', 'guadalupe', 'guillermo', 'gustavo', 'hector',
  'helen', 'henry', 'herman', 'hugo', 'ignacio', 'ines', 'irene', 'isaac',
  'isabel', 'isidro', 'ivan', 'ivonne', 'jacinto', 'jaime', 'jairo', 'javier',
  'jefferson', 'jenny', 'jessica', 'jesus', 'joel', 'johan', 'johanna',
  'john', 'jonathan', 'jorge', 'jose', 'josefina', 'josue', 'juan', 'julia',
  'julian', 'julio', 'karina', 'karla', 'katherine', 'katty', 'kevin',
  'laura', 'leandro', 'leonardo', 'leonel', 'leticia', 'lidia', 'lilia',
  'liliana', 'lorena', 'lucia', 'luciana', 'lucrecia', 'luis', 'luisa',
  'luz', 'magdalena', 'manuel', 'manuela', 'marcela', 'marcelo', 'marco',
  'marcos', 'margarita', 'maria', 'mariana', 'maribel', 'marina', 'mario',
  'martha', 'martin', 'mateo', 'matias', 'mauricio', 'max', 'maximiliano',
  'mayra', 'melanie', 'melissa', 'mercedes', 'michael', 'michelle', 'miguel',
  'miriam', 'modesto', 'monica', 'nancy', 'natalia', 'nathaly', 'nelson',
  'nestor', 'nicolas', 'noemi', 'norma', 'olga', 'omar', 'oscar', 'pablo',
  'paola', 'patricia', 'patricio', 'paul', 'paula', 'pedro', 'piedad',
  'pilar', 'rafael', 'ramiro', 'ramon', 'raul', 'rebeca', 'ricardo',
  'roberto', 'rocio', 'rodrigo', 'rolando', 'rosa', 'rosario', 'ruben',
  'samantha', 'samuel', 'sandra', 'santiago', 'sara', 'sebastian', 'segundo',
  'serafin', 'sergio', 'silvia', 'simon', 'sofia', 'sonia', 'soraya',
  'stalin', 'susana', 'tatiana', 'tereza', 'teresa', 'thomas', 'tomas',
  'valeria', 'vanesa', 'vanessa', 'veronica', 'vicente', 'victor', 'victoria',
  'vinicio', 'violeta', 'virginia', 'walter', 'washington', 'welington',
  'wellington', 'wilfrido', 'wilian', 'william', 'wilmer', 'wilson', 'xavier',
  'ximena', 'yadira', 'yolanda', 'zoe',
]);

function normalizeToken(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
}

function toTitleCase(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/(^|[\s'/-])([a-záéíóúñü])/g, (_, sep, ch) => sep + ch.toUpperCase());
}

/**
 * Devuelve el nombre de pila para saludar al cliente.
 * Si el nombre parece de empresa, devuelve '' para saludar sin nombre.
 */
export function getFirstName(fullName?: string | null): string {
  const raw = String(fullName || '').replace(/\s+/g, ' ').trim();
  if (!raw) return '';

  const allTokens = raw.split(' ').filter(Boolean);
  if (allTokens.length === 0) return '';

  const allNorm = allTokens.map(normalizeToken);
  if (allNorm.some((token) => COMPANY_WORDS.has(token))) return '';

  const tokens = allTokens.filter((token) => !STOP_WORDS.has(normalizeToken(token)));
  if (tokens.length === 0) return '';
  const norm = tokens.map(normalizeToken);

  // 4 o más: formato "APELLIDO1 APELLIDO2 NOMBRE1 NOMBRE2".
  if (tokens.length >= 4) {
    if (COMMON_FIRST_NAMES.has(norm[0]) && !COMMON_FIRST_NAMES.has(norm[2])) {
      return toTitleCase(tokens[0]);
    }
    return toTitleCase(tokens[2]);
  }

  // 3 tokens: puede ser "APELLIDO1 APELLIDO2 NOMBRE" o "NOMBRE1 NOMBRE2 APELLIDO".
  if (tokens.length === 3) {
    if (COMMON_FIRST_NAMES.has(norm[0]) && !COMMON_FIRST_NAMES.has(norm[2])) {
      return toTitleCase(tokens[0]);
    }
    if (COMMON_FIRST_NAMES.has(norm[1]) && COMMON_FIRST_NAMES.has(norm[2])) {
      return toTitleCase(tokens[1]);
    }
    if (COMMON_FIRST_NAMES.has(norm[2])) return toTitleCase(tokens[2]);
    if (COMMON_FIRST_NAMES.has(norm[1])) return toTitleCase(tokens[1]);
    return toTitleCase(tokens[2]);
  }

  // 2 tokens: "NOMBRE APELLIDO" o "APELLIDO NOMBRE".
  if (tokens.length === 2) {
    if (COMMON_FIRST_NAMES.has(norm[0]) && !COMMON_FIRST_NAMES.has(norm[1])) {
      return toTitleCase(tokens[0]);
    }
    if (COMMON_FIRST_NAMES.has(norm[1]) && !COMMON_FIRST_NAMES.has(norm[0])) {
      return toTitleCase(tokens[1]);
    }
    return toTitleCase(tokens[0]);
  }

  return toTitleCase(tokens[0]);
}
