#!/usr/bin/env bash
# Instala/actualiza los cron de monitoreo y backup de CRM Mayra.
set -euo pipefail

TMP=$(mktemp)
crontab -l 2>/dev/null | sed '/# BEGIN CRM MAYRA MONITOR/,/# END CRM MAYRA MONITOR/d' > "$TMP" || true

cat >> "$TMP" <<'EOF'
# BEGIN CRM MAYRA MONITOR
*/15 * * * * /root/crm-mayra/scripts/monitor_prod.sh >> /root/crm-mayra/logs/monitor_prod.log 2>&1
0 8 * * * /root/crm-mayra/scripts/monitor_prod.sh --daily >> /root/crm-mayra/logs/monitor_prod.log 2>&1
0 3 * * * /root/crm-mayra/scripts/backup_prod.sh >> /root/crm-mayra/logs/backup_prod.log 2>&1
# END CRM MAYRA MONITOR
EOF

crontab "$TMP"
rm -f "$TMP"

echo "Cron instalado:"
crontab -l
