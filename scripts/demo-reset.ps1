# Dua he thong ve trang thai dau kich ban demo (P8-01).
# Goi seed-demo -Reset, kiem tra server, in URL can dung.
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent (Split-Path -Parent $PSCommandPath)

Write-Output '== demo-reset: seed lai DB demo =='
& powershell -ExecutionPolicy Bypass -File (Join-Path $Root 'scripts\seed-demo.ps1') -Reset
$seedCode = $LASTEXITCODE
if ($seedCode -ne 0) { Write-Output 'FAIL: seed-demo'; exit 1 }
Start-Sleep -Seconds 5
try {
    $h = Invoke-RestMethod -Uri 'http://127.0.0.1:3400/api/v1/health' -TimeoutSec 10
    if ($h.status -ne 'ok') { throw 'health khong ok' }
} catch {
    Write-Output 'FAIL: server :3400 khong len sau seed'; exit 1
}

Write-Output ''
Write-Output '== demo san sang =='
Write-Output 'server : http://127.0.0.1:3400'
Write-Output 'web dev: http://localhost:5180 (cd web; npm run dev)'
Write-Output 'mailpit: http://127.0.0.1:8025 (docker compose up -d mailpit)'
Write-Output 'mat khau: .demo-credentials (khong commit)'
Write-Output 'kich ban: TESTING.md'
exit 0
