// backend/src/services/bot/skills/humanBubbleSkill.ts

export class HumanBubbleSkill {
  private static readonly MAX_BUBBLES = 3;

  /**
   * Divide un mensaje en burbujas humanas cortas, respetando párrafos,
   * listas con viñetas y cortes naturales de oración.
   * Evita que el cliente reciba un muro de texto en un solo mensaje.
   */
  public static splitBubbles(fullText: string): string[] {
    const clean = String(fullText || '').trim();
    if (!clean) return [];

    // 1) Párrafos explícitos (\n\n): una idea por burbuja (máximo 3).
    const paragraphs = clean
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (paragraphs.length >= 2) {
      return this.limitBubbles(paragraphs);
    }

    // 2) Introducción + lista con viñetas: se separan en dos burbujas.
    const lines = clean.split('\n');
    if (lines.length >= 3) {
      const firstBullet = lines.findIndex((l) => /^\s*[•\-*]\s+/.test(l));
      if (firstBullet > 0) {
        const intro = lines.slice(0, firstBullet).join('\n').trim();
        const list = lines.slice(firstBullet).join('\n').trim();
        if (intro && list) return [intro, list];
      }
    }

    // 3) Mensaje corto: una sola burbuja.
    if (clean.length < 110) return [clean];

    // 4) Cortar en el inicio de la última oración (si es un corte razonable).
    const splitAt = this.findSentenceSplit(clean);
    if (splitAt) {
      const first = clean.slice(0, splitAt).trim();
      const second = clean.slice(splitAt).trim();
      if (first && second) return [first, second];
    }

    return [clean];
  }

  /** Posición donde empieza la última oración (o null si no es un buen corte). */
  private static findSentenceSplit(text: string): number | null {
    const re = /[.!?…](?:\s+|\n+)(?=[¿¡A-ZÁÉÍÓÚÑ0-9])/g;
    let match: RegExpExecArray | null = null;
    let last: number | null = null;

    while ((match = re.exec(text)) !== null) {
      const start = match.index + match[0].length;
      if (start >= 25 && start <= text.length - 12) {
        last = start;
      }
    }

    return last;
  }

  private static limitBubbles(parts: string[]): string[] {
    if (parts.length <= this.MAX_BUBBLES) return parts;

    const tailCount = this.MAX_BUBBLES - 1;
    const head = parts.slice(0, parts.length - tailCount).join('\n\n');
    return [head, ...parts.slice(parts.length - tailCount)];
  }
}
