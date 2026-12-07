// backend/src/routes/tasks.ts
import { Router, Request, Response } from 'express';
import multer from 'multer';
import { Prisma, UserRole } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authenticateToken } from '../middleware/auth';
import { BunnyStorageService } from '../services/BunnyStorageService';
import { SriTaskCronService } from '../services/SriTaskCronService';
import { chargeCompletedTask } from '../services/ServiceBillingService';
import { TaskNotificationService } from '../services/TaskNotificationService';
import { sanitizeTaskForDisplay } from '../utils/taskTextUtils';
import { io } from '../index';

const router = Router();
router.use(authenticateToken);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB
  },
});

/** Origen público del frontend para los enlaces de las alertas de WhatsApp. */
function getRequestOrigin(req: Request): string | undefined {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && /^https?:\/\//i.test(origin)) return origin;
  return undefined;
}

/**
 * GET /api/tasks
 * Devuelve las tareas:
 * - ADMIN_MAYRA: por defecto sus tareas; con ?all=true, todas.
 * - ASISTENTE: SIEMPRE todas las tareas del equipo, para que ambas vean
 *   el trabajo completo y se organicen entre ellas.
 */
router.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    const isAdmin = user.role === 'ADMIN_MAYRA';
    const isAssistant = user.role === 'ASISTENTE';
    const showAll = isAdmin && req.query.all === 'true';

    // Las asistentes ven TODA la cola operativa del equipo (tareas asignadas a
    // cualquier asistente), para que se organicen entre ellas. No ven las
    // tareas internas de supervisión de Mayra.
    const whereCondition: Prisma.TaskWhereInput = isAssistant
      ? { assignedTo: { role: UserRole.ASISTENTE } }
      : showAll
        ? {}
        : { assignedToId: user.id };

    const tasks = await prisma.task.findMany({
      where: whereCondition,
      include: {
        createdBy: {
          select: { id: true, fullName: true, username: true, role: true },
        },
        assignedTo: {
          select: { id: true, fullName: true, username: true, role: true },
        },
      },
      orderBy: [
        { status: 'asc' }, // PENDIENTE primero
        { dueDate: 'asc' },
        { createdAt: 'desc' },
      ],
    });

    const visibleTasks = tasks.map((task) => {
      const safe = sanitizeTaskForDisplay(task);
      if (isAssistant) {
        // Modo ciego: las asistentes no ven montos de servicios.
        const { serviceAmount, ...rest } = safe as any;
        return rest;
      }
      return safe;
    });

    res.json({
      success: true,
      tasks: visibleTasks,
    });
  } catch (error) {
    console.error('Error al listar tareas:', error);
    res.status(500).json({ success: false, message: 'Error interno al consultar tareas.' });
  }
});

/**
 * GET /api/tasks/:id/download
 * Descarga el adjunto de la tarea como archivo (Content-Disposition: attachment),
 * evitando que el navegador abra el link de Bunny en otra pestaña.
 */
router.get('/:id/download', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = parseInt(req.params.id as string, 10);
    if (isNaN(id)) {
      res.status(400).json({ success: false, message: 'ID inválido.' });
      return;
    }

    const task = await prisma.task.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        fileUrl: true,
        fileName: true,
        fileType: true,
        assignedToId: true,
        createdById: true,
      },
    });

    if (!task || !task.fileUrl) {
      res.status(404).json({ success: false, message: 'La tarea no tiene archivos adjuntos.' });
      return;
    }

    const user = req.user!;
    const canAccess =
      user.role === 'ADMIN_MAYRA' ||
      task.assignedToId === user.id ||
      task.createdById === user.id;
    if (!canAccess) {
      res.status(403).json({ success: false, message: 'No tienes acceso a este archivo.' });
      return;
    }

    const upstream = await fetch(task.fileUrl);
    if (!upstream.ok) {
      res.status(502).json({ success: false, message: 'No se pudo obtener el archivo adjunto.' });
      return;
    }

    const buffer = Buffer.from(await upstream.arrayBuffer());
    const rawName = (task.fileName || task.title || `tarea-${id}`).toString().trim();
    const safeName = rawName.replace(/["\r\n]/g, '').slice(0, 150) || `tarea-${id}`;
    const contentType =
      task.fileType || upstream.headers.get('content-type') || 'application/octet-stream';

    res.setHeader('Content-Type', contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
    );
    res.setHeader('Content-Length', String(buffer.length));
    res.send(buffer);
  } catch (error: any) {
    console.error('Error descargando adjunto de tarea:', error);
    res.status(500).json({ success: false, message: 'Error interno al descargar el adjunto.' });
  }
});

