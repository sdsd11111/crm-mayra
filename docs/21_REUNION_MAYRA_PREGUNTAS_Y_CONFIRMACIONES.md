# Reunión con Mayra — preguntas, confirmaciones y pedidos

**Objetivo:** validar con Mayra las reglas del negocio, cerrar el alcance de lo que falta y pedirle los insumos necesarios para implementar. **No es una demo técnica**: es una reunión de decisiones.

**Duración sugerida:** 60–90 minutos.

---

## 0. Datos reales que ya tenemos

| Dato | Valor |
|---|---:|
| Contribuyentes activos | 180 |
| Clientes marcados con Supercias | 31 |
| Compañías reales (`COMPANIA_SUPERCIAS`) | 26 |
| Personas marcadas con Supercias (revisar) | 5 |
| Documentos de Supercias en la Bóveda | 0 |
| Documentos totales en la Bóveda | 2 |
| Tareas reales de Supercias | 0 |
| Clientes con precio de servicio configurado | 1 |
| Mensajes de WhatsApp en la base | 8 |
| Tickets de WhatsApp | 10 |
| Mensajes fallidos de cobranza | 2 |

Estos datos sirven para mostrarle a Mayra que el sistema está armado, pero **falta cargar información y tomar decisiones**.

---

## 1. Agenda propuesta

| # | Tema | Tiempo |
|---|---|---|
| 1 | Apertura y objetivo | 5 min |
| 2 | Bot de WhatsApp | 15 min |
| 3 | CRM y asistentes | 15 min |
| 4 | Supercias y plantillas | 20 min |
| 5 | Automatizaciones y calendario | 15 min |
| 6 | Datos, prioridades y arranque | 10 min |
| 7 | Cierre y compromisos | 5 min |

---

## 2. Bloque Bot de WhatsApp

### 2.1 Confirmar que esto es lo que quiere

- [ ] El bot atiende 24/7 y saluda.
- [ ] Reconoce clientes registrados y prospectos.
- [ ] Deriva facturación, planillas y trámites a las asistentes.
- [ ] Deriva asesorías, cotizaciones, reclamos y devolución de IVA a Mayra.
- [ ] Entrega documentos reales de la Bóveda (PDF).
- [ ] Entrega claves del SRI/IESS/SUT/firma **solo con PIN**.
- [ ] Registra promesas de pago.
- [ ] Guía la firma electrónica.
- [ ] Avisa a Mayra si un cliente VIP escribe fuera de horario.
- [ ] Se pausa cuando una persona responde.

### 2.2 Preguntas

1. ¿El bot debe responder **solo información general** o también tomar pedidos?
2. ¿Qué mensajes deben ir a **Operativa** y cuáles a **Mayra**?
3. ¿Qué clientes son **VIP**?
4. ¿Qué pasa si un cliente pide claves y no tiene PIN?
5. ¿Se puede entregar el **RUC** sin PIN? ¿Y las declaraciones?
6. ¿Qué documentos se pueden enviar sin PIN y cuáles con PIN?
7. ¿El bot debe enviar el **estado de cuenta** o solo decir el saldo?
8. ¿Qué hacer si un cliente pide una **factura**?
9. ¿Qué hacer si un cliente pide una **devolución de IVA**?
10. ¿Qué hacer si un cliente pide **firma electrónica**?
11. ¿Qué hacer si un cliente pide **asesoría** o **cotización**?
12. ¿Qué hacer si un cliente **insulta o reclama**?
13. ¿Qué hacer si un cliente **olvidó su PIN**?
14. ¿Qué hacer si un cliente escribe **fuera de horario**?
15. ¿Qué hacer si un cliente envía **audio, foto o documento**?

### 2.3 Pedirle a Mayra

- [ ] Números de WhatsApp de Mayra y de las asistentes.
- [ ] Lista de clientes VIP.
- [ ] Lista de precios de firmas electrónicas.
- [ ] Confirmar que la instancia de WhatsApp esté conectada.
- [ ] Ejemplos de conversaciones que quiere que el bot resuelva.
- [ ] Confirmar si quiere que el bot envíe **audios** o solo texto.

