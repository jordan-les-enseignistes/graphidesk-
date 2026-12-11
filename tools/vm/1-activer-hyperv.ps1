#Requires -RunAsAdministrator
<#
  Étape 1 (sur le PC, en administrateur) : active Hyper-V, inclus dans Windows 11 Pro.
  Ne redémarre PAS le PC : à faire soi-même quand aucun dossier DossIzy ne travaille (le redémarrage coupe DossIzy et la Bêta).
#>
$ErrorActionPreference = "Stop"
$etat = (Get-WindowsOptionalFeature -Online -FeatureName Microsoft-Hyper-V-All).State
if ($etat -eq "Enabled") { Write-Host "Hyper-V est déjà activé." -ForegroundColor Green; return }
$occupe = Get-ChildItem "$env:USERPROFILE\Documents\GraphiDesk\batizy\*\claude\en_cours.json" -ErrorAction SilentlyContinue
Enable-WindowsOptionalFeature -Online -FeatureName Microsoft-Hyper-V-All -All -NoRestart | Out-Null
Write-Host "Hyper-V est activé. Il sera actif après le prochain redémarrage du PC." -ForegroundColor Green
if ($occupe) { Write-Host ("Attention : DossIzy travaille encore sur {0} dossier(s). Attends qu'il ait fini avant de redémarrer." -f @($occupe).Count) -ForegroundColor Yellow }
