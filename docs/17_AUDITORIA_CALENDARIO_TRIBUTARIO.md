# Auditoría del calendario tributario — CRM Mayra Castillo

**Fecha de auditoría:** 7 de diciembre de 2026
**Alcance:** contrastar la tabla de `docs/12_GUIA_AUTOMATIZACIONES_CONTADORA.md` contra:
1. el código real del sistema (`backend/src/utils/sriUtils.ts` y `SriTaskCronService.ts`),
2. los datos reales de la base (180 contribuyentes activos),
3. la normativa y calendarios oficiales de Ecuador (SRI, IESS, SCVS, MDT, Municipio de Loja).

> Este documento no cambia el sistema. Solo deja evidencia de qué coincide, qué está mal y qué es un recordatorio interno.

---

## 1. Resumen ejecutivo

- La **regla del 9no dígito** del SRI está bien implementada: 1→10, 2→12, 3→14, 4→16, 5→18, 6→20, 7→22, 8→24, 9→26, 0→28.
- El **traslado por sábado/domingo** funciona, pero **no considera feriados** y **no aplica la regla de fin de mes** del SRI (si el traslado cae al mes siguiente, debe usarse el último día hábil del mes en curso).
- Hay **3 errores legales claros**:
  1. **Anexo RDEP**: el sistema lo pone del 10 al 28 de enero. Lo correcto es **21 de enero al 7 de febrero**, según el 9no dígito.
  2. **REBEFICS**: el sistema lo pone en mayo. Lo correcto es **febrero, del 10 al 28**, según el 9no dígito. (El que sí es de mayo es el **ADI**).
  3. **Patente Municipal de Loja**: el sistema usa el 15 de mayo. El plazo oficial de Loja es el **30 de mayo**.
- Hay **fechas que son recordatorios internos, no plazos legales**: Supercias (20 abril vs 30 abril), Utilidades (10 abril vs pago 15 abril y registro SUT después), Décimo Cuarto (día 10 vs pago 15), Décimo Tercero (15 dic vs pago 24 dic) y Devolución de IVA 3ra Edad (día 5, sin plazo legal único).
- Hay **filas del catálogo que hoy no generan ninguna tarea** porque ningún cliente tiene esa casilla activa: Patente, Patrimonial, REBEFICS/ADI propio, RIMPE Popular.
- La tabla del documento dice **415 tareas en diciembre**; el cálculo real con la base actual da **414** (hay un IVA de más el 21 de diciembre en el documento).

---

## 2. Data real del CRM (solo lectura)

**Universo:** 180 contribuyentes activos.

| Régimen | Clientes |
|---|---:|
| MENSUAL | 83 |
| SEMESTRAL | 30 |
| ANUAL | 28 |
| COMPAÑÍA SUPERCIAS | 26 |
| DEVOLUCIÓN IVA 3RA EDAD | 13 |

**Casillas activas en la base:**

| Casilla | Clientes |
|---|---:|
| DECLA | 167 |
| IVA | 71 |
| ICE | 76 |
| ANEXO (ATS) | 66 |
| IESS | 47 |
| SALAR | 7 |
| SUT | 7 |
| SUPERCIAS | 31 |
| PATENTE | 0 |
| RETENCIONES | 0 |
| GASTOS PERSONALES | 0 |
| ANEXOS SOCIETARIOS | 0 |
| PATRIMONIAL | 0 |

**Otros datos:**
- `tipoRenta`: 26 SOCIEDAD, 13 PERSONA_NATURAL, 141 sin tipo.
- `anexoFrecuencia`: 180 sin dato.
- `region`: 180 sin dato (por eso el Décimo Cuarto se trata como Sierra).
- No hay clientes RIMPE Popular ni RIMPE Emprendedor en `tipoRenta`.

### Diciembre 2026: lo que el sistema realmente programó

| Obligación | Tareas | Fechas reales |
|---|---:|---|
| Devolución IVA 3ra Edad | 13 | 2026-12-07 (el 5 fue sábado) |
| IVA Mensual | 135 | 10, 14, 16, 18, 21, 22, 24 y 28 |
| ICE Mensual | 76 | mismas fechas |
| ATS Mensual | 57 | mismas fechas |
| Retenciones F103 | 31 | mismas fechas |
| Planillas IESS | 50 | 2026-12-15 |
| Décimo Tercero | 52 | 2026-12-15 |
| **Total** | **414** | |

