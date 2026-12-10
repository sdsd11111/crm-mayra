// frontend/src/components/boveda/BovedaExplorer.tsx
'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  Building2,
  Calendar,
  ChevronRight,
  Download,
  File as FileIcon,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  Loader2,
  Mail,
  Search,
  Send,
  SlidersHorizontal,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { DOC_CATEGORY_LABELS } from '@/types/document';

export interface VaultDocument {
  id: number;
  title: string;
  category: string;
  periodYear: number;
  periodMonth: number | null;
  bunnyUrl: string;
  fileType: string;
  createdAt: string;
  taxpayer?: {
    id: number;
    razonSocial: string;
    ruc?: string | null;
    email?: string | null;
  } | null;
  uploadedBy?: { fullName?: string; username?: string } | null;
}

interface CompanyNode {
  id: number;
  name: string;
  ruc?: string | null;
  count: number;
  years: Map<number, YearNode>;
}

interface YearNode {
  year: number;
  count: number;
  categories: Map<string, number>;
}

interface UploadContext {
  taxpayerId?: string;
  year?: string;
  category?: string;
}

interface Props {
  documents: VaultDocument[];
  taxpayers?: Array<{ id: number; razonSocial: string; ruc?: string | null }>;
  loading: boolean;
  search: string;
  onSearchChange: (value: string) => void;
  filterTaxpayer: string;
  onFilterTaxpayerChange: (value: string) => void;
  filterCategory: string;
  onFilterCategoryChange: (value: string) => void;
  filterYear: string;
  onFilterYearChange: (value: string) => void;
  onUpload: (file: File | null, context?: UploadContext) => void;
  onEmail: (doc: VaultDocument) => void;
  onWhatsApp: (doc: VaultDocument) => void;
  onDownload: (doc: VaultDocument) => void;
  onDelete: (doc: VaultDocument) => void;
  canDelete: (doc: VaultDocument) => boolean;
}

function fileVisual(doc: VaultDocument, size = 38): React.ReactNode {
  const ext = (doc.fileType || '').toLowerCase().replace('.', '');
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'svg'].includes(ext)) {
    return <img src={doc.bunnyUrl} alt={doc.title} className="h-full w-full object-cover" loading="lazy" />;
  }
  if (ext === 'pdf') return <FileText size={size} className="text-red-500" strokeWidth={1.6} />;
  if (['doc', 'docx', 'odt', 'rtf'].includes(ext)) return <FileText size={size} className="text-blue-600" strokeWidth={1.6} />;
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return <FileSpreadsheet size={size} className="text-emerald-600" strokeWidth={1.6} />;
  if (['p12', 'pfx', 'zip', 'rar', '7z'].includes(ext)) return <FileArchive size={size} className="text-amber-600" strokeWidth={1.6} />;
  return <FileIcon size={size} className="text-slate-400" strokeWidth={1.6} />;
}

