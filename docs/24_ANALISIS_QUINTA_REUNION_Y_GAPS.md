# Análisis de la Quinta Reunión y brecha contra el sistema actual

**Fecha del análisis:** 8 de diciembre de 2026  
**Fuente:** `docs/Quinta_conversacion_reunion_transcripcion.txt` (59 min 24 s)  
**Plan previo:** `docs/23_PLAN_QUINTA_REUNION.md`  
**Método:** lectura completa de la transcripción + verificación del estado real en el código.

---

## 1. Lo que Mayra pidió, en orden de dolor

### 1.1 Supercias: el dolor más grande

Mayra fue muy concreta: para cada compañía necesita **exactamente 3 documentos**:

1. **Informe de Gerente** (ya lo trabajan).
2. **Notas a los Estados Financieros** (lo que más tiempo le toma).
3. **Acta de Junta / Asamblea de Resoluciones**.

Reglas que dijo:

- **Primero se elige el cliente/compañía** y todo se autocompleta. Su problema actual es que cambia la empresa arriba pero se olvida de cambiar otros campos y termina mezclando datos de dos empresas.
- Las **Notas** se arman con el **Plan de Cuentas general**. Para una empresa pequeña usa 2 cuentas; para otras usa 10, 12, 14 o 15. Debe poder **seleccionar dinámicamente** qué cuentas aplican y ponerles valor.
- El **Acta** lleva socios, verificación del capital presente, orden del día y resoluciones.
- Quiere **descargar los 3 PDFs por cliente**.
- El **TXT** del Estado de Situación Financiera lo genera con **otro programa externo**. Eso queda para el futuro y con costo aparte; **no es parte de esta entrega**.
- Va a reenviar los **4 archivos base**: Plan de Cuentas, Notas, Informe y Acta.

### 1.2 Bot de WhatsApp

- **Quitar** el servicio de *Regulación tributaria y levantamiento de clausuras*.
- **Agregar** *Creación o liquidación de SAS*.
- SAS debe ir **directo a asesoría de Mayra** (`GERENCIAL_MAYRA`), no a las asistentes.
- Catálogo definitivo de 6 servicios:
  1. Declaraciones de impuestos (SRI)
  2. Devolución de IVA (tercera edad / discapacidad)
  3. Facturación electrónica
  4. Emisión y renovación de firmas electrónicas
  5. Asesoría societaria y laboral (Supercias e IESS)
  6. Creación o liquidación de SAS
- Como aún **no están cargados los números de celular de los clientes**, el bot tiene que preguntar si la persona ya es cliente, pedir razón social/RUC/nombre, vincular el número y validar el PIN para entregar documentos de la Bóveda.

### 1.3 Firmas electrónicas

- Agregar un botón para **enviar el tarifario/información de firma electrónica directo al WhatsApp del cliente**. Hoy solo se puede **copiar el texto**.
- Las asistentes deben **subir las firmas electrónicas (.p12)** y registrar la **fecha de caducidad** por cada razón social.
- Las alertas de caducidad ya existen (1 mes antes); lo que falta es que el equipo cargue los datos.

### 1.4 Operación y datos

- Mayra y las asistentes deben:
  - Actualizar **perfiles reales** en Configuración (nombres, usuarios, contraseñas y teléfonos de notificación; por ejemplo Anita `0992451942`).
  - Cargar los **números de celular de los clientes** (Mayra tiene la lista) hasta el fin de semana.
  - Subir **firmas .p12** y fechas de expiración.
- Instalar la app/PWA en el **celular de Mayra** para que le lleguen las alertas de clientes nuevos.

### 1.5 WhatsApp, notificaciones y seguridad

- Definir el canal definitivo:
  - **API oficial de WhatsApp**, o
  - **chip/celular dedicado de oficina** (con WhatsApp Business y notificaciones silenciadas como transición).
- Mayra **no quiere que la molesten** con notificaciones personales. La solución conversada: WhatsApp del negocio aparte, con notificaciones silenciadas; el CRM queda para las alertas reales.
- El número del bot **no se puede perder**: si se usa chip, hay que mantenerlo activo en un celular; por eso se evalúa la API oficial.
- Contexto: a Mayra le **hackearon el WhatsApp** con una llamada y un código. La API oficial y la concientización reducen ese riesgo.

