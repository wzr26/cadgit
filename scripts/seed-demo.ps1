<#
.SYNOPSIS
    seed-demo: dung repo demo cadgit tu du lieu OSM that (P4-03).

.DESCRIPTION
    KHONG goi mang: chi doc snapshot da commit trong data/osm/, dung DXF ra
    thu muc tam ngoai repo, roi dung CLI cadgit (--wt dxf:) + API server.
    Can: Docker Desktop dang chay, .NET SDK 10, Python 3.12, Node 24.

    Chay tren Windows PowerShell 5.1. Thoat 0 khi dat moi so lieu; lan hai
    khong co -Reset thi tu choi ro rang; -Reset lam lai sach.

    De lai server demo chay o cong 3400 (xem .demo-credentials o thu muc repo).
#>
[CmdletBinding()]
param(
    [switch]$Reset
)

$scriptDir = $PSScriptRoot
if ([string]::IsNullOrEmpty($scriptDir)) {
    $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
}
$Root = Split-Path -Parent $scriptDir

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
$OutputEncoding = [System.Text.Encoding]::UTF8

$env:npm_config_cache = 'C:\cadgit-work\npm-cache'
$env:NUGET_PACKAGES = 'C:\cadgit-work\nuget-packages'
$env:PIP_CACHE_DIR = 'C:\cadgit-work\pip-cache'
$env:TEMP = 'C:\cadgit-work\tmp'
$env:TMP = 'C:\cadgit-work\tmp'
New-Item -ItemType Directory -Force C:\cadgit-work\tmp | Out-Null

$ServerUrl = 'http://127.0.0.1:3400'
$DbName = 'cadgit_demo'
$Org = 'mo-than-a'
$Work = Join-Path $env:TEMP 'cadgit-demo'
$PidFile = Join-Path $env:TEMP 'cadgit-demo-server.pid'
$CredFile = Join-Path $Root '.demo-credentials'
$SeedLog = Join-Path $Root 'seed-demo.log'

# oid tat dinh (SHA-256 "osm/way/<id>", dat bit UUID v4) cua hai toa nha
# dung cho tinh huong xung dot / phuong an B (xem data/SOURCES.md).
$OidX = '433c0a12-0dd8-44df-a2a8-b6f18fe00f54'
$WayX = 36732335
$OidY = '510e5b2c-05bd-4ecb-be12-54bdd4146790'
$WayY = 136174988
$OidZ = 'af0f55b5-0657-4910-b4b3-f3a992e33dca'
$WayZ = 158465659

$LogLines = New-Object System.Collections.ArrayList

function Log([string]$message) {
    Write-Host $message
    $LogLines.Add((Get-Date -Format 'HH:mm:ss') + ' ' + $message) | Out-Null
}

function Fail([string]$message) {
    Write-Host ("FAIL: {0}" -f $message)
    $LogLines.Add('FAIL: ' + $message) | Out-Null
    Write-SeedLog
    exit 1
}

function Write-SeedLog {
    $dir = Split-Path -Parent $SeedLog
    New-Item -ItemType Directory -Force $dir | Out-Null
    $text = ($LogLines -join "`r`n") + "`r`n"
    # Che mat khau trong log duoc commit (mat khau that chi o .demo-credentials).
    $text = [regex]::Replace($text, '(?m)^.*(tham-do|thiet-ke|quan-ly|seedadmin):\S+.*$', '  $1:<REDACTED>')
    $text = [regex]::Replace($text, '(Demo-[0-9a-fA-F]+-A1!)', '<REDACTED>')
    [System.IO.File]::WriteAllText($SeedLog, $text, (New-Object System.Text.UTF8Encoding($false)))
}

function Exec-Native([string]$exe, [string[]]$arguments, [string]$what) {
    $ErrorActionPreference = 'Continue'
    try {
        & $exe @arguments 2>&1 | Out-Host
    } catch {
        Fail ("{0}: {1}" -f $what, $_.Exception.Message)
    } finally {
        $ErrorActionPreference = 'Stop'
    }
    if ($LASTEXITCODE -ne 0) { Fail ("{0} (exit {1})" -f $what, $LASTEXITCODE) }
}

function Find-Dotnet {
    $dotnetDir = Join-Path $env:LocalAppData 'Microsoft\dotnet'
    $exe = Join-Path $dotnetDir 'dotnet.exe'
    if (Test-Path -LiteralPath $exe) {
        if ($env:PATH -notlike "*$dotnetDir*") { $env:PATH = "$dotnetDir;$env:PATH" }
        $env:DOTNET_ROOT = $dotnetDir
        return $exe
    }
    return 'dotnet'
}

function Sql([string]$db, [string]$sql) {
    $out = & docker compose --project-directory $Root exec -T db psql -U cadgit -d $db -tA -c $sql 2>&1
    if ($LASTEXITCODE -ne 0) { Fail ("psql: " + ($out -join "`n")) }
    return ($out -join "`n").Trim()
}

