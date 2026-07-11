$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$dist = Join-Path $root "dist"

if (Test-Path -LiteralPath $dist) {
  Remove-Item -LiteralPath $dist -Recurse -Force
}
New-Item -ItemType Directory -Path $dist | Out-Null

Copy-Item -LiteralPath (Join-Path $root "appsscript.json") -Destination $dist
Get-ChildItem -LiteralPath (Join-Path $root "gas") -Filter "*.gs" |
  Where-Object { $_.Name -notlike "*IntegrationTest.gs" } |
  ForEach-Object {
  Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $dist $_.Name)
}
Get-ChildItem -LiteralPath (Join-Path $root "html") -Filter "*.html" | ForEach-Object {
  Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $dist $_.Name)
}

Write-Host "clasp upload files prepared in: $dist"
