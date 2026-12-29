# GUÍA COMPLETA DEL CRM — Todo lo que hace, para landing page y videos

**Producto:** CRM Contable + Bóveda Digital + Motor de Cartera + Bot de WhatsApp con IA
**Marca de origen:** Estudio Contable y Tributario Mayra Castillo — Loja, Ecuador
**Documento:** fuente maestra para copy de venta, guiones de video y demos
**Última revisión:** diciembre 2026 (basado en código, base de datos y documentación del proyecto)

> Nota: este documento NO contiene contraseñas, claves ni credenciales. Para grabar videos o capturas de la landing usa SIEMPRE datos de demostración (clientes ficticios, claves falsas, teléfonos de prueba).

---

## 1. RESUMEN EN UNA FRASE

Un **CRM contable y tributario hecho para Ecuador** que reúne en una sola plataforma el directorio de clientes y empresas (RUC), el calendario automático de obligaciones SRI/IESS/SUT/Supercias, la Bóveda Digital de documentos, la cartera y cobranza, los informes societarios y un **bot de WhatsApp con IA que atiende 24/7, entrega documentos y claves con PIN, agenda tareas y deriva lo importante a la contadora**.

**Frase de venta:** “El sistema arma el día, avisa, respalda y cobra solo. Tú haces lo que exige criterio: declarar, asesorar y decidir.”

**Alternativas de titular para la landing:**
- “Tu estudio contable en piloto automático”
- “El CRM que sí entiende el calendario tributario del Ecuador”
- “Clientes, tareas, documentos, cartera y WhatsApp: todo en un solo lugar”
- “Deja de perseguir el Excel, el PDF y el mensaje perdido”
- “La oficina contable que nunca duerme”

**Versión corta (30 segundos):**
> “CRM Contable Mayra es el centro de operaciones de tu estudio. Carga tus clientes y sus RUC, y el sistema calcula sus vencimientos según el 9no dígito, crea las tareas cada mañana, las reparte entre tu equipo, te avisa por WhatsApp y push, respalda los documentos en la Bóveda Digital, cobra automáticamente al completar cada servicio y atiende a tus clientes 24/7 con un bot de WhatsApp que envía declaraciones, claves con PIN y registra promesas de pago. Todo lo administrativo queda protegido con roles: tus asistentes trabajan sin ver montos, claves ni cartera.”

---

## 2. PROBLEMA QUE RESUELVE (ANTES vs DESPUÉS)

| Antes (operación manual) | Después (con el CRM) |
|---|---|
| Clientes y RUC en varios Excel, cada uno con fechas distintas | Un solo directorio vivo: dueño + varias empresas, búsqueda instantánea y filtros por régimen y 9no dígito |
| Recordar vencimientos con papelitos, alarmas o memoria | Motor de calendario con 22 obligaciones, regla del 9no dígito, días fijos y traslado a lunes |
| Crear tareas a mano y repartirlas por WhatsApp | Cada día a las 08:00 se crean solas, se asignan en round-robin, con tarea de supervisión para la dueña y resumen matutino por WhatsApp |
| PDFs regados en correo, celular y chats | Bóveda Digital por cliente/RUC, año y categoría, con envío por WhatsApp y correo en un clic |
| Cobrar revisando quién debe y mandando estados de cuenta uno por uno | Cartera automática: al completar la tarea se genera el cargo; cobranza mensual masiva con PDF por WhatsApp; promesas de pago recordadas diariamente |
| WhatsApp saturado, mensajes perdidos y respuestas repetitivas | Centro de WhatsApp con 3 bandejas + bot IA 24/7 que responde, envía documentos, valida PIN, guía firmas electrónicas y deriva a la persona correcta |
| Asistentes con acceso a claves, montos y cartera | Modo ciego por rol: bloqueado en pantalla y bloqueado en el servidor |
| Armar actas, informes y notas de Supercias documento por documento | Módulo Supercias con plan de cuentas precargado, editor, vista previa y los 3 PDFs guardados en la Bóveda |
| Archivos personales de la dueña en el escritorio | “Mis Documentos”: explorador tipo Windows con carpetas, drag & drop, búsqueda inteligente y papelera |

---

## 3. A QUIÉN LE SIRVE

- **Estudios contables y asesorías tributarias en Ecuador** con cartera de clientes personas naturales y jurídicas.
- **Contadores independientes que están creciendo** y ya tienen asistentes.
- **Firmas que atienden regímenes distintos:** MENSUAL, SEMESTRAL, ANUAL, COMPAÑÍAS SUPERCIAS y DEVOLUCIÓN DE IVA 3RA EDAD.
- **Despachos que quieren vender más servicios** (firmas electrónicas, devolución de IVA, asesoría societaria, SAS) sin saturarse de WhatsApp.

**Verticalización:** el sistema está construido alrededor de la normativa ecuatoriana (SRI, IESS, SUT/Ministerio de Trabajo, Superintendencia de Compañías, patente municipal, RUC de 13 dígitos, 9no dígito). Eso es un diferenciador fuerte frente a CRMs genéricos.

---

## 4. MAPA DE MÓDULOS (menú del sistema)

| # | Módulo / Ruta | Para quién | Qué hace |
|---|---|---|---|
| 1 | Login `/login` | Todos | Acceso con usuario y contraseña (sin correo), sesión con rol |
| 2 | Dashboard `/dashboard` | Admin ve todo; asistente ve solo operativo | Dinero, semáforo SRI, tareas, deudores, firmas .p12, cobranza, abonos, directorio rápido |
| 3 | Tareas y Calendario `/tareas` | Todos | Tareas del día, calendario mensual, crear/asignar/completar/cancelar, subir a Bóveda |
| 4 | Directorio Clientes `/clientes` y `/clientes/[id]` | Todos (modo ciego para asistentes) | Directorio + Expediente 360°: ficha, obligaciones, precios, servicios, Bóveda, Contabilidad, Chat |
| 5 | Mis Documentos `/documentos` | Solo ADMIN_MAYRA | Explorador de archivos privado tipo Windows con buscador inteligente |
| 6 | Centro WhatsApp `/whatsapp` | Admin: 3 bandejas; asistente: solo Operativa | Bandejas, chat en tiempo real, adjuntos, notas de voz, bot, simulador, conexión QR |
| 7 | Informes Supercias `/supercias` | Admin | Generador de paquete anual societario (3 PDFs) + plan de cuentas |
| 8 | Configuración `/configuracion` | Solo ADMIN_MAYRA | Usuarios/asistentes, contraseñas, conexión WhatsApp, gestión de tareas del equipo |

**Roles existentes:** `ADMIN_MAYRA` (administradora, ve todo) y `ASISTENTE` (operativo, modo ciego).

---

## 5. DETALLE MÓDULO POR MÓDULO

### 5.1 Login, usuarios y seguridad

- Inicio de sesión con **usuario + contraseña**, sin necesidad de correo.
- Contraseñas cifradas con **bcrypt**; sesión con **JWT** (expiración configurable, 8h por defecto).
- Cada persona tiene su **propio usuario** para saber quién hizo cada cosa.
- La administradora puede:
  - Crear usuarios/asistentes con nombre, teléfono WhatsApp, usuario, contraseña y rol.
  - Editar perfil, activar/desactivar, cambiar contraseña.
  - Eliminar usuarios.
  - Registrar el **teléfono WhatsApp** de cada asistente para alertas y avisos.
- **Notificaciones push (PWA)** por cola:
  - Asistentes → cola `OPERATIVA_CHICAS`.
  - Mayra → cola `GERENCIAL_MAYRA`.
  - Se puede activar desde el menú lateral (“Activar notificaciones”).
- **PWA instalable:** manifest, iconos, service worker, página offline. Funciona como app en celular y escritorio; el celular tiene barra de navegación inferior con todos los módulos.

**Modo ciego operativo (clave de venta y de confianza):**
- Restringido en **frontend y backend** (no solo se oculta: el servidor no devuelve los datos).
- El rol `ASISTENTE` **NO ve**: montos/honorarios, claves SRI/IESS/SUT/Supercias/SERCOP/firma, cartera/saldos, recaudación por banco, fecha de vencimiento de firma, configuración, “Mis Documentos”.
- El asistente **solo ve** la cola `OPERATIVA_CHICAS` del Centro WhatsApp; no ve `GERENCIAL_MAYRA` ni `COBRANZA`.
- Aunque intente modificar valores, el backend rechaza o ignora los campos sensibles.
- La bóveda, ficha, tareas y semáforo sí son operativos para el equipo.

---

### 5.2 Dashboard

