<#
.SYNOPSIS
    cadgit: chay CLI cadgit (khong can AutoCAD).

.DESCRIPTION
    Boc `dotnet run --project client/CadGit.Cli`. Moi tham so sau ten script
    duoc chuyen thang cho CLI. Xem `cadgit --help`.

    Chay tren Windows PowerShell 5.1.
#>
[CmdletBinding()]
param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$CliArgs
)

$scriptDir = $PSScriptRoot
if ([string]::IsNullOrEmpty($scriptDir)) {
    $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
}
$Root = Split-Path -Parent $scriptDir

# .NET SDK co the khong co trong PATH (worker cai vao %LocalAppData%).
$dotnetExe = 'dotnet'
$dotnetDir = Join-Path $env:LocalAppData 'Microsoft\dotnet'
if (Test-Path -LiteralPath (Join-Path $dotnetDir 'dotnet.exe')) {
    $dotnetExe = Join-Path $dotnetDir 'dotnet.exe'
    if ($env:PATH -notlike "*$dotnetDir*") { $env:PATH = "$dotnetDir;$env:PATH" }
    $env:DOTNET_ROOT = $dotnetDir
}

$ErrorActionPreference = 'Continue'
& $dotnetExe run --project (Join-Path $Root 'client\CadGit.Cli') -- @CliArgs 2>&1 | Out-Host
$code = 0
if ($null -ne $LASTEXITCODE) { $code = [int]$LASTEXITCODE }
exit $code
