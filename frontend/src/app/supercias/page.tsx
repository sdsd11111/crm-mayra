// frontend/src/app/supercias/page.tsx
'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import Navbar from '@/components/Navbar';
import {
  FileText,
  Download,
  DollarSign,
  User,
  Search,
  Plus,
  X,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ListChecks,
  Users,
  Landmark,
  Eye,
  RefreshCw,
  Save,
  Maximize2,
  Minimize2,
} from 'lucide-react';

interface TaxpayerOption {
  id: number;
  razonSocial: string;
  ruc?: string | null;
  regimen?: string;
  email?: string | null;
}

interface ClientOption {
  id: number;
  fullName: string;
  whatsappPhone?: string;
  taxpayers?: TaxpayerOption[];
}

interface ChartAccount {
  id: number;
  code: string;
  name: string;
  accountType: string | null;
  groupName: string | null;
  level: number;
  parentCode: string | null;
  sortOrder: number;
}

interface SelectedAccount {
  code: string;
  name: string;
  detail: string;
  amount: string;
  note: string;
}

type DocType = 'INFORME' | 'NOTAS' | 'ACTA';

const TABS: { id: DocType; label: string; short: string }[] = [
  { id: 'INFORME', label: 'Informe de Gerente', short: 'Informe' },
  { id: 'NOTAS', label: 'Notas a los Estados Financieros', short: 'Notas' },
  { id: 'ACTA', label: 'Acta de Asamblea', short: 'Acta' },
];

const GROUP_ORDER = ['ACTIVO', 'PASIVO', 'PATRIMONIO', 'INGRESOS', 'COSTOS Y GASTOS'];
const GROUP_LABEL: Record<string, string> = {
  ACTIVO: 'Activo',
  PASIVO: 'Pasivo',
  PATRIMONIO: 'Patrimonio',
  INGRESOS: 'Ingresos',
  'COSTOS Y GASTOS': 'Costos y Gastos',
};

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const MONTHS_ES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

function formatDateEs(value?: string | null): string {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(value || '');
  return `${Number(match[3])} de ${MONTHS_ES[Number(match[2]) - 1] || 'diciembre'} de ${match[1]}`;
}

const inputClass =
  'w-full px-3 py-2.5 rounded-xl border border-gray-200 text-xs focus:ring-1 focus:ring-[#166BA3] focus:outline-none bg-white';
const labelClass = 'block text-[11px] font-semibold text-gray-700 mb-1';

/**
 * Textarea con botón "Expandir" que abre un editor grande tipo modal.
 * Sirve para revisar y editar textos largos (orden del día, resoluciones,
 * detalle del acta) sin perder el contexto de la pantalla.
 */
