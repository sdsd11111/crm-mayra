import 'dotenv/config';
import { prisma } from '../lib/prisma';

async function main() {
  const [lastMessages, lastEvents, lastJobs, totals] = await Promise.all([
    prisma.chatMessage.findMany({
      orderBy: { createdAt: 'desc' },
      take: 8,
      select: {
        id: true,
        ticketId: true,
        senderType: true,
        content: true,
        mediaType: true,
        createdAt: true,
        ticket: { select: { subject: true, queueType: true, status: true, botPaused: true } },
      },
    }),
    prisma.processedWebhookEvent.findMany({
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { messageId: true, createdAt: true },
    }),
    prisma.outboundQueueJob.findMany({
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: {
        id: true,
        whatsappPhone: true,
        jobType: true,
        status: true,
        attempts: true,
        lastError: true,
        scheduledFor: true,
        sentAt: true,
        createdAt: true,
      },
    }),
    Promise.all([
      prisma.chatMessage.count(),
      prisma.processedWebhookEvent.count(),
      prisma.outboundQueueJob.count(),
    ]),
  ]);

  console.log(
    JSON.stringify(
      {
        totales: {
          mensajes: totals[0],
          eventosWebhook: totals[1],
          trabajosCola: totals[2],
        },
        ultimosMensajes: lastMessages,
        ultimosEventosWebhook: lastEvents,
        ultimosTrabajosCola: lastJobs,
      },
      null,
      2,
    ),
  );

  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
