// backend/src/services/bot/toolCallRecovery.ts
//
// DeepSeek a veces devuelve la llamada a una herramienta como texto DSML
// en lugar de usar `tool_calls` nativos. Estas funciones permiten recuperar
// esa llamada, o al menos evitar que el markup llegue al cliente.

export interface RecoveredToolCall {
  name: string;
  args: Record<string, any>;
}

/** Detecta si el texto contiene markup de herramienta (DSML/XML). */
export function hasToolMarkup(text?: string | null): boolean {
  if (!text) return false;
  return /DSML|<\s*\|?\s*tool_call|<function\s*=|<｜｜/i.test(text);
}

/**
 * Recupera llamadas desde el formato DSML:
 * <｜｜DSML｜｜ invoke name="send_client_document">
 *   <｜｜DSML｜｜ parameter name="documentType" string="true">RENTA</...>
 * </｜｜DSML｜｜ invoke>
 */
export function parseToolCallsFromMarkup(text: string): RecoveredToolCall[] {
  const calls: RecoveredToolCall[] = [];
  const invokeRe = /<[^>]*invoke\s+name="([^"]+)"[^>]*>([\s\S]*?)<\/[^>]*invoke>/gi;

  let invokeMatch: RegExpExecArray | null;
  while ((invokeMatch = invokeRe.exec(String(text || ''))) !== null) {
    const name = String(invokeMatch[1] || '').trim();
    const body = invokeMatch[2] || '';
    const args: Record<string, any> = {};
    const paramRe = /<[^>]*parameter\s+name="([^"]+)"[^>]*>([\s\S]*?)<\/[^>]*parameter>/gi;

    let paramMatch: RegExpExecArray | null;
    while ((paramMatch = paramRe.exec(body)) !== null) {
      const key = String(paramMatch[1] || '').trim();
      const rawValue = String(paramMatch[2] || '').replace(/<[^>]*>/g, '').trim();
      const isString = /string="true"/i.test(paramMatch[0]);
      let value: any = rawValue;

      if (!isString) {
        try {
          value = JSON.parse(rawValue);
        } catch {
          if (/^-?\d+(\.\d+)?$/.test(rawValue)) value = Number(rawValue);
          else if (/^(true|false)$/i.test(rawValue)) value = rawValue.toLowerCase() === 'true';
          else if (/^null$/i.test(rawValue)) value = null;
          else value = rawValue;
        }
      }

      args[key] = value;
    }

    if (name) calls.push({ name, args });
  }

  return calls;
}

/** Limpia cualquier markup de herramienta que no deba llegar al cliente. */
export function sanitizeAssistantText(text?: string | null): string {
  let clean = String(text || '').trim();
  if (!clean) return '';
  if (!hasToolMarkup(clean)) return clean;

  clean = clean.replace(/<[^>]*DSML[^>]*>[\s\S]*$/i, '').trim();
  clean = clean.replace(/<\|?\s*tool_call[\s\S]*$/i, '').trim();
  clean = clean.replace(/<｜｜[\s\S]*$/i, '').trim();
  clean = clean.replace(/<function\s*=?[\s\S]*$/i, '').trim();

  if (hasToolMarkup(clean)) {
    clean = clean
      .split('\n')
      .filter((line) => !/DSML|<\|?\s*tool_call|<｜｜|<function\s*=/i.test(line))
      .join('\n')
      .trim();
  }

  return clean;
}
