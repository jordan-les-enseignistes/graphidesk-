# Lance un script ExtendScript dans Illustrator, Photoshop ou InDesign (COM), avec les garde-fous appris sur le test Lourdes :
#  - alertes / boîtes de dialogue COUPÉES pendant le script, restaurées après (dans le JS, sans try/catch muet) ;
#  - Illustrator et Photoshop dans un Job avec délai (un script bloqué ne gèle pas le serveur) ; InDesign en DoScript direct
#    (depuis un Job, l'appel COM InDesign échoue) ;
#  - le script doit RENVOYER (return) une chaîne : c'est ce qui revient à Claude.
# Usage : adobe.ps1 -Appli illustrator|photoshop|indesign -Fichier <script.jsx> [-Delai 180]
param([string]$Appli, [string]$Fichier, [int]$Delai = 180)
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$code = [IO.File]::ReadAllText($Fichier, [Text.Encoding]::UTF8)
switch ($Appli) {
  "illustrator" {
    $js = "(function(){var __a=app.userInteractionLevel;app.userInteractionLevel=UserInteractionLevel.DONTDISPLAYALERTS;" +
          "if(app.userInteractionLevel!=UserInteractionLevel.DONTDISPLAYALERTS)return 'ARRÊT : alertes Illustrator non coupées';" +
          "try{return String((function(){`n" + $code + "`n})());}catch(e){return 'ERREUR '+e+(e.line?' l.'+e.line:'');}finally{app.userInteractionLevel=__a;}})();"
    $prog = "Illustrator.Application"
  }
  "photoshop" {
    $js = "(function(){var __d=app.displayDialogs;app.displayDialogs=DialogModes.NO;var __u=app.preferences.rulerUnits;" +
          "try{return String((function(){`n" + $code + "`n})());}catch(e){return 'ERREUR '+e+(e.line?' l.'+e.line:'');}finally{app.displayDialogs=__d;app.preferences.rulerUnits=__u;}})();"
    $prog = "Photoshop.Application"
  }
  "indesign" {
    $js = "(function(){var __u=app.scriptPreferences.userInteractionLevel;app.scriptPreferences.userInteractionLevel=UserInteractionLevels.NEVER_INTERACT;" +
          "try{return String((function(){`n" + $code + "`n})());}catch(e){return 'ERREUR '+e+(e.line?' l.'+e.line:'');}finally{app.scriptPreferences.userInteractionLevel=__u;app.scriptPreferences.measurementUnit=AutoEnum.AUTO_VALUE;}})();"
    $app = New-Object -ComObject InDesign.Application
    Write-Output ([string]$app.DoScript($js, 1246973031))
    exit 0
  }
  default { Write-Output "ERREUR application inconnue : $Appli"; exit 1 }
}
$job = Start-Job -ScriptBlock { param($p, $c) $o = New-Object -ComObject $p; $o.DoJavaScript($c) } -ArgumentList $prog, $js
# pendant le script : une boîte de dialogue que les réglages ne coupent pas (alerte JPEG de Photoshop…) bloque tout jusqu'à ce
# qu'on clique → on la signale TOUT DE SUITE à l'IA, avec son texte, au lieu d'attendre le délai sans rien dire (26/11/2026)
$detection = $true
try { . (Join-Path $PSScriptRoot "dialogues.ps1") } catch { $detection = $false }   # sans détection : simple attente du délai
$processus = @{ illustrator = "Illustrator"; photoshop = "Photoshop" }[$Appli]
$fin = (Get-Date).AddSeconds($Delai); $bloque = $null
while ((Get-Date) -lt $fin -and $job.State -eq "Running") {
  Start-Sleep -Milliseconds 1500
  if (-not $detection) { continue }
  try {
    $d = @(Get-DialoguesAdobe -Processus $processus)
    if ($d.Count) { Start-Sleep -Seconds 3; $d = @(Get-DialoguesAdobe -Processus $processus) }   # pas une fenêtre de passage
    if ($d.Count) { $bloque = $d[0]; break }
  } catch { $detection = $false }
}
if ($job.State -ne "Running") { Write-Output ([string](Receive-Job $job)) }
elseif ($bloque) {
  $conseil = if ($bloque.texte -match "JPEG") { " Pour éviter cette alerte : enregistrer les JPEG en COPIE (doc.saveAs(fichier, options, true)) ou par exportDocument, jamais saveAs d'un document à calques sans copie." } else { "" }
  Write-Output ("BLOQUÉ : $Appli affiche une boîte de dialogue « $($bloque.titre) » : « $($bloque.texte) ». Le script est en pause tant que personne ne clique. " +
    "Dis-le TOUT DE SUITE à Jordan (batizy_message : sur quoi cliquer), puis vérifie le résultat avant de continuer ; n'envoie rien d'autre à $Appli d'ici là.$conseil")
}
else { Write-Output "DÉLAI DÉPASSÉ ($Delai s) : NE PLUS RIEN envoyer à $Appli avant d'avoir regardé ses fenêtres (boîte de dialogue ouverte ?)" }
Remove-Job $job -Force
