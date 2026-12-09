# Bot de WhatsApp — qué pide por cada servicio

**Objetivo:** que el bot pida lo mínimo necesario antes de derivar a **Operativa (asistentes)** o a **Mayra (gerencial)**, sin interrogar de más ni pedir datos que ya están en la ficha.

---

## 0. Regla general

1. **Una pregunta a la vez.** No enviar cuestionarios largos.
2. **Máximo 3–4 líneas por mensaje.**
3. **No pedir lo que ya está en la ficha:** nombre, RUC, empresas, teléfono, correo, régimen.
4. Si el cliente tiene **varias empresas**, preguntar **de cuál** es el trámite.
5. Si es **prospecto nuevo**, pedir solo: **nombre, a qué se dedica y qué necesita**.
6. Si el caso es delicado, **no improvisar**: derivar a Mayra.
7. Al derivar, el bot deja un **resumen claro** en el ticket y envía **push + WhatsApp** al equipo.
8. **Regla de oro:** lo **operativo** (archivos, documentos, estado de un trámite existente, qué falta, enviar facturas) va a **Operativa**. Lo **nuevo, negociación, cotización, asesoría o reclamo** va a **Mayra**.

---

## 0.1 Identificación inicial (muy importante)

Antes de cualquier trámite, si el número **no está vinculado** a una ficha, el bot debe preguntar:

> “¿Ya es cliente del estudio o es su primera vez con nosotros?”

### Si es primera vez
1. Pide nombre, a qué se dedica y qué necesita.
2. No pide RUC, correo ni dirección.
3. Guarda el prospecto.
4. Deriva a Mayra.

### Si ya es cliente
1. Pide **RUC o cédula**.
2. Busca la ficha.
3. Muestra el nombre/empresa enmascarado para confirmar.
4. Verifica identidad con un segundo dato (nombre completo, correo o código).
5. Vincula el número de WhatsApp a la ficha.
6. Genera un **PIN** si no tiene o tiene `0000`.
7. Guarda el PIN y lo confirma.
8. Si no coincide, deriva a Mayra.

> **Seguridad:** no se debe vincular un número solo con el RUC. Hace falta un segundo factor o la aprobación de Mayra. Si no, cualquiera que sepa un RUC podría pedir claves.

**Pendiente de decisión con Mayra:** si los números se agregan manualmente o el bot los vincula automáticamente, y qué verificación se exige.

---

## 1. Tabla resumen

| Servicio | Qué pregunta el bot antes de derivar | Va a | Qué recibe la persona |
|---|---|---|---|
| **Declaraciones SRI** (IVA, Renta, Retenciones, ATS) | Tipo de declaración, empresa/RUC si tiene varias, período (mes/año o año), si es declaración nueva o corrección | **Operativa** | Nombre, RUC, tipo, período y resumen del pedido |
| **Devolución de IVA 3ra Edad / Discapacidad** | Si es **nuevo/primera vez/cotización/negociación**: período y confirmación. Si **ya tiene el trámite**: qué necesita (estado, archivo, documento, qué falta) | **Mayra** si es nuevo/negociación. **Operativa** si es trámite existente | Depende: Mayra recibe el caso nuevo; Operativa recibe el pedido operativo |
| **Facturación electrónica** | RUC/cédula del comprador, nombre o razón social, detalle, valor/subtotal y forma de pago | **Operativa** | Todos los datos para emitir la factura |
| **Firma electrónica** (emisión/renovación) | Con RUC o sin RUC, persona natural o empresa, vigencia; luego documentos | **Mayra** (validación) + tarea | Datos, documentos, plan y comprobante |
| **Asesoría societaria/laboral** (Supercias, IESS, SUT) | Tema, empresa/persona, qué necesita (consulta, trámite o revisión) | **Mayra** | Resumen del caso y datos de la empresa |
| **Creación o liquidación de SAS** | Si es creación o liquidación, empresa/RUC (si ya existe), socios y documentos básicos | **Mayra** | Resumen del caso, tipo de trámite y datos de la sociedad |

---

## 2. Detalle por servicio

### 2.1 Declaraciones de impuestos ante el SRI

**Servicios:** IVA mensual/semestral, Renta personas naturales, Renta sociedades, Retenciones en la fuente (F103), Anexo Transaccional (ATS).

**Qué debe preguntar el bot:**

1. ¿Qué declaración necesita?
   - IVA
   - Renta
   - Retenciones
   - ATS
2. ¿De qué empresa o RUC? *(solo si el cliente tiene varias empresas)*
3. ¿De qué período?
   - IVA/Retenciones/ATS: mes y año.
   - Renta: año fiscal.
4. ¿Es una declaración nueva o una corrección?
5. *(Opcional)* ¿Ya tiene las facturas o los valores listos?

**A dónde va:** `OPERATIVA_CHICAS`.

