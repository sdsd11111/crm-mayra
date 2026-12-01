// backend/src/routes/documents.ts
import { Router, Request, Response } from 'express';
import multer from 'multer';
import { prisma } from '../lib/prisma';
import { authenticateToken } from '../middleware/auth';
import { BunnyStorageService } from '../services/BunnyStorageService';
import { EmailService } from '../services/EmailService';
import { EvolutionApiService } from '../services/EvolutionApiService';
import { DocCategory } from '@prisma/client';

const router = Router();
router.use(authenticateToken);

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

    const parsedTaxpayerId = parseInt(taxpayerId, 10);
    const parsedYear = parseInt(periodYear, 10);
    const parsedMonth = periodMonth ? parseInt(periodMonth, 10) : null;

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
      category: category as DocCategory,
      fileName: file.originalname,
      fileBuffer: file.buffer,
      contentType: file.mimetype,
    });

    const parsedTaskId = taskId ? parseInt(taskId, 10) : null;
    const shouldCompleteTask = completeTask === true || completeTask === 'true';

    // Registrar en Base de Datos (y opcionalmente completar tarea vinculada)
    const doc = await prisma.$transaction(async (tx) => {
      const createdDoc = await tx.document.create({
        data: {
          taxpayerId: parsedTaxpayerId,
          category: category as DocCategory,
          title: title.trim(),
          periodYear: parsedYear,
          periodMonth: parsedMonth,
          bunnyPath: uploadResult.bunnyPath,
          bunnyUrl: uploadResult.bunnyUrl,
          fileType: uploadResult.fileType,
          uploadedById: req.user!.id,
          taskId: parsedTaskId,
          serviceTag: serviceTag ? String(serviceTag).trim() : (category as string),
          sentByWhatsapp: Boolean(sendByWhatsapp),
        },
      });

      if (parsedTaskId && shouldCompleteTask) {
        await tx.task.update({
          where: { id: parsedTaskId },
          data: { status: 'COMPLETADA', completedAt: new Date() },
        });

        // Solo cobrar si la tarea corresponde a un servicio automático configurado en servicesBreakdown
        const tp = await tx.taxpayer.findUnique({
          where: { id: parsedTaxpayerId },
          select: { id: true, clientOwnerId: true, razonSocial: true, servicesBreakdown: true },
        });
        const tagToMatch = (serviceTag || category || '').toUpperCase();
        const isAutoServiceTag =
          tagToMatch === 'DECLARACION_IVA' ||
          tagToMatch === 'DECLARACION_RENTA' ||
          tagToMatch === 'ANEXO_ATS' ||
          tagToMatch === 'FIRMA_ELECTRONICA_P12';

        if (tp && isAutoServiceTag && tp.servicesBreakdown) {
          let matchedAmount = 0;
          let matchedConcept = '';
          try {
            const list: Array<{ concepto?: string; monto?: number }> = JSON.parse(tp.servicesBreakdown);
            if (Array.isArray(list)) {
              const found = list.find((s) => {
                const c = (s.concepto || '').toUpperCase();
                if (tagToMatch === 'FIRMA_ELECTRONICA_P12') return c.includes('FIRMA');
                return c.includes('HONORARIO') || c.includes('DECLARACI') || c.includes('MENSUAL') || c.includes('SEMESTRAL') || c.includes('ANUAL') || c.includes('IVA');
              });
              if (found && Number(found.monto) > 0) {
                matchedAmount = Number(found.monto);
                matchedConcept = found.concepto || title.trim();
              }
            }
          } catch {
            // Si servicesBreakdown no es JSON válido, no inventar monto
          }

          if (matchedAmount > 0) {
            const now = new Date();
            const periodText = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
            const concept = `${matchedConcept} (${tp.razonSocial})`;
            const existing = await tx.ledgerEntry.findFirst({
              where: {
                clientOwnerId: tp.clientOwnerId,
                periodText,
                concept,
                entryType: 'CARGO_AUTOMATICO',
              },
            });
            if (!existing) {
              await tx.ledgerEntry.create({
                data: {
                  clientOwnerId: tp.clientOwnerId,
                  entryType: 'CARGO_AUTOMATICO',
                  concept,
                  amount: matchedAmount,
                  periodText,
                  entryDate: now,
                },
              });
            }
          }
        }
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

    // Verificar que el category sea un DocCategory válido
    const validCategories = [
      'DECLARACION_IVA', 'DECLARACION_RENTA', 'ANEXO', 'COMPROBANTE_RETENCION',
      'FACTURA', 'CONTRATO', 'FIRMA_ELECTRONICA', 'SRI_CLAVE', 'OTRO',
    ];
    if (!validCategories.includes(category)) {
      res.status(400).json({ success: false, message: `Categoría inválida. Opciones: ${validCategories.join(', ')}` });
      return;
    }

    // Determinar fileType por extensión o mimeType
    const rawExt = (chatMsg.fileName || chatMsg.mediaUrl).split('.').pop() || '';
    const fileType = rawExt.toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';

    // Generar bunnyPath derivado desde la URL existente (sin reubicar el archivo)
    // El path es informativo; la URL real ya está en BunnyCDN bajo chat-media/
    const bunnyPath = chatMsg.mediaUrl.startsWith('http')
      ? chatMsg.mediaUrl.split('/').slice(3).join('/') // extrae path desde URL pública
      : chatMsg.mediaUrl.replace(/^\/uploads\//, '');

    // Crear registro en Document apuntando a la URL de chat-media existente
    const doc = await prisma.document.create({
      data: {
        taxpayerId: parsedTaxpayerId,
        category: category as DocCategory,
        title: title.trim(),
        periodYear: parsedYear,
        periodMonth: parsedMonth,
        bunnyPath,
        bunnyUrl: chatMsg.mediaUrl,
        fileType,
        uploadedById: req.user!.id,
        sentByWhatsapp: false,
      },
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

    // Enviar como documento/media a través de Evolution API
    const sendRes = await EvolutionApiService.sendMediaMessage({
      number: targetPhone,
      mediaUrl: doc.bunnyUrl,
      caption,
      mediaType: 'document',
      fileName: `${doc.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.${doc.fileType || 'pdf'}`,
    });

    if (!sendRes.success) {
      res.status(502).json({
        success: false,
        message: `Error al enviar por WhatsApp: ${sendRes.error || 'Evolution API no respondió'}`,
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

export default router;