function Api-Login([string]$login, [string]$password, [ref]$sessionOut) {
    $body = (@{ username = $login; password = $password } | ConvertTo-Json -Compress)
    $session = $null
    try {
        Invoke-RestMethod -Uri "$ServerUrl/api/v1/auth/login" -Method Post `
            -Body $body -ContentType 'application/json' `
            -SessionVariable session | Out-Null
    } catch {
        Fail ("dang nhap {0}: {1}" -f $login, $_.Exception.Message)
    }
    $sessionOut.Value = $session
}

function Api-Call($session, [string]$method, [string]$path, $bodyObj) {
    $params = @{
        Uri = "$ServerUrl/api/v1/$path"
        Method = $method
        WebSession = $session
    }
    if ($bodyObj -ne $null) {
        $params['Body'] = ($bodyObj | ConvertTo-Json -Compress -Depth 10)
        $params['ContentType'] = 'application/json'
    }
    return Invoke-RestMethod @params
}

function Convert-WorkPath([string]$path) {
    # Doi duong dan Windows duoi $Work sang dang /work/... cho container.
    if (-not $path.StartsWith($Work, [System.StringComparison]::OrdinalIgnoreCase)) {
        Fail ("duong dan ngoai $Work, khong dua vao container duoc: " + $path)
    }
    return ('/work' + $path.Substring($Work.Length)).Replace('\', '/')
}

function Convert-CliArgs([string[]]$cliArgs) {
    $mapped = @()
    foreach ($arg in $cliArgs) {
        if ($arg.StartsWith('dxf:')) { $mapped += 'dxf:' + (Convert-WorkPath $arg.Substring(4)) }
        elseif ($arg.StartsWith('json:')) { $mapped += 'json:' + (Convert-WorkPath $arg.Substring(5)) }
        elseif ($arg.EndsWith('.cadgit') -or $arg.EndsWith('.dxf') -or $arg.EndsWith('.json')) {
            if ($arg.StartsWith($Work, [System.StringComparison]::OrdinalIgnoreCase)) {
                $mapped += Convert-WorkPath $arg
            } else { $mapped += $arg }
        }
        else { $mapped += $arg }
    }
    return $mapped
}

function Cadgit([string]$userHome, [string[]]$cliArgs) {
    if ($script:UseContainer) {
        $cHome = Convert-WorkPath $userHome
        $mapped = Convert-CliArgs $cliArgs
        $ErrorActionPreference = 'Continue'
        $out = & docker run --rm `
            -v ($script:cliBinDir + ':/app:ro') `
            -v ($Work + ':/work') `
            -e ("CADGIT_HOME=" + $cHome) `
            -e ("CADGIT_SERVER=" + $script:cliServerUrl) `
            mcr.microsoft.com/dotnet/sdk:10.0 dotnet /app/cadgit.dll @mapped 2>&1
        $code = $LASTEXITCODE
        $ErrorActionPreference = 'Stop'
        foreach ($line in $out) { Log ("    | " + $line) }
        return $code
    }
    $env:CADGIT_HOME = $userHome
    $env:CADGIT_SERVER = $ServerUrl
    $ErrorActionPreference = 'Continue'
    $out = & $script:dotnetExe $script:cliDll @cliArgs 2>&1
    $code = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    foreach ($line in $out) { Log ("    | " + $line) }
    return $code
}

function Cg-Ok([string]$userHome, [string[]]$cliArgs, [string]$what) {
    $code = Cadgit $userHome $cliArgs
    if ($code -ne 0) { Fail ("{0} (exit {1})" -f $what, $code) }
}

function Cg-Expect([string]$userHome, [string[]]$cliArgs, [int]$want, [string]$what) {
    $code = Cadgit $userHome $cliArgs
    if ($code -ne $want) { Fail ("{0}: muon exit {1}, duoc {2}" -f $what, $want, $code) }
}

function Status-Json([string]$userHome, [string]$wt, [string]$repo) {
    if ($script:UseContainer) {
        $cHome = Convert-WorkPath $userHome
        $cWt = $wt
        if ($cWt.StartsWith('dxf:')) { $cWt = 'dxf:' + (Convert-WorkPath $cWt.Substring(4)) }
        elseif ($cWt.StartsWith('json:')) { $cWt = 'json:' + (Convert-WorkPath $cWt.Substring(5)) }
        $cRepo = Convert-WorkPath $repo
        $raw = & docker run --rm `
            -v ($script:cliBinDir + ':/app:ro') `
            -v ($Work + ':/work') `
            -e ("CADGIT_HOME=" + $cHome) `
            -e ("CADGIT_SERVER=" + $script:cliServerUrl) `
            mcr.microsoft.com/dotnet/sdk:10.0 dotnet /app/cadgit.dll --wt $cWt --repo $cRepo status --json 2>&1
        if ($LASTEXITCODE -ne 0) { Fail 'status --json that bai' }
        $text = ''
        foreach ($line in $raw) { $text += $line }
        return ($text | ConvertFrom-Json)
    }
    $env:CADGIT_HOME = $userHome
    $env:CADGIT_SERVER = $ServerUrl
    $raw = & $script:dotnetExe $script:cliDll --wt $wt --repo $repo status --json 2>$null
    if ($LASTEXITCODE -ne 0) { Fail 'status --json that bai' }
    $text = ''
    foreach ($line in $raw) { $text += $line }
    return ($text | ConvertFrom-Json)
}

function Set-Remote([string]$userHome, [string]$wt, [string]$repoDir, [string]$owner, [string]$repo) {
    # Dung lenh CLI (P4-04) thay cho sua config.json tay.
    Cg-Ok $userHome @('--wt', ('dxf:' + $wt), '--repo', $repoDir, 'remote', 'set', ($owner + '/' + $repo)) ("gan remote " + $owner + "/" + $repo)
}

$script:demoPassword = $null

function Random-Password {
    if (-not [string]::IsNullOrEmpty($script:demoPassword)) { return $script:demoPassword }
    return 'Demo-' + [Guid]::NewGuid().ToString('N').Substring(0, 12) + '-A1!'
}

function Start-DemoServer([string]$dbPassword, [string]$sessionSecret) {
    $serverDir = Join-Path $Root 'server'
    # Chuoi con dung \" (giong e2e.ps1): Start-Process an dau ngoac kem,
    # chi backslash-quote moi toi duoc tien trinh con nguyen ven.
    $runScript = '$env:DB_PASSWORD=\"' + $dbPassword + '\"; $env:DB_NAME=\"' + $DbName + `
        '\"; $env:SESSION_SECRET=\"' + $sessionSecret + `
        '\"; $env:PORT=\"3400\"; $env:CORS_ORIGIN=\"http://localhost:5180\"; ' + `
        '$env:PUBLIC_URL=\"http://127.0.0.1:3400\"; Set-Location \"' + $serverDir + `
        '\"; node dist/index.js > C:\cadgit-work\tmp\cadgit-demo-server.log 2>&1'
    $proc = Start-Process powershell -ArgumentList '-ExecutionPolicy', 'Bypass', '-Command', $runScript -PassThru
    [System.IO.File]::WriteAllText($PidFile, [string]$proc.Id)
    Log ("server demo dang khoi dong (pid {0}, cong 3400)..." -f $proc.Id)
    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep -Seconds 2
        try {
            $health = Invoke-RestMethod -Uri "$ServerUrl/api/v1/health" -TimeoutSec 3
            if ($health.status -eq 'ok') { $ready = $true; break }
        } catch { }
    }
    if (-not $ready) { Fail 'server demo khong san sang sau 120 giay' }
    Log 'server demo san sang.'
}