### Año 2026 completo: obligaciones que sí se generan

| Obligación | Mes(es) | Cantidad | Fechas reales |
|---|---|---:|---|
| Devolución IVA 3ra Edad | Ene–Dic | 13/mes | día 5 ajustado |
| IVA Mensual | Ene–Dic | 135/mes | 10–28 ajustado |
| IVA Semestral | Ene y Jul | 29 | 10–28 ajustado |
| Retenciones F103 | Ene–Dic | 31/mes | 10–28 ajustado |
| ATS Mensual | Ene–Dic | 57/mes | 10–28 ajustado |
| ATS Semestral | Ene y Jul | 9 | 10–28 ajustado |
| ICE Mensual | Ene–Dic | 76/mes | 10–28 ajustado |
| Planillas IESS | Ene–Dic | 50/mes | día 15 ajustado |
| Anexo RDEP | Enero | 52 | 10–28 ajustado (❌ debe ser 21 ene–7 feb) |
| Gastos Personales | Febrero | 25 | 10–28 ajustado |
| Renta Personas Naturales | Marzo | 135 | 10–28 ajustado |
| Renta Sociedades | Abril | 31 | 10–28 ajustado |
| Utilidades SUT | Abril | 52 | 10 (recordatorio) |
| Supercias | Abril | 31 | 20 (recordatorio) |
| Anexos Societarios (REBEFICS/ADI) | Mayo | 31 | 10–28 ajustado (❌ REBEFICS es febrero) |
| Proyección Renta S1 | Mayo | 167 | 15 |
| Proyección Renta S2 | Octubre | 167 | 15 |
| Décimo Cuarto | Agosto | 52 | 10 (recordatorio) |
| Décimo Tercero | Diciembre | 52 | 15 (recordatorio) |
| Patente Municipal | — | 0 | nadie tiene la casilla |
| Patrimonial | — | 0 | nadie tiene la casilla |
| RIMPE Popular | — | 0 | no hay clientes de ese régimen |

---

## 3. Contraste fila por fila

Leyenda:
- ✅ Coincide con Ecuador.
- ⚠️ Coincide como **recordatorio interno**, pero no es el plazo legal.
- ❌ No coincide / hay que corregir.

