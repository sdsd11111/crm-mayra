import { DocCategory } from '@prisma/client';

/**
 * Infiere la categoría oficial de la Bóveda Digital (`DocCategory`) a partir
 * del título, concepto o etiqueta de una tarea o servicio.
 */
export function inferDocCategoryFromText(text?: string | null): DocCategory {
  if (!text) return DocCategory.OTRO_DOCUMENTO;
  const upper = text.toUpperCase();

  if (upper.includes('FIRMA') || upper.includes('P12') || upper.includes('.P12')) {
    return DocCategory.FIRMA_ELECTRONICA_P12;
  }
  if (upper.includes('ATS') || upper.includes('ANEXO')) {
    return DocCategory.ANEXO_ATS;
  }
  if (upper.includes('ICE')) {
    return DocCategory.DECLARACION_ICE;
  }
  if (upper.includes('RENTA') || upper.includes('ANUAL')) {
    return DocCategory.DECLARACION_RENTA;
  }
  if (upper.includes('SUPERCIAS') || upper.includes('BALANCE') || upper.includes('ESTADO FINANCIERO')) {
    return DocCategory.SUPERCIAS_ESTADOS;
  }
  if (upper.includes('IESS') || upper.includes('SUT') || upper.includes('PLANILLA') || upper.includes('SALAR')) {
    return DocCategory.PLANILLA_IESS_SUT;
  }
  if (upper.includes('RUC')) {
    return DocCategory.RUC_CERTIFICADO;
  }
  if (upper.includes('IVA') || upper.includes('DECLARACI') || upper.includes('SRI') || upper.includes('MENSUAL') || upper.includes('SEMESTRAL')) {
    return DocCategory.DECLARACION_IVA;
  }

  return DocCategory.OTRO_DOCUMENTO;
}
