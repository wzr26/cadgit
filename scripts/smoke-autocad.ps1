<#
.SYNOPSIS
    smoke-autocad: bài thử tự động trong AutoCAD 2024 CÓ GIAO DIỆN (P5-08).

.DESCRIPTION
    Mở acad.exe /nologo /b smoke.scr, nạp plugin từ thư mục tin cậy, chạy
    CG_SELFTEST (config → login → clone → status → dời 1 object → commit →
    push → fetch → pull), rồi đóng AutoCAD và in PASS/FAIL kèm lý do.

    Chạy trên Windows PowerShell 5.1. Script KHÔNG sửa SECURELOAD hay
    TRUSTEDPATHS: thư mục $TrustedDir phải do chủ dự án thêm tay trong
    AutoCAD (Options → Files → Trusted Locations).

    Exit 0 = PASS, 1 = FAIL, 2 = thiếu điều kiện (không chạy bài thử).

.PARAMETER TrustedDir
    Thư mục tin cậy của AutoCAD chứa bản build plugin. Mặc định
    C:\cadgit-work\cadgit-smoke\plugin.

.PARAMETER ServerUrl
    Server demo. Mặc định http://127.0.0.1:3400.

.PARAMETER AcadExe
    Đường dẫn acad.exe. Mặc định AutoCAD 2024.

.PARAMETER TimeoutSeconds
    Chờ selftest-result.json tối đa bao nhiêu giây. Mặc định 600.
