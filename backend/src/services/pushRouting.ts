// backend/src/services/pushRouting.ts

/**
 * Construye el filtro de suscripciones push para una cola.
 * Regla de negocio:
 *  - OPERATIVA_CHICAS: solo usuarios ASISTENTE (operativo o global).
 *  - GERENCIAL_MAYRA / COBRANZA: solo usuarios ADMIN_MAYRA (gerencial o global).
 * Así una asistente nunca recibe avisos gerenciales y Mayra no recibe la cola operativa.
 */
export function buildPushSubscriptionWhere(queueType: string): any {
  if (queueType === 'OPERATIVA_CHICAS') {
    return {
      user: { role: 'ASISTENTE' },
      OR: [{ queueType: 'OPERATIVA_CHICAS' }, { queueType: null }],
    };
  }

  return {
    user: { role: 'ADMIN_MAYRA' },
    OR: [{ queueType }, { queueType: null }],
  };
}
