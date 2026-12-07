# Guión de presentación del CRM — Mayra Castillo

**Para:** presentación al cliente (Mayra) y a sus asistentes
**Objetivo:** que entiendan el sistema como *su nuevo centro de trabajo*, no como "un software"
**Regla de oro:** no se presenta "el programa". Se presenta **cómo era su día antes y cómo es ahora**.

---

## 0. Antes de la demo (checklist técnico)

| # | Verificación | Por qué |
|---|---|---|
| 1 | Servidor y base de datos encendidos | Sin servidor no corren los cron ni el login |
| 2 | Un cliente de prueba con: 2 empresas, tarea pendiente, documento en bóveda y saldo | Permite mostrar el recorrido completo sin datos reales sensibles |
| 3 | Usuario `ADMIN_MAYRA` y un usuario `ASISTENTE` de prueba | Se alternan en vivo para mostrar el "modo ciego" |
| 4 | WhatsApp (Evolution API) conectado o simulador listo | Si falla el QR en vivo, se usa el simulador de mensajes |
| 5 | Notificaciones push activadas en el navegador | El efecto "llega sola la alerta" impacta |
| 6 | NO tener abiertas pestañas con claves reales | Seguridad y confianza |
| 7 | Tener a mano este guión impreso o en el celular | No improvisar el orden |

**Duración recomendada:**
- Sesión 1 — Mayra (administradora): **60–75 min**
- Sesión 2 — Asistentes: **35–45 min**

> Se hacen **por separado**. Si Mayra está delante de las asistentes, no se puede mostrar el "modo ciego" con naturalidad, y las asistentes no preguntan con libertad.

---

## 1. Apertura (5 min) — igual para ambas sesiones

**Qué decir (guion):**

> "Esto no viene a reemplazar su criterio ni su trabajo. Viene a quitarles lo repetitivo: revisar el Excel, acordarse de quién vence, perseguir el PDF, mandar el estado de cuenta, responder siempre lo mismo por WhatsApp.
> El sistema hace eso solo. Ustedes siguen haciendo lo que exige criterio: presentar la declaración, negociar, asesorar.
> Hoy les voy a mostrar **un día completo de trabajo** dentro del sistema, de principio a fin."

**Qué NO decir:** "api", "base de datos", "cron", "backend". Se traduce todo a lenguaje de oficina.

---

# SESIÓN 1 — MAYRA (ADMINISTRADORA)

## 2. Pantalla 0 — Login (2 min)

**Mostrar:** pantalla limpia, logo, dos campos (usuario y contraseña).

**Mensaje clave:**
> "Entra con usuario y contraseña, sin correo. Cada persona tiene su propio acceso y ve solo lo que le corresponde."

Ingresar como **Mayra** (no como asistente).

---

## 3. Dashboard — "El tablero desde donde usted decide" (10–12 min)

Es lo primero y lo más importante. Recorrer **de arriba hacia abajo**, sin saltar:

### 3.1 Tarjeta de dinero
- **Recaudado en el mes** (lo que ya entró).
- **Cartera pendiente** (lo que falta cobrar).
- Burbujas por banco: **Pichincha, JEP, Loja** + efectivo.
- Botones: **Registrar abono** y **Disparar cobranza WhatsApp**.

**Guion:**
> "Aquí usted abre el sistema en la mañana y ya sabe cuánto entró este mes y cuánto le deben. Sin sumar nada. Y desde aquí mismo puede disparar la cobranza sin esperar a que sea día 1."

### 3.2 Semáforo Tributario SRI
- 🟢 Al día / 🟡 Pendiente / 🔴 Vence hoy o vencido.
- Lista de **quién vence hoy y mañana**.

**Guion:**
> "El semáforo se calcula solo con el 9no dígito del RUC y revisa si el PDF ya está en la bóveda. Si está verde, está respaldado. Si está rojo, alguien no subió el documento. Usted no tiene que revisar uno por uno."

### 3.3 Tareas pendientes y Top deudores
- Lo operativo que quedó sin cerrar.
- Quiénes deben más.

### 3.4 Firmas .p12
- Clientes cuya firma vence en los próximos días y el aviso automático.

### 3.5 Botón "Tarifario de firmas"
- Se abre el flyer oficial de precios de firma electrónica.

