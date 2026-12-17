param(
    [string]$DatabasePath,
    [string]$BindAddress = "127.0.0.1:8001"
)

$ErrorActionPreference = "Stop"
# Rust/Cargo çıktısını Windows konsolunda UTF-8 göster.
$utf8 = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $utf8
[Console]::OutputEncoding = $utf8
$OutputEncoding = $utf8
& cmd.exe /d /c "chcp 65001 >nul"

$rustRoot = $PSScriptRoot
$repoRoot = Split-Path -Parent $rustRoot
$manifestPath = Join-Path $rustRoot "Cargo.toml"

if ([string]::IsNullOrWhiteSpace($DatabasePath)) {
    $DatabasePath = Join-Path $repoRoot "dist\exor-data-254.db"
}
elseif (-not [System.IO.Path]::IsPathRooted($DatabasePath)) {
    $DatabasePath = Join-Path $repoRoot $DatabasePath
}

$DatabasePath = [System.IO.Path]::GetFullPath($DatabasePath)

if (-not (Test-Path -LiteralPath $DatabasePath -PathType Leaf)) {
    throw "Aday veritabanı bulunamadı: $DatabasePath"
}

if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    throw "Rust Cargo bulunamadı. Önce Rust toolchain kurulumunu kontrol edin."
}

Write-Host "EXOR Rust API başlatılıyor..." -ForegroundColor Cyan
Write-Host "Veritabanı: $DatabasePath"
Write-Host "Adres: http://$BindAddress"
Write-Host "Durdurmak için Ctrl+C."

cargo run --release --manifest-path $manifestPath --bin exor-server -- $DatabasePath $BindAddress

if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}
