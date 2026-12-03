# Manual completo del sistema — CRM Mayra Castillo

**Para:** Ing. Mayra Castillo
**Actualizado:** diciembre 2026

Este manual explica, de principio a fin, cómo funciona el CRM: qué guarda, qué automatiza, cuándo lo hace, qué sigue siendo manual y por qué. Está escrito para que lo entiendas sin necesidad de saber programar.

---

## Índice

1. Qué es el sistema
2. Cómo se organiza la información
3. La ficha del cliente, campo por campo
4. Los servicios y sus valores
5. Las tareas: cómo nacen y cómo se cierran
6. El calendario: la regla del 9no dígito y los días fijos
7. La cartera y la cobranza
8. El bot de WhatsApp
9. La Bóveda Digital
10. Supercias
11. Roles y permisos
12. Qué está automatizado y qué es manual
13. Estado actual y pendientes
14. Preguntas frecuentes
15. Dónde ver cada cosa

---

## 1. Qué es el sistema

El CRM es el centro de operaciones del estudio. Guarda a los clientes, sus empresas/RUC, sus claves, sus servicios, sus tareas, sus documentos y su cartera.

La idea central es esta:

> **El sistema hace el trabajo repetitivo** (avisar, crear la tarea, asignarla, recordar, cobrar y archivar) y **las personas hacen el trabajo que exige criterio** (presentar la declaración, negociar, asesorar).

El sistema **no presenta declaraciones en el SRI**. El SRI no permite que un tercero declare por API: siempre hay que entrar con la clave del contribuyente. Lo que el CRM automatiza es todo lo que rodea a esa presentación.

---

## 2. Cómo se organiza la información

Hay dos niveles:

```
Cliente dueño (persona que paga)
   └── Empresa / RUC (una o varias)
          ├── Servicios
          ├── Tareas
          ├── Documentos (Bóveda)
          └── Cartera
```

Ejemplo: un gerente puede tener su RUC personal y dos empresas. En el CRM es **un solo cliente dueño** con **tres empresas/RUC**. El estado de cuenta se puede ver por empresa y consolidado.

---

## 3. La ficha del cliente, campo por campo

Dentro de **Directorio Clientes → abrir cliente → Editar Todo** encuentras:

### 3.1 Datos fiscales
- **Razón social** y **RUC/cédula**.
- **Régimen**: MENSUAL, SEMESTRAL, ANUAL, COMPAÑÍA SUPERCIAS o DEVOLUCIÓN DE IVA 3RA EDAD.
- **Fecha de declaración**: se calcula sola con el 9no dígito del RUC (ej. `15C/MES`).
- **Email** del contribuyente.

### 3.2 Claves y accesos
- Clave SRI, Firma `.p12`, IESS, SUT, SALAR, Supercias, Sercop.
- Fecha de vencimiento de la firma electrónica.
- Las asistentes **no ven** estas claves.

### 3.3 Obligaciones (casillas)
Son las casillas que definen qué servicios tiene el cliente:

| Casilla | Significa que el cliente tiene... |
|---|---|
| DECLA | Declaración SRI (servicio general) |
| IVA | Declaración de IVA |
| ICE | Declaración de ICE |
| ANEXO | Anexo Transaccional (ATS) |
| IESS | Planillas IESS |
| SUT | Décimos / utilidades en el SUT |
| SALAR | Salarios / planillas |
| SUPERCIAS | Estados financieros en Supercias |
| PATENTE | Patente municipal |
| RETENCIONES | Retenciones en la fuente |
| GASTOS PERS. | Anexo de gastos personales |
| REBEFICS / ADI | Anexos societarios |
| PATRIMONIAL | Declaración patrimonial |

Además hay tres clasificadores:
- **Tipo de renta**: Persona Natural, Sociedad, RIMPE Emprendedor, RIMPE Popular.
- **Frecuencia ATS**: Mensual, Semestral o No aplica.
- **Región**: Sierra (décimo cuarto en agosto) o Costa (en marzo).

