<#
.SYNOPSIS
    check-all: kiểm tra khung repo cadgit.

.DESCRIPTION
    Chạy trên Windows PowerShell 5.1 (không dùng &&, không dùng cú pháp PowerShell 7).
      - Kiểm tra các file bắt buộc của repo có tồn tại hay không.
      - Mỗi phần đã có thư mục: chạy lệnh kiểm tra của phần đó.
      - Mỗi phần chưa có thư mục: in "SKIP: chưa có <phần>".
    Exit 0 khi cấu trúc bắt buộc đủ và tất cả phần đã có đều pass.
    Exit 1 khi thiếu file bắt buộc, hoặc có phần chạy thất bại.

.PARAMETER Root
    Thư mục gốc của repo. Mặc định: thư mục cha của file script này.
#>
[CmdletBinding()]
param(
    [string]$Root
)

# $PSScriptRoot rong trong gia tri mac dinh cua param khi dung [CmdletBinding()] tren
# Windows PowerShell 5.1, nen phai tu tinh lai trong thanh script.
if ([string]::IsNullOrEmpty($Root)) {
    $scriptDir = $PSScriptRoot
    if ([string]::IsNullOrEmpty($scriptDir)) {
        $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
    }
    $Root = Split-Path -Parent $scriptDir
}

# .NET SDK co the khong co trong PATH cua phien hien tai (worker cai vao %LocalAppData%).
# Dung duong dan exe day du (khong dung ten tran) de tranh truong hop PATH
# co ban dotnet runtime-only (Program Files) dung truoc.
$dotnetDir = Join-Path $env:LocalAppData 'Microsoft\dotnet'
$dotnetExe = 'dotnet'
if (Test-Path -LiteralPath (Join-Path $dotnetDir 'dotnet.exe')) {
    $dotnetExe = Join-Path $dotnetDir 'dotnet.exe'
    if ($env:PATH -notlike "*$dotnetDir*") { $env:PATH = "$dotnetDir;$env:PATH" }
    $env:DOTNET_ROOT = $dotnetDir
}

$ErrorActionPreference = 'Stop'

# Windows PowerShell 5.1 mac dinh dung code page cua console (437/1252) nen tieng
# Viet co dau bi hien thi sai. Ep console dung UTF-8 truoc khi in.
try {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    $OutputEncoding = [System.Text.Encoding]::UTF8
} catch {
    # Console cua Windows Server/Core khong doi duoc: bo qua, van chay duoc.
}

function Invoke-PartCommand {
    param(
        [string]$Exe,
        [string[]]$Arguments,
        [string]$WorkDir
    )

    $code = 0
    $pushed = $false
    # Windows PowerShell 5.1: dong stderr cua lenh native thanh ErrorRecord; voi
    # ErrorActionPreference = 'Stop' dong do se lam abort script. Trong ham nay
    # chi dung exit code de ket luan, nen dat 'Continue' va giu nguyen stderr.
    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        if ($WorkDir) {
            Push-Location -LiteralPath $WorkDir
            $pushed = $true
        }
        # Out-Host giu nguyen stdout cua lenh native tren man hinh thay vi bi
        # gom vao gia tri tra ve; 2>&1 ghep stderr vao cung luong de khong bi
        # ErrorActionPreference lam treo.
        & $Exe @Arguments 2>&1 | Out-Host
        if ($null -ne $LASTEXITCODE) { $code = [int]$LASTEXITCODE }
    } catch {
        Write-Host ("    ERROR: {0} {1} -> {2}" -f $Exe, ($Arguments -join ' '), $_.Exception.Message)
        $code = 1
    } finally {
        if ($pushed) { Pop-Location }
        $ErrorActionPreference = $previousPreference
    }
    return $code
}

function Join-RepoPath {
    param([string]$RootPath, [string]$Relative)
    return (Join-Path $RootPath ($Relative -replace '/', [System.IO.Path]::DirectorySeparatorChar))
}

Write-Host "cadgit check-all"
Write-Host "root: $Root"
Write-Host ""

# ---------------------------------------------------------------- file bắt buộc
$requiredFiles = @(
    'spec/format.md',
    'spec/protocol.md',
    'spec/openapi.yaml',
    'README.md'
)

$missing = @()

Write-Host "== File bắt buộc =="
foreach ($rel in $requiredFiles) {
    $path = Join-RepoPath -RootPath $Root -Relative $rel
    if (Test-Path -LiteralPath $path -PathType Leaf) {
        Write-Host ("  OK      {0}" -f $rel)
    } else {
        Write-Host ("  MISSING {0}" -f $rel)
        $missing += $rel
    }
}
Write-Host ""