/**
 * POST /api/tasks/generate-sri
 * Disparo manual/on-demand del motor de generación de tareas del SRI.
 * Permite a Mayra forzar la evaluación o probar la generación en cualquier momento.
 */
router.post('/generate-sri', async (req: Request, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    if (user.role !== 'ADMIN_MAYRA') {
      res.status(403).json({ success: false, message: 'Solo Administradores pueden ejecutar la generación SRI.' });
      return;
    }

    const { date } = req.body;
    const refDate = date ? new Date(date) : new Date();

    const result = await SriTaskCronService.generateDailySriTasks(refDate);

    res.json({
      success: true,
      message: `Generador SRI completado: ${result.createdTasks} tareas creadas, ${result.skippedExisting} existentes.`,
      result,
    });
  } catch (error: any) {
    console.error('Error en /api/tasks/generate-sri:', error);
    res.status(500).json({ success: false, message: error.message || 'Error al ejecutar generador SRI.' });
  }
});

/**
 * GET /api/tasks/sri-calendar
 * Devuelve el catálogo oficial de obligaciones automatizadas y opcionalmente la
 * vista previa exacta de qué tareas saldrán en un mes/año específico (?year=2026&month=4).
 */
router.get('/sri-calendar', async (req: Request, res: Response): Promise<void> => {
  try {
    const nowEc = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Guayaquil' }));
    const year = req.query.year ? parseInt(String(req.query.year), 10) : nowEc.getFullYear();
    const month = req.query.month ? parseInt(String(req.query.month), 10) : nowEc.getMonth() + 1;

    if (isNaN(year) || isNaN(month) || month < 1 || month > 12) {
      res.status(400).json({ success: false, message: 'Parámetros year/month inválidos.' });
      return;
    }

    const preview = await SriTaskCronService.getMonthlyCalendarPreview(year, month);
    res.json({
      success: true,
      ...preview,
    });
  } catch (error: any) {
    console.error('Error en /api/tasks/sri-calendar:', error);
    res.status(500).json({ success: false, message: error.message || 'Error al consultar calendario automatizado.' });
  }
});

/**
 * POST /api/tasks
 * Crea una nueva tarea (para Mayra o para asistentes), con soporte de subida de archivo opcional
 */
