// backend/src/utils/docCategoryUtils.ts
import { DocCategory } from '@prisma/client';
import { inferDocCategoryFromText } from './serviceTagUtils';

const VALID_DOC_CATEGORIES = new Set<string>(Object.values(DocCategory));

/** Normaliza texto libre (o alias) a una categoría válida de la Bóveda. */
export function normalizeDocCategory(raw?: string | null): DocCategory | null {
  const value = String(raw || '').trim();
  if (!value) return null;

  const cleaned = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[\s-]+/g, '_');

  if (VALID_DOC_CATEGORIES.has(cleaned)) {
    return cleaned as DocCategory;
  }

  const aliases: Record<string, DocCategory> = {
    RUC_SRI: DocCategory.RUC_CERTIFICADO,
    RUC: DocCategory.RUC_CERTIFICADO,
    CERTIFICADO_RUC: DocCategory.RUC_CERTIFICADO,
    CERTIFICADO: DocCategory.RUC_CERTIFICADO,
    DECLARACION_SRI: DocCategory.DECLARACION_IVA,
    DECLARACION: DocCategory.DECLARACION_IVA,
    IVA: DocCategory.DECLARACION_IVA,
    RENTA: DocCategory.DECLARACION_RENTA,
    ATS: DocCategory.ANEXO_ATS,
    ANEXOS: DocCategory.ANEXO_ATS,
    ICE: DocCategory.DECLARACION_ICE,
    SUPERCIAS: DocCategory.SUPERCIAS_ESTADOS,
    BALANCE: DocCategory.SUPERCIAS_ESTADOS,
    PLANILLA: DocCategory.PLANILLA_IESS_SUT,
    IESS: DocCategory.PLANILLA_IESS_SUT,
    SUT: DocCategory.PLANILLA_IESS_SUT,
    FACTURA: DocCategory.FACTURA_EMITIDA,
    FIRMA: DocCategory.FIRMA_ELECTRONICA_P12,
    P12: DocCategory.FIRMA_ELECTRONICA_P12,
    PROYECCION: DocCategory.PROYECCION_RENTA,
    NOMBRAMIENTO: DocCategory.NOMBRAMIENTO_ESCRITURA,
  };

  if (aliases[cleaned]) return aliases[cleaned];

  const inferred = inferDocCategoryFromText(value);
  return inferred === DocCategory.OTRO_DOCUMENTO ? null : inferred;
}

function toNumber(value: any): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

export interface NormalizedDocumentArgs {
  requested: string;
  category: DocCategory | null;
  year?: number;
  month?: number;
  ruc?: string;
  period?: string;
}

/**
 * Acepta tanto los nombres oficiales (`category`, `year`) como los alias
 * que a veces devuelve el modelo (`documentType`, `periodYear`, etc.).
 */
export function normalizeDocumentArgs(args: any): NormalizedDocumentArgs {
  const requested = String(
    args?.category ||
      args?.documentType ||
      args?.document_type ||
      args?.tipo ||
      args?.documento ||
      ''
  ).trim();

  return {
    requested,
    category: normalizeDocCategory(requested),
    year: toNumber(args?.year ?? args?.periodYear ?? args?.anio),
    month: toNumber(args?.month ?? args?.periodMonth ?? args?.mes),
    ruc: args?.ruc ?? args?.RUC,
    period:
      args?.period !== undefined
        ? String(args.period)
        : args?.periodo !== undefined
          ? String(args.periodo)
          : args?.relativePeriod !== undefined
            ? String(args.relativePeriod)
            : args?.periodHint !== undefined
              ? String(args.periodHint)
              : undefined,
  };
}
