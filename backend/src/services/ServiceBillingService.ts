// backend/src/services/ServiceBillingService.ts
//
// Única puerta de entrada para cargar un servicio a la cartera cuando se
// completa una tarea o se sube su documento. Evita el doble cobro usando una
// clave idempotente por (contribuyente, obligación, año, mes).

import { Prisma } from '@prisma/client';

export interface BillableTask {
  id: number;
  taxpayerId: number | null;
  serviceAmount: any;
  serviceConcept?: string | null;
  serviceTag?: string | null;
  periodYear?: number | null;
  periodMonth?: number | null;
  title: string;
  description?: string | null;
  taxpayer?: { clientOwnerId: number; razonSocial: string } | null;
}

/**
 * Carga el servicio a la cartera si la tarea tiene monto y contribuyente.
 * Devuelve true si creó el cargo, false si no aplicaba o ya existía.
 */
export async function chargeCompletedTask(
  tx: Prisma.TransactionClient,
  task: BillableTask,
  userId?: number | null
): Promise<boolean> {
  const amount = Number(task.serviceAmount || 0);
  if (!(amount > 0) || !task.taxpayerId) return false;

  const taxpayer =
    task.taxpayer ||
    (await tx.taxpayer.findUnique({
      where: { id: task.taxpayerId },
      select: { clientOwnerId: true, razonSocial: true },
    }));
  if (!taxpayer) return false;

  const now = new Date();
  const year = task.periodYear ?? now.getFullYear();
  const month = task.periodMonth ?? now.getMonth() + 1;

  // La etiqueta [OBL:CODIGO:YYYY-MM] identifica la obligación exacta.
  const obligation = /\[OBL:([A-Z0-9_]+):(\d{4})-(\d{2})\]/.exec(
    task.description || task.title || ''
  );
  const serviceKey = obligation ? obligation[1] : task.serviceTag || 'SERVICIO';
  const idempotencyKey = `SVC-${task.taxpayerId}-${serviceKey}-${year}-${String(month).padStart(2, '0')}`;
  const legacyKey = `TASK-${task.id}`;

  const existing = await tx.ledgerEntry.findFirst({
    where: {
      taxpayerId: task.taxpayerId,
      entryType: 'CARGO_AUTOMATICO',
      periodText: { in: [idempotencyKey, legacyKey] },
    },
    select: { id: true },
  });
  if (existing) return false;

  await tx.ledgerEntry.create({
    data: {
      clientOwnerId: taxpayer.clientOwnerId,
      taxpayerId: task.taxpayerId,
      entryType: 'CARGO_AUTOMATICO',
      concept: `${task.serviceConcept || task.title} (${taxpayer.razonSocial})`,
      periodText: idempotencyKey,
      amount,
      bankAccount: 'NO_APLICA',
      createdById: userId ?? null,
    },
  });

  return true;
}
