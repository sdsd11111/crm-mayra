// frontend/src/app/tareas/page.tsx
'use client';

import React, { useState, useEffect, useMemo, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { io } from 'socket.io-client';
import { useAuth } from '@/contexts/AuthContext';
import Navbar from '@/components/Navbar';
import Sidebar from '@/components/Sidebar';
import {
  CheckSquare,
  Calendar,
  Clock,
  CheckCircle,
  XCircle,
  AlertCircle,
  Search,
  Filter,
  Plus,
  Paperclip,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  User,
  Zap,
  RefreshCw,
  X,
  UploadCloud,
  FileText,
  AlertTriangle,
  Download,
} from 'lucide-react';

interface TaskUser {
  id: number;
  fullName: string;
  username: string;
  role: string;
}

interface TaskItem {
  id: number;
  title: string;
  description?: string | null;
  priority: 'URGENTE' | 'ALTA' | 'MEDIA' | 'BAJA';
  status: 'PENDIENTE' | 'COMPLETADA' | 'CANCELADA';
  dueDate?: string | null;
  cancelNote?: string | null;
  fileUrl?: string | null;
  fileName?: string | null;
  fileType?: string | null;
  completedAt?: string | null;
  createdAt: string;
  createdBy?: TaskUser | null;
  assignedTo?: TaskUser | null;
  // Campos de integración Bóveda Digital
  taxpayerId?: number | null;
  serviceTag?: string | null;
  periodYear?: number | null;
  periodMonth?: number | null;
}

function TareasContent() {
  const { user, token, isLoading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  const isAdmin = user?.role === 'ADMIN_MAYRA';

  // Estados de datos
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [assistants, setAssistants] = useState<TaskUser[]>([]);
  const [clientsList, setClientsList] = useState<any[]>([]);
  const [clientSearch, setClientSearch] = useState('');
  const [newTaxpayerId, setNewTaxpayerId] = useState('');
  const [newServiceOption, setNewServiceOption] = useState('NONE');
  const [newCustomService, setNewCustomService] = useState('');
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Filtros
  const initialView = searchParams.get('view') === 'today' ? 'HOY' : 'CALENDARIO';
  const [activeTab, setActiveTab] = useState<'HOY' | 'PROXIMAS' | 'CALENDARIO' | 'TODAS'>(initialView);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDIENTE' | 'COMPLETADA' | 'CANCELADA'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  // Para ADMIN_MAYRA: inicia filtrado por su propio userId (se sobreescribe cuando user carga)
  const [assistantFilter, setAssistantFilter] = useState<string>('ALL');

  // Cuando user carga, si es ADMIN_MAYRA se fija el filtro a su ID
  useEffect(() => {
    if (user?.role === 'ADMIN_MAYRA' && user?.id) {
      setAssistantFilter(String(user.id));
    }
  }, [user?.id, user?.role]);

  // Modales
  const [selectedTask, setSelectedTask] = useState<TaskItem | null>(null);
  const [completeModalTask, setCompleteModalTask] = useState<TaskItem | null>(null);
  const [completeFile, setCompleteFile] = useState<File | null>(null);
  const [cancelModalTask, setCancelModalTask] = useState<TaskItem | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  // Modal "Subir a Bóveda Digital"
  const [uploadTask, setUploadTask] = useState<TaskItem | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadCategory, setUploadCategory] = useState('DECLARACION_IVA');
  const [uploadCompleteTask, setUploadCompleteTask] = useState(true);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [downloadingTaskFile, setDownloadingTaskFile] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(searchParams.get('action') === 'new-task');

  // Formulario de nueva tarea (para Admin)
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newPriority, setNewPriority] = useState<'URGENTE' | 'ALTA' | 'MEDIA' | 'BAJA'>('MEDIA');
  const [newDueDate, setNewDueDate] = useState('');
  const [newAssignedToId, setNewAssignedToId] = useState('');
  const [newFile, setNewFile] = useState<File | null>(null);

  // Calendario
  const today = new Date();
  const [calYear, setCalYear] = useState(today.getFullYear());
  const [calMonth, setCalMonth] = useState(today.getMonth());
  const [selectedDayDate, setSelectedDayDate] = useState<string>('');

  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  // Cargar tareas
  const loadTasks = async (silent = false) => {
    if (!token) return;
    if (!silent) setLoading(true);
    try {
      const url = isAdmin ? '/api/tasks?all=true' : '/api/tasks';
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setTasks(data.tasks || []);
      } else {
        setFeedback({ type: 'error', message: data.message || 'Error al cargar tareas' });
      }
    } catch {
      setFeedback({ type: 'error', message: 'Error de conexión con el servidor.' });
    } finally {
      if (!silent) setLoading(false);
    }
  };

  // Cargar lista de asistentes (para Admin asignar tareas)
  useEffect(() => {
    if (isAdmin && token) {
      fetch('/api/auth/users', {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((r) => r.json())
        .then((d) => {
          if (d.success && d.users) {
            setAssistants(d.users);
          }
        })
        .catch(() => {});

      fetch('/api/clients', {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((r) => r.json())
        .then((d) => {
          const list = d.clients || d.data || (Array.isArray(d) ? d : []);
          setClientsList(list);
        })
        .catch(() => {});
    }
  }, [isAdmin, token]);

  useEffect(() => {
    if (token) {
      loadTasks();
    }
  }, [token, isAdmin]);

  // Tiempo real: Mayra crea/actualiza una tarea → se refresca la lista y el calendario al instante.
  useEffect(() => {
    if (!token) return;
    const isLocal = typeof window !== 'undefined' && window.location.hostname === 'localhost';
    const socketUrl = isLocal ? 'http://localhost:4000' : window.location.origin;

    const socket = io(socketUrl, {
      path: isLocal ? '/socket.io' : '/api/socket.io',
      transports: isLocal ? ['websocket', 'polling'] : ['polling'],
    });

    const refresh = () => loadTasks(true);
    socket.on('task:created', refresh);
    socket.on('task:updated', refresh);
    socket.on('task:deleted', refresh);

    // Respaldo por si el WebSocket se cae en producción (GET silencioso cada 30 s).
    const pollId = window.setInterval(() => loadTasks(true), 30000);

    return () => {
      window.clearInterval(pollId);
      socket.disconnect();
    };
  }, [token, isAdmin]);

  // Descarga directa del adjunto (el enlace de Bunny se abría en otra pestaña)
  const handleDownloadTaskFile = async (task: TaskItem | null) => {
    if (!token || !task) return;
    setDownloadingTaskFile(true);
    try {
      const res = await fetch(`/api/tasks/${task.id}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('No se pudo descargar el archivo.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = task.fileName || `tarea-${task.id}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      if (task.fileUrl) window.open(task.fileUrl, '_blank', 'noopener,noreferrer');
    } finally {
      setDownloadingTaskFile(false);
    }
  };

  // Funciones de fecha
  const toLocalDateStr = (iso?: string | null) => {
    if (!iso) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
    const d = new Date(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const isTodayDate = (dStr?: string | null) => {
    if (!dStr) return false;
    return toLocalDateStr(dStr) === todayStr;
  };

  const isFutureDate = (dStr?: string | null) => {
    if (!dStr) return false;
    return toLocalDateStr(dStr) > todayStr;
  };

  // Tareas filtradas por fecha/tab (respetando assistantFilter)
  const tasksToday = useMemo(() => {
    return tasks.filter((t) => {
      if (assistantFilter !== 'ALL' && String(t.assignedTo?.id) !== assistantFilter) return false;
      return t.dueDate ? isTodayDate(t.dueDate) : isTodayDate(t.createdAt);
    });
  }, [tasks, todayStr, assistantFilter]);

  const tasksFuture = useMemo(() => {
    return tasks.filter((t) => {
      if (assistantFilter !== 'ALL' && String(t.assignedTo?.id) !== assistantFilter) return false;
      return t.dueDate ? isFutureDate(t.dueDate) : false;
    });
  }, [tasks, todayStr, assistantFilter]);

  // Filtrado final compuesto
  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      // 1. Filtro por Pestaña
      if (activeTab === 'HOY') {
        const isMatch = t.dueDate ? isTodayDate(t.dueDate) : isTodayDate(t.createdAt);
        if (!isMatch) return false;
      } else if (activeTab === 'PROXIMAS') {
        const isMatch = t.dueDate ? isFutureDate(t.dueDate) : false;
        if (!isMatch || t.status === 'COMPLETADA' || t.status === 'CANCELADA') return false;
      } else if (activeTab === 'CALENDARIO') {
        const key = t.dueDate ? toLocalDateStr(t.dueDate) : toLocalDateStr(t.createdAt);
        if (selectedDayDate) {
          if (key !== selectedDayDate) return false;
        } else {
          const monthPrefix = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-`;
          if (!key.startsWith(monthPrefix)) return false;
        }
      }

      // 2. Filtro por Estado
      if (statusFilter !== 'ALL' && t.status !== statusFilter) {
        return false;
      }

      // 3. Filtro por Asistente (solo admin)
      if (isAdmin && assistantFilter !== 'ALL') {
        if (String(t.assignedTo?.id) !== assistantFilter) return false;
      }

      // 4. Búsqueda de texto
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const inTitle = t.title.toLowerCase().includes(q);
        const inDesc = t.description ? t.description.toLowerCase().includes(q) : false;
        const inAssignee = t.assignedTo?.fullName.toLowerCase().includes(q);
        if (!inTitle && !inDesc && !inAssignee) return false;
      }

      return true;
    });
  }, [tasks, activeTab, statusFilter, assistantFilter, searchQuery, selectedDayDate, isAdmin, todayStr, calYear, calMonth]);

  // Map de tareas por día para el calendario (respetando assistantFilter)
  const tasksByDay = useMemo(() => {
    const map: Record<string, TaskItem[]> = {};
    tasks.forEach((t) => {
      if (assistantFilter !== 'ALL' && String(t.assignedTo?.id) !== assistantFilter) return;
      const key = t.dueDate ? toLocalDateStr(t.dueDate) : toLocalDateStr(t.createdAt);
      if (!map[key]) map[key] = [];
      map[key].push(t);
    });
    return map;
  }, [tasks, assistantFilter]);

  // Cliente seleccionado en el formulario de nueva tarea
  const selectedClient = useMemo(
    () => clientsList.find((c) => String(c.id) === newTaxpayerId) || null,
    [clientsList, newTaxpayerId]
  );

  // Servicios reales del cliente (servicesBreakdown de cada razón social)
  const clientServiceOptions = useMemo(() => {
    const options: Array<{
      key: string;
      taxpayerId: number;
      taxpayerName: string;
      concepto: string;
      monto: number;
    }> = [];

    (selectedClient?.taxpayers || []).forEach((tp: any) => {
      let parsed: any[] = [];
      const raw = tp?.servicesBreakdown || tp?.declaDetalle;
      if (typeof raw === 'string' && raw.trim().startsWith('[')) {
        try {
          const arr = JSON.parse(raw);
          if (Array.isArray(arr)) parsed = arr;
        } catch {
          parsed = [];
        }
      }

      parsed.forEach((s: any, idx: number) => {
        const concepto = typeof s?.concepto === 'string' ? s.concepto.trim() : '';
        if (!concepto) return;
        options.push({
          key: `${tp.id}::${idx}`,
          taxpayerId: tp.id,
          taxpayerName: tp.razonSocial || 'Razón social',
          concepto,
          monto: Number(s?.monto) || 0,
        });
      });

      // Respaldo para clientes antiguos sin servicesBreakdown
      if (parsed.length === 0 && Number(tp?.autoBillAmount) > 0) {
        const concepto =
          tp?.declaDetalle && !String(tp.declaDetalle).trim().startsWith('[')
            ? String(tp.declaDetalle).trim()
            : 'Honorarios Contables Mensuales';
        options.push({
          key: `${tp.id}::0`,
          taxpayerId: tp.id,
          taxpayerName: tp.razonSocial || 'Razón social',
          concepto,
          monto: Number(tp.autoBillAmount) || 0,
        });
      }
    });

    return options;
  }, [selectedClient]);

  const selectedService = useMemo(
    () => clientServiceOptions.find((s) => s.key === newServiceOption) || null,
    [clientServiceOptions, newServiceOption]
  );

  // Completar tarea
  const handleCompleteTask = async () => {
    if (!completeModalTask || !token) return;
    setActionLoading(true);
    try {
      const formData = new FormData();
      formData.append('status', 'COMPLETADA');
      if (completeFile) {
        formData.append('file', completeFile);
      }

      const res = await fetch(`/api/tasks/${completeModalTask.id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({ type: 'success', message: '¡Tarea completada con éxito!' });
        setCompleteModalTask(null);
        setCompleteFile(null);
        loadTasks();
      } else {
        setFeedback({ type: 'error', message: data.message || 'Error al completar tarea.' });
      }
    } catch {
      setFeedback({ type: 'error', message: 'Error de conexión.' });
    } finally {
      setActionLoading(false);
    }
  };

  // Cancelar tarea
  const handleCancelTask = async () => {
    if (!cancelModalTask || !token) return;
    if (!cancelReason.trim()) {
      setFeedback({ type: 'error', message: 'Debes indicar el motivo de la cancelación.' });
      return;
    }
    setActionLoading(true);
    try {
      const res = await fetch(`/api/tasks/${cancelModalTask.id}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          status: 'CANCELADA',
          cancelNote: cancelReason.trim(),
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({ type: 'success', message: 'Tarea marcada como cancelada.' });
        setCancelModalTask(null);
        setCancelReason('');
        loadTasks();
      } else {
        setFeedback({ type: 'error', message: data.message || 'Error al cancelar tarea.' });
      }
    } catch {
      setFeedback({ type: 'error', message: 'Error de conexión.' });
    } finally {
      setActionLoading(false);
    }
  };

  // Subir documento a Bóveda Digital desde tarea
  const openUploadModal = (t: TaskItem) => {
    setUploadTask(t);
    setUploadFile(null);
    setUploadTitle(t.title);
    setUploadCategory(t.serviceTag || 'OTRO_DOCUMENTO');
    setUploadCompleteTask(true);
  };

  const handleUploadToBoveda = async () => {
    if (!uploadTask || !uploadFile || !token) return;
    if (!uploadTask.taxpayerId) {
      setFeedback({ type: 'error', message: 'Esta tarea no tiene un contribuyente (RUC) vinculado.' });
      return;
    }
    setUploadingDoc(true);
    try {
      const now = new Date();
      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('title', uploadTitle.trim() || uploadTask.title);
      fd.append('taxpayerId', String(uploadTask.taxpayerId));
      fd.append('category', uploadCategory);
      fd.append('periodYear', String(now.getFullYear()));
      fd.append('periodMonth', String(now.getMonth() + 1));
      fd.append('taskId', String(uploadTask.id));
      fd.append('serviceTag', uploadCategory);
      fd.append('completeTask', String(uploadCompleteTask));

      const res = await fetch('/api/documents/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({ type: 'success', message: '✅ Documento subido a Bóveda Digital y tarea actualizada.' });
        setUploadTask(null);
        loadTasks();
      } else {
        setFeedback({ type: 'error', message: data.message || 'Error al subir a Bóveda.' });
      }
    } catch {
      setFeedback({ type: 'error', message: 'Error de conexión al subir documento.' });
    } finally {
      setUploadingDoc(false);
    }
  };

  // Crear tarea (Admin)
  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      setFeedback({ type: 'error', message: 'El título de la tarea es obligatorio.' });
      return;
    }
    setActionLoading(true);
    try {
      const formData = new FormData();
      formData.append('title', newTitle.trim());
      if (newDescription) formData.append('description', newDescription.trim());
      formData.append('priority', newPriority);
      if (newDueDate) formData.append('dueDate', newDueDate);
      if (newAssignedToId) formData.append('assignedToId', newAssignedToId);
      if (selectedClient) {
        const ownerTaxpayerId = selectedService?.taxpayerId || selectedClient.taxpayers?.[0]?.id;
        if (ownerTaxpayerId) formData.append('taxpayerId', String(ownerTaxpayerId));
      }
      const chosenService =
        newServiceOption === 'CUSTOM'
          ? newCustomService.trim()
          : selectedService?.concepto || '';
      if (chosenService) formData.append('serviceName', chosenService);
      if (newFile) formData.append('file', newFile);

      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({ type: 'success', message: 'Tarea creada y asignada exitosamente.' });
        setCreateModalOpen(false);
        setNewTitle('');
        setNewDescription('');
        setNewDueDate('');
        setNewTaxpayerId('');
        setClientSearch('');
        setNewServiceOption('NONE');
        setNewCustomService('');
        setNewFile(null);
        loadTasks();
      } else {
        setFeedback({ type: 'error', message: data.message || 'Error al crear tarea.' });
      }
    } catch {
      setFeedback({ type: 'error', message: 'Error de conexión al crear tarea.' });
    } finally {
      setActionLoading(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center">
        <div className="w-8 h-8 border-3 border-[#166BA3] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!user) return null;

  // Celdas del calendario mensual
  const firstDay = new Date(calYear, calMonth, 1);
  const lastDay = new Date(calYear, calMonth + 1, 0);
  const startDow = firstDay.getDay(); // 0 = Domingo
  const daysInMonth = lastDay.getDate();
  const monthLabel = firstDay.toLocaleDateString('es-EC', { month: 'long', year: 'numeric' });

  const prevMonth = () => {
    if (calMonth === 0) {
      setCalMonth(11);
      setCalYear(calYear - 1);
    } else {
      setCalMonth(calMonth - 1);
    }
    setSelectedDayDate('');
  };

  const nextMonth = () => {
    if (calMonth === 11) {
      setCalMonth(0);
      setCalYear(calYear + 1);
    } else {
      setCalMonth(calMonth + 1);
    }
    setSelectedDayDate('');
  };

  const pendingCount = tasks.filter((t) => t.status === 'PENDIENTE').length;

  return (
    <div className="min-h-screen bg-[#F4F6F9] pb-24 md:pb-12 md:pl-64 overflow-x-hidden max-w-full">
      <Navbar />

      <main className="max-w-[1400px] mx-auto px-3 sm:px-6 lg:px-8 pt-5 space-y-5">
        {/* ENCABEZADO */}
        <div className="bg-white border border-slate-200 shadow-xs rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <div className="w-10 h-10 rounded-xl bg-[#166BA3]/10 text-[#166BA3] flex items-center justify-center">
                <CheckSquare size={20} />
              </div>
              <div>
                <h1 className="text-xl font-bold text-[#1E2A3C]">
                  {isAdmin ? 'Gestión de Tareas y Calendario' : 'Mis Tareas y Calendario'}
                </h1>
                <p className="text-xs text-slate-500">
                  {isAdmin
                    ? 'Supervisa, asigna y da seguimiento a las obligaciones tributarias del equipo.'
                    : 'Tus tareas asignadas y vencimientos del SRI para hoy y los próximos días.'}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => loadTasks()}
              className="p-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold flex items-center gap-1.5 transition-all"
              title="Recargar tareas"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              <span className="hidden sm:inline">Actualizar</span>
            </button>

            {isAdmin && (
              <button
                onClick={() => setCreateModalOpen(true)}
                className="px-4 py-2.5 rounded-xl bg-[#166BA3] hover:bg-[#125582] text-white text-xs font-bold shadow-xs flex items-center gap-1.5 transition-all"
              >
                <Plus size={15} />
                <span>Nueva Tarea</span>
              </button>
            )}
          </div>
        </div>

        {/* FEEDBACK NOTIFICATION */}
        {feedback && (
          <div
            className={`p-3.5 rounded-xl text-xs flex items-center justify-between gap-2 border ${
              feedback.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'success' ? <CheckCircle size={16} /> : <AlertTriangle size={16} />}
              <span>{feedback.message}</span>
            </div>
            <button onClick={() => setFeedback(null)} className="text-current hover:opacity-75">
              <X size={14} />
            </button>
          </div>
        )}

        {/* BARRA DE NAVEGACIÓN Y FILTROS */}
        <div className="bg-white border border-slate-200 shadow-xs rounded-2xl p-4 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            {/* Pestañas Principales */}
            <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl overflow-x-auto">
              <button
                onClick={() => {
                  setActiveTab('HOY');
                  setSelectedDayDate('');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all shrink-0 ${
                  activeTab === 'HOY'
                    ? 'bg-[#166BA3] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Hoy ({tasksToday.length})
              </button>
              <button
                onClick={() => {
                  setActiveTab('PROXIMAS');
                  setSelectedDayDate('');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all shrink-0 ${
                  activeTab === 'PROXIMAS'
                    ? 'bg-[#1E2A3C] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Próximas ({tasksFuture.length})
              </button>
              <button
                onClick={() => setActiveTab('CALENDARIO')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all shrink-0 flex items-center gap-1 ${
                  activeTab === 'CALENDARIO'
                    ? 'bg-[#166BA3] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Calendar size={13} />
                <span>Calendario Mensual</span>
              </button>
            </div>

            {/* Búsqueda y Filtro de Estado */}
            <div className="flex items-center gap-2 flex-wrap">
              <div className="relative flex-1 sm:w-64">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Buscar tarea o cliente..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-8.5 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-[#166BA3]"
                />
              </div>

              {/* Selector de Estado */}
              <select
                value={statusFilter}
                onChange={(e: any) => setStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:border-[#166BA3]"
              >
                <option value="ALL">Todos los estados</option>
                <option value="PENDIENTE">Solo Pendientes</option>
                <option value="COMPLETADA">Solo Completadas</option>
                <option value="CANCELADA">Solo Canceladas</option>
              </select>

              {/* Filtro por asistente (Solo Admin) */}
              {isAdmin && assistants.length > 0 && (
                <select
                  value={assistantFilter}
                  onChange={(e) => setAssistantFilter(e.target.value)}
                  className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:border-[#166BA3]"
                >
                  <option value="ALL">Todo el equipo</option>
                  {assistants.map((a) => (
                    <option key={a.id} value={String(a.id)}>
                      {a.fullName}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        </div>

        {/* VISTA CALENDARIO MENSUAL */}
        {activeTab === 'CALENDARIO' && (
          <div className="bg-white border border-slate-200 shadow-xs rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-[#1E2A3C] capitalize">{monthLabel}</h2>
                <p className="text-xs text-slate-500">
                  Haz clic en cualquier día para expandir las tareas programadas.
                </p>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={prevMonth}
                  className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  onClick={() => {
                    setCalMonth(today.getMonth());
                    setCalYear(today.getFullYear());
                    setSelectedDayDate(todayStr);
                  }}
                  className="px-2.5 py-1 text-xs font-semibold rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700"
                >
                  Mes actual
                </button>
                <button
                  onClick={nextMonth}
                  className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>

            {/* Días de la semana */}
            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-slate-400 uppercase tracking-wider py-1">
              <span>Dom</span>
              <span>Lun</span>
              <span>Mar</span>
              <span>Mié</span>
              <span>Jue</span>
              <span>Vie</span>
              <span>Sáb</span>
            </div>

            {/* Grilla mensual */}
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: startDow }).map((_, i) => (
                <div key={`empty-${i}`} className="h-16 rounded-xl bg-slate-50/50" />
              ))}

              {Array.from({ length: daysInMonth }).map((_, i) => {
                const dayNum = i + 1;
                const dateKey = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
                const dayTasks = tasksByDay[dateKey] || [];
                const isCurrentToday = dateKey === todayStr;
                const isSelected = dateKey === selectedDayDate;

                const pendingInDay = dayTasks.filter((t) => t.status === 'PENDIENTE').length;
                const completedInDay = dayTasks.filter((t) => t.status === 'COMPLETADA').length;

                return (
                  <button
                    key={dateKey}
                    onClick={() => setSelectedDayDate(isSelected ? '' : dateKey)}
                    className={`h-16 p-1.5 rounded-xl border text-left flex flex-col justify-between transition-all ${
                      isSelected
                        ? 'border-[#166BA3] bg-[#166BA3]/10 ring-2 ring-[#166BA3]/20'
                        : isCurrentToday
                        ? 'border-[#166BA3]/60 bg-blue-50/60'
                        : 'border-slate-100 bg-white hover:border-slate-300 hover:bg-slate-50/80'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-xs font-bold ${
                          isCurrentToday ? 'text-[#166BA3] font-extrabold' : 'text-slate-700'
                        }`}
                      >
                        {dayNum}
                      </span>
                      {isCurrentToday && (
                        <span className="text-[9px] font-extrabold bg-[#166BA3] text-white px-1 rounded-sm">
                          HOY
                        </span>
                      )}
                    </div>

                    {dayTasks.length > 0 && (
                      <div className="flex items-center gap-1 flex-wrap">
                        {pendingInDay > 0 && (
                          <span className="text-[9px] font-bold px-1 rounded-sm bg-rose-100 text-rose-700">
                            {pendingInDay} pend.
                          </span>
                        )}
                        {completedInDay > 0 && (
                          <span className="text-[9px] font-bold px-1 rounded-sm bg-emerald-100 text-emerald-700">
                            ✓ {completedInDay}
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {selectedDayDate && (
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700">
                  Mostrando tareas del día: <span className="font-bold text-[#166BA3]">{selectedDayDate}</span>
                </span>
                <button
                  onClick={() => setSelectedDayDate('')}
                  className="text-xs text-[#166BA3] hover:underline font-semibold"
                >
                  Ver todo el mes
                </button>
              </div>
            )}
          </div>
        )}

        {/* LISTADO DE TAREAS */}
        <div className="bg-white border border-slate-200 shadow-xs rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-[#1E2A3C]">
                {activeTab === 'HOY'
                  ? 'Tareas del Día'
                  : activeTab === 'PROXIMAS'
                  ? 'Tareas Próximas'
                  : activeTab === 'CALENDARIO'
                  ? selectedDayDate
                    ? `Tareas del ${selectedDayDate}`
                    : 'Todas las tareas del mes'
                  : 'Todas las Tareas'}
              </h2>
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                {filteredTasks.length}
              </span>
            </div>

            {statusFilter !== 'ALL' && (
              <span className="text-xs text-slate-400">Filtrando por: {statusFilter}</span>
            )}
          </div>

          {loading ? (
            <div className="space-y-3 py-6">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-16 bg-slate-100 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : filteredTasks.length === 0 ? (
            <div className="text-center py-16 text-slate-400 space-y-2">
              <CheckCircle size={36} className="mx-auto text-[#166BA3]/60" />
              <p className="text-sm font-semibold text-slate-600">No hay tareas pendientes en esta vista.</p>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                {activeTab === 'HOY'
                  ? '¡Excelente! Todo lo programado para hoy está completado o no hay vencimientos.'
                  : 'No se encontraron tareas con los filtros seleccionados.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredTasks.map((t) => {
                const isOverdue = t.dueDate && toLocalDateStr(t.dueDate) < todayStr && t.status === 'PENDIENTE';
                const isDueToday = t.dueDate && toLocalDateStr(t.dueDate) === todayStr && t.status === 'PENDIENTE';

                return (
                  <div
                    key={t.id}
                    className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/90 hover:border-[#166BA3]/40 hover:bg-blue-50/30 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 group"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        {/* Prioridad */}
                        <span
                          className={`text-[9px] font-extrabold px-2 py-0.5 rounded-md ${
                            t.priority === 'URGENTE'
                              ? 'bg-rose-100 text-rose-700 border border-rose-200'
                              : t.priority === 'ALTA'
                              ? 'bg-amber-100 text-amber-800 border border-amber-200'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {t.priority}
                        </span>

                        {/* Estado */}
                        <span
                          className={`text-[9px] font-extrabold px-2 py-0.5 rounded-md ${
                            t.status === 'COMPLETADA'
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                              : t.status === 'CANCELADA'
                              ? 'bg-slate-200 text-slate-600'
                              : 'bg-blue-100 text-blue-800 border border-blue-200'
                          }`}
                        >
                          {t.status}
                        </span>

                        {/* Fecha Límite */}
                        {t.dueDate && (
                          <span
                            className={`text-[10px] font-semibold flex items-center gap-1 ${
                              isOverdue
                                ? 'text-rose-600 font-bold'
                                : isDueToday
                                ? 'text-[#166BA3] font-bold'
                                : 'text-slate-500'
                            }`}
                          >
                            <Clock size={11} />
                            Vence: {toLocalDateStr(t.dueDate)}
                            {isDueToday && ' (HOY)'}
                          </span>
                        )}

                        {/* Asignado */}
                        <span className="text-[10px] text-slate-500 flex items-center gap-1">
                          <User size={11} />
                          {t.assignedTo?.fullName?.split(' ')[0] || 'Asignado'}
                        </span>

                        {/* Archivo adjunto */}
                        {t.fileUrl && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDownloadTaskFile(t);
                            }}
                            className="text-[10px] font-semibold text-[#166BA3] hover:underline flex items-center gap-0.5 bg-blue-50 px-1.5 py-0.5 rounded"
                          >
                            <Paperclip size={10} />
                            {t.fileName || 'Adjunto'}
                          </button>
                        )}
                      </div>

                      <h3
                        onClick={() => setSelectedTask(t)}
                        className="text-sm font-bold text-[#1E2A3C] hover:text-[#166BA3] cursor-pointer transition-colors"
                      >
                        {t.title}
                      </h3>

                      {t.description && (
                        <p className="text-xs text-slate-600 line-clamp-1">{t.description}</p>
                      )}

                      {t.cancelNote && (
                        <p className="text-[11px] text-rose-600 italic">Motivo de cancelación: {t.cancelNote}</p>
                      )}
                    </div>

                    {/* Acciones */}
                    <div className="flex items-center gap-2 shrink-0">
                      {t.status === 'PENDIENTE' && (
                        <>
                          {t.taxpayerId && (
                            <button
                              onClick={() => openUploadModal(t)}
                              className="px-3 py-1.5 rounded-lg bg-[#166BA3] hover:bg-[#125582] text-white text-xs font-bold shadow-xs flex items-center gap-1 transition-all"
                              title="Subir documento a Bóveda Digital del cliente"
                            >
                              <UploadCloud size={13} />
                              <span>Subir a Bóveda</span>
                            </button>
                          )}
                          <button
                            onClick={() => {
                              setCompleteModalTask(t);
                              setCompleteFile(null);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs flex items-center gap-1 transition-all"
                            title="Completar tarea y subir comprobante"
                          >
                            <CheckCircle size={13} />
                            <span>Completar</span>
                          </button>

                          <button
                            onClick={() => {
                              setCancelModalTask(t);
                              setCancelReason('');
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-rose-600 hover:bg-rose-50 text-xs font-semibold transition-all"
                            title="Cancelar tarea"
                          >
                            <XCircle size={13} />
                          </button>
                        </>
                      )}

                      <button
                        onClick={() => setSelectedTask(t)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 text-xs font-semibold"
                      >
                        Detalle
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>

      {/* MODAL SUBIR A BÓVEDA DIGITAL */}
      {uploadTask && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-[#166BA3]/10 text-[#166BA3] flex items-center justify-center">
                  <UploadCloud size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#1E2A3C]">Subir a Bóveda Digital</h3>
                  {uploadTask.serviceTag && (
                    <span className="text-[10px] font-bold text-[#166BA3] bg-blue-50 px-1.5 py-0.5 rounded">
                      Etiqueta: {uploadTask.serviceTag}
                    </span>
                  )}
                </div>
              </div>
              <button
                onClick={() => setUploadTask(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Título del Documento *</label>
                <input
                  type="text"
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  className="w-full p-2 border border-slate-200 rounded-xl focus:outline-none focus:border-[#166BA3]"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Servicio / Etiqueta en Bóveda *</label>
                <select
                  value={uploadCategory}
                  onChange={(e) => setUploadCategory(e.target.value)}
                  className="w-full p-2 border border-slate-200 rounded-xl focus:outline-none focus:border-[#166BA3] bg-white"
                >
                  <option value="DECLARACION_IVA">Declaración IVA</option>
                  <option value="DECLARACION_RENTA">Declaración Renta</option>
                  <option value="ANEXO_ATS">Anexo ATS</option>
                  <option value="PLANILLA_IESS_SUT">Planilla IESS / SUT</option>
                  <option value="FIRMA_ELECTRONICA_P12">Firma Electrónica (.p12)</option>
                  <option value="RUC_CERTIFICADO">Certificado RUC</option>
                  <option value="SUPERCIAS_ESTADOS">Supercias / Estados Financieros</option>
                  <option value="OTRO_DOCUMENTO">Otro Documento</option>
                </select>
                <p className="text-[11px] text-slate-400 mt-1">
                  Se archivará automáticamente con la fecha de hoy ({new Date().toLocaleDateString('es-EC')}).
                </p>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Archivo (PDF, XML, Imagen) *</label>
                <input
                  type="file"
                  accept=".pdf,image/*,.xml,.p12"
                  onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                  className="w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-[#166BA3] hover:file:bg-blue-100 cursor-pointer border border-slate-200 rounded-xl p-1.5"
                />
              </div>

              <label className="flex items-center gap-2 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={uploadCompleteTask}
                  onChange={(e) => setUploadCompleteTask(e.target.checked)}
                  className="rounded border-slate-300 text-[#166BA3] focus:ring-[#166BA3]"
                />
                <span className="font-semibold text-slate-700">Marcar tarea como completada al subir</span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setUploadTask(null)}
                className="px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleUploadToBoveda}
                disabled={uploadingDoc || !uploadFile}
                className="px-4 py-2 bg-[#166BA3] hover:bg-[#125582] text-white text-xs font-bold rounded-xl shadow-xs disabled:opacity-50"
              >
                {uploadingDoc ? 'Subiendo...' : 'Subir a Bóveda'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL COMPLETAR TAREA (CON SUBIDA DE PDF OPCIONAL) */}
      {completeModalTask && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <CheckCircle size={18} />
                </div>
                <h3 className="text-sm font-bold text-[#1E2A3C]">Completar Tarea</h3>
              </div>
              <button
                onClick={() => setCompleteModalTask(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-800">{completeModalTask.title}</p>
              <p className="text-xs text-slate-500">
                Puedes adjuntar el comprobante o PDF de declaración del SRI para que quede archivado como respaldo oficial.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 block">
                Comprobante / PDF del SRI (Opcional):
              </label>
              <input
                type="file"
                accept=".pdf,image/*,.xml"
                onChange={(e) => setCompleteFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-[#166BA3] hover:file:bg-blue-100 cursor-pointer border border-slate-200 rounded-xl p-1.5"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCompleteModalTask(null)}
                className="px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleCompleteTask}
                disabled={actionLoading}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-xs disabled:opacity-50"
              >
                {actionLoading ? 'Guardando...' : 'Confirmar Cumplimiento'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CANCELAR TAREA */}
      {cancelModalTask && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center">
                  <XCircle size={18} />
                </div>
                <h3 className="text-sm font-bold text-[#1E2A3C]">Cancelar Tarea</h3>
              </div>
              <button
                onClick={() => setCancelModalTask(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X size={16} />
              </button>
            </div>

            <p className="text-xs text-slate-600">
              Indica la razón por la que se descarta esta tarea (ej: &quot;Cliente suspendió actividades&quot;, &quot;Declaración no aplica este mes&quot;):
            </p>

            <textarea
              rows={3}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Escribe el motivo..."
              className="w-full p-2.5 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-rose-500"
            />

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCancelModalTask(null)}
                className="px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
              >
                Volver
              </button>
              <button
                type="button"
                onClick={handleCancelTask}
                disabled={actionLoading || !cancelReason.trim()}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl shadow-xs disabled:opacity-50"
              >
                {actionLoading ? 'Cancelando...' : 'Confirmar Cancelación'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DETALLE DE TAREA */}
      {selectedTask && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl border border-slate-200 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <span
                  className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md ${
                    selectedTask.priority === 'URGENTE'
                      ? 'bg-rose-100 text-rose-700'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {selectedTask.priority}
                </span>
                <span className="text-xs font-bold text-slate-500">ID #{selectedTask.id}</span>
              </div>
              <button onClick={() => setSelectedTask(null)} className="text-slate-400 hover:text-slate-600">
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <h4 className="text-sm font-bold text-[#1E2A3C]">{selectedTask.title}</h4>
                {selectedTask.description && (
                  <p className="mt-1.5 p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 whitespace-pre-wrap leading-relaxed">
                    {selectedTask.description}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 p-3 bg-slate-50 rounded-xl border border-slate-100">
                <div>
                  <span className="text-[10px] text-slate-400 block font-semibold">Estado</span>
                  <span className="font-bold text-slate-700">{selectedTask.status}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block font-semibold">Fecha Límite</span>
                  <span className="font-bold text-slate-700">
                    {selectedTask.dueDate ? toLocalDateStr(selectedTask.dueDate) : 'Sin fecha fija'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block font-semibold">Asignada a</span>
                  <span className="font-bold text-slate-700">
                    {selectedTask.assignedTo?.fullName || 'Equipo'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block font-semibold">Creada por</span>
                  <span className="font-bold text-slate-700">
                    {selectedTask.createdBy?.fullName || 'Sistema / Mayra'}
                  </span>
                </div>
              </div>

              {selectedTask.fileUrl && (
                <div className="p-3 bg-blue-50/50 rounded-xl border border-blue-100 flex items-center justify-between">
                  <div className="flex items-center gap-2 min-w-0">
                    <Paperclip size={14} className="text-[#166BA3] shrink-0" />
                    <span className="truncate font-semibold text-slate-700">
                      {selectedTask.fileName || 'Archivo adjunto'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownloadTaskFile(selectedTask)}
                    disabled={downloadingTaskFile}
                    className="px-2.5 py-1 text-xs font-bold text-white bg-[#166BA3] hover:bg-[#125989] disabled:opacity-60 rounded-lg shrink-0 inline-flex items-center gap-1"
                  >
                    {downloadingTaskFile ? 'Descargando…' : 'Descargar'} <Download size={12} />
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                onClick={() => setSelectedTask(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CREAR TAREA (ADMIN) */}
      {isAdmin && createModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-[#166BA3]/10 text-[#166BA3] flex items-center justify-center">
                  <Plus size={18} />
                </div>
                <h3 className="text-sm font-bold text-[#1E2A3C]">Crear Nueva Tarea</h3>
              </div>
              <button
                onClick={() => setCreateModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateTask} className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Título de la Tarea *</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Ej: Declaración IVA de Comercial Loja"
                  className="w-full p-2.5 border border-slate-200 rounded-xl focus:outline-none focus:border-[#166BA3]"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Descripción / Instrucciones</label>
                <textarea
                  rows={2}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Instrucciones para la asistente..."
                  className="w-full p-2.5 border border-slate-200 rounded-xl focus:outline-none focus:border-[#166BA3]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Prioridad</label>
                  <select
                    value={newPriority}
                    onChange={(e: any) => setNewPriority(e.target.value)}
                    className="w-full p-2.5 border border-slate-200 rounded-xl focus:outline-none focus:border-[#166BA3]"
                  >
                    <option value="URGENTE">Urgente</option>
                    <option value="ALTA">Alta</option>
                    <option value="MEDIA">Media</option>
                    <option value="BAJA">Baja</option>
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Fecha Límite</label>
                  <input
                    type="date"
                    value={newDueDate}
                    onChange={(e) => setNewDueDate(e.target.value)}
                    className="w-full p-2.5 border border-slate-200 rounded-xl focus:outline-none focus:border-[#166BA3]"
                  />
                </div>
              </div>

              <div className="relative">
                <label className="font-bold text-slate-700 block mb-1">Cliente (Opcional)</label>
                <div className="relative">
                  <input
                    type="text"
                    value={clientSearch}
                    onChange={(e) => {
                      setClientSearch(e.target.value);
                      if (newTaxpayerId) {
                        setNewTaxpayerId('');
                        setNewServiceOption('NONE');
                      }
                    }}
                    placeholder="Escribir nombre, cédula/RUC o teléfono..."
                    className="w-full p-2.5 pr-8 border border-slate-200 rounded-xl focus:outline-none focus:border-[#166BA3]"
                  />
                  {(clientSearch || newTaxpayerId) && (
                    <button
                      type="button"
                      onClick={() => {
                        setClientSearch('');
                        setNewTaxpayerId('');
                        setNewServiceOption('NONE');
                        setNewCustomService('');
                      }}
                      className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
                {clientSearch.trim() && !newTaxpayerId && (
                  <div className="absolute z-30 left-0 right-0 mt-1 max-h-44 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg divide-y divide-slate-100">
                    {clientsList
                      .filter((c) => {
                        const lower = clientSearch.toLowerCase();
                        return (
                          c.fullName?.toLowerCase().includes(lower) ||
                          c.ruc?.toLowerCase().includes(lower) ||
                          c.whatsappPhone?.toLowerCase().includes(lower)
                        );
                      })
                      .slice(0, 12)
                      .map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setNewTaxpayerId(String(c.id));
                            setClientSearch(`${c.fullName}${c.ruc ? ` (${c.ruc})` : ''}`);
                            setNewServiceOption('NONE');
                            setNewCustomService('');
                          }}
                          className="w-full text-left px-3 py-2 hover:bg-blue-50 text-xs flex flex-col"
                        >
                          <span className="font-semibold text-[#1E2A3C]">{c.fullName}</span>
                          <span className="text-[11px] text-slate-500">
                            {c.ruc ? `RUC/CI: ${c.ruc}` : ''} {c.whatsappPhone ? `• ${c.whatsappPhone}` : ''}
                          </span>
                        </button>
                      ))}
                    {clientsList.filter((c) => {
                      const lower = clientSearch.toLowerCase();
                      return (
                        c.fullName?.toLowerCase().includes(lower) ||
                        c.ruc?.toLowerCase().includes(lower) ||
                        c.whatsappPhone?.toLowerCase().includes(lower)
                      );
                    }).length === 0 && (
                      <div className="px-3 py-2 text-xs text-slate-400">No se encontraron clientes</div>
                    )}
                  </div>
                )}
              </div>

              {newTaxpayerId && (
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Servicio del Cliente</label>
                  <select
                    value={newServiceOption}
                    onChange={(e) => setNewServiceOption(e.target.value)}
                    className="w-full p-2.5 border border-slate-200 rounded-xl focus:outline-none focus:border-[#166BA3]"
                  >
                    <option value="NONE">Sin servicio</option>
                    {(() => {
                      const groups = new Map<number, { name: string; services: typeof clientServiceOptions }>();
                      clientServiceOptions.forEach((svc) => {
                        const group = groups.get(svc.taxpayerId);
                        if (group) {
                          group.services.push(svc);
                        } else {
                          groups.set(svc.taxpayerId, { name: svc.taxpayerName, services: [svc] });
                        }
                      });
                      return Array.from(groups.entries()).map(([taxpayerId, group]) => (
                        <optgroup key={taxpayerId} label={group.name}>
                          {group.services.map((svc) => (
                            <option key={svc.key} value={svc.key}>
                              {svc.concepto}
                              {svc.monto > 0
                                ? ` — $${svc.monto.toLocaleString('es-EC', { minimumFractionDigits: 2 })}`
                                : ''}
                            </option>
                          ))}
                        </optgroup>
                      ));
                    })()}
                    <option value="CUSTOM">+ Agregar servicio...</option>
                  </select>
                  {selectedService && (
                    <p className="text-[11px] text-slate-400 mt-1">
                      Servicio configurado en el expediente de {selectedService.taxpayerName}
                    </p>
                  )}
                  {newServiceOption === 'CUSTOM' && (
                    <input
                      type="text"
                      value={newCustomService}
                      onChange={(e) => setNewCustomService(e.target.value)}
                      placeholder="Escribe el nombre del servicio..."
                      className="w-full p-2 mt-1.5 border border-slate-200 rounded-xl focus:outline-none focus:border-[#166BA3]"
                    />
                  )}
                </div>
              )}

              <div>
                <label className="font-bold text-slate-700 block mb-1">Asignar a Asistente</label>
                <select
                  value={newAssignedToId}
                  onChange={(e) => setNewAssignedToId(e.target.value)}
                  className="w-full p-2.5 border border-slate-200 rounded-xl focus:outline-none focus:border-[#166BA3]"
                >
                  <option value="">Asignar a mí misma (Mayra)</option>
                  <option value="ALL_ASSISTANTS">Todas las asistentes</option>
                  {assistants
                    .filter((a) => a.role === 'ASISTENTE')
                    .map((a) => (
                      <option key={a.id} value={String(a.id)}>
                        {a.fullName}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Archivo de Entrada (Opcional)</label>
                <input
                  type="file"
                  onChange={(e) => setNewFile(e.target.files?.[0] || null)}
                  className="w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-[#166BA3] border border-slate-200 rounded-xl p-1.5 cursor-pointer"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(false)}
                  className="px-3 py-2 text-slate-600 hover:bg-slate-100 rounded-xl font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="px-4 py-2 bg-[#166BA3] hover:bg-[#125582] text-white font-bold rounded-xl shadow-xs disabled:opacity-50"
                >
                  {actionLoading ? 'Creando...' : 'Crear Tarea'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function TareasPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center">
          <div className="w-8 h-8 border-3 border-[#166BA3] border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <TareasContent />
    </Suspense>
  );
}
