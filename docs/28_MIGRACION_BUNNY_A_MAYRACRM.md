# MIGRACIÓN BUNNY.NET: mvps → mayracrm

**Fecha:** 2026-12-10
**Alcance:** datos del CRM (`clientes/`): Bóveda Digital + chat de WhatsApp.
**Zona origen:** `mvps` (se conserva como respaldo, NO se borró nada).
**Zona destino:** `mayracrm` (`https://mayracrm.b-cdn.net`).

---

## 1. Resultado

| Concepto | Valor |
| :--- | :--- |
| Archivos copiados | 51 / 51 |
| Tamaño | ~3 MB |
| Fallidos | 0 |
| Estructura | Idéntica (`clientes/{RUC}/boveda-digital/...` y `clientes/{...}/chat-media/...`) |
| Verificación CDN | PDF descargado desde `mayracrm.b-cdn.net` → `200`, `application/pdf`, cabecera `%PDF-` |

No se migraron carpetas ajenas al CRM (`agenda-turistica`, `optica-loja`, `cariamanga`, etc.).

---

## 2. Base de datos

Se actualizaron **25 URLs** que apuntaban a `mvps.b-cdn.net`:

| Tabla / campo | Filas |
| :--- | :--- |
| `Document.bunnyUrl` | 19 |
| `ChatMessage.mediaUrl` | 3 |
| `OutboundQueueJob.mediaUrl` | 1 |
| `Task.fileUrl` | 2 |
| `Taxpayer.firmaFileUrl` | 0 |
| `LedgerEntry.receiptUrl` | 0 |
| `User.avatarUrl` | 0 |

Respaldo de los valores originales:
`backups/bunny_urls_backup_2026-12-10T15-18-26-137Z.json`

Verificación posterior: **0 URLs** restantes con `mvps`.

---

## 3. Configuración

### Local (`backend/.env`)

```env
# Almacenamiento principal (todo el CRM)
BUNNY_STORAGE_ZONE="mayracrm"
BUNNY_STORAGE_API_KEY="ba1f..."
BUNNY_STORAGE_HOST="storage.bunnycdn.com"
BUNNY_PULL_ZONE_URL="https://mayracrm.b-cdn.net"

# Zona antigua (solo respaldo/migración)
BUNNY_LEGACY_STORAGE_ZONE="mvps"
BUNNY_LEGACY_STORAGE_API_KEY="5829..."
BUNNY_LEGACY_STORAGE_HOST="storage.bunnycdn.com"
BUNNY_LEGACY_PULL_ZONE_URL="https://mvps.b-cdn.net"
```

`BunnyStorageService` usa las variables `BUNNY_*`, por lo que **todas las subidas nuevas (Bóveda y WhatsApp) ya van a `mayracrm`** en local.

### Producción (VPS) — pendiente

Falta replicar este bloque en el `.env` del VPS y reiniciar el backend. Mientras no se haga, las subidas nuevas de producción seguirán entrando a `mvps` (las URLs ya migradas seguirán funcionando porque los archivos están copiados).

---

## 4. Scripts creados (reutilizables)

```bash
# Copia de archivos (simulación por defecto)
npx tsx src/scripts/migrate_bunny_zone.ts
npx tsx src/scripts/migrate_bunny_zone.ts --apply
npx tsx src/scripts/migrate_bunny_zone.ts --all --apply     # todo (no recomendado)

# Reescritura de URLs en BD (simulación por defecto)
npx tsx src/scripts/migrate_bunny_urls.ts
npx tsx src/scripts/migrate_bunny_urls.ts --apply
```

Características:
- No borran el origen.
- Omiten archivos ya copiados con el mismo tamaño (reanudables).
- Guardan respaldo JSON antes de tocar la base de datos.

---

## 5. Rollback (si hiciera falta)

1. En la base de datos, reemplazar `https://mayracrm.b-cdn.net` por `https://mvps.b-cdn.net` usando el JSON de respaldo.
2. En `backend/.env`, volver `BUNNY_STORAGE_ZONE="mvps"` y la API key antigua.
3. Reiniciar el backend.

Los archivos originales siguen intactos en `mvps`.

---

## 6. Producción (VPS) — verificado 2026-12-10

- `.env` del VPS actualizado: `BUNNY_*` → `mayracrm`; antigua zona guardada como `BUNNY_LEGACY_*`.
- Base de datos de producción: `crm_mayra_prod` (MySQL local del VPS).
- 26 URLs de producción actualizadas de `mvps` → `mayracrm`:
  - 20 `Document.bunnyUrl`
  - 3 `ChatMessage.mediaUrl`
  - 1 `OutboundQueueJob.mediaUrl`
  - 2 `Task.fileUrl`
- Se copió 1 archivo que faltaba en `mayracrm` (subido a `mvps` después de la primera migración).
- Comparación de las zonas: **52/52 archivos del CRM** en `clientes/`, mismos tamaños, **0 faltantes**.
- Prueba de escritura real en producción: crear carpeta, subir, descargar, CDN y borrar → **8/8 OK**, sin residuos en Bunny.
- `https://crm.ingmayracastillo.com/documentos` responde `200`.
- Reporte: `backups/prod_bunny_audit_final_20261210_105702.json`.
- Respaldo de URLs anteriores: `backups/prod_bunny_urls_apply_20261210_105536.json`.

> **Nota importante:** producción usa su propia base `crm_mayra_prod`; el entorno local usa `crmmayra-313931fe4c` (StackCP). Son bases separadas. Las carpetas de prueba creadas en local no aparecen en producción, y viceversa.

> **Pendiente externo:** `api-crm.ingmayracastillo.com` apunta a `216.198.79.1` y falla el SSL; no apunta al VPS (`178.238.238.158`). El frontend funciona porque usa `/api` del dominio principal, pero la URL de webhook que imprime el deploy no funcionaría hasta corregir ese DNS.

---

## 7. Pendientes

- [x] Actualizar `.env` del VPS y reiniciar backend.
- [x] Verificar una subida real desde producción y confirmar que aparece en `mayracrm`.
- [x] Implementar el módulo "Mis Documentos" en `mayracrm`.
- [ ] Corregir DNS/SSL de `api-crm.ingmayracastillo.com` si se va a usar como webhook.
- [ ] Cuando todo esté estable, decidir si se elimina `mvps` (hoy se conserva como respaldo).
- [ ] Limpiar de `mayracrm` las carpetas de prueba creadas desde local (`prueba`, `probando`).
