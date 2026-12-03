# Guía de automatizaciones — para la contadora

**CRM Mayra Castillo** · Actualizado: diciembre 2026

Este documento explica qué hace el sistema solo, cuándo lo hace y qué sigue siendo tarea de las personas.

---

## 1. Resumen en una frase

El sistema **crea la tarea el día que vence**, la asigna a una asistente, avisa a Mayra, y cuando se sube el archivo de la declaración **carga el valor en la cartera del cliente**. Lo que sigue siendo manual es **presentar la declaración en el SRI/IESS/SUT/Supercias** (porque el SRI no permite hacerlo por API) y **poner el valor de cada servicio**.

---

## 2. Qué hace el sistema automáticamente

### 2.1 Tareas de calendario (todos los días a las 08:00)

| Obligación | Mes | Día |
|---|---|---|
| Devolución de IVA 3ra Edad / Discapacidad | Ene–Dic | 5 |
| Planillas IESS | Ene–Dic | 15 |
| IVA Mensual (F104) | Ene–Dic | 10–28 según 9no dígito del RUC |
| Retenciones en la Fuente (F103) | Ene–Dic | 10–28 |
| Anexo Transaccional (ATS) Mensual | Ene–Dic | 10–28 |
| ICE Mensual | Ene–Dic | 10–28 |
| IVA Semestral | Enero y Julio | 10–28 |
| ATS Semestral | Enero y Julio | 10–28 |
| Anexo RDEP | Enero | 10–28 |
| Anexo de Gastos Personales | Febrero | 10–28 |
| Renta Personas Naturales | Marzo | 10–28 |
| Renta Sociedades / RIMPE Emprendedor | Abril | 10–28 |
| Estados Financieros Supercias | Abril | 20 |
| Utilidades SUT | Abril | 10 |
| Renta RIMPE Negocio Popular | Mayo | 10–28 |
| REBEFICS / Partícipes / Dividendos ADI | Mayo | 10–28 |
| Declaración Patrimonial | Mayo | 10–28 |
| Patente Municipal | Mayo | 15 |
| Proyección de Renta (Semestre I) | Mayo | 15 |
| Proyección de Renta (Semestre II) | Octubre | 15 |
| Décimo Cuarto Sueldo | Marzo (Costa) / Agosto (Sierra) | 10 |
| Décimo Tercer Sueldo | Diciembre | 15 |

> **Regla del 9no dígito del RUC:** 1→10, 2→12, 3→14, 4→16, 5→18, 6→20, 7→22, 8→24, 9→26, 0→28.
> Si la fecha cae sábado o domingo, pasa al lunes.

### 2.2 Rutinas automáticas (sin que nadie las pida)

| Rutina | Cuándo | Qué hace |
|---|---|---|
| Tareas del calendario | Diario 08:00 | Crea las tareas del día, las asigna y manda el resumen |
| Alerta de firma electrónica | Diario 08:00 | Avisa 30 días antes de que venza la firma `.p12` |
| Cobranza de cartera | Días 1 al 5, 09:00 | Envía el estado de cuenta a quien debe |
| Recordatorio de promesas de pago | Diario 09:00 | Avisa las promesas vencidas o por vencer |
| Cargos recurrentes | Diario 09:05 | Recuerda a Mayra los cargos manuales |
| Proyección de Renta | 15 mayo y 15 octubre, 09:10 | Campaña preventiva al cliente |
| Reactivación del bot | Cada 15 minutos | Devuelve el chat al bot tras 60 min sin humano |
| Cobro por tarea completada | Al completar | Carga el valor en la cartera |

---

## 3. Cómo funciona una tarea, paso a paso

```
1. Llega el día de vencimiento.
2. El sistema crea la tarea, la asigna a una asistente y avisa a Mayra.
3. La asistente hace el trámite en el portal correspondiente.
4. Sube el archivo a la Bóveda Digital.
5. La tarea queda COMPLETADA.
6. El sistema carga el valor del servicio en la cartera del cliente.
```

Si la tarea ya existía, el sistema **no la duplica**. Si el archivo se sube dos veces, **no cobra dos veces**.

---

## 4. Qué sigue siendo manual

| Actividad | Quién |
|---|---|
| Presentar la declaración en el SRI / IESS / SUT / Supercias | Asistente (con la clave del cliente) |
| Poner el valor de cada servicio | Mayra, en la ficha del cliente |
| Negociar pagos y responder asesorías | Mayra |
| Revisar y aprobar casos especiales | Mayra |
| Cargar la cartera histórica | Mayra (la cartera vieja está incompleta) |

> El sistema **no presenta declaraciones**. Solo avisa, crea la tarea, recuerda y cobra.

---

## 5. Ejemplo real: diciembre 2026

Esto es lo que el sistema tiene programado para diciembre:

| Día | Tareas |
|---|---|
| 7 (lunes, porque el 5 es sábado) | Devolución de IVA: 13 |
| 10 | IVA 10 · Retenciones 4 · ICE 8 · ATS 3 |
| 14 | IVA 38 · ICE 21 · ATS 17 · Retenciones 4 |
| 15 | **IESS 50 · Décimo Tercero 52** |
| 16 | IVA 12 · ICE 5 · Retenciones 5 · ATS 5 |
| 18 | IVA 12 · Retenciones 4 · ICE 5 · ATS 5 |
| 21 | IVA 17 · Retenciones 5 · ICE 12 · ATS 5 |
| 22 | IVA 14 · Retenciones 4 · ICE 9 · ATS 5 |
| 24 | IVA 7 · ATS 4 · ICE 1 · Retenciones 1 |
| 28 | IVA 26 · Retenciones 4 · ICE 15 · ATS 13 |

**Total diciembre: 415 tareas.**

> Mañana (3 de diciembre) **no hay tareas**, porque ningún RUC vence el día 3. La primera tarea será el **7 de diciembre**.

---

## 6. Preguntas frecuentes

**¿Por qué mañana no aparece ninguna tarea?**
Porque el sistema solo crea tareas el día exacto de vencimiento. El 3 de diciembre no vence ninguna obligación.

**¿Por qué los servicios aparecen en $0?**
Porque el valor es distinto en cada cliente. Mayra lo coloca en la ficha, en la sección de servicios. Hasta que lo ponga, la tarea se crea pero no se cobra.

**¿La asistente ve los valores?**
No. El sistema oculta los montos y los datos financieros a las asistentes. Ellas ven el servicio y la tarea, pero no el precio.

**¿Qué pasa si el servidor está apagado a las 08:00?**
Ese día no se generan las tareas automáticas. Por eso el servidor debe estar encendido todos los días.

**¿El sistema presenta la declaración?**
No. El SRI no permite declarar por terceros. El sistema prepara todo alrededor: aviso, tarea, archivo y cobro.

---

## 7. Dónde se configura

- **Ficha del cliente → Editar Todo → Obligaciones:** se marcan los servicios que tiene el cliente.
- **Ficha del cliente → Ver Servicios → Editar:** Mayra pone el valor de cada servicio.
- **Tareas y Calendario:** se ven las tareas generadas y su estado.
- **Bóveda Digital:** se suben los archivos de las declaraciones.
