@echo off
setlocal
chcp 65001 >nul
title EXOR

set "ROOT=%~dp0"
set "DB=%ROOT%dist\exor-data-254.db"
set "RUST=%ROOT%rust-engine\start-server.ps1"
set "PROXY=%ROOT%start-proxy.ps1"

if not exist "%DB%" goto ERROR
if not exist "%RUST%" goto ERROR
if not exist "%PROXY%" goto ERROR

echo [1/3] Rust API başlatılıyor...
start "EXOR Rust API" powershell.exe -NoProfile -ExecutionPolicy Bypass -NoExit -Command "Set-Location -LiteralPath '%ROOT%'; & '%RUST%' -DatabasePath '%DB%'"

echo [2/3] Proxy başlatılıyor...
start "EXOR Web Proxy" powershell.exe -NoProfile -ExecutionPolicy Bypass -NoExit -Command "Set-Location -LiteralPath '%ROOT%'; & '%PROXY%'"

echo [3/3] Sunucuların hazır olması bekleniyor...
powershell.exe -NoProfile -Command "$deadline=(Get-Date).AddSeconds(90); do { $rust=$false; $web=$false; try {$rust=(Invoke-WebRequest 'http://127.0.0.1:8001/health' -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200} catch {}; try {$web=(Invoke-WebRequest 'http://127.0.0.1:8000/oran.html' -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200} catch {}; if ($rust -and $web) {exit 0}; Start-Sleep -Seconds 2 } while ((Get-Date) -lt $deadline); exit 1"

if errorlevel 1 (
    echo HATA: Rust veya Web sunucusu hazır olmadı.
    pause
    exit /b 1
)

echo EXOR hazır.
start "" "http://127.0.0.1:8000/oran.html"
exit /b 0

:ERROR
echo HATA: Gerekli EXOR dosyaları bulunamadı.
pause
exit /b 1
