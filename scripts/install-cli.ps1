<#
.SYNOPSIS
    install-cli: cai cadgit.exe vao PATH nguoi dung (P5-07).

.DESCRIPTION
    Chep cadgit.exe vao %LOCALAPPDATA%\Programs\cadgit\ roi them thu muc do
    vao PATH CUA NGUOI DUNG (HKCU, khong can quyen admin, khong dung PATH he
    thong). Chay lai nhieu lan khong them PATH trung.

    Dung -Uninstall de go: xoa thu muc va bo thu muc khoi PATH nguoi dung.
    Chay tren Windows PowerShell 5.1.

.PARAMETER Source
    Duong dan cadgit.exe can cai. Mac dinh: cadgit.exe canh script (trong zip
    phat hanh la install.ps1 + cadgit.exe), hoac artifacts\win-x64\cadgit.exe
    khi chay tu repo.

.PARAMETER Uninstall
    Go cadgit khoi may (khong dung PATH he thong).
#>
[CmdletBinding()]
param(
    [string]$Source = '',
    [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
try {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
} catch {
}

$installDir = Join-Path $env:LOCALAPPDATA 'Programs\cadgit'

function Get-UserPathEntries {
    $path = [Environment]::GetEnvironmentVariable('Path', 'User')
    if ([string]::IsNullOrEmpty($path)) { return @() }
    return @($path -split ';' | ForEach-Object { $_.Trim() } | Where-Object { $_.Length -gt 0 })
}

function Test-SamePath {
    param([string]$Left, [string]$Right)
    $a = [Environment]::ExpandEnvironmentVariables($Left).TrimEnd('\')
    $b = [Environment]::ExpandEnvironmentVariables($Right).TrimEnd('\')
    return [string]::Equals($a, $b, [StringComparison]::OrdinalIgnoreCase)
}

function Set-UserPathEntries {
    param([string[]]$Entries)
    $joined = @($Entries) -join ';'
    if ($joined.Length -eq 0) { $joined = $null }
    [Environment]::SetEnvironmentVariable('Path', $joined, 'User')
}

if ($Uninstall) {
    $remaining = @(Get-UserPathEntries | Where-Object { -not (Test-SamePath -Left $_ -Right $installDir) })
    Set-UserPathEntries -Entries $remaining
    if (Test-Path -LiteralPath $installDir) {
        Remove-Item -LiteralPath $installDir -Recurse -Force
        Write-Host "Da go: xoa $installDir"
    } else {
        Write-Host "Khong thay thu muc cai: $installDir"
    }
    Write-Host 'Da bo thu muc khoi PATH nguoi dung. Mo cua so PowerShell moi de ap dung.'
    exit 0
}

if ([string]::IsNullOrEmpty($Source)) {
    $scriptDir = $PSScriptRoot
    if ([string]::IsNullOrEmpty($scriptDir)) {
        $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
    }
    $beside = Join-Path $scriptDir 'cadgit.exe'
    if (Test-Path -LiteralPath $beside) {
        $Source = $beside
    } else {
        $repoRoot = Split-Path -Parent $scriptDir
        $artifact = Join-Path $repoRoot 'artifacts\win-x64\cadgit.exe'
        if (Test-Path -LiteralPath $artifact) {
            $Source = $artifact
        }
    }
}

if ([string]::IsNullOrEmpty($Source) -or -not (Test-Path -LiteralPath $Source -PathType Leaf)) {
    Write-Host 'Khong thay cadgit.exe. Chay truoc: powershell -ExecutionPolicy Bypass -File scripts/publish-cli.ps1'
    Write-Host 'hoac: install.ps1 -Source <duong-dan-cadgit.exe>'
    exit 1
}

New-Item -ItemType Directory -Force -Path $installDir | Out-Null
Copy-Item -LiteralPath $Source -Destination (Join-Path $installDir 'cadgit.exe') -Force

$entries = @(Get-UserPathEntries)
$already = $false
foreach ($entry in $entries) {
    if (Test-SamePath -Left $entry -Right $installDir) { $already = $true; break }
}
if (-not $already) {
    $entries += $installDir
    Set-UserPathEntries -Entries $entries
    Write-Host "Da them vao PATH nguoi dung: $installDir"
} else {
    Write-Host "PATH nguoi dung da co san: $installDir (khong them trung)"
}

# Dung duoc ngay trong cua so hien tai; cua so moi tu doc PATH da luu.
if ($env:PATH -notlike "*$installDir*") { $env:PATH = "$installDir;$env:PATH" }

Write-Host ("Da cai: {0}" -f (Join-Path $installDir 'cadgit.exe'))
Write-Host 'Mo mot cua so PowerShell MOI roi go: cadgit --version'
Write-Host ('Go bo: powershell -ExecutionPolicy Bypass -File "{0}" -Uninstall' -f $MyInvocation.MyCommand.Path)
exit 0
