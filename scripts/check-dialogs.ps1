<#
.SYNOPSIS
    check-dialogs: kiem tra bo cuc cac hop thoai WinForms cua plugin (P5-07).

.DESCRIPTION
    Tao tung hop thoai (khong can AutoCAD, khong goi API AutoCAD) bang cach nap
    `CadGit.AutoCAD.dll` da build Release, roi kiem:
      - moi control nam trong ClientSize cua cha no;
      - khong co hai control cung cha giao nhau.
    Bon hop thoai long trong lop lenh (BlameDialog, BranchDialog,
    CommitPickerDialog, BranchPickerDialog) la lop private, khong tao duoc tu
    ngoai; chung duoc ra soat bang mat va ghi trong bao cao P5-07.

    Chay tren Windows PowerShell 5.1 (can WinForms + .NET Framework 4.8).
    Duoc `check-all.ps1` goi sau khi build Release (can desktop; neu chay tren
    may khong co giao dien thi bo loi goi nay hoac them tham so tat).

.PARAMETER Root
    Thu muc goc repo. Mac dinh: thu muc cha cua file script nay.
#>
[CmdletBinding()]
param(
    [string]$Root
)

$scriptDir = $PSScriptRoot
if ([string]::IsNullOrEmpty($scriptDir)) {
    $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
}
if ([string]::IsNullOrEmpty($Root)) { $Root = Split-Path -Parent $scriptDir }

$ErrorActionPreference = 'Stop'
try {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
} catch {
}

$outDir = Join-Path $Root 'client\CadGit.AutoCAD\bin\Release\net48'
if (-not (Test-Path -LiteralPath (Join-Path $outDir 'CadGit.AutoCAD.dll'))) {
    Write-Host "FAIL: chua build Release. Chay: dotnet build client\CadGit.AutoCAD -c Release"
    exit 1
}

try {
    $coreAsm = [Reflection.Assembly]::LoadFrom((Join-Path $outDir 'CadGit.Core.dll'))
    $mappingAsm = [Reflection.Assembly]::LoadFrom((Join-Path $outDir 'CadGit.AutoCAD.Mapping.dll'))
    $asm = [Reflection.Assembly]::LoadFrom((Join-Path $outDir 'CadGit.AutoCAD.dll'))
} catch {
    # P5-08a: Smart App Control (D36) chặn DLL chưa ký theo đợt, HRESULT 0x800711C7.
    # Chỉ đúng lỗi đó mới SKIP; lỗi khác vẫn FAIL.
    $smartAppControl = $false
    $ex = $_.Exception
    while ($ex -ne $null) {
        if ((($ex.HResult -band 0xFFFFFFFF) -eq 0x800711C7) -or
            ([string]$ex.Message -like '*0x800711C7*') -or
            ([string]$ex.Message -like '*Application Control policy has blocked*')) {
            $smartAppControl = $true
        }
        $ex = $ex.InnerException
    }
    if ($smartAppControl) {
        Write-Host 'SKIP: check-dialogs bị Smart App Control chặn (D36), không phải lỗi code.'
        exit 0
    }
    Write-Host ('FAIL: nạp DLL plugin thất bại: ' + $_.Exception.Message)
    exit 1
}

$commitRowType = $mappingAsm.GetType('CadGit.AutoCAD.Mapping.Presentation.CommitRow', $true)
$commitRows = [Activator]::CreateInstance(
    [System.Collections.Generic.List``1].MakeGenericType($commitRowType))
$strings = New-Object 'System.Collections.Generic.List[string]'
$repoItemType = $coreAsm.GetType('CadGit.Core.Net.RepoListItem', $true)
$repoItems = [Activator]::CreateInstance(
    [System.Collections.Generic.List``1].MakeGenericType($repoItemType))
$layerItems = New-Object 'System.Collections.Generic.List[System.ValueTuple[string,string]]'

