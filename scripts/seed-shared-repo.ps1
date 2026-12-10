<#
.SYNOPSIS
    seed-shared-repo: dung kho chung `mo-than-a/du-an` (P7-07, D48).

.DESCRIPTION
    Mot kho chung, nhieu layer, moi doi mot nhom layer: team tham-do day
    HIEN_TRANG_NHA / HIEN_TRANG_DUONG (OSM 2020), team thiet-ke day
    THIET_KE_NHA / THIET_KE_DUONG (OSM 2025, gia lap "thiet ke"). Hinh hoc la
    OSM that (ODbL, data/SOURCES.md); viec gan nhan hien trang/thiet ke la du
    lieu demo. Hai kho cu `hien-trang`, `thiet-ke` duoc giu nguyen.

    Can san mot server cadgit da co 3 tai khoan quan-ly, tham-do, thiet-ke va
    to chuc `mo-than-a` (do seed-demo.ps1 dung). Mat khau doc tu file
    credentials dang "login:matkhau" moi dong (.demo-credentials cua repo).

    KHONG chay vao server demo (cong 3400) khi chua duoc phep: dung -ServerUrl
    tro toi server tam voi DB scratch. Tu choi chay neu kho da ton tai.

    -WithSurveyUpdate: sau khi dung xong, team tham-do day ban 2023 cua
    HIEN_TRANG_NHA de sinh co "Can xem lai" o layer thiet ke (minh hoa).

    Chay tren Windows PowerShell 5.1. Thoat 0 khi xong.
#>
[CmdletBinding()]
param(
    [string]$ServerUrl = 'http://127.0.0.1:3400',
    [string]$CredFile = '',
    [string]$Python = '',
    [double]$Distance = 5,
    [switch]$WithSurveyUpdate
)

$scriptDir = $PSScriptRoot
if ([string]::IsNullOrEmpty($scriptDir)) { $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path }
$Root = Split-Path -Parent $scriptDir
$ErrorActionPreference = 'Stop'
$Org = 'mo-than-a'
$RepoName = 'du-an'
$Work = 'C:\cadgit-work\tmp\cadgit-shared'
if ([string]::IsNullOrEmpty($CredFile)) { $CredFile = Join-Path $Root '.demo-credentials' }
if ([string]::IsNullOrEmpty($Python)) { $Python = Join-Path $Root 'tools\.venv\Scripts\python.exe' }

function Fail([string]$message) { Write-Host ("FAIL: {0}" -f $message); exit 1 }
function Log([string]$message) { Write-Host $message }

if (-not (Test-Path -LiteralPath $CredFile)) { Fail "khong thay file credentials: $CredFile" }
if (-not (Test-Path -LiteralPath $Python)) { Fail "khong thay Python (tools/.venv hoac -Python): $Python" }
$pw = @{}
Get-Content -LiteralPath $CredFile | ForEach-Object {
    if ($_ -match '^\s*([A-Za-z0-9-]+):(\S+)\s*$') { $pw[$Matches[1]] = $Matches[2] }
}
foreach ($u in @('quan-ly', 'tham-do', 'thiet-ke')) {
    if (-not $pw.ContainsKey($u)) { Fail "credentials thieu tai khoan $u" }
}

$dotnetDir = Join-Path $env:LocalAppData 'Microsoft\dotnet'
if (Test-Path -LiteralPath (Join-Path $dotnetDir 'dotnet.exe')) {
    $env:DOTNET_ROOT = $dotnetDir
    $env:PATH = "$dotnetDir;$env:PATH"
}

