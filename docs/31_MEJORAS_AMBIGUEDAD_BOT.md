# Mejoras para entender el habla ambigua (enfoque LLM + herramientas)

**Fecha:** 14 de diciembre de 2026

El bot **no es determinista**: el modelo (DeepSeek) sigue siendo quien entiende el lenguaje, la ambigüedad y decide qué herramienta usar. Lo que se mejoró es lo que las herramientas y el contexto le entregan al modelo.

---

## 1. Herramientas nuevas / mejoradas

### `send_client_document` — parámetro `period`
Acepta expresiones relativas que el cliente dice en lenguaje natural:

| `period` | Significado |
|---|---|
| `ultima` | La más reciente disponible de la categoría |
| `anterior` | La anterior a la más reciente (penúltima) |
| `mes_pasado` | Mes anterior al actual (zona horaria Ecuador) |
| `mes_actual` | Mes en curso |
| `anio_actual` | Año en curso |
| `anio_pasado` | Año anterior |

- El modelo entiende la frase ("la del mes pasado", "la anterior") y pasa el `period`; la herramienta resuelve el período real contra el calendario de Ecuador.
- Si el cliente **no menciona período**, el modelo omite `year`, `month` y `period` → la herramienta devuelve el documento más reciente.
- Si el período no existe, devuelve la lista de **períodos disponibles** y una instrucción para ofrecer alternativas (no sigas adivinando meses).

### `list_client_documents` — nueva herramienta
Lista los documentos reales de la bóveda del cliente (categoría, año, mes, título), opcionalmente filtrados por categoría o RUC. El bot la usa para ofrecer opciones concretas ("Tengo: 1) Feb 2026, 2) Dic 2026, ¿cuál le envío?").

### `sendClientDocument` ya no es interceptado antes del LLM
Se eliminó el atajo determinista para "la última declaración": ahora todo pasa por el modelo, que puede atender mensajes compuestos ("mándame la última del IVA y dime mi saldo") sin que una parte se pierda.

---

## 2. Más contexto para el modelo

- **`documents` en el perfil del cliente:** la IA recibe la lista real de documentos (categoría, año, mes) que existen en la bóveda, para no suponer ni inventar meses.
- **Última pregunta del bot:** el prompt incluye explícitamente el último mensaje del bot para interpretar respuestas cortas ("sí", "no", "1", "esa", "el que sea").
- **Memoria:** el resumen ahora comprime los mensajes que van saliendo de la ventana de los últimos 10 (antes se quedaba pegado a los primeros).

---

## 3. Red de seguridad contra bucles

Si el cliente pide un documento que no está y se repite **2 veces seguidas** la misma categoría en menos de 30 minutos, el bot deja de intentar y **transfiere el caso a Operativa** con el resumen (el sistema ya marcó el ticket como "requiere atención humana").

---

## 4. Qué se mantiene determinista (por seguridad o datos exactos)

- PIN, claves SRI/IESS/SUT/firma (validación y entrega).
- Vínculo de número nuevo por RUC (confirmación "sí" ya guardada).
- Consultas exactas a la base de datos.
- Enmascarado de credenciales.

Nada de eso reemplaza la comprensión del lenguaje: son permisos y datos.

---

## 5. Estilo humano y listas largas

- **Listas largas:** `list_client_documents` devuelve como máximo 5 documentos (los más recientes), el total y los años disponibles. Si hay más, el bot dice "… y N más" y ofrece filtrar por año. El prompt prohíbe listar más de 4-5 opciones.
- **Emojis y viñetas:** el prompt pide 1 emoji con moderación (no en todos los mensajes) y usar viñetas `•` separadas por saltos de línea cuando enumera opciones, servicios o documentos solicitados.
- **Mensajes en burbujas humanas:** `HumanBubbleSkill` ahora divide una respuesta en hasta 3 mensajes:
  - por párrafos (`\n\n`),
  - separando introducción + lista con viñetas,
  - o en el inicio de la última oración cuando es un mensaje largo.
  Entre burbuja y burbuja hay una pausa aleatoria de ~0.9–1.7 s.
  El prompt pide separar ideas (confirmación + pregunta) con una línea en blanco para que salgan como dos mensajes naturales.

---

## 6. Pruebas

`npm run test:bot-hardening` → **22/22** ✅, incluyendo resolución de períodos relativos, zona horaria de Ecuador y división en burbujas humanas.

*Archivo: `docs/31_MEJORAS_AMBIGUEDAD_BOT.md`*