#### Vista de la Administradora (Mayra)
1. **Tarjeta de dinero**
   - **Recaudado en el mes** (con desglose por banco al hacer clic).
   - **Cartera pendiente** (total por cobrar).
   - Burbujas por cuenta/banco: **Pichincha, JEP, Loja, Efectivo**.
   - Botón **Registrar abono** (modal: contribuyente, monto, cuenta receptora, referencia).
   - Botón **Disparar cobranza WhatsApp** (envía estados de cuenta a deudores sin esperar al día 1).
2. **Semáforo Tributario SRI**
   - 🟢 **Al día:** declaración/documento del mes ya cargado en la Bóveda.
   - 🟡 **Pendiente:** aún no subido pero dentro del plazo.
   - 🔴 **Vence hoy/mañana o vencido:** plazo cumplido sin respaldo.
   - Cuenta y lista de **quién vence hoy y mañana**, con acceso directo al expediente.
   - Copiar **Clave SRI** en un clic desde la lista.
3. **Tareas Pendientes**
   - Lista con vencimiento, acceso a detalle con adjuntos, botón para completar, cancelar con motivo y subir documento a la Bóveda.
   - Enlace a “Calendario” (vista mensual e historial).
4. **Top Deudores**
   - Top 5 deudores con saldo y botón de **recordatorio por WhatsApp**.
5. **Directorio Rápido**
   - Buscador por nombre o RUC + botón “Agregar nuevo cliente”.
6. **Firmas .p12**
   - Clientes cuya firma electrónica vence en los próximos **30 días** (aviso preventivo).
   - Enviar **tarifario de firmas por WhatsApp** desde el panel.
7. **Flyer / modal de Firma Electrónica**
   - Tarifario oficial, datos de contacto, opción “Copiar texto para cliente” y envío por WhatsApp.
8. **Push de notificaciones**
   - Barra para activar notificaciones del navegador cuando están pendientes.

#### Vista del Asistente
- Sin dinero, sin bancos, sin cartera, sin recaudación.
- Ve **métricas operativas**, semáforo SRI, tareas pendientes, firmas próximas, directorio rápido y notificaciones push de su cola.

---

### 5.3 Tareas y Calendario

**Qué guarda cada tarea:**
- Título, descripción, prioridad (`BAJA`, `MEDIA`, `ALTA`, `URGENTE`), estado (`PENDIENTE`, `EN_PROCESO`, `COMPLETADA`, `CANCELADA`), fecha límite.
- Archivo de entrada y/o comprobante adjunto, motivo de cancelación.
- Cliente/empresa (`taxpayer`), concepto de servicio, **monto del servicio**, etiqueta de servicio, año y mes del período.
- Creada por, asignada a, fecha de completado.

**Acciones disponibles:**
- Ver tareas del **día (HOY)** o **calendario mensual** con historial.
- Buscar tareas/clientes; filtrar por estado (pendientes, completadas, canceladas) y por equipo.
- **Crear tarea manual**: título, descripción, prioridad, fecha límite, cliente (opcional), servicio (opcional), asignar a Mayra / una asistente / **todas las asistentes**, archivo adjunto de entrada.
- **Subir a Bóveda Digital** desde la tarea: título del documento, servicio/etiqueta, archivo (PDF, XML, imagen, Word, ZIP, etc.), categoría, y opción **“Marcar tarea como completada al subir”**.
- **Completar tarea** con comprobante opcional.
- **Cancelar tarea** escribiendo el motivo.
- **Reabrir tarea** desde Configuración (gestión de tareas del equipo).
- Descargar archivos adjuntos.
- Recibir alertas por **push** y **WhatsApp** cuando se le asigna/reasigna una tarea.

**Automatización central — el día se arma solo:**
- Todos los días a las **08:00 (hora Ecuador)** el sistema revisa qué obligaciones vencen **hoy** y:
  1. Crea una tarea por cada obligación que corresponda al contribuyente.
  2. La asigna en **round-robin** entre las asistentes activas.
  3. Crea una **tarea de supervisión para Mayra**.
  4. Envía un **resumen matutino por WhatsApp** a Mayra y a las asistentes (solo lo que le toca a cada una).
- **No duplica:** cada tarea lleva la marca interna `[OBL:CODIGO:AAAA-MM]`; si ya existe, no se vuelve a crear.
- Varias obligaciones el mismo mes (ej. IVA + ATS + IESS) generan **tareas separadas**.
- **Cobro conectado:** si el servicio tiene precio configurado, al completar la tarea o subir el documento se crea **un solo cargo** en la cartera del cliente con clave idempotente (anti-doble-cobro). Si el precio es $0, la tarea se crea pero no cobra.
- Vista previa de cualquier mes/año (`/api/tasks/sri-calendar`) con el catálogo de obligaciones programadas.

**Calendario: regla del 9no dígito (SRI)**

| 9no dígito del RUC | Día de vencimiento |
|---|---|
| 1 | 10 |
| 2 | 12 |
| 3 | 14 |
| 4 | 16 |
| 5 | 18 |
| 6 | 20 |
| 7 | 22 |
| 8 | 24 |
| 9 | 26 |
| 0 | 28 |

Aplica a IVA mensual/semestral, Retenciones F103, ATS mensual/semestral, ICE, Renta PN, Renta Sociedades/RIMPE, etc. Si la fecha cae sábado o domingo, se traslada al **lunes**.

**Catálogo de 22 obligaciones automatizadas:**

| Código | Obligación | Mes(es) | Día |
|---|---|---|---|
| DEV_IVA_MENSUAL | Devolución de IVA 3ra Edad / Discapacidad | Ene–Dic | 5 |
| IESS_MENSUAL | Planillas y aportes IESS | Ene–Dic | 15 |
| IVA_MENSUAL | Declaración IVA mensual (F104) | Ene–Dic | 10–28 (9no dígito) |
| RETENCIONES_MENSUAL | Retenciones en la fuente (F103) | Ene–Dic | 10–28 |
| ATS_MENSUAL | Anexo Transaccional Simplificado (ATS) | Ene–Dic | 10–28 |
| ICE_MENSUAL | Declaración de ICE | Ene–Dic | 10–28 |
| IVA_SEMESTRAL | IVA semestral | Ene y Jul | 10–28 |
| ATS_SEMESTRAL | ATS semestral | Ene y Jul | 10–28 |
| ANEXO_RDEP | Anexo RDEP | Enero | 10–28 |
| ANEXO_GASTOS_PERSONALES | Anexo de Gastos Personales | Febrero | 10–28 |
| RENTA_PN | Renta Personas Naturales | Marzo | 10–28 |
| DECIMO_CUARTO | Décimo cuarto (SUT) | Marzo (Costa) / Agosto (Sierra) | 10 |
| UTILIDADES_SUT | Utilidades SUT | Abril | 10 |
| RENTA_SOCIEDADES | Renta Sociedades / RIMPE Emprendedor | Abril | 10–28 |
| SUPERCIAS_ANUAL | Paquete anual Supercias | Abril | 20 |
| RENTA_RIMPE_POPULAR | Renta RIMPE Negocio Popular | Mayo | 10–28 |
| ANEXOS_SOCIETARIOS_MAYO | REBEFICS / Partícipes y Dividendos ADI | Mayo | 10–28 |
| ANEXO_PATRIMONIAL | Declaración patrimonial | Mayo | 10–28 |
| PATENTE_MUNICIPAL | Patente municipal | Mayo | 15 |
| PROYECCION_RENTA_S1 | Proyección de Renta (Semestre I) | Mayo | 15 |
| PROYECCION_RENTA_S2 | Proyección de Renta (Semestre II) | Octubre | 15 |
| DECIMO_TERCERO | Décimo tercero y cierre anual (SUT) | Diciembre | 15 |

> La obligación se activa según las **casillas y clasificadores** del contribuyente (régimen, checkIva, checkAnexo, checkIess, tipoRenta, región, etc.), no por adivinar texto libre.

---

### 5.4 Directorio de Clientes y Expediente 360°

**Estructura de datos (dos niveles):**
```
Cliente dueño (persona que paga: nombre, WhatsApp, email, PIN, VIP, notas)
   └── Empresa / RUC (una o varias: razón social, RUC, régimen, claves, obligaciones, precios)
          ├── Servicios y honorarios
          ├── Tareas
          ├── Documentos (Bóveda)
          ├── Cartera (cargos y abonos)
          └── Registros Supercias / Devolución IVA
```
Un gerente puede tener su RUC personal y 2 empresas → es **un solo cliente dueño** con **tres empresas/RUC**. Se puede ver cada RUC por separado o el consolidado.

**Datos del cliente dueño:**
- Nombre completo, WhatsApp (único), correo, PIN de seguridad de 4 dígitos, si ya recibió el PIN, marca **VIP** (atención prioritaria), notas internas, consentimiento de datos.

