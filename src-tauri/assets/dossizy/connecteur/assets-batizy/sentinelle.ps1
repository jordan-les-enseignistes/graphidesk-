# BATizy — sentinelle : tourne pendant UNE étape.
#  - InDesign plante : Adobe ouvre « Rapport d'erreur » (processus « Adobe Crash Processor ») et garde InDesign en vie, figé.
#    Dès que ce processus apparaît, la sentinelle ferme le rapport ET InDesign : le superviseur relance tout de suite.
#  - Journal muet plus de $Silence s (fenêtre bloquante, boucle sans fin) : même traitement.
#  - -Tuer pageN : test de résistance, tue InDesign dès que le journal annonce cette page.
param([string]$Journal, [string]$Drapeau, [int]$Silence = 90, [string]$Tuer = "")
$Tuer = $Tuer.Trim('"')
$debut = Get-Date
. (Join-Path $(if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path $MyInvocation.MyCommand.Path }) "fenetres.ps1")
function Fermer($pourquoi) {
  Add-Content -LiteralPath $Journal -Value ((Get-Date -Format "HH:mm:ss") + " (sentinelle) $pourquoi : InDesign arrêté") -Encoding UTF8
  Get-Process 'Adobe Crash Processor' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Get-Process InDesign -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
}
while (Test-Path -LiteralPath $Drapeau) {
  Start-Sleep -Milliseconds 1500
  if ((Plantage-Depuis $debut) -or (Rapport-Erreur-Ouvert)) { Fermer "plantage d'InDesign détecté (journal Windows / rapport d'erreur)"; break }
  $f = Get-Item -LiteralPath $Journal -ErrorAction SilentlyContinue
  if ($Tuer -and $f) {
    $der = (Get-Content -LiteralPath $Journal -Tail 15 -Encoding UTF8) -join "`n"
    if ($der -match ("page " + $Tuer.Substring(4) + " ")) {
      Add-Content -LiteralPath $Journal -Value ((Get-Date -Format "HH:mm:ss") + " (sentinelle) TEST : InDesign tué volontairement") -Encoding UTF8
      Get-Process InDesign -ErrorAction SilentlyContinue | Stop-Process -Force; $Tuer = ""
    }
  }
  if ($f -and ((Get-Date) - $f.LastWriteTime).TotalSeconds -gt $Silence) { Fermer "journal muet depuis $Silence s"; break }
}
