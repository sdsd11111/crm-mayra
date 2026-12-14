# Flujo del PIN de seguridad (clientes y bot de WhatsApp)

**Estado:** implementado y activo. Documento de apoyo para la reunión con Mayra.

---

## 1. Para qué sirve el PIN

El PIN de 4 dígitos protege **solo lo más sensible**:

- la **firma electrónica** (`.p12`),
- las **claves del SRI**,
- las **claves de IESS, SUT o firma**.

Las declaraciones de IVA, Renta, Anexos, RUC, planillas, facturas y estados financieros **no piden PIN**.

---

## 2. Cómo se identifica a un cliente

| Situación | Qué hace el bot |
|---|---|
| Escribe desde el **número registrado** en el CRM | Lo reconoce automáticamente y lo saluda por su nombre. No le pregunta nada. |
| Escribe desde un **número nuevo** y dice que **ya es cliente** | Le pide su **RUC/cédula o razón social**, busca la ficha, le muestra el nombre enmascarado y le pide que confirme. |
| Escribe desde un **número nuevo** y es **primera vez** | Le pregunta a qué se dedica y qué necesita. **No pide RUC, correo ni dirección.** Lo deriva a Mayra como prospecto. |

Solo Mayra crea fichas en el Directorio. El bot nunca crea clientes.

---

## 3. Cómo se entrega el PIN

El PIN se entrega **una sola vez**, por WhatsApp, con este mensaje:

> 🔐 Listo, Juan. Este es su PIN de seguridad: **4829**
>
> Guárdelo y no lo comparta. Solo se lo pediremos para enviarle su firma electrónica y sus claves del SRI, IESS o SUT. Los demás documentos no necesitan PIN.

### Caso A — Cliente con número registrado
En su **primer mensaje** después de esta actualización, el bot le envía su PIN. Si la ficha tenía un PIN débil (`0000` o los últimos 4 dígitos del teléfono), se genera uno nuevo antes de enviarlo.

### Caso B — Cliente que escribe desde otro número y dice ser cliente
1. El bot valida el **RUC** (o razón social) contra el Directorio.
2. Le muestra la empresa/nombre **enmascarado** para que confirme.
3. Al confirmar, se aplica esta política:
   - **La ficha NO tiene número real** (`PENDING_...`): el sistema **guarda el número del chat en la ficha**, genera el PIN y se lo envía en ese mismo mensaje. El chat queda vinculado.
   - **La ficha YA tiene otro número de WhatsApp registrado** y el cliente nunca recibió su PIN: **NO se vincula ni se envía PIN**. Se transfiere el caso a **Mayra** (bandeja Gerencial, con push y WhatsApp) para que valide si la persona es confiable. El ticket queda marcado como *"Vínculo por confirmar"*. Mayra autoriza actualizando el número en la ficha del cliente o atendiendo el chat.
   - **La ficha ya tiene PIN entregado**: el bot **pide el PIN** y lo valida antes de vincular.
4. La confirmación ("sí") se procesa de forma **determinista** (sin depender de que la IA reproduzca el token), para que el vínculo nunca se quede a medias.

### Caso C — Ficha que ya tiene un PIN real entregado
El bot **pide el PIN** y lo valida antes de vincular. Nunca lo reenvía sin pedirlo.

---

## 4. Reglas de seguridad implementadas

- PIN **aleatorio y criptográfico** (no se usa el teléfono ni la cédula).
- Se rechazan PIN débiles: `0000`, vacío, `1111`, y los últimos 4 dígitos del teléfono.
- Máximo **5 intentos** fallidos → bloqueo de **15 minutos**.
- PIN validado abre una **ventana de 15 minutos** para claves y firma.
- El PIN **no se muestra en ninguna herramienta del bot** ni se incluye en el resumen que lee la IA.
- La entrega queda registrada en `ClientOwner.pinDeliveredAt` para no reenviarlo.

---

## 5. Dónde se ve en el CRM

- En la ficha del cliente: `PIN: 4829`, junto a su teléfono.
- Al crear un cliente, el CRM genera automáticamente un PIN aleatorio y lo muestra una vez.
- Si Mayra edita el PIN de un cliente, se marca como pendiente de entrega y el bot lo envía en el siguiente mensaje del cliente.

---

## 6. Decisión pendiente (reunión del lunes)

Hoy el PIN se envía **automáticamente** cuando el RUC coincide, aunque el cliente escriba desde un número nuevo (opción elegida para que el flujo funcione de inmediato).

**Riesgo a conversar con Mayra:** el RUC es información pública en Ecuador. Alguien que conozca el RUC de un cliente podría escribir desde su propio celular, decir que es ese cliente, y recibir el PIN. Con el PIN podría pedir las claves del SRI y la firma.

Alternativas (si Mayra prefiere más control):

1. **Aprobación de Mayra:** el bot valida el RUC y crea una tarea; el PIN solo sale cuando Mayra aprueba.
2. **Solo número registrado:** el bot pide al cliente escribir desde el celular que consta en el estudio.

Cambiar de la opción actual a la opción 1 requiere modificar únicamente la condición de `linkClientWithPin` en `backend/src/services/bot/tools/botToolsRegistry.ts`: en lugar de entregar el PIN, devolver una transferencia a `GERENCIAL_MAYRA`.

---

## 7. Operación

- Revisar si quedan PIN débiles (sin escribir nada):
  `npm run pins:audit`
- Regenerarlos y dejarlos pendientes de entrega:
  `npm run pins:audit -- --apply`

Estado de la última revisión: **178 clientes revisados, 0 PIN débiles restantes.**

---

*Archivo: `docs/29_FLUJO_PIN_CLIENTES.md`*