### 1.6 Cosas que ya funcionan y Mayra vio

- Tareas automáticas del calendario y notificaciones a las asistentes.
- Las tareas completadas generan el **cargo en cartera** automáticamente.
- Estado de cuenta por WhatsApp y correo (PDF).
- Registro de abonos y consulta de saldo.
- Bóveda por cliente: subir, descargar y enviar archivos por WhatsApp/correo.
- Bot que entrega declaraciones y documentos si el cliente valida su PIN.
- Alertas de firmas electrónicas por caducar.
- Notificaciones de WhatsApp con enlace directo al chat.

---

## 2. Estado real contra el código (verificado)

| # | Requerimiento de la reunión | Estado | Evidencia / nota |
|---|---|---|---|
| 1 | Supercias: elegir cliente primero y autocompletar | ❌ No | `frontend/src/app/supercias/page.tsx` tiene datos fijos de "Dharma Comercial SAS" y campos manuales. |
| 2 | Plan de Cuentas en base de datos | ❌ No | No existe modelo `PlanDeCuentas`/`ChartAccount` en `prisma/schema.prisma`. |
| 3 | Notas dinámicas con 2 a 15 cuentas | ❌ No | `SuperciasService.generateSuperciasReports()` genera 5 notas fijas y genéricas. |
| 4 | Acta con socios y resoluciones | ⚠️ Parcial | El PDF actual tiene texto genérico y solo nombre de gerente/presidente; no guarda socios ni resoluciones. |
| 5 | Informe de Gerente con utilidad/pérdida | ⚠️ Parcial | Usa `capital`, `bancos` y `utilidadPerdida`, pero el texto es fijo. |
| 6 | Descargar 3 PDFs por cliente | ⚠️ Parcial | Hoy se descarga **un solo PDF** con las 3 secciones (`SuperciasService`), no 3 archivos. |
| 7 | Guardar el paquete Supercias en Bóveda | ❌ No | No hay integración del módulo Supercias con `Document`. |
| 8 | Bot: quitar "Regularización tributaria / clausuras" | ❌ Pendiente | Sigue en `backend/src/services/bot/skills/knowledgeStudioSkill.ts` (líneas 65-66). |
| 9 | Bot: agregar "Creación o liquidación de SAS" | ❌ Pendiente | No aparece en la base de conocimiento ni en el enrutamiento. |
| 10 | Bot: SAS directo a Mayra | ❌ Pendiente | `routingRules.ts` solo fuerza `GERENCIAL_MAYRA` para Devolución de IVA. |
| 11 | Bot: identificar cliente nuevo y vincular número con PIN | ⚠️ Parcial | Existe `lookup_client_identity` + `verify_security_pin` + vínculo en `clientLookupSkill.ts`. Pero el prompt actual del bot **evita pedir RUC/razón social** al prospecto (`reasonerLlmSkill.ts`, líneas 270-277). Hay que decidir el flujo. |
| 12 | Bot: entregar declaraciones/documentos de la Bóveda | ✅ Sí | Herramienta `send_client_document` y validación de PIN. |
| 13 | Tareas automáticas y aviso a las 8:00 por WhatsApp | ✅ Sí | `SriTaskCronService` + `TaskNotificationService`. |
| 14 | Firma: enviar tarifario por WhatsApp | ❌ No | En `dashboard/page.tsx` (líneas 2163-2197) solo hay "Copiar texto para cliente". |
| 15 | Firma: subir archivo `.p12` | ⚠️ Parcial | Se puede subir como documento genérico a la Bóveda, pero `Taxpayer.firmaFileUrl` existe y **no se usa en ningún lado**. La ficha solo guarda clave y fecha de expiración. |
| 16 | Firma: alertas 1 mes antes | ✅ Sí | `clients.ts` (líneas 229-248) + panel de alertas del dashboard. |
| 17 | Notificaciones de WhatsApp con enlace al chat | ✅ Sí | Funciona; hoy se corrigió además el `ticketId` para que abra el chat correcto. |
| 18 | No notificar el chat que ya se está viendo | ✅ Sí (recién corregido) | `ActiveChatPresence` + `useActiveChatTicket` + filtro en `PushNotificationService`. Funciona en `/whatsapp` y en la ficha del cliente. |
| 19 | Teléfonos de clientes cargados | ⚠️ Dato faltante | El sistema soporta `whatsappPhone`; falta la carga operativa. |
| 20 | Perfiles/usuarios/teléfonos de asistentes | ✅ Sí | Módulo de Configuración/Usuarios. Falta que el equipo actualice los datos. |
| 21 | PWA instalada en el celular de Mayra | ✅ Base lista | Manifest + Service Worker; falta la instalación operativa. |
| 22 | Canal WhatsApp definitivo (API oficial vs chip) | ⏳ Decisión | Hoy se usa Evolution API. Es una decisión de infraestructura, no de código. |
| 23 | Campo IVA heredado del Excel | ⚠️ Revisar | Ya se separó en `checkIva` (booleano) + `ivaDetalle` (texto). Hay que validar que los datos migrados tengan sentido. |
| 24 | Generación de TXT de Estados Financieros | ⏳ Futuro | Mayra lo hace con un programa externo. Queda fuera de alcance. |

