param(
    [string]$DatabasePath,
    [string]$BindAddress = "127.0.0.1:8001",
    [switch]$RebuildDatabase
)
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$dist = Join-Path $root "dist"
$rustRoot = Join-Path $root "rust-engine"
$manifest = Join-Path $rustRoot "Cargo.toml"
$rustScript = Join-Path $rustRoot "start-server.ps1"
$proxyScript = Join-Path $root "start-proxy.ps1"

function Test-LocalPort([int]$Port) {
    try {
        return [bool](Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction Stop |
            Where-Object { $_.LocalAddress -in @("127.0.0.1", "0.0.0.0", "::1", "::") } |
            Select-Object -First 1)
    } catch { return $false }
}
function Test-HttpEndpoint([string]$Url) {
    try {
        $null = Invoke-RestMethod -Uri $Url -Method Get -TimeoutSec 3
        return $true
    } catch { return $false }
}
function Wait-HttpEndpoint([string]$Url, [int]$TimeoutSeconds, [string]$ServiceName) {
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    do {
        if (Test-HttpEndpoint $Url) {
            Write-Host "$ServiceName hazır: $Url" -ForegroundColor Green
            return
        }
        Start-Sleep -Seconds 2
    } while ((Get-Date) -lt $deadline)
    throw "$ServiceName belirtilen sürede hazır olmadı: $Url"
}
function Start-PowerShellCommand([string]$Command) {
    $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($Command))
    Start-Process -FilePath "powershell.exe" -ArgumentList "-NoProfile -ExecutionPolicy Bypass -EncodedCommand $encoded"
}

if (-not (Test-Path -LiteralPath $manifest -PathType Leaf)) { throw "Rust projesi bulunamadı: $manifest" }
if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) { throw "Cargo bulunamadı. Rust toolchain kurulu olmalı." }
if (-not (Get-Command python -ErrorAction SilentlyContinue)) { throw "Python bulunamadı. EXOR proxy sunucusu için Python 3 gerekli." }
if (-not (Test-Path -LiteralPath $proxyScript -PathType Leaf)) { throw "EXOR proxy başlatıcısı bulunamadı: $proxyScript" }

if ([string]::IsNullOrWhiteSpace($DatabasePath)) {
    $DatabasePath = Join-Path $dist "exor-data-254.db"
} elseif (-not [System.IO.Path]::IsPathRooted($DatabasePath)) {
    $DatabasePath = Join-Path $root $DatabasePath
}
$database = [System.IO.Path]::GetFullPath($DatabasePath)
New-Item -ItemType Directory -Path (Split-Path -Parent $database) -Force | Out-Null

# Tek kaynak: kullanıcının düzenlediği data.csv. Eski birlesik.csv kesinlikle kullanılmaz.
$csvCandidates = @((Join-Path $root "data.csv"), (Join-Path $dist "data.csv"))
$csv = $csvCandidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
if (-not $csv) { throw "data.csv bulunamadı. Düzenlenmiş data.csv dosyasını proje köküne veya dist klasörüne koy." }

# Kaynak değişimini hızlı ve deterministik biçimde algıla; CSV dosyasına yazılmaz.
$sourceBytes = [System.IO.File]::ReadAllBytes($csv)
[uint64]$fingerprint = 14695981039346656037
foreach ($byte in $sourceBytes) {
    $fingerprint = $fingerprint -bxor [uint64]$byte
    $fingerprint = [uint64](($fingerprint * [uint64]1099511628211) -band [uint64]::MaxValue)
}
$sourceFingerprint = $fingerprint.ToString("x16")
$sourceMarker = "$database.source.json"
$needsRebuild = $RebuildDatabase -or -not (Test-Path -LiteralPath $database -PathType Leaf)
if (-not $needsRebuild -and (Test-Path -LiteralPath $sourceMarker -PathType Leaf)) {
    try {
        $savedSource = Get-Content -LiteralPath $sourceMarker -Raw | ConvertFrom-Json
        $needsRebuild = ($savedSource.file -ne "data.csv" -or $savedSource.fingerprint -ne $sourceFingerprint)
    } catch { $needsRebuild = $true }
} elseif (-not $needsRebuild) {
    # Önceki sürümün DB'sinde kaynak işareti yok: eski birlesik.csv arşivi kabul edilir.
    $needsRebuild = $true
}

