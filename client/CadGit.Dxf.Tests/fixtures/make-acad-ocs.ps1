# Dung lai fixture `acad-ocs.dxf` (P8-05, B5) tu ban ve trong hoan toan.
#
# Can AutoCAD 2024 (accoreconsole.exe) va .NET SDK 10. Ban ve trong do CLI
# cadgit tao (`init`), khong dung template mau cua Autodesk; `make-acad-ocs.scr`
# ve 2 Circle + 2 Arc co phap tuyen (0,0,-1) va (0.6,0,0.8) roi DXFOUT.
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

$scriptDir = $PSScriptRoot
$Root = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $scriptDir))
$Scr = Join-Path $scriptDir 'make-acad-ocs.scr'
$Out = Join-Path $scriptDir 'acad-ocs.dxf'
$Accore = 'C:\Program Files\Autodesk\AutoCAD 2024\accoreconsole.exe'
$Temp = 'C:\cadgit-work\tmp\cadgit-acad-ocs'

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

# Smart App Control (D36/D44) co the chan nap CadGit.Dxf.dll tren host
# (0x800711C7). Thu CLI bang dotnet truoc; bi chan thi tao ban ve trong trong
# container Linux (cung cach scripts/test-csharp.ps1; can Docker Desktop).
Push-Location $Root
try {
    $cliProject = Join-Path $Root 'client\CadGit.Cli'
    & $dotnet build $cliProject -c Debug --nologo -v q
    if ($LASTEXITCODE -ne 0) { throw "dotnet build CadGit.Cli exit $LASTEXITCODE" }
    $cliDll = Join-Path $cliProject 'bin\Debug\net10.0\cadgit.dll'
    if (-not (Test-Path -LiteralPath $cliDll)) { throw "khong thay $cliDll" }
    & $dotnet $cliDll --wt ("dxf:" + $blank) --repo $blankRepo init --units in
    $hostOk = ($LASTEXITCODE -eq 0 -and (Test-Path -LiteralPath $blank))
    if (-not $hostOk) {
        Write-Host 'host CLI bi Smart App Control chan; tao ban ve trong trong container...'
        if (Test-Path -LiteralPath $blank) { Remove-Item -LiteralPath $blank -Force }
        if (Test-Path -LiteralPath $blankRepo) { Remove-Item -LiteralPath $blankRepo -Recurse -Force }
        $inner = 'mkdir -p /work && cd /src && tar cf - --exclude=bin --exclude=obj client spec | tar xf - -C /work && cd /work && dotnet build client/CadGit.Cli -c Debug --nologo -v q && dotnet client/CadGit.Cli/bin/Debug/net10.0/cadgit.dll --wt dxf:/out/blank.dxf --repo /out/blank.cadgit init --units in'
        & docker run --rm -v "${Root}:/src:ro" -v cadgit-nuget:/root/.nuget/packages -v "${Temp}:/out" mcr.microsoft.com/dotnet/sdk:10.0 sh -c $inner
        if ($LASTEXITCODE -ne 0) { throw "cadgit init trong container exit $LASTEXITCODE" }
    }
} finally { Pop-Location }
if (-not (Test-Path -LiteralPath $blank)) { throw 'cadgit init khong tao ra ban ve trong' }

if (Test-Path -LiteralPath $Out) { Remove-Item -LiteralPath $Out -Force }
Push-Location $scriptDir
try {
    $proc = Start-Process -FilePath $Accore -ArgumentList '/s', ('"' + $Scr + '"'), '/l', 'en-US', '/i', ('"' + $blank + '"') -NoNewWindow -PassThru -RedirectStandardOutput (Join-Path $Temp 'accore.log') -RedirectStandardError (Join-Path $Temp 'accore.err')
    $proc.WaitForExit(180000) | Out-Null
    if (-not $proc.HasExited) { $proc.Kill(); throw 'accoreconsole qua 180 giay' }
} finally { Pop-Location }

if (-not (Test-Path -LiteralPath $Out)) { throw 'accoreconsole khong tao ra acad-ocs.dxf' }
$info = Get-Item -LiteralPath $Out
Write-Host ("da tao {0} ({1} byte)" -f $Out, $info.Length)