function Stop-DemoServer {
    if (Test-Path -LiteralPath $PidFile) {
        $oldPid = [System.IO.File]::ReadAllText($PidFile).Trim()
        try { Stop-Process -Id ([int]$oldPid) -Force -ErrorAction SilentlyContinue } catch { }
        Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 2
    }
    $leftover = Get-WmiObject Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -like '*dist/index.js*' }
    if ($leftover) {
        $leftover | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    }
}

Log '== seed-demo P4-03 (du lieu OSM that, khong goi mang) =='

# ---------------------------------------------------------------- 1. dieu kien
try { & docker info 2>&1 | Out-Null; if ($LASTEXITCODE -ne 0) { Fail 'Docker Desktop chua chay (mo bang tay truoc)' } } catch { Fail 'Docker Desktop chua chay' }
$script:dotnetExe = Find-Dotnet
try { & $script:dotnetExe --list-sdks 2>&1 | Out-Null } catch { Fail 'thieu .NET SDK 10' }
$pyExe = Join-Path $Root 'tools\.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $pyExe)) { Fail 'thieu tools/.venv (chay lai P4-03: tao venv, pip install -r tools/requirements.txt)' }
foreach ($f in @('data\osm\hust-2020.json', 'data\osm\hust-2023.json', 'data\osm\hust-2025.json', 'data\osm\manifest.json')) {
    if (-not (Test-Path -LiteralPath (Join-Path $Root $f))) { Fail ("thieu snapshot " + $f) }
}
$envFile = Join-Path $Root '.env'
if (-not (Test-Path -LiteralPath $envFile)) { Fail 'khong thay .env (mat khau DB)' }
$dbPassword = $null
Get-Content -LiteralPath $envFile | ForEach-Object {
    if ($_ -match '^\s*DB_PASSWORD\s*=\s*(.*?)\s*$') { $dbPassword = $Matches[1] }
    if ($_ -match '^\s*DEMO_PASSWORD\s*=\s*(.*?)\s*$') { $script:demoPassword = $Matches[1] }
}
if ([string]::IsNullOrEmpty($dbPassword)) { Fail 'thieu DB_PASSWORD trong .env' }
# DEMO_PASSWORD (tuy chon): mot mat khau de nho dung chung cho 4 tai khoan demo.
if (-not [string]::IsNullOrEmpty($script:demoPassword) -and $script:demoPassword.Length -lt 10) {
    Fail 'DEMO_PASSWORD trong .env phai co it nhat 10 ky tu (quy dinh cua server)'
}