**Cierre del bloque:**
> "Este dashboard no es decorativo: cada número sale de datos reales. Si un cliente sube su declaración, el verde cambia solo."

---

## 4. Tareas y Calendario — "El día se arma solo" (8–10 min)

**Qué mostrar, en este orden:**

1. Lista de tareas del día, ordenadas por vencimiento.
2. Explicar el **nacimiento automático**:
   > "Todos los días a las 08:00 el sistema revisa qué obligaciones vencen ese día, crea la tarea, la reparte entre las asistentes y le crea una tarea de supervisión a usted. También les llega el resumen por WhatsApp."
3. Explicar que **no se duplican**: si la tarea ya existe, no la vuelve a crear.
4. **Cerrar una tarea en vivo:**
   - Abrir una tarea → subir el PDF a la bóveda → la tarea pasa a **COMPLETADA**.
   - Decir: *"Y aquí ocurre la magia: al completarla, el sistema crea el cargo en la cartera, con el valor del servicio. No hay que pasarlo a mano al Excel."*
5. Mostrar el **anti-doble-cobro**:
   > "Si sube el mismo archivo dos veces, no cobra dos veces. La clave del cargo es única."

**Qué NO prometer:**
> El sistema **no presenta la declaración en el SRI**. Eso se hace en el portal con la clave. Hay que decirlo aquí, claro, para que no haya expectativa falsa.

---

## 5. Directorio Clientes — "El Excel, pero vivo" (8–10 min)

**Qué mostrar:**

1. **Buscador** por dueño, razón social o RUC — escribir y ver el filtrado en vivo.
2. **Pestañas por régimen**: Mensuales, Semestrales, Anuales, Supercias, Devolución IVA 3ra edad.
3. **Filtro por 9no dígito**: botones 10, 12, 14… 28.
4. **Semáforo por empresa** en cada fila.
5. **Copiar clave en 1 clic** → mostrar el toast "¡Clave copiada!".
6. Explicar el **modo ciego**:
   > "Si entra una asistente, esta misma pantalla se le muestra sin montos, sin claves y sin cartera. Aunque intente cambiarlo, el sistema no la deja."

**Mensaje clave:**
> "Es la misma lógica del Excel que ya conocen —dueño, razón social, RUC, fecha—, pero con filtros que antes hacían a mano."

---

## 6. Expediente 360° del cliente — "Todo el cliente en una sola pantalla" (12–15 min)

Abrir un cliente con **varias empresas** (ej. un dueño con 2–3 RUC).

### 6.1 Selector de empresas
> "Un dueño, varias empresas. Puede ver cada RUC por separado o el consolidado. No hay que repetir al cliente tres veces."

### 6.2 Pestaña Ficha / Obligaciones
- Datos fiscales, régimen, fecha calculada por 9no dígito.
- Casillas: IVA, ICE, ANEXO, IESS, SUT, SALAR, SUPERCIAS, etc.
- **Momento clave — poner el valor de un servicio:**
  > "Los servicios nacen solos de las casillas. Pero el valor lo pone usted, porque cada cliente paga distinto. Mientras esté en $0 la tarea sale, pero no se cobra."

### 6.3 Pestaña Bóveda Digital
- Carpetas por año y por tipo (IVA, Renta, ATS, Supercias, RUC, Planillas).
- Subir un PDF y marcar **"Enviar por WhatsApp al guardar"**.
- Botones Descargar / Reenviar.

**Guion:**
> "Aquí vive el respaldo. Cuando el cliente pide su declaración, no se busca en el correo ni en el celular: está aquí, por año y por tipo, y se le puede reenviar en un clic."

### 6.4 Pestaña Contabilidad (solo Mayra)
- Cargos, abonos, saldo.
- Registrar un abono eligiendo banco.
- Estado de cuenta en PDF.
- Comisión de devolución de IVA (10% configurable).

**Cierre:**
> "Esta pestaña es solo suya. Las asistentes ni siquiera la ven."

---

## 7. Centro WhatsApp — "El WhatsApp ordenado" (8 min)