# ---------------------------------------------------------------- DB (phat hien truoc)
# Phan server can DB that; DB khong chay thi in SKIP chu khong bo qua im lang.
$dbPort = 5437
$envFile = Join-RepoPath -RootPath $Root -Relative '.env'
if (Test-Path -LiteralPath $envFile -PathType Leaf) {
    $portLine = Select-String -LiteralPath $envFile -Pattern '^\s*(POSTGRES_PORT|DB_PORT)\s*=\s*(\d+)\s*$' | Select-Object -First 1
    if ($portLine) { $dbPort = [int]$portLine.Matches[0].Groups[2].Value }
}

$dbUp = $false
try {
    $dbUp = Test-NetConnection -ComputerName '127.0.0.1' -Port $dbPort -InformationLevel Quiet -WarningAction SilentlyContinue
} catch {
    $dbUp = $false
}

# ---------------------------------------------------------------- các phần
# Dir: thư mục để kiểm tra có tồn tại hay không (quyết định SKIP).
# WorkDir: thư mục chạy lệnh (chuỗi rỗng = chạy tại Root).
$parts = @(
    @{ Name = 'core-ts'; Dir = 'core-ts'; WorkDir = 'core-ts'; Cmds = @(@('npm', 'test'), @('npm', 'run', 'typecheck')) },
    @{ Name = 'server'; Dir = 'server'; WorkDir = 'server'; Cmds = @(@('npm', 'test'), @('npm', 'run', 'typecheck'), @('npm', 'run', 'lint:api')) },
    @{ Name = 'client'; Dir = 'client/CadGit.Core.Tests'; WorkDir = ''; Cmds = @(@('powershell', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/test-csharp.ps1'), @('powershell', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/test-csharp.ps1', '-Project', 'client/CadGit.Dxf.Tests'), @('powershell', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/test-csharp.ps1', '-Project', 'client/CadGit.AutoCAD.Mapping.Tests'), @($dotnetExe, 'build', 'client/CadGit.Core.Tests', '-c', 'Debug'), @($dotnetExe, 'build', 'client/CadGit.AutoCAD', '-c', 'Release', '--nologo'), @('powershell', '-STA', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/check-dialogs.ps1')) },
    @{ Name = 'web'; Dir = 'web'; WorkDir = 'web'; Cmds = @(@('npm', 'run', 'typecheck'), @('npm', 'test'), @('npm', 'run', 'build')) },
    @{ Name = 'e2e'; Dir = 'client/CadGit.E2E'; WorkDir = ''; Cmds = @(, @('powershell', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/e2e.ps1')) }
)

$failedParts = @()

Write-Host "== Các phần =="
foreach ($part in $parts) {
    $dirPath = Join-RepoPath -RootPath $Root -Relative $part.Dir
    if (-not (Test-Path -LiteralPath $dirPath -PathType Container)) {
        Write-Host ("  SKIP: chưa có {0}" -f $part.Name)
        continue
    }

    if ($part.Name -eq 'server' -and -not $dbUp) {
        Write-Host ("  SKIP: DB chưa chạy (cổng {0}) - bỏ qua phần server" -f $dbPort)
        continue
    }

    if ($part.Name -eq 'e2e' -and -not $dbUp) {
        Write-Host ("  SKIP: DB chưa chạy (cổng {0}) - bỏ qua phần e2e" -f $dbPort)
        continue
    }

    Write-Host ("  RUN  {0}" -f $part.Name)
    $workDir = ''
    if ($part.WorkDir) { $workDir = Join-RepoPath -RootPath $Root -Relative $part.WorkDir }

    $partOk = $true
    foreach ($cmd in $part.Cmds) {
        Write-Host ("    > {0} {1}" -f $cmd[0], ($cmd[1..($cmd.Length - 1)] -join ' '))
        $code = Invoke-PartCommand -Exe $cmd[0] -Arguments $cmd[1..($cmd.Length - 1)] -WorkDir $workDir
        if ($code -ne 0) {
            Write-Host ("    FAIL {0} (exit {1})" -f $part.Name, $code)
            $partOk = $false
            break
        }
    }
    if ($partOk) { Write-Host ("    PASS {0}" -f $part.Name) } else { $failedParts += $part.Name }
}
Write-Host ""

# ---------------------------------------------------------------- DB (thông tin, không làm fail)
Write-Host "== Database =="
if ($dbUp) {
    Write-Host ("  INFO  cổng {0} đang mở (PostgreSQL/PostGIS)" -f $dbPort)
} else {
    Write-Host ("  INFO  cổng {0} chưa mở. Chạy: docker compose up -d --wait db" -f $dbPort)
}
Write-Host ""

# ---------------------------------------------------------------- kết quả
if ($missing.Count -gt 0) {
    Write-Host ("FAIL: thiếu {0} file bắt buộc: {1}" -f $missing.Count, ($missing -join ', '))
    exit 1
}
if ($failedParts.Count -gt 0) {
    Write-Host ("FAIL: {0} phần không pass: {1}" -f $failedParts.Count, ($failedParts -join ', '))
    exit 1
}

Write-Host "PASS: khung repo hợp lệ."
exit 0