---

## 3. Brechas que el plan 23 no cubre o deja ambiguas

1. **Faltan los 4 archivos base de Supercias en el repositorio.**  
   No están el Plan de Cuentas, las Notas, el Informe ni el Acta reales. Sin ellos se puede armar la estructura, pero no replicar el formato exacto de Mayra.

2. **No hay modelo de socios/accionistas.**  
   El Acta necesita socios, capital presente y resoluciones. Hoy `Taxpayer` no guarda esas listas. Hace falta un modelo o un campo JSON por compañía/año.

3. **No hay modelo de Plan de Cuentas ni de registro Supercias por compañía/año.**  
   Para que Mayra seleccione cuentas y se guarden por empresa, se necesita persistencia (no solo un formulario).

4. **"3 PDFs" vs "1 paquete".**  
   La reunión dice "los tres PDFs". Hay que decidir si se descargan 3 archivos separados, un ZIP, o un PDF único con 3 secciones. Mi recomendación: **3 PDFs dentro de un ZIP**, y además guardarlos individualmente en la Bóveda.

5. **El bot activo no usa menús numéricos.**  
   El plan habla de "actualizar el menú", pero el bot actual es conversacional y su prompt dice explícitamente "no envíes listas de servicios ni menús". Lo correcto es actualizar la **base de conocimiento** y las **reglas de enrutamiento**, no un menú. El menú viejo de 5 opciones vive en `WhatsAppBotEngine.ts`, que solo se usa en un script de prueba.

6. **Código legado con precios y servicios viejos.**  
   `WhatsAppBotEngine.ts` todavía tiene precios de firma de $30/$35, distintos del tarifario oficial ($15 a $67). Aunque no esté en producción, conviene eliminarlo o alinearlo para que no confunda pruebas futuras.

7. **El flujo de identificación del bot está en tensión.**  
   La reunión dice "que pregunte si ya es cliente y pida RUC/razón social". El prompt actual dice "no pidas RUC, pregunta solo negocio y motivo". Hay que elegir:
   - **Opción A:** mantener el flujo ligero (prospecto) y confiar en que Mayra cargue los números.
   - **Opción B:** implementar el flujo completo de identificación y vinculación (más seguro para clientes que escriben de otro número, pero más fricción).
   Mi recomendación: **B para clientes que dicen ser clientes**, y A para los que dicen ser nuevos.

8. **Carga masiva de teléfonos y firmas.**  
   Si son cientos de clientes, hacerlo uno por uno es inviable. Conviene un **importador CSV/Excel** de teléfonos y fechas de expiración de firmas.

9. **El archivo `.p12` no está realmente integrado.**  
   `firmaFileUrl` existe en la base pero no se usa. Si se sube como documento genérico, no queda vinculado al campo de firma ni se puede enviar desde el flujo de firma del bot. Hay que conectarlo.

10. **Supercias no genera tarea anual ni checklist por compañía.**  
   El plan 20 lo proponía, la reunión no lo pidió explícitamente. Es valioso, pero se puede dejar para una fase 2.

11. **La API oficial de WhatsApp no está implementada.**  
    Es una dependencia externa. Mientras tanto, Evolution API exige mantener la sesión/phone activa. Si el chip se da de baja, el bot se cae.

