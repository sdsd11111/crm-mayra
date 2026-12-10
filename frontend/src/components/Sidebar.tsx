// frontend/src/components/Sidebar.tsx
'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import {
  LogOut,
  LayoutDashboard,
  Users,
  Shield,
  User,
  MessageSquare,
  FileCheck,
  FolderOpen,
  Settings,
  CheckSquare,
  ChevronRight,
  X,
  Bell,
} from 'lucide-react';

const ROLE_INFO: Record<string, { label: string; color: string; icon: React.ReactNode }> = {
  ADMIN_MAYRA: {
    label: 'Administradora (Mayra)',
    color: 'bg-[#166BA3]/15 text-[#166BA3] border-[#166BA3]/30',
    icon: <Shield size={13} />,
  },
  ASISTENTE: {
    label: 'Asistente Operativo',
    color: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: <User size={13} />,
  },
};

export default function Sidebar() {
  const { user, token, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const { permission, subscribe } = usePushNotifications(
    token,
    user?.role === 'ASISTENTE' ? 'OPERATIVA_CHICAS' : 'GERENCIAL_MAYRA',
  );

  if (!user) return null;

  const currentRole = ROLE_INFO[user.role] || {
    label: user.role === 'ADMIN_MAYRA' ? 'Administradora' : 'Asistente',
    color: 'bg-gray-100 text-gray-700 border-gray-300',
    icon: <User size={13} />,
  };

  const navLinks = [
    { href: '/dashboard', label: 'Dashboard', icon: <LayoutDashboard size={18} /> },
    { href: '/tareas', label: 'Tareas y Calendario', icon: <CheckSquare size={18} /> },
    { href: '/clientes', label: 'Directorio Clientes', icon: <Users size={18} /> },
    ...(user.role === 'ADMIN_MAYRA'
      ? [{ href: '/documentos', label: 'Mis Documentos', icon: <FolderOpen size={18} /> }]
      : []),
    { href: '/whatsapp', label: 'Centro WhatsApp', icon: <MessageSquare size={18} /> },
    { href: '/supercias', label: 'Informes Supercias', icon: <FileCheck size={18} /> },
    ...(user.role === 'ADMIN_MAYRA'
      ? [
        { href: '/configuracion', label: 'Configuración', icon: <Settings size={18} /> },
      ]
      : []),
  ];

  // Ítems para la barra inferior en celular (todos los módulos según rol)
  const mobileBottomItems = [
    { href: '/dashboard', label: 'Inicio', icon: <LayoutDashboard size={18} /> },
    { href: '/tareas', label: 'Tareas', icon: <CheckSquare size={18} /> },
    { href: '/clientes', label: 'Clientes', icon: <Users size={18} /> },
    ...(user.role === 'ADMIN_MAYRA'
      ? [{ href: '/documentos', label: 'Docs', icon: <FolderOpen size={18} /> }]
      : []),
    { href: '/whatsapp', label: 'WhatsApp', icon: <MessageSquare size={18} /> },
    { href: '/supercias', label: 'Supercias', icon: <FileCheck size={18} /> },
    ...(user.role === 'ADMIN_MAYRA'
      ? [{ href: '/configuracion', label: 'Config.', icon: <Settings size={18} /> }]
      : []),
  ];

  const sidebarContent = (
    <div className="h-full flex flex-col justify-between">
      <div>
        {/* Brand Header — Logo limpio */}
        <div className="h-20 px-6 border-b border-gray-100 flex items-center justify-between">
          <Link href="/dashboard" className="flex items-center">
            <img
              src="/Logo.jpg"
              alt="Mayra Castillo"
              className="h-12 w-auto object-contain rounded-md"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          </Link>
          {mobileMenuOpen && (
            <button
              onClick={() => setMobileMenuOpen(false)}
              className="md:hidden p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100"
            >
              <X size={18} />
            </button>
          )}
        </div>

        {/* User Card */}
        <div className="p-4 mx-3 my-3 rounded-xl bg-gray-50/80 border border-gray-100">
          <div className="flex items-center gap-2.5 mb-1.5">
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.fullName || user.username}
                className="w-8 h-8 rounded-full object-cover border border-gray-200"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-[#1E2A3C] text-white flex items-center justify-center text-xs font-bold uppercase shadow-xs">
                {user.username.charAt(0)}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-[#1E2A3C] truncate">{user.fullName || user.username}</p>
              <p className="text-[10px] text-gray-400">@{user.username}</p>
            </div>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${currentRole.color} w-full justify-center`}
          >
            {currentRole.icon}
            <span className="truncate">{currentRole.label}</span>
          </span>
        </div>

        {/* Navigation Menu */}
        <nav className="px-3 space-y-1">
          <p className="text-[10px] uppercase font-bold text-gray-400 tracking-wider px-3 py-1.5">
            Módulos
          </p>
          {navLinks.map((item) => {
            const isActive =
              pathname === item.href ||
              (item.href !== '/dashboard' && pathname?.startsWith(item.href)) ||
              (item.href === '/configuracion' &&
                (pathname === '/configuracion' ||
                  pathname === '/whatsapp/configuracion' ||
                  pathname === '/usuarios'));

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all ${isActive
                    ? 'bg-[#1E2A3C] text-white shadow-xs'
                    : 'text-gray-600 hover:bg-gray-100 hover:text-[#1E2A3C]'
                  }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className={isActive ? 'text-[#166BA3]' : 'text-gray-400'}>{item.icon}</span>
                  <span className="text-xs">{item.label}</span>
                </div>
                <ChevronRight size={14} className={isActive ? 'text-white/70' : 'text-gray-300'} />
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Footer / Logout */}
      <div className="p-4 border-t border-gray-100 bg-white space-y-2">
        {permission === 'default' && (
          <button
            type="button"
            onClick={() => subscribe()}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 hover:bg-amber-100 transition-colors"
          >
            <Bell size={14} />
            <span>Activar notificaciones</span>
          </button>
        )}
        <button
          onClick={() => {
            logout();
            router.replace('/login');
          }}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-semibold text-red-600 bg-red-50/60 border border-red-100 hover:bg-red-50 transition-colors"
        >
          <LogOut size={15} />
          <span>Cerrar Sesión</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* ════════════════════════════════════════════════════════════════════
          BARRA DE NAVEGACIÓN INFERIOR PARA MÓVIL (< md)
          Reemplaza el header de hamburguesa en celulares con todos los botones
      ════════════════════════════════════════════════════════════════════ */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-white/95 backdrop-blur-md border-t border-slate-200/90 shadow-[0_-4px_20px_rgba(0,0,0,0.06)] px-1 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] flex items-center justify-around overflow-x-auto">
        {mobileBottomItems.map((item) => {
          const isActive =
            pathname === item.href ||
            (item.href !== '/dashboard' && pathname?.startsWith(item.href)) ||
            (item.href === '/configuracion' &&
              (pathname === '/configuracion' ||
                pathname === '/whatsapp/configuracion' ||
                pathname === '/usuarios'));

          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center py-1 px-1.5 min-w-[48px] rounded-xl transition-all ${
                isActive
                  ? 'text-[#166BA3] font-bold'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <div className={`p-1 rounded-lg ${isActive ? 'bg-[#166BA3]/10' : ''}`}>
                {item.icon}
              </div>
              <span className="text-[9.5px] mt-0.5 tracking-tight whitespace-nowrap">{item.label}</span>
            </Link>
          );
        })}

        {/* Botón de Cuenta / Cerrar Sesión */}
        <button
          onClick={() => setMobileMenuOpen(true)}
          className={`flex flex-col items-center justify-center py-1 px-1.5 min-w-[48px] rounded-xl transition-all ${
            mobileMenuOpen ? 'text-[#166BA3] font-bold' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <div className="p-1 rounded-lg">
            <User size={18} />
          </div>
          <span className="text-[9.5px] mt-0.5 tracking-tight whitespace-nowrap">Cuenta</span>
        </button>
      </nav>

      {/* ════════════════════════════════════════════════════════════════════
          SIDEBAR FIJO DE ESCRITORIO (md en adelante)
      ════════════════════════════════════════════════════════════════════ */}
      <aside className="hidden md:flex flex-col w-64 bg-white border-r border-gray-200/90 h-screen fixed left-0 top-0 z-30 shadow-xs">
        {sidebarContent}
      </aside>

      {/* ════════════════════════════════════════════════════════════════════
          SHEET / DRAWER LATERAL PARA "MÁS" EN MÓVIL
      ════════════════════════════════════════════════════════════════════ */}
      {mobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-[#1E2A3C]/40 backdrop-blur-xs transition-opacity"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85%] bg-white h-full shadow-2xl z-10 animate-in slide-in-from-right duration-200">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
}
