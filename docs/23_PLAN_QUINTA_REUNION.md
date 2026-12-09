# Plan de Implementación — Acuerdos de la Quinta Reunión

**Fuente:** [Quinta_conversacion_reunion_transcripcion.txt](file:///D:/Abel%20paginas/Ing%20Mayra/CRM%20Mayra/docs/Quinta_conversacion_reunion_transcripcion.txt) (`Quinta conversacion-reunion.mp3`, 59 min 24 seg)  
**Participantes:** Desarrollador, Ing. Mayra Castillo y equipo de asistentes (incluida Anita).

---

## 1. Resumen ejecutivo de decisiones tomadas

1. **Supercias se cierra con exactamente 3 documentos PDF por compañía:**
   - Informe de Gerente *(ya trabajado)*.
   - **Notas a los Estados Financieros** *(con selector dinámico desde el Plan de Cuentas general de Mayra)*.
   - **Acta de Junta / Asamblea (Acta de Resoluciones)**.
2. **Catálogo de servicios del Bot de WhatsApp actualizado:**
   - **Se elimina:** *Regulación tributaria y levantamiento de clausuras*.
   - **Se agrega:** **Creación o liquidación de SAS** (derivado directo a `GERENCIAL_MAYRA` / asesoría).
3. **Firmas electrónicas en el CRM:** agregar botón para **enviar cotización/información de firma electrónica directo al WhatsApp del cliente** (actualmente solo permite copiar el texto).
4. **Carga de datos operativa (equipo de Mayra):** completar números de celular de clientes, subir archivos de firmas electrónicas con fecha de caducidad, y actualizar perfiles/teléfonos de las asistentes en Configuración.
5. **Canal WhatsApp:** definir conexión definitiva vía **API oficial de WhatsApp** o **celular/chip dedicado de oficina** (y WhatsApp Business con notificaciones silenciadas como transición), además de instalar la app/acceso en el celular de Mayra para alertas de clientes nuevos.

---

## 2. Plan de trabajo por área

### Fase A — Cambios inmediatos en Bot de WhatsApp y CRM (Backend + Frontend)

| # | Tarea | Detalle técnico / Regla de negocio | Capas afectadas (`backend-architecture.md`) | Prioridad |
|---|---|---|---|---|
| A1 | **Actualizar menú de servicios del Bot** | Quitar *"Regulación tributaria / clausuras"* y reemplazar por **"Creación o liquidación de SAS"**. Enrutar directo a `GERENCIAL_MAYRA` (asesoría). | `services/` (flujo/prompt del bot de WhatsApp) | Alta |
| A2 | **Botón de envío de precios/info de Firma Electrónica por WhatsApp** | En el panel de firmas electrónicas/alertas, agregar acción para enviar el mensaje de planes/vigencia directo al WhatsApp del cliente en lugar de solo copiar texto. | `routes/` + `services/` (Evolution API / WhatsApp) + Frontend | Alta |
| A3 | **Validar flujo de identificación de clientes sin número guardado** | Confirmar que al escribir un número no registrado, el bot pregunte si ya es cliente, solicite razón social/RUC/nombre, vincule el número y genere/valide el PIN para entregar documentos de la Bóveda. | `services/` (bot + vinculación) | Alta |
| A4 | **Revisión de campo IVA heredado del Excel** | Normalizar/aclarar en la ficha de cliente el campo de IVA que contenía valores mixtos del Excel (números, letras, sí/no). | `routes/` / `utils/` / Frontend | Media |

**Catálogo definitivo de servicios del Bot (6 opciones):**
1. Declaraciones de impuestos (SRI)
2. Devolución de IVA (tercera edad / discapacidad)
3. Facturación electrónica
4. Emisión y renovación de firmas electrónicas
5. Asesoría societaria y laboral (Supercias y IESS)
6. Creación o liquidación de SAS *(nuevo)*

---

### Fase B — Módulo Supercias (3 PDFs + Plan de Cuentas dinámico)

> **Insumos:** Los 4 archivos compartidos por Mayra en el enlace (Plan de Cuentas general, Notas a los Estados Financieros, Informe de Gerente, Acta de Junta).

| # | Tarea | Detalle funcional | Capas afectadas | Prioridad |
|---|---|---|---|---|
| B1 | **Selector obligatorio de cliente antes de generar** | El flujo inicia eligiendo el cliente/compañía para autocompletar todos los campos con sus datos y evitar errores de plantillas mezcladas entre empresas. | Frontend + `routes/` | Alta |
| B2 | **Catálogo de Plan de Cuentas en BD/sistema** | Cargar el Plan de Cuentas general de Mayra (Activo, Pasivo, Caja General, Bancos, Cuentas por Cobrar, Cuentas por Pagar, etc.). | `prisma/` + `services/` + `routes/` | Alta |
| B3 | **Generador de Notas a los Estados Financieros** | Permitir que Mayra seleccione dinámicamente qué cuentas del Plan de Cuentas aplican a cada empresa (desde 2 hasta 10–15+ cuentas según movimiento) y generar el PDF (descarga junto a los otros dos). | `services/` (generación PDF/Word) + Frontend | Alta |
| B4 | **Generador de Acta de Junta / Asamblea (Resoluciones)** | Plantilla con socios, verificación de capital presente, orden del día y resoluciones, generando el PDF listo para descargar. | `services/` + Frontend | Alta |
| B5 | **Descarga conjunta de los 3 PDFs por cliente** | Permitir descargar/guardar en Bóveda los 3 PDFs (Informe, Notas, Acta) por cada compañía Supercias. | `routes/` + `services/` | Media |

---

### Fase C — Puesta en marcha operativa (Equipo Mayra + Despliegue WhatsApp)

| # | Responsable | Acción | Plazo acordado |
|---|---|---|---|
| C1 | **Mayra + Asistentes** | Actualizar en **Configuración** los perfiles reales (nombres, usuarios, contraseñas y teléfonos de notificación, ej. Anita `0992451942`) reemplazando los datos de prueba. | Inmediato |
| C2 | **Mayra + Asistentes** | Cargar los **números de celular** de los clientes en el CRM (Mayra tiene la lista de contactos). | Hasta el fin de semana |
| C3 | **Asistentes** | Subir las **firmas electrónicas** y registrar su **fecha de expiración** por cada razón social para activar alertas automáticas (1 mes antes). | Continuo / esta semana |
| C4 | **Desarrollador + Mayra** | Instalar/configurar acceso de la app en el **celular de Mayra** para notificaciones de clientes nuevos. | Inmediato |
| C5 | **Desarrollador + Mayra** | Conectar WhatsApp del estudio: evaluar **WhatsApp API oficial** (para no depender de chip físico ni riesgo de baja) o **chip + celular dedicado de oficina** (transición con WhatsApp Business sin notificaciones). | Esta semana |

---

### Fase D — Mejoras futuras (Fuera de alcance inmediato / Fase 2)

- **Generador de archivos TXT desde Estado de Situación Financiera:** Mayra mencionó que actualmente usa un programa externo para transformar el Estado de Situación Financiera a `.txt`; solicitó evaluar incluirlo a futuro en el CRM (cotizando según complejidad).