### 3.4 Monto por obligación
Es donde se define **cuánto se cobra** por cada servicio de ese cliente. No hay una tarifa fija: cada cliente puede tener un valor distinto.

---

## 4. Los servicios y sus valores

### 4.1 Cómo aparecen
No se crean a mano. **Se generan solos desde las casillas marcadas.**

Si marcas IESS, aparece el servicio **Planillas IESS**. Si lo desmarcas, desaparece.

La lista de servicios se ve en **la ficha del cliente → Ver Servicios**.

### 4.2 Cómo se pone el valor
En **Ver Servicios → Editar**, Mayra escribe el valor de cada servicio.

- Todos los servicios nacen en **$0**.
- Mientras estén en $0, la tarea se crea pero **no se cobra**.
- En cuanto se pone el valor, la tarea nace con ese valor y el cobro es automático al completarla.

### 4.3 Valores por cliente
No existe un valor global. Cada cliente tiene su propio monto por servicio. Dos clientes con IVA pueden pagar distinto.

### 4.4 Servicios manuales
Se pueden agregar servicios extra que no vienen de una casilla (por ejemplo, Firma Electrónica). Esos se conservan aunque cambien las casillas.

---

## 5. Las tareas: cómo nacen y cómo se cierran

### 5.1 Nacimiento
Todos los días a las **08:00**, el sistema revisa qué obligaciones vencen **ese día** y crea una tarea por cada una.

- La tarea se asigna en **round-robin** entre las asistentes activas.
- Se crea además una **tarea de supervisión para Mayra**.
- Se envía un **resumen matutino por WhatsApp** a Mayra y a las asistentes.

### 5.2 Identificación única
Cada tarea lleva una marca interna: `[OBL:CODIGO:AAAA-MM]`. Gracias a eso:

- Si la tarea ya existe, **no se duplica**.
- Si hay varias obligaciones el mismo mes (IVA + IESS + ATS), cada una tiene su propia tarea.

### 5.3 Cierre
La asistente hace el trámite y **sube el archivo a la Bóveda**. Si la tarea está vinculada:

1. La tarea pasa a **COMPLETADA**.
2. Se crea **un cargo** en la cartera del cliente.
3. El saldo se actualiza.

### 5.4 Anti-doble-cobro
El cargo usa una clave única: `SVC-RUC-OBLIGACION-AAAA-MM`. Si se sube el archivo dos veces, **no se cobra dos veces**.

### 5.5 ¿Qué pasa si no se completa?
La tarea queda pendiente. El sistema no la cierra sola. Mayra puede ver en **Tareas y Calendario** lo que quedó pendiente.

---

## 6. El calendario: la regla del 9no dígito y los días fijos

### 6.1 No todas son del 10 al 28
Solo las declaraciones del SRI que dependen del RUC usan el rango **10 al 28**. Las obligaciones laborales, municipales y societarias tienen **día fijo**.

### 6.2 Regla del 9no dígito (SRI)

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

Aplica a: IVA mensual/semestral, Retenciones, ATS mensual/semestral, ICE, Renta PN, Renta Sociedades y RIMPE.

### 6.3 Días fijos (no dependen del RUC)

| Obligación | Día |
|---|---|
| Devolución de IVA | 5 |
| IESS | 15 |
| Utilidades SUT | 10 de abril |
| Supercias | 20 de abril |
| Patente Municipal | 15 de mayo |
| Proyección de Renta | 15 de mayo y 15 de octubre |
| Décimo Cuarto | 10 de marzo (Costa) / 10 de agosto (Sierra) |
| Décimo Tercero | 15 de diciembre |

### 6.4 Si cae sábado o domingo
La fecha se traslada al **lunes**. Por eso en diciembre la Devolución de IVA (día 5, sábado) sale el **lunes 7**.

### 6.5 Tabla completa de las 22 obligaciones

