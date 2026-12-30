'use client';

import React, { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { io } from 'socket.io-client';
import { useAuth } from '@/contexts/AuthContext';
import { MessageSquare, X } from 'lucide-react';

interface ToastItem {
  id: string;
  phone: string;
  clientName: string;
  queueType: string;
  preview: string;
}

const QUEUE_LABELS: Record<string, { label: string; badge: string }> = {
  GERENCIAL_MAYRA: { label: 'Gerencial Mayra', badge: 'bg-purple-100 text-purple-700' },
  COBRANZA: { label: 'Cobranza', badge: 'bg-amber-100 text-amber-800' },
  OPERATIVA_CHICAS: { label: 'Asistentes', badge: 'bg-blue-100 text-[#166BA3]' },
};

export default function WhatsAppToastListener() {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    if (!user) return;

    const isLocal = typeof window !== 'undefined' && window.location.hostname === 'localhost';
    const socketUrl = isLocal ? 'http://localhost:4000' : window.location.origin;

    const socket = io(socketUrl, {
      path: isLocal ? '/socket.io' : '/api/socket.io',
      transports: isLocal ? ['websocket', 'polling'] : ['polling'],
    });

    socket.on('whatsapp:new-message', (data: any) => {
      // Si ya estamos en /whatsapp, no mostrar popup flotante
      if (pathname?.startsWith('/whatsapp')) return;

      const queueType: string = data.queueType || 'OPERATIVA_CHICAS';

      // Filtro por rol: Asistente solo ve OPERATIVA_CHICAS; Mayra ve todas (Gerencial, Cobranza, Operativa)
      if (user.role === 'ASISTENTE' && queueType !== 'OPERATIVA_CHICAS') {
        return;
      }

      const phone = data.phone || data.whatsappPhone || data.clientPhone || '';
      const clientName = data.clientName || phone || 'Cliente WhatsApp';
      const rawMessage =
        data.message && typeof data.message === 'object' ? data.message.content : data.message;
      const preview =
        data.incomingMessage ||
        rawMessage ||
        'Nuevo mensaje de cliente en espera de atención';

      if (!phone) return;

      const id = `${phone}-${Date.now()}`;
      setToasts((prev) => [{ id, phone, clientName, queueType, preview }, ...prev].slice(0, 3));

      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 12000);
    });

    return () => {
      socket.disconnect();
    };
  }, [user, pathname]);

  if (!user || toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[9999] flex flex-col gap-2 max-w-sm w-full pointer-events-none px-3 sm:px-0">
      {toasts.map((t) => {
        const q = QUEUE_LABELS[t.queueType] || QUEUE_LABELS.OPERATIVA_CHICAS;
        return (
          <div
            key={t.id}
            onClick={() => {
              setToasts((prev) => prev.filter((x) => x.id !== t.id));
              router.push(`/whatsapp?phone=${encodeURIComponent(t.phone)}`);
            }}
            className="pointer-events-auto cursor-pointer bg-white border border-slate-200 shadow-xl rounded-2xl p-3.5 flex items-start gap-3 hover:border-[#166BA3] transition-all animate-in fade-in slide-in-from-bottom-3"
          >
            <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <MessageSquare size={18} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#1E2A3C] truncate">{t.clientName}</span>
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${q.badge} shrink-0`}>
                  {q.label}
                </span>
              </div>
              <p className="text-xs text-slate-600 line-clamp-2 mt-0.5">{t.preview}</p>
              <span className="text-[10px] font-semibold text-[#166BA3] mt-1 block">
                Clic para abrir chat →
              </span>
            </div>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setToasts((prev) => prev.filter((x) => x.id !== t.id));
              }}
              className="text-slate-400 hover:text-slate-600 p-0.5"
            >
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
