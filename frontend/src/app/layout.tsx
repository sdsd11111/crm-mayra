import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { AuthProvider } from '@/contexts/AuthContext';
import WhatsAppToastListener from '@/components/WhatsAppToastListener';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'CRM · Estudio Contable Mayra Castillo',
  description: 'Sistema Contable, Bóveda Digital y Motor de Cartera',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es">
      <body className={inter.className}>
        <AuthProvider>
          {children}
          <WhatsAppToastListener />
        </AuthProvider>
      </body>
    </html>
  );
}

