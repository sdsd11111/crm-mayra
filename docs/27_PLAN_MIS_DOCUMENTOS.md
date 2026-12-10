# PLAN — MÓDULO "MIS DOCUMENTOS" (Explorador tipo Windows)

> Objetivo: que Mayra pueda subir, organizar y encontrar sus propios archivos dentro del CRM,
> con carpetas y subcarpetas, arrastrar y soltar, iconos reconocibles y un buscador inteligente.
> Fecha: 2026-12-10 · Estado: propuesta para aprobación.

---

## 1. Interpretación del pedido (alcance)

Se crea un módulo NUEVO y separado de la Bóveda Digital por cliente:

| | Bóveda Digital (ya existe) | Mis Documentos (nuevo) |
| :--- | :--- | :--- |
| ¿Para quién? | Expediente tributario de cada cliente/empresa | Archivos personales/de trabajo de Mayra |
| Organización | Tabla plana por categoría, año y RUC | Carpetas y subcarpetas libres |
| Uso | Declaraciones, ATS, RUC, firmas, etc. | Fotos, contratos, plantillas, respaldos, lo que ella suba |
| Vista | Tabla con filtros | Explorador de archivos con iconos |

No se toca ni se migra la Bóveda actual: los documentos existentes siguen funcionando igual.
Más adelante se puede agregar la acción "Guardar en Mis Documentos" desde la Bóveda o desde WhatsApp.

**Supuestos a confirmar:**
1. "Mis Documentos" es personal de Mayra (solo `ADMIN_MAYRA`). Si las asistentes deben verla, se define permiso de solo lectura.
2. No reemplaza la Bóveda: es un módulo adicional en el menú lateral.
3. Los archivos se guardan en Bunny.net y, si no hay credenciales, en `backend/uploads` (igual que hoy).

---

## 2. Experiencia de usuario (diseño tipo Windows Explorer)

### 2.1 Estructura de pantalla

```
┌─────────────────────────────────────────────────────────────────────────────┐
│  Mis Documentos                                       [Buscar archivos...]  │
├─────────────────────────────────────────────────────────────────────────────┤
│  [+ Nuevo ▾] [⬆ Subir]  │  Inicio > Contratos > 2026  │  [Ordenar ▾] [Ver ▾]│
├──────────────────┬──────────────────────────────────────────────────────────┤
│  ACCESO RÁPIDO   │  ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐             │
│  🏠 Inicio       │  │ 📁     │ │ 📁     │ │ 🖼     │ │ 📄     │             │
│  🖼 Imágenes     │  │Clientes│ │Contra..│ │foto... │ │acta... │             │
│  📄 Documentos   │  └────────┘ └────────┘ └────────┘ └────────┘             │
│  🕘 Recientes    │  ┌────────┐ ┌────────┐                                   │
│  🗑 Papelera     │  │ 📁     │ │ 📁     │   ← zonas de arrastre             │
│                  │  └────────┘ └────────┘                                   │
│  CARPETAS        │                                                          │
│  ▾ Contratos     │  (arrastrar archivos aquí para subir)                    │
│    ▸ 2025        │                                                          │
│    ▸ 2026        │                                                          │
│  ▸ Plantillas    │                                                          │
└──────────────────┴──────────────────────────────────────────────────────────┘
```

### 2.2 Elementos clave

- **Barra superior:** buscador inteligente global (siempre visible) + botón "Nuevo" (carpeta / subir archivos / subir imagen).
- **Migas de pan (breadcrumbs):** `Inicio > Contratos > 2026`; cada nivel clickeable. Siempre se sabe dónde está.
- **Panel izquierdo:** "Acceso rápido" (vistas inteligentes) + árbol de carpetas expandible como en Windows.
- **Zona principal:** cuadrícula de iconos grandes. Primero carpetas, luego archivos, ambos ordenables.
- **Tarjeta de carpeta:** icono de carpeta amarilla (estilo Windows), nombre en 2 líneas, contador de elementos. Doble clic entra; clic derecho abre menú.
- **Tarjeta de archivo:** miniatura real para imágenes (`object-cover`), icono de color por tipo para PDF/Word/Excel/ZIP (rojo/azul/verde/gris), nombre, tamaño y fecha.
- **Selección:** clic selecciona (resaltado azul suave), Ctrl+clic multiselección, Shift+clic rango; doble clic abre/descarga.
- **Menú contextual (clic derecho):** Abrir, Renombrar, Mover a…, Descargar, Enviar a Bóveda (fase posterior), Eliminar.
- **Arrastrar y soltar:**
  - Soltar archivos sobre el área vacía → los sube a la carpeta actual.
  - Soltar archivos sobre una carpeta → los sube dentro de esa carpeta.
  - Arrastrar una carpeta/archivo sobre otra carpeta → lo mueve.
  - Overlay azul punteado con texto "Suelta para subir" al arrastrar desde el escritorio.