**Datos por empresa/RUC:**
- Razón social, RUC (13 dígitos), fecha de declaración (calculada), 9no dígito, régimen: `MENSUAL`, `SEMESTRAL`, `ANUAL`, `COMPANIA_SUPERCIAS`, `DEVOLUCION_IVA_3RA_EDAD`, `INACTIVO_CERRADO`.
- Email del contribuyente.
- **Claves y accesos:** clave SRI, clave y archivo de firma `.p12`, vencimiento de firma, última declaración, clave Salar, SUT, IESS, Supercias, expediente Supercias, SERCOP.
- **13 casillas de obligaciones** con detalle libre: DECLA, IVA, ICE, ANEXO, IESS, SUT, SALAR, SUPERCIAS, PATENTE, RETENCIONES, GASTOS PERS., REBEFICS/ADI, PATRIMONIAL.
- **Clasificadores:** Tipo de Renta (Persona Natural, Sociedad, RIMPE Emprendedor, RIMPE Popular), Frecuencia ATS (mensual/semestral/no aplica), Región (Sierra/Costa para décimo cuarto).
- **Monto por obligación:** precios independientes por cliente para cada uno de los códigos de obligación (JSON `servicePrices`). No hay tarifa global obligatoria: cada cliente puede pagar distinto.
- Servicios manuales adicionales (ej. Firma Electrónica) con concepto, monto y frecuencia.
- Frecuencia de facturación, monto, si aplica IVA, % de comisión de devolución de IVA (por defecto 10%).
- **Los servicios nacen solos de las casillas:** marcar IESS crea “Planillas IESS”; desmarcar lo quita (los servicios manuales se conservan).
- Datos societarios permanentes de Supercias (objeto social, constitución, expediente, socios, presidente, secretario).

**Pantalla Directorio (`/clientes`):**
- Buscador en vivo por dueño, teléfono, razón social o RUC.
- Pestañas/filtros por régimen (Mensuales, Semestrales, Anuales, Supercias, Devolución IVA 3ra edad).
- Filtro por 9no dígito (10, 12, 14… 28).
- Vista en tarjetas y/o tabla densa.
- **Semáforo por empresa** en cada fila/tarjeta.
- **Claves rápidas en 1 clic** con botón copiar (SRI, IESS, Firma) y toast “¡Clave copiada!”.
- Badges de obligaciones del cliente.
- Botón eliminar cliente con **doble confirmación** escribiendo el nombre (solo admin).
- Crear/editar cliente completo y agregar empresas/RUC.

**Expediente 360 (`/clientes/[id]`):**
- Selector de empresas del dueño + vista consolidada.
- **Pestaña Ficha Técnica:** datos fiscales, obligaciones, tipo de renta, frecuencia ATS, región, precios por obligación, servicios, honorario total, condiciones de cobro y cartera, notas del titular, editar expediente completo, PIN, VIP.
- **Pestaña Bóveda Digital:** buscador inteligente por nombre/tipo/razón social/RUC, tabla de documentos con categoría, período, fecha de subida, acciones (descargar, enviar por correo, enviar por WhatsApp, eliminar), subir documento con categoría/título/año/mes/archivo.
- **Pestaña Contabilidad (solo admin):** cuenta corriente unificada, movimientos (fecha, tipo, concepto, banco, monto), registrar abono, agregar cargo manual, editar/eliminar cargos, enviar estado de cuenta PDF por correo o WhatsApp, comisión de devolución IVA, desglose de cobros y servicios (+1, editar cargo).
- **Pestaña Chat WhatsApp:** historial de conversaciones del cliente, refrescar mensajes, ir al chat.
- Buscador dentro del expediente/bóveda.
- Acciones rápidas: copiar claves, subir documento, registrar pago, editar servicios, editar cartera.

---

### 5.5 Bóveda Digital

- Guarda los documentos de cada cliente/empresa organizados por **año, mes y categoría**.
- **12 categorías:** Declaración IVA, Declaración Renta, Anexo ATS, Declaración ICE, Supercias/Estados Financieros, Certificado RUC, Nombramiento/Escritura, Planilla IESS/SUT, Factura emitida, Proyección Renta, Firma Electrónica `.p12`, Otro documento.
- Cada archivo registra: título, categoría, año, mes, tipo de archivo, URL/path en BunnyCDN, quién lo subió, tarea vinculada, etiqueta de servicio y si se envió por WhatsApp.
- **Subida** multipart (hasta 50 MB) con almacenamiento principal en **Bunny.net** (zona `mayracrm`) y respaldo local.
- **Descarga** autenticada.
- **Enviar por WhatsApp** al cliente (adjunto real) o **por correo** con plantilla institucional HTML y nota opcional.
- **Eliminar** documento.
- **Guardar archivos del chat en la Bóveda:** desde el Centro WhatsApp se pueden seleccionar imágenes/documentos recibidos (lote), asignar empresa, título, categoría, año y mes, y guardarlos directo en la Bóveda.
- La Bóveda es la fuente de verdad para:
  - El **semáforo tributario** (si existe documento del mes en la categoría correspondiente).
  - El **bot**, que envía PDFs reales al cliente cuando los pide.
  - La generación de **Supercias** (guarda los 3 PDFs en la Bóveda).
  - El cierre de tareas (subir archivo vinculado).

---

### 5.6 Mis Documentos (solo Administradora)

Un **explorador de archivos privado estilo Windows** dentro del CRM, separado de la Bóveda:

- **Carpetas y subcarpetas libres** (árbol expandible en panel lateral).
- **Acceso rápido / vistas inteligentes:** Inicio, Imágenes, Documentos, Recientes (últimos 30 días), Papelera.
- **Migas de pan** (breadcrumbs) siempre visibles.
- **Vista de iconos grandes o lista** (recuerda preferencia).
- **Carpetas:** icono amarillo, contador de elementos, doble clic entra, clic derecho abre menú.
- **Archivos:** miniatura real para imágenes; iconos de color por tipo (PDF rojo, Word azul, Excel verde, ZIP gris, etc.), nombre, tamaño y fecha.
- **Selección múltiple** con Ctrl+clic y Shift+clic.
- **Menú contextual:** Abrir, Descargar, Renombrar, Mover a…, Eliminar.
- **Drag & drop:**
  - Soltar archivos en la carpeta actual para subirlos.
  - Soltar archivos sobre una carpeta para subirlos allí.
  - Arrastrar archivo/carpeta sobre otra carpeta para moverlo.
  - Overlay “Suelta para subir”.
- **Subida múltiple** hasta 20 archivos por lote, 50 MB por archivo.
- **Tipos permitidos:** imágenes (jpeg/png/webp/gif), PDF, Word, Excel, CSV, TXT, ZIP, RAR; ejecutables rechazados.
- **Buscador inteligente:** ignora mayúsculas, tildes y signos; multi-palabra en cualquier orden; tolerancia a 1 error de tipeo (fuzzy); sinónimos de extensión (foto→imagen, excel→xls/xlsx/csv); prioriza coincidencias; sugerencias y recientes al enfocar.
- **Filtros:** tipo, fecha (7 días, 30 días, este año), orden (nombre, reciente, antiguo, tamaño).
- **Papelera:** soft delete, restaurar, eliminar definitivamente, vaciar papelera (borra también archivo físico).
- **Previsualización** de imágenes/PDF y descarga autenticada.
- **Reflejo real en Bunny.net:** `mis-documentos/{Carpeta}/{Subcarpeta}/{archivo}`, con marcador `.keep` para que las carpetas vacías también se vean en Bunny; papelera en `mis-documentos/_Papelera/`.
- **Privacidad:** cada usuario solo ve sus propios archivos; el módulo es solo para `ADMIN_MAYRA`.
- Responsive: en móvil el árbol es un drawer y se sube con botón.

---

### 5.7 Contabilidad y Cartera (Motor de cobranza)

**Tipos de movimiento:**
- `CARGO_AUTOMATICO`: generado al completar una tarea/servicio con precio.
- `CARGO_MANUAL`: cargos adicionales con concepto, monto, fecha y período; pueden ser recurrentes (mensual, semestral, anual).
- `CARGO_COMISION_DEV`: comisión por trámite de devolución de IVA.
- `ABONO_PAGO`: pagos recibidos indicando banco/cuenta.
- `DESCUENTO_CRUCE`: cruce/descuento de cuentas.

**Cuentas/bancos:** Banco Pichincha, Banco de Loja, Cooperativa JEP, Efectivo, Cruce de cuentas, No aplica.

