# GraphiDesk BÊTA : copie de test du code LOCAL, qui tourne À CÔTÉ du vrai GraphiDesk.
#  - identifiant d'application distinct (fr.les-enseignistes.graphidesk.beta) : instance unique, données et
#    connexion séparées du GraphiDesk officiel ; jamais de mise à jour automatique (VITE_BETA=1)
#  - installée dans %LOCALAPPDATA%\GraphiDesk Beta (exe + assets), raccourci « GraphiDesk Bêta » sur le Bureau
# Relancer ce script après chaque modification du code pour mettre la bêta à jour (fermer la bêta avant).
# Usage : powershell -ExecutionPolicy Bypass -File tools\beta\construire-beta.ps1
$ErrorActionPreference = "Stop"
$depot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$dest = Join-Path $env:LOCALAPPDATA "GraphiDesk Beta"
$exe = Join-Path $dest "GraphiDesk-Beta.exe"

# JAMAIS fermer la bêta ouverte : Jordan peut y avoir une vérification VérifIzy payante en cours (coupée le 26/11/2026).
# Windows laisse RENOMMER un exe en cours d'exécution : l'ancien continue de tourner sous « .ancien.exe », le nouveau
# prend sa place et sert au prochain lancement. Par le nom du processus : depuis une appli empaquetée, %LOCALAPPDATA% est redirigé.
$ouverte = Get-Process -Name "GraphiDesk-Beta" -ErrorAction SilentlyContinue

# DossIzy : connecteur et simulateur livrés avec la Bêta (pack d'outils, Réglages)
& (Join-Path $PSScriptRoot "preparer-dossizy.ps1")

Push-Location $depot
try {
  $env:VITE_BETA = "1"
  & npx tauri build --no-bundle --config tools/beta/tauri.beta.json
  if ($LASTEXITCODE -ne 0) { throw "La construction a échoué (code $LASTEXITCODE)." }
} finally {
  Remove-Item Env:\VITE_BETA -ErrorAction SilentlyContinue
  Pop-Location
}

$construit = @("GraphiDesk Beta.exe", "graphidesk.exe") | ForEach-Object { Join-Path $depot "src-tauri\target\release\$_" } | Where-Object { Test-Path $_ } |
  Sort-Object { (Get-Item $_).LastWriteTime } -Descending | Select-Object -First 1
if (-not $construit) { throw "Exécutable introuvable dans src-tauri\target\release." }

New-Item -ItemType Directory -Force -Path $dest | Out-Null
$ancien = Join-Path $dest "GraphiDesk-Beta.ancien.exe"
# l'ancien exe d'une mise à jour précédente : supprimé s'il ne tourne plus (sinon on le laisse, il sera retiré la fois suivante)
if (Test-Path $ancien) { Remove-Item $ancien -Force -ErrorAction SilentlyContinue }
# on écrase l'exe directement ; s'il est en cours d'exécution (copie refusée), on le renomme d'abord. Si la bêta tourne
# encore sur « .ancien.exe » (pas redémarrée depuis la dernière mise à jour), l'exe en place est libre : simple écrasement.
try { Copy-Item $construit $exe -Force }
catch {
  if (Test-Path $ancien) { throw "Les deux exécutables de la bêta sont occupés : relance la construction après le prochain redémarrage." }
  Rename-Item $exe $ancien
  Copy-Item $construit $exe -Force
}
# ressources (scripts Illustrator, plugins InDesign, moteur BATizy) : à côté de l'exe = resource_dir d'une appli non installée
foreach ($sous in @("fabrik", "indesign", "batizy", "dossizy")) {
  $cible = Join-Path $dest "assets\$sous"
  if (Test-Path $cible) { Remove-Item $cible -Recurse -Force }
  Copy-Item (Join-Path $depot "src-tauri\assets\$sous") $cible -Recurse -Force
}

# icône BÊTA (bandeau orange) : on distingue la copie de test du vrai GraphiDesk d'un coup d'œil
$icone = Join-Path $dest "icone-beta.ico"
Copy-Item (Join-Path $PSScriptRoot "icone-beta.ico") $icone -Force
$bureau = [Environment]::GetFolderPath("Desktop")
# un seul raccourci : on retire les anciens (y compris un nom aux accents abîmés)
Get-ChildItem $bureau -Filter "GraphiDesk B*ta.lnk" -ErrorAction SilentlyContinue | Remove-Item -Force
$raccourci = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $bureau "GraphiDesk Bêta.lnk"))
$raccourci.TargetPath = $exe
$raccourci.WorkingDirectory = $dest
$raccourci.IconLocation = "$icone,0"
$raccourci.Description = "GraphiDesk BÊTA : copie de test (BATizy Atelier), à côté du vrai GraphiDesk"
$raccourci.Save()
Write-Output "OK : $exe (construit $((Get-Item $exe).LastWriteTime)) ; raccourci sur le Bureau : GraphiDesk Bêta"
if ($ouverte) { Write-Output "GraphiDesk Bêta est ouverte : elle N'A PAS été fermée ; la nouvelle version servira au prochain lancement." }