- **Vista:** iconos grandes (por defecto) y lista compacta. Recordar preferencia en `localStorage`.
- **Estados:** vacío ("Esta carpeta está vacía…"), cargando (skeleton), error con reintento.
- **Móvil:** panel de árbol como drawer, cuadrícula de 2–3 columnas, botón "Subir" siempre visible (el drag & drop no existe en móvil).
- **Feedback:** toasts de éxito/error, barra de progreso por archivo, confirmación al eliminar.

### 2.3 Estilo visual (respetando `DESIGN.md`)

- Fondo degradado claro `#EEF3FA → #E2EAF6`; contenedores blancos `rounded-2xl`, borde `slate-200`, sombra suave.
- Acento azul actual del CRM `#166BA3` (el usado en las pantallas de cliente) y textos `#1E2A3C`.
- Carpeta: ilustración/ícono ámbar `#F5B942` con pestaña, igual que la captura de Windows.
- Selección: `bg-[#166BA3]/10` + borde `#166BA3`.
- Sin glassmorphism exagerado dentro del explorador: debe sentirse denso y rápido, como el Explorador de Windows.
- Tipografía Inter ya existente; nombres a 12–13 px, metadatos 10–11 px.

---

## 3. Vistas inteligentes (sin carpetas físicas)

Se calculan por consulta, no ocupan espacio:

| Vista | Contenido |
| :--- | :--- |
| Inicio | Raíz del árbol (carpetas + archivos sueltos) |
| Imágenes | Archivos con MIME `image/*` |
| Documentos | PDF, Word, Excel, TXT, CSV |
| Recientes | Subidos/modificados en los últimos 30 días |
| Papelera | Eliminados (soft delete), con opción restaurar / vaciar |

"Favoritos" queda como mejora opcional (estrella + tabla de favoritos) si Mayra lo pide.

---

## 4. Modelo de datos (nuevo, aditivo)

Se agregan 2 tablas. **No se modifica** `Document` ni la Bóveda.

```prisma
model DocFolder {
  id         Int         @id @default(autoincrement())
  name       String      @db.VarChar(150)
  parentId   Int?
  parent     DocFolder?  @relation("DocFolderTree", fields: [parentId], references: [id], onDelete: Cascade)
  children   DocFolder[] @relation("DocFolderTree")

  ownerId    Int
  owner      User        @relation("DocFolderOwner", fields: [ownerId], references: [id])

  files      DocFile[]
  createdAt  DateTime    @default(now())
  updatedAt  DateTime    @updatedAt
  deletedAt  DateTime?

  @@unique([ownerId, parentId, name])
  @@index([ownerId, parentId])
}

model DocFile {
  id           Int        @id @default(autoincrement())
  folderId     Int?
  folder       DocFolder? @relation(fields: [folderId], references: [id], onDelete: Cascade)

  ownerId      Int
  owner        User       @relation("DocFileOwner", fields: [ownerId], references: [id])

  name         String     @db.VarChar(200)   // nombre visible (editable)
  originalName String     @db.VarChar(255)
  mimeType     String     @db.VarChar(120)
  extension    String     @db.VarChar(20)
  sizeBytes    Int                            // 50 MB máximo → cabe en Int
  storagePath  String     @db.VarChar(500)
  url          String     @db.Text

  uploadedById Int
  uploadedBy   User       @relation("DocFileUploader", fields: [uploadedById], references: [id])

  createdAt    DateTime   @default(now())
  updatedAt    DateTime   @updatedAt
  deletedAt    DateTime?

  @@index([ownerId, folderId])
  @@index([ownerId, deletedAt])
  @@index([ownerId, mimeType])
}
```