| Obligación | Mes | Día |
|---|---|---|
| Devolución IVA 3ra Edad | Ene–Dic | 5 |
| Planillas IESS | Ene–Dic | 15 |
| IVA Mensual | Ene–Dic | 10–28 |
| Retenciones F103 | Ene–Dic | 10–28 |
| ATS Mensual | Ene–Dic | 10–28 |
| ICE Mensual | Ene–Dic | 10–28 |
| IVA Semestral | Enero y Julio | 10–28 |
| ATS Semestral | Enero y Julio | 10–28 |
| Anexo RDEP | Enero | 10–28 |
| Gastos Personales | Febrero | 10–28 |
| Renta Personas Naturales | Marzo | 10–28 |
| Renta Sociedades / RIMPE Emprendedor | Abril | 10–28 |
| Supercias | Abril | 20 |
| Utilidades SUT | Abril | 10 |
| Renta RIMPE Popular | Mayo | 10–28 |
| REBEFICS / ADI | Mayo | 10–28 |
| Patrimonial | Mayo | 10–28 |
| Patente Municipal | Mayo | 15 |
| Proyección Renta S1 | Mayo | 15 |
| Proyección Renta S2 | Octubre | 15 |
| Décimo Cuarto | Marzo / Agosto | 10 |
| Décimo Tercero | Diciembre | 15 |

---

## 7. La cartera y la cobranza

### 7.1 Cargos
Cada vez que se completa una tarea con valor, se crea un **cargo** en la cartera del cliente. También se pueden registrar cargos manuales y abonos.

### 7.2 Saldo
El saldo es: **cargos − abonos**. Se puede ver por cliente, por empresa/RUC y consolidado.

### 7.3 Cobranza automática
Los **días 1 al 5 de cada mes a las 09:00**, el sistema envía el estado de cuenta a los clientes con saldo mayor a $0.

### 7.4 Promesas de pago
Si un cliente promete pagar, se registra la promesa. El sistema recuerda el pago **todos los días a las 09:00**.

### 7.5 Cargos recurrentes
Si hay un cargo manual con recurrencia, el sistema recuerda a Mayra **todos los días a las 09:05**.

### 7.6 Devolución de IVA
Se manejan registros de devolución con una **comisión del 10%** (o el porcentaje que se configure por cliente). El sistema calcula la comisión y la carga a la cartera.

---

## 8. El bot de WhatsApp

El bot atiende a los clientes y hace lo siguiente:

### 8.1 Seguridad
- Pide **PIN** cuando corresponde.
- Alerta a Mayra si escribe un **cliente VIP** fuera de horario.
- Si escribe un **número desconocido**, lo deriva a gerencia.

### 8.2 Bóveda
- Entrega **PDFs reales** desde la Bóveda (declaraciones, RUC, nombramientos, escrituras, planillas).
- Si el documento no está, crea una tarea de subida.

### 8.3 Derivaciones
- **Facturación** → asistentes (OPERATIVA_CHICAS).
- **Declaraciones** → asistentes.
- **Devolución de IVA** → asistentes.
- **Asesoría / consulta gerencial** → Mayra (GERENCIAL_MAYRA).

### 8.4 Firma electrónica
Flujo guiado: tipo de firma, cédula, selfie, comprobante y solicitud completa.

### 8.5 Promesas de pago
El cliente puede prometer un pago por WhatsApp y queda registrado.

### 8.6 Notas de voz de Mayra
Mayra puede enviar una nota de voz y el sistema la convierte en una tarea.

### 8.7 Pausa humana
Si una persona responde desde el CRM o desde el celular, el bot se pausa **1 hora**. Se reactiva solo cada 15 minutos.

---

## 9. La Bóveda Digital

Guarda los documentos de cada cliente/RUC por año y categoría:

- Declaraciones de IVA, Renta, Anexos, ICE.
- Estados financieros de Supercias.
- RUC, nombramientos, escrituras.
- Planillas IESS/SUT.
- Certificados y otros.

Los archivos se suben a Bunny.net y se pueden enviar por WhatsApp o por correo.

---

## 10. Supercias

