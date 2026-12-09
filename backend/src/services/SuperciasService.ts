// backend/src/services/SuperciasService.ts
// Generación de los 3 PDFs de Superintendencia de Compañías según los
// modelos reales de la Ing. Mayra Castillo:
//   1. Informe del Gerente
//   2. Notas a los Estados Financieros (dinámicas, según Plan de Cuentas)
//   3. Acta de Asamblea / Junta General
// pdfmake 0.3 exporta una instancia (createPdf / getBuffer en el servidor).
// eslint-disable-next-line @typescript-eslint/no-var-requires
const pdfMake = require('pdfmake');

export type SuperciasDocumentType = 'INFORME' | 'NOTAS' | 'ACTA';

export interface SuperciasAccountEntry {
  code?: string;
  /** Nombre de la cuenta (ej. "CAJA-BANCOS"). */
  name: string;
  /** Detalle que va en la primera columna de la tabla. */
  detail?: string;
  amount: number;
  /** Nota explicativa que va debajo de la tabla. */
  note?: string;
}

export interface SuperciasPartner {
  name: string;
  percentage?: number;
}

export interface SuperciasFormData {
  companyName: string;
  ruc: string;
  year: number;

  capital: number;
  bancos: number;
  utilidadPerdida: number;
  resultado?: 'UTILIDAD' | 'PERDIDA';

  gerenteName: string;
  presidenteName?: string;
  secretaryName?: string;

  city?: string;
  province?: string;
  address?: string;
  actaDate?: string; // YYYY-MM-DD
  horaInicio?: string; // HH:mm
  horaFin?: string; // HH:mm
  fechaCorte?: string; // YYYY-MM-DD
  tipoActa?: 'APROBACION' | 'DISOLUCION';
  objetoSocial?: string;
  fechaConstitucion?: string;
  expediente?: string;
  /** Ciudad donde se constituyó la compañía (Informe). */
  ciudadConstitucion?: string;

  partners?: SuperciasPartner[];
  agenda?: string[];
  resolutions?: string[];
  /** Párrafos adicionales del acta (por ejemplo, el detalle de una disolución). */
  actaBody?: string;
  accounts?: SuperciasAccountEntry[];
  accountantName?: string;
}

const MONTHS = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

