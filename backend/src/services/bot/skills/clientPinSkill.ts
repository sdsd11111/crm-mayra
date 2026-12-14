// backend/src/services/bot/skills/clientPinSkill.ts
//
// Entrega del PIN de seguridad al cliente por WhatsApp.
//
// Regla: el PIN se entrega UNA sola vez. Si la ficha tiene un PIN débil
// (0000, vacío, todos los dígitos iguales o los últimos 4 del teléfono) se
// regenera antes de entregarlo, de modo que nunca se expone un PIN adivinable.
//
// El envío lo hace BotOrchestrator de forma determinista; este skill solo
// prepara el PIN y marca la entrega como realizada.

import { prisma } from '../../../lib/prisma';
import { generateSecurePin, isWeakPin } from '../../../utils/pinUtils';

export class ClientPinSkill {
  /**
   * Prepara la entrega del PIN del cliente.
   * - Si el PIN es débil, lo regenera y lo guarda (pinDeliveredAt queda nulo).
   * - Si nunca fue entregado, devuelve el PIN actual.
   * - Si ya fue entregado y es fuerte, devuelve null (no se reenvía).
   */
  public static async prepareDelivery(
    clientOwnerId: number
  ): Promise<{ pin: string | null; regenerated: boolean }> {
    const client = await prisma.clientOwner.findUnique({
      where: { id: clientOwnerId },
      select: {
        id: true,
        securityPin: true,
        whatsappPhone: true,
        pinDeliveredAt: true,
      },
    });

    if (!client) return { pin: null, regenerated: false };

    const weak = isWeakPin(client.securityPin, client.whatsappPhone);

    if (weak) {
      const pin = generateSecurePin();
      // La entrega se marca recién cuando el mensaje sale (markDelivered).
      await prisma.clientOwner.update({
        where: { id: client.id },
        data: { securityPin: pin },
      });
      return { pin, regenerated: true };
    }

    if (!client.pinDeliveredAt) {
      return { pin: client.securityPin, regenerated: false };
    }

    return { pin: null, regenerated: false };
  }

  /** Marca el PIN como entregado (se llama después de enviarlo por WhatsApp). */
  public static async markDelivered(clientOwnerId: number): Promise<void> {
    await prisma.clientOwner
      .update({
        where: { id: clientOwnerId },
        data: { pinDeliveredAt: new Date() },
      })
      .catch(() => {});
  }

  /**
   * Fuerza un PIN nuevo y lo deja pendiente de entrega.
   * Se usa desde el CRM ("Reenviar PIN") y desde la vinculación por RUC.
   */
  public static async resetPin(clientOwnerId: number): Promise<string | null> {
    const client = await prisma.clientOwner.findUnique({
      where: { id: clientOwnerId },
      select: { id: true },
    });
    if (!client) return null;

    const pin = generateSecurePin();
    await prisma.clientOwner.update({
      where: { id: client.id },
      data: { securityPin: pin, pinDeliveredAt: null },
    });
    return pin;
  }
}
