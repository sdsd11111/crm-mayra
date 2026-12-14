# Cierre de bloqueadores de seguridad del bot

**Fecha:** 13 de diciembre de 2026
**Alcance:** B1 (webhook abierto), B2 (comandos de prueba), B3 (credenciales en el historial).

---

## 1. Qué cambió (y qué NO cambió)

| Bloqueador | Cambio | ¿Afecta algún flujo del cliente? |
|---|---|---|
| **B1** Webhook sin secreto | En producción el webhook exige `WHATSAPP_WEBHOOK_SECRET`. Sin él responde `503` y no procesa nada. | **No.** Los mensajes reales siguen igual. Solo requiere configuración. |
| **B2** Comandos de prueba | `/reset`, `/simular_nuevo`, `/simular_cliente` quedan limitados al equipo interno. | **No.** Ningún cliente los usaba legítimamente. |
| **B3** Claves en el historial | Las credenciales se guardan como `****` en el CRM y nunca se reenvían a la IA. | **No.** El cliente sigue recibiendo sus claves completas por WhatsApp. Solo cambia lo que se archiva. |

Ningún flujo conversacional, de enrutamiento ni de entrega de documentos cambió.

---

## 2. Configuración del secreto del webhook

1. El secreto se genera una vez y vive en `backend/.env`:
   ```
   WHATSAPP_WEBHOOK_SECRET=<cadena aleatoria de 48 caracteres>
   ```
2. El webhook de Evolution apunta a:
   ```
   https://api-crmmayra.178.238.238.158.sslip.io/api/whatsapp/webhook?secret=<mismo secreto>
   ```
   (Ya quedó configurado en la instancia `mayra_castillo`.)
3. `deploy_mayra.ps1` sincroniza esa variable al VPS automáticamente y **aborta el deploy** si falta.

> Si algún día se regenera el secreto, hay que actualizar **los dos lados**: el `.env` del VPS y la URL del webhook en Evolution. Si solo se cambia uno, el bot deja de recibir mensajes (falla cerrado, no abierto).

### Verificar que el webhook está protegido

```powershell
# Sin secreto: debe responder 401 o 503 (nunca 200)
Invoke-WebRequest -Method Post -Uri "https://api-crmmayra.178.238.238.158.sslip.io/api/whatsapp/webhook" `
  -ContentType "application/json" -Body '{"data":{"key":{"remoteJid":"x@s.whatsapp.net"}}}'
```

---

## 3. Comandos internos

- En **producción** funcionan para los números registrados en `Usuarios` (Mayra y asistentes) **y** para los números de la allowlist `BOT_TEST_COMMAND_PHONES` (por defecto el del programador, `0967491847`).
- En **desarrollo/pruebas** siguen funcionando para cualquier número.
- Un cliente que escriba `/reset` recibe: *"No reconozco ese comando…"* y no se borra nada.

> **Ojo con el número del programador:** `0967491847` está registrado en producción como el cliente **#53 (REYES JARAMILLO CESAR AUGUSTO)**. Mientras siga así, cuando el programador escriba al bot será identificado como ese cliente (recibirá su PIN y sus tickets se adjuntarán a esa ficha). Conviene usar otro número para pruebas o corregir el teléfono de esa ficha en el CRM.

---

## 4. Credenciales

- Se enmascaran al guardar: `Usuario/RUC: ****`, `Contraseña: ****`, `PIN de seguridad: ****`.
- Se enmascaran también al leer el historial: la IA nunca ve contraseñas, ni siquiera de turnos anteriores.
- El resumen (`aiSummary`) también pasa por el filtro.
- Revisión de datos históricos: **0 mensajes y 0 resúmenes** contenían credenciales antes del cambio, así que no hubo que limpiar nada.

---

## 5. Orden de despliegue recomendado

1. `git add` + `commit` + `push` de estos cambios.
2. `.\deploy_mayra.ps1` (sincroniza el secreto al VPS y aplica el código).
3. Enviar un mensaje de prueba desde un WhatsApp externo y confirmar que el bot responde.
4. Verificar en el CRM que el mensaje aparece y que una solicitud de claves muestra `****` en el chat.

Si el paso 3 falla con `503`, revisar que `WHATSAPP_WEBHOOK_SECRET` esté en `backend/.env` del VPS y que la URL del webhook en Evolution tenga el mismo `?secret=`.

**Rollback:** quitar la variable del `.env` del VPS + volver al commit anterior. Con el código nuevo, quitar el secreto deja el webhook en 503 (seguro). Si se necesita volver al comportamiento anterior, hay que revertir también el código.