| # | Obligación | Tabla del documento | Lo que hace el código | Realidad Ecuador 2026 | Estado |
|---|---|---|---|---|---|
| 1 | Devolución IVA 3ra Edad / Discapacidad | Ene–Dic, día 5 | Día 5 ajustado a hábil | No tiene plazo legal único: la solicitud es mensual, "a mes vencido", y se puede pedir hasta 5 años después | ⚠️ Recordatorio interno |
| 2 | Planillas IESS | Ene–Dic, día 15 | Día 15 ajustado | Día 15 del mes siguiente; si cae fin de semana/feriado, siguiente día hábil | ✅ |
| 3 | IVA Mensual (F104) | Ene–Dic, 10–28 | 10–28 según 9no dígito | 10–28 según 9no dígito | ✅ (con falla de fin de mes, ver §4.1) |
| 4 | Retenciones F103 | Ene–Dic, 10–28 | 10–28 | 10–28 según 9no dígito | ✅ |
| 5 | ATS Mensual | Ene–Dic, 10–28 | 10–28 | 10–28 según 9no dígito | ✅ (solo para obligados) |
| 6 | ICE Mensual | Ene–Dic, 10–28 | 10–28 | 10–28 según 9no dígito | ✅ |
| 7 | IVA Semestral | Ene y Jul, 10–28 | Ene y Jul, 10–28 | Enero (semestre jul–dic) y julio (ene–jun), 10–28 | ✅ |
| 8 | ATS Semestral | Ene y Jul, 10–28 | Ene y Jul, 10–28 | Enero y julio, 10–28 | ✅ (si aplica) |
| 9 | **Anexo RDEP** | **Enero, 10–28** | **Enero, 10–28** | **21 ene–7 feb según 9no dígito** | ❌ **Corregir** |
| 10 | Gastos Personales | Febrero, 10–28 | Febrero, 10–28 | Febrero, 10–28 | ✅ |
| 11 | Renta Personas Naturales | Marzo, 10–28 | Marzo, 10–28 | Marzo, 10–28 | ✅ |
| 12 | Renta Sociedades | Abril, 10–28 | Abril, 10–28 | Abril, 10–28 | ✅ |
| 13 | RIMPE Emprendedor | Abril, 10–28 | Abril (cualquier RIMPE Emprendedor) | **Sociedad: abril. Persona natural: mayo** | ❌ si es persona natural |
| 14 | **Estados Financieros Supercias** | **Abril, 20** | **Abril, 20** | **30 de abril** (2026 prorrogado al 4 de mayo por feriado) | ⚠️ Recordatorio 20; legal 30 |
| 15 | **Utilidades SUT** | **Abril, 10** | **Abril, 10** | **Pago: 15 de abril. Registro SUT: 20 abr–20 may (díg. 1–5) o 21 may–21 jun (6–0)** | ⚠️ Recordatorio 10; legal 15 + registro posterior |
| 16 | Renta RIMPE Negocio Popular | Mayo, 10–28 | Mayo, 10–28 | Mayo, 10–28 (persona natural) | ✅ (no hay clientes hoy) |
| 17 | **REBEFICS** | **Mayo, 10–28** | **Mayo, 10–28** | **Febrero, 10–28** | ❌ **Corregir** |
| 18 | Dividendos ADI | Mayo, 10–28 | Mayo, 10–28 | Mayo, 10–28 | ✅ |
| 19 | Declaración Patrimonial | Mayo, 10–28 | Mayo, 10–28 | Mayo, 10–28 (personas naturales sobre el umbral de activos) | ✅ (no hay clientes hoy) |
| 20 | **Patente Municipal (Loja)** | **Mayo, 15** | **Mayo, 15** | **30 de mayo** en Loja | ❌ **Corregir** (recordatorio 15; legal 30) |
| 21 | Proyección de Renta (S1) | Mayo, 15 | Mayo, 15 | No es obligación legal: es campaña interna | ⚠️ Servicio interno |
| 22 | Proyección de Renta (S2) | Octubre, 15 | Octubre, 15 | No es obligación legal: es campaña interna | ⚠️ Servicio interno |
| 23 | **Décimo Cuarto** | **Marzo (Costa) / Agosto (Sierra), 10** | **Día 10** | **Pago: 15 marzo (Costa) / 15 agosto (Sierra). Registro SUT: 20 mar–20 abr / 20 ago–20 sep** | ⚠️ Recordatorio 10; legal 15 |
| 24 | **Décimo Tercero** | **Diciembre, 15** | **Diciembre, 15** | **Pago: 24 de diciembre. Registro SUT: 5 ene–5 feb (díg. 1–5) o 6 feb–6 mar (6–0)** | ⚠️ Recordatorio 15; legal 24 |

---

## 4. Errores técnicos adicionales

### 4.1 Regla de fin de mes del SRI

El SRI dice: si el traslado por fin de semana o feriado **cae al mes siguiente**, la fecha límite es el **último día hábil del mes en curso**.

El código `adjustToNextBusinessDay()` solo suma días y no controla el cambio de mes.

**Caso real detectado:** febrero 2026, noveno dígito 0 → 28 de febrero (sábado). El sistema lo programa el **lunes 2 de marzo**; lo correcto es el **viernes 27 de febrero**.

### 4.2 Feriados

El código solo considera sábado y domingo. No considera feriados nacionales ni locales.

Ejemplo 2026: el **10 de agosto** (lunes) es feriado nacional y el sistema lo usa como fecha del Décimo Cuarto.

### 4.3 Utilidades solo para obligados a llevar contabilidad

El sistema usa `hasEmployees` (tener IESS/SALAR/SUT) para crear la tarea de Utilidades. La ley obliga a pagar utilidades solo a empleadores **obligados a llevar contabilidad**. Hay 52 clientes a los que hoy se les crea la tarea; habría que validar cuántos realmente están obligados.

### 4.4 RIMPE Emprendedor