# ---------------------------------------------------------------- 2. build
Log '-- build CLI + server, dung DXF --'
Exec-Native $script:dotnetExe @('build', (Join-Path $Root 'client\CadGit.Cli'), '-c', 'Debug', '--nologo', '-v', 'q') 'build CLI'
$script:cliDll = Join-Path $Root 'client\CadGit.Cli\bin\Debug\net10.0\cadgit.dll'
$script:cliBinDir = Join-Path $Root 'client\CadGit.Cli\bin\Debug\net10.0'
$script:cliServerUrl = $ServerUrl
$script:UseContainer = $false
# Smart App Control chan DLL chua ky theo dot (D36, 0x800711C7): thu chay
# tren Windows, bi chan thi chay CLI trong container Linux.
$prevPref = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
$probeOut = & $script:dotnetExe $script:cliDll --help 2>&1 | Out-String
$ErrorActionPreference = $prevPref
if ($probeOut -match '0x800711C7|Application Control policy has blocked') {
    $script:UseContainer = $true
    $script:cliServerUrl = 'http://host.docker.internal:3400'
    Log 'Windows chan DLL CLI (Smart App Control): chay CLI trong container Linux.'
}
$serverDir = Join-Path $Root 'server'
Push-Location $serverDir
try {
    Exec-Native 'npm' @('run', 'build') 'build server'
} finally { Pop-Location }

New-Item -ItemType Directory -Force (Join-Path $Work 'dxf') | Out-Null
$env:PYTHONHASHSEED = '0'
foreach ($y in @('2020', '2023', '2025')) {
    Exec-Native $pyExe @((Join-Path $Root 'tools\osm\build_dxf.py'), (Join-Path $Root "data\osm\hust-$y.json"), (Join-Path $Work "dxf\hust-$y.dxf")) ("dung DXF " + $y)
}
$Dxf2020 = Join-Path $Work 'dxf\hust-2020.dxf'
$Dxf2023 = Join-Path $Work 'dxf\hust-2023.dxf'
$Dxf2025 = Join-Path $Work 'dxf\hust-2025.dxf'

# ---------------------------------------------------------------- 3. DB
Log '-- DB --'
Exec-Native 'docker' @('compose', '--project-directory', $Root, 'up', '-d', '--wait', 'db') 'docker compose up db'
$env:PGPASSWORD = $dbPassword
$dbs = Sql 'postgres' "SELECT 1 FROM pg_database WHERE datname='$DbName'"
if ($dbs -eq '1') {
    if (-not $Reset) {
        Fail ("DB {0} da ton tai (demo co the da dung). Dung -Reset de lam lai sach." -f $DbName)
    }
    Log ("-Reset: xoa DB {0} cu" -f $DbName)
    Stop-DemoServer
    if (Test-Path -LiteralPath $Work) { Remove-Item -LiteralPath $Work -Recurse -Force }
    New-Item -ItemType Directory -Force (Join-Path $Work 'dxf') | Out-Null
    foreach ($y in @('2020', '2023', '2025')) {
        Exec-Native $pyExe @((Join-Path $Root 'tools\osm\build_dxf.py'), (Join-Path $Root "data\osm\hust-$y.json"), (Join-Path $Work "dxf\hust-$y.dxf")) ("dung lai DXF " + $y)
    }
    Sql $DbName "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='$DbName' AND pid <> pg_backend_pid()" | Out-Null
    $dropOk = $false
    for ($i = 1; $i -le 5; $i++) {
        & docker compose --project-directory $Root exec -T db psql -U cadgit -d postgres -c "DROP DATABASE IF EXISTS $DbName WITH (FORCE)" 2>&1 | Out-Null
        if ($LASTEXITCODE -eq 0) { $dropOk = $true; break }
        Start-Sleep -Seconds 3
    }
    if (-not $dropOk) { Fail 'khong xoa duoc DB cu' }
}
& docker compose --project-directory $Root exec -T db psql -U cadgit -d postgres -c "CREATE DATABASE $DbName" 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) { Fail 'khong tao duoc DB' }
$env:DB_PASSWORD = $dbPassword
$env:DB_NAME = $DbName
Push-Location $serverDir
try {
    Exec-Native 'npm' @('run', 'migrate') 'migrate DB demo'
} finally { Pop-Location }

# ---------------------------------------------------------------- 4. admin + server
$adminPassword = Random-Password
$rng = New-Object System.Security.Cryptography.RNGCryptoServiceProvider
$secretBytes = New-Object byte[] 32
$rng.GetBytes($secretBytes)
$sessionSecret = [Convert]::ToBase64String($secretBytes)
$env:DB_PASSWORD = $dbPassword
$env:DB_NAME = $DbName
$env:SESSION_SECRET = $sessionSecret
$env:CADGIT_ADMIN_PASSWORD = $adminPassword
Push-Location $serverDir
try {
    Exec-Native 'npm' @('run', 'create-site-admin', '--', '--login', 'seedadmin') 'tao site admin'
} finally { Pop-Location }
Sql $DbName "UPDATE users SET email_verified_at = now() WHERE account_id = (SELECT id FROM accounts WHERE login = 'seedadmin')" | Out-Null