function formatDate(value: string): string {
  try {
    return new Date(value).toLocaleDateString('es-EC', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return '';
  }
}

function categoryLabel(category: string): string {
  return (DOC_CATEGORY_LABELS as Record<string, string>)[category] || category.replace(/_/g, ' ');
}

export default function BovedaExplorer({
  documents,
  taxpayers = [],
  loading,
  search,
  onSearchChange,
  filterTaxpayer,
  onFilterTaxpayerChange,
  filterCategory,
  onFilterCategoryChange,
  filterYear,
  onFilterYearChange,
  onUpload,
  onEmail,
  onWhatsApp,
  onDownload,
  onDelete,
  canDelete,
}: Props) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const companies = useMemo<CompanyNode[]>(() => {
    const map = new Map<number, CompanyNode>();
    for (const tp of taxpayers) {
      map.set(tp.id, { id: tp.id, name: tp.razonSocial, ruc: tp.ruc, count: 0, years: new Map() });
    }
    for (const doc of documents) {
      const tp = doc.taxpayer;
      if (!tp) continue;
      let company = map.get(tp.id);
      if (!company) {
        company = { id: tp.id, name: tp.razonSocial, ruc: tp.ruc, count: 0, years: new Map() };
        map.set(tp.id, company);
      }
      company.count++;
      let year = company.years.get(doc.periodYear);
      if (!year) {
        year = { year: doc.periodYear, count: 0, categories: new Map() };
        company.years.set(doc.periodYear, year);
      }
      year.count++;
      year.categories.set(doc.category, (year.categories.get(doc.category) || 0) + 1);
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [documents, taxpayers]);

  const selectedCompany = useMemo(
    () => companies.find((c) => String(c.id) === filterTaxpayer) || null,
    [companies, filterTaxpayer],
  );

  const years = useMemo(
    () => (selectedCompany ? Array.from(selectedCompany.years.values()).sort((a, b) => b.year - a.year) : []),
    [selectedCompany],
  );

  const categories = useMemo(() => {
    if (!selectedCompany || filterYear === 'ALL') return [];
    const year = selectedCompany.years.get(Number(filterYear));
    if (!year) return [];
    return Array.from(year.categories.entries()).sort((a, b) => categoryLabel(a[0]).localeCompare(categoryLabel(b[0]), 'es'));
  }, [selectedCompany, filterYear]);

  const filteredDocs = useMemo(() => {
    const q = search.toLowerCase().trim();
    const normalize = (v: string) =>
      (v || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
    const nq = normalize(q);
    const tokens = nq.split(/\s+/).filter(Boolean);

    return documents.filter((doc) => {
      const haystack = normalize(
        [
          doc.title,
          categoryLabel(doc.category),
          doc.fileType || '',
          doc.taxpayer?.razonSocial || '',
          doc.taxpayer?.ruc || '',
          String(doc.periodYear),
          doc.periodMonth ? `${doc.periodMonth}/${doc.periodYear}` : '',
        ].join(' '),
      );
      const matchQuery = !tokens.length || tokens.every((token) => haystack.includes(token));
      const matchTaxpayer = filterTaxpayer === 'ALL' || String(doc.taxpayer?.id) === filterTaxpayer;
      const matchCategory = filterCategory === 'ALL' || doc.category === filterCategory;
      const matchYear = filterYear === 'ALL' || String(doc.periodYear) === filterYear;
      return matchQuery && matchTaxpayer && matchCategory && matchYear;
    });
  }, [documents, search, filterTaxpayer, filterCategory, filterYear]);

  const isSearching = search.trim().length > 0;
  const showCompanies = !isSearching && filterTaxpayer === 'ALL';
  const showYears = !isSearching && Boolean(selectedCompany) && filterYear === 'ALL';
  const showCategories = !isSearching && Boolean(selectedCompany) && filterYear !== 'ALL' && filterCategory === 'ALL';
  const showFiles = isSearching || (Boolean(selectedCompany) && filterYear !== 'ALL' && filterCategory !== 'ALL');

  const context: UploadContext = {
    taxpayerId: selectedCompany ? String(selectedCompany.id) : undefined,
    year: filterYear !== 'ALL' ? filterYear : undefined,
    category: filterCategory !== 'ALL' ? filterCategory : undefined,
  };

  const resetAll = () => {
    onFilterTaxpayerChange('ALL');
    onFilterYearChange('ALL');
    onFilterCategoryChange('ALL');
  };

  const selectCompany = (id: number) => {
    onFilterTaxpayerChange(String(id));
    onFilterYearChange('ALL');
    onFilterCategoryChange('ALL');
  };

  const selectYear = (year: number) => {
    onFilterYearChange(String(year));
    onFilterCategoryChange('ALL');
  };

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (file) onUpload(file, context);
  };

  const breadcrumbs: Array<{ label: string; onClick?: () => void }> = [
    { label: 'Inicio', onClick: resetAll },
  ];
  if (selectedCompany) {
    breadcrumbs.push({
      label: selectedCompany.name,
      onClick: () => {
        onFilterYearChange('ALL');
        onFilterCategoryChange('ALL');
      },
    });
  }
  if (selectedCompany && filterYear !== 'ALL') {
    breadcrumbs.push({
      label: filterYear,
      onClick: () => onFilterCategoryChange('ALL'),
    });
  }
  if (selectedCompany && filterCategory !== 'ALL') {
    breadcrumbs.push({ label: categoryLabel(filterCategory) });
  }
  if (isSearching) breadcrumbs.push({ label: 'Búsqueda' });

  const renderCompanyGrid = () => (
    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
      {companies.map((company) => (
        <button
          key={company.id}
          type="button"
          onClick={() => selectCompany(company.id)}
          className="group flex flex-col items-center rounded-xl border border-transparent px-2 py-3 text-center transition-colors hover:border-amber-100 hover:bg-amber-50/70"
        >
          <Folder size={62} className="fill-amber-300 text-amber-400 drop-shadow-sm" strokeWidth={1.1} />
          <span className="mt-1 line-clamp-2 text-xs font-semibold leading-tight text-slate-700">{company.name}</span>
          {company.ruc ? <span className="mt-0.5 font-mono text-[9.5px] text-slate-400">{company.ruc}</span> : null}
          <span className="mt-0.5 text-[10px] text-slate-400">{company.count} documento(s)</span>
        </button>
      ))}
    </div>
  );

  const renderYearGrid = () => (
    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
      {years.map((year) => (
        <button
          key={year.year}
          type="button"
          onClick={() => selectYear(year.year)}
          className="group flex flex-col items-center rounded-xl border border-transparent px-2 py-3 text-center transition-colors hover:border-amber-100 hover:bg-amber-50/70"
        >
          <Folder size={62} className="fill-amber-300 text-amber-400 drop-shadow-sm" strokeWidth={1.1} />
          <span className="mt-1 text-sm font-bold text-slate-700">{year.year}</span>
          <span className="mt-0.5 text-[10px] text-slate-400">{year.count} documento(s)</span>
        </button>
      ))}
    </div>
  );

  const renderCategoryGrid = () => (
    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
      {categories.map(([category, count]) => (
        <button
          key={category}
          type="button"
          onClick={() => onFilterCategoryChange(category)}
          className="group flex flex-col items-center rounded-xl border border-transparent px-2 py-3 text-center transition-colors hover:border-amber-100 hover:bg-amber-50/70"
        >
          <Folder size={62} className="fill-amber-300 text-amber-400 drop-shadow-sm" strokeWidth={1.1} />
          <span className="mt-1 line-clamp-2 text-xs font-semibold leading-tight text-slate-700">{categoryLabel(category)}</span>
          <span className="mt-0.5 text-[10px] text-slate-400">{count} documento(s)</span>
        </button>
      ))}
    </div>
  );

  const renderFiles = () => (
    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
      {filteredDocs.map((doc) => {
        const ext = (doc.fileType || '').toLowerCase().replace('.', '');
        const isImage = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'svg'].includes(ext);
        const isPdf = ext === 'pdf';
        return (
          <div
            key={doc.id}
            onDoubleClick={() => {
              if (isPdf || isImage) window.open(doc.bunnyUrl, '_blank');
              else onDownload(doc);
            }}
            className="group relative flex flex-col rounded-xl border border-transparent px-2 py-3 transition-all hover:border-slate-200 hover:bg-slate-50"
          >
            <div className="flex h-16 w-full items-center justify-center overflow-hidden rounded-lg bg-slate-100/70">
              {isImage ? (
                <img src={doc.bunnyUrl} alt={doc.title} className="h-full w-full object-cover" loading="lazy" />
              ) : (
                fileVisual(doc, 38)
              )}
            </div>
            <p className="mt-1.5 line-clamp-2 w-full text-center text-[11px] font-semibold leading-tight text-slate-700" title={doc.title}>
              {doc.title}
            </p>
            <p className="mt-0.5 line-clamp-1 text-center text-[9.5px] text-slate-400">
              {categoryLabel(doc.category)} · {doc.periodMonth ? `${doc.periodMonth}/` : ''}{doc.periodYear}
            </p>
            {isSearching && doc.taxpayer ? (
              <p className="line-clamp-1 text-center text-[9px] text-slate-400">{doc.taxpayer.razonSocial}</p>
            ) : null}
            <div className="mt-1 flex items-center justify-center gap-0.5">
              <button
                type="button"
                onClick={() => onDownload(doc)}
                className="rounded p-1 text-slate-400 hover:bg-white hover:text-[#166BA3]"
                title="Descargar"
              >
                <Download size={13} />
              </button>
              <button
                type="button"
                onClick={() => onEmail(doc)}
                className="rounded p-1 text-slate-400 hover:bg-white hover:text-[#166BA3]"
                title="Enviar por correo"
              >
                <Mail size={13} />
              </button>
              <button
                type="button"
                onClick={() => onWhatsApp(doc)}
                className="rounded p-1 text-slate-400 hover:bg-white hover:text-[#25D366]"
                title="Enviar por WhatsApp"
              >
                <Send size={13} />
              </button>
              {canDelete(doc) ? (
                <button
                  type="button"
                  onClick={() => onDelete(doc)}
                  className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  title="Eliminar documento"
                >
                  <Trash2 size={13} />
                </button>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="flex min-h-[520px] flex-col">
      {/* Barra de búsqueda y filtros */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 pb-3">
        <div className="relative min-w-0 flex-1 sm:max-w-md">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Buscar por título, empresa, RUC, categoría o año…"
            className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-7 text-xs text-slate-700 outline-none focus:ring-2 focus:ring-[#166BA3]/40"
          />
          {search ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
            >
              <X size={13} />
            </button>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => setFiltersOpen((v) => !v)}
          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium ${
            filtersOpen ? 'border-[#166BA3]/30 bg-[#166BA3]/10 text-[#166BA3]' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          <SlidersHorizontal size={14} /> Filtros
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-[#166BA3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#125989]"
        >
          <Upload size={14} /> Subir aquí
        </button>
        <input ref={fileInputRef} type="file" className="hidden" onChange={(e) => handleFiles(e.target.files)} />
      </div>

      {filtersOpen ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 py-2.5">
          <select
            value={filterTaxpayer}
            onChange={(e) => {
              if (e.target.value === 'ALL') resetAll();
              else selectCompany(Number(e.target.value));
            }}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-600"
          >
            <option value="ALL">Empresa: todas</option>
            {companies.map((company) => (
              <option key={company.id} value={company.id}>{company.name}</option>
            ))}
          </select>
          <select
            value={filterYear}
            onChange={(e) => {
              const value = e.target.value;
              onFilterYearChange(value);
              onFilterCategoryChange('ALL');
            }}
            disabled={!selectedCompany}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-600 disabled:opacity-50"
          >
            <option value="ALL">Año: todos</option>
            {years.map((year) => (
              <option key={year.year} value={year.year}>{year.year}</option>
            ))}
          </select>
          <select
            value={filterCategory}
            onChange={(e) => onFilterCategoryChange(e.target.value)}
            disabled={!selectedCompany || filterYear === 'ALL'}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-600 disabled:opacity-50"
          >
            <option value="ALL">Categoría: todas</option>
            {categories.map(([category]) => (
              <option key={category} value={category}>{categoryLabel(category)}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={resetAll}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-800"
          >
            <X size={12} /> Limpiar
          </button>
        </div>
      ) : null}

      <div className="flex min-h-[440px] flex-1 flex-col lg:flex-row">
        {/* Árbol lateral */}
        <aside className="hidden w-64 shrink-0 border-r border-slate-100 py-3 pr-3 lg:block">
          <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Empresas</p>
          <button
            type="button"
            onClick={resetAll}
            className={`mb-0.5 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium transition-colors ${
              filterTaxpayer === 'ALL' ? 'bg-[#166BA3]/10 text-[#166BA3]' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <FolderOpen size={15} className="text-amber-500" />
            Todas las empresas
            <span className="ml-auto text-[9px] font-semibold text-slate-400">{documents.length}</span>
          </button>

          <div className="space-y-0.5">
            {companies.map((company) => {
              const activeCompany = filterTaxpayer === String(company.id);
              return (
                <div key={company.id}>
                  <button
                    type="button"
                    onClick={() => selectCompany(company.id)}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium transition-colors ${
                      activeCompany ? 'bg-[#166BA3]/10 text-[#166BA3]' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Building2 size={14} className={activeCompany ? 'text-[#166BA3]' : 'text-slate-400'} />
                    <span className="min-w-0 flex-1 truncate">{company.name}</span>
                    <span className="text-[9px] font-semibold text-slate-400">{company.count}</span>
                  </button>

                  {activeCompany ? (
                    <div className="ml-4 border-l border-slate-100 pl-1">
                      {Array.from(company.years.values())
                        .sort((a, b) => b.year - a.year)
                        .map((year) => {
                          const activeYear = filterYear === String(year.year);
                          return (
                            <div key={year.year}>
                              <button
                                type="button"
                                onClick={() => selectYear(year.year)}
                                className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                                  activeYear ? 'bg-[#166BA3]/10 font-semibold text-[#166BA3]' : 'text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                <Calendar size={13} className={activeYear ? 'text-[#166BA3]' : 'text-slate-400'} />
                                {year.year}
                                <span className="ml-auto text-[9px] font-semibold text-slate-400">{year.count}</span>
                              </button>
                              {activeYear ? (
                                <div className="ml-4 border-l border-slate-100 pl-1">
                                  {Array.from(year.categories.entries())
                                    .sort((a, b) => categoryLabel(a[0]).localeCompare(categoryLabel(b[0]), 'es'))
                                    .map(([category, count]) => {
                                      const activeCategory = filterCategory === category;
                                      return (
                                        <button
                                          key={category}
                                          type="button"
                                          onClick={() => onFilterCategoryChange(category)}
                                          className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] transition-colors ${
                                            activeCategory ? 'bg-[#166BA3]/10 font-semibold text-[#166BA3]' : 'text-slate-600 hover:bg-slate-100'
                                          }`}
                                        >
                                          <Tag size={12} className={activeCategory ? 'text-[#166BA3]' : 'text-slate-400'} />
                                          <span className="min-w-0 flex-1 truncate">{categoryLabel(category)}</span>
                                          <span className="text-[9px] font-semibold text-slate-400">{count}</span>
                                        </button>
                                      );
                                    })}
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </aside>

        {/* Contenido */}
        <section
          className="relative min-w-0 flex-1 px-0 py-3 lg:px-4"
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) setDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
        >
          <div className="mb-2 flex flex-wrap items-center gap-0.5 text-xs">
            {breadcrumbs.map((crumb, index) => (
              <React.Fragment key={`${crumb.label}-${index}`}>
                {index > 0 ? <ChevronRight size={12} className="text-slate-300" /> : null}
                <button
                  type="button"
                  onClick={crumb.onClick}
                  className={`max-w-[190px] truncate rounded px-1.5 py-0.5 ${
                    index === breadcrumbs.length - 1
                      ? 'font-semibold text-slate-800'
                      : 'text-slate-500 hover:bg-slate-50 hover:text-[#166BA3]'
                  }`}
                >
                  {crumb.label}
                </button>
              </React.Fragment>
            ))}
          </div>

          {loading ? (
            <div className="flex flex-col items-center justify-center py-24 text-slate-400">
              <Loader2 className="h-8 w-8 animate-spin text-[#166BA3]" />
              <p className="mt-2 text-xs">Consultando Bóveda Digital…</p>
            </div>
          ) : showCompanies ? (
            companies.length ? renderCompanyGrid() : (
              <div className="flex flex-col items-center justify-center py-20 text-center">
                <FolderOpen className="h-14 w-14 text-amber-300" />
                <p className="mt-2 text-sm font-semibold text-slate-700">La Bóveda está vacía</p>
                <p className="mt-1 text-xs text-slate-400">Sube el primer documento con el botón “Subir Documento”.</p>
              </div>
            )
          ) : showYears ? (
            years.length ? renderYearGrid() : (
              <div className="flex flex-col items-center justify-center py-20 text-center">
                <FolderOpen className="h-14 w-14 text-amber-300" />
                <p className="mt-2 text-sm font-semibold text-slate-700">Esta empresa no tiene documentos</p>
              </div>
            )
          ) : showCategories ? (
            categories.length ? renderCategoryGrid() : (
              <div className="flex flex-col items-center justify-center py-20 text-center">
                <FolderOpen className="h-14 w-14 text-amber-300" />
                <p className="mt-2 text-sm font-semibold text-slate-700">Este año no tiene documentos</p>
              </div>
            )
          ) : showFiles ? (
            filteredDocs.length ? renderFiles() : (
              <div className="flex flex-col items-center justify-center py-20 text-center">
                <FileText className="h-14 w-14 text-slate-300" />
                <p className="mt-2 text-sm font-semibold text-slate-700">
                  {isSearching ? `No encontramos “${search.trim()}”` : 'Esta categoría no tiene documentos'}
                </p>
                <p className="mt-1 text-xs text-slate-400">Prueba con otro título, empresa, RUC o año.</p>
              </div>
            )
          ) : null}

          {dragging ? (
            <div className="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#166BA3] bg-[#166BA3]/10 backdrop-blur-[1px]">
              <Upload className="h-10 w-10 text-[#166BA3]" />
              <p className="mt-1 text-sm font-bold text-[#166BA3]">Suelta para subir a la Bóveda</p>
              <p className="text-[11px] text-[#166BA3]/70">
                {context.taxpayerId ? 'Se usará la empresa, año y categoría de esta carpeta' : 'Se abrirá la ficha para elegir empresa, año y categoría'}
              </p>
            </div>
          ) : null}
        </section>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[10.5px] text-slate-500">
        <span>{showFiles ? `${filteredDocs.length} documento(s)` : showCompanies ? `${companies.length} empresa(s)` : showYears ? `${years.length} año(s)` : `${categories.length} categoría(s)`}</span>
        <span className="hidden sm:inline">Doble clic para abrir · usa el árbol para navegar empresa → año → categoría</span>
      </div>
    </div>
  );
}
