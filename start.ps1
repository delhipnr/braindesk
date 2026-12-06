# BrainDesk startup (Windows). Safe to run again and again.
#   .\start.ps1                  install if needed, migrate, build, serve on the first free port from 3400 (127.0.0.1 only)
#   .\start.ps1 -DbFailureTest   after a normal build: second copy on port 3401 with a dead database address
param([switch]$DbFailureTest)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

function Invoke-Step([scriptblock]$Command) {
    & $Command
    if ($LASTEXITCODE -ne 0) { throw "Step failed: $Command" }
}

function Assert-PortFree([int]$Port) {
    if (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue) {
        throw "Port $Port is already in use. Is BrainDesk already running?"
    }
}

if ($DbFailureTest) {
    if (-not (Test-Path .next\BUILD_ID)) { throw 'Run .\start.ps1 once first (no build found).' }
    Assert-PortFree 3401
    # Isolated test config: this process only. Nothing listens on port 1; .env.local is not changed.
    $env:DATABASE_URL = 'postgresql://nobody:nothing@127.0.0.1:1/braindesk_dbfail'
    Write-Host 'DB failure test: http://127.0.0.1:3401  (Ctrl+C to stop)'
    Invoke-Step { npx next start -H 127.0.0.1 -p 3401 }
    return
}

# First free port from 3400 up (3400 is used when nothing else has it).
$Port = 3400
while (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue) { $Port++ }
if (-not (Get-Command python -ErrorAction SilentlyContinue)) { Write-Warning 'Python not found: orchestrator fetching will not work until it is installed (python.org).' }
if (-not (Test-Path .env.local)) { throw 'Missing .env.local. Copy .env.example and set DATABASE_URL.' }
if (-not (Select-String -Path .env.local -Pattern '^BETTER_AUTH_SECRET=' -Quiet)) {
    $bytes = New-Object byte[] 32
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    Add-Content .env.local "`nBETTER_AUTH_SECRET=$([Convert]::ToBase64String($bytes))" -Encoding ascii
}
$pgService = Get-Service 'postgresql*' -ErrorAction SilentlyContinue | Select-Object -First 1
if ($pgService -and $pgService.Status -ne 'Running') { Write-Warning "$($pgService.Name) is not running." }
if (-not (Test-Path node_modules)) { Invoke-Step { npm ci --no-audit --no-fund } }
Invoke-Step { npm run migrate }
Invoke-Step { npm run build }
Write-Host "BrainDesk: http://127.0.0.1:$Port  (Ctrl+C to stop)"
# Scheduled checks run beside the web app and stop with it.
$worker = Start-Process node -ArgumentList '--env-file=.env.local','scripts/worker.mjs' -NoNewWindow -PassThru
try { Invoke-Step { npx next start -H 127.0.0.1 -p $Port } } finally { Stop-Process -Id $worker.Id -Force -ErrorAction SilentlyContinue }
