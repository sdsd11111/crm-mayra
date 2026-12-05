// backend/src/services/MayraVoiceTaskService.ts
import { prisma } from '../lib/prisma';
import { EvolutionApiService } from './EvolutionApiService';
import { TaskNotificationService } from './TaskNotificationService';

let ioInstance: any = null;

export interface ExtractedTaskData {
  isTask: boolean;
  title?: string;
  description?: string;
  priority?: 'BAJA' | 'MEDIA' | 'ALTA' | 'URGENTE';
  assigneeName?: string | null;
  dueRelativeDays?: number | null; // Días a partir de hoy (0 = hoy, 1 = mañana, etc.)
  clientQuery?: string | null;
  serviceName?: string | null;
  amount?: number | null;
}

interface MayraFlowData {
  title: string;
  description: string;
  priority: 'BAJA' | 'MEDIA' | 'ALTA' | 'URGENTE';
  assigneeName: string | null;
  dueRelativeDays: number | null;
  serviceName: string | null;
  amount: number | null;
  taxpayerId: number | null;
  taxpayerName: string | null;
  candidates?: Array<{ id: number; razonSocial: string; ruc: string | null }>;
  audioUrl?: string | null;
  audioFileName?: string | null;
}

function norm(s: string): string {
  return s
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export class MayraVoiceTaskService {
  public static setSocketIo(io: any) {
    ioInstance = io;
  }

  /**
   * Determina si el texto o nota de voz de Mayra contiene una instrucción de tarea,
   * identifica cliente/servicio (preguntando si falta información vía BotSession),
   * guarda el servicio si es nuevo, crea la tarea vinculada y confirma por WhatsApp.
   */
  public static async processMayraMessage({
    mayraUser,
    mayraPhone,
    rawText,
    audioUrl,
    audioFileName,
  }: {
    mayraUser: { id: number; fullName: string };
    mayraPhone: string;
    rawText: string;
    audioUrl?: string | null;
    audioFileName?: string | null;
  }): Promise<{ created: boolean; awaitingInput?: boolean; task?: any; reason?: string; replyText?: string }> {
    const cleanPhone = mayraPhone.replace(/\D/g, '');
    const trimmed = (rawText || '').trim();
    if (!trimmed || trimmed.length < 1) {
      return { created: false, reason: 'TEXTO_MUY_CORTO' };
    }

    // 0. Verificar si Mayra tiene una sesión conversacional activa
    const session = await prisma.botSession.findUnique({
      where: { whatsappPhone: cleanPhone },
    });

    if (session && (session.currentFlow === 'MAYRA_AWAITING_CLIENT' || session.currentFlow === 'MAYRA_AWAITING_PRICE')) {
      if (trimmed.toLowerCase() === 'cancelar') {
        await prisma.botSession.update({
          where: { whatsappPhone: cleanPhone },
          data: { currentFlow: 'IDLE', flowData: {} },
        });
        const cancelMsg = '❌ Creación de tarea cancelada.';
        await EvolutionApiService.sendTextMessage({ number: cleanPhone, text: cancelMsg }).catch(() => {});
        return { created: false, reason: 'CANCELADO_POR_MAYRA', replyText: cancelMsg };
      }

      const flowData = (session.flowData || {}) as unknown as MayraFlowData;

      if (session.currentFlow === 'MAYRA_AWAITING_CLIENT') {
        return this.handleAwaitingClientReply(mayraUser, cleanPhone, trimmed, flowData);
      }
      if (session.currentFlow === 'MAYRA_AWAITING_PRICE') {
        return this.handleAwaitingPriceReply(mayraUser, cleanPhone, trimmed, flowData);
      }
    }

    if (trimmed.length < 5) {
      return { created: false, reason: 'TEXTO_MUY_CORTO' };
    }

    // 1. Obtener lista de asistentes activas en el CRM
    const assistants = await prisma.user.findMany({
      where: { role: 'ASISTENTE', isActive: true },
      select: { id: true, fullName: true, username: true },
    });

    const assistantListStr = assistants.length > 0
      ? assistants.map((a) => `- ID ${a.id}: ${a.fullName} (@${a.username})`).join('\n')
      : 'No hay asistentes registradas, asignar a Mayra.';

    // 2. Extraer intención y estructura con LLM (incluyendo cliente, servicio y monto)
    const extracted = await this.extractTaskWithLlm(trimmed, assistantListStr);

    if (!extracted.isTask || !extracted.title) {
      return { created: false, reason: 'NO_ES_INSTRUCCION_DE_TAREA' };
    }

    const flowData: MayraFlowData = {
      title: extracted.title.trim(),
      description: extracted.description?.trim() || trimmed,
      priority: extracted.priority || 'MEDIA',
      assigneeName: extracted.assigneeName || null,
      dueRelativeDays: extracted.dueRelativeDays ?? null,
      serviceName: extracted.serviceName?.trim() || null,
      amount: extracted.amount !== undefined && extracted.amount !== null ? Number(extracted.amount) : null,
      taxpayerId: null,
      taxpayerName: null,
      audioUrl: audioUrl || null,
      audioFileName: audioFileName || null,
    };

    // 3. Buscar cliente si Mayra mencionó alguno
    if (extracted.clientQuery && extracted.clientQuery.trim().length >= 2) {
      const matches = await this.searchTaxpayers(extracted.clientQuery.trim());
      if (matches.length === 1) {
        flowData.taxpayerId = matches[0].id;
        flowData.taxpayerName = matches[0].razonSocial;
        return this.checkServiceAndFinalize(mayraUser, cleanPhone, flowData, matches[0]);
      } else if (matches.length > 1) {
        flowData.candidates = matches.slice(0, 5).map((m) => ({ id: m.id, razonSocial: m.razonSocial, ruc: m.ruc }));
        await this.saveSession(cleanPhone, 'MAYRA_AWAITING_CLIENT', flowData);
        const optionsList = flowData.candidates
          .map((c, idx) => `${idx + 1}️⃣ *${c.razonSocial}* (${c.ruc || 'S/R'})`)
          .join('\n');
        const askMsg = `🔍 Encontré varios clientes parecidos para *"${flowData.title}"*:\n\n${optionsList}\n\nResponde con el *número* (1-${flowData.candidates.length}) o escribe *"ninguno"* si es tarea interna.`;
        await EvolutionApiService.sendTextMessage({ number: cleanPhone, text: askMsg }).catch(() => {});
        return { created: false, awaitingInput: true, replyText: askMsg };
      }
    }

    // Si no especificó cliente o no hubo coincidencia, preguntar
    await this.saveSession(cleanPhone, 'MAYRA_AWAITING_CLIENT', flowData);
    const askClientMsg = `📝 Entendido: *"${flowData.title}"*.\n\n👤 ¿De qué *cliente o empresa* es esta tarea? (Escribe el nombre/RUC, o responde *"ninguno"* si es tarea interna).`;
    await EvolutionApiService.sendTextMessage({ number: cleanPhone, text: askClientMsg }).catch(() => {});
    return { created: false, awaitingInput: true, replyText: askClientMsg };
  }

  private static async handleAwaitingClientReply(
    mayraUser: { id: number; fullName: string },
    cleanPhone: string,
    replyText: string,
    flowData: MayraFlowData
  ) {
    const lower = replyText.toLowerCase();
    if (lower === 'ninguno' || lower === 'interna' || lower === 'no') {
      return this.finalizeMayraTask(mayraUser, cleanPhone, flowData);
    }

    // Si había candidatos numerados y respondió un número
    if (flowData.candidates && flowData.candidates.length > 0 && /^\d+$/.test(replyText)) {
      const idx = parseInt(replyText, 10) - 1;
      if (idx >= 0 && idx < flowData.candidates.length) {
        const chosen = flowData.candidates[idx];
        const tp = await prisma.taxpayer.findUnique({ where: { id: chosen.id } });
        if (tp) {
          flowData.taxpayerId = tp.id;
          flowData.taxpayerName = tp.razonSocial;
          flowData.candidates = undefined;
          return this.checkServiceAndFinalize(mayraUser, cleanPhone, flowData, tp);
        }
      }
    }

    // Buscar por el texto ingresado
    const matches = await this.searchTaxpayers(replyText);
    if (matches.length === 1) {
      flowData.taxpayerId = matches[0].id;
      flowData.taxpayerName = matches[0].razonSocial;
      flowData.candidates = undefined;
      return this.checkServiceAndFinalize(mayraUser, cleanPhone, flowData, matches[0]);
    } else if (matches.length > 1) {
      flowData.candidates = matches.slice(0, 5).map((m) => ({ id: m.id, razonSocial: m.razonSocial, ruc: m.ruc }));
      await this.saveSession(cleanPhone, 'MAYRA_AWAITING_CLIENT', flowData);
      const optionsList = flowData.candidates
        .map((c, idx) => `${idx + 1}️⃣ *${c.razonSocial}* (${c.ruc || 'S/R'})`)
        .join('\n');
      const askMsg = `🔍 Encontré varios clientes:\n\n${optionsList}\n\nResponde con el *número* (1-${flowData.candidates.length}) o *"ninguno"*.`;
      await EvolutionApiService.sendTextMessage({ number: cleanPhone, text: askMsg }).catch(() => {});
      return { created: false, awaitingInput: true, replyText: askMsg };
    }

    const notFoundMsg = `❌ No encontré ningún cliente llamado *"${replyText}"*. Intenta con otro nombre/RUC o responde *"ninguno"* para crearla sin cliente.`;
    await EvolutionApiService.sendTextMessage({ number: cleanPhone, text: notFoundMsg }).catch(() => {});
    return { created: false, awaitingInput: true, replyText: notFoundMsg };
  }

  private static async checkServiceAndFinalize(
    mayraUser: { id: number; fullName: string },
    cleanPhone: string,
    flowData: MayraFlowData,
    taxpayer: any
  ) {
    const svcName = flowData.serviceName || flowData.title;
    // Buscar si el servicio ya existe en servicesBreakdown del cliente
    if (taxpayer.servicesBreakdown) {
      try {
        const services = JSON.parse(taxpayer.servicesBreakdown);
        if (Array.isArray(services)) {
          const svcNorm = norm(svcName);
          const found = services.find((s: any) => {
            const sn = norm(String(s.concepto || ''));
            return sn === svcNorm || sn.includes(svcNorm) || svcNorm.includes(sn);
          });
          if (found && Number(found.monto) > 0) {
            flowData.serviceName = found.concepto;
            if (flowData.amount === null) {
              flowData.amount = Number(found.monto);
            }
            return this.finalizeMayraTask(mayraUser, cleanPhone, flowData);
          }
        }
      } catch {
        // ignore
      }
    }

    // Si ya trajo el monto en el mensaje inicial, finalizar (y guardar el servicio en el cliente)
    if (flowData.amount !== null && flowData.amount >= 0) {
      return this.finalizeMayraTask(mayraUser, cleanPhone, flowData);
    }

    // Preguntar valor del servicio nuevo
    await this.saveSession(cleanPhone, 'MAYRA_AWAITING_PRICE', flowData);
    const askPriceMsg = `✅ Cliente: *${taxpayer.razonSocial}*\n💼 Servicio: *${svcName}*\n\n💰 ¿Qué *valor ($)* se cobrará por este servicio? (Responde el monto, ej: *20*, o *0* si es sin costo).`;
    await EvolutionApiService.sendTextMessage({ number: cleanPhone, text: askPriceMsg }).catch(() => {});
    return { created: false, awaitingInput: true, replyText: askPriceMsg };
  }

  private static async handleAwaitingPriceReply(
    mayraUser: { id: number; fullName: string },
    cleanPhone: string,
    replyText: string,
    flowData: MayraFlowData
  ) {
    const numMatch = replyText.replace(',', '.').match(/\d+(\.\d+)?/);
    if (!numMatch) {
      const retryMsg = `⚠️ Por favor indica un valor numérico válido en dólares (ej: *15* o *0* si es sin costo).`;
      await EvolutionApiService.sendTextMessage({ number: cleanPhone, text: retryMsg }).catch(() => {});
      return { created: false, awaitingInput: true, replyText: retryMsg };
    }
    flowData.amount = Number(parseFloat(numMatch[0]).toFixed(2));
    return this.finalizeMayraTask(mayraUser, cleanPhone, flowData);
  }

  private static async finalizeMayraTask(
    mayraUser: { id: number; fullName: string },
    cleanPhone: string,
    flowData: MayraFlowData
  ) {
    // Limpiar sesión de Mayra
    await prisma.botSession.upsert({
      where: { whatsappPhone: cleanPhone },
      update: { currentFlow: 'IDLE', flowData: {} },
      create: { whatsappPhone: cleanPhone, currentFlow: 'IDLE', flowData: {} },
    });

    // Si hay cliente y servicio con monto > 0, asegurarlo en servicesBreakdown del cliente
    const serviceConcept = flowData.serviceName || flowData.title;
    if (flowData.taxpayerId && flowData.amount && flowData.amount > 0) {
      const tp = await prisma.taxpayer.findUnique({ where: { id: flowData.taxpayerId } });
      if (tp) {
        let services: Array<{ id: string; concepto: string; monto: number; freq: string }> = [];
        try {
          if (tp.servicesBreakdown) {
            const parsed = JSON.parse(tp.servicesBreakdown);
            if (Array.isArray(parsed)) services = parsed;
          }
        } catch {
          services = [];
        }

        const svcNorm = norm(serviceConcept);
        const exists = services.some((s) => norm(String(s.concepto || '')) === svcNorm);
        if (!exists) {
          services.push({
            id: `svc_${Date.now()}`,
            concepto: serviceConcept,
            monto: flowData.amount,
            freq: 'MENSUAL',
          });
          const newTotal = Number(services.reduce((acc, s) => acc + Number(s.monto || 0), 0).toFixed(2));
          await prisma.taxpayer.update({
            where: { id: tp.id },
            data: {
              servicesBreakdown: JSON.stringify(services),
              autoBillAmount: newTotal,
            },
          });
        }
      }
    }

    // Asignar a asistente
    const assistants = await prisma.user.findMany({
      where: { role: 'ASISTENTE', isActive: true },
      select: { id: true, fullName: true, username: true },
    });
    let assignedUserId = mayraUser.id;
    if (assistants.length > 0) {
      if (flowData.assigneeName) {
        const q = norm(flowData.assigneeName);
        // Compara sin acentos/mayúsculas y acepta nombre completo, usuario o nombre de pila.
        const matched = assistants.find((a) => {
          const full = norm(a.fullName);
          const user = norm(a.username);
          const first = full.split(' ')[0];
          return (
            full === q ||
            user === q ||
            first === q ||
            full.includes(q) ||
            q.includes(full) ||
            user.includes(q) ||
            q.includes(user)
          );
        });
        assignedUserId = matched ? matched.id : assistants[0].id;
      } else {
        assignedUserId = assistants[0].id;
      }
    }

    let calculatedDueDate: Date | null = null;
    if (flowData.dueRelativeDays !== undefined && flowData.dueRelativeDays !== null) {
      const targetDate = new Date();
      targetDate.setDate(targetDate.getDate() + flowData.dueRelativeDays);
      targetDate.setHours(18, 0, 0, 0);
      calculatedDueDate = targetDate;
    }

    const newTask = await prisma.task.create({
      data: {
        title: flowData.title,
        description: flowData.description,
        priority: flowData.priority,
        status: 'PENDIENTE',
        dueDate: calculatedDueDate,
        createdById: mayraUser.id,
        assignedToId: assignedUserId,
        taxpayerId: flowData.taxpayerId,
        serviceConcept: flowData.taxpayerId ? serviceConcept : null,
        serviceAmount: flowData.taxpayerId && flowData.amount ? flowData.amount : null,
        fileUrl: flowData.audioUrl || null,
        fileName: flowData.audioFileName || (flowData.audioUrl ? 'Nota_de_voz_Mayra.ogg' : null),
        fileType: flowData.audioUrl ? 'audio/ogg' : null,
      },
      include: {
        assignedTo: { select: { id: true, fullName: true, username: true } },
        createdBy: { select: { id: true, fullName: true, username: true } },
      },
    });

    if (ioInstance) {
      ioInstance.emit('task:created', {
        task: newTask,
        source: 'MAYRA_VOICE_WHATSAPP',
      });
    }

    TaskNotificationService.notifyAssignedTask(newTask, 'CREATED');

    const assignedName = newTask.assignedTo?.fullName || 'Equipo';
    const dueDateFormatted = calculatedDueDate
      ? calculatedDueDate.toLocaleDateString('es-EC', { weekday: 'short', day: 'numeric', month: 'short' })
      : 'Para hoy / próximo vencimiento';

    const confirmationText = [
      `✅ *Tarea registrada y vinculada al sistema*`,
      `📌 *Título:* ${newTask.title}`,
      flowData.taxpayerName ? `🏢 *Cliente:* ${flowData.taxpayerName}` : '',
      flowData.taxpayerId && flowData.amount ? `💰 *Servicio:* ${serviceConcept} ($${flowData.amount.toFixed(2)} al completar)` : '',
      `👤 *Asignada a:* ${assignedName}`,
      `⚡ *Prioridad:* ${newTask.priority}`,
      `📅 *Límite:* ${dueDateFormatted}`,
      flowData.audioUrl ? `🎙️ _Nota de voz adjuntada a la ficha de la tarea._` : '',
      ``,
      `_Tus asistentes ya la tienen visible en su checklist del CRM._`,
    ].filter(Boolean).join('\n');

    await EvolutionApiService.sendTextMessage({
      number: cleanPhone,
      text: confirmationText,
    }).catch((err) => console.error('[MayraVoiceTaskService] Error enviando WhatsApp:', err));

    return { created: true, task: newTask, replyText: confirmationText };
  }

  private static async searchTaxpayers(query: string) {
    const qNorm = norm(query);
    const words = qNorm.split(' ').filter((w) => w.length > 2);
    const all = await prisma.taxpayer.findMany({
      select: { id: true, razonSocial: true, ruc: true, servicesBreakdown: true },
    });
    return all.filter((t) => {
      const tn = norm(t.razonSocial);
      if (t.ruc && t.ruc.includes(query.trim())) return true;
      if (tn.includes(qNorm)) return true;
      return words.length >= 1 && words.every((w) => tn.includes(w));
    });
  }

  private static async saveSession(cleanPhone: string, flow: string, flowData: MayraFlowData) {
    await prisma.botSession.upsert({
      where: { whatsappPhone: cleanPhone },
      update: { currentFlow: flow, flowData: flowData as any, lastInteractionAt: new Date() },
      create: { whatsappPhone: cleanPhone, currentFlow: flow, flowData: flowData as any },
    });
  }

  /**
   * Extracción estructurada mediante LLM
   */
  private static async extractTaskWithLlm(text: string, assistantList: string): Promise<ExtractedTaskData> {
    const apiKey = process.env.DEEPSEEK_API_KEY;

    if (!apiKey) {
      return this.heuristicFallback(text);
    }

    const systemPrompt = `Eres el asistente de operaciones del Estudio Contable Mayra Castillo.
Analiza un mensaje enviado por Mayra Castillo (la jefa del estudio) y determina si contiene una orden, instrucción o asignación de trabajo para sus asistentes contables.

LISTA DE ASISTENTES DISPONIBLES:
${assistantList}

REGLAS:
1. Si es un saludo o charla sin orden de trabajo, responde: {"isTask": false}
2. Si contiene una instrucción de trabajo, responde ÚNICAMENTE con JSON estricto:
{
  "isTask": true,
  "title": "Título conciso de la tarea (máx 60 caracteres)",
  "description": "Explicación detallada de lo que pidió Mayra",
  "priority": "BAJA" | "MEDIA" | "ALTA" | "URGENTE",
  "assigneeName": "Nombre de la asistente si la mencionó, o null",
  "dueRelativeDays": 0 para hoy, 1 para mañana, o null,
  "clientQuery": "Nombre o RUC del cliente/empresa si lo mencionó, o null",
  "serviceName": "Nombre del servicio contable (ej: Declaración IVA, Facturación, Renta, ATS, Firma Electrónica), o null",
  "amount": número si mencionó un valor en dólares, o null
}`;

    try {
      const response = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: 'deepseek-chat',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: text },
          ],
          temperature: 0.1,
          response_format: { type: 'json_object' },
        }),
      });

      if (!response.ok) return this.heuristicFallback(text);

      const json = await response.json();
      const rawContent = json?.choices?.[0]?.message?.content?.trim();
      if (!rawContent) return this.heuristicFallback(text);

      const parsed = JSON.parse(rawContent);
      return {
        isTask: Boolean(parsed.isTask),
        title: parsed.title,
        description: parsed.description,
        priority: parsed.priority || 'MEDIA',
        assigneeName: parsed.assigneeName || null,
        dueRelativeDays: parsed.dueRelativeDays ?? null,
        clientQuery: parsed.clientQuery || null,
        serviceName: parsed.serviceName || null,
        amount: parsed.amount !== undefined && parsed.amount !== null ? Number(parsed.amount) : null,
      };
    } catch (err) {
      console.error('[MayraVoiceTaskService] Error llamando a LLM:', err);
      return this.heuristicFallback(text);
    }
  }

  private static heuristicFallback(text: string): ExtractedTaskData {
    const lower = text.toLowerCase();
    const taskKeywords = [
      'declarar', 'declaracion', 'revisar', 'hacer', 'anexo', 'iva', 'sri',
      'conciliar', 'subir', 'tramite', 'por favor', 'tarea', 'clave', 'firma',
      'enviar', 'factura', 'retencion', 'pendiente', 'cobrar', 'cliente',
    ];

    if (!taskKeywords.some((kw) => lower.includes(kw))) {
      return { isTask: false };
    }

    let priority: 'BAJA' | 'MEDIA' | 'ALTA' | 'URGENTE' = 'MEDIA';
    if (lower.includes('urgente') || lower.includes('hoy') || lower.includes('apuro') || lower.includes('multa')) {
      priority = 'URGENTE';
    } else if (lower.includes('importante') || lower.includes('mañana')) {
      priority = 'ALTA';
    }

    return {
      isTask: true,
      title: text.slice(0, 50).trim() + (text.length > 50 ? '...' : ''),
      description: text.trim(),
      priority,
      assigneeName: null,
      dueRelativeDays: lower.includes('hoy') ? 0 : lower.includes('mañana') ? 1 : null,
      clientQuery: null,
      serviceName: null,
      amount: null,
    };
  }
}
