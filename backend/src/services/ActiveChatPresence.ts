// backend/src/services/ActiveChatPresence.ts

/**
 * Registro en memoria de qué chat de WhatsApp está viendo cada dispositivo.
 *
 * El dispositivo se identifica con el endpoint de su PushSubscription (único
 * por navegador/perfil). Lo usa PushNotificationService para NO enviar la push
 * de un chat que el usuario ya tiene abierto en pantalla.
 *
 * ¿Por qué filtrar en el backend y no en el Service Worker? Porque Chrome
 * exige que toda push muestre una notificación (`userVisibleOnly`). Si el
 * Service Worker la omite, Chrome muestra su aviso genérico
 * "This site has been updated in the background" y además puede bloquear
 * futuras pushes del sitio. Por eso, si el chat ya se está viendo, la push
 * ni siquiera se envía.
 */

type TabPresence = {
  ticketId: number;
  updatedAt: number;
};

/** Si no llega una actualización en este tiempo, se ignora la presencia. */
const PRESENCE_TTL_MS = 3 * 60 * 1000;

const presenceByEndpoint = new Map<string, Map<string, TabPresence>>();

export class ActiveChatPresence {
  /** Marca que una pestaña está viendo un ticket. */
  static set(endpoint: string, tabId: string, ticketId: number): void {
    if (!endpoint || !tabId || !Number.isFinite(ticketId)) return;

    let tabs = presenceByEndpoint.get(endpoint);
    if (!tabs) {
      tabs = new Map();
      presenceByEndpoint.set(endpoint, tabs);
    }
    tabs.set(tabId, { ticketId, updatedAt: Date.now() });
  }

  /** Deja de considerar una pestaña (cambió de chat, se ocultó o se cerró). */
  static clear(endpoint: string, tabId: string): void {
    const tabs = presenceByEndpoint.get(endpoint);
    if (!tabs) return;

    tabs.delete(tabId);
    if (tabs.size === 0) presenceByEndpoint.delete(endpoint);
  }

  /** ¿Este dispositivo ya tiene abierto (y visible) ese ticket? */
  static isViewing(endpoint: string, ticketId: number): boolean {
    const tabs = presenceByEndpoint.get(endpoint);
    if (!tabs) return false;

    const now = Date.now();
    let viewing = false;

    for (const [tabId, presence] of tabs) {
      if (now - presence.updatedAt > PRESENCE_TTL_MS) {
        tabs.delete(tabId);
        continue;
      }
      if (presence.ticketId === ticketId) viewing = true;
    }

    if (tabs.size === 0) presenceByEndpoint.delete(endpoint);
    return viewing;
  }
}
