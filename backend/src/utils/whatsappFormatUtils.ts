// backend/src/utils/whatsappFormatUtils.ts
//
// Formato seguro para WhatsApp: garantiza que cada viñeta "•" quede en su
// propia línea aunque el modelo la haya escrito todo en una sola línea.

export function formatWhatsAppReply(raw?: string | null): string {
  const original = String(raw ?? '').replace(/\r\n/g, '\n').trim();
  if (!original) return original;

  const fixedLines: string[] = [];

  for (const line of original.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) {
      fixedLines.push('');
      continue;
    }

    const bulletCount = (trimmed.match(/•/g) || []).length;

    if (bulletCount > 1) {
      // "Intro • A • B" o "• A • B": una viñeta por línea.
      const parts = trimmed
        .split(/(?=•)/)
        .map((p) => p.trim())
        .filter(Boolean);
      for (const part of parts) fixedLines.push(part);
    } else {
      fixedLines.push(trimmed);
    }
  }

  let out = fixedLines.join('\n');

  // Espacios sueltos antes de los saltos y exceso de líneas en blanco.
  out = out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');

  return out.trim();
}
