# ====================================================================
# Actualiza UNA SOLA VEZ las credenciales de Bunny.net en el .env del VPS.
#
# - Hace backup del .env remoto antes de tocarlo.
# - Guarda la zona antigua como BUNNY_LEGACY_* (no borra credenciales).
# - Deja la zona nueva (mayracrm) como principal.
#
# Uso:
#   .\actualizar_bunny_vps.ps1            (simulación: muestra qué cambiaría)
#   .\actualizar_bunny_vps.ps1 -Apply     (aplica los cambios con backup)
#
# Después de aplicarlo hay que ejecutar .\deploy_mayra.ps1 para recrear
# el contenedor y que tome las nuevas variables.
# ====================================================================

param(
    [switch]$Apply
)

$ErrorActionPreference = 'Stop'

$key = Join-Path $PSScriptRoot 'vps-entrada\agenda_vps_nueva'
$vpsHost = 'root@178.238.238.158'
$localEnv = Join-Path $PSScriptRoot 'backend\.env'

if (-not (Test-Path -LiteralPath $key)) { throw "No se encontró la llave SSH: $key" }
if (-not (Test-Path -LiteralPath $localEnv)) { throw "No se encontró $localEnv" }

function Get-LocalEnvValue([string]$name) {
    $line = Get-Content -LiteralPath $localEnv |
        Where-Object { $_ -match "^$name=" } |
        Select-Object -First 1
    if (-not $line) { throw "Falta $name en backend/.env" }
    return (($line -replace '^[^=]+=', '').Trim().Trim('"'))
}

$payload = [ordered]@{
    BUNNY_STORAGE_ZONE      = Get-LocalEnvValue 'BUNNY_STORAGE_ZONE'
    BUNNY_STORAGE_API_KEY   = Get-LocalEnvValue 'BUNNY_STORAGE_API_KEY'
    BUNNY_STORAGE_HOST      = Get-LocalEnvValue 'BUNNY_STORAGE_HOST'
    BUNNY_PULL_ZONE_URL     = Get-LocalEnvValue 'BUNNY_PULL_ZONE_URL'
}

Write-Host "Valores locales que se usarían:" -ForegroundColor Cyan
Write-Host ("  Zona        : " + $payload.BUNNY_STORAGE_ZONE)
Write-Host ("  Host        : " + $payload.BUNNY_STORAGE_HOST)
Write-Host ("  Pull Zone   : " + $payload.BUNNY_PULL_ZONE_URL)
Write-Host ("  API Key     : " + $payload.BUNNY_STORAGE_API_KEY.Substring(0, 8) + "...")
Write-Host ""

$tmpJson = Join-Path ([System.IO.Path]::GetTempPath()) "crm_bunny_env_$PID.json"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($tmpJson, ($payload | ConvertTo-Json -Compress), $utf8NoBom)

$py = @'
import json, re, shutil, datetime, os, sys
app = '/root/crm-mayra'
env_path = os.path.join(app, 'backend', '.env')
data = json.load(open(sys.argv[1], encoding='utf-8'))
apply = '--apply' in sys.argv

text = open(env_path, encoding='utf-8').read()

def current(key):
    m = re.search(r'^' + re.escape(key) + r'=(.*)$', text, re.M)
    if not m:
        return ''
    return m.group(1).strip().strip('"')

def mask(key, value):
    if 'KEY' in key and value:
        return value[:8] + '...'
    return value

print('ANTES (VPS):')
for k in data:
    print(f'  {k} = {mask(k, current(k))}')
print('DESPUÉS (propuesto):')
for k, v in data.items():
    print(f'  {k} = {mask(k, v)}')

if not apply:
    print('\nSIMULACIÓN. Ejecuta con -Apply para guardar los cambios.')
    sys.exit(0)

legacy = {
    'BUNNY_LEGACY_STORAGE_ZONE': current('BUNNY_STORAGE_ZONE'),
    'BUNNY_LEGACY_STORAGE_API_KEY': current('BUNNY_STORAGE_API_KEY'),
    'BUNNY_LEGACY_STORAGE_HOST': current('BUNNY_STORAGE_HOST'),
    'BUNNY_LEGACY_PULL_ZONE_URL': current('BUNNY_PULL_ZONE_URL'),
}

stamp = datetime.datetime.now().strftime('%Y%m%d_%H%M%S')
backup = env_path + '.bak_' + stamp
shutil.copy2(env_path, backup)
print(f'\nBackup: {backup}')

# Guardar la zona antigua como legacy, solo si aún no existe.
if not re.search(r'^BUNNY_LEGACY_STORAGE_ZONE=', text, re.M):
    bloque = ['', '# Zona Bunny antigua (respaldo, no usar para subidas nuevas)']
    for k, v in legacy.items():
        if v:
            bloque.append(f'{k}="{v}"')
    text += '\n'.join(bloque) + '\n'
    print('Credenciales antiguas guardadas en BUNNY_LEGACY_*')

for k, v in data.items():
    line = f'{k}="{v}"'
    if re.search(r'^' + re.escape(k) + r'=', text, re.M):
        text = re.sub(r'^' + re.escape(k) + r'=.*$', line, text, flags=re.M)
    else:
        text += ('\n' if not text.endswith('\n') else '') + line + '\n'

open(env_path, 'w', encoding='utf-8', newline='\n').write(text)
print('Variables principales actualizadas a mayracrm.')
'@

$pyB64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($py))

try {
    & scp -i $key -o StrictHostKeyChecking=no $tmpJson "${vpsHost}:/tmp/crm_bunny_env.json"
    if ($LASTEXITCODE -ne 0) { throw "No se pudo copiar el archivo temporal al VPS." }

    $remoteCmd = "echo $pyB64 | base64 -d > /tmp/update_bunny_env.py && python3 /tmp/update_bunny_env.py /tmp/crm_bunny_env.json" + $(if ($Apply) { ' --apply' } else { '' }) + "; rm -f /tmp/update_bunny_env.py /tmp/crm_bunny_env.json"
    & ssh -i $key -o StrictHostKeyChecking=no $vpsHost $remoteCmd
    if ($LASTEXITCODE -ne 0) { throw "Falló la actualización remota." }
} finally {
    Remove-Item -LiteralPath $tmpJson -Force -ErrorAction SilentlyContinue
}

if ($Apply) {
    Write-Host "`nListo. Ahora ejecuta .\deploy_mayra.ps1 para recrear el contenedor." -ForegroundColor Green
} else {
    Write-Host "`nSimulación terminada. Para aplicar: .\actualizar_bunny_vps.ps1 -Apply" -ForegroundColor Yellow
}
