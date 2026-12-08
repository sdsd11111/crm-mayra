#!/usr/bin/env bash
# =====================================================================
# Monitor de producción — CRM Mayra
# - Corre cada 15 min: solo alerta si algo está mal.
# - --daily: envía el reporte diario por WhatsApp.
# - --test: envía un mensaje de prueba.
# =====================================================================
set -uo pipefail
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export TZ=America/Guayaquil

APP_DIR="/root/crm-mayra"
ENV_FILE="$APP_DIR/backend/.env"
CONTAINER="crm-mayra-app"
DB_NAME="crm_mayra_prod"
HEALTH_URL="http://localhost:4005/health"
BACKUP_DIR="/root/backups/crm-mayra"
STATE_FILE="/root/.crm_monitor_state"
COOLDOWN_SECONDS=1800
ALERT_PHONE="${ALERT_PHONE:-593967491847}"

EVOLUTION_API_KEY=$(grep -m1 '^EVOLUTION_API_KEY=' "$ENV_FILE" 2>/dev/null | cut -d= -f2- | tr -d '"' | tr -d "'")
EVOLUTION_API_URL=$(grep -m1 '^EVOLUTION_API_URL=' "$ENV_FILE" 2>/dev/null | cut -d= -f2- | tr -d '"' | tr -d "'")
BOT_INSTANCE=$(grep -m1 '^EVOLUTION_INSTANCE_NAME=' "$ENV_FILE" 2>/dev/null | cut -d= -f2- | tr -d '"' | tr -d "'")
EVOLUTION_API_URL=${EVOLUTION_API_URL:-http://localhost:8080}
BOT_INSTANCE=${BOT_INSTANCE:-mayra_castillo}

FAILS=()
fail() { FAILS+=("$1"); }
q() { mysql -N -B -u root "$DB_NAME" -e "$1" 2>/dev/null; }

send_whatsapp() {
  local text="$1"
  local payload
  payload=$(python3 -c 'import json,sys; print(json.dumps({"number": sys.argv[1], "text": sys.argv[2]}))' "$ALERT_PHONE" "$text")
  curl -fsS --max-time 15 -X POST "$EVOLUTION_API_URL/message/sendText/$BOT_INSTANCE" \
    -H "apikey: $EVOLUTION_API_KEY" \
    -H "Content-Type: application/json" \
    -d "$payload" >/dev/null 2>&1
}

MODE="${1:-}"

if [ "$MODE" = "--test" ]; then
  if send_whatsapp "✅ Monitor CRM Mayra activo. Este es un mensaje de prueba."; then
    echo "OK: mensaje de prueba enviado a $ALERT_PHONE"
    exit 0
  else
    echo "ERROR: no se pudo enviar el mensaje de prueba" >&2
    exit 1
  fi
fi

# ---------- Contenedor ----------
if ! docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$CONTAINER"; then
  fail "Contenedor $CONTAINER no está corriendo"
fi

# ---------- Salud ----------
if ! curl -fsS --max-time 10 "$HEALTH_URL" >/dev/null 2>&1; then
  fail "Backend /health no responde"
fi

# ---------- Base de datos ----------
if ! mysql -N -B -u root "$DB_NAME" -e "SELECT 1" >/dev/null 2>&1; then
  fail "No se pudo consultar la base $DB_NAME"
fi

# ---------- Evolution ----------
EVO_STATE=$(curl -sS --max-time 10 -H "apikey: $EVOLUTION_API_KEY" \
  "$EVOLUTION_API_URL/instance/connectionState/$BOT_INSTANCE" 2>/dev/null \
  | jq -r '.instance.state // .state // empty' 2>/dev/null)
if [ "$EVO_STATE" != "open" ]; then
  fail "Evolution $BOT_INSTANCE no está conectado (estado: ${EVO_STATE:-sin respuesta})"
fi

# ---------- Errores recientes en logs ----------
LOG_ERRORS=$(docker logs --since 15m "$CONTAINER" 2>&1 \
  | grep -Eic '\[BotOrchestrator Error\]|Error procesando webhook|Error en API DeepSeek|ECONNREFUSED|Unhandled|FATAL|\[API\] Error' || true)
LOG_ERRORS=${LOG_ERRORS:-0}
if [ "$LOG_ERRORS" -gt 5 ]; then
  fail "Errores en logs en 15 min: $LOG_ERRORS"
fi

# ---------- Mensajes de clientes sin respuesta ----------
UNANSWERED=$(q "SELECT COUNT(*) FROM ChatMessage c JOIN ChatTicket t ON t.id=c.ticketId WHERE c.senderType='CLIENT' AND c.createdAt >= (UTC_TIMESTAMP() - INTERVAL 10 MINUTE) AND t.botPaused=0 AND NOT EXISTS (SELECT 1 FROM ChatMessage b WHERE b.ticketId=c.ticketId AND b.senderType='BOT' AND b.createdAt > c.createdAt);")
UNANSWERED=${UNANSWERED:-0}
if [ "$UNANSWERED" -gt 0 ]; then
  fail "Mensajes de clientes sin respuesta (10 min): $UNANSWERED"
fi

# ---------- Tickets pausados mucho tiempo ----------
PAUSED=$(q "SELECT COUNT(*) FROM ChatTicket WHERE botPaused=1 AND COALESCE(lastClientMessageAt, updatedAt) < (UTC_TIMESTAMP() - INTERVAL 2 HOUR);")
PAUSED=${PAUSED:-0}
if [ "$PAUSED" -gt 2 ]; then
  fail "Tickets pausados por más de 2h: $PAUSED"
fi

# ---------- Cola saliente ----------
PENDING=$(q "SELECT COUNT(*) FROM OutboundQueueJob WHERE status='PENDING';")
# Solo los fallos recientes alertan. Los fallos viejos ya resueltos quedan
# como información en el reporte, pero no vuelven a disparar la alarma.
FAILED_JOBS=$(q "SELECT COUNT(*) FROM OutboundQueueJob WHERE status='FAILED' AND createdAt >= (UTC_TIMESTAMP() - INTERVAL 24 HOUR);")
FAILED_OLD=$(q "SELECT COUNT(*) FROM OutboundQueueJob WHERE status='FAILED' AND createdAt < (UTC_TIMESTAMP() - INTERVAL 24 HOUR);")
PENDING=${PENDING:-0}
FAILED_JOBS=${FAILED_JOBS:-0}
FAILED_OLD=${FAILED_OLD:-0}
if [ "$PENDING" -gt 50 ]; then
  fail "Cola saliente PENDING: $PENDING"
fi
if [ "$FAILED_JOBS" -gt 0 ]; then
  fail "Cola saliente FAILED (últimas 24h): $FAILED_JOBS"
fi

# ---------- Actividad de webhook (solo informativa) ----------
EVENTS_4H=$(q "SELECT COUNT(*) FROM ProcessedWebhookEvent WHERE createdAt >= (UTC_TIMESTAMP() - INTERVAL 4 HOUR);")
EVENTS_4H=${EVENTS_4H:-0}

# ---------- Backup ----------
LAST_BACKUP=$(find "$BACKUP_DIR" -name "${DB_NAME}_*.sql.gz" -type f -mmin -1560 2>/dev/null | sort | tail -1)
if [ -z "$LAST_BACKUP" ]; then
  fail "Sin backup en las últimas 26h"
fi

# ---------- Disco / RAM / BD ----------
DISK=$(df -P / | awk 'NR==2 {gsub("%","",$5); print $5}')
RAM=$(free | awk '/Mem:/ {printf "%.0f", $3/$2*100}')
DISK=${DISK:-0}
RAM=${RAM:-0}
if [ "$DISK" -gt 85 ]; then fail "Disco al ${DISK}%"; fi
if [ "$RAM" -gt 90 ]; then fail "RAM al ${RAM}%"; fi

DB_SIZE=$(q "SELECT ROUND(SUM(data_length+index_length)/1024/1024,1) FROM information_schema.tables WHERE table_schema='$DB_NAME';")
DB_SIZE=${DB_SIZE:-0}

# ---------- Reporte ----------
REPORT="CRM Mayra $(date '+%Y-%m-%d %H:%M') | contenedor=$CONTAINER | evolution=${EVO_STATE:-?} | eventos4h=$EVENTS_4H | pendientes=$PENDING | fallidos=$FAILED_JOBS | fallidosViejos=$FAILED_OLD | sinRespuesta=$UNANSWERED | pausados=$PAUSED | disco=${DISK}% | ram=${RAM}% | db=${DB_SIZE}MB | backup=$(basename "${LAST_BACKUP:-NO}")"
echo "$REPORT"

if [ ${#FAILS[@]} -gt 0 ]; then
  for f in "${FAILS[@]}"; do echo "FALLO: $f"; done
  DETAIL=$(printf -- '- %s\n' "${FAILS[@]}")
  TEXT=$(printf '🚨 CRM Mayra - revisar:\n%s\n%s' "$DETAIL" "$REPORT")

  HASH=$(printf '%s\n' "${FAILS[@]}" | sha256sum | awk '{print $1}')
  NOW=$(date +%s)
  LAST_HASH=""
  LAST_TS=0
  if [ -f "$STATE_FILE" ]; then read -r LAST_HASH LAST_TS < "$STATE_FILE" || true; fi
  LAST_TS=${LAST_TS:-0}

  if [ "$HASH" != "$LAST_HASH" ] || [ $((NOW - LAST_TS)) -ge "$COOLDOWN_SECONDS" ]; then
    if send_whatsapp "$TEXT"; then
      echo "$HASH $NOW" > "$STATE_FILE"
      echo "Alerta enviada a $ALERT_PHONE"
    else
      echo "ERROR: no se pudo enviar la alerta por WhatsApp" >&2
    fi
  else
    echo "Alerta en cooldown; no se reenvía."
  fi
  exit 1
else
  rm -f "$STATE_FILE"
  if [ "$MODE" = "--daily" ]; then
    TEXT=$(printf '✅ CRM Mayra - reporte diario\n%s' "$REPORT")
    if send_whatsapp "$TEXT"; then
      echo "Reporte diario enviado a $ALERT_PHONE"
    else
      echo "ERROR: no se pudo enviar el reporte diario" >&2
    fi
  fi
  exit 0
fi
