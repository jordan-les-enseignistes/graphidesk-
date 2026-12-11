# BATizy — superviseur : génère le BAT étape par étape et survit aux plantages d'InDesign.
#  - avant de commencer : si InDesign a des documents ouverts qui ne sont pas à nous → ARRÊT (on ne tue jamais le travail d'un graphiste)
#  - chaque étape (créer, une page, finir) = un DoScript court qui enregistre à la fin ; journal écrit pendant l'étape
#  - une sentinelle (processus séparé) tue InDesign si le journal se tait trop longtemps (plantage, fenêtre bloquante, boucle)
#  - après un plantage : nettoyage (verrou .idlk, document récupéré), relance d'InDesign, l'étape est refaite ;
#    2e plantage sur la même page → page en mode dégradé (visuel à placer à la main) ; au plus 4 relances au total
# Usage : superviseur.ps1 -Donnees donnees.js -Moteur moteur.jsx -Sortie <chemin .indd final> [-Panne tuer:page3|bloquer:page4]
param([string]$Donnees, [string]$Moteur, [string]$Sortie, [string]$Panne = "", [int]$Silence = 90, [int]$NbPages = 0, [string]$Anciens = "")
$ErrorActionPreference = "Stop"
# compte rendu lu par GraphiDesk en UTF-8 : sans ça, la console écrit « TERMINÉ » en page de code Windows et la fin n'est pas reconnue
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$OutputEncoding = [Text.Encoding]::UTF8
$ici = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path $MyInvocation.MyCommand.Path }
$encours = $Sortie -replace '\.indd$', '_encours.indd'
$journal = Join-Path $env:TEMP "batizy_journal.txt"
$drapeau = Join-Path $env:TEMP "batizy_etape_en_cours.txt"
$compte = @()   # compte rendu final
function Dire($m) { $l = (Get-Date -Format "HH:mm:ss") + " " + $m; $script:compte += $l; Write-Output $l }
function JsChaine($s) { return '"' + ($s -replace '\\', '/' -replace '"', '\"') + '"' }

. (Join-Path $ici "fenetres.ps1")
$RECUP = Join-Path $env:LOCALAPPDATA "Adobe\InDesign\Version 22.0\fr_FR\Caches\InDesign Recovery"
function Recuperation-Propre {
  # InDesign FERMÉ uniquement. Après un plantage, InDesign garde de quoi rouvrir le document planté et le rouvre seul au lancement
  # (fenêtre de récupération qui bloque tout, ou nouveau plantage en boucle). Si la récupération ne concerne QUE nos fichiers
  # « _encours », on la met de côté (jamais supprimée) ; si elle concerne le document d'un graphiste, on s'arrête.
  if (Get-Process InDesign -ErrorAction SilentlyContinue) { return }
  $fichier = Join-Path $RECUP "RecoveryData"
  if (-not (Test-Path -LiteralPath $fichier)) { return }
  $txt = [Text.Encoding]::GetEncoding(28591).GetString([IO.File]::ReadAllBytes($fichier))
  $docs = @([regex]::Matches($txt, '[^\x00@]+?\.indd') | ForEach-Object { $_.Value } | Select-Object -Unique)
  $autres = @($docs | Where-Object { $_ -notmatch '_encours\.indd$' })
  if ($autres.Count) { Dire "ARRÊT : InDesign a des documents à récupérer qui ne sont pas à BATizy ($($autres -join ', ')). Ouvre InDesign pour les récupérer, puis relance."; exit 6 }
  $dest = Join-Path $env:LOCALAPPDATA ("GraphiDesk\batizy_recuperation\" + (Get-Date -Format "yyyyMMdd_HHmmss"))
  New-Item -ItemType Directory -Force $dest | Out-Null
  Get-ChildItem -LiteralPath $RECUP -Force | Move-Item -Destination $dest
  Dire "récupération d'InDesign (documents BATizy plantés : $($docs -join ', ')) mise de côté dans $dest"
}
function Get-InDesign {
  # connexion (ou lancement) ; InDesign qui démarre refuse les appels quelques secondes : on réessaie.
  # Une fenêtre en plus de la fenêtre principale (« Adobe InDesign » seul) = boîte de dialogue qui bloque InDesign → fermé et relancé
  Recuperation-Propre
  for ($i = 0; $i -lt 60; $i++) {
    try {
      $a = New-Object -ComObject InDesign.Application; $null = $a.Documents.Count; $null = $a.DoScript("1", 1246973031)
      return $a
    } catch {
      Start-Sleep -Seconds 2
      $p = Get-Process InDesign -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($p -and $i -ge 5) {
        $f = [FenetresID]::Titres([uint32]$p.Id) | Where-Object { $_ -and $_ -notmatch '^Adobe InDesign 20\d\d' }
        if ($f) { Dire "InDesign bloqué par une fenêtre ($($f -join ', ')) : fermé et relancé"; Tuer-InDesign; Recuperation-Propre }
      }
    }
  }
  throw "InDesign ne répond pas au lancement"
}
function Tuer-InDesign {
  # le rapport d'erreur Adobe garde InDesign en vie : on ferme les deux (équivalent de « Ne pas envoyer »)
  Get-Process 'Adobe Crash Processor' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Get-Process InDesign -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 3
  Recuperation-Propre
}
function Nettoyer($app) {
  # document « en cours » rouvert par la récupération d'InDesign : fermé sans enregistrer
  for ($i = $app.Documents.Count; $i -ge 1; $i--) {
    $d = $app.Documents.Item($i)
    $chemin = ""; try { $chemin = $d.FullName } catch {}
    # notre document reste ouvert entre les étapes ; on ne ferme que s'il n'est pas dans l'état enregistré (récupéré, modifié)
    $propre = $false; try { $propre = $d.Saved -and -not $d.Modified } catch {}
    if (-not $propre -and $chemin -and ((Resolve-Path -LiteralPath $chemin -ErrorAction SilentlyContinue).Path -eq (Resolve-Path -LiteralPath $encours -ErrorAction SilentlyContinue).Path -or $d.Name -eq (Split-Path $encours -Leaf))) {
      $d.Close(1852776480)   # SaveOptions.NO
    }
  }
  # verrou laissé par un plantage : SEULEMENT le nôtre, jamais celui d'un BAT ouvert par un collègue
  Get-ChildItem -LiteralPath (Split-Path $encours) -Filter "*.idlk" -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -like "*encours*" } | Remove-Item -Force -ErrorAction SilentlyContinue
}
function Documents-Etrangers($app) {
  # un « Sans titre-N » jamais modifié (InDesign en ouvre un tout seul au démarrage par COM) est fermé ; tout autre document
  # (enregistré, ou sans titre mais modifié) est le travail de quelqu'un : on n'y touche pas
  $l = @()
  for ($i = $app.Documents.Count; $i -ge 1; $i--) {
    $d = $app.Documents.Item($i); $n = $d.Name
    if ($n -eq (Split-Path $encours -Leaf)) { continue }
    $vierge = $false; try { $vierge = (-not $d.Saved -and -not $d.Modified -and $n -match '^(Sans titre|Untitled)-\d+') } catch {}
    if ($vierge) { $d.Close(1852776480); continue }
    $l += $n
  }
  return $l
}