**Funcionalidades:**
- **Saldo = cargos − abonos.** Se ve por cliente, por empresa/RUC y consolidado.
- **Anti-doble-cobro:** clave única por contribuyente + período + tipo (`SVC-<taxpayerId>-<OBLIGACION>-<YYYY-MM>` / restricción única en BD). Subir el mismo documento dos veces no cobra dos veces.
- **Cobro automático al completar:** al completar una tarea o subir el documento con `taskId`, se crea el cargo con el monto del servicio (si tiene precio). No hay que pasar nada a Excel.
- **Registrar abono** desde Dashboard o desde la ficha del cliente (monto, banco/cuenta, concepto, referencia).
- **Cargos manuales** editables y eliminables; cargos recurrentes con recordatorio.
- **+1 servicio realizado:** permite registrar un cobro adicional de un servicio desde la ficha, con desglose de honorarios.
- **Estado de cuenta PDF profesional** (pdfmake, vectorial): encabezado institucional, datos del cliente, sección de cargos/servicios, sección de abonos/pagos, resumen final, saldo a pagar y cuentas de transferencia; incluye detalle de comisión de devolución IVA (valor sobre el que se trabajó y % aplicado).
  - Descargar, **enviar por correo** y **enviar por WhatsApp** (PDF adjunto) desde la ficha.
- **Cobranza mensual automática:** días **1 al 5** de cada mes a las **09:00**, calcula el saldo real de cada cliente y envía su estado de cuenta por WhatsApp (o correo si no tiene teléfono real) a todo cliente con saldo > $0.
- **Disparador manual de cobranza** desde el Dashboard (“Disparar cobranza WhatsApp”).
- **Cola anti-baneo:** los envíos masivos se encolan y salen uno por uno, lunes a sábado de 08:30 a 19:00 (hora Ecuador), con pausa aleatoria de 25–55 segundos, presencia “escribiendo…” y reintentos/recuperación de trabajos caídos.
- **Promesas de pago:** el cliente puede prometer pago por WhatsApp (fecha y monto opcional) o registrarlo el equipo; el sistema recuerda **todos los días 09:00** las promesas que vencen hoy/mañana y marca vencidas las atrasadas.
- **Recordatorios de cargos recurrentes:** todos los días **09:05** revisa cargos manuales recurrentes con fecha cumplida, crea una tarea recordatoria para Mayra y avanza la siguiente fecha (mensual/semestral/anual).
- **Devolución de IVA (3ra edad/discapacidad):**
  - Registro por período/año con **valor solicitado**, **% de comisión configurable por cliente** (por defecto 10%) y comisión total calculada.
  - Historial de devoluciones por contribuyente; se carga a la cartera como comisión.
  - **Modo ciego:** las asistentes no ven estos montos ni comisiones; el bot deriva el tema a Mayra.
- **Top deudores**, contador de deudores, promesas del día y actualización de estado de promesa vía API.
- **Facturación automática:** el cobro principal ocurre al completar el servicio (9no dígito / +1). Existe configuración de tarifa por defecto (API de settings) que se puede aplicar solo a códigos que el cliente aún no tiene, sin sobrescribir precios existentes.

---

### 5.8 Centro WhatsApp (bandeja omnicanal)

**Tres bandejas:**
1. **Operativa (Chicas)** `OPERATIVA_CHICAS` → asistentes.
2. **Gerencial (Mayra)** `GERENCIAL_MAYRA` → Mayra.
3. **Cobranza** `COBRANZA` → Mayra/cobranza.

**Interfaz:**
- Lista de chats con búsqueda y opción de iniciar chat; conversaciones en tiempo real vía **Socket.io** (sin recargar).
- Hilo de mensajes con tres orígenes: cliente, bot y humano; soporte de **texto, imagen, video, documento y audio**.
- Ficha lateral del contribuyente (“Ver Ficha del Contribuyente”) y resumen del chat generado por IA (`aiSummary`).
- Marca de **requiere atención humana** cuando el cliente espera respuesta o el bot no puede resolver.
- **Adjuntar PDF/imagen/documento** desde la Bóveda o desde el dispositivo con un clic.
- **Enviar notas de voz** grabadas desde el CRM.
- **Guardar archivos recibidos en la Bóveda** (imagen/video/documento) en lote, con empresa, título, categoría, año y mes.
- **Pausar/reactivar el bot** por ticket (toggle).
- **Simulador de mensajes entrantes** (solo admin) para probar flujos sin WhatsApp real.
- **Estado y control de la instancia de WhatsApp (Evolution API):** conectado/desconectado, regenerar **código QR**, desconectar, reiniciar, estado de la cola de salida, estadísticas.
- **Toasts** de nuevos mensajes/alertas en toda la app.
- **Push:** solo suena en el dispositivo correcto; si el usuario ya tiene ese chat abierto y visible, no se envía push (evita ruido).

---

### 5.9 Bot de WhatsApp con IA (el “empleado” 24/7)

**Tecnología:**
- WhatsApp vía **Evolution API** (Baileys) con webhook seguro.
- Modelo de lenguaje **DeepSeek** (comprensión, decisión y uso de herramientas).
- **Gemini 2.0 Flash** multimodal para transcribir audios y hacer OCR/clasificación de imágenes; fallback a Groq Whisper / OpenAI Whisper.
- Reglas deterministas para seguridad y datos exactos (PIN, credenciales, vínculo de números, consultas a BD).
- **Debounce de ráfagas:** espera 3.5 s (12 s si solo hay saludo) para juntar “Hola” + “necesito mi declaración” en una sola respuesta.
- **Memoria deslizante:** últimos 10 mensajes + resumen acumulado de lo anterior.
- **Burbujas humanas:** divide respuestas largas en hasta 3 mensajes con pausas de ~0.9–1.7 s.
- Tono: español ecuatoriano cordial, 1 emoji moderado, viñetas `•`, máximo 3–4 líneas por mensaje, una pregunta a la vez.

**Herramientas que puede ejecutar el bot:**
`reset_active_flow`, `lookup_client_identity`, `link_client_with_pin`, `save_prospect_info`, `verify_security_pin`, `get_client_credentials`, `send_client_document`, `list_client_documents`, `get_account_balance_and_banks`, `register_payment_promise`, `save_firma_electronica_step`, `transfer_to_human`.

**Flujos y comportamiento:**
1. **Cliente registrado:** lo reconoce por su número y lo saluda por nombre; no le pregunta datos que ya están en la ficha.
2. **Número nuevo que dice ser cliente:** pide RUC/cédula o razón social, busca coincidencias, muestra nombre enmascarado, confirma identidad y aplica política de PIN/vínculo; si hay riesgo, deriva a Mayra (“Vínculo por confirmar”).
3. **Prospecto nuevo:** se presenta, pregunta solo **nombre, a qué se dedica y qué necesita** (no pide RUC, correo ni dirección), guarda el prospecto en el ticket y lo transfiere a **Mayra**. No crea ficha en el Directorio.
4. **Declaraciones SRI (IVA, Renta, Retenciones, ATS):** pregunta tipo, empresa (si tiene varias), período y si es nueva o corrección; deriva a **Operativa** con resumen.
5. **Facturación electrónica:** pide RUC/cédula del comprador, nombre/razón social, detalle, valor/subtotal y forma de pago; deriva a **Operativa**.
6. **Bóveda / documentos:** identifica categoría y período (entiende “la última”, “la del mes pasado”, “la anterior”, año actual/pasado), lista hasta 5 documentos recientes si hay duda, envía el **PDF real** (no links). Si no existe, ofrece alternativas; si el cliente insiste 2 veces por el mismo faltante, lo pasa a Operativa. Documentos sensibles (firma/claves) exigen PIN.
7. **Claves SRI/IESS/SUT/firma:** exige **PIN de 4 dígitos**; PIN correcto abre ventana segura de **15 minutos**; entrega usuario (RUC) y contraseña solo del titular del número; PIN incorrecto: máximo **5 intentos** → bloqueo **15 minutos**; PIN olvidado: nunca lo inventa ni revela, deriva a Mayra.
8. **PIN de seguridad del cliente:** se genera aleatorio y fuerte (rechaza 0000, 1111, últimos 4 del teléfono); se entrega automáticamente **una sola vez** por WhatsApp con instrucciones; si Mayra lo cambia, queda pendiente de entrega y sale en el siguiente mensaje. El PIN no se muestra a la IA ni en herramientas.
9. **Saldo y cuentas bancarias:** consulta el saldo del titular autenticado e indica las cuentas oficiales (**Banco Pichincha, Banco de Loja, Cooperativa JEP, Efectivo**); jamás menciona otros bancos ni números inventados; pide comprobante con referencia.
10. **Promesa de pago:** detecta “pago el viernes”, “le deposito el 15”, etc.; registra fecha y monto opcional en `PaymentPromise`.
11. **Firma electrónica (emisión/renovación):** flujo guiado con tarifario oficial:
    - 1 mes $15 · 1 año $21 · 2 años $32 · 3 años $47 · 4 años $67 (IVA incluido).
    - Pregunta con RUC o sin RUC, persona natural o empresa, vigencia.
    - Requisitos persona natural: cédula anverso/reverso, selfie con cédula a la altura del mentón, correo, dirección y RUC si aplica, comprobante de pago.
    - Requisitos persona jurídica: nombramiento vigente del representante legal, RUC de la compañía, cédula y selfie, correo, dirección, comprobante.
    - Registra cada paso; al completar **pausa el chat**, crea **tarea de alta prioridad para Mayra** para validar pago y autorizar emisión; avisa a Mayra y asistentes.
    - Si el cliente no desea renovar, cierra con cordialidad y recuerda enviar el nuevo `.p12` si renueva por fuera.
    - **Avisos preventivos automáticos:** 30 días y 5 días antes del vencimiento de la firma `.p12`.