Start-DemoServer $dbPassword $sessionSecret

# ---------------------------------------------------------------- 5. nguoi dung, to chuc, team, repo
Log '-- tai khoan, to chuc, team, repo --'
$adminS = $null
Api-Login 'seedadmin' $adminPassword ([ref]$adminS)
$users = @(
    @{ login = 'tham-do'; email = 'tham-do@example.test' },
    @{ login = 'thiet-ke'; email = 'thiet-ke@example.test' },
    @{ login = 'quan-ly'; email = 'quan-ly@example.test' }
)
$passwords = @{}
foreach ($u in $users) {
    $pw = Random-Password
    $passwords[$u.login] = $pw
    Api-Call $adminS 'Post' 'admin/users' @{ login = $u.login; password = $pw; email = $u.email } | Out-Null
    Log ("da tao nguoi dung " + $u.login)
}
Sql $DbName "UPDATE users SET email_verified_at = now() WHERE account_id IN (SELECT id FROM accounts WHERE login IN ('tham-do','thiet-ke','quan-ly'))" | Out-Null

$sessions = @{}
$tokens = @{}
foreach ($u in $users) {
    $s = $null
    Api-Login $u.login $passwords[$u.login] ([ref]$s)
    $sessions[$u.login] = $s
    $tok = Api-Call $s 'Post' 'me/tokens' @{ name = 'seed-demo' }
    $tokens[$u.login] = $tok.token
}

# Ghi .demo-credentials (da nam trong .gitignore): chi mat khau con nguoi.
$credText = "# cadgit demo (tao {0}, server {1})`r`n" -f (Get-Date -Format 'yyyy-MM-dd HH:mm'), $ServerUrl
$credText += "seedadmin:{0}`r`n" -f $adminPassword
foreach ($u in $users) { $credText += "{0}:{1}`r`n" -f $u.login, $passwords[$u.login] }
[System.IO.File]::WriteAllText($CredFile, $credText, (New-Object System.Text.UTF8Encoding($false)))
Log 'mat khau demo (in ra MOT lan, da luu .demo-credentials):'
Log ("  seedadmin:{0}" -f $adminPassword)
foreach ($u in $users) { Log ("  {0}:{1}" -f $u.login, $passwords[$u.login]) }

$ql = $sessions['quan-ly']
Api-Call $ql 'Post' 'orgs' @{ login = $Org; displayName = 'Mo Than A'; defaultRepoPermission = 'read' } | Out-Null
Api-Call $ql 'Put' "orgs/$Org/members/tham-do" @{ role = 'member' } | Out-Null
Api-Call $ql 'Put' "orgs/$Org/members/thiet-ke" @{ role = 'member' } | Out-Null
foreach ($t in @(@{ slug = 'tham-do'; name = 'Tham do' }, @{ slug = 'thiet-ke'; name = 'Thiet ke' }, @{ slug = 'khai-thac'; name = 'Khai thac' })) {
    Api-Call $ql 'Post' "orgs/$Org/teams" @{ name = $t.name; slug = $t.slug } | Out-Null
}
Api-Call $ql 'Put' "orgs/$Org/teams/tham-do/members/tham-do" | Out-Null
Api-Call $ql 'Put' "orgs/$Org/teams/thiet-ke/members/thiet-ke" | Out-Null
Api-Call $ql 'Post' "orgs/$Org/repos" @{ name = 'hien-trang'; units = 'm'; visibility = 'private' } | Out-Null
Api-Call $ql 'Post' "orgs/$Org/repos" @{ name = 'thiet-ke'; units = 'm'; visibility = 'private' } | Out-Null
# P3-14: hai repo dung tu OSM la UTM 48N (EPSG:32648), goc (580000; 2320000),
# xoay 0, ti le 1 (data/SOURCES.md). Repo fixture khac de georef = null.
$georefOsm = @{ epsg = 32648; originX = 580000; originY = 2320000; rotationDeg = 0; scale = 1 }
Api-Call $ql 'Patch' "repos/$Org/hien-trang" @{ georef = $georefOsm } | Out-Null
Api-Call $ql 'Patch' "repos/$Org/thiet-ke" @{ georef = $georefOsm } | Out-Null
Api-Call $ql 'Put' "orgs/$Org/teams/tham-do/repos/$Org/hien-trang" @{ permission = 'write' } | Out-Null
Api-Call $ql 'Put' "orgs/$Org/teams/thiet-ke/repos/$Org/thiet-ke" @{ permission = 'write' } | Out-Null
Api-Call $ql 'Put' "orgs/$Org/teams/thiet-ke/repos/$Org/hien-trang" @{ permission = 'read' } | Out-Null
Api-Call $ql 'Put' "orgs/$Org/teams/khai-thac/repos/$Org/hien-trang" @{ permission = 'read' } | Out-Null
Api-Call $ql 'Put' "orgs/$Org/teams/khai-thac/repos/$Org/thiet-ke" @{ permission = 'read' } | Out-Null
Log 'to chuc, team, repo, quyen xong.'