# ---------------------------------------------------------------- plan
$donneesJs = [IO.File]::ReadAllText($Donnees, [Text.Encoding]::UTF8)
$moteurJs = [IO.File]::ReadAllText($Moteur, [Text.Encoding]::UTF8) -replace '(?m)^#target.*$', ''
$nbPages = if ($NbPages -gt 0) { $NbPages } else { ([regex]::Matches(($donneesJs -split 'pages:\s*\[', 2)[1], '\{\s*type:')).Count }
$etapes = @(@{ nom = "creer"; index = 0 })
for ($p = 0; $p -lt $nbPages; $p++) { $etapes += @{ nom = "page"; index = $p } }
$etapes += @{ nom = "finir"; index = 0 }
Dire "plan : $nbPages pages, $($etapes.Count) étapes"

# ---------------------------------------------------------------- InDesign libre ?
if (Rapport-Erreur-Ouvert) { Dire "InDesign planté avant nous (rapport d'erreur ouvert) : fermé"; Tuer-InDesign }
if (Get-Process InDesign -ErrorAction SilentlyContinue) {
  $app = Get-InDesign
  $autres = Documents-Etrangers $app
  if ($autres.Count) { Dire "ARRÊT : InDesign a des documents ouverts ($($autres -join ', ')). Enregistre-les et ferme-les, puis relance."; exit 2 }
}
if (Test-Path -LiteralPath $encours) { Remove-Item -LiteralPath $encours -Force -ErrorAction SilentlyContinue; Dire "reste d'un essai précédent supprimé (ou supprimé à la création s'il est encore ouvert)" }