12. **Devolución de IVA 3ra edad/discapacidad:** caso nuevo, primera vez, cotización o negociación → **Mayra**; trámite existente (estado, archivo, qué falta, comprobante) → **Operativa**.
13. **Asesoría societaria/laboral (Supercias, IESS, SUT):** pregunta tema, empresa/persona y necesidad (consulta/trámite/revisión) → **Mayra**.
14. **Creación o liquidación de SAS:** pregunta tipo de trámite, socios/actividad, documentos y plazo → **Mayra**.
15. **Cliente VIP fuera de horario** (antes de 08:00 o después de 19:00): lo atiende y envía alerta personal a Mayra por WhatsApp. También aclara que la atención humana será el siguiente día laborable si es de noche/madrugada.
16. **Cliente molesto/insultos:** empatía máxima y transferencia urgente a Mayra.
17. **Temas prohibidos:** no cotiza honorarios generales (solo tarifario de firmas), no da consejos de evasión, no cotiza asesorías ni plazos, no atiende temas ajenos (apostillas, visas), responde en inglés y deriva a Mayra si es necesario, tolera ortografía rota y abreviaturas.
18. **Multimedia:** transcribe notas de voz, hace OCR/clasificación de imágenes (cédula, comprobante), sube el medio a Bunny y lo asocia al ticket; guarda en Bóveda cuando corresponde.
19. **Pausa humana:** si alguien del equipo responde desde el CRM o desde el celular, el bot se calla; se reactiva solo tras **1 hora sin actividad humana** (revisión cada 15 min). Mientras está pausado, los mensajes del cliente se guardan y el ticket se marca “requiere atención humana”.
20. **Si la IA falla:** no se pierde el mensaje; se crea el ticket y se deriva a una persona.
21. **Equipo interno:** los números de Mayra/asistentes no entran al bot de clientes. Si **Mayra** escribe o envía una **nota de voz**, el sistema la interpreta con IA y **crea la tarea**: extrae título, descripción, prioridad, asistente, fecha relativa, cliente, servicio y monto; si faltan datos pregunta por WhatsApp (elige cliente entre candidatos numerados o “ninguno” si es interna, y pide el monto si es servicio nuevo); al final confirma. Los avisos al equipo salen por **push + WhatsApp** con enlace directo al CRM.

**Seguridad del bot (argumento de venta):**
- PIN aleatorio, ventana de 15 min, bloqueo por intentos, PIN nunca revelado.
- Credenciales enmascaradas (`****`) en el historial, en el resumen y nunca enviadas a la IA; el cliente sí las recibe completas.
- Webhook con **secreto obligatorio** en producción (si falta, rechaza todo: falla cerrado).
- Comandos de prueba (`/reset`, `/simular_nuevo`, `/simular_cliente`) restringidos al equipo interno/allowlist.
- Escudo anti-eco (no se responde a sí mismo), deduplicación de mensajes por ID, solo entrega información del número vinculado a la ficha, nunca mezcla clientes.
- Base de conocimiento oficial con reglas de negocio, bancos autorizados, precios de firmas, dirección y límites.

**Datos del estudio (para respuestas del bot y pie de landing):**
- Estudio Contable y Tributario **Mayra Castillo** — Ing. Mayra Castillo, Loja, Ecuador.
- Oficina: Calle Juan José Peña entre 10 de Agosto y José Antonio Eguiguren, Loja.
- WhatsApp oficial: **099 627 4187**.
- Correo institucional: `email@ingmayracastillo.com`.
- Dominio de producción: `crm.ingmayracastillo.com`.

---

### 5.10 Informes Supercias (módulo societario)

**Objetivo:** generar el paquete anual de una compañía para la Superintendencia de Compañías de forma guiada.

- **Plan de cuentas precargado** desde el plan contable de Mayra (Excel): código, nombre, tipo (agrupador/movimiento), grupo (Activo, Pasivo, Patrimonio, Ingresos, Costos y Gastos), nivel, padre, si permite débito/crédito, orden, activo. Búsqueda de cuentas y carga automática al primer arranque.
- **Datos permanentes de la compañía** por RUC (se reutilizan cada año): objeto social, fecha y ciudad de constitución, expediente, dirección, ciudad, provincia, presidente, secretario, socios.
- **Registro anual (`SuperciasRecord`)** por empresa + año (único), con snapshot de todos los datos usados, estado `BORRADOR`, para revisar o regenerar.
- **Editor en 3 pestañas:**
  1. **Informe de Gerente:** razón social, RUC, ciudad/provincia, dirección, gerente/representante legal, tipo de resultado (utilidad/pérdida), monto, capital, bancos, objeto social, fecha de constitución, expediente.
  2. **Notas a los Estados Financieros:** selección de cuentas del plan (con búsqueda), título de la nota, detalle, valor, nota explicativa; contador que firma; vista previa dinámica.
  3. **Acta de Asamblea:** tipo de acta (aprobación anual / disolución), fecha, hora inicio/cierre, ciudad/provincia, dirección, presidente, secretario, socios (nombre, cédula, % participación, capital suscrito, nº acciones), agenda, resoluciones, cuerpo del acta editable; botón para volver a cargar plantilla con datos actuales.
- **Vista previa** por pestaña, con opción de abrir editor grande y refrescar.
- **Generar y guardar los 3 PDFs en la Bóveda del cliente:** Acta de Junta, Informe de Gerente y Notas a los EEFF.
- **Recordatorio automático** de obligación Supercias en **abril (día 20)**.
- **Campaña de Proyección de Renta:** envío masivo semestral (15 de mayo y 15 de octubre, 09:10) por WhatsApp (cola anti-baneo) o correo si el teléfono es `PENDING_`.

---

### 5.11 Configuración (solo Administradora)

- **Usuarios/Asistentes:** crear, editar, eliminar; nombre, WhatsApp (para alertas y traspaso del bot), usuario, contraseña, rol; cambio de contraseña.
- **Conexión WhatsApp Evolution API:** estado actual, actualizar, escanear QR para vincular, regenerar QR, desconectar, reiniciar, probar/reiniciar instancia.
- **Gestión de Tareas Operativas:** vista adicional de tareas por día/calendario para administración, crear tareas para ella o asistentes, ver adjuntos, cancelar con motivo, **reabrir tarea**.
- **Tarifario por defecto (API):** guardar precios por defecto por código de obligación y aplicarlos solo a clientes que aún no tienen precio (no sobrescribe).
- **Tarifario de firmas:** flyer/tarifario configurable y envío por WhatsApp desde el dashboard.

---

## 6. TABLA MAESTRA DE AUTOMATIZACIONES

Zona horaria: **America/Guayaquil (hora Ecuador)**.

| Cuándo | Qué ejecuta | Resultado |
|---|---|---|
| Diario **08:00** | `SriTaskCronService.generateDailySriTasks` | Crea tareas de obligaciones que vencen hoy, round-robin a asistentes, tarea de supervisión para Mayra y resumen matutino por WhatsApp |
| Diario **08:00** | `BillingCron.checkFirmaExpiry` | Avisos preventivos de firma `.p12` a 30 días y 5 días (encola WhatsApp; modo email si `PENDING_`) |
| Días **1 al 5, 09:00** | `BillingCron.executeCollectionRun` | Cobranza mensual: PDF de estado de cuenta por WhatsApp a deudores > $0 (o correo) |
| Diario **09:00** | `BillingCron.executePromiseReminders` | Recordatorio de promesas de pago que vencen hoy/mañana; marca vencidas |
| Diario **09:05** | `BillingCron.executeRecurringChargeReminders` | Recordatorio de cargos recurrentes → tarea para Mayra, avanza fecha siguiente |
| Cada **15 min** | `BillingCron.reactivatePausedBots` | Reactiva el bot en tickets pausados con > 60 min sin actividad humana |
| **15 mayo, 09:10** | `executeRentaProjectionsCampaign('I')` | Campaña de Proyección de Renta Semestre I por WhatsApp/correo |
| **15 octubre, 09:10** | `executeRentaProjectionsCampaign('II')` | Campaña de Proyección de Renta Semestre II |
| Al **completar tarea / subir documento** | `ServiceBillingService.chargeCompletedTask` | Crea cargo en cartera (idempotente, sin doble cobro) si el servicio tiene precio |
| Al **completar firma electrónica** | Bot + tarea | Pausa el bot, crea tarea de alta prioridad para Mayra y avisa al equipo |
| Al **fallar la IA del bot** | Orquestador | Crea ticket y deriva a persona (no se pierde el mensaje) |
| Al **crear/asignar tarea** | `TaskNotificationService` | Push al asignado + WhatsApp + evento en tiempo real |
| Al **llegar mensaje WhatsApp** | Webhook + Orquestador | Ticket en tiempo real, push a la cola correcta, alerta WhatsApp al equipo, toast en el CRM |
| Envíos masivos | `OutboundQueueService` | Cola persistente anti-baneo: lun–sáb 08:30–19:00, 1 trabajo a la vez, pausa 25–55 s, recuperación de atascados |

