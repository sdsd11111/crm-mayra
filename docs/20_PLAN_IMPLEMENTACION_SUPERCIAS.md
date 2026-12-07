# Plan de implementación — Módulo Supercias

**Objetivo:** convertir el módulo actual de Supercias (que solo genera 3 PDFs) en un **centro de control completo** por compañía: checklist, plantillas, documentos, tarea anual, Bóveda y comprobante.

**Fecha:** diciembre 2026  
**Alcance inicial:** 26 compañías sujetas a Supercias (validar con Mayra).  
**Fuente oficial:** https://www.gob.ec/scvs/tramites/presentacion-anual-estados-financieros-anexos

---

## 0. Hallazgos previos

- En la base **no hay audios ni transcripciones** de Mayra.
- En las conversaciones **no hay ninguna mención de Supercias**: 10 tickets, 8 mensajes.
- **31 clientes** marcados con Supercias: 26 compañías y 5 personas naturales a revisar.
- **0 documentos** de Supercias en la Bóveda.
- **0 tareas reales** de Supercias.
- El módulo actual genera **Acta, Informe del Representante Legal y Notas**, pero no los estados financieros, la nómina, la declaración del representante, el comprobante ni el TXT para la SCVS.

---

## 0.1 Lo que Mayra explicó en las conversaciones

Las conversaciones están en `docs/Conversacion 1.txt`, `docs/Conversacion 3.txt` y `docs/Conversacion 5 reunion 3.txt`. Esto es lo que dice Mayra:

### El proceso real que ella usa

En `Conversacion 3.txt` (líneas 396–402):

> “La Superintendencia de Compañías, subo los estados financieros en unos archivos que llaman **TXT**, que tengo un software ahí para elaborarlos. Elaborar los TXT, pero adicional como anexo tengo que enviar el **acta de la junta de accionistas**, las **notas a los estados financieros** y un **informe del gerente**, que eso es la joda preparar. Entonces, ¿qué hacemos? Tenemos una plantilla donde este cliente solo tiene cuatro cuentas: capital, banco, capital… Lleno en el banco el capital, lleno el capital y automáticamente el sistema me da el **informe del gerente**… Las **notas a los estados financieros**, donde coge la cuenta capital, capital inicial depositado en el banco… **Llenas el formulario y te arroja los tres informes**.”

### Los tres informes que quiere automatizar

En `Conversacion 5 reunion 3.txt` (líneas 50–58):

> “Lo de la Superintendencia de Compañías quiero algo similar… Es una **plantilla**… dice **informe de gerente**: qué hace el gerente, que durante el período informa que la compañía no tenía utilidad, que pueda seleccionar esas dos… que está de acuerdo a las NIIF, firma abajo. Adicional tiene un documento que se llama **notas a los estados financieros**, donde por ejemplo yo puedo mandar el **plan de cuentas general** de una empresa y donde yo puedo ir cogiendo el **activo, el pasivo, patrimonio** y me genere una nota… Y una **acta de la asamblea**, que por lo general son lo mismo, solo que poner en qué fecha fue, los socios que fueron… y las **resoluciones** a las que se llegó, por ejemplo, acumulamos utilidades, repartimos utilidades… Entonces yo envío los **modelos** para que usted le vea cómo le puede adaptar.”

### Lo que ella necesita que le devuelvan

En `Conversacion 1.txt` (líneas 286–289):

> “Sobre las patentes, los documentos de la Superintendencia que enviamos en abril… de pronto podemos incluir algún archivito donde ya esté automatizado y simplemente nosotros llenemos los datos… **hacer una plantilla**… Yo hago la declaración de impuesto a la renta y yo les paso a ellas. Entonces, ellas van patrimonio, tanto, capital tanto, lo llenan y eso ya me da a mí llenito el tema de… **notas a los estados financieros**, que es una joda preparar porque es cuenta por cuenta… En la plantilla, si yo ya tengo todas las cuentas incluidas, solo lleno las que en realidad necesito de la renta y el sistema ya me da el **informe de notas a los estados financieros** que simplemente firme lo paso.”

### Conclusión de lo que Mayra explicó