$relances = 0; $MAX_RELANCES = 4
foreach ($et in $etapes) {
  $essai = 0; $degrade = $false
  while ($true) {
    $essai++
    $app = Get-InDesign
    Nettoyer $app
    $panneIci = ""
    if ($Panne -and $essai -eq 1) {
      $cible = ($Panne -split ':')[1]; $mode = ($Panne -split ':')[0]
      if ($et.nom -eq "page" -and $cible -eq "page$($et.index + 1)") { $panneIci = if ($mode -eq "bloquer") { $cible } elseif ($mode -eq "bloquerapres") { "apres-" + $cible } else { "" }; $tuerIci = ($mode -eq "tuer") } else { $tuerIci = $false }
    } else { $tuerIci = $false }
    $entete = "var ETAPE = " + (JsChaine $et.nom) + "; var INDEX = $($et.index); var DEGRADE = $(if ($degrade) {'true'} else {'false'}); " +
              "var ENCOURS = " + (JsChaine $encours) + "; var JOURNAL_CHEMIN = " + (JsChaine $journal) + "; var PANNE = " + (JsChaine $panneIci) + ";`n"
    $corps = $donneesJs + "`n" + $entete + $moteurJs
    $js = "var __n = app.scriptPreferences.userInteractionLevel; app.scriptPreferences.userInteractionLevel = UserInteractionLevels.NEVER_INTERACT;`n" +
          "var __r; try { __r = eval(" + (ConvertTo-Json $corps) + "); } catch (e) { __r = 'ERREUR script : ' + e + ' (ligne ' + e.line + ')'; } finally { app.scriptPreferences.userInteractionLevel = __n; }`n__r;"
    Set-Content -LiteralPath $drapeau -Value "$($et.nom) $($et.index)" -Encoding UTF8
    Add-Content -LiteralPath $journal -Value ((Get-Date -Format "HH:mm:ss") + " (superviseur) lancement $($et.nom) $($et.index + 1) essai $essai") -Encoding UTF8
    $tuer = if ($tuerIci) { "page$($et.index + 1)" } else { "" }
    $sentinelle = Start-Process powershell -PassThru -WindowStyle Hidden -ArgumentList @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", (Join-Path $ici "sentinelle.ps1"), "-Journal", $journal, "-Drapeau", $drapeau, "-Silence", $Silence, "-Tuer", "`"$tuer`"")
    $res = $null; $plante = $false
    try { $res = [string]$app.DoScript($js, 1246973031) }
    catch { $plante = $true; $res = "PLANTAGE : $($_.Exception.Message)" }
    finally { Remove-Item -LiteralPath $drapeau -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 500; if (-not $sentinelle.HasExited) { $sentinelle.Kill() } }
    if (-not $plante -and $res -like "OK*") { Dire "$($et.nom) $($et.index + 1) : $res"; break }
    if (-not $plante) {
      # erreur DU SCRIPT (pas d'InDesign) : inutile de relancer, c'est un bug à corriger
      Dire "$($et.nom) $($et.index + 1) : $res"; Dire "ARRÊT sur erreur de script"; exit 3
    }
    Dire "$($et.nom) $($et.index + 1) : InDesign a planté ou a été arrêté ($res) — dernière ligne du journal : $((Get-Content -LiteralPath $journal -Tail 1))"
    $relances++
    if ($relances -gt $MAX_RELANCES) { Dire "ARRÊT : plus de $MAX_RELANCES relances"; exit 4 }
    Tuer-InDesign
    if ($essai -ge 2) {
      if ($et.nom -eq "page" -and -not $degrade) { $degrade = $true; Dire "page $($et.index + 1) : 2e plantage → mode dégradé (visuel à placer à la main)" }
      elseif ($essai -ge 3) { Dire "ARRÊT : l'étape $($et.nom) plante même en mode dégradé"; exit 5 }
    }
    Dire "relance d'InDesign ($relances/$MAX_RELANCES)"
  }
}

# ---------------------------------------------------------------- fichier final
# JAMAIS d'écrasement : les BAT que celui-ci remplace (même version corrigée avant envoi, ou version précédente)
# sont RANGÉS dans « ANCIEN BAT » (avec leur PDF) ; s'ils ne peuvent pas être déplacés (ouverts dans InDesign), nom libre « _2 »
function Ranger($f) {
  if (-not $f -or -not (Test-Path -LiteralPath $f)) { return }
  $dos = Join-Path (Split-Path $f) "ANCIEN BAT"
  New-Item -ItemType Directory -Force $dos | Out-Null
  $dest = Join-Path $dos (Split-Path $f -Leaf)
  if (Test-Path -LiteralPath $dest) { $dest = Join-Path $dos ([IO.Path]::GetFileNameWithoutExtension($f) + "_" + (Get-Date -Format "yyyyMMdd_HHmmss") + [IO.Path]::GetExtension($f)) }
  try { Move-Item -LiteralPath $f -Destination $dest; Dire "ancien fichier rangé : $dest" }
  catch { Dire "ancien fichier laissé en place (ouvert ?) : $f" }
}
foreach ($a in @($Anciens -split '\|' | Where-Object { $_ })) { Ranger $a; Ranger ($a -replace '\.indd$', '.pdf') }
if (Test-Path -LiteralPath $Sortie) {
  $base = $Sortie -replace '\.indd$', ''
  $n = 2; while (Test-Path -LiteralPath "$($base)_$n.indd") { $n++ }
  $Sortie = "$($base)_$n.indd"
  Dire "un BAT existe déjà à ce nom (rien n'est écrasé) : enregistré sous $Sortie"
}
Move-Item -LiteralPath $encours -Destination $Sortie
Dire "TERMINÉ : $Sortie ($relances relance(s))"
