<#
  Synchro PC -> VM DossIzy (sur le PC, sans droits administrateur). Demande de Jordan (11/12/2026) : la VM doit avoir TOUT ce que
  le PC a (polices, nuanciers, scripts, extensions, gabarits) et rester à jour à chaque changement.
    .\synchro-vm.ps1              -> prépare le paquet (seulement ce qui a changé) et demande à l'agent de la VM de l'installer
    .\synchro-vm.ps1 -Attendre    -> idem, puis attend le compte rendu de la VM (2 min max)
    .\synchro-vm.ps1 -Signature   -> affiche seulement l'empreinte des sources (sert à détecter un changement, très rapide)
  Le paquet est rangé dans <batizy>\_vm\synchro (dossier déjà partagé avec la VM) :
    polices\       polices du compte + polices ajoutées au système depuis 2024 (pas celles livrées avec Windows)
    nuancier_ai\   nuanciers d'Illustrator (préréglages du programme + ceux du profil)
    scripts_id\    panneau Scripts d'InDesign
    uxp\           extensions maison (com.izy.*) reconstruites en .ccx depuis leur dossier installé
    versions.json  versions exactes d'Illustrator, Photoshop et InDesign sur le PC
  L'agent de la VM (agent-vm.ps1) installe et écrit son compte rendu dans _vm\synchro_resultat.json.
#>
param([switch]$Attendre, [switch]$Signature)
$ErrorActionPreference = "Stop"
$vm = Join-Path $env:USERPROFILE "Documents\GraphiDesk\batizy\_vm"
$paquet = Join-Path $vm "synchro"

