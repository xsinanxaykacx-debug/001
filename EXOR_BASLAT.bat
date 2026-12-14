@echo off
setlocal
title EXOR - Baslatici

cd /d "%~dp0"

set "EXE=%~dp0dist\firo-proxy.exe"

echo.
echo ========================================
echo              EXOR BASLATICI
echo ========================================
echo.

if not exist "%EXE%" (
    echo HATA: EXE dosyasi bulunamadi:
    echo "%EXE%"
    echo.
    echo EXOR klasor yapisini kontrol edin.
    pause
    exit /b 1
)

echo [1/2] 8000 portu kontrol ediliyor...

powershell -NoProfile -ExecutionPolicy Bypass -Command "$c=Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue; if ($c) { foreach ($x in $c) { $p=Get-CimInstance Win32_Process -Filter ('ProcessId=' + $x.OwningProcess) -ErrorAction SilentlyContinue; if ($p) { Write-Host ('Port 8000 dolu. PID: ' + $p.ProcessId + ' | Program: ' + $p.Name + ' | Komut: ' + $p.CommandLine) } else { Write-Host ('Port 8000 dolu. PID: ' + $x.OwningProcess) } }; exit 1 } else { exit 0 }"

if errorlevel 1 (
    echo.
    echo EXOR baslatilmadi. 8000 portunu kullanan programi
    echo kontrol edin. Guvenlik icin hicbir surec otomatik kapatilmadi.
    echo.
    pause
    exit /b 1
)

echo [2/2] EXOR baslatiliyor...
echo Tarayici EXOR hazir oldugunda otomatik acilacak.
echo Sunucuyu durdurmak icin bu pencerede Ctrl+C kullanin.
echo.

"%EXE%"

echo.
echo EXOR sunucusu kapandi.
pause