if ($needsRebuild -and (Test-Path -LiteralPath $database -PathType Leaf)) {
    if (Test-HttpEndpoint "http://$BindAddress/health") {
        $listener = Get-NetTCPConnection -State Listen -LocalPort ([int]($BindAddress.Split(":")[-1])) -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if ($listener) {
            Stop-Process -Id $listener.OwningProcess -Force -ErrorAction Stop
            Start-Sleep -Seconds 2
        }
    }
    $backup = "$database.backup-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
    Move-Item -LiteralPath $database -Destination $backup
    foreach ($suffix in @("-wal", "-shm")) {
        $sidecar = "$database$suffix"
        if (Test-Path -LiteralPath $sidecar) { Move-Item -LiteralPath $sidecar -Destination "$backup$suffix" }
    }
    if (Test-Path -LiteralPath $sourceMarker) { Move-Item -LiteralPath $sourceMarker -Destination "$backup.source.json" }
    Write-Host "Eski aday veritabanı yedeklendi: $backup" -ForegroundColor Yellow
}

if ($needsRebuild) {
    Write-Host ""
    Write-Host "=== DATA.CSV ILE RUST ADAY VERITABANI OLUŞTURULUYOR ===" -ForegroundColor Cyan
    Write-Host "Kaynak CSV: $csv"
    Write-Host "Hedef DB: $database"
    & cargo run --release --manifest-path $manifest --bin exor-import -- $csv $database
    if ($LASTEXITCODE -ne 0) { throw "data.csv Rust aktarımı başarısız." }
    & cargo run --release --manifest-path $manifest --bin exor-normalize -- $database
    if ($LASTEXITCODE -ne 0) { throw "Rust oran normalizasyonu başarısız." }
    @{ file = "data.csv"; fingerprint = $sourceFingerprint; size_bytes = $sourceBytes.LongLength } |
        ConvertTo-Json | Set-Content -LiteralPath $sourceMarker -Encoding UTF8
} else {
    Write-Host "data.csv ile eşleşen Rust aday veritabanı kullanılacak: $database" -ForegroundColor Green
}

$healthUrl = "http://$BindAddress/health"
$metaUrl = "http://$BindAddress/api/archive/meta"
$siteUrl = "http://localhost:8000/oran.html"

if (Test-HttpEndpoint $healthUrl) {
    Write-Host "Rust API zaten çalışıyor: $healthUrl" -ForegroundColor Green
} else {
    if (Test-LocalPort 8001) { throw "8001 portu dolu ancak EXOR Rust /health yanıtı vermiyor. Portu kullanan işlemi kontrol et." }
    $rustCommand = "& '" + $rustScript.Replace("'", "''") + "' -DatabasePath '" +
        $database.Replace("'", "''") + "' -BindAddress '" + $BindAddress.Replace("'", "''") + "'"
    Start-PowerShellCommand $rustCommand
    Wait-HttpEndpoint $healthUrl 120 "Rust API"
}

if (-not (Test-HttpEndpoint $metaUrl)) {
    throw "Rust API açıldı ancak arşiv meta verisi okunamadı. Aday DB şema/normalizasyon bakımından hazır değil. Yedek alarak yeniden oluşturmak için .\start-exor.ps1 -RebuildDatabase komutunu çalıştır."
}
$meta = Invoke-RestMethod -Uri $metaUrl -Method Get -TimeoutSec 10
if ([int64]$meta.matches -le 0) { throw "Rust aday veritabanında maç kaydı yok." }
Write-Host ("Rust arşivi doğrulandı: {0:N0} maç / {1:N0} market / {2:N0} normalize oran" -f $meta.matches, $meta.market_columns, $meta.normalized_odds) -ForegroundColor Green

$webAlreadyRunning = Test-HttpEndpoint $siteUrl
if ($webAlreadyRunning) {
    Write-Host "EXOR web sunucusu zaten çalışıyor." -ForegroundColor Green
} else {
    $proxyCommand = "& '" + $proxyScript.Replace("'", "''") + "'"
    Start-PowerShellCommand $proxyCommand
    Wait-HttpEndpoint $siteUrl 60 "EXOR web sunucusu"
}

Write-Host ""
Write-Host "=== EXOR + RUST HAZIR ===" -ForegroundColor Green
Write-Host "Site: $siteUrl" -ForegroundColor Cyan
Write-Host "Rust API: $healthUrl" -ForegroundColor Cyan
Write-Host "Rust arşiv sorgu paneli oran.html içinde otomatik bağlanır." -ForegroundColor Cyan
# proxy.py tarayıcıyı yeni başlatıldığında kendisi açar.
# Yalnızca web sunucusu önceden çalışıyorsa burada yeni sekme aç.
if ($webAlreadyRunning) {
    Start-Process $siteUrl
}
