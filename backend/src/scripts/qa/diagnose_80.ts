/**
 * Diagnóstico puntual de T09, T10 y T69 de la suite de 80.
 * Repite cada escenario 3 veces para distinguir bug real de variabilidad del LLM.
 *
 * Uso: npx tsx src/scripts/qa/diagnose_80.ts
 */
import './env';

import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { prisma } from '../../lib/prisma';
import { BotOrchestrator } from '../../services/bot/botOrchestrator';
import { EvolutionApiService } from '../../services/EvolutionApiService';
import { BunnyStorageService } from '../../services/BunnyStorageService';
import { BankAccount, EntryType, TaxRegime } from '@prisma/client';

// Key real del LLM; BD local.
const realEnvPath = path.resolve(__dirname, '../../../.env');
if (fs.existsSync(realEnvPath)) {
  const realEnv = dotenv.parse(fs.readFileSync(realEnvPath));
  if (realEnv.DEEPSEEK_API_KEY) process.env.DEEPSEEK_API_KEY = realEnv.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_MODEL = realEnv.DEEPSEEK_MODEL || 'deepseek-chat';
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
  return { success: true, data: { key: { id: `DIAG_${Date.now()}_${Math.random()}` } } } as any;
};
EvolutionApiService.sendMediaMessage = async (opts: any) => {
  sentMedia.push(opts.fileName || 'media');
  return { success: true, data: { key: { id: `DIAG_M_${Date.now()}_${Math.random()}` } } } as any;
};
BunnyStorageService.uploadWhatsappMedia = async (opts: any) => ({
  bunnyUrl: `https://qa.local/${opts.fileName}`,
  bunnyPath: `qa/${opts.fileName}`,
});

const PHONES = Array.from({ length: 12 }, (_, i) => `593999999${String(101 + i)}`);

async function cleanup() {
  const tickets = await prisma.chatTicket.findMany({
    where: { whatsappPhone: { in: PHONES } },
    select: { id: true },
  });
  const ticketIds = tickets.map((t) => t.id);
  if (ticketIds.length) {
    await prisma.chatMessage.deleteMany({ where: { ticketId: { in: ticketIds } } });
    await prisma.chatTicket.deleteMany({ where: { id: { in: ticketIds } } });
  }
  await prisma.botSession.deleteMany({ where: { whatsappPhone: { in: PHONES } } });
  const clients = await prisma.clientOwner.findMany({
    where: { whatsappPhone: { in: PHONES } },
    select: { id: true },
  });
  const ids = clients.map((c) => c.id);
  if (ids.length) {
    await prisma.ledgerEntry.deleteMany({ where: { clientOwnerId: { in: ids } } });
    await prisma.document.deleteMany({ where: { taxpayer: { clientOwnerId: { in: ids } } } });
    await prisma.taxpayer.deleteMany({ where: { clientOwnerId: { in: ids } } });
    await prisma.clientOwner.deleteMany({ where: { id: { in: ids } } });
  }
}

async function createPedro(phone: string) {
  const client = await prisma.clientOwner.create({
    data: { fullName: 'Pedro Rojas Multi QA', whatsappPhone: phone, securityPin: '4829' },
  });
  const tp = await prisma.taxpayer.create({
    data: {
      clientOwnerId: client.id,
      razonSocial: 'Dharma QA S.A.S.',
      ruc: `119${phone.slice(-9)}1`,
      regimen: TaxRegime.MENSUAL,
      novenoDigito: 4,
    },
  });
  await prisma.ledgerEntry.create({
    data: {
      clientOwnerId: client.id,
      taxpayerId: tp.id,
      entryType: EntryType.CARGO_MANUAL,
      concept: 'Honorarios QA',
      amount: 145.5,
      bankAccount: BankAccount.NO_APLICA,
    },
  });
  return { client, tp };
}

async function send(phone: string, text: string) {
  sentTexts.length = 0;
  sentMedia.length = 0;
  const r = await BotOrchestrator.processMessage({ fromPhone: phone, senderName: 'QA', messageText: text });
  await new Promise((res) => setTimeout(res, 200));
  return { ...r, sentTexts: [...sentTexts], sentMedia: [...sentMedia] };
}

