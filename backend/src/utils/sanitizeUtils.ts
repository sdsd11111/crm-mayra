// backend/src/utils/sanitizeUtils.ts

/**
 * Sanitiza un objeto Taxpayer según el rol del usuario.
 *
 * MODO CIEGO (ASISTENTE): Remueve campos monetarios y financieros
 * que las asistentes no deben conocer (honorarios, IVA, frecuencia de cobro)
 * y oculta los montos dentro de servicesBreakdown / declaDetalle.
 *
 * ADMIN / COBRADOR: Devuelve todos los campos, convirtiendo Decimal a number.
 *
 * @param taxpayer - Objeto taxpayer de Prisma (con cualquier shape).
 * @param isAssistant - true si el usuario autenticado tiene rol ASISTENTE.
 * @returns Taxpayer sanitizado listo para enviar al frontend.
 */
export function sanitizeTaxpayerForRole(taxpayer: any, isAssistant: boolean): any {
  if (isAssistant) {
    const {
      autoBillAmount,
      devIvaPercent,
      appliesVat,
      autoBillFreq,
      servicesBreakdown,
      servicePrices,
      declaDetalle,
      claveSri,
      claveFirma,
      claveSalar,
      claveSut,
      claveIess,
      claveSupercias,
      claveSercop,
      firmaFileUrl,
      firmaExpira,
      ...safeFields
    } = taxpayer;

    return {
      ...safeFields,
      servicesBreakdown: blindAmounts(servicesBreakdown),
      declaDetalle: blindAmounts(declaDetalle),
    };
  }

  return {
    ...taxpayer,
    autoBillAmount: Number(taxpayer.autoBillAmount),
    devIvaPercent: Number(taxpayer.devIvaPercent),
  };
}

/**
 * Convierte a 0 los montos de un JSON de servicios, manteniendo
 * conceptos y frecuencias para que la asistente pueda operar sin ver precios.
 */
function blindAmounts(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) {
    return typeof raw === 'string' ? raw : null;
  }

  const trimmed = raw.trim();
  if (!trimmed.startsWith('[')) return raw;

  try {
    const parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) return raw;
    return JSON.stringify(
      parsed.map((item: any) =>
        item && typeof item === 'object' ? { ...item, monto: 0 } : item
      )
    );
  } catch {
    return raw;
  }
}
