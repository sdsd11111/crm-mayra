// frontend/src/app/documentos/page.tsx
'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import Navbar from '@/components/Navbar';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  Eye,
  File as FileIcon,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Home,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Loader2,
  MoreVertical,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  DriveFile,
  DriveFolder,
  DriveItemsResponse,
  DriveTreeResponse,
  DriveView,
} from '@/types/docDrive';

// ─── Helpers ────────────────────────────────────────────────────────────────
function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function formatDate(value: string): string {
  try {
    return new Date(value).toLocaleDateString('es-EC', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return '';
  }
}

type FileKind = 'image' | 'pdf' | 'word' | 'excel' | 'archive' | 'text' | 'other';

function fileKind(file: DriveFile): FileKind {
  const mime = (file.mimeType || '').toLowerCase();
  const ext = (file.extension || '').toLowerCase();
  if (mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'svg'].includes(ext)) return 'image';
  if (mime.includes('pdf') || ext === 'pdf') return 'pdf';
  if (mime.includes('word') || ['doc', 'docx', 'odt', 'rtf'].includes(ext)) return 'word';
  if (mime.includes('sheet') || mime.includes('excel') || ['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return 'excel';
  if (mime.includes('zip') || mime.includes('rar') || ['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'archive';
  if (mime.startsWith('text/') || ['txt', 'md', 'json', 'xml'].includes(ext)) return 'text';
  return 'other';
}

function fileVisual(file: DriveFile, size = 38): React.ReactNode {
  const kind = fileKind(file);
  if (kind === 'image') {
    return <img src={file.url} alt={file.name} className="w-full h-full object-cover" loading="lazy" />;
  }
  if (kind === 'pdf') return <FileText size={size} className="text-red-500" strokeWidth={1.6} />;
  if (kind === 'word') return <FileText size={size} className="text-blue-600" strokeWidth={1.6} />;
  if (kind === 'excel') return <FileSpreadsheet size={size} className="text-emerald-600" strokeWidth={1.6} />;
  if (kind === 'archive') return <FileArchive size={size} className="text-amber-600" strokeWidth={1.6} />;
  if (kind === 'text') return <FileText size={size} className="text-slate-500" strokeWidth={1.6} />;
  return <FileIcon size={size} className="text-slate-400" strokeWidth={1.6} />;
}

function folderAncestors(folders: DriveFolder[], folderId: number): number[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const out: number[] = [];
  let current = byId.get(folderId);
  let guard = 0;
  while (current && guard < 60) {
    guard++;
    out.push(current.id);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return out;
}

function flattenFolders(folders: DriveFolder[], parentId: number | null = null, depth = 0): Array<DriveFolder & { depth: number }> {
  const children = folders
    .filter((f) => f.parentId === parentId)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const out: Array<DriveFolder & { depth: number }> = [];
  for (const child of children) {
    out.push({ ...child, depth });
    out.push(...flattenFolders(folders, child.id, depth + 1));
  }
  return out;
}

const VIEW_META: Record<DriveView, { label: string; icon: React.ReactNode }> = {
  home: { label: 'Inicio', icon: <Home size={16} /> },
  images: { label: 'Imágenes', icon: <ImageIcon size={16} /> },
  docs: { label: 'Documentos', icon: <FileText size={16} /> },
  recent: { label: 'Recientes', icon: <Clock size={16} /> },
  trash: { label: 'Papelera', icon: <Trash2 size={16} /> },
};

// ─── Árbol de carpetas ──────────────────────────────────────────────────────
function FolderTreeItem({
  folder,
  allFolders,
  counts,
  currentFolderId,
  expanded,
  onToggle,
  onSelect,
}: {
  folder: DriveFolder;
  allFolders: DriveFolder[];
  counts: Record<string, number>;
  currentFolderId: number | null;
  expanded: Set<number>;
  onToggle: (id: number) => void;
  onSelect: (id: number) => void;
}) {
  const children = allFolders
    .filter((f) => f.parentId === folder.id)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const isOpen = expanded.has(folder.id);
  const active = currentFolderId === folder.id;

  return (
    <div>
      <div
        className={`group flex items-center gap-0.5 rounded-lg pr-1 transition-colors ${
          active ? 'bg-[#166BA3]/10 text-[#166BA3]' : 'text-slate-600 hover:bg-slate-100'
        }`}
      >
        <button
          type="button"
          onClick={() => onToggle(folder.id)}
          className="p-1 rounded text-slate-400 hover:text-slate-600"
          aria-label={isOpen ? 'Contraer' : 'Expandir'}
        >
          {children.length ? (
            isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />
          ) : (
            <span className="block w-[13px]" />
          )}
        </button>
        <button
          type="button"
          onClick={() => onSelect(folder.id)}
          className="flex-1 flex items-center gap-2 py-1.5 min-w-0 text-left"
        >
          <FolderOpen size={15} className="text-amber-500 shrink-0" />
          <span className="truncate text-xs font-medium">{folder.name}</span>
        </button>
        {counts[String(folder.id)] ? (
          <span className="text-[9px] font-semibold text-slate-400">{counts[String(folder.id)]}</span>
        ) : null}
      </div>
      {isOpen && children.length > 0 && (
        <div className="ml-4 border-l border-slate-100 pl-1">
          {children.map((child) => (
            <FolderTreeItem
              key={child.id}
              folder={child}
              allFolders={allFolders}
              counts={counts}
              currentFolderId={currentFolderId}
              expanded={expanded}
              onToggle={onToggle}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Página ─────────────────────────────────────────────────────────────────
export default function MisDocumentosPage() {
  const { user, token, isLoading } = useAuth();
  const router = useRouter();

  const [tree, setTree] = useState<DriveFolder[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [items, setItems] = useState<DriveItemsResponse | null>(null);
  const [view, setView] = useState<DriveView>('home');
  const [currentFolderId, setCurrentFolderId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{ folders: DriveFolder[]; files: DriveFile[] } | null>(null);
  const [searching, setSearching] = useState(false);

  const [typeFilter, setTypeFilter] = useState<'all' | FileKind>('all');
  const [dateFilter, setDateFilter] = useState<'all' | '7' | '30' | 'year'>('all');
  const [sortBy, setSortBy] = useState<'name' | 'recent' | 'oldest' | 'size'>('name');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');

  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadLabel, setUploadLabel] = useState('');

  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renameTarget, setRenameTarget] = useState<{ kind: 'folder' | 'file'; id: number; name: string } | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'folder' | 'file'; id: number; name: string; permanent?: boolean } | null>(null);
  const [previewFile, setPreviewFile] = useState<DriveFile | null>(null);
  const [menu, setMenu] = useState<
    | { x: number; y: number; kind: 'folder'; folder: DriveFolder }
    | { x: number; y: number; kind: 'file'; file: DriveFile }
    | null
  >(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadTargetRef = useRef<number | null>(null);

  const notify = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    window.setTimeout(() => setToast(null), 4200);
  }, []);

  const api = useCallback(
    async (path: string, options: RequestInit = {}): Promise<any> => {
      if (!token) throw new Error('Sesión no disponible.');
      const headers = new Headers(options.headers || {});
      headers.set('Authorization', `Bearer ${token}`);
      if (options.body && !(options.body instanceof FormData)) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await fetch(`/api/doc-drive${path}`, { ...options, headers });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || 'Error del servidor.');
      return json;
    },
    [token],
  );

  const refreshTree = useCallback(async () => {
    if (!token) return;
    const res = (await api('/tree')) as { data: DriveTreeResponse };
    setTree(res.data.folders || []);
    setCounts(res.data.counts || {});
  }, [api, token]);

  const loadItems = useCallback(
    async (folderId: number | null, nextView: DriveView) => {
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams();
        if (nextView !== 'home') qs.set('view', nextView);
        else if (folderId) qs.set('folderId', String(folderId));
        const res = (await api(`/items?${qs.toString()}`)) as { data: DriveItemsResponse };
        setItems(res.data);
      } catch (e: any) {
        const message = e.message || 'No se pudo cargar la carpeta.';
        if (folderId !== null && /no existe|no tienes acceso/i.test(message)) {
          setCurrentFolderId(null);
          setView('home');
          notify('error', 'Esa carpeta ya no existe. Volviste al inicio.');
        } else {
          setError(message);
        }
      } finally {
        setLoading(false);
      }
    },
    [api, notify],
  );

  const refreshAll = useCallback(async () => {
    await Promise.all([refreshTree(), loadItems(currentFolderId, view)]);
  }, [refreshTree, loadItems, currentFolderId, view]);

  useEffect(() => {
    if (!isLoading && !user) router.replace('/login');
  }, [isLoading, user, router]);

  useEffect(() => {
    if (token && user?.role === 'ADMIN_MAYRA') void refreshTree();
  }, [token, user?.role, refreshTree]);

  useEffect(() => {
    if (token && user?.role === 'ADMIN_MAYRA') void loadItems(currentFolderId, view);
  }, [token, user?.role, currentFolderId, view, loadItems]);

  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = (await api(`/search?q=${encodeURIComponent(searchQuery.trim())}`)) as {
          data: { folders: DriveFolder[]; files: DriveFile[] };
        };
        setSearchResults(res.data);
      } catch (e: any) {
        setSearchResults({ folders: [], files: [] });
        notify('error', e.message || 'No se pudo buscar.');
      } finally {
        setSearching(false);
      }
    }, 260);
    return () => window.clearTimeout(timer);
  }, [searchQuery, api, notify]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('crm_docs_layout');
      if (saved === 'grid' || saved === 'list') setLayout(saved);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('crm_docs_layout', layout);
    } catch {
      /* ignore */
    }
  }, [layout]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenu(null);
        setNewFolderOpen(false);
        setRenameTarget(null);
        setDeleteTarget(null);
        setPreviewFile(null);
        setFiltersOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const navigateTo = useCallback(
    (folderId: number | null) => {
      setView('home');
      setCurrentFolderId(folderId);
      setSearchQuery('');
      setSearchResults(null);
      setSelected(new Set());
      setMenu(null);
      if (folderId) {
        const ancestors = folderAncestors(tree, folderId);
        setExpanded((prev) => new Set([...Array.from(prev), ...ancestors]));
      }
    },
    [tree],
  );

  const openView = useCallback((nextView: DriveView) => {
    setView(nextView);
    setCurrentFolderId(null);
    setSearchQuery('');
    setSearchResults(null);
    setSelected(new Set());
    setMenu(null);
  }, []);

  const toggleExpanded = useCallback((id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const folderOptions = useMemo(() => flattenFolders(tree), [tree]);

  const openFilePicker = useCallback((folderId: number | null) => {
    uploadTargetRef.current = folderId;
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  }, []);

  const uploadFiles = useCallback(
    async (files: FileList | File[], folderId: number | null) => {
      const list = Array.from(files).filter(Boolean);
      if (!list.length) return;
      setUploading(true);
      setUploadLabel(`Subiendo ${list.length} archivo${list.length === 1 ? '' : 's'}…`);
      try {
        const form = new FormData();
        for (const file of list) form.append('files', file);
        if (folderId !== null) form.append('folderId', String(folderId));
        const res = (await api('/upload', { method: 'POST', body: form })) as {
          data: DriveFile[];
          errors?: Array<{ file: string; message: string }>;
        };
        const uploaded = res.data?.length || 0;
        const failed = res.errors?.length || 0;
        notify(
          failed ? 'error' : 'success',
          failed
            ? `${uploaded} subido(s), ${failed} con error. ${res.errors?.[0]?.file || ''}: ${res.errors?.[0]?.message || ''}`
            : `${uploaded} archivo(s) subido(s) correctamente.`,
        );
        await refreshAll();
      } catch (e: any) {
        notify('error', e.message || 'No se pudieron subir los archivos.');
      } finally {
        setUploading(false);
        setUploadLabel('');
        uploadTargetRef.current = null;
      }
    },
    [api, notify, refreshAll],
  );

  const createFolder = async () => {
    const name = newFolderName.trim();
    if (!name) return;
    try {
      await api('/folders', {
        method: 'POST',
        body: JSON.stringify({ name, parentId: view === 'home' ? currentFolderId : null }),
      });
      setNewFolderOpen(false);
      setNewFolderName('');
      notify('success', 'Carpeta creada.');
      await refreshAll();
    } catch (e: any) {
      notify('error', e.message || 'No se pudo crear la carpeta.');
    }
  };

  const submitRename = async () => {
    if (!renameTarget) return;
    const value = renameValue.trim();
    if (!value) return;
    try {
      const path = renameTarget.kind === 'folder' ? `/folders/${renameTarget.id}` : `/files/${renameTarget.id}`;
      await api(path, { method: 'PATCH', body: JSON.stringify({ name: value }) });
      setRenameTarget(null);
      notify('success', 'Nombre actualizado.');
      await refreshAll();
    } catch (e: any) {
      notify('error', e.message || 'No se pudo renombrar.');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      const path =
        deleteTarget.kind === 'folder'
          ? `/folders/${deleteTarget.id}`
          : deleteTarget.permanent
            ? `/files/${deleteTarget.id}/permanent`
            : `/files/${deleteTarget.id}`;
      await api(path, { method: 'DELETE' });
      setDeleteTarget(null);
      notify('success', deleteTarget.permanent ? 'Archivo eliminado definitivamente.' : 'Elemento eliminado.');
      await refreshAll();
    } catch (e: any) {
      notify('error', e.message || 'No se pudo eliminar.');
    }
  };

  const downloadFile = async (file: DriveFile) => {
    try {
      const res = await fetch(`/api/doc-drive/files/${file.id}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('No se pudo descargar el archivo.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      notify('error', e.message || 'No se pudo descargar.');
    }
  };

  const openFile = (file: DriveFile) => {
    const kind = fileKind(file);
    if (kind === 'image' || kind === 'pdf') {
      setPreviewFile(file);
      return;
    }
    void downloadFile(file);
  };

  const moveItem = useCallback(
    async (kind: 'folder' | 'file', id: number, targetFolderId: number | null) => {
      try {
        if (kind === 'folder') {
          await api(`/folders/${id}`, { method: 'PATCH', body: JSON.stringify({ parentId: targetFolderId }) });
        } else {
          await api(`/files/${id}`, { method: 'PATCH', body: JSON.stringify({ folderId: targetFolderId }) });
        }
        notify('success', 'Movido correctamente.');
        await refreshAll();
      } catch (e: any) {
        notify('error', e.message || 'No se pudo mover.');
      }
    },
    [api, notify, refreshAll],
  );

  const handleInternalDrop = async (e: React.DragEvent, targetFolderId: number | null) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    const raw = e.dataTransfer.getData('application/x-drive');
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as { kind: 'folder' | 'file'; id: number };
        await moveItem(parsed.kind, parsed.id, targetFolderId);
      } catch {
        /* ignore */
      }
      return;
    }
    if (e.dataTransfer.files?.length) {
      await uploadFiles(e.dataTransfer.files, targetFolderId);
    }
  };

  const restoreFile = async (file: DriveFile) => {
    try {
      await api(`/files/${file.id}/restore`, { method: 'POST' });
      notify('success', 'Archivo restaurado.');
      await refreshAll();
    } catch (e: any) {
      notify('error', e.message || 'No se pudo restaurar.');
    }
  };

  const emptyTrash = async () => {
    if (!window.confirm('¿Vaciar la papelera definitivamente? Esta acción no se puede deshacer.')) return;
    try {
      const res = await api('/trash', { method: 'DELETE' });
      notify('success', res.message || 'Papelera vaciada.');
      await refreshAll();
    } catch (e: any) {
      notify('error', e.message || 'No se pudo vaciar la papelera.');
    }
  };

  const deleteSelected = async () => {
    if (!selected.size) return;
    if (!window.confirm(`¿Enviar ${selected.size} archivo(s) a la papelera?`)) return;
    try {
      for (const id of Array.from(selected)) {
        await api(`/files/${id}`, { method: 'DELETE' });
      }
      setSelected(new Set());
      notify('success', 'Archivos enviados a la papelera.');
      await refreshAll();
    } catch (e: any) {
      notify('error', e.message || 'No se pudieron eliminar todos los archivos.');
    }
  };

  const isSearchMode = searchQuery.trim().length > 0;
  const activeFilters = (typeFilter !== 'all' ? 1 : 0) + (dateFilter !== 'all' ? 1 : 0);

  const rawFolders = isSearchMode ? searchResults?.folders || [] : items?.folders || [];
  const rawFiles = isSearchMode ? searchResults?.files || [] : items?.files || [];

  const visibleFiles = useMemo(() => {
    const now = Date.now();
    let list = [...rawFiles];
    if (typeFilter !== 'all') list = list.filter((f) => fileKind(f) === typeFilter);
    if (dateFilter !== 'all') {
      const limit = dateFilter === '7' ? 7 * 864e5 : dateFilter === '30' ? 30 * 864e5 : 365 * 864e5;
      list = list.filter((f) => now - new Date(f.createdAt).getTime() <= limit);
    }
    switch (sortBy) {
      case 'recent':
        list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        break;
      case 'oldest':
        list.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
        break;
      case 'size':
        list.sort((a, b) => b.sizeBytes - a.sizeBytes);
        break;
      default:
        list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    }
    return list;
  }, [rawFiles, typeFilter, dateFilter, sortBy]);

  const visibleFolders = useMemo(
    () => [...rawFolders].sort((a, b) => a.name.localeCompare(b.name, 'es')),
    [rawFolders],
  );

  const breadcrumbs = isSearchMode
    ? [{ id: null as number | null, name: 'Búsqueda' }]
    : view !== 'home'
      ? [{ id: null as number | null, name: VIEW_META[view].label }]
      : items?.breadcrumbs || [{ id: null as number | null, name: 'Inicio' }];

  const selectedFiles = useMemo(() => rawFiles.filter((f) => selected.has(f.id)), [rawFiles, selected]);
  const canEdit = view === 'home' && !isSearchMode;
  const isTrash = view === 'trash';

  const folderCard = (folder: DriveFolder) => (
    <div
      key={folder.id}
      draggable={canEdit}
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-drive', JSON.stringify({ kind: 'folder', id: folder.id }));
        e.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={(e) => {
        if (canEdit) e.preventDefault();
      }}
      onDrop={(e) => {
        if (canEdit) void handleInternalDrop(e, folder.id);
      }}
      onDoubleClick={() => navigateTo(folder.id)}
      onClick={() => navigateTo(folder.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: Math.min(e.clientX, window.innerWidth - 230), y: Math.min(e.clientY, window.innerHeight - 260), kind: 'folder', folder });
      }}
      className="group relative flex flex-col items-center rounded-xl border border-transparent px-2 py-3 cursor-pointer select-none transition-colors hover:bg-amber-50/70 hover:border-amber-100"
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setMenu({ x: Math.min(e.clientX, window.innerWidth - 230), y: Math.min(e.clientY, window.innerHeight - 260), kind: 'folder', folder });
        }}
        className="absolute right-1 top-1 rounded-md p-1 text-slate-400 opacity-0 transition-opacity hover:bg-white hover:text-slate-700 group-hover:opacity-100"
      >
        <MoreVertical size={14} />
      </button>
      <Folder size={62} className="text-amber-400 fill-amber-300 drop-shadow-sm" strokeWidth={1.1} />
      <p className="mt-1 line-clamp-2 text-center text-xs font-semibold leading-tight text-slate-700">{folder.name}</p>
      <span className="mt-0.5 text-[10px] text-slate-400">
        {counts[String(folder.id)] ? `${counts[String(folder.id)]} archivo(s)` : 'Carpeta'}
      </span>
    </div>
  );

  const fileCard = (file: DriveFile) => {
    const isSelected = selected.has(file.id);
    const kind = fileKind(file);
    return (
      <div
        key={file.id}
        draggable={canEdit}
        onDragStart={(e) => {
          e.dataTransfer.setData('application/x-drive', JSON.stringify({ kind: 'file', id: file.id }));
          e.dataTransfer.effectAllowed = 'move';
        }}
        onClick={(e) => {
          setSelected((prev) => {
            if (e.ctrlKey || e.metaKey) {
              const next = new Set(prev);
              if (next.has(file.id)) next.delete(file.id);
              else next.add(file.id);
              return next;
            }
            return new Set([file.id]);
          });
        }}
        onDoubleClick={() => openFile(file)}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ x: Math.min(e.clientX, window.innerWidth - 230), y: Math.min(e.clientY, window.innerHeight - 260), kind: 'file', file });
        }}
        className={`group relative flex flex-col items-center rounded-xl border px-2 py-3 cursor-pointer select-none transition-all ${
          isSelected
            ? 'border-[#166BA3] bg-[#166BA3]/10 ring-1 ring-[#166BA3]/30'
            : 'border-transparent hover:border-slate-200 hover:bg-slate-50'
        }`}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setMenu({ x: Math.min(e.clientX, window.innerWidth - 230), y: Math.min(e.clientY, window.innerHeight - 260), kind: 'file', file });
          }}
          className="absolute right-1 top-1 rounded-md p-1 text-slate-400 opacity-0 transition-opacity hover:bg-white hover:text-slate-700 group-hover:opacity-100"
        >
          <MoreVertical size={14} />
        </button>
        <div className="flex h-16 w-full items-center justify-center overflow-hidden rounded-lg bg-slate-100/70">
          {kind === 'image' ? (
            <img src={file.url} alt={file.name} className="h-full w-full object-cover" loading="lazy" />
          ) : (
            fileVisual(file, 38)
          )}
        </div>
        <p className="mt-1.5 line-clamp-2 w-full text-center text-[11px] font-semibold leading-tight text-slate-700" title={file.name}>
          {file.name}
        </p>
        <span className="mt-0.5 text-[9.5px] text-slate-400">
          {formatBytes(file.sizeBytes)}
          {isSearchMode && file.folderPath ? ` · ${file.folderPath}` : ''}
        </span>
      </div>
    );
  };

  const fileRow = (file: DriveFile) => {
    const isSelected = selected.has(file.id);
    return (
      <div
        key={file.id}
        draggable={canEdit}
        onDragStart={(e) => {
          e.dataTransfer.setData('application/x-drive', JSON.stringify({ kind: 'file', id: file.id }));
          e.dataTransfer.effectAllowed = 'move';
        }}
        onClick={(e) => {
          setSelected((prev) => {
            if (e.ctrlKey || e.metaKey) {
              const next = new Set(prev);
              if (next.has(file.id)) next.delete(file.id);
              else next.add(file.id);
              return next;
            }
            return new Set([file.id]);
          });
        }}
        onDoubleClick={() => openFile(file)}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ x: Math.min(e.clientX, window.innerWidth - 230), y: Math.min(e.clientY, window.innerHeight - 260), kind: 'file', file });
        }}
        className={`flex cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-2 text-xs last:border-0 ${
          isSelected ? 'bg-[#166BA3]/10' : 'hover:bg-slate-50'
        }`}
      >
        <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-slate-100">
          {fileKind(file) === 'image' ? <img src={file.url} alt="" className="h-full w-full object-cover" /> : fileVisual(file, 18)}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-slate-700">{file.name}</p>
          {isSearchMode && file.folderPath ? <p className="truncate text-[10px] text-slate-400">{file.folderPath}</p> : null}
        </div>
        <span className="hidden w-20 text-right text-[10px] text-slate-400 sm:block">{formatBytes(file.sizeBytes)}</span>
        <span className="hidden w-24 text-right text-[10px] text-slate-400 md:block">{formatDate(file.createdAt)}</span>
        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          {isTrash ? (
            <>
              <button onClick={() => void restoreFile(file)} className="rounded p-1 text-emerald-600 hover:bg-emerald-50" title="Restaurar">
                <RotateCcw size={15} />
              </button>
              <button
                onClick={() => setDeleteTarget({ kind: 'file', id: file.id, name: file.name, permanent: true })}
                className="rounded p-1 text-red-600 hover:bg-red-50"
                title="Eliminar definitivamente"
              >
                <Trash2 size={15} />
              </button>
            </>
          ) : (
            <>
              <button onClick={() => openFile(file)} className="rounded p-1 text-slate-500 hover:bg-slate-100" title="Abrir">
                <Eye size={15} />
              </button>
              <button onClick={() => void downloadFile(file)} className="rounded p-1 text-slate-500 hover:bg-slate-100" title="Descargar">
                <Download size={15} />
              </button>
              <button
                onClick={() => {
                  setRenameTarget({ kind: 'file', id: file.id, name: file.name });
                  setRenameValue(file.name);
                }}
                className="rounded p-1 text-slate-500 hover:bg-slate-100"
                title="Renombrar"
              >
                <Pencil size={15} />
              </button>
              <button
                onClick={() => setDeleteTarget({ kind: 'file', id: file.id, name: file.name })}
                className="rounded p-1 text-red-500 hover:bg-red-50"
                title="Eliminar"
              >
                <Trash2 size={15} />
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F6F9]">
        <Loader2 className="h-8 w-8 animate-spin text-[#166BA3]" />
      </div>
    );
  }

  if (!user) return null;

  if (user.role !== 'ADMIN_MAYRA') {
    return (
      <div className="min-h-screen bg-[#F4F6F9] md:pl-64">
        <Navbar />
        <main className="mx-auto max-w-xl px-4 pt-16">
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
            <FolderOpen className="mx-auto h-12 w-12 text-slate-300" />
            <h1 className="mt-3 text-lg font-bold text-[#1E2A3C]">Módulo privado</h1>
            <p className="mt-1 text-sm text-slate-500">Mis Documentos está disponible únicamente para la administradora.</p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F4F6F9] pb-24 md:pb-10 md:pl-64">
      <Navbar />

      <main className="mx-auto max-w-[1500px] px-3 pt-5 sm:px-5 lg:px-7">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          {/* Encabezado */}
          <div className="flex flex-col gap-4 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#166BA3]/10 text-[#166BA3]">
                <HardDrive size={22} />
              </div>
              <div>
                <h1 className="text-xl font-bold text-[#1E2A3C]">Mis Documentos</h1>
                <p className="text-xs text-slate-500">
                  Carpetas y archivos de Mayra · guardados en Bunny.net con la misma estructura.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) void uploadFiles(e.target.files, uploadTargetRef.current ?? currentFolderId);
                }}
              />
              {!isTrash && (
                <>
                  <button
                    type="button"
                    onClick={() => setNewFolderOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                  >
                    <FolderPlus size={15} className="text-amber-500" /> Nueva carpeta
                  </button>
                  <button
                    type="button"
                    onClick={() => openFilePicker(view === 'home' ? currentFolderId : null)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#166BA3] px-3 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#125989]"
                  >
                    <Upload size={15} /> Subir
                  </button>
                </>
              )}
              {isTrash && (
                <button
                  type="button"
                  onClick={() => void emptyTrash()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-red-700"
                >
                  <Trash2 size={15} /> Vaciar papelera
                </button>
              )}
            </div>
          </div>

          {/* Barra de herramientas */}
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/60 px-3 py-2.5 sm:px-4">
            <button
              type="button"
              onClick={() => openView('home')}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-slate-800"
              title="Ir al inicio"
            >
              <Home size={16} />
            </button>
            <div className="flex min-w-0 flex-wrap items-center gap-0.5 text-xs">
              {breadcrumbs.map((crumb, index) => (
                <React.Fragment key={`${crumb.id}-${index}`}>
                  {index > 0 && <ChevronRight size={12} className="text-slate-300" />}
                  <button
                    type="button"
                    onClick={() => (index === breadcrumbs.length - 1 ? undefined : navigateTo(crumb.id))}
                    className={`max-w-[180px] truncate rounded px-1.5 py-0.5 ${
                      index === breadcrumbs.length - 1
                        ? 'font-semibold text-slate-800'
                        : 'text-slate-500 hover:bg-white hover:text-[#166BA3]'
                    }`}
                  >
                    {crumb.name}
                  </button>
                </React.Fragment>
              ))}
            </div>

            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              <div className="relative">
                <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar archivos y carpetas…"
                  className="w-52 rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-7 text-xs text-slate-700 outline-none focus:ring-2 focus:ring-[#166BA3]/40 sm:w-64"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setFiltersOpen((v) => !v)}
                className={`relative inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium ${
                  filtersOpen || activeFilters ? 'border-[#166BA3]/30 bg-[#166BA3]/10 text-[#166BA3]' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <SlidersHorizontal size={14} /> Filtros
                {activeFilters > 0 && (
                  <span className="ml-0.5 rounded-full bg-[#166BA3] px-1.5 text-[9px] font-bold text-white">{activeFilters}</span>
                )}
              </button>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-600 outline-none"
                title="Ordenar"
              >
                <option value="name">Nombre A–Z</option>
                <option value="recent">Más reciente</option>
                <option value="oldest">Más antiguo</option>
                <option value="size">Tamaño</option>
              </select>

              <div className="flex overflow-hidden rounded-lg border border-slate-200 bg-white">
                <button
                  type="button"
                  onClick={() => setLayout('grid')}
                  className={`p-1.5 ${layout === 'grid' ? 'bg-[#166BA3] text-white' : 'text-slate-500 hover:bg-slate-50'}`}
                  title="Iconos"
                >
                  <LayoutGrid size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setLayout('list')}
                  className={`p-1.5 ${layout === 'list' ? 'bg-[#166BA3] text-white' : 'text-slate-500 hover:bg-slate-50'}`}
                  title="Lista"
                >
                  <List size={14} />
                </button>
              </div>
            </div>

            {filtersOpen && (
              <div className="flex w-full flex-wrap items-center gap-2 border-t border-slate-200/70 pt-2">
                <select
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-600"
                >
                  <option value="all">Tipo: todos</option>
                  <option value="image">Imágenes</option>
                  <option value="pdf">PDF</option>
                  <option value="word">Word</option>
                  <option value="excel">Excel</option>
                  <option value="archive">Comprimidos</option>
                  <option value="text">Texto</option>
                  <option value="other">Otros</option>
                </select>
                <select
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value as typeof dateFilter)}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-600"
                >
                  <option value="all">Fecha: cualquiera</option>
                  <option value="7">Últimos 7 días</option>
                  <option value="30">Últimos 30 días</option>
                  <option value="year">Este año</option>
                </select>
                {(activeFilters > 0 || dateFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setTypeFilter('all');
                      setDateFilter('all');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-500 hover:bg-white hover:text-slate-800"
                  >
                    <X size={12} /> Limpiar filtros
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Cuerpo */}
          <div className="flex min-h-[580px]">
            {/* Panel izquierdo */}
            <aside className="hidden w-60 shrink-0 border-r border-slate-100 p-3 lg:block">
              <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Acceso rápido</p>
              <div className="space-y-0.5">
                {(Object.keys(VIEW_META) as DriveView[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => openView(key)}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium transition-colors ${
                      view === key ? 'bg-[#166BA3]/10 text-[#166BA3]' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span className={view === key ? 'text-[#166BA3]' : 'text-slate-400'}>{VIEW_META[key].icon}</span>
                    {VIEW_META[key].label}
                  </button>
                ))}
              </div>

              <div className="mt-4 flex items-center justify-between px-2 pb-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Carpetas</p>
                <button
                  type="button"
                  onClick={() => setNewFolderOpen(true)}
                  className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  title="Nueva carpeta"
                >
                  <Plus size={14} />
                </button>
              </div>
              <div className="max-h-[430px] overflow-y-auto pr-1">
                {tree.filter((f) => f.parentId === null).length === 0 ? (
                  <p className="px-2 py-2 text-[11px] text-slate-400">Sin carpetas todavía.</p>
                ) : (
                  tree
                    .filter((f) => f.parentId === null)
                    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
                    .map((folder) => (
                      <FolderTreeItem
                        key={folder.id}
                        folder={folder}
                        allFolders={tree}
                        counts={counts}
                        currentFolderId={currentFolderId}
                        expanded={expanded}
                        onToggle={toggleExpanded}
                        onSelect={navigateTo}
                      />
                    ))
                )}
              </div>

              <div className="mt-4 rounded-lg border border-slate-100 bg-slate-50/80 p-2.5">
                <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  <HardDrive size={12} /> Almacenamiento
                </p>
                <p className="mt-1 text-[11px] text-slate-600">
                  {items?.files.length ?? 0} archivo(s) en esta vista
                </p>
                <p className="text-[10px] text-slate-400">Bunny.net · mayracrm</p>
              </div>
            </aside>

            {/* Zona principal */}
            <section
              className="relative min-w-0 flex-1 p-3 sm:p-4"
              onDragOver={(e) => {
                if (canEdit) {
                  e.preventDefault();
                  setDragging(true);
                }
              }}
              onDragLeave={(e) => {
                if (e.currentTarget === e.target) setDragging(false);
              }}
              onDrop={(e) => {
                if (canEdit) void handleInternalDrop(e, currentFolderId);
              }}
            >
              {/* Selector de carpeta móvil */}
              <div className="mb-3 flex items-center gap-2 lg:hidden">
                <select
                  value={currentFolderId ?? ''}
                  onChange={(e) => navigateTo(e.target.value ? parseInt(e.target.value, 10) : null)}
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700"
                >
                  <option value="">Inicio</option>
                  {folderOptions.map((folder) => (
                    <option key={folder.id} value={folder.id}>
                      {'— '.repeat(folder.depth)}
                      {folder.name}
                    </option>
                  ))}
                </select>
              </div>

              {selectedFiles.length > 0 && (
                <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-[#166BA3]/20 bg-[#166BA3]/5 px-3 py-2 text-xs">
                  <span className="font-semibold text-[#166BA3]">{selectedFiles.length} seleccionado(s)</span>
                  <button
                    type="button"
                    onClick={() => setSelected(new Set())}
                    className="rounded px-1.5 py-0.5 text-slate-500 hover:bg-white"
                  >
                    Quitar selección
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteSelected()}
                    className="ml-auto inline-flex items-center gap-1 rounded bg-red-600 px-2 py-1 font-semibold text-white hover:bg-red-700"
                  >
                    <Trash2 size={12} /> Enviar a papelera
                  </button>
                </div>
              )}

              {loading || (isSearchMode && searching && !searchResults) ? (
                <div className="flex flex-col items-center justify-center py-24 text-slate-400">
                  <Loader2 className="h-8 w-8 animate-spin text-[#166BA3]" />
                  <p className="mt-2 text-xs">Abriendo carpeta…</p>
                </div>
              ) : error ? (
                <div className="flex flex-col items-center justify-center py-24 text-center">
                  <AlertCircle className="h-10 w-10 text-red-300" />
                  <p className="mt-2 text-sm font-semibold text-slate-700">{error}</p>
                  <button
                    type="button"
                    onClick={() => void refreshAll()}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#166BA3] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <RefreshCw size={13} /> Reintentar
                  </button>
                </div>
              ) : visibleFolders.length === 0 && visibleFiles.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 py-20 text-center">
                  <FolderOpen className="h-14 w-14 text-amber-300" />
                  <p className="mt-2 text-sm font-semibold text-slate-700">
                    {isSearchMode
                      ? `No encontramos resultados para “${searchQuery.trim()}”`
                      : isTrash
                        ? 'La papelera está vacía'
                        : 'Esta carpeta está vacía'}
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-slate-400">
                    {isSearchMode
                      ? 'Prueba con otro nombre, sin tildes, o revisa los filtros.'
                      : isTrash
                        ? 'Los archivos que elimines aparecerán aquí por si necesitas recuperarlos.'
                        : canEdit
                          ? 'Arrastra archivos aquí desde tu computadora o usa el botón Subir.'
                          : 'No hay elementos para mostrar.'}
                  </p>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openFilePicker(currentFolderId)}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#166BA3] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      <Upload size={13} /> Subir archivos
                    </button>
                  )}
                </div>
              ) : layout === 'grid' ? (
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
                  {visibleFolders.map(folderCard)}
                  {visibleFiles.map(fileCard)}
                </div>
              ) : (
                <div className="overflow-hidden rounded-xl border border-slate-200">
                  <div className="hidden items-center gap-3 border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 sm:flex">
                    <span className="w-8" />
                    <span className="flex-1">Nombre</span>
                    <span className="w-20 text-right">Tamaño</span>
                    <span className="w-24 text-right md:block">Fecha</span>
                    <span className="w-24" />
                  </div>
                  {visibleFolders.map((folder) => (
                    <div
                      key={folder.id}
                      onClick={() => navigateTo(folder.id)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setMenu({ x: Math.min(e.clientX, window.innerWidth - 230), y: Math.min(e.clientY, window.innerHeight - 260), kind: 'folder', folder });
                      }}
                      className="flex cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-2 text-xs last:border-0 hover:bg-amber-50/50"
                    >
                      <div className="flex h-8 w-8 items-center justify-center">
                        <Folder size={22} className="text-amber-400 fill-amber-300" />
                      </div>
                      <p className="flex-1 truncate font-semibold text-slate-700">{folder.name}</p>
                      <span className="w-20 text-right text-[10px] text-slate-400">Carpeta</span>
                      <span className="hidden w-24 md:block" />
                      <span className="w-24" />
                    </div>
                  ))}
                  {visibleFiles.map(fileRow)}
                </div>
              )}

              {dragging && (
                <div className="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#166BA3] bg-[#166BA3]/10 backdrop-blur-[1px]">
                  <Upload className="h-10 w-10 text-[#166BA3]" />
                  <p className="mt-1 text-sm font-bold text-[#166BA3]">Suelta para subir aquí</p>
                  <p className="text-[11px] text-[#166BA3]/70">
                    {currentFolderId ? 'Se guardará en la carpeta actual' : 'Se guardará en la raíz de Mis Documentos'}
                  </p>
                </div>
              )}

              {uploading && (
                <div className="absolute inset-0 z-30 flex flex-col items-center justify-center rounded-xl bg-white/90 backdrop-blur-[1px]">
                  <Loader2 className="h-9 w-9 animate-spin text-[#166BA3]" />
                  <p className="mt-2 text-sm font-semibold text-slate-700">{uploadLabel}</p>
                  <p className="text-[11px] text-slate-400">No cierres esta pestaña</p>
                </div>
              )}
            </section>
          </div>

          {/* Pie */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-4 py-2 text-[10.5px] text-slate-500">
            <span>
              {visibleFolders.length} carpeta(s) · {visibleFiles.length} archivo(s)
              {isSearchMode ? ' encontrados' : ''}
            </span>
            <span className="hidden sm:inline">Doble clic para abrir · clic derecho para más acciones · arrastra para mover</span>
          </div>
        </div>
      </main>

      {/* Menú contextual */}
      {menu && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }} />
          <div className="fixed z-50 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-2xl" style={{ left: menu.x, top: menu.y }}>
            {menu.kind === 'folder' ? (
              <>
                <button
                  type="button"
                  onClick={() => { navigateTo(menu.folder.id); setMenu(null); }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
                >
                  <FolderOpen size={14} className="text-amber-500" /> Abrir
                </button>
                <button
                  type="button"
                  onClick={() => { openFilePicker(menu.folder.id); setMenu(null); }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
                >
                  <Upload size={14} className="text-[#166BA3]" /> Subir aquí
                </button>
                <button
                  type="button"
                  onClick={() => { setRenameTarget({ kind: 'folder', id: menu.folder.id, name: menu.folder.name }); setRenameValue(menu.folder.name); setMenu(null); }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
                >
                  <Pencil size={14} /> Renombrar
                </button>
                <button
                  type="button"
                  onClick={() => { setDeleteTarget({ kind: 'folder', id: menu.folder.id, name: menu.folder.name }); setMenu(null); }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-red-600 hover:bg-red-50"
                >
                  <Trash2 size={14} /> Eliminar
                </button>
              </>
            ) : menu.file.deletedAt ? (
              <>
                <button
                  type="button"
                  onClick={() => { void restoreFile(menu.file); setMenu(null); }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-emerald-700 hover:bg-emerald-50"
                >
                  <RotateCcw size={14} /> Restaurar
                </button>
                <button
                  type="button"
                  onClick={() => { setDeleteTarget({ kind: 'file', id: menu.file.id, name: menu.file.name, permanent: true }); setMenu(null); }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-red-600 hover:bg-red-50"
                >
                  <Trash2 size={14} /> Eliminar definitivamente
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => { openFile(menu.file); setMenu(null); }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
                >
                  <Eye size={14} className="text-[#166BA3]" /> Abrir
                </button>
                <button
                  type="button"
                  onClick={() => { void downloadFile(menu.file); setMenu(null); }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
                >
                  <Download size={14} /> Descargar
                </button>
                <button
                  type="button"
                  onClick={() => { setRenameTarget({ kind: 'file', id: menu.file.id, name: menu.file.name }); setRenameValue(menu.file.name); setMenu(null); }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
                >
                  <Pencil size={14} /> Renombrar
                </button>
                <button
                  type="button"
                  onClick={() => { setDeleteTarget({ kind: 'file', id: menu.file.id, name: menu.file.name }); setMenu(null); }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-red-600 hover:bg-red-50"
                >
                  <Trash2 size={14} /> Enviar a papelera
                </button>
              </>
            )}
          </div>
        </>
      )}

      {/* Modal nueva carpeta */}
      {newFolderOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={(e) => { if (e.target === e.currentTarget) setNewFolderOpen(false); }}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center gap-2">
              <FolderPlus className="h-5 w-5 text-amber-500" />
              <h3 className="text-sm font-bold text-[#1E2A3C]">Nueva carpeta</h3>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Se creará dentro de {currentFolderId ? 'la carpeta actual' : 'Mis Documentos'}.
            </p>
            <input
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void createFolder(); }}
              placeholder="Ej. Contratos 2026"
              className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#166BA3]/40"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setNewFolderOpen(false)} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100">Cancelar</button>
              <button type="button" onClick={() => void createFolder()} disabled={!newFolderName.trim()} className="rounded-lg bg-[#166BA3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#125989] disabled:opacity-50">Crear carpeta</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal renombrar */}
      {renameTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={(e) => { if (e.target === e.currentTarget) setRenameTarget(null); }}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center gap-2">
              <Pencil className="h-5 w-5 text-[#166BA3]" />
              <h3 className="text-sm font-bold text-[#1E2A3C]">Renombrar</h3>
            </div>
            <input
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void submitRename(); }}
              className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#166BA3]/40"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setRenameTarget(null)} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100">Cancelar</button>
              <button type="button" onClick={() => void submitRename()} disabled={!renameValue.trim()} className="rounded-lg bg-[#166BA3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#125989] disabled:opacity-50">Guardar</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal eliminar */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={(e) => { if (e.target === e.currentTarget) setDeleteTarget(null); }}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-red-600" />
              <h3 className="text-sm font-bold text-[#1E2A3C]">
                {deleteTarget.permanent ? 'Eliminar definitivamente' : deleteTarget.kind === 'folder' ? 'Eliminar carpeta' : 'Enviar a papelera'}
              </h3>
            </div>
            <p className="mt-2 text-xs text-slate-600">
              {deleteTarget.kind === 'folder'
                ? `La carpeta “${deleteTarget.name}” solo se puede eliminar si está vacía.`
                : deleteTarget.permanent
                  ? `El archivo “${deleteTarget.name}” se borrará de Bunny.net y no se podrá recuperar.`
                  : `El archivo “${deleteTarget.name}” se moverá a la papelera.`}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteTarget(null)} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100">Cancelar</button>
              <button type="button" onClick={() => void confirmDelete()} className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700">
                {deleteTarget.permanent ? 'Eliminar definitivamente' : 'Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Vista previa */}
      {previewFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={(e) => { if (e.target === e.currentTarget) setPreviewFile(null); }}>
          <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-800">{previewFile.name}</p>
                <p className="text-[10px] text-slate-400">{formatBytes(previewFile.sizeBytes)} · {formatDate(previewFile.createdAt)}</p>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => void downloadFile(previewFile)} className="inline-flex items-center gap-1 rounded-lg bg-[#166BA3] px-2.5 py-1.5 text-xs font-semibold text-white">
                  <Download size={13} /> Descargar
                </button>
                <button type="button" onClick={() => setPreviewFile(null)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
                  <X size={18} />
                </button>
              </div>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-slate-100 p-3">
              {fileKind(previewFile) === 'image' ? (
                <img src={previewFile.url} alt={previewFile.name} className="max-h-[78vh] max-w-full object-contain" />
              ) : (
                <iframe src={previewFile.url} title={previewFile.name} className="h-[78vh] w-full rounded-lg bg-white" />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className={`fixed bottom-24 right-4 z-[60] flex max-w-sm items-start gap-2 rounded-xl border px-3 py-2.5 text-xs shadow-xl md:bottom-6 ${toast.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700'}`}>
          {toast.type === 'success' ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> : <AlertCircle size={16} className="mt-0.5 shrink-0" />}
          <span className="leading-snug">{toast.message}</span>
          <button type="button" onClick={() => setToast(null)} className="ml-1 rounded p-0.5 opacity-60 hover:opacity-100">
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  );
}