async function main() {
  console.log('🔍 Diagnóstico T09 / T10 / T69 — 3 repeticiones cada uno\n');
  await cleanup();

  // T09
  console.log('=== T09: desconocido debe ir a GERENCIAL y no crear ClientOwner ===');
  for (let i = 0; i < 3; i++) {
    const phone = PHONES[i];
    const r = await send(phone, 'Hola buenas tardes, me recomendó el Dr. Riofrío, tengo una constructora y busco contadora');
    const owner = await prisma.clientOwner.findFirst({ where: { whatsappPhone: phone } });
    const ticket = await prisma.chatTicket.findFirst({ where: { whatsappPhone: phone }, orderBy: { updatedAt: 'desc' } });
    console.log(`   #${i + 1} turno1 queue=${r.queue} ticket=${ticket?.queueType || '—'} owner=${Boolean(owner)} reply="${r.replyText.slice(0, 120)}"`);

    const r2 = await send(phone, 'Soy Abel, tengo una constructora y busco contadora para llevar mi contabilidad');
    const ticket2 = await prisma.chatTicket.findFirst({ where: { whatsappPhone: phone }, orderBy: { updatedAt: 'desc' } });
    console.log(`        turno2 queue=${r2.queue} ticket=${ticket2?.queueType || '—'} reply="${r2.replyText.slice(0, 140)}"`);

    const r3 = await send(phone, 'Necesito contabilidad mensual para mi constructora, ¿cuánto cobran?');
    const ticket3 = await prisma.chatTicket.findFirst({ where: { whatsappPhone: phone }, orderBy: { updatedAt: 'desc' } });
    console.log(`        turno3 queue=${r3.queue} ticket=${ticket3?.queueType || '—'} reply="${r3.replyText.slice(0, 160)}"`);
  }

  // T10
  console.log('\n=== T10: inicio de firma electrónica ===');
  for (let i = 0; i < 3; i++) {
    const phone = PHONES[3 + i];
    const r = await send(phone, 'Quiero sacar una firma electrónica nueva');
    const session = await prisma.botSession.findUnique({ where: { whatsappPhone: phone } });
    console.log(`   #${i + 1} turno1 flow=${session?.currentFlow || '—'} reply="${r.replyText.slice(0, 140)}"`);

    const r2 = await send(phone, 'Es para una empresa con RUC, por 2 años. Soy Abel');
    const session2 = await prisma.botSession.findUnique({ where: { whatsappPhone: phone } });
    console.log(`        turno2 flow=${session2?.currentFlow || '—'} reply="${r2.replyText.slice(0, 160)}"`);
  }

  // T69
  console.log('\n=== T69: cambio brusco de firma a saldo ===');
  for (let i = 0; i < 3; i++) {
    const phone = PHONES[6 + i];
    const { client } = await createPedro(phone);
    await prisma.botSession.upsert({
      where: { whatsappPhone: phone },
      update: { currentFlow: 'FIRMA_STEPS' },
      create: { whatsappPhone: phone, currentFlow: 'FIRMA_STEPS' },
    });
    const r = await send(phone, 'Olvídalo mejor ya no quiero la firma, solo dime cuánto te debo de Dharma');
    const session = await prisma.botSession.findUnique({ where: { whatsappPhone: phone } });
    const text = [r.replyText, ...r.sentTexts].join('\n');
    console.log(`   #${i + 1} flow=${session?.currentFlow || '—'} saldo=${/145[.,]50/.test(text)} reply="${r.replyText.slice(0, 160)}"`);
  }

  await cleanup();
  await prisma.$disconnect();
  EvolutionApiService.sendTextMessage = originals.sendText;
  EvolutionApiService.sendMediaMessage = originals.sendMediaMessage;
  BunnyStorageService.uploadWhatsappMedia = originals.uploadWhatsappMedia;
}

main().catch(async (e) => {
  console.error('Error:', e);
  await cleanup();
  process.exit(1);
});
