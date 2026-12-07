// frontend/src/utils/clientSearch.ts

/**
 * Búsqueda "inteligente" de clientes:
 * - Ignora mayúsculas y tildes.
 * - Ignora el orden de las palabras: "cesar reyes" encuentra
 *   "Reyes Jaramillo Cesar Augusto".
 * - Busca en nombre del dueño, teléfono, correo, razón social y RUC.
 * - Tolera números de teléfono/RUC escritos con espacios o guiones.
 */

export function normalizeClientSearch(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesClientSearch(client: any, query: string): boolean {
  const tokens = normalizeClientSearch(query).split(' ').filter(Boolean);
  if (tokens.length === 0) return true;

  const parts: string[] = [
    client?.fullName,
    client?.whatsappPhone,
    client?.phone,
    client?.email,
    client?.notes,
  ].map((value) => normalizeClientSearch(value));

  for (const taxpayer of client?.taxpayers || []) {
    parts.push(normalizeClientSearch(taxpayer?.razonSocial));
    parts.push(normalizeClientSearch(taxpayer?.ruc));
    parts.push(normalizeClientSearch(taxpayer?.email));
  }

  const haystack = parts.join(' ');

  // Todas las palabras deben aparecer, en cualquier orden.
  if (tokens.every((token) => haystack.includes(token))) return true;

  // Búsqueda por teléfono/RUC: compara los últimos 9 dígitos.
  const digits = normalizeClientSearch(query).replace(/\D/g, '');
  if (digits.length >= 6) {
    const numericHaystack = [
      client?.whatsappPhone,
      client?.phone,
      ...(client?.taxpayers || []).map((t: any) => t?.ruc),
    ]
      .map((value) => String(value ?? '').replace(/\D/g, ''))
      .join(' ');

    return numericHaystack.includes(digits.slice(-9));
  }

  return false;
}