Notas:
- `deletedAt` = papelera; no se borra el archivo físico de inmediato.
- Borrar una carpeta elimina en cascada sus subcarpetas y registros; antes se pide confirmación y se recomienda mover a papelera.
- `sizeBytes` en `Int` alcanza hasta 2 GB; el límite real será 50 MB por archivo.
- En `User` se agregan las relaciones inversas (`DocFolderOwner`, `DocFileOwner`, `DocFileUploader`).

Migración: `prisma db push` es aditivo. **Antes de aplicarlo en producción, correr el backup existente** (`backup_mayra_vps.ps1`).

---

## 5. Backend — API propuesta

Router nuevo: `backend/src/routes/docDrive.ts`, montado en `/api/doc-drive`.
Todas las rutas con `authenticateToken` y verificación `ownerId === req.user.id` (ADMIN).
Si se habilita para asistentes: solo lectura y sin carpetas marcadas como privadas.

| Método | Ruta | Función |
| :--- | :--- | :--- |
| GET | `/api/doc-drive/tree` | Árbol completo de carpetas del usuario (para el panel izquierdo) |
| GET | `/api/doc-drive/items?folderId=&view=` | Contenido de una carpeta o vista (`home/images/docs/recent/trash`) |
| GET | `/api/doc-drive/search?q=&type=&from=&to=` | Búsqueda global (nombre, carpeta, extensión) |
| POST | `/api/doc-drive/folders` | Crear carpeta `{ name, parentId }` |
| PATCH | `/api/doc-drive/folders/:id` | Renombrar o mover `{ name?, parentId? }` (valida ciclos) |
| DELETE | `/api/doc-drive/folders/:id` | Enviar carpeta (y contenido) a papelera |
| POST | `/api/doc-drive/upload` | Subir 1–20 archivos `multipart/form-data` + `folderId` |
| PATCH | `/api/doc-drive/files/:id` | Renombrar o mover archivo |
| DELETE | `/api/doc-drive/files/:id` | Enviar archivo a papelera |
| POST | `/api/doc-drive/files/:id/restore` | Restaurar de papelera |
| DELETE | `/api/doc-drive/trash` | Vaciar papelera (borra registros y archivos físicos) |
| GET | `/api/doc-drive/files/:id/download` | Descarga autenticada (`Content-Disposition`) |
| GET | `/api/doc-drive/files/:id/preview` | Previsualización inline (imágenes/PDF) |
| GET | `/api/doc-drive/stats` | Uso total y por tipo (opcional, para el pie del panel) |

Reglas de validación:
- Nombre de carpeta/archivo: 1–150/200 caracteres, sin `/ \ : * ? " < > |`, sin terminar en punto o espacio.
- Nombre único dentro del mismo padre (por usuario).
- MIME permitido: imágenes (`jpeg/png/webp/gif`), PDF, Word, Excel, CSV, TXT, ZIP, RAR. Rechazar ejecutables.
- 50 MB por archivo; máximo 20 archivos por subida.
- El path de almacenamiento lo genera el servidor (nunca se confía en el nombre del cliente) → evita path traversal.
- Descarga siempre a través del backend autenticado; no exponer rutas locales.

Almacenamiento (`BunnyStorageService`):
- Nuevo método `uploadDriveFile({ folderPath, fileName, buffer, contentType })`.
- Ruta: `mis-documentos/{Carpeta}/{Subcarpeta}/{nombreArchivo}` — **la misma estructura de carpetas que se ve en el CRM**.
- Fallback local: `backend/uploads/mis-documentos/...`.
- En `trash` se elimina el objeto de Bunny o el archivo local al vaciar papelera.

### 5.1 Reflejo real de carpetas en Bunny.net (requisito de Mayra)

Mayra debe poder entrar al panel de Bunny y ver el mismo orden que en el CRM. Reglas:

1. **Nombres legibles:** se conservan los nombres de carpeta saneados (sin `/:*?"<>|`), con espacios normales. Ejemplo:
   `mis-documentos/Contratos/2026/Contrato Perez.pdf`