---

## 7. STACK TÉCNICO E INTEGRACIONES

**Backend**
- Node.js + Express + TypeScript
- Prisma ORM + MySQL
- Socket.io (tiempo real)
- node-cron (8 jobs programados)
- pdfmake (estados de cuenta y PDFs)
- nodemailer (correo institucional SMTP)
- web-push (notificaciones push VAPID)
- multer (subidas), xlsx (importación Excel), bcryptjs + jsonwebtoken

**Frontend**
- Next.js 14 (App Router) + React + TypeScript
- TailwindCSS
- lucide-react (iconos)
- PWA: manifest, service worker, página offline, iconos, instalable, barra móvil
- Sin librerías pesadas de estado (useState/useCallback), carga rápida

**Servicios externos**
- **Bunny.net** (almacenamiento CDN, zona `mayracrm`; Bóveda, Mis Documentos, media de chat, PDFs)
- **Evolution API** (WhatsApp Baileys; QR, webhook, texto, media, audio PTT)
- **DeepSeek API** (bot conversacional con function calling)
- **Gemini 2.0 Flash** (transcripción de audio + OCR de imágenes), fallback Groq Whisper / OpenAI Whisper
- **SMTP institucional** (entrega de documentos, estados de cuenta, fallback de avisos)

**Operación / despliegue**
- Monorepo con scripts (`npm run dev`, `build`, `install:all`)
- PM2 (`ecosystem.config.js`), VPS Ubuntu/Nginx, Dockerfile y docker-compose
- Scripts de deploy, backup, restauración, monitoreo y cron de respaldo
- Suite QA: pruebas adversariales del bot, property-based tests, e2e webhook, evaluación LLM, auditorías de calendario/cartera
- Migración desde Excel: clientes, contribuyentes, casillas y servicios (181 clientes migrados en la implementación real)

---

## 8. SEGURIDAD Y PRIVACIDAD (sección fuerte para la landing)

- **Dos roles con separación real** (no solo visual): `ADMIN_MAYRA` y `ASISTENTE`.
- **Modo ciego operativo:** asistentes sin acceso a montos, claves, cartera ni configuración (backend omite campos sensibles).
- **JWT + bcrypt**, sesiones con expiración, contraseñas nunca en texto plano.
- **PIN de 4 dígitos** para claves y firma `.p12`; ventana de 15 min, bloqueo tras 5 intentos, PIN fuerte aleatorio, entrega única por WhatsApp.
- **Credenciales enmascaradas** en historial del CRM y ocultas al modelo de IA.
- **Webhook protegido con secreto** en producción; comandos internos de prueba restringidos.
- **Datos aislados por usuario** en Mis Documentos; descargas autenticadas; validación de MIME y nombres; límite 50 MB.
- **Cumplimiento de límites:** el bot no entrega datos de otros clientes, no comparte claves sin PIN, no inventa precios ni bancos, no da consejos de evasión.
- **Cada acción queda registrada:** quién subió cada documento, quién creó/cerró cada tarea, quién registró cada cargo/abono, quién respondió cada chat.
- **Respaldo y continuidad:** almacenamiento CDN + fallback local, backups automáticos, cola persistente que recupera envíos caídos.

---

## 9. QUÉ NO HACE (transparencia — importante para no prometer de más)

- **No presenta declaraciones ante el SRI/IESS/SUT/Supercias.** Esos portales exigen la clave del contribuyente y criterio humano. El CRM automatiza todo lo que rodea a la presentación: cálculo de fecha, creación/asignación de tarea, avisos, respaldo del PDF, cobro, entrega de documentos y comunicación.
- **No reemplaza a la contadora** en asesorías, negociación de deudas, casos especiales ni cotizaciones.
- **El bot no crea fichas de clientes** por sí solo: capta prospectos y los deriva a Mayra.
- **No cotiza honorarios generales** en texto libre; solo presenta el tarifario oficial de firmas electrónicas.
- **No es un ERP de facturación:** no emite comprobantes electrónicos ni contabilidad general; gestiona el CRM, la bóveda, la cartera y el acompañamiento.
- **Depende de que el servidor esté encendido** para crons, bot y avisos.
- **Requiere datos mínimos para funcionar bien:** teléfonos reales (no `PENDING_`), precios por servicio configurados, Bóveda cargada y teléfonos del equipo en Configuración.

**Notas internas de precisión (no ponerlas como promesa en la landing):**
- Algunas fechas del catálogo son **recordatorios internos** y no el plazo legal exacto (Supercias 20 vs 30 abril; utilidades 10 vs pago 15; décimos 10/15 vs plazos legales; devolución IVA día 5 sin plazo único).
- La auditoría de diciembre 2026 detectó ajustes pendientes: RDEP (21 ene–7 feb), REBEFICS (febrero), Patente Loja (30 mayo), regla de fin de mes del SRI, separar RIMPE Emprendedor PN/Sociedad y completar región de clientes. No prometer “calendario legal perfecto” hasta cerrarlos; vender “calendario inteligente configurable con recordatorios automáticos”.
- La facturación automática masiva del día 1 está desactivada: el cobro se genera al completar el servicio (o con +1). No prometer “facturación automática día 1”.
- El flujo de PIN para números nuevos (validación solo por RUC) tiene un riesgo de suplantación señalado en `docs/29_FLUJO_PIN_CLIENTES.md`; se recomendó evaluar aprobación de Mayra. Revisar antes de vender “seguridad total” en ese punto.

---

## 10. IDENTIDAD VISUAL PARA LA LANDING

Tomado de `DESIGN.md`:

- **Tipo:** CRM / Sistema de Gestión Contable, Bóveda Digital Tributaria y Motor de Cartera.
- **Tono:** profesional, sobrio, denso, orientado a datos numéricos y tributarios ecuatorianos (RUC, SRI, IESS, Supercias).
- **Estilo:** glassmorphism suave: fondo degradado claro, tarjetas blancas semitransparentes con `backdrop-blur`, bordes suaves, `rounded-2xl`/`3xl`.

| Token | Hex | Uso |
|---|---|---|
| mayra-blue (primario) | `#1E80C1` | Botones primarios, enlaces activos, acentos |
| mayra-navy (oscuro) | `#1E2A3C` | Títulos, navegación activa, botones oscuros |
| fondo inicio | `#EEF3FA` | Degradado de fondo |
| fondo fin | `#E2EAF6` | Degradado de fondo |
| éxito | `#10B981` | Al día / saldo $0 |
| advertencia | `#F59E0B` | Pendiente |
| peligro | `#EF4444` | Vence hoy/mañana, morosos |

- **Tipografía:** `Inter`, títulos `extrabold` 24px, secciones 18px bold, cuerpo 14px semibold, etiquetas 12px, datos técnicos/RUC/claves en `font-mono`.
- **Radios:** tarjetas 16–24px; botones/inputs 8–12px; badges tipo píldora.
- **Recursos disponibles en el proyecto:** `Logo.jpg`, `logo-cuadrado.png`, iconos PWA (`icon-192.png`, `icon-512.png`, `favicon`), capturas reales del sistema (grabar con datos demo).
- **Contacto oficial:** Estudio Contable y Tributario Mayra Castillo, Loja, Ecuador · WhatsApp **099 627 4187** · `email@ingmayracastillo.com` · `crm.ingmayracastillo.com`.

---

## 11. COPYS SUGERIDOS PARA LA LANDING

### Hero
**H1 (opciones):**
- “Tu estudio contable, en piloto automático.”
- “El CRM que arma tu día, respalda tus documentos y cobra por ti.”
- “Todo tu estudio contable en una sola pantalla.”

