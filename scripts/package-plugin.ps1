# Đóng gói plugin cadgit thành `.bundle` để cài một lần (P5-06).
#
# Lấy DLL từ bản Release đã build, chép vào <gói>/Contents + PackageContents.xml
# ở gốc gói; kiểm tra KHÔNG có DLL của Autodesk trong gói. Không cần quyền quản trị
# khi chép gói vào %APPDATA%\Autodesk\ApplicationPlugins (xem docs/manual/cai-plugin.md).
param(
    [string]$OutDir = "dist",
    [switch]$Zip
)

$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
$BinDir = Join-Path $Root 'client\CadGit.AutoCAD\bin\Release\net48'
if (-not (Test-Path (Join-Path $BinDir 'CadGit.AutoCAD.dll'))) {
    throw "Chua build Release (chay: dotnet build client\CadGit.AutoCAD -c Release)."
}

$BundleDir = Join-Path $Root ($OutDir + '\cadgit.bundle')
$ContentsDir = Join-Path $BundleDir 'Contents'
New-Item -ItemType Directory -Force $ContentsDir | Out-Null
Copy-Item (Join-Path $BinDir 'CadGit.AutoCAD.dll') $ContentsDir -Force
Copy-Item (Join-Path $BinDir 'CadGit.Core.dll') $ContentsDir -Force
Copy-Item (Join-Path $BinDir 'Newtonsoft.Json.dll') $ContentsDir -Force
Copy-Item (Join-Path $Root 'client\CadGit.AutoCAD\PackageContents.xml') $BundleDir -Force

$forbidden = Get-ChildItem $BundleDir -Recurse -Filter '*.dll' | Where-Object {
    $_.Name -match '^(AcMgd|AcCoreMgd|AcDbMgd|AcWindowsMgd|AdUIMgd)'
}
if ($forbidden) {
    throw ("Goi lan DLL cua Autodesk: " + (($forbidden | ForEach-Object { $_.Name }) -join ', '))
}

$totalBytes = (Get-ChildItem $BundleDir -Recurse -File | Measure-Object -Property Length -Sum).Sum
$totalKb = [Math]::Round($totalBytes / 1KB)
Write-Output "Goi: $BundleDir"
Get-ChildItem $BundleDir -Recurse -File | ForEach-Object {
    Write-Output ("  " + $_.FullName.Substring($BundleDir.Length + 1) + " (" + $_.Length + " byte)")
}
Write-Output ("Tong: " + $totalKb + " KB, khong DLL Autodesk.")
Write-Output "Cai: chep thu muc cadgit.bundle vao %APPDATA%\Autodesk\ApplicationPlugins roi mo lai AutoCAD."
if ($Zip) {
    $zipPath = Join-Path $Root ($OutDir + '\cadgit-bundle.zip')
    if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
    Compress-Archive -Path $BundleDir -DestinationPath $zipPath
    Write-Output ("Zip: " + $zipPath)
}
