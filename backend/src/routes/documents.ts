// backend/src/routes/documents.ts
import { Router, Request, Response } from 'express';
import multer from 'multer';
import { prisma } from '../lib/prisma';
import { authenticateToken } from '../middleware/auth';
import { BunnyStorageService } from '../services/BunnyStorageService';
import { EmailService } from '../services/EmailService';
import { WhatsAppOutboundService } from '../services/WhatsAppOutboundService';
import { chargeCompletedTask } from '../services/ServiceBillingService';
import { DocCategory } from '@prisma/client';

const router = Router();
router.use(authenticateToken);

/** Categorías válidas según el enum DocCategory de Prisma. */
const VALID_DOC_CATEGORIES = Object.values(DocCategory) as string[];

// Multer en memoria para procesar el archivo antes de subirlo a Bunny.net
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024, // Máximo 50MB
  },
});

/**
 * GET /api/documents/client/:clientId
 * Lista todos los documentos de la Bóveda Digital de TODAS las razones sociales
 * pertenecientes a un Cliente Dueño (Bóveda unificada por cliente).
 */
router.get('/client/:clientId', async (req: Request, res: Response): Promise<void> => {
  try {
    const clientId = parseInt(req.params.clientId as string, 10);
    if (isNaN(clientId)) {
      res.status(400).json({ success: false, message: 'ID de cliente inválido.' });
      return;
    }

    const docs = await prisma.document.findMany({
      where: {
        taxpayer: {
          clientOwnerId: clientId,
        },
      },
      include: {
        taxpayer: {
          select: { id: true, razonSocial: true, ruc: true },
        },
        uploadedBy: {
          select: { id: true, username: true, fullName: true, role: true },
        },
      },
      orderBy: [
        { periodYear: 'desc' },
        { createdAt: 'desc' },
      ],
    });

    res.json({
      success: true,
      count: docs.length,
      data: docs,
    });
  } catch (error) {
    console.error('Error al listar documentos del cliente:', error);
    res.status(500).json({ success: false, message: 'Error al consultar la bóveda digital unificada.' });
  }
});

/**
 * GET /api/documents/taxpayer/:id
 * Lista todos los documentos y carpetas de una empresa específica.
 */
router.get('/taxpayer/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const taxpayerId = parseInt(req.params.id as string, 10);
    if (isNaN(taxpayerId)) {
      res.status(400).json({ success: false, message: 'ID de empresa inválido.' });
      return;
    }

    const docs = await prisma.document.findMany({
      where: { taxpayerId },
      include: {
        uploadedBy: {
          select: { id: true, username: true, fullName: true, role: true },
        },
      },
      orderBy: [
        { periodYear: 'desc' },
        { createdAt: 'desc' },
      ],
    });

    res.json({
      success: true,
      count: docs.length,
      data: docs,
    });
  } catch (error) {
    console.error('Error al listar documentos:', error);
    res.status(500).json({ success: false, message: 'Error al consultar la bóveda de documentos.' });
  }
});

/**
 * POST /api/documents/upload
 * Sube un archivo a la Bóveda Digital (Bunny.net o Fallback local).
 */
