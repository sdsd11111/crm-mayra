# Preguntas para Mayra — Automatización de Supercias y pendientes de la 5ta reunión

**Fecha:** 9 de diciembre de 2026  
**Objetivo:** dejar listo qué preguntarle a Mayra sobre la automatización de Supercias y revisar si falta algún cambio de la 5ta conversación.

---

## 1. Lo que ya quedó automatizado en Supercias

- Se elige primero el **cliente** (buscando por nombre o RUC) y luego la **empresa/RUC**.
- Se autocompletan los datos de la compañía.
- **Informe de Gerente** con el modelo que envió Mayra.
- **Notas a los Estados Financieros** conectadas al **Plan de Cuentas**:
  - 157 filas en total.
  - 108 cuentas de movimiento seleccionables.
  - Se elige cuenta, detalle, valor y nota explicativa.
- **Acta de Asamblea** con la plantilla que envió Mayra (disolución/liquidación), con:
  - Datos de la compañía.
  - Socios, presidente y secretario.
  - Orden del día, detalle y resoluciones editables.
  - Fecha de corte, hora de inicio y hora de cierre.
- Vista previa del PDF en vivo mientras se edita.
- Descarga de los **3 PDFs por separado**.
- Botón **“Guardar en Bóveda”**:
  - Guarda los 3 PDFs en la Bóveda Digital del cliente/empresa.
  - Categoría **Supercias**.
  - Título con el año fiscal y la fecha de generación.
  - Fecha de creación = fecha en que se generó.
- El **Objeto social** y los datos de la compañía se guardan después de generar/guardar y se autocompletan la próxima vez.
- **Facturación Electrónica** aparece como servicio fijo de **$1** para todos los clientes, con botón **+1** para asistentes y Mayra.

---

## 2. Lo que recomiendo preguntarle a Mayra

### 2.1 Sección “Datos de Supercias” en la ficha de la empresa

**Propuesta:** agregar en la ficha de cada empresa una sección llamada **“Datos de Supercias”** con:

- Objeto social.
- Fecha de constitución.
- Número de expediente.
- Ciudad de constitución.
- Dirección de la oficina (para el Acta).
- Ciudad de la asamblea (para el Acta).
- Provincia.
- Presidente de la asamblea.
- Secretario(a).
- Socios/accionistas y porcentaje.

Así el equipo lo llena **una vez por empresa** y luego el Informe y el Acta se autocompletan solos.

**Preguntas:**

1. ¿Está de acuerdo con que estos datos se guarden **por empresa/RUC** y no en las notas del cliente dueño?
2. ¿Quién debe poder editar esta sección?
   - Solo Mayra.
   - Mayra y las asistentes.
   - Todos los que editan clientes.
3. ¿El objeto social es obligatorio para generar el Informe?
   - Sí, no dejar generar sin él.
   - No, si está vacío simplemente no se imprime esa frase.
4. ¿El objeto social cambia de un año a otro?
   - Normalmente no; se reutiliza el último.
   - Sí, cada año debe revisarse.
5. ¿Tiene un archivo o documento con los objetos sociales, direcciones y socios de las empresas?
   - Sí, lo comparte para cargarlo/importarlo.
   - No, se llenará empresa por empresa.
6. Si un cliente tiene varias empresas, ¿quiere copiar los datos de una a otra?
   - No, cada una es distinta.
   - Sí, agregar un botón “copiar datos de otra empresa”.

### 2.2 Acta de Asamblea

Ya se dejó **solo la plantilla que Mayra envió** (disolución/liquidación). Falta confirmar:

1. ¿Todas las actas son de **disolución/liquidación**?
2. ¿O algunas son de **aprobación anual de estados financieros**?
   - Si hay de las dos, habría que agregar un selector de tipo de acta.
3. ¿Los socios, presidente y secretario son siempre los mismos por empresa?
4. ¿La dirección de la asamblea es siempre la misma oficina?
5. ¿La fecha de corte del balance final se define manualmente en cada caso?
6. ¿Quiere que el acta del año anterior se cargue como base para el año siguiente?

### 2.3 Descarga y Bóveda

1. ¿Está bien que los 3 PDFs se guarden en la Bóveda con la etiqueta **Supercias**, el año fiscal y la fecha de generación?
2. ¿También quiere que se envíen automáticamente al cliente por WhatsApp o correo, o solo guardarlos?
3. ¿Quiere que el sistema cree una tarea o checklist anual de Supercias por empresa?

### 2.4 Informe de Gerente

1. Confirmar que el **Capital social** y **Bancos/Caja** van solo en las **Notas**, no en el Informe.
   - Si los quiere también en el Informe, se agrega una frase, pero ya no sería idéntico al modelo original.
2. ¿El número de expediente y la fecha de constitución los tiene en algún archivo?

### 2.5 Documentos y datos

1. ¿El **TXT** de estados financieros se sigue generando con el programa externo?  
   (Quedó fuera de esta entrega; se puede cotizar aparte).
