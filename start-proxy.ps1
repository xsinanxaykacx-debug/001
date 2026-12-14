$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot

Write-Host "EXOR statik/proxy sunucusu: http://localhost:8000/oran.html" -ForegroundColor Cyan
python .\proxy.py
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}