function formatMoney(value: number | null | undefined): string {
  const n = Number(value || 0);
  return n.toLocaleString('es-EC', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** Convierte "10:00" en "10:00 am" (hora de Ecuador). */
function formatTime(value?: string | null): string {
  const raw = String(value || '').trim();
  const match = raw.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return raw;
  const hour24 = Number(match[1]);
  const minutes = match[2];
  if (!Number.isFinite(hour24)) return raw;
  const suffix = hour24 >= 12 ? 'pm' : 'am';
  const hour12 = hour24 % 12 || 12;
  return `${hour12}:${minutes} ${suffix}`;
}

/** Convierte "2026-06-26" en "26 de junio de 2026" sin desfase de zona horaria. */
function formatDateLong(value?: string | null): string {
  const raw = String(value || '').trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    const now = new Date();
    return `${now.getDate()} de ${MONTHS[now.getMonth()]} de ${now.getFullYear()}`;
  }
  const [, y, m, d] = match;
  return `${Number(d)} de ${MONTHS[Number(m) - 1] || 'diciembre'} de ${y}`;
}

function getResultLabel(data: SuperciasFormData): { noun: string; label: string; amount: number } {
  const amount = Math.abs(Number(data.utilidadPerdida || 0));
  const isUtility =
    data.resultado === 'UTILIDAD' ||
    (data.resultado !== 'PERDIDA' && Number(data.utilidadPerdida || 0) >= 0);
  return isUtility
    ? { noun: 'utilidad', label: 'utilidad', amount }
    : { noun: 'pérdida', label: 'pérdida', amount };
}

function defaultAgenda(data: SuperciasFormData): string[] {
  return [
    `Conocimiento y aprobación del Informe del Gerente General correspondiente al ejercicio fiscal ${data.year}.`,
    `Conocimiento y aprobación del Balance General, Estado de Resultados y Notas a los Estados Financieros del ejercicio fiscal ${data.year}.`,
    `Resolución sobre el destino de los resultados del ejercicio económico ${data.year}.`,
  ];
}

function defaultResolutions(data: SuperciasFormData): string[] {
  const result = getResultLabel(data);
  return [
    'Aprobar sin observaciones el Informe presentado por la Gerencia General.',
    `Aprobar en su totalidad los Estados Financieros y Notas explicativas del ejercicio ${data.year}.`,
    `Dejar constancia de que el resultado del ejercicio arrojó una ${result.noun} de $${formatMoney(result.amount)} USD.`,
  ];
}

function defaultAccounts(data: SuperciasFormData): SuperciasAccountEntry[] {
  const list: SuperciasAccountEntry[] = [];
  if (Number(data.bancos || 0) !== 0) {
    list.push({
      name: 'EFECTIVO Y EQUIVALENTE AL EFECTIVO',
      detail: 'CAJA-BANCOS',
      amount: Number(data.bancos || 0),
      note: 'El saldo corresponde a los valores disponibles en las cuentas bancarias de la compañía.',
    });
  }
  if (Number(data.capital || 0) !== 0) {
    list.push({
      name: 'CAPITAL SOCIAL',
      detail: 'CAPITAL SUSCRITO Y PAGADO',
      amount: Number(data.capital || 0),
      note: 'El capital suscrito y pagado se encuentra debidamente registrado en la compañía.',
    });
  }
  return list;
}

export class SuperciasService {
  private static fontsReady = false;

  private static ensureFonts(): void {
    if (this.fontsReady) return;
    pdfMake.addFonts({
      Helvetica: {
        normal: 'Helvetica',
        bold: 'Helvetica-Bold',
        italics: 'Helvetica-Oblique',
        bolditalics: 'Helvetica-BoldOblique',
      },
    });
    // Permitir solo las fuentes estándar de PDFKit; bloquear archivos y URLs externas.
    const standardFonts = new Set([
      'Helvetica',
      'Helvetica-Bold',
      'Helvetica-Oblique',
      'Helvetica-BoldOblique',
    ]);
    pdfMake.setLocalAccessPolicy((file: string) => standardFonts.has(file));
    pdfMake.setUrlAccessPolicy(() => false);
    this.fontsReady = true;
  }

  private static baseHeader(companyName: string, _ruc: string) {
    return [
      {
        text: String(companyName || '').toUpperCase(),
        fontSize: 13,
        bold: true,
        alignment: 'center',
        color: '#1E2A3C',
        margin: [0, 2, 0, 14],
      },
    ];
  }

  private static signature(name: string, role: string) {
    return {
      stack: [
        { text: '_______________________________', alignment: 'center' },
        { text: name || '', bold: true, alignment: 'center', fontSize: 9 },
        { text: role, alignment: 'center', fontSize: 8, color: '#6B7280' },
      ],
      margin: [0, 30, 0, 10],
    };
  }

  private static async render(docDefinition: any): Promise<Buffer> {
    this.ensureFonts();
    const pdfDoc = pdfMake.createPdf(docDefinition);
    return pdfDoc.getBuffer();
  }

  private static baseDoc(content: any[]): any {
    return {
      defaultStyle: {
        font: 'Helvetica',
        fontSize: 10,
        lineHeight: 1.25,
      },
      content,
      pageMargins: [45, 45, 45, 45],
    };
  }

  public static async generateDocument(
    type: SuperciasDocumentType,
    data: SuperciasFormData,
  ): Promise<Buffer> {
    if (type === 'NOTAS') return this.generateNotasEstadosFinancieros(data);
    if (type === 'ACTA') return this.generateActaAsamblea(data);
    return this.generateInformeGerente(data);
  }

  // ─────────────────────────────────────────────────────────────
  // 1. INFORME DEL GERENTE
  // ─────────────────────────────────────────────────────────────
  public static async generateInformeGerente(data: SuperciasFormData): Promise<Buffer> {
    const result = getResultLabel(data);
    const resultText =
      result.noun === 'pérdida'
        ? `Por el trabajo realizado en el presente periodo, la compañía ha generado pérdidas, cuyos saldos se ven reflejados en los Estados Financieros de la compañía a ser presentados en la Asamblea General de Accionistas.`
        : `Por el trabajo realizado en el presente periodo, la compañía ha generado utilidades por un valor de $${formatMoney(result.amount)} USD, cuyos saldos se ven reflejados en los Estados Financieros de la compañía a ser presentados en la Asamblea General de Accionistas.`;

    const constitutionLine = [
      data.fechaConstitucion ? `La compañía fue inscrita el ${formatDateLong(data.fechaConstitucion)}` : null,
      data.ciudadConstitucion || data.city
        ? `en la ciudad de ${data.ciudadConstitucion || data.city}`
        : null,
      data.expediente ? `con número de expediente ${data.expediente}` : null,
    ].filter(Boolean).join(', ');

    const objeto = String(data.objetoSocial || '').trim();

    const content: any[] = [
      {
        text: 'INFORME DE LA ADMINISTRACIÓN A LOS SOCIOS DE LA COMPAÑÍA',
        fontSize: 11,
        bold: true,
        alignment: 'center',
        color: '#1E2A3C',
        margin: [0, 0, 0, 4],
      },
      ...this.baseHeader(data.companyName, data.ruc),
      { text: 'Señores Accionistas', bold: true, margin: [0, 0, 0, 8] },
      { text: 'De mi consideración:', margin: [0, 0, 0, 10] },
      {
        text:
          `Cumpliendo con las disposiciones de la Ley de Compañías, en mi calidad de Gerente General pongo a su consideración el informe de la Gestión realizada por la Administración de la compañía ${data.companyName} durante el ejercicio económico del año ${data.year}.`,
        alignment: 'justify',
        margin: [0, 0, 0, 10],
      },
      { text: resultText, alignment: 'justify', margin: [0, 0, 0, 10] },
      ...(constitutionLine
        ? [{ text: `${constitutionLine}.`, alignment: 'justify', margin: [0, 0, 0, 10] }]
        : []),
      ...(objeto
        ? [
            {
              text: `El objeto Social de la Compañía es: ${objeto}`,
              alignment: 'justify',
              margin: [0, 0, 0, 12],
            },
          ]
        : []),
      {
        text:
          'Sin más que informar y agradeciéndoles la confianza que tuvieron al designarme como gerente de la compañía, me reitero a su entera disposición para aportarles cualquier información adicional que ustedes consideren necesaria en relación con el informe que ahora someto a su consideración.',
        alignment: 'justify',
        margin: [0, 0, 0, 10],
      },
      { text: 'Atentamente,', margin: [0, 10, 0, 0] },
      this.signature(data.gerenteName, 'GERENTE GENERAL'),
    ];

    return this.render(this.baseDoc(content));
  }

  // ─────────────────────────────────────────────────────────────
  // 2. NOTAS A LOS ESTADOS FINANCIEROS
  // ─────────────────────────────────────────────────────────────
  public static async generateNotasEstadosFinancieros(data: SuperciasFormData): Promise<Buffer> {
    const accounts =
      Array.isArray(data.accounts) && data.accounts.length > 0
        ? data.accounts
        : defaultAccounts(data);

    const content: any[] = [
      ...this.baseHeader(data.companyName, data.ruc),
      {
        text: 'NOTAS A LOS ESTADOS FINANCIEROS',
        fontSize: 12,
        bold: true,
        alignment: 'center',
        color: '#1E80C1',
        margin: [0, 0, 0, 4],
      },
      {
        text: `Por el Ejercicio cerrado al 31 de diciembre de ${data.year}`,
        fontSize: 10,
        alignment: 'center',
        color: '#6B7280',
        margin: [0, 0, 0, 18],
      },
    ];

    accounts.forEach((account, index) => {
      const amount = Number(account.amount || 0);
      const detail = account.detail || account.name;
      content.push({
        text: `${index + 1}. ${String(account.name || '').toUpperCase()}`,
        fontSize: 10,
        bold: true,
        color: '#1E80C1',
        margin: [0, index === 0 ? 0 : 12, 0, 4],
      });
      content.push({
        text: `Al 31 de diciembre de ${data.year}, el saldo de la cuenta ${account.name} se formaba de la siguiente manera:`,
        alignment: 'justify',
        margin: [0, 0, 0, 6],
      });
      content.push({
        table: {
          widths: ['*', 90],
          body: [
            [
              { text: 'Detalle', bold: true, fillColor: '#EAF2FA', fontSize: 9 },
              { text: String(data.year), bold: true, alignment: 'right', fillColor: '#EAF2FA', fontSize: 9 },
            ],
            [
              { text: detail, fontSize: 9 },
              { text: formatMoney(amount), alignment: 'right', fontSize: 9 },
            ],
            [
              { text: `Total ${String(account.name || '').toUpperCase()}`, bold: true, fontSize: 9 },
              { text: formatMoney(amount), alignment: 'right', bold: true, fontSize: 9 },
            ],
          ],
        },
        layout: 'lightHorizontalLines',
        margin: [0, 0, 0, 4],
      });
      content.push({
        text: `(${index + 1}) ${
          account.note ||
          `El saldo de la cuenta ${account.name} corresponde a los valores registrados por la compañía al cierre del ejercicio.`
        }`,
        fontSize: 9,
        italics: true,
        alignment: 'justify',
        margin: [0, 0, 0, 6],
      });
    });

    content.push(
      this.signature(data.accountantName || data.gerenteName, 'CONTADOR GENERAL'),
    );

    return this.render(this.baseDoc(content));
  }

  // ─────────────────────────────────────────────────────────────
  // 3. ACTA DE ASAMBLEA / JUNTA GENERAL
  // ─────────────────────────────────────────────────────────────
  public static async generateActaAsamblea(data: SuperciasFormData): Promise<Buffer> {
    const partners =
      Array.isArray(data.partners) && data.partners.length > 0
        ? data.partners
        : [{ name: data.gerenteName, percentage: 100 }];
    const agenda =
      Array.isArray(data.agenda) && data.agenda.length > 0
        ? data.agenda
        : defaultAgenda(data);
    const resolutions =
      Array.isArray(data.resolutions) && data.resolutions.length > 0
        ? data.resolutions
        : data.tipoActa === 'DISOLUCION'
          ? []
          : defaultResolutions(data);

    const city = data.city || 'Loja';
    const province = data.province || 'Loja';
    const address = data.address?.trim();
    const place = address
      ? `en las oficinas de la sociedad, ubicadas en ${address}`
      : 'en las oficinas de la sociedad';
    const actaDate = formatDateLong(data.actaDate);
    const horaInicio = formatTime(data.horaInicio || '10:00');
    const horaFin = formatTime(data.horaFin || '10:30');
    const president = data.presidenteName || partners[0]?.name || data.gerenteName;
    const secretary = data.secretaryName || data.gerenteName;
    const partnerNames = partners.map((p) => p.name).filter(Boolean).join(', ');
    const isSinglePartner = partners.length === 1;
    const timePrefix = horaInicio ? `, siendo las ${horaInicio}` : '';

    const opening = isSinglePartner
      ? `En la ciudad de ${city}, provincia de ${province}, ${place}, a los ${actaDate}${timePrefix} se reúne el señor(a) ${partnerNames}, titular del 100% del capital suscrito y pagado y por lo tanto accionista único de la sociedad ${data.companyName}, actúa como Presidente(a) ${president} y como secretario(a) de la asamblea el gerente ${secretary}.`
      : `En la ciudad de ${city}, provincia de ${province}, ${place}, a los ${actaDate}${timePrefix} se reúnen los señores accionistas ${partnerNames}, quienes representan el 100% del capital suscrito y pagado de la sociedad ${data.companyName}; actúa como Presidente(a) ${president} y como secretario(a) de la asamblea el gerente ${secretary}.`;

    const content: any[] = [
      {
        text: `ACTA DE ASAMBLEA GENERAL EXTRAORDINARIA Y UNIVERSAL DE LA SOCIEDAD ${String(
          data.companyName || '',
        ).toUpperCase()}`,
        fontSize: 11,
        bold: true,
        alignment: 'center',
        color: '#1E2A3C',
        margin: [0, 0, 0, 14],
      },
      { text: opening, alignment: 'justify', margin: [0, 0, 0, 10] },
      {
        text:
          data.tipoActa === 'DISOLUCION'
            ? 'En virtud de lo dispuesto en el inciso noveno del artículo 236 de la Ley de Compañías y artículo 21 del Reglamento sobre Juntas Generales o Asamblea General de Socios y Accionistas de la compañía Sociedades por Acciones Simplificadas, el Presidente declara la asamblea instalada y pide que por secretaría se dé lectura al orden del día:'
            : 'En virtud de lo dispuesto en la Ley de Compañías y su Reglamento, el Presidente declara la asamblea instalada y pide que por secretaría se dé lectura al orden del día:',
        alignment: 'justify',
        margin: [0, 0, 0, 6],
      },
      {
        ol: agenda.map((item) => ({ text: item, margin: [0, 0, 0, 3] })),
        margin: [0, 0, 0, 10],
      },
      {
        text: 'Aprobado el orden del día, se procede al desarrollo de cada uno de los puntos:',
        alignment: 'justify',
        margin: [0, 0, 0, 6],
      },
      ...(String(data.actaBody || '').trim()
        ? String(data.actaBody)
            .split(/\n{2,}/)
            .map((paragraph) => paragraph.trim())
            .filter(Boolean)
            .map((paragraph) => ({
              text: paragraph,
              alignment: 'justify',
              margin: [0, 0, 0, 8],
            }))
        : []),
      ...(resolutions.length > 0
        ? [
            {
              text: 'RESOLUCIONES',
              bold: true,
              fontSize: 10,
              color: '#1E80C1',
              margin: [0, 0, 0, 4],
            },
            {
              ol: resolutions.map((item) => ({ text: item, margin: [0, 0, 0, 3] })),
              margin: [0, 0, 0, 10],
            },
          ]
        : []),
      {
        text:
          'Una vez que se han conocido y tratado los puntos del orden del día, el presidente solicita que se conceda un receso para la redacción de la presente acta. Transcurridos 20 minutos, se reinstala la asamblea y por secretaría se procede a dar lectura al texto del acta.',
        alignment: 'justify',
        margin: [0, 0, 0, 8],
      },
      {
        text: `Siendo las ${horaFin}, se da por concluida la asamblea y el accionista la aprueba en su totalidad.`,
        alignment: 'justify',
        margin: [0, 0, 0, 10],
      },
      {
        columns: [
          this.signature(
            secretary,
            data.tipoActa === 'DISOLUCION' ? 'ACCIONISTA – SECRETARIO(A)' : 'SECRETARIO(A)',
          ),
          this.signature(
            president,
            data.tipoActa === 'DISOLUCION' ? 'PRESIDENTE AD-HOC' : 'PRESIDENTE(A)',
          ),
        ],
      },
    ];

    return this.render(this.baseDoc(content));
  }

  /**
   * Compatibilidad con la ruta anterior: devuelve un paquete único con el Acta.
   * La ruta nueva usa `generateDocument()` para entregar 3 PDFs separados.
   */
  public static async generateSuperciasReports(data: SuperciasFormData): Promise<Buffer> {
    return this.generateActaAsamblea(data);
  }
}