1. **Bandejas**: Operativa (chicas), Mayra (gerencial), Cobranza.
2. Abrir una conversación: chat al centro, ficha del cliente a la derecha.
3. Mostrar que se puede **adjuntar un PDF de la bóveda con 1 clic**.
4. Explicar el bot:
   - Cliente desconocido → se deriva a Mayra.
   - Cliente VIP fuera de horario → alerta.
   - Pide claves → pide **PIN** primero.
   - Pide su declaración → el bot la saca de la bóveda.
   - Promesa de pago → queda registrada.
5. **Pausa humana**: si una persona responde, el bot se calla 1 hora y se reactiva solo cada 15 min.

**Guion:**
> "El bot no reemplaza a nadie: filtra, ordena y responde lo repetitivo. Lo que necesita criterio cae en la bandeja correcta."

---

## 8. Informes Supercias (5 min)

- Generar paquete anual: estados financieros, acta de junta, informe de gerente, notas.
- Recordatorio en abril (día 20).
- Proyecciones de renta de mayo y octubre.

**Guion:**
> "Lo que antes se armaba documento por documento, aquí sale como paquete y se envía."

---

## 9. Configuración y Usuarios (4 min)

- Crear usuarios, asignar rol.
- Explicar la diferencia administradora / asistente.
- Regla: **un usuario por persona** (para saber quién hizo qué).

---

## 10. Cierre de la sesión con Mayra (5 min)

**Resumen en 3 frases:**
> "1) El sistema le arma el día y le avisa. 2) Le cobra y le respalda solo. 3) Usted decide y asesora."

**Qué queda manual (decirlo sin miedo):**
- Presentar la declaración en el SRI/IESS/SUT/Supercias.
- Poner el valor de cada servicio.
- Negociar y asesorar.
- Cargar cartera histórica.
- Revisar casos especiales.

**Próximos pasos concretos:**
1. Poner valores a los servicios de los clientes activos.
2. Completar teléfonos reales (hoy muchos están como `PENDING_<RUC>`).
3. Definir fecha de arranque en producción.
4. Capacitar a las asistentes (Sesión 2).

---

# SESIÓN 2 — ASISTENTES

> Objetivo: que salgan sabiendo **hacer su día completo** dentro del sistema, sin miedo y sin ver lo que no les corresponde.

## 11. Apertura (3 min)

> "Su trabajo no cambia: siguen haciendo las declaraciones y atendiendo. Lo que cambia es que ya no van a buscar en el Excel ni en el WhatsApp a ciegas. El sistema les dice qué hacer hoy y les guarda el respaldo."

## 12. Login y su rol (3 min)

- Entrar con el usuario de asistente.
- Señalar la etiqueta de rol en el lateral: **"Asistente Operativo"**.
- Decir claro: *"Esta cuenta no ve montos, ni claves, ni cartera. No es desconfianza: es que su trabajo no necesita esos datos."*

## 13. Su Dashboard (5 min)

- Qué **sí** ven: tareas que vencen hoy, tickets de WhatsApp abiertos, firmas por vencer, lista del día por 9no dígito.
- Qué **no** ven: bancos, recaudación, cartera.

> "Si un cliente les pregunta cuánto debe, no es su tema: se deriva a Mayra."

## 14. Tareas: su día paso a paso (10 min)

Mostrar el ciclo completo en vivo:
1. Abrir tarea del día.
2. Hacer el trámite (fuera del sistema, en el portal del SRI/IESS).
3. Subir el PDF a la bóveda del cliente.
4. Ver que la tarea se cierra sola.
5. Ver que **el cobro lo hace el sistema**, no ellas.

**Regla de oro:**
> "Cierran la tarea cuando el documento está subido. No antes. El PDF es la prueba."

## 15. Clientes: buscar y trabajar (6 min)

- Buscar por nombre o RUC.
- Ver semáforo de la empresa.
- Copiar clave con 1 clic (si su rol lo permite) o pedirla a Mayra.
- Abrir ficha y ver obligaciones (sin montos).

## 16. Bóveda: dónde guardar (6 min)

- Carpetas por año y tipo.
- Subir un archivo de prueba.
- Regla: **nombre claro y categoría correcta**.
- Si el sistema pide documento y no está, se crea la tarea de subida.

## 17. WhatsApp: su bandeja (8 min)

- Solo ven **Operativa (chicas)**.
- Cómo responder, cómo adjuntar PDF de la bóveda.
- Cuándo derivar a Mayra:
  - Asesoría / consulta gerencial.
  - Cliente nuevo.
  - Caso especial o reclamo.
  - Cualquier tema de dinero.
