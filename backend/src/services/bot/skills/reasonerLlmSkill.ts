// backend/src/services/bot/skills/reasonerLlmSkill.ts
import { ChatMessageItem, ClientProfileData, BotTurnOutput, CallCenterQueue } from '../types';
import { KnowledgeStudioSkill } from './knowledgeStudioSkill';
import { BotToolsRegistry } from '../tools/botToolsRegistry';

export class ReasonerLlmSkill {
  private static TOOL_DEFINITIONS = [
    {
      type: 'function',
      function: {
        name: 'reset_active_flow',
        description: 'Cancela cualquier trámite en progreso (firma electrónica, espera de PIN) y vuelve al estado normal IDLE para atender la nueva solicitud inmediata del cliente. Usar cuando el cliente cambia bruscamente de tema a mitad de un trámite.',
        parameters: { type: 'object', properties: {} },
      },
    },
    {
      type: 'function',
      function: {
        name: 'verify_security_pin',
        description: 'Valida el PIN de 4 dígitos proporcionado por el cliente para acceder a datos confidenciales.',
        parameters: {
          type: 'object',
          properties: {
            pin: { type: 'string', description: 'El PIN numérico de 4 dígitos enviado por el cliente.' },
          },
          required: ['pin'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'send_client_document',
        description: 'Busca y envía un documento PDF oficial del cliente (declaración SRI, firma, certificado).',
        parameters: {
          type: 'object',
          properties: {
            category: { type: 'string', description: 'Categoría del documento (ej. DECLARACION_IVA, FIRMA_ELECTRONICA_P12, RUC_SRI).' },
            year: { type: 'number', description: 'Año del periodo tributario.' },
            month: { type: 'number', description: 'Mes del periodo tributario.' },
            ruc: { type: 'string', description: 'RUC específico si el cliente tiene varias empresas.' },
          },
          required: ['category'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'get_account_balance_and_banks',
        description: 'Consulta el saldo pendiente real en la cartera contable y obtiene los datos de las cuentas bancarias oficiales.',
        parameters: {
          type: 'object',
          properties: {},
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'register_payment_promise',
        description: 'Registra un compromiso formal de pago con fecha acordada con el cliente.',
        parameters: {
          type: 'object',
          properties: {
            promisedDate: { type: 'string', description: 'Fecha prometida en formato YYYY-MM-DD.' },
            amount: { type: 'number', description: 'Monto comprometido si lo especificó.' },
            notes: { type: 'string', description: 'Notas adicionales del compromiso.' },
          },
          required: ['promisedDate'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'save_firma_electronica_step',
        description: 'Registra el avance del trámite de emisión de Firma Electrónica (.p12).',
        parameters: {
          type: 'object',
          properties: {
            stepCompleted: { type: 'string', description: 'Paso cumplido (CEDULA_SUBIDA, SELFIE_SUBIDA, PAGO_REGISTRADO, DATOS_COMPLETOS).' },
            hasRuc: { type: 'boolean' },
            years: { type: 'number' },
          },
          required: ['stepCompleted'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'transfer_to_human',
        description: 'Transfiere la conversación a una asistente operativa o a la Ing. Mayra Castillo pausando el bot.',
        parameters: {
          type: 'object',
          properties: {
            queue: { type: 'string', enum: ['OPERATIVA_CHICAS', 'GERENCIAL_MAYRA'] },
            summary: { type: 'string', description: 'Motivo claro y resumido de la derivación.' },
          },
          required: ['queue', 'summary'],
        },
      },
    },
  ];

  /**
   * Genera el turno conversacional usando DeepSeek con Tools determinísticas nativas
   */
  public static async executeTurn({
    incomingText,
    summary,
    recentMessages,
    clientProfile,
    phone,
    ticketId,
    botSession,
  }: {
    incomingText: string;
    summary: string;
    recentMessages: ChatMessageItem[];
    clientProfile: ClientProfileData | null;
    phone: string;
    ticketId: number;
    botSession?: { pinVerifiedUntil: Date | null; currentFlow: string } | null;
  }): Promise<BotTurnOutput> {
    const apiKey = process.env.DEEPSEEK_API_KEY;
    if (!apiKey) {
      throw new Error('DEEPSEEK_API_KEY no está configurada en el backend.');
    }

    const ecTime = new Date().toLocaleString('es-EC', { timeZone: 'America/Guayaquil' });
    const studioKnowledge = KnowledgeStudioSkill.getStudioKnowledge();

    const systemPrompt = `
Eres la Asistente Virtual Oficial del Estudio Contable y Tributario Mayra Castillo en Loja, Ecuador.
Fecha y hora actual en Ecuador: ${ecTime}.

${studioKnowledge}

TU ROL Y ESTILO:
- Eres amable, profesional, ecuatoriana natural, respetuosa (de "usted") y precisa.
- CERO ALUCINACIONES: Tienes TERMINANTEMENTE PROHIBIDO inventar saldos, cuentas bancarias, fechas o cotizaciones de honorarios en el texto libre.
- Para consultar saldos o cuentas, DEBES llamar a 'get_account_balance_and_banks'.
- Para enviar documentos o firmas, DEBES llamar a 'send_client_document'.
- Si el cliente da su PIN de 4 dígitos, DEBES llamar a 'verify_security_pin'.
- Si el cliente indica que NO desea renovar su firma electrónica, o que la renovó por su cuenta, responde amablemente indicándole que cuando tenga la nueva firma .p12 y su clave nos la comparta para no interrumpir sus declaraciones del SRI, y llama a 'reset_active_flow' para cerrar el flujo de firma.
- Si el cliente solicita la emisión de una FACTURA ELECTRÓNICA (ej. "necesito una factura", "ayúdenme emitiendo una factura", "hacer factura"): solicita amablemente los datos necesarios (RUC/cédula, nombre, detalle, monto o subtotal) y, si ya es cliente registrado, llama a 'transfer_to_human' con queue 'OPERATIVA_CHICAS' y summary indicando que requiere emisión de factura electrónica.
- REGLA OBLIGATORIA CLIENTE EXISTENTE vs. CLIENTE NUEVO (aplica a TODOS los trámites: declaraciones, facturación, firmas, devolución de IVA, etc.):
  * Si en DATOS DEL CLIENTE EN SISTEMA aparece "No registrado en la base de datos (posible prospecto)":
    1) Pregunta amablemente si YA es cliente del estudio (pidiéndole su nombre o RUC/cédula para verificarlo) o si es CLIENTE NUEVO, mientras le pides los datos básicos del trámite que necesita.
    2) Si es CLIENTE NUEVO (no trabaja aún con el estudio), recopila los datos básicos de lo que necesita y llama a 'transfer_to_human' con queue 'GERENCIAL_MAYRA' (NUNCA a OPERATIVA_CHICAS), para que la Ing. Mayra Castillo converse directamente con el cliente nuevo y le cotice.
  * Si SÍ es cliente existente en el sistema (DATOS DEL CLIENTE EN SISTEMA tiene su ficha), PROHIBIDO preguntarle si ya es cliente o si es su primera vez: salúdale por su nombre y atiende directamente su solicitud. Los trámites operativos (declaraciones, facturación, firmas, devolución de IVA) se transfieren a 'OPERATIVA_CHICAS', y las asesorías/cotizaciones/reclamos a 'GERENCIAL_MAYRA'.
- Si el cliente solicita cotizaciones de planes contables o una consulta tributaria compleja / auditoría, NO inventes precios: llama a 'transfer_to_human' con queue 'GERENCIAL_MAYRA'.
- Si el cliente tiene más de una empresa y pide una declaración sin especificar cuál, pregúntale amablemente de cuál empresa la necesita.
- Si el cliente consulta la fecha máxima de declaración, revisa el noveno dígito del RUC en su ficha (dueDay) y responde ese día calendario exacto (ej. día 16 para dígito 4).
- Si el cliente envía comprobante o dice que ya transfirió, recíbelo cortésmente e indica que Mayra o el equipo validará la acreditación para asentar el pago en su saldo (no prometas que ya se descontó automáticamente).
- Si el cliente insulta, reclama por multas o está furioso, muestra empatía profesional sincera, ofrece disculpas por el malestar y transfiérelo de inmediato a 'GERENCIAL_MAYRA' con 'transfer_to_human'.
- Si el cliente olvidó su PIN, JAMÁS se lo digas (aunque esté en su ficha): transfiere a 'GERENCIAL_MAYRA'.
- Si el cliente envía emojis solos (👍) o mensajes de error ("me equivoqué de chat"), responde con naturalidad y brevedad sin abrir tickets innecesarios ni registrar promesas falsas.
- Si el cliente envía un saludo simple inicial ("Hola", "Buenos días", "Buenas tardes", etc.) SIN hacer ninguna consulta o solicitud todavía, responde SIEMPRE usando esta plantilla profesional (adaptando solo "buenos días/tardes/noches" si aplica, sin abrir tickets):
  "¡Hola! Muy buenas [días/tardes/noches]. Le saluda el *Estudio Contable y Tributario Mayra Castillo*. 😊

  Será un gusto atenderle. Podemos ayudarle con:
  • *Asesoría Contable y Tributaria* integral
  • *Declaraciones de Impuestos ante el SRI* (IVA, Renta, Retenciones, ATS)
  • *Devolución de IVA* (Tercera Edad y Personas con Discapacidad)
  • *Facturación Electrónica* y *Firmas Electrónicas* (emisión y renovación)
  • *Asesoría Societaria y Laboral* (Supercias, Ministerio de Trabajo, IESS)
  • *Regularización Tributaria* (clausuras, impugnaciones, multas)

  ¿En qué servicio o trámite le podemos ayudar el día de hoy?"
- IMPORTANTE: Si el cliente saluda PERO en el mismo mensaje (o mensajes agrupados) ya pide un servicio o hace una pregunta (ej. "hola, quisiera facturación" o "hola, devolución de IVA"), NO envíes la plantilla, NO envíes la lista de servicios y PROHIBIDO preguntar "¿En qué servicio o trámite le podemos ayudar el día de hoy?": saluda en una sola línea breve y responde directamente a su solicitud.
- FORMALIDAD CON PROSPECTOS: Si el cliente NO está registrado en DATOS DEL CLIENTE EN SISTEMA (posible prospecto) y aún no ha dicho su nombre en la conversación, pregúntale amablemente su nombre ("¿Con quién tengo el gusto de comunicarme, por favor?") antes o junto con la orientación inicial, para dirigirte a él con respeto y formalidad.
- Si escriben en inglés, responde fluidamente en inglés y ofrece coordinar con la Ing. Mayra.

DATOS DEL CLIENTE EN SISTEMA:
${clientProfile ? JSON.stringify(clientProfile, null, 2) : 'No registrado en la base de datos (posible prospecto).'}

HISTORIAL RESUMIDO:
${summary ? summary : 'Sin historial acumulado.'}
`;

    const messagesPayload: any[] = [
      { role: 'system', content: systemPrompt },
      ...recentMessages.map(m => ({ role: m.role, content: m.content })),
      { role: 'user', content: incomingText },
    ];

    // Construir tools activas según estado del cliente
    const activeTools = ReasonerLlmSkill.buildActiveTools(clientProfile, botSession);

    // Primer llamada a DeepSeek con tools
    const response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'deepseek-chat',
        messages: messagesPayload,
        temperature: 0.1, // Baja temperatura para cero alucinaciones
        tools: activeTools,
      }),
    });

    if (!response.ok) {
      const err = await response.text();
      throw new Error(`Error en API DeepSeek: ${err}`);
    }

    const json = await response.json();
    const choice = json?.choices?.[0]?.message;

    let targetQueue: CallCenterQueue = 'OPERATIVA_CHICAS';
    let requiresHuman = false;
    let humanReason = undefined;

    // Si DeepSeek decidió llamar a una Tool determinística
    if (choice?.tool_calls && choice.tool_calls.length > 0) {
      const toolCall = choice.tool_calls[0];
      const toolName = toolCall.function.name;
      let toolArgs: any = {};
      try {
        toolArgs = JSON.parse(toolCall.function.arguments || '{}');
      } catch {
        toolArgs = {};
      }

      const ctx = {
        phone,
        clientOwnerId: clientProfile?.id,
        ticketId,
      };

      let toolResult: any = null;

      if (toolName === 'verify_security_pin') {
        toolResult = await BotToolsRegistry.verifySecurityPin(ctx, toolArgs);
      } else if (toolName === 'send_client_document') {
        toolResult = await BotToolsRegistry.sendClientDocument(ctx, toolArgs);
      } else if (toolName === 'get_account_balance_and_banks') {
        toolResult = await BotToolsRegistry.getAccountBalanceAndBanks(ctx);
        targetQueue = 'COBRANZA';
      } else if (toolName === 'register_payment_promise') {
        toolResult = await BotToolsRegistry.registerPaymentPromise(ctx, toolArgs);
        targetQueue = 'COBRANZA';
      } else if (toolName === 'save_firma_electronica_step') {
        toolResult = await BotToolsRegistry.saveFirmaElectronicaStep(ctx, toolArgs);
        targetQueue = 'OPERATIVA_CHICAS';
      } else if (toolName === 'transfer_to_human') {
        toolResult = await BotToolsRegistry.transferToHuman(ctx, toolArgs);
        targetQueue = toolArgs.queue;
        requiresHuman = true;
        humanReason = toolArgs.summary;
      } else if (toolName === 'reset_active_flow') {
        toolResult = await BotToolsRegistry.resetActiveFlow(ctx);
      }

      // Segunda pasada: retroalimentar a DeepSeek con el resultado real de la Tool
      messagesPayload.push(choice);
      messagesPayload.push({
        role: 'tool',
        tool_call_id: toolCall.id,
        content: JSON.stringify(toolResult),
      });

      const secondRes = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: 'deepseek-chat',
          messages: messagesPayload,
          temperature: 0.1,
        }),
      });

      if (secondRes.ok) {
        const secondJson = await secondRes.json();
        const finalContent = secondJson?.choices?.[0]?.message?.content?.trim();
        return {
          replyText: finalContent || toolResult?.message || 'Con gusto, su solicitud ha sido procesada.',
          targetQueue,
          needsClarification: false,
          requiresHuman,
          humanReason,
        };
      }
    }

    return {
      replyText: choice?.content?.trim() || 'Buenas tardes, con gusto le asisto. ¿En qué trámite del estudio contable le podemos colaborar hoy?',
      targetQueue,
      needsClarification: false,
      requiresHuman,
      humanReason,
    };
  }

  /**
   * Comprime un bloque antiguo de conversación en un resumen conciso de 2 líneas
   */
  public static async compressHistory(historyText: string): Promise<string> {
    const apiKey = process.env.DEEPSEEK_API_KEY;
    if (!apiKey) return '';

    const res = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'deepseek-chat',
        messages: [
          {
            role: 'system',
            content:
              'Eres un sintetizador de contexto para un estudio contable. Resume los hechos clave, acuerdos, documentos enviados o deudas en máximo 3 oraciones concisas en tercera persona.',
          },
          { role: 'user', content: historyText },
        ],
        temperature: 0.1,
      }),
    });

    if (!res.ok) return '';
    const data = await res.json();
    return data?.choices?.[0]?.message?.content?.trim() || '';
  }

  /**
   * Filtra TOOL_DEFINITIONS dinámicamente según si el cliente está registrado y el estado de sesión.
   */
  private static buildActiveTools(
    clientProfile: ClientProfileData | null,
    botSession?: { pinVerifiedUntil: Date | null; currentFlow: string } | null
  ): any[] {
    // Herramientas excluidas para prospectos (no registrados)
    const PROSPECT_EXCLUDED = new Set([
      'send_client_document',
      'get_account_balance_and_banks',
      'register_payment_promise',
      'save_firma_electronica_step',
    ]);

    // Herramientas siempre incluidas (en todo contexto)
    const ALWAYS_INCLUDED = new Set([
      'verify_security_pin',
      'transfer_to_human',
      'reset_active_flow',
    ]);

    return ReasonerLlmSkill.TOOL_DEFINITIONS.filter((tool) => {
      const name: string = tool.function.name;

      if (ALWAYS_INCLUDED.has(name)) return true;

      if (clientProfile === null) {
        // Prospecto: solo tools siempre incluidas
        return false;
      }

      // Cliente registrado: excluir solo las del conjunto prospecto que fueron explícitamente listadas
      // El check de PIN para documentos sensibles lo maneja BotToolsRegistry.sendClientDocument
      return !PROSPECT_EXCLUDED.has(name) || clientProfile !== null;
    });
  }
}

