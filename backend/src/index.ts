// backend/src/index.ts
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import path from 'path';
import authRoutes from './routes/auth';
import clientRoutes from './routes/clients';
import documentRoutes from './routes/documents';
import docDriveRoutes from './routes/docDrive';
import ledgerRoutes from './routes/ledger';
import whatsappRoutes from './routes/whatsapp';
import zernioRoutes from './routes/zernio';
import superciasRoutes from './routes/supercias';
import taskRoutes from './routes/tasks';
import pushRoutes from './routes/push';
import settingsRoutes from './routes/settings';
import { BillingCron } from './services/BillingCron';
import { SriTaskCronService } from './services/SriTaskCronService';
import { MayraVoiceTaskService } from './services/MayraVoiceTaskService';
import { SuperciasPlanService } from './services/SuperciasPlanService';

const app = express();
const server = http.createServer(app);

const PORT = process.env.PORT || 4000;
const rawCorsOrigin = process.env.CORS_ORIGIN || 'http://localhost:3000';
const parsedCorsOrigins = rawCorsOrigin
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);
const CORS_ORIGIN: string | string[] =
  parsedCorsOrigins.length <= 1
    ? (parsedCorsOrigins[0] || 'http://localhost:3000')
    : parsedCorsOrigins;

// Socket.io para tiempo real (WhatsApp y notificaciones)
export const io = new SocketIOServer(server, {
  cors: {
    origin: CORS_ORIGIN,
    methods: ['GET', 'POST'],
  },
});

io.on('connection', (socket) => {
  console.log(`🔌 Cliente conectado por WebSocket: ${socket.id}`);

  socket.on('disconnect', () => {
    console.log(`🔌 Cliente desconectado: ${socket.id}`);
  });
});

// Middlewares
app.use(cors({
  origin: CORS_ORIGIN,
  credentials: true,
}));
app.use(express.json({
  verify: (req: any, _res, buf) => {
    req.rawBody = buf;
  },
}));

// Servir archivos locales si aplica fallback
app.use('/uploads', express.static(path.resolve(__dirname, '../uploads')));

// Rutas
app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'CRM Mayra Castillo - Backend',
    port: PORT,
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/clients', clientRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/doc-drive', docDriveRoutes);
app.use('/api/ledger', ledgerRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/zernio', zernioRoutes);
app.use('/api/supercias', superciasRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/push', pushRoutes);
app.use('/api/settings', settingsRoutes);

// En pruebas E2E no levantamos puerto ni crons: supertest monta la app en memoria.
const runtimeDisabled =
  process.env.NODE_ENV === 'test' || process.env.SKIP_RUNTIME_INIT === '1';

if (runtimeDisabled) {
  console.log('🧪 Runtime desactivado (modo test): sin listen ni crons.');
} else {
  // Conectar Socket.io a servicios de tareas y crons
  SriTaskCronService.setSocketIo(io);
  MayraVoiceTaskService.setSocketIo(io);

  // Iniciar Cronjob de facturación mensual
  BillingCron.init();

  // Cargar el Plan de Cuentas de Supercias si la tabla está vacía.
  (async () => {
    await SuperciasPlanService.ensureSeeded();
    server.listen(PORT, () => {
      console.log(`🚀 Backend corriendo en http://localhost:${PORT}`);
      console.log(`📡 WebSocket listo en el puerto ${PORT}`);
    });
  })();
}

export { app, server };