### 2.4 Pendiente técnico

- [ ] Corregir los **2 mensajes fallidos de cobranza** (`Error en Evolution API Media`).
- [ ] Confirmar si el número `0967491847` es de prueba o real.
- [ ] Confirmar que Mayra y las asistentes tengan teléfono registrado para los avisos.

---

## 2.5 Identificación de clientes y vinculación del número

**Por qué es importante:** la primera pregunta del bot debe ser:

> “¿Ya es cliente del estudio o es su primera vez con nosotros?”

Eso define si se crea un **prospecto** o si se busca al cliente por **RUC/cédula** para vincular su número.

### Situación actual

- El bot puede buscar por RUC, cédula, nombre o razón social.
- Para vincular un número nuevo a una ficha existente, **hoy pide el PIN existente**.
- **No genera un PIN nuevo** ni vincula solo con el RUC.

### Decisión que debe tomar Mayra

1. ¿Los números de WhatsApp se agregan **manualmente** en el CRM?
2. ¿O el bot puede **vincular automáticamente** un número nuevo a un RUC existente?
3. Si el bot vincula, ¿qué verificación exige?
   - Nombre completo del titular.
   - Correo registrado.
   - Código enviado al teléfono anterior.
   - Aprobación de Mayra.
4. ¿Quién genera el **PIN**?
   - El bot automáticamente.
   - Mayra.
5. ¿El PIN se muestra al cliente por WhatsApp o solo se guarda en el CRM?
6. ¿Qué pasa si el RUC no coincide o el cliente no tiene PIN?
7. ¿Se registra el número anterior y el nuevo en la ficha?

### Flujo propuesto (a validar)

1. El bot pregunta: “¿Ya es cliente o es su primera vez?”
2. Si es **primera vez**:
   - Pide nombre, negocio y motivo.
   - Guarda el prospecto.
   - Deriva a Mayra.
3. Si es **cliente**:
   - Pide RUC/cédula.
   - Busca la ficha.
   - Muestra nombre/empresa enmascarado para confirmar.
   - Verifica identidad con un segundo dato (nombre completo, correo o código).
   - Vincula el número a la ficha.
   - Genera un PIN si no tiene o tiene `0000`.
   - Guarda el PIN y lo muestra/confirma.
4. Si no coincide o no se puede verificar:
   - Deriva a Mayra.

### Seguridad

**No se debe vincular solo con el RUC.** Cualquiera que conozca un RUC podría tomar la ficha y pedir claves. Hace falta un segundo factor o la aprobación de Mayra.

### Lo que hay que implementar si se aprueba

- Nuevo flujo/tool para vincular por RUC y generar PIN.
- Verificación por nombre/correo/código.
- Registro del vínculo en el CRM.
- Aviso a Mayra del nuevo número vinculado.
- Pruebas de seguridad para evitar suplantación.

---

## 3. Bloque CRM y asistentes

### 3.1 Confirmar que esto es lo que quiere

- [ ] Las asistentes ven **todas las tareas operativas**, no solo las suyas.
- [ ] Las asistentes pueden **completar tareas de otras asistentes**.
- [ ] Las asistentes pueden **subir documentos** a tareas de otras asistentes.
- [ ] Las asistentes **no ven montos, cartera ni claves**.
- [ ] Las asistentes **sí ven el PIN**.
- [ ] El botón **+1** registra el servicio y **carga el valor a la cartera**.
- [ ] El buscador funciona por nombre, apellido, RUC y teléfono, sin importar el orden.
- [ ] Mayra puede cambiar **usuario y contraseña** de las asistentes.

### 3.2 Preguntas

