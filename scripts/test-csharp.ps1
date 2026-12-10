<#
.SYNOPSIS
    test-csharp: chay test C# trong container Linux.

.DESCRIPTION
    Smart App Control tren may dev chan nap DLL C# chua ky theo dot
    (FileLoadException 0x800711C7; D36), nen test cua CadGit.Core chay trong
    container Linux (anh mcr.microsoft.com/dotnet/sdk:10.0) thi khong bi chan.
    Nguon duoc mount CHI DOC roi copy vao container (bo bin/, obj/), nen
    bin/, obj/ tren Windows khong bi dung. Volume cadgit-nuget giu goi NuGet
    giua cac lan chay.

    Chay tren Windows PowerShell 5.1. Thoat ma khac 0 khi test fail hoac
    Docker khong chay.

.PARAMETER Project
    Du an test (dang client/<Ten>.Tests). Mac dinh: client/CadGit.Core.Tests.
.PARAMETER Filter
    Loc test cua `dotnet test --filter` (vi du "Category=Integration"). Rong la chay het.
#>
[CmdletBinding()]
param(
    [string]$Project = 'client/CadGit.Core.Tests',
    [string]$Filter = '',
    [string]$ExtraArgs = ''
)

$scriptDir = $PSScriptRoot
if ([string]::IsNullOrEmpty($scriptDir)) {
    $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
}
$Root = Split-Path -Parent $scriptDir

# Duong dan trong container luon dung gach cheo.
$containerProject = $Project -replace '\\', '/'

Write-Host 'chay test C# trong container Linux (Smart App Control khong anh huong)...'
Write-Host ("  project: {0}" -f $containerProject)
if ($Filter) { Write-Host ("  filter: {0}" -f $Filter) }

$inner = "mkdir -p /work && cd /src && tar cf - --exclude=bin --exclude=obj client spec | tar xf - -C /work && cd /work && dotnet test " + $containerProject + " -c Debug"
if ($Filter) { $inner += ' --filter "' + $Filter + '"' }
if ($ExtraArgs) { $inner += ' ' + $ExtraArgs }

$dockerEnv = @()
foreach ($name in @('CADGIT_TEST_SERVER', 'CADGIT_TEST_TOKEN', 'CADGIT_E2E_SERVER', 'CADGIT_E2E_ADMIN', 'CADGIT_E2E_ADMIN_PASSWORD')) {
    $value = [System.Environment]::GetEnvironmentVariable($name)
    if (![string]::IsNullOrEmpty($value)) { $dockerEnv += @('-e', ("{0}={1}" -f $name, $value)) }
}

$ErrorActionPreference = 'Continue'
& docker run --rm -v "${Root}:/src:ro" -v cadgit-nuget:/root/.nuget/packages @dockerEnv mcr.microsoft.com/dotnet/sdk:10.0 sh -c "$inner" 2>&1 | Out-Host
$code = 0
if ($null -ne $LASTEXITCODE) { $code = [int]$LASTEXITCODE }
if ($code -ne 0) {
    Write-Host ("FAIL: test C# trong container (exit {0})" -f $code)
    exit $code
}
Write-Host 'PASS: test C# trong container.'
exit 0