function Api-Login([string]$login) {
    $session = $null
    $body = (@{ username = $login; password = $pw[$login] } | ConvertTo-Json -Compress)
    Invoke-RestMethod -Uri "$ServerUrl/api/v1/auth/login" -Method Post -Body $body `
        -ContentType 'application/json' -SessionVariable session | Out-Null
    return $session
}

function Api-Call($session, [string]$method, [string]$path, $bodyObj) {
    $params = @{ Uri = "$ServerUrl/api/v1/$path"; Method = $method; WebSession = $session }
    if ($bodyObj -ne $null) {
        $params['Body'] = ($bodyObj | ConvertTo-Json -Compress -Depth 10)
        $params['ContentType'] = 'application/json'
    }
    return Invoke-RestMethod @params
}

Log "== seed-shared-repo: $Org/$RepoName tren $ServerUrl =="
$ql = Api-Login 'quan-ly'
$exists = $true
try { Api-Call $ql 'Get' "repos/$Org/$RepoName" $null | Out-Null } catch { $exists = $false }
if ($exists) { Fail "kho $Org/$RepoName da ton tai; khong ghi de." }

if (Test-Path -LiteralPath $Work) { Remove-Item -LiteralPath $Work -Recurse -Force }
New-Item -ItemType Directory -Force $Work | Out-Null

# --- 1. working tree JSON tu OSM that ---
$builder = Join-Path $Root 'tools\osm\build_shared_wt.py'
$htFile = Join-Path $Work 'ht-2020.json'
& $Python $builder (Join-Path $Root 'data\osm\hust-2020.json') $htFile --prefix HIEN_TRANG
if ($LASTEXITCODE -ne 0) { Fail 'dung HIEN_TRANG that bai' }

# --- 2. CLI ---
& dotnet build (Join-Path $Root 'client\CadGit.Cli') -c Debug --nologo -v q | Out-Host
if ($LASTEXITCODE -ne 0) { Fail 'build CLI that bai' }
$cliDll = Join-Path $Root 'client\CadGit.Cli\bin\Debug\net10.0\cadgit.dll'

function Cg([string]$user, [string[]]$cliArgs) {
    $env:CADGIT_HOME = Join-Path $Work ("home-" + $user)
    $env:CADGIT_SERVER = $ServerUrl
    $ErrorActionPreference = 'Continue'
    $out = & dotnet $cliDll @cliArgs 2>&1
    $code = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    foreach ($line in $out) { Log ("    | " + $line) }
    if ($code -ne 0) { Fail ("cadgit {0} (exit {1})" -f ($cliArgs -join ' '), $code) }
}

$sessions = @{ 'quan-ly' = $ql }
foreach ($u in @('tham-do', 'thiet-ke')) { $sessions[$u] = Api-Login $u }
foreach ($u in @('tham-do', 'thiet-ke')) {
    New-Item -ItemType Directory -Force (Join-Path $Work ("home-" + $u)) | Out-Null
    $tok = Api-Call $sessions[$u] 'Post' 'me/tokens' @{ name = 'seed-shared-repo' }
    Cg $u @('login', '--server', $ServerUrl, '--token', $tok.token)
}

# --- 3. kho, georef, quyen, quy tac ---
Api-Call $ql 'Post' "orgs/$Org/repos" @{ name = $RepoName; units = 'm'; visibility = 'private' } | Out-Null
$georefOsm = @{ epsg = 32648; originX = 580000; originY = 2320000; rotationDeg = 0; scale = 1 }
Api-Call $ql 'Patch' "repos/$Org/$RepoName" @{ georef = $georefOsm } | Out-Null
Api-Call $ql 'Put' "orgs/$Org/teams/tham-do/repos/$Org/$RepoName" @{ permission = 'write' } | Out-Null
Api-Call $ql 'Put' "orgs/$Org/teams/thiet-ke/repos/$Org/$RepoName" @{ permission = 'write' } | Out-Null
Api-Call $ql 'Put' "orgs/$Org/teams/khai-thac/repos/$Org/$RepoName" @{ permission = 'read' } | Out-Null
Api-Call $ql 'Post' "repos/$Org/$RepoName/impact-rules" @{ sourcePattern = 'HIEN_TRANG_*'; targetPattern = 'THIET_KE_*'; distance = $Distance } | Out-Null
Log "quy tac: HIEN_TRANG_* -> THIET_KE_*, d = $Distance (don vi ban ve: m)"

# --- 4. tham-do: hien trang 2020 ---
$tdDir = Join-Path $Work 'u-tham-do'
New-Item -ItemType Directory -Force $tdDir | Out-Null
$tdWt = Join-Path $tdDir 'du-an.json'
$tdRepo = Join-Path $tdDir 'du-an.cadgit'
$tdArgs = @('--wt', "json:$tdWt", '--repo', $tdRepo)
Cg 'tham-do' ($tdArgs + @('init', '--units', 'm'))
Cg 'tham-do' ($tdArgs + @('remote', 'set', "$Org/$RepoName"))
Copy-Item -LiteralPath $htFile -Destination $tdWt -Force
Cg 'tham-do' ($tdArgs + @('add', 'HIEN_TRANG_NHA'))
Cg 'tham-do' ($tdArgs + @('add', 'HIEN_TRANG_DUONG'))
Cg 'tham-do' ($tdArgs + @('commit', '-m', 'Hien trang 2020 (tham do)'))
Cg 'tham-do' ($tdArgs + @('push'))

# --- 5. thiet-ke: clone, them layer thiet ke ---
$tkDir = Join-Path $Work 'u-thiet-ke'
New-Item -ItemType Directory -Force $tkDir | Out-Null
$tkWt = Join-Path $tkDir 'du-an.json'
$tkRepo = Join-Path $tkDir 'du-an.cadgit'
$tkArgs = @('--wt', "json:$tkWt", '--repo', $tkRepo)
Cg 'thiet-ke' ($tkArgs + @('clone', "$Org/$RepoName"))
& $Python $builder (Join-Path $Root 'data\osm\hust-2025.json') (Join-Path $Work 'tk-2025.json') --prefix THIET_KE --salt thiet-ke --merge $tkWt
if ($LASTEXITCODE -ne 0) { Fail 'dung THIET_KE that bai' }
Copy-Item -LiteralPath (Join-Path $Work 'tk-2025.json') -Destination $tkWt -Force
Cg 'thiet-ke' ($tkArgs + @('add', 'THIET_KE_NHA'))
Cg 'thiet-ke' ($tkArgs + @('add', 'THIET_KE_DUONG'))
Cg 'thiet-ke' ($tkArgs + @('commit', '-m', 'Phuong an thiet ke (thiet ke)'))
Cg 'thiet-ke' ($tkArgs + @('push'))

# --- 6. (tuy chon) tham-do cap nhat ban 2023 de sinh co ---
if ($WithSurveyUpdate) {
    Cg 'tham-do' ($tdArgs + @('pull'))
    & $Python $builder (Join-Path $Root 'data\osm\hust-2023.json') (Join-Path $Work 'ht-2023.json') --prefix HIEN_TRANG --only NHA --merge $tdWt
    if ($LASTEXITCODE -ne 0) { Fail 'dung HIEN_TRANG 2023 that bai' }
    Copy-Item -LiteralPath (Join-Path $Work 'ht-2023.json') -Destination $tdWt -Force
    Cg 'tham-do' ($tdArgs + @('commit', '-m', 'Cap nhat nha theo khao sat 2023'))
    Cg 'tham-do' ($tdArgs + @('push'))
    $flags = Api-Call $sessions['tham-do'] 'Get' "repos/$Org/$RepoName/impact-flags?state=open" $null
    Log ("co 'Can xem lai' sau khi cap nhat: {0}" -f $flags.total)
}

Log "xong: $ServerUrl/$Org/$RepoName"
exit 0