**Subheadline:**
> Clientes, RUC, calendario SRI/IESS/Supercias, Bóveda Digital, cartera, cobranza por WhatsApp y un asistente con IA que atiende 24/7. Diseñado para contadores ecuatorianos que quieren crecer sin morir en el Excel.

**CTAs:** “Solicitar demostración” · “Ver el bot en acción” · “Agendar una llamada por WhatsApp”

**Barra de confianza (microcopy):**
- “+180 contribuyentes migrados desde Excel”
- “22 obligaciones del calendario ecuatoriano automatizadas”
- “Bot con IA entrenado con las reglas de tu estudio”
- “Roles y modo ciego para tu equipo”
- “Instalable en celular y escritorio (PWA)”

### Secciones / tarjetas de beneficios

1. **Dashboard que decide por ti**
   “Abre el sistema y en 5 segundos sabes cuánto entró, cuánto te deben, quién vence hoy y qué cliente necesita atención.”

2. **El día se arma solo**
   “Cada mañana a las 8:00 el CRM revisa qué vence según el 9no dígito del RUC, crea las tareas, las reparte entre tus asistentes y te envía tu resumen por WhatsApp.”

3. **Expediente 360° por dueño y empresa**
   “Un cliente puede tener tres RUC. Todo queda en una sola ficha: obligaciones, claves, servicios, precios, documentos, cartera y chat.”

4. **Bóveda Digital tributaria**
   “Declaraciones, RUC, planillas, firmas y certificados por año y categoría. Envía cualquier PDF por WhatsApp o correo en un clic.”

5. **Cartera y cobranza automática**
   “Al completar un servicio se genera el cargo. Los días 1 al 5 el sistema envía el estado de cuenta en PDF por WhatsApp a quien debe. Sin perseguir a nadie.”

6. **Bot de WhatsApp 24/7 con IA**
   “Responde lo repetitivo, envía documentos reales, entrega claves solo con PIN, registra promesas de pago, guía firmas electrónicas y deriva a la persona correcta con aviso por push y WhatsApp.”

7. **Tareas que se cobran solas**
   “La asistente sube el PDF a la Bóveda y la tarea se cierra. El cargo aparece en la cartera con el precio del cliente. Cero doble cobro.”

8. **Supercias sin dolor**
   “Plan de cuentas precargado, editor de Acta de Asamblea, Informe de Gerente y Notas a los EEFF, vista previa y los tres PDFs guardados en la Bóveda.”

9. **Modo ciego para tu equipo**
   “Tus asistentes ven lo operativo: clientes, tareas, bóveda y su bandeja. Nunca montos, claves ni cartera. Bloqueado en pantalla y en servidor.”

10. **Mis Documentos**
    “Tu propio explorador de archivos tipo Windows: carpetas, arrastrar y soltar, buscador inteligente que entiende tildes y errores de tipeo, y papelera.”

11. **Mayra pide tareas por voz**
    “Manda una nota de voz por WhatsApp: ‘Recuerda a la asistente pedir la declaración de IVA de Dharma’. El bot entiende, crea la tarea, la asigna y confirma.”

12. **App en tu celular**
    “Instálalo como app (PWA), recibe notificaciones push de tareas y mensajes, y trabaja desde cualquier lugar.”

### Antes / Después (tabla para landing)

| Antes | Con el CRM |
|---|---|
| Excel y cuadernos | Directorio vivo con 9no dígito, régimen y semáforo |
| “¿A quién le toca?” | Tareas creadas y repartidas automáticamente a las 08:00 |
| PDFs perdidos en WhatsApp | Bóveda Digital con búsqueda y reenvío en 1 clic |
| “¿Cuánto me deben?” | Cartera en tiempo real y estado de cuenta PDF |
| Cobranza uno por uno | Campaña automática días 1–5 y disparo manual |
| WhatsApp explotado | 3 bandejas + bot IA que filtra y responde |
| Claves expuestas | PIN + modo ciego + credenciales enmascaradas |
| Supercias a mano | Paquete anual en minutos |

### Preguntas frecuentes (para la landing)

- **¿Reemplaza al SRI?** No. El SRI exige la clave del contribuyente. El CRM automatiza el calendario, las tareas, los avisos, el respaldo documental, el cobro y la atención; la declaración la presenta tu equipo en el portal.
- **¿Puedo poner precios distintos a cada cliente?** Sí. Cada empresa tiene su precio por obligación; no hay tarifa rígida. Puedes definir un tarifario por defecto para agilizar la carga.
- **¿Mis asistentes ven lo que gano o las claves?** No. Modo ciego en frontend y backend: no ven montos, claves, cartera ni recaudación.
- **¿Funciona si un cliente escribe de madrugada?** Sí. El bot atiende 24/7 y, si es cliente VIP fuera de horario, te alerta por WhatsApp.
- **¿Y si el bot no sabe?** Transfiere el caso a la bandeja correcta con resumen, push y aviso por WhatsApp; si responde una persona, el bot se pausa 1 hora.
- **¿Cuánto tarda la implementación?** La carga inicial de clientes se puede hacer desde Excel. Luego se configuran precios, teléfonos reales, usuarios y listo.
- **¿Sirve en celular?** Sí, es una PWA instalable con barra de navegación móvil y notificaciones push.
- **¿Qué pasa si subo el mismo documento dos veces?** No se cobra dos veces: el cargo tiene clave única idempotente.

### Objeciones y respuestas

- **“Ya tengo Excel y me funciona”** → El Excel no crea tareas, no avisa por WhatsApp, no cobra, no respalda PDFs ni atiende clientes a las 11 de la noche.
- **“Es caro”** → Compáralo con las horas de asistente perdidas buscando PDFs, recordando fechas y mandando estados de cuenta; además convierte WhatsApp en un canal que atiende y vende firmas electrónicas.
- **“Mis asistentes no son técnicos”** → La interfaz está en español, es densa pero simple, con flujos guiados y solo ven lo que necesitan.
- **“Tengo miedo de que el bot responda mal”** → Reglas de seguridad, base de conocimiento oficial, derivación a persona ante dudas, credenciales ocultas y pausa humana automática.

---

## 12. IDEAS DE VIDEOS (guiones cortos)

> Recomendación: grabar con resolución 1920×1080 para landing y exportar versión vertical 1080×1920 para reels/TikTok. Usar datos demo (nombres como “Comercial Demo S.A.”, RUC ficticio, claves “DEMO***”). Resaltar el cursor con zoom suave.

### Video 1 — “Un día en el CRM” (60–90 s, video principal)
1. **Gancho (3 s):** pantalla del Dashboard con semáforo en rojo y texto “Son las 8:00 de la mañana y el sistema ya trabajó por ti”.
2. **Tareas (12 s):** mostrar Tareas del día creadas solas (etiqueta `[OBL:IVA_MENSUAL:2026-12]`) y asignadas a una asistente; zoom a la tarea de supervisión de Mayra.
3. **Bóveda (10 s):** la asistente sube el PDF a la Bóveda y marca “completar al subir”.
4. **Cobro (10 s):** la tarea pasa a COMPLETADA y en la ficha del cliente aparece el cargo en Contabilidad. Texto: “Cobro automático, sin Excel, sin doble cobro”.
5. **WhatsApp (15 s):** el cliente escribe “Hola, necesito mi declaración de IVA de octubre”; el bot responde y envía el PDF real desde la Bóveda. Luego “Necesito mi clave del SRI” → PIN → entrega. Texto: “Tu WhatsApp atiende 24/7”.
6. **Cierre (10 s):** Dashboard con semáforo en verde y cartera actualizada. CTA: “Agenda tu demo”.

### Video 2 — “El día se arma solo” (30–45 s)
- Foco en Tareas y Calendario + mensaje matutino por WhatsApp.
- Texto en pantalla: “08:00 · El CRM revisa 180 RUC · Detecta vencimientos · Crea tareas · Las reparte · Te avisa”.
- Mostrar el calendario mensual y la vista previa de obligaciones.

### Video 3 — “Bot 24/7” (45–60 s)
- Serie de chats demo: documento entregado, claves con PIN, promesa de pago (“le pago el viernes” → queda registrada), firma electrónica paso a paso (cédula, selfie, comprobante → tarea para Mayra).
- Mostrar el Centro WhatsApp: las 3 bandejas, el ticket con resumen IA, la notificación push y el aviso por WhatsApp al equipo.
- Texto: “El bot filtra, ordena y responde. Lo que necesita criterio, llega a ti.”

### Video 4 — “Tu estudio en una pantalla” (45 s)
- Recorrido rápido: Dashboard → Clientes (búsqueda, pestañas por régimen, filtro 9no dígito, copiar clave en 1 clic) → Expediente 360 (varias empresas, ficha, obligaciones, precios) → Bóveda → Contabilidad (cargo, abono, estado de cuenta PDF).

