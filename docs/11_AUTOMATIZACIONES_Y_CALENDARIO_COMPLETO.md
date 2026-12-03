# 11. Catálogo Completo de Automatizaciones, Calendario Anual y Cambios Implementados — CRM Mayra Castillo

Este documento resume **todas las automatizaciones activas del CRM**, cuándo se ejecuta cada una durante el año (enero a diciembre), qué servicios de Mayra cubre (tanto de calendario fijo como a demanda por WhatsApp/voz), y la explicación técnica detallada de todos los cambios realizados en el código.

---

## 1. Tabla Maestra de Automatizaciones de Calendario (22 Obligaciones)

El motor diario (`SriTaskCronService.generateDailySriTasks`) se ejecuta automáticamente **todos los días a las 08:00 AM (hora de Ecuador, `America/Guayaquil`)** desde `BillingCron.init()`.

Para cada empresa/RUC activo (`regimen !== 'INACTIVO_CERRADO'`), evalúa `getObligationsForMonth(taxpayer, year, month)` en `backend/src/utils/sriUtils.ts`. Si la fecha legal cae **HOY**, crea la tarea en el CRM, la asigna en round-robin a las asistentes activas, crea la tarea de supervisión para Mayra y envía el resumen matutino por WhatsApp.

> **Regla del 9no dígito del RUC (Art. 116 Código Tributario):**
> `1→10`, `2→12`, `3→14`, `4→16`, `5→18`, `6→20`, `7→22`, `8→24`, `9→26`, `0→28`.
> Si la fecha cae en **sábado o domingo**, `adjustToNextBusinessDay()` la traslada automáticamente al **lunes**.