2. ¿El campo **IVA** que venía mezclado del Excel ya está limpio en la ficha, o hay que revisar cliente por cliente?

---

## 3. Lo que Mayra y el equipo deben hacer (operativo)

- Cargar los **números de celular** de los clientes.
- Actualizar **perfiles, usuarios, contraseñas y teléfonos** de las asistentes.
- Subir las **firmas .p12** y su fecha de expiración.
- Instalar la **app/PWA en el celular de Mayra** para las alertas.
- Definir el canal de WhatsApp:
  - API oficial, o
  - chip/celular dedicado de oficina.
- Revisar los datos migrados del Excel (especialmente IVA).

---

## 4. Revisión final de la 5ta conversación

### ✅ Ya implementado en el sistema

| Tema | Estado |
|---|---|
| Supercias: elegir cliente primero | ✅ |
| Informe de Gerente con el modelo | ✅ |
| Notas dinámicas con Plan de Cuentas | ✅ |
| Acta con socios, orden del día y resoluciones | ✅ (plantilla enviada) |
| Descargar los 3 PDFs por separado | ✅ |
| Guardar los 3 PDFs en la Bóveda | ✅ (con fecha y etiqueta Supercias) |
| Objeto social autocompletado por empresa | ✅ (se guarda al generar) |
| Bot: quitar “Regularización tributaria” | ✅ |
| Bot: agregar “Creación o liquidación de SAS” | ✅ |
| SAS directo a Mayra | ✅ |
| Bot: preguntar “¿ya es cliente o primera vez?” | ✅ |
| Bot: vincular número con RUC/nombre + PIN | ✅ |
| Firma: enviar tarifario por WhatsApp | ✅ |
| Firma: subir .p12 y fecha de expiración | ✅ |
| Alertas de firmas por caducar | ✅ |
| Notificaciones del chat que se está viendo | ✅ corregido |
| Facturación Electrónica $1 con +1 | ✅ |
| Tareas automáticas y aviso a las 8:00 | ✅ (ya existía) |
| Estado de cuenta por WhatsApp/correo | ✅ (ya existía) |
| Bóveda, claves y documentos | ✅ (ya existía) |

### ⏳ Pendiente de decisión o de datos

| Tema | Qué falta |
|---|---|
| Sección “Datos de Supercias” en la ficha | Confirmar con Mayra |
| Tipo de Acta | Confirmar si todas son disolución o también hay aprobación anual |
| Objeto social obligatorio | Confirmar |
| Quién edita los datos de Supercias | Confirmar |
| Archivo con objetos sociales/direcciones/socios | Pedirlo a Mayra |
| Enviar los PDFs al cliente | Confirmar si es automático o manual |
| WhatsApp oficial vs chip | Decisión de Mayra/desarrollador |
| Perfiles, teléfonos y firmas | Carga operativa del equipo |
| PWA en el celular de Mayra | Instalación operativa |
| Campo IVA del Excel | Revisar datos migrados |

### 🔮 Futuro / fuera de alcance inmediato

- Generación del **TXT** de estados financieros (programa externo; cotizar aparte).
- **Checklist/estado** de Supercias por compañía (PENDIENTE, PRESENTADO, OBSERVADO).
- **Tarea anual** automática de Supercias.
- **Importador masivo** de teléfonos.
- Envío automático de los 3 PDFs al cliente.
- ~~Limpieza del bot legado (`WhatsAppBotEngine`), que no es el de producción.~~ **Hecho:** se eliminaron `WhatsAppBotEngine.ts`, `DeepSeekAiService.ts` (solo lo usaba ese motor) y el script `test_bot_service_routing.ts` (probaba el motor viejo con expectativas desactualizadas). Producción ya usaba `BotOrchestrator`.

---

## 5. Guion corto para hablar con Mayra

> “Mayra, la parte de Supercias ya quedó funcionando: eliges el cliente, se autocompletan los datos, seleccionas las cuentas del Plan de Cuentas, ves el PDF en vivo y puedes descargar o guardar los 3 archivos en la Bóveda del cliente.”
>
> “Para que no tengas que escribir el Objeto social cada vez, quiero agregar en la ficha de cada empresa una sección ‘Datos de Supercias’ con el objeto social, fecha de constitución, expediente, dirección, socios, presidente y secretario. Lo llenas una vez y después se autocompleta solo.”
>
> “Necesito confirmar contigo cuatro cosas:
> 1. ¿Está bien que esos datos se guarden por empresa/RUC?
> 2. ¿Quién los puede editar: solo tú o también las asistentes?
> 3. ¿El Acta que me enviaste es la única que usas, o también hay actas de aprobación anual?
> 4. ¿Tienes un archivo con los objetos sociales y socios de las empresas para cargarlos de una vez?”
>
> “Con eso termino la automatización de Supercias y te dejo todo listo para que solo revises y descargues.”
