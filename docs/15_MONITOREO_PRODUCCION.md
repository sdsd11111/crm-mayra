# 15. MONITOREO DE PRODUCCIÓN Y BACKUP DIARIO

> **Fecha:** 4 de diciembre de 2026  
> **Servidor:** `root@178.238.238.158` (`/root/crm-mayra`)  
> **Base:** `crm_mayra_prod` (MySQL local del VPS)  
> **Zona horaria del VPS:** `America/Guayaquil`

---

## 1. Qué se instaló

| Script | Qué hace |
|---|---|
| `scripts/monitor_prod.sh` | Corre cada 15 min. Revisa salud, contenedor, Evolution, logs, mensajes sin respuesta, tickets pausados, cola, backup, disco y RAM. Alerta por WhatsApp si algo falla. |
| `scripts/backup_prod.sh` | Backup diario de `crm_mayra_prod` a `/root/backups/crm-mayra`. Conserva 7 días. |

Los scripts viven también en el repositorio (`scripts/`) para que sobrevivan a futuros deploys.

---

## 2. Instalación en el VPS

```bash
# Copiar scripts
scp scripts/monitor_prod.sh scripts/backup_prod.sh root@178.238.238.158:/root/crm-mayra/scripts/
ssh root@178.238.238.158 "sed -i 's/\r$//' /root/crm-mayra/scripts/*.sh; chmod +x /root/crm-mayra/scripts/*.sh; mkdir -p /root/crm-mayra/logs /root/backups/crm-mayra"

# Crons (hora Ecuador)
crontab -e
```

Bloque a agregar:

```cron
# BEGIN CRM MAYRA MONITOR
*/15 * * * * /root/crm-mayra/scripts/monitor_prod.sh >> /root/crm-mayra/logs/monitor_prod.log 2>&1
0 8 * * *    /root/crm-mayra/scripts/monitor_prod.sh --daily >> /root/crm-mayra/logs/monitor_prod.log 2>&1
0 3 * * *    /root/crm-mayra/scripts/backup_prod.sh >> /root/crm-mayra/logs/backup_prod.log 2>&1
# END CRM MAYRA MONITOR
```

---

## 3. Pruebas manuales

```bash
# Mensaje de prueba por WhatsApp
/root/crm-mayra/scripts/monitor_prod.sh --test

# Reporte completo ahora
/root/crm-mayra/scripts/monitor_prod.sh

# Reporte diario (siempre envía)
/root/crm-mayra/scripts/monitor_prod.sh --daily

# Backup manual
/root/crm-mayra/scripts/backup_prod.sh
```

Los logs quedan en:

- `/root/crm-mayra/logs/monitor_prod.log`
- `/root/crm-mayra/logs/backup_prod.log`

---

## 4. Qué revisa y cuándo alerta

| Revisión | Alerta si… |
|---|---|
| Contenedor | `crm-mayra-app` no está corriendo |
| Salud | `/health` no responde |
| Base de datos | No se puede consultar `crm_mayra_prod` |
| Evolution | `mayra_castillo` no está en estado `open` |
| Logs (15 min) | Más de 5 errores de bot/DeepSeek/webhook |
| Mensajes sin respuesta | Algún cliente quedó sin respuesta después de 10 min (y el bot no está pausado) |
| Tickets pausados | Más de 2 tickets pausados por más de 2 h |
| Cola saliente | `PENDING` > 50 o `FAILED` en las **últimas 24 h** > 0 |
| Webhook | 0 eventos en 4 h en horario laboral (Lun–Sáb 08:00–19:00) |
| Backup | No hay backup en las últimas 26 h |
| Disco | Uso > 85% |
| RAM | Uso > 90% |

> Los `FAILED` antiguos ya resueltos se muestran en el reporte como `fallidosViejos`, pero **no disparan la alerta**. Así el monitor no vuelve a avisar por errores históricos que ya se corrigieron.

La alerta se envía por WhatsApp al número configurado en `ALERT_PHONE` (por defecto `593967491847`) desde la instancia `mayra_castillo`.
Hay un **cooldown de 30 minutos** para no repetir la misma alerta.

---

## 5. Cómo cambiar el número de alertas

Editar la primera línea del script en el VPS o exportar la variable:

```bash
ALERT_PHONE=593967491847 /root/crm-mayra/scripts/monitor_prod.sh
```

Para cambiarlo permanentemente, editar `scripts/monitor_prod.sh` en el repositorio y volver a copiarlo.

---

## 6. Si algo falla

1. **Contenedor caído:** `docker ps -a --filter name=crm-mayra-app` y `docker logs --tail 100 crm-mayra-app`.
2. **Evolution desconectado:** revisar `http://178.238.238.158:8080` y reconectar el QR.
3. **DeepSeek caído:** el bot responde con fallback y deriva a humano; revisar la clave/cuota.
4. **Cola saliente trabada:** revisar `OutboundQueueJob` y reiniciar el worker con el backend.
5. **Base de datos:** revisar espacio en disco y conexiones.
6. **Rollback de código:** volver al commit anterior y reconstruir:

```bash
cd /root/crm-mayra
git reset --hard e4fe513
docker compose build
docker compose up -d --force-recreate
curl -fsS http://localhost:4005/health
```

7. **Restaurar backup** (solo si hay corrupción de datos):

```bash
gunzip -c /root/backups/crm-mayra/ARCHIVO.sql.gz | mysql -u root crm_mayra_prod
```

---

## 7. Rutina recomendada

| Frecuencia | Acción |
|---|---|
| Cada 15 min | Automático: `monitor_prod.sh` |
| Diario 03:00 | Automático: `backup_prod.sh` |
| Diario 08:00 | Automático: reporte diario por WhatsApp |
| Diario (humano) | Revisar el reporte y los tickets pausados |
| Semanal | Revisar logs completos, 10 conversaciones al azar, backups y accesos de asistentes |
| Después de cada cambio | `npm run verify:all` + prueba de humo en producción |

---

## 8. Resultado de la instalación (4/dic/2026)

- Scripts copiados a `/root/crm-mayra/scripts/` y con permisos de ejecución.
- Cron instalado en el VPS:
  - `*/15 * * * *` → monitor.
  - `0 8 * * *` → reporte diario.
  - `0 3 * * *` → backup.
- Backup manual de prueba:
  - `/root/backups/crm-mayra/crm_mayra_prod_20261204_102836.sql.gz` (48 KB).
- Mensaje de prueba enviado por WhatsApp al `593967491847`.
- Reporte real del monitor:

```text
CRM Mayra 2026-12-04 10:29 | contenedor=crm-mayra-app | evolution=open
| eventos4h=0 | pendientes=0 | fallidos=0 | fallidosViejos=0 | sinRespuesta=0 | pausados=0
| disco=80% | ram=52% | db=0.8MB | backup=crm_mayra_prod_20261204_102836.sql.gz
```

### Observación de disco

El VPS está al **80%** de disco (30 GB libres de 145 GB). El monitor alerta al 85%.
Docker ocupa ~100 GB en imágenes y **73 GB en build cache**, de los cuales
**~20 GB son recuperables**. En una ventana de mantenimiento se puede liberar con:

```bash
docker builder prune -f
docker image prune -f
```

No se ejecutó todavía para no tocar nada sin autorización.

### Nota sobre el repositorio

El código de la app está en `fbd564b`. Los scripts de monitoreo y la documentación
se agregan en un commit posterior a `main`; ya están instalados en el VPS y
sobrevivirán al próximo deploy. El monitor no depende de que se vuelva a desplegar.