1. El **TXT** de los estados financieros lo genera **otro software** que ella ya tiene. El CRM no necesita generarlo; puede **guardarlo y controlarlo**.
2. Lo que sí quiere automatizar son **tres plantillas narrativas**:
   - **Informe del Gerente**
   - **Notas a los Estados Financieros** (cuenta por cuenta: activo, pasivo, patrimonio)
   - **Acta de la Asamblea** (fecha, socios, resoluciones)
3. Ella dijo que **enviaría los modelos/plantillas** de los tres informes. Hay que pedírselos.  
   *(Ojo: cuando en la conversación dice “los tengo solo en el celular”, se refiere a los **números de contacto**, no a las plantillas de Supercias.)*
4. El flujo es: llenar un formulario con las cuentas → el sistema arroja los tres informes → firmar → enviar junto con el TXT a la SCVS.
5. El **Informe del Gerente** debe permitir indicar si hubo utilidad o pérdida y el texto de gestión.
6. Las **Notas** deben trabajar con un **plan de cuentas** y valores, no solo con capital/banco.

---

## 1. Qué debe incluir el paquete Supercias

| # | Documento | Origen | ¿CRM lo genera hoy? |
|---|---|---|---|
| 1 | Estado de Situación Financiera | Sistema contable / Excel | ❌ |
| 2 | Estado de Resultado Integral | Sistema contable / Excel | ❌ |
| 3 | Estado de Cambios en el Patrimonio | Sistema contable / Excel | ❌ |
| 4 | Estado de Flujo de Efectivo | Sistema contable / Excel | ❌ |
| 5 | Notas a los Estados Financieros | CRM (plantilla) | ✅ |
| 6 | Acta de Junta General | CRM (plantilla) | ✅ |
| 7 | Informe del Representante Legal | CRM (plantilla) | ✅ |
| 8 | Nómina de socios/accionistas | CRM (plantilla nueva) | ❌ |
| 9 | RUC | SRI / Bóveda | ❌ |
| 10 | Declaración del Representante Legal | CRM (plantilla nueva) | ❌ |
| 11 | Informe de Comisario | CRM (plantilla nueva, si aplica) | ❌ |
| 12 | Informe de Auditoría Externa | Auditor externo | ❌ |
| 13 | TXT/Excel para Aplicación Cliente SCVS | Sistema contable / Excel | ❌ |
| 14 | Comprobante de presentación SCVS | Portal SCVS | ❌ |
| 15 | Formulario 101 del SRI | SRI | ❌ (se verifica) |

---

## 2. Fases de implementación

### Fase 0 — Validación con Mayra (1 día)

**Objetivo:** cerrar el alcance real antes de programar.

Decisiones que debe tomar Mayra:

1. ¿Son **26 compañías** o también las 5 personas marcadas?
2. ¿Quién prepara los **estados financieros** de cada compañía?
3. ¿Quién firma el **Acta**, el **Informe** y las **Notas**?
4. ¿Qué compañías necesitan **Comisario** y cuáles **Auditoría Externa**?
5. ¿Quién presenta en la **SCVS**: Mayra, una asistente o el cliente?
6. ¿Dónde se guarda el **comprobante SCVS**?
7. ¿Cuál será la **compañía piloto**?

**Entregable:** lista definitiva de compañías y responsable por documento.

---

### Fase 1 — Replicar las plantillas de Mayra (3–4 días)

**Objetivo:** que el sistema genere exactamente los tres informes que Mayra ya usa, con su formato y sus campos.

#### 1.1 Pedirle a Mayra los modelos

Ella dijo que los tiene en el celular. Hay que pedirle:

- Modelo de **Informe del Gerente** (Word o PDF).
- Modelo de **Notas a los Estados Financieros** (Word o Excel).
- Modelo de **Acta de la Asamblea** (Word o PDF).
- **Plan de cuentas** que usa para las notas.
- Ejemplo real de una compañía con pocas cuentas (capital + banco).
- Ejemplo real de una compañía con más cuentas.

Sin esos modelos no se puede replicar el formato exacto.

#### 1.2 Informe del Gerente

Debe permitir:

- Nombre de la compañía, RUC, período.
- Indicar si hubo **utilidad o pérdida**.
- Texto de gestión del período.
- Mención de NIIF.
- Firma del gerente.

#### 1.3 Notas a los Estados Financieros

Debe permitir:

- Cargar o digitar el **plan de cuentas**.
- Seleccionar **activo, pasivo y patrimonio**.
- Generar una nota por cada cuenta con su valor y explicación.
- Ejemplo: “Cuenta bancos: saldo de $100 al 31 de diciembre de 2026, correspondiente al capital inicial depositado.”

#### 1.4 Acta de la Asamblea

Debe permitir:

- Fecha de la asamblea.
- Socios/accionistas que asistieron.
- Resoluciones: acumular utilidades, repartir utilidades, aprobar EEFF, etc.
- Firmas.

#### 1.5 Paquete PDF unificado

Un solo PDF con:

- Acta de la Asamblea.
- Informe del Gerente.
- Notas a los Estados Financieros.

#### 1.6 Plantillas adicionales (después del piloto)

- Nómina de socios/accionistas.
- Declaración del Representante Legal.
- Informe de Comisario.

**Backend:**
- Extender `SuperciasService` con:
  - `generateInformeGerente()`
  - `generateNotasEstadosFinancieros()`
  - `generateActaAsamblea()`
  - `generateFullPackage()`
- Extender `POST /api/supercias/generate-pdf` para aceptar:
  - Plan de cuentas.
  - Utilidad/pérdida.
  - Socios.
  - Resoluciones.

**Frontend:**
- Agregar al formulario `/supercias`:
  - Plan de cuentas (tabla dinámica).
  - Utilidad/pérdida.
  - Socios/accionistas.
  - Resoluciones.
  - Checkbox “incluir acta / informe / notas”.
  - Auditor (nombre, período).
  - Checkbox “incluir comisario / auditoría”.

---

### Fase 2 — Centro de control por compañía (3–4 días)

**Objetivo:** que Mayra vea el estado de las 26 compañías en una sola pantalla.

#### 2.1 Nueva vista `/supercias`

- Lista de compañías con:
  - Razón social, RUC.
  - Año fiscal.
  - Estado: `PENDIENTE`, `EN_PROCESO`, `PRESENTADO`, `OBSERVADO`.
  - Checklist: 15 ítems.
  - Botón “Generar plantillas”.
  - Botón “Subir documento”.
  - Botón “Marcar como presentado”.
  - Link a la Bóveda.

#### 2.2 Modelo de datos

Opción recomendada: nueva tabla `SuperciasRecord`.

```prisma
model SuperciasRecord {
  id           Int      @id @default(autoincrement())
  taxpayerId   Int
  taxpayer     Taxpayer @relation(fields: [taxpayerId], references: [id])
  year         Int
  status       String   @default("PENDIENTE")
  checklist    Json?    // { eeff: true, notas: false, acta: true, ... }
  submittedAt  DateTime?
  comprobanteUrl String?
  notes        String?  @db.Text
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt
  @@unique([taxpayerId, year])
}
```

Ventaja: no se mezcla con tareas ni documentos; se puede consultar fácil.

Alternativa sin cambio de esquema: guardar el checklist en `Task.description` y los documentos en `Document.serviceTag`. Menos limpio.

#### 2.3 Tags de documentos

Usar `Document.serviceTag` para distinguir:

- `SUPERCIAS_EEFF`
- `SUPERCIAS_NOTAS`
- `SUPERCIAS_ACTA`
- `SUPERCIAS_INFORME`
- `SUPERCIAS_NOMINA`
- `SUPERCIAS_RUC`
- `SUPERCIAS_DECLARACION`
- `SUPERCIAS_COMISARIO`
- `SUPERCIAS_AUDITORIA`
- `SUPERCIAS_COMPROBANTE`
- `SUPERCIAS_FORM101`

#### 2.4 Bóveda

Estructura sugerida:

```
Supercias/
  2025/
    01_Estados_Financieros/
    02_Notas/
    03_Acta_Junta/
    04_Informe_Representante/
    05_Nomina_Socios/
    06_RUC/
    07_Declaracion_Representante/
    08_Comisario/
    09_Auditoria/
    10_Comprobante_SCVS/
    11_Formulario_101/
```