**Qué recibe la asistente:**
- Nombre del cliente.
- RUC/empresa.
- Tipo de declaración.
- Período.
- Si es nueva o corrección.
- Resumen del pedido.
- Enlace al chat en el CRM.

**No debe pedir:** claves, PIN, correo, dirección ni documentos para declarar. Eso lo maneja la asistente.

---

### 2.2 Devolución de IVA para tercera edad y personas con discapacidad

**Regla correcta:** no todo va a Mayra.

- **Caso nuevo / primera vez / cotización / negociación / reclamo** → `GERENCIAL_MAYRA`.
- **Cliente que ya tiene el trámite y pide algo operativo** (estado, archivo, documento, qué falta, facturas, comprobante, depósito) → `OPERATIVA_CHICAS`.
- **Prospecto nuevo** → primero se capturan nombre, negocio y motivo; luego a Mayra.

**Qué debe preguntar el bot:**

1. Confirmar que es **devolución de IVA** para tercera edad o discapacidad.
2. ¿Ya tiene un trámite de devolución de IVA con el estudio o es la primera vez?
3. Si **es nuevo**:
   - ¿Para qué **período/mes**?
   - *(Opcional)* ¿Es para el titular o para un familiar?
   - → Transferir a `GERENCIAL_MAYRA`.
4. Si **ya tiene el trámite**:
   - ¿Qué necesita?
     - Estado del trámite.
     - Copia de la solicitud o del documento.
     - Saber qué falta.
     - Enviar facturas o comprobante.
     - Confirmar si ya le depositaron.
   - → Transferir a `OPERATIVA_CHICAS`.

**A dónde va:**
- Nuevo / primera vez / cotización / negociación → `GERENCIAL_MAYRA`.
- Existente / estado / archivo / documento / qué falta → `OPERATIVA_CHICAS`.

**Qué recibe la persona:**
- Si va a Mayra: nombre, teléfono, período y confirmación del caso nuevo.
- Si va a Operativa: nombre, teléfono, período, qué documento o gestión necesita y el historial del trámite.

**No debe pedir:** cédula, facturas, cuentas bancarias ni documentos para un caso nuevo. Eso lo ve Mayra. Para un trámite existente, puede pedir el período y qué documento necesita.

---

### 2.3 Facturación electrónica

**Qué debe preguntar el bot:**

1. **RUC o cédula del comprador.**
2. **Nombre o razón social del comprador.**
3. **Detalle** del producto o servicio.
4. **Valor o subtotal.**
5. **Forma de pago.**

Si el cliente ya está registrado, el bot no necesita pedir su propio RUC: lo toma de la ficha.

**A dónde va:** `OPERATIVA_CHICAS`.

**Qué recibe la asistente:**
- Datos completos del comprobante.
- Cliente que solicita.
- Resumen del pedido.
- Enlace al chat.

**Nota:** si quien pide la factura es un **prospecto nuevo**, primero se capturan nombre, negocio y motivo, y se deriva a Mayra según la regla de prospectos.

---

### 2.4 Emisión y renovación de firmas electrónicas

**Qué debe preguntar el bot:**

1. ¿La firma es **con RUC o sin RUC**?
2. ¿Es para **persona natural o empresa**?
3. ¿Qué **vigencia** desea?
   - 1 mes: $15
   - 1 año: $21
   - 2 años: $32
   - 3 años: $47
   - 4 años: $67
   *(Precios con IVA incluido.)*

**Requisitos — Persona natural:**
1. Foto de cédula (anverso y reverso).
2. Selfie sosteniendo la cédula a la altura del mentón.
3. Correo electrónico para descargar el `.p12`.
4. Dirección física exacta y RUC si aplica.
5. Comprobante de pago o transferencia.

**Requisitos — Persona jurídica / representante legal:**
1. Nombramiento vigente del representante legal.
2. RUC de la compañía.
3. Cédula y selfie del representante legal.
4. Correo y dirección.
5. Comprobante de pago.

**A dónde va:** `GERENCIAL_MAYRA` para validar pago y autorizar emisión; se crea una **tarea de alta prioridad** para Mayra. Las asistentes emiten después de la autorización.

**Qué recibe Mayra:**
- Datos del cliente.
- Plan contratado.
- Documentos recibidos.
- Comprobante de pago.
- Tarea con el detalle.

---

### 2.5 Asesoría societaria y laboral (Supercias, IESS, SUT)

**Qué debe preguntar el bot:**

1. ¿Cuál es el tema?
   - Supercias (balances, estados financieros, actas).
   - IESS.
   - SUT / Ministerio del Trabajo.
   - Otro tema laboral.
2. ¿Es para una empresa o persona natural?
3. ¿Qué necesita?
   - Una consulta.
   - Un trámite.
   - Una revisión.
