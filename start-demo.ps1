# Starts the platform in the background (database + web app + worker) and
# opens it in the browser. Run from the project folder:
#   powershell -ExecutionPolicy Bypass -File .\start-demo.ps1
# Stop it again with .\stop-demo.ps1
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

# 1. Stop any copy that is still running (it would block the ports).
Get-NetTCPConnection -State Listen -LocalPort 9100,54329 -ErrorAction SilentlyContinue |
  ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }

# 2. First run only: settings file and packages.
if (-not (Test-Path ".env")) {
  $secret = -join ((1..32) | ForEach-Object { '{0:x2}' -f (Get-Random -Max 256) })
  @"
APP_SECRET=$secret
DATABASE_URL=postgres://dz_app:devapppw@localhost:54329/dz_ops
DATABASE_OWNER_URL=postgres://postgres:postgres@localhost:54329/dz_ops
APP_DB_PASSWORD=devapppw
AUTH_REQUIRE_2FA=false
SEED_PASSWORD=Dz-Demo-2026!
"@ | Set-Content -Encoding ascii ".env"
  Write-Host "Created .env (demo password for every account: Dz-Demo-2026!)"
}
if (-not (Test-Path "node_modules")) { Write-Host "Installing packages (first time, a few minutes)..."; npm install --no-audit --no-fund }

# 3. Start everything in the background; output goes to .data\server.log.
New-Item -ItemType Directory -Force -Path ".data" | Out-Null
$log = Join-Path $PSScriptRoot ".data\server.log"
Start-Process -FilePath "cmd.exe" -ArgumentList "/c npm run dev > `"$log`" 2>&1" -WindowStyle Hidden -WorkingDirectory $PSScriptRoot
Write-Host "Starting database, web app and worker in the background..."

# 4. Wait until the web app answers, then open the browser.
$ready = $false
for ($i = 0; $i -lt 120; $i++) {
  Start-Sleep -Seconds 2
  try { Invoke-WebRequest -Uri "http://localhost:9100/login" -UseBasicParsing -TimeoutSec 5 | Out-Null; $ready = $true; break } catch {}
}
if (-not $ready) { Write-Host "Not ready after 4 minutes. See .data\server.log"; exit 1 }
Start-Process "http://localhost:9100"
Write-Host ""
Write-Host "Running at http://localhost:9100  (runs in the background; close this window if you like)"
if (Test-Path ".data\demo-credentials.txt") { Get-Content ".data\demo-credentials.txt" -TotalCount 9 }
Write-Host "Stop it with: .\stop-demo.ps1"