---

### Fase 3 — Tarea anual y recordatorios (1–2 días)

**Objetivo:** que el sistema no deje pasar la fecha.

1. La tarea `SUPERCIAS_ANUAL` ya se genera en abril.
2. Mejorar la descripción de la tarea para que incluya el checklist completo.
3. Agregar link directo a `/supercias?company=<id>`.
4. Recordatorio interno: 20 de abril.
5. Fecha legal: 30 de abril.
6. Aviso a Mayra y a la asistente asignada.
7. Si no está presentado al 30 de abril, marcar como vencido.

---

### Fase 4 — TXT/Excel para la SCVS (decisión técnica)

**Opciones:**

**A. Carga manual del TXT/Excel (rápida)**
- La asistente sube el TXT/Excel a la Bóveda.
- Se usa en la Aplicación Cliente SCVS.
- El CRM solo lo guarda y lo marca en el checklist.

**B. Importador del formato SCVS (media)**
- El CRM lee el Excel de la SCVS y valida totales.
- Genera un resumen para el checklist.
- No reemplaza la presentación en la SCVS.

**C. Integración con el sistema contable (larga)**
- Exportar directamente el TXT desde el sistema contable.
- Requiere conocer el sistema que usa cada cliente.

**Recomendación:** empezar por **A** en el piloto, y evaluar **B** después.

---

### Fase 5 — Piloto con una compañía (1 día)

1. Elegir una compañía con toda la información disponible.
2. Generar las plantillas.
3. Subir los documentos a la Bóveda.
4. Presentar en la SCVS.
5. Guardar el comprobante.
6. Marcar la tarea como completada.
7. Documentar qué faltó.

**Criterio de éxito:**
- La compañía queda con el checklist completo.
- El comprobante está en la Bóveda.
- Mayra puede repetir el proceso sin ayuda.

---

### Fase 6 — Despliegue a las 26 compañías (2–3 días)

1. Cargar la lista definitiva.
2. Crear un `SuperciasRecord` por compañía y año.
3. Asignar responsables.
4. Cargar documentos base: RUC, nombramientos, escrituras.
5. Generar plantillas.
6. Presentar en la SCVS.
7. Guardar comprobantes.
8. Cerrar tareas.

---

## 3. Cambios técnicos concretos

### Backend

- `backend/src/services/SuperciasService.ts`
  - Replicar las 3 plantillas de Mayra: Informe del Gerente, Notas por plan de cuentas y Acta de la Asamblea.
  - Paquete PDF unificado.
  - Plantillas complementarias: nómina, declaración, comisario.
- `backend/src/routes/supercias.ts`
  - `GET /api/supercias/companies` → lista de compañías con estado.
  - `GET /api/supercias/record/:taxpayerId/:year` → checklist.
  - `PUT /api/supercias/record/:taxpayerId/:year` → actualizar checklist/estado.
  - `POST /api/supercias/generate-pdf` → nuevos campos.
  - `POST /api/supercias/upload-document` → subir a Bóveda con tag.
- `backend/prisma/schema.prisma`
  - Nuevo modelo `SuperciasRecord` (recomendado).
- `backend/src/services/SriTaskCronService.ts`
  - Mejorar la descripción de la tarea `SUPERCIAS_ANUAL`.
- `backend/src/utils/sriUtils.ts`
  - Mantener recordatorio 20 abril / legal 30 abril.

### Frontend

- `frontend/src/app/supercias/page.tsx`
  - Convertir en centro de control:
    - Tabla de compañías.
    - Filtros por estado/año.
    - Checklist.
    - Generación de PDF.
    - Subida de documentos.
    - Estado del comprobante.
- `frontend/src/types/supercias.ts`
  - Tipos de `SuperciasRecord`, checklist y estados.
- `frontend/src/app/clientes/[id]/page.tsx`
  - Mostrar el estado de Supercias en la ficha del cliente.
  - Botón “Ver paquete Supercias”.

### Base de datos