2. **Carpetas vacías:** Bunny no tiene carpetas reales, solo prefijos de archivos. Para que una carpeta recién creada aparezca en Bunny, se sube un marcador invisible `.keep` (0 bytes). El CRM lo ignora al listar. Así Mayra ve la carpeta aunque esté vacía.
3. **Renombrar/mover carpeta:** como en Bunny la ruta es la clave del archivo, el backend copia cada archivo al nuevo prefijo y borra el anterior. Se hace en segundo plano con barra de progreso y rollback si falla.
4. **Renombrar archivo:** se copia al nuevo nombre y se borra el anterior (misma operación).
5. **Papelera:** los archivos eliminados se mueven a `mis-documentos/_Papelera/{nombre}`; al vaciar la papelera se borran definitivamente.
6. **Nunca** se usa el nombre original directamente como ruta: se sanitiza en el servidor para evitar path traversal.

> Nota: **todo el CRM usa una sola zona: `mayracrm`** (pull zone `https://mayracrm.b-cdn.net`). Ahí se verán las carpetas `clientes/` (Bóveda + chat de WhatsApp) y `mis-documentos/` (nuevo módulo). La zona antigua `mvps` queda únicamente como origen de la migración y respaldo temporal; no se usa para archivos nuevos.

---

## 6. Buscador inteligente (sin depender de IA)

Búsqueda en dos niveles:
1. **Dentro de la carpeta actual:** filtrado instantáneo en cliente (0 ms percibido).
2. **Global:** al escribir, debounce 250 ms y consulta al backend; resultados agrupados por carpeta, con la ruta visible.

"Inteligente" significa:
- Ignora mayúsculas, tildes y signos: `"declaracion"` encuentra `"Declaración"`.
- Multi-palabra en cualquier orden: `"contrato 2026"` encuentra `"CONTRATO-2026.pdf"`.
- Tolerancia a 1 error de tipeo (distancia Levenshtein ≤ 1) en palabras de 4+ letras.
- Sinónimos de extensión: `foto` → jpg/png/webp; `pdf` → pdf; `excel` → xls/xlsx/csv.
- Prioriza: coincidencia exacta al inicio del nombre > todas las palabras > coincidencia parcial > fuzzy.
- Muestra **recientes** y **sugerencias** al enfocar el buscador vacío.
- Búsqueda por nombre de carpeta y por ruta completa (`Contratos/2026/...`).
- Búsqueda por fecha opcional (`desde/hasta`) y por tipo (mínimos filtros, ver §7).

Fase 2 (opcional, si Mayra lo pide): extracción de texto de PDFs para buscar por contenido.
No se incluye en la primera entrega porque requiere una librería pesada y proceso en segundo plano.

---

## 7. Filtros (pocos, como pidió Mayra)

Solo 3 controles, dentro de un botón "Filtros" para no llenar la pantalla:

1. **Tipo:** Todos / Carpetas / Imágenes / PDF / Word / Excel / Otros.
2. **Fecha:** Cualquier fecha / Últimos 7 días / Últimos 30 días / Este año.
3. **Orden:** Nombre A–Z / Más reciente / Más antiguo / Tamaño.

Nada de categorías tributarias, RUC ni años fiscales: eso pertenece a la Bóveda, no a este módulo.
Los filtros activos se muestran como chips removibles.

---

## 8. Frontend — archivos a crear

```
frontend/src/app/documentos/page.tsx          ← ruta /documentos
frontend/src/components/doc-drive/
  FileExplorer.tsx        ← estado central, layout, selección
  ExplorerToolbar.tsx     ← Nuevo, Subir, Ordenar, Ver, breadcrumbs
  FolderTree.tsx          ← árbol + acceso rápido
  Breadcrumbs.tsx
  FileGrid.tsx            ← cuadrícula iconos / vista lista
  FileCard.tsx            ← carpeta o archivo + miniatura/icono
  UploadDropzone.tsx      ← overlay y cola de subida
  ContextMenu.tsx
  RenameModal.tsx
  ConfirmDeleteModal.tsx
  SearchBar.tsx           ← buscador inteligente + sugerencias
  EmptyState.tsx
frontend/src/types/docDrive.ts
frontend/src/utils/smartSearch.ts             ← normalización, score, fuzzy
```