1. ¿Quiénes usan el sistema? (Mayra, asistentes, esposo/cobrador, otros)
2. ¿Qué rol tiene cada uno?
3. ¿Las asistentes pueden **reasignar** tareas entre ellas?
4. ¿Quién puede **eliminar** tareas/clientes?
5. ¿Quién pone los **precios** de los servicios?
6. ¿Cómo se dividen las tareas hoy? (round-robin, manual, por cliente)
7. ¿Qué pasa si una asistente se enferma o no está?
8. ¿Quién revisa que las tareas se completen?
9. ¿Quién maneja la **cartera** y los abonos?
10. ¿Quién maneja la **devolución de IVA**?
11. ¿Quién maneja las **firmas electrónicas**?
12. ¿Qué documentos deben estar en la Bóveda de cada cliente?
13. ¿Qué documentos se pueden enviar por WhatsApp y cuáles no?
14. ¿Qué pasa cuando un cliente pide un documento que no está?
15. ¿Quién actualiza los teléfonos de los clientes?

### 3.3 Pedirle a Mayra

- [ ] Lista de usuarios y roles.
- [ ] Lista de servicios y precios por cliente.
- [ ] Teléfonos reales de los clientes (hoy muchos están `PENDING_<RUC>`).
- [ ] Documentos base para la Bóveda: RUC, nombramientos, escrituras, declaraciones, balances.
- [ ] Confirmar quién carga los documentos.
- [ ] Confirmar quién revisa la cartera.

---

## 4. Bloque Supercias y plantillas

### 4.1 Lo que Mayra explicó en las conversaciones

En `docs/Conversacion 3.txt` y `docs/Conversacion 5 reunion 3.txt`:

- El **TXT** de los estados financieros lo genera **su software contable**.
- Adicionalmente envía:
  - **Acta de la Asamblea**
  - **Notas a los Estados Financieros**
  - **Informe del Gerente**
- Tiene una **plantilla** donde llena las cuentas (capital, banco, etc.) y el sistema le arroja los **tres informes**.
- Las **Notas** son cuenta por cuenta: activo, pasivo, patrimonio.
- El **Acta** lleva fecha, socios y resoluciones (acumular/repartir utilidades).
- El **Informe** lleva gestión, utilidad/pérdida, NIIF y firma.
- Ella dijo que **enviaría los modelos** de las plantillas.

### 4.2 Confirmar

- [ ] El paquete base es **TXT + Acta + Notas + Informe del Gerente**.
- [ ] El CRM **no reemplaza** a la SCVS ni al sistema contable.
- [ ] El CRM será el **centro de control**: plantillas, checklist, Bóveda, tarea y comprobante.
- [ ] El TXT se **guarda** en la Bóveda; no necesariamente se genera en el CRM.
- [ ] Los tres informes se generan desde un **formulario con las cuentas**.
- [ ] Los modelos deben ser **los de Mayra**, no unos genéricos.

### 4.3 Preguntas

1. ¿El alcance real son **26 compañías** o también las **5 personas** marcadas?
2. ¿Quién prepara los **estados financieros** de cada compañía?
3. ¿Quién genera el **TXT**?
4. ¿Quién llena las **Notas**?
5. ¿Quién firma el **Acta**, el **Informe** y las **Notas**?
6. ¿Qué compañías necesitan **Comisario**?
7. ¿Qué compañías necesitan **Auditoría Externa**?
8. ¿Quién presenta en la **SCVS**?
9. ¿Quién tiene el **usuario y clave** de la SCVS de cada compañía?
10. ¿Dónde se guarda el **comprobante SCVS**?
11. ¿Quién verifica el **Formulario 101** del SRI?
12. ¿Cuál será la **compañía piloto**?

### 4.4 Pedirle a Mayra

- [ ] Modelo de **Informe del Gerente** (Word/PDF).
- [ ] Modelo de **Notas a los Estados Financieros** (Word/Excel).
- [ ] Modelo de **Acta de la Asamblea** (Word/PDF).
- [ ] **Plan de cuentas** que usa para las Notas.
- [ ] Ejemplo de una compañía con **pocas cuentas** (capital + banco).
- [ ] Ejemplo de una compañía con **más cuentas**.
- [ ] Lista de las **26 compañías**.
- [ ] Aclaración de las **5 personas** marcadas.
- [ ] Usuarios/claves de la SCVS (o confirmar quién los tiene).
- [ ] Confirmar si usa **Comisario** y **Auditoría**.

