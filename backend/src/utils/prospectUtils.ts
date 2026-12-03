// backend/src/utils/prospectUtils.ts
//
// Lee el asunto de un ticket de prospecto y devuelve los datos capturados
// por el bot: nombre, motivo, negocio, RUC y email.

export interface ProspectData {
  fullName?: string;
  reason?: string;
  business?: string;
  ruc?: string;
  email?: string;
}

export function parseProspectSubject(subject?: string | null): ProspectData | null {
  if (!subject || !subject.trim().startsWith('Prospecto:')) return null;

  const body = subject.replace(/^Prospecto:\s*/i, '').trim();
  if (!body) return null;

  const parts = body.split(' | ').map((p) => p.trim()).filter(Boolean);
  const data: ProspectData = {};

  for (const part of parts) {
    const idx = part.indexOf(':');
    if (idx === -1) {
      if (!data.fullName) data.fullName = part;
      continue;
    }
    const key = part.slice(0, idx).trim().toLowerCase();
    const value = part.slice(idx + 1).trim();
    if (!value) continue;

    if (key === 'motivo') data.reason = value;
    else if (key === 'negocio' || key === 'actividad' || key === 'giro') data.business = value;
    else if (key === 'ruc' || key === 'cédula' || key === 'cedula') data.ruc = value;
    else if (key === 'email' || key === 'correo') data.email = value;
    else if (!data.fullName) data.fullName = part;
  }

  return Object.keys(data).length ? data : null;
}

/** Texto legible para guardar en las notas del cliente. */
export function buildProspectNotes(data: ProspectData): string {
  return [
    'Datos capturados por el bot en WhatsApp:',
    data.reason ? `Motivo: ${data.reason}` : '',
    data.business ? `Negocio: ${data.business}` : '',
    data.ruc ? `RUC: ${data.ruc}` : '',
    data.email ? `Email: ${data.email}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