| # | Código interno | Servicio / Obligación | Frecuencia | Mes(es) | Día exacto | Condición que lo activa en la ficha del cliente (`Taxpayer`) | Categoría Bóveda (`DocCategory`) |
|---|---|---|---|---|---|---|---|
| 1 | `DEV_IVA_MENSUAL` | Devolución de IVA 3ra Edad / Discapacidad | Mensual | Ene–Dic | **Día 5** (o lunes) | `regimen = DEVOLUCION_IVA_3RA_EDAD` | `DECLARACION_IVA` |
| 2 | `IESS_MENSUAL` | Planillas y Aportes IESS | Mensual | Ene–Dic | **Día 15** (o lunes) | `checkIess = true` o `checkSalar = true` o servicio `IESS`/`PLANILLA`/`SALAR` | `PLANILLA_IESS_SUT` |
| 3 | `IVA_MENSUAL` | Declaración IVA Mensual (F104) | Mensual | Ene–Dic | **10–28** (9no dígito) | `regimen = MENSUAL` o `COMPANIA_SUPERCIAS` o `checkIva = true` (salvo `ivaDetalle` semestral/no aplica) | `DECLARACION_IVA` |
| 4 | `RETENCIONES_MENSUAL` | Retenciones en la Fuente (F103) | Mensual | Ene–Dic | **10–28** (9no dígito) | `COMPANIA_SUPERCIAS` / `checkSupercias` o detalle/servicio `RETENCION` / `AGENTE DE RET` | `DECLARACION_IVA` |
| 5 | `ATS_MENSUAL` | Anexo Transaccional Simplificado (ATS Mensual) | Mensual | Ene–Dic | **10–28** (9no dígito) | `checkAnexo = true` (o servicio `ATS`), excepto si es `SEMESTRAL` sin `anexoDetalle = MENSUAL` | `ANEXO_ATS` |
| 6 | `ICE_MENSUAL` | Declaración de ICE Mensual | Mensual | Ene–Dic | **10–28** (9no dígito) | `checkIce = true` o servicio `ICE` | `DECLARACION_ICE` |
| 7 | `IVA_SEMESTRAL` | Declaración IVA Semestral (F104) | Semestral | **Ene y Jul** | **10–28** (9no dígito) | `regimen = SEMESTRAL` o `ivaDetalle` contiene `SEMESTRAL` | `DECLARACION_IVA` |
| 8 | `ATS_SEMESTRAL` | Anexo Transaccional Semestral (ATS) | Semestral | **Ene y Jul** | **10–28** (9no dígito) | `checkAnexo = true` en `regimen = SEMESTRAL` (o `anexoDetalle` con `SEMESTRAL`) | `ANEXO_ATS` |
| 9 | `ANEXO_RDEP` | Anexo RDEP (Relación de Dependencia) | Anual | **Enero** | **10–28** (9no dígito; o día 20 si no hay RUC) | Empleadores (`checkIess` / `checkSalar` / `checkSut` o servicio `RDEP`/`IESS`/`SUT`) | `ANEXO_ATS` |
| 10 | `ANEXO_GASTOS_PERSONALES` | Anexo de Gastos Personales (AGP) | Anual | **Febrero** | **10–28** (9no dígito) | Persona natural con `GASTOS PERSONALES` en detalle/servicio, o `ANUAL` + `checkAnexo` | `ANEXO_ATS` |
| 11 | `RENTA_PN` | Impuesto a la Renta Personas Naturales | Anual | **Marzo** | **10–28** (9no dígito) | Persona natural (`ANUAL` o `checkDecla` o servicio `RENTA`), excluyendo RIMPE Popular/Emprendedor | `DECLARACION_RENTA` |
| 12 | `DECIMO_CUARTO` | Décimo Cuarto Sueldo (SUT) | Anual | **Ago** *(Sierra/Loja)* o **Mar** *(Costa)* | **10 de Agosto** / **10 de Marzo** | Empleadores (`checkIess` / `checkSalar` / `checkSut`); usa Agosto por defecto y Marzo si `sutDetalle` incluye `COSTA` | `PLANILLA_IESS_SUT` |
| 13 | `UTILIDADES_SUT` | Liquidación y Formulario de Utilidades (SUT) | Anual | **Abril** | **10 de Abril** (pago legal hasta 15 abr) | Empleadores (`checkIess` / `checkSalar` / `checkSut` o servicio `UTILIDAD`) | `PLANILLA_IESS_SUT` |
| 14 | `RENTA_SOCIEDADES` | Impuesto a la Renta Sociedades (F101) / RIMPE Emprendedor | Anual | **Abril** | **10–28** (9no dígito) | `COMPANIA_SUPERCIAS` / `checkSupercias` o detalle/servicio `RIMPE EMPRENDEDOR` | `DECLARACION_RENTA` |
| 15 | `SUPERCIAS_ANUAL` | Estados Financieros, Acta, Informe Gerente y Notas Supercias | Anual | **Abril** | **20 de Abril** (límite legal 30 abr) | `COMPANIA_SUPERCIAS` o `checkSupercias = true` | `SUPERCIAS_ESTADOS` |
| 16 | `RENTA_RIMPE_POPULAR` | Impuesto a la Renta RIMPE Negocio Popular | Anual | **Mayo** | **10–28** (9no dígito) | Persona natural con `NEGOCIO POPULAR` o `RIMPE POPULAR` en detalle/servicio | `DECLARACION_RENTA` |
| 17 | `ANEXOS_SOCIETARIOS_MAYO` | Anexo Partícipes / REBEFICS y Dividendos (ADI) | Anual | **Mayo** | **10–28** (9no dígito; o día 20) | `COMPANIA_SUPERCIAS` / `checkSupercias` o detalle `REBEFICS`/`PARTICIPES`/`DIVIDENDOS`/`ADI` | `ANEXO_ATS` |
| 18 | `ANEXO_PATRIMONIAL` | Declaración Patrimonial Anual | Anual | **Mayo** | **10–28** (9no dígito; o día 20) | Detalle/servicio con `PATRIMONIAL` | `ANEXO_ATS` |
| 19 | `PATENTE_MUNICIPAL` | Patente Municipal Anual | Anual | **Mayo** | **15 de Mayo** | `checkPatente = true` o servicio `PATENTE` | `OTRO_DOCUMENTO` |
| 20 | `PROYECCION_RENTA_S1` | Proyección Impuesto a la Renta (Semestre I) | Semestral | **Mayo** | **15 de Mayo** | `checkDecla = true`, `ANUAL`, `COMPANIA_SUPERCIAS` o servicio `PROYECCION`/`RENTA` | `PROYECCION_RENTA` |
| 21 | `PROYECCION_RENTA_S2` | Proyección Impuesto a la Renta (Semestre II) | Semestral | **Octubre** | **15 de Octubre** | `checkDecla = true`, `ANUAL`, `COMPANIA_SUPERCIAS` o servicio `PROYECCION`/`RENTA` | `PROYECCION_RENTA` |
| 22 | `DECIMO_TERCERO` | Décimo Tercer Sueldo y Cierre Anual (SUT) | Anual | **Diciembre** | **15 de Diciembre** (pago legal hasta 24 dic) | Empleadores (`checkIess` / `checkSalar` / `checkSut` o servicio `DECIMO TERCERO`) | `PLANILLA_IESS_SUT` |

