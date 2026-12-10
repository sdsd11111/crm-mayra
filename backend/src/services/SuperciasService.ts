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
  cedula?: string;
  percentage?: number;
  capital?: number;
  shares?: number;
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

    // Acta de Asamblea Universal y Ordinaria (aprobación anual de EEFF).
    // Es la plantilla que Mayra usa normalmente para Supercias.
    if (data.tipoActa !== 'DISOLUCION') {
      return this.generateAnnualActa(
        data,
        partners,
        city,
        province,
        address,
        actaDate,
        horaInicio,
        horaFin,
        president,
        secretary,
      );
    }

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

  private static normalizePersonName(value?: string): string {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .sort()
      .join(' ');
  }

  private static formatPercent(value?: number): string {
    const n = Number(value || 0);
    return `${Number.isInteger(n) ? n : n.toFixed(2)}%`;
  }

  private static partnerTable(partners: SuperciasPartner[]) {
    const totalPct = partners.reduce((sum, p) => sum + Number(p.percentage || 0), 0);
    const totalCapital = partners.reduce((sum, p) => sum + Number(p.capital || 0), 0);
    const totalShares = partners.reduce((sum, p) => sum + Number(p.shares || 0), 0);
    const headerStyle = { bold: true, fontSize: 8, fillColor: '#EEF3FA' };
    const body: any[] = [
      [
        { text: 'Accionista', ...headerStyle },
        { text: 'Cédula', ...headerStyle },
        { text: '% Participación', ...headerStyle, alignment: 'center' },
        { text: 'Capital Suscrito y Pagado', ...headerStyle, alignment: 'right' },
        { text: 'No. Acciones', ...headerStyle, alignment: 'right' },
      ],
      ...partners.map((partner) => [
        { text: partner.name || '', fontSize: 8 },
        { text: partner.cedula || '', fontSize: 8 },
        { text: this.formatPercent(partner.percentage), fontSize: 8, alignment: 'center' },
        { text: formatMoney(partner.capital), fontSize: 8, alignment: 'right' },
        { text: Number(partner.shares || 0).toLocaleString('es-EC'), fontSize: 8, alignment: 'right' },
      ]),
      [
        { text: 'TOTAL', bold: true, fontSize: 8, colSpan: 2 },
        {},
        { text: this.formatPercent(totalPct), bold: true, fontSize: 8, alignment: 'center' },
        { text: formatMoney(totalCapital), bold: true, fontSize: 8, alignment: 'right' },
        { text: totalShares.toLocaleString('es-EC'), bold: true, fontSize: 8, alignment: 'right' },
      ],
    ];

    return {
      table: {
        headerRows: 1,
        widths: ['*', 72, 64, 96, 64],
        body,
      },
      layout: 'lightHorizontalLines',
      margin: [0, 0, 0, 12],
    };
  }

  /**
   * Acta de Asamblea Universal y Ordinaria para aprobación anual de EEFF.
   * Replica la estructura del acta de PASCAL TECH enviada por Mayra:
   * cuadro de accionistas, 4 puntos fijos, desarrollo y firmas de todos.
   */
  private static async generateAnnualActa(
    data: SuperciasFormData,
    partners: SuperciasPartner[],
    city: string,
    province: string,
    address: string | undefined,
    actaDate: string,
    horaInicio: string,
    horaFin: string,
    president: string,
    secretary: string,
  ): Promise<Buffer> {
    const year = data.year;
    const annualAgenda =
      Array.isArray(data.agenda) && data.agenda.length > 0
        ? data.agenda
        : [
            `Conocer y resolver sobre el Informe del Gerente General por el ejercicio económico ${year}.`,
            `Conocer y resolver sobre el conjunto completo de los Estados Financieros del ejercicio económico ${year}.`,
            'Resolver sobre la Distribución de beneficios sociales.',
            'Clausura de la Sesión.',
          ];

    const result = getResultLabel(data);
    const defaultBody = [
      `1. El informe presentado por el Gerente General de la Compañía por el periodo económico ${year} y lo aprueba en su totalidad.`,
      `2. Pasa a conocer los estados financieros cortados al 31 de diciembre del ${year} los cuales los aprueba en su totalidad.`,
      result.noun === 'pérdida' || result.amount === 0
        ? `3. Al no haberse obtenido utilidades en el ejercicio Fiscal ${year}, no se puede realizar distribución de las mismas.`
        : `3. La Asamblea conoce y resuelve sobre la distribución de las utilidades del ejercicio fiscal ${year}, conforme a lo aprobado por los accionistas.`,
    ];
    const bodyParagraphs = String(data.actaBody || '').trim()
      ? String(data.actaBody).split(/\n{2,}/)
      : defaultBody;

    const office = address?.trim()
      ? `la oficina de la compañía ubicada en ${address.trim()}`
      : 'las oficinas de la compañía';

    // Orden de firmas como en el acta modelo: presidente, secretario y demás accionistas.
    const presidentKey = this.normalizePersonName(president);
    const secretaryKey = this.normalizePersonName(secretary);
    const byName = new Map(partners.map((p) => [this.normalizePersonName(p.name), p]));
    const ordered: SuperciasPartner[] = [];
    const presidentPartner = byName.get(presidentKey);
    if (presidentPartner) ordered.push(presidentPartner);
    else if (president.trim()) ordered.push({ name: president });
    const secretaryPartner = byName.get(secretaryKey);
    if (secretaryPartner && !ordered.includes(secretaryPartner)) ordered.push(secretaryPartner);
    else if (!secretaryPartner && secretary.trim()) ordered.push({ name: secretary });
    for (const partner of partners) {
      if (!ordered.includes(partner)) ordered.push(partner);
    }

    const signatures = ordered.map((partner) => {
      const key = this.normalizePersonName(partner.name);
      const role =
        key === presidentKey
          ? 'ACCIONISTA PRESIDENTE'
          : key === secretaryKey
            ? 'ACCIONISTA SECRETARIO'
            : 'ACCIONISTA FUNDADOR';
      return this.signature(partner.name, role);
    });
    const left = signatures.filter((_, index) => index % 2 === 0);
    const right = signatures.filter((_, index) => index % 2 === 1);

    const content: any[] = [
      {
        text: `ACTA DE ASAMBLEA UNIVERSAL Y ORDINARIA DE LA COMPAÑÍA ${String(data.companyName || '').toUpperCase()}`,
        fontSize: 11,
        bold: true,
        alignment: 'center',
        color: '#1E2A3C',
        margin: [0, 0, 0, 14],
      },
      {
        text: `En la provincia de ${province}, en la ciudad de ${city}, a los ${actaDate}, siendo las ${horaInicio}; en ${office}, se encuentran presentes los siguientes accionistas de la compañía ${data.companyName}:`,
        alignment: 'justify',
        margin: [0, 0, 0, 8],
      },
      this.partnerTable(partners),
      {
        text: 'Los accionistas comparecen por sus propios y personales derechos y se constituye la Asamblea de Accionistas.',
        alignment: 'justify',
        margin: [0, 0, 0, 8],
      },
      {
        text: `El Sr./Sra. ${president}, actúa como presidente, mientras que el/la ${secretary}, actúa como secretario(a).`,
        alignment: 'justify',
        margin: [0, 0, 0, 8],
      },
      {
        text: `Presidencia solicita a secretaría que certifique la hora y el quórum con el que se instala esta Asamblea, frente a la cual la secretaría manifiesta que son las ${horaInicio} y que se encuentra la totalidad del capital pagado que representa el 100% de las acciones, por lo que se resuelve por unanimidad instalarse la Asamblea Universal y Ordinaria según lo señalado por el Art. 34 del Reglamento de las Sociedades por Acciones Simplificadas, para conocer los puntos del orden del día:`,
        alignment: 'justify',
        margin: [0, 0, 0, 8],
      },
      {
        ol: annualAgenda.map((item) => ({ text: item, margin: [0, 0, 0, 3] })),
        margin: [0, 0, 0, 10],
      },
      {
        text: 'Habiéndose constatado la instalación de esta Asamblea con el quórum necesario, la secretaría informa a los intervinientes que se identifiquen cada vez que toman la palabra.',
        alignment: 'justify',
        margin: [0, 0, 0, 8],
      },
      {
        text: `El presidente declara instalada la Asamblea a las ${horaInicio} y solicita a la secretaría se dé lectura de la Orden del Día, por lo que los asistentes expresan su conformidad y se procede al desarrollo de los siguientes puntos:`,
        alignment: 'justify',
        margin: [0, 0, 0, 8],
      },
      ...bodyParagraphs.map((paragraph) => ({
        text: paragraph.trim(),
        alignment: 'justify',
        margin: [0, 0, 0, 8],
      })),
      {
        text: 'Habiéndose tratado todos los puntos del orden del día el presidente de la asamblea dispone un receso de 20 minutos para la elaboración del acta.',
        alignment: 'justify',
        margin: [0, 0, 0, 8],
      },
      {
        text: `Se reinstala la asamblea y se procede con la lectura del acta, la cual, por estar de acuerdo en su contenido, los accionistas proceden a aprobarla en su totalidad. Siendo las ${horaFin}, el presidente de la asamblea procede a clausurarla, para lo cual como constancia firma con el secretario.`,
        alignment: 'justify',
        margin: [0, 0, 0, 8],
      },
      {
        text: 'A continuación, se aprueba por unanimidad el punto del orden del día.',
        alignment: 'justify',
        margin: [0, 0, 0, 16],
      },
      {
        columns: [
          { width: '*', stack: left },
          { width: '*', stack: right },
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