Cambios mínimos:
- `Sidebar.tsx`: nuevo ítem "Mis Documentos" (`FolderOpen`) entre Clientes y WhatsApp; también en la barra móvil.
- Sin dependencias nuevas: drag & drop con HTML5 nativo y `lucide-react` ya instalado.
- Estado con `useState`/`useCallback` como el resto del CRM; no se introduce Redux ni librerías de tablas.

---

## 9. Fases de implementación y estimación

| Fase | Entregable | Estimación |
| :--- | :--- | :--- |
| 0 | Modelo Prisma + `db push` + backup + método de storage | 0.5–1 día |
| 1 | API completa (CRUD, upload, descarga, papelera, búsqueda) + permisos | 1–1.5 días |
| 2 | Shell del explorador: sidebar, árbol, breadcrumbs, toolbar, grid/list | 1.5–2 días |
| 3 | Crear/renombrar/mover carpetas, subida múltiple, drag & drop, menú contextual, multiselección | 1.5–2 días |
| 4 | Buscador inteligente, filtros, vistas rápidas, papelera, toasts | 1 día |
| 5 | Responsive móvil, QA manual, seed de carpetas iniciales, despliegue y documentación | 0.5–1 día |

**Total: ~6–8 días de desarrollo.**

### Carpetas iniciales sugeridas (seed)
`Contratos`, `Clientes`, `Plantillas`, `Comprobantes`, `Imágenes`, `Respaldos`.
Se crean solo si el usuario no tiene ninguna carpeta; no se imponen.

---

## 10. Criterios de aceptación

- [ ] "Mis Documentos" aparece en el menú y abre en `/documentos` sin afectar la Bóveda.
- [ ] Se puede crear carpeta, subcarpeta, renombrar, mover y eliminar (con papelera).
- [ ] Se pueden subir varias imágenes/PDF a la vez con arrastrar y soltar y ver el progreso.
- [ ] Las imágenes muestran miniatura; los demás archivos muestran icono por tipo.
- [ ] Doble clic abre/descarga; clic derecho muestra acciones.
- [ ] El árbol, las migas de pan y el botón "Atrás" del navegador mantienen la ubicación.
- [ ] El buscador encuentra por nombre, ruta y extensión ignorando tildes, en <300 ms.
- [ ] Los filtros de tipo/fecha/orden funcionan y se pueden limpiar.
- [ ] Papelera permite restaurar y vaciar; vaciar borra también el archivo físico.
- [ ] Funciona en escritorio y móvil (en móvil, subida por botón).
- [ ] Un usuario no puede ver ni descargar archivos de otro (validación en backend).
- [ ] La Bóveda y los módulos existentes siguen funcionando sin cambios.

---

## 11. Riesgos y decisiones pendientes

| Tema | Riesgo / decisión |
| :--- | :--- |
| Base de datos productiva | `db push` es aditivo, pero **hacer backup antes**. No hay carpeta de migraciones; conviene empezar a versionarlas. |
| Espacio de almacenamiento | Definir si los archivos van a Bunny (recomendado) o quedan en el VPS. El fallback local debe entrar en el backup. |
| Duplicados con Bóveda | Se mantienen separados a propósito. Se puede agregar "Enviar a Bóveda" después. |
| Asistentes | Por defecto el módulo es solo de Mayra. Si debe ser compartido, definir lectura vs escritura. |
| Archivos grandes | Límite 50 MB y 20 archivos por lote; avisar en UI. |
| Seguridad | Descargas autenticadas, MIME validado, nombres saneados, sin ejecutables. |
| Móvil | Drag & drop no disponible: botón "Subir" como alternativa. |

---

## 12. Lo que NO incluye esta primera versión

- Edición de imágenes o documentos dentro del CRM.
- Versionado de archivos.
- Compartir carpetas con enlaces públicos.
- Búsqueda por contenido de PDFs (fase posterior).
- Sincronización automática con Google Drive/OneDrive.
- Firma electrónica o visor avanzado de oficina.