- Migración con `prisma db push`.
- Crear registros para las 26 compañías del año 2025 y 2026.
- Validar las 5 personas marcadas.

---

## 4. Orden de prioridad

| Prioridad | Tarea | Impacto |
|---|---|---|
| P1 | Validar 26 compañías y elegir piloto | Sin esto no se puede avanzar |
| P1 | Pedir a Mayra los modelos de Informe, Notas y Acta | Sin los modelos no se replica el formato |
| P1 | Replicar las 3 plantillas de Mayra | Es lo que ella realmente usa |
| P1 | Checklist por compañía | Control real |
| P2 | Paquete PDF unificado | Menos trabajo manual |
| P2 | Bóveda con tags | Orden y trazabilidad |
| P2 | Tarea anual mejorada | No se pasa la fecha |
| P3 | Guardar TXT/Excel (lo genera su software) | Depende del sistema contable |
| P3 | Nómina, Declaración y Comisario | Complementos del paquete |
| P4 | Integración contable | Largo plazo |

---

## 5. Guion para explicarle a Mayra mañana

### Apertura (2 min)

> “Mayra, revisé el módulo de Supercias y lo comparé con lo que exige la Superintendencia. El sistema ya genera tres documentos, pero el paquete completo tiene más archivos. No está mal lo que hay: está incompleto. Hoy quiero confirmar contigo cuatro cosas para dejarlo listo.”

### 1. Lo que encontré (3 min)

> “Hoy el CRM genera el Acta de Junta, el Informe del Representante Legal y las Notas. Pero la SCVS también pide los estados financieros, la nómina de socios, el RUC, la declaración del representante legal y, si aplica, comisario y auditoría. Además, la presentación se hace en la Aplicación Cliente de la SCVS, no en el CRM.”

### 2. Lo que necesito confirmar (5 min)

1. ¿Son 26 compañías o también las 5 personas que están marcadas?
2. ¿Quién prepara los estados financieros de cada compañía?
3. ¿Quién firma el acta, el informe y las notas?
4. ¿Qué compañías necesitan comisario y cuáles auditoría?
5. ¿Quién presenta en la SCVS?
6. ¿Dónde guardamos el comprobante?
7. **¿Me envías los modelos de Informe del Gerente, Notas y Acta que usas?** Dijiste que los ibas a enviar desde la oficina; necesito el Word/PDF/Excel para replicarlos exactamente.
8. **¿El TXT de los estados financieros lo generas con tu software o quieres que lo intentemos aquí?** Lo ideal es guardarlo y controlarlo en el CRM.

### 3. Lo que voy a implementar (3 min)

> “Voy a replicar tus tres plantillas: el Informe del Gerente, las Notas a los Estados Financieros y el Acta de la Asamblea. Las Notas van a trabajar con tu plan de cuentas, para que salgan cuenta por cuenta. Además voy a agregar un checklist por compañía para que veas qué falta y qué ya está, y una tarea anual con recordatorio. El TXT lo guardamos en la Bóveda y lo controlamos desde el CRM.”

### 4. Piloto (2 min)

> “Propongo empezar con una sola compañía. Hacemos todo el paquete, lo presentamos en la SCVS y vemos qué falta. Cuando funcione, replicamos a las 26.”

### 5. Cierre (1 min)

> “No necesito que hoy me des todos los documentos. Necesito que definamos el alcance y el piloto. Con eso empiezo a implementar y en unos días lo pruebas.”

---

## 6. Anexo: checklist para la reunión

- [ ] Confirmar 26 compañías.
- [ ] Revisar las 5 personas marcadas.
- [ ] Pedir modelos de Informe, Notas y Acta.
- [ ] Confirmar si el TXT lo genera su software.
- [ ] Definir responsable de estados financieros.
- [ ] Definir quién firma acta/informe/notas.
- [ ] Definir comisario/auditoría por compañía.
- [ ] Definir quién presenta en la SCVS.
- [ ] Elegir compañía piloto.
- [ ] Definir dónde se guarda el comprobante.
- [ ] Confirmar fecha de implementación.

---

*Plan de trabajo para implementar Supercias y explicarlo a Mayra.*
