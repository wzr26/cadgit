<#
.SYNOPSIS
    publish-cli: dong goi CLI cadgit (P9-04).
.DESCRIPTION
    `dotnet publish client/CadGit.Cli` self-contained + single file cho
    win-x64 (zip) va linux-x64 (tar.gz), kem SHA256SUMS, ra thu muc artifacts/
    (da co trong .gitignore). Khong trim (Newtonsoft.Json dung reflection).
    Chay tren Windows PowerShell 5.1.
#>
[CmdletBinding()]
param(
    [string]$Version = ''
)

$scriptDir = $PSScriptRoot
if ([string]::IsNullOrEmpty($scriptDir)) {
    $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
}
$Root = Split-Path -Parent $scriptDir
$OutDir = Join-Path $Root 'artifacts'

$ErrorActionPreference = 'Stop'
$env:DOTNET_ROOT = "$env:LOCALAPPDATA\Microsoft\dotnet"
$env:PATH = "$env:DOTNET_ROOT;$env:PATH"
$env:NUGET_PACKAGES = 'C:\cadgit-work\nuget-packages'

if ($Version -eq '') {
    $props = [xml](Get-Content (Join-Path $Root 'client\Directory.Build.props'))
    $Version = $props.Project.PropertyGroup.Version
    if ([string]::IsNullOrEmpty($Version)) { throw 'khong doc duoc Version tu client/Directory.Build.props' }
}
$commit = (& git -C $Root rev-parse --short HEAD 2>$null)
if ([string]::IsNullOrEmpty($commit)) { $commit = 'dev' }
Write-Host "publish cadgit $Version+$commit..."

New-Item -ItemType Directory -Force $OutDir | Out-Null
Remove-Item (Join-Path $OutDir 'cadgit-*-win-x64.zip'), (Join-Path $OutDir 'cadgit-*-linux-x64.tar.gz'), (Join-Path $OutDir 'SHA256SUMS') -ErrorAction SilentlyContinue

& dotnet publish (Join-Path $Root 'client\CadGit.Cli\CadGit.Cli.csproj') -c Release -r win-x64 --self-contained -p:PublishSingleFile=true -p:SourceRevisionId=$commit -o (Join-Path $OutDir 'win-x64')
if ($LASTEXITCODE -ne 0) { throw "publish win-x64 that bai (exit $LASTEXITCODE)" }
& dotnet publish (Join-Path $Root 'client\CadGit.Cli\CadGit.Cli.csproj') -c Release -r linux-x64 --self-contained -p:PublishSingleFile=true -p:SourceRevisionId=$commit -o (Join-Path $OutDir 'linux-x64')
if ($LASTEXITCODE -ne 0) { throw "publish linux-x64 that bai (exit $LASTEXITCODE)" }

$winZip = Join-Path $OutDir ("cadgit-{0}-win-x64.zip" -f $Version)
$linTar = Join-Path $OutDir ("cadgit-{0}-linux-x64.tar.gz" -f $Version)
# Kem install.ps1 vao goi Windows: nguoi dung chay mot lan de them vao PATH.
Copy-Item -LiteralPath (Join-Path $Root 'scripts\install-cli.ps1') -Destination (Join-Path $OutDir 'win-x64\install.ps1') -Force
Compress-Archive -Path (Join-Path $OutDir 'win-x64\cadgit.exe'), (Join-Path $OutDir 'win-x64\install.ps1') -DestinationPath $winZip -Force
& tar -czf $linTar -C (Join-Path $OutDir 'linux-x64') cadgit
if ($LASTEXITCODE -ne 0) { throw "nen tar.gz that bai (exit $LASTEXITCODE)" }

$lines = @()
foreach ($f in @($winZip, $linTar)) {
    $h = (Get-FileHash -Path $f -Algorithm SHA256).Hash.ToLowerInvariant()
    $lines += ("{0}  {1}" -f $h, (Split-Path -Leaf $f))
}
[System.IO.File]::WriteAllLines((Join-Path $OutDir 'SHA256SUMS'), $lines, (New-Object System.Text.UTF8Encoding($false)))
Get-Content (Join-Path $OutDir 'SHA256SUMS')
Write-Host 'publish xong.'