---

## 2. Automatizaciones de WhatsApp, Cobranza, Firmas y Bot (`BillingCron` + `OutboundQueueService`)

Configuradas en `backend/src/services/BillingCron.ts` y despachadas por la cola anti-baneo persistente `OutboundQueueService` (lunes a sábado, 08:30 a 19:00 Ecuador, pausas aleatorias de 25–55 segundos entre mensajes):

| Job | Cuándo corre | Qué hace automáticamente |
|---|---|---|
| **Tareas del Calendario Completo** | Diario **08:00 AM** | Ejecuta `SriTaskCronService.generateDailySriTasks()`, crea tareas del día, tarea de supervisión para Mayra y manda resumen matutino por WhatsApp a Mayra y asistentes. |
| **Alertas de Firma Electrónica (.p12)** | Diario **08:00 AM** | Busca contribuyentes cuya `firmaExpira` está dentro de los próximos **30 días**, abre sesión `FIRMA_STEPS` en `BotSession` y encola el mensaje preventivo con oferta de renovación. |
| **Cobranza Mensual de Cartera** | Días **1 al 5** de cada mes, **09:00 AM** | Calcula el saldo real (`calculateClientBalance`) de cada `ClientOwner`. Si debe > `$0`, genera su PDF de Estado de Cuenta consolidado, lo sube a BunnyCDN y lo encola por WhatsApp (o lo envía por email si su teléfono aún es `PENDING_`). |
| **Recordatorios de Promesas de Pago** | Diario **09:00 AM** | Revisa `PaymentPromise` con `status = PENDIENTE` y `promisedDate <= mañana`; encola recordatorio por WhatsApp y marca como `VENCIDA` si ya pasó la fecha. |
| **Cargos Recurrentes Manuales** | Diario **09:05 AM** | Revisa `LedgerEntry` (`CARGO_MANUAL`) con `recurringFreq` y `nextChargeDate <= hoy`, crea una `Task` recordatoria para Mayra y avanza `nextChargeDate` al siguiente período (`MENSUAL`, `SEMESTRAL`, `ANUAL`). |
| **Proyecciones de Renta al Cliente** | **15 de Mayo** y **15 de Octubre**, **09:10 AM** | Ejecuta `BillingCron.executeRentaProjectionsCampaign('I' | 'II')` y encola por WhatsApp (o email si `PENDING_`) el recordatorio preventivo para que el cliente reúna sus facturas. |
| **Auto-reactivación del Bot** | Cada **15 minutos** | Reactiva `botPaused = false` en `ChatTicket` que lleven más de 60 minutos sin actividad humana. |

---

## 3. Cobertura Total de Servicios de Mayra (Calendario vs. A Demanda)

Con lo anterior + el Bot Omnicanal, quedan cubiertos **todos los servicios que ofrece el Estudio Contable Mayra Castillo**:

