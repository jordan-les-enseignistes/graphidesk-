# DossIzy : prépare les ressources livrées avec GraphiDesk pour le pack d'outils (src-tauri\assets\dossizy) :
#   - connecteur : tools\batizy-mcp (sans node_modules ni tests) + copie du moteur BAT (assets-batizy)
#   - simulateur : instantané du projet simulateur-enseigne (sources, polices, fichiers publics, dépendances verrouillées)
# Chaque dossier reçoit un fichier VERSION = empreinte de son contenu : GraphiDesk propose la mise à jour quand elle change.
# Lancé par construire-beta.ps1 (et à lancer avant toute construction de GraphiDesk qui embarque DossIzy).
param([string]$Simulateur = "")
$ErrorActionPreference = "Stop"
$depot = Split-Path $PSScriptRoot -Parent | Split-Path -Parent
$cible = Join-Path $depot "src-tauri\assets\dossizy"
# projet voisin du dépôt GraphiDesk (DEVELOPPEMENT\ACTIF\simulateur-enseigne)
if (-not $Simulateur) { $Simulateur = Join-Path (Split-Path $depot -Parent) "simulateur-enseigne" }

function Copier-Filtre([string]$de, [string]$vers, [string[]]$exclus) {
  New-Item -ItemType Directory -Force $vers | Out-Null
  Get-ChildItem -LiteralPath $de -Force | Where-Object { $exclus -notcontains $_.Name } | ForEach-Object {
    if ($_.PSIsContainer) { Copier-Filtre $_.FullName (Join-Path $vers $_.Name) $exclus }
    else { Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $vers $_.Name) -Force }
  }
}

function Ecrire-Version([string]$dossier) {
  $sha = [Security.Cryptography.SHA256]::Create()
  $lignes = Get-ChildItem -LiteralPath $dossier -Recurse -File | Where-Object { $_.Name -ne "VERSION" } |
    ForEach-Object { $_.FullName.Substring($dossier.Length).Replace('\', '/') + "=" + (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash } |
    Sort-Object
  $h = $sha.ComputeHash([Text.Encoding]::UTF8.GetBytes(($lignes -join "`n")))
  $v = (-join ($h | ForEach-Object { $_.ToString("x2") })).Substring(0, 12)
  [IO.File]::WriteAllText((Join-Path $dossier "VERSION"), $v)
  return $v
}

if (Test-Path $cible) { Remove-Item $cible -Recurse -Force }

# connecteur
$con = Join-Path $cible "connecteur"
Copier-Filtre (Join-Path $depot "tools\batizy-mcp") $con @("node_modules", "tests", "__pycache__", ".git")
Copier-Filtre (Join-Path $depot "src-tauri\assets\batizy") (Join-Path $con "assets-batizy") @()
# lecture des QR codes : le connecteur utilise le même module que VérifIzy (cf. qr.mjs)
Copy-Item -LiteralPath (Join-Path $depot "src\lib\verifFab\qr.ts") -Destination (Join-Path $con "qr.ts") -Force
$vc = Ecrire-Version $con

# simulateur (autre projet : instantané au moment de la construction)
if (-not (Test-Path (Join-Path $Simulateur "package-lock.json"))) { throw "Simulateur introuvable : $Simulateur" }
$sim = Join-Path $cible "simulateur"
New-Item -ItemType Directory -Force $sim | Out-Null
foreach ($d in @("src", "polices", "public")) { if (Test-Path (Join-Path $Simulateur $d)) { Copier-Filtre (Join-Path $Simulateur $d) (Join-Path $sim $d) @() } }
foreach ($f in @("package.json", "package-lock.json", "tsconfig.json", "vite.config.ts", "index.html")) {
  if (Test-Path (Join-Path $Simulateur $f)) { Copy-Item (Join-Path $Simulateur $f) (Join-Path $sim $f) -Force }
}
$vs = Ecrire-Version $sim

$taille = { param($d) "{0:N1} Mo" -f ((Get-ChildItem $d -Recurse -File | Measure-Object Length -Sum).Sum / 1MB) }
Write-Output "DossIzy : connecteur $vc ($(& $taille $con)), simulateur $vs ($(& $taille $sim))"