router.post('/', upload.single('file'), async (req: Request, res: Response): Promise<void> => {
  try {
    if (req.user!.role !== 'ADMIN_MAYRA') {
      res.status(403).json({ success: false, message: 'Solo la Ing. Mayra puede crear nuevas tareas.' });
      return;
    }

    const { title, description, priority, dueDate, assignedToId, taxpayerId, serviceName } = req.body;

    if (!title || !title.trim()) {
      res.status(400).json({ success: false, message: 'El título de la tarea es obligatorio.' });
      return;
    }

    const parsedTaxpayerId = taxpayerId ? parseInt(taxpayerId, 10) : null;
    const finalDescription = [
      serviceName ? `Servicio: ${String(serviceName).trim()}` : '',
      description?.trim() || '',
    ]
      .filter(Boolean)
      .join('\n') || null;

    let fileUrl: string | null = null;
    let fileName: string | null = null;
    let fileType: string | null = null;

    if (req.file) {
      fileName = req.file.originalname;
      fileType = req.file.mimetype;
      // Subir archivo a Bunny Storage bajo carpeta tareas/
      const uploadRes = await BunnyStorageService.uploadFile({
        ruc: 'TAREAS',
        year: new Date().getFullYear(),
        category: 'ADJUNTOS',
        fileName: `${Date.now()}_${req.file.originalname}`,
        fileBuffer: req.file.buffer,
        contentType: req.file.mimetype,
      });
      fileUrl = uploadRes.bunnyUrl;
    }

    if (assignedToId === 'ALL_ASSISTANTS') {
      const activeAssistants = await prisma.user.findMany({
        where: { role: 'ASISTENTE', isActive: true },
        select: { id: true },
      });
      const targetIds = activeAssistants.length > 0 ? activeAssistants.map((u) => u.id) : [req.user!.id];
      const createdTasks = await Promise.all(
        targetIds.map((uid) =>
          prisma.task.create({
            data: {
              title: title.trim(),
              description: finalDescription,
              priority: priority || 'MEDIA',
              status: 'PENDIENTE',
              dueDate: dueDate ? new Date(dueDate) : null,
              createdById: req.user!.id,
              assignedToId: uid,
              ...(parsedTaxpayerId ? { taxpayerId: parsedTaxpayerId } : {}),
              fileUrl,
              fileName,
              fileType,
            },
            include: {
              createdBy: { select: { id: true, fullName: true, username: true } },
              assignedTo: { select: { id: true, fullName: true, username: true } },
            },
          })
        )
      );
      createdTasks.forEach((t) => {
        io.emit('task:created', sanitizeTaskForDisplay(t));
        TaskNotificationService.notifyAssignedTask(t, 'CREATED', getRequestOrigin(req));
      });
      res.status(201).json({
        success: true,
        task: sanitizeTaskForDisplay(createdTasks[0]),
        tasks: createdTasks.map((t) => sanitizeTaskForDisplay(t)),
      });
      return;
    }

    const assignedId = assignedToId ? parseInt(assignedToId, 10) : req.user!.id;

    const task = await prisma.task.create({
      data: {
        title: title.trim(),
        description: finalDescription,
        priority: priority || 'MEDIA',
        status: 'PENDIENTE',
        dueDate: dueDate ? new Date(dueDate) : null,
        createdById: req.user!.id,
        assignedToId: assignedId,
        ...(parsedTaxpayerId ? { taxpayerId: parsedTaxpayerId } : {}),
        fileUrl,
        fileName,
        fileType,
      },
      include: {
        createdBy: { select: { id: true, fullName: true, username: true } },
        assignedTo: { select: { id: true, fullName: true, username: true } },
      },
    });

    res.status(201).json({
      success: true,
      message: 'Tarea creada exitosamente.',
      task: sanitizeTaskForDisplay(task),
    });

    // Tiempo real (Dashboard + Calendario) y aviso al asignado.
    io.emit('task:created', sanitizeTaskForDisplay(task));
    TaskNotificationService.notifyAssignedTask(task, 'CREATED', getRequestOrigin(req));
  } catch (error) {
    console.error('Error al crear tarea:', error);
    res.status(500).json({ success: false, message: 'Error interno al crear tarea.' });
  }
});

/**
 * PATCH /api/tasks/:id
 * Actualiza estado (COMPLETADA, PENDIENTE, etc.) o campos de la tarea
 */