---

## 5. Bloque Automatizaciones y calendario

### 5.1 Confirmar

- [ ] Las tareas se generan **todos los días a las 08:00**.
- [ ] Se asigna una tarea a una asistente y una de supervisión a Mayra.
- [ ] Se envía **resumen por WhatsApp** a Mayra y a las asistentes.
- [ ] Se envía **push** al CRM.
- [ ] Al completar la tarea, se **carga el valor en la cartera**.
- [ ] La cobranza se envía los **días 1 al 5**.
- [ ] Las firmas se alertan **30 días antes**.
- [ ] Las promesas de pago se recuerdan **todos los días**.
- [ ] Las proyecciones de renta se envían en **mayo y octubre**.

### 5.2 Decisiones sobre el calendario real

| Obligación | Hoy el sistema | Real Ecuador | Decisión |
|---|---|---|---|
| RDEP | Enero 10–28 | **21 enero–7 febrero** | ¿Corregir? |
| REBEFICS | Mayo | **Febrero 10–28** | ¿Separar de ADI? |
| ADI | Mayo | **Mayo 10–28** | ¿Mantener? |
| Patente Loja | 15 mayo | **30 mayo** | ¿Corregir? |
| Supercias | 20 abril | **30 abril** (2026: 4 mayo) | ¿Mantener recordatorio 20? |
| Utilidades | 10 abril | **Pago 15 abril; registro SUT después** | ¿Mantener recordatorio 10? |
| Décimo Cuarto | Día 10 | **Pago 15 marzo/agosto** | ¿Mantener recordatorio 10? |
| Décimo Tercero | 15 diciembre | **Pago 24 diciembre** | ¿Mantener recordatorio 15? |
| Devolución IVA | Día 5 | **Sin plazo legal único** | ¿Mantener recordatorio 5? |
| Proyección Renta | 15 mayo/octubre | **No es obligación legal** | ¿Mantener? |
| Fin de mes | Pasa al mes siguiente | **Último día hábil del mes** | ¿Corregir? |
| Feriados | Solo fines de semana | **Incluye feriados** | ¿Agregar? |

### 5.3 Preguntas

1. ¿Quiere mantener los **recordatorios internos** antes de la fecha legal?
2. ¿Qué obligaciones son **legales** y cuáles son **servicios internos**?
3. ¿Quiere que el sistema **corrija** RDEP, REBEFICS, Patente Loja y fin de mes?
4. ¿Quiere que el sistema **considere feriados**?
5. ¿Quiere que la Proyección de Renta se genere para **todos** o solo para quienes contrataron el servicio?
6. ¿Quiere que las **Utilidades** se generen solo para obligados a llevar contabilidad?
7. ¿Quiere que el **Décimo Cuarto** distinga Costa/Sierra?
8. ¿Quiere que el sistema **avise** si una tarea no se completó?

---

## 6. Bloque datos, prioridades y arranque

### 6.1 Pedirle a Mayra

- [ ] Lista de **clientes activos**.
- [ ] Lista de **servicios** por cliente.
- [ ] **Precios** por servicio.
- [ ] **Teléfonos** reales.
- [ ] **Emails**.
- [ ] **Documentos** base para la Bóveda.
- [ ] **Claves** de la SCVS.
- [ ] **Modelos** de Supercias.
- [ ] **Lista de compañías**.
- [ ] **Clientes VIP**.
- [ ] **Precios de firmas**.
- [ ] **Responsables** de cada proceso.

### 6.2 Prioridades

1. ¿Qué es lo más urgente: bot, CRM, Supercias o calendario?
2. ¿Qué se necesita para **empezar a usar** el sistema?
3. ¿Qué se puede dejar para después?
4. ¿Cuál es la **fecha de arranque**?
5. ¿Quién capacita a las asistentes?
6. ¿Cuánto tiempo puede dedicar Mayra a la carga de datos?

