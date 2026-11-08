# Gera uma versão do Dispeak Desktop pronta para publicar (Velopack).
#
#   .\publish.ps1 -Version 0.7.41 -OutputDir C:\caminho\dispeak-releases
#
# O que faz: publish self-contained com a versão certa no assembly (o app usa
# a versão do assembly para comparar com o manifesto — sem -p:Version todo
# build se apresentaria como 1.0.0) e empacota com vpk. Depois é só subir os
# arquivos como release: o backend lê versão e hash do próprio feed
# (DESKTOP_FEED_URL, configurado uma única vez no Railway).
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
    "--packTitle", "Dispeak",
    "--packVersion", $Version,
    "--packDir", $publishDir,
    "--mainExe", "Concord.Desktop.exe",
    # Ícone do atalho/Setup: a escala que aparece em barra e busca claras e escuras (o Windows não troca por tema).
    "--icon", (Join-Path $project "Assets\concord-app.ico"),
    "--outputDir", $OutputDir
)
if ($SignParams) { $packArgs += @("--signParams", $SignParams) }
vpk @packArgs
if ($LASTEXITCODE -ne 0) { throw "vpk pack falhou" }

$feed = Get-Content (Join-Path $OutputDir "releases.win.json") -Raw | ConvertFrom-Json
$full = $feed.Assets | Where-Object { $_.Version -eq $Version -and $_.Type -eq "Full" } | Select-Object -First 1
if (-not $full) { throw "Pacote completo $Version não encontrado em releases.win.json" }

Write-Host ""
Write-Host "Pronto. Arquivos desta versão em ${OutputDir}:" -ForegroundColor Green
Get-ChildItem $OutputDir -File | Where-Object { $_.Name -like "*$Version*" -or $_.Name -in @("releases.win.json", "RELEASES", "assets.win.json") -or $_.Name -like "ConcordDesktop-win-*" } |
    ForEach-Object { Write-Host ("  {0,-40} {1,8:N1} MB" -f $_.Name, ($_.Length / 1MB)) }
Write-Host ""
Write-Host "Suba esses arquivos como assets de uma release com a tag v$Version (vpk upload github ... --tag v$Version --publish)."
Write-Host "Nada a mudar no Railway: o backend lê versão e hash do próprio feed (DESKTOP_FEED_URL, configurado uma vez)."
Write-Host "SHA-256 do pacote completo, para conferência: $($full.SHA256)"