- **Renta:** sociedad → abril; persona natural → mayo. El código pone abril a cualquier `isRimpeEmprendedor`.
- **IVA:** el RIMPE Emprendedor declara IVA **semestral** (enero/julio). El código puede ponerlo mensual si el régimen está como `MENSUAL` o si tiene `checkIva`.

Hoy no hay clientes con `tipoRenta` RIMPE, así que no impacta la data actual, pero el código quedaría mal cuando se active uno.

### 4.5 Región del Décimo Cuarto

Los 180 clientes tienen `region` vacío. El sistema asume Sierra (agosto). Si entra un cliente de Costa, hay que marcar su región o el Décimo Cuarto saldrá en el mes equivocado.

### 4.6 Proyección de Renta

El sistema crea **167 tareas** en mayo y **167 en octubre** porque se dispara con `checkDecla`. No es una obligación legal; es una campaña comercial. Habría que decidir si se genera para todos o solo para quienes contrataron el servicio.

---

## 5. Lo que sí está bien

- La tabla del 9no dígito está correcta.
- El traslado de sábado/domingo funciona (salvo el caso de fin de mes).
- El calendario de IVA, retenciones, ATS, ICE, IVA semestral, ATS semestral, gastos personales, renta PN, renta sociedades, RIMPE Popular, ADI, patrimonial e IESS coincide con Ecuador.
- La tarea del 7 de diciembre de Devolución IVA es correcta: el 5 fue sábado y se trasladó al lunes.
- La data real de diciembre (414 tareas) es coherente con la tabla, salvo el total del documento (415) y el IVA del 21 de diciembre (16, no 17).

---

## 6. Recomendaciones priorizadas

### Prioridad 1 — errores legales
1. Corregir **Anexo RDEP** a 21 enero–7 febrero.
2. Mover **REBEFICS** a febrero (10–28) y dejar **ADI** en mayo.
3. Corregir **Patente Municipal de Loja** a 30 de mayo.
4. Corregir la **regla de fin de mes** (último día hábil del mes en curso).
5. Separar **RIMPE Emprendedor sociedad (abril)** de **persona natural (mayo)**.

### Prioridad 2 — claridad para Mayra y las asistentes
6. En la guía, marcar como **"recordatorio interno"** las fechas de Supercias, Utilidades, Décimos y Devolución IVA, indicando aparte la fecha legal.
7. Renombrar **"Proyección de Renta"** como **servicio interno**, no obligación.
8. Separar **"pago de utilidades"** de **"registro en SUT"**, porque tienen fechas distintas.

### Prioridad 3 — robustez
9. Agregar **feriados nacionales y locales** al cálculo.
10. Validar que Utilidades solo se cree para **obligados a llevar contabilidad**.
11. Completar el campo **región** de los clientes.
12. Revisar el IVA de **RIMPE Emprendedor** (debe ser semestral).

### Prioridad 4 — datos
13. Decidir si se activan las casillas de **Patente, Patrimonial y REBEFICS/ADI** para los clientes que correspondan. Hoy están en 0.

---

## 7. Fuentes oficiales consultadas

- SRI — Calendario tributario 2026: https://srienlinea.ec/calendario
- SRI — Calendario de responsabilidades tributarias: https://www.sri.gob.ec/calendario-responsabilidades-tributarias
- SRI — IVA, plazos por 9no dígito: https://www.sri.gob.ec/impuesto-al-valor-agregado-iva
- SRI — RDEP (Resolución NAC-DGERCGC24-00000037): https://www.sri.gob.ec/
- SRI — REBEFICS (Resolución NAC-DGERCGC24-00000033): https://www.sri.gob.ec/
- SRI — ADI, mayo 2026: Boletín NAC-COM-26-027
- SRI — RIMPE personas naturales, mayo 2026: Boletín NAC-COM-26-026
- SRI — Declaración patrimonial: Resolución NAC-DGERCGC17-00000310
- IESS — Pago de planillas hasta el día 15: https://www.iess.gob.ec/
- SCVS — Estados financieros 2025: plazo 30 abril 2026, prorrogado al 4 mayo 2026
- MDT — Acuerdo MDT-2023-140: pago y registro de décimos y utilidades
- Municipio de Loja — Patente Municipal 2026: plazo 30 de mayo

---

*Auditoría realizada contra la base real del CRM y fuentes oficiales. No se modificó ningún dato.*