#>
[CmdletBinding()]
param(
    [string]$TrustedDir = 'C:\cadgit-work\cadgit-smoke\plugin',
    [string]$ServerUrl = 'http://127.0.0.1:3400',
    [string]$AcadExe = 'C:\Program Files\Autodesk\AutoCAD 2024\acad.exe',
    [int]$TimeoutSeconds = 600,
    [string]$CredentialsFile
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
$OutputEncoding = [System.Text.Encoding]::UTF8

$scriptDir = $PSScriptRoot
if ([string]::IsNullOrEmpty($scriptDir)) {
    $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
}
$Root = Split-Path -Parent $scriptDir
if ([string]::IsNullOrEmpty($CredentialsFile)) {
    $CredentialsFile = Join-Path $Root '.demo-credentials'
}

$env:npm_config_cache = 'C:\cadgit-work\npm-cache'
$env:NUGET_PACKAGES = 'C:\cadgit-work\nuget-packages'
$env:PIP_CACHE_DIR = 'C:\cadgit-work\pip-cache'
New-Item -ItemType Directory -Force C:\cadgit-work\tmp | Out-Null
$env:TEMP = 'C:\cadgit-work\tmp'
$env:TMP = 'C:\cadgit-work\tmp'

$Owner = 'mo-than-a'
$RepoName = 'hien-trang'
$SmokeRoot = 'C:\cadgit-work\cadgit-smoke'

function Stop-Condition([string]$message) {
    Write-Host ('KHONG CHAY: ' + $message)
    exit 2
}

function Fail([string]$message) {
    Write-Host ('FAIL: ' + $message)
    exit 1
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

function Read-NewLog([string]$path, [long]$offset) {
    if (-not (Test-Path -LiteralPath $path)) { return '' }
    $stream = $null
    $reader = $null
    try {
        $stream = [System.IO.File]::Open($path, [System.IO.FileMode]::Open,
            [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
        if ($offset -gt $stream.Length) { $offset = 0 }
        $stream.Seek($offset, [System.IO.SeekOrigin]::Begin) | Out-Null
        $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8)
        return $reader.ReadToEnd()
    } finally {
        if ($reader -ne $null) { $reader.Dispose() }
        elseif ($stream -ne $null) { $stream.Dispose() }
    }
}

# Chỉ ĐỌC registry (P5-08a): TRUSTEDPATHS của profile hiện hành. Không ghi.
function Get-AcadTrustedPaths {
    $base = 'HKCU:\Software\Autodesk\AutoCAD\R24.3'
    $curVer = (Get-ItemProperty -LiteralPath $base -Name CurVer -ErrorAction Stop).CurVer
    $profilesKey = $base + '\' + $curVer + '\Profiles'
    $profileName = (Get-ItemProperty -LiteralPath $profilesKey -ErrorAction Stop).'(default)'
    $varsKey = $profilesKey + '\' + $profileName + '\Variables'
    return [string]((Get-ItemProperty -LiteralPath $varsKey -Name TRUSTEDPATHS -ErrorAction Stop).TRUSTEDPATHS)
}

function Close-AutoCAD([System.Diagnostics.Process]$process, [int[]]$beforeIds) {
    try {
        $app = [System.Runtime.InteropServices.Marshal]::GetActiveObject('AutoCAD.Application')
        try { $app.Quit() } catch { }
    } catch { }
    if ($process -ne $null -and -not $process.HasExited) {
        $process.WaitForExit(30000) | Out-Null
    }
    if ($process -ne $null -and -not $process.HasExited) {
        Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
    }
    # Chỉ dừng tiến trình acad không có trước khi chạy (không đụng AutoCAD
    # người dùng mở trong lúc bài thử đang chạy).
    foreach ($p in @(Get-Process acad -ErrorAction SilentlyContinue)) {
        if ($beforeIds -notcontains $p.Id) {
            Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
        }
    }
}

# ---------------------------------------------------------------- 1. điều kiện
Write-Host '== smoke-autocad P5-08 =='
if (-not (Test-Path -LiteralPath $AcadExe)) {
    Stop-Condition ('không thấy AutoCAD 2024: ' + $AcadExe)
}
$acadBefore = @(Get-Process acad -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
if ($acadBefore.Count -gt 0) {
    Stop-Condition ('AutoCAD đang mở (pid ' + ($acadBefore -join ', ') + '). Hãy đóng hẳn rồi chạy lại.')
}
if (-not (Test-Path -LiteralPath $TrustedDir -PathType Container)) {
    Stop-Condition ('thiếu thư mục tin cậy ' + $TrustedDir + '. Thêm bằng tay: AutoCAD → Options → Files → Trusted Locations.')
}
$templateDwt = Join-Path $env:LOCALAPPDATA 'Autodesk\AutoCAD 2024\R24.3\enu\Template\acadiso.dwt'
if (-not (Test-Path -LiteralPath $templateDwt -PathType Leaf)) {
    Stop-Condition ('thiếu template mét ' + $templateDwt)
}
try {
    $trustedText = Get-AcadTrustedPaths
} catch {
    Stop-Condition ('không đọc được TRUSTEDPATHS trong registry của AutoCAD: ' + $_.Exception.Message)
}
$trustedList = @($trustedText -split ';' | ForEach-Object { $_.Trim().TrimEnd('\') } | Where-Object { $_ -ne '' })
if (-not ($trustedList -contains $TrustedDir.TrimEnd('\'))) {
    Stop-Condition ('TRUSTEDPATHS của AutoCAD không có ' + $TrustedDir + ' (giá trị hiện tại: "' + $trustedText + '"). Thêm bằng tay: AutoCAD → Options → Files → Trusted Locations, rồi đóng AutoCAD bình thường.')
}
if (-not (Test-Path -LiteralPath $CredentialsFile -PathType Leaf)) {
    Stop-Condition ('thiếu ' + $CredentialsFile + ' (chạy scripts\seed-demo.ps1 trước).')
}
try {
    $health = Invoke-RestMethod -Uri ($ServerUrl.TrimEnd('/') + '/api/v1/health') -TimeoutSec 5
    if ($health.status -ne 'ok') {
        Stop-Condition ('server demo trả health không ok: ' + ($health | ConvertTo-Json -Compress))
    }
} catch {
    Stop-Condition ('server demo không trả lời ' + $ServerUrl + ': ' + $_.Exception.Message)
}

$dotnet = Find-Dotnet

# ---------------------------------------------------------------- 2. build + chép DLL
Write-Host '-- build Release --'
& $dotnet build (Join-Path $Root 'client\CadGit.AutoCAD') -c Release --nologo
if ($LASTEXITCODE -ne 0) { Fail 'build Release thất bại' }

$outDir = Join-Path $Root 'client\CadGit.AutoCAD\bin\Release\net48'
$pluginDll = Join-Path $outDir 'CadGit.AutoCAD.dll'
if (-not (Test-Path -LiteralPath $pluginDll)) { Fail ('thiếu ' + $pluginDll) }
New-Item -ItemType Directory -Force $TrustedDir | Out-Null
Get-ChildItem -LiteralPath $outDir -Filter *.dll | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $TrustedDir $_.Name) -Force
}
$trustedDll = Join-Path $TrustedDir 'CadGit.AutoCAD.dll'

# ---------------------------------------------------------------- 3. token + tham số
$creds = @{}
Get-Content -LiteralPath $CredentialsFile | ForEach-Object {
    if ($_ -match '^\s*([^#:]+):(.+)$') { $creds[$matches[1].Trim()] = $matches[2].Trim() }
}
if (-not $creds.ContainsKey('tham-do')) {
    Stop-Condition ('không thấy tài khoản tham-do trong ' + $CredentialsFile)
}

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$runDir = Join-Path $SmokeRoot ('run-' + $stamp)
New-Item -ItemType Directory -Force $runDir | Out-Null
$resultPath = Join-Path $runDir 'selftest-result.json'
$paramsPath = Join-Path $runDir 'selftest-params.json'
$dwgPath = Join-Path $runDir 'selftest.dwg'
$scrPath = Join-Path $runDir 'smoke.scr'
# P5-08a: không SAVEAS. Bản vẽ mét tạo sẵn từ template (DWT là định dạng DWG);
# AutoCAD mở đúng file này, CG_SELFTEST kiểm doc.Name.
Copy-Item -LiteralPath $templateDwt -Destination $dwgPath -Force

$session = $null
$tokenInfo = $null
$token = $null
try {
    $loginBody = @{ username = 'tham-do'; password = $creds['tham-do'] } | ConvertTo-Json -Compress
    Invoke-RestMethod -Uri ($ServerUrl.TrimEnd('/') + '/api/v1/auth/login') -Method Post `
        -Body $loginBody -ContentType 'application/json' -SessionVariable session | Out-Null
    $tokenInfo = Invoke-RestMethod -Uri ($ServerUrl.TrimEnd('/') + '/api/v1/me/tokens') -Method Post `
        -Body (@{ name = ('smoke-autocad-' + $stamp) } | ConvertTo-Json -Compress) `
        -ContentType 'application/json' -WebSession $session
    $token = $tokenInfo.token
    if ([string]::IsNullOrEmpty($token)) { Fail 'server không trả token' }

    $paramsJson = (@{
        serverUrl = $ServerUrl
        token = $token
        owner = $Owner
        repo = $RepoName
        workDir = $runDir
        dwgPath = $dwgPath
        resultPath = $resultPath
        stepTimeoutSeconds = 120
    } | ConvertTo-Json)
    [System.IO.File]::WriteAllText($paramsPath, $paramsJson,
        (New-Object System.Text.UTF8Encoding($false)))

    $scr = @(
        'FILEDIA',
        '0',
        'NETLOAD',
        $trustedDll,
        'CG_SELFTEST'
    ) -join "`r`n"
    [System.IO.File]::WriteAllText($scrPath, $scr + "`r`n",
        (New-Object System.Text.UTF8Encoding($false)))

    # ------------------------------------------------------------ 4. chạy AutoCAD
    $logDir = Join-Path $env:LOCALAPPDATA 'cadgit\logs'
    $logPath = Join-Path $logDir ('cadgit-' + (Get-Date -Format 'yyyyMMdd') + '.log')
    $logOffset = 0
    if (Test-Path -LiteralPath $logPath) { $logOffset = (Get-Item -LiteralPath $logPath).Length }

    $env:CADGIT_SELFTEST = $paramsPath
    Write-Host ('-- mở AutoCAD, thư mục chạy ' + $runDir + ' --')
    $started = Get-Date
    $proc = Start-Process -FilePath $AcadExe `
        -ArgumentList ('"' + $dwgPath + '" /nologo /b "' + $scrPath + '"') -PassThru

    $deadline = $started.AddSeconds($TimeoutSeconds)
    $exited = $false
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Seconds 2
        if (Test-Path -LiteralPath $resultPath) { break }
        if ($proc.HasExited) { $exited = $true; break }
        if (((Get-Date) - $started).TotalSeconds -ge 120) {
            $early = Read-NewLog $logPath $logOffset
            if ($early -notmatch 'UiThread: initialized') {
                Write-Host ('FAIL: 120 giây mà plugin chưa nạp (không thấy "UiThread: initialized" trong log).')
                Write-Host ('Gợi ý: plugin chưa nạp: kiểm TRUSTEDPATHS trong AutoCAD (Options → Files → Trusted Locations) có ' + $TrustedDir + '.')
                Close-AutoCAD $proc $acadBefore
                exit 1
            }
        }
    }

    if (-not (Test-Path -LiteralPath $resultPath)) {
        if ($exited) { Fail ('AutoCAD thoát giữa chừng (exit ' + $proc.ExitCode + ') trước khi có kết quả') }
        Fail ('quá ' + $TimeoutSeconds + ' giây không có ' + $resultPath)
    }

    # Đợi thêm 15 giây để bắt lỗi trễ (Idle/ngoại lệ sau khi ghi kết quả).
    Start-Sleep -Seconds 15
    $result = Get-Content -LiteralPath $resultPath -Raw -Encoding UTF8 | ConvertFrom-Json

    $logPathNow = Join-Path $logDir ('cadgit-' + (Get-Date -Format 'yyyyMMdd') + '.log')
    $newLog = Read-NewLog $logPathNow $logOffset
    if ($logPathNow -ne $logPath) {
        $newLog = (Read-NewLog $logPath $logOffset) + $newLog
    }

    Close-AutoCAD $proc $acadBefore

    # ------------------------------------------------------------ 5. kết luận
    Write-Host ''
    Write-Host '== Các bước =='
    $stepOk = $true
    foreach ($step in @($result.steps)) {
        $ms = ''
        if ($step.ms -ne $null) { $ms = (' ({0} ms)' -f $step.ms) }
        $err = ''
        if ($step.error -ne $null -and "$($step.error)".Length -gt 0) { $err = ' — ' + $step.error }
        Write-Host ('  {0,-16} {1}{2}{3}' -f $step.name, ($(if ($step.ok) { 'PASS' } else { 'FAIL' })), $ms, $err)
        if (-not $step.ok) { $stepOk = $false }
    }
    if (-not $result.ok) { $stepOk = $false }

    $logBad = ($newLog -match 'wrong thread' -or $newLog -match 'unhandled:')
    if ($logBad) {
        Write-Host 'FAIL: log có dòng "wrong thread" hoặc "unhandled:".'
    }
    if (-not $stepOk) {
        Write-Host 'FAIL: có bước không đạt hoặc kết quả tổng thể ok=false.'
    }

    Write-Host ''
    Write-Host '== 20 dòng log cuối của lần chạy =='
    $lines = @($newLog -split "`r?`n" | Where-Object { $_.Trim().Length -gt 0 })
    $tail = @($lines | Select-Object -Last 20)
    foreach ($line in $tail) { Write-Host ('  ' + $line) }
    if ($tail.Count -eq 0) { Write-Host '  (không có dòng log mới)' }

    if ($logBad -or -not $stepOk) { exit 1 }
    Write-Host ''
    Write-Host ('PASS: smoke AutoCAD (' + $runDir + ')')
    exit 0
} finally {
    if ($tokenInfo -ne $null -and $session -ne $null) {
        try {
            Invoke-RestMethod -Uri ($ServerUrl.TrimEnd('/') + '/api/v1/me/tokens/' + $tokenInfo.id) `
                -Method Delete -WebSession $session | Out-Null
        } catch { }
    }
    if (Test-Path -LiteralPath $paramsPath) {
        Remove-Item -LiteralPath $paramsPath -Force -ErrorAction SilentlyContinue
    }
    Remove-Item Env:\CADGIT_SELFTEST -ErrorAction SilentlyContinue
}