### Video 5 — “Modo ciego” (20–30 s)
- Split screen: vista de Mayra vs vista de asistente.
- Resaltar lo que desaparece: montos, claves, cartera, bancos, configuración, colas Gerencial/Cobranza.
- Texto: “Cada quien ve lo que le toca. Bloqueado en pantalla y en servidor.”

### Video 6 — “Mis Documentos” (30 s)
- Explorador tipo Windows: crear carpeta, arrastrar y soltar archivos, buscador inteligente (escribir “contrato 2026” sin tilde), papelera y restaurar.
- Texto: “Tus archivos, ordenados como en tu computadora, pero en la nube.”

### Video 7 — “Supercias en minutos” (30–45 s)
- Editor de 3 pestañas, plan de cuentas, vista previa y botón “Generar y guardar los 3 PDFs en la Bóveda”.
- Texto: “Acta · Informe de Gerente · Notas a los EEFF. Listos, guardados y enviables por WhatsApp.”

### Video 8 — “Cobranza sin perseguir a nadie” (30 s)
- Dashboard: tarjeta de dinero, burbujas de bancos, botón “Disparar cobranza WhatsApp”, PDF de estado de cuenta, promesa de pago registrada y recordatorio.
- Texto: “Días 1 al 5: el sistema cobra por ti.”

### Video 9 — “Nota de voz de Mayra” (20 s)
- Grabar audio de WhatsApp: “Recuerda a la asistente pedir la declaración de IVA de Comercial Demo y cobrarle 15 dólares”.
- El bot responde confirmando y la tarea aparece en el CRM.
- Texto: “Habla. El sistema crea la tarea.”

### Video 10 — “Instálalo como app” (20 s)
- Abrir CRM en celular, instalar PWA, recibir push de tarea/mensaje, moverse con la barra inferior.
- Texto: “Tu estudio en el bolsillo.”

---

## 13. HISTORIA DE DEMO RECOMENDADA (7 pasos, 10 minutos)

Usar un solo cliente demo con una empresa y una obligación que venza hoy:

1. **Dashboard:** aparece en rojo, vence hoy; se ve como tarea pendiente.
2. **Tareas:** la tarea ya fue creada y asignada (mostrar marca `[OBL:...]`).
3. **Cliente → Bóveda:** la asistente sube el PDF de la declaración.
4. **Tarea:** se cierra automáticamente.
5. **Contabilidad:** aparece el cargo con el valor del servicio y el saldo actualizado.
6. **WhatsApp:** el cliente pide su declaración y el bot le envía el PDF; pide su clave y el bot pide PIN.
7. **Dashboard:** el semáforo cambia a verde y la cartera se actualiza.

**Mensaje de cierre:** “El sistema hace el trabajo repetitivo. Tú haces el trabajo que exige criterio.”

---

## 14. INVENTARIO RÁPIDO DE FUNCIONES (checklist para la landing)

- [x] Login con usuario/contraseña y roles (Admin / Asistente)
- [x] Modo ciego para asistentes (frontend + backend)
- [x] Gestión de usuarios y cambio de contraseña
- [x] Dashboard financiero: recaudado del mes, cartera pendiente, desglose por banco
- [x] Registrar abono desde Dashboard
- [x] Disparar cobranza mensual por WhatsApp manualmente
- [x] Semáforo tributario SRI (verde/amarillo/rojo) por empresa y global
- [x] Lista de vencimientos de hoy y mañana
- [x] Copiar claves SRI/IESS/Firma en 1 clic
- [x] Top 5 deudores con recordatorio por WhatsApp
- [x] Directorio rápido con búsqueda y alta de cliente
- [x] Panel de firmas `.p12` por vencer (30 días) y envío de tarifario
- [x] Flyer de firma electrónica con tarifario y copia para WhatsApp
- [x] Calendario con 22 obligaciones, 9no dígito, días fijos y traslado a lunes
- [x] Generación diaria automática de tareas 08:00 + round-robin + supervisión + resumen WhatsApp
- [x] Tareas manuales con prioridad, fecha, cliente, servicio, archivo y asignación múltiple
- [x] Vista HOY y calendario mensual, filtros y búsqueda
- [x] Subir documento a Bóveda desde la tarea y completar automáticamente
- [x] Cancelar con motivo y reabrir tareas
- [x] Notificaciones push y WhatsApp al asignado
- [x] Directorio por dueño + múltiples empresas/RUC
- [x] Búsqueda en vivo, pestañas por régimen y filtro por 9no dígito
- [x] Ficha fiscal completa: régimen, obligaciones, clasificadores, claves, firma, PIN, VIP, notas
- [x] Precio independiente por obligación por cliente + servicios manuales
- [x] Servicios generados automáticamente desde casillas
- [x] Expediente 360 con pestañas Ficha / Bóveda / Contabilidad / Chat
- [x] Bóveda Digital con 12 categorías, año/mes, BunnyCDN, búsqueda, envío WhatsApp/correo, descarga, borrado
- [x] Guardar archivos recibidos del chat en la Bóveda (lote)
- [x] Mis Documentos: carpetas, drag & drop, búsqueda inteligente, filtros, vistas, papelera, reflejo en Bunny
- [x] Cartera: cargos automáticos/manuales/comisión, abonos, descuentos/cruces, bancos
- [x] Anti-doble-cobro por clave idempotente
- [x] Estado de cuenta PDF vectorial institucional
- [x] Enviar estado de cuenta por correo y WhatsApp
- [x] Cobranza automática días 1–5 + cola anti-baneo
- [x] Promesas de pago y recordatorios diarios
- [x] Cargos recurrentes con recordatorio y avance automático
- [x] Devolución de IVA: valor, % comisión, historial, modo ciego
- [x] Centro WhatsApp con 3 bandejas y permisos por rol
- [x] Chat en tiempo real con texto, imagen, video, documento y audio
- [x] Adjuntar PDF de Bóveda con 1 clic; notas de voz; toasts
- [x] Pausar/reactivar bot por ticket; pausa humana 1 hora con reactivación cada 15 min
- [x] Conexión WhatsApp: estado, QR, logout, reinicio
- [x] Bot IA 24/7: reconocimiento de cliente, prospectos, documentos, claves con PIN, saldo/bancos, promesas, firma electrónica, derivaciones, VIP, seguridad
- [x] Bot entiende audios e imágenes (transcripción/OCR), memoria y burbujas humanas
- [x] Mayra crea tareas por texto o nota de voz desde WhatsApp
- [x] Alertas de firma .p12 a 30 y 5 días
- [x] Campañas de Proyección de Renta (mayo/octubre) por WhatsApp/correo
- [x] Supercias: plan de cuentas, datos de compañía, 3 documentos, vista previa, PDFs a Bóveda, registro por año
- [x] PWA instalable con offline, push e interfaz móvil
- [x] Correo institucional con plantilla HTML
- [x] Migración desde Excel y scripts de auditoría/QA

---

## 15. ARCHIVOS FUENTE PARA AMPLIAR DETALLE

- `docs/13_MANUAL_COMPLETO_SISTEMA.md` — manual funcional para usuario
- `docs/16_GUION_PRESENTACION_CLIENTES.md` — guion de demo y sesiones con Mayra/asistentes
- `docs/11_AUTOMATIZACIONES_Y_CALENDARIO_COMPLETO.md` — catálogo de automatizaciones y 22 obligaciones
- `docs/17_AUDITORIA_CALENDARIO_TRIBUTARIO.md` — precisión legal del calendario y pendientes
- `docs/18_EXPLICACION_BOT_WHATSAPP.md` — explicación completa del bot
- `docs/22_BOT_QUE_PIDE_POR_SERVICIO.md` — preguntas por servicio y enrutamiento
- `docs/27_PLAN_MIS_DOCUMENTOS.md` — especificación de Mis Documentos
- `docs/29_FLUJO_PIN_CLIENTES.md` — flujo PIN y riesgo a revisar
- `docs/30_CIERRE_BLOQUEADORES_SEGURIDAD_BOT.md` — seguridad del webhook y credenciales
- `docs/31_MEJORAS_AMBIGUEDAD_BOT.md` — comprensión de lenguaje natural y períodos relativos
- `docs/INFORME_FINAL_CRM_MAYRA.md` — resumen ejecutivo técnico
- `DESIGN.md` — sistema de diseño y marca
- Código: `backend/prisma/schema.prisma`, `backend/src/routes/*`, `backend/src/services/*`, `frontend/src/app/*`

---

*Fin de la guía. Usa este documento como única fuente de verdad para la landing y los videos; si algo no está aquí, revisa el código o pregunta antes de prometerlo.*
