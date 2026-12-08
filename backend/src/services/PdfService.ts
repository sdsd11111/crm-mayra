// backend/src/services/PdfService.ts
// eslint-disable-next-line @typescript-eslint/no-var-requires
const pdfmake = require('pdfmake');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const PdfPrinter = require('pdfmake/js/Printer').default;
// eslint-disable-next-line @typescript-eslint/no-var-requires
const URLResolver = require('pdfmake/js/URLResolver').default;

export interface StatementEntry {
  entryDate: Date;
  entryType: string;
  concept: string;
  bankAccount: string;
  amount: number;
  /** Contribuyente dueño del movimiento (para cruzar comisiones de Devolución IVA). */
  taxpayerId?: number | null;
  /** Período contable del movimiento (YYYY-MM). */
  periodText?: string | null;
  /** Línea adicional bajo el concepto, p. ej. valor solicitado y % de comisión. */
  detail?: string | null;
}

export interface StatementData {
  clientName: string;
  phone: string;
  taxpayers: { razonSocial: string; ruc: string | null }[];
  entries: StatementEntry[];
  totalBalance: number;
}

type DevIvaServiceInfo = {
  base: number;
  pct: number | null;
  tipo: 'PORCENTAJE' | 'FIJO';
};

export class PdfService {
  /**
   * Genera el PDF del Estado de Cuenta Consolidado en memoria (Buffer).
   */
  public static async generateAccountStatement(data: StatementData): Promise<Buffer> {
    const standardFonts = {
      Helvetica: {
        normal: 'Helvetica',
        bold: 'Helvetica-Bold',
        italics: 'Helvetica-Oblique',
        bolditalics: 'Helvetica-BoldOblique',
      },
    };

    const printer = new PdfPrinter(
      standardFonts,
      pdfmake.sharedVirtualfs,
      new URLResolver(pdfmake.sharedVirtualfs)
    );

    const isChargeEntry = (e: StatementData['entries'][number]) =>
      e.entryType === 'CARGO_AUTOMATICO' ||
      e.entryType === 'CARGO_MANUAL' ||
      e.entryType === 'CARGO_COMISION_DEV';

    const chargeEntries = data.entries.filter(isChargeEntry);
    const paymentEntries = data.entries.filter((e) => !isChargeEntry(e));

    const totalCharges = chargeEntries.reduce((acc, e) => acc + Number(e.amount), 0);
    const totalPayments = paymentEntries.reduce((acc, e) => acc + Number(e.amount), 0);

    const buildRows = (entries: StatementData['entries'], isCharge: boolean) =>
      entries.map((e) => {
        const dateStr = new Date(e.entryDate).toLocaleDateString('es-EC');
        // Cuando el cargo es una comisión (Devolución IVA), se muestra debajo
        // el valor sobre el que se trabajó y el porcentaje aplicado.
        const conceptCell = e.detail
          ? {
              stack: [
                { text: e.concept, fontSize: 9, color: '#1F2937' },
                { text: e.detail, fontSize: 7, italics: true, color: '#6B7280', margin: [0, 1, 0, 0] },
              ],
            }
          : { text: e.concept, fontSize: 9, color: '#1F2937' };

        return [
          { text: dateStr, fontSize: 9, color: '#4B5563' },
          conceptCell,
          { text: e.bankAccount !== 'NO_APLICA' ? e.bankAccount.replace(/_/g, ' ') : '—', fontSize: 8, color: '#6B7280' },
          {
            text: `${isCharge ? '+' : '-'}$${Math.abs(Number(e.amount)).toFixed(2)}`,
            fontSize: 9,
            bold: true,
            alignment: 'right',
            color: isCharge ? '#DC2626' : '#16A34A',
          },
        ];
      });

    const chargeRows = buildRows(chargeEntries, true);
    const paymentRows = buildRows(paymentEntries, false);

    const docDefinition: any = {
      defaultStyle: {
        font: 'Helvetica',
      },
      content: [
        // Encabezado
        {
          columns: [
            [
              { text: 'ESTUDIO CONTABLE', fontSize: 16, bold: true, color: '#1E2A3C' },
              { text: 'MAYRA CASTILLO', fontSize: 13, bold: true, color: '#1E80C1' },
              { text: 'Asesoría Tributaria, Contable y Bóveda Digital', fontSize: 8, color: '#6B7280', margin: [0, 2, 0, 0] },
              { text: 'Loja, Ecuador', fontSize: 8, color: '#9CA3AF' },
            ],
            [
              { text: 'ESTADO DE CUENTA', fontSize: 14, bold: true, alignment: 'right', color: '#1E2A3C' },
              { text: `Fecha: ${new Date().toLocaleDateString('es-EC')}`, fontSize: 9, alignment: 'right', color: '#6B7280' },
            ],
          ],
          margin: [0, 0, 0, 15],
        },

        { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 1.5, lineColor: '#1E80C1' }] },

        // Datos del Cliente
        {
          columns: [
            [
              { text: 'CLIENTE / DUEÑO:', fontSize: 8, bold: true, color: '#9CA3AF', margin: [0, 10, 0, 2] },
              { text: data.clientName, fontSize: 12, bold: true, color: '#1E2A3C' },
              { text: `WhatsApp: ${data.phone}`, fontSize: 9, color: '#4B5563', margin: [0, 2, 0, 0] },
            ],
            [
              { text: 'EMPRESAS ASOCIADAS:', fontSize: 8, bold: true, color: '#9CA3AF', alignment: 'right', margin: [0, 10, 0, 2] },
              ...data.taxpayers.map((t) => ({
                text: `${t.razonSocial} (${t.ruc || 'Sin RUC'})`,
                fontSize: 8,
                alignment: 'right',
                color: '#4B5563',
              })),
            ],
          ],
          margin: [0, 0, 0, 15],
        },

        // Sección 1: CARGOS / SERVICIOS
        {
          text: `CARGOS Y SERVICIOS (${chargeEntries.length}) — Subtotal: $${totalCharges.toFixed(2)}`,
          fontSize: 9,
          bold: true,
          color: '#DC2626',
          margin: [0, 0, 0, 4],
        },
        chargeRows.length > 0
          ? {
              table: {
                headerRows: 1,
                widths: [65, '*', 85, 65],
                body: [
                  [
                    { text: 'FECHA', fontSize: 8, bold: true, color: '#FFFFFF', fillColor: '#1E2A3C' },
                    { text: 'CONCEPTO', fontSize: 8, bold: true, color: '#FFFFFF', fillColor: '#1E2A3C' },
                    { text: 'CUENTA / BANCO', fontSize: 8, bold: true, color: '#FFFFFF', fillColor: '#1E2A3C' },
                    { text: 'VALOR', fontSize: 8, bold: true, alignment: 'right', color: '#FFFFFF', fillColor: '#1E2A3C' },
                  ],
                  ...chargeRows,
                ],
              },
              layout: 'lightHorizontalLines',
              margin: [0, 0, 0, 14],
            }
          : { text: 'Sin cargos registrados.', fontSize: 8, color: '#9CA3AF', italics: true, margin: [0, 0, 0, 14] },

        // Sección 2: ABONOS / PAGOS
        {
          text: `ABONOS Y PAGOS (${paymentEntries.length}) — Subtotal: $${totalPayments.toFixed(2)}`,
          fontSize: 9,
          bold: true,
          color: '#16A34A',
          margin: [0, 0, 0, 4],
        },
        paymentRows.length > 0
          ? {
              table: {
                headerRows: 1,
                widths: [65, '*', 85, 65],
                body: [
                  [
                    { text: 'FECHA', fontSize: 8, bold: true, color: '#FFFFFF', fillColor: '#166534' },
                    { text: 'CONCEPTO', fontSize: 8, bold: true, color: '#FFFFFF', fillColor: '#166534' },
                    { text: 'CUENTA / BANCO', fontSize: 8, bold: true, color: '#FFFFFF', fillColor: '#166534' },
                    { text: 'VALOR', fontSize: 8, bold: true, alignment: 'right', color: '#FFFFFF', fillColor: '#166534' },
                  ],
                  ...paymentRows,
                ],
              },
              layout: 'lightHorizontalLines',
              margin: [0, 0, 0, 15],
            }
          : { text: 'Sin abonos registrados.', fontSize: 8, color: '#9CA3AF', italics: true, margin: [0, 0, 0, 15] },

        // Resumen Final y Saldo a Pagar
        {
          columns: [
            // Cuentas de Transferencia de Mayra
            [
              { text: 'CUENTAS BANCARIAS HABILITADAS:', fontSize: 8, bold: true, color: '#1E2A3C', margin: [0, 0, 0, 3] },
              { text: '• Banco Pichincha (Cta. Corriente)', fontSize: 8, color: '#4B5563' },
              { text: '• Banco de Loja (Cta. Ahorros)', fontSize: 8, color: '#4B5563' },
              { text: '• Cooperativa JEP (Cta. Ahorros)', fontSize: 8, color: '#4B5563' },
              { text: 'Enviar comprobante de transferencia al WhatsApp oficial.', fontSize: 7, color: '#9CA3AF', italics: true, margin: [0, 3, 0, 0] },
            ],
            // Cuadro de Saldo
            [
              {
                table: {
                  widths: ['*'],
                  body: [
                    [
                      {
                        fillColor: data.totalBalance > 0 ? '#FEF2F2' : '#F0FDF4',
                        margin: [8, 8, 8, 8],
                        stack: [
                          { text: 'SALDO TOTAL PENDIENTE', fontSize: 8, bold: true, alignment: 'center', color: '#6B7280' },
                          {
                            text: `$${data.totalBalance.toFixed(2)}`,
                            fontSize: 18,
                            bold: true,
                            alignment: 'center',
                            color: data.totalBalance > 0 ? '#DC2626' : '#16A34A',
                            margin: [0, 3, 0, 0],
                          },
                        ],
                      },
                    ],
                  ],
                },
                layout: 'noBorders',
              },
            ],
          ],
        },

        // Pie de página institucional
        {
          text: 'Gracias por confiar en nuestros servicios profesionales · Estudio Contable Mayra Castillo',
          fontSize: 7,
          color: '#9CA3AF',
          alignment: 'center',
          margin: [0, 30, 0, 0],
        },
      ],
    };

    const pdfDoc = await printer.createPdfKitDocument(docDefinition);

    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];

      pdfDoc.on('data', (chunk: Buffer) => chunks.push(chunk));
      pdfDoc.on('end', () => resolve(Buffer.concat(chunks)));
      pdfDoc.on('error', (err: Error) => reject(err));
      pdfDoc.end();
    });
  }

  /**
   * Helper para generar el PDF de estado de cuenta directamente desde un clientOwnerId.
   * Consulta la BD internamente. Usado por las rutas de envío y por BillingCron.
   */
  public static async generateStatement(clientOwnerId: number): Promise<Buffer> {
    const { prisma } = await import('../lib/prisma');

    const client = await prisma.clientOwner.findUniqueOrThrow({
      where: { id: clientOwnerId },
      include: {
        taxpayers: true,
        ledgerEntries: {
          orderBy: { entryDate: 'asc' },
        },
      },
    });

    const isDebitType = (t: string) =>
      ['CARGO_AUTOMATICO', 'CARGO_MANUAL', 'CARGO_COMISION_DEV'].includes(t);

    // Configuración de servicios de Devolución IVA (valor solicitado + % comisión)
    // guardada en la ficha del contribuyente.
    const devServices = new Map<string, DevIvaServiceInfo>();

    for (const taxpayer of client.taxpayers) {
      const raw = (taxpayer as any).servicesBreakdown;
      if (typeof raw !== 'string' || !raw.trim().startsWith('[')) continue;

      let list: any[] = [];
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) list = parsed;
      } catch {
        continue;
      }

      for (const item of list) {
        const concepto = typeof item?.concepto === 'string' ? item.concepto : '';
        if (!concepto || !this.isDevIvaConcept(concepto)) continue;

        const pctRaw = item?.comisionPct;
        const configuredPct = Number((taxpayer as any).devIvaPercent);
        const pct =
          pctRaw === undefined || pctRaw === null || pctRaw === ''
            ? Number.isFinite(configuredPct) && configuredPct > 0
              ? configuredPct
              : null
            : Number(pctRaw);

        devServices.set(`${taxpayer.id}|${this.normalizeConcept(concepto)}`, {
          base: Number(item?.valorSolicitado) || 0,
          pct: Number.isFinite(pct as number) ? (pct as number) : null,
          tipo: item?.comisionTipo === 'FIJO' ? 'FIJO' : 'PORCENTAJE',
        });
      }
    }

    // Historial formal de devoluciones: montos exactos por período.
    const devRecordsByPeriod = new Map<
      string,
      { base: number; pct: number; tipo: 'PORCENTAJE' | 'FIJO' }
    >();

    const taxpayerIds = client.taxpayers.map((t) => t.id);
    if (taxpayerIds.length > 0) {
      const records = await prisma.devIvaRecord.findMany({
        where: { taxpayerId: { in: taxpayerIds } },
      });
      for (const r of records) {
        devRecordsByPeriod.set(
          `${r.taxpayerId}|${r.periodYear}-${String(r.periodMonth).padStart(2, '0')}`,
          { base: Number(r.requestedAmount), pct: Number(r.commissionPct), tipo: 'PORCENTAJE' }
        );
      }
    }

    const entries: StatementEntry[] = client.ledgerEntries.map((e) => {
      const amount = Number(e.amount);
      const isCharge = isDebitType(e.entryType);

      let concept = e.concept;
      let detail: string | null = null;

      if (isCharge && e.taxpayerId && this.isDevIvaConcept(e.concept)) {
        const periodKey =
          e.periodText?.trim() || this.extractPeriodFromConcept(e.concept);
        const record = periodKey
          ? devRecordsByPeriod.get(`${e.taxpayerId}|${periodKey}`)
          : undefined;
        const info =
          record ||
          devServices.get(`${e.taxpayerId}|${this.normalizeConcept(e.concept)}`);

        if (info) {
          // Datos antiguos guardados sin "valor solicitado": si la comisión es
          // porcentual, se deduce la base a partir del monto cobrado.
          let effective = info;
          if (
            !(info.base > 0) &&
            info.tipo === 'PORCENTAJE' &&
            info.pct !== null &&
            info.pct > 0 &&
            amount > 0
          ) {
            effective = {
              ...info,
              base: Number(((amount * 100) / info.pct).toFixed(2)),
            };
          }

          detail = this.buildDevIvaDetail(effective);
          if (detail && !/comisi/i.test(concept)) {
            concept = `Comisión por ${concept}`;
          }
        }
      }

      return {
        entryDate: e.entryDate,
        entryType: e.entryType,
        concept,
        bankAccount: e.bankAccount,
        amount,
        taxpayerId: e.taxpayerId,
        periodText: e.periodText,
        detail,
      };
    });

    const totalBalance = client.ledgerEntries.reduce(
      (acc, e) => (isDebitType(e.entryType) ? acc + Number(e.amount) : acc - Number(e.amount)),
      0
    );

    return this.generateAccountStatement({
      clientName: client.fullName,
      phone: client.whatsappPhone,
      taxpayers: client.taxpayers.map((t) => ({ razonSocial: t.razonSocial, ruc: t.ruc })),
      entries,
      totalBalance: Number(totalBalance.toFixed(2)),
    });
  }

  /** Normaliza un concepto para poder cruzarlo aunque cambien tildes/mayúsculas. */
  private static normalizeConcept(value: unknown): string {
    return String(value ?? '')
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Z0-9 ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** Detecta si un concepto corresponde a la comisión de Devolución IVA. */
  private static isDevIvaConcept(concept: string): boolean {
    const normalized = this.normalizeConcept(concept);
    return (
      normalized.includes('DEVOLUCION IVA') ||
      normalized.includes('DEVOLUCION DE IVA') ||
      normalized.includes('DEV IVA') ||
      normalized.includes('COMISION DEV')
    );
  }

  /** Extrae el período YYYY-MM de conceptos tipo "Comisión Dev. IVA 12/2026". */
  private static extractPeriodFromConcept(concept: string): string | null {
    const match = /(\d{1,2})\s*\/\s*(\d{4})/.exec(String(concept || ''));
    if (!match) return null;
    return `${match[2]}-${String(Number(match[1])).padStart(2, '0')}`;
  }

  /**
   * Arma la línea de detalle: valor sobre el que se hizo el trámite y la
   * comisión aplicada. Devuelve null si no hay valor solicitado conocido.
   */
  private static buildDevIvaDetail(info: DevIvaServiceInfo): string | null {
    const base = Number(info.base);
    if (!(base > 0)) return null;

    const parts = [`Valor solicitado: $${base.toFixed(2)}`];
    if (info.tipo === 'FIJO') {
      parts.push('Comisión fija');
    } else if (info.pct !== null && Number.isFinite(info.pct)) {
      parts.push(`Comisión ${info.pct}%`);
    } else {
      parts.push('Comisión');
    }
    return parts.join(' · ');
  }
}
