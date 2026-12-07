# Checklist completo de Supercias — qué archivos se necesitan

**Objetivo:** dejar claro qué archivos necesita cada compañía para cumplir con la Superintendencia de Compañías (SCVS), cuáles genera el CRM y cuáles hay que subir desde el sistema contable.

**Fuente oficial:**  
https://www.gob.ec/scvs/tramites/presentacion-anual-estados-financieros-anexos  
https://www.supercias.gob.ec/portalscvs/Noticias/Noticias.php?seccion=noticia-18032026

> **Lo que Mayra confirmó en las conversaciones:** el **TXT** de los estados financieros lo genera su software contable; lo que quiere automatizar son los **tres informes** (Acta de la Asamblea, Notas a los Estados Financieros e Informe del Gerente) a partir de un formulario con las cuentas. Ver `docs/Conversacion 3.txt` y `docs/Conversacion 5 reunion 3.txt`.
>
> **En la práctica, el paquete base de Mayra es:** TXT + Acta + Notas + Informe del Gerente. Los demás documentos (Nómina, Declaración del Representante Legal, Comisario, Auditoría) se piden **según el caso y según la SCVS**.

---

## 1. Resumen en una frase

Supercias no es solo un PDF: es un **paquete** formado por los **estados financieros**, los **documentos societarios** (acta, informe, notas, nómina, RUC) y la **presentación en el portal de la SCVS**. El CRM puede generar las plantillas narrativas y organizar el paquete, pero los estados financieros salen del sistema contable y la presentación se hace en la SCVS.

---

## 2. Paquete completo que necesita cada compañía

| # | Archivo / documento | ¿Quién lo genera? | ¿El CRM lo genera hoy? | ¿Dónde se guarda? |
|---|---|---|---|---|
| 1 | **Estado de Situación Financiera** (Balance General) | Sistema contable / Excel | ❌ No | Bóveda → Supercias |
| 2 | **Estado de Resultado Integral** | Sistema contable / Excel | ❌ No | Bóveda → Supercias |
| 3 | **Estado de Cambios en el Patrimonio** | Sistema contable / Excel | ❌ No | Bóveda → Supercias |
| 4 | **Estado de Flujo de Efectivo** | Sistema contable / Excel | ❌ No | Bóveda → Supercias |
| 5 | **Notas a los Estados Financieros** | CRM (plantilla PDF) | ✅ Sí | Bóveda → Supercias |
| 6 | **Acta de Junta General** que aprueba los EEFF | CRM (plantilla PDF) | ✅ Sí | Bóveda → Supercias |
| 7 | **Informe del Representante Legal** / Informe de Gestión | CRM (plantilla PDF) | ✅ Sí | Bóveda → Supercias |
| 8 | **Nómina de socios o accionistas** | Plantilla / sistema contable | ❌ No | Bóveda → Supercias |
| 9 | **RUC de la compañía** | SRI / Bóveda | ❌ No (se sube) | Bóveda → RUC |
| 10 | **Declaración del Representante Legal** (opcional si no hay acta) | Plantilla | ❌ No | Bóveda → Supercias |
| 11 | **Informe de Comisario** (si aplica) | Comisario / plantilla | ❌ No | Bóveda → Supercias |
| 12 | **Informe de Auditoría Externa** (si aplica) | Auditor externo | ❌ No | Bóveda → Supercias |
| 13 | **Archivo TXT/Excel** para la Aplicación Cliente SCVS | Sistema contable / Excel | ❌ No | Se usa para presentar |
| 14 | **Comprobante de presentación SCVS** | Portal SCVS | ❌ No (se sube) | Bóveda → Supercias |
| 15 | **Formulario 101 del SRI** presentado | SRI | ❌ No (se verifica) | Bóveda → Renta / SRI |

> **Nota:** la obligación se considera cumplida cuando están presentados **el Formulario 101 del SRI** y **la información en la SCVS**.

---

## 3. Lo que el CRM ya genera

El módulo `/supercias` genera **un PDF** con:

1. **Acta de Junta General Universal de Accionistas.**
2. **Informe del Representante Legal (Gerente General).**
3. **Notas a los Estados Financieros.**

Esas son las **plantillas narrativas** que Mayra mencionó en los audios. Sirven, pero **no son todo el paquete**.

### Lo que el CRM todavía no genera

- Estados financieros (Balance, Resultados, Patrimonio, Flujo).
- Archivo TXT/Excel para la Aplicación Cliente SCVS.
- Nómina de socios/accionistas.
- Declaración del Representante Legal.
- Informe de Comisario.
- Informe de Auditoría Externa.
- Comprobante SCVS.
- La presentación en el portal de la SCVS.

---

## 4. Cómo se hace el proceso, paso a paso

### Paso 0 — Datos que hay que tener