El módulo de Supercias permite generar el paquete anual:

- Estados financieros en TXT.
- Acta de Junta.
- Informe de Gerente.
- Notas a los Estados Financieros.

El sistema recuerda la obligación en **abril (día 20)** y permite descargar/enviar los documentos.

---

## 11. Roles y permisos

### ADMIN_MAYRA (tú)
Ves todo: montos, claves, cartera, servicios y configuración.

### ASISTENTE
Ve lo operativo: clientes, servicios (sin montos), tareas, documentos y WhatsApp.

**No ve:**
- Montos ni tarifas.
- Claves SRI/IESS/SUT/Supercias.
- Cartera ni saldos.
- Fecha de vencimiento de la firma.

Aunque intente guardar, el sistema no le permite borrar ni cambiar los valores.

---

## 12. Qué está automatizado y qué es manual

### Automatizado
- Crear tareas del calendario.
- Asignarlas y avisar a Mayra.
- Resumen matutino.
- Alertas de firma a 30 días.
- Cobranza mensual (días 1–5).
- Recordatorios de promesas y cargos.
- Proyecciones de renta (mayo y octubre).
- Generar servicios desde las casillas.
- Cargar el valor a la cartera al completar.
- Entrega de documentos por la Bóveda.
- Respuestas y derivaciones del bot.

### Manual
- Presentar la declaración en el SRI/IESS/SUT/Supercias.
- Poner el valor de cada servicio.
- Negociar pagos y asesorar.
- Revisar casos especiales.
- Cargar la cartera histórica.

---

## 13. Estado actual y pendientes

- **181 clientes** migrados.
- **Casillas llenadas desde el Excel**: IVA, ICE, ANEXO, IESS, SUT, SALAR, SUPERCIAS, FIRMA, DECLA.
- **Servicios generados** en todas las fichas, en $0 hasta que se pongan los valores.
- **1 cliente del Excel no existe en la base**: Oswaldo Kenton Hurtado Mendez.
- **Teléfonos**: casi todos están como `PENDING_<RUC>`; sin teléfono real no salen avisos por WhatsApp (sí por correo si tienen email).
- **Despliegue**: los cambios están en local. Para que producción los ejecute, hay que subirlos y desplegar.

---

## 14. Preguntas frecuentes

**¿Mañana sale tarea?**
Solo si algún RUC vence mañana. El 3 de diciembre no vence ninguno. La primera de diciembre es el **7**.

**¿Por qué los servicios están en $0?**
Porque el valor es distinto por cliente. Mayra lo pone en **Ver Servicios → Editar**.

**¿Si está en $0, igual sale la tarea?**
Sí. La tarea sale, pero no se cobra hasta que tenga valor.

**¿La asistente ve los valores?**
No. Ve el servicio, pero no el monto.

**¿El sistema presenta la declaración?**
No. Prepara todo alrededor; la presentación la hace la asistente en el portal.

**¿Qué pasa si el servidor está apagado a las 08:00?**
No se generan las tareas de ese día. El servidor debe estar encendido.

**¿Puedo cambiar el valor de un cliente sin afectar a otros?**
Sí. Los valores son independientes por cliente.

**¿Qué pasa si marco una casilla nueva?**
Al guardar, el servicio aparece automáticamente en la lista.

---

## 15. Dónde ver cada cosa

| Quiero... | Voy a... |
|---|---|
| Ver mis clientes | Directorio Clientes |
| Marcar qué servicios tiene un cliente | Cliente → Editar Todo → Obligaciones |
| Poner el valor de un servicio | Cliente → Ver Servicios → Editar |
| Ver las tareas del día | Tareas y Calendario |
| Ver la cartera de un cliente | Cliente → pestaña Contabilidad |
| Ver documentos | Cliente → Bóveda Digital |
| Ver conversaciones | Centro WhatsApp |
| Generar documentos de Supercias | Informes Supercias |
| Configurar usuarios | Configuración |

---

*Este manual se actualiza cada vez que cambia una regla del sistema.*