# ---------------------------------------------------------------- 6. CLI: dang nhap, hien-trang
Log '-- lich su hien-trang --'
foreach ($u in $users) {
    $userHome = Join-Path $Work ("home-" + $u.login)
    New-Item -ItemType Directory -Force $userHome | Out-Null
    Cg-Ok $userHome @('login', '--server', $script:cliServerUrl, '--token', $tokens[$u.login]) ("login " + $u.login)
}
$userHomeTD = Join-Path $Work 'home-tham-do'
$userHomeQL = Join-Path $Work 'home-quan-ly'
$userHomeTK = Join-Path $Work 'home-thiet-ke'

function Update-Wc([string]$wt, [string]$snap, [string]$srcDxf, [string[]]$oids) {
    $pyArgs = @((Join-Path $Root 'tools\osm\update_working.py'), $wt, $snap)
    if ($srcDxf) { $pyArgs += @('--source-dxf', $srcDxf) }
    foreach ($o in $oids) { $pyArgs += @('--only-oid', $o) }
    Exec-Native $pyExe $pyArgs 'cap nhat working copy'
}

function New-RepoDir([string]$user, [string]$repo) {
    $dir = Join-Path $Work ("u-" + $user)
    New-Item -ItemType Directory -Force $dir | Out-Null
    $wt = Join-Path $dir ($repo + '.dxf')
    $repoDir = $wt + '.cadgit'
    $userHome = Join-Path $Work ("home-" + $user)
    Cg-Ok $userHome @('--wt', ('dxf:' + $wt), '--repo', $repoDir, 'init', '--units', 'm') "init $user/$repo"
    return @($wt, $repoDir)
}

# c1: tham-do, 2020 (push dau tien: ghi remote theo schema RepoConfig)
$w1 = New-RepoDir 'tham-do' 'hien-trang'
Set-Remote $userHomeTD $w1[0] $w1[1] $Org 'hien-trang'
Update-Wc $w1[0] (Join-Path $Root 'data\osm\hust-2020.json') $null @()
Cg-Ok $userHomeTD @('--wt', ('dxf:' + $w1[0]), '--repo', $w1[1], 'add', 'NHA') 'add NHA'
Cg-Ok $userHomeTD @('--wt', ('dxf:' + $w1[0]), '--repo', $w1[1], 'add', 'DUONG') 'add DUONG'
Cg-Ok $userHomeTD @('--wt', ('dxf:' + $w1[0]), '--repo', $w1[1], 'commit', '-m', 'Hien trang 2020 (tham do)') 'commit c1'
Cg-Ok $userHomeTD @('--wt', ('dxf:' + $w1[0]), '--repo', $w1[1], 'push') 'push c1'

# c2: quan-ly clone, 2023
$dirQL = Join-Path $Work 'u-quan-ly'
New-Item -ItemType Directory -Force $dirQL | Out-Null
$w2 = Join-Path $dirQL 'hien-trang.dxf'
$r2 = $w2 + '.cadgit'
Cg-Ok $userHomeQL @('--wt', ('dxf:' + $w2), '--repo', $r2, 'clone', "$Org/hien-trang") 'clone quan-ly'
Update-Wc $w2 (Join-Path $Root 'data\osm\hust-2023.json') $null @()
Cg-Ok $userHomeQL @('--wt', ('dxf:' + $w2), '--repo', $r2, 'commit', '-m', 'Hien trang 2023 (quan ly tong hop)') 'commit c2'
Cg-Ok $userHomeQL @('--wt', ('dxf:' + $w2), '--repo', $r2, 'push') 'push c2'

# c4: quan-ly tao nhanh sua-nha-x TU c2 (truoc khi main tien), dua ban 2025.
# (Nhanh phai re tu truoc diem main tien, khong thi merge chi fast-forward.)
Cg-Ok $userHomeQL @('--wt', ('dxf:' + $w2), '--repo', $r2, 'branch', 'sua-nha-x') 'tao nhanh'
Cg-Ok $userHomeQL @('--wt', ('dxf:' + $w2), '--repo', $r2, 'switch', 'sua-nha-x') 'switch nhanh'
Update-Wc $w2 (Join-Path $Root 'data\osm\hust-2023.json') $Dxf2025 @($OidX)
$st = Status-Json $userHomeQL ('dxf:' + $w2) $r2
$mods = @($st | Where-Object { $_.kind -eq 'modified' })
if ($mods.Count -ne 1 -or $mods[0].oid -ne $OidX) { Fail ("c4: muon dung 1 modified la nha X, duoc " + $mods.Count) }
Log 'c4 chuan bi: dung 1 object sua (nha X).'
Cg-Ok $userHomeQL @('--wt', ('dxf:' + $w2), '--repo', $r2, 'commit', '-m', 'Cap nhat nha 36732335 theo khao sat 2025') 'commit c4'
Cg-Ok $userHomeQL @('--wt', ('dxf:' + $w2), '--repo', $r2, 'push') 'push nhanh'