$cases = @(
    @{ Name = 'LoginDialog'; Args = @('http://127.0.0.1:3400') },
    @{ Name = 'ServerDialog'; Args = @('http://127.0.0.1:3400', $true) },
    @{ Name = 'ProgressWindow'; Args = @('cadgit - thu') },
    @{ Name = 'CommitDialog'; Args = @($commitRows, $strings) },
    @{ Name = 'LayerPickerDialog'; Args = @($layerItems, 'cadgit - layer') },
    @{ Name = 'MergeMessageDialog'; Args = @('gop nhanh', $strings) },
    @{ Name = 'RepoPickerDialog'; Args = @($repoItems, 'cadgit - repo') },
    @{ Name = 'SyncMismatchDialog'; Args = @() }
)

function Get-ControlProblems {
    param([System.Windows.Forms.Control]$Parent, [string]$Path)

    $problems = @()
    $children = @($Parent.Controls | Where-Object { $_.Visible })
    for ($i = 0; $i -lt $children.Count; $i++) {
        $control = $children[$i]
        $bounds = $control.Bounds
        if ($bounds.Left -lt 0 -or $bounds.Top -lt 0 -or
            $bounds.Right -gt $Parent.ClientSize.Width -or
            $bounds.Bottom -gt $Parent.ClientSize.Height) {
            $problems += ("{0}/{1} tran ClientSize ({2}) cua cha ({3})" -f $Path, $control.Name, $bounds, $Parent.ClientSize)
        }
        for ($j = $i + 1; $j -lt $children.Count; $j++) {
            $other = $children[$j]
            $intersect = [System.Drawing.Rectangle]::Intersect($bounds, $other.Bounds)
            if ($intersect.Width -gt 0 -and $intersect.Height -gt 0) {
                $problems += ("{0}: {1} de len {2} ({3} x {4})" -f $Path, $control.GetType().Name, $other.GetType().Name, $intersect.Width, $intersect.Height)
            }
        }
        $problems += Get-ControlProblems -Parent $control -Path ($Path + '/' + $control.GetType().Name)
    }
    return $problems
}

$failed = 0
foreach ($case in $cases) {
    $type = $asm.GetType('CadGit.AutoCAD.' + $case.Name, $false)
    if ($null -eq $type) {
        $type = $asm.GetType('CadGit.AutoCAD.Ui.' + $case.Name, $false)
    }
    if ($null -eq $type) {
        Write-Host ("  SKIP  {0}: khong tim thay lop" -f $case.Name)
        continue
    }
    $form = $null
    try {
        $ctor = @($type.GetConstructors())[0]
        $raw = @($case.Args)
        $invokeArgs = New-Object 'object[]' $raw.Count
        for ($k = 0; $k -lt $raw.Count; $k++) {
            $invokeArgs[$k] = $raw[$k].PSObject.BaseObject
        }
        $form = $ctor.Invoke($invokeArgs)
        $form.PerformLayout()
        $problems = @(Get-ControlProblems -Parent $form -Path $case.Name)
        if ($problems.Count -eq 0) {
            Write-Host ("  OK    {0} ({1} control)" -f $case.Name, $form.Controls.Count)
        } else {
            $failed++
            Write-Host ("  FAIL  {0}" -f $case.Name)
            foreach ($problem in $problems) { Write-Host ("        - {0}" -f $problem) }
        }
    } catch {
        $failed++
        Write-Host ("  FAIL  {0}: {1}" -f $case.Name, $_.Exception.InnerException.Message)
    } finally {
        if ($null -ne $form) { $form.Dispose() }
    }
}

Write-Host ''
Write-Host ("Bo qua 4 hop thoai long private (ra soat bang mat): BlameDialog, BranchDialog, CommitPickerDialog, BranchPickerDialog")
if ($failed -gt 0) {
    Write-Host ("FAIL: {0} hop thoai co loi bo cuc" -f $failed)
    exit 1
}
Write-Host 'PASS: bo cuc cac hop thoai cong khai khong de nhau, khong tran.'
exit 0