function ExpandableTextarea({
  label,
  value,
  onChange,
  rows = 5,
  placeholder,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  placeholder?: string;
  hint?: string;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <label className={`${labelClass} mb-0`}>{label}</label>
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="text-[10px] font-semibold text-[#166BA3] hover:underline flex items-center gap-1 shrink-0"
          title="Abrir editor grande"
        >
          <Maximize2 size={11} /> Expandir
        </button>
      </div>

      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={rows}
        placeholder={placeholder}
        className={`${inputClass} resize-y mt-1`}
      />

      {hint && <p className="text-[10px] text-slate-400 mt-1">{hint}</p>}

      {expanded && (
        <div className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl h-[88vh] flex flex-col overflow-hidden border border-slate-200">
            <div className="flex items-center justify-between gap-3 p-4 border-b border-slate-200">
              <div className="flex items-center gap-2 min-w-0">
                <FileText size={16} className="text-[#166BA3] shrink-0" />
                <h3 className="text-sm font-bold text-[#1E2A3C] truncate">{label}</h3>
              </div>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="shrink-0 px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold flex items-center gap-1.5"
              >
                <Minimize2 size={14} /> Minimizar
              </button>
            </div>

            <textarea
              value={value}
              onChange={(e) => onChange(e.target.value)}
              placeholder={placeholder}
              autoFocus
              className="flex-1 w-full p-4 text-sm leading-relaxed resize-none focus:outline-none font-sans"
            />

            <div className="p-3 border-t border-slate-200 flex items-center justify-between gap-3">
              <span className="text-[10px] text-slate-400">
                Los cambios se guardan automáticamente en el formulario.
              </span>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="px-4 py-2 rounded-xl bg-[#166BA3] text-white text-xs font-bold hover:bg-[#135887]"
              >
                Listo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SuperciasView() {
  const { token, isAuthenticated, isLoading: authLoading } = useAuth();
  const router = useRouter();

  const [clients, setClients] = useState<ClientOption[]>([]);
  const [planAccounts, setPlanAccounts] = useState<ChartAccount[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [clientSearch, setClientSearch] = useState('');
  const [clientDropdownOpen, setClientDropdownOpen] = useState(false);
  const [clientId, setClientId] = useState('');
  const [taxpayerId, setTaxpayerId] = useState('');

  const [activeTab, setActiveTab] = useState<DocType>('INFORME');

  const [year, setYear] = useState(String(new Date().getFullYear() - 1));
  const [companyName, setCompanyName] = useState('');
  const [ruc, setRuc] = useState('');
  const [city, setCity] = useState('Loja');
  const [ciudadConstitucion, setCiudadConstitucion] = useState('');
  const [province, setProvince] = useState('Loja');
  const [address, setAddress] = useState('');
  const [actaDate, setActaDate] = useState(todayISO());
  // La plantilla principal es el Acta de Asamblea Universal y Ordinaria
  // (aprobación anual de EEFF). La disolución queda como opción secundaria.
  const [tipoActa, setTipoActa] = useState<'APROBACION' | 'DISOLUCION'>('APROBACION');
  const [horaInicio, setHoraInicio] = useState('10:00');
  const [horaFin, setHoraFin] = useState('10:30');
  const [fechaCorte, setFechaCorte] = useState(todayISO());

  const [capital, setCapital] = useState('0.00');
  const [bancos, setBancos] = useState('0.00');
  const [utilidadPerdida, setUtilidadPerdida] = useState('0.00');
  const [resultado, setResultado] = useState<'UTILIDAD' | 'PERDIDA'>('PERDIDA');

  const [gerenteName, setGerenteName] = useState('');
  const [presidenteName, setPresidenteName] = useState('');
  const [secretaryName, setSecretaryName] = useState('');
  const [accountantName, setAccountantName] = useState('Lcdo. Edison Chela Caluña');

  const [objetoSocial, setObjetoSocial] = useState('');
  const [fechaConstitucion, setFechaConstitucion] = useState('');
  const [expediente, setExpediente] = useState('');

  const [partners, setPartners] = useState<
    { name: string; cedula: string; percentage: string; capital: string; shares: string }[]
  >([{ name: '', cedula: '', percentage: '100', capital: '', shares: '' }]);
  const [agendaText, setAgendaText] = useState('');
  const [resolutionsText, setResolutionsText] = useState('');
  const [actaBodyText, setActaBodyText] = useState('');

  const [accountSearch, setAccountSearch] = useState('');
  const [selectedAccounts, setSelectedAccounts] = useState<Record<string, SelectedAccount>>({});

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewNonce, setPreviewNonce] = useState(0);
  const loadedRecordKeyRef = useRef('');

  const [generating, setGenerating] = useState<DocType | null>(null);
  const [savingBoveda, setSavingBoveda] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okMessage, setOkMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) router.replace('/login');
  }, [authLoading, isAuthenticated, router]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;

    const load = async () => {
      setLoadingData(true);
      setLoadError(null);
      try {
        const [clientsRes, planRes] = await Promise.all([
          fetch('/api/clients', { headers: { Authorization: `Bearer ${token}` } }),
          fetch('/api/supercias/plan-cuentas', { headers: { Authorization: `Bearer ${token}` } }),
        ]);

        const clientsData = await clientsRes.json();
        const planData = await planRes.json();

        if (!cancelled) {
          if (clientsRes.ok && clientsData.success) setClients(clientsData.data || []);
          else setLoadError(clientsData.message || 'No se pudieron cargar los clientes.');

          if (planRes.ok && planData.success) setPlanAccounts(planData.data || []);
          else setLoadError((prev) => prev || planData.message || 'No se pudo cargar el Plan de Cuentas.');
        }
      } catch (err: any) {
        if (!cancelled) setLoadError(err.message || 'Error cargando datos.');
      } finally {
        if (!cancelled) setLoadingData(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const selectedClient = useMemo(
    () => clients.find((c) => String(c.id) === clientId) || null,
    [clients, clientId],
  );

  const taxpayers = selectedClient?.taxpayers || [];

  const selectedTaxpayer = useMemo(
    () => taxpayers.find((t) => String(t.id) === taxpayerId) || null,
    [taxpayers, taxpayerId],
  );

  useEffect(() => {
    if (!selectedTaxpayer) return;
    setCompanyName(selectedTaxpayer.razonSocial || '');
    setRuc(selectedTaxpayer.ruc || '');
  }, [selectedTaxpayer]);

  // Si ya existe un SuperciasRecord para esa compañía/año, autocompletar todo.
  useEffect(() => {
    if (!token || !taxpayerId || !year) return;

    const key = `${taxpayerId}-${year}`;
    if (loadedRecordKeyRef.current === key) return;
    loadedRecordKeyRef.current = key;

    let cancelled = false;
    (async () => {
      try {
        const [companyRes, recordRes] = await Promise.all([
          fetch(
            `/api/supercias/company-data?taxpayerId=${encodeURIComponent(taxpayerId)}`,
            { headers: { Authorization: `Bearer ${token}` } },
          ),
          fetch(
            `/api/supercias/record?taxpayerId=${encodeURIComponent(taxpayerId)}&year=${encodeURIComponent(year)}`,
            { headers: { Authorization: `Bearer ${token}` } },
          ),
        ]);

        const companyData = (await companyRes.json())?.data;
        const record = (await recordRes.json())?.data;
        if (cancelled) return;

        // Datos permanentes de la compañía (aplican a cualquier año).
        if (companyData) {
          setObjetoSocial(companyData.objetoSocial || '');
          setFechaConstitucion(
            companyData.fechaConstitucion
              ? String(companyData.fechaConstitucion).slice(0, 10)
              : '',
          );
          setExpediente(companyData.expediente || '');
          setCiudadConstitucion(companyData.ciudadConstitucion || '');
          if (companyData.ciudad) setCity(companyData.ciudad);
          if (companyData.provincia) setProvince(companyData.provincia);
          if (companyData.direccion) setAddress(companyData.direccion);
          if (companyData.presidenteName) setPresidenteName(companyData.presidenteName);
          if (companyData.secretarioName) setSecretaryName(companyData.secretarioName);
          if (Array.isArray(companyData.socios) && companyData.socios.length > 0) {
            setPartners(
              companyData.socios.map((p: any) => ({
                name: String(p?.name || ''),
                cedula: String(p?.cedula || ''),
                percentage: p?.percentage != null ? String(p.percentage) : '',
                capital: p?.capital != null ? String(p.capital) : '',
                shares: p?.shares != null ? String(p.shares) : '',
              })),
            );
          }
        }

        if (!record) return;

        if (record.companyName) setCompanyName(record.companyName);
        if (record.ruc) setRuc(record.ruc);
        if (record.city) setCity(record.city);
        if (record.province) setProvince(record.province);
        if (record.address) setAddress(record.address);
        if (record.actaDate) setActaDate(String(record.actaDate).slice(0, 10));
        if (record.tipoActa === 'APROBACION' || record.tipoActa === 'DISOLUCION') {
          setTipoActa(record.tipoActa);
        }
        if (record.horaInicio) setHoraInicio(record.horaInicio);
        if (record.horaFin) setHoraFin(record.horaFin);
        if (record.fechaCorte) setFechaCorte(String(record.fechaCorte).slice(0, 10));
        if (record.capital != null) setCapital(String(record.capital));
        if (record.bancos != null) setBancos(String(record.bancos));
        if (record.utilidadPerdida != null) setUtilidadPerdida(String(record.utilidadPerdida));
        if (record.resultado === 'UTILIDAD' || record.resultado === 'PERDIDA') {
          setResultado(record.resultado);
        }
        if (record.gerenteName) setGerenteName(record.gerenteName);
        if (record.presidenteName) setPresidenteName(record.presidenteName);
        if (record.secretaryName) setSecretaryName(record.secretaryName);
        if (record.objetoSocial != null) setObjetoSocial(record.objetoSocial);
        if (record.fechaConstitucion) {
          setFechaConstitucion(String(record.fechaConstitucion).slice(0, 10));
        }
        if (record.expediente) setExpediente(record.expediente);
        if (record.actaBody) setActaBodyText(record.actaBody);

        if (Array.isArray(record.socios) && record.socios.length > 0) {
          setPartners(
            record.socios.map((p: any) => ({
              name: String(p?.name || ''),
              cedula: String(p?.cedula || ''),
              percentage: p?.percentage != null ? String(p.percentage) : '',
              capital: p?.capital != null ? String(p.capital) : '',
              shares: p?.shares != null ? String(p.shares) : '',
            })),
          );
        }

        if (Array.isArray(record.agenda) && record.agenda.length > 0) {
          setAgendaText(record.agenda.map((a: any) => String(a)).join('\n'));
        }

        if (Array.isArray(record.resoluciones) && record.resoluciones.length > 0) {
          setResolutionsText(record.resoluciones.map((r: any) => String(r)).join('\n'));
        }

        if (Array.isArray(record.notasCuentas) && record.notasCuentas.length > 0) {
          const nextAccounts: Record<string, SelectedAccount> = {};
          for (const account of record.notasCuentas as any[]) {
            if (!account) continue;
            const code = String(account.code || account.name || '');
            if (!code) continue;
            nextAccounts[code] = {
              code,
              name: String(account.name || ''),
              detail: String(account.detail || account.name || ''),
              amount: account.amount != null ? String(account.amount) : '0.00',
              note: String(account.note || ''),
            };
          }
          setSelectedAccounts(nextAccounts);
        }
      } catch {
        loadedRecordKeyRef.current = '';
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [token, taxpayerId, year]);

  const filteredClients = useMemo(() => {
    const q = clientSearch.trim().toLowerCase();
    if (!q) return clients.slice(0, 8);
    return clients
      .filter((c) => {
        if (c.fullName.toLowerCase().includes(q)) return true;
        return (c.taxpayers || []).some(
          (t) =>
            t.razonSocial.toLowerCase().includes(q) ||
            String(t.ruc || '').toLowerCase().includes(q),
        );
      })
      .slice(0, 10);
  }, [clients, clientSearch]);

  const selectClient = (client: ClientOption) => {
    setClientId(String(client.id));
    setClientSearch(client.fullName);
    setClientDropdownOpen(false);
    const first = client.taxpayers?.[0];
    setTaxpayerId(first ? String(first.id) : '');
    setGerenteName(client.fullName || '');
    setPartners([
      { name: client.fullName || '', cedula: '', percentage: '100', capital: '', shares: '' },
    ]);
    setTipoActa('APROBACION');
    setSelectedAccounts({});
    setObjetoSocial('');
    setFechaConstitucion('');
    setExpediente('');
    setCiudadConstitucion('');
    setAgendaText('');
    setActaBodyText('');
    setResolutionsText('');
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  };

  const clearClient = () => {
    setClientId('');
    setClientSearch('');
    setTaxpayerId('');
    setCompanyName('');
    setRuc('');
    setObjetoSocial('');
    setFechaConstitucion('');
    setExpediente('');
    setCiudadConstitucion('');
    setAgendaText('');
    setActaBodyText('');
    setResolutionsText('');
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  };

  const selectedList = useMemo(
    () =>
      Object.values(selectedAccounts).sort((a, b) =>
        a.code.localeCompare(b.code, 'es', { numeric: true }),
      ),
    [selectedAccounts],
  );

  const groupedAccounts = useMemo(() => {
    const query = accountSearch.trim().toLowerCase();
    const leaves = planAccounts.filter((a) => a.accountType === 'M');
    const filtered = query
      ? leaves.filter(
          (a) =>
            a.name.toLowerCase().includes(query) ||
            a.code.toLowerCase().includes(query),
        )
      : leaves;

    const map = new Map<string, ChartAccount[]>();
    for (const account of filtered) {
      const group = account.groupName || 'OTROS';
      if (!map.has(group)) map.set(group, []);
      map.get(group)!.push(account);
    }
    return GROUP_ORDER.filter((g) => map.has(g)).map((g) => ({
      group: g,
      label: GROUP_LABEL[g] || g,
      accounts: map.get(g)!,
    }));
  }, [planAccounts, accountSearch]);

  const toggleAccount = (account: ChartAccount) => {
    setSelectedAccounts((prev) => {
      if (prev[account.code]) {
        const next = { ...prev };
        delete next[account.code];
        return next;
      }
      return {
        ...prev,
        [account.code]: {
          code: account.code,
          name: account.name,
          detail: account.name,
          amount: '0.00',
          note: '',
        },
      };
    });
  };

  const updateAccount = (code: string, field: keyof SelectedAccount, value: string) => {
    setSelectedAccounts((prev) => ({
      ...prev,
      [code]: { ...prev[code], [field]: value },
    }));
  };

  const buildPayload = () => ({
    taxpayerId: Number(taxpayerId) || undefined,
    year: Number(year),
    companyName: companyName.trim(),
    ruc: ruc.trim(),
    city,
    ciudadConstitucion,
    province,
    address,
    actaDate,
    tipoActa,
    horaInicio,
    horaFin,
    fechaCorte,
    capital: Number(capital) || 0,
    bancos: Number(bancos) || 0,
    utilidadPerdida: Number(utilidadPerdida) || 0,
    resultado,
    gerenteName: gerenteName.trim(),
    presidenteName: presidenteName.trim() || undefined,
    secretaryName: secretaryName.trim() || undefined,
    accountantName: accountantName.trim() || undefined,
    objetoSocial: objetoSocial.trim() || undefined,
    fechaConstitucion: fechaConstitucion || undefined,
    expediente: expediente.trim() || undefined,
    partners: partners
      .map((p) => ({
        name: p.name.trim(),
        cedula: p.cedula.trim() || undefined,
        percentage: Number(p.percentage) || 0,
        capital: Number(p.capital) || 0,
        shares: Number(p.shares) || 0,
      }))
      .filter((p) => p.name),
    agenda: agendaText.split('\n').map((s) => s.trim()).filter(Boolean),
    resolutions: resolutionsText.split('\n').map((s) => s.trim()).filter(Boolean),
    actaBody: actaBodyText.trim() || undefined,
    accounts: selectedList.map((a) => ({
      code: a.code,
      name: a.name,
      detail: a.detail?.trim() || a.name,
      amount: Number(a.amount) || 0,
      note: a.note.trim() || undefined,
    })),
  });

  const buildDisolucionTemplate = () => {
    const company = companyName.trim() || 'la sociedad';
    const partnerName = partners[0]?.name?.trim() || '';
    const partnerSentence = partnerName ? `El accionista único ${partnerName}` : 'El accionista único';
    const corte = formatDateEs(fechaCorte) || 'la fecha de corte';

    const agenda = [
      'Conocer y resolver sobre la decisión de disolver y liquidar la sociedad y solicitar a la Superintendencia de Compañías, Valores y Seguros que mediante resolución declare disuelta a la sociedad y disponga la cancelación de la inscripción de la sociedad en el Registro de Sociedades en un solo acto, mediante trámite de cancelación expedita.',
      'Conocer y resolver sobre la asignación al Representante Legal de las funciones de liquidador.',
      `Conocer y aprobar el balance final de operaciones de la sociedad con corte al ${corte} y el cuadro de distribución del haber social.`,
      'Autorizar al representante legal de la sociedad para que realice los trámites necesarios para el perfeccionamiento de las decisiones tomadas por el accionista único en esta asamblea, ante la Superintendencia de Compañías, Valores y Seguros.',
    ];

    const body = [
      '1. CONOCER Y RESOLVER SOBRE LA DECISIÓN DE DISOLVER Y LIQUIDAR LA SOCIEDAD Y SOLICITAR A LA SUPERINTENDENCIA DE COMPAÑÍAS, VALORES Y SEGUROS QUE MEDIANTE RESOLUCIÓN DECLARE DISUELTA A LA SOCIEDAD Y DISPONGA LA CANCELACIÓN DE LA INSCRIPCIÓN DE LA SOCIEDAD EN EL REGISTRO DE SOCIEDADES, EN UN SOLO ACTO, MEDIANTE TRÁMITE DE CANCELACIÓN EXPEDITA.',
      `En vista de que la sociedad no está realizando operaciones, y que sólo se han generado gastos, el accionista único aprueba el primer punto del orden del día y manifiesta que tiene la voluntad inequívoca de disolver, liquidar y cancelar la sociedad ${company} y de solicitar a la Superintendencia de Compañías, Valores y Seguros que mediante resolución declare disuelta la sociedad, ordene la adjudicación del haber social al accionista único en proporción a su participación en el capital, pues concuerda que se lleve a cabo dicho proceso mediante trámite de cancelación expedita, previsto en la Sección XII.7, artículo 414.18 de la Ley de Compañías.`,
      `${partnerSentence}, que conforma la totalidad del capital suscrito y pagado de la compañía, y en calidad de Representante Legal, para este efecto, ratifica inequívocamente, que la sociedad ${company}, no tiene obligaciones pendientes con terceras personas, naturales o jurídicas, públicas o privadas y que conocen que por expreso mandato de la Ley de Compañías, que serán solidaria e ilimitadamente responsable por las obligaciones de la sociedad que hubiere omitido reconocer.`,
      '2. CONOCER Y RESOLVER SOBRE LA ASIGNACIÓN AL REPRESENTANTE LEGAL DE LAS FUNCIONES DE LIQUIDADOR.',
      `${partnerSentence} resuelve que en calidad de representante legal se le asigne las funciones de liquidador de la sociedad.`,
      `3. CONOCER Y APROBAR EL BALANCE FINAL DE OPERACIONES DE LA SOCIEDAD CON CORTE AL ${corte.toUpperCase()} Y, EL CUADRO DE DISTRIBUCIÓN DEL HABER SOCIAL.`,
      `A fin de continuar con el desarrollo de la asamblea general, se pone a consideración del accionista para su aprobación el balance final de operaciones de la sociedad con corte al ${corte}, con el pasivo completamente saneado; además, del cuadro de distribución del haber social, para que lo pruebe y se ratifique la veracidad de la información contable.`,
      'El balance es leído por el accionista, quien, procede a aprobarlo, así como aprobar el cuadro de distribución del haber social. Así mismo, ratifica y declara bajo juramento, que la información proporcionada y la documentación de soporte presentada durante el proceso de cancelación expedita es veraz y auténtica y declara bajo juramento que el balance final de operaciones se encuentra respaldado en los respectivos libros sociales, asientos contables y estados financieros de la compañía.',
      '4. AUTORIZAR AL REPRESENTANTE LEGAL DE LA COMPAÑÍA PARA QUE REALICE LOS TRÁMITES NECESARIOS PARA EL PERFECCIONAMIENTO DE LAS DECISIONES TOMADAS POR EL ACCIONISTA ÚNICO EN ESTA ASAMBLEA ANTE LA SUPERINTENDENCIA DE COMPAÑÍAS, VALORES Y SEGUROS.',
      'En razón de lo aprobado por el accionista único en los puntos del orden del día anteriores, el accionista único resuelve que en calidad de representante legal realizará todo cuanto trámite sea necesario para el perfeccionamiento de lo aquí resuelto.',
    ].join('\n\n');

    return { agenda, body };
  };

  const buildAnnualTemplate = () => {
    const yearLabel = Number(year) || new Date().getFullYear() - 1;
    const isLoss = resultado === 'PERDIDA' || Number(utilidadPerdida) === 0;
    const agenda = [
      `Conocer y resolver sobre el Informe del Gerente General por el ejercicio económico ${yearLabel}.`,
      `Conocer y resolver sobre el conjunto completo de los Estados Financieros del ejercicio económico ${yearLabel}.`,
      'Resolver sobre la Distribución de beneficios sociales.',
      'Clausura de la Sesión.',
    ];
    const body = [
      `1. El informe presentado por el Gerente General de la Compañía por el periodo económico ${yearLabel} y lo aprueba en su totalidad.`,
      `2. Pasa a conocer los estados financieros cortados al 31 de diciembre del ${yearLabel} los cuales los aprueba en su totalidad.`,
      isLoss
        ? `3. Al no haberse obtenido utilidades en el ejercicio Fiscal ${yearLabel}, no se puede realizar distribución de las mismas.`
        : `3. La Asamblea conoce y resuelve sobre la distribución de las utilidades del ejercicio fiscal ${yearLabel}, conforme a lo aprobado por los accionistas.`,
    ].join('\n\n');
    return { agenda, body };
  };

  const regenerateActaTemplate = () => {
    const template = tipoActa === 'APROBACION' ? buildAnnualTemplate() : buildDisolucionTemplate();
    setAgendaText(template.agenda.join('\n'));
    setActaBodyText(template.body);
    setResolutionsText('');
  };

  const changeActaType = (next: 'APROBACION' | 'DISOLUCION') => {
    setTipoActa(next);
    const template = next === 'APROBACION' ? buildAnnualTemplate() : buildDisolucionTemplate();
    setAgendaText(template.agenda.join('\n'));
    setActaBodyText(template.body);
    setResolutionsText('');
    if (next === 'APROBACION') {
      setFechaCorte(`${Number(year) || new Date().getFullYear()}-12-31`);
    }
  };

  // Si el acta está vacía, cargar automáticamente la plantilla del tipo elegido.
  useEffect(() => {
    if (activeTab !== 'ACTA') return;
    if (!companyName.trim()) return;
    if (agendaText.trim() || actaBodyText.trim()) return;

    const template = tipoActa === 'APROBACION' ? buildAnnualTemplate() : buildDisolucionTemplate();
    setAgendaText(template.agenda.join('\n'));
    setActaBodyText(template.body);
    setResolutionsText('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, companyName, partners, fechaCorte, tipoActa, year, resultado, utilidadPerdida]);

  // El acta anual siempre corta al 31 de diciembre del año fiscal.
  useEffect(() => {
    if (tipoActa === 'APROBACION') {
      setFechaCorte(`${Number(year) || new Date().getFullYear()}-12-31`);
    }
  }, [tipoActa, year]);

  const canPreview = (type: DocType): boolean => {
    if (!taxpayerId) return false;
    if (!companyName.trim() || !ruc.trim() || !year) return false;
    if ((type === 'INFORME' || type === 'ACTA') && !gerenteName.trim()) return false;
    if (type === 'NOTAS' && selectedList.length === 0) return false;
    return true;
  };

  const validate = (type: DocType): string | null => {
    if (!taxpayerId) return 'Selecciona un cliente y una empresa/RUC.';
    if (!companyName.trim()) return 'Falta la razón social de la compañía.';
    if (!ruc.trim()) return 'Falta el RUC de la compañía.';
    if (!year || Number(year) < 2000) return 'El año fiscal no es válido.';
    if ((type === 'INFORME' || type === 'ACTA') && !gerenteName.trim()) {
      return 'Falta el nombre del gerente / representante legal.';
    }
    if (type === 'NOTAS' && selectedList.length === 0) {
      return 'Selecciona al menos una cuenta para las Notas a los Estados Financieros.';
    }
    return null;
  };

  const payloadKey = JSON.stringify(buildPayload());

  // Vista previa en vivo del PDF activo (con debounce).
  useEffect(() => {
    if (!token || !canPreview(activeTab)) {
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setPreviewError(null);
      setPreviewLoading(false);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;

    const timer = window.setTimeout(async () => {
      setPreviewLoading(true);
      setPreviewError(null);
      try {
        const res = await fetch('/api/supercias/generate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ type: activeTab, preview: true, ...buildPayload() }),
          signal: controller.signal,
        });

        if (cancelled) return;

        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.message || 'No se pudo generar la vista previa.');
        }

        const blob = await res.blob();
        if (cancelled) return;

        const url = URL.createObjectURL(blob);
        setPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
      } catch (err: any) {
        if (!cancelled && err?.name !== 'AbortError') {
          setPreviewError(err.message || 'No se pudo generar la vista previa.');
        }
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    }, 800);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, activeTab, payloadKey, previewNonce]);

  const downloadPdf = async (type: DocType): Promise<boolean> => {
    if (!token) return false;
    const validationError = validate(type);
    if (validationError) {
      setError(validationError);
      return false;
    }

    setGenerating(type);
    setError(null);
    setOkMessage(null);

    try {
      const res = await fetch('/api/supercias/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ type, ...buildPayload() }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || 'No se pudo generar el PDF.');
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Supercias_${type}_${companyName.replace(/\s+/g, '_')}_${year}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => window.URL.revokeObjectURL(url), 3000);
      setOkMessage(`PDF de ${TABS.find((t) => t.id === type)?.label} descargado.`);
      return true;
    } catch (err: any) {
      setError(err.message || 'No se pudo generar el PDF.');
      return false;
    } finally {
      setGenerating(null);
    }
  };

  const saveToBoveda = async () => {
    if (!token) return;

    const notasError = validate('NOTAS');
    if (notasError) {
      setError(notasError);
      return;
    }
    const actaError = validate('ACTA');
    if (actaError) {
      setError(actaError);
      return;
    }

    setSavingBoveda(true);
    setError(null);
    setOkMessage(null);

    try {
      const res = await fetch('/api/supercias/save-boveda', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(buildPayload()),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'No se pudieron guardar los archivos en la Bóveda.');
      }
      setOkMessage(data.message || '3 archivos de Supercias guardados en la Bóveda.');
    } catch (err: any) {
      setError(err.message || 'No se pudieron guardar los archivos en la Bóveda.');
    } finally {
      setSavingBoveda(false);
    }
  };

  if (authLoading || loadingData) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-[#EEF3FA] to-[#E2EAF6] flex items-center justify-center">
        <div className="flex items-center gap-2 text-[#166BA3] font-semibold text-sm">
          <Loader2 className="w-5 h-5 animate-spin" /> Cargando Supercias...
        </div>
      </div>
    );
  }

  const activeTabLabel = TABS.find((t) => t.id === activeTab)?.label || '';

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#EEF3FA] to-[#E2EAF6] pb-24 md:pb-16 md:pl-64 overflow-x-hidden max-w-full">
      <Navbar />

      <main className="max-w-[1500px] mx-auto px-3 sm:px-6 lg:px-8 pt-6 space-y-4 overflow-x-hidden">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#1E2A3C] flex items-center gap-2">
            <FileText className="text-[#166BA3]" size={24} />
            Informes de Superintendencia de Compañías
          </h1>
          <p className="text-gray-500 text-xs sm:text-sm mt-0.5">
            Elige el cliente, completa el formato y mira el PDF final en vivo. Cada documento se descarga por separado.
          </p>
        </div>

        {loadError && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-center gap-2">
            <AlertCircle size={15} /> {loadError}
          </div>
        )}

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-center gap-2">
            <AlertCircle size={15} /> {error}
          </div>
        )}

        {okMessage && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs rounded-xl flex items-center gap-2">
            <CheckCircle2 size={15} /> {okMessage}
          </div>
        )}

        {/* Cliente + empresa + datos generales */}
        <section className="bg-white/95 border border-white/80 shadow-xs rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5 text-xs">
            <div className="relative">
              <label className={labelClass}>Buscar cliente por nombre o RUC *</label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={clientSearch}
                  onChange={(e) => {
                    const value = e.target.value;
                    setClientSearch(value);
                    setClientDropdownOpen(true);
                    if (selectedClient && value !== selectedClient.fullName) {
                      setClientId('');
                      setTaxpayerId('');
                      setCompanyName('');
                      setRuc('');
                      setSelectedAccounts({});
                    }
                  }}
                  onFocus={() => setClientDropdownOpen(true)}
                  onBlur={() => window.setTimeout(() => setClientDropdownOpen(false), 150)}
                  placeholder="Escribir nombre del cliente…"
                  className={`${inputClass} pl-8`}
                />
                {clientId && (
                  <button
                    type="button"
                    onClick={clearClient}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-rose-600"
                    title="Cambiar cliente"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {clientDropdownOpen && !clientId && (
                <div className="absolute z-30 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-xl max-h-64 overflow-y-auto">
                  {filteredClients.length === 0 ? (
                    <p className="px-3 py-3 text-xs text-slate-400">Sin coincidencias.</p>
                  ) : (
                    filteredClients.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          selectClient(c);
                        }}
                        className="w-full text-left px-3 py-2 hover:bg-sky-50 border-b border-slate-100 last:border-0"
                      >
                        <span className="block text-xs font-semibold text-slate-700">{c.fullName}</span>
                        <span className="block text-[10px] text-slate-400">
                          {(c.taxpayers || []).map((t) => t.razonSocial).join(' · ') || 'Sin empresas'}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            <div>
              <label className={labelClass}>Empresa / RUC *</label>
              <select
                value={taxpayerId}
                onChange={(e) => {
                  setTaxpayerId(e.target.value);
                  setSelectedAccounts({});
                  setObjetoSocial('');
                  setFechaConstitucion('');
                  setExpediente('');
                  setCiudadConstitucion('');
                  setAgendaText('');
                  setActaBodyText('');
                  setResolutionsText('');
                }}
                disabled={!clientId || taxpayers.length === 0}
                className={`${inputClass} disabled:bg-slate-50 disabled:text-slate-400`}
              >
                <option value="">Seleccionar empresa…</option>
                {taxpayers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.razonSocial} {t.ruc ? `(${t.ruc})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelClass}>Año fiscal *</label>
                <input
                  type="number"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>RUC *</label>
                <input
                  type="text"
                  value={ruc}
                  onChange={(e) => setRuc(e.target.value)}
                  className={`${inputClass} font-mono`}
                />
              </div>
            </div>
          </div>

          <div>
            <label className={labelClass}>Razón social *</label>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className={inputClass}
            />
          </div>

          {selectedClient && taxpayers.length === 0 && (
            <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
              Este cliente no tiene empresas/RUC registrados. Agrega una razón social en su ficha antes de generar Supercias.
            </p>
          )}
        </section>

        {/* Tabs */}
        <div className="flex flex-wrap gap-2">
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-2.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 ${
                  active
                    ? 'bg-[#166BA3] text-white border-[#166BA3] shadow-sm'
                    : 'bg-white/80 text-slate-600 border-slate-200 hover:bg-white'
                }`}
              >
                {tab.id === 'INFORME' && <User size={14} />}
                {tab.id === 'NOTAS' && <ListChecks size={14} />}
                {tab.id === 'ACTA' && <Users size={14} />}
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Editor + Vista previa */}
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] gap-4 items-start">
          <section className="bg-white/95 border border-white/80 shadow-xs rounded-2xl p-5 sm:p-6 space-y-4">
            {/* INFORME */}
            {activeTab === 'INFORME' && (
              <>
                <div className="flex items-center gap-2 border-b border-gray-100 pb-3">
                  <DollarSign size={16} className="text-[#166BA3]" />
                  <h2 className="text-sm font-bold text-[#1E2A3C]">Datos del Informe de Gerente</h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 text-xs">
                  <div>
                    <label className={labelClass}>Tipo de resultado</label>
                    <select value={resultado} onChange={(e) => setResultado(e.target.value as 'UTILIDAD' | 'PERDIDA')} className={inputClass}>
                      <option value="PERDIDA">Pérdida</option>
                      <option value="UTILIDAD">Utilidad</option>
                    </select>
                  </div>
                  {resultado === 'UTILIDAD' && (
                    <div>
                      <label className={labelClass}>Monto de la utilidad ($)</label>
                      <input type="number" step="0.01" value={utilidadPerdida} onChange={(e) => setUtilidadPerdida(e.target.value)} className={`${inputClass} font-mono`} />
                    </div>
                  )}
                  <div className={resultado === 'UTILIDAD' ? '' : 'sm:col-span-2'}>
                    <label className={labelClass}>Gerente / Representante Legal *</label>
                    <input type="text" value={gerenteName} onChange={(e) => setGerenteName(e.target.value)} className={inputClass} />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 text-xs">
                  <div>
                    <label className={labelClass}>Ciudad de constitución</label>
                    <input type="text" value={ciudadConstitucion} onChange={(e) => setCiudadConstitucion(e.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <label className={labelClass}>Fecha de constitución</label>
                    <input type="date" value={fechaConstitucion} onChange={(e) => setFechaConstitucion(e.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <label className={labelClass}>Número de expediente</label>
                    <input type="text" value={expediente} onChange={(e) => setExpediente(e.target.value)} className={inputClass} />
                  </div>
                </div>

                <div>
                  <label className={labelClass}>Objeto social de la compañía</label>
                  <textarea
                    value={objetoSocial}
                    onChange={(e) => setObjetoSocial(e.target.value)}
                    rows={6}
                    placeholder="Actividad económica / objeto social registrado en la Superintendencia de Compañías"
                    className={`${inputClass} resize-y`}
                  />
                </div>
              </>
            )}

            {/* NOTAS */}
            {activeTab === 'NOTAS' && (
              <>
                <div className="flex items-center gap-2 border-b border-gray-100 pb-3">
                  <ListChecks size={16} className="text-[#166BA3]" />
                  <h2 className="text-sm font-bold text-[#1E2A3C]">Plan de Cuentas y Notas</h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                  <div>
                    <label className={labelClass}>Contador(a) que firma</label>
                    <input type="text" value={accountantName} onChange={(e) => setAccountantName(e.target.value)} className={inputClass} />
                  </div>
                  <div className="flex items-end">
                    <p className="text-[10px] text-slate-400 pb-2">
                      Selecciona las cuentas que aparecerán en las Notas (de 2 a 15+ según el movimiento).
                    </p>
                  </div>
                </div>

                <p className="text-[10px] text-slate-500 bg-sky-50 border border-sky-100 rounded-lg px-3 py-2">
                  El <strong>Capital Social</strong> y el saldo de <strong>Bancos / Caja</strong> se reflejan aquí:
                  selecciona esas cuentas del Plan de Cuentas y coloca su valor. En el Informe de Gerente no se muestran
                  porque el modelo de Mayra no los incluye.
                </p>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <div className="border border-slate-200 rounded-2xl overflow-hidden">
                    <div className="p-3 bg-slate-50 border-b border-slate-200">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={accountSearch}
                          onChange={(e) => setAccountSearch(e.target.value)}
                          placeholder="Buscar cuenta…"
                          className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#166BA3]"
                        />
                      </div>
                      <p className="text-[10px] text-slate-400 mt-1.5">
                        {planAccounts.filter((a) => a.accountType === 'M').length} cuentas de movimiento ·{' '}
                        {planAccounts.length} filas en total (incluye agrupadores).
                      </p>
                    </div>

                    <div className="max-h-[420px] overflow-y-auto p-3 space-y-3">
                      {groupedAccounts.map((group) => (
                        <div key={group.group}>
                          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                            {group.label}
                          </p>
                          <div className="space-y-1">
                            {group.accounts.map((account) => {
                              const checked = Boolean(selectedAccounts[account.code]);
                              return (
                                <label
                                  key={account.code}
                                  className={`flex items-start gap-2 p-1.5 rounded-lg cursor-pointer transition-colors ${
                                    checked ? 'bg-sky-50' : 'hover:bg-slate-50'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleAccount(account)}
                                    className="mt-0.5 accent-[#166BA3]"
                                  />
                                  <span className="min-w-0">
                                    <span className="block text-[11px] font-semibold text-slate-700 truncate">{account.name}</span>
                                    <span className="block text-[9px] font-mono text-slate-400">{account.code}</span>
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                      {groupedAccounts.length === 0 && (
                        <p className="text-xs text-slate-400 text-center py-6">No se encontraron cuentas.</p>
                      )}
                    </div>
                  </div>

                  <div className="border border-slate-200 rounded-2xl overflow-hidden">
                    <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-600">Cuentas seleccionadas ({selectedList.length})</span>
                      {selectedList.length > 0 && (
                        <button type="button" onClick={() => setSelectedAccounts({})} className="text-[10px] font-semibold text-rose-600 hover:underline">
                          Limpiar
                        </button>
                      )}
                    </div>

                    <div className="max-h-[420px] overflow-y-auto p-3 space-y-3">
                      {selectedList.length === 0 ? (
                        <p className="text-xs text-slate-400 text-center py-8">
                          Marca las cuentas a la izquierda para armar las Notas.
                        </p>
                      ) : (
                        selectedList.map((account) => (
                          <div key={account.code} className="p-2.5 rounded-xl border border-slate-200 bg-white space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-[11px] font-bold text-slate-700 truncate">{account.name}</p>
                                <p className="text-[9px] font-mono text-slate-400">{account.code}</p>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedAccounts((prev) => {
                                    const next = { ...prev };
                                    delete next[account.code];
                                    return next;
                                  })
                                }
                                className="text-slate-400 hover:text-rose-600"
                                title="Quitar cuenta"
                              >
                                <X size={14} />
                              </button>
                            </div>

                            <div>
                              <label className="block text-[9px] font-bold text-slate-400 uppercase mb-0.5">Título de la nota</label>
                              <input
                                type="text"
                                value={account.name}
                                onChange={(e) => updateAccount(account.code, 'name', e.target.value)}
                                className="w-full px-2 py-1.5 text-[11px] rounded-lg border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#166BA3]"
                              />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[9px] font-bold text-slate-400 uppercase mb-0.5">Detalle</label>
                                <input
                                  type="text"
                                  value={account.detail}
                                  onChange={(e) => updateAccount(account.code, 'detail', e.target.value)}
                                  className="w-full px-2 py-1.5 text-[11px] rounded-lg border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#166BA3]"
                                />
                              </div>
                              <div>
                                <label className="block text-[9px] font-bold text-slate-400 uppercase mb-0.5">Valor ($)</label>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={account.amount}
                                  onChange={(e) => updateAccount(account.code, 'amount', e.target.value)}
                                  className="w-full px-2 py-1.5 text-[11px] font-mono rounded-lg border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#166BA3]"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-[9px] font-bold text-slate-400 uppercase mb-0.5">Nota explicativa</label>
                              <textarea
                                value={account.note}
                                onChange={(e) => updateAccount(account.code, 'note', e.target.value)}
                                rows={2}
                                placeholder="Ej. El saldo corresponde a los valores disponibles en cuentas bancarias…"
                                className="w-full px-2 py-1.5 text-[11px] rounded-lg border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#166BA3] resize-y"
                              />
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* ACTA */}
            {activeTab === 'ACTA' && (
              <>
                <div className="flex items-center gap-2 border-b border-gray-100 pb-3">
                  <Users size={16} className="text-[#166BA3]" />
                  <h2 className="text-sm font-bold text-[#1E2A3C]">Datos del Acta de Asamblea</h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                  <div>
                    <label className={labelClass}>Tipo de acta</label>
                    <select
                      value={tipoActa}
                      onChange={(e) => changeActaType(e.target.value as 'APROBACION' | 'DISOLUCION')}
                      className={inputClass}
                    >
                      <option value="APROBACION">Asamblea anual (aprobación de EEFF)</option>
                      <option value="DISOLUCION">Disolución / liquidación</option>
                    </select>
                  </div>
                  <div className="flex items-end">
                    <p className="text-[10.5px] text-slate-500 leading-snug">
                      {tipoActa === 'APROBACION'
                        ? 'Incluye cuadro de accionistas, los 4 puntos fijos y firmas de todos los accionistas.'
                        : 'Plantilla de disolución/liquidación con balance final y cuadro de haber social.'}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5 text-xs">
                  <div>
                    <label className={labelClass}>Hora de inicio</label>
                    <input type="time" value={horaInicio} onChange={(e) => setHoraInicio(e.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <label className={labelClass}>Hora de cierre</label>
                    <input type="time" value={horaFin} onChange={(e) => setHoraFin(e.target.value)} className={inputClass} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={labelClass}>
                      {tipoActa === 'APROBACION'
                        ? 'Fecha de corte de los estados financieros'
                        : 'Fecha de corte del balance final'}
                    </label>
                    <input type="date" value={fechaCorte} onChange={(e) => setFechaCorte(e.target.value)} className={inputClass} />
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={regenerateActaTemplate}
                    className="text-[10px] font-semibold text-slate-500 hover:text-[#166BA3] flex items-center gap-1"
                    title="Volver a cargar la plantilla con los datos actuales"
                  >
                    <RefreshCw size={11} /> Regenerar plantilla del acta
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                  <div>
                    <label className={labelClass}>Ciudad de la asamblea</label>
                    <input type="text" value={city} onChange={(e) => setCity(e.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <label className={labelClass}>Provincia</label>
                    <input type="text" value={province} onChange={(e) => setProvince(e.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <label className={labelClass}>Fecha del Acta</label>
                    <input type="date" value={actaDate} onChange={(e) => setActaDate(e.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <label className={labelClass}>Dirección de la oficina</label>
                    <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Calle, número y sector" className={inputClass} />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 text-xs">
                  <div>
                    <label className={labelClass}>Gerente / Representante Legal *</label>
                    <input type="text" value={gerenteName} onChange={(e) => setGerenteName(e.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <label className={labelClass}>Presidente de la asamblea</label>
                    <input type="text" value={presidenteName} onChange={(e) => setPresidenteName(e.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <label className={labelClass}>Secretario(a)</label>
                    <input type="text" value={secretaryName} onChange={(e) => setSecretaryName(e.target.value)} className={inputClass} />
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Socios / Accionistas</p>
                    <button
                      type="button"
                      onClick={() =>
                        setPartners((prev) => [
                          ...prev,
                          { name: '', cedula: '', percentage: '', capital: '', shares: '' },
                        ])
                      }
                      className="text-[11px] font-semibold text-[#166BA3] flex items-center gap-1 hover:underline"
                    >
                      <Plus size={12} /> Agregar socio
                    </button>
                  </div>

                  {partners.map((partner, index) => (
                    <div key={index} className="rounded-xl border border-slate-200 bg-slate-50/40 p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                          Accionista {index + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => setPartners((prev) => prev.filter((_, i) => i !== index))}
                          disabled={partners.length === 1}
                          className="h-7 w-7 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-600 disabled:opacity-40 flex items-center justify-center"
                          title="Quitar socio"
                        >
                          <X size={13} />
                        </button>
                      </div>
                      <div>
                        <label className="block text-[9px] font-bold text-slate-400 uppercase mb-0.5">Nombre completo</label>
                        <input
                          type="text"
                          value={partner.name}
                          onChange={(e) =>
                            setPartners((prev) =>
                              prev.map((p, i) => (i === index ? { ...p, name: e.target.value } : p)),
                            )
                          }
                          className="w-full px-2.5 py-2 rounded-lg border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#166BA3]"
                        />
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div>
                          <label className="block text-[9px] font-bold text-slate-400 uppercase mb-0.5">Cédula</label>
                          <input
                            type="text"
                            value={partner.cedula}
                            onChange={(e) =>
                              setPartners((prev) =>
                                prev.map((p, i) => (i === index ? { ...p, cedula: e.target.value } : p)),
                              )
                            }
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-200 font-mono focus:outline-none focus:ring-1 focus:ring-[#166BA3]"
                          />
                        </div>
                        <div>
                          <label className="block text-[9px] font-bold text-slate-400 uppercase mb-0.5">% participación</label>
                          <input
                            type="number"
                            step="0.01"
                            value={partner.percentage}
                            onChange={(e) =>
                              setPartners((prev) =>
                                prev.map((p, i) => (i === index ? { ...p, percentage: e.target.value } : p)),
                              )
                            }
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-200 font-mono focus:outline-none focus:ring-1 focus:ring-[#166BA3]"
                          />
                        </div>
                        <div>
                          <label className="block text-[9px] font-bold text-slate-400 uppercase mb-0.5">Capital suscrito</label>
                          <input
                            type="number"
                            step="0.01"
                            value={partner.capital}
                            onChange={(e) =>
                              setPartners((prev) =>
                                prev.map((p, i) => (i === index ? { ...p, capital: e.target.value } : p)),
                              )
                            }
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-200 font-mono focus:outline-none focus:ring-1 focus:ring-[#166BA3]"
                          />
                        </div>
                        <div>
                          <label className="block text-[9px] font-bold text-slate-400 uppercase mb-0.5">No. acciones</label>
                          <input
                            type="number"
                            step="1"
                            value={partner.shares}
                            onChange={(e) =>
                              setPartners((prev) =>
                                prev.map((p, i) => (i === index ? { ...p, shares: e.target.value } : p)),
                              )
                            }
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-200 font-mono focus:outline-none focus:ring-1 focus:ring-[#166BA3]"
                          />
                        </div>
                      </div>
                    </div>
                  ))}

                  <div className="flex flex-wrap justify-end gap-4 border-t border-slate-200 pt-2 text-[11px] text-slate-600">
                    <span>
                      Total %:{' '}
                      <b>
                        {Number(
                          partners.reduce((sum, p) => sum + (Number(p.percentage) || 0), 0).toFixed(2),
                        )}
                        %
                      </b>
                    </span>
                    <span>
                      Total capital:{' '}
                      <b>
                        $
                        {partners
                          .reduce((sum, p) => sum + (Number(p.capital) || 0), 0)
                          .toFixed(2)}
                      </b>
                    </span>
                    <span>
                      Total acciones:{' '}
                      <b>
                        {partners
                          .reduce((sum, p) => sum + (Number(p.shares) || 0), 0)
                          .toLocaleString('es-EC')}
                      </b>
                    </span>
                  </div>
                </div>

                <div className={tipoActa === 'DISOLUCION' ? 'grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs' : 'space-y-3 text-xs'}>
                  <ExpandableTextarea
                    label="Orden del día (una línea por punto)"
                    value={agendaText}
                    onChange={setAgendaText}
                    rows={5}
                    placeholder={
                      tipoActa === 'APROBACION'
                        ? `Conocer y resolver sobre el Informe del Gerente General por el ejercicio económico ${year}.\nConocer y resolver sobre el conjunto completo de los Estados Financieros del ejercicio económico ${year}.\nResolver sobre la Distribución de beneficios sociales.\nClausura de la Sesión.`
                        : `Conocimiento y aprobación del Informe del Gerente General correspondiente al ejercicio fiscal ${year}.\nConocimiento y aprobación del Balance General, Estado de Resultados y Notas a los Estados Financieros del ejercicio fiscal ${year}.\nResolución sobre el destino de los resultados del ejercicio económico ${year}.`
                    }
                    hint="Si se deja vacío se usa el orden del día estándar."
                  />
                  {tipoActa === 'DISOLUCION' && (
                    <ExpandableTextarea
                      label="Resoluciones (una línea por resolución)"
                      value={resolutionsText}
                      onChange={setResolutionsText}
                      rows={5}
                      placeholder={`Aprobar sin observaciones el Informe presentado por la Gerencia General.\nAprobar en su totalidad los Estados Financieros y Notas explicativas del ejercicio ${year}.\nDejar constancia del resultado del ejercicio.`}
                      hint="Si se deja vacío se usan las resoluciones estándar."
                    />
                  )}
                </div>

                <ExpandableTextarea
                  label={tipoActa === 'APROBACION' ? 'Desarrollo de los puntos del acta (editable)' : 'Detalle del acta (editable)'}
                  value={actaBodyText}
                  onChange={setActaBodyText}
                  rows={6}
                  placeholder={
                    tipoActa === 'APROBACION'
                      ? `1. El informe presentado por el Gerente General de la Compañía por el periodo económico ${year} y lo aprueba en su totalidad.\n\n2. Pasa a conocer los estados financieros cortados al 31 de diciembre del ${year} los cuales los aprueba en su totalidad.\n\n3. Al no haberse obtenido utilidades en el ejercicio Fiscal ${year}, no se puede realizar distribución de las mismas.`
                      : 'Pega aquí párrafos adicionales del acta (por ejemplo, el detalle de una disolución o liquidación).'
                  }
                  hint={
                    tipoActa === 'APROBACION'
                      ? 'Se inserta después del orden del día. Puedes ajustar el punto 3 si hubo utilidades.'
                      : 'Se inserta después del orden del día y antes de las resoluciones.'
                  }
                />
              </>
            )}
          </section>

          {/* Vista previa */}
          <section className="bg-white/95 border border-white/80 shadow-xs rounded-2xl p-4 sm:p-5 space-y-3 xl:sticky xl:top-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Eye size={16} className="text-[#166BA3] shrink-0" />
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-[#1E2A3C] truncate">Vista previa — {activeTabLabel}</h2>
                  <p className="text-[10px] text-slate-400">Así se verá el PDF final</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => downloadPdf(activeTab)}
                  disabled={Boolean(generating) || !canPreview(activeTab)}
                  className="px-3.5 py-2 rounded-xl bg-[#166BA3] text-white text-xs font-bold flex items-center gap-1.5 hover:bg-[#135887] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {generating === activeTab ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                  Descargar PDF
                </button>
                <button
                  type="button"
                  onClick={saveToBoveda}
                  disabled={savingBoveda || Boolean(generating)}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  title="Genera y guarda los 3 PDFs en la Bóveda del cliente"
                >
                  {savingBoveda ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                  Guardar en Bóveda
                </button>
              </div>
            </div>

            <div className="relative rounded-xl border border-slate-200 bg-slate-100 overflow-hidden min-h-[620px] h-[72vh]">
              {previewUrl ? (
                <iframe
                  key={previewUrl}
                  src={previewUrl}
                  title={`Vista previa ${activeTabLabel}`}
                  className="w-full h-full bg-white"
                />
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-8">
                  <FileText size={42} className="text-slate-300 mb-3" />
                  <p className="text-sm font-semibold text-slate-500">Completa los datos para ver la vista previa</p>
                  <p className="text-xs text-slate-400 mt-1 max-w-xs">
                    {activeTab === 'NOTAS'
                      ? 'Selecciona el cliente y al menos una cuenta del Plan de Cuentas.'
                      : 'Selecciona el cliente y completa la razón social, el RUC y el gerente.'}
                  </p>
                </div>
              )}

              {previewLoading && (
                <div className="absolute inset-0 bg-white/70 backdrop-blur-[1px] flex items-center justify-center">
                  <span className="flex items-center gap-2 text-xs font-semibold text-[#166BA3]">
                    <Loader2 size={16} className="animate-spin" /> Generando vista previa…
                  </span>
                </div>
              )}
            </div>

            {previewError && (
              <p className="text-[11px] text-rose-600 flex items-center gap-1.5">
                <AlertCircle size={13} /> {previewError}
              </p>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="flex items-center gap-1.5 text-[10px] text-slate-400">
                <Landmark size={12} /> Cada documento se descarga por separado.
              </span>
              <button
                type="button"
                onClick={() => {
                  setPreviewError(null);
                  setPreviewNonce((n) => n + 1);
                }}
                className="text-[10px] font-semibold text-slate-500 hover:text-[#166BA3] flex items-center gap-1"
                title="Refrescar vista previa"
              >
                <RefreshCw size={11} /> Refrescar
              </button>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

export default function SuperciasPage() {
  return <SuperciasView />;
}
