param(
    [string]$DatabasePath
)

$ErrorActionPreference = "Stop"

$root = $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($DatabasePath)) {
    $DatabasePath = Join-Path $root "dist\exor-rust-import-candidate.db"
}
elseif (-not [System.IO.Path]::IsPathRooted($DatabasePath)) {
    $DatabasePath = Join-Path $root $DatabasePath
}
$database = [System.IO.Path]::GetFullPath($DatabasePath)
$rustScript = Join-Path $root "rust-engine\start-server.ps1"
$proxyScript = Join-Path $root "start-proxy.ps1"

function Test-LocalPort([int]$Port) {
    try {
        return [bool](Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction Stop |
            Where-Object { $_.LocalAddress -in @("127.0.0.1", "0.0.0.0", "::1", "::") } |
            Select-Object -First 1)
    }
    catch {
        return $false
    }
}

if (-not (Test-Path -LiteralPath $database -PathType Leaf)) {
    throw ("Rust aday veritabanı bulunamadı: " + $database + [Environment]::NewLine +
        "Önce Rust içe aktarma ve normalizasyon adımlarını tamamlayın veya mevcut DB yolunu -DatabasePath ile verin. Kaynak CSV otomatik değiştirilmez.")
}
if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
    throw "Python bulunamadı. Mevcut EXOR proxy sunucusu için Python 3 gereklidir."
}
if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    throw "Cargo bulunamadı. Rust API'yi başlatmak için Rust toolchain gereklidir."
}

Write-Host "EXOR servisleri kontrol ediliyor..." -ForegroundColor Cyan

if (Test-LocalPort 8000) {
    Write-Host "Statik/proxy sunucusu zaten çalışıyor: http://localhost:8000" -ForegroundColor Green
}
else {
    Start-Process -FilePath "powershell.exe" -ArgumentList "-NoExit -ExecutionPolicy Bypass -File `"$proxyScript`""
    Write-Host "EXOR statik/proxy sunucusu yeni pencerede başlatıldı." -ForegroundColor Green
}

if (Test-LocalPort 8001) {
    Write-Host "Rust API zaten çalışıyor: http://127.0.0.1:8001" -ForegroundColor Green
}
else {
    Start-Process -FilePath "powershell.exe" -ArgumentList "-NoExit -ExecutionPolicy Bypass -File `"$rustScript`" -DatabasePath `"$database`""
    Write-Host "Rust API yeni pencerede başlatıldı." -ForegroundColor Green
}

Write-Host ""
Write-Host "EXOR: http://localhost:8000/oran.html" -ForegroundColor Cyan
Write-Host "Rust API: http://127.0.0.1:8001/health" -ForegroundColor Cyan
Write-Host "Servisleri durdurmak için açılan iki PowerShell penceresini kapatın." -ForegroundColor DarkGray