- Pausa humana: si responden, el bot se calla.

## 18. Reglas de oro de las asistentes (3 min)

1. **No ven montos ni claves** — y no los piden por WhatsApp.
2. **No cierran tarea sin PDF**.
3. **Todo lo de dinero se deriva a Mayra**.
4. **Un usuario por persona** — no comparten contraseña.
5. **Ante duda, preguntan**; el sistema no se rompe por preguntar.

## 19. Cierre (3 min)

> "Mañana abren el sistema, ven su lista, hacen sus tareas y suben sus PDF. Eso es todo. Si algo no está, el sistema se los dice."

Preguntar: *"¿Qué es lo que más miedo les da?"* — y resolverlo ahí mismo.

---

## 20. La historia de demo (recorrido recomendado)

Si quieren una demostración corta y contundente, usar **un solo cliente** y contar su mes:

1. **Dashboard**: aparece en rojo, vence hoy.
2. **Tareas**: la tarea ya está creada y asignada.
3. **Cliente → Bóveda**: la asistente sube el PDF.
4. **Tarea**: se cierra sola.
5. **Contabilidad**: aparece el cargo y el saldo.
6. **WhatsApp**: el cliente pide su declaración y el bot la envía.
7. **Dashboard**: el semáforo cambió a verde y la cartera se actualizó.

> Ese recorrido de 7 pasos explica el sistema completo en 10 minutos y sin tecnicismos.

---

## 21. Frases que funcionan / frases que evitar

| Decir | Evitar |
|---|---|
| "El sistema le arma el día" | "El cron corre a las 08:00" |
| "Todo queda respaldado y con fecha" | "Se guarda en BunnyCDN" |
| "Cada quien ve lo que le toca" | "Hay control de roles por JWT" |
| "Le avisa solo" | "Hay un job programado" |
| "El PDF es la prueba" | "Se valida contra la bóveda" |

---

## 22. Preguntas que van a hacer (y su respuesta)

**"¿Esto reemplaza al SRI?"**
> No. El SRI exige entrar con la clave del contribuyente. El sistema prepara, avisa, respalda y cobra alrededor de la declaración.

**"¿Y si no subo el PDF?"**
> La tarea queda pendiente y el semáforo sigue rojo. El sistema no la cierra solo: esa es la señal de que falta algo.

**"¿Las chicas van a ver lo que gano?"**
> No. No ven montos, ni cartera, ni claves. Está bloqueado en la pantalla y en el servidor.

**"¿Y si el servidor está apagado a las 08:00?"**
> Las tareas de ese día no se generan. Por eso el servidor debe quedar encendido; se puede reforzar con un disparador de respaldo.

**"¿Puedo poner precios distintos a cada cliente?"**
> Sí. Cada cliente tiene su propio valor por servicio. No hay tarifa global.

**"¿Cuánto tarda en arrancar?"**
> Ya está cargado con los clientes. Falta poner valores, completar teléfonos y capacitar. Es cuestión de días, no de meses.

---

## 23. Checklist al terminar cada sesión

- [ ] La persona entró con su propio usuario.
- [ ] Completó una tarea de prueba de principio a fin (asistentes).
- [ ] Subió un documento a la bóveda.
- [ ] Vio la diferencia de pantallas entre roles.
- [ ] Se acordó la fecha de arranque.
- [ ] Se anotaron dudas pendientes y quién las resuelve.

---

## 24. Mapa rápido de pantallas por rol

| Pantalla | Mayra (Admin) | Asistente |
|---|---|---|
| Login | Sí | Sí |
| Dashboard | Finanzas + semáforo + cobranza | Solo operativo (sin dinero) |
| Tareas y Calendario | Todo + supervisión | Sus tareas |
| Directorio Clientes | Todo + montos + claves | Sin montos ni claves |
| Expediente 360 | Ficha + Bóveda + Contabilidad | Ficha + Bóveda |
| Centro WhatsApp | 3 bandejas | Solo Operativa |
| Informes Supercias | Sí | Sí (consulta) |
| Configuración / Usuarios | Sí | No |

---

*Documento de apoyo para la presentación. Ajustar nombres de clientes de prueba y duración según la audiencia.*
