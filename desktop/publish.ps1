# Gera uma versão do Concord Desktop pronta para publicar (Velopack).
#
#   .\publish.ps1 -Version 0.7.41 -OutputDir C:\caminho\dispeak-releases
#
# O que faz: publish self-contained com a versão certa no assembly (o app usa
# a versão do assembly para comparar com o manifesto — sem -p:Version todo
# build se apresentaria como 1.0.0), empacota com vpk e imprime os valores
# que o backend precisa (DESKTOP_*). O endereço do feed não entra no app: ele
# vem do backend (DESKTOP_FEED_URL), então trocar onde os releases moram não
# exige rebuild.
param(
    [Parameter(Mandatory = $true)][string]$Version,
    [string]$OutputDir = (Join-Path $PSScriptRoot "Concord.Desktop\Releases"),
    [string]$Runtime = "win-x64",
    # Ex.: "/a /fd sha256 /tr http://timestamp.digicert.com /td sha256" — sem isto, sai sem assinatura (só para testes).
    [string]$SignParams = ""
)

$ErrorActionPreference = "Stop"
$project = Join-Path $PSScriptRoot "Concord.Desktop"
$publishDir = Join-Path $project "publish\$Runtime"

if (-not (Get-Command vpk -ErrorAction SilentlyContinue)) { throw "vpk não encontrado: dotnet tool install -g vpk" }
New-Item -ItemType Directory -Force $OutputDir | Out-Null

dotnet publish $project -c Release -r $Runtime --self-contained true -p:Version=$Version -o $publishDir
if ($LASTEXITCODE -ne 0) { throw "dotnet publish falhou" }

$packArgs = @(
    "pack",
    "--packId", "ConcordDesktop",
    "--packTitle", "Concord",
    "--packVersion", $Version,
    "--packDir", $publishDir,
    "--mainExe", "Concord.Desktop.exe",
    "--icon", (Join-Path $project "Assets\concord.ico"),
    "--outputDir", $OutputDir
)
if ($SignParams) { $packArgs += @("--signParams", $SignParams) }
vpk @packArgs
if ($LASTEXITCODE -ne 0) { throw "vpk pack falhou" }

# O updater compara DESKTOP_SHA256 com o hash do pacote completo declarado no feed — não com o do Setup.exe.
$feed = Get-Content (Join-Path $OutputDir "releases.win.json") -Raw | ConvertFrom-Json
$full = $feed.Assets | Where-Object { $_.Version -eq $Version -and $_.Type -eq "Full" } | Select-Object -First 1
if (-not $full) { throw "Pacote completo $Version não encontrado em releases.win.json" }

Write-Host ""
Write-Host "Pronto. Arquivos desta versão em ${OutputDir}:" -ForegroundColor Green
Get-ChildItem $OutputDir -File | Where-Object { $_.Name -like "*$Version*" -or $_.Name -in @("releases.win.json", "RELEASES", "assets.win.json") -or $_.Name -like "ConcordDesktop-win-*" } |
    ForEach-Object { Write-Host ("  {0,-40} {1,8:N1} MB" -f $_.Name, ($_.Length / 1MB)) }
Write-Host ""
Write-Host "Suba esses arquivos como assets de uma release com a tag v$Version (vpk upload github ... --tag v$Version --publish)."
Write-Host "Depois, no backend (Railway):" -ForegroundColor Green
Write-Host "  DESKTOP_APP_VERSION=$Version"
Write-Host "  DESKTOP_MIN_VERSION=$Version"
Write-Host "  DESKTOP_SHA256=$($full.SHA256)"
Write-Host "  DESKTOP_DOWNLOAD_URL=https://github.com/<dono>/<repo>/releases/download/v$Version/ConcordDesktop-win-Setup.exe"
Write-Host "  DESKTOP_FEED_URL=https://github.com/<dono>/<repo>/releases/latest/download/"
Write-Host "  DESKTOP_MANDATORY=false"
