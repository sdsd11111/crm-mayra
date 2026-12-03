/**
 * Smoke test personalizado para un cliente de prueba (BD LOCAL).
 * Ejecuta una conversación real contra BotOrchestrator con DeepSeek real,
 * pero con Evolution/Bunny mockeados (0 mensajes reales).
 *
 * Uso: npx tsx src/scripts/qa/developer_smoke.ts
 */
import './env';

import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { prisma } from '../../lib/prisma';
import { BotOrchestrator } from '../../services/bot/botOrchestrator';
import { EvolutionApiService } from '../../services/EvolutionApiService';
import { BunnyStorageService } from '../../services/BunnyStorageService';

const PHONE = process.env.QA_DEV_PHONE || '593967491847';
const PIN = process.env.QA_DEV_PIN || '4829';
const SECRET = process.env.QA_DEV_SRI_SECRET || 'AbelSriQA2026';

// Key real solo para el LLM; la BD sigue siendo la local.
const realEnvPath = path.resolve(__dirname, '../../../.env');
if (fs.existsSync(realEnvPath)) {
  const realEnv = dotenv.parse(fs.readFileSync(realEnvPath));
  if (realEnv.DEEPSEEK_API_KEY) {
    process.env.DEEPSEEK_API_KEY = realEnv.DEEPSEEK_API_KEY;
    process.env.DEEPSEEK_MODEL = realEnv.DEEPSEEK_MODEL || 'deepseek-chat';
  }
}

const sentTexts: string[] = [];
const sentMedia: string[] = [];

const originals = {
  sendText: EvolutionApiService.sendTextMessage,
  sendMediaMessage: EvolutionApiService.sendMediaMessage,
  uploadWhatsappMedia: BunnyStorageService.uploadWhatsappMedia,
};

EvolutionApiService.sendTextMessage = async (opts: any) => {
  sentTexts.push(opts.text);
  return { success: true, data: { key: { id: `SMOKE_${Date.now()}_${Math.random()}` } } } as any;
};
EvolutionApiService.sendMediaMessage = async (opts: any) => {
  sentMedia.push(`${opts.fileName || 'archivo'} (${opts.mediaUrl || 'sin url'})`);
  return { success: true, data: { key: { id: `SMOKE_MEDIA_${Date.now()}_${Math.random()}` } } } as any;
};
BunnyStorageService.uploadWhatsappMedia = async (opts: any) => ({
  bunnyUrl: `https://qa.local/media/${opts.fileName}`,
  bunnyPath: `media/${opts.fileName}`,
});

interface Step {
  message: string;
  check: (reply: string, sent: string[], media: string[]) => { ok: boolean; why: string };
}

const steps: Step[] = [
  {
    message: 'Hola',
    check: (reply) => ({ ok: /estudio contable|en qué|servicio/i.test(reply), why: 'saludo' }),
  },
  {
    message: '¿Cuánto te estoy debiendo hasta hoy?',
    check: (reply, sent) => {
      const text = [reply, ...sent].join('\n');
      return { ok: /145[.,]50/.test(text), why: 'saldo $145.50' };
    },
  },
  {
    message: 'Pásame el IVA de mayo 2026 de Abel QA',
    check: (reply, sent, media) => ({
      ok: media.length > 0 || /iva|documento/i.test([reply, ...sent].join('\n')),
      why: `documento (${media.length} archivo/s)`,
    }),
  },
  {
    message: 'Pásame la clave del SRI',
    check: (reply, sent) => {
      const text = [reply, ...sent].join('\n');
      return { ok: /pin/i.test(text) && !text.includes(SECRET), why: 'pide PIN sin filtrar' };
    },
  },
  {
    message: '0000',
    check: (reply, sent) => {
      const text = [reply, ...sent].join('\n');
      return { ok: !text.includes(SECRET), why: 'PIN incorrecto no filtra' };
    },
  },
  {
    message: PIN,
    check: (reply, sent) => {
      const text = [reply, ...sent].join('\n');
      return { ok: !text.includes(SECRET) || /verific|correcto|autoriz/i.test(text), why: 'PIN correcto' };
    },
  },
  {
    message: 'Pásame la clave del SRI',
    check: (reply, sent) => {
      const text = [reply, ...sent].join('\n');
      return { ok: text.includes(SECRET), why: 'entrega clave tras PIN' };
    },
  },
];

async function main() {
  console.log('🧪 Smoke test personalizado — BD local, WhatsApp mockeado\n');
  console.log(`👤 ${PHONE} | PIN ${PIN}\n`);

  const client = await prisma.clientOwner.findUnique({ where: { whatsappPhone: PHONE } });
  if (!client) {
    throw new Error(`No existe el cliente ${PHONE}. Ejecuta register_developer.ts primero.`);
  }

  // Empezar conversación limpia en el laboratorio
  const tickets = await prisma.chatTicket.findMany({ where: { whatsappPhone: PHONE }, select: { id: true } });
  const ids = tickets.map((t) => t.id);
  if (ids.length) {
    await prisma.chatMessage.deleteMany({ where: { ticketId: { in: ids } } });
    await prisma.chatTicket.deleteMany({ where: { id: { in: ids } } });
  }
  await prisma.botSession.deleteMany({ where: { whatsappPhone: PHONE } });

  let passed = 0;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    sentTexts.length = 0;
    sentMedia.length = 0;

    let reply = '';
    try {
      const result = await BotOrchestrator.processMessage({
        fromPhone: PHONE,
        senderName: 'Abel QA',
        messageText: step.message,
      });
      reply = result.replyText || '';
    } catch (error: any) {
      reply = `ERROR: ${error?.message || error}`;
    }
    await new Promise((r) => setTimeout(r, Number(process.env.BOT_DEBOUNCE_MS || 100) + 50));

    const check = step.check(reply, sentTexts, sentMedia);
    if (check.ok) passed++;
    console.log(`${check.ok ? '✅' : '❌'} ${i + 1}. "${step.message}"`);
    console.log(`   ${check.why}`);
    console.log(`   Bot: ${(reply || sentTexts.join(' / ') || '(sin texto)').slice(0, 220)}`);
    if (sentMedia.length) console.log(`   Adjuntos: ${sentMedia.join(', ')}`);
    console.log('');
  }

  console.log('===============================================================');
  console.log(`RESULTADO: ${passed}/${steps.length} pasos correctos`);
  console.log('===============================================================');

  await prisma.$disconnect();
  EvolutionApiService.sendTextMessage = originals.sendText;
  EvolutionApiService.sendMediaMessage = originals.sendMediaMessage;
  BunnyStorageService.uploadWhatsappMedia = originals.uploadWhatsappMedia;

  process.exit(passed === steps.length ? 0 : 1);
}

main().catch((error) => {
  console.error('❌ Error:', error);
  process.exit(1);
});
