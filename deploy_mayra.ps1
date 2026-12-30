# ====================================================================
# Deploy del CRM Mayra al VPS con un solo comando.
#
# Uso normal:
#   .\deploy_mayra.ps1
#
# Reconstrucción sin caché (más lenta, útil si algo quedó raro):
#   .\deploy_mayra.ps1 -NoCache
#
# Solo mostrar el comando remoto, sin ejecutar:
#   .\deploy_mayra.ps1 -DryRun
# ====================================================================

param(
    [switch]$NoCache,
    [switch]$DryRun,
    [switch]$SkipEnvSync
)

$ErrorActionPreference = 'Stop'

$key = Join-Path $PSScriptRoot 'vps-entrada\agenda_vps_nueva'
$vpsHost = 'root@178.238.238.158'
$appFolder = '/root/crm-mayra'
$container = 'crm-mayra-app'
$webUrl = 'https://crm.ingmayracastillo.com'
$apiUrl = 'https://api-crm.ingmayracastillo.com'

if (-not (Test-Path -LiteralPath $key)) {
    throw "No se encontró la llave SSH: $key"
}

$buildCommand = if ($NoCache) {
    'docker compose build --no-cache'
} else {
    'docker compose build'
}

# Script que se ejecuta dentro del VPS.
# Nota: git reset --hard deja el servidor exactamente como está en GitHub.
$remoteScript = @'
set -e
cd __APP_FOLDER__

echo "=== 1/6 Actualizando código desde GitHub ==="
git fetch origin main
git reset --hard origin/main

echo "=== 2/6 Verificando backend/.env ==="
if [ ! -f backend/.env ]; then
    echo "ERROR: no existe __APP_FOLDER__/backend/.env"
    exit 1
fi

for k in DATABASE_URL JWT_SECRET EVOLUTION_API_URL EVOLUTION_API_KEY EVOLUTION_INSTANCE_NAME DEEPSEEK_API_KEY GEMINI_API_KEY VAPID_PUBLIC_KEY VAPID_PRIVATE_KEY WHATSAPP_WEBHOOK_SECRET BOT_TEST_COMMAND_PHONES; do
    if ! grep -q "^${k}=" backend/.env; then
        echo "ADVERTENCIA: falta ${k} en backend/.env"
    fi
done

# Sin este secreto el backend rechaza TODOS los eventos del webhook en producción.
if ! grep -q '^WHATSAPP_WEBHOOK_SECRET=' backend/.env; then
    echo "ERROR: falta WHATSAPP_WEBHOOK_SECRET en backend/.env (el bot no recibiría mensajes)."
    exit 1
fi

echo "=== 3/6 Construyendo imagen Docker ==="
__BUILD__

echo "=== 4/6 Levantando contenedor ==="
docker compose up -d --force-recreate

echo "=== 5/6 Aplicando cambios de base de datos (Prisma) ==="
docker exec -w /app/backend __CONTAINER__ npx prisma db push --skip-generate
# Reiniciar para que el backend cargue el Plan de Cuentas si la tabla está vacía.
docker restart __CONTAINER__

echo "=== 6/6 Verificando salud ==="
ok=0
for i in $(seq 1 20); do
    if curl -fsS http://localhost:4005/health >/dev/null 2>&1; then
        ok=1
        break
    fi
    sleep 2
done

if [ "$ok" -ne 1 ]; then
    echo "ERROR: el backend no respondió en /health"
    docker logs --tail 100 __CONTAINER__ || true
    exit 1
fi

curl -sS http://localhost:4005/health
echo
docker ps --filter name=__CONTAINER__ || true
'@

$remoteScript = $remoteScript.Replace('__APP_FOLDER__', $appFolder)
$remoteScript = $remoteScript.Replace('__CONTAINER__', $container)
$remoteScript = $remoteScript.Replace('__BUILD__', $buildCommand)

# El script se envía por SSH a bash. En Windows el here-string tiene CRLF;
# si viaja con \r, bash falla con "cd: $'/root/crm-mayra\r'" y "set: invalid option".
# Se normaliza a LF antes de enviarlo.
$remoteScript = $remoteScript.Replace("`r", "")