# c3: tham-do pull, sua nha X ve ban 2020 tren main (main tien khoi diem re)
Cg-Ok $userHomeTD @('--wt', ('dxf:' + $w1[0]), '--repo', $w1[1], 'pull') 'pull tham-do'
Update-Wc $w1[0] (Join-Path $Root 'data\osm\hust-2023.json') $Dxf2020 @($OidX)
$st = Status-Json $userHomeTD ('dxf:' + $w1[0]) $w1[1]
$mods = @($st | Where-Object { $_.kind -eq 'modified' })
if ($mods.Count -ne 1 -or $mods[0].oid -ne $OidX) { Fail ("c3: muon dung 1 modified la nha X, duoc " + $mods.Count) }
Log 'c3 chuan bi: dung 1 object sua (nha X).'
Cg-Ok $userHomeTD @('--wt', ('dxf:' + $w1[0]), '--repo', $w1[1], 'commit', '-m', 'Giu hien trang goc nha 36732335 theo ho so 2020') 'commit c3'
Cg-Ok $userHomeTD @('--wt', ('dxf:' + $w1[0]), '--repo', $w1[1], 'push') 'push c3'

# c5: quan-ly ve main, pull (len c3), gop sua-nha-x (PHAI xung dot edit-edit)
Cg-Ok $userHomeQL @('--wt', ('dxf:' + $w2), '--repo', $r2, 'switch', 'main') 've main'
Cg-Ok $userHomeQL @('--wt', ('dxf:' + $w2), '--repo', $r2, 'pull') 'pull (len c3)'
Cg-Expect $userHomeQL @('--wt', ('dxf:' + $w2), '--repo', $r2, 'merge', 'sua-nha-x') 2 'merge (doi xung dot)'
Cg-Ok $userHomeQL @('--wt', ('dxf:' + $w2), '--repo', $r2, 'resolve', '--take-theirs', $OidX, '-m', 'Gop sua-nha-x: lay ban 2025 cho nha 36732335') 'resolve c5'
Cg-Ok $userHomeQL @('--wt', ('dxf:' + $w2), '--repo', $r2, 'push') 'push c5'

# c6: quan-ly, full 2025
Update-Wc $w2 (Join-Path $Root 'data\osm\hust-2025.json') $null @()
Cg-Ok $userHomeQL @('--wt', ('dxf:' + $w2), '--repo', $r2, 'commit', '-m', 'Hien trang 2025') 'commit c6'
Cg-Ok $userHomeQL @('--wt', ('dxf:' + $w2), '--repo', $r2, 'push') 'push c6'

# c7/c8: tham-do, phuong-an-b (sach, doi tuong khac)
Cg-Ok $userHomeTD @('--wt', ('dxf:' + $w1[0]), '--repo', $w1[1], 'pull') 'pull tham-do (len c6)'
Cg-Ok $userHomeTD @('--wt', ('dxf:' + $w1[0]), '--repo', $w1[1], 'branch', 'phuong-an-b') 'tao pab'
Cg-Ok $userHomeTD @('--wt', ('dxf:' + $w1[0]), '--repo', $w1[1], 'switch', 'phuong-an-b') 'switch pab'
Update-Wc $w1[0] (Join-Path $Root 'data\osm\hust-2025.json') $Dxf2023 @($OidY)
Cg-Ok $userHomeTD @('--wt', ('dxf:' + $w1[0]), '--repo', $w1[1], 'commit', '-m', 'Phuong an B: giu nha 136174988 theo hien trang 2023') 'commit c7'
Cg-Ok $userHomeTD @('--wt', ('dxf:' + $w1[0]), '--repo', $w1[1], 'push') 'push pab'
# De merge sach van la commit merge 2 cha (khong fast-forward), main phai
# tien mot commit doc lap sau diem re: quan-ly giu nha Z o ban 2023.
Cg-Ok $userHomeQL @('--wt', ('dxf:' + $w2), '--repo', $r2, 'pull') 'pull quan-ly (UpToDate)'
Update-Wc $w2 (Join-Path $Root 'data\osm\hust-2025.json') $Dxf2023 @($OidZ)
$st = Status-Json $userHomeQL ('dxf:' + $w2) $r2
$mods = @($st | Where-Object { $_.kind -eq 'modified' })
if ($mods.Count -ne 1 -or $mods[0].oid -ne $OidZ) { Fail ("c7b: muon dung 1 modified la nha Z, duoc " + $mods.Count) }
Cg-Ok $userHomeQL @('--wt', ('dxf:' + $w2), '--repo', $r2, 'commit', '-m', 'Ra soat nha 158465659: giu ban 2023') 'commit c7b'
Cg-Ok $userHomeQL @('--wt', ('dxf:' + $w2), '--repo', $r2, 'push') 'push c7b'
Cg-Ok $userHomeTD @('--wt', ('dxf:' + $w1[0]), '--repo', $w1[1], 'switch', 'main') 've main'
Cg-Ok $userHomeTD @('--wt', ('dxf:' + $w1[0]), '--repo', $w1[1], 'pull') 'pull (len c7b)'
Cg-Ok $userHomeTD @('--wt', ('dxf:' + $w1[0]), '--repo', $w1[1], 'merge', 'phuong-an-b') 'merge sach c8'
Cg-Ok $userHomeTD @('--wt', ('dxf:' + $w1[0]), '--repo', $w1[1], 'push') 'push c8'

