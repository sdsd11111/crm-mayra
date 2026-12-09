# Propuesta — Sección “Datos de Supercias” en la ficha de la empresa

**Fecha:** 8 de diciembre de 2026  
**Objetivo:** dejar documentada la propuesta para conversarla con la Ing. Mayra antes de implementarla.

---

## 1. Situación actual

Hoy la pantalla de **Supercias** ya permite:

- Elegir el cliente y la empresa/RUC.
- Generar por separado:
  - Informe de Gerente.
  - Notas a los Estados Financieros.
  - Acta de Asamblea.
- Ver el PDF final en vivo mientras se edita.
- Descargar cada PDF por separado.

El **Objeto social** ya se puede escribir y editar en el Informe. Además:

1. La primera vez se escribe manualmente.
2. Al generar/descargar el PDF, el sistema lo guarda para esa compañía.
3. La próxima vez que se elija esa empresa, se autocompleta.
4. Se guarda por **empresa/RUC**, no por cliente dueño.

La tabla nueva `SuperciasCompanyData` guarda por empresa:

- Objeto social.
- Fecha de constitución.
- Número de expediente.
- Ciudad de constitución.

Además, cada generación anual guarda un respaldo en `SuperciasRecord` (por empresa y año).

---

## 2. Lo que falta

Actualmente esos datos solo se pueden escribir desde la pantalla de **Supercias**. No se ven ni se editan desde la **ficha de la empresa** dentro del cliente.

La propuesta es agregar en la ficha de la empresa una sección llamada:

> **Datos de Supercias**

Con estos campos:

- Objeto social.
- Fecha de constitución.
- Número de expediente.
- Ciudad de constitución.
- Dirección de la oficina (para el Acta).
- Ciudad de la asamblea (para el Acta).
- Provincia (para el Acta).
- Presidente de la asamblea.
- Secretario(a) de la asamblea.
- Socios / accionistas y porcentaje de capital.

Esa sección leería y guardaría en `SuperciasCompanyData`, y la pantalla de Supercias la usaría automáticamente.

---

## 3. Por qué por empresa y no por cliente

Un mismo cliente dueño puede tener varias compañías/RUC. Cada compañía tiene su propio objeto social y sus propios datos de constitución.

Por eso **no se recomienda usar el campo de “Notas” del cliente** (`ClientOwner.notes`), porque es un dato general del cliente y se mezclaría entre empresas.

La ubicación correcta es la ficha de cada **empresa/RUC**.

---

## 4. Propuesta de ubicación en la ficha

Dentro del cliente → editar empresa → agregar una sección adicional:

```text
Datos de Supercias
─────────────────────────────
Objeto social:             [textarea]
Fecha de constitución:     [fecha]
Número de expediente:      [texto]
Ciudad de constitución:    [texto]
```

Visible para Mayra y, si ella lo autoriza, también para las asistentes.

---

## 5. Preguntas para Mayra

1. **¿Está de acuerdo con que estos datos se guarden por empresa/RUC y no por cliente dueño?**
   - Sí, cada compañía tiene su propio objeto social.
   - No, prefiere un solo dato por cliente.

2. **¿Quién debe poder editar esta sección?**
   - Solo Mayra.
   - Mayra y las asistentes.
   - Mayra, asistentes y cualquier usuario con acceso a clientes.

3. **¿El objeto social cambia de un año a otro?**
   - Normalmente no; se reutiliza.
   - Sí, puede cambiar y cada año debe poder corregirse.

4. **¿El objeto social es obligatorio para generar el Informe?**
   - Sí, no dejar generar sin objeto social.
   - No, si está vacío simplemente no se imprime esa frase.

5. **¿Tiene un documento o archivo con los objetos sociales de las compañías?**
   - Sí, lo comparte para importarlo.
   - No, se irá llenando empresa por empresa.
   - Solo lo tiene en los documentos físicos de cada compañía.

6. **Si un cliente tiene varias empresas, ¿quiere copiar el objeto social de una a otra?**
   - No, cada una es distinta.
   - Sí, agregar un botón “copiar de otra empresa” para casos similares.

7. **¿Quiere que esta sección también se vea en la ficha del cliente en modo solo lectura?**
   - Sí, para consulta rápida.
   - No, solo al editar la empresa.

8. **¿Quiere que el objeto social se use en el Acta o en las Notas?**
   - Solo en el Informe de Gerente.
   - También en el Acta.
   - También en las Notas.

9. **¿Quiere que las asistentes puedan llenar estos datos o solo Mayra?**
   - Las asistentes pueden llenarlos.
   - Solo Mayra.

10. **¿Quiere que el sistema avise cuando una empresa no tiene datos de Supercias cargados?**
    - Sí, mostrar una alerta antes de generar.
    - No, permitir generar igual.