1. **Servicios con fecha fija (automatizados arriba):**
   - Declaraciones SRI: IVA mensual/semestral, Retenciones F103, ICE, Impuesto a la Renta (PN, Sociedades, RIMPE Emprendedor, RIMPE Negocio Popular).
   - Anexos SRI: ATS mensual/semestral, RDEP, Gastos Personales, Partícipes/REBEFICS, Dividendos ADI, Patrimonial.
   - Proyecciones semestrales de Impuesto a la Renta (Mayo y Octubre).
   - Devolución de IVA 3ra Edad y Discapacidad (solicitud mensual día 5 + cálculo de comisión % en `DevIvaRecord`).
   - Supercias anual (Estados Financieros + paquete PDF Acta/Gerente/Notas en `/supercias`).
   - Laboral IESS y SUT: planillas mensuales día 15, Utilidades (abril), Décimo Cuarto (marzo/agosto) y Décimo Tercero (diciembre).
   - Municipal: Patentes anuales (mayo).
   - Renovación preventiva de Firmas Electrónicas `.p12` (30 días antes) y Cobranza mensual (días 1–5).

2. **Servicios a demanda / eventuales (automatizados vía Bot de WhatsApp, Voz de Mayra y Bóveda Digital):**
   - **Facturación electrónica diaria y Guías de remisión:** el bot pide los datos y transfiere a `OPERATIVA_CHICAS` con alerta push y WhatsApp.
   - **Emisión nueva de Firma Electrónica (.p12):** flujo guiado por el bot con tarifario oficial (1 mes `$15`, 1 año `$21`, 2 años `$32`, 3 años `$47`, 4 años `$67`), captura de requisitos y creación de tarea para Mayra.
   - **Autoservicio de Bóveda Digital:** entrega inmediata de PDFs reales por WhatsApp (declaraciones, RUC, nombramientos, escrituras, planillas, certificados) tras validación de identidad/PIN cuando aplica.
   - **Trámites eventuales IESS/SUT/Supercias/SRI:** actas de finiquito, avisos de entrada/salida IESS, certificados de no afiliación, creación de usuarios, levantamiento de clausuras, impugnaciones, liquidación/disolución de compañías SAS inactivas y asesoría gerencial (`GERENCIAL_MAYRA` o tareas creadas por nota de voz en `MayraVoiceTaskService`).

---

## 4. Qué se hizo exactamente en esta última actualización (Explicación técnica completa)

### Archivo 1: `backend/src/utils/sriUtils.ts`
- Se añadieron `getFixedDayDueDate()`, `parseServicesBreakdown()`, `getObligationsForMonth()` y `AUTOMATED_CALENDAR_CATALOG`.
- **Por qué:** antes el calendario estaba repetido y partido en 3 sitios (`SriTaskCronService`, `routes/clients.ts` y `routes/whatsapp.ts`) y solo entendía `MENSUAL`, `SEMESTRAL` (ene/jul) y `ANUAL` (marzo). Ahora existe **una sola fuente de verdad** pura y reutilizable para los 12 meses.
- **Solución para clientes mixtos:** si un contribuyente tiene IVA `SEMESTRAL` pero `checkAnexo = true` con `anexoDetalle = "MENSUAL"`, `getObligationsForMonth()` genera IVA en enero/julio y ATS todos los meses.
- **Compatibilidad sin romper BD:** lee los campos existentes de `Taxpayer` (`regimen`, `check*`, `*Detalle`, `servicesBreakdown`, `autoBillAmount`), por lo que no exige migraciones destructivas en MySQL remoto al desplegar.

### Archivo 2: `backend/src/services/SriTaskCronService.ts`
- `generateDailySriTasks()` ahora recorre todas las obligaciones devueltas por `getObligationsForMonth(t, year, month)`.
- **Idempotencia por obligación específica:**
  - Verifica si ya existe un `Document` en el mes/año **de la misma `docCategory`** de esa obligación (antes si subían IVA ya no se creaba ATS o IESS).
  - Verifica si ya existe una `Task` con la etiqueta `[OBL:<CODIGO>:<YYYY-MM>]` (y mantiene compatibilidad con tareas legadas de `Declaración SRI` para no duplicar las ya creadas).