router.post('/upload', upload.single('file'), async (req: Request, res: Response): Promise<void> => {
  try {
    const file = req.file;
    if (!file) {
      res.status(400).json({ success: false, message: 'No se envió ningún archivo.' });
      return;
    }

    const {
      taxpayerId,
      category,
      title,
      periodYear,
      periodMonth,
      firmaExpira,
      sendByWhatsapp,
      taskId,
      serviceTag,
      completeTask,
    } = req.body;

    if (!taxpayerId || !category || !title || !periodYear) {
      res.status(400).json({
        success: false,
        message: 'Faltan campos obligatorios (taxpayerId, category, title, periodYear).',
      });
      return;
    }

    const categoryValue = String(category);
    if (!VALID_DOC_CATEGORIES.includes(categoryValue)) {
      res.status(400).json({
        success: false,
        message: `Categoría inválida. Opciones: ${VALID_DOC_CATEGORIES.join(', ')}`,
      });
      return;
    }

    const parsedTaxpayerId = parseInt(taxpayerId, 10);
    const parsedYear = parseInt(periodYear, 10);
    const parsedMonth = periodMonth ? parseInt(periodMonth, 10) : null;
    const parsedFirmaExpira =
      firmaExpira && String(firmaExpira).trim()
        ? new Date(String(firmaExpira))
        : null;
    if (parsedFirmaExpira && Number.isNaN(parsedFirmaExpira.getTime())) {
      res.status(400).json({ success: false, message: 'Fecha de expiración de firma inválida.' });
      return;
    }

    const taxpayer = await prisma.taxpayer.findUnique({
      where: { id: parsedTaxpayerId },
      include: { clientOwner: true },
    });

    if (!taxpayer) {
      res.status(404).json({ success: false, message: 'Empresa no encontrada.' });
      return;
    }

    const ruc = taxpayer.ruc || `ID_${taxpayer.id}`;

    // Subir a Bunny.net
    const uploadResult = await BunnyStorageService.uploadFile({
      ruc,
      year: parsedYear,
      category: categoryValue as DocCategory,
      fileName: file.originalname,
      fileBuffer: file.buffer,
      contentType: file.mimetype,
    });

    const parsedTaskId = taskId ? parseInt(taskId, 10) : null;
    const shouldCompleteTask = completeTask === true || completeTask === 'true';
    let documentServiceTag = serviceTag ? String(serviceTag).trim() : (category as string);

    if (parsedTaskId) {
      const task = await prisma.task.findUnique({
        where: { id: parsedTaskId },
        select: {
          assignedToId: true,
          createdById: true,
          description: true,
          assignedTo: { select: { role: true } },
        },
      });
      if (!task) {
        res.status(404).json({ success: false, message: 'Tarea vinculada no encontrada.' });
        return;
      }
      const isAdmin = req.user!.role === 'ADMIN_MAYRA';
      const isAssistant = req.user!.role === 'ASISTENTE';
      const ownsTask =
        task.assignedToId === req.user!.id || task.createdById === req.user!.id;
      const assignedToAssistant = task.assignedTo?.role === 'ASISTENTE';
      if (!isAdmin && !ownsTask && !(isAssistant && assignedToAssistant)) {
        res.status(403).json({
          success: false,
          message: 'Acceso denegado: solo puedes subir documentos a tareas del equipo operativo.',
        });
        return;
      }

      // Si la tarea viene del calendario, guardar el código exacto de la obligación
      // para que el cron no confunda IVA con Retenciones, ATS con RDEP, etc.
      const obligationMatch = /\[OBL:([A-Z0-9_]+):\d{4}-\d{2}\]/.exec(
        task.description || '',
      );
      if (obligationMatch) {
        documentServiceTag = obligationMatch[1];
      }
    }

    // Registrar en Base de Datos (y opcionalmente completar tarea vinculada)
    const doc = await prisma.$transaction(async (tx) => {
      const createdDoc = await tx.document.create({
        data: {
          taxpayerId: parsedTaxpayerId,
          category: categoryValue as DocCategory,
          title: title.trim(),
          periodYear: parsedYear,
          periodMonth: parsedMonth,
          bunnyPath: uploadResult.bunnyPath,
          bunnyUrl: uploadResult.bunnyUrl,
          fileType: uploadResult.fileType,
          uploadedById: req.user!.id,
          taskId: parsedTaskId,
          serviceTag: documentServiceTag,
          sentByWhatsapp: Boolean(sendByWhatsapp),
        },
      });

      // Si el archivo subido es la firma electrónica (.p12), reflejarlo en la ficha
      // de la empresa: guardar la URL del archivo y, si viene, la fecha de expiración.
      if (categoryValue === 'FIRMA_ELECTRONICA_P12') {
        await tx.taxpayer.update({
          where: { id: parsedTaxpayerId },
          data: {
            firmaFileUrl: uploadResult.bunnyUrl,
            ...(parsedFirmaExpira ? { firmaExpira: parsedFirmaExpira } : {}),
          },
        });
      }

      if (parsedTaskId && shouldCompleteTask) {
        const completedTask = await tx.task.update({
          where: { id: parsedTaskId },
          data: { status: 'COMPLETADA', completedAt: new Date() },
          include: {
            taxpayer: { select: { id: true, clientOwnerId: true, razonSocial: true } },
          },
        });

        // Cobro único e idempotente: manda el monto configurado en la tarea,
        // no una adivinanza por texto del desglose.
        await chargeCompletedTask(tx, completedTask, req.user?.id ?? null);
      }

      return createdDoc;
    });

    res.status(201).json({
      success: true,
      message: 'Documento subido y registrado con éxito en la Bóveda Digital.',
      data: doc,
    });
  } catch (error) {
    console.error('Error al subir documento:', error);
    res.status(500).json({ success: false, message: 'Error interno al procesar el documento.' });
  }
});