4. ¿Cuál es la empresa/RUC? *(si aplica)*

**A dónde va:** `GERENCIAL_MAYRA`.

**Qué recibe Mayra:**
- Tema.
- Empresa/persona.
- Necesidad concreta.
- Resumen del caso.

**Nota:** si el cliente **ya contrató** el servicio y solo está enviando documentos para un trámite, puede ir a `OPERATIVA_CHICAS`. Si es consulta, cotización o caso nuevo, va a Mayra.

---

### 2.6 Creación o liquidación de SAS

**Qué debe preguntar el bot:**

1. ¿Es **creación** de una nueva SAS o **liquidación/cancelación** de una existente?
2. Si es liquidación: ¿de qué empresa/RUC?
3. Si es creación: ¿quiénes serían los socios y qué actividad tendría la compañía?
4. ¿Tiene documentos básicos (cédulas, nombramientos, estados financieros, RUC)?
5. ¿Para cuándo necesita el trámite?

**A dónde va:** `GERENCIAL_MAYRA` (asesoría directa de la Ing. Mayra Castillo).

**Qué recibe Mayra:**
- Tipo de trámite (creación o liquidación).
- Empresa/RUC si ya existe.
- Socios y actividad (si es creación).
- Documentos disponibles.
- Resumen del caso.

**No debe hacer el bot:** cotizar el trámite, prometer plazos ni dar asesoría societaria detallada. Eso lo evalúa Mayra.

---

## 3. Otros flujos que también atiende el bot

### 3.1 Solicitud de claves (SRI, IESS, SUT, firma)

1. Pide **PIN de 4 dígitos**.
2. Valida el PIN.
3. Si es correcto, entrega usuario (RUC) y contraseña.
4. Si el PIN es incorrecto, cuenta los intentos y bloquea.
5. Si olvidó el PIN, lo deriva a Mayra.

### 3.2 Solicitud de documentos de la Bóveda

1. Identifica la categoría:
   - Declaración IVA
   - Renta
   - ATS
   - ICE
   - Planilla IESS/SUT
   - RUC
   - Nombramiento/escritura
   - Firma `.p12`
2. Pregunta año/mes si no está claro.
3. Si es documento sensible (firma/claves), pide PIN.
4. Envía el PDF real.
5. Si no existe, deriva a Operativa para que lo carguen.

### 3.3 Consulta de saldo y cuentas bancarias

- No pregunta nada si el cliente está registrado.
- Consulta el saldo y muestra las cuentas autorizadas:
  - Banco Pichincha
  - Banco de Loja
  - Cooperativa JEP
  - Efectivo
- Pide enviar el comprobante con referencia.

### 3.4 Promesa de pago

1. Pregunta la fecha.
2. Pregunta el monto (opcional).
3. Registra la promesa.
4. El CRM recuerda el pago.

### 3.5 Cliente nuevo / prospecto

1. Pregunta **solo**: nombre, a qué se dedica y qué necesita.
2. No pide RUC, correo, dirección ni documentos.
3. Guarda el prospecto en el ticket.
4. Deriva a Mayra.

### 3.6 Cliente VIP fuera de horario

- Lo atiende.
- Envía alerta personal a Mayra.
- No hace preguntas extra.

---

## 4. Lo que el bot NO debe preguntar

- No pedir **RUC, correo o dirección** a un prospecto.
- No pedir **claves** por chat sin PIN.
- No pedir **documentos** para una consulta de asesoría.
- No pedir **facturas** para una devolución de IVA (eso lo ve Mayra).
- No pedir **datos que ya están en la ficha** (nombre, RUC, empresas, teléfono).
- No hacer **cuestionarios largos**.
- No cotizar honorarios ni dar precios fuera del tarifario de firmas.
- No dar consejos de evasión ni prometer resultados.

---

## 5. Qué recibe siempre la persona que atiende

Cuando el bot transfiere, el ticket y la alerta incluyen:

- Nombre del cliente.
- Teléfono.
- Motivo resumido.
- Datos que el bot ya recogió.
- Enlace directo al chat en el CRM.
- Estado de "requiere atención humana".

Además, el bot **se pausa** para que la persona pueda responder sin que el bot interrumpa.

---

## 6. Recomendación de configuración

Para que el bot sea consistente, conviene dejar estas preguntas como **flujos guiados** por servicio, no solo a criterio del modelo:

1. Declaraciones SRI → preguntas fijas y derivar a Operativa.
2. Facturación → preguntas fijas y derivar a Operativa.
3. Firmas → flujo guiado con requisitos y tarifario.
4. Devolución IVA → derivar directo a Mayra.
5. Asesoría / creación o liquidación de SAS → derivar directo a Mayra con resumen.

Así el cliente siempre recibe la misma atención y el equipo recibe la información completa.

---

*Guía de configuración del Bot de WhatsApp por servicio.*
