#!/usr/bin/env bash
# =====================================================================
# Backup diario de producción — CRM Mayra
# Guarda en /root/backups/crm-mayra y conserva 7 días.
# =====================================================================
set -euo pipefail
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export TZ=America/Guayaquil

DB_NAME="crm_mayra_prod"
BACKUP_DIR="/root/backups/crm-mayra"
KEEP_DAYS=7
STAMP=$(date +%Y%m%d_%H%M%S)
OUT="$BACKUP_DIR/${DB_NAME}_${STAMP}.sql.gz"

mkdir -p "$BACKUP_DIR"

mysqldump --single-transaction --quick -u root "$DB_NAME" | gzip > "$OUT"

if [ ! -s "$OUT" ]; then
  echo "ERROR: backup vacío: $OUT" >&2
  exit 1
fi

find "$BACKUP_DIR" -name "${DB_NAME}_*.sql.gz" -type f -mtime +$KEEP_DAYS -delete

echo "OK $(date '+%Y-%m-%d %H:%M') $OUT ($(du -h "$OUT" | cut -f1))"