/**
 * POST /api/documents/from-chat-media
 * Promociona un archivo multimedia recibido por WhatsApp a la Bóveda Digital.
 * No re-sube el archivo: crea un registro Document apuntando a la URL existente en BunnyCDN.
 * Requiere: chatMessageId, taxpayerId, category, title, periodYear (opcional), periodMonth (opcional).
 */
router.post('/from-chat-media', async (req: Request, res: Response): Promise<void> => {
  try {
    const { chatMessageId, taxpayerId, category, title, periodYear, periodMonth } = req.body;

    if (!chatMessageId || !taxpayerId || !category || !title) {
      res.status(400).json({
        success: false,
        message: 'Faltan campos obligatorios: chatMessageId, taxpayerId, category, title.',
      });
      return;
    }

    const parsedTaxpayerId = parseInt(taxpayerId, 10);
    const parsedYear = periodYear ? parseInt(periodYear, 10) : new Date().getFullYear();
    const parsedMonth = periodMonth ? parseInt(periodMonth, 10) : null;

    // Verificar que la empresa existe
    const taxpayer = await prisma.taxpayer.findUnique({
      where: { id: parsedTaxpayerId },
    });
    if (!taxpayer) {
      res.status(404).json({ success: false, message: 'Empresa (Taxpayer) no encontrada.' });
      return;
    }

    // Obtener el mensaje de chat con su mediaUrl
    const chatMsg = await prisma.chatMessage.findUnique({
      where: { id: parseInt(chatMessageId, 10) },
    });
    if (!chatMsg || !chatMsg.mediaUrl) {
      res.status(404).json({
        success: false,
        message: 'Mensaje no encontrado o no tiene archivo adjunto.',
      });
      return;
    }
    const chatMediaUrl: string = chatMsg.mediaUrl;

    // Verificar que el category sea un DocCategory válido del esquema actual
    const categoryValue = String(category);
    if (!VALID_DOC_CATEGORIES.includes(categoryValue)) {
      res.status(400).json({
        success: false,
        message: `Categoría inválida. Opciones: ${VALID_DOC_CATEGORIES.join(', ')}`,
      });
      return;
    }

    // Determinar fileType por nombre de archivo, extensión de la URL o mimeType
    const pathFromUrl = (() => {
      try {
        return new URL(chatMediaUrl, 'http://local').pathname;
      } catch {
        return chatMediaUrl;
      }
    })();
    const rawFileName = chatMsg.fileName || pathFromUrl.split('/').pop() || '';
    const rawExt = rawFileName.includes('.') ? rawFileName.split('.').pop() || '' : '';
    const mimeExt = chatMsg.mimeType ? String(chatMsg.mimeType).split('/')[1] : '';
    const fileType =
      rawExt.toLowerCase().replace(/[^a-z0-9]/g, '') ||
      String(mimeExt).toLowerCase().replace(/[^a-z0-9]/g, '') ||
      'bin';

    // Generar bunnyPath derivado desde la URL existente (sin reubicar el archivo)
    // El path es informativo; la URL real ya está en BunnyCDN bajo chat-media/
    const bunnyPath = chatMediaUrl.startsWith('http')
      ? chatMediaUrl.split('/').slice(3).join('/') // extrae path desde URL pública
      : chatMediaUrl.replace(/^\/uploads\//, '');

    // Crear registro en Document apuntando a la URL de chat-media existente.
    // Si es una firma .p12, reflejarla también en la ficha de la empresa.
    const doc = await prisma.$transaction(async (tx) => {
      const createdDoc = await tx.document.create({
        data: {
          taxpayerId: parsedTaxpayerId,
          category: categoryValue as DocCategory,
          title: title.trim(),
          periodYear: parsedYear,
          periodMonth: parsedMonth,
          bunnyPath,
          bunnyUrl: chatMediaUrl,
          fileType,
          uploadedById: req.user!.id,
          sentByWhatsapp: false,
        },
      });

      if (categoryValue === 'FIRMA_ELECTRONICA_P12') {
        await tx.taxpayer.update({
          where: { id: parsedTaxpayerId },
          data: { firmaFileUrl: chatMediaUrl },
        });
      }

      return createdDoc;
    });

    res.status(201).json({
      success: true,
      message: 'Archivo de chat guardado en la Bóveda Digital exitosamente.',
      data: doc,
    });
  } catch (error: any) {
    console.error('Error al guardar media de chat en Bóveda:', error);
    res.status(500).json({ success: false, message: error.message || 'Error interno.' });
  }
});

/**
 * POST /api/documents/:id/send-email
 * Envía un documento de la bóveda digital por correo electrónico oficial al cliente.
 */
router.post('/:id/send-email', async (req: Request, res: Response): Promise<void> => {
  try {
    const docId = parseInt(req.params.id as string, 10);
    const { recipientEmail, customNotes } = req.body;

    if (isNaN(docId)) {
      res.status(400).json({ success: false, message: 'ID de documento inválido.' });
      return;
    }

    const doc = await prisma.document.findUnique({
      where: { id: docId },
      include: {
        taxpayer: {
          include: {
            clientOwner: true,
          },
        },
      },
    });

    if (!doc) {
      res.status(404).json({ success: false, message: 'Documento no encontrado en la bóveda.' });
      return;
    }

    const targetEmail = recipientEmail?.trim() || doc.taxpayer.email || doc.taxpayer.clientOwner.email;
    if (!targetEmail) {
      res.status(400).json({
        success: false,
        message: 'No se encontró un correo registrado para este cliente ni se proporcionó un destinatario.',
      });
      return;
    }

    const clientName = doc.taxpayer.clientOwner.fullName || doc.taxpayer.razonSocial;
    const emailHtml = EmailService.getDocumentDeliveryHtml({
      clientName,
      documentTitle: doc.title,
      notes: customNotes,
    });

    const emailResult = await EmailService.sendEmail({
      to: targetEmail,
      subject: `Documento Contable: ${doc.title} - ${doc.taxpayer.razonSocial}`,
      html: emailHtml,
      attachments: [
        {
          filename: `${doc.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.${doc.fileType}`,
          path: doc.bunnyUrl,
        },
      ],
    });

    if (!emailResult.success) {
      res.status(500).json({
        success: false,
        message: `Error al enviar el correo: ${emailResult.error}`,
      });
      return;
    }

    res.json({
      success: true,
      message: `Documento enviado con éxito a ${targetEmail}`,
      messageId: emailResult.messageId,
    });
  } catch (error: any) {
    console.error('Error enviando documento por correo:', error);
    res.status(500).json({ success: false, message: error.message || 'Error interno del servidor.' });
  }
});

/**
 * POST /api/documents/:id/send-whatsapp
 * Envía un documento de la bóveda digital por WhatsApp al cliente (URL del archivo en BunnyCDN).
 */
router.post('/:id/send-whatsapp', async (req: Request, res: Response): Promise<void> => {
  try {
    const docId = parseInt(req.params.id as string, 10);
    const { phone } = req.body;

    if (isNaN(docId)) {
      res.status(400).json({ success: false, message: 'ID de documento inválido.' });
      return;
    }

    const doc = await prisma.document.findUnique({
      where: { id: docId },
      include: {
        taxpayer: {
          include: { clientOwner: true },
        },
      },
    });

    if (!doc) {
      res.status(404).json({ success: false, message: 'Documento no encontrado en la bóveda.' });
      return;
    }

    const targetPhone = phone || doc.taxpayer.clientOwner.whatsappPhone;
    if (!targetPhone || targetPhone.startsWith('PENDING_')) {
      res.status(400).json({
        success: false,
        message: 'El cliente no tiene número de WhatsApp registrado.',
      });
      return;
    }

    const clientName = doc.taxpayer.clientOwner.fullName || doc.taxpayer.razonSocial;
    const caption =
      `📄 *${doc.title}*\n` +
      `Empresa: ${doc.taxpayer.razonSocial}\n` +
      `Categoría: ${doc.category.replace(/_/g, ' ')}\n\n` +
      `_Enviado por Estudio Contable Mayra Castillo_`;

    // Enviar como documento/media: Zernio principal, Evolution como respaldo
    const sendRes = await WhatsAppOutboundService.sendMedia({
      phone: targetPhone,
      mediaUrl: doc.bunnyUrl,
      caption,
      mediaType: 'document',
      fileName: `${doc.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.${doc.fileType || 'pdf'}`,
    });

    if (!sendRes.success) {
      res.status(502).json({
        success: false,
        message: `Error al enviar por WhatsApp: ${sendRes.error || 'ningún canal de WhatsApp respondió'}`,
      });
      return;
    }

    res.json({
      success: true,
      message: `Documento "${doc.title}" enviado por WhatsApp a ${clientName} (${targetPhone}).`,
    });
  } catch (error: any) {
    console.error('Error enviando documento por WhatsApp:', error);
    res.status(500).json({ success: false, message: error.message || 'Error interno del servidor.' });
  }
});

/**
 * GET /api/documents/:id/download
 * Descarga el archivo directamente (sin abrir el link de Bunny).
 */
router.get('/:id/download', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = parseInt(req.params.id as string, 10);
    if (isNaN(id)) {
      res.status(400).json({ success: false, message: 'ID inválido.' });
      return;
    }

    const doc = await prisma.document.findUnique({ where: { id } });
    if (!doc || !doc.bunnyUrl) {
      res.status(404).json({ success: false, message: 'Documento no encontrado.' });
      return;
    }

    const upstream = await fetch(doc.bunnyUrl);
    if (!upstream.ok) {
      res.status(502).json({ success: false, message: 'No se pudo obtener el archivo.' });
      return;
    }

    const buffer = Buffer.from(await upstream.arrayBuffer());
    const rawName = (doc.title || `documento-${id}`).toString().trim();
    const safeName = rawName.replace(/["\r\n]/g, '').slice(0, 150) || `documento-${id}`;
    const contentType =
      doc.fileType || upstream.headers.get('content-type') || 'application/octet-stream';

    res.setHeader('Content-Type', contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
    );
    res.setHeader('Content-Length', String(buffer.length));
    res.send(buffer);
  } catch (error: any) {
    console.error('Error descargando documento:', error);
    res.status(500).json({ success: false, message: 'Error interno al descargar el documento.' });
  }
});

/**
 * DELETE /api/documents/:id
 * Elimina un documento de la Bóveda (registro + archivo físico si no está compartido).
 * Mayra (ADMIN) puede borrar cualquiera; una asistente solo los que ella subió.
 */
router.delete('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = parseInt(req.params.id as string, 10);
    if (isNaN(id)) {
      res.status(400).json({ success: false, message: 'ID de documento inválido.' });
      return;
    }

    const doc = await prisma.document.findUnique({ where: { id } });
    if (!doc) {
      res.status(404).json({ success: false, message: 'Documento no encontrado en la bóveda.' });
      return;
    }

    const isAdmin = req.user!.role === 'ADMIN_MAYRA';
    if (!isAdmin && doc.uploadedById !== req.user!.id) {
      res.status(403).json({
        success: false,
        message: 'Solo puedes eliminar documentos que tú hayas subido.',
      });
      return;
    }

    // Si era la firma electrónica, limpiar la referencia en la ficha de la empresa.
    if (doc.category === 'FIRMA_ELECTRONICA_P12') {
      await prisma.taxpayer.update({
        where: { id: doc.taxpayerId },
        data: { firmaFileUrl: null, firmaExpira: null },
      });
    }

    // No borrar el archivo físico si otro registro lo está usando.
    const [otherDocs, chatRefs, queueRefs, taskRefs, ledgerRefs, userRefs] = await Promise.all([
      prisma.document.count({ where: { bunnyUrl: doc.bunnyUrl, id: { not: doc.id } } }),
      prisma.chatMessage.count({ where: { mediaUrl: doc.bunnyUrl } }),
      prisma.outboundQueueJob.count({ where: { mediaUrl: doc.bunnyUrl } }),
      prisma.task.count({ where: { fileUrl: doc.bunnyUrl } }),
      prisma.ledgerEntry.count({ where: { receiptUrl: doc.bunnyUrl } }),
      prisma.user.count({ where: { avatarUrl: doc.bunnyUrl } }),
    ]);
    const isShared = otherDocs + chatRefs + queueRefs + taskRefs + ledgerRefs + userRefs > 0;
    const isChatMedia = /\/chat-media\/|whatsapp-media\//i.test(doc.bunnyPath || '');

    await prisma.document.delete({ where: { id } });

    if (!isShared && !isChatMedia && doc.bunnyPath) {
      try {
        await BunnyStorageService.deleteDriveObject(doc.bunnyPath);
      } catch (fileError) {
        console.error('No se pudo borrar el archivo físico de la Bóveda:', fileError);
      }
    }

    res.json({ success: true, message: 'Documento eliminado de la Bóveda.' });
  } catch (error: any) {
    console.error('Error eliminando documento:', error);
    res.status(500).json({ success: false, message: 'No se pudo eliminar el documento.' });
  }
});

export default router;