---

## 6. Opciones de implementación

### Opción A — Recomendada

- Agregar la sección **“Datos de Supercias”** en la ficha de la empresa.
- Guardar en `SuperciasCompanyData`.
- La pantalla de Supercias lo autocompleta.
- No se toca la tabla principal de clientes.
- Funciona para todas las empresas y años.

### Opción B — Rápida pero menos ordenada

- Usar el campo de notas del cliente (`ClientOwner.notes`).
- Ventaja: no requiere tabla nueva.
- Desventaja: se mezclan empresas y notas generales del cliente.
- **No recomendada.**

### Opción C — Guardar en la tabla de empresas (`Taxpayer`)

- Agregar columnas de objeto social directamente a `Taxpayer`.
- Ventaja: queda junto a los datos fiscales.
- Desventaja: mezcla datos fiscales con datos de Supercias.
- Es viable, pero la opción A mantiene separado lo societario.

---

## 7. Criterios de aceptación (si se aprueba)

- [ ] La ficha de la empresa muestra la sección “Datos de Supercias”.
- [ ] Los 4 campos se guardan correctamente en la base de datos.
- [ ] Al abrir Supercias y elegir esa empresa, los campos se autocompletan.
- [ ] Si se edita el objeto social en la ficha, el cambio se refleja en Supercias.
- [ ] Si se edita en Supercias y se genera el PDF, el cambio se guarda para la próxima vez.
- [ ] Los datos son por empresa/RUC, no por cliente dueño.
- [ ] Se respetan los permisos que defina Mayra.

---

## 8. Automatización del Acta de Asamblea

La Acta que envió Mayra es una **Acta de disolución / liquidación**. Se acordó usar **solo esa plantilla** para el Acta.

### Qué se puede automatizar

1. **Datos fijos de la compañía (se llenan una vez por empresa/RUC):**
   - Razón social.
   - RUC.
   - Ciudad de la asamblea.
   - Provincia.
   - Dirección de la oficina.
   - Socios / accionistas y porcentaje.
   - Presidente de la asamblea.
   - Secretario(a).

2. **Datos de cada generación (se ajustan cuando se hace el acta):**
   - Fecha de la asamblea.
   - Hora de inicio y hora de cierre.
   - Fecha de corte del balance final.
   - Orden del día.
   - Detalle de cada resolución.
   - Observaciones propias del caso.

3. **Plantilla base:**
   - Al elegir la empresa, el sistema carga automáticamente la plantilla de disolución con los datos fijos.
   - Mayra solo ajusta fechas y el texto propio de ese caso.
   - La plantilla se puede regenerar con un botón si cambian los datos de la empresa.

### Dónde se guarda

- **Datos fijos:** `SuperciasCompanyData` (por empresa/RUC).
- **Acta generada de cada año:** `SuperciasRecord` (por empresa y año), incluyendo orden del día, resoluciones, detalle y fechas.
- **Ficha de la empresa:** la sección “Datos de Supercias” propuesta en este documento.

### Flujo recomendado

1. Primera vez:
   - Se llenan los datos fijos en la ficha de la empresa.
   - Se abre Supercias → Acta.
   - La plantilla aparece con los datos de la empresa.
   - Se ajustan fecha, hora, corte y resoluciones.
   - Se descarga el PDF.
   - El sistema guarda el acta del año.

2. Próxima vez:
   - Se elige la empresa y el año.
   - Si ya existe un acta de ese año, se carga automáticamente.
   - Si es un año nuevo, se carga la plantilla con los datos fijos.
   - Solo se ajusta lo específico.

### Preguntas adicionales para Mayra sobre el Acta

1. ¿Todas las actas son de **disolución/liquidación** o algunas son de aprobación anual?
2. ¿Los socios y porcentajes son siempre los mismos por empresa?
3. ¿El presidente y el secretario son fijos por empresa o cambian en cada asamblea?
4. ¿La dirección de la asamblea es siempre la misma oficina de la empresa?
5. ¿La fecha de corte del balance final se define manualmente en cada caso?
6. ¿Quiere que el acta del año anterior se cargue como base para el año siguiente?
7. ¿Quiere que el sistema avise si faltan socios, presidente o secretario antes de generar?

---

## 9. Nota sobre “Capital social” y “Bancos / Caja”

Esos campos **no forman parte del modelo de Informe de Gerente** que envió Mayra. Por eso se quitaron del formulario del Informe.

Se reflejan en las **Notas a los Estados Financieros**: se seleccionan las cuentas del Plan de Cuentas (`Capital Social`, `Caja/Bancos`, etc.) y se coloca su valor.

Si Mayra quiere que también aparezcan en el Informe, se puede agregar una frase adicional, pero ya no sería idéntico al modelo original. Confirmar con ella.
