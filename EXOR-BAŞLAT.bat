@echo off
chcp 65001 >nul
title EXOR Tek Tikla Baslat
cd /d "%~dp0"

echo ========================================
echo          EXOR TEK TIKLA BASLAT
echo ========================================
echo.
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-exor.ps1"
set "EXITCODE=%ERRORLEVEL%"

echo.
if not "%EXITCODE%"=="0" (
    echo EXOR baslatilirken hata olustu. Yukaridaki mesaji kontrol edin.
) else (
    echo EXOR baslatma komutu tamamlandi.
)
echo.
pause
exit /b %EXITCODE%