- **Protección contra doble cobro:** solo asigna `autoBillAmount` a la obligación principal (`isPrimaryBilling`) o al monto específico de ese servicio en `servicesBreakdown`, y verifica si ya existe otra tarea con `serviceAmount > 0` ese mes para ese contribuyente antes de adjuntar `autoBillAmount`.
- Se agregó `getMonthlyCalendarPreview(year, month)` para consultar qué tareas saldrán en cualquier mes/año.

### Archivo 3: `backend/src/services/bot/outboundQueueService.ts` *(Bug crítico corregido)*
- En `enqueue()` (línea 36) y `enqueueBatch()` (línea 244), los trabajos se estaban creando con `status: 'PENDIENTE'`, mientras que `processNextJob()` y `getQueueStatus()` consultaban `status: 'PENDING'`.
- Al cambiar ambos a `status: 'PENDING'`, la cola saliente vuelve a despachar correctamente cobranzas mensuales, promesas de pago, alertas de firma a 30 días y proyecciones de renta.

### Archivo 4: `backend/src/services/BillingCron.ts` y `backend/src/routes/supercias.ts`
- Se agregó `BillingCron.executeRentaProjectionsCampaign(periodSemester, year)` usando `OutboundQueueService` (cola anti-baneo) y fallback a `EmailService` para clientes con teléfono `PENDING_`.
- Se programaron dos nuevos crons en `BillingCron.init()`: **15 de mayo (`10 9 15 5 *`)** y **15 de octubre (`10 9 15 10 *`)** a las 09:10 AM.
- `POST /api/supercias/send-renta-projections` ahora delega en `BillingCron.executeRentaProjectionsCampaign()` en lugar de enviar en bucle directo sin pausa anti-baneo.

### Archivo 5: `backend/src/routes/tasks.ts`
- **Bug corregido en `POST /api/tasks`:** cuando `assignedToId === 'ALL_ASSISTANTS'`, se usaban `fileUrl`, `fileName` y `fileType` antes de haber sido declarados con `let` (lo que lanzaba `ReferenceError` en runtime). Se movió la subida del archivo adjunto antes de ese bloque.
- **Nuevo endpoint `GET /api/tasks/sri-calendar`:** acepta `?year=YYYY&month=MM` y devuelve `AUTOMATED_CALENDAR_CATALOG` más la vista previa completa de obligaciones programadas para ese mes.

### Archivos 6 y 7: `backend/src/routes/clients.ts` y `backend/src/routes/whatsapp.ts`
- Se actualizaron ambos endpoints de `/tax-alerts` para consumir `getObligationsForMonth()` en lugar de duplicar la lógica de `SEMESTRAL`/`ANUAL` o usar únicamente la tabla estática de 9no dígito.

### Archivo 8: `backend/src/scripts/test_full_calendar_rules.ts`
- Suite de verificación que valida las 22 reglas del calendario a lo largo de los 12 meses (compañía completa con empleador/ICE/patente/Supercias, cliente mixto IVA semestral + ATS mensual + gastos personales + Renta PN + patrimonial, RIMPE negocio popular en mayo, Devolución IVA día 5, semestral estándar).

---

## 5. Cómo verificar o probar manualmente

- **Compilación TypeScript:** `cd backend && npm run build`
- **Prueba de reglas del calendario:** `cd backend && npx tsx src/scripts/test_full_calendar_rules.ts`
- **Vista previa de un mes (ej. diciembre 2026) por API:** `GET /api/tasks/sri-calendar?year=2026&month=12` (con token JWT)
- **Ejecución simulada para una fecha específica:** `POST /api/tasks/generate-sri` con body `{ "date": "2026-12-15T13:00:00Z" }` (como `ADMIN_MAYRA`).

---

## 6. Actualización: cajas de servicio y ciclo de cobro conectado (Fase 1–4)

Esta sección documenta la implementación posterior al catálogo de 22 obligaciones.

### 6.1 Cajas nuevas en la ficha del cliente

Se agregaron columnas **solo aditivas** a `Taxpayer` (ninguna borra datos):