# thiet-ke repo: 1 commit (quyen Write cua team thiet-ke)
$w9 = New-RepoDir 'thiet-ke' 'thiet-ke'
Set-Remote $userHomeTK $w9[0] $w9[1] $Org 'thiet-ke'
Update-Wc $w9[0] (Join-Path $Root 'data\osm\hust-2025.json') $null @()
Cg-Ok $userHomeTK @('--wt', ('dxf:' + $w9[0]), '--repo', $w9[1], 'add', 'NHA') 'add NHA (thiet-ke)'
Cg-Ok $userHomeTK @('--wt', ('dxf:' + $w9[0]), '--repo', $w9[1], 'add', 'DUONG') 'add DUONG (thiet-ke)'
Cg-Ok $userHomeTK @('--wt', ('dxf:' + $w9[0]), '--repo', $w9[1], 'commit', '-m', 'Khoi tao thiet-ke tu hien trang 2025') 'commit c9'
Cg-Ok $userHomeTK @('--wt', ('dxf:' + $w9[0]), '--repo', $w9[1], 'push') 'push c9'

# thiet-ke doc hien-trang (quyen Read cua team): clone + status
$dirTK = Join-Path $Work 'u-thiet-ke'
$wR = Join-Path $dirTK 'hien-trang-ro.dxf'
$rR = $wR + '.cadgit'
Cg-Ok $userHomeTK @('--wt', ('dxf:' + $wR), '--repo', $rR, 'clone', "$Org/hien-trang") 'clone doc (thiet-ke)'
Cg-Ok $userHomeTK @('--wt', ('dxf:' + $wR), '--repo', $rR, 'status') 'status doc (thiet-ke)'

# ---------------------------------------------------------------- 7. kiem chung
Log '-- kiem chung so lieu --'
$qlS = $sessions['quan-ly']
$allHashes = @{}
$authors = @{}
$merges = 0
foreach ($br in @('main', 'sua-nha-x', 'phuong-an-b')) {
    $list = Api-Call $qlS 'Get' "repos/$Org/hien-trang/commits?ref=$br&limit=100"
    foreach ($c in $list.items) {
        if (-not $allHashes.ContainsKey($c.hash)) {
            $allHashes[$c.hash] = $c
            $authors[$c.author.name] = $true
            if ($c.parents.Count -eq 2) { $merges++ }
        }
    }
}
$branches = Api-Call $qlS 'Get' "repos/$Org/hien-trang/branches"
$repoId = Sql $DbName "SELECT id FROM repos WHERE name = 'hien-trang'"
$blobCount = Sql $DbName "SELECT COUNT(*) FROM objects WHERE repo_id = $repoId AND kind = 'blob'"
$tkList = Api-Call $qlS 'Get' "repos/$Org/thiet-ke/commits?ref=main&limit=100"
$htCount = $allHashes.Count
$htMerges = $merges
$htAuthors = @($authors.Keys | Sort-Object)
foreach ($c in $tkList.items) {
    if (-not $allHashes.ContainsKey($c.hash)) {
        $allHashes[$c.hash] = $c
        $authors[$c.author.name] = $true
        if ($c.parents.Count -eq 2) { $merges++ }
    }
}
Log ("tac gia hien-trang: " + ($htAuthors -join ', '))
Log ("tong tac gia (ca 2 repo): " + (($authors.Keys | Sort-Object) -join ', '))
Log ("commit hien-trang: {0} (merge: {1}), nhanh: {2}, blob: {3}" -f $htCount, $htMerges, ($branches.name -join ', '), $blobCount)
Log ("commit thiet-ke repo: {0}" -f $tkList.items.Count)
$ok = $true
if ($htCount -lt 8) { Log 'THIEU: can >= 8 commit hien-trang'; $ok = $false }
if ($authors.Count -lt 3) { Log 'THIEU: can >= 3 tac gia'; $ok = $false }
if ($htMerges -lt 2) { Log 'THIEU: can >= 2 merge (1 xung dot + 1 sach)'; $ok = $false }
if ($branches.Count -lt 2) { Log 'THIEU: can >= 2 nhanh'; $ok = $false }
if ([int]$blobCount -lt 200) { Log 'THIEU: can >= 200 object'; $ok = $false }
if ($tkList.items.Count -lt 1) { Log 'THIEU: repo thiet-ke chua co commit'; $ok = $false }
if (-not $ok) { Fail 'khong dat tieu chuan ket qua' }

Write-SeedLog
Log '== seed-demo XONG =='
Log ("server demo: {0} (pid file {1}, log C:\\cadgit-work\\tmp\\cadgit-demo-server.log)" -f $ServerUrl, $PidFile)
Log 'dung server: Stop-Process (Get-Content C:\cadgit-work\tmp\cadgit-demo-server.pid)'
Log ("mat khau: {0} (khong commit)" -f $CredFile)
exit 0
