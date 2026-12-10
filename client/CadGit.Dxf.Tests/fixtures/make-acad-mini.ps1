# Dung lai fixture `acad-mini.dxf` (P4-04a) tu ban ve trong hoan toan.
#
# Can AutoCAD 2024 (accoreconsole.exe) va .NET SDK 10. Ban ve trong do CLI
# cadgit tao (`init`), khong dung template mau cua Autodesk; `make-acad-mini.scr`
# ve 2 Line + 1 Circle + block POLYLINE + INSERT + 2 XRECORD roi DXFOUT.
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

$scriptDir = $PSScriptRoot
$Root = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $scriptDir))
$Scr = Join-Path $scriptDir 'make-acad-mini.scr'
$Out = Join-Path $scriptDir 'acad-mini.dxf'
$Accore = 'C:\Program Files\Autodesk\AutoCAD 2024\accoreconsole.exe'
$Temp = 'C:\cadgit-work\tmp\cadgit-acad-mini'

if (-not (Test-Path -LiteralPath $Accore)) { throw 'khong thay accoreconsole.exe (AutoCAD 2024)' }
if (-not (Test-Path -LiteralPath $Scr)) { throw "khong thay $Scr" }

$env:npm_config_cache = 'C:\cadgit-work\npm-cache'
$env:NUGET_PACKAGES = 'C:\cadgit-work\nuget-packages'
New-Item -ItemType Directory -Force C:\cadgit-work\tmp | Out-Null
$env:TEMP = 'C:\cadgit-work\tmp'
$env:TMP = 'C:\cadgit-work\tmp'

# May dev chi co SDK trong %LocalAppData%\Microsoft\dotnet (STATUS.md).
$dotnet = (Get-Command dotnet -ErrorAction SilentlyContinue | Select-Object -First 1).Source
$localDotnet = Join-Path $env:LOCALAPPDATA 'Microsoft\dotnet\dotnet.exe'
if (Test-Path -LiteralPath $localDotnet) { $dotnet = $localDotnet }
if ([string]::IsNullOrEmpty($dotnet)) { throw 'khong thay dotnet' }
$env:DOTNET_ROOT = Split-Path -Parent $dotnet
$env:PATH = $env:DOTNET_ROOT + ';' + $env:PATH

if (Test-Path -LiteralPath $Temp) { Remove-Item -LiteralPath $Temp -Recurse -Force }
New-Item -ItemType Directory -Force $Temp | Out-Null
$blank = Join-Path $Temp 'blank.dxf'
$blankRepo = Join-Path $Temp 'blank.cadgit'

Push-Location $Root
try {
    & $dotnet run --project (Join-Path $Root 'client\CadGit.Cli') -c Debug -- --wt ("dxf:" + $blank) --repo $blankRepo init --units in
    if ($LASTEXITCODE -ne 0) { throw "cadgit init exit $LASTEXITCODE" }
} finally { Pop-Location }
if (-not (Test-Path -LiteralPath $blank)) { throw 'cadgit init khong tao ra ban ve trong' }

if (Test-Path -LiteralPath $Out) { Remove-Item -LiteralPath $Out -Force }
Push-Location $scriptDir
try {
    $proc = Start-Process -FilePath $Accore -ArgumentList '/s', ('"' + $Scr + '"'), '/l', 'en-US', '/i', ('"' + $blank + '"') -NoNewWindow -PassThru -RedirectStandardOutput (Join-Path $Temp 'accore.log') -RedirectStandardError (Join-Path $Temp 'accore.err')
    $proc.WaitForExit(180000) | Out-Null
    if (-not $proc.HasExited) { $proc.Kill(); throw 'accoreconsole qua 180 giay' }
} finally { Pop-Location }

if (-not (Test-Path -LiteralPath $Out)) { throw 'accoreconsole khong tao ra acad-mini.dxf' }
$info = Get-Item -LiteralPath $Out
Write-Host ("da tao {0} ({1} byte)" -f $Out, $info.Length)