| Campo | Tipo | Uso |
|---|---|---|
| `checkRetenciones` + `retencionesDetalle` | Booleano + texto | Retenciones F103 |
| `checkGastosPersonales` + `gastosPersonalesDetalle` | Booleano + texto | Anexo de Gastos Personales (febrero) |
| `checkAnexoSocietario` + `anexosSocietariosDetalle` | Booleano + texto | REBEFICS / Partícipes / Dividendos ADI (mayo) |
| `checkPatrimonial` + `patrimonialDetalle` | Booleano + texto | Declaración Patrimonial (mayo) |
| `tipoRenta` | Texto | PERSONA_NATURAL / SOCIEDAD / RIMPE_EMPRENDEDOR / RIMPE_POPULAR |
| `anexoFrecuencia` | Texto | MENSUAL / SEMESTRAL / NO_APLICA |
| `region` | Texto | SIERRA / COSTA (décimo cuarto) |
| `servicePrices` | JSON (texto) | Monto por obligación, ej. `{"IVA_MENSUAL":5,"IESS_MENSUAL":10}` |

El detalle de cada caja acepta **texto o número libre** (clave, nota, año, "SI", etc.). El sistema no lo interpreta para disparar obligaciones: para eso están las casillas y los selectores.

### 6.2 Dónde se llena

- Ficha del cliente → pestaña de la empresa/RUC → sección **Obligaciones**.
- Cada fila: casilla + etiqueta + caja de texto libre.
- Bloque superior: Tipo de Renta, Frecuencia ATS y Región.
- Bloque **Monto por obligación**: 22 precios; si se llena, ese es el monto exacto que se cobra.

### 6.3 Flujo conectado

1. Se crea/edita el cliente con sus casillas y montos.
2. `getObligationsForMonth()` lee las casillas (no adivina por texto) y el cron diario 08:00 crea la tarea con `serviceAmount`.
3. La asistente sube el archivo con `taskId` + `completeTask=true`.
4. `ServiceBillingService.chargeCompletedTask()` marca la tarea y crea **un solo** cargo en cartera.
5. El saldo se refleja en la cuenta corriente del cliente.

### 6.4 Garantías implementadas

- **Idempotencia**: clave `SVC-<taxpayerId>-<OBLIGACION>-<YYYY-MM>`; también reconoce el formato legado `TASK-<id>`.
- **Sin montos inventados**: si la caja está vacía, la tarea no cobra.
- **Sin sobrescritura**: la migración de completado solo llena campos vacíos.
- **Cobro único**: tanto "marcar tarea" como "subir documento" usan la misma función.

### 6.5 Verificación

```bash
cd backend
npm run build
npx tsx src/scripts/phase0_audit.ts              # auditoría + respaldo JSON
npx tsx src/scripts/phase2_fill_boxes.ts         # simulación de completado
npx tsx src/scripts/phase1_verify_boxes.ts       # 27 comprobaciones de cajas
npx tsx src/scripts/phase3_verify_billing.ts     # 11 comprobaciones de cobro
npx tsx src/scripts/phase6_reconcile_month.ts 2026 12
npx tsx src/scripts/test_full_calendar_rules.ts  # 22/22 reglas
```

Resultados obtenidos: Fase 1 = 27/27, Fase 3/4 = 11/11, calendario = 22/22, árbitro = 5/5.

### 6.6 Pendientes conocidos

- **Cartera histórica**: la migra Mayra con su propio criterio (no se tocó).
- **1 cliente del Excel sin coincidencia en la base**: `1708860513001 — Oswaldo Kenton Hurtado Mendez`.
- **Teléfonos**: los 181 clientes siguen con `PENDING_<RUC>`; sin teléfono real no salen avisos por WhatsApp (sí por correo si tienen email).
- **Cajas activadas desde el Excel**: IESS 47, SUT 7, SALAR 7 (51 clientes) donde la columna traía clave/monto/nota. ICE y Patente quedan manuales porque la columna ICE contiene honorarios y la hoja PATENTES solo tiene 2 nombres.
- **Cobro**: ya no se genera al guardar la ficha; solo al completar la tarea o subir el documento (evita doble cobro).
- **Monto**: se configura en «Monto por obligación» dentro de la ficha; sin monto, la tarea se crea pero no cobra.