- RUC y razón social.
- Representante legal y presidente.
- Socios/accionistas y capital.
- Usuario y clave del portal SCVS de la compañía.
- Estados financieros del ejercicio.
- Notas a los estados financieros.
- Acta de Junta.
- Informe del Representante Legal.
- Nómina de socios.
- RUC.
- Informe de Comisario / Auditoría, si aplica.
- Formulario 101 del SRI.

### Paso 1 — Preparar los estados financieros

- Se preparan en el sistema contable del cliente o en Excel.
- Deben estar cuadrados y aprobados.
- Se cargan en la Aplicación Cliente SCVS de forma manual o por TXT/Excel.

### Paso 2 — Generar los documentos narrativos

- En el CRM `/supercias`, llenar los datos de la compañía.
- Descargar el PDF con Acta, Informe y Notas.
- Imprimir, firmar y escanear.
- (Falta generar Nómina y Declaración del Representante Legal.)

### Paso 3 — Presentar en la SCVS

1. Abrir la **Aplicación Cliente SCVS.jar** o el portal web.
2. Ingresar con el usuario y clave de la compañía.
3. Llenar datos generales, representante legal, personal, junta y contador.
4. Ingresar los valores de los estados financieros o cargar el TXT/Excel.
5. Adjuntar los PDFs firmados.
6. Enviar.
7. Descargar el **comprobante de presentación**.

### Paso 4 — Cerrar en el CRM

- Subir a la Bóveda:
  - Acta
  - Informe del Representante Legal
  - Notas
  - Nómina de socios
  - RUC
  - Estados financieros
  - Comprobante SCVS
- Marcar la tarea de Supercias como completada.
- Verificar que el **Formulario 101 del SRI** esté presentado.

---

## 5. Qué configurar en el CRM para dejarlo listo

### 5.1 Checklist por compañía

Crear una ficha de Supercias por cada compañía con estos estados:

- [ ] RUC cargado
- [ ] Estados financieros cargados
- [ ] Notas cargadas
- [ ] Acta de Junta cargada
- [ ] Informe del Representante Legal cargado
- [ ] Nómina de socios cargada
- [ ] Declaración del Representante Legal (si aplica)
- [ ] Informe de Comisario (si aplica)
- [ ] Informe de Auditoría Externa (si aplica)
- [ ] TXT/Excel generado
- [ ] Presentado en la SCVS
- [ ] Comprobante SCVS cargado
- [ ] Formulario 101 del SRI presentado

### 5.2 Plantillas que faltan

- Nómina de socios/accionistas.
- Declaración del Representante Legal.
- Informe de Comisario.

### 5.3 Categorías en la Bóveda

Dentro de la carpeta `Supercias` de cada año:

- `01_Estados Financieros`
- `02_Notas`
- `03_Acta de Junta`
- `04_Informe del Representante Legal`
- `05_Nómina de Socios`
- `06_RUC`
- `07_Comprobante SCVS`
- `08_Formulario 101 SRI`

### 5.4 Tarea anual por compañía

- Título: `Supercias <AÑO> — <RAZÓN SOCIAL>`
- Vence: 30 de abril (recordatorio interno 20 de abril).
- Asignada a: Mayra o asistente.
- Checklist adjunto.
- Documentos en la Bóveda.

---

## 6. Validación de datos actuales

Según la base real:

- **31 clientes** marcados con Supercias.
- **26 compañías** y **5 personas naturales** que hay que revisar.
- **0 documentos de Supercias** cargados.
- **0 tareas reales de Supercias**.
- La Bóveda tiene solo **2 documentos en total**.
- En conversaciones hay **10 tickets y 8 mensajes**, sin menciones de Supercias.

### Personas marcadas con Supercias que hay que revisar

- MORENO CABRERA CHRISTIAN ISRAEL
- PALACIOS ENRIQUE ZOILA
- QUIZHPE QUIZHPE KARINA DEL CISNE
- ROA CHEJIN MARIA SUSANA
- ROJAS FERNANDEZ VANESSA LIZBETH

Es probable que no deban llevar Supercias, salvo que sean representantes de alguna compañía.

---

## 7. Recomendación

1. Validar con Mayra el alcance real: **26 compañías**.
2. Elegir **una compañía piloto**.
3. Hacer el paquete completo con las plantillas actuales.
4. Subir todo a la Bóveda.
5. Presentar en la SCVS.
6. Medir qué faltó.
7. Recién después replicarlo a las 26.

---

## 8. Conclusión

Para Supercias **no necesitas solo un archivo**. Necesitas:

- Los **estados financieros** (del sistema contable).
- Las **3 plantillas narrativas** que ya genera el CRM.
- La **nómina de socios**, el **RUC** y, si aplica, **comisario/auditoría**.
- El **TXT/Excel** para la Aplicación Cliente o el ingreso manual.
- La **presentación en la SCVS**.
- El **comprobante** y el **Formulario 101**.

El CRM puede ser el **centro de control** de todo eso, pero no reemplaza a la SCVS ni al sistema contable.

---

*Documento de trabajo para configurar el módulo de Supercias según lo entendido con Mayra.*