# --- sources sur le PC (retrouvées comme le Kit du graphiste : version la plus récente, dossiers localisés) ---
function Plus-Recent([string]$racine, [string]$motif) {
  Get-ChildItem -LiteralPath $racine -Directory -Filter $motif -ErrorAction SilentlyContinue |
    Sort-Object { [double](($_.Name -replace '[^\d\.]', ' ').Trim().Split(' ')[0]) } -Descending | Select-Object -First 1
}
$pf = Join-Path $env:ProgramFiles "Adobe"
$ai = Plus-Recent $pf "Adobe Illustrator 20*"
$sources = [ordered]@{}
$sources.polices_compte = Join-Path $env:LOCALAPPDATA "Microsoft\Windows\Fonts"
if ($ai) { $sources.nuancier_programme = Get-ChildItem (Join-Path $ai.FullName "Presets") -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^\w\w_\w\w$' } | Select-Object -First 1 | ForEach-Object { Join-Path $_.FullName "Nuancier" } }
$aiProfil = Get-ChildItem (Join-Path $env:APPDATA "Adobe") -Directory -Filter "Adobe Illustrator * Settings" -ErrorAction SilentlyContinue | Where-Object { $_.Name -notmatch "Library" } | Sort-Object Name -Descending | Select-Object -First 1
if ($aiProfil) { $sources.nuancier_profil = Get-ChildItem $aiProfil.FullName -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^\w\w_\w\w$' } | Select-Object -First 1 | ForEach-Object { Join-Path $_.FullName "x64\Nuancier" } }
$id = Plus-Recent (Join-Path $env:APPDATA "Adobe\InDesign") "Version*"
if ($id) { $sources.scripts_id = Get-ChildItem $id.FullName -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^\w\w_\w\w$' } | Select-Object -First 1 | ForEach-Object { Join-Path $_.FullName "Scripts\Scripts Panel" } }
# extensions UXP : installées par l'installeur d'Adobe dans le PROFIL (%APPDATA%\Adobe\UXP\Plugins\External)
$exts = @(foreach ($r in (Join-Path $env:APPDATA "Adobe\UXP\Plugins\External"), (Join-Path ${env:CommonProgramFiles} "Adobe\UXP\Plugins\External")) {
  Get-ChildItem -LiteralPath $r -Directory -Filter "com.izy.*" -ErrorAction SilentlyContinue })
# une seule version par extension : la plus récente
$exts = @($exts | Group-Object { $_.Name -replace '_[^_]+$', '' } | ForEach-Object { $_.Group | Sort-Object { [version]($_.Name -replace '^.*_', '') } -Descending | Select-Object -First 1 })
$policesSysteme = @(Get-ChildItem "$env:WINDIR\Fonts" -File -ErrorAction SilentlyContinue | Where-Object { $_.CreationTime -gt (Get-Date "2024-01-01") -and $_.Extension -match '^\.(ttf|otf|ttc)$' })

# empreinte : nombre de fichiers + date la plus récente de chaque source (quelques ms, sert à la détection automatique)
function Empreinte {
  $parts = foreach ($k in $sources.Keys) {
    $f = @(Get-ChildItem -LiteralPath $sources[$k] -Recurse -File -ErrorAction SilentlyContinue)
    "{0}:{1}:{2}" -f $k, $f.Count, (($f | Measure-Object LastWriteTime -Maximum).Maximum.Ticks)
  }
  $parts += "systeme:{0}:{1}" -f $policesSysteme.Count, (($policesSysteme | Measure-Object LastWriteTime -Maximum).Maximum.Ticks)
  $parts += "uxp:" + (($exts | ForEach-Object Name) -join ",")
  $parts += "kit:" + ((Get-ChildItem (Join-Path $env:USERPROFILE "Desktop\NOMDUDOSSIER") -Recurse -File -ErrorAction SilentlyContinue | Measure-Object LastWriteTime -Maximum).Maximum.Ticks)
  $sha = [Security.Cryptography.SHA256]::Create()
  ($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes(($parts -join "|"))) | ForEach-Object { $_.ToString("x2") }) -join ""
}
if ($Signature) { Empreinte; return }

New-Item -ItemType Directory -Force -Path $paquet | Out-Null
function Miroir([string]$source, [string]$dest) {
  New-Item -ItemType Directory -Force -Path $dest | Out-Null
  if (-not $source -or -not (Test-Path -LiteralPath $source)) { return 0 }
  $null = & robocopy.exe $source $dest /MIR /R:1 /W:1 /NP /NFL /NDL /NJH /NJS
  if ($LASTEXITCODE -ge 8) { throw "copie impossible : $source (robocopy $LASTEXITCODE)" }
  @(Get-ChildItem -LiteralPath $dest -Recurse -File).Count
}
$bilan = [ordered]@{}
# polices : compte (miroir) + système ajoutées (copiées à côté)
$bilan.polices = Miroir $sources.polices_compte (Join-Path $paquet "polices")
foreach ($p in $policesSysteme) {
  $c = Join-Path $paquet "polices\$($p.Name)"
  if (-not (Test-Path -LiteralPath $c) -or (Get-Item -LiteralPath $c).Length -ne $p.Length) { Copy-Item -LiteralPath $p.FullName -Destination $c -Force }
}
$bilan.polices = @(Get-ChildItem (Join-Path $paquet "polices") -File).Count
# nuanciers : programme puis profil (le profil l'emporte à nom égal)
$n = Join-Path $paquet "nuancier_ai"
$bilan.nuanciers = Miroir $sources.nuancier_programme $n
if ($sources.nuancier_profil -and (Test-Path -LiteralPath $sources.nuancier_profil)) { $null = & robocopy.exe $sources.nuancier_profil $n /E /R:1 /W:1 /NP /NFL /NDL /NJH /NJS; $bilan.nuanciers = @(Get-ChildItem $n -Recurse -File).Count }
$bilan.scripts_indesign = Miroir $sources.scripts_id (Join-Path $paquet "scripts_id")
# extensions maison : .ccx refait depuis le dossier installé (tar de Windows : un zip que l'installeur d'Adobe accepte)
$u = Join-Path $paquet "uxp"; New-Item -ItemType Directory -Force -Path $u | Out-Null
$voulus = @()
foreach ($e in $exts) {
  $ccx = Join-Path $u "$($e.Name).ccx"; $voulus += Split-Path $ccx -Leaf
  if (-not (Test-Path -LiteralPath $ccx)) {
    Push-Location -LiteralPath $e.FullName
    # --format zip OBLIGATOIRE : avec -a, tar choisit le format d'après l'extension et « .ccx » lui donne une archive tar (refusée)
    try { & "$env:WINDIR\System32\tar.exe" --format zip -c -f $ccx * ; if ($LASTEXITCODE -ne 0) { throw "tar $LASTEXITCODE" } } finally { Pop-Location }
  }
}
Get-ChildItem $u -Filter *.ccx | Where-Object { $voulus -notcontains $_.Name } | Remove-Item -Force
$bilan.extensions = $voulus
# versions exactes d'Adobe sur le PC
$exe = [ordered]@{
  illustrator = Get-ChildItem $pf -Directory -Filter "Adobe Illustrator 20*" | Sort-Object Name | Select-Object -Last 1 | ForEach-Object { Join-Path $_.FullName "Support Files\Contents\Windows\Illustrator.exe" }
  photoshop   = Get-ChildItem $pf -Directory -Filter "Adobe Photoshop 20*" | Sort-Object Name | Select-Object -Last 1 | ForEach-Object { Join-Path $_.FullName "Photoshop.exe" }
  indesign    = Get-ChildItem $pf -Directory -Filter "Adobe InDesign 20*" | Sort-Object Name | Select-Object -Last 1 | ForEach-Object { Join-Path $_.FullName "InDesign.exe" }
}
$versions = [ordered]@{}; foreach ($k in $exe.Keys) { $versions[$k] = if ($exe[$k] -and (Test-Path -LiteralPath $exe[$k])) { (Get-Item -LiteralPath $exe[$k]).VersionInfo.ProductVersion } else { $null } }
[IO.File]::WriteAllText((Join-Path $paquet "versions.json"), ($versions | ConvertTo-Json -Compress), [Text.UTF8Encoding]::new($false))

# demande à l'agent de la VM (il ne traite que la plus récente)
$empreinte = Empreinte
$demande = [ordered]@{ t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); empreinte = $empreinte; bilan = $bilan }
[IO.File]::WriteAllText((Join-Path $vm "synchro_demande.json.tmp"), ($demande | ConvertTo-Json -Compress -Depth 4), [Text.UTF8Encoding]::new($false))
Move-Item -LiteralPath (Join-Path $vm "synchro_demande.json.tmp") -Destination (Join-Path $vm "synchro_demande.json") -Force
"Paquet prêt : {0} polices, {1} nuanciers, {2} scripts InDesign, extensions : {3}" -f $bilan.polices, $bilan.nuanciers, $bilan.scripts_indesign, ($bilan.extensions -join ", ")

if ($Attendre) {
  $r = Join-Path $vm "synchro_resultat.json"; $fin = (Get-Date).AddMinutes(2)
  while ((Get-Date) -lt $fin) {
    Start-Sleep -Milliseconds 500
    try { $j = Get-Content -LiteralPath $r -Raw -Encoding UTF8 | ConvertFrom-Json; if ($j.demande -eq $demande.t) { $j | ConvertTo-Json -Depth 5; return } } catch {}
  }
  "La VM n'a pas répondu en 2 min (agent arrêté ?)"
}
