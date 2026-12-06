# One command to install, update and start BrainDesk on any Windows computer:
#   irm https://raw.githubusercontent.com/delhipnr/braindesk/main/install.ps1 | iex
# Run it again later to update. Your data and .env.local are never touched.
# Optional settings (environment variables): BRAINDESK_DIR (default C:\BrainDesk), BRAINDESK_REPO, BRAINDESK_DB (default braindesk),
# BRAINDESK_PGPASSWORD (skips the password question), BRAINDESK_NOSTART=1 (set up but do not start).
$ErrorActionPreference = 'Stop'
$Dir  = if ($env:BRAINDESK_DIR)  { $env:BRAINDESK_DIR }  else { 'C:\BrainDesk' }
$Repo = if ($env:BRAINDESK_REPO) { $env:BRAINDESK_REPO } else { 'https://github.com/delhipnr/braindesk.git' }
$Db   = if ($env:BRAINDESK_DB)   { $env:BRAINDESK_DB }   else { 'braindesk' }

function Step($text) { Write-Host "`n== $text" -ForegroundColor Cyan }
function Refresh-Path { $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') }
function Need($command, $wingetId, $label) {
    if (Get-Command $command -ErrorAction SilentlyContinue) { return }
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) { throw "$label is missing and winget is not available. Install $label by hand, then run this again." }
    Write-Host "Installing $label ..."
    winget install --id $wingetId -e --silent --accept-package-agreements --accept-source-agreements | Out-Host
    Refresh-Path
    if (-not (Get-Command $command -ErrorAction SilentlyContinue)) { throw "$label was installed but is not on PATH yet. Close this window, open a new one and run the command again." }
}
function Run($label, [scriptblock]$command) { # git and npm print progress on stderr; that is not an error
    $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    & $command
    $code = $LASTEXITCODE; $ErrorActionPreference = $old
    if ($code -ne 0) { throw "$label failed." }
}

Step 'Tools (Git, Node.js, Python)'
Need git 'Git.Git' 'Git'
Need node 'OpenJS.NodeJS' 'Node.js'
Need python 'Python.Python.3.12' 'Python'

Step 'PostgreSQL'
function Find-Psql { Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\psql.exe', 'C:\PostgreSQL\*\bin\psql.exe' -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1 }
$psql = Find-Psql
$password = $env:BRAINDESK_PGPASSWORD
if (-not $psql) {
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) { throw 'PostgreSQL is missing. Install PostgreSQL 18 from postgresql.org, then run this again.' }
    $password = if ($password) { $password } else { -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 24 | ForEach-Object { [char]$_ }) }
    Write-Host 'Installing PostgreSQL 18 (this takes a few minutes) ...'
    winget install --id PostgreSQL.PostgreSQL.18 -e --silent --accept-package-agreements --accept-source-agreements --override "--mode unattended --unattendedmodeui none --superpassword $password" | Out-Host
    $psql = Find-Psql
    if (-not $psql) { throw 'PostgreSQL install did not finish. Install it from postgresql.org and run this again.' }
}

Step "Code in $Dir"
if (Test-Path "$Dir\.git") { Run 'git pull' { git -C $Dir pull --ff-only } }
elseif (Test-Path $Dir) { throw "$Dir exists but is not a BrainDesk checkout. Set BRAINDESK_DIR to another folder." }
else { Run 'git clone' { git clone $Repo $Dir } }
Set-Location $Dir

Step 'Database setting'
if (-not (Test-Path .env.local)) {
    if (-not $password) {
        $secure = Read-Host 'Password of the PostgreSQL user "postgres" on this computer' -AsSecureString
        $password = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
    }
    $env:PGPASSWORD = $password
    $exists = & $psql.FullName -h localhost -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$Db'"
    if ($LASTEXITCODE -ne 0) { throw 'Could not sign in to PostgreSQL. Check the password and that the PostgreSQL service is running.' }
    if (-not $exists) { Run 'create database' { & $psql.FullName -h localhost -U postgres -c "CREATE DATABASE $Db" } }
    $encoded = [Uri]::EscapeDataString($password)
    Set-Content .env.local "DATABASE_URL=postgresql://postgres:$encoded@localhost:5432/$Db" -Encoding ascii
    Write-Host '.env.local created (private to this computer).'
} else { Write-Host '.env.local already there; keeping it.' }

Step 'Install packages and update database'
Run 'npm ci' { npm ci --no-audit --no-fund }
Run 'migrate' { npm run migrate }

Step 'First users'
$has = node --env-file=.env.local scripts/has-users.mjs
if ($has -notmatch 'administrator' -and -not $env:BRAINDESK_NOSTART) { Write-Host 'Create the Administrator:'; Run 'create-admin' { npm run create-admin } }
if ($has -notmatch 'root' -and -not $env:BRAINDESK_NOSTART) { Write-Host 'Create the Root user (can add Administrators):'; Run 'create-root' { npm run create-root } }

if ($env:BRAINDESK_NOSTART) { Write-Host "`nSet up. Start later with: powershell -ExecutionPolicy Bypass -File $Dir\start.ps1"; return }
Step 'Starting BrainDesk (the address is printed below; Ctrl+C stops it)'
& "$Dir\start.ps1"