### 6.3 Compromisos

- [ ] Fecha de la próxima reunión.
- [ ] Responsable de cada tarea.
- [ ] Fecha de entrega de modelos y listas.
- [ ] Fecha del piloto de Supercias.
- [ ] Fecha de capacitación a asistentes.

---

## 7. Lo que nosotros implementaremos después de la reunión

### Bot

- [ ] Corregir envío de PDFs de cobranza.
- [ ] Verificar teléfonos de Mayra y asistentes.
- [ ] Ajustar flujos según lo que confirme Mayra.
- [ ] Confirmar colas y derivaciones.

### CRM

- [ ] Cargar precios y servicios.
- [ ] Cargar teléfonos reales.
- [ ] Cargar documentos base.
- [ ] Ajustar roles y permisos.
- [ ] Capacitar a las asistentes.

### Supercias

- [ ] Replicar las 3 plantillas de Mayra.
- [ ] Agregar plan de cuentas a las Notas.
- [ ] Agregar socios y resoluciones al Acta.
- [ ] Agregar utilidad/pérdida al Informe.
- [ ] Crear checklist por compañía.
- [ ] Crear tarea anual y recordatorio.
- [ ] Guardar TXT y comprobante en la Bóveda.
- [ ] Piloto con una compañía.
- [ ] Desplegar a las 26.

### Automatizaciones

- [ ] Corregir RDEP, REBEFICS, Patente Loja y fin de mes.
- [ ] Separar REBEFICS de ADI.
- [ ] Agregar feriados.
- [ ] Ajustar recordatorios internos.
- [ ] Actualizar el documento de automatizaciones.

---

## 8. Riesgos y dependencias

| Riesgo | Impacto | Mitigación |
|---|---|---|
| No tener los modelos de Mayra | No se replica el formato | Pedirlos en la reunión |
| No tener teléfonos reales | El bot no avisa | Cargarlos antes del piloto |
| No tener documentos en la Bóveda | El bot no puede enviar | Cargar documentos base |
| No tener claves SCVS | No se puede presentar | Confirmar quién las tiene |
| No definir 26 vs 31 | Se carga de más | Validar en la reunión |
| Evolution desconectado | No salen mensajes | Verificar conexión |
| Precios en $0 | La cartera no sube | Cargar precios |

---

## 9. Guion de apertura y cierre

### Apertura

> “Mayra, ya tenemos el sistema armado y probado en lo principal. Hoy no te voy a mostrar código: necesito confirmar contigo las reglas del negocio y pedirte algunos archivos para dejar listo el bot, el CRM, Supercias y el calendario. La idea es que en pocos días lo uses con datos reales.”

### Cierre

> “Entonces quedamos así: tú me envías los modelos de Supercias, la lista de compañías, los teléfonos y los precios. Yo corrijo el calendario y preparo el piloto de Supercias. Nos vemos el [fecha] para revisar avances.”

---

## 10. Checklist rápido para la reunión

### Bot
- [ ] Números de WhatsApp.
- [ ] Clientes VIP.
- [ ] Precios de firmas.
- [ ] Flujos y derivaciones.

### CRM
- [ ] Usuarios y roles.
- [ ] Servicios y precios.
- [ ] Teléfonos y emails.
- [ ] Documentos base.

### Supercias
- [ ] Modelos de Informe, Notas y Acta.
- [ ] Plan de cuentas.
- [ ] Lista de 26 compañías.
- [ ] Aclarar 5 personas.
- [ ] Claves SCVS.
- [ ] Compañía piloto.

### Automatizaciones
- [ ] RDEP.
- [ ] REBEFICS / ADI.
- [ ] Patente Loja.
- [ ] Recordatorios internos.
- [ ] Feriados.
- [ ] Fin de mes.

### Arranque
- [ ] Prioridades.
- [ ] Fecha de arranque.
- [ ] Capacitación.
- [ ] Próxima reunión.

---

*Documento de trabajo para la reunión con Mayra. Se actualiza con las respuestas y compromisos.*