router.patch('/:id', upload.single('file'), async (req: Request, res: Response): Promise<void> => {
  try {
    const id = parseInt(req.params.id as string, 10);
    const { status, title, description, priority, dueDate, assignedToId, cancelNote } = req.body;

    if (isNaN(id)) {
      res.status(400).json({ success: false, message: 'ID inválido.' });
      return;
    }

    const previous = await prisma.task.findUnique({
      where: { id },
      select: {
        assignedToId: true,
        createdById: true,
        assignedTo: { select: { role: true } },
      },
    });
    if (!previous) {
      res.status(404).json({ success: false, message: 'Tarea no encontrada.' });
      return;
    }

    const isAdmin = req.user!.role === 'ADMIN_MAYRA';
    const isAssistant = req.user!.role === 'ASISTENTE';
    const ownsTask =
      previous.assignedToId === req.user!.id || previous.createdById === req.user!.id;
    // Las asistentes comparten la cola: pueden gestionar tareas asignadas a
    // cualquier asistente (no las de supervisión de Mayra).
    const assignedToAssistant = previous.assignedTo?.role === 'ASISTENTE';
    if (!isAdmin && !ownsTask && !(isAssistant && assignedToAssistant)) {
      res.status(403).json({
        success: false,
        message: 'Acceso denegado: solo puedes actualizar tareas del equipo operativo.',
      });
      return;
    }
    if (!isAdmin && assignedToId !== undefined) {
      res.status(403).json({
        success: false,
        message: 'Acceso denegado: solo la Ing. Mayra puede reasignar tareas.',
      });
      return;
    }

    const dataToUpdate: any = {};
    if (status) {
      dataToUpdate.status = status;
      if (status === 'COMPLETADA') {
        dataToUpdate.completedAt = new Date();
        dataToUpdate.cancelNote = null;
      } else if (status === 'CANCELADA') {
        dataToUpdate.completedAt = null;
        dataToUpdate.cancelNote = cancelNote ? cancelNote.trim() : null;
      } else {
        dataToUpdate.completedAt = null;
        dataToUpdate.cancelNote = null;
      }
    }
    if (cancelNote !== undefined && !status) dataToUpdate.cancelNote = cancelNote ? cancelNote.trim() : null;
    if (title !== undefined) dataToUpdate.title = title.trim();
    if (description !== undefined) dataToUpdate.description = description ? description.trim() : null;
    if (priority !== undefined) dataToUpdate.priority = priority;
    if (dueDate !== undefined) dataToUpdate.dueDate = dueDate ? new Date(dueDate) : null;
    if (assignedToId !== undefined) dataToUpdate.assignedToId = parseInt(assignedToId, 10);

    if (req.file) {
      dataToUpdate.fileName = req.file.originalname;
      dataToUpdate.fileType = req.file.mimetype;
      const uploadRes = await BunnyStorageService.uploadFile({
        ruc: 'TAREAS',
        year: new Date().getFullYear(),
        category: 'ADJUNTOS',
        fileName: `${Date.now()}_${req.file.originalname}`,
        fileBuffer: req.file.buffer,
        contentType: req.file.mimetype,
      });
      dataToUpdate.fileUrl = uploadRes.bunnyUrl;
    }

    const task = await prisma.$transaction(async (tx) => {
      const updatedTask = await tx.task.update({
        where: { id },
        data: dataToUpdate,
        include: {
          createdBy: { select: { id: true, fullName: true, username: true } },
          assignedTo: { select: { id: true, fullName: true, username: true } },
          taxpayer: { select: { id: true, clientOwnerId: true, razonSocial: true } },
        },
      });

      // Si se marcó COMPLETADA, cargar automáticamente a la cartera usando la
      // función única de cobro (idempotente por obligación y período).
      if (status === 'COMPLETADA') {
        await chargeCompletedTask(tx, updatedTask, req.user?.id ?? null);
      }

      return updatedTask;
    });

    res.json({
      success: true,
      message: 'Tarea actualizada.',
      task: sanitizeTaskForDisplay(task),
    });

    // Tiempo real (Dashboard + Calendario) tras cualquier cambio de estado/fecha.
    io.emit('task:updated', sanitizeTaskForDisplay(task));

    const reassigned =
      dataToUpdate.assignedToId !== undefined &&
      dataToUpdate.assignedToId !== previous.assignedToId;
    if (reassigned) {
      TaskNotificationService.notifyAssignedTask(task, 'REASSIGNED', getRequestOrigin(req));
    }
  } catch (error) {
    console.error('Error al actualizar tarea:', error);
    res.status(500).json({ success: false, message: 'Error interno al actualizar tarea.' });
  }
});

/**
 * DELETE /api/tasks/:id
 * Elimina una tarea
 */
router.delete('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = parseInt(req.params.id as string, 10);
    if (isNaN(id)) {
      res.status(400).json({ success: false, message: 'ID inválido.' });
      return;
    }

    const existingTask = await prisma.task.findUnique({
      where: { id },
      select: { createdById: true, assignedToId: true },
    });
    if (!existingTask) {
      res.status(404).json({ success: false, message: 'Tarea no encontrada.' });
      return;
    }
    if (req.user!.role !== 'ADMIN_MAYRA' && existingTask.createdById !== req.user!.id) {
      res.status(403).json({
        success: false,
        message: 'Acceso denegado: solo la Ing. Mayra puede eliminar tareas.',
      });
      return;
    }

    await prisma.task.delete({ where: { id } });

    io.emit('task:deleted', { id });

    res.json({
      success: true,
      message: 'Tarea eliminada exitosamente.',
    });
  } catch (error) {
    console.error('Error al eliminar tarea:', error);
    res.status(500).json({ success: false, message: 'Error al eliminar tarea.' });
  }
});

export default router;