12. **Riesgo de seguridad del WhatsApp personal de Mayra.**  
    El hackeo fue por ingeniería social (código de verificación). Recomendación operativa: activar verificación en dos pasos, nunca compartir códigos y separar el WhatsApp del negocio.

---

## 4. Prioridad recomendada

### P0 — Esta semana (rápido y de alto impacto)

1. **Bot: actualizar base de conocimiento**
   - Quitar "Regularización tributaria / clausuras".
   - Agregar "Creación o liquidación de SAS".
   - Enrutar SAS a `GERENCIAL_MAYRA`.
   - Alinear textos de precios de firma.
2. **Firma: botón "Enviar tarifario por WhatsApp"**
   - Reutilizar `POST /api/whatsapp/send-reply`.
   - Permirlo desde la alerta de firma de cada cliente y/o con selector de cliente.
3. **Notificaciones: desplegar el fix ya hecho** (chat que se está viendo no notifica).
4. **Datos operativos**
   - Importador de teléfonos de clientes.
   - Actualización de perfiles de asistentes.
   - Carga de firmas `.p12` + fecha de expiración.

### P1 — Supercias v1 (la entrega grande)

1. Selector obligatorio de cliente/compañía y autocompletado.
2. Modelo y carga del Plan de Cuentas de Mayra.
3. Formulario dinámico de cuentas (2 a 15+) con valores.
4. Generación de los 3 PDFs por compañía (ZIP).
5. Guardado en la Bóveda del cliente.
6. Piloto con 1 compañía y validación con Mayra.

### P2 — Supercias v2 y mejoras

1. Socios y resoluciones configurables.
2. Checklist/estado por compañía (PENDIENTE, PRESENTADO, OBSERVADO).
3. Tarea anual automática de Supercias.
4. Subida del TXT y comprobante SCVS a la Bóveda.
5. Subida dedicada del `.p12` en la ficha de la empresa.

### P3 — Infraestructura y futuro

1. Migración a la API oficial de WhatsApp (o chip dedicado estable).
2. Importador masivo de datos.
3. Generador de TXT (cotizar aparte).
4. Limpieza del código legado del bot.

---

## 5. Insumos y decisiones que faltan

### Archivos que debe entregar Mayra

- Plan de Cuentas general (Excel/Word/PDF).
- Modelo de Notas a los Estados Financieros.
- Modelo de Informe de Gerente.
- Modelo de Acta de Junta/Asamblea.
- Un ejemplo real con pocas cuentas y otro con muchas cuentas.

### Decisiones

1. ¿Los 3 PDFs se descargan separados, en ZIP o en un solo PDF?
2. ¿Quién firma cada documento: gerente, presidente, Mayra, contadora?
3. ¿Qué socios/accionistas van en el Acta y qué resoluciones son habituales?
4. ¿El `.p12` se sube al CRM? ¿Quién puede descargarlo?
5. ¿El bot debe preguntar "¿ya es cliente?" y pedir RUC, o mantenemos el flujo ligero de prospecto?
6. ¿La API oficial de WhatsApp la gestiona el desarrollador/padre o Mayra?
7. ¿Se cargan los teléfonos desde el Excel `CLIENTES OFICINA NUEVO.xlsx`? ¿Está actualizado?
8. ¿Las asistentes pueden generar los PDFs de Supercias o solo Mayra?

---

## 6. Conclusión

La reunión no agregó un módulo nuevo enorme: **cerró el alcance de Supercias a 3 documentos** y agregó **3 ajustes concretos** (SAS en el bot, envío del tarifario de firmas, y carga de datos operativos). Lo que sí es grande es **Supercias bien hecho**: plan de cuentas, notas dinámicas, acta con socios y PDFs por cliente.

El sistema ya tiene la base operativa (clientes, Bóveda, tareas, cartera, notificaciones, bot). El trabajo pendiente está concentrado en:

1. **Supercias** (lo más grande).
2. **Bot** (texto y enrutamiento de SAS; decisión del flujo de identificación).
3. **Firmas** (envío por WhatsApp y archivo `.p12`).
4. **Datos operativos** (teléfonos, perfiles, firmas).

Si se ordena así, en pocos días se puede dejar cerrado lo rápido (bot + firmas + notificaciones) y dedicar el bloque fuerte a Supercias con un piloto real.