if ($DryRun) {
    Write-Host "=== DRY RUN: comando remoto que se ejecutaria ===" -ForegroundColor Cyan
    Write-Host $remoteScript
    exit 0
}

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host " Desplegando CRM Mayra en el VPS " -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "ADVERTENCIA: se ejecutara 'git reset --hard origin/main' en el VPS." -ForegroundColor Yellow
Write-Host "Los cambios locales no versionados no se tocan; los cambios versionados se descartan." -ForegroundColor Yellow

# Sincronizar llaves nuevas si existen localmente y faltan en el VPS.
# Se transfieren en un archivo temporal con saltos de línea LF para no dañar el .env.
if (-not $SkipEnvSync) {
    $localEnv = Join-Path $PSScriptRoot 'backend\.env'

    foreach ($envKey in @(
        'GEMINI_API_KEY',
        'WHATSAPP_WEBHOOK_SECRET',
        'BOT_TEST_COMMAND_PHONES',
        'ZERNIO_API_KEY',
        'ZERNIO_ACCOUNT_ID',
        'ZERNIO_PROFILE_ID',
        'ZERNIO_WEBHOOK_SECRET',
        'ZERNIO_ALLOWED_PHONES'
    )) {
        $line = Get-Content -LiteralPath $localEnv -ErrorAction SilentlyContinue |
            Where-Object { $_ -match "^$envKey=" } |
            Select-Object -First 1

        if (-not $line) { continue }

        Write-Host "`nVerificando $envKey en el VPS..." -ForegroundColor Yellow
        $tmpKeyFile = Join-Path ([System.IO.Path]::GetTempPath()) "crm_mayra_env_$PID.txt"
        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)

        try {
            [System.IO.File]::WriteAllText(
                $tmpKeyFile,
                $line.TrimEnd("`r", "`n") + "`n",
                $utf8NoBom
            )

            & scp -i $key -o StrictHostKeyChecking=no $tmpKeyFile "${vpsHost}:/tmp/crm_mayra_env.txt"
            if ($LASTEXITCODE -eq 0) {
                # ZERNIO_ALLOWED_PHONES debe reflejar siempre la lista local (los
                # demás secretos solo se agregan si faltan para no pisar producción).
                $replaceIfExists = if ($envKey -eq 'ZERNIO_ALLOWED_PHONES') {
                    "if grep -q '^$envKey=' $appFolder/backend/.env; then grep -v '^$envKey=' $appFolder/backend/.env > /tmp/crm_mayra_env_clean.txt; cat /tmp/crm_mayra_env_clean.txt /tmp/crm_mayra_env.txt > $appFolder/backend/.env; rm -f /tmp/crm_mayra_env_clean.txt; fi; "
                } else { '' }
                $syncCmd = "$replaceIfExists" + "if ! grep -q '^$envKey=' $appFolder/backend/.env; then printf '\n' >> $appFolder/backend/.env; cat /tmp/crm_mayra_env.txt >> $appFolder/backend/.env; fi; rm -f /tmp/crm_mayra_env.txt"
                & ssh -i $key -o StrictHostKeyChecking=no $vpsHost $syncCmd
                if ($LASTEXITCODE -ne 0) {
                    Write-Host "No se pudo sincronizar $envKey (no es bloqueante)." -ForegroundColor Yellow
                }
            } else {
                Write-Host "No se pudo transferir $envKey (no es bloqueante)." -ForegroundColor Yellow
            }
        } finally {
            Remove-Item -LiteralPath $tmpKeyFile -Force -ErrorAction SilentlyContinue
        }
    }
}

Write-Host "`nActualizando repositorio, construyendo y reiniciando..." -ForegroundColor Yellow
# Enviar el script en base64 evita que PowerShell/SSH se coman las comillas,
# paréntesis o saltos de línea del script remoto.
$remoteBase64 = [Convert]::ToBase64String(
    [System.Text.Encoding]::UTF8.GetBytes($remoteScript)
)
$remoteCommand = "echo $remoteBase64 | base64 -d | bash"

& ssh -i $key -o StrictHostKeyChecking=no $vpsHost $remoteCommand

if ($LASTEXITCODE -ne 0) {
    throw "El deploy falló con código $LASTEXITCODE."
}

Write-Host "`nDeploy completado correctamente." -ForegroundColor Green
Write-Host "Web: $webUrl" -ForegroundColor Green
Write-Host "API: $apiUrl" -ForegroundColor Green
Write-Host "Webhook: $apiUrl/api/whatsapp/webhook" -ForegroundColor Green
